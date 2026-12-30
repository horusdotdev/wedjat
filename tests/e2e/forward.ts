import { createServer, request, type IncomingHttpHeaders } from "node:http";
import { once } from "node:events";
import type { Socket } from "node:net";

function endToEnd(input: IncomingHttpHeaders) {
  const headers = { ...input };
  const connection = input.connection?.split(",") ?? [];
  for (const key of ["connection", "keep-alive", "transfer-encoding", "upgrade", ...connection]) {
    delete headers[key.trim().toLowerCase()];
  }
  return headers;
}

// One fixed loopback destination. Preserve the browser's Host and Origin so that
// code which assumes the owner's address fails just as it would behind a tunnel.
export async function forward(upstream: string) {
  const sockets = new Set<Socket>();
  let port = 0;
  let offline = false;
  let fault: "armed" | "interrupted" | undefined;
  function disconnect() {
    for (const socket of sockets) socket.destroy();
  }
  function connect(origin: string) {
    const url = new URL(origin);
    if (
      url.protocol !== "http:" ||
      url.hostname !== "127.0.0.1" ||
      !url.port ||
      url.href !== origin + "/"
    ) {
      throw new Error("Expected an ephemeral IPv4 loopback reviewer origin");
    }
    port = Number(url.port);
    disconnect();
    offline = false;
  }
  connect(upstream);
  const server = createServer(async (req, res) => {
    if (
      req.headers.host !== address.host ||
      !req.url?.startsWith("/") ||
      req.url.startsWith("//")
    ) {
      res.writeHead(400).end();
      return;
    }
    if (offline) {
      res.writeHead(503).end();
      return;
    }
    // Buffer only during fault injection. Never record request bodies or headers.
    let body: Buffer | undefined;
    if (fault && req.method === "POST") {
      const chunks = [];
      try {
        for await (const chunk of req) chunks.push(chunk);
      } catch {
        res.destroy();
        return;
      }
      body = Buffer.concat(chunks);
    }
    const submit = body?.includes("retryKey");
    if (fault) {
      // Prevent a live refresh racing the explicit retry.
      if (fault === "interrupted" || !submit) {
        res.writeHead(503).end();
        return;
      }
    }
    const outbound = request(
      {
        hostname: "127.0.0.1",
        port,
        path: req.url,
        method: req.method,
        headers: endToEnd(req.headers),
        agent: false,
      },
      (reply) => {
        reply.on("error", () => res.destroy());
        if (fault === "armed" && submit && reply.statusCode === 200) {
          // Flush headers so Chromium will not transparently replay a reset POST.
          // Withhold the entire body and interrupt live updates too.
          reply.once("end", () => {
            fault = "interrupted";
            res.writeHead(200, {
              "content-type": "application/json",
              "content-length": reply.headers["content-length"] ?? 1,
            });
            res.flushHeaders();
            res.socket?.end();
            for (const socket of sockets) if (socket !== res.socket) socket.destroy();
          });
          reply.resume();
          return;
        }
        res.writeHead(reply.statusCode ?? 502, endToEnd(reply.headers));
        reply.pipe(res);
      },
    );
    outbound.on("error", () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    res.on("close", () => outbound.destroy());
    if (body) outbound.end(body);
    else req.pipe(outbound);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("Loopback listener did not start");
  const address = new URL("http://127.0.0.1:" + bound.port);
  return {
    origin: address.origin,
    connect,
    pause() {
      offline = true;
      disconnect();
    },
    dropNextReceipt() {
      fault = "armed";
    },
    restoreDelivery() {
      fault = undefined;
    },
    get interrupted() {
      return fault === "interrupted";
    },
    async close() {
      const closed = once(server, "close");
      server.close();
      disconnect();
      await closed;
    },
  };
}
