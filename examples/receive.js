// One coordinator inbox per review. Rerun after interruption or on the next host wake-up.
const { Database } = await import("bun:sqlite");
const { lstat } = await import("node:fs/promises");
const dir = process.env.INBOX_DIR;
if (!dir?.startsWith("/")) throw new Error("Set INBOX_DIR to a private absolute directory.");
const stat = await lstat(dir);
if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) {
  throw new Error("Use a private directory owned by the current user.");
}
const review = await wedjat.resume(process.env.REVIEW_ID);
const inbox = new Database(dir + "/" + review.id + ".sqlite", { create: true });
try {
  inbox.exec(`
    CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkpoint (id INTEGER PRIMARY KEY, cursor INTEGER NOT NULL);
    INSERT OR IGNORE INTO checkpoint VALUES (1, 0);
  `);
  const since = inbox.query("SELECT cursor FROM checkpoint WHERE id = 1").get().cursor;
  const page = await review.feedback.read({ since, limit: 50 });
  const record = inbox.prepare("INSERT OR IGNORE INTO deliveries VALUES (?, ?)");
  // Commit before acknowledgement. A replay after a crash reuses the same delivery ID.
  inbox.transaction(() => {
    for (const submission of page.submissions)
      record.run(submission.id, JSON.stringify(submission));
  })();
  for (const submission of page.submissions) await review.feedback.ack(submission.id);
  inbox.run("UPDATE checkpoint SET cursor = max(cursor, ?) WHERE id = 1", [page.cursor]);
  return { id: review.id, acknowledged: page.submissions.length, cursor: page.cursor };
} finally {
  inbox.close();
}
