// GameBoostForge Qwen recheck7 regression tests by A.R.J: corrupt/invalid
// journal fail-closed, drawer scroll, CI structure, docs backoff, minors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('corrupt journal: restore refuses, record kept, dismiss clears', async () => {
  const { engine, state } = makeMock();
  state.journalData = { version: 2, previousGovernor: 'powersave' };
  const status = await engine.loadRecovery();
  assert.equal(status.corrupt, true);
  const r = await engine.recoverRestore();
  assert.equal(r.ok, false);
  assert.match(r.error, /corrupt/);
  assert.deepEqual(state.journalData, { version: 2, previousGovernor: 'powersave' },
    'corrupt record must not be cleared by a false-success restore');
  assert.equal(state.commands.filter(c => c.cmd.endsWith('pkexec')).length, 0);
  assert.equal((await engine.dismissRecovery()).ok, true);
  assert.equal(state.journalData, null);
});

test('invalid-but-parseable journal blocks plan and start, never overwritten', async () => {
  const { engine, state } = makeMock();
  // Plan first with no journal, then an invalid record appears.
  const plan = await engine.planBoost({ governor: true, powerProfile: false, close: [], autoRestoreMinutes: 0 });
  assert.equal(plan.ok, true);
  state.journalData = { version: 1, previousGovernor: 'not a governor!!', previousProfile: null };
  const started = await engine.startSession(plan.planId);
  assert.equal(started.ok, false);
  assert.match(started.error, /recovery/);
  assert.equal(state.journalData.previousGovernor, 'not a governor!!', 'invalid record untouched');
  assert.equal(engine.recoveryStatus().corrupt, true);
  // Planning is blocked too, even though loadRecovery was never called.
  const plan2 = await engine.planBoost({ governor: true, powerProfile: false, close: [], autoRestoreMinutes: 0 });
  assert.equal(plan2.ok, false);
});

test('journal read failure (corrupt JSON) blocks plan without loadRecovery', async () => {
  const { engine } = makeMock({ engine: { journal: {
    read: async () => { throw new SyntaxError('Unexpected token'); },
    write: async () => {}, clear: async () => {},
  } } });
  const plan = await engine.planBoost({ governor: true, powerProfile: false, close: [], autoRestoreMinutes: 0 });
  assert.equal(plan.ok, false);
  assert.equal(engine.recoveryStatus().corrupt, true);
  assert.equal((await engine.recoverRestore()).ok, false);
});

test('incomplete recovery record is kept, not cleared as success', async () => {
  const { engine, state } = makeMock();
  state.journalData = { version: 1, previousGovernor: null, previousProfile: 'balanced',
    appliedTypes: ['governor'] };
  await engine.loadRecovery();
  const r = await engine.recoverRestore();
  assert.equal(r.ok, false);
  assert.ok(state.journalData, 'record kept');
});

test('drawer scrolls vertically; recovery Restore hidden when corrupt', () => {
  assert.match(read('style.css'), /\.drawer-scroll\{[^}]*overflow-y:auto/);
  assert.match(read('tools/ui-smoke.js'), /drawer scrolls vertically/);
  const app = read('app.js');
  assert.match(app, /recoveryRestoreBtn'\)\.hidden = recoveryCorrupt/);
  assert.match(app, /sawScanning/);
  assert.match(app, /r\.cancelled/);
});

test('CI workflow is validly indented and checks syntax/icons', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /^jobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:/m);
  assert.match(ci, /node --check/);
  assert.match(ci, /icon-512\.png/);
  assert.match(ci, /npm ci --ignore-scripts/);
  for (const line of ci.split('\n')) assert.ok(!line.includes('\t'), 'no tabs in YAML');
});

test('guide docs match exponential auto-restore backoff', () => {
  for (const f of ['GUIDE.md', 'guide.js']) {
    assert.match(read(f), /exponential backoff \(30 seconds, doubling up to 10 minutes\)/, f);
    assert.doesNotMatch(read(f), /retries every 30 seconds/, f);
  }
});

test('close list protects kernel threads, X, dead, and root runs', () => {
  const base = { pid: 6000, comm: 'some-app', state: 'S', ppid: 1, uid: 1000, startTime: 5 };
  const ctx = { uid: 1000, selfPid: 4242, ancestorPids: [4000] };
  assert.match(core.closableReason({ ...base, ppid: 2 }, ctx), /Kernel thread/);
  assert.match(core.closableReason({ ...base, comm: 'X' }, ctx), /Critical/);
  assert.match(core.closableReason({ ...base, state: 'X' }, ctx), /Already finished/);
  assert.match(core.closableReason({ ...base, uid: 0 }, { ...ctx, uid: 0 }), /root/);
  assert.equal(core.closableReason(base, ctx), null);
});

test('cancelled governor step does not re-prompt pkexec on rollback', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true, powerProfile: false, close: [], autoRestoreMinutes: 0 });
  assert.equal(plan.ok, true);
  state.failNext = { match: 'frequency-set -g performance', cancelled: true, code: -1 };
  const r = await engine.startSession(plan.planId);
  assert.equal(r.ok, false);
  const pkexec = state.commands.filter(c => c.cmd.endsWith('pkexec'));
  assert.equal(pkexec.length, 1, 'only the cancelled apply prompt, no rollback prompt');
  assert.equal(state.governor, 'powersave');
  assert.equal(state.journalData, null, 'journal cleared after clean no-change rollback');
});

test('journal clear fsyncs directory; stub exposes scan API', () => {
  assert.match(read('main.js'), /clear: async \(\) => \{[\s\S]*?dh\.sync\(\)/);
  const stub = read('tools/ui-stub-preload.js');
  assert.match(stub, /libraryCancelScan/);
  assert.match(stub, /libraryScanStatus/);
});
