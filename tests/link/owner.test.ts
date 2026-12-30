import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Command } from "../../src/contracts";
import { Authority } from "../../src/core";
import { createLink } from "../../src/link/owner";
import { PeerClient, type PeerOffer } from "../../src/peer";

test("only producer commands cross the channel and expiry closes a live grant", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wedjat-grant-"));
  const authority = new Authority(dir, { id: "grant", title: "Grant" });
  const old = process.env.WEDJAT_PEER_LOOPBACK;
  process.env.WEDJAT_PEER_LOOPBACK = "1";
  let notices = 0;
  const link = createLink(dir, authority, () => {
    notices++;
  });
  const client = new PeerClient({ dir: join(dir, "producer"), loopback: true });
  const send = (action: string, data: object = {}) => link.handle({ op: "peers", action, ...data });
  try {
    const offer = (await send("invite", {
      options: { author: "producer", itemIds: ["allowed"], expiresAt: Date.now() + 2500 },
    })) as PeerOffer;
    expect(link.active()).toBe(true);
    const answer = await client.accept(offer);
    await send("connect", { answer });
    await client.ready();
    await expect(send("connect", { answer })).rejects.toThrow();
    await expect(client.accept(offer)).rejects.toThrow();
    for (const op of ["peers", "stop", "saveDraft", "submit", "put"]) {
      await expect(client.call({ op } as Command)).rejects.toThrow();
    }
    await client.call({
      op: "publish",
      items: [
        {
          id: "allowed",
          title: "New idea",
          kind: "proposal",
          variants: [{ id: "one", title: "First", artifacts: [], status: "pending" }],
        },
      ],
    });
    expect(notices).toBe(1);
    await Bun.sleep(Math.max(0, offer.expiresAt - Date.now()) + 150);
    await expect(client.call({ op: "snapshot" })).rejects.toThrow();
    await expect(send("renew", { peerId: offer.peerId })).rejects.toThrow();
    expect(link.active()).toBe(false);
  } finally {
    if (old === undefined) delete process.env.WEDJAT_PEER_LOOPBACK;
    else process.env.WEDJAT_PEER_LOOPBACK = old;
    await client.close();
    await link.close();
    authority.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
