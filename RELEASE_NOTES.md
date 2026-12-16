# GameBoostForge 1.0.0 — Release Notes

Owner: A.R.J · Brand: FORGE · Platform: Linux x86_64 (Ubuntu-style desktops)

## What is new

First release of GameBoostForge.

- Honest readiness score (0–100) with explained components: processor, memory, graphics
  detection, current load, and power settings. Not a benchmark; no frame-rate claims.
- Heavy process list with a protected close list (own programs only; system, desktop,
  other-user, ancestor, and self processes can never be selected).
- Read-only game library folder scan with per-folder sizes and file-type summary.
- Reversible boost sessions with exact preview and confirm: CPU governor via pkexec +
  cpupower, power profile via powerprofilesctl, optional SIGTERM close list, session
  timer, optional auto-restore, before/after snapshot, and full audit log.
- Local text/JSON report export. Fully offline.
- Complete in-app guide and `GUIDE.md`.

## Assets

- `GameBoostForge-1.0.0-linux-x86_64.AppImage`
- `GameBoostForge-1.0.0-linux-amd64.deb`
- `SHA256SUMS` (verify before installing)

## Signing status

Both assets are **unsigned**. Verify the SHA-256 checksums in `SHA256SUMS` before use.

## Known limits

- Governor changes require `cpupower` and `pkexec`; power-profile changes require
  `powerprofilesctl`. Missing tools are reported and those actions are refused
  (fail-closed), never faked.
- Graphics names require `lspci`; without it, DRM device IDs are shown.
- Closed programs are not restarted, and programs that ignore SIGTERM stay running
  (GameBoostForge never force-kills).
- Real-desktop verification of the administrator prompt flow is still pending; the full
  session lifecycle is covered by mock-fixture tests and simulation.
