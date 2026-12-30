import { version } from "../../package.json";
import { wedjat } from "./client";
import { runScript } from "./script";
const topics = [
  "setup",
  "product-concepts",
  "usability-review",
  "first-use-testing",
  "project-personas",
  "operations",
  "producers",
];
const usage = `Wedjat ${version}
  wedjat run [script.js]  Execute trusted local JavaScript, or read stdin
  wedjat serve ID         Own an existing review in the foreground
  wedjat types            Print the code mode TypeScript interface
  wedjat docs [topic]     Show examples or a built-in guide
  wedjat --version        Show the installed version`;

async function main([command, arg]: string[]) {
  switch (command) {
    case undefined:
    case "--help":
    case "-h":
      return console.log(usage);
    case "--version":
      return console.log(version);
    case "docs":
      if (arg !== undefined) {
        if (!topics.includes(arg))
          throw new Error("Unknown documentation topic. Choose " + topics.join(", ") + ".");
        const directory = import.meta.dir.startsWith("/$bunfs/") ? "agents" : "../../docs/agents";
        const guide = Bun.file(`${import.meta.dir}/${directory}/${arg}.md`);
        return Bun.write(Bun.stdout, await guide.text());
      }
      return console.log(
        usage +
          `

Built-in guides (wedjat docs <topic>):
  ${topics.join("\n  ")}

Scripts run with your user's permissions. Use an async function body with
top-level await and return a JSON result. Paths use the working directory.
Use wedjat types for the precise manifest and return shapes.

wedjat run <<'JS'
const r = await wedjat.create({title:'Sign in'})
await r.publish({
  id:'welcome',title:'Welcome',kind:'proposal',
  variants:[{id:'one',title:'Initial',artifacts:['./welcome.png']}]
})
return {id:r.id, origin:r.origin, url:r.url}
JS

Keep the invitation URL private. Forward only the HTTP port. Preserve the
fragment when replacing the origin. Each person should get their own
invitation from r.invite({author:'Name',access:'feedback'}).

For a first-use trial, give each participant a separate private link:
await r.participant({itemId:'welcome', revision:1, variantId:'one'})
Forward the origin and preserve /try#token=... exactly. The participant
sees only the selected HTML prototype or PNG, JPEG, WebP or AVIF still.
artifactIndex defaults to 0. Remove hints from the artifact itself.
Links expire in one hour by default (expiresAt in epoch ms, max 24 hours).
Use await r.revoke(url) to end access. Stopping the owner permanently
invalidates all participant links, even if the review is resumed.

wedjat run <<'JS'
const r = await wedjat.open('REVIEW_ID')
return r.feedback.wait({since:0, timeout:30000})
JS

For a self-contained prototype use a dedicated directory containing index.html
as the artifact. The publisher packages local assets into a single HTML file.

For a walkthrough the coordinator can publish one kind:'overview' item.
Use question for the introduction. Give each direction a description and
one ready artifact. Prefer a working HTML prototype. For static concepts
use a PNG, JPEG, WebP or AVIF still. Let people try the interaction as
soon as it opens. Any brief demonstration should yield to user input and
respect reduced motion. The overview opens first and accepts general
notes only. Publish each product screen as a separate review item.
Reserve Preview for states within that screen, such as a Customize tab.

For a remote producer, send a private offer from r.peers.invite({author,
itemIds}) through your orchestrator. Have the producer return the answer
from wedjat.peers.accept(offer). Pass that answer to r.peers.connect(answer).
The producer can then await (await wedjat.peers.open(offer.peerId)).ready().

Use parent with the observed revision number to update an existing item.
Use r.stop() to stop the session. Opening again resumes the same review.
WEDJAT_HOME defaults to ~/.wedjat. WEDJAT_IDLE_MS defaults to 1800000.`,
      );
    case "types":
      return console.log(await Bun.file(import.meta.dir + "/wedjat.d.ts").text());
    case "peer-daemon":
      return (await import("../link/daemon")).runPeer(arg ? [arg] : []);
    case "serve":
      if (!arg) throw new Error("Specify an existing review ID.");
      return console.log(JSON.stringify((await import("./owner")).serve(arg)));
    case "run": {
      const source = await (arg && arg !== "-" ? Bun.file(arg) : Bun.stdin).text();
      const value = await runScript(source, wedjat);
      if (value !== undefined) console.log(JSON.stringify(value));
      return;
    }
    default:
      throw new Error("Unknown command. Run wedjat --help.");
  }
}

try {
  await main(Bun.argv.slice(2));
} catch (e) {
  const error = e as Error & { code?: string; details?: unknown };
  console.error(JSON.stringify({ error: error.message, code: error.code, details: error.details }));
  process.exitCode = 1;
}
