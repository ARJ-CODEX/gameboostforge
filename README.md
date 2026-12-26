# GameBoostForge

FORGE brand. Owner and author: A.R.J. Repository: https://github.com/ARJ-CODEX/gameboostforge

Owner: A.R.J · Brand: FORGE · Version: 1.1.8 · Platform: Linux (Ubuntu-style desktops)

GameBoostForge measures how ready your computer is for a gaming session and can apply a
temporary, reversible boost session — with an exact preview before anything changes and
automatic restore of previous values when the session ends. It works fully offline.

## Honest by design

- The readiness score (0–100) describes hardware headroom and current configuration, with
  every component explained. It is **not a benchmark and does not predict frame rates**.
  GameBoostForge never claims a percentage improvement.
- Before/after snapshots show measured load, memory, and score so you can judge effects
  yourself.
- If a boost action is unavailable or its previous value cannot be read for later restore,
  the plan is refused (fail-closed) instead of guessing.

## Features

- **Readiness score** from processor, memory, graphics detection (lspci when installed,
  otherwise DRM device IDs), Vulkan driver-file and vulkaninfo/glxinfo presence, current
  load, heavy processes, CPU governor, and power profile — each component scored and
  explained in plain language.
- **Heavy processes** sorted by CPU then memory, with a protected close list: only your own
  programs can be selected; known system/desktop processes, other users' processes, ancestors of
  GameBoostForge, and GameBoostForge itself are protected and cannot be selected;
  anything whose owner or identity cannot be verified is protected too.
- **Before you play checklist**: swap-in-use, on-battery, hot thermal zone, low free disk
  space, heavy programs, and below-performance power settings — advice only, nothing changed.
- **Game library scan**: known library folders (Steam native/Flatpak/Snap, Heroic, Lutris,
  Games) are detected automatically; any folder can be scanned read-only for size, files,
  folders, executables, largest top-level folders, and file types. Steam-style
  `appmanifest_*.acf` files are listed as installed games with reported size on disk.
  Symbolic links are counted, never followed. Nothing is modified.
- **Boost sessions** with exact preview and confirm:
  - CPU governor to `performance` via `pkexec` + `cpupower` (system administrator prompt;
    GameBoostForge never sees your password), restored afterwards.
  - Power profile to `performance` via `powerprofilesctl` when present, restored afterwards.
  - Optional close list: SIGTERM to programs you selected (never a force-kill), with
    PID-reuse re-verification immediately before signalling.
  - Session timer, optional auto-restore (15/30/60/120 minutes), before/after resource
    snapshot, and restore attempt if you quit mid-session.
  - Every change is read back and verified; a crash-recovery journal of previous values is
    written before the first change, so an interrupted session can be restored on next start.
  - Mixed per-CPU governors are refused with an explanation instead of being flattened;
    programs running from a game library are labelled "likely a game" before closing.
- **Audit log** of every plan, refusal, change, restore, and cancellation, stored only on
  this device, plus local text/JSON report export.
- Gaming motion: readiness gauge sweep, eased live CPU/memory/load bars, staggered
  checklist, boost charge-up with capped sparks, glowing actions, and view transitions
  (transform/opacity only; pauses when hidden; fully disabled by Reduce motion).
- Hamburger navigation with Back, reduced-motion support, large readable type, and a
  complete in-app guide (also in `GUIDE.md`).
- **Pro & Sponsor**: Pro is planned architecture only in this release — no Pro checkout
  yet and nothing to pay for Pro. To support A.R.J voluntarily, use the coffee icon in
  the app or the official donate page (https://arj-donate.pages.dev). The free release
  is fully usable.

## Safety model

- Sandboxed renderer (`contextIsolation`, no Node integration), narrow preload bridge,
  validated IPC with sender checks, strict Content-Security-Policy with
  `connect-src 'none'` — the interface cannot make network requests.
- Commands run with fixed argument arrays (`spawn`, never a shell). Every child process is
  tracked, time-bounded, output-capped, and killed on cancel or quit: no zombie or orphaned
  workers.
- Single instance. Settings and audit log are stored with owner-only permissions.
- Reversible steps run before irreversible ones; a failure rolls completed steps back before
  any program is closed. A failed restore keeps the session open with the exact error so it
  can be retried — GameBoostForge never claims a restore that did not happen.

## Install

Release assets (unsigned — verify `SHA256SUMS` first):

- `GameBoostForge-1.1.8-linux-x86_64.AppImage` — make executable and run.
- `GameBoostForge-1.1.8-linux-amd64.deb` — install with your package manager.

Optional system tools are detected when present and never installed for you: `lspci`
(graphics names), `glxinfo` / `vulkaninfo` (presence reporting), `cpupower` + `pkexec`
(governor), `powerprofilesctl` (power profile).

## Development

```sh
npm install
npm test          # unit + mock-engine tests (no real system changes)
npm run simulate  # heavy mock simulation, 3 rounds
npm run bench     # Rust vs JavaScript process-table parsing benchmark
npm start         # run the app
npm run dist:linux
```

Tests and simulations never change a real governor,
power profile, or process.

## License

Proprietary A.R.J license — see `LICENSE`. Copyright (c) A.R.J. All rights reserved.

## Download

GameBoostForge 1.1.8 for Linux x86-64 (AppImage and `.deb`, unsigned) is published by
A.R.J at https://github.com/ARJ-CODEX/gameboostforge/releases — download the
`GameBoostForge-1.1.8-linux-x86_64.AppImage` or `GameBoostForge-1.1.8-linux-amd64.deb` asset
and verify it against the release `SHA256SUMS` file before running.

AppImage note: on Ubuntu 24.04 and newer the AppImage needs FUSE 2
(`sudo apt install libfuse2t64`), or run it with `--appimage-extract-and-run`.
The `.deb` declares both pre- and post-t64 library names
(`libasound2 | libasound2t64`, `libgtk-3-0 | libgtk-3-0t64`,
`libatspi2.0-0 | libatspi2.0-0t64`) so it installs on either generation.

## Closing the app

Closing the GameBoostForge window always asks first: choose **Stay** to keep using
the app, or **Exit** to close it. Stay is the safe default. If unsaved data
or a running operation could be affected, the dialog says exactly what will
happen before you decide, and cleanup runs only after you confirm Exit, so
no helper processes or timers are left behind.
