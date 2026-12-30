# Interactive evidence

- Add runtime dependencies `linkedom@0.18.15` (pin the standalone worker bundle), `parse5@8.1.1`, `postcss@8.5.35` and `postcss-value-parser@4.2.0` to the root workspace alongside React.
- Browser entry `src/isolation/index.ts` exports `InteractivePreview` and type `InteractivePreviewProps`. Vite resolves the raw imports. Pass `html` as a string from the authorized response's `text()`, a descriptive `title`, and numeric `width` and `height`. Scale in a surrounding element.
- On the publishing machine import `packageInteractiveDirectory(root: string, entry = "index.html"): Promise<string>` from `src/isolation/server.ts`. Pass a dedicated immutable export directory, never a project root. Upload the returned UTF-8 bytes as one `text/html` artifact.
- The same server entry exports `rawArtifactHeaders(contentType: string): Headers`. Authorize the requested artifact before serving any bytes. Merge range metadata into these headers. HTML and SVG are binary downloads on direct navigation.
- The owner CSP at 933cb81 is compatible. The opaque frame needs inline bootstrap JS, worker evaluation, blob workers, inline CSS, and data images, fonts and media. Avoid granting permissions to the parent for a preview. An incompatible parent policy should leave the fallback visible.
