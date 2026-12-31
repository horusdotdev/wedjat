# Implementation and acceptance plan

[Technical design](design.md) · [Glossary](../CONTEXT.md) · [Development checks](development.md#development-checks)

The [v0.1.1 release results](#5-ship-to-agents) cover private publication and installation on macOS arm64 and Linux x64. Sections 0–4 record earlier builds through v0.1.0. A fresh agent reviewed Wedjat itself. Two linked machines exchanged evidence, and a browser on a second machine recovered a private draft over a test forward.

## 0. Validate assumptions

| Experiment                                               | Recorded result                                                                                                                                              | Remaining check                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [Portable executable](../experiments/portable/README.md) | The macOS arm64 probe passed with a read-only install. Both [release targets](#5-ship-to-agents) ran with an empty `PATH` and resumed saved reviews.         | The isolated installs used existing machines. Freshly provisioned hardware remains untested.      |
| [Forwarding and Fate](fate.md)                           | [Chrome on macOS](../tests/forward/README.md#two-machine-webrtc-test) opened a Linux review over a private WebRTC test forward and recovered from an outage. | Native T3 Desktop forwarding remains unverified.                                                  |
| [Artifact isolation](isolation.md)                       | Chromium, Firefox and WebKit exercised interactive controls, protected downloads and blocked parent and network access.                                      | Support the documented offline DOM subset. Use stills or recordings for unsupported browser APIs. |
| [Peer viability](peer.md#phase-0-experiment)             | Separately compiled Linux x64 and macOS arm64 peers exchanged and verified data in both directions using direct WebRTC and orchestrator signaling.           | Verify connectivity for each deployment that needs a relay.                                       |

## 1. Complete one real review

**Local review verified.** A producer can publish evidence from a trusted script and exit. The detached owner serves an embedded reviewer and persists decisions. In the [local Chromium rehearsal](../tests/forward/README.md), a new tab recovered a draft and the producer read the submitted note on its original revision. The [runtime tests](../tests/runtime/session.test.ts) verified separate owners, ports, credentials and evidence across restarts.

**Second-machine recovery verified on `30794a8`.** [Chrome 159 on macOS](../tests/forward/README.md#two-machine-webrtc-test) decoded the Linux owner's image and recovered a private draft after reload. An intentional outage returned HTTP 503. On reconnect the same document showed revision 2, published during the outage, and retained the draft. This result applies to the temporary authenticated WebRTC route and that build.

The [compiled delivery journey](../tests/e2e/delivery.e2e.ts) checks retrying a dropped receipt, reading feedback by cursor and leaving other items untouched on one host. Repeat the two-machine test on the release build and include submission and receipt verification through the intended host forward.

## 2. Make interruption and collaboration safe

**Authority checks passed.** The [SQLite tests](../tests/core/review.test.ts) cover these cases.

- A batch of 25 decisions in a 202-item review produces one receipt across restart and retry.
- Approvals for 101 dark items and deferrals for 101 light ones stay independent when individual scopes change.
- A stale version blocks its submission. Five unrelated notes can still be sent separately. Each submitted note retains its origin.
- Publishers cannot read private drafts or make final decisions. A reviewer who loses decision permission cannot withdraw or defer an earlier final decision through a saved draft.

The [browser recovery checks](e2e.md) exercise conflicting tabs, revision switching, revocation, denied browser storage and owner interruption. If both storage and the owner are unavailable, export pending edits before closing the tab. Only an acknowledged save establishes that the owner has the edit.

**Feedback handoff acceptance.** On a host with background completion, verify [`wedjat watch`](agents/operations.md#watch-for-feedback) resumes the coordinator without posting to the thread. Submit again between processing the first page and rearming from its saved cursor. Confirm both submissions are handled once. The [T3 fallback test](../tests/runtime/watcher.test.ts) checks command mode skips automatic startup and an idle thread receives only the short notice.

## 3. Cover the full review experience

**First-use review completed on the earlier interface.** A [fresh reviewer](../tests/self-review/README.md) compared three Wedjat screenshots, submitted one choice with a note, then requested two alternatives for just the dark desktop workspace. Two receipts arrived. The light desktop workspace and all three phone items remained untouched. The report records friction with image size, draft selection, request labeling and progress after sending. It describes the old confirmation sheet that opened on every send.

[Evidence journeys](../tests/e2e/evidence.e2e.ts) exercise stills, storyboards, video, interactive state while typing, flow choices, pending and failed variants, linked fixes and independent decisions. [Layout checks](../tests/e2e/layout.e2e.ts) exercise touch, keyboard focus, light and dark themes and stale dialogs.

**Pending on physical devices.** Chromium emulates phone widths, rotation and reduced keyboard space. The [timing sample](../tests/e2e/performance.e2e.ts) records scroll and input timing under emulation. Verify an actual software keyboard, fold changes, frame pacing and input latency on target devices. The first reviewer was an agent. Human usability testing remains separate.

## 4. Connect remote producers

**Two-host exchange verified.** The [recorded production run](peer.md#recorded-results-on-2026-12-30) used one Linux owner, a local producer and a Mac producer. The Mac verified a 524,289-byte round trip. After restart the coordinator collected a detached worker's answer, and that producer read and acknowledged the request, checked the next cursor and published revision 2. Only encrypted signaling and public keys crossed the agent route.

**Two simultaneous remote producers verified.** In the [second run](peer.md#simultaneous-remote-producers) at `163bae6`, two detached producers on one Mac published to the same Linux owner. Each could access only its assigned item. After the owner revoked one producer, the other published revision 2 without reconnecting.

[Transport checks](peer.md#production-checks) cover interrupted transfers, replay and expiry, revocation, restart and a blocked direct route. The [compiled browser journey](../tests/e2e/peer.e2e.ts) uses two loopback producers to check targeted feedback. The remote runs used direct WebRTC. An internet relay remains unverified. Follow the [private pairing procedure](remote.md).

## 5. Ship to agents

### v0.1.1 private release results

**Published privately.** The annotated tag for [v0.1.1](https://github.com/horusdotdev/wedjat/releases/tag/v0.1.1) points to [`9f543ab`](https://github.com/horusdotdev/wedjat/commit/9f543abc610a7a5d51d2bc21f192af6957e23d11).

**macOS arm64 acceptance passed.** All 63 Vitest checks passed, including 13 release checks repeated against the compiled binary. The 8 peer, 5 runtime and 12 core tests passed, as did the compiled Fate workflow and [local forwarding rehearsal](../tests/forward/README.md).

- **Review behavior.** All 25 [compiled journeys](e2e.md), 9 media checks, 21 isolation checks and 3 compiled isolation checks passed. One tap sent all ready drafts. Each selection gesture opened the picker without sending, and unchecked drafts stayed private. Opening the rationale for highlighted suggestions left decisions unchanged.
- **Interactive example.** Chromium 161 ran the [v0.1.1 example](https://github.com/horusdotdev/wedjat/blob/v0.1.1/examples/README.md#try-an-interactive-prototype) directly and through the loopback forward. Trip showed the edited name beside “(you)”. After switching to dark mode and returning to Profile, the input retained the edit. Only Wedjat displayed screen and theme controls.
- **T3 feedback.** A feedback invitation from the [reviewer-link helper](agents/operations.md#t3-feedback-notifications) triggered one notification in the idle private T3 thread when the reviewer submitted. The coordinator read the submission from its cursor and acknowledged it separately. The [automated watcher test](../tests/runtime/watcher.test.ts) verified that view-only invitations skip watcher setup.

**Linux x64 acceptance passed.** The Linux build passed 13 release checks and 17 core and runtime tests.

**Both targets passed [release verification](release.md).** Assembly verified each executable against its receipt. The SHA-256 digests of all four GitHub assets matched the assembled files. On each platform, the fresh pinned download and the cached executable reused offline matched the size and digest in the receipt. Both executables passed the restart test with an empty `PATH`.

### Historical results for v0.1.0

**Private release published.** [v0.1.0](https://github.com/horusdotdev/wedjat/releases/tag/v0.1.0) points to [`178cbf8`](https://github.com/horusdotdev/wedjat/commit/178cbf8816bc97692c7a44c1ca048085513a783a). Both macOS arm64 and Linux x64 passed the native executable header check and the restart test with an empty `PATH`. SHA-256 verification covered all four uploaded assets, including both executables, `manifest.json` and `SHA256SUMS`.

The [shared skill](../skills/wedjat/SKILL.md), [optional integrations](../skills/wedjat/references/integrations.md) and [worked examples](../examples/README.md) cover product concepts, usability reviews, first-use testing, personas and remote producers. The [release tests](../tests/release/release.vitest.ts) use a local GitHub CLI fixture for authentication failures, version pinning, concurrency and offline cache checks.

**Pinned installation verified on macOS arm64.** Starting with only a private copy of the skill, the agent used the [authenticated bootstrap](release.md#install-a-pinned-release) to download the published executable from GitHub. Wedjat ran in a clean, isolated environment with an empty `PATH` on an existing machine.

1. Chromium 161 submitted one note on Payment in a two-item review. The producer checked the author, revision, changed fields and text, then acknowledged the receipt.
2. The producer published Payment revision 2 against its parent revision and stopped the owner. Resuming the same review ID preserved the receipt, acknowledgement and cursor. Chromium verified the exact new evidence bytes and confirmed Cart remained on revision 1.
3. The full workflow passed again with fresh `HOME` and `WEDJAT_HOME` directories, the same cached executable digest, `WEDJAT_OFFLINE=1` and no GitHub CLI. Version, documentation and type queries passed. An empty offline cache and missing credentials each produced actionable errors.

**Pinned installation verified on Linux x64.** A clean, isolated recipient started with only the six [tagged skill files](https://github.com/horusdotdev/wedjat/tree/v0.1.0/skills/wedjat). The authenticated bootstrap fetched the private release. The version and SHA-256 digest matched. Wedjat ran with an empty `PATH`, without a source checkout or external JavaScript runtime.

The initial install and cached reuse each used a fresh `WEDJAT_HOME`. In both runs the agent created a review, published a PNG, read and acknowledged feedback submitted through the browser, published revision 2 and stopped the owner. Both revisions and the acknowledgement survived restart. With `WEDJAT_OFFLINE=1` and no GitHub CLI, the bootstrap reused the verified cache and correctly refused an empty cache. Network access remained available during the test.

**Recovery.** The [selective backup rehearsal](../tests/self-review/README.md#restore-results) passed with version 0.1.0 on schema 1. It excluded browser sessions, process files and peer state. Cross-version migration and live backups remain unverified.

## Evidence for completion

The v0.1.0 macOS run passed 59 Vitest tests, 23 Bun tests, 6 media tests, 18 isolation tests and 21 browser end-to-end tests. A separate [performance sample](../tests/e2e/performance.e2e.ts) recorded input and scroll timing in an emulated phone viewport.

Use the [development commands](development.md#development-checks) and [browser test guide](e2e.md). Record the exact build, host, review route and observed result for each outstanding check. Keep invitations, private captures, reviews and credentials outside the repository.
