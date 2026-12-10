import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhoneEvent, ingestPhoneEvent, phoneSessions, dailyAppMinutes } from '../phone-events.mjs';
import { phoneDecision } from '../phone-policy.mjs';
import { base, T0 } from './helpers.mjs';
function add(state, cfg, id, kind, app, at, now = T0) { return ingestPhoneEvent(state, normalizePhoneEvent({ eventId: id, kind, app, at }, 'iphone', now), cfg, now).state; }
test('open/close events are idempotent, sorted, bounded and never imply precise live data', () => {
  const { cfg, state } = base();
  const close = normalizePhoneEvent({ eventId: 'close', kind: 'app.closed', app: '小红书', at: T0 - 60000 }, 'iphone', T0);
  let st = ingestPhoneEvent(state, close, cfg, T0).state; st = add(st, cfg, 'open', 'app.opened', '小红书', T0 - 45 * 60000);
  const sessions = phoneSessions(st, cfg, T0); assert.equal(sessions.length, 1); assert.equal(sessions[0].minutes, 44); assert.equal(sessions[0].estimated, false);
  assert.equal(ingestPhoneEvent(st, close, cfg, T0).duplicate, true); assert.equal(st.phone.events.length, 2);
  const capped = phoneSessions(add(state, cfg, 'only-open', 'app.opened', '小红书', T0 - 12 * 3600000), cfg, T0)[0];
  assert.equal(capped.minutes, 90); assert.equal(capped.live, false); assert.equal(capped.estimated, true);
});
test('cross-midnight usage counts only the current local day', () => {
  const now = Date.parse('2026-12-10T16:10:00Z'), { cfg, state } = base({}, now);
  let st = add(state, cfg, 'a', 'app.opened', '抖音', now - 20 * 60000, now); st = add(st, cfg, 'b', 'app.closed', '抖音', now, now);
  assert.equal(dailyAppMinutes(phoneSessions(st, cfg, now), '抖音', 'iphone', cfg, now), 10);
});
test('work apps, conversation grace, exemptions and pause prevent false reminders', () => {
  const { cfg, state } = base(); let st = add(state, cfg, 'a', 'app.opened', '小红书', T0 - 45 * 60000);
  assert.equal(phoneDecision(st, cfg, T0).action, 'REMIND');
  st.lastUser.at = T0 - 60000; assert.equal(phoneDecision(st, cfg, T0).action, 'PASS'); st.lastUser.at = T0 - 7200000;
  st.phone.exemptions.push({ app: '小红书', until: T0 + 60000 }); assert.equal(phoneDecision(st, cfg, T0).action, 'PASS');
  st.phone.exemptions = []; cfg.phone.mode = 'rest'; assert.equal(phoneDecision(st, cfg, T0).action, 'PASS'); cfg.phone.mode = 'normal';
  st = add(state, cfg, 'work', 'app.opened', 'Notion', T0 - 45 * 60000); assert.equal(phoneDecision(st, cfg, T0).action, 'PASS');
});
test('strict action needs fresh handset execution; server estimates only produce reminders', () => {
  const { cfg, state } = base({ phone: { strictMode: true } }); const st = add(state, cfg, 'a', 'app.opened', '小红书', T0 - 45 * 60000);
  assert.equal(phoneDecision(st, cfg, T0).action, 'REMIND'); assert.equal(phoneDecision(st, cfg, T0, { fresh: true, deviceId: 'iphone' }).action, 'LOCK_OFFER');
});
test('invalid/future events are rejected; stale actions do not create live exemptions', () => {
  const { cfg, state } = base();
  assert.throws(() => normalizePhoneEvent({ eventId: 'x', kind: 'app.opened', app: 'a', at: T0 + 500000 }, 'iphone', T0));
  assert.throws(() => normalizePhoneEvent({ eventId: 'x', kind: 'battery', level: NaN, at: T0 }, 'iphone', T0));
  const event = normalizePhoneEvent({ eventId: 'old', kind: 'action', action: 'pass', app: '小红书', at: T0 - 600000 }, 'iphone', T0);
  assert.equal(ingestPhoneEvent(state, event, cfg, T0).state.phone.exemptions.length, 0);
});
