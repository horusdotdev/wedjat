# Interactive evidence

## Integration

Use the browser entry `src/isolation/index.ts` with Vite. It exports `InteractivePreview` and `InteractivePreviewProps`. Read the authorized response as text. Never place uploaded markup in the review document.

```tsx
<InteractivePreview html={html} title="Checkout" width={390} height={844} />
```

The iframe uses the original target dimensions. Apply zoom in a surrounding element. Keep the instance mounted during note edits. Change its React key when changing revisions if an identical HTML string should start fresh.

The server entry `src/isolation/server.ts` has two exports.

- `packageInteractiveDirectory(root: string, entry = "index.html"): Promise<string>` runs locally at publication. Pass a dedicated immutable export directory. Publish the returned UTF-8 bytes as one `text/html` artifact. Already self-contained HTML can go straight to the evidence store.
- `rawArtifactHeaders(contentType: string): Headers` serves raster images and supported recordings inline. HTML, SVG and unknown types download as binary attachments. Check the current grant and artifact scope before any read, including HEAD and range requests. Add byte ranges and lengths to the returned headers. The existing Fate adapter at 94b45e1 implements its own equivalent HTML download protections and preserves the SVG MIME type on SVG attachments.

The runtime dependencies alongside React are `linkedom@0.18.15`, `parse5@8.1.1`, `postcss@8.5.35` and `postcss-value-parser@4.2.0`. Keep LinkeDOM pinned. The Vite raw import uses its standalone worker bundle with its trailing ESM export removed for a classic blob worker. Recheck the bundle format and all three engines on upgrade. The isolation chunk loads on demand and measured about 162 kB gzipped in this build.

## Boundary and supported prototypes

In a preliminary experiment, a script-enabled opaque iframe still exposed WebRTC in all three engines. A fetch policy alone cannot provide the required isolation. The shipped iframe grants only `allow-scripts`. Its trusted, nonce-bearing bootstrap places prototype code in a dedicated worker with a virtual DOM. The worker has no parent window or native document. It refuses to start the prototype if the environment exposes a peer connection constructor.

The iframe CSP denies resources by default, including network connections, forms and frames. It permits blob workers, data images, fonts and media, and inline styles. The worker inherits the frame policy. The script policy permits evaluation for guest scripts inside the worker. The renderer never evaluates guest input. It accepts a limited tree of elements, text and attributes, strips navigation and native event handlers, and sends control events back to the worker. No messages cross into review code. The policy on the owner at 94b45e1 works unchanged. A stricter inherited policy may block the bootstrap or worker. Keep the fallback and offer stills or recordings in that case.

- Use small, offline DOM prototypes with classic scripts, ordinary HTML controls, CSS and images. Click, input, change, keydown and keyup events are bridged. Scripts run in document order after parsing. Large DOM changes and repeated data URLs increase copying costs.
- The packager reads relative scripts, stylesheets, CSS `url()` references, images, media sources and posters. CSS references resolve relative to the containing file. Bundle module imports, CSS imports, dynamic URLs and responsive image sources beforehand. No fetch-based runtime asset service exists.
- Publication allows up to 256 file references and 8 MiB of input, counting repeats and the entry file. The result can grow through base64 encoding. The packager rejects traversal outside the export, absolute paths, hidden files, links and nonregular files. It assumes the directory stays immutable during packaging. A producer can reference any supported file in that tree. Never pass a project root, a path chosen by a remote peer, or a directory being modified concurrently.
- This is a subset of browser behavior. Native layout measurements in scripts, arbitrary frameworks, canvas, inline SVG elements, storage, navigation, file selection and network APIs are unsupported. Some unsupported features are omitted. Startup failures and uncaught worker errors show a fallback. CPU and memory exhaustion, browser bugs and deceptive content are outside the guarantee. Do not enter real credentials in a prototype.
- The browser boundary complements authorization. Keep invitations out of URLs before rendering, reject invalid or revoked sessions, scope asset lookups, require authenticated writes and ignore untrusted window messages.

## Reproduce the Phase 0 experiment

Run in the integrated workspace with the root package manifest, Vite+ config and Playwright engines installed. The compiled test uses the review producer fixtures in `tests/e2e`.

```sh
pnpm exec vp check src/isolation tests/isolation
pnpm run typecheck
pnpm exec vp test run tests/isolation
pnpm exec playwright test -c tests/isolation/playwright.config.ts
pnpm run build
WEDJAT_COMPILED=1 pnpm exec playwright test -c tests/isolation/playwright.config.ts
pnpm run test:forward
```

Tested on TrizumBook Pro, macOS 26.2 arm64, Bun 1.5.0, Node 26.15.1, pnpm 11.1.2, Vite+ 1.11.1, React 19.3.1, Vitest 5.1.2 and Playwright 1.66.1. Engines were Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2.

- All 12 Vitest checks passed for packaging, read limits, link and path rejection and raw response headers.
- All 15 browser checks passed. The fixture verifies real script interaction, local assets, input, stable rerenders, unsupported storage, opaque origin, blocked parent and network access, direct downloads and rejection of anonymous and invalid-origin requests. Its HTTP listener has synthetic authorization.
- All three compiled checks passed against 94b45e1 and again with the updated isolation module. Each publishes `tests/isolation/export` via the compiled CLI, checks an anonymous denial, exercises the scaled prototype by mouse and keyboard around a saved draft, and verifies a protected 206 response. The test allows local blob workers and restricts HTTP traffic to the loopback proxy. It uses the button's screen bounds because Playwright's locator hit test misidentified the body inside the scaled iframe.
- The local forwarding rehearsal passed. It covers image loading, draft privacy, a receipt and live revision delivery. It does not establish a remote tunnel. SSH to TrizumBox timed out and no trust settings were changed.

**Decision.** Support the tested offline subset on the local reviewer route. Repeat the checks through the actual private forward before claiming remote coverage. Keep passive evidence available for incompatible prototypes and environments.
