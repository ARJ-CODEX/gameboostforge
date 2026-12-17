# GameBoostForge 1.1.1 — Release Notes

Release date: December 17, 2026
Owner and author: A.R.J

Gaming-motion and hardening release:

- Animated readiness gauge sweep, eased live CPU/memory/load bars, staggered
  Before you play checklist, boost energy charge-up with capped spark burst,
  glowing primary actions, and view transitions. Transform/opacity only,
  pauses when hidden, fully disabled by Reduce motion.
- Pending crash-recovery records are never overwritten by a new session.
- Command runner cannot hang on grandchildren holding pipes and kills the
  whole process group on timeout, cancel, and quit.
- Auto-restore retries with a visible error; governor read-back checks every
  CPU policy; library path guard resolves `..` and real paths.

Assets: `GameBoostForge-1.1.1-linux-x86_64.AppImage`, `GameBoostForge-1.1.1-linux-amd64.deb`, and `SHA256SUMS`. Builds are **unsigned**; verify the checksums before running. Existing settings and user data are preserved. Real governor/pkexec hardware flow remains unverified on a physical desktop; the lifecycle is covered by mock tests, simulation, and real-spawn process-group tests.

---

# GameBoostForge 1.1.0 — Release Notes

Release date: December 17, 2026
Owner and author: A.R.J

Improvement release, including the back/close law (closing asks Stay/Exit first, Stay is the
default; exiting during a boost session restores previous values first):

- Crash-recovery journal with restore offer after an interrupted session.
- Read-back verification of every governor/profile change and restore.
- Before you play checklist (swap, battery, heat, disk space, heavy programs, power).
- Automatic game-library detection and installed-games list from library manifests.
- Mixed per-CPU governor detection with honest refusal; likely-game labelling in the close list.
- Gaming motion: readiness gauge sweep, eased live bars, staggered checklist, boost
  charge-up with capped sparks, glowing actions, and view transitions; reduced-motion safe.

Assets: `GameBoostForge-1.1.0-linux-x86_64.AppImage`, `GameBoostForge-1.1.0-linux-amd64.deb`, and `SHA256SUMS`. Builds are **unsigned**; verify the checksums before running. Existing settings and user data are preserved. Real governor/pkexec hardware flow remains unverified on a physical desktop; the lifecycle is covered by mock tests and simulation.

---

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
