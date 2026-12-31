import { dirname, basename } from "node:path";
import { realpathSync } from "node:fs";
import { version } from "../../package.json";

export const updateUsage = "wedjat update [--check]";

export async function update(option: string | undefined, rest: string[]) {
  if (!rest.length && (option === "-h" || option === "--help"))
    return console.log(
      updateUsage +
        "\nCheck the latest release with --check. Without it, update the active installer-managed binary.",
    );
  if (rest.length || (option !== undefined && option !== "--check")) throw new Error(updateUsage);

  const compiled = import.meta.dir.startsWith("/$bunfs/");
  const executable = realpathSync(process.execPath);
  const store = dirname(executable);
  if (!option && (!compiled || basename(store) !== ".wedjat"))
    throw new Error(
      "This copy is unmanaged. Install the release separately with https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md",
    );

  // Use the installer embedded at build time, never a remote shell script.
  const installer = compiled ? "/install.sh" : "/../../scripts/install.sh";
  const script = await Bun.file(import.meta.dir + installer).text();
  const args = option ? ["--check", version] : ["--update", version, executable];
  const child = Bun.spawn(["/bin/sh", "-c", script, updateUsage, ...args], {
    env: { ...process.env, WEDJAT_BIN_DIR: dirname(store) },
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exitCode = await child.exited;
}
