# Interactive evidence

## Integration

Use the browser entry `src/isolation/index.ts` with Vite. It exports `InteractivePreview` and `InteractivePreviewProps`. Read the authorized response as text. Never place uploaded markup in the review document.

```tsx
<InteractivePreview html={html} title="Checkout" width={390} height={844} />
```

The iframe uses the original target dimensions. Apply zoom in a surrounding element. Keep the instance mounted during note edits. Change its React key when changing revisions if an identical HTML string should start fresh.

## Screen and theme controls

Give each product screen and placement its own review item. For example, show an avatar editor, Profile, a trip header and a members list separately. Keep the product controls and remove any review toolbar from the prototype.

Add opt-in metadata to the prototype head for states reachable through controls on that same screen. The editor’s **Looks** and **Customize** tabs can share a Preview selector. Match their labels, order and behavior. Wedjat shows the selector for multiple states and defaults to the first. Keep IDs stable across alternatives to switch them together. The theme switch appears when both light and dark are declared.

```html
<meta name="wedjat-screen" content="looks" data-label="Looks" />
<meta name="wedjat-screen" content="customize" data-label="Customize" />
<meta name="wedjat-theme" content="light dark" />
<style>
  :root[data-theme="dark"] {
    background: #222;
    color: white;
  }
</style>
```

`InteractivePreview` accepts optional `screen` and `theme` props. Before any prototype script runs, the worker exposes `window.wedjat` with these values. The root element receives `data-screen` and `data-theme` when supplied. Explicit themes also set the root's `color-scheme` and toggle its `dark` class. Changing a prop updates these in place and dispatches a `wedjatchange` event on the virtual window. Use the same handler for product controls and Preview changes. The bridge sends settings into the prototype only. A product interaction does not update the host selector. Keep inputs mounted so edits survive state and theme changes. See the [working example](../examples/assets/share.html).

```js
function render({ screen, theme }) {
  // Update the visible state and theme using the existing draft.
}
render(window.wedjat);
window.addEventListener("wedjatchange", (event) => render(event.detail));
```

For script-based preferences, `matchMedia` supports simple `prefers-color-scheme` and `prefers-reduced-motion` queries and change listeners. CSS media queries retain browser preferences. Use the root's data attributes for host-controlled styles. Omit Preview metadata when there is only one state.

## Publication

The server entry `src/isolation/server.ts` exports three helpers.

- `packageInteractiveDirectory(root: string, entry = "index.html"): Promise<string>` runs locally at publication. Pass a dedicated immutable export directory. Publish the returned UTF-8 bytes as one `text/html` artifact. The packager bundles inline and external module scripts with static relative imports and reexports from `.js` and `.mjs` files. Every dependency passes the same path, link, format and size checks as a classic script.
- `packageInteractiveHTML(html: string): Promise<string>` prepares single-file HTML, including inline module exports. These files have no access to neighboring files. HTML without module scripts passes through unchanged. The local producer uses both packagers automatically.
- `rawArtifactHeaders(contentType: string): Headers` serves raster images and supported recordings inline. HTML, SVG and unknown types download as binary attachments. Check the current grant and artifact scope before any read, including HEAD and range requests. Add byte ranges and lengths to the returned headers. The Fate adapter uses these headers for standalone SVG downloads, which it serves as `application/octet-stream`.

The runtime dependencies alongside React are `linkedom@0.18.15`, `parse5@8.1.1`, `postcss@8.5.35`, `postcss-value-parser@4.2.0`, `es-module-lexer@2.3.2` and `sucrase@3.35.1`. The two JavaScript tools run only during publication, without loading project configuration, plugins or executing guest code. Keep LinkeDOM pinned. The Vite raw import uses its standalone worker bundle with its trailing ESM export removed for a classic blob worker. Recheck the bundle format and all three engines on upgrade. The isolation chunk loads on demand.

## Boundary and supported prototypes

In a preliminary experiment, a script-enabled opaque iframe still exposed WebRTC in all three engines. A fetch policy alone cannot provide the required isolation. The shipped iframe grants only `allow-scripts`. Its trusted, nonce-bearing bootstrap places prototype code in a dedicated worker with a virtual DOM. The worker has no parent window or native document. It refuses to start the prototype if the environment exposes a peer connection constructor.

The iframe CSP denies resources by default, including network connections, forms and frames. It permits blob workers, data images, fonts and media, and inline styles. The worker inherits the frame policy. The script policy permits evaluation for guest scripts inside the worker. The renderer never evaluates guest input. It accepts a limited tree of elements, text and attributes, strips navigation and native event handlers, and sends control events back to the worker. The parent sends only public screen and theme values. The frame checks the sender and accepts no guest messages into review code. The policy on the owner at 94b45e1 works unchanged. A stricter inherited policy may block the bootstrap or worker. Keep the fallback and offer stills or recordings in that case.

- Use small offline DOM prototypes with classic or bundled module scripts, ordinary HTML controls including single-select menus, CSS and images. Click, input, change, focus, submit, keyboard, mouse and pointer events are bridged asynchronously. Scripts run in document order after parsing. Each module entry has its own dependency cache. Large DOM changes and repeated data URLs increase copying costs.
- Inline SVG supports shapes, paths, text, gradients, clipping, masks, symbols, and local `<use href="#id">` references. The renderer creates approved elements in the SVG namespace. It excludes foreign content, external links, native handlers and active animation targets. Use CSS, `requestAnimationFrame`, or `animate` and `animateTransform` for geometry or opacity. A limited `element.animate(frames, options)` supports transform and numeric opacity keyframes with a duration. `getBoundingClientRect()` returns cached frame-local bounds, initially zero, and requests an asynchronous refresh.
- The packager reads relative scripts, stylesheets, CSS `url()` references, images, media sources and posters. CSS references resolve relative to the containing file. Prebundle package imports, dynamic imports, top-level await, CSS imports, dynamic URLs and responsive image sources. No fetch-based runtime asset service exists.
- Publication allows up to 256 file references and 8 MiB of input, counting repeats and the entry file. The result can grow through base64 encoding. The packager rejects traversal outside the export, absolute paths, hidden files, links and nonregular files. It assumes the directory stays immutable during packaging. A producer can reference any supported file in that tree. Never pass a project root, a path chosen by a remote peer, or a directory being modified concurrently.
- This is a subset of browser behavior. Synchronous layout, arbitrary frameworks, canvas, storage, navigation, file selection and network APIs are unsupported. Some unsupported features are omitted. Startup failures and uncaught worker errors show a fallback. CPU and memory exhaustion, browser bugs and deceptive content are outside the guarantee. Do not enter real credentials in a prototype.
- The browser boundary complements authorization. Keep invitations out of URLs before rendering, reject invalid or revoked sessions, scope asset lookups, require authenticated writes and ignore untrusted window messages.

## Verification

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

A separate local check ran the original Trizum avatar generator (`blob-engine.mjs`) and editor (`app.js`) in a synthetic HTML shell. Chromium, Firefox and WebKit each rendered eight SVG gradients, enabled Undo after Remix, and returned to the editor from Stats. The shell used placeholder screens, so this check did not cover the full Trizum layout or navigation.

Historical Phase 0 results on TrizumBook Pro, macOS 26.2 arm64, Bun 1.5.0, Node 26.15.1, pnpm 11.1.2, Vite+ 1.11.1, React 19.3.1, Vitest 5.1.2 and Playwright 1.66.1. Engines were Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2.

- All 12 Vitest checks passed for packaging, read limits, link and path rejection and raw response headers.
- All 15 browser checks passed. The fixture verifies real script interaction, local assets, input, stable rerenders, unsupported storage, opaque origin, blocked parent and network access, direct downloads and rejection of anonymous and invalid-origin requests. Its HTTP listener has synthetic authorization.
- All three compiled checks passed against 94b45e1 and again with the updated isolation module. Each publishes `tests/isolation/export` via the compiled CLI, checks an anonymous denial, exercises the scaled prototype by mouse and keyboard around a saved draft, and verifies a protected 206 response. The test allows local blob workers and restricts HTTP traffic to the loopback proxy. It uses the button's screen bounds because Playwright's locator hit test misidentified the body inside the scaled iframe.
- The local forwarding rehearsal passed. It covers image loading, draft privacy, a receipt and live revision delivery. It does not establish a remote tunnel. SSH to TrizumBox timed out and no trust settings were changed.

**Decision.** Support the tested offline subset on the local reviewer route. Repeat the checks through the actual private forward before claiming remote coverage. Keep passive evidence available for incompatible prototypes and environments.
