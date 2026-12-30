import { Database } from "bun:sqlite";
import { runScript } from "../../src/runtime/script.ts";

const db = new Database("data.sqlite", { create: true });
db.exec("CREATE TABLE IF NOT EXISTS notes(text TEXT NOT NULL)");
const source = await (Bun.argv[2] ? Bun.file(Bun.argv[2]) : Bun.stdin).text();
const result = await runScript(source, {
  db,
  assets: Object.fromEntries(
    await Promise.all(
      (Bun.embeddedFiles as File[]).map(async (file) => [file.name, (await file.text()).length]),
    ),
  ),
});
db.close();
console.log(JSON.stringify(result));
