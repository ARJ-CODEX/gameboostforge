# GameBoostForge — MiniMax re-review request (historical, superseded)

> Historical document for an earlier round; current version is 1.1.7 with later local ping-pong fixes. Kept for the record.

Owner: A.R.J · Brand: FORGE · Platform: Linux (Ubuntu-style desktops), Electron

Please re-review honestly after the 6.5/10 findings on 1.1.0. Score it and
give a publish verdict. Hunt especially in the fixed paths.

## Fixes since 1.1.0

HIGH
1. Pending crash-recovery record can no longer be overwritten: planBoost and
   startSession refuse while recovery is pending, and startSession re-reads
   the journal before writing.
2. defaultRun settles on exit OR close, spawns detached in its own process
   group, kills the whole group on timeout/cancel/quit, and hard-settles
   after SIGKILL. Grandchildren holding pipes cannot hang or orphan.
3. Readiness/live bars use CSSOM transforms (data-scale + element.style);
   CSP is unchanged and inline styles stay blocked. GUI smoke asserts the
   computed transform is non-zero and the bar has real width.

MEDIUM
4. Auto-restore retries every 30 seconds with a visible restoreError and an
   audit entry; the timer is not unref'd.
5. Library guard resolves `..` lexically, path.resolve()s input, realpath()s
   the root, and re-checks the system-folder guard on the real path.
   Detected-library matching compares resolved/real paths.
6. Governor read-back verifies every CPU policy, not only cpu0.

LOW
- Detected libraries dedupe symlink aliases by real path.
- Quit/restore audit wording says "attempting" until restore completes.
- Audit log is flushed on quit (before-quit and close-guard paths).
- Journal update failures are audit-logged and surfaced as journalWarning.
- libraryfolders.vdf libraries are included in Steam manifest listing,
  deduped by appid.
- IPC guard wraps handlers in try/catch; renderer permission requests and
  permission checks are denied by default.

## Gaming motion added

Animated readiness gauge sweep with orbiting accent, eased live
CPU/memory/load bars (transform scaleX only), staggered Before-you-play
checklist, boost energy charge-up with capped (64) spark burst, glowing
primary/danger actions, drawer/view/modal/toast transitions. Motion pauses
when hidden, RAF/timers are cancelled on pagehide, and Reduce motion (in-app
or system) disables canvas and CSS/JS motion. Safety flows unchanged.

## Tests already run locally

- Unit/mock + real-spawn suite: 47/47, three consecutive runs (`npm test`),
  including real grandchild-pipe spawn, plan-while-recovery-pending, and
  auto-restore retry tests.
- Simulation: 171 checks, 3 rounds, mock fixtures only (`npm run simulate`).
- GUI smoke (Xvfb, hostile seeded data): 75/75 checks, including computed
  bar transform/width, boost ignition, overflow at large font, plan modal
  journey, session lifecycle, recovery banner, advice rendering.
  Screenshots: docs/screenshot-dashboard.png, docs/screenshot-boost.png.
- Icon checks: all passed (masks and small sizes).
- Packaged linux-unpacked smoke launched under Xvfb; no leftover processes.

## Known limits

- Real governor/pkexec/power-profile flow has NOT been exercised on physical
  hardware; tests and simulation use injected mocks only (real-spawn tests
  cover only the process runner).
- Builds are unsigned; SHA256SUMS ships with the release.
- Likely-game detection is a heuristic and is labelled as such.
- Battery/thermal/disk advice is best-effort sysfs/statfs.

Package contents: full source, tests, docs, guide, icons, screenshots,
RELEASE_NOTES.md, and SHA256SUMS. The AppImage/deb binaries (~110 MB each,
unsigned) are not in this zip; their SHA-256 hashes are:

```
0296b3a9d3108eed6044b49e8e54c19a61f6128769a471bf02305e0c368b3c07  GameBoostForge-1.1.1-linux-x86_64.AppImage
a50c03fc0781e26bac7182201f6efc9dfc506129438b05bab2c102126b02dab9  GameBoostForge-1.1.1-linux-amd64.deb
0e050de065f9b7f8bac79f4e249814b4c0c36baf700f4b7fa12fafdb23869488  icon-512.png
81ded23ace666e8f644280671f983e1e9864d201854b976429cef6a85ae0d097  RELEASE_NOTES.md
```

No secrets, keystores, or private paths.

## Re-review fixes (7.5/10 conditional)
- dismissRecovery busy/session guard; dismiss disabled during restore.
- Governor verification cap: >256 CPU policies refused honestly at plan
  and read-back instead of partially verified.
- Process table signature guard preserves focus/checkbox clicks; close-list
  pruning beyond 512 listed processes warns visibly.
- libraryfolders.vdf extra roots realpath-checked; retry audit logging
  throttled; dead keyframes removed; session timer clipped-scale fixed
  (transform-origin left, clamp size, bbox GUI assertions), particles no
  longer obscure BOOST ENERGY, clean screenshots.
