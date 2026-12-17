// GameBoostForge v1.1.0 improvement tests by A.R.J. Mock-only: no real
// governor, profile, process, or filesystem outside fixtures is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');

test('steam manifest parsing is bounded and honest', () => {
  const g = core.parseSteamManifest(
    '"AppState"\n{\n"appid"\t\t"570"\n"name"\t\t"Example Game"\n' +
    '"installdir"\t\t"ExampleGame"\n"SizeOnDisk"\t\t"123456789"\n"StateFlags"\t\t"4"\n}');
  assert.equal(g.name, 'Example Game');
  assert.equal(g.sizeOnDisk, 123456789);
  assert.equal(core.parseSteamManifest('garbage'), null);
  assert.equal(core.parseSteamManifest('"appid" "x" "name" "Y"'), null);
});

test('readiness advice covers swap, battery, heat, disk, heavy, power', () => {
  const advice = core.readinessAdvice({
    memory: { swapTotalBytes: 4e9, swapFreeBytes: 1e9 },
    battery: { present: true, acOnline: false, capacity: 40, status: 'Discharging' },
    thermalC: 91, diskFreeBytes: 5e9, heavyCount: 4, governor: 'powersave',
    powerProfile: 'balanced' });
  const titles = advice.map(a => a.title);
  for (const t of ['Swap is in use', 'Running on battery', 'System is hot',
    'Little free disk space', 'Heavy programs are running',
    'Power settings are not at performance']) assert.ok(titles.includes(t), t);
  const calm = core.readinessAdvice({ memory: {}, thermalC: 55, governor: 'performance' });
  assert.ok(calm.some(a => a.level === 'ok'));
});

test('session journal validation whitelists previous values', () => {
  assert.deepEqual(
    core.validateSessionJournal({ version: 1, startedAt: 'x',
      previousGovernor: 'schedutil', previousProfile: 'balanced',
      appliedTypes: ['governor', 'rm -rf'] }).appliedTypes, ['governor']);
  assert.equal(core.validateSessionJournal({ version: 1, previousGovernor: 'x;id' }), null);
  assert.equal(core.validateSessionJournal({ version: 2, previousGovernor: 'powersave' }), null);
  assert.equal(core.validateSessionJournal(null), null);
});

test('likely-game heuristic labels library-launched processes', () => {
  assert.equal(core.likelyGameFromCmdline(
    '/home/u/.steam/steam/steamapps/common/Example/game.x86_64'), true);
  assert.equal(core.likelyGameFromCmdline('/usr/bin/firefox'), false);
});

test('mixed per-CPU governors refuse the governor step', () => {
  const plan = core.buildBoostPlan(
    { governor: true, powerProfile: false, close: [], autoRestoreMinutes: 0 },
    { governor: 'powersave', mixedGovernors: ['powersave', 'schedutil'],
      availableGovernors: ['performance', 'powersave', 'schedutil'],
      tools: { pkexec: '/usr/bin/pkexec', cpupower: '/usr/bin/cpupower' } },
    [], { uid: 1000, selfPid: 4242, ancestorPids: [] });
  assert.equal(plan.ok, false);
  assert.match(plan.errors.join(' '), /different governors/);
});

test('journal is written before changes and cleared after clean restore', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true, powerProfile: true });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal((await engine.startSession(plan.planId)).ok, true);
  assert.ok(state.journalData, 'journal exists during session');
  assert.equal(state.journalData.previousGovernor, 'powersave');
  assert.equal(state.journalData.previousProfile, 'balanced');
  assert.deepEqual(state.journalData.appliedTypes.sort(), ['governor', 'power-profile']);
  assert.equal((await engine.endSession()).ok, true);
  assert.equal(state.journalData, null, 'journal cleared after restore');
  assert.equal(state.governor, 'powersave');
  assert.equal(state.profile, 'balanced');
});

test('interrupted session recovery restores previous values', async () => {
  const { engine, state } = makeMock();
  state.governor = 'performance'; state.profile = 'performance';
  state.journalData = { version: 1, startedAt: '2026-12-17T00:00:00.000Z',
    previousGovernor: 'schedutil', previousProfile: 'power-saver',
    appliedTypes: ['governor', 'power-profile'] };
  const found = await engine.loadRecovery();
  assert.ok(found);
  const snap = await engine.snapshot();
  assert.ok(snap.recovery, 'snapshot exposes recovery');
  const r = await engine.recoverRestore();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(state.governor, 'schedutil');
  assert.equal(state.profile, 'power-saver');
  assert.equal(state.journalData, null);
});

test('recovery dismiss keeps current values and clears journal', async () => {
  const { engine, state } = makeMock();
  state.journalData = { version: 1, previousGovernor: 'powersave',
    previousProfile: null, appliedTypes: ['governor'] };
  await engine.loadRecovery();
  assert.equal((await engine.dismissRecovery()).ok, true);
  assert.equal(state.journalData, null);
  assert.equal(state.governor, 'powersave');
});

test('read-back mismatch is treated as failure and rolled back', async () => {
  const { engine, state } = makeMock();
  state.ignoreGovernorSet = true; // command "succeeds" but value does not change
  const plan = await engine.planBoost({ governor: true, powerProfile: true });
  const r = await engine.startSession(plan.planId);
  assert.equal(r.ok, false);
  assert.match(r.error, /reading every CPU policy back/);
  assert.equal(state.profile, 'balanced', 'profile step rolled back / never left changed');
  assert.equal(engine.sessionStatus(), null);
});

test('library detection + manifest game list', async () => {
  const { engine, state } = makeMock();
  const root = '/home/mock/.steam/steam/steamapps';
  const dir = name => ({ name, isDirectory: true, isFile: false, isSymbolicLink: false });
  const file = name => ({ name, isDirectory: false, isFile: true, isSymbolicLink: false });
  state.library.set(root, [file('appmanifest_570.acf'), dir('common')]);
  state.library.set(root + '/common', [dir('ExampleGame')]);
  state.library.set(root + '/common/ExampleGame', [file('game.bin')]);
  state.files.set(root + '/appmanifest_570.acf', { size: 200 });
  state.files.set(root + '/common/ExampleGame/game.bin', { size: 1000, mode: 0o100755 });
  state.contents.set(root + '/appmanifest_570.acf',
    '"AppState" { "appid" "570" "name" "Example Game" "installdir" "ExampleGame" "SizeOnDisk" "9999" }');
  const detected = await engine.detectLibraries();
  assert.ok(detected.some(d => d.path === root), JSON.stringify(detected));
  const refused = await engine.scanDetectedLibrary({ path: '/etc' });
  assert.equal(refused.ok, false);
  const r = await engine.scanDetectedLibrary({ path: root });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.library.games.length, 1);
  assert.equal(r.library.games[0].name, 'Example Game');
  assert.equal(r.library.games[0].sizeOnDisk, 9999);
});

test('snapshot advice + likely-game process flag', async () => {
  const { engine, state } = makeMock({
    processes: [{ pid: 6001, comm: 'example-game', ppid: 4000, utime: 500000,
      stime: 0, rssKb: 2000000,
      cmdline: '/home/mock/.steam/steam/steamapps/common/ExampleGame/game\0' }],
  });
  state.contents.set('/sys/class/power_supply/BAT0/type', 'Battery');
  state.contents.set('/sys/class/power_supply/BAT0/status', 'Discharging');
  state.contents.set('/sys/class/power_supply/BAT0/capacity', '35');
  const snap = await engine.snapshot();
  assert.ok(Array.isArray(snap.advice) && snap.advice.length > 0);
  const game = snap.allProcesses.find(p => p.pid === 6001);
  assert.equal(game.likelyGame, true);
});
