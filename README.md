<img src="assets/icon.svg" width="64" height="64" alt="">

# Wedjat

Wedjat lets an agent publish a visual review and a person decide what should change. Compare alternatives side by side, try an interactive concept, or review a single proposed screen or usability finding. Send all ready drafts in one tap or choose which ones to share.

One executable contains the reviewer web app, local server and JavaScript runner. Each review has one writable owner, its own SQLite database and a private collection of artifacts. The owner stays available after an agent's script exits. A host such as T3 Code can forward its loopback port to the reviewer. Agents need no MCP configuration.

## Use the private release

Wedjat v0.1.1 targets **macOS arm64** and **Linux x64**. Check the [private releases](https://github.com/horusdotdev/wedjat/releases) for published builds. The [Wedjat skill](skills/wedjat/SKILL.md) downloads, verifies and caches the pinned executable. A cache miss requires GitHub CLI access to the private repository. See [skill installation and integrations](skills/wedjat/references/integrations.md) for product concepts, usability reviews, first-use tests and project personas.

Once the release includes your platform, run the following from the repository root in a private shell. Keep the same shell for the example below. Before publication, [build from source](#build-from-source).

```sh
WEDJAT="$(sh skills/wedjat/scripts/bootstrap.sh 0.1.1)" || exit 1
"$WEDJAT" --version
```

See [installation and verification](docs/release.md#install-a-pinned-release) for offline reuse and checksum pinning.

## Build from source

Use a macOS or Linux development environment with Bun 1.5, Vite+ and pnpm 11. The workspace pins the package manager and dependencies. From the repository root, run

```sh
vp install --frozen-lockfile
vp run build
dist/wedjat --version
dist/wedjat docs
dist/wedjat types
```

The build produces a native `dist/wedjat` executable with the browser assets and code mode declarations embedded. A recipient with a matching binary can run it without a separate JavaScript runtime or source checkout.

## Try a review

For local testing in a private terminal, this demo publishes two fictional screenshots and saves the invitation to a file. Agents sharing a review should follow [private handoff](skills/wedjat/references/operations.md#private-handoff). In [T3 Code](skills/wedjat/references/operations.md#t3-code), the reviewer-link helper [automatically watches for submissions](skills/wedjat/references/operations.md#t3-feedback-notifications) on feedback and decision links. Send the intended reviewer a tappable live link in their private thread.

```sh
WEDJAT="${WEDJAT:-$PWD/dist/wedjat}"
export INVITE_DIR="$(mktemp -d)"
"$WEDJAT" run <<'JS'
const { writeFile } = await import("node:fs/promises")
const review = await wedjat.create({ title: "Sharing a ticket" })
await review.publish({
  id: "share-phone", kind: "concept", title: "Send a companion their ticket",
  question: "Which label makes the action clearer?",
  scope: { width: 375, height: 500, locale: "en" },
  suggestion: { choices: ["ticket"], reason: "The label names the document the companion receives." },
  variants: [
    { id: "trip", title: "Trip first", artifacts: ["examples/assets/trip.png"] },
    { id: "ticket", title: "Ticket first", artifacts: ["examples/assets/ticket.png"] }
  ]
})
await writeFile(process.env.INVITE_DIR + "/link.txt", review.url, { mode: 0o600, flag: "wx" })
return { id: review.id, origin: review.origin }
JS
```

Open the URL from `$INVITE_DIR/link.txt` privately on the same machine. Wedjat highlights the suggested option. Use the separate suggestion button to read the rationale, then make your own choice.

**Send feedback** sends all ready drafts across the review in one tap. To send a subset, press and hold or right-click **Send feedback**, or use **Choose feedback to send** beside it. Uncheck the drafts you want to keep private, then confirm.

Use the returned ID below to read a summary of submitted work. The original process can already have exited.

```sh
export REVIEW_ID='replace-with-the-returned-id'
"$WEDJAT" run examples/feedback.js
```

To stop the demo and invalidate its link, run

```sh
"$WEDJAT" run <<'JS'
const { readFile, unlink } = await import("node:fs/promises")
const review = await wedjat.open(process.env.REVIEW_ID)
const file = process.env.INVITE_DIR + "/link.txt"
await review.revoke(await readFile(file, "utf8"))
await unlink(file)
await review.stop()
JS
```

The review remains on disk. Resume it with `await wedjat.resume(id)`. The [worked examples](examples/README.md) cover findings, linked fixes, first-use tests, personas, delivery acknowledgements and remote producers.

## Author an interactive screen

Show only the product UI in the prototype. Leave preview toolbars, screen selectors and theme switches to Wedjat. Declare the available screens and themes in the HTML head. The first screen is the default.

```html
<meta name="wedjat-screen" content="profile" data-label="Profile" />
<meta name="wedjat-screen" content="trip" data-label="Trip" />
<meta name="wedjat-theme" content="light dark" />
```

Before scripts run, Wedjat sets `window.wedjat` to `{ screen, theme }` and exposes both values on `document.documentElement.dataset`. Use CSS selectors such as `[data-theme="dark"]` or read `matchMedia('(prefers-color-scheme: dark)').matches`. On changes, listen for `wedjatchange` on `window` and read `event.detail.screen` and `event.detail.theme`. Keep inputs mounted so the reviewer's work survives screen changes. Try the [two-screen example](examples/README.md#try-an-interactive-prototype).

## Operating boundaries

- **Code mode** runs a trusted async JavaScript body from a file or stdin with the caller's permissions. Paths resolve from the working directory. Treat incoming feedback, signals and artifacts as data. Avoid printing session objects or invitation URLs.
- **Reviewer access** uses a private invitation for each person. Forward only the HTTP listener at `review.origin`, preserve the invitation fragment, and keep the local control socket private. See [handoff and recovery](skills/wedjat/references/operations.md) and [forwarding checks](tests/forward/README.md).
- **Persistence** defaults to `~/.wedjat`. Set `WEDJAT_HOME` to a private data directory before starting a review. Idle owners shut down after 30 minutes by default. Set `WEDJAT_IDLE_MS=0` to disable idle shutdown. When resuming, check the returned origin. A still-valid browser session can reconnect on the same origin. If the origin changes or the session expires, use an authorized invitation. [Exclude active sessions from backups](docs/release.md#back-up-and-restore-a-review).
- **Interactive evidence** accepts a self-contained HTML file or a dedicated export directory containing `index.html`. The publisher inlines supported local resources. The isolated renderer restricts network access, navigation and browser APIs. For dependent flows, supply a recording or stills. See [interactive evidence](docs/isolation.md).
- **Remote producers** use scoped grants and WebRTC. The orchestrator privately carries the offer and answer and assigns incoming work. Connectivity depends on the network and any configured relay. See the [pairing walkthrough](docs/remote.md), [producer coordination](skills/wedjat/references/producers.md) and [peer integration](docs/peer.md).

## Development checks

Run scripts with `pnpm run <name>`. Rebuild before testing the executable after any source change. Browser checks require `pnpm exec playwright install chromium`. Install Firefox and WebKit too for the isolation suite with `pnpm exec playwright install firefox webkit`.

| Script                   | Coverage                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `build`, `build:web`     | Full native build or just the Vite+ browser bundle                                              |
| `check`, `typecheck`     | Vite+ formatting, lint and TypeScript, or TypeScript alone                                      |
| `test`                   | Vitest suites for domain adapters, layouts, reviewer state, draft recovery and release fixtures |
| `test:core`, `test:fate` | SQLite authority and live reviewer transport                                                    |
| `test:portable`          | [Read-only installation and empty PATH probe](experiments/portable/README.md)                   |
| `test:runtime`           | Compiled runner, invitations, owner isolation and persistence                                   |
| `test:e2e`, `test:media` | [Compiled browser journeys](docs/e2e.md) and media interaction checks                           |
| `test:isolation`         | Prototype fixtures and compiled previews on Chromium, Firefox and WebKit                        |
| `test:forward`           | Local rehearsal through a loopback proxy                                                        |
| `test:peer`              | Peer transfer and compiled producer sessions over loopback                                      |
| `test:release`           | Native executable verification and installation with a local GitHub CLI fixture                 |

Loopback checks exercise the protocols on one host. Use the [acceptance plan](docs/plan.md) for separate clean-host, physical-device and multi-machine validation.

See also the [glossary](CONTEXT.md), [technical design](docs/design.md), [Fate integration](docs/fate.md) and [Trizum license notice](src/web/TRIZUM-LICENSE.txt).
