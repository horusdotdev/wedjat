# Private second-device review

The checked-in driver supports loopback and an existing SSH route. Run it from the Wedjat repository root with Bun and a production `dist/wedjat` built from the same checkout. For SSH, the reviewer machine needs a POSIX shell, Node on the noninteractive SSH path, a directory with `@playwright/test` installed, and that version's Chromium. It needs no Wedjat installation.

## Local rehearsal

```sh
bun run tests/forward/run.ts --local
```

This runs both processes locally using the loopback HTTP proxy. Record this result separately from any device test.

### Verification on 2026-12-30

Both the command above and `pnpm run test:forward` passed on macOS arm64 with the production Wedjat 0.1.0 executable (SHA-256 `12914866217db5217f0cea7c5a0ac1c29b8af9049adccd406134f30d6dcc73d2`). Chromium decoded the image, restored the private draft in a fresh tab, and submitted one entry. The owner received the expected note and revision. The same browser document showed the update, retained the earlier note until switching, and displayed it in history afterward. The temporary review directories were removed. The test allows either live notifications or polling to trigger the update.

## Two-machine WebRTC test

On 2026-12-30, Chrome 159 on macOS opened a review served by the compiled Linux owner at commit `30794a8`. A temporary authenticated WebRTC fixture privately forwarded reviewer HTTP traffic between the two machines.

1. Chrome decoded a 32 × 20 image, saved a private draft and recovered it after a reload.
2. An intentional disconnection returned HTTP 503. The producer published revision 2 during the outage.
3. After reconnection, the open document showed the new revision without another reload and retained the private draft. Cleanup was confirmed.

This run verified remote viewing, saving and reconnection on that build. The temporary fixture is separate from the checked-in driver. Submission and receipt checks above ran on loopback. Native T3 Desktop forwarding and the SSH driver remain unverified. The Mac lacked matching SSH trust records for both linked hosts and Tailscale was stopped. No trust or network settings were changed.

## Private HTTP through T3 Desktop

[T3 documents desktop port forwarding](https://t3.codes/docs/remote-access#browser-on-a-remote-environment) separately from agent links. To keep this Mac as owner, the reviewer machine needs an existing T3 Desktop connection to this Mac with the preview tunnel available. The agent link alone does not establish that connection. The preview tools available in this thread cannot select a linked desktop as the browser host.

1. Keep a temporary review running on the owner. Read only the reviewer port from `new URL(review.origin).port`. The automated local rehearsal tears down its owner too quickly for this manual check.
2. On the reviewer desktop, select the owner environment and forward that port through **Servers** or **Forwarded ports**. Use the resulting localhost address on the reviewer machine. Leave the control socket private.
3. Check anonymous GETs from that machine with no cookies or invitation. The production loopback baseline was `200` with the Wedjat page at `/`, `401` at `/api/assets/probe`, and `404` at `/control`. Record the machine roles and results. A streamed tab running on the owner cannot establish second-device HTTP reachability.
4. Remove the forward, stop the owner and remove the temporary home. This probe checks HTTP routing only. The authenticated Playwright driver below uses SSH stdin to deliver its invitation.

## Existing private SSH route

Use only the authorized linked machine's verified local name. The examples assume the same login name on both machines. Replace the account and project path as appropriate. The absolute path must use plain letters, numbers, underscores, dots, hyphens and slashes.

```sh
target=TrizumBox.local  # or TrizumBook-Pro.local
ssh-keygen -F "$target" >/dev/null &&
  ssh -F /dev/null -a -x -T -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UpdateHostKeys=no -o ConnectTimeout=8 "$target" \
    'cd /absolute/playwright/project && node -e "require(\"@playwright/test\").chromium.launch().then(b => b.close())"'
```

Proceed only after a successful check. If a different account is authorized, use `user@"$target"` for SSH and the driver, keeping the host name alone for the trust lookup. The driver uses default SSH identities or the existing local agent, port 22, and no SSH config, agent forwarding, X11 or interactive prompts. Stop on missing trust, key mismatch, denied access or unavailable forwarding. Do not enroll keys, change permissions, start Tailscale, enable SSH or publish a listener.

```sh
bun run tests/forward/run.ts "$target" /absolute/playwright/project
```

OpenSSH forwards a random remote Unix socket to the owner's IPv4 loopback reviewer port. The remote worker checks socket ownership and private mode before opening a temporary browser-facing listener on `127.0.0.1`. The control socket stays on the owner. The scoped, expiring feedback invitation travels over SSH stdin. Never paste an invitation into a command, task, log or report.

The driver publishes a 32 × 20 PNG in a fresh temporary `WEDJAT_HOME`. A separate runner opens the owner after creation. Chromium decodes the still, saves a note and recovers it in a fresh tab. The owner checks that drafts remain private, then verifies one submitted entry against the original revision. The browser must show the new revision without reloading, keep the old note visible until switching, and show it in history afterward. The driver closes the browser, tunnel and owner and removes temporary data on exit. Allow the cleanup to complete after Ctrl-C.

## Linked T3 handoff if this Mac lacks a route

Use the linked environment inventory to identify TrizumBook Pro and TrizumBox. A reachable T3 link alone establishes no SSH trust. When delegation is authorized, give a linked worker the following brief without any secrets.

> Check only pre-existing private SSH trust from this machine to the other named linked machine using the preflight above. Report the direction, whether strict batch login works, and whether Node, Playwright, Chromium and private stream-local forwarding are available. Do not change trust or permissions, scan hosts or expose a port. If this machine has the matching Wedjat checkout, production executable and Bun, run the driver here against the other authorized device. Report the exact device roles, pass or failing stage and cleanup status only. Keep credentials out of task messages.

If the original Mac must remain the owner, report any alternate direction separately. A reversed run or a local rehearsal cannot confirm that specific route. If no approved SSH path exists, leave the SSH check pending.
