# Review operations

After setup, run `"$WEDJAT" docs operations` for the full guide. The same text is available at `docs/agents/operations.md` in the Wedjat checkout.

## Private handoff

See [Private handoff](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#private-handoff) for scoped reviewer links.

### Watch for feedback

When the host signals background completion, export `WEDJAT_WATCH_MODE=command` before issuing links and run one [`wedjat watch`](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#watch-for-feedback) per review. Stop the previous watcher before switching. Read and rearm from the last durable processing checkpoint. Never save the event cursor as a checkpoint.

### T3 Code

See [T3 Code](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#t3-code) for optional host integration.

### T3 feedback notifications

If background completion is unavailable, see [T3 feedback notifications](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#t3-feedback-notifications) for the idle-thread fallback.

### Other private routes

See [Local and forwarded links](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#local-and-forwarded-links).

### Verification and revocation

See [Verification and revocation](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#verification-and-revocation).

## Delivery and revisions

See [Delivery and revisions](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#delivery-and-revisions) for processing submissions and [Read inline comments](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#read-inline-comments) for interpreting annotations.

## Recovery

See [Recovery](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/operations.md#recovery) to resume a review.
