# Implementation plan

Proposed sequence · [Technical design](design.md) · [Glossary](../CONTEXT.md)

The first usable release should let an agent publish real evidence, a human review it through a private forwarded link, and the agent retrieve partial feedback after a restart. Prove that loop before broadening the UI or requiring a second machine.

## 0. Validate assumptions

Run these experiments in parallel. Each produces a reproducible fixture, the tested platform and versions, a result and a decision. No experiment has run yet.

| Experiment | Passing result | If blocked |
| --- | --- | --- |
| Portable executable | A Vite+ build embeds a React page in Bun. On a clean host with a read-only install and no runtime or source tree, run stdin and file scripts, create a SQLite record, restart and read it. | Isolate the incompatible dependency. Evaluate a bundled script engine before reconsidering the runtime. |
| Forwarding and Fate | A second device opens the actual forwarded URL, reads an image, saves a draft and sees a revision notice after reconnect. Confirm the session survives the initiating agent's exit. | Verify cursor-based refresh and a host-supported long-lived process. Report route limitations explicitly. |
| Artifact isolation | An interactive fixture runs its own buttons and assets yet cannot access review credentials, navigate the parent, read unrelated files or submit feedback. Test direct asset URLs too. | Limit early evidence to passive formats while solving isolation. |
| Peer viability | Compiled peers on two machines exchange a complete offer and answer through the orchestrator. Child returns its answer and ends its turn before retrieval. Transfer and verify an artifact in both directions. | Test an authorized forwarded transfer path. Keep local work independent of this result. |

The local path depends on the executable and forwarding results. Interactive publication and remote transfers each depend on their corresponding experiment.

## 1. Complete one real review

Agree on a small fixture shared by three parallel workstreams. One review contains a section with two independently answerable items, matched stills, one reviewer and one producer.

- **Review authority** owns SQLite migrations, file staging, stable IDs, scope, capability checks, draft versions, submissions, receipts and ordered reads.
- **Session and code mode** owns launching and resuming one owner, local script execution, structured results, embedded assets and upload helpers.
- **Review UI** owns the Fate adapter, accessible light and dark layouts, horizontal comparison, a note, approve or discard and one Send feedback action. Use fixture data until the authority is available.

Integrate through the published operations. The first demonstration must use real persistence and real script output. No simulated delivery.

**Exit check** — Publish from a local script. Review one item through the forwarded route. Save, refresh and send. Interrupt the response, retry and confirm one receipt. Restart the owner and retrieve the original feedback by cursor. Verify the other item is untouched. Start a second coordinator and prove its review, port and grants remain separate.

## 2. Make interruption and collaboration safe

Extend the fixture to hundreds of scoped items. Implement per-author access, conflict resolution, submission previews, change history, scoped deferral and explicit revision switching. Test failure recovery alongside UI work.

- Submit 25 decisions among hundreds. Retry after a lost response. Exactly 25 entries arrive once, with the remaining items open.
- Approve 101 dark items and defer 101 light ones. Revise one shared element. Only affected scopes require another decision.
- Open the same draft twice. Keep both conflicting versions available while five unrelated notes send successfully.
- Deny browser storage and stop the owner. Pending input remains visible with recovery controls. Restore the owner, save, then restart and verify the acknowledged text.
- Publish while a reviewer types. The draft stays attached to its original revision. A prior note accompanying a new approval is distinguishable from a newly written instruction.
- Confirm a publisher cannot read private drafts or make a final call. Revoking access cuts off reads, writes and live updates.

## 3. Cover the full review experience

Develop the evidence viewer and the decision workflows in parallel using the same stable IDs. Adapt Trizum primitives independently with license notices. Use the Round 7 direction as visual guidance.

- Open direction 03 and reach 01 and 02, including pending and failed producers. Compare by screen or whole flow, combine directions and request variants without overwriting prior decisions.
- Verify stills, storyboards, recordings and isolated interactive bundles. Play a flow directly, enlarge, pan, zoom, switch variants and return with the same draft and position.
- Reproduce a finding, approve or discard it with an optional note, inspect a linked fix and make a separate decision. Review a new screen without a baseline.
- Exercise 360 and 375 px phones, keyboard-open states, tablet, desktop, rotation and fold changes. Distinguish target dimensions from reviewer dimensions. Check keyboard navigation, reduced motion and focus restoration.
- Record input-to-paint and scroll traces with realistic evidence on real devices where available. Report simulated coverage separately. Verify a note edit leaves the active prototype mounted.

**Exit check** — Use Wedjat to review a Wedjat change. A fresh reviewer can find all alternatives, send a partial batch and verify receipt without author guidance.

## 4. Connect remote producers

Proceed after the peer experiment and local submission loop. Transfer work can run alongside milestones 2 and 3. Keep transport details behind the same code mode operations.

**Exit check** — Two remote producers contribute to one review. Interrupt and resume a large transfer, reject an expired or reused invite, revoke one peer and verify the other can still publish. Test a blocked direct route and show either a working configured fallback or an actionable failure. Reconnect after owner restart and deliver a variant request once to its intended recipient. Confirm no binary payload travels through model context.

## 5. Ship to agents

Build versioned release assets for each verified OS and architecture. Publish a manifest and verification material through GitHub Releases. The shared skill resolves the platform, verifies the download, caches versions independently and preserves running sessions. Test private repository access and a clear failure for missing credentials.

Connect product concepts, usability reviews, first-use testing and project personas through the shared skill. Keep project context and unsubmitted notes private. Provide examples for a single producer and a coordinator retrieving child results. The orchestrator handles agent wake-up and assignment.

**Exit check** — On a clean machine, a fresh agent installs a pinned release, creates a review, retrieves feedback, publishes an update and resumes after restart without harness configuration. Repeat with a cached executable offline. Verify upgrade and recovery against a backup before advertising compatibility.

## Evidence for completion

Use Vite+ checks, Vitest for domain and adapter cases, Playwright for browser journeys and clean-host smoke tests for release artifacts. Each milestone records passing checks, failed or skipped environments and any proposed change to the design. Keep private captures, reviews and credentials outside the repository.
