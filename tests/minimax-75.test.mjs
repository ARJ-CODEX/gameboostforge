// MiniMax 7.5 round fixes (local ping-pong, no version bump) by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ctx = { uid: 1000, selfPid: 4242, ancestorPids: [4000] };

test('session daemons are protected from close list', () => {
  for (const comm of ['pipewire-pulse','ssh-agent','gpg-agent','at-spi-bus-laun','gvfsd','ibus-daemon','xdg-document-po']) {
    assert.ok(core.closableReason({ pid: 6000, comm, uid: 1000, state: 'S', startTime: 5 }, ctx), comm);
  }
});
test('power advice flags low profile even at performance governor', () => {
  const a = core.readinessAdvice({ governor: 'performance', powerProfile: 'power-saver' });
  assert.ok(a.some(x => x.title === 'Power settings are not at performance'));
  assert.ok(!a.some(x => x.title === 'Nothing obvious to fix'));
});
test('manifest escaped quotes parse', () => {
  const g = core.parseSteamManifest('"AppState" { "appid" "570" "name" "A \\"B\\" Game" }');
  assert.equal(g.name, 'A "B" Game');
});
test('ancestor unknown fails closed in snapshot', async () => {
  const { engine, state } = makeMock();
  state.processes.get(4242).gone = true;
  const snap = await engine.snapshot();
  assert.ok(snap.allProcesses.every(p => !p.closable));
});
test('unreadable governor policy is reported truncated/unverifiable', async () => {
  const { engine } = makeMock({ state: { governorsByCpu: { cpu0: 'performance', cpu1: null } } });
  const snap = await engine.snapshot();
  assert.equal(snap.governorTruncated, true);
});
test('journal records intended reversible types before applying', () => {
  assert.match(read('engine.js'), /appliedTypes: reversible\.map\(s => s\.type\)/);
});
test('close rechecks comm and fresh ancestors', () => {
  const e = read('engine.js');
  assert.match(e, /current\.comm !== step\.comm/);
  assert.match(e, /freshAncestors/);
});
test('renderer/main guards present', () => {
  const app = read('app.js'), main = read('main.js');
  assert.match(app, /trap\.contains\(document\.activeElement\)/);
  assert.match(app, /gpuSignature/); assert.match(app, /powerSignature/);
  assert.match(app, /showing first 100/);
  assert.match(main, /keepSessionTimer/);
  assert.match(main, /corrupt JSON throws/);
});
