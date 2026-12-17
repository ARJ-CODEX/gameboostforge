// GameBoostForge 1.1.1 MiniMax re-review regression tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');

test('dismissRecovery refuses while a restore is in progress', async () => {
  const { engine, state } = makeMock();
  state.journalData = { version: 1, previousGovernor: 'powersave',
    previousProfile: null, appliedTypes: ['governor'] };
  state.governor = 'performance';
  await engine.loadRecovery();
  state.hangNext = 'frequency-set -g powersave';
  const restoring = engine.recoverRestore();
  await new Promise(r => setTimeout(r, 20));
  const dismissed = await engine.dismissRecovery();
  assert.equal(dismissed.ok, false);
  assert.match(dismissed.error, /restore is in progress/);
  assert.ok(state.journalData, 'record kept during restore');
  await engine.cancelOperation();
  await restoring;
});

test('governor plan refused honestly above 256 CPU policies', async () => {
  const { engine, state } = makeMock();
  state.governorsByCpu = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [`cpu${i}`, 'powersave']));
  const snap = await engine.snapshot();
  assert.equal(snap.governorTruncated, true);
  assert.equal(snap.governorPolicyCount, 300);
  const plan = await engine.planBoost({ governor: true });
  assert.equal(plan.ok, false);
  assert.match(plan.errors.join(' '), /300 CPU policies/);
  const direct = core.buildBoostPlan({ governor: true },
    { governor: 'powersave', mixedGovernors: [], governorTruncated: true,
      governorPolicyCount: 300, availableGovernors: ['performance'],
      tools: { pkexec: '/usr/bin/pkexec', cpupower: '/usr/bin/cpupower' } },
    [], { uid: 1000, selfPid: 1, ancestorPids: new Set() });
  assert.equal(direct.ok, false);
});

test('vdf extra roots are realpath-checked before scanning', async () => {
  const root = '/home/mock/.steam/steam/steamapps';
  const { engine, state } = makeMock({ engine: {
    realpath: async p => p.startsWith('/mnt/evil') ? '/proc/steamapps' : p } });
  const file = name => ({ name, isDirectory: false, isFile: true, isSymbolicLink: false });
  state.library.set(root, [file('appmanifest_570.acf'), file('libraryfolders.vdf')]);
  state.files.set(root + '/appmanifest_570.acf', { size: 10 });
  state.contents.set(root + '/libraryfolders.vdf',
    '"libraryfolders" { "1" { "path" "/mnt/evil" } }');
  state.contents.set(root + '/appmanifest_570.acf',
    '"AppState" { "appid" "570" "name" "Example" "SizeOnDisk" "10" }');
  const r = await engine.scanDetectedLibrary({ path: root });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.library.games.map(g => g.appid), ['570'],
    'symlinked /proc root excluded');
});

test('renderer guards: process signature, recovery buttons, prune warning', () => {
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /procSignature/);
  assert.match(app, /signature === procSignature/);
  assert.match(app, /processesTruncated/);
  assert.match(app, /recoveryDismissBtn'\)\.disabled = true/);
  assert.match(app, /appliedTypes/);
  const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /ambientDrift|energyLine|panelIn|scoreAura|barShine|sessionSweep/);
  assert.match(css, /\.session-timer\{[^}]*transform-origin:left center/);
});
