// GameBoostForge 1.1.3 hardening tests by A.R.J. Behavioural, mock fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeMock } from './mock.mjs';

test('concurrent snapshots coalesce into one sampling pass', async () => {
  const { engine, state } = makeMock();
  let reads = 0;
  const orig = state.commands.length;
  const [a, b, c] = await Promise.all([engine.snapshot(), engine.snapshot(), engine.snapshot()]);
  assert.equal(a, b); assert.equal(b, c);
  assert.ok(state.commands.length - orig <= 3, 'one pass of tool calls');
  const d = await engine.snapshot();
  assert.notEqual(d, a, 'later snapshot is fresh');
});

test('command output is strictly capped', async () => {
  const { engine } = makeMock();
  const r = await engine._defaultRun(process.execPath,
    ['-e', 'process.stdout.write("x".repeat(5000000))'], { timeoutMs: 20000 });
  assert.equal(r.code, 0);
  assert.equal(r.out.length, 2_000_000);
});

test('second library scan refused while one runs', async () => {
  const { engine } = makeMock();
  const p1 = engine.scanLibrary('/home/test/Games');
  const second = await engine.scanLibrary('/home/test/Games');
  assert.equal(second.ok, false);
  assert.match(second.error, /already in progress/);
  await p1;
});

test('journal update failure surfaces as session warning', async () => {
  const { engine, state } = makeMock();
  state.failJournalUpdate = true;
  const plan = await engine.planBoost({ powerProfile: true });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const started = await engine.startSession(plan.planId);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.match(started.session.journalWarning || '', /recovery journal/);
  await engine.endSession();
});

test('CI workflow and durable journal write present', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci, /node --test/); assert.match(ci, /simulate/);
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /fh\.sync\(\)/); assert.match(main, /writeQueues/);
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /document\.hidden/);
});
