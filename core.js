'use strict';
/* GameBoostForge core by A.R.J. Pure parsers, validators, readiness
   scoring, and boost-plan construction. No I/O, no shell, no network.
   Honesty rule: the readiness score describes system headroom and
   configuration. It is not a benchmark and never predicts frame rates. */

function clamp(v, lo, hi) { v = Number(v); if (!Number.isFinite(v)) return lo; return Math.min(hi, Math.max(lo, v)); }
function cleanText(v, cap = 300) {
  return String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
function formatDuration(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/* ---------- /proc parsers ---------- */
function parseCpuInfo(text) {
  const blocks = String(text || '').split(/\n\s*\n/).filter(b => /processor\s*:/.test(b));
  let model = '', mhz = null;
  const physical = new Set();
  for (const b of blocks) {
    const get = k => { const m = b.match(new RegExp('^' + k + '\\s*:\\s*(.+)$', 'm')); return m ? m[1].trim() : null; };
    if (!model) model = cleanText(get('model name') || get('Hardware') || '', 160);
    const f = Number(get('cpu MHz')); if (mhz == null && Number.isFinite(f) && f > 0) mhz = Math.round(f);
    const phys = get('physical id'), core = get('core id');
    if (phys != null && core != null) physical.add(phys + ':' + core);
  }
  return { model: model || 'Unknown CPU', logicalCores: blocks.length,
    physicalCores: physical.size || null, mhz };
}
function parseMemInfo(text) {
  const kv = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)\s*kB/);
    if (m) kv[m[1]] = Number(m[2]) * 1024;
  }
  const total = kv.MemTotal || 0;
  const available = kv.MemAvailable != null ? kv.MemAvailable : (kv.MemFree || 0);
  return { totalBytes: total, availableBytes: available, freeBytes: kv.MemFree || 0,
    swapTotalBytes: kv.SwapTotal || 0, swapFreeBytes: kv.SwapFree || 0,
    usedPercent: total ? Math.round((1 - available / total) * 1000) / 10 : 0 };
}
function parseLoadAvg(text) {
  const p = String(text || '').trim().split(/\s+/).map(Number);
  return { one: Number.isFinite(p[0]) ? p[0] : 0, five: Number.isFinite(p[1]) ? p[1] : 0,
    fifteen: Number.isFinite(p[2]) ? p[2] : 0 };
}
function parseUptime(text) {
  const v = Number(String(text || '').trim().split(/\s+/)[0]);
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}
/* /proc/<pid>/stat: comm is parenthesised and may contain spaces and
   parentheses, so split at the first '(' and the last ')'. */
function parseProcStat(text) {
  const s = String(text || '');
  const open = s.indexOf('('), close = s.lastIndexOf(')');
  if (open < 1 || close <= open) return null;
  const pid = Number(s.slice(0, open).trim());
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const comm = cleanText(s.slice(open + 1, close), 128);
  const f = s.slice(close + 2).trim().split(/\s+/);
  if (f.length < 22) return null;
  const num = i => { const v = Number(f[i]); return Number.isFinite(v) ? v : 0; };
  // f[0]=state(field3) f[1]=ppid(4) f[11]=utime(14) f[12]=stime(15)
  // f[17]=num_threads(20) f[19]=starttime(22) f[21]=rss pages(24)
  return { pid, comm, state: cleanText(f[0], 4), ppid: num(1),
    priority: num(15), nice: num(16), threads: num(17),
    utime: num(11), stime: num(12), jiffies: num(11) + num(12),
    startTime: num(19), rssPages: Math.max(0, num(21)) };
}
function parseProcStatus(text) {
  const s = String(text || '');
  const uidM = s.match(/^Uid:\s+(\d+)\s+(\d+)/m);
  const rssM = s.match(/^VmRSS:\s+(\d+)\s*kB/m);
  const nameM = s.match(/^Name:\s*(.+)$/m);
  return { uid: uidM ? Number(uidM[1]) : null,
    effectiveUid: uidM ? Number(uidM[2]) : null,
    vmRssBytes: rssM ? Number(rssM[1]) * 1024 : null,
    name: nameM ? cleanText(nameM[1], 128) : null };
}
function cpuPercent(prev, cur, elapsedSec, clkTck = 100) {
  if (!prev || !cur || !(elapsedSec > 0) || cur.startTime !== prev.startTime) return null;
  const delta = cur.jiffies - prev.jiffies;
  if (delta < 0) return null;
  // 100% = one fully busy logical core, matching common process monitors.
  return Math.round((delta / clkTck / elapsedSec) * 1000) / 10;
}
/* Aggregate used by the Rust benchmark; identical definition in rust/. */
function aggregateProcStats(lines) {
  let rows = 0, totalJiffies = 0, totalRssPages = 0, heavyCpu = 0;
  for (const line of lines || []) {
    const p = parseProcStat(line);
    if (!p) continue;
    rows++; totalJiffies += p.jiffies; totalRssPages += p.rssPages;
    if (p.jiffies >= 100000) heavyCpu++;
  }
  return { rows, totalJiffies, totalRssPages, heavyCpu };
}

/* ---------- Graphics / power parsers ---------- */
function parseLspci(text) {
  const gpus = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^([0-9a-fA-F:.]+)\s+(VGA compatible controller|3D controller|Display controller)(?:\s+\[[0-9a-fA-F]{4}\])?:\s*(.+)$/);
    if (!m) continue;
    const name = cleanText(m[3].replace(/\s*\[[0-9a-fA-F]{4}:[0-9a-fA-F]{4}\]\s*(?:\(rev [^)]+\))?\s*$/, ''), 200);
    gpus.push({ slot: m[1], kind: m[2], name,
      discreteHint: /3D controller/.test(m[2]) ||
        /\b(Radeon RX|GeForce|RTX|GTX|Arc A\d|Quadro)\b/i.test(name) });
    if (gpus.length >= 16) break;
  }
  return gpus;
}
const GOVERNOR_RE = /^[a-z][a-z0-9_-]{1,31}$/;
function parseGovernorList(text) {
  return [...new Set(String(text || '').trim().split(/\s+/).filter(g => GOVERNOR_RE.test(g)))].slice(0, 16);
}
function cleanGovernor(v) {
  const g = cleanText(v, 32).toLowerCase();
  return GOVERNOR_RE.test(g) ? g : null;
}
const POWER_PROFILES = ['performance', 'balanced', 'power-saver'];
function parsePowerProfileGet(text) {
  const v = cleanText(text, 32).toLowerCase();
  return POWER_PROFILES.includes(v) ? v : null;
}
function parsePowerProfilesList(text) {
  const found = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*\*?\s*(performance|balanced|power-saver)\s*:/);
    if (m && !found.includes(m[1])) found.push(m[1]);
  }
  return found;
}

/* ---------- Process safety: critical blocklist + closable rules ---------- */
const CRITICAL_COMMS = new Set([
  'init', 'systemd', 'kthreadd', 'dbus-daemon', 'dbus-broker', 'polkitd',
  'gnome-shell', 'kwin_wayland', 'kwin_x11', 'Xorg', 'Xwayland', 'pipewire',
  'wireplumber', 'pulseaudio', 'NetworkManager', 'gdm', 'gdm3', 'sddm',
  'lightdm', 'login', 'sshd', 'cron', 'rsyslogd', 'udevd', 'systemd-udevd',
  'systemd-logind', 'systemd-journal', 'systemd-journald', 'systemd-resolved',
  'systemd-networkd', 'accounts-daemon', 'udisksd', 'upowerd', 'wpa_supplicant',
  'ModemManager', 'bluetoothd', 'cupsd', 'avahi-daemon', 'gameboostforge',
  'GameBoostForge', 'electron',
]);
function isCriticalComm(comm) {
  const c = String(comm || '');
  return CRITICAL_COMMS.has(c) || /^systemd-/.test(c) || /^\[.*\]$/.test(c) ||
    /^kworker\//.test(c) || /^migration\//.test(c);
}
/* Returns null when the process may be offered for closing, otherwise the
   exact human-readable reason it is protected. Fail-closed on every doubt. */
function closableReason(proc, ctx) {
  const c = ctx || {};
  if (!proc || !Number.isInteger(proc.pid)) return 'Unknown process.';
  if (proc.pid <= 2) return 'System process (protected).';
  if (proc.pid === c.selfPid) return 'This is GameBoostForge itself (protected).';
  if (Array.isArray(c.ancestorPids) && c.ancestorPids.includes(proc.pid)) {
    return 'Ancestor of GameBoostForge (protected).';
  }
  if (proc.uid == null || c.uid == null) return 'Owner could not be verified (protected).';
  if (proc.uid !== c.uid) return 'Owned by another user (protected).';
  if (isCriticalComm(proc.comm)) return 'Critical system or desktop process (protected).';
  if (proc.state === 'Z') return 'Already finished (zombie); nothing to close.';
  if (proc.state === 'D') return 'Waiting on uninterruptible I/O; closing is not offered.';
  if (!Number.isFinite(proc.startTime)) return 'Start time could not be verified (protected).';
  return null;
}
function rankHeavy(processes, limit = 30) {
  return (processes || []).slice().sort((a, b) =>
    (b.cpuPercent == null ? -1 : b.cpuPercent) - (a.cpuPercent == null ? -1 : a.cpuPercent) ||
    (b.rssBytes || 0) - (a.rssBytes || 0) || a.pid - b.pid).slice(0, limit);
}
function isHeavy(proc) {
  return (proc.cpuPercent != null && proc.cpuPercent >= 25) ||
    (proc.rssBytes || 0) >= 1024 * 1024 * 1024;
}

/* ---------- Readiness score (headroom, never a frame-rate claim) ---------- */
function readinessScore(input) {
  const i = input || {};
  const cpu = i.cpu || {}, mem = i.memory || {}, load = i.load || {};
  const gpus = Array.isArray(i.gpus) ? i.gpus : [];
  const tools = i.tools || {};
  const components = [];
  const add = (id, label, points, max, detail) =>
    components.push({ id, label, points: Math.round(clamp(points, 0, max) * 10) / 10, max, detail });

  const cores = cpu.logicalCores || 0;
  let cpuPts = cores >= 16 ? 17 : cores >= 12 ? 15 : cores >= 8 ? 13 : cores >= 6 ? 11 :
    cores >= 4 ? 8 : cores >= 2 ? 5 : cores >= 1 ? 2 : 0;
  if (cpu.mhz >= 4000) cpuPts += 8; else if (cpu.mhz >= 3000) cpuPts += 6;
  else if (cpu.mhz >= 2000) cpuPts += 4; else if (cpu.mhz) cpuPts += 2; else cpuPts += 2;
  add('cpu', 'Processor', cpuPts, 25,
    `${cpu.model || 'Unknown CPU'} · ${cores || '?'} logical core(s)` +
    (cpu.mhz ? ` · reported ${cpu.mhz} MHz` : ' · clock not reported'));

  const gb = (mem.totalBytes || 0) / 1073741824;
  let memPts = gb >= 32 ? 15 : gb >= 16 ? 13 : gb >= 12 ? 11 : gb >= 8 ? 8 : gb >= 4 ? 4 : gb > 0 ? 1 : 0;
  const availRatio = mem.totalBytes ? (mem.availableBytes || 0) / mem.totalBytes : 0;
  memPts += availRatio >= 0.6 ? 10 : availRatio >= 0.45 ? 8 : availRatio >= 0.3 ? 6 :
    availRatio >= 0.15 ? 3 : availRatio > 0 ? 1 : 0;
  add('memory', 'Memory', memPts, 25,
    `${formatBytes(mem.totalBytes || 0)} installed · ${formatBytes(mem.availableBytes || 0)} available now`);

  let gpuPts = 0; const gpuNotes = [];
  if (gpus.length) { gpuPts += 12; gpuNotes.push(gpus.map(g => g.name).join('; ')); }
  else gpuNotes.push('No graphics device identified');
  if (gpus.some(g => g.discreteHint)) { gpuPts += 6; gpuNotes.push('discrete-class device detected'); }
  if (i.vulkanIcdCount > 0) { gpuPts += 4; gpuNotes.push(`${i.vulkanIcdCount} Vulkan driver file(s) present`); }
  if (tools.vulkaninfo) { gpuPts += 2; gpuNotes.push('vulkaninfo installed'); }
  if (tools.glxinfo) { gpuPts += 1; gpuNotes.push('glxinfo installed'); }
  add('graphics', 'Graphics', gpuPts, 25, gpuNotes.join(' · '));

  const perCore = cores ? (load.one || 0) / cores : (load.one || 0);
  let loadPts = perCore <= 0.25 ? 10 : perCore <= 0.5 ? 8 : perCore <= 0.8 ? 6 :
    perCore <= 1.2 ? 3 : 0;
  const heavy = Number(i.heavyCount) || 0;
  loadPts += heavy === 0 ? 5 : heavy <= 2 ? 3 : heavy <= 5 ? 1 : 0;
  add('load', 'Current load', loadPts, 15,
    `Load average ${Number(load.one || 0).toFixed(2)} over ${cores || '?'} core(s) · ${heavy} heavy process(es) running`);

  let powerPts = 0; const powerNotes = [];
  if (i.governor === 'performance') { powerPts += 6; powerNotes.push('CPU governor: performance'); }
  else if (i.governor) { powerPts += 2; powerNotes.push(`CPU governor: ${i.governor}`); }
  else powerNotes.push('CPU governor not reported');
  if (i.powerProfile === 'performance') { powerPts += 4; powerNotes.push('power profile: performance'); }
  else if (i.powerProfile) { powerPts += 1; powerNotes.push(`power profile: ${i.powerProfile}`); }
  else powerNotes.push('power profile not reported');
  add('power', 'Power settings', powerPts, 10, powerNotes.join(' · '));

  const score = Math.round(components.reduce((a, c) => a + c.points, 0));
  const grade = score >= 85 ? 'Excellent headroom' : score >= 70 ? 'Good headroom' :
    score >= 50 ? 'Fair headroom' : score >= 30 ? 'Limited headroom' : 'Very limited headroom';
  return { score: clamp(score, 0, 100), grade, components,
    disclaimer: 'Readiness describes hardware headroom and current configuration only. ' +
      'It is not a benchmark and does not predict frame rates or game performance.' };
}

/* ---------- Boost options + exact plan (preview before any change) ---------- */
const AUTO_RESTORE_CHOICES = [0, 15, 30, 60, 120];
function validateBoostOptions(input) {
  const o = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const close = [];
  if (o.close != null && !Array.isArray(o.close)) return { ok: false, error: 'Close list must be a list.' };
  for (const item of (o.close || []).slice(0, 64)) {
    const pid = item && Number(item.pid), startTime = item && Number(item.startTime);
    if (!Number.isInteger(pid) || pid <= 2 || !Number.isFinite(startTime) || startTime < 0) {
      return { ok: false, error: 'Close list contains an invalid process reference.' };
    }
    if (!close.some(c => c.pid === pid)) close.push({ pid, startTime });
  }
  if ((o.close || []).length > 64) return { ok: false, error: 'Close at most 64 processes in one session.' };
  const auto = Number(o.autoRestoreMinutes == null ? 0 : o.autoRestoreMinutes);
  if (!AUTO_RESTORE_CHOICES.includes(auto)) {
    return { ok: false, error: 'Auto-restore must be off, 15, 30, 60, or 120 minutes.' };
  }
  const options = { governor: o.governor === true, powerProfile: o.powerProfile === true,
    close, autoRestoreMinutes: auto };
  if (!options.governor && !options.powerProfile && !close.length) {
    return { ok: false, error: 'Choose at least one boost action.' };
  }
  return { ok: true, options };
}
function shellQuoteDisplay(s) {
  // Display only. Real execution always uses an argument array, never a shell.
  return /^[A-Za-z0-9_\/.\-:]+$/.test(String(s)) ? String(s) : "'" + String(s).replace(/'/g, "'\\''") + "'";
}
function commandDisplay(argv) { return (argv || []).map(shellQuoteDisplay).join(' '); }

/* Builds the exact plan or fails closed. state: {governor, availableGovernors,
   powerProfile, availableProfiles, tools:{pkexec,cpupower,powerprofilesctl}}
   processes: current process rows. ctx: {uid,selfPid,ancestorPids}. */
function buildBoostPlan(options, state, processes, ctx) {
  const errors = [], warnings = [], steps = [], restoreSteps = [];
  const tools = (state && state.tools) || {};
  const previous = { governor: null, powerProfile: null };

  if (options.governor) {
    previous.governor = cleanGovernor(state && state.governor);
    const available = parseGovernorList(((state && state.availableGovernors) || []).join(' '));
    if (!tools.pkexec) errors.push('CPU governor: pkexec is not installed, so administrator approval cannot be requested. Nothing was changed.');
    if (!tools.cpupower) errors.push('CPU governor: cpupower is not installed. Nothing was changed.');
    if (!previous.governor) errors.push('CPU governor: the current governor could not be read, so it could not be restored later. Refusing to change it.');
    if (available.length && !available.includes('performance')) {
      errors.push(`CPU governor: "performance" is not in the available governors (${available.join(', ')}).`);
    }
    if (!errors.length) {
      if (previous.governor === 'performance') {
        warnings.push('CPU governor is already "performance"; no governor change is needed.');
      } else {
        const argv = [tools.pkexec, tools.cpupower, 'frequency-set', '-g', 'performance'];
        steps.push({ type: 'governor', label: `Set CPU governor from "${previous.governor}" to "performance" (administrator approval prompt)`,
          argv, display: commandDisplay(argv), from: previous.governor, to: 'performance', reversible: true });
        const rArgv = [tools.pkexec, tools.cpupower, 'frequency-set', '-g', previous.governor];
        restoreSteps.push({ type: 'governor', label: `Restore CPU governor to "${previous.governor}" (administrator approval prompt)`,
          argv: rArgv, display: commandDisplay(rArgv), from: 'performance', to: previous.governor, reversible: true });
      }
    }
  }
  if (options.powerProfile) {
    previous.powerProfile = parsePowerProfileGet(state && state.powerProfile);
    const available = Array.isArray(state && state.availableProfiles) ? state.availableProfiles : [];
    if (!tools.powerprofilesctl) errors.push('Power profile: powerprofilesctl is not installed. Nothing was changed.');
    if (!previous.powerProfile) errors.push('Power profile: the current profile could not be read, so it could not be restored later. Refusing to change it.');
    if (available.length && !available.includes('performance')) {
      errors.push(`Power profile: "performance" is not offered on this device (${available.join(', ')}).`);
    }
    if (!errors.length) {
      if (previous.powerProfile === 'performance') {
        warnings.push('Power profile is already "performance"; no profile change is needed.');
      } else {
        const argv = [tools.powerprofilesctl, 'set', 'performance'];
        steps.push({ type: 'power-profile', label: `Set power profile from "${previous.powerProfile}" to "performance"`,
          argv, display: commandDisplay(argv), from: previous.powerProfile, to: 'performance', reversible: true });
        const rArgv = [tools.powerprofilesctl, 'set', previous.powerProfile];
        restoreSteps.push({ type: 'power-profile', label: `Restore power profile to "${previous.powerProfile}"`,
          argv: rArgv, display: commandDisplay(rArgv), from: 'performance', to: previous.powerProfile, reversible: true });
      }
    }
  }
  const byPid = new Map((processes || []).map(p => [p.pid, p]));
  const closeList = [];
  for (const ref of options.close || []) {
    const proc = byPid.get(ref.pid);
    if (!proc) { errors.push(`Process ${ref.pid} is no longer running; review the close list again.`); continue; }
    if (proc.startTime !== ref.startTime) {
      errors.push(`Process ${ref.pid} changed since it was selected (possible PID reuse); review the close list again.`);
      continue;
    }
    const reason = closableReason(proc, ctx);
    if (reason) { errors.push(`Process ${proc.comm} (${proc.pid}) cannot be closed: ${reason}`); continue; }
    closeList.push({ pid: proc.pid, comm: proc.comm, startTime: proc.startTime,
      rssBytes: proc.rssBytes || 0, cpuPercent: proc.cpuPercent });
    steps.push({ type: 'close-process',
      label: `Send SIGTERM to ${proc.comm} (PID ${proc.pid}). Unsaved work in that program may be lost. It cannot be restarted by GameBoostForge.`,
      argv: null, display: `SIGTERM → PID ${proc.pid} (${proc.comm})`,
      pid: proc.pid, comm: proc.comm, startTime: proc.startTime, reversible: false });
  }
  if (errors.length) return { ok: false, errors, warnings };
  if (!steps.length) {
    return { ok: false, warnings,
      errors: ['Everything selected is already in the requested state, so there is nothing to change.'] };
  }
  return { ok: true, errors: [], warnings, steps, restoreSteps, previous, closeList,
    autoRestoreMinutes: options.autoRestoreMinutes || 0,
    fingerprint: JSON.stringify({ previous, closeList: closeList.map(c => [c.pid, c.startTime]),
      steps: steps.map(s => s.display), restore: restoreSteps.map(s => s.display) }) };
}

/* ---------- Library scan helpers ---------- */
function validateLibraryRoot(p) {
  if (typeof p !== 'string' || !p || p.includes('\x00') || p.length > 4096) {
    return { ok: false, error: 'Choose a folder first.' };
  }
  if (!p.startsWith('/')) return { ok: false, error: 'The library folder must be an absolute path.' };
  const norm = p.replace(/\/+$/, '') || '/';
  if (['/proc', '/sys', '/dev'].some(d => norm === d || norm.startsWith(d + '/'))) {
    return { ok: false, error: 'System folders under /proc, /sys, and /dev cannot be scanned.' };
  }
  return { ok: true, path: norm };
}
function extensionOf(name) {
  const m = String(name || '').match(/\.([A-Za-z0-9]{1,12})$/);
  return m ? m[1].toLowerCase() : '(none)';
}
function finalizeLibraryScan(raw) {
  const r = raw || {};
  const children = (r.children || []).slice()
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)).slice(0, 200);
  const extensions = Object.entries(r.extensions || {})
    .map(([ext, v]) => ({ ext, files: v.files, bytes: v.bytes }))
    .sort((a, b) => b.bytes - a.bytes).slice(0, 20);
  return { root: cleanText(r.root, 1024), scannedAt: r.scannedAt || null,
    totalBytes: r.totalBytes || 0, fileCount: r.fileCount || 0, dirCount: r.dirCount || 0,
    symlinkCount: r.symlinkCount || 0, executableCount: r.executableCount || 0,
    errorCount: r.errorCount || 0, truncated: !!r.truncated,
    maxDepth: r.maxDepth || 0, children, extensions,
    note: 'Read-only scan. Symbolic links are counted but never followed. Nothing was modified.' };
}

/* ---------- Snapshots, audit, report, settings ---------- */
function resourceSnapshot(input) {
  const i = input || {};
  return { at: i.at || null, readinessScore: i.readiness ? i.readiness.score : null,
    loadOne: i.load ? i.load.one : null,
    memoryAvailableBytes: i.memory ? i.memory.availableBytes : null,
    memoryUsedPercent: i.memory ? i.memory.usedPercent : null,
    processCount: i.processCount == null ? null : i.processCount,
    heavyCount: i.heavyCount == null ? null : i.heavyCount,
    governor: i.governor || null, powerProfile: i.powerProfile || null,
    topProcesses: (i.topProcesses || []).slice(0, 5).map(p => ({
      pid: p.pid, comm: p.comm, cpuPercent: p.cpuPercent, rssBytes: p.rssBytes })) };
}
function diffSnapshots(before, after) {
  if (!before || !after) return null;
  const d = (a, b) => (a == null || b == null) ? null : Math.round((b - a) * 10) / 10;
  return { readinessScore: d(before.readinessScore, after.readinessScore),
    loadOne: d(before.loadOne, after.loadOne),
    memoryAvailableBytes: d(before.memoryAvailableBytes, after.memoryAvailableBytes),
    heavyCount: d(before.heavyCount, after.heavyCount),
    processCount: d(before.processCount, after.processCount) };
}
function auditEntry(type, message, detail, now) {
  return { at: new Date(now || Date.now()).toISOString(),
    type: cleanText(type, 40) || 'event', message: cleanText(message, 500),
    detail: detail == null ? '' : cleanText(detail, 1000) };
}
const DEFAULT_SETTINGS = Object.freeze({ intervalMs: 3000, reducedMotion: false, heavyOnly: true });
function validateSettings(input) {
  const s = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const intervals = [2000, 3000, 5000, 10000];
  return { intervalMs: intervals.includes(Number(s.intervalMs)) ? Number(s.intervalMs) : 3000,
    reducedMotion: s.reducedMotion === true, heavyOnly: s.heavyOnly !== false };
}
function validatePlanId(input) {
  const id = input && input.planId;
  return typeof id === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(id) ? id : null;
}
function buildReportText(report) {
  const r = report || {}; const lines = [];
  lines.push('GameBoostForge report', 'Owner: A.R.J', `Generated: ${r.generatedAt || ''}`,
    `Hostname: ${r.hostname || ''}`, '');
  if (r.readiness) {
    lines.push(`Readiness score: ${r.readiness.score}/100 — ${r.readiness.grade}`);
    for (const c of r.readiness.components || []) {
      lines.push(`- ${c.label}: ${c.points}/${c.max} — ${c.detail}`);
    }
    lines.push(r.readiness.disclaimer, '');
  }
  if (r.system) {
    lines.push(`CPU: ${r.system.cpu ? r.system.cpu.model : 'unknown'}`);
    lines.push(`Memory: ${formatBytes(r.system.memory ? r.system.memory.totalBytes : 0)} total, ` +
      `${formatBytes(r.system.memory ? r.system.memory.availableBytes : 0)} available`);
    lines.push(`Graphics: ${(r.system.gpus || []).map(g => g.name).join('; ') || 'none identified'}`);
    lines.push(`Governor: ${r.system.governor || 'not reported'} · Power profile: ${r.system.powerProfile || 'not reported'}`, '');
  }
  if (r.library) {
    lines.push(`Game library: ${r.library.root} — ${formatBytes(r.library.totalBytes)}, ` +
      `${r.library.fileCount} files in ${r.library.dirCount} folders` +
      (r.library.truncated ? ' (scan truncated at safety cap)' : ''), '');
  }
  if (r.session) {
    const s = r.session;
    lines.push(`Boost session: ${s.state}, started ${s.startedAt || ''}` +
      (s.endedAt ? `, ended ${s.endedAt}` : ''));
    for (const step of s.appliedSteps || []) lines.push(`- Applied: ${step}`);
    for (const step of s.restoredSteps || []) lines.push(`- Restored: ${step}`);
    if (s.before && s.after) {
      lines.push(`Before: score ${s.before.readinessScore}, load ${s.before.loadOne}, ` +
        `available memory ${formatBytes(s.before.memoryAvailableBytes || 0)}`);
      lines.push(`After: score ${s.after.readinessScore}, load ${s.after.loadOne}, ` +
        `available memory ${formatBytes(s.after.memoryAvailableBytes || 0)}`);
    }
    lines.push('');
  }
  lines.push('Audit log:');
  for (const a of (r.audit || []).slice(-200)) lines.push(`- ${a.at} [${a.type}] ${a.message}${a.detail ? ' — ' + a.detail : ''}`);
  lines.push('', 'Generated locally by GameBoostForge. No data was sent over the network to create this report.');
  return lines.join('\n') + '\n';
}

module.exports = { clamp, cleanText, formatBytes, formatDuration,
  parseCpuInfo, parseMemInfo, parseLoadAvg, parseUptime, parseProcStat,
  parseProcStatus, cpuPercent, aggregateProcStats, parseLspci,
  parseGovernorList, cleanGovernor, POWER_PROFILES, parsePowerProfileGet,
  parsePowerProfilesList, CRITICAL_COMMS, isCriticalComm, closableReason,
  rankHeavy, isHeavy, readinessScore, AUTO_RESTORE_CHOICES,
  validateBoostOptions, commandDisplay, buildBoostPlan, validateLibraryRoot,
  extensionOf, finalizeLibraryScan, resourceSnapshot, diffSnapshots,
  auditEntry, DEFAULT_SETTINGS, validateSettings, validatePlanId, buildReportText };
