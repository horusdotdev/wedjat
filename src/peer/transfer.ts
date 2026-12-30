import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { digest, read, save } from "./state.ts";
import { check } from "./types.ts";

const block = 64 * 1024;
export interface Metadata {
  sha256: string;
  size: number;
  mime: string;
}

export function validateFile(meta: Metadata, limit = 1024 ** 3) {
  check(
    meta &&
      typeof meta.sha256 === "string" &&
      /^[0-9a-f]{64}$/.test(meta.sha256) &&
      Number.isSafeInteger(meta.size) &&
      meta.size >= 0 &&
      meta.size <= limit &&
      typeof meta.mime === "string" &&
      meta.mime.length <= 255 &&
      !/[\r\n\0]/.test(meta.mime),
    "INVALID_FILE",
  );
}
export async function inspect(
  path: string,
  mime: string,
  signal: AbortSignal,
  limit = 1024 ** 3,
): Promise<Metadata> {
  const stat = statSync(path);
  check(stat.isFile() && stat.size <= limit, "INVALID_FILE");
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(path, { signal })) {
    size += chunk.length;
    check(size <= stat.size, "FILE_CHANGED");
    hash.update(chunk);
  }
  check(stat.size === size, "FILE_CHANGED");
  return { size, sha256: hash.digest("hex"), mime };
}
export function chunk(path: string, offset: number, size: number) {
  check(Number.isSafeInteger(offset) && offset >= 0 && offset < size && offset % block === 0);
  const bytes = Buffer.alloc(Math.min(block, size - offset));
  const fd = openSync(path, "r");
  try {
    check(readSync(fd, bytes, 0, bytes.length, offset) === bytes.length, "FILE_CHANGED");
    return bytes;
  } finally {
    closeSync(fd);
  }
}

// One bounded staging slot per peer and direction. A retry trusts neither a saved
// offset nor a partial file: re-read complete blocks against their saved digests.
export class Stage {
  readonly path: string;
  private hashes: string;
  offset = 0;
  constructor(
    dir: string,
    readonly meta: Metadata,
    limit?: number,
  ) {
    validateFile(meta, limit);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.path = join(dir, "partial");
    this.hashes = join(dir, "hashes");
    const old = read<Metadata>(dir, "file.json");
    if (
      old?.sha256 !== meta.sha256 ||
      old.size !== meta.size ||
      !existsSync(this.path) ||
      !existsSync(this.hashes)
    ) {
      writeFileSync(this.path, "", { mode: 0o600 });
      writeFileSync(this.hashes, "", { mode: 0o600 });
      save(dir, "file.json", meta);
      return;
    }
    const available = statSync(this.path).size;
    const fd = openSync(this.hashes, "r");
    const hash = Buffer.alloc(32);
    let count = 0;
    try {
      while (this.offset < meta.size && available >= Math.min(this.offset + block, meta.size)) {
        if (readSync(fd, hash, 0, 32, count * 32) !== 32) break;
        const bytes = chunk(this.path, this.offset, meta.size);
        if (hash.toString("hex") !== digest(bytes)) break;
        this.offset += bytes.length;
        count++;
      }
    } finally {
      closeSync(fd);
    }
    truncateSync(this.path, this.offset);
    truncateSync(this.hashes, count * 32);
  }

  append(offset: number, hash: string, bytes: Buffer) {
    check(
      offset === this.offset &&
        bytes.length > 0 &&
        bytes.length === Math.min(block, this.meta.size - offset) &&
        digest(bytes) === hash,
      "INVALID_CHUNK",
    );
    appendFileSync(this.path, bytes);
    appendFileSync(this.hashes, Buffer.from(hash, "hex"));
    this.offset += bytes.length;
    return this.offset;
  }

  async verify(signal: AbortSignal) {
    check(this.offset === this.meta.size, "INCOMPLETE_TRANSFER");
    const actual = await inspect(this.path, this.meta.mime, signal, this.meta.size);
    if (actual.size !== this.meta.size || actual.sha256 !== this.meta.sha256) {
      truncateSync(this.path, 0);
      truncateSync(this.hashes, 0);
      this.offset = 0;
      check(false, "DIGEST_MISMATCH");
    }
    return { ...this.meta, path: this.path };
  }
}
