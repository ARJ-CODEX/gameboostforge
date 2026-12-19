# GameBoostForge 1.1.7 — Release Notes

Release date: December 19, 2026
Owner and author: A.R.J

Recovery and safety release: corrupt or invalid crash-recovery records fail closed without false success, rollback after a cancelled step does not re-prompt when nothing changed, protected close-list coverage is broader, the navigation drawer scrolls at short heights, and auto-restore documentation matches exponential backoff.

Assets: `GameBoostForge-1.1.7-linux-x86_64.AppImage`, `GameBoostForge-1.1.7-linux-amd64.deb`, and `SHA256SUMS`. Builds are **unsigned**; verify the checksums before running. Existing settings and user data are preserved.

---

# GameBoostForge 1.1.6 — Release Notes

Release date: December 19, 2026
Owner and author: A.R.J

Readiness score honesty release: mixed CPU governors are scored and
reported as mixed instead of full performance, CPU percentages require
a real sampling window so heavy counts and before/after measurements
are not measurement noise, and an unreported CPU clock earns no clock
points.

Assets: `GameBoostForge-1.1.6-linux-x86_64.AppImage`,
`GameBoostForge-1.1.6-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved.

---

# GameBoostForge 1.1.5 — Release Notes

Release date: December 19, 2026
Owner and author: A.R.J

Safety and reliability release: expanded protected-process list for all
major Linux desktops, second-instance audit protection, persistent recovery
after failed rollback or exit restore, recovery that only restores applied
changes, fresh after-session measurements, deeper library-scan system-folder
guards, focus-preserving process table, UTF-8-safe command output, private
report exports, and modal focus trapping.

Assets: `GameBoostForge-1.1.5-linux-x86_64.AppImage`,
`GameBoostForge-1.1.5-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved.

---

# GameBoostForge 1.1.4 — Release Notes

Release date: December 18, 2026
Owner and author: A.R.J

Scrollability fix: the navigation drawer now scrolls vertically
(`overflow-y: auto`), so all drawer items and the drawer footer stay
reachable in short windows and at larger font sizes. Found in the
December 18, 2026 scrollability audit. No other behaviour changes.

Testing: the automated test suite passed 59/59 (npm test) and the simulation passed all 171 checks (3 rounds, mock fixtures only — not real hardware). Real Ubuntu desktop and real hardware
verification of this build remain untested; do not treat the automated
results as real-device proof. Real governor/pkexec hardware flow remains unverified on a physical desktop.

Assets: `GameBoostForge-1.1.4-linux-x86_64.AppImage`, `GameBoostForge-1.1.4-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved.

---

# GameBoostForge 1.1.3 — Release Notes

Release date: December 18, 2026
Owner and author: A.R.J

Durability and efficiency release: fsync-durable crash-recovery journal,
coalesced snapshots, no sampling while hidden, strict command-output cap,
single library scan at a time with responsive yielding, journal warnings
surfaced in the session, and CI. Tests: 59/59 unit (incl. real-spawn) +
171 simulation checks.

Assets: `GameBoostForge-1.1.3-linux-x86_64.AppImage`,
`GameBoostForge-1.1.3-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved. Real governor/pkexec hardware flow remains
unverified on a physical desktop.

---

# GameBoostForge 1.1.2 — Release Notes

Release date: December 18, 2026
Owner and author: A.R.J

Hardening release: 128-bit random boost plan IDs; single-use plan,
latest-preview-only, and concurrent double-start behaviour are now
covered by dedicated tests (54/54 unit + real-spawn, 171 simulation
checks). All verified MiniMax review findings remain fixed.

Assets: `GameBoostForge-1.1.2-linux-x86_64.AppImage`,
`GameBoostForge-1.1.2-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved. Real governor/pkexec hardware flow remains
unverified on a physical desktop.

---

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
