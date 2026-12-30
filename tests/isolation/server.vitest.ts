import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  packageInteractiveDirectory,
  packageInteractiveHTML,
  rawArtifactHeaders,
} from "../../src/isolation/server";

let tmp: string;
let root: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "wedjat-prototype-"));
  root = join(tmp, "export");
  await mkdir(root);
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

it("packages only referenced files and resolves nested CSS from its own directory", async () => {
  await mkdir(join(root, "styles"));
  await writeFile(
    join(root, "index.html"),
    `<link rel="stylesheet" href="styles/theme.css">
    <img src="./logo%20dark.png?t=1"><span style="background:url('./logo%20dark.png')"></span>`,
  );
  await writeFile(join(root, "logo dark.png"), "image");
  await writeFile(join(root, "styles/theme.css"), '@font-face{src:url("../icon.woff2?#v")}');
  await writeFile(join(root, "icon.woff2"), "font");
  await writeFile(join(root, "unrelated.txt"), "unpublished");
  const html = await packageInteractiveDirectory(root);
  expect(html).toContain("data:font/woff2;base64,Zm9udA==");
  expect(html.match(/data:image\/png;base64,aW1hZ2U=/g)).toHaveLength(2);
  expect(html).not.toContain("unpublished");
  expect(html).not.toContain(tmp);
});

it.each([
  "../private.png",
  "%2e%2e%2fprivate.png",
  "/absolute.png",
  "..%5cprivate.png",
  "file:///private.png",
  "https://example.invalid/remote.png",
  "//example.invalid/remote.png",
  ".hidden.png",
])("denies a resource outside the public export — %s", async (path) => {
  await writeFile(join(tmp, "private.png"), "private");
  await writeFile(join(root, ".hidden.png"), "private");
  await writeFile(join(root, "index.html"), `<img src="${path}">`);
  await expect(packageInteractiveDirectory(root)).rejects.toThrow(/relative|outside/);
});

it("checks entry, linked directories, symlinked assets and hard links", async () => {
  await writeFile(join(tmp, "private.html"), "private");
  await writeFile(join(tmp, "private.png"), "private");
  await expect(packageInteractiveDirectory(root, "../private.html")).rejects.toThrow("outside");
  await symlink(tmp, join(root, "subdir"));
  await symlink(join(tmp, "private.png"), join(root, "sym.png"));
  await link(join(tmp, "private.png"), join(root, "hard.png"));
  for (const src of ["subdir/private.png", "sym.png", "hard.png"]) {
    await writeFile(join(root, "index.html"), `<img src="${src}">`);
    await expect(packageInteractiveDirectory(root)).rejects.toThrow(/linked/i);
  }
});

it("limits read size, repeated resources and unsupported imports", async () => {
  await writeFile(join(root, "file.png"), Buffer.alloc(8 * 1024 * 1024));
  await writeFile(join(root, "index.html"), '<img src="file.png">');
  await expect(packageInteractiveDirectory(root)).rejects.toThrow("8 MiB");
  await writeFile(join(root, "file.png"), "small");
  await writeFile(join(root, "index.html"), '<img src="file.png">'.repeat(256));
  await expect(packageInteractiveDirectory(root)).rejects.toThrow("Too many");
  await writeFile(join(root, "index.html"), '<style>@import "x.css";</style>');
  await expect(packageInteractiveDirectory(root)).rejects.toThrow("Bundle CSS imports");
});

it("serves passive media inline and treats all other types as opaque downloads", () => {
  expect(rawArtifactHeaders("video/mp4").get("content-disposition")).toBe("inline");
  for (const mime of [
    "text/html;charset=utf-8",
    "image/svg+xml",
    "text/javascript",
    "application/xml",
    "image/png\r\nX: y",
  ]) {
    const headers = rawArtifactHeaders(mime);
    expect(headers.get("content-disposition")).toMatch(/^attachment/);
    expect(headers.get("content-type")).toBe("application/octet-stream");
    expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(headers.get("cache-control")).toContain("no-store");
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  }
});

it("leaves classic HTML untouched and wraps inline exports without reading neighboring files", async () => {
  const classic = "<!-- module --><script>window.count=1</script>";
  expect(await packageInteractiveHTML(classic)).toBe(classic);
  const inline = "<div>Original</div><script type=module>export const value = 42;</script>";
  const packaged = await packageInteractiveHTML(inline);
  expect(packaged).toMatch(/^<div>Original<\/div><script src="data:text\/javascript;base64,/);
  expect(Buffer.from(packaged.split("base64,")[1].split('"')[0], "base64").toString()).toContain(
    "exports.value",
  );
  await expect(
    packageInteractiveHTML('<script type=module>import "./sibling.js"</script>'),
  ).rejects.toThrow("directory");
  await expect(
    packageInteractiveHTML('<script type=module src="sibling.js"></script>'),
  ).rejects.toThrow("directory");
});

it("confines each transitive module and rejects package, remote and dynamic resolution", async () => {
  await mkdir(join(root, "sub"));
  await writeFile(join(root, "index.html"), '<script type=module src="sub/app.js"></script>');
  await writeFile(join(root, "sub/app.js"), 'export * from "./nested.mjs"');
  await writeFile(join(tmp, "secret.js"), "throw Error('must never execute')");
  await symlink(join(tmp, "secret.js"), join(root, "sub/link.js"));
  for (const statement of [
    'import "../../secret.js"',
    'import "./%2e%2e/%2e%2e/secret.js"',
    'import "./link.js"',
    'import "../.private.js"',
    'import "https://example.invalid/x.js"',
    'import "pkg"',
    'import("next.js")',
    'import "./asset.css"',
  ]) {
    await writeFile(join(root, "sub/nested.mjs"), statement);
    await expect(packageInteractiveDirectory(root)).rejects.toThrow(
      /outside|relative|linked|unsupported/i,
    );
  }
  await writeFile(
    join(root, "sub/nested.mjs"),
    'throw Error("never execute at publication"); export const a=1;',
  );
  const packaged = await packageInteractiveDirectory(root);
  expect(packaged).toContain("data:text/javascript;base64,");
  expect(packaged).not.toContain(tmp);
});
