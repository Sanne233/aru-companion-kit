import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, T0 } from './helpers.mjs';
import { fallbackSettlement } from '../emotion-settlement.mjs';
import { DemoHost } from '../demo-host.mjs';

test('startup establishes old history without chargeable settlement; new conversations still settle', async () => {
  let calls = 0;
  const f = fixture({ settlement: async (...args) => { calls++; return fallbackSettlement(args[1], args[2]); } });
  await f.runtime.scan(); await f.runtime.waitForSettlements(); assert.equal(calls, 0);
  f.advance(1000); f.aru.demoMessage('你好', '我在'); await f.runtime.scan(); await f.runtime.waitForSettlements();
  assert.equal(calls, 1); assert.equal(f.runtime.snapshot().journal.length, 1);
  await f.runtime.scan(); await f.runtime.waitForSettlements(); assert.equal(calls, 1);
  const other = new DemoHost(f.now); other.conv.conversationId = 'new-conversation'; other.conv.messages = [];
  f.advance(1000); other.demoMessage('新对话你好', '你好');
  const oldConvs = f.aru.conversations.bind(f.aru), oldConv = f.aru.conversation.bind(f.aru);
  f.aru.conversations = async () => ({ conversations: [...(await oldConvs()).conversations, ...(await other.conversations()).conversations] });
  f.aru.conversation = id => id === 'new-conversation' ? other.conversation() : oldConv(id);
  await f.runtime.scan(); await f.runtime.waitForSettlements(); assert.equal(calls, 2);
  assert.equal(f.runtime.store.read().lastUser.conversationId, 'new-conversation');
});
test('new user stops the old chain even while the Host turn is busy', async () => {
  const f = fixture(); await f.runtime.scan();
  await f.runtime.store.update(s => { s.chain.count = 3; s.drives.anger = 44; return s; });
  f.advance(1000); f.aru.demoMessage('我回来啦', '');
  f.aru.conv.messages.at(-1).status = 'streaming'; f.aru.conv.activeTurn = { state: 'streaming' };
  await f.runtime.scan(); assert.equal(f.runtime.store.read().chain.count, 0);
  assert.ok(Math.abs(f.runtime.store.read().drives.anger - 44) < .01);
  await f.runtime.maybeTrigger(); assert.equal(f.aru.fired.length, 0);
});
test('manual calibration during a model request invalidates the stale result', async () => {
  let resolveModel;
  const f = fixture({ settlement: (s, e, cfg) => new Promise(resolve => { resolveModel = () => resolve(fallbackSettlement(e, cfg)); }) });
  await f.runtime.scan(); f.advance(1000); f.aru.demoMessage('爱你', '我也在'); await f.runtime.scan();
  await f.runtime.action({ id: 'manual-1', kind: 'calibrate', values: { possess: 77, anger: 66 } });
  resolveModel(); await f.runtime.waitForSettlements();
  assert.equal(f.runtime.store.read().drives.possess, 77); assert.equal(f.runtime.store.read().drives.anger, 66);
  assert.equal(f.runtime.snapshot().journal.length, 0);
});
test('replayed pause and demo actions are idempotent', async () => {
  const f = fixture();
  await Promise.all([f.runtime.action({ id: 'pause1', kind: 'pause' }), f.runtime.action({ id: 'pause1', kind: 'pause' })]);
  assert.equal(f.runtime.store.read().epoch, 1);
  await f.runtime.action({ id: 'advance1', kind: 'demo.advance', minutes: 10 });
  const time = f.runtime.clock(); await f.runtime.action({ id: 'advance1', kind: 'demo.advance', minutes: 10 });
  assert.equal(f.runtime.clock(), time);
});
test('native messages use the original conversation and reconcile after a lost response exactly once', async () => {
  const f = fixture(); await f.runtime.tick();
  await f.runtime.applyConfig({ quietHours: { enabled: false }, proactive: { normalCooldownSec: 10, fullCooldownSec: 10 } });
  await f.runtime.action({ id: 'high', kind: 'calibrate', values: { possess: 100 } });
  f.advance(20000);
  const fire = f.aru.fire.bind(f.aru);
  f.aru.fire = async (...args) => { await fire(...args); throw new TypeError('response lost'); };
  const userId = f.runtime.store.read().lastUser.messageId;
  await f.runtime.maybeTrigger(); assert.equal(f.aru.fired.length, 1); assert.equal(f.runtime.store.read().delivery.pending.status, 'unknown');
  await f.runtime.reconcile(); await f.runtime.maybeTrigger();
  assert.equal(f.aru.fired.length, 1); assert.equal(f.runtime.store.read().delivery.daily.count, 1);
  assert.equal(f.runtime.store.read().lastUser.messageId, userId);
  assert.equal(f.aru.fired[0].conversationId, 'demo-conversation');
  assert.match(f.aru.fired[0].instructions, /完整的人设/);
  assert.equal(f.runtime.store.read().delivery.pending, null);
  const journals = f.runtime.store.read().journal.length;
  await f.runtime.scan(); await f.runtime.waitForSettlements();
  assert.equal(f.runtime.store.read().journal.length, journals);
  assert.equal(f.runtime.store.read().journal.filter(e => e.type === 'proactive').length, 1);
});
test('native durable outcome reconciles a hidden seed even after a real user replaces activeTurn', async () => {
  const f = fixture(); await f.runtime.tick();
  await f.runtime.applyConfig({ quietHours: { enabled: false }, proactive: { normalCooldownSec: 10, fullCooldownSec: 10 } });
  await f.runtime.action({ id: 'high', kind: 'calibrate', values: { possess: 100 } }); f.advance(20000);
  const fire = f.aru.fire.bind(f.aru);
  f.aru.fire = async (...args) => {
    await fire(...args); f.advance(1000); f.aru.demoMessage('收到啦', '我在'); throw new TypeError('response lost');
  };
  await f.runtime.maybeTrigger(); await f.runtime.scan(); await f.runtime.waitForSettlements(); await f.runtime.reconcile();
  const s = f.runtime.store.read();
  assert.equal(s.delivery.pending, null); assert.equal(s.delivery.daily.count, 1);
  assert.equal(s.chain.count, 0);
  assert.equal(s.journal.filter(e => e.type === 'proactive').length, 1);
  assert.equal(s.journal.filter(e => e.type === 'dialogue').length, 1);
});
test('an unrelated native rule delivery does not confirm this unknown request', async () => {
  const f = fixture(); await f.runtime.tick();
  await f.runtime.applyConfig({ quietHours: { enabled: false }, proactive: { normalCooldownSec: 10, fullCooldownSec: 10 } });
  await f.runtime.action({ id: 'high', kind: 'calibrate', values: { possess: 100 } }); f.advance(20000);
  f.aru.fire = async () => { throw new TypeError('offline'); };
  await f.runtime.maybeTrigger();
  Object.assign(f.aru.rules[0], { instructions: 'another request', lastAttemptAt: f.now(), lastDeliveredAt: f.now() });
  await f.runtime.reconcile();
  assert.equal(f.runtime.store.read().delivery.pending.status, 'unknown');
  assert.equal(f.runtime.store.read().delivery.daily.count, 0);
});
test('an unknown request without Host evidence blocks retries until operator recovery', async () => {
  const f = fixture(); await f.runtime.tick(); await f.runtime.applyConfig({ quietHours: { enabled: false }, proactive: { normalCooldownSec: 10, fullCooldownSec: 10 } });
  await f.runtime.action({ id: 'high', kind: 'calibrate', values: { possess: 100 } }); f.advance(20000);
  let calls = 0; f.aru.fire = async () => { calls++; throw new TypeError('network unavailable'); };
  await f.runtime.maybeTrigger(); f.advance(120000); await f.runtime.reconcile(); await f.runtime.maybeTrigger();
  assert.equal(calls, 1); assert.equal(f.runtime.store.read().delivery.pending.status, 'unknown');
  await assert.rejects(() => f.runtime.action({ id: 'bad-recovery', kind: 'release-pending' }));
  await f.runtime.action({ id: 'recovery', kind: 'release-pending', confirmedNotSent: true });
  assert.equal(f.runtime.store.read().delivery.pending, null);
});
test('observer-only mode does not mutate Host rules, surfaces or conversations', async () => {
  const f = fixture({ observeOnly: true }); await f.runtime.tick();
  assert.equal(f.aru.rules.length, 0); assert.equal(f.aru.surfaces.size, 0); assert.equal(f.aru.fired.length, 0);
  f.advance(1000); f.aru.demoMessage('我去小红书查资料', '好'); await f.runtime.tick(); await f.runtime.waitForSettlements();
  assert.equal(f.runtime.store.read().phone.exemptions.length, 1); assert.equal(f.aru.rules.length, 0);
});
test('unchanged polling does not write a state file every tick', async () => {
  const f = fixture(); await f.runtime.tick();
  let writes = 0; const update = f.runtime.store.update.bind(f.runtime.store);
  f.runtime.store.update = fn => { writes++; return update(fn); };
  for (let i = 0; i < 10; i++) { f.advance(3000); await f.runtime.tick(); }
  assert.equal(writes, 0);
});
