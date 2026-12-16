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

  /* Default runner: spawn with argument array, tracked + bounded. A mock
     runner receives the same contract plus registerCancel. */
  function defaultRun(cmd, args, opts = {}) {
    const timeoutMs = opts.timeoutMs || 15000;
    return new Promise(resolve => {
      let out = '', err = '', done = false, timedOut = false, cancelled = false, child = null;
      try {
        child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      } catch (e) { return resolve({ code: -1, out, err: String(e && e.message || e), timedOut, cancelled }); }
      children.add(child);
      if (opts.registerCancel) opts.registerCancel(() => {
        cancelled = true;
        try { child.kill('SIGTERM'); } catch {}
        setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1200).unref();
      });
      const timer = setTimeout(() => {
        timedOut = true; try { child.kill('SIGKILL'); } catch {}
      }, timeoutMs);
      child.stdout.on('data', d => { if (out.length < OUTPUT_CAP) out += d; });
      child.stderr.on('data', d => { if (err.length < 100_000) err += d; });
      child.on('error', e => finish(-1, String(e && e.message || e)));
      child.on('close', code => finish(code == null ? -1 : code));
      function finish(code, e) {
        if (done) return; done = true;
        clearTimeout(timer); children.delete(child);
        resolve({ code, out, err: e || err, timedOut, cancelled });
      }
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
  let toolsCache = null;
  function tools() {
    if (!toolsCache) {
      toolsCache = {};
      for (const name of TOOL_NAMES) toolsCache[name] = whichTool(name) || null;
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
  async function powerState(force = false) {
    const governorRaw = await readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor');
    const availableRaw = await readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors');
    const curFreqRaw = await readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq');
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
    const curKhz = Number(curFreqRaw);
    return { governor: core.cleanGovernor(governorRaw),
      availableGovernors: core.parseGovernorList(availableRaw || ''),
      cpuFreqMhz: Number.isFinite(curKhz) && curKhz > 0 ? Math.round(curKhz / 1000) : null,
      powerProfile, availableProfiles };
  }

  /* ---------- processes ---------- */
  let prevProcs = new Map(), prevProcsAt = 0;
  async function listProcesses() {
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
        return { ...stat, uid: status.uid, rssBytes,
          cpuPercent: elapsed ? core.cpuPercent(prevProcs.get(pid), stat, elapsed, clkTck) : null };
      }));
      for (const r of chunk) if (r) rows.push(r);
    }
    prevProcs = new Map(rows.map(r => [r.pid, r]));
    prevProcsAt = at;
    return rows;
  }
  async function ancestorPids(processes) {
    if (Array.isArray(deps.ancestorPids)) return deps.ancestorPids.slice();
    const byPid = new Map((processes || []).map(p => [p.pid, p]));
    const out = []; let cur = byPid.get(selfPid);
    for (let depth = 0; cur && cur.ppid > 0 && depth < 32; depth++) {
      out.push(cur.ppid);
      cur = byPid.get(cur.ppid);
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
        heavy: core.isHeavy(p), closable: reason == null, protectedReason: reason,
        isSelf: p.pid === selfPid };
    });
  }

  /* ---------- snapshot ---------- */
  async function snapshot(opts = {}) {
    const [cpuText, memText, loadText, uptimeText, gfx, power, processes] = await Promise.all([
      readFile('/proc/cpuinfo'), readFile('/proc/meminfo'), readFile('/proc/loadavg'),
      readFile('/proc/uptime'), graphics(), powerState(!!opts.forcePower), listProcesses()]);
    const cpu = core.parseCpuInfo(cpuText || '');
    if (!cpu.mhz && power.cpuFreqMhz) cpu.mhz = power.cpuFreqMhz;
    const memory = core.parseMemInfo(memText || '');
    const load = core.parseLoadAvg(loadText || '');
    const ancestors = await ancestorPids(processes);
    const decorated = decorateProcesses(processes, ancestors);
    const heavy = decorated.filter(p => p.heavy);
    const t = tools();
    const readiness = core.readinessScore({ cpu, memory, load, gpus: gfx.gpus,
      vulkanIcdCount: gfx.vulkanIcdCount,
      tools: { glxinfo: !!t.glxinfo, vulkaninfo: !!t.vulkaninfo },
      heavyCount: heavy.length, governor: power.governor, powerProfile: power.powerProfile });
    return { at: now(), hostname: deps.hostname || os.hostname(),
      cpu, memory, load, uptimeSec: core.parseUptime(uptimeText || ''),
      gpus: gfx.gpus, gpuSource: gfx.source, vulkanIcdCount: gfx.vulkanIcdCount,
      vulkanIcds: gfx.vulkanIcds,
      tools: Object.fromEntries(TOOL_NAMES.map(n => [n, !!t[n]])),
      governor: power.governor, availableGovernors: power.availableGovernors,
      powerProfile: power.powerProfile, availableProfiles: power.availableProfiles,
      processCount: decorated.length, heavyCount: heavy.length,
      processes: core.rankHeavy(decorated, 60),
      allProcesses: decorated.slice().sort((a, b) => a.pid - b.pid).slice(0, 512),
      readiness, session: sessionStatus() };
  }
  function resourceOf(snap) {
    return core.resourceSnapshot({ at: snap.at, readiness: snap.readiness, load: snap.load,
      memory: snap.memory, processCount: snap.processCount, heavyCount: snap.heavyCount,
      governor: snap.governor, powerProfile: snap.powerProfile,
      topProcesses: snap.processes });
  }

  /* ---------- game library scan (read-only, bounded, no symlink follow) ---------- */
  let lastLibrary = null;
  async function scanLibrary(rootInput) {
    const v = core.validateLibraryRoot(rootInput);
    if (!v.ok) return { ok: false, error: v.error };
    let rootStat;
    try { rootStat = await lstat(v.path); }
    catch { return { ok: false, error: 'That folder could not be read.' }; }
    if (!rootStat.isDirectory || rootStat.isSymbolicLink) {
      return { ok: false, error: 'Choose a real folder (not a file or a symbolic link).' };
    }
    const MAX_ENTRIES = 250_000, MAX_DEPTH = 8;
    const raw = { root: v.path, scannedAt: new Date(now()).toISOString(), totalBytes: 0,
      fileCount: 0, dirCount: 0, symlinkCount: 0, executableCount: 0, errorCount: 0,
      truncated: false, maxDepth: 0, children: [], extensions: {} };
    const childMap = new Map();
    const childFor = name => {
      if (!childMap.has(name)) childMap.set(name, { name: core.cleanText(name, 200),
        bytes: 0, files: 0, dirs: 0 });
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
        if (++seen > MAX_ENTRIES) { raw.truncated = true; stack.length = 0; break; }
        const childTop = depth === 0 ? entry.name : top;
        const full = dir === '/' ? '/' + entry.name : dir + '/' + entry.name;
        if (entry.isSymbolicLink) { raw.symlinkCount++; continue; }
        if (entry.isDirectory) {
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
          c.bytes += size; c.files++;
        }
      }
    }
    raw.children = [...childMap.values()];
    lastLibrary = core.finalizeLibraryScan(raw);
    logAudit('library', `Scanned game library folder ${v.path}`,
      `${formatCount(lastLibrary.fileCount)} files, ${core.formatBytes(lastLibrary.totalBytes)}` +
      (lastLibrary.truncated ? ', truncated at safety cap' : ''));
    return { ok: true, library: lastLibrary };
  }
  function formatCount(n) { return Number(n || 0).toLocaleString('en-US'); }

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
      restoreError: s.restoreError || null, active: !!session };
  }

  async function planBoost(input) {
    const v = core.validateBoostOptions(input);
    if (!v.ok) return { ok: false, errors: [v.error] };
    if (session) return { ok: false, errors: ['A boost session is already active. End it before planning another.'] };
    if (busy) return { ok: false, errors: ['Another boost operation is in progress.'] };
    const snap = await snapshot({ forcePower: true });
    const processes = await listProcesses();
    const ancestors = await ancestorPids(processes);
    const t = tools();
    const plan = core.buildBoostPlan(v.options,
      { governor: snap.governor, availableGovernors: snap.availableGovernors,
        powerProfile: snap.powerProfile, availableProfiles: snap.availableProfiles,
        tools: { pkexec: t.pkexec, cpupower: t.cpupower, powerprofilesctl: t.powerprofilesctl } },
      processes, { uid, selfPid, ancestorPids: ancestors });
    if (!plan.ok) {
      logAudit('plan-rejected', 'Boost plan was not created', plan.errors.join(' '));
      return { ok: false, errors: plan.errors, warnings: plan.warnings || [] };
    }
    const planId = `plan-${++planSeq}-${now().toString(36)}`;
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
    if (busy) return { ok: false, error: 'Another boost operation is in progress.' };
    busy = true;
    try {
      // Rebuild against fresh state; any drift invalidates the preview.
      const snap = await snapshot({ forcePower: true });
      const processes = await listProcesses();
      const ancestors = await ancestorPids(processes);
      const t = tools();
      const fresh = core.buildBoostPlan(record.options,
        { governor: snap.governor, availableGovernors: snap.availableGovernors,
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
      const before = resourceOf(snap);
      const applied = [], appliedSteps = [], closeResults = [];
      // Reversible steps first; process closing last, so an early failure
      // can roll everything back before anything irreversible happens.
      const ordered = fresh.steps.filter(s => s.type !== 'close-process')
        .concat(fresh.steps.filter(s => s.type === 'close-process'));
      for (const step of ordered) {
        if (step.type === 'close-process') {
          // Final re-verification immediately before signalling.
          const current = (await listProcesses()).find(p => p.pid === step.pid);
          const reason = !current ? 'Process already exited.'
            : current.startTime !== step.startTime ? 'Process identity changed (possible PID reuse).'
            : core.closableReason(current, { uid, selfPid, ancestorPids: ancestors });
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
          const still = processExists(step.pid);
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
        if (r.code !== 0 || r.cancelled || r.timedOut) {
          const message = stepFailure(step, r);
          logAudit('boost-failed', 'Boost step failed; rolling back completed reversible steps', message);
          const rollback = await applyRestoreSteps(
            fresh.restoreSteps.filter(rs => applied.some(a => a.type === rs.type)));
          return { ok: false, error: message +
              (rollback.errors.length ? ' Rollback problems: ' + rollback.errors.join(' ') :
                applied.length ? ' Completed steps were rolled back.' : ''),
            rolledBack: rollback.applied, closeResults };
        }
        if (step.type === 'power-profile') profileCache = { at: 0, value: null };
        applied.push(step); appliedSteps.push(step.display);
        logAudit('boost', step.label, step.display);
      }
      session = { state: 'active', startedAt: new Date(now()).toISOString(),
        startedAtMs: now(), endedAt: null, endedAtMs: null,
        autoRestoreMinutes: fresh.autoRestoreMinutes, plan: fresh,
        appliedSteps, restoredSteps: [], closeResults, before, after: null,
        restoreError: null, timer: null };
      if (fresh.autoRestoreMinutes > 0) {
        session.timer = setTimer(() => {
          logAudit('auto-restore', `Auto-restore timer reached (${fresh.autoRestoreMinutes} minutes); ending session`);
          endSession().catch(() => {});
        }, fresh.autoRestoreMinutes * 60_000);
        if (session.timer && session.timer.unref) session.timer.unref();
      }
      logAudit('session-start', 'Boost session started',
        `Auto-restore: ${fresh.autoRestoreMinutes ? fresh.autoRestoreMinutes + ' minutes' : 'manual only'}. ` +
        'Previous values will be restored when the session ends.');
      return { ok: true, session: sessionStatus() };
    } finally { busy = false; }
  }

  async function applyRestoreSteps(restoreSteps) {
    const applied = [], errors = [];
    for (const step of restoreSteps.slice().reverse()) {
      const timeoutMs = step.type === 'governor' ? 120_000 : 30_000;
      const r = await runStep(step, timeoutMs);
      if (r.code !== 0 || r.cancelled || r.timedOut) {
        errors.push(stepFailure(step, r));
        logAudit('restore-failed', step.label, stepFailure(step, r));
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
      const { applied, errors } = await applyRestoreSteps(session.plan.restoreSteps);
      session.restoredSteps = [...new Set([...session.restoredSteps, ...applied])];
      if (errors.length) {
        session.state = 'restore-failed';
        session.restoreError = errors.join(' ');
        logAudit('session-restore-failed',
          'Session restore did not complete; previous values may not be restored yet', session.restoreError);
        return { ok: false, error: 'Restore did not complete: ' + session.restoreError +
          ' The session stays open so you can retry ending it.', session: sessionStatus() };
      }
      const snap = await snapshot();
      session.after = resourceOf(snap);
      session.state = 'completed';
      session.endedAt = new Date(now()).toISOString();
      session.endedAtMs = now();
      session.restoreError = null;
      lastSession = session; session = null;
      logAudit('session-end', 'Boost session ended and previous values were restored',
        `Duration ${core.formatDuration((lastSession.endedAtMs - lastSession.startedAtMs) / 1000)}. ` +
        'Closed processes were not restarted.');
      return { ok: true, session: sessionStatus() };
    } finally { busy = false; }
  }

  function buildReport(snap) {
    return { app: 'GameBoostForge', owner: 'A.R.J', brand: 'FORGE', version: '1.0.0',
      generatedAt: new Date(now()).toISOString(), hostname: snap.hostname,
      readiness: snap.readiness,
      system: { cpu: snap.cpu, memory: snap.memory, load: snap.load, gpus: snap.gpus,
        governor: snap.governor, powerProfile: snap.powerProfile, tools: snap.tools,
        processCount: snap.processCount, heavyCount: snap.heavyCount },
      library: lastLibrary, session: sessionStatus(), audit: audit.slice(),
      note: 'Generated locally by GameBoostForge. Readiness is a headroom indicator, not a benchmark or frame-rate prediction. No data was sent over the network to create this report.' };
  }

  function killAllChildren() {
    for (const c of children) { try { c.kill('SIGKILL'); } catch {} }
    children.clear();
    if (session && session.timer) { clearTimer(session.timer); session.timer = null; }
  }

  return { snapshot, scanLibrary, planBoost, cancelPlan, cancelOperation,
    startSession, endSession, sessionStatus, buildReport, killAllChildren,
    activeChildCount: () => children.size, auditLog: () => audit.slice(),
    loadAudit, logAudit, tools, listProcesses,
    _state: () => ({ busy, hasSession: !!session, planCount: plans.size }) };
}

module.exports = { createEngine, TOOL_NAMES };
