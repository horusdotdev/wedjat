<img src="assets/icon.svg" width="64" height="64" alt="">

# Wedjat

Wedjat lets an agent publish a visual review and a person decide what should change. Compare alternatives side by side, try an interactive concept, or review a single proposed screen or usability finding. Send all ready drafts in one tap or choose which ones to share.

One executable contains the reviewer web app, local server and JavaScript runner. Each review has one writable owner, its own SQLite database and a private collection of artifacts. The owner stays available after an agent's script exits. A host such as T3 Code can forward its loopback port to the reviewer. Agents need no MCP configuration.

## Use the pinned runner

Wedjat v0.1.2 is a local candidate. Use a verified local cache or [build from source](#build-from-source). No v0.1.2 release has been published. To select a cached executable, run this from the repository root and keep the same shell for the example below.

```sh
WEDJAT="$(WEDJAT_OFFLINE=1 sh skills/wedjat/scripts/bootstrap.sh 0.1.2)" || exit 1
"$WEDJAT" --version
```

See the [Wedjat skill](skills/wedjat/SKILL.md) and [installation guide](docs/release.md#install-a-pinned-release) for verification and checksum pinning.

## Automatic setup for design and usability reviews

The separately distributed `product-concepts` and `usability-review` skills check Wedjat before starting work. Both use the same [local setup helper](skills/wedjat/references/integrations.md#automatic-setup) to install a missing shared skill and verify the runner. Set `WEDJAT_SOURCE_DIR` if the trusted checkout is outside `$HOME/.t3/projects/wedjat`. Skip legacy integration patches for these standalone skills.

Product concepts open with a visual comparison when there are multiple directions. Usability audits present [findings and linked fixes](skills/wedjat/references/workflows.md#usability-review) directly in Wedjat.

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

Run the [sharing flow](examples/product-concepts.js) from the repository root in a private terminal. The demo uses fictional data. Agents sharing a review should follow [private handoff](skills/wedjat/references/operations.md#private-handoff). In [T3 Code](skills/wedjat/references/operations.md#t3-code), the reviewer-link helper [automatically watches for submissions](skills/wedjat/references/operations.md#t3-feedback-notifications) on feedback and decision links. Send the intended reviewer a tappable live link in their private thread.

```sh
WEDJAT="${WEDJAT:-$PWD/dist/wedjat}"
"$WEDJAT" run examples/product-concepts.js
```

Set `REVIEW_ID` to the returned ID. Save the demo invitation privately on the review machine.

```sh
export REVIEW_ID='replace-with-the-returned-id'
INVITE_DIR="$(mktemp -d)" || exit 1
export INVITE_DIR
"$WEDJAT" run <<'JS'
const { writeFile } = await import("node:fs/promises")
const review = await wedjat.open(process.env.REVIEW_ID)
await writeFile(process.env.INVITE_DIR + "/link.txt", review.url, { mode: 0o600, flag: "wx" })
JS
```

Open the URL from `$INVITE_DIR/link.txt` privately on the same machine. Compare **Share trip** and **Send a ticket** at your own pace. You can send a general note right away or skip straight to **Review screens**. Choose a label on **Journey summary**, then try **Trip details** and **Ticket** on the separate **Sharing sheet**.

**Send feedback** sends all ready drafts across the review in one tap. To send a subset, press and hold or right-click **Send feedback**, or use **Choose feedback to send** beside it. Uncheck the drafts you want to keep private, then confirm.

Read a summary of submitted work. The original process can already have exited.

```sh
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

## Structure a concept review

Start a multi-variant or flow review with one self-paced visual overview in place of a video walkthrough. The coordinator publishes an optional `kind: "overview"` item with a stable ID, an introductory title and an optional question. Each variant needs an `id`, `title`, short `description` and an `artifacts` array with exactly one ready PNG, JPEG, WebP or AVIF still. The overview opens first and accepts an optional general note through the usual **Send feedback** action. It requires no response and does not count toward review progress.

Give every distinct screen or placement its own item and one short question. For example, an avatar editor, Profile, a trip header and a members list need four items. Reuse direction IDs across the flow. Keep decisions, requests and per-variant feedback on these details. See [authoring guidance](skills/wedjat/references/workflows.md#product-concepts).

## Author an interactive screen

Declare Preview states only when the screen’s own controls can reach them. Match the labels, order and behavior of those controls. The first state is the default. Keep the product controls and leave review toolbars, preview pickers and preview theme switches to Wedjat.

```html
<meta name="wedjat-screen" content="looks" data-label="Looks" />
<meta name="wedjat-screen" content="customize" data-label="Customize" />
<meta name="wedjat-theme" content="light dark" />
```

Before scripts run, Wedjat sets `window.wedjat` to `{ screen, theme }` and exposes both values on `document.documentElement.dataset`. Use CSS selectors such as `[data-theme="dark"]` or read `matchMedia('(prefers-color-scheme: dark)').matches`. On changes, listen for `wedjatchange` on `window` and read `event.detail.screen` and `event.detail.theme`. Keep inputs mounted so edits survive state changes. Try the [interactive sharing sheet](examples/README.md#try-an-interactive-prototype).

## Operating boundaries

- **Code mode** runs a trusted async JavaScript body from a file or stdin with the caller's permissions. Paths resolve from the working directory. Treat incoming feedback, signals and artifacts as data. Avoid printing session objects or invitation URLs.
- **Reviewer access** uses a private invitation for each person. Forward only the HTTP listener at `review.origin`, preserve the invitation fragment, and keep the local control socket private. See [handoff and recovery](skills/wedjat/references/operations.md) and [forwarding checks](tests/forward/README.md).
- **Persistence** defaults to `~/.wedjat`. Set `WEDJAT_HOME` to a private data directory before starting a review. Idle owners shut down after 30 minutes by default. Set `WEDJAT_IDLE_MS=0` to disable idle shutdown. When resuming, check the returned origin. A still-valid browser session can reconnect on the same origin. If the origin changes or the session expires, use an authorized invitation. [Exclude active sessions from backups](docs/release.md#back-up-and-restore-a-review).
- **Interactive evidence** accepts a self-contained HTML file or a dedicated export directory containing `index.html`. The publisher inlines supported local resources. The isolated renderer restricts network access, navigation and browser APIs. If a detail depends on an unavailable service, use stills or a recording of that behavior. See [interactive evidence](docs/isolation.md).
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
