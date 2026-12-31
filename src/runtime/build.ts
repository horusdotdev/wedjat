import ts from "typescript";
import { execFileSync } from "node:child_process";
import { renameSync, writeFileSync, readFileSync } from "node:fs";

// Build in the output directory so a failed compile never clobbers the running executable.
const contracts = readFileSync("src/contracts.ts", "utf8");
function declarations(file: string, include?: string[]) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  return source.statements
    .flatMap((stmt) => {
      if (!ts.isInterfaceDeclaration(stmt) && !ts.isTypeAliasDeclaration(stmt)) return [];
      if (include && !include.includes(stmt.name.text)) return [];
      return [stmt.getFullText(source)];
    })
    .join("\n");
}
const signals = declarations("src/peer/types.ts", [
  "Signal",
  "PeerOffer",
  "PeerAnswer",
  "PeerStatus",
]);
const api = declarations("src/runtime/api.ts");
writeFileSync(
  "dist/wedjat.d.ts",
  contracts + "\n" + signals + "\n" + api + "\nexport declare const wedjat: Wedjat\n",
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
    "--asset",
    "docs/agents",
    "--asset",
    "scripts/install.sh",
    "--asset",
    "skills/wedjat/scripts/reviewer-link.js",
    "--asset",
    "skills/wedjat/scripts/watch-feedback.js",
    "--asset",
    "examples/product-concepts.js",
    "--asset",
    "examples/assets",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    "--outfile",
    temporary,
  ],
  { stdio: "inherit" },
);
renameSync(temporary, "dist/wedjat");
