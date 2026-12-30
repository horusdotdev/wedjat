import { test, expect } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Authority } from "../../src/core";

// Run the actual examples with no ambient user credentials. Keep all private
// outputs in the fixture, including signal files and the coordinator inbox.
test("code mode examples support review, delivery, linked changes and a remote producer", () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-examples-"));
  const ids = new Set<string>();
  const env = {
    PATH: "",
    HOME: home,
    WEDJAT_HOME: home,
    WEDJAT_PEER_LOOPBACK: "1",
    SIGNAL_DIR: home,
    INBOX_DIR: home,
    REVIEW_ID: "",
    DECISION_MAKER: "test-reviewer",
  };
  function invoke(file: string, extra: Record<string, string> = {}) {
    const result = Bun.spawnSync(
      [resolve("dist/wedjat"), "run", ...(file ? ["examples/" + file + ".js"] : [])],
      {
        env: { ...env, ...extra },
        stdout: "pipe",
        stderr: "pipe",
        timeout: 45000,
        stdin: Buffer.from(file ? "" : "await (await wedjat.open(process.env.REVIEW_ID)).stop()"),
      },
    );
    if (!result.success) {
      if (file === "change" && result.stderr.toString().includes("No current approval"))
        throw new Error("Unapproved");
      throw new Error("Example failed: " + file);
    }
    return JSON.parse(result.stdout.toString() || "null");
  }
  function create(example: string, extra?: Record<string, string>) {
    const result = invoke(example, extra);
    ids.add(result.id);
    env.REVIEW_ID = result.id;
    return result;
  }

  try {
    expect(create("project-personas").items).toHaveLength(2);
    expect(create("first-use-testing").revision).toBe(1);
    expect(create("product-concepts").revision).toBe(1);
    expect(create("usability-review").revision).toBe(1);
    expect(invoke("feedback").submissions).toEqual([]);
    expect(() => invoke("change")).toThrow("Unapproved");
    invoke("");
    // Exercise a synthetic reviewer only in this stopped, temporary fixture.
    const authority = new Authority(join(home, "reviews", env.REVIEW_ID));
    try {
      const token = authority.issue({
        author: env.DECISION_MAKER,
        roles: ["view", "feedback", "decide"],
      });
      const saved = authority.execute(token, {
        op: "saveDraft",
        draft: { itemId: "share-label", revision: 1, version: 0, decision: "approve" },
      });
      authority.execute(token, { op: "submit", retryKey: "fixture", entries: [saved] });
    } finally {
      authority.close();
    }
    expect(invoke("feedback").submissions).toHaveLength(1);
    expect(invoke("receive").acknowledged).toBe(1);
    expect(invoke("receive").acknowledged).toBe(0);
    expect(invoke("change").itemId).toBe("share-clarification");

    create("product-concepts", { WAIT_FOR_PRODUCER: "1" });
    const step = (STEP: string) => invoke("remote-producer", { STEP });
    expect(step("invite").file).toBe("offer.json");
    expect(step("accept").file).toBe("answer.json");
    try {
      expect(step("connect").state).toBe("ready");
      expect(step("publish").revision).toBe(2);
      expect(step("verify").complete).toBe(true);
      expect(step("revoke").revoked).toBe(true);
    } finally {
      expect(step("stop").stopped).toBe(true);
    }
  } finally {
    for (const id of ids) {
      if (existsSync(join(home, "reviews", id, "owner.json"))) invoke("", { REVIEW_ID: id });
    }
    rmSync(home, { recursive: true, force: true });
  }
}, 120000);
