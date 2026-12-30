import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { rawArtifactHeaders } from "../isolation/server";

interface FileInfo {
  path: string;
  mime: string;
  size: number;
}

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || !size || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start <= end) return { start, end };
}

export function evidenceResponse(request: Request, { path, mime, size }: FileInfo) {
  const headers = rawArtifactHeaders(mime);
  headers.set("Accept-Ranges", "bytes");
  const range = request.headers.get("range");
  const slice = range ? byteRange(range, size) : undefined;
  if (range && !slice) {
    headers.set("Content-Range", "bytes */" + size);
    return new Response(null, { headers, status: 416 });
  }
  if (slice) headers.set("Content-Range", `bytes ${slice.start}-${slice.end}/${size}`);
  headers.set("Content-Length", String(slice ? slice.end - slice.start + 1 : size));
  // Node's stream/web declarations and the DOM declarations differ on BYOB reader overloads.
  const body =
    request.method === "HEAD"
      ? null
      : (Readable.toWeb(createReadStream(path, slice)) as unknown as ReadableStream<Uint8Array>);
  return new Response(body, { status: slice ? 206 : 200, headers });
}
