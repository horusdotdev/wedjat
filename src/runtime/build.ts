import { execFileSync } from "node:child_process";
import { renameSync, writeFileSync, readFileSync } from "node:fs";

// Build in the output directory so a failed compile never clobbers the running executable.
const contracts = readFileSync("src/contracts.ts", "utf8");
const api = readFileSync("src/runtime/api.ts", "utf8").replace(
  /^import type [\s\S]*?from ['"][^'"]+['"];?/,
  "",
);
writeFileSync(
  "dist/wedjat.d.ts",
  contracts + "\n" + api + "\nexport declare const wedjat: Wedjat\n",
);
const temporary = "dist/wedjat-" + process.pid;
execFileSync(
  process.execPath,
  [
    "build",
    "--compile",
    "src/runtime/cli.ts",
    "--asset",
    "dist/web",
    "--asset",
    "dist/wedjat.d.ts",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    "--outfile",
    temporary,
  ],
  { stdio: "inherit" },
);
renameSync(temporary, "dist/wedjat");
