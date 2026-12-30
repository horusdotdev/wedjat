import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { directory } from "../runtime/storage";

export function peerDirectory(id: string) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
  )
    throw new Error("Invalid peer ID.");
  return resolve(directory(id), "../../peers", id);
}

const iceServer = z.strictObject({
  urls: z.string().regex(/^(stun|turn):[^\s@]+$/),
  username: z.string().optional(),
  credential: z.string().optional(),
});

// ICE endpoints and relay credentials are a local operator choice on each
// machine. Never take them from a signal or persist them in discovery data.
export function networkOptions() {
  if (process.env.WEDJAT_PEER_LOOPBACK === "1") return { loopback: true };
  const file = process.env.WEDJAT_ICE_SERVERS_FILE;
  if (!file) return {};
  try {
    if (isAbsolute(file))
      return { iceServers: z.array(iceServer).parse(JSON.parse(readFileSync(file, "utf8"))) };
  } catch {
    /* Parser diagnostics could disclose relay credentials. */
  }
  throw new Error(
    "WEDJAT_ICE_SERVERS_FILE must name an absolute, readable JSON file of ICE servers.",
  );
}
