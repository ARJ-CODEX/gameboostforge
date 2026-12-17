# Lessons — GameBoostForge

Owner: A.R.J. Recorded during the 1.0.0 build and reused in later apps.

## Preview drift must be detected against fresh state

A cached power-profile read (10-second cache for polling efficiency) masked a profile
change made between plan preview and confirm, so a stale plan could have started. The
mock stale-plan test caught it. Fix: plan creation and session start force a fresh
power-state read (`snapshot({ forcePower: true })`), and the plan fingerprint comparison
then refuses drifted plans. Lesson: caches are fine for display polling, never for
confirm-time safety decisions.

## Reversible steps first, irreversible steps last

Closing programs cannot be undone, so session start runs governor/profile changes first
and only then sends SIGTERM. A failure in a reversible step rolls completed steps back
before anything irreversible happens. The rollback simulation asserts zero signals were
sent after a mid-plan failure.

## PID reuse is a real hazard for close lists

A selected PID can exit and be reused by an unrelated program before confirm. The close
list therefore carries the process start time from `/proc/<pid>/stat`, re-verified at plan
time, at confirm time (plan fingerprint), and again immediately before signalling, along
with own-UID and critical-blocklist checks.

## Fail-closed beats helpful guessing

If the current governor/profile cannot be read, restore would be impossible, so the plan
is refused with the exact reason. The same applies to missing tools and unavailable
`performance` values. Honest refusal is a feature; silent partial application is a bug.

## Icon framing

The launcher icon frame is inset to about 75% of the canvas with transparency outside, so
circle/squircle/rounded masks never crop the controller or bolt. Verified by
`tools/check-icon.py` at 96/64/48/32 px under all three masks, plus a no-white-pixel scan.
Flat 2D artwork only; glossy black stays inside the frame.

## Mock-first testing for dangerous operations

Governor changes and process termination are never exercised against the real system in
tests. The engine takes injected dependencies (command runner, signal sender, filesystem,
clock, timers), so unit tests and the 3-round simulation assert exact command arrays,
rollback order, cancel behaviour, and blocklist refusals against in-memory fixtures.

## Honest scoring

Readiness components each carry points, maximum, and a plain-language detail line, and the
disclaimer travels with the score into reports. Unknown hardware values score as unknown
with the reason shown, never as invented numbers.

## Packaging: fpm staging needs a roomy TMPDIR

The first .deb build failed with `ENOSPC` inside fpm: it stages the unpacked app
(~240 MB) under `/tmp`, which was a 512 MB tmpfs with parallel builds competing for it.
The AppImage target succeeded because it does not stage the same way. Fix: build the deb
with `TMPDIR` pointing at a workspace directory on the main disk. Lesson: check where a
packager stages files before blaming the package configuration.

## Back/close law (2026-12-17, 1.0.1)

- Root window close previously exited silently. The main process now intercepts `close` (`preventDefault`), asks the renderer for unsaved/running state via `window.__arjCloseState()`, merges main-process state, and shows a native Stay/Exit dialog with Stay as default/cancel. At-risk state for GameBoostForge: an active boost session — exiting restores the previous governor and power profile first.
- Cleanup (child processes, timers, auto-revert/restore where applicable) runs only after Exit is confirmed; a second close attempt while the dialog is open is ignored, and a renderer that does not answer within 1.5 s still gets the plain Stay/Exit prompt.
- Lesson: never let `before-quit` cleanup double as the exit prompt — by then the window is already gone and the user had no choice. Prompt first, clean up second.

## v1.1.0 improvement pass (2026-12-17)

- Trusting a command's exit code is not verification. Governor/profile changes are now read
  back from sysfs/`powerprofilesctl get`; a mismatch rolls back like a failure. Mock fixtures
  gained "command succeeds but value does not change" flags to prove it.
- A session that only restores on clean quit is not fully reversible: a crash or power loss
  would strand the performance governor. The recovery journal (previous values only,
  whitelisted on load, commands always rebuilt) is written before the first change and
  deleted only after a verified restore; if it cannot be written, the session is refused.
- Reading only cpu0's governor hid mixed per-policy governors; restoring would have flattened
  them. All policies are read and mixed values refuse the governor step with an explanation.
- Library value was locked behind a folder picker. Detecting known layouts (Steam
  native/Flatpak/Snap, Heroic, Lutris) and parsing appmanifest files turns a size counter
  into an installed-games list, still read-only and symlink-safe. Detected-path scans are
  re-validated in the main process against the detection list, never renderer-supplied paths.
- Command lines are read only for the user's own processes, only to label likely games, and
  are never shown, stored, or sent anywhere; the guide says so explicitly.


## Gaming motion pass (2026-12-17)

- Bars animate `transform: scaleX`, never `width`, so live sampling cannot cause layout
  thrash. Score/component/advice/card DOM is only rebuilt when its signature changes, so
  entrance stagger does not replay on every sample.
- Particles are capped (64), DPR-capped, run only during a short boost-start burst, and are
  cancelled on hide/pagehide; score RAF is cancelled and settled on hide. No zombie
  timers/RAF after close.
- Reduced motion (in-app setting or system preference) disables canvas sparks and all
  CSS/JS motion; safety flows and timings are unchanged by animation.

- Scale animations on full-width text clip at the frame edge: set
  transform-origin to the anchored side and assert bounding boxes inside
  the card at narrow widths/large fonts. Screenshots must use realistic
  fixture data and wait for particle bursts to finish.
- A cap that silently truncates verification (CPU policies, process list)
  must refuse or warn honestly, never imply full coverage.

## Visual overflow audit (2026-12-17, group 5)

- Hostile-content audit (every view + drawer + modal, 800x600/1024x768/1280x800, default and 22px root font, unbreakable 90-char tokens, long paths/env values, 15-digit numbers injected into every leaf text node) found the shared template had no global wrap/shrink layer: topbar actions, headings, card labels/values and buttons pushed the document 900-1400px wide, and `.card .value{word-break:keep-all}` let big numbers overflow their cards. Fix is an "Overflow law" CSS layer at the end of style.css: `overflow-wrap:anywhere` on body/controls, `min-width:0` on all elements so flex/grid children can shrink, flex-wrap on bars/rows, search/list min-widths capped at 100%, big numbers/timers wrap anywhere inside their card, icon buttons nowrap+ellipsis. Tables keep their horizontal scroll wrapper (allowed).
- `tools/ui-smoke.js` now permanently runs this audit (document overflow <=1px, element bboxes inside the viewport, leaf text fits its container with ellipsis/scroll wrappers allowed, big numbers/timers inside their card) so the law cannot regress silently. Failure screenshots from the audit live in `~/workspace/desktop-overflow-audit-2026-12-17-shots/<app>/`.
- Audit honesty: this is stub-data Electron rendering under xvfb, not a real desktop session; frame-budget smoke checks are load-sensitive under parallel workers (idle p95 83-100ms) and must be re-run on a quiet machine before being called a regression.
- Session timer: the clipped-timer fix (`.session-timer{width:fit-content;max-width:100%;font-size:clamp(34px,9vw,52px)}`) was already present from a concurrent worker; this audit verified the timer bbox stays inside `#sessionPanel` at `127:59:59` at all three sizes and both fonts, and added the overflow layer around it without touching the timer rules or screenshots.
