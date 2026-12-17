// GameBoostForge 1.1.1 MiniMax-fix tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');
const { createEngine } = createRequire(import.meta.url)('../engine.js');

const alive = pid => { try { process.kill(pid, 0); return true; }
  catch (e) { return e && e.code === 'EPERM'; } };
const waitDead = async pid => {
  for (let i = 0; i < 50 && alive(pid); i++) {
    await new Promise(r => setTimeout(r, 60));
  }
  return !alive(pid);
};

test('real spawn: grandchild holding pipes cannot hang or orphan', async () => {
  const engine = createEngine({});
  // Leader exits immediately; grandchild keeps stdout pipe open.
  const started = Date.now();
  const r = await engine._defaultRun('/bin/sh',
    ['-c', 'sleep 30 & echo $!'], { timeoutMs: 5000 });
  assert.ok(Date.now() - started < 4000, 'settled on exit, not pipe close');
  const grandchild = Number(String(r.out).trim());
  assert.ok(grandchild > 1, `grandchild pid reported: ${r.out}`);
  assert.equal(await waitDead(grandchild), true, 'grandchild group killed');
  assert.equal(engine.activeChildCount(), 0);
});

test('real spawn: timeout kills the whole process group', async () => {
  const engine = createEngine({});
  const started = Date.now();
  const r = await engine._defaultRun('/bin/sh',
    ['-c', 'sleep 30 & echo $!; wait'], { timeoutMs: 400 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 6000, 'hard settle bound');
  const grandchild = Number(String(r.out).trim());
  assert.ok(grandchild > 1);
  assert.equal(await waitDead(grandchild), true, 'no orphaned grandchild');
});

test('plan and start refuse while crash recovery is pending', async () => {
  const { engine, state } = makeMock();
  state.journalData = { version: 1, previousGovernor: 'schedutil',
    previousProfile: 'power-saver', appliedTypes: ['governor'] };
  await engine.loadRecovery();
  const plan = await engine.planBoost({ governor: true, powerProfile: true });
  assert.equal(plan.ok, false);
  assert.match(plan.errors.join(' '), /waiting for recovery/);
  assert.equal(state.journalData.previousGovernor, 'schedutil',
    'pending record not overwritten');
});

test('start refuses if a journal appears after planning', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  state.journalData = { version: 1, previousGovernor: 'schedutil',
    previousProfile: null, appliedTypes: ['governor'] };
  const r = await engine.startSession(plan.planId);
  assert.equal(r.ok, false);
  assert.match(r.error, /waiting for recovery/);
  assert.equal(state.journalData.previousGovernor, 'schedutil');
  assert.equal(state.governor, 'powersave', 'nothing changed');
});

test('library root guard resolves .. before the system check', () => {
  assert.equal(core.validateLibraryRoot('/home/mock/../../proc').ok, false);
  assert.equal(core.validateLibraryRoot('/games/../sys/kernel').ok, false);
  assert.deepEqual(core.validateLibraryRoot('/games/./Alpha/../Beta'),
    { ok: true, path: '/games/Beta' });
});

test('governor read-back verifies every CPU policy', async () => {
  const { engine, state } = makeMock();
  state.governorsByCpu = { cpu0: 'powersave', cpu1: 'powersave' };
  state.partialGovernorSet = true; // only cpu0 changes
  const plan = await engine.planBoost({ governor: true });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const r = await engine.startSession(plan.planId);
  assert.equal(r.ok, false);
  assert.match(r.error, /every CPU policy/);
  assert.equal(engine.sessionStatus(), null);
});

test('auto-restore retries with a visible error instead of no-op', async () => {
  const { engine, state, timers } = makeMock();
  const plan = await engine.planBoost({ governor: true, autoRestoreMinutes: 15 });
  assert.equal((await engine.startSession(plan.planId)).ok, true);
  assert.equal(timers.length, 1);
  // Make restore fail once: governor command errors.
  state.failNext = { match: 'frequency-set -g powersave', code: 1, err: 'denied' };
  await timers.splice(0)[0].fn();
  await new Promise(r => setTimeout(r, 30));
  assert.ok(engine.sessionStatus().active, 'session stays open');
  assert.ok(engine.sessionStatus().restoreError, 'error is visible');
  assert.ok(engine.auditLog().some(a => a.type === 'auto-restore-retry'));
  assert.equal(timers.length, 1, 'retry re-armed');
  assert.equal(timers[0].ms, 30_000);
  await timers.splice(0)[0].fn();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(state.governor, 'powersave', 'retry restored');
});

test('libraryfolders.vdf manifests are included and deduped', async () => {
  const { engine, state } = makeMock();
  const root = '/home/mock/.steam/steam/steamapps';
  const other = '/mnt/games/SteamLibrary/steamapps';
  const dir = name => ({ name, isDirectory: true, isFile: false, isSymbolicLink: false });
  const file = name => ({ name, isDirectory: false, isFile: true, isSymbolicLink: false });
  state.library.set(root, [file('appmanifest_570.acf'), file('libraryfolders.vdf')]);
  state.library.set(other, [file('appmanifest_570.acf'), file('appmanifest_730.acf')]);
  state.files.set(root + '/appmanifest_570.acf', { size: 100 });
  state.files.set(other + '/appmanifest_570.acf', { size: 100 });
  state.files.set(other + '/appmanifest_730.acf', { size: 100 });
  state.contents.set(root + '/libraryfolders.vdf',
    '"libraryfolders" { "1" { "path" "/mnt/games/SteamLibrary" } }');
  const manifest = (id, name) =>
    `"AppState" { "appid" "${id}" "name" "${name}" "SizeOnDisk" "10" }`;
  state.contents.set(root + '/appmanifest_570.acf', manifest(570, 'Example Game'));
  state.contents.set(other + '/appmanifest_570.acf', manifest(570, 'Example Game'));
  state.contents.set(other + '/appmanifest_730.acf', manifest(730, 'Second Game'));
  const r = await engine.scanDetectedLibrary({ path: root });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.library.games.map(g => g.appid).sort(), ['570', '730']);
});

test('detected libraries dedupe symlink aliases by real path', async () => {
  const { engine, state } = makeMock({ engine: {
    realpath: async p => p.replace('/home/mock/.steam/steam/steamapps',
      '/home/mock/.local/share/Steam/steamapps'),
  } });
  const dir = name => ({ name, isDirectory: true, isFile: false, isSymbolicLink: false });
  state.library.set('/home/mock/.steam/steam/steamapps', [dir('common')]);
  state.library.set('/home/mock/.local/share/Steam/steamapps', [dir('common')]);
  const found = await engine.detectLibraries();
  const steam = found.filter(d => d.label === 'Steam library');
  assert.equal(steam.length, 1, JSON.stringify(found));
});

test('main process denies permissions and guards IPC', () => {
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /setPermissionRequestHandler/);
  assert.match(main, /setPermissionCheckHandler/);
  assert.match(main, /catch \(e\) \{[\s\S]*ipc-error/);
  assert.match(main, /flushAudit/);
});
