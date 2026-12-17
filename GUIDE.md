# GameBoostForge Guide

Owner: A.R.J · Brand: FORGE · Version: 1.1.1

This guide is also available inside the app (hamburger menu → Guide).

## What GameBoostForge does

GameBoostForge measures how ready this computer is for a gaming session and can apply a
temporary, reversible boost session: CPU governor to performance, power profile to
performance, and optionally closing programs you select. It also scans a game library
folder you choose, read-only. Everything works offline on this device.

## Honest limits: no frame-rate claims

The readiness score (0–100) describes hardware headroom and current configuration:
processor, memory, graphics detection, current load, and power settings. It is not a
benchmark and does not predict frame rates or game performance. GameBoostForge never
claims a percentage improvement. The before/after snapshot shows measured load, memory,
and score so you can judge the effect yourself.

## Readiness view

The animated score ring sweeps to the measured score and the component and live
CPU/memory/load bars ease to their values; the Before you play checklist items stagger in.
Boost start plays a short energy charge-up with a capped spark burst. Motion uses
transform/opacity only, pauses when the window is hidden, and is fully disabled by the
Reduce motion setting or the system reduced-motion preference. The score ring and
component bars explain exactly where points come from. Graphics
detection uses lspci when installed, otherwise DRM device IDs from the system. Vulkan
driver files and the presence of vulkaninfo/glxinfo are reported as installed-or-not;
GameBoostForge does not run graphics benchmarks. Unknown values are labelled as not
reported instead of being guessed.

The **Before you play** checklist adds practical warnings the score alone cannot show:
swap in use (memory pressure), running on battery, a hot thermal zone, little free disk
space on the home filesystem, many heavy programs, and power settings below performance.
It is advice only and changes nothing.

## Heavy Processes and the close list

Processes are sorted by CPU use, then memory. You may tick only your own programs.
System and desktop processes, other users' processes, ancestors of GameBoostForge, and
GameBoostForge itself are protected and cannot be selected. Closing sends SIGTERM, which
asks a program to exit; GameBoostForge never force-kills. Save your work first: unsaved
work in a closed program may be lost, and closed programs are not restarted. A program
running from a known game-library layout is labelled "likely a game" (a heuristic, not a
certainty), and the plan preview warns again before such a program is closed.

## Game Library

Choose any folder to scan it read-only: total size, file and folder counts, executable
count, size per top-level folder, and largest file types. Symbolic links are counted but
never followed. Very large trees stop at a safety cap and say so. Nothing is modified,
moved, or deleted.

Known library folders in your home directory (Steam in its native, Flatpak, and Snap
layouts, Heroic, Lutris, and a plain Games folder) are detected automatically and offered
as one-click read-only scans. When a scanned folder contains Steam-style
`appmanifest_*.acf` files, the installed games are listed by name with their reported
size on disk.

## Boost Session: exact preview, then confirm

Select actions and press "Preview exact plan". The preview lists the exact commands and
signals in order, plus the exact restore actions. Nothing changes until you tick the
understanding box and confirm. If a tool is missing, the current value cannot be read for
later restore, or system state changes after the preview, the plan is refused and nothing
is changed (fail-closed).

## CPU governor and administrator approval

Changing the CPU governor uses pkexec with cpupower, so the system shows its own
administrator approval prompt. GameBoostForge never sees or stores your password. If you
cancel the prompt, the step fails and any completed reversible steps are rolled back.
Ending the session restores the previous governor, which asks for approval again.

## Power profile

When powerprofilesctl is installed, the session can set the performance profile and
restore your previous profile at the end. If the tool or the performance profile is not
available on this device, the plan says so and refuses that action instead of pretending.

## Session timer, auto-restore, and quitting

The session timer counts up while a session is active. You can choose auto-restore after
15, 30, 60, or 120 minutes, or end the session manually. If you quit GameBoostForge during
a session, it first attempts to restore previous values (the administrator prompt may
appear). If a restore step fails, the session stays open with the exact error so you can
retry; GameBoostForge never claims a restore that did not happen.

Every governor/profile change is read back after it runs and treated as failed if the
system does not actually show the requested value. Before the first reversible change,
GameBoostForge writes a small recovery journal (previous governor/profile only) in its
app data folder. If the app or computer stops mid-session, the next start shows an
"Interrupted boost session found" banner offering to restore the previous values or keep
the current ones. The journal is deleted after a clean restore. While a recovery record is waiting, planning or starting a new session is refused so the record can never be overwritten. If auto-restore cannot finish, it retries every 30 seconds and shows the error instead of silently giving up. If different CPU
policies use different governors, the governor step is refused with an explanation
instead of flattening them into one value that could not be restored exactly.

## Audit log and reports

Every plan, refusal, change, restore, and cancellation is written to the audit log, stored
only on this device. Export a text or JSON report from Audit & Report. Reports are
generated locally from fresh system data and are never sent anywhere.

## Data safety and privacy

GameBoostForge is fully offline: the interface cannot make network requests, and no data
leaves this device. It reads processor, memory, load, graphics, power, and process
information from the local system. Your own processes' command lines are checked locally only to label likely games; they are not shown, stored, or sent anywhere. Settings
and the audit log live in the app data folder with owner-only permissions.

## Troubleshooting

- Governor unavailable: install cpupower and pkexec, or use a kernel with cpufreq support;
  some virtual machines expose no governor at all.
- Power profile unavailable: install the power-profiles service tools.
- Graphics shows only device IDs: install lspci for names.
- A program stays running after closing: it ignored SIGTERM; close it from its own window.
- Plan refused as stale: system state changed after preview; preview again and confirm the
  fresh plan.

## Platform notes

GameBoostForge 1.1.1 is a Linux desktop app for Ubuntu-style systems, delivered as an
AppImage and a .deb package. Both are unsigned; verify the SHA256SUMS file that ships with
the release. Optional tools (lspci, glxinfo, vulkaninfo, cpupower, pkexec,
powerprofilesctl) are detected when present and are never installed for you.

## Pro & Sponsor

This release is fully usable. A Pro tier and sponsorship path are planned architecture
only: there is no checkout and no wallet address yet. Only trust payment details published
by A.R.J in the project repository.

## Closing the app

Closing GameBoostForge always asks first: choose Stay to keep using the app, or Exit to close it. If something could be lost or interrupted — for example an active boost session — exiting restores the previous governor and power profile first — the dialog says exactly what will happen before you decide. Stay is the safe default. Cleanup runs only after you confirm Exit, so no helper processes, timers, or half-finished operations are left behind. Moving between views inside the app stays immediate unless unsaved data or a running operation would be affected.
