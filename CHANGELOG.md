# Changelog

## 1.1.9 — December 27, 2026

- Interface cleanup: the redundant author label was removed from the app interface. The © A.R.J line and the GitHub, apps home, and coffee donate icons remain in place.

## 1.1.8 — December 26, 2026

- A.R.J link icons updated: the GitHub, apps home (`arj-home.webp`), and
  coffee donate (`arj-donate.webp`) icons in the menu and footer use the
  current A.R.J artwork.

## 1.1.7 — December 19, 2026

- Corrupt or invalid crash-recovery journal records now fail closed
  everywhere: planning/starting refuse, the record is never silently
  discarded or overwritten, Restore is unavailable for a corrupt record
  (no false success), and Dismiss remains the explicit way forward.
- Navigation drawer scrolls vertically at short window heights.
- Auto-restore retry documentation matches the exponential backoff
  (30 seconds doubling to 10 minutes).
- Rollback after a cancelled/failed step no longer re-prompts when the
  value never changed; kernel threads, the X server, dead processes,
  and running as root are protected in the close list; library-scan
  cancellation is reported calmly and progress polling survives the
  folder dialog.

## 1.1.6 — December 19, 2026

- Readiness score honesty fixes: mixed CPU governors no longer earn full
  "performance" credit just because cpu0 is at performance; the score
  detail, checklist, boost hint, and reports name every governor in use
  and state that the governor step is refused on mixed policies.
- CPU percentages require a sampling window of at least 0.5 seconds;
  shorter re-reads report "measuring" instead of fake values, and
  plan/start re-reads no longer reset the sampling baseline, so heavy
  counts and before/after measurements stay meaningful.
- An unreported CPU clock earns no clock points instead of the same
  credit as a known low clock.
- Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS.
  Existing settings and user data are preserved.

## 1.1.5 — December 19, 2026

- Protected close list expanded to desktop shells, panels, window managers,
  session managers, and polkit agents on KDE, Xfce, Cinnamon, Sway, Hyprland,
  GNOME, LXQt, MATE, and other desktops.
- A second app instance can no longer overwrite the audit log.
- Failed rollback or exit restore now surfaces a persistent recovery record
  and asks before exiting; recovery restores the recorded intended/applied changes,
  and restore retries skip steps already restored.
- After-session snapshot is always sampled after restore; library scans never
  descend into /proc, /sys, or /dev; process list keeps heavy/new processes
  visible, preserves keyboard focus, and shows more rows with Heavy only off.
- UTF-8-safe command output, private (0600) report exports, settings that
  only change in memory after a successful save, modal/drawer focus trap,
  and renderer guards against unexpected sampling responses.
- Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS.
  Existing settings and user data are preserved.

## 1.1.4 — December 18, 2026

- Scrollability fix: the navigation drawer now scrolls vertically (`overflow-y: auto`), so all drawer items and the drawer footer stay reachable in short windows and at larger font sizes. Found in the December 18, 2026 scrollability audit.
- Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS. Existing settings and user data are preserved.

## 1.1.3 — December 18, 2026

- Crash-recovery journal writes are fsync-durable (file + directory) and
  serialized per file with unique temp names.
- Concurrent snapshots coalesce into one sampling pass; no sampling CPU
  while the window is hidden; process command lines are cached by
  pid+start-time.
- Command output cap is strict; a second library scan is refused while one
  runs and large scans yield to keep the main process responsive.
- Journal-update failures surface as a session warning; a failed
  after-session snapshot no longer blocks a completed restore.
- CI workflow runs the unit suite and simulation on every push/PR.

## 1.1.2 — December 18, 2026

- Hardening toward a 9/10 review: boost plan IDs are now 128-bit random
  (unguessable), with new tests proving plans are single-use, only the
  latest preview can be confirmed, and concurrent double-start lets
  exactly one session win and restores exactly once.
- All verified MiniMax findings from the 1.1.0/1.1.1 reviews remain fixed
  and covered: recovery-record overwrite, process-group kill with
  grandchild-pipe real-spawn tests, CSP-safe bar transforms with computed
  style checks, auto-restore retry, every-policy governor read-back,
  path/realpath library guard, symlink dedupe, audit flush on quit.
- Guide updated in the app and in GUIDE.md. Native Linux AppImage and
  `.deb` rebuilt, unsigned, with SHA256SUMS. Real governor/pkexec flow
  still requires physical-hardware verification.

## 1.1.1 — December 17, 2026

- Gaming motion: animated readiness gauge sweep with orbiting accent, eased live
  CPU/memory/load bars, staggered Before you play checklist, boost energy charge-up with
  capped spark burst, glowing primary actions, and view transitions. Transform/opacity
  only, pauses when hidden, no leftover timers/RAF, fully disabled by Reduce motion.
  Bars use CSSOM transforms (CSP inline styles stay blocked; CSP is not weakened).
- A pending crash-recovery record can no longer be overwritten: planning or starting a
  new session is refused until recovery is restored or dismissed.
- Command runner settles on exit or close, kills the whole process group on
  timeout/cancel/quit, and hard-settles after SIGKILL, so grandchildren holding pipes
  cannot hang the app or be orphaned.
- Auto-restore retries every 30 seconds with a visible error instead of silently
  doing nothing when busy or when restore fails.
- Library path guard resolves `..` and real paths before the system-folder check;
  detected libraries dedupe symlink aliases; `libraryfolders.vdf` libraries are included.
- Governor read-back verifies every CPU policy, not only cpu0.
- Audit log is flushed on quit; IPC handlers are guarded; renderer permission requests
  are denied; journal update failures are reported in the audit log.
- Guide updated in the app and in GUIDE.md. Native Linux AppImage and `.deb` rebuilt,
  unsigned, with SHA256SUMS.

## 1.1.0 — December 17, 2026

- Crash-recovery journal: previous governor/profile are recorded before the first reversible
  change; an interrupted session offers restore on next start. Journal write failure refuses
  the session (fail-closed).
- Read-back verification: every governor/profile apply and restore is verified against the
  system value; a mismatch is treated as failure and rolled back.
- Before you play checklist: swap pressure, battery, thermal zone, free disk space, heavy
  programs, and power settings, as advice only.
- Automatic game-library detection (Steam native/Flatpak/Snap, Heroic, Lutris, Games) with
  one-click read-only scans; Steam-style appmanifest files listed as installed games.
- Mixed per-CPU governors are detected and the governor step is refused with an explanation.
- Running programs from a game-library layout are labelled "likely a game" and warned about
  in the plan preview.
- Guide updated in the app and in GUIDE.md. Native Linux AppImage and `.deb` rebuilt,
  unsigned, with SHA256SUMS.

## 1.0.1 — December 17, 2026

- Back/close law: closing the window now asks Stay/Exit first (Stay is the default), with stronger wording naming anything unsaved or still running (an active boost session — exiting restores the previous governor and power profile first). Cleanup runs only after Exit is confirmed, leaving no zombie or orphaned processes.
- Internal navigation stays immediate unless unsaved data or a running operation would be affected.
- Guide updated in the app and in GUIDE.md. Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS.


Owner: A.R.J. All notable changes to GameBoostForge are recorded here.

## 1.0.0

- Initial release: readiness score, heavy processes with protected close list, read-only
  game library scan, reversible boost sessions with exact preview/confirm, session timer
  and auto-restore, before/after snapshots, audit log, local report export, in-app guide,
  AppImage and .deb packaging (unsigned).
