import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FeedbackPage, Snapshot } from "../../src/contracts";
import type { PeerAnswer, PeerOffer } from "../../src/peer/types";
import { cart, expect, payment, test } from "./fixtures";
import { run } from "./producer";
import { clickPreviewButton, note, saved, send } from "./reviewer";

test("loopback peers publish a directory and a still, then receive only their own feedback", async ({
  review,
  visit,
  home,
}) => {
  test.setTimeout(90_000);
  const owner = <T>(code: string) =>
    run<T>(
      home,
      "peer coordination",
      `const r = await wedjat.open(${JSON.stringify(review.id)}); ${code}`,
    );
  const cleanup: (() => Promise<unknown>)[] = [];
  async function connect(itemId: string) {
    const directory = join(home, itemId);
    await mkdir(directory);
    const offer = await owner<PeerOffer>(
      `return r.peers.invite(${JSON.stringify({
        author: "Producer " + itemId,
        itemIds: [itemId],
      })})`,
    );
    const peer = <T>(code: string) =>
      run<T>(
        directory,
        "peer operation",
        `const p = await wedjat.peers.open(${JSON.stringify(offer.peerId)}); ${code}`,
      );
    // The accepting runner exits before the owner processes its answer.
    const answer = await run<PeerAnswer>(
      directory,
      "accept offer",
      `return wedjat.peers.accept(${JSON.stringify(offer)})`,
    );
    cleanup.push(() => peer("await p.stop(); return true"));
    await owner(`await r.peers.connect(${JSON.stringify(answer)}); return true`);
    expect(await peer("await p.ready(); return (await p.status()).state")).toBe("ready");
    return { directory, peer, id: offer.peerId };
  }
  try {
    const a = await connect(cart.id);
    const b = await connect(payment.id);
    const site = join(a.directory, "site");
    await mkdir(join(site, "assets"), { recursive: true });
    await copyFile(join(home, "after.png"), join(site, "assets", "price.png"));
    await writeFile(
      join(site, "index.html"),
      '<!doctype html><link rel="stylesheet" href="assets/theme.css"><button>Pay</button>' +
        '<img alt="Price" src="assets/price.png"><script src="assets/pay.js"></script>',
    );
    await writeFile(
      join(site, "assets", "theme.css"),
      "button { color: rgb(20, 90, 50); } img { width: 120px; display: block }",
    );
    await writeFile(
      join(site, "assets", "pay.js"),
      'document.querySelector("button").onclick = event => { event.target.textContent = "Paid" }',
    );
    await a.peer(
      `return p.publish(${JSON.stringify({
        ...cart,
        variants: [{ id: "flow", title: "Checkout", artifacts: ["site"] }],
      })})`,
    );
    await copyFile(join(home, "before.png"), join(b.directory, "before.png"));
    await b.peer(
      `return p.publish(${JSON.stringify({ ...payment, variants: [payment.variants[0]] })})`,
    );
    await b.peer(
      'const [item] = (await p.inspect()).items; await p.download(item.variants[0].artifacts[0].id, "roundtrip.png"); return true',
    );
    expect(
      (await readFile(join(b.directory, "roundtrip.png"))).equals(
        await readFile(join(home, "before.png")),
      ),
    ).toBe(true);
    const page = await visit(review);
    const frame = page.frameLocator("iframe");
    const button = frame.getByRole("button", { name: "Pay", exact: true });
    await expect(button).toHaveCSS("color", "rgb(20, 90, 50)");
    await expect(frame.getByRole("img", { name: "Price" })).toHaveJSProperty("naturalWidth", 390);
    await page.getByRole("button", { name: "Try", exact: true }).click();
    await clickPreviewButton(button);
    await expect(frame.getByRole("button", { name: "Paid" })).toBeVisible();
    await note(page).fill("Keep this interaction");
    await saved(page);
    const before = await a.peer<Snapshot>("return p.inspect()");
    expect(before.items.map((i) => i.id)).toEqual([cart.id]);
    expect(before.principal.roles).not.toContain("decide");
    expect(before.drafts).toEqual([]);
    await page.getByRole("button", { name: "Request variants" }).click();
    await page.getByPlaceholder("Optional instructions").fill("Try a larger amount");
    await page.getByRole("button", { name: "Add request" }).click();
    await saved(page);
    await send(page, 1);
    const result = await a.peer<FeedbackPage>(
      `return p.feedback.wait({ since: ${before.cursor}, timeout: 5000 })`,
    );
    expect(result.submissions).toHaveLength(1);
    const [receipt] = result.submissions;
    expect(receipt.entries).toMatchObject([
      {
        itemId: cart.id,
        request: { text: "Try a larger amount", count: 2 },
        note: "Keep this interaction",
        requestId: expect.any(String),
      },
    ]);
    expect(await b.peer("return (await p.feedback.read()).submissions.length")).toBe(0);
    await a.peer(`return p.feedback.ack(${JSON.stringify(receipt.id)})`);
    const delivered = (await review.read()).submissions;
    expect(delivered.map((s) => s.id)).toEqual([receipt.id]);
    expect(delivered[0].acknowledgedBy).toContain(before.principal.author);
    await owner(`await r.peers.revoke(${JSON.stringify(a.id)}); return true`);
    await expect(a.peer("return p.inspect()")).rejects.toThrow("peer operation");
    expect(await b.peer("return (await p.inspect()).items.length")).toBe(1);
  } finally {
    await Promise.all(cleanup.map((stop) => stop()));
  }
});
