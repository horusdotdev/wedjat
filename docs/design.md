# Technical design

Design proposal · [Language](../CONTEXT.md) · [Delivery plan](plan.md)

## Product commitments

A coordinator starts a local review, invites producers and shares one private link through a host such as T3 Code. Reviewers can send partial feedback, leave and return. The host can change without changing the review's identity. No mandatory hosted infrastructure or harness configuration.

Multi-variant concepts and flows open on a visual overview. The coordinator can publish one per review. Each direction pairs a working HTML prototype or still with a short explanation. Each new HTML direction includes a [walkthrough](agents/product-concepts.md#walkthrough-steps) that shows taps and gestures on real controls and leaves a visible result. Each waits for **Play** and offers **Pause**, **Resume** and **Replay**. Starting or resuming one pauses any other. Playback respects reduced motion and stops when the reviewer takes over. **Replay** resets only that direction. Only overview variants carry these steps, so the same prototype can serve as an unguided detail. The overview accepts a general note, stays outside progress counts and bulk actions, and can be skipped.

Give each product screen or placement a separate item. Reserve interactive Preview controls for states reachable within that screen. One horizontally scrolling comparison works across phone, tablet, unfolded and desktop layouts. Keep alternative previews legible and interactive. Keep the note and global Send feedback action together. A reviewer can choose across a flow, mix choices by screen, approve or discard a standalone proposal, judge findings, and separately approve resulting changes. Requesting alternatives never clears a decision.

The queue opens on **To review**. Unresolved saves come first, followed by revised approvals, other revised screens and new screens. A decision moves the current revision to **Done** while its preview stays open for notes or undo. **Save for later** records a deferral. Reopening the item and choosing **Resume item** clears the deferral. Reviewers with decision access can leave a note and decide later. A revision gets a fresh decision while earlier feedback stays in history.

On a detail screen, the top row holds interaction and viewing tools. The lower row identifies the current variant and holds the decision. When several previews fit side by side, each has its own expansion and decision controls. A scrolling comparison combines the name and position into one picker, with search for eight or more variants. On narrow screens the zoom percentage opens the zoom controls. Switching modes leaves the preview in place.

Agents use JavaScript code mode. The [setup script](agents/setup.md) selects the runner. Wedjat embeds its [operations guide](agents/operations.md) and domain workflows. Domain skills own the evidence and questions. The orchestrator owns delegation, signaling and waking agents.

## Proposed runtime

One platform executable has three local roles. A coordinator process owns a review, a peer process maintains a connection, and a short-lived runner executes a script from stdin or a file. The runner connects to an explicitly identified review. Never guess based on whichever port responded first.

```text
Reviewer browser → forwarded HTTP → Hono + Fate ─┐
Local script → runner → local control channel ───┼→ review authority → SQLite + files
Remote script → peer → authenticated transport ─┘
```

The proposed default is one writable owner per review. Use an OS lock in the review directory and an ephemeral loopback port. A second owner of the same review gets a resume or attach result. Unrelated reviews can coexist. Keep the process independent of the initiating turn. Active reviewers, peer transfers and pending writes prevent idle shutdown. Resume by review ID and re-establish forwarding if the address changes. An authorized takeover requires access to the persisted review and release of its previous lock. Automatic cross-machine failover is outside the initial design.

Store each review under a user-owned data directory separate from source and versioned binaries. Keep the database, immutable artifacts and temporary transfers there. Back up before schema upgrades, refuse incompatible writers and retain review history until explicit deletion. [Bun's compiler compatibility notes](https://bun.com/docs/compiler/compatibility) describe the read-only embedded filesystem.

## Module ownership

Use Vite+ for a TypeScript workspace. These are responsibilities, with package boundaries to follow demonstrated reuse.

| Module           | Interface and responsibility                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review authority | Create, publish, save draft, submit, read since cursor, acknowledge and resume. Own authorization, revision identity and transactional changes.                                   |
| Evidence store   | Stage, verify, commit and read artifacts by identity. Own file layout, upload limits, deduplication and interrupted transfers.                                                    |
| Review UI        | React, React Aria, Tailwind and an independent copy of selected Trizum primitives with applicable notices. Own navigation, gestures, accessible controls and local pending edits. |
| Browser adapter  | Serve embedded assets with Hono. Translate Fate views and actions into authorized review operations.                                                                              |
| Code mode        | Run local JavaScript, expose typed helpers, read local files and stream assets. Keep paths and script source local.                                                               |
| Peer link        | Pair, reconnect and move structured requests and binary chunks. Use the same authorization rules as local operations.                                                             |
| Session host     | Start, discover, lock, resume and stop review or peer processes. Own compatibility checks and local process credentials.                                                          |

### Data and publishing

Use SQLite through Drizzle for metadata. Propose the following keys and constraints.

| Record                | Identity and rule                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review, section, item | Stable IDs independent of display order, names and producer. Registry lists expected alternatives including pending and failed entries.                                      |
| Revision              | Item + scope + immutable revision ID. Compare expected parent on publish. A review update can reference unchanged revisions.                                                 |
| Variant and evidence  | Stable variant ID within the item. Revision manifest binds variant, producer, artifact digest and role such as baseline or proposal. Match comparisons by scenario and data. |
| Draft                 | Author + item + scope + revision + optional variant target. Compare draft version on save.                                                                                   |
| Submission            | Unique author + review + retry key. Immutable entries reference exact draft versions, targets, changed fields and previous submission.                                       |
| Delivery              | Ordered review events with recipient access checks, stable cursors and per-recipient acknowledgements.                                                                       |
| Variant request       | Unique request ID linked to a submitted target, optional instructions and any resulting variants.                                                                            |

Stage bytes before publishing. Verify expected size and digest, move complete files into place, then commit the manifest and event together. A crash may leave an unreferenced file, never a published partial upload. Protect staged files in active transfers during cleanup. Deduplicate inside each review. A producer can add its own variant without replacing siblings. A stale parent returns the current revision for reconciliation.

### Feedback and recovery

Store [inline comments](agents/operations.md#read-inline-comments) alongside the plain note in the same versioned draft. The editor renders each annotation as a tag. Saving a comment and submitting the draft are separate actions.

1. Keep input responsive in memory. Persist pending edits locally when available. Send versioned saves in order per draft and coalesce superseded unsent edits. Mark Saved only after the owner commits the matching version. Surface failed saves with retry and export. Denied browser storage plus a disconnected owner leaves pending edits vulnerable to tab loss. Say so.
2. Keep draft versions private. A same-author concurrent edit returns both versions for that target. Separate authors keep separate drafts. Never let one conflict block unrelated saves.
3. Preview the exact changed entries across filters. Mark conflicts and unsaved entries as excluded. Send only the confirmed versions. Recheck permissions and versions in one transaction. If a race occurs, return affected targets and offer to send the remaining entries. Never silently change the confirmed batch.
4. Commit entries, requests, receipt and events together. Replaying a retry key with identical content returns the receipt. Reject different content under that key. Persist the retry key before sending where possible and reconcile against receipts on reconnect. Later edits remain dirty.
5. Agents read submitted entries by cursor and acknowledge separately. Retry delivery until acknowledged. Consumers deduplicate work by submission or request ID. A recipient cannot see another author's private drafts.
6. On update, preserve current evidence and show a revision notice. Reopen only affected scopes. A submission made against older evidence remains attached to it. An unchanged prior note is historical context. Include its origin and explicit field changes so agents can distinguish a new note, an edit and a removal. Approval stays approval regardless of notes.

Choosing a concept does not approve implementation. A standalone finding asks whether to address the issue. A linked change brings the original evidence and comparison into one queue entry. The decision targets the proposed fix. Earlier triage remains in history. Deferral is scoped and reversible. A suggested choice records rationale, coverage and dissent separately from human answers. Bulk application requires an explicit scope and count and must recheck that targets are still unanswered.

### Reviewer route and trust

Forward only the reviewer HTTP listener. Keep code execution, process controls and local filesystem access off that listener. Run local scripts with the invoking agent's existing permissions. Never execute scripts provided by peers or artifacts. Treat peer-supplied filenames and paths as untrusted.

Separate view, feedback, final decision, publish, coordinate and administer grants. Issue scoped, expiring, revocable invitations. Exchange a reviewer invitation for an author-bound session, remove the invitation from the visible URL, and avoid logging credentials. Give each collaborator an individual grant. Require explicit human authority for final decisions. A coordinator credential alone cannot mint a final decision. Local machine administrators remain trusted.

Use [Fate live views](https://fate.technology/guide/live-views) for notifications. Reconcile from a durable cursor on reconnect, with bounded polling if forwarding buffers the stream. Never replace the review document automatically. Validate through the actual forwarded URL, including media range reads, writes and reconnects.

Isolate uploaded HTML from the trusted app. Start with a sandboxed opaque-origin frame for self-contained bundles. Allow scripts only as necessary. Block top navigation, arbitrary network access and ambient credentials. Never serve active uploads as unrestricted same-origin documents. Verify nested resources and storage-dependent prototypes separately. If isolation cannot be guaranteed behind a single forwarded URL, show a clear unsupported state and offer stills or recordings. See [iframe sandbox behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox).

## Agent interface sketch

Names below are proposals. The executable exposes version-matched declarations and examples with `wedjat types` and `wedjat docs`. One local runner is sufficient for operations. No MCP registration or command per domain operation.

| Call family                                   | Behavior                                                                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| create, resume, open                          | Return stable review identity, local route and explicit session handle. Keep control credentials out of printed output. |
| publish, inspect                              | Accept stable manifest IDs and local paths, upload only missing bytes and report revision or conflict.                  |
| feedback.read, feedback.wait, feedback.ack    | Filter by permitted work, return entries and continuation cursor, support timeout and cancellation.                     |
| peers.invite, accept, connect, status, revoke | Exchange scoped handshake payloads through the orchestrator and report actual channel readiness.                        |

A peer keeps its connection alive beyond script exit. Prefer local IPC on the same host. For remote collaborators try headless WebRTC with complete offer and answer payloads. The orchestrator conveys the offer and retrieves the answer through supported child results or notifications. A successful exchange does not guarantee connectivity. Bound retries, renew expired offers and support an explicitly authorized relay or separate forwarded transfer endpoint. No public signaling dependency. Resume interrupted artifacts from verified chunks and propagate revocation to open channels.

## Validation still required

Bun compilation of the script runner, Fate and embedded assets, host process survival, safe artifact isolation through forwarding and headless WebRTC are hypotheses. Record outcomes against the [plan](plan.md) before treating them as supported. Changing the runtime, dropping a supported workflow or requiring hosted infrastructure would warrant a new decision.
