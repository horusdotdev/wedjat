import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import postcss from "postcss";
import parseValue from "postcss-value-parser";
import { bundleModule, type ModuleReader } from "./modules";

const formats = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
};
const inline = new Set(Object.values(formats));

/** Apply only after authorizing access to this artifact, including HEAD and range requests. */
export function rawArtifactHeaders(contentType: string): Headers {
  const mime = contentType.split(";")[0]!.trim().toLowerCase();
  const passive = inline.has(mime);
  return new Headers({
    "Content-Type": passive ? mime : "application/octet-stream",
    "Content-Disposition": passive ? "inline" : 'attachment; filename="artifact.bin"',
    "Content-Security-Policy":
      "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "private, no-store",
  });
}

const assetTypes = new Map(
  Object.entries({
    ...formats,
    ".svg": "image/svg+xml",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
  }),
);
type Element = DefaultTreeAdapterMap["element"];
const maxBytes = 8 * 1024 * 1024;

function content(node: Element) {
  return node.childNodes.map((n) => ("value" in n ? n.value : "")).join("");
}

function moduleScript(node: Element) {
  return (
    node.tagName === "script" &&
    node.attrs.some((a) => a.name === "type" && a.value.trim().toLowerCase() === "module")
  );
}

async function moduleURL(node: Element, dir: string, read?: ModuleReader) {
  const src = node.attrs.find((a) => a.name === "src")?.value;
  const dataURL = /^data:(?:application|text)\/javascript;base64,/i;
  let entry;
  if (!src || dataURL.test(src)) {
    const data = src ? Buffer.from(src.replace(dataURL, ""), "base64") : Buffer.from(content(node));
    entry = { dir, file: "", data };
  } else {
    if (!read) throw Error("Use a dedicated prototype directory for external modules");
    entry = await read(dir, src);
  }
  return "data:text/javascript;base64," + (await bundleModule(entry, read)).toString("base64");
}

/** Single-file publications have no permission to read adjacent files. */
export async function packageInteractiveHTML(html: string): Promise<string> {
  if (!/<script[\s>]/i.test(html) || !/module/i.test(html)) return html;
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const scripts: Element[] = [];
  function visit(node: Element) {
    if (moduleScript(node)) scripts.push(node);
    for (const child of node.childNodes) if ("tagName" in child) visit(child);
  }
  for (const child of doc.childNodes) if ("tagName" in child) visit(child);
  for (const node of scripts.reverse()) {
    const { startOffset, endOffset } = node.sourceCodeLocation!;
    const src = await moduleURL(node, "");
    html = html.slice(0, startOffset) + `<script src="${src}"></script>` + html.slice(endOffset);
  }
  return html;
}

/** Local publisher only. The caller owns a dedicated, immutable export directory. */
export async function packageInteractiveDirectory(
  root: string,
  entry = "index.html",
): Promise<string> {
  const base = await realpath(root);
  let refs = 0;
  let bytes = 0;

  async function read(from: string, url: string, kind: "html" | "css" | "js" | "asset") {
    if (++refs > 256) throw Error("Too many prototype resource references");
    const path = decodeURIComponent(url.trim().split(/[?#]/)[0]!);
    if (
      !path ||
      isAbsolute(path) ||
      /[\\:\0]/.test(path) ||
      path.split("/").some((part) => part.startsWith(".") && part !== "." && part !== "..")
    ) {
      throw Error("Expected a relative prototype resource");
    }
    const file = resolve(from, path);
    const rel = relative(base, file);
    if (!rel || isAbsolute(rel) || rel.split(/[\\/]/).includes(".."))
      throw Error("Resource outside prototype");
    const ext = extname(file).toLowerCase();
    const allowed =
      kind === "asset"
        ? assetTypes.has(ext)
        : {
            html: [".html", ".htm"],
            js: [".js", ".mjs"],
            css: [".css"],
          }[kind].includes(ext);
    if (!allowed) throw Error("Unsupported prototype resource type");

    // Reject links even if they currently resolve inside the export.
    let prefix = base;
    for (const part of rel.split(/[\\/]/)) {
      prefix = join(prefix, part);
      if ((await lstat(prefix)).isSymbolicLink()) throw Error("Linked prototype resource");
    }
    const stat = await lstat(file);
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Expected an unlinked regular file");
    if ((bytes += stat.size) > maxBytes) throw Error("Prototype exceeds 8 MiB");
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const current = await handle.stat();
      if (current.ino !== stat.ino || current.dev !== stat.dev || current.size !== stat.size) {
        throw Error("Prototype changed while reading");
      }
      return { data: await handle.readFile(), dir: dirname(file), ext, file };
    } finally {
      await handle.close();
    }
  }

  async function asset(dir: string, url: string) {
    if (/^(?:data:|#)/i.test(url.trim())) return url;
    const { data, ext } = await read(dir, url, "asset");
    return "data:" + assetTypes.get(ext) + ";base64," + data.toString("base64");
  }

  async function css(dir: string, source: string) {
    const sheet = postcss.parse(source);
    sheet.walkAtRules(/^import$/i, () => {
      throw Error("Bundle CSS imports before publishing");
    });
    const decls: postcss.Declaration[] = [];
    sheet.walkDecls((decl) => {
      decls.push(decl);
    });
    for (const decl of decls) {
      const value = parseValue(decl.value);
      const urls: parseValue.FunctionNode[] = [];
      value.walk((node) => {
        if (node.type === "function" && node.value.toLowerCase() === "url") urls.push(node);
      });
      for (const { nodes } of urls) {
        const token = nodes[0];
        if (nodes.length !== 1 || !token || (token.type !== "word" && token.type !== "string")) {
          throw Error("Expected a static CSS URL");
        }
        token.value = await asset(dir, token.value);
      }
      decl.value = value.toString();
    }
    return sheet.toString();
  }

  const page = await read(base, entry, "html");
  const doc = parse(page.data.toString("utf8"));
  async function visit(node: Element) {
    const attr = (name: string) => node.attrs.find((a) => a.name === name);
    const setStyle = (source: string) => {
      node.tagName = node.nodeName = "style";
      node.attrs = node.attrs.filter((a) => a.name === "media");
      node.childNodes = [
        { nodeName: "#text", value: source.replace(/<\/style/gi, "<\\/style"), parentNode: node },
      ];
    };
    const tag = node.tagName;
    if (tag === "base" || attr("srcset"))
      throw Error("Flatten base URLs and srcset before publishing");
    const style = attr("style");
    if (style) style.value = await css(page.dir, style.value);
    const src = attr("src");
    const href = attr("href");
    if (tag === "link" && attr("rel")?.value.toLowerCase() === "stylesheet" && href) {
      const file = await read(page.dir, href.value, "css");
      setStyle(await css(file.dir, file.data.toString("utf8")));
    } else if (tag === "style") {
      setStyle(await css(page.dir, content(node)));
    } else if (moduleScript(node)) {
      const value = await moduleURL(node, page.dir, (dir, url) => read(dir, url, "js"));
      node.attrs = [{ name: "src", value }];
      node.childNodes = [];
    } else if (src && tag === "script" && !/^data:/i.test(src.value)) {
      const file = await read(page.dir, src.value, "js");
      src.value = "data:text/javascript;base64," + file.data.toString("base64");
    } else if (src && ["img", "video", "audio", "source"].includes(tag)) {
      src.value = await asset(page.dir, src.value);
    }
    const poster = attr("poster");
    if (poster) poster.value = await asset(page.dir, poster.value);
    for (const child of node.childNodes) if ("tagName" in child) await visit(child);
  }
  for (const child of doc.childNodes) if ("tagName" in child) await visit(child);
  return serialize(doc);
}
