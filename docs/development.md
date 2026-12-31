# Running Wedjat locally

One executable contains the reviewer web app, local server and JavaScript runner. Each review has one writable owner, its own SQLite database and a private collection of artifacts. The owner stays available after an agent's script exits. A host such as T3 Code can forward its loopback port to the reviewer. Agents need no MCP configuration.

## Use the pinned runner

Start with [agent setup](agents/setup.md). Wedjat builds and verifies a local executable from [source](https://github.com/horusdotdev/wedjat). No installed skill, GitHub login or published release is required.

For a fresh checkout on macOS or Linux, use Git, Python 3.9+, Bun, Vite+ (`vp`) and pnpm. If you already have the project, start at its root and skip the first two lines.

```sh
git clone https://github.com/horusdotdev/wedjat.git
cd wedjat
export WEDJAT_SOURCE_DIR="$PWD"
vp install --frozen-lockfile
WEDJAT="$(sh scripts/setup.sh)" || exit 1
export WEDJAT
"$WEDJAT" docs
"$WEDJAT" types
```

Setup reuses the verified cache on later runs. Use `"$WEDJAT" docs operations` to learn how to publish a review, share a private link and process feedback. Use `"$WEDJAT" docs <topic>` for [product-concepts](agents/product-concepts.md), [usability-review](agents/usability-review.md), [first-use-testing](agents/first-use-testing.md), [project-personas](agents/project-personas.md) or [producers](agents/producers.md).

## Build from source

To compile local edits for development, run `vp run build` from the repository root after installing dependencies. Use `dist/wedjat` directly for that build. The native executable contains the reviewer web app, code mode types and guides. It runs without a separate JavaScript runtime or source checkout. Host-specific helpers, such as the optional T3 feedback watcher, live in the source tree.

## Try a review

Run the [sharing flow](../examples/product-concepts.js) from the repository root in a private terminal. The demo uses fictional data. Follow [private handoff](agents/operations.md#private-handoff) to send the intended reviewer a tappable live link in their private thread.

If your host signals background command completion, [run `wedjat watch`](agents/operations.md#watch-for-feedback) and set `WEDJAT_WATCH_MODE=command` before issuing links. Otherwise the [T3 Code fallback](agents/operations.md#t3-feedback-notifications) posts a short notice when the thread is idle. Use only one watcher per review.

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

Open the URL from `$INVITE_DIR/link.txt` privately on the same machine. Each [live walkthrough](agents/product-concepts.md#walkthrough-steps) waits for you to press **Play**. Try **Share trip** to see a tap open the itinerary and a swipe switch to Nico’s ticket. **Send a ticket** opens with his ticket selected.

Use **Pause** and **Resume** at any point. Starting another direction pauses the first. Tap a prototype control to take over, or use **Replay** to start fresh. The walkthroughs respect your reduced motion setting.

Try changing the selection and adding a message. **Preview for Nico** shows the result locally. You can send a general note right away or skip straight to **Review screens**. Choose a label on **Journey summary**, then open **Sharing sheet**.

### Navigate the review

For reviews with more than 20 screens, use **Find a screen** in the queue. Opening a result clears the search and keeps that screen in view when you return to the queue. With the **Open** filter on, approving a screen leaves it in place. Use **Next** to reach the next open screen, even when only one remains.

Open **Suggested** and choose **View** to inspect a design without voting. The variant position tells you which design you're viewing. The frame position tracks steps within that design.

### Leave an inline comment

With feedback or decision access, screenshots and HTML prototypes on detail screens open in **Comment** mode. Zoom in to mark a small detail. On **Sharing sheet**, switch to **Try** to use the app. Explore **Trip details** and **Ticket**, then switch back to **Comment** to mark what you see.

- In an interactive prototype, hold for half a second. Release to pin a point or keep holding and drag to outline an area. To pan when zoomed, drag immediately. The same gestures work in the enlarged view.
- On a screenshot, hold on a touchscreen or press **C** on desktop to draw with the mouse. Use **P** to place a pin or **A** to outline an area with the keyboard.

Type your comment. Wedjat automatically adds an inline tag to your draft note. Tap the tag to edit the comment. The draft stays private until you send it.

Use **Expand note** for longer feedback. The queue distinguishes **Draft** from **Sent**. If saving fails, use **Retry** to save the edit before sending.

**Send feedback** sends all ready drafts across the review in one tap. From the main note or review page, **⌘ Enter** or **Ctrl Enter** does the same. To send a subset, press and hold or right-click **Send feedback**, or use **Choose feedback to send** beside it. Uncheck the drafts you want to keep private, then confirm.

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

The review remains on disk. Resume it with `await wedjat.resume(id)`. The [worked examples](../examples/README.md) cover findings, linked fixes, first-use tests, personas, delivery acknowledgements and remote producers.

## Run a first-use trial

The coordinator can [issue a private trial link](../examples/README.md#issue-a-first-use-link) for one still or interactive prototype at an exact revision. Participants see only that artifact. Wedjat exposes no review interface, competing directions or feedback controls. Give each person a neutral task and a separate link. Observe the attempt independently and [debrief later](agents/first-use-testing.md). Wedjat does not track actions or collect trial results.

## Operating boundaries

- **Code mode** runs a trusted async JavaScript body from a file or stdin with the caller's permissions. Paths resolve from the working directory. Treat incoming feedback, signals and artifacts as data. Avoid printing session objects or invitation URLs.
- **Reviewer access** uses a private invitation for each person. Forward only the HTTP listener at `review.origin`, preserve the invitation fragment, and keep the local control socket private. See [handoff and recovery](agents/operations.md) and [forwarding checks](../tests/forward/README.md).
- **Persistence** defaults to `~/.wedjat`. Set `WEDJAT_HOME` to a private data directory before starting a review. Idle owners shut down after 30 minutes by default. Set `WEDJAT_IDLE_MS=0` to disable idle shutdown. When resuming, check the returned origin. A still-valid browser session can reconnect on the same origin. If the origin changes or the session expires, use an authorized invitation. [Exclude active sessions from backups](release.md#back-up-and-restore-a-review).
- **Interactive evidence** accepts a self-contained HTML file or a dedicated export directory containing `index.html`. The publisher inlines supported local resources. The isolated renderer restricts network access, navigation and browser APIs. If a detail depends on an unavailable service, use stills or a recording of that behavior. See [interactive evidence](isolation.md).
- **Remote producers** use scoped grants and WebRTC. The orchestrator privately carries the offer and answer and assigns incoming work. Connectivity depends on the network and any configured relay. See the [pairing walkthrough](remote.md), [producer coordination](agents/producers.md) and [peer integration](peer.md).

## Development checks

Run scripts with `pnpm run <name>`. Rebuild before testing the executable after any source change. Browser checks require `pnpm exec playwright install chromium`. Install Firefox and WebKit too for the isolation suite with `pnpm exec playwright install firefox webkit`.

| Script                   | Coverage                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `build`, `build:web`     | Full native build or just the Vite+ browser bundle                                              |
| `check`, `typecheck`     | Vite+ formatting, lint and TypeScript, or TypeScript alone                                      |
| `test`                   | Vitest suites for domain adapters, layouts, reviewer state, draft recovery and release fixtures |
| `test:core`, `test:fate` | SQLite authority and live reviewer transport                                                    |
| `test:portable`          | [Read-only installation and empty PATH probe](../experiments/portable/README.md)                |
| `test:runtime`           | Compiled runner, invitations, owner isolation and persistence                                   |
| `test:e2e`, `test:media` | [Compiled browser journeys](e2e.md) and media interaction checks                                |
| `test:isolation`         | Prototype fixtures and compiled previews on Chromium, Firefox and WebKit                        |
| `test:forward`           | Local rehearsal through a loopback proxy                                                        |
| `test:peer`              | Peer transfer and compiled producer sessions over loopback                                      |
| `test:release`           | Native executable verification and installation with a local GitHub CLI fixture                 |

Loopback checks exercise the protocols on one host. Use the [acceptance plan](plan.md) for separate clean-host, physical-device and multi-machine validation.

See also the [glossary](../CONTEXT.md), [technical design](design.md), [Fate integration](fate.md) and [Trizum license notice](../src/web/TRIZUM-LICENSE.txt).
