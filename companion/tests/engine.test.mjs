import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, publicConfig } from '../config.mjs';
import { DRIVE_KEYS } from '../dimensions.mjs';
import { projectState, newState, observeUser, applySettlement, inQuietHours, calibrate } from '../emotion-engine.mjs';
import { fallbackSettlement } from '../emotion-settlement.mjs';
import { pickCandidate, reserveTrigger, acceptTrigger } from '../proactive-policy.mjs';
import { base, T0 } from './helpers.mjs';

test('configuration rejects nonfinite numbers and strips unknown or secret page fields', () => {
  const cfg = normalizeConfig({ quietHours: null, phone: null, proactive: { dailyLimit: -3 }, drives: { possess: { baseline: Infinity, threshold: 500 } }, arbitrary: 'no' });
  assert.equal(cfg.drives.possess.baseline, 25); assert.equal(cfg.drives.possess.threshold, 100);
  assert.equal(cfg.proactive.dailyLimit, 0); assert.equal('arbitrary' in cfg, false);
  assert.equal('apiKeyFile' in publicConfig(cfg).settlement, false);
  normalizeConfig(JSON.parse('{"__proto__":{"polluted":true}}')); assert.equal({}.polluted, undefined);
});
test('time projection is stable across checkpoints, including a night boundary', () => {
  const start = Date.parse('2026-12-10T14:23:00Z'), cfg = normalizeConfig({ quietHours: { enabled: false } }), initial = newState(cfg, start);
  const end = start + 9 * 3600000, once = projectState(initial, cfg, end);
  let partitioned = initial;
  for (let t = start + 7 * 60000; t < end; t += 7 * 60000) partitioned = projectState(partitioned, cfg, t);
  partitioned = projectState(partitioned, cfg, end);
  for (const k of DRIVE_KEYS) assert.ok(Math.abs(once.drives[k] - partitioned.drives[k]) < .03, k);
  assert.ok(once.drives.possess > 25); assert.ok(once.drives.boredom > 15);
});
test('negative drives do not appear from silence; libido decays; disabled drives freeze', () => {
  const { cfg, state } = base({ drives: { curiosity: { enabled: false } } });
  state.drives.libido = 80; state.drives.curiosity = 44;
  const st = projectState(state, cfg, T0 + 6 * 3600000);
  assert.equal(st.drives.anger, 0); assert.equal(st.drives.grieve, 0); assert.equal(st.drives.favored, 0);
  assert.ok(st.drives.libido < 21); assert.equal(st.drives.curiosity, 44);
});
test('fermentation has an absolute end and bounded ceiling, followed by recovery', () => {
  const { cfg, state } = base({ drives: { anger: { decayHalfLifeHours: 0 } } });
  state.drives.anger = 30; state.ferment.anger = { until: T0 + 3600000, ceiling: 32 };
  const st = projectState(state, cfg, T0 + 24 * 3600000); assert.equal(st.drives.anger, 32);
  const later = projectState(st, normalizeConfig({}), T0 + 7 * 86400000); assert.ok(later.drives.anger < .01);
});
test('pause consumes elapsed time without accumulating a catch-up jump', () => {
  const { cfg, state } = base(); cfg.simulation.paused = true;
  const paused = projectState(state, cfg, T0 + 12 * 3600000); assert.equal(paused.drives.possess, state.drives.possess);
  cfg.simulation.paused = false;
  const resumed = projectState(paused, cfg, T0 + 12 * 3600000 + 60000); assert.ok(resumed.drives.possess - state.drives.possess < 1);
});
test('quiet hours cross midnight while state can continue accumulating', () => {
  const { cfg, state } = base({ quietHours: { start: '23:00', end: '07:00' } });
  assert.equal(inQuietHours(cfg, Date.parse('2026-12-10T16:00:00Z')), true);
  assert.equal(inQuietHours(cfg, Date.parse('2026-12-10T23:00:00Z')), false);
  assert.ok(projectState(state, cfg, T0 + 12 * 3600000).drives.possess > state.drives.possess);
});
test('one candidate handles simultaneous thresholds; libido cannot trigger by default', () => {
  const { cfg, state } = base({ quietHours: { enabled: false } }); for (const k of DRIVE_KEYS) state.drives[k] = 0;
  state.drives.libido = 100; assert.equal(pickCandidate(state, cfg, T0).allowed, false);
  state.drives.possess = 90; state.drives.boredom = 80;
  const pick = pickCandidate(state, cfg, T0); assert.equal(pick.allowed, true); assert.equal(pick.candidate.key, 'possess');
  reserveTrigger(state, pick.candidate, cfg, T0); assert.equal(pickCandidate(state, cfg, T0).allowed, false);
  acceptTrigger(state, cfg, T0); acceptTrigger(state, cfg, T0);
  assert.equal(state.delivery.daily.count, 1); assert.equal(state.chain.count, 1);
});
test('ordinary/full cooldown, consecutive and daily gates are shared and durable', () => {
  const { cfg, state } = base({ quietHours: { enabled: false } }); state.drives.possess = 90;
  state.delivery.lastTriggeredAt = T0 - 2000000; assert.equal(pickCandidate(state, cfg, T0).allowed, false);
  state.drives.possess = 100; assert.equal(pickCandidate(state, cfg, T0).allowed, true);
  state.chain.count = 3; assert.match(pickCandidate(state, cfg, T0).reason, /连续/);
  state.chain.count = 0; state.delivery.daily.count = 8; assert.match(pickCandidate(state, cfg, T0).reason, /每日/);
  state.delivery.daily.day = '2026-12-09'; assert.equal(pickCandidate(state, cfg, T0).allowed, true);
});
test('a real user stops the chain without clearing all emotion, and rounds are idempotent', () => {
  const { cfg, state } = base(); state.chain.count = 3; state.drives.grieve = 55;
  const returned = observeUser(state, { messageId: 'new-user', conversationId: 'c1', at: T0 }, cfg, T0);
  assert.equal(returned.chain.count, 0); assert.equal(returned.drives.grieve, 55);
  const event = { id: 'round-1', user: '抱抱你', assistant: '嗯', at: T0, epoch: returned.epoch };
  const once = applySettlement(returned, fallbackSettlement(event, cfg), event, cfg, T0);
  const twice = applySettlement(once, fallbackSettlement(event, cfg), event, cfg, T0);
  assert.deepEqual(twice.drives, once.drives); assert.equal(twice.journal.length, 1);
});
test('manual calibration clamps values and invalidates old model responses', () => {
  const { cfg, state } = base(); const old = { id: 'old', user: '爱你', assistant: '嗯', at: T0, epoch: state.epoch };
  const manual = calibrate(state, { possess: 999, anger: -8 }, cfg, T0);
  const after = applySettlement(manual, fallbackSettlement(old, cfg), old, cfg, T0);
  assert.equal(after.drives.possess, 100); assert.equal(after.drives.anger, 0); assert.equal(after.journal.length, 0);
});
test('clock rollback cannot rewind an anchor and double-count elapsed time', () => {
  const { cfg, state } = base();
  const later = projectState(state, cfg, T0 + 3600000);
  const rollback = projectState(later, cfg, T0 + 1800000);
  assert.equal(rollback.anchorAt, later.anchorAt);
  assert.deepEqual(projectState(rollback, cfg, T0 + 3600000).drives, later.drives);
});
