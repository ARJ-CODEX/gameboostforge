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
