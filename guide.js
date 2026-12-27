'use strict';
/* GameBoostForge in-app guide by A.R.J. Mirrors GUIDE.md. */
window.GAMEBOOSTFORGE_GUIDE = [
  ['What GameBoostForge does',
   'GameBoostForge measures how ready this computer is for a gaming session and can apply a ' +
   'temporary, reversible boost session: CPU governor to performance, power profile to ' +
   'performance, and optionally closing programs you select. It also scans a game library ' +
   'folder you choose, read-only. Everything works offline on this device.'],
  ['Honest limits: no frame-rate claims',
   'The readiness score (0–100) describes hardware headroom and current configuration: ' +
   'processor, memory, graphics detection, current load, and power settings. It is not a ' +
   'benchmark and does not predict frame rates or game performance. GameBoostForge never ' +
   'claims a percentage improvement. The before/after snapshot shows measured load, memory, ' +
   'and score so you can judge the effect yourself.'],
  ['Readiness view',
   'The animated score ring sweeps to the measured score, live CPU/memory/load bars ease ' +
   'to their values, checklist items stagger in, and boost start plays a short energy ' +
   'charge-up with a capped spark burst. Motion is transform/opacity only, pauses when ' +
   'hidden, and is disabled by Reduce motion or the system preference. The score ring and ' +
   'component bars explain exactly where points come from. Graphics ' +
   'detection uses lspci when installed, otherwise DRM device IDs from the system. Vulkan ' +
   'driver files and the presence of vulkaninfo/glxinfo are reported as installed-or-not; ' +
   'GameBoostForge does not run graphics benchmarks. Unknown values are labelled as not ' +
   'reported instead of being guessed. If CPU policies use different governors, the score ' +
   'reports them as mixed and does not award full performance credit. CPU percentages ' +
   'need at least half a second of sampling; until then they show as measuring. The Before you play checklist adds practical warnings: ' +
   'swap in use, running on battery, a hot thermal zone, little free disk space, many heavy ' +
   'programs, and power settings below performance. It is advice only and changes nothing.'],
  ['Heavy Processes and the close list',
   'Processes are sorted by CPU use, then memory. You may tick only your own programs. ' +
   'System and desktop processes, other users\' processes, ancestors of GameBoostForge, and ' +
   'GameBoostForge itself are protected and cannot be selected. Closing sends SIGTERM, which ' +
   'asks a program to exit; GameBoostForge never force-kills. Save your work first: unsaved ' +
   'work in a closed program may be lost, and closed programs are not restarted. A program ' +
   'running from a known game-library layout is labelled likely a game (a heuristic), and the ' +
   'plan preview warns again before such a program is closed.'],
  ['Game Library',
   'Choose any folder to scan it read-only: total size, file and folder counts, executable ' +
   'count, size per top-level folder, and largest file types. Symbolic links are counted but ' +
   'never followed. Very large trees stop at a safety cap and say so. Nothing is modified, ' +
   'moved, or deleted. Known library folders (Steam native/Flatpak/Snap, Heroic, Lutris, Games) ' +
   'are detected automatically for one-click read-only scans, and Steam-style appmanifest ' +
   'files are listed as installed games with reported size on disk.'],
  ['Boost Session: exact preview, then confirm',
   'Select actions and press "Preview exact plan". The preview lists the exact commands and ' +
   'signals in order, plus the exact restore actions. Nothing changes until you tick the ' +
   'understanding box and confirm. If a tool is missing, the current value cannot be read for ' +
   'later restore, or system state changes after the preview, the plan is refused and nothing ' +
   'is changed (fail-closed).'],
  ['CPU governor and administrator approval',
   'Changing the CPU governor uses pkexec with cpupower, so the system shows its own ' +
   'administrator approval prompt. GameBoostForge never sees or stores your password. If you ' +
   'cancel the prompt, the step fails and any completed reversible steps are rolled back. ' +
   'Ending the session restores the previous governor, which asks for approval again.'],
  ['Power profile',
   'When powerprofilesctl is installed, the session can set the performance profile and ' +
   'restore your previous profile at the end. If the tool or the performance profile is not ' +
   'available on this device, the plan says so and refuses that action instead of pretending.'],
  ['Session timer, auto-restore, and quitting',
   'The session timer counts up while a session is active. You can choose auto-restore after ' +
   '15, 30, 60, or 120 minutes, or end the session manually. If you quit GameBoostForge during ' +
   'a session, it first attempts to restore previous values (the administrator prompt may ' +
   'appear). If a restore step fails, the session stays open with the exact error so you can ' +
   'retry; GameBoostForge never claims a restore that did not happen. Every change is read back ' +
   'and treated as failed if the system does not show the requested value. A recovery journal ' +
   'of previous values is written before the first change; while recovery is waiting, a new ' +
   'session is refused so the record is never overwritten, and auto-restore retries with ' +
   'exponential backoff (30 seconds, doubling up to 10 minutes) with a visible error. If the app or computer stops ' +
   'mid-session, the next start offers to restore them. Mixed per-CPU governors are refused ' +
   'with an explanation instead of being flattened.'],
  ['Audit log and reports',
   'Every plan, refusal, change, restore, and cancellation is written to the audit log, stored ' +
   'only on this device. Export a text or JSON report from Audit & Report. Reports are ' +
   'generated locally from fresh system data and are never sent anywhere.'],
  ['Data safety and privacy',
   'GameBoostForge is fully offline: the interface cannot make network requests, and no data ' +
   'leaves this device. It reads processor, memory, load, graphics, power, and process ' +
   'information from the local system. Your own processes command lines are checked locally only ' +
   'to label likely games; they are not shown, stored, or sent anywhere. Settings ' +
   'and the audit log live in the app data folder with owner-only permissions.'],
  ['Troubleshooting',
   'Governor unavailable: install cpupower and pkexec, or use a kernel with cpufreq support; ' +
   'some virtual machines expose no governor at all. Power profile unavailable: install the ' +
   'power-profiles service tools. Graphics shows only device IDs: install lspci for names. A ' +
   'program stays running after closing: it ignored SIGTERM; close it from its own window. ' +
   'Plan refused as stale: system state changed after preview; preview again and confirm the ' +
   'fresh plan.'],
  ['Platform notes',
   'GameBoostForge 1.1.9 is a Linux desktop app for Ubuntu-style systems, delivered as an ' +
   'AppImage and a .deb package. Both are unsigned; verify the SHA256SUMS file that ships with ' +
   'the release. Optional tools (lspci, glxinfo, vulkaninfo, cpupower, pkexec, ' +
   'powerprofilesctl) are detected when present and are never installed for you.'],
  ['Pro & Sponsor',
   'This release is fully usable. A Pro tier is planned architecture only: there is no Pro ' +
   'checkout yet. To support A.R.J voluntarily, tap the coffee icon in the menu or footer — ' +
   'it opens the official donate page (arj-donate.pages.dev). Do not send payment to any ' +
   'other address or page claiming to represent GameBoostForge or A.R.J.'],
  ['Closing the app',
   'Closing GameBoostForge always asks first: choose Stay to keep using the app, or Exit to close it. If something could be lost or interrupted — for example an active boost session — exiting restores the previous governor and power profile first — the dialog says exactly what will happen before you decide. Stay is the safe default. Cleanup runs only after you confirm Exit, so no helper processes, timers, or half-finished operations are left behind. Moving between views inside the app stays immediate unless unsaved data or a running operation would be affected.'],
];
