# Implementation and acceptance plan

[Technical design](design.md) · [Glossary](../CONTEXT.md) · [Development checks](../README.md#development-checks)

Wedjat 0.1.0 supports a local review from publication through partial delivery and restart. A fresh agent reviewed Wedjat itself. Two linked machines exchanged evidence, and a browser on a second machine recovered a private draft over a test forward. Publication and installation from the pinned release remain pending.

## 0. Validate assumptions

| Experiment                                               | Recorded result                                                                                                                                              | Remaining check                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [Portable executable](../experiments/portable/README.md) | The macOS arm64 Vite+ and Bun probe ran stdin and file scripts, embedded React and recovered SQLite data with an empty PATH and a read-only install.         | Repeat on a clean recipient machine for each release target.                                      |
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

## 3. Cover the full review experience

**First-use review completed.** A [fresh reviewer](../tests/self-review/README.md) compared three Wedjat screenshots, submitted one choice with a note, then requested two alternatives for just the dark desktop workspace. Two receipts arrived. The light desktop workspace and all three phone items remained untouched. The report records friction with image size, draft selection, request labeling and progress after sending.

[Evidence journeys](../tests/e2e/evidence.e2e.ts) exercise stills, storyboards, video, interactive state while typing, flow choices, pending and failed variants, linked fixes and independent decisions. [Layout checks](../tests/e2e/layout.e2e.ts) exercise touch, keyboard focus, light and dark themes and stale dialogs.

**Pending on physical devices.** Chromium emulates phone widths, rotation and reduced keyboard space. The [timing sample](../tests/e2e/performance.e2e.ts) records scroll and input timing under emulation. Verify an actual software keyboard, fold changes, frame pacing and input latency on target devices. The first reviewer was an agent. Human usability testing remains separate.

## 4. Connect remote producers

**Two-host exchange verified.** The [recorded production run](peer.md#recorded-results-on-2026-12-30) used one Linux owner, a local producer and a Mac producer. The Mac verified a 524,289-byte round trip. After restart the coordinator collected a detached worker's answer, and that producer read and acknowledged the request, checked the next cursor and published revision 2. Only encrypted signaling and public keys crossed the agent route.

**Two simultaneous remote producers verified.** In the [second run](peer.md#simultaneous-remote-producers) at `163bae6`, two detached producers on one Mac published to the same Linux owner. Each could access only its assigned item. After the owner revoked one producer, the other published revision 2 without reconnecting.

[Transport checks](peer.md#production-checks) cover interrupted transfers, replay and expiry, revocation, restart and a blocked direct route. The [compiled browser journey](../tests/e2e/peer.e2e.ts) uses two loopback producers to check targeted feedback. The remote runs used direct WebRTC. An internet relay remains unverified. Follow the [private pairing procedure](remote.md).

## 5. Ship to agents

**Release tooling available. Publication pending.** The [shared skill](../skills/wedjat/SKILL.md) and [examples](../examples/README.md) cover product concepts, usability reviews, first-use testing, personas and remote producers. [Release tests](../tests/release/release.vitest.ts) use a local GitHub CLI fixture for install, checksum, authentication failure, version pinning, concurrency and offline cache checks. A private draft transfer between the two hosts verified repository access with random data. That draft was deleted.

Before claiming release acceptance, complete these steps.

1. [Verify and assemble](release.md) a native build on each advertised target. Publish the exact verified binaries, manifest and checksums to the private GitHub release.
2. On a clean recipient machine, have a fresh agent install the pinned release, publish evidence, retrieve feedback, update a revision and resume after restart. Repeat with the cached executable offline.
3. Before advertising upgrade compatibility, test migration and recovery on a private copy. The [selective backup rehearsal](../tests/self-review/README.md#restore-results) passed with version 0.1.0 on schema 1. It excluded browser sessions, process files and peer state. Cross-version migration and live backups remain unverified.

## Evidence for completion

Use the [development commands](../README.md#development-checks) and [browser test guide](e2e.md). Record the exact build, host, review route and observed result for each outstanding check. Keep invitations, private captures, reviews and credentials outside the repository.
