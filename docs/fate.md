# Reviewer transport

[Wedjat's browser adapter](../src/fate/browser.ts) uses the native Fate HTTP transport. The [Hono adapter](../src/fate/server.ts) mounts it on the reviewer listener. React owns the current revision, draft text and selection. A [Fate live view](https://fate.technology/guide/live-views) watches one authorized cursor per session. A change prompts React to read a snapshot and offer any new revisions without navigating away.

## Reproduce the experiment

Run from the checkout after installing the locked dependencies. The fixture binds only to IPv4 loopback, creates disposable SQLite data and removes it on exit.

```sh
pnpm exec vp test run tests/fate
bun run tests/fate/compiled.ts
work=$(mktemp -d)
bun build tests/fate/compiled.ts --compile --outfile "$work/probe"
(cd "$work" && ./probe)
rm "$work/probe"
rmdir "$work"
```

On macOS 26.6.2 arm64 with Bun 1.5.0, an isolated Fate 3.10.0 and Hono 5.0.7 probe passed query, mutation and streaming checks both directly and compiled. The checkout uses Hono 5.0.6, Fate 3.10.0 and Zod 4.6.7. Its [compiled fixture](../tests/fate/compiled.ts) passed with the real authority, HTTP server and browser transport. It supplies browser globals and cookie handling in Bun. It verifies fragment removal, media reads, version conflicts, receipt replay, a live revision, recovery after a dropped stream, polling while streaming is blocked, 202 concurrent draft saves and revocation. The [Vitest cases](../tests/fate/adapter.vitest.ts) also cover author changes, reload, owner restart, denied commands, open stream revocation and range handling.

The [local Chromium rehearsal](../tests/forward/README.md) passed through a separate loopback HTTP proxy with the compiled application. A new tab restored the private draft, the producer received a submission, and a revision appeared without replacing the document. The [transport test](../tests/e2e/transport.e2e.ts) passed range and protected HTML requests through that proxy. A second device and the actual host's forwarding service require a separate check. See [browser journeys](e2e.md) for what the local tests cover.

## Session and recovery

1. Forward only the runtime's private reviewer origin. Open the invitation in a top-level browsing context. Keep the fragment intact when changing the origin. Do not record invitations, cookies, request bodies, live streams or browser traces.
2. `initialize()` removes the invitation fragment from browser history before posting it to `./api/session`. The server validates a reviewer grant and issues an opaque, review-specific HttpOnly, SameSite=Strict cookie. Use HTTPS for private network forwarding and preserve the original scheme through the proxy. The page and API must share an origin. Allow JSON POSTs, the Wedjat headers, streaming GETs and byte ranges.
3. Reloads use the cookie. The owner keeps up to 256 sessions in memory for at most 24 hours or until grant expiry. After owner restart, reopen the original invitation against the resumed route. Ask for a new invitation if the grant expired or was revoked. Committed drafts and receipts persist with the review. Unsent tab-local edits depend on the same origin, tab and available browser storage.
4. Use separate browser profiles for simultaneous authors on the same review. Opening another author's invitation in the same profile replaces that review's session. Each Fate request checks both the cookie and the session ID returned at initialization, so a stale tab cannot write as the new author. Revocation aborts the live stream and blocks later requests. Previously delivered content may still be visible.

## Runtime integration

- `mountBrowser(app, authority)` returns a callback. Invoke it after commits outside the adapter and after revocation. Browser saves and submissions already schedule a cursor check. Only sessions whose authorized cursor advanced get a live notice.
- `execute(command)` accepts snapshot and history queries and saveDraft and submit mutations. The authority validates each operation and returns version conflicts with details. Retry a lost submission response with the same confirmed entries and retry key.
- `subscribe(onChange, onError?)` returns a cleanup function. Fate re-registers on reconnect and reads the cursor again after a gap. A separate read runs immediately and five seconds after each previous read finishes. POSTs time out after 15 seconds. Only a successful snapshot advances the browser's cursor, so a failed refresh can be retried. Keep the server idle timeout above Fate's 25-second heartbeat.
- `assetUrl(id)` targets an authorized asset route. The route supports single byte ranges and uses the [evidence policy](isolation.md) for direct downloads. HTML and SVG are served as sandboxed binary attachments. The reviewer listener exposes no script runner, local paths, grant issuance or publishing operations.
