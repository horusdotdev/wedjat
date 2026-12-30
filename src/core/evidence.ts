import type { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import type { Asset, Principal } from "../contracts";
import {
  allowed,
  AuthorityError,
  conflict,
  fail,
  mimeType,
  missing,
  parse,
  requireRole,
} from "./validation";

const limit = 2 * 1024 ** 3;
export class Evidence {
  private folder: string;
  constructor(
    private sql: Database,
    dir: string,
  ) {
    this.folder = join(dir, "assets");
    mkdirSync(this.folder, { mode: 0o700, recursive: true });
  }
  put(actor: Principal, source: Uint8Array | string, mime: string): Asset {
    requireRole(actor, "publish");
    mime = parse(mimeType, mime);
    const tmp = join(this.folder, "." + randomUUID());
    const hash = createHash("sha256");
    let size = 0;
    try {
      const out = openSync(tmp, "wx", 0o600);
      try {
        const append = (input: Uint8Array) => {
          size += input.byteLength;
          if (size > limit)
            throw new AuthorityError(413, "too_large", "Maximum artifact size is 2 GiB.");
          hash.update(input);
          for (let offset = 0; offset < input.byteLength;) {
            const written = writeSync(out, input, offset, input.byteLength - offset);
            if (!written) throw new Error("Artifact write failed");
            offset += written;
          }
        };
        if (typeof source === "string") {
          if (!statSync(source).isFile()) fail("Expected a regular file.");
          const file = openSync(source, "r");
          try {
            if (!fstatSync(file).isFile()) fail("Expected a regular file.");
            const buf = Buffer.allocUnsafe(256 * 1024);
            for (let len; (len = readSync(file, buf, 0, buf.length, null)) > 0;)
              append(buf.subarray(0, len));
          } finally {
            closeSync(file);
          }
        } else append(source);
        fsyncSync(out);
      } finally {
        closeSync(out);
      }
      const id = hash.digest("hex"),
        dest = join(this.folder, id);
      const existing = this.lookup(id);
      if (existing && existing.mime !== mime)
        conflict("These bytes already have a different media type.");
      if (!existing || statSync(dest, { throwIfNoEntry: false })?.size !== size) {
        renameSync(tmp, dest);
        // Persist the directory entry before any publication can reference the file.
        const folder = openSync(this.folder, "r");
        try {
          fsyncSync(folder);
        } finally {
          closeSync(folder);
        }
      }
      this.sql
        .transaction(() => {
          this.sql.run("INSERT OR IGNORE INTO assets VALUES(?,?,?)", [id, mime, size]);
          this.sql.run("INSERT OR IGNORE INTO asset_owners VALUES(?,?)", [id, actor.author]);
        })
        .immediate();
      return { id, mime, size };
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  private lookup(id: string) {
    return this.sql.query<Asset, [string]>("SELECT * FROM assets WHERE id=?").get(id);
  }

  resolve(actor: Principal, id: string) {
    if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id)) missing("Asset");
    const asset = this.lookup(id);
    const canReadPublished =
      actor.roles.includes("view") &&
      (!actor.itemIds
        ? this.sql.query("SELECT 1 FROM evidence WHERE asset=? LIMIT 1").get(id)
        : this.sql
            .query<{ item: string }, [string]>("SELECT item FROM evidence WHERE asset=?")
            .all(id)
            .some((row) => allowed(actor, row.item)));
    const owns =
      actor.roles.includes("publish") &&
      this.sql.query("SELECT 1 FROM asset_owners WHERE asset=? AND author=?").get(id, actor.author);
    if (!asset || !(owns || canReadPublished)) missing("Asset");
    const path = join(this.folder, id);
    if (statSync(path, { throwIfNoEntry: false })?.size !== asset.size) missing("Artifact bytes");
    return { ...asset, path };
  }

  link(actor: Principal, itemId: string, ref: Asset) {
    const asset = this.resolve(actor, ref.id);
    if (asset.size !== ref.size || asset.mime !== ref.mime) fail("Artifact metadata mismatch.");
    this.sql.run("INSERT OR IGNORE INTO evidence VALUES(?,?)", [ref.id, itemId]);
  }
}
