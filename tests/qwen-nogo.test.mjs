// Qwen NO-GO round (F1-F3, F6-F15) regression tests by A.R.J.
// Behavioral where possible: real spawn for F2, mock engine elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');
const { createEngine } = createRequire(import.meta.url)('../engine.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('F1 quit restore is one-shot: no flag reset on failure, app.exit ends quit', () => {
  const main = read('main.js');
  const beforeQuit = main.slice(main.indexOf("app.on('before-quit'"));
  assert.doesNotMatch(beforeQuit, /quitRestoreAttempted = false/);
  assert.match(beforeQuit, /app\.exit\(0\)/);
  // Only an explicit Stay choice re-arms a later close attempt.
  assert.match(main, /again\.response !== 1\) \{ quitRestoreAttempted = false;/);
});

test('F2 real spawn: fast-exiting 1 MB output is captured completely', async () => {
  const engine = createEngine({});
  const r = await engine._defaultRun(process.execPath,
    ['-e', 'process.stdout.write("x".repeat(1000000))'], { timeoutMs: 10000 });
  assert.equal(r.code, 0);
  assert.equal(r.out.length, 1000000);
});

test('F3 desktop processes are protected across desktops', () => {
  for (const comm of ['xfwm4', 'marco', 'compiz', 'xfdesktop', 'xfsettingsd',
      'kded5', 'kded6', 'gsd-power', 'gsd-media-keys', 'gnome-terminal-',
      'nemo', 'caja', 'thunar', 'nautilus', 'dolphin', 'xfce4-panel',
      'mate-panel', 'lxqt-panel']) {
    assert.equal(core.isCriticalComm(comm), true, comm);
  }
  assert.equal(core.isCriticalComm('heavy-game'), false);
  assert.doesNotMatch(read('README.md'), /can never be selected/);
});

test('F8 offline CPUs do not block governor verification; F9 max freq scores', async () => {
  const contents = new Map([
    ['/sys/devices/system/cpu/online', '0-1\n'],
    ['/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq', '5200000\n'],
  ]);
  const { engine } = makeMock({ state: { contents,
    governorsByCpu: { cpu0: 'performance', cpu1: 'performance', cpu2: null } } });
  const snap = await engine.snapshot();
  assert.equal(snap.governor, 'performance');
  assert.equal(snap.governorTruncated, false);
  assert.equal(snap.cpu.mhz, 5200);
});

test('F10 library scan can be cancelled and reports progress status', async () => {
  const { engine, state } = makeMock();
  state.library.set('/home/mock/Games', Array.from({ length: 50 }, (_, i) =>
    ({ name: 'f' + i, isDirectory: false, isFile: true, isSymbolicLink: false })));
  for (let i = 0; i < 50; i++) state.files.set('/home/mock/Games/f' + i, { size: 10 });
  const scan = engine.scanLibrary('/home/mock/Games');
  assert.equal(engine.libraryScanStatus().scanning, true);
  assert.equal(engine.cancelLibraryScan().ok, true);
  const r = await scan;
  assert.equal(r.ok, false);
  assert.equal(r.cancelled, true);
  assert.equal(engine.libraryScanStatus().scanning, false);
  assert.equal(engine.cancelLibraryScan().ok, false);
});

test('F6 plan/start snapshots peek; F7 no full scan per close; F14/F15 wiring', () => {
  const e = read('engine.js');
  assert.match(e, /snapshot\(\{ forcePower: true, peek: true \}\)/);
  assert.match(e, /listProcesses\(\{ peek: !!opts\.peek \}\)/);
  assert.doesNotMatch(e, /ancestorPids\(await listProcesses/);
  assert.match(e, /ancestorPidsByWalk\(\)/);
  assert.match(e, /30_000 \* 2 \*\* \(session\.autoRestoreRetries - 1\), 600_000/);
  assert.match(read('style.css'), /body\.boost-active[\s\S]*animation-play-state:paused/);
  assert.match(read('app.js'), /classList\.toggle\('boost-active'/);
  assert.match(read('app.js'), /recovery\.corrupt/);
  assert.match(read('package.json'), /libasound2 \| libasound2t64/);
  assert.match(read('README.md'), /appimage-extract-and-run/);
});
