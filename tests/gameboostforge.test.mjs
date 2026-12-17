// GameBoostForge unit + mock-engine tests by A.R.J.
// Mock fixtures only: no real governor, profile, or process is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeMock, seedLibrary, statLine } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');

test('parsers: cpu, memory, load, uptime', () => {
  const cpu = core.parseCpuInfo(
    'processor\t: 0\nmodel name\t: Test CPU\ncpu MHz\t\t: 4200.5\nphysical id\t: 0\ncore id\t: 0\n\n' +
    'processor\t: 1\nmodel name\t: Test CPU\ncpu MHz\t\t: 4200.5\nphysical id\t: 0\ncore id\t: 1\n');
  assert.equal(cpu.logicalCores, 2); assert.equal(cpu.physicalCores, 2);
  assert.equal(cpu.mhz, 4201); assert.equal(cpu.model, 'Test CPU');
  const mem = core.parseMemInfo('MemTotal: 16384000 kB\nMemAvailable: 8192000 kB\nMemFree: 1000000 kB\n');
  assert.equal(mem.usedPercent, 50);
  assert.deepEqual(core.parseLoadAvg('1.5 1.0 0.5 2/300 42'), { one: 1.5, five: 1, fifteen: 0.5 });
  assert.equal(core.parseUptime('90061.5 1'), 90061);
  assert.equal(core.parseCpuInfo('garbage').logicalCores, 0);
  assert.equal(core.parseMemInfo('').totalBytes, 0);
});

test('parsers: proc stat with spaces/parens in comm, status, cpu percent', () => {
  const p = core.parseProcStat(statLine({ pid: 777, comm: 'my (game) app', utime: 300, stime: 100, startTime: 555 }));
  assert.equal(p.pid, 777); assert.equal(p.comm, 'my (game) app');
  assert.equal(p.jiffies, 400); assert.equal(p.startTime, 555);
  assert.equal(core.parseProcStat('not a stat'), null);
  assert.equal(core.parseProcStat('12 (x) S 1'), null);
  const st = core.parseProcStatus('Name:\tx\nUid:\t1000\t1000\t1000\t1000\nVmRSS:\t2048 kB\n');
  assert.equal(st.uid, 1000); assert.equal(st.vmRssBytes, 2048 * 1024);
  assert.equal(core.cpuPercent({ jiffies: 100, startTime: 5 }, { jiffies: 250, startTime: 5 }, 1), 150);
  assert.equal(core.cpuPercent({ jiffies: 100, startTime: 5 }, { jiffies: 250, startTime: 6 }, 1), null);
  assert.equal(core.cpuPercent(null, { jiffies: 1, startTime: 1 }, 1), null);
});

test('parsers: lspci, governors, power profiles', () => {
  const gpus = core.parseLspci(
    '00:02.0 VGA compatible controller [0300]: Integrated Graphics [8086:1234] (rev 02)\n' +
    '01:00.0 3D controller [0302]: GeForce RTX 4070 [10de:2786] (rev a1)\n' +
    '00:1f.3 Audio device [0403]: Audio [8086:9999]\n<script>alert(1)</script>\n');
  assert.equal(gpus.length, 2);
  assert.equal(gpus[1].discreteHint, true);
  assert.equal(gpus[0].name, 'Integrated Graphics');
  assert.deepEqual(core.parseGovernorList('performance powersave BAD;rm -rf'), ['performance', 'powersave']);
  assert.equal(core.cleanGovernor('performance;id'), null);
  assert.equal(core.parsePowerProfileGet('balanced\n'), 'balanced');
  assert.equal(core.parsePowerProfileGet('turbo'), null);
  assert.deepEqual(core.parsePowerProfilesList('* performance:\n  balanced:\n  power-saver:\n'),
    ['performance', 'balanced', 'power-saver']);
});

test('readiness score: explained, bounded, no frame-rate claim', () => {
  const strong = core.readinessScore({
    cpu: { model: 'Strong', logicalCores: 16, mhz: 4500 },
    memory: { totalBytes: 32 * 1073741824, availableBytes: 24 * 1073741824 },
    load: { one: 0.4 }, gpus: [{ name: 'GPU', discreteHint: true }],
    vulkanIcdCount: 1, tools: { glxinfo: true, vulkaninfo: true },
    heavyCount: 0, governor: 'performance', powerProfile: 'performance' });
  assert.ok(strong.score >= 95 && strong.score <= 100, String(strong.score));
  assert.equal(strong.components.reduce((a, c) => a + c.max, 0), 100);
  assert.match(strong.disclaimer, /does not predict frame rates/);
  const weak = core.readinessScore({ cpu: {}, memory: {}, load: { one: 99 },
    gpus: [], heavyCount: 9 });
  assert.ok(weak.score < 30, String(weak.score));
  const empty = core.readinessScore(null);
  assert.ok(empty.score >= 0 && empty.score <= 100);
  for (const c of strong.components) assert.ok(c.detail.length > 3);
});

test('closable rules: blocklist, own-UID, self, ancestor, zombie, unknown', () => {
  const ctx = { uid: 1000, selfPid: 4242, ancestorPids: [4000] };
  const base = { pid: 5001, comm: 'game', uid: 1000, state: 'S', startTime: 10 };
  assert.equal(core.closableReason(base, ctx), null);
  assert.match(core.closableReason({ ...base, comm: 'gnome-shell' }, ctx), /Critical/);
  assert.match(core.closableReason({ ...base, comm: 'systemd-logind' }, ctx), /Critical/);
  assert.match(core.closableReason({ ...base, comm: 'pipewire' }, ctx), /Critical/);
  assert.match(core.closableReason({ ...base, uid: 0 }, ctx), /another user/);
  assert.match(core.closableReason({ ...base, uid: null }, ctx), /could not be verified/);
  assert.match(core.closableReason({ ...base, pid: 4242 }, ctx), /itself/);
  assert.match(core.closableReason({ ...base, pid: 4000 }, ctx), /Ancestor/);
  assert.match(core.closableReason({ ...base, pid: 1 }, ctx), /System process/);
  assert.match(core.closableReason({ ...base, state: 'Z' }, ctx), /zombie/);
  assert.match(core.closableReason({ ...base, state: 'D' }, ctx), /uninterruptible/);
  assert.match(core.closableReason(null, ctx), /Unknown/);
});

test('boost options validation rejects hostile input', () => {
  assert.equal(core.validateBoostOptions({ governor: true }).ok, true);
  assert.equal(core.validateBoostOptions({}).ok, false);
  assert.equal(core.validateBoostOptions({ close: [{ pid: '1;id', startTime: 1 }] }).ok, false);
  assert.equal(core.validateBoostOptions({ close: [{ pid: 1, startTime: 1 }] }).ok, false);
  assert.equal(core.validateBoostOptions({ close: [{ pid: 5001, startTime: 'x' }] }).ok, false);
  assert.equal(core.validateBoostOptions({ governor: true, autoRestoreMinutes: 7 }).ok, false);
  assert.equal(core.validateBoostOptions('governor').ok, false);
  const many = core.validateBoostOptions({ close:
    Array.from({ length: 65 }, (_, i) => ({ pid: 6000 + i, startTime: 1 })) });
  assert.equal(many.ok, false);
});

test('boost plan: exact preview, restore steps, fail-closed paths', () => {
  const state = { governor: 'powersave', availableGovernors: ['performance', 'powersave'],
    powerProfile: 'balanced', availableProfiles: ['performance', 'balanced'],
    tools: { pkexec: '/usr/bin/pkexec', cpupower: '/usr/bin/cpupower',
      powerprofilesctl: '/usr/bin/powerprofilesctl' } };
  const procs = [{ pid: 5001, comm: 'heavy-game', uid: 1000, state: 'S', startTime: 6001, rssBytes: 10 }];
  const ctx = { uid: 1000, selfPid: 4242, ancestorPids: [4000] };
  const plan = core.buildBoostPlan(
    { governor: true, powerProfile: true, close: [{ pid: 5001, startTime: 6001 }], autoRestoreMinutes: 30 },
    state, procs, ctx);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.steps.map(s => s.display), [
    '/usr/bin/pkexec /usr/bin/cpupower frequency-set -g performance',
    '/usr/bin/powerprofilesctl set performance',
    'SIGTERM → PID 5001 (heavy-game)']);
  assert.deepEqual(plan.restoreSteps.map(s => s.display), [
    '/usr/bin/pkexec /usr/bin/cpupower frequency-set -g powersave',
    '/usr/bin/powerprofilesctl set balanced']);
  assert.equal(plan.steps[2].reversible, false);

  const noTools = core.buildBoostPlan({ governor: true },
    { ...state, tools: {} }, procs, ctx);
  assert.equal(noTools.ok, false); assert.match(noTools.errors.join(' '), /pkexec is not installed/);
  const unknownPrev = core.buildBoostPlan({ governor: true },
    { ...state, governor: null }, procs, ctx);
  assert.equal(unknownPrev.ok, false); assert.match(unknownPrev.errors.join(' '), /could not be restored/);
  const noPerf = core.buildBoostPlan({ powerProfile: true },
    { ...state, availableProfiles: ['balanced'] }, procs, ctx);
  assert.equal(noPerf.ok, false);
  const already = core.buildBoostPlan({ governor: true, powerProfile: true },
    { ...state, governor: 'performance', powerProfile: 'performance' }, procs, ctx);
  assert.equal(already.ok, false); assert.match(already.errors.join(' '), /already/);
  const pidReuse = core.buildBoostPlan({ close: [{ pid: 5001, startTime: 9999 }] },
    state, procs, ctx);
  assert.equal(pidReuse.ok, false); assert.match(pidReuse.errors.join(' '), /PID reuse/);
  const critical = core.buildBoostPlan({ close: [{ pid: 5003, startTime: 1 }] }, state,
    [{ pid: 5003, comm: 'gnome-shell', uid: 1000, state: 'S', startTime: 1 }], ctx);
  assert.equal(critical.ok, false); assert.match(critical.errors.join(' '), /Critical/);
});

test('library root validation', () => {
  assert.equal(core.validateLibraryRoot('/home/user/Games').ok, true);
  assert.equal(core.validateLibraryRoot('relative/path').ok, false);
  assert.equal(core.validateLibraryRoot('/proc/1').ok, false);
  assert.equal(core.validateLibraryRoot('/sys/class').ok, false);
  assert.equal(core.validateLibraryRoot('/dev/null').ok, false);
  assert.equal(core.validateLibraryRoot('/games\0evil').ok, false);
  assert.equal(core.extensionOf('game.PAK'), 'pak');
  assert.equal(core.extensionOf('noext'), '(none)');
});

test('mock engine: snapshot readiness, processes, protection flags', async () => {
  const { engine, advance, state } = makeMock();
  const snap1 = await engine.snapshot();
  assert.equal(snap1.cpu.logicalCores, 8);
  assert.equal(snap1.gpus.length, 2);
  assert.equal(snap1.governor, 'powersave');
  assert.equal(snap1.powerProfile, 'balanced');
  assert.ok(snap1.readiness.score > 40 && snap1.readiness.score <= 100);
  // Advance time and burn mock CPU so percent becomes measurable.
  state.processes.get(5001).utime += 200; // 2s of CPU over 2s elapsed = 100%
  advance(2000);
  const snap2 = await engine.snapshot();
  const heavy = snap2.processes.find(p => p.pid === 5001);
  assert.equal(heavy.cpuPercent, 100);
  assert.equal(heavy.heavy, true);
  assert.equal(heavy.closable, true);
  const shell = snap2.allProcesses.find(p => p.pid === 5003);
  assert.equal(shell.closable, false); assert.match(shell.protectedReason, /Critical/);
  const other = snap2.allProcesses.find(p => p.pid === 5004);
  assert.equal(other.closable, false); assert.match(other.protectedReason, /another user/);
  const self = snap2.allProcesses.find(p => p.pid === 4242);
  assert.equal(self.closable, false);
  const ancestor = snap2.allProcesses.find(p => p.pid === 4000);
  assert.equal(ancestor.closable, false); assert.match(ancestor.protectedReason, /Ancestor/);
  // Read-only snapshot issued no mutating command and no signals.
  assert.equal(state.signals.length, 0);
  assert.ok(state.commands.every(c => !c.display.includes(' set ') &&
    !c.display.includes('frequency-set')));
});

test('mock engine: full boost session applies and restores exactly', async () => {
  const { engine, state, advance } = makeMock();
  await engine.snapshot(); advance(1000);
  const plan = await engine.planBoost({ governor: true, powerProfile: true,
    close: [{ pid: 5002, startTime: 6002 }], autoRestoreMinutes: 0 });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(state.governor, 'powersave', 'preview must not change anything');
  assert.equal(state.signals.length, 0);
  const started = await engine.startSession(plan.planId);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(state.governor, 'performance');
  assert.equal(state.profile, 'performance');
  assert.deepEqual(state.signals, [{ pid: 5002, signal: 'SIGTERM' }]);
  assert.equal(started.session.active, true);
  assert.ok(started.session.before.readinessScore != null);
  advance(65_000);
  const status = engine.sessionStatus();
  assert.equal(status.elapsedSec, 65);
  const ended = await engine.endSession();
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(state.governor, 'powersave', 'previous governor restored');
  assert.equal(state.profile, 'balanced', 'previous profile restored');
  assert.equal(ended.session.state, 'completed');
  assert.ok(ended.session.after);
  assert.ok(ended.session.diff);
  const audit = engine.auditLog();
  assert.ok(audit.some(a => a.type === 'session-start'));
  assert.ok(audit.some(a => a.type === 'session-end'));
  assert.ok(audit.some(a => a.type === 'restore'));
});

test('mock engine: cancel plan changes nothing; stale plan refused', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true });
  assert.equal(plan.ok, true);
  assert.deepEqual(engine.cancelPlan(plan.planId), { ok: true });
  const started = await engine.startSession(plan.planId);
  assert.equal(started.ok, false);
  assert.equal(state.governor, 'powersave');

  const plan2 = await engine.planBoost({ governor: true, powerProfile: true });
  state.profile = 'power-saver'; // drift after preview
  const started2 = await engine.startSession(plan2.planId);
  assert.equal(started2.ok, false);
  assert.equal(started2.stale, true);
  assert.equal(state.governor, 'powersave', 'stale plan must change nothing');
  assert.equal(state.profile, 'power-saver');
});

test('mock engine: step failure rolls back reversible steps, closes nothing', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true, powerProfile: true,
    close: [{ pid: 5002, startTime: 6002 }] });
  assert.equal(plan.ok, true);
  state.failNext = { match: 'powerprofilesctl set performance', code: 1, err: 'mock dbus error' };
  const started = await engine.startSession(plan.planId);
  assert.equal(started.ok, false);
  assert.match(started.error, /rolled back/);
  assert.equal(state.governor, 'powersave', 'governor rolled back');
  assert.equal(state.profile, 'balanced');
  assert.equal(state.signals.length, 0, 'close step must not run after reversible failure');
  assert.equal(engine.sessionStatus(), null);
});

test('mock engine: restore failure keeps session open for retry', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ powerProfile: true });
  assert.equal((await engine.startSession(plan.planId)).ok, true);
  assert.equal(state.profile, 'performance');
  state.failNext = { match: 'powerprofilesctl set balanced', code: 1, err: 'mock failure' };
  const ended = await engine.endSession();
  assert.equal(ended.ok, false);
  assert.equal(ended.session.state, 'restore-failed');
  assert.equal(state.profile, 'performance', 'honest: not restored yet');
  const retry = await engine.endSession();
  assert.equal(retry.ok, true);
  assert.equal(state.profile, 'balanced');
});

test('mock engine: auto-restore timer ends the session', async () => {
  const { engine, state, timers, fireTimers, advance } = makeMock();
  const plan = await engine.planBoost({ powerProfile: true, autoRestoreMinutes: 15 });
  assert.equal((await engine.startSession(plan.planId)).ok, true);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 15 * 60_000);
  advance(15 * 60_000);
  await fireTimers();
  // endSession is async inside the timer callback; let it settle.
  for (let i = 0; i < 200 && engine.sessionStatus().state !== 'completed'; i++) {
    await new Promise(r => setImmediate(r));
  }
  assert.equal(state.profile, 'balanced');
  assert.equal(engine.sessionStatus().state, 'completed');
});

test('mock engine: cancel in-flight command', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true });
  state.hangNext = 'frequency-set -g performance';
  const starting = engine.startSession(plan.planId);
  let cancel = { ok: false };
  for (let i = 0; i < 200 && !cancel.ok; i++) {
    await new Promise(r => setImmediate(r));
    cancel = engine.cancelOperation();
  }
  assert.equal(cancel.ok, true);
  const started = await starting;
  assert.equal(started.ok, false);
  assert.match(started.error, /cancelled/);
  assert.equal(state.governor, 'powersave');
});

test('mock engine: library scan counts, sizes, symlinks, read-only', async () => {
  const { engine, state } = makeMock();
  seedLibrary(state);
  const r = await engine.scanLibrary('/games');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.library.fileCount, 6);
  assert.equal(r.library.dirCount, 3);
  assert.equal(r.library.symlinkCount, 1);
  assert.equal(r.library.executableCount, 2);
  assert.equal(r.library.totalBytes, 100 + 5_000_000 + 2_000_000_000 + 4096 + 2048 + 500_000_000);
  assert.equal(r.library.children[0].name, 'AlphaGame');
  assert.equal(r.library.extensions[0].ext, 'pak');
  assert.equal((await engine.scanLibrary('/proc')).ok, false);
  assert.equal((await engine.scanLibrary('/does-not-exist')).ok, false);
  assert.equal(state.signals.length, 0);
});

test('report text: honest wording, audit included', async () => {
  const { engine, state } = makeMock();
  seedLibrary(state);
  await engine.scanLibrary('/games');
  const report = engine.buildReport(await engine.snapshot());
  const text = core.buildReportText(report);
  assert.match(text, /GameBoostForge report/);
  assert.match(text, /Owner: A\.R\.J/);
  assert.match(text, /does not predict frame rates/);
  assert.match(text, /Audit log:/);
  assert.doesNotMatch(text, /FPS|fps boost|% faster/);
  assert.equal(report.owner, 'A.R.J');
  assert.equal(report.brand, 'FORGE');
});

test('settings validation', () => {
  assert.deepEqual(core.validateSettings(null),
    { intervalMs: 3000, reducedMotion: false, heavyOnly: true });
  assert.deepEqual(core.validateSettings({ intervalMs: 999, reducedMotion: 'yes', heavyOnly: false }),
    { intervalMs: 3000, reducedMotion: false, heavyOnly: false });
  assert.equal(core.validatePlanId({ planId: 'plan-1-abc' }), 'plan-1-abc');
  assert.equal(core.validatePlanId({ planId: '../../etc' }), null);
});
