# Reviewer performance sample

On 30 December 2026, Playwright drove the compiled Wedjat app in headless Chromium 161.0.8219.4 on macOS arm64 through the [local forwarding fixture](e2e.md). The touch viewport measured 375 × 812 CSS pixels. Both boarding-pass images had decoded at 750 × 1000 pixels before the test selected the next preview, chose it and typed a 29-character note. The owner confirmed the draft was saved.

| Observation                                                     | Samples |  Median | 95th percentile | Maximum |
| --------------------------------------------------------------- | ------: | ------: | --------------: | ------: |
| Interval between scroll events during one horizontal transition |      16 | 16.7 ms |         17.4 ms | 17.4 ms |
| Input event to second animation frame callback                  |      29 | 20.3 ms |         32.6 ms | 33.8 ms |
| Input events reported by Chromium Event Timing                  |       6 |   16 ms |           16 ms |   16 ms |

The second animation callback approximates a rendering opportunity. Chromium rounds Event Timing durations and applies a 16 ms reporting threshold, so the final row covers only the events it reported. Scroll events can coalesce. This single run cannot establish physical display latency, dropped frames, hardware keyboard behavior or performance on phones and high-refresh displays.

## Reproduce

With the [browser prerequisites](e2e.md) installed, run the [instrumented comparison](../tests/e2e/performance.e2e.ts) from the repository root.

```sh
pnpm run build
WEDJAT_MEASURE=1 pnpm run test:e2e performance.e2e.ts
```

The test prints durations in milliseconds. There is no timing threshold for passing. The separate [layout checks](../tests/e2e/layout.e2e.ts) exercise 360 and 375 pixel phone widths and a 1440 pixel desktop, reduced motion, horizontal snapping, focus restoration and theme persistence. All viewport changes are simulated.
