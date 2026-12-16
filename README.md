# GameBoostForge

FORGE brand. Owner and author: A.R.J. Official GitHub: https://github.com/ARJ-CODEX — repository: https://github.com/ARJ-CODEX/gameboostforge

Owner: A.R.J · Brand: FORGE · Version: 1.0.0 · Platform: Linux (Ubuntu-style desktops)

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
  programs can be selected; system/desktop processes, other users' processes, ancestors of
  GameBoostForge, and GameBoostForge itself can never be selected.
- **Game library scan**: choose any folder for a read-only count of size, files, folders,
  executables, largest top-level folders, and file types. Symbolic links are counted, never
  followed. Nothing is modified.
- **Boost sessions** with exact preview and confirm:
  - CPU governor to `performance` via `pkexec` + `cpupower` (system administrator prompt;
    GameBoostForge never sees your password), restored afterwards.
  - Power profile to `performance` via `powerprofilesctl` when present, restored afterwards.
  - Optional close list: SIGTERM to programs you selected (never a force-kill), with
    PID-reuse re-verification immediately before signalling.
  - Session timer, optional auto-restore (15/30/60/120 minutes), before/after resource
    snapshot, and restore attempt if you quit mid-session.
- **Audit log** of every plan, refusal, change, restore, and cancellation, stored only on
  this device, plus local text/JSON report export.
- Hamburger navigation with Back, reduced-motion support, large readable type, and a
  complete in-app guide (also in `GUIDE.md`).
- **Pro & Sponsor**: planned architecture only in this release — no checkout, no wallet
  address, nothing to pay. The free release is fully usable.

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

- `GameBoostForge-1.0.0-linux-x86_64.AppImage` — make executable and run.
- `GameBoostForge-1.0.0-linux-amd64.deb` — install with your package manager.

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

Tests and simulations use in-memory mock fixtures only: they never change a real governor,
power profile, or process.

## License

Proprietary A.R.J license — see `LICENSE`. Copyright (c) A.R.J. All rights reserved.
