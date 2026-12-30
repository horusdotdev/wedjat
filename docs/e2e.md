# Compiled review journeys

Run from the repository root with the workspace dependencies, Bun and Chromium installed. To install the browser once, run `pnpm exec playwright install chromium`. Rebuild after changes to the runtime or web app. The tests use the executable's embedded page.

```sh
pnpm run build
pnpm run test:e2e
```

To isolate a failure, use a test file or a title filter. The following commands cover transport, delivery, draft selection, prototype controls, restart recovery and two producers.

```sh
pnpm run test:e2e transport.e2e.ts
pnpm run test:e2e -g 'partial review survives'
pnpm run test:e2e -g 'send one selected draft'
pnpm run test:e2e -g 'holding Send'
pnpm run test:e2e overview.e2e.ts
pnpm run test:e2e preview-controls.e2e.ts
pnpm run test:e2e interruption.e2e.ts
pnpm run test:e2e peer.e2e.ts
```

## How to interpret a run

The tests use the compiled runner and actual reviewer HTTP listener. The proxy can drop traffic, but it never supplies a successful response on behalf of the owner. A delivery check looks at both the browser receipt and what a new producer process reads.

- **Send feedback** sends all ready drafts in one tap. The touch test edits the note immediately before tapping and verifies that the producer receives the final edit.
- **Choose feedback to send**, a press and hold, or a right-click on **Send feedback** opens the picker without sending. All ready drafts start checked. The partial-selection test clears the selection, selects all, unchecks one of two drafts and sends the other. It reloads the private draft and verifies its separate delivery from the first receipt's cursor.
- **Suggested options** are highlighted in the comparison. A separate button opens the rationale. Reading it must leave the decision unchanged and create no draft.
- **Lost receipt** means the owner committed the submission but the browser did not get its body. The retry must return the same receipt and leave exactly one submission.
- **Storage denied** means both `localStorage` and `sessionStorage` throw. The HTTP session cookie remains available. The restart test keeps the original tab and forwarded origin open.

**Historical behavior in v0.1.0.** Every send opened a confirmation sheet. A single draft started selected. Multiple drafts started unchecked and required an explicit selection or **Select all**. Use these expectations only when reproducing an older run.

## Check prototype controls

Run the [interactive example](../examples/README.md#try-an-interactive-prototype) with the candidate executable. Expect **Trip details** first. Enter a message, choose **Ticket** in Wedjat, verify seat 12B, switch themes, then return to **Trip details**. Verify that the message survived. Use the product buttons to reach both states of the same sharing sheet. Only Wedjat should display review controls.

## What runs

- [Producer fixture](../tests/e2e/producer.ts) runs a fresh `dist/wedjat run` process for each operation. It creates reviews via stdin, publishes via a file using relative asset paths and reads submitted feedback by cursor. The owner and any connected peer daemons survive between commands. Each test uses a private temporary home and stops its owners during teardown.
- [Forwarder](../tests/e2e/forward.ts) listens on an ephemeral IPv4 loopback port and forwards to one fixed loopback reviewer port. It preserves Host, Origin, cookies, range headers and live response streams. The browser receives a different origin and the original invitation fragment. The [browser fixture](../tests/e2e/fixtures.ts) blocks requests outside that origin, checks fragment removal and gives each reviewer a new browser context.
- [Transport](../tests/e2e/transport.e2e.ts) checks session exchange, byte ranges, direct HTML download protections and revocation without depending on UI selectors.
- [Delivery](../tests/e2e/delivery.e2e.ts) checks draft privacy, refresh, explicit retry, receipts, acknowledgements, separate owners and scoped decisions. The proxy consumes a real submission response and flushes headers, then closes the connection before sending any receipt body. It blocks refresh during the interruption so that the reviewer can retry the same batch. The producer compares receipt IDs before and after retry. The larger cases deliver 25 decisions while leaving 177 items open, then independently approve 101 dark items and defer 101 light ones before revising one scope.
- [Recovery](../tests/e2e/recovery.e2e.ts) covers denied browser storage during a forwarding outage, conflicting edits in two sessions, five unrelated notes, revision notices after reconnect and the origin of a prior note. The storage test restores the connection and saves before restarting the owner. It then reopens the invitation in a fresh browser.
- [Owner interruption](../tests/e2e/interruption.e2e.ts) stops the owner with storage denied, verifies the pending note in a downloaded export, then requires the original tab to save after resume. A second restart and a fresh browser opening the invitation verify persistence. Exporting and pasting the note manually cannot satisfy this check.
- [Peer delivery](../tests/e2e/peer.e2e.ts) runs two scoped producers in separate temporary homes with `WEDJAT_PEER_LOOPBACK=1`. Each accepting script exits before the owner processes its answer. The reviewer interacts with a directory containing HTML, CSS, JS and a PNG. A variant request reaches only its intended producer. The test verifies acknowledgement, revocation and a byte-for-byte still download.
- [Evidence](../tests/e2e/evidence.e2e.ts) exercises generated stills and WebM, storyboard frames, interactive state, flow choices, pending and failed previews, variant requests and linked findings. Chromium viewport changes simulate small screens, reduced keyboard space, rotation and larger layouts.
- [Overview](../tests/e2e/overview.e2e.ts) checks opening order, optional general notes, submission alongside a decision, progress counts, scoped access and prompt wrapping.
- [Prototype controls](../tests/e2e/preview-controls.e2e.ts) checks that two alternatives follow the same state and theme selections while preserving independent input values. It switches between comparison and actual size, changes the reviewer theme separately and checks that the note survives.
- [Layout](../tests/e2e/layout.e2e.ts) checks emulated touch, light and dark themes, keyboard focus, unavailable request targets and live edits that could invalidate an open dialog.

## Scope and privacy

No public tunnel, external reviewer or linked machine is needed. A loopback run does not establish second-device reachability, clean-host portability, physical keyboard behavior, device performance, cross-machine peer transfer or usability by an unfamiliar human. See the [forwarding procedure](../tests/forward/README.md), [remote producer guide](remote.md) and [delivery plan](plan.md) for those checks.

Use the supplied [Playwright configuration](../tests/e2e/playwright.config.ts). Automatic traces, screenshots and video are disabled. Leave `WEDJAT_SCREENS` unset for a run without layout screenshots. Keep debug logging and network recording off because invitation fragments, request bodies and session cookies can authorize access. Keep any local failure artifacts private and outside the checkout.
