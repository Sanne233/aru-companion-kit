import test from 'node:test';
import assert from 'node:assert/strict';
import { settleEmotion, fallbackSettlement, validateSettlement, reportExemption } from '../emotion-settlement.mjs';
import { normalizeConfig } from '../config.mjs';
import { newState } from '../emotion-engine.mjs';
import { DRIVE_KEYS } from '../dimensions.mjs';
import { T0 } from './helpers.mjs';
import { diagnoseModel } from '../model-diagnostics.mjs';
const event = { id: 'r1', user: '我去小红书查资料，晚点回来', assistant: '好', recent: [{ role: 'user', content: '你好' }] };
test('fallback is deterministic and ordinary work does not create conflict or extra dimensions', () => {
  const cfg = normalizeConfig({}), a = fallbackSettlement(event, cfg), b = fallbackSettlement(event, cfg);
  assert.deepEqual(a, b); assert.deepEqual(Object.keys(a.delta), DRIVE_KEYS); assert.equal(a.delta.anger, 0); assert.equal(a.interaction, 'task_progress');
  assert.equal(reportExemption(event.user, cfg, T0).app, '小红书'); assert.equal(reportExemption('我打开抖音玩玩', cfg, T0), null);
});
test('normal goodbye is not conflict; explicit anger and reconciliation have bounded effects', () => {
  const cfg = normalizeConfig({});
  assert.equal(fallbackSettlement({ user: '晚安，去睡啦' }, cfg).delta.anger, 0);
  assert.ok(fallbackSettlement({ user: '你怎么又这样，我生气了' }, cfg).delta.anger > 0);
  assert.ok(fallbackSettlement({ user: '我不生气了' }, cfg).delta.anger < 0);
});
test('strict validation rejects partial, unknown and string-valued deltas', () => {
  const cfg = normalizeConfig({}), good = fallbackSettlement(event, cfg); delete good.source; delete good.fallbackReason;
  assert.equal(Object.keys(validateSettlement(good, cfg).delta).length, 5);
  const missing = structuredClone(good); delete missing.delta.anger; assert.throws(() => validateSettlement(missing, cfg));
  const string = structuredClone(good); string.delta.anger = '30'; assert.throws(() => validateSettlement(string, cfg));
  const extra = structuredClone(good); extra.hack = true; assert.throws(() => validateSettlement(extra, cfg));
  const legacy = structuredClone(good); legacy.delta.libido = 1; assert.throws(() => validateSettlement(legacy, cfg));
  const large = structuredClone(good); large.delta.anger = 900; assert.equal(validateSettlement(large, cfg).delta.anger, 15);
});
test('model request requires structured JSON and never retries as free-form text', async () => {
  const cfg = normalizeConfig({ settlement: { baseUrl: 'https://model.invalid/v1', model: 'small', apiKeyEnv: 'ARU_TEST_KEY' } });
  process.env.ARU_TEST_KEY = 'test-only'; let calls = 0;
  try {
    const result = await settleEmotion(newState(cfg, T0), event, cfg, { fetchImpl: async (url, init) => {
      calls++; assert.equal(url, 'https://model.invalid/v1/chat/completions'); const body = JSON.parse(init.body);
      assert.equal(body.response_format.type, 'json_schema'); assert.equal(body.response_format.json_schema.strict, true); return { ok: false, status: 400 };
    } });
    assert.equal(calls, 1); assert.equal(result.source, 'fallback');
  } finally { delete process.env.ARU_TEST_KEY; }
});
test('valid model deltas apply; invalid JSON and network errors fall back safely', async () => {
  const cfg = normalizeConfig({ settlement: { baseUrl: 'https://model.invalid/v1', model: 'small', apiKeyEnv: 'ARU_TEST_KEY' } });
  process.env.ARU_TEST_KEY = 'test-only';
  const raw = { delta: Object.fromEntries(DRIVE_KEYS.map(k => [k, 1])), dominant: 'possess', reason: '回应使心情有变化', innerNote: '暖了一点', interaction: 'companionship', moodDelta: { valence: 2, arousal: -1 } };
  try {
    const valid = await settleEmotion(newState(cfg), event, cfg, { fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(raw) } }] }) }) });
    assert.equal(valid.source, 'model');
    for (const fetchImpl of [async () => { throw new Error('offline'); }, async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'prefix {}' } }] }) })])
      assert.equal((await settleEmotion(newState(cfg), event, cfg, { fetchImpl })).source, 'fallback');
  } finally { delete process.env.ARU_TEST_KEY; }
});
test('JSON object mode receives the complete schema and SiliconFlow disables thinking for bounded tagging', async () => {
  const cfg = normalizeConfig({ settlement: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'test-object', responseFormat: 'json_object', apiKeyEnv: 'ARU_TEST_KEY' } });
  process.env.ARU_TEST_KEY = 'test-only';
  const raw = fallbackSettlement(event, cfg); delete raw.source; delete raw.fallbackReason;
  try {
    const result = await settleEmotion(newState(cfg), event, cfg, { fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.response_format.type, 'json_object'); assert.equal(body.enable_thinking, false);
      for (const field of ['moodDelta', 'dominant', 'interaction', 'innerNote', 'additionalProperties']) assert.ok(body.messages[0].content.includes(field));
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(raw) }, finish_reason: 'stop' }], usage: { prompt_tokens: 600, completion_tokens: 250, total_tokens: 850 } }) };
    } });
    assert.equal(result.source, 'model'); assert.equal(result.usage.total_tokens, 850);
  } finally { delete process.env.ARU_TEST_KEY; }
});
test('only explicit schema incompatibility retries once as validated JSON, then remembers compatibility', async () => {
  const cfg = normalizeConfig({ settlement: { baseUrl: 'https://compat.invalid/v1', model: 'compat-only', apiKeyEnv: 'ARU_TEST_KEY' } });
  process.env.ARU_TEST_KEY = 'test-only'; const formats = [];
  const raw = fallbackSettlement(event, cfg); delete raw.source; delete raw.fallbackReason;
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body); formats.push(body.response_format.type);
    if (body.response_format.type === 'json_schema') return { ok: false, status: 400, json: async () => ({ error: { message: 'response_format json_schema not supported' } }) };
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(raw) } }] }) };
  };
  try {
    assert.equal((await settleEmotion(newState(cfg), event, cfg, { fetchImpl })).source, 'model');
    assert.equal((await settleEmotion(newState(cfg), event, cfg, { fetchImpl })).source, 'model');
    assert.deepEqual(formats, ['json_schema', 'json_object', 'json_object']);
  } finally { delete process.env.ARU_TEST_KEY; }
});
test('safe diagnostics distinguish authentication, truncation, JSON syntax and schema failure', async () => {
  const cfg = normalizeConfig({ settlement: { baseUrl: 'https://errors.invalid/v1', model: 'errors', apiKeyEnv: 'ARU_TEST_KEY' } });
  process.env.ARU_TEST_KEY = 'test-only';
  try {
    for (const [fetchImpl, reason] of [
      [async () => ({ ok: false, status: 401 }), /鉴权失败/],
      [async () => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'length' }] }) }), /截断/],
      [async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{' } }] }) }), /有效 JSON/],
      [async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) }), /字段不完整/],
    ]) {
      const result = await settleEmotion(newState(cfg), event, cfg, { fetchImpl });
      assert.equal(result.source, 'fallback'); assert.match(result.fallbackReason, reason);
      assert.equal(result.fallbackReason.includes('test-only'), false);
    }
  } finally { delete process.env.ARU_TEST_KEY; }
});
test('model diagnostics uses synthetic opposite situations without modifying live emotion state', async () => {
  const events = [];
  const result = await diagnoseModel(normalizeConfig({}), { settle: async (_state, e, cfg) => {
    events.push(e); return { ...fallbackSettlement(e, cfg), source: 'model', responseFormatUsed: 'json_object' };
  } });
  assert.equal(result.ok, true); assert.equal(events.length, 2);
  assert.equal(result.results[0].sample, 'affection'); assert.equal(result.results[1].sample, 'conflict');
});
