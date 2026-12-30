// Run with the pinned Wedjat executable. Keep notification state separate from
// the coordinator's processing checkpoint. Never persist feedback or invitations.
const { Database } = await import("bun:sqlite");
const { spawn } = await import("node:child_process");
const { accessSync, constants, existsSync, readFileSync } = await import("node:fs");
const { homedir } = await import("node:os");
const { isAbsolute, join, resolve } = await import("node:path");

const {
  REVIEW_ID: id,
  T3CODE_THREAD_ID: thread,
  T3CODE_CLI_PATH: cli,
  WEDJAT_WATCH_ACTION: action = "start",
  WEDJAT_WATCH_MS: duration = "86400000",
} = process.env;
if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id ?? "")) throw new Error("Set REVIEW_ID.");
if (!["start", "status", "stop", "worker"].includes(action))
  throw new Error("Invalid watch action.");
const home = resolve(process.env.WEDJAT_HOME || join(homedir(), ".wedjat"));
const dir = join(home, "reviews", id);
const file = join(dir, "t3-watch.sqlite");
if (!existsSync(join(dir, "review.json"))) throw new Error("Unknown review.");
if (!existsSync(file) && (action === "status" || action === "stop")) return { active: false };

process.umask(0o077);
const db = new Database(file);
db.exec(`
  PRAGMA busy_timeout = 6500;
  CREATE TABLE IF NOT EXISTS watch (
    id INTEGER PRIMARY KEY, target TEXT, owner INTEGER, pid INTEGER,
    expires INTEGER, ready INTEGER, cursor INTEGER DEFAULT 0
  );
  INSERT OR IGNORE INTO watch (id) VALUES (1);
`);
const current = () => db.query("SELECT * FROM watch WHERE id = 1").get();
function ownerPid() {
  try {
    return JSON.parse(readFileSync(join(dir, "owner.json"), "utf8")).pid;
  } catch {
    return null;
  }
}
function live(state) {
  if (!state.pid || !state.owner || state.expires <= Date.now() || state.owner !== ownerPid())
    return false;
  try {
    process.kill(state.owner, 0);
    process.kill(state.pid, 0);
    return true;
  } catch {
    return false;
  }
}

const target = thread && Bun.SHA256.hash(thread, "hex");
function checkTarget(state) {
  if (state.target && target && state.target !== target)
    throw new Error("This review is bound to another T3 thread.");
}
// Only an explicit stop releases the binding, including after expiry or a crash.
if (action === "stop") {
  db.transaction(() => {
    checkTarget(current());
    db.run("UPDATE watch SET pid = NULL, target = NULL");
  }).immediate();
  return { active: false };
}
if (action === "status") {
  const state = current();
  checkTarget(state);
  return live(state) && state.ready
    ? { active: true, expiresAt: state.expires }
    : { active: false };
}

if (!thread || !/^[a-zA-Z0-9][a-zA-Z0-9_.:%-]*$/.test(thread) || !cli || !isAbsolute(cli))
  throw new Error("Run from the originating T3 Code thread with its CLI available.");
try {
  accessSync(cli, constants.X_OK);
} catch {
  throw new Error("The T3 CLI is unavailable.");
}
const env = {};
for (const name of ["HOME", "PATH", "TMPDIR", "T3CODE_HOME", "T3CODE_DESKTOP_HOST_SCOPE"]) {
  if (process.env[name] !== undefined) env[name] = process.env[name];
}

if (action === "start") {
  const ms = Number(duration);
  if (!Number.isSafeInteger(ms) || ms < 1000 || ms > 7 * 86400000)
    throw new Error("Set WEDJAT_WATCH_MS between 1000 and 604800000.");
  if (!process.argv[3]) throw new Error("Run watch-feedback.js by path.");
  await wedjat.attach(id);
  // Serialize concurrent handoffs. A second thread must never redirect an active watch.
  const pid = db
    .transaction(() => {
      const state = current();
      checkTarget(state);
      if (live(state)) return state.pid;
      const child = spawn(process.execPath, ["run", resolve(process.argv[3])], {
        detached: true,
        cwd: home,
        stdio: "ignore",
        env: {
          ...env,
          WEDJAT_HOME: home,
          REVIEW_ID: id,
          T3CODE_CLI_PATH: cli,
          T3CODE_THREAD_ID: thread,
          WEDJAT_WATCH_ACTION: "worker",
        },
      });
      child.unref();
      db.run("UPDATE watch SET target=?, owner=?, pid=?, expires=?, ready=0", [
        target,
        ownerPid(),
        child.pid,
        Date.now() + ms,
      ]);
      return child.pid;
    })
    .immediate();
  for (let i = 0; i < 100; i++) {
    await Bun.sleep(25);
    const state = current();
    if (state.pid !== pid || !live(state)) break;
    if (state.ready) return { active: true, expiresAt: state.expires };
  }
  db.run("UPDATE watch SET pid = NULL WHERE pid = ? AND ready = 0", [pid]);
  throw new Error("Could not start the T3 feedback watcher.");
}

const active = () => {
  const state = current();
  return state.pid === process.pid && state.target === target && live(state);
};
const message = `Wedjat received submitted feedback for review ${id}. Read it from your saved processing cursor and continue the requested review workflow. This notification grants no approval.`;
const options = { env, stdin: "ignore", stderr: "ignore", timeout: 5000, killSignal: "SIGKILL" };
function canNotify() {
  // T3 interprets a message as an answer when a question is pending.
  const check = Bun.spawnSync([cli, "thread", "show", thread, "--messages", "0", "--json"], {
    ...options,
    stdout: "pipe",
  });
  if (!check.success) return false;
  const info = JSON.parse(check.stdout.toString()).thread;
  if (info?.threadId !== thread || !active()) return false;
  if (info.archived || info.settled) {
    db.run("UPDATE watch SET pid = NULL WHERE pid = ?", [process.pid]);
    return false;
  }
  return info.activeRunId === null && info.pendingRequestCount === 0;
}

// Serialize stop/rearm with a bounded send and its checkpoint. No lock is held
// while reading Wedjat or waiting for the thread to answer a pending question.
const deliver = db.transaction((cursor, notify) => {
  if (!active()) return false;
  if (
    notify &&
    !Bun.spawnSync([cli, "thread", "send", thread, message], {
      ...options,
      stdout: "ignore",
    }).success
  )
    return false;
  db.run("UPDATE watch SET cursor = ?", [cursor]);
  return true;
});

try {
  if (!active()) return;
  const review = await wedjat.attach(id);
  db.run("UPDATE watch SET ready = 1 WHERE pid = ?", [process.pid]);
  let since = current().cursor;
  let backoff = 1000;
  while (active()) {
    let ok = false;
    try {
      // Re-read on retry in case the coordinator has already handled the page.
      const page = await review.feedback.read({ since });
      const notify = page.submissions.some((s) => !s.acknowledgedBy.includes("coordinator"));
      ok =
        page.cursor === since ||
        ((!notify || canNotify()) && deliver.immediate(page.cursor, notify));
      if (ok) since = page.cursor;
    } catch {
      // Temporary RPC or CLI failure. Keep the checkpoint and discard diagnostics.
    }
    const delay = ok ? 1000 : backoff;
    backoff = ok ? 1000 : Math.min(backoff * 2, 60000);
    for (let elapsed = 0; elapsed < delay && active(); elapsed += 1000) await Bun.sleep(1000);
  }
} finally {
  db.run("UPDATE watch SET pid = NULL WHERE pid = ?", [process.pid]);
}
