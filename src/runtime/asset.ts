import { lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Asset } from "../contracts";
import type { LocalAsset } from "./api";

/** Package directories on the producer's machine. No source paths travel to peers. */
export async function withLocalAsset(
  source: LocalAsset,
  upload: (path: string, mime: string) => Promise<Asset>,
): Promise<Asset> {
  if (typeof source !== "string" && "id" in source)
    return { id: source.id, size: source.size, mime: source.mime };
  const path = resolve(typeof source === "string" ? source : source.path);
  const mime = typeof source === "string" ? undefined : source.mime;
  const stats = await lstat(path);
  let html: string;
  if (stats.isFile()) {
    const type = mime ?? Bun.file(path).type.split(";")[0];
    if (type !== "text/html") return upload(path, type);
    const { packageInteractiveHTML } = await import("../isolation/server");
    const original = await Bun.file(path).text();
    html = await packageInteractiveHTML(original);
    if (html === original) return upload(path, type);
  } else {
    if (!stats.isDirectory() || (mime && mime !== "text/html"))
      throw new Error("Provide a regular file or a dedicated interactive HTML directory.");
    const { packageInteractiveDirectory } = await import("../isolation/server");
    html = await packageInteractiveDirectory(path);
  }
  const staging = await mkdtemp(join(tmpdir(), "wedjat-export-"));
  try {
    const file = join(staging, "index.html");
    await writeFile(file, html, { mode: 0o600 });
    return await upload(file, "text/html");
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
