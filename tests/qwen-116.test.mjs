// Qwen 1.1.5 recheck fixes (F1-F3, readiness score) regression tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeMock } from './mock.mjs';
const core = createRequire(import.meta.url)('../core.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const baseScore = extra => core.readinessScore({
  cpu: { model: 'Mock', logicalCores: 8, mhz: 3600 },
  memory: { totalBytes: 16 * 1073741824, availableBytes: 10 * 1073741824 },
  load: { one: 0.4 }, gpus: [{ name: 'GPU', discreteHint: true }],
  vulkanIcdCount: 1, tools: { glxinfo: true, vulkaninfo: true },
  heavyCount: 0, governor: 'performance', powerProfile: 'performance', ...extra });
const component = (r, id) => r.components.find(c => c.id === id);

test('F1 mixed governors: no full performance credit, named in detail and advice', () => {
  const all = baseScore({});
  const mixed = baseScore({ mixedGovernors: ['performance', 'powersave'] });
  assert.equal(component(all, 'power').points - component(mixed, 'power').points, 4);
  assert.match(component(mixed, 'power').detail, /mixed \(performance, powersave\)/);
  assert.match(component(mixed, 'power').detail, /not all policies are at performance/);
  const advice = core.readinessAdvice({ governor: 'performance',
    mixedGovernors: ['performance', 'powersave'], powerProfile: 'performance' });
  assert.ok(advice.some(a => a.title === 'CPU governors are mixed'));
  // Renderer hint must refuse honestly instead of promising a restore.
  assert.match(read('app.js'), /CPU governors are mixed/);
  assert.match(read('app.js'), /mixed across CPU policies/);
});

test('F1 engine snapshot: cpu0 performance + cpu1 powersave scores as mixed', async () => {
  const { engine } = makeMock({ state: {
    governorsByCpu: { cpu0: 'performance', cpu1: 'powersave' }, profile: 'performance' } });
  const snap = await engine.snapshot();
  assert.deepEqual(snap.mixedGovernors.slice().sort(), ['performance', 'powersave']);
  const power = component(snap.readiness, 'power');
  assert.match(power.detail, /mixed/);
  assert.ok(power.points < 10, String(power.points)); // not full governor+profile credit
  const report = engine.buildReport(snap);
  assert.deepEqual(report.system.mixedGovernors.slice().sort(), ['performance', 'powersave']);
  assert.match(core.buildReportText(report), /mixed across CPU policies/);
});

test('F2 cpuPercent: sub-0.5s windows are measuring, not fake percentages', () => {
  const prev = { jiffies: 100, startTime: 5 };
  assert.equal(core.cpuPercent(prev, { jiffies: 101, startTime: 5 }, 0.005), null); // was 2000%
  assert.equal(core.cpuPercent(prev, { jiffies: 101, startTime: 5 }, 0.49), null);
  assert.equal(core.cpuPercent(prev, { jiffies: 150, startTime: 5 }, 0.5), 100);
  assert.equal(core.cpuPercent(prev, { jiffies: 250, startTime: 5 }, 1), 150);
});

test('F2 peek/short re-reads do not reset the CPU% baseline', async () => {
  const { engine, advance, state } = makeMock();
  await engine.snapshot(); // baseline at t0
  advance(5);
  state.processes.get(5001).utime += 1; // 1 jiffy in 5ms must not read as 2000%
  const peeked = await engine.listProcesses({ peek: true });
  assert.equal(peeked.find(p => p.pid === 5001).cpuPercent, null);
  const reread = await engine.listProcesses(); // short normal re-read: no baseline reset
  assert.equal(reread.find(p => p.pid === 5001).cpuPercent, null);
  advance(2000);
  state.processes.get(5001).utime += 200;
  const snap = await engine.snapshot();
  // Baseline still t0: 201 jiffies over 2.005s = 100.2%, proving neither
  // the peek nor the short re-read moved the baseline.
  assert.equal(snap.processes.find(p => p.pid === 5001).cpuPercent, 100.2);
  // Plan/start re-reads use peek mode.
  const e = read('engine.js');
  assert.equal((e.match(/listProcesses\(\{ peek: true \}\)/g) || []).length, 2);
});

test('F3 unknown CPU clock earns no clock points', () => {
  const lowClock = baseScore({ cpu: { model: 'Mock', logicalCores: 8, mhz: 1500 } });
  const unknown = baseScore({ cpu: { model: 'Mock', logicalCores: 8, mhz: null } });
  assert.equal(component(lowClock, 'cpu').points - component(unknown, 'cpu').points, 2);
  assert.match(component(unknown, 'cpu').detail, /clock not reported/);
});

test('version 1.1.6 consistent', () => {
  assert.equal(JSON.parse(read('package.json')).version, '1.1.6');
  assert.match(read('README.md'), /Version: 1\.1\.6/);
  assert.match(read('GUIDE.md'), /Version: 1\.1\.6/);
  assert.match(read('guide.js'), /GameBoostForge 1\.1\.6/);
  assert.match(read('CHANGELOG.md'), /## 1\.1\.6/);
});
