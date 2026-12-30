# Private second-device review

Run from the Wedjat repository root with Bun and a production `dist/wedjat` built from the same checkout. The packaging probe cannot display the reviewer. The reviewer machine needs a POSIX shell, Node on the noninteractive SSH path, a directory with `@playwright/test` installed, and that version's Chromium. It needs no Wedjat installation.

## Local rehearsal

```sh
bun run tests/forward/run.ts --local
```

This runs both processes locally using the loopback HTTP proxy. Record this result separately from any device test.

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

If the original Mac must remain the owner, report any alternate direction separately. A reversed run or a local rehearsal cannot confirm that specific route. If no approved SSH path exists, leave the device check pending.
