import { parse } from "es-module-lexer/js";
import { transform } from "sucrase";

export type ModuleFile = { data: Buffer; file: string; dir: string };
export type ModuleReader = (dir: string, url: string) => Promise<ModuleFile>;

// No resolver, plugins, project configuration or evaluation at publication.
// The only way to obtain another source is the packager's bounded file reader.
export async function bundleModule(entry: ModuleFile, read?: ModuleReader) {
  const ids = new Map<string, number>();
  const factories: string[] = [];
  async function visit({ file, data, dir }: ModuleFile): Promise<number> {
    const known = ids.get(file);
    if (known !== undefined) return known;
    const id = ids.size;
    ids.set(file, id);
    const source = data.toString("utf8");
    const [imports] = parse(source);
    let code = "";
    let offset = 0;
    for (const specifier of imports) {
      const { t, n, s, e } = specifier;
      if (!read || t !== 1 || !n || !/^\.\.?\//.test(n)) {
        throw Error("Use static relative imports in a dedicated prototype directory");
      }
      const dependency = await visit(await read(dir, n));
      code += source.slice(offset, s) + dependency;
      offset = e;
    }
    const result = transform(code + source.slice(offset), {
      transforms: ["imports"],
      disableESTransforms: true,
    });
    factories[id] = `function(require, exports) {\n${result.code}\n}`;
    return id;
  }
  await visit(entry);
  return Buffer.from(`(() => {
    const factories = [${factories.join(",\n")}];
    const cache = [];
    function load(id) {
      if (!cache[id]) {
        const run = factories[id];
        const exports = cache[id] = {};
        run(load, exports);
      }
      return cache[id];
    }
    load(0);
  })();`);
}
