// GameBoostForge heavy mock simulation by A.R.J.
// Three full rounds of readiness / boost plan / restore / cancel /
// blocklist / hostile-input scenarios against in-memory fixtures.
// No real governor, power profile, or process is ever touched: every
// command and signal lands in the mock recorder and is asserted.
import { createRequire } from 'node:module';
import { makeMock, seedLibrary } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');

let checks = 0, failures = 0;
function check(name, cond, detail = '') {
  checks++;
  if (!cond) { failures++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
  return cond;
}
const settle = async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };

async function round(n) {
  const tag = `round ${n}`;
  // --- Readiness under varied mock hardware/load ---
  for (const [label, mutate, expect] of [
    ['strong desktop', s => {}, sc => sc > 55],
    ['no governor/profile tools', s => { s.governor = null; s.tools.powerprofilesctl = null; s.tools.cpupower = null; s.tools.pkexec = null; },
      sc => sc >= 0],
    ['already performance', s => { s.governor = 'performance'; s.profile = 'performance'; },
      sc => sc > 55],
  ]) {
    const { engine, state, advance } = makeMock();
    mutate(state);
    await engine.snapshot();
    state.processes.get(5001).utime += 150;
    advance(3000);
    const snap = await engine.snapshot();
    check(`${tag} readiness ${label}: score bounded + explained`,
      snap.readiness.score >= 0 && snap.readiness.score <= 100 &&
      snap.readiness.components.length === 5 && expect(snap.readiness.score),
      `score ${snap.readiness.score}`);
    check(`${tag} readiness ${label}: snapshot is read-only`,
      state.signals.length === 0 &&
      state.commands.every(c => !c.display.includes('frequency-set') && !/ set /.test(c.display)));
    check(`${tag} readiness ${label}: heavy + protection flags`,
      snap.processes.find(p => p.pid === 5001).closable === true &&
      snap.allProcesses.find(p => p.pid === 5003).closable === false &&
      snap.allProcesses.find(p => p.pid === 5004).closable === false &&
      snap.allProcesses.find(p => p.pid === 4242).closable === false &&
      snap.allProcesses.find(p => p.pid === 4000).closable === false &&
      snap.allProcesses.find(p => p.pid === 5005).closable === false);
  }

  // --- Full session: plan preview is inert, start applies, end restores ---
  {
    const { engine, state, advance } = makeMock();
    seedLibrary(state);
    const lib = await engine.scanLibrary('/games');
    check(`${tag} library scan`, lib.ok && lib.library.fileCount === 6 &&
      lib.library.symlinkCount === 1 && lib.library.children[0].name === 'AlphaGame');
    await engine.snapshot(); advance(1000);
    const plan = await engine.planBoost({ governor: true, powerProfile: true,
      close: [{ pid: 5002, startTime: 6002 }, { pid: 5006, startTime: 6006 }],
      autoRestoreMinutes: 30 });
    check(`${tag} plan preview exact`, plan.ok &&
      plan.steps.length === 4 && plan.restoreSteps.length === 2 &&
      plan.steps[0].display === '/usr/bin/pkexec /usr/bin/cpupower frequency-set -g performance');
    check(`${tag} preview changed nothing`,
      state.governor === 'powersave' && state.profile === 'balanced' && state.signals.length === 0);
    const started = await engine.startSession(plan.planId);
    check(`${tag} session start applies all steps`, started.ok &&
      state.governor === 'performance' && state.profile === 'performance' &&
      state.signals.length === 2 && state.signals.every(s => s.signal === 'SIGTERM'));
    advance(120_000);
    check(`${tag} session timer`, engine.sessionStatus().elapsedSec === 120);
    const secondPlan = await engine.planBoost({ governor: true });
    check(`${tag} second plan refused while active`, secondPlan.ok === false);
    const ended = await engine.endSession();
    check(`${tag} session end restores previous values`, ended.ok &&
      state.governor === 'powersave' && state.profile === 'balanced' &&
      ended.session.state === 'completed' && !!ended.session.after && !!ended.session.diff);
    check(`${tag} audit covers lifecycle`,
      ['plan', 'boost', 'close', 'session-start', 'restore', 'session-end']
        .every(t => engine.auditLog().some(a => a.type === t)));
    const report = engine.buildReport(await engine.snapshot());
    const text = core.buildReportText(report);
    check(`${tag} report honest + complete`,
      /does not predict frame rates/.test(text) && !/% faster/.test(text) &&
      text.includes('AlphaGame') === false && text.includes('/games'));
  }

  // --- Cancel paths: plan cancel, stale plan, in-flight cancel ---
  {
    const { engine, state } = makeMock();
    const plan = await engine.planBoost({ governor: true, powerProfile: true });
    check(`${tag} cancel plan`, engine.cancelPlan(plan.planId).ok &&
      state.governor === 'powersave' && state.profile === 'balanced');
    check(`${tag} cancelled plan cannot start`, (await engine.startSession(plan.planId)).ok === false);

    const plan2 = await engine.planBoost({ close: [{ pid: 5002, startTime: 6002 }] });
    state.processes.get(5002).gone = true; // exited after preview
    const stale = await engine.startSession(plan2.planId);
    check(`${tag} stale close plan refused`, stale.ok === false && state.signals.length === 0);

    const plan3 = await engine.planBoost({ governor: true });
    state.hangNext = 'frequency-set';
    const starting = engine.startSession(plan3.planId);
    await settle();
    check(`${tag} in-flight cancel accepted`, engine.cancelOperation().ok === true);
    const cancelled = await starting;
    check(`${tag} in-flight cancel rolls back`, cancelled.ok === false &&
      /cancelled/.test(cancelled.error) && state.governor === 'powersave');
    check(`${tag} cancel with nothing running`, engine.cancelOperation().ok === false);
  }

  // --- Failure paths: rollback, restore-failed retry, SIGTERM ignored ---
  {
    const { engine, state } = makeMock();
    const plan = await engine.planBoost({ governor: true, powerProfile: true,
      close: [{ pid: 5002, startTime: 6002 }] });
    state.failNext = { match: 'pkexec', code: 126, err: 'mock: approval dismissed' };
    const started = await engine.startSession(plan.planId);
    check(`${tag} approval dismissed: nothing applied, nothing closed`,
      started.ok === false && state.governor === 'powersave' &&
      state.profile === 'balanced' && state.signals.length === 0);
  }
  {
    const { engine, state } = makeMock();
    state.processes.get(5002).ignoresTerm = true;
    const plan = await engine.planBoost({ close: [{ pid: 5002, startTime: 6002 }] });
    const started = await engine.startSession(plan.planId);
    check(`${tag} SIGTERM ignored is reported, never force-killed`, started.ok &&
      started.session.closeResults[0].result === 'signalled-still-running' &&
      state.signals.length === 1);
    check(`${tag} close-only session ends cleanly`, (await engine.endSession()).ok === true);
  }
  {
    const { engine, state } = makeMock();
    const plan = await engine.planBoost({ governor: true, powerProfile: true });
    await engine.startSession(plan.planId);
    state.failNext = { match: 'set balanced', code: 1, err: 'mock restore failure' };
    const ended = await engine.endSession();
    check(`${tag} restore failure stays open + honest`, ended.ok === false &&
      ended.session.state === 'restore-failed' && state.profile === 'performance');
    const retry = await engine.endSession();
    check(`${tag} restore retry completes`, retry.ok &&
      state.governor === 'powersave' && state.profile === 'balanced');
  }

  // --- Blocklist + hostile inputs (plan level and option level) ---
  {
    const { engine, state } = makeMock();
    const hostilePlans = [
      ['critical desktop process', { close: [{ pid: 5003, startTime: 6003 }] }],
      ['other user process', { close: [{ pid: 5004, startTime: 6004 }] }],
      ['self', { close: [{ pid: 4242, startTime: 5242 }] }],
      ['ancestor', { close: [{ pid: 4000, startTime: 5000 }] }],
      ['zombie', { close: [{ pid: 5005, startTime: 6005 }] }],
      ['kernel thread', { close: [{ pid: 2, startTime: 1002 }] }],
      ['pid reuse', { close: [{ pid: 5001, startTime: 999999 }] }],
      ['nonexistent pid', { close: [{ pid: 987654, startTime: 1 }] }],
    ];
    for (const [label, options] of hostilePlans) {
      const plan = await engine.planBoost(options);
      check(`${tag} blocklist refuses ${label}`, plan.ok === false && plan.errors.length > 0);
    }
    const hostileOptions = [
      null, 'governor', [], { governor: 'yes' },
      { close: [{ pid: '5001; rm -rf /', startTime: 1 }] },
      { close: [{ pid: 5001, startTime: null }] },
      { close: '5001' }, { governor: true, autoRestoreMinutes: -5 },
      { governor: true, autoRestoreMinutes: 99999 },
    ];
    for (const options of hostileOptions) {
      const plan = await engine.planBoost(options);
      check(`${tag} hostile options refused ${JSON.stringify(options)}`, plan.ok === false);
    }
    check(`${tag} hostile attempts changed nothing`,
      state.governor === 'powersave' && state.profile === 'balanced' && state.signals.length === 0 &&
      state.commands.every(c => !c.display.includes('frequency-set') && !/ set /.test(c.display)));
    check(`${tag} hostile library roots refused`,
      (await engine.scanLibrary('/proc/1')).ok === false &&
      (await engine.scanLibrary('../../etc')).ok === false &&
      (await engine.scanLibrary('/games\0;id')).ok === false);
  }

  // --- Fail-closed availability ---
  for (const [label, mutate, options] of [
    ['no pkexec', s => { s.tools.pkexec = null; }, { governor: true }],
    ['no cpupower', s => { s.tools.cpupower = null; }, { governor: true }],
    ['governor unreadable', s => { s.governor = null; }, { governor: true }],
    ['performance governor unavailable', s => { s.availableGovernors = 'powersave schedutil'; }, { governor: true }],
    ['no powerprofilesctl', s => { s.tools.powerprofilesctl = null; }, { powerProfile: true }],
    ['profile unreadable', s => { s.profile = 'turbo-unknown'; }, { powerProfile: true }],
    ['performance profile unavailable', s => { s.profiles = ['balanced', 'power-saver']; }, { powerProfile: true }],
  ]) {
    const { engine, state } = makeMock();
    mutate(state);
    const plan = await engine.planBoost(options);
    check(`${tag} fail-closed: ${label}`, plan.ok === false && state.signals.length === 0);
  }

  // --- Auto-restore timer ---
  {
    const { engine, state, fireTimers, advance } = makeMock();
    const plan = await engine.planBoost({ powerProfile: true, autoRestoreMinutes: 15 });
    await engine.startSession(plan.planId);
    advance(15 * 60_000);
    await fireTimers(); await settle();
    check(`${tag} auto-restore ends session`, state.profile === 'balanced' &&
      engine.sessionStatus().state === 'completed');
  }

  // --- Library edge cases: deep tree cap + unreadable entries ---
  {
    const { engine, state } = makeMock();
    const dir = name => ({ name, isDirectory: true, isFile: false, isSymbolicLink: false });
    const file = name => ({ name, isDirectory: false, isFile: true, isSymbolicLink: false });
    let path = '/deep';
    state.library.set(path, [dir('d1'), file('top.bin')]);
    state.files.set('/deep/top.bin', { size: 10 });
    for (let i = 1; i <= 12; i++) {
      const next = `${path}/d${i}`;
      state.library.set(next, i < 12 ? [dir(`d${i + 1}`), file('f.bin')] : [file('f.bin')]);
      state.files.set(`${next}/f.bin`, { size: 10 });
      path = next;
    }
    const r = await engine.scanLibrary('/deep');
    check(`${tag} library depth cap truncates honestly`,
      r.ok && r.library.truncated === true && r.library.maxDepth <= 8);
  }
}

for (let n = 1; n <= 3; n++) await round(n);
console.log(failures
  ? `\nSimulation: ${failures}/${checks} FAILURES`
  : `\nSimulation: all ${checks} checks passed (3 rounds, mock fixtures only)`);
process.exit(failures ? 1 : 0);
