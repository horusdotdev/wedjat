import type { FeedbackPage } from "../contracts";
import { wedjat } from "./client";

export const watchUsage = `wedjat watch REVIEW_ID [--since CURSOR] [--timeout MS]
    Wait on a live owner from the processing cursor (default 0).
    Exit 0 prints one feedback event. Its cursor is for notification only.
    Nothing is acknowledged. Exit 2 is a silent timeout
    (default 24h, 1–2147483647 ms). Invalid input or owner failure exits 1.`;

export async function watch(reviewId: string | undefined, options: string[]) {
  if (!options.length && (reviewId === "--help" || reviewId === "-h"))
    return console.log(watchUsage);
  if (!reviewId || reviewId.startsWith("-")) throw new Error(watchUsage);
  let since: number | undefined;
  let timeout: number | undefined;
  for (let i = 0; i < options.length; i += 2) {
    const flag = options[i];
    const raw = options[i + 1];
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value)) throw new Error(watchUsage);
    if (flag === "--since" && since === undefined) since = value;
    else if (flag === "--timeout" && timeout === undefined && value > 0 && value <= 2147483647)
      timeout = value;
    else throw new Error(watchUsage);
  }

  since ??= 0;
  timeout ??= 86400000;
  const end = performance.now() + timeout;
  // Bound even a stalled RPC. This foreground reader owns no resources in the
  // review, so normal SIGINT/SIGTERM handling can also terminate it immediately.
  const timer = setTimeout(() => process.exit(2), timeout);
  try {
    const review = await wedjat.attach(reviewId);
    for (;;) {
      const remaining = Math.ceil(end - performance.now());
      if (remaining <= 0) break;
      const page: FeedbackPage = await review.feedback
        .wait({ since, timeout: Math.min(30000, remaining) })
        .catch(() => {
          throw new Error("Review owner unavailable while waiting for feedback.");
        });
      if (performance.now() >= end) break;
      if (page.submissions.some((s) => !s.acknowledgedBy.includes("coordinator"))) {
        console.log(JSON.stringify({ event: "feedback", reviewId, cursor: page.cursor }));
        return;
      }
      since = page.cursor;
    }
    process.exitCode = 2;
  } finally {
    clearTimeout(timer);
  }
}
