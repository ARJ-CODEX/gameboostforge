# Changelog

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
