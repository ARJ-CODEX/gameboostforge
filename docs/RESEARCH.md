# Research Notes — GameBoostForge

Owner: A.R.J. Summary of the standards and platform behaviour the design follows.
No external text or code was copied.

## Platform mechanisms used

- `/proc/cpuinfo`, `/proc/meminfo`, `/proc/loadavg`, `/proc/uptime`, and
  `/proc/<pid>/stat` + `/proc/<pid>/status` for processor, memory, load, and process data.
  The stat `comm` field is parenthesised and may contain spaces and parentheses, so parsing
  splits at the first `(` and last `)`. Process CPU percent uses utime+stime deltas over
  elapsed wall time (100% = one logical core), with start-time matching to reject PID reuse.
- CPU frequency scaling sysfs (`scaling_governor`, `scaling_available_governors`,
  `scaling_cur_freq` under `/sys/devices/system/cpu/cpu0/cpufreq/`) for governor state.
  Changes go through `pkexec` + `cpupower frequency-set -g <governor>` so the system owns
  the administrator prompt and GameBoostForge never handles a password.
- `powerprofilesctl get/list/set` for the power profile; only the documented profile names
  (`performance`, `balanced`, `power-saver`) are accepted, and the previous value is read
  before any change so it can be restored.
- `lspci -nn` for graphics device names (VGA/3D/Display classes), with DRM sysfs device
  IDs as fallback. Vulkan driver presence is read from `/usr/share/vulkan/icd.d/*.json`;
  `glxinfo`/`vulkaninfo` are presence-checked only, never executed for benchmarks.
- SIGTERM as the only close signal: it lets programs save state and exit cleanly.
  Force-kill (SIGKILL) is deliberately not offered.

## Design decisions

- Exact preview + confirm for every change, with the literal command arrays shown.
- Fail-closed: missing tool, unreadable previous value, unavailable target value, stale
  preview, protected process, or identity drift all refuse the plan with exact reasons.
- Reversible steps execute before irreversible ones; rollback on failure; restore-failure
  keeps the session open for retry instead of claiming success.
- Read-only library scan: no symlink following, depth/entry safety caps with honest
  truncation reporting, system folders (`/proc`, `/sys`, `/dev`) refused.
- Fully offline renderer: CSP `connect-src 'none'`, sandboxed window, validated IPC,
  argument-array command execution, tracked/bounded child processes.
- No frame-rate or percentage-improvement claims anywhere; readiness is explained headroom.

## Limits acknowledged

- Governor/profile availability varies by kernel, firmware, and virtualisation; absence is
  reported, not worked around.
- Graphics "discrete-class" is a naming/class hint from lspci, labelled as detection, not a
  performance measurement.
- CPU percent needs two samples; the first sample honestly shows "measuring…".

## v1.1.0 additions

- Per-policy cpufreq sysfs: every `cpu*/cpufreq/scaling_governor` is read so mixed
  governors are detected instead of assuming cpu0 speaks for the machine.
- `/sys/class/power_supply` (type/status/capacity/online) and
  `/sys/class/thermal/thermal_zone*/temp` for battery and heat advice; `statfs` on the home
  filesystem for free-space advice. All read-only and best-effort: absence is reported as
  unknown, never guessed.
- Steam-style `appmanifest_<appid>.acf` KeyValues parsing for installed-game names and
  reported size on disk; bounded, field-whitelisted, hostile content yields no game entry.
- Known library layouts under the home directory (Steam native/Flatpak/Snap, Heroic,
  Lutris, Games) are existence-checked with `lstat`; symbolic links are not offered.
