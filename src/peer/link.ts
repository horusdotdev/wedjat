import { RTCPeerConnection, type RTCDataChannel } from "werift";
import { check, PeerError, type PeerClientOptions, type PeerStatus } from "./types.ts";

const frame = 16 * 1024;
const maximum = 8 * 1024 * 1024;
export type Packet = { body: unknown; bytes?: Buffer };
export const routeError =
  "WebRTC unavailable. Renew the offer and check network reachability or configure an authorized TURN server.";

// Reliable ordered channel, one logical packet at a time. Split large snapshots as
// well as binary payloads, keeping each SCTP user message below the negotiated limit.
export class Link {
  readonly pc: RTCPeerConnection;
  readonly channel: RTCDataChannel;
  readonly abort = new AbortController();
  readonly ready: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private resolve!: () => void;
  private reject!: (e: PeerError) => void;
  private parts: Buffer[] = [];
  private length = 0;
  state: PeerStatus["state"] = "offered";
  error?: string;
  onPacket?: (packet: Packet) => void;

  constructor(options: PeerClientOptions) {
    this.pc = new RTCPeerConnection({
      iceServers: options.iceServers ?? [],
      iceUseDefaultStunServer: false,
      ...(options.loopback
        ? {
            iceInterfaceAddresses: { udp4: "127.0.0.1" },
            iceAdditionalHostAddresses: ["127.0.0.1"],
            iceUseIpv6: false,
          }
        : {}),
      certificateScope: "standard",
      iceGatheringCompletion: "blocking",
    });
    this.ready = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    void this.ready.catch(() => {}); // failure can precede a later runner's ready()
    this.channel = this.pc.createDataChannel("wedjat-v1", {
      negotiated: true,
      id: 0,
      ordered: true,
    });
    this.pc.onDataChannel.subscribe((extra) => extra.close());
    this.channel.onopen = () => {
      if (this.abort.signal.aborted) return;
      clearTimeout(this.timer);
      this.state = "ready";
      this.resolve();
    };
    this.channel.onclose = () => void this.close();
    this.pc.connectionStateChange.subscribe((state) => {
      if (state === "failed" || state === "disconnected") void this.close("failed");
      if (state === "closed") void this.close();
    });
    this.channel.onMessage.subscribe((part) => {
      try {
        check(Buffer.isBuffer(part) && part.length > 1 && part.length <= frame && part[0] <= 1);
        this.length += part.length - 1;
        check(this.length <= maximum && this.parts.length <= maximum / (frame - 1));
        this.parts.push(part.subarray(1));
        if (!part[0]) return;
        const data = Buffer.concat(this.parts, this.length);
        this.parts = [];
        this.length = 0;
        const n = data.readUInt32BE();
        check(n <= data.length - 4 && this.onPacket);
        this.onPacket({
          body: JSON.parse(data.toString("utf8", 4, 4 + n)),
          bytes: data.subarray(4 + n),
        });
      } catch {
        void this.close("failed");
      }
    });
  }

  arm(ms: number, state: "offered" | "connecting") {
    clearTimeout(this.timer);
    this.state = state;
    this.timer = setTimeout(() => void this.close(state === "offered" ? "expired" : "failed"), ms);
  }

  async local(type: "offer" | "answer") {
    const desc = type === "offer" ? await this.pc.createOffer() : await this.pc.createAnswer();
    await this.pc.setLocalDescription(desc);
    check(!this.abort.signal.aborted && this.pc.iceGatheringState === "complete", "ICE_INCOMPLETE");
    const sdp = this.pc.localDescription?.sdp;
    if (!sdp?.includes("a=candidate:") || !sdp.includes("a=end-of-candidates"))
      throw new PeerError("NO_ROUTE", routeError, 503);
    return sdp;
  }

  async send({ body, bytes }: Packet) {
    const json = Buffer.from(JSON.stringify(body));
    const size = 4 + json.length + (bytes?.length ?? 0);
    check(size <= maximum, "MESSAGE_TOO_LARGE");
    const data = Buffer.allocUnsafe(size);
    data.writeUInt32BE(json.length);
    json.copy(data, 4);
    bytes?.copy(data, 4 + json.length);
    for (let i = 0; i < size; i += frame - 1) {
      while (this.channel.bufferedAmount > 512 * 1024 && !this.abort.signal.aborted)
        await Bun.sleep(5);
      check(this.state === "ready", "PEER_CLOSED");
      const slice = data.subarray(i, i + frame - 1);
      this.channel.send(Buffer.concat([Buffer.of(Number(i + slice.length === size)), slice]));
    }
  }

  async close(state: PeerStatus["state"] = "closed") {
    if (this.abort.signal.aborted) return;
    clearTimeout(this.timer);
    this.state = state;
    if (state === "failed") this.error = routeError;
    const err = new PeerError("PEER_" + state.toUpperCase(), this.error ?? "Peer " + state, 503);
    this.abort.abort(err);
    this.reject(err);
    await this.pc.close();
  }
}
