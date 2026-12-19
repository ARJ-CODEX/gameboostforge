'use strict';
/* GameBoostForge engine by A.R.J. All system access for the main process.
   Commands run with fixed argument arrays through spawn (execFile style):
   never a shell, never string-built commands. Every child is tracked,
   time-bounded, output-capped, and killed on cancel or quit, so no
   zombie or orphaned workers remain. Boost changes require an exact
   previewed plan, fail closed, and restore previous values on session
   end. Dependencies are injectable so tests use mock fixtures only and
   never change a real governor or terminate a real process. */
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const core = require('./core');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const APP_VERSION = require('./package.json').version;

const OUTPUT_CAP = 2_000_000;
const TOOL_DIRS = ['/usr/bin', '/usr/local/bin', '/bin', '/usr/sbin', '/sbin'];
const TOOL_NAMES = ['lspci', 'glxinfo', 'vulkaninfo', 'cpupower', 'pkexec', 'powerprofilesctl'];

function defaultWhich(name) {
  if (!/^[a-z0-9-]+$/.test(name)) return null;
  for (const dir of TOOL_DIRS) {
    const p = path.join(dir, name);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return null;
}

function createEngine(deps = {}) {
  const children = new Set();
  const now = deps.now || (() => Date.now());
  const uid = deps.uid != null ? deps.uid : (typeof process.getuid === 'function' ? process.getuid() : null);
  const selfPid = deps.pid != null ? deps.pid : process.pid;
  const clkTck = deps.clkTck || 100;
  const pageSize = deps.pageSize || 4096;
  const setTimer = deps.setTimeout || setTimeout;
  const clearTimer = deps.clearTimeout || clearTimeout;

  const readFile = deps.readFile || (async p => {
    try { return await fsp.readFile(p, 'utf8'); } catch { return null; }
  });
  const readDirNames = deps.readdir || (async p => {
    try { return await fsp.readdir(p); } catch { return null; }
  });
  const readDirEntries = deps.readdirEntries || (async p => {
    const entries = await fsp.readdir(p, { withFileTypes: true });
    return entries.map(e => ({ name: e.name, isDirectory: e.isDirectory(),
      isFile: e.isFile(), isSymbolicLink: e.isSymbolicLink() }));
  });
  const lstat = deps.lstat || (async p => {
    const st = await fsp.lstat(p);
    return { size: st.size, mode: st.mode, isDirectory: st.isDirectory(),
      isFile: st.isFile(), isSymbolicLink: st.isSymbolicLink() };
  });
  const whichTool = deps.whichTool || defaultWhich;
  const killProcess = deps.killProcess || ((pid, signal) => process.kill(pid, signal));
  const processExists = deps.processExists || (pid => {
    try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
  });
  const sleep = deps.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const homeDir = deps.homeDir || os.homedir();
  const journal = deps.journal || null; // {read,write,clear} crash-recovery store
  const realpath = deps.realpath || (async p => fsp.realpath(p));
  const statfs = deps.statfs || (async p => {
    try { const st = await fsp.statfs(p); return st.bavail * st.bsize; }
    catch { return null; }
  });

  /* Default runner: spawn with argument array in its own process group,
     tracked + bounded. Settles on exit OR close (a grandchild holding the
     pipes cannot hang it), kills the whole group on timeout/cancel, and
     hard-settles after SIGKILL even if streams never close. */
  function killGroup(child, signal) {
    if (!child || child.pid == null) return;
    try { process.kill(-child.pid, signal); return; } catch {}
    try { child.kill(signal); } catch {}
  }
  function defaultRun(cmd, args, opts = {}) {
    const timeoutMs = opts.timeoutMs || 15000;
    return new Promise(resolve => {
      let out = '', err = '', done = false, timedOut = false, cancelled = false;
      let child = null, killTimer = null, hardTimer = null, exitTimer = null;
      let exitCode = null;
      try {
        child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'],
          shell: false, detached: true });
      } catch (e) {
        return resolve({ code: -1, out, err: String(e && e.message || e),
          timedOut, cancelled });
      }
      children.add(child);
      const outDec = new StringDecoder('utf8'), errDec = new StringDecoder('utf8');
      function finish(code, e) {
        if (done) return; done = true;
        clearTimeout(timer); clearTimeout(killTimer); clearTimeout(hardTimer); clearTimeout(exitTimer);
        try { out += outDec.end(); err += errDec.end(); } catch {}
        children.delete(child);
        // No orphaned grandchildren: if the leader exited but left group
        // members holding pipes, terminate the group.
        killGroup(child, 'SIGKILL');
        try { child.stdout.destroy(); } catch {}
        try { child.stderr.destroy(); } catch {}
        resolve({ code, out, err: e || err, timedOut, cancelled });
      }
      function terminate() {
        killGroup(child, 'SIGTERM');
        clearTimeout(killTimer); clearTimeout(hardTimer);
        killTimer = setTimeout(() => killGroup(child, 'SIGKILL'), 1200);
        hardTimer = setTimeout(() => finish(-1), 2800);
      }
      if (opts.registerCancel) opts.registerCancel(() => {
        if (done) return;
        cancelled = true; terminate();
      });
      const timer = setTimeout(() => {
        if (done) return;
        timedOut = true; terminate();
      }, timeoutMs);
      child.stdout.on('data', d => { if (out.length < OUTPUT_CAP) out += outDec.write(d).slice(0, OUTPUT_CAP - out.length); });
      child.stderr.on('data', d => { if (err.length < 100_000) err += errDec.write(d).slice(0, 100_000 - err.length); });
      child.on('error', e => finish(-1, String(e && e.message || e)));
      // F2: 'exit' can fire before buffered stdout is delivered. Wait for
      // 'close' (streams drained), with a 250 ms grace cap so a grandchild
      // holding the pipes cannot hang the command.
      child.on('exit', code => {
        exitCode = code == null ? -1 : code;
        clearTimeout(exitTimer);
        exitTimer = setTimeout(() => finish(exitCode), 250);
      });
      child.on('close', code => finish(code == null ? (exitCode == null ? -1 : exitCode) : code));
    });
  }
  const run = deps.run || defaultRun;

  /* ---------- audit ---------- */
  const audit = [];
  function logAudit(type, message, detail) {
    const entry = core.auditEntry(type, message, detail, now());
    audit.push(entry);
    while (audit.length > 500) audit.shift();
    if (deps.onAudit) { try { deps.onAudit(entry, audit.slice()); } catch {} }
    return entry;
  }
  function loadAudit(entries) {
    audit.length = 0;
    for (const e of (Array.isArray(entries) ? entries : []).slice(-500)) {
      if (e && e.at && e.message) audit.push(core.auditEntry(e.type, e.message, e.detail, Date.parse(e.at) || now()));
    }
  }

  /* ---------- tools / graphics / power state (cached where slow) ---------- */
  let toolsCache = null, toolsCacheAt = 0;
  function tools() {
    if (!toolsCache || now() - toolsCacheAt >= 60_000) {
      toolsCache = {};
      for (const name of TOOL_NAMES) toolsCache[name] = whichTool(name) || null;
      toolsCacheAt = now();
    }
    return toolsCache;
  }
  let gpuCache = { at: 0, value: null };
  async function graphics() {
    if (gpuCache.value && now() - gpuCache.at < 60_000) return gpuCache.value;
    const t = tools();
    let gpus = [], source = 'none';
    if (t.lspci) {
      const r = await run(t.lspci, ['-nn'], { timeoutMs: 8000 });
      if (r.code === 0) { gpus = core.parseLspci(r.out); source = 'lspci'; }
    }
    if (!gpus.length) {
      // Fallback: DRM device IDs from sysfs (read-only).
      const cards = (await readDirNames('/sys/class/drm')) || [];
      for (const card of cards.filter(c => /^card\d+$/.test(c)).slice(0, 8)) {
        const vendor = core.cleanText(await readFile(`/sys/class/drm/${card}/device/vendor`), 16);
        const device = core.cleanText(await readFile(`/sys/class/drm/${card}/device/device`), 16);
        if (vendor) {
          gpus.push({ slot: card, kind: 'Display controller',
            name: `Graphics device ${vendor}:${device || 'unknown'} (name not reported without lspci)`,
            discreteHint: false });
          source = 'sysfs';
        }
      }
    }
    const icds = (await readDirNames('/usr/share/vulkan/icd.d')) || [];
    const value = { gpus, source,
      vulkanIcdCount: icds.filter(n => n.endsWith('.json')).length,
      vulkanIcds: icds.filter(n => n.endsWith('.json')).slice(0, 16).map(n => core.cleanText(n, 128)) };
    gpuCache = { at: now(), value };
    return value;
  }
  let profileCache = { at: 0, value: null };
  async function allGovernors() {
    const names = (await readDirNames('/sys/devices/system/cpu')) || [];
    let all = names.filter(n => /^cpu\d+$/.test(n))
      .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
    // F8: offline CPUs have no policy to verify; excluding them avoids
    // refusing governor changes on hybrid/offline-core machines.
    const onlineRaw = await readFile('/sys/devices/system/cpu/online');
    if (onlineRaw) {
      const online = new Set();
      for (const part of String(onlineRaw).trim().split(',')) {
        const m = part.match(/^(\d+)(?:-(\d+))?$/);
        if (m) for (let i = Number(m[1]); i <= Number(m[2] || m[1]) && i < 4096; i++) online.add('cpu' + i);
      }
      if (online.size) all = all.filter(n => online.has(n));
    }
    const values = []; let unreadable = 0, firstCpu = null;
    for (const cpu of all.slice(0, 256)) {
      const g = core.cleanGovernor(
        await readFile(`/sys/devices/system/cpu/${cpu}/cpufreq/scaling_governor`));
      if (g) { values.push(g); if (!firstCpu) firstCpu = cpu; } else unreadable++;
    }
    // Above the cap / unreadable policies cannot be verified: report it so
    // governor changes are refused honestly instead of partially checked.
    return { values: [...new Set(values)], total: all.length, unreadable,
      firstCpu, truncated: all.length > 256 };
  }
  async function powerState(force = false) {
    const govInfo = await allGovernors();
    const distinctGovernors = govInfo.values;
    const cpuDir = `/sys/devices/system/cpu/${govInfo.firstCpu || 'cpu0'}/cpufreq`;
    const governorRaw = distinctGovernors.length === 1 ? distinctGovernors[0] : null;
    const availableRaw = await readFile(`${cpuDir}/scaling_available_governors`);
    const curFreqRaw = await readFile(`${cpuDir}/scaling_cur_freq`);
    // F9: readiness clock uses maximum frequency, not idle current freq.
    const maxFreqRaw = await readFile(`${cpuDir}/cpuinfo_max_freq`) ||
      await readFile(`${cpuDir}/scaling_max_freq`);
    const t = tools();
    let powerProfile = null, availableProfiles = [];
    if (t.powerprofilesctl) {
      if (!force && profileCache.value && now() - profileCache.at < 10_000) {
        ({ powerProfile, availableProfiles } = profileCache.value);
      } else {
        const get = await run(t.powerprofilesctl, ['get'], { timeoutMs: 8000 });
        if (get.code === 0) powerProfile = core.parsePowerProfileGet(get.out);
        const list = await run(t.powerprofilesctl, ['list'], { timeoutMs: 8000 });
        if (list.code === 0) availableProfiles = core.parsePowerProfilesList(list.out);
        profileCache = { at: now(), value: { powerProfile, availableProfiles } };
      }
    }
    const curKhz = Number(curFreqRaw); const maxKhz = Number(maxFreqRaw);
    return { governor: core.cleanGovernor(governorRaw),
      mixedGovernors: distinctGovernors.length > 1 ? distinctGovernors : [],
      governorPolicyCount: govInfo.total, governorUnreadable: govInfo.unreadable || 0,
      governorTruncated: govInfo.truncated || (govInfo.unreadable > 0 && distinctGovernors.length > 0),
      availableGovernors: core.parseGovernorList(availableRaw || ''),
      cpuFreqMhz: Number.isFinite(curKhz) && curKhz > 0 ? Math.round(curKhz / 1000) : null,
      cpuMaxFreqMhz: Number.isFinite(maxKhz) && maxKhz > 0 ? Math.round(maxKhz / 1000) : null,
      powerProfile, availableProfiles };
  }

  /* ---------- battery / thermal (read-only, best-effort) ---------- */
  async function batteryState() {
    const names = (await readDirNames('/sys/class/power_supply')) || [];
    let battery = null, acOnline = null;
    for (const name of names.slice(0, 16)) {
      const type = core.cleanText(await readFile(`/sys/class/power_supply/${name}/type`), 32);
      if (type === 'Mains') {
        const online = core.cleanText(await readFile(`/sys/class/power_supply/${name}/online`), 8);
        if (online === '1') acOnline = true; else if (online === '0' && acOnline == null) acOnline = false;
      } else if (type === 'Battery' && !battery) {
        const cap = Number(await readFile(`/sys/class/power_supply/${name}/capacity`));
        battery = { present: true,
          status: core.cleanText(await readFile(`/sys/class/power_supply/${name}/status`), 32) || null,
          capacity: Number.isFinite(cap) ? Math.max(0, Math.min(100, Math.round(cap))) : null };
      }
    }
    if (!battery) return null;
    return { ...battery, acOnline: acOnline != null ? acOnline :
      /charging/i.test(battery.status || '') };
  }
  async function thermalState() {
    const names = (await readDirNames('/sys/class/thermal')) || [];
    let max = null;
    for (const name of names.filter(n => /^thermal_zone\d+$/.test(n)).slice(0, 32)) {
      const milli = Number(await readFile(`/sys/class/thermal/${name}/temp`));
      if (Number.isFinite(milli) && milli > 0) {
        const c = milli / 1000;
        if (c < 200 && (max == null || c > max)) max = c;
      }
    }
    return max;
  }

  /* ---------- processes ---------- */
  let prevProcs = new Map(), prevProcsAt = 0;
  const cmdlineCache = new Map(); // pid:startTime -> likelyGame (bounded)
  async function listProcesses(opts = {}) {
    // Peek calls (plan/start re-reads right after a snapshot) must not
    // reset the CPU% baseline, or the next sample's window collapses and
    // heavyCount / before-after scores turn into measurement noise.
    const peek = !!(opts && opts.peek);
    const names = (await readDirNames('/proc')) || [];
    const pids = names.filter(n => /^\d+$/.test(n)).map(Number).slice(0, 4096);
    const at = now();
    const elapsed = prevProcsAt ? (at - prevProcsAt) / 1000 : 0;
    const rows = [];
    const batch = 128;
    for (let i = 0; i < pids.length; i += batch) {
      const chunk = await Promise.all(pids.slice(i, i + batch).map(async pid => {
        const [statText, statusText] = await Promise.all([
          readFile(`/proc/${pid}/stat`), readFile(`/proc/${pid}/status`)]);
        const stat = statText ? core.parseProcStat(statText) : null;
        if (!stat) return null;
        const status = statusText ? core.parseProcStatus(statusText) : { uid: null, vmRssBytes: null };
        const rssBytes = status.vmRssBytes != null ? status.vmRssBytes : stat.rssPages * pageSize;
        let likelyGame = false;
        if (uid != null && status.uid === uid && pid !== selfPid) {
          const key = pid + ':' + stat.startTime;
          if (cmdlineCache.has(key)) likelyGame = cmdlineCache.get(key);
          else {
            const cmdline = await readFile(`/proc/${pid}/cmdline`);
            likelyGame = cmdline ? core.likelyGameFromCmdline(cmdline) : false;
            if (cmdlineCache.size > 4096) cmdlineCache.clear();
            cmdlineCache.set(key, likelyGame);
          }
        }
        return { ...stat, uid: status.uid, rssBytes, likelyGame,
          cpuPercent: elapsed ? core.cpuPercent(prevProcs.get(pid), stat, elapsed, clkTck) : null };
      }));
      for (const r of chunk) if (r) rows.push(r);
    }
    if (!peek && (!prevProcsAt || elapsed >= 0.5)) {
      prevProcs = new Map(rows.map(r => [r.pid, r]));
      prevProcsAt = at;
    }
    rows.truncated = names.filter(n => /^\d+$/.test(n)).length > 4096;
    return rows;
  }
  async function ancestorPids(processes) {
    if (Array.isArray(deps.ancestorPids)) return deps.ancestorPids.slice();
    const byPid = new Map((processes || []).map(p => [p.pid, p]));
    if (!byPid.has(selfPid)) return null; // fail closed: ancestry unknown
    const out = []; let cur = byPid.get(selfPid);
    for (let depth = 0; cur && cur.ppid > 0 && depth < 32; depth++) {
      out.push(cur.ppid);
      cur = byPid.get(cur.ppid);
    }
    return out;
  }
  // F7: walk only the ppid chain (a handful of /proc reads), never a full
  // process scan per close step. Fail closed (null) on any doubt.
  async function ancestorPidsByWalk() {
    if (Array.isArray(deps.ancestorPids)) return deps.ancestorPids.slice();
    const out = []; let pid = selfPid;
    for (let depth = 0; depth < 32; depth++) {
      const text = await readFile(`/proc/${pid}/stat`);
      const stat = text ? core.parseProcStat(text) : null;
      if (!stat) return depth === 0 ? null : out;
      if (!stat.ppid || stat.ppid <= 0) return out;
      out.push(stat.ppid); pid = stat.ppid;
    }
    return out;
  }
  function decorateProcesses(processes, ancestors) {
    const ctx = { uid, selfPid, ancestorPids: ancestors };
    return processes.map(p => {
      const reason = core.closableReason(p, ctx);
      return { pid: p.pid, comm: p.comm, state: p.state, ppid: p.ppid, uid: p.uid,
        ownUid: uid != null && p.uid === uid, threads: p.threads, nice: p.nice,
        cpuPercent: p.cpuPercent, rssBytes: p.rssBytes, startTime: p.startTime,
        heavy: core.isHeavy(p), likelyGame: !!p.likelyGame,
        closable: reason == null, protectedReason: reason,
        isSelf: p.pid === selfPid };
    });
  }

  /* ---------- snapshot ---------- */
  let snapshotInFlight = null;
  function snapshot(opts = {}) {
    if (snapshotInFlight && !opts.forcePower) return snapshotInFlight;
    // Forced snapshot (e.g. after restore) waits for any in-flight sample,
    // then takes a fresh one instead of returning pre-restore data.
    const base = snapshotInFlight ? snapshotInFlight.catch(() => null) : Promise.resolve();
    const p = base.then(() => snapshotImpl(opts))
      .finally(() => { if (snapshotInFlight === p) snapshotInFlight = null; });
    snapshotInFlight = p;
    return p;
  }
  async function snapshotImpl(opts = {}) {
    const [cpuText, memText, loadText, uptimeText, gfx, power, processes,
      battery, thermalC, diskFreeBytes] = await Promise.all([
      readFile('/proc/cpuinfo'), readFile('/proc/meminfo'), readFile('/proc/loadavg'),
      readFile('/proc/uptime'), graphics(), powerState(!!opts.forcePower), listProcesses({ peek: !!opts.peek }),
      batteryState(), thermalState(), statfs(homeDir)]);
    const cpu = core.parseCpuInfo(cpuText || '');
    if (power.cpuMaxFreqMhz) cpu.mhz = power.cpuMaxFreqMhz;
    else if (!cpu.mhz && power.cpuFreqMhz) cpu.mhz = power.cpuFreqMhz;
    const memory = core.parseMemInfo(memText || '');
    const load = core.parseLoadAvg(loadText || '');
    const ancestors = await ancestorPids(processes);
    const decorated = decorateProcesses(processes, ancestors);
    const heavy = decorated.filter(p => p.heavy);
    const t = tools();
    const readiness = core.readinessScore({ cpu, memory, load, gpus: gfx.gpus,
      vulkanIcdCount: gfx.vulkanIcdCount,
      tools: { glxinfo: !!t.glxinfo, vulkaninfo: !!t.vulkaninfo },
      heavyCount: heavy.length, governor: power.governor,
      mixedGovernors: power.mixedGovernors || [], powerProfile: power.powerProfile });
    return { at: now(), hostname: deps.hostname || os.hostname(),
      cpu, memory, load, uptimeSec: core.parseUptime(uptimeText || ''),
      gpus: gfx.gpus, gpuSource: gfx.source, vulkanIcdCount: gfx.vulkanIcdCount,
      vulkanIcds: gfx.vulkanIcds,
      tools: Object.fromEntries(TOOL_NAMES.map(n => [n, !!t[n]])),
      governor: power.governor, mixedGovernors: power.mixedGovernors || [],
      governorPolicyCount: power.governorPolicyCount || 0,
      governorTruncated: !!power.governorTruncated,
      battery, thermalC, diskFreeBytes,
      advice: core.readinessAdvice({ memory, battery, thermalC, diskFreeBytes,
        heavyCount: heavy.length, governor: power.governor,
        mixedGovernors: power.mixedGovernors || [], powerProfile: power.powerProfile }),
      recovery: recoveryStatus(),
      availableGovernors: power.availableGovernors,
      powerProfile: power.powerProfile, availableProfiles: power.availableProfiles,
      processCount: decorated.length, heavyCount: heavy.length,
      processes: core.rankHeavy(decorated, 60),
      processesTruncated: decorated.length > 512 || !!processes.truncated,
      processListTruncated: !!processes.truncated,
      allProcesses: decorated.slice().sort((a, b) => (b.heavy - a.heavy) ||
        (b.cpuPercent || 0) - (a.cpuPercent || 0) || (b.rssBytes || 0) - (a.rssBytes || 0) || b.pid - a.pid).slice(0, 512),
      readiness, session: sessionStatus() };
  }
  function resourceOf(snap) {
    return core.resourceSnapshot({ at: snap.at, readiness: snap.readiness, load: snap.load,
      memory: snap.memory, processCount: snap.processCount, heavyCount: snap.heavyCount,
      governor: snap.governor, powerProfile: snap.powerProfile,
      topProcesses: snap.processes });
  }

  /* ---------- game library scan (read-only, bounded, no symlink follow) ---------- */
  let lastLibrary = null, scanInProgress = false, scanCancelRequested = false;
  let scanProgress = { seen: 0, root: null };
  function cancelLibraryScan() {
    if (!scanInProgress) return { ok: false, error: 'No library scan is in progress.' };
    scanCancelRequested = true;
    logAudit('library-cancel', 'Library scan cancellation requested');
    return { ok: true };
  }
  function libraryScanStatus() {
    return { scanning: scanInProgress, seen: scanProgress.seen, root: scanProgress.root };
  }
  async function scanLibrary(rootInput) {
    if (scanInProgress) return { ok: false, error: 'A library scan is already in progress.' };
    scanInProgress = true; scanCancelRequested = false;
    scanProgress = { seen: 0, root: typeof rootInput === 'string' ? rootInput : null };
    try { return await scanLibraryImpl(rootInput); }
    finally { scanInProgress = false; scanCancelRequested = false; }
  }
  async function scanLibraryImpl(rootInput) {
    const v = core.validateLibraryRoot(
      typeof rootInput === 'string' ? path.resolve(rootInput) : rootInput);
    if (!v.ok) return { ok: false, error: v.error };
    let rootStat;
    try { rootStat = await lstat(v.path); }
    catch { return { ok: false, error: 'That folder could not be read.' }; }
    if (!rootStat.isDirectory || rootStat.isSymbolicLink) {
      return { ok: false, error: 'Choose a real folder (not a file or a symbolic link).' };
    }
    // Re-check after resolving symlinks in parent components: a path that
    // lexically looks safe must not land in /proc, /sys, or /dev.
    let realRoot;
    try { realRoot = await realpath(v.path); }
    catch { return { ok: false, error: 'That folder could not be read.' }; }
    const rv = core.validateLibraryRoot(path.resolve(realRoot));
    if (!rv.ok) return { ok: false, error: rv.error };
    v.path = rv.path;
    const MAX_ENTRIES = 250_000, MAX_DEPTH = 8;
    const raw = { root: v.path, scannedAt: new Date(now()).toISOString(), totalBytes: 0,
      fileCount: 0, dirCount: 0, symlinkCount: 0, executableCount: 0, errorCount: 0,
      truncated: false, maxDepth: 0, children: [], extensions: {} };
    const childMap = new Map();
    const childFor = name => {
      if (!childMap.has(name)) childMap.set(name, { name: core.cleanText(name, 200),
        bytes: 0, files: 0, dirs: 0, isFile: false });
      return childMap.get(name);
    };
    let seen = 0;
    // Iterative stack: {dir, depth, top} where top is the immediate child name.
    const stack = [{ dir: v.path, depth: 0, top: null }];
    while (stack.length) {
      const { dir, depth, top } = stack.pop();
      let entries;
      try { entries = await readDirEntries(dir); }
      catch { raw.errorCount++; continue; }
      for (const entry of entries) {
        if (scanCancelRequested) return { ok: false, cancelled: true,
          error: 'Library scan cancelled. Nothing was modified.' };
        if (++seen > MAX_ENTRIES) { raw.truncated = true; stack.length = 0; break; }
        scanProgress.seen = seen;
        if (seen % 5000 === 0) await new Promise(r => setImmediate(r)); // keep main responsive
        const childTop = depth === 0 ? entry.name : top;
        const full = dir === '/' ? '/' + entry.name : dir + '/' + entry.name;
        if (entry.isSymbolicLink) { raw.symlinkCount++; continue; }
        if (entry.isDirectory) {
          // Never descend into system filesystems, even below the root
          // (e.g. scanning / or a bind-mounted proc/sys/dev).
          if (['/proc', '/sys', '/dev'].some(d => full === d || full.startsWith(d + '/'))) {
            raw.errorCount++; continue;
          }
          raw.dirCount++;
          if (childTop) childFor(childTop).dirs++;
          if (depth + 1 > MAX_DEPTH) { raw.truncated = true; continue; }
          raw.maxDepth = Math.max(raw.maxDepth, depth + 1);
          stack.push({ dir: full, depth: depth + 1, top: childTop });
        } else if (entry.isFile) {
          let st;
          try { st = await lstat(full); } catch { raw.errorCount++; continue; }
          const size = Number.isFinite(st.size) && st.size > 0 ? st.size : 0;
          raw.fileCount++; raw.totalBytes += size;
          if (st.mode & 0o111) raw.executableCount++;
          const ext = core.extensionOf(entry.name);
          const bucket = raw.extensions[ext] || (raw.extensions[ext] = { files: 0, bytes: 0 });
          bucket.files++; bucket.bytes += size;
          const c = childFor(childTop || entry.name);
          if (depth === 0) c.isFile = true;
          c.bytes += size; c.files++;
        }
      }
    }
    raw.children = [...childMap.values()];
    raw.games = await readSteamManifests(v.path);
    lastLibrary = core.finalizeLibraryScan(raw);
    logAudit('library', `Scanned game library folder ${v.path}`,
      `${formatCount(lastLibrary.fileCount)} files, ${core.formatBytes(lastLibrary.totalBytes)}` +
      (lastLibrary.truncated ? ', truncated at safety cap' : ''));
    return { ok: true, library: lastLibrary };
  }
  function formatCount(n) { return Number(n || 0).toLocaleString('en-US'); }
  async function readSteamManifests(root) {
    const games = [], seenApp = new Set(), roots = [root];
    // libraryfolders.vdf (in steamapps/ or its parent) lists other Steam
    // libraries; include their steamapps manifests, bounded and deduped.
    for (const candidate of [root + '/libraryfolders.vdf',
        path.dirname(root) + '/libraryfolders.vdf']) {
      const text = await readFile(candidate);
      if (!text) continue;
      for (const libPath of core.parseLibraryFolders(text).slice(0, 16)) {
        const steamapps = path.resolve(libPath, 'steamapps');
        if (!core.validateLibraryRoot(steamapps).ok) continue;
        let realSteamapps;
        try { realSteamapps = await realpath(steamapps); } catch { continue; }
        if (core.validateLibraryRoot(realSteamapps).ok &&
            !roots.includes(realSteamapps)) roots.push(realSteamapps);
      }
    }
    for (const dir of roots.slice(0, 17)) {
      let entries;
      try { entries = await readDirEntries(dir); } catch { continue; }
      for (const entry of entries.slice(0, 2000)) {
        if (!entry.isFile || !/^appmanifest_\d+\.acf$/i.test(entry.name)) continue;
        if (games.length >= 500) break;
        const text = await readFile(dir === '/' ? '/' + entry.name : dir + '/' + entry.name);
        const game = text ? core.parseSteamManifest(text) : null;
        if (game && !seenApp.has(game.appid)) {
          seenApp.add(game.appid); games.push(game);
        }
      }
    }
    return games;
  }
  const LIBRARY_CANDIDATES = [
    ['Steam library', '.steam/steam/steamapps'],
    ['Steam library', '.local/share/Steam/steamapps'],
    ['Steam library (Flatpak)', '.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps'],
    ['Steam library (Snap)', 'snap/steam/common/.local/share/Steam/steamapps'],
    ['Heroic games', 'Games/Heroic'],
    ['Lutris library', '.local/share/lutris'],
    ['Games folder', 'Games'],
  ];
  async function detectLibraries() {
    const found = []; const seenPaths = new Set();
    for (const [label, rel] of LIBRARY_CANDIDATES) {
      const full = path.resolve(homeDir, rel);
      if (seenPaths.has(full)) continue;
      try {
        let real = full;
        try { real = await realpath(full); } catch { continue; }
        if (!core.validateLibraryRoot(real).ok) continue;
        const st = await lstat(real);
        if (!st.isDirectory) continue;
        if (seenPaths.has(real)) continue;
        seenPaths.add(full); seenPaths.add(real);
        found.push({ label, path: full });
      } catch {}
    }
    return found;
  }
  async function scanDetectedLibrary(input) {
    const wanted = input && typeof input.path === 'string'
      ? path.resolve(input.path) : '';
    const detected = await detectLibraries();
    let wantedReal = wanted;
    try { wantedReal = await realpath(wanted); } catch {}
    let match = null;
    for (const d of detected) {
      let dReal = d.path;
      try { dReal = await realpath(d.path); } catch {}
      if (d.path === wanted || dReal === wantedReal) { match = d; break; }
    }
    if (!match) {
      return { ok: false, error: 'That folder is not a detected game library. Use "Choose folder & scan" for a custom folder.' };
    }
    return scanLibrary(match.path);
  }

  /* ---------- boost session lifecycle ---------- */
  const plans = new Map();
  let session = null;      // active or restore-failed session
  let lastSession = null;  // most recently completed session
  let planSeq = 0;
  let currentCancel = null; // cancel fn for an in-flight start/restore command
  let busy = false;

  function sessionStatus() {
    const s = session || lastSession;
    if (!s) return null;
    return { state: s.state, startedAt: s.startedAt, endedAt: s.endedAt || null,
      elapsedSec: Math.max(0, Math.floor(((s.endedAtMs || now()) - s.startedAtMs) / 1000)),
      autoRestoreMinutes: s.autoRestoreMinutes,
      appliedSteps: s.appliedSteps.slice(), restoredSteps: s.restoredSteps.slice(),
      closeResults: s.closeResults.slice(), before: s.before, after: s.after || null,
      diff: s.before && s.after ? core.diffSnapshots(s.before, s.after) : null,
      restoreError: s.restoreError || null, journalWarning: s.journalWarning || null,
      active: !!session };
  }

  async function planBoost(input) {
    const v = core.validateBoostOptions(input);
    if (!v.ok) return { ok: false, errors: [v.error] };
    if (session) return { ok: false, errors: ['A boost session is already active. End it before planning another.'] };
    if (recovery) return { ok: false, errors: ['An interrupted boost session is waiting for recovery. ' +
      'Restore the previous values or dismiss the recovery record before planning a new session, ' +
      'so the recovery record is never overwritten.'] };
    if (busy) return { ok: false, errors: ['Another boost operation is in progress.'] };
    busy = true;
    try {
      // Even if loadRecovery was skipped, a present-but-invalid journal
      // blocks planning and is never silently discarded or overwritten.
      if (journal && await refreshRecoveryFromJournal()) {
        return { ok: false, errors: ['An interrupted boost session is waiting for recovery. ' +
          'Restore the previous values or dismiss the recovery record before planning a new session, ' +
          'so the recovery record is never overwritten.'] };
      }
      return await planBoostImpl(v);
    } finally { busy = false; }
  }
  async function planBoostImpl(v) {
    const snap = await snapshot({ forcePower: true, peek: true });
    const processes = await listProcesses({ peek: true });
    const ancestors = await ancestorPids(processes);
    const t = tools();
    const plan = core.buildBoostPlan(v.options,
      { governor: snap.governor, mixedGovernors: snap.mixedGovernors,
          governorTruncated: snap.governorTruncated, governorPolicyCount: snap.governorPolicyCount,
        availableGovernors: snap.availableGovernors,
        powerProfile: snap.powerProfile, availableProfiles: snap.availableProfiles,
        tools: { pkexec: t.pkexec, cpupower: t.cpupower, powerprofilesctl: t.powerprofilesctl } },
      processes, { uid, selfPid, ancestorPids: ancestors });
    if (!plan.ok) {
      logAudit('plan-rejected', 'Boost plan was not created', plan.errors.join(' '));
      return { ok: false, errors: plan.errors, warnings: plan.warnings || [] };
    }
    const planId = `plan-${++planSeq}-${crypto.randomBytes(16).toString('hex')}`;
    plans.clear(); // only the latest previewed plan may be confirmed
    plans.set(planId, { plan, options: v.options, createdAt: now(), expiresAt: now() + 5 * 60_000 });
    logAudit('plan', 'Boost plan previewed (nothing changed yet)',
      plan.steps.map(s => s.display).join(' | '));
    return { ok: true, planId, expiresAt: now() + 5 * 60_000,
      steps: plan.steps.map(publicStep), restoreSteps: plan.restoreSteps.map(publicStep),
      warnings: plan.warnings, previous: plan.previous, closeList: plan.closeList,
      autoRestoreMinutes: plan.autoRestoreMinutes };
  }
  function publicStep(s) {
    return { type: s.type, label: s.label, display: s.display, reversible: s.reversible,
      pid: s.pid || null, comm: s.comm || null };
  }
  function cancelPlan(planId) {
    const existed = plans.delete(planId);
    if (existed) logAudit('plan-cancelled', 'Boost plan cancelled before any change was made');
    return { ok: existed };
  }
  function cancelOperation() {
    if (currentCancel) {
      const fn = currentCancel; currentCancel = null;
      try { fn(); } catch {}
      logAudit('cancel', 'In-flight boost command cancellation requested');
      return { ok: true };
    }
    return { ok: false, error: 'No boost command is currently running.' };
  }

  async function runStep(step, timeoutMs) {
    let cancelFn = null;
    const r = await run(step.argv[0], step.argv.slice(1), {
      timeoutMs, registerCancel: fn => { cancelFn = fn; currentCancel = fn; } });
    if (currentCancel === cancelFn) currentCancel = null;
    return r;
  }
  function stepFailure(step, r) {
    if (r.cancelled) return `${step.label} — cancelled.`;
    if (r.timedOut) return `${step.label} — timed out.`;
    const detail = core.cleanText(r.err || r.out, 300);
    return `${step.label} — failed (exit ${r.code})${detail ? ': ' + detail : ''}.`;
  }

  async function startSession(planId) {
    const record = plans.get(planId);
    if (!record) return { ok: false, error: 'That plan is no longer available. Preview the plan again.' };
    if (now() > record.expiresAt) {
      plans.delete(planId);
      return { ok: false, error: 'That plan expired. Preview the plan again so the preview matches current system state.' };
    }
    if (session) return { ok: false, error: 'A boost session is already active.' };
    if (recovery) return { ok: false, error: 'An interrupted boost session is waiting for recovery. ' +
      'Restore the previous values or dismiss the recovery record first; nothing was changed.' };
    if (busy) return { ok: false, error: 'Another boost operation is in progress.' };
    plans.delete(planId); // claim only after refusal checks pass
    busy = true;
    try {
      // Even if loadRecovery was skipped, never overwrite a pending or
      // present-but-invalid record (fail closed, keep it for dismissal).
      if (journal && await refreshRecoveryFromJournal()) {
        return { ok: false, error: 'An interrupted boost session is waiting for recovery. ' +
          'Restore the previous values or dismiss the recovery record first; nothing was changed.' };
      }
      // Rebuild against fresh state; any drift invalidates the preview.
      const snap = await snapshot({ forcePower: true, peek: true });
      const processes = await listProcesses({ peek: true });
      const ancestors = await ancestorPids(processes);
      const t = tools();
      const fresh = core.buildBoostPlan(record.options,
        { governor: snap.governor, mixedGovernors: snap.mixedGovernors,
          governorTruncated: snap.governorTruncated, governorPolicyCount: snap.governorPolicyCount,
          availableGovernors: snap.availableGovernors,
          powerProfile: snap.powerProfile, availableProfiles: snap.availableProfiles,
          tools: { pkexec: t.pkexec, cpupower: t.cpupower, powerprofilesctl: t.powerprofilesctl } },
        processes, { uid, selfPid, ancestorPids: ancestors });
      if (!fresh.ok || fresh.fingerprint !== record.plan.fingerprint) {
        plans.delete(planId);
        logAudit('plan-stale', 'Boost start refused because system state changed after preview',
          fresh.ok ? 'Plan fingerprint changed.' : fresh.errors.join(' '));
        return { ok: false, stale: true,
          error: 'System state changed since the preview, so nothing was changed. Preview the plan again.' +
            (fresh.ok ? '' : ' ' + fresh.errors.join(' ')) };
      }
      plans.delete(planId);
      const reversible = fresh.steps.filter(s => s.type !== 'close-process');
      if (reversible.length && journal) {
        try {
          await journal.write({ version: 1, startedAt: new Date(now()).toISOString(),
            previousGovernor: fresh.previous.governor,
            previousProfile: fresh.previous.powerProfile,
            appliedTypes: reversible.map(s => s.type) });
        } catch (e) {
          logAudit('journal-failed', 'Boost start refused: recovery journal could not be written',
            core.cleanText(e && e.message, 200));
          return { ok: false, error: 'The crash-recovery journal could not be written, so nothing was changed. ' +
            'GameBoostForge refuses reversible changes it could not help you undo after a crash.' };
        }
      }
      const before = resourceOf(snap); let journalWarning = null;
      const applied = [], appliedSteps = [], closeResults = [];
      // Reversible steps first; process closing last, so an early failure
      // can roll everything back before anything irreversible happens.
      const ordered = fresh.steps.filter(s => s.type !== 'close-process')
        .concat(fresh.steps.filter(s => s.type === 'close-process'));
      for (const step of ordered) {
        if (step.type === 'close-process') {
          // Final re-verification immediately before signalling: read only
          // this process, not a full /proc scan per close step.
          const [statText, statusText] = await Promise.all([
            readFile(`/proc/${step.pid}/stat`), readFile(`/proc/${step.pid}/status`)]);
          const parsed = statText ? core.parseProcStat(statText) : null;
          const current = parsed ? { ...parsed,
            uid: statusText ? core.parseProcStatus(statusText).uid : null } : null;
          const freshAncestors = await ancestorPidsByWalk();
          const reason = !current ? 'Process already exited.'
            : current.startTime !== step.startTime ? 'Process identity changed (possible PID reuse).'
            : current.comm !== step.comm ? 'Process identity changed (program changed since preview).'
            : core.closableReason(current, { uid, selfPid, ancestorPids: freshAncestors });
          if (reason) {
            closeResults.push({ pid: step.pid, comm: step.comm, result: 'skipped', detail: reason });
            logAudit('close-skipped', `Did not close ${step.comm} (PID ${step.pid})`, reason);
            continue;
          }
          try {
            killProcess(step.pid, 'SIGTERM');
          } catch (e) {
            closeResults.push({ pid: step.pid, comm: step.comm, result: 'failed',
              detail: core.cleanText(e && e.message, 200) });
            logAudit('close-failed', `SIGTERM to ${step.comm} (PID ${step.pid}) failed`,
              core.cleanText(e && e.message, 200));
            continue;
          }
          await sleep(deps.closeWaitMs != null ? deps.closeWaitMs : 600);
          let still = processExists(step.pid);
          if (still) {
            const stText = await readFile(`/proc/${step.pid}/stat`);
            const stParsed = stText ? core.parseProcStat(stText) : null;
            // Zombie, dead, or a reused PID (different startTime) all mean
            // the signalled process itself has exited.
            if (!stParsed || stParsed.state === 'Z' || stParsed.state === 'X' ||
                stParsed.startTime !== step.startTime) still = false;
          }
          closeResults.push({ pid: step.pid, comm: step.comm,
            result: still ? 'signalled-still-running' : 'closed',
            detail: still ? 'SIGTERM sent; the program is still running. GameBoostForge does not force-kill.' :
              'SIGTERM sent and the process exited.' });
          appliedSteps.push(step.display);
          logAudit('close', `Sent SIGTERM to ${step.comm} (PID ${step.pid})`,
            still ? 'Still running after SIGTERM.' : 'Process exited.');
          continue;
        }
        const timeoutMs = step.type === 'governor' ? 120_000 : 30_000;
        const r = await runStep(step, timeoutMs);
        const verifyError = (r.code === 0 && !r.cancelled && !r.timedOut)
          ? await verifyStep(step) : null;
        if (r.code !== 0 || r.cancelled || r.timedOut || verifyError) {
          const message = verifyError || stepFailure(step, r);
          logAudit('boost-failed', 'Boost step failed; rolling back completed reversible steps', message);
          // Roll back completed steps always. For the failed step itself,
          // only re-run its restore (another pkexec prompt for the governor)
          // if reading back shows the value actually changed; a cancelled
          // prompt that changed nothing must not prompt again.
          const rollbackSteps = [];
          for (const rs of fresh.restoreSteps) {
            if (applied.some(a => a.type === rs.type)) rollbackSteps.push(rs);
            else if (rs.type === step.type && await verifyStep(rs) !== null) rollbackSteps.push(rs);
          }
          const rollback = await applyRestoreSteps(rollbackSteps);
          if (!rollback.errors.length) await clearJournal();
          else if (journal) {
            // Surface persistent recovery instead of only a transient error.
            recovery = core.validateSessionJournal(await journal.read().catch(() => null)) ||
              { version: 1, startedAt: new Date(now()).toISOString(),
                previousGovernor: fresh.previous.governor,
                previousProfile: fresh.previous.powerProfile,
                appliedTypes: applied.map(a => a.type) };
          }
          return { ok: false, error: message +
              (rollback.errors.length ? ' Rollback problems: ' + rollback.errors.join(' ') :
                applied.length ? ' Completed steps were rolled back.' : ''),
            rolledBack: rollback.applied, closeResults };
        }
        if (step.type === 'power-profile') profileCache = { at: 0, value: null };
        applied.push(step); appliedSteps.push(step.display);
        if (!await updateJournal(applied.map(a => a.type))) journalWarning = 'The recovery journal could not be updated, but the previous values remain recorded.';
        logAudit('boost', step.label, step.display);
      }
      session = { state: 'active', startedAt: new Date(now()).toISOString(),
        startedAtMs: now(), endedAt: null, endedAtMs: null,
        autoRestoreMinutes: fresh.autoRestoreMinutes, plan: fresh,
        appliedSteps, restoredSteps: [], closeResults, before, after: null,
        restoreError: null, journalWarning, timer: null };
      if (fresh.autoRestoreMinutes > 0) {
        scheduleAutoRestore(fresh.autoRestoreMinutes * 60_000);
      }
      logAudit('session-start', 'Boost session started',
        `Auto-restore: ${fresh.autoRestoreMinutes ? fresh.autoRestoreMinutes + ' minutes' : 'manual only'}. ` +
        'Previous values will be restored when the session ends.');
      return { ok: true, session: sessionStatus() };
    } finally { busy = false; }
  }

  function scheduleAutoRestore(delayMs) {
    if (!session) return;
    if (session.timer) clearTimer(session.timer);
    session.timer = setTimer(() => {
      if (!session) return;
      session.timer = null; session.inAutoRestore = true;
      logAudit('auto-restore',
        `Auto-restore timer reached (${session.autoRestoreMinutes} minutes); ending session`);
      const retry = error => {
        if (!session) return;
        session.restoreError = error;
        session.autoRestoreRetries = (session.autoRestoreRetries || 0) + 1;
        // F15: exponential backoff (30 s -> 10 min cap) so a failing
        // restore never re-prompts mid-game every 30 seconds.
        const delayMs = Math.min(30_000 * 2 ** (session.autoRestoreRetries - 1), 600_000);
        if (session.autoRestoreRetries <= 5 || session.autoRestoreRetries % 5 === 0) {
          logAudit('auto-restore-retry',
            `Auto-restore could not finish yet (attempt ${session.autoRestoreRetries}); retrying in ${Math.round(delayMs / 1000)} seconds`,
            error);
        }
        scheduleAutoRestore(delayMs);
      };
      endSession().then(r => { if (session) session.inAutoRestore = false; if (!r.ok) retry(r.error); })
        .catch(e => retry(core.cleanText(e && e.message, 300)));
    }, delayMs);
    // Deliberately not unref'd: auto-restore must fire even if nothing
    // else keeps the event loop busy.
  }
  async function verifyStep(step) {
    if (step.type !== 'governor' && step.type !== 'power-profile') return null;
    const power = await powerState(true);
    if (step.type === 'governor') {
      if (power.governorTruncated) {
        return `${step.label} — this machine reports ${power.governorPolicyCount} CPU policies, ` +
          'more than GameBoostForge can verify one by one, so the change is treated as failed.';
      }
      const distinct = power.mixedGovernors && power.mixedGovernors.length
        ? power.mixedGovernors : [power.governor].filter(Boolean);
      if (distinct.length === 1 && distinct[0] === step.to) return null;
      return `${step.label} — reading every CPU policy back shows ` +
        `"${distinct.join(', ') || 'not reported'}" instead of "${step.to}" on all policies, ` +
        'so the change is treated as failed.';
    }
    const actual = power.powerProfile;
    if (actual === step.to) return null;
    return `${step.label} — the command reported success but reading the value back shows ` +
      `"${actual || 'not reported'}" instead of "${step.to}", so the change is treated as failed.`;
  }
  async function updateJournal(appliedTypes) {
    if (!journal) return true;
    try {
      const current = core.validateSessionJournal(await journal.read());
      if (!current) throw new Error('recovery journal record is missing');
      await journal.write({ ...current, appliedTypes });
      return true;
    } catch (e) {
      logAudit('journal-update-failed',
        'Recovery journal could not be updated; previous values are still recorded',
        core.cleanText(e && e.message, 200));
      if (session) session.journalWarning =
        'The recovery journal could not be updated, but the previous values remain recorded.';
      return false;
    }
  }
  async function clearJournal() {
    if (!journal) { recovery = null; return true; }
    try { await journal.clear(); recovery = null; return true; }
    catch (e) {
      logAudit('journal-clear-failed', 'Recovery journal could not be cleared',
        core.cleanText(e && e.message, 200));
      return false;
    }
  }
  let recovery = null;
  function recoveryStatus() {
    if (!recovery || session) return null;
    return { startedAt: recovery.startedAt, corrupt: !!recovery.corrupt,
      previousGovernor: recovery.previousGovernor,
      previousProfile: recovery.previousProfile,
      appliedTypes: recovery.appliedTypes.slice() };
  }
  function corruptRecovery() {
    return { version: 1, startedAt: null, previousGovernor: null,
      previousProfile: null, appliedTypes: [], corrupt: true };
  }
  // Returns the recovery record now held (valid or corrupt), or null when
  // no journal file exists. A present record that fails validation is
  // corrupt: it blocks new sessions and is never silently discarded.
  async function refreshRecoveryFromJournal() {
    if (!journal) return recovery;
    let raw;
    try { raw = await journal.read(); }
    catch (e) {
      recovery = corruptRecovery();
      logAudit('recovery-corrupt', 'Recovery journal is unreadable; new sessions are blocked until it is dismissed',
        core.cleanText(e && e.message, 200));
      return recovery;
    }
    if (raw == null) { recovery = null; return null; }
    recovery = core.validateSessionJournal(raw) || corruptRecovery();
    if (recovery.corrupt) {
      logAudit('recovery-corrupt', 'Recovery journal record is invalid; new sessions are blocked until it is dismissed');
    }
    return recovery;
  }
  async function loadRecovery() {
    if (!journal) return null;
    await refreshRecoveryFromJournal();
    if (recovery && !recovery.corrupt) {
      logAudit('recovery-found',
        'An earlier boost session did not finish restoring (the app may have closed or crashed)',
        `Previous governor: ${recovery.previousGovernor || 'unchanged'}, ` +
        `previous profile: ${recovery.previousProfile || 'unchanged'}.`);
    }
    return recoveryStatus();
  }
  async function recoverRestore() {
    if (!recovery) return { ok: false, error: 'No interrupted boost session needs recovery.' };
    if (recovery.corrupt) return { ok: false, error: 'The crash-recovery record is unreadable (corrupt), ' +
      'so restoring is unavailable and nothing was changed. Dismiss the record to continue; ' +
      'current governor/profile values are left exactly as they are.' };
    if (session) return { ok: false, error: 'A boost session is already active.' };
    if (busy) return { ok: false, error: 'Another boost operation is in progress.' };
    busy = true;
    try {
      const t = tools(); const steps = [];
      const appliedTypes = recovery.appliedTypes || [];
      if (!appliedTypes.length) {
        if (!await clearJournal()) return { ok: false, error: 'The recovery record could not be cleared; it may reappear on next start.' };
        logAudit('recovery-restored', 'Recovery record had no applied changes; nothing to restore');
        return { ok: true, restored: [] };
      }
      // A recorded applied type without its previous value is inconsistent:
      // keep the record instead of clearing it and claiming success.
      if ((appliedTypes.includes('governor') && !recovery.previousGovernor) ||
          (appliedTypes.includes('power-profile') && !recovery.previousProfile)) {
        return { ok: false, error: 'The recovery record is incomplete, so nothing was changed. ' +
          'The record was kept; dismiss it only if current values are correct.' };
      }
      if (recovery.previousGovernor && appliedTypes.includes('governor')) {
        if (!t.pkexec || !t.cpupower) {
          return { ok: false, error: 'pkexec and cpupower are required to restore the CPU governor. The recovery record was kept.' };
        }
        const argv = [t.pkexec, t.cpupower, 'frequency-set', '-g', recovery.previousGovernor];
        steps.push({ type: 'governor', to: recovery.previousGovernor,
          label: `Restore CPU governor to "${recovery.previousGovernor}" (administrator approval prompt)`,
          argv, display: core.commandDisplay(argv) });
      }
      if (recovery.previousProfile && appliedTypes.includes('power-profile')) {
        if (!t.powerprofilesctl) {
          return { ok: false, error: 'powerprofilesctl is required to restore the power profile. The recovery record was kept.' };
        }
        const argv = [t.powerprofilesctl, 'set', recovery.previousProfile];
        steps.push({ type: 'power-profile', to: recovery.previousProfile,
          label: `Restore power profile to "${recovery.previousProfile}"`,
          argv, display: core.commandDisplay(argv) });
      }
      const { applied, errors } = await applyRestoreSteps(steps);
      if (errors.length) {
        return { ok: false, error: 'Recovery restore did not complete: ' + errors.join(' ') +
          ' The recovery record was kept so you can retry.' };
      }
      if (!await clearJournal()) return { ok: false, error: 'Values were restored, but the recovery record could not be cleared; it may reappear on next start.' };
      logAudit('recovery-restored', 'Interrupted boost session values were restored', applied.join(' | '));
      return { ok: true, restored: applied };
    } finally { busy = false; }
  }
  async function dismissRecovery() {
    if (!recovery) return { ok: false, error: 'No interrupted boost session needs recovery.' };
    if (busy) return { ok: false,
      error: 'A restore is in progress; wait for it to finish before dismissing the recovery record.' };
    if (session) return { ok: false,
      error: 'A boost session is active; the recovery record cannot be dismissed now.' };
    busy = true;
    try {
    logAudit('recovery-dismissed',
      'Recovery record dismissed without restoring; current governor/profile values were left as they are');
    if (!await clearJournal()) return { ok: false, error: 'The recovery record could not be cleared; it may reappear on next start.' };
    return { ok: true };
    } finally { busy = false; }
  }

  async function applyRestoreSteps(restoreSteps) {
    const applied = [], errors = [];
    for (const step of restoreSteps.slice().reverse()) {
      const timeoutMs = step.type === 'governor' ? 120_000 : 30_000;
      const r = await runStep(step, timeoutMs);
      const verifyError = (r.code === 0 && !r.cancelled && !r.timedOut)
        ? await verifyStep(step) : null;
      if (r.code !== 0 || r.cancelled || r.timedOut || verifyError) {
        const message = verifyError || stepFailure(step, r);
        errors.push(message);
        logAudit('restore-failed', step.label, message);
      } else {
        if (step.type === 'power-profile') profileCache = { at: 0, value: null };
        applied.push(step.display);
        logAudit('restore', step.label, step.display);
      }
    }
    return { applied, errors };
  }

  async function endSession() {
    if (!session) return { ok: false, error: 'No boost session is active.' };
    if (busy) return { ok: false, error: 'Another boost operation is in progress.' };
    busy = true;
    try {
      if (session.timer) { clearTimer(session.timer); session.timer = null; }
      const { applied, errors } = await applyRestoreSteps(session.plan.restoreSteps
        .filter(s => !session.restoredSteps.includes(s.display)));
      session.restoredSteps = [...new Set([...session.restoredSteps, ...applied])];
      if (errors.length) {
        session.state = 'restore-failed';
        session.restoreError = errors.join(' ');
        if (session.autoRestoreMinutes > 0 && !session.inAutoRestore) scheduleAutoRestore(30_000);
        logAudit('session-restore-failed',
          'Session restore did not complete; previous values may not be restored yet', session.restoreError);
        return { ok: false, error: 'Restore did not complete: ' + session.restoreError +
          ' The session stays open so you can retry ending it.', session: sessionStatus() };
      }
      try { session.after = resourceOf(await snapshot({ forcePower: true, peek: true })); } catch { session.after = null; }
      session.state = 'completed';
      session.endedAt = new Date(now()).toISOString();
      session.endedAtMs = now();
      session.restoreError = null;
      lastSession = session; session = null;
      if (!await clearJournal()) {
        lastSession.journalWarning = 'Values were restored, but the recovery ' +
          'record could not be cleared; it may reappear on next start.';
      }
      logAudit('session-end', 'Boost session ended and previous values were restored',
        `Duration ${core.formatDuration((lastSession.endedAtMs - lastSession.startedAtMs) / 1000)}. ` +
        'Closed processes were not restarted.');
      return { ok: true, session: sessionStatus() };
    } finally { busy = false; }
  }

  function buildReport(snap) {
    return { app: 'GameBoostForge', owner: 'A.R.J', brand: 'FORGE', version: APP_VERSION,
      advice: snap.advice || [], battery: snap.battery || null,
      thermalC: snap.thermalC == null ? null : Math.round(snap.thermalC),
      diskFreeBytes: snap.diskFreeBytes == null ? null : snap.diskFreeBytes,
      recovery: recoveryStatus(),
      generatedAt: new Date(now()).toISOString(), hostname: snap.hostname,
      readiness: snap.readiness,
      system: { cpu: snap.cpu, memory: snap.memory, load: snap.load, gpus: snap.gpus,
        governor: snap.governor, mixedGovernors: snap.mixedGovernors || [],
        powerProfile: snap.powerProfile, tools: snap.tools,
        processCount: snap.processCount, heavyCount: snap.heavyCount },
      library: lastLibrary, session: sessionStatus(), audit: audit.slice(),
      note: 'Generated locally by GameBoostForge. Readiness is a headroom indicator, not a benchmark or frame-rate prediction. No data was sent over the network to create this report.' };
  }

  function killAllChildren(opts = {}) {
    for (const c of children) killGroup(c, 'SIGKILL');
    children.clear();
    if (!opts.keepSessionTimer && session && session.timer) {
      clearTimer(session.timer); session.timer = null;
    }
  }

  return { snapshot, scanLibrary, cancelLibraryScan, libraryScanStatus,
    detectLibraries, scanDetectedLibrary,
    loadRecovery, recoverRestore, dismissRecovery, recoveryStatus,
    planBoost, cancelPlan, cancelOperation,
    startSession, endSession, sessionStatus, buildReport, killAllChildren,
    activeChildCount: () => children.size, auditLog: () => audit.slice(),
    loadAudit, logAudit, tools, listProcesses,
    _state: () => ({ busy, hasSession: !!session, planCount: plans.size }),
    _defaultRun: defaultRun };
}

module.exports = { createEngine, TOOL_NAMES };
