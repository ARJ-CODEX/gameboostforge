// GameBoostForge 1.1.2 hardening tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMock } from './mock.mjs';

test('plan ids are unguessable and unique', async () => {
  const { engine } = makeMock();
  const a = await engine.planBoost({ governor: true });
  const b = await engine.planBoost({ governor: true });
  assert.match(a.planId, /^plan-\d+-[0-9a-f]{32}$/);
  assert.notEqual(a.planId, b.planId);
  // Only the latest plan may be confirmed.
  const stale = await engine.startSession(a.planId);
  assert.equal(stale.ok, false);
});

test('plan is single-use: replay after start is refused', async () => {
  const { engine } = makeMock();
  const plan = await engine.planBoost({ governor: true });
  const first = await engine.startSession(plan.planId);
  assert.equal(first.ok, true, JSON.stringify(first));
  const replay = await engine.startSession(plan.planId);
  assert.equal(replay.ok, false);
  await engine.endSession();
});

test('concurrent double-start: exactly one session wins', async () => {
  const { engine, state } = makeMock();
  const plan = await engine.planBoost({ governor: true });
  const results = await Promise.all([
    engine.startSession(plan.planId), engine.startSession(plan.planId)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(state.governor, 'performance');
  await engine.endSession();
  assert.equal(state.governor, 'powersave', 'restored exactly once');
});
