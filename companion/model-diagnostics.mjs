import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock, atomicJSON, readJSON } from './storage.mjs';
import { normalizeConfig } from './config.mjs';
import { newState } from './emotion-engine.mjs';
import { settleEmotion } from './emotion-settlement.mjs';

export async function diagnoseModel(config, { settle = settleEmotion } = {}) {
  const cfg = normalizeConfig(config), at = Date.now(), results = [];
  const samples = [
    { id: 'affection', user: '今天忙完就想来找你，我很喜欢你。', assistant: '听见你这么说，我也很开心。' },
    { id: 'conflict', user: '你一直没认真听我说话，我很生气，也有点失望。', assistant: '我听到了，刚才那样回应让你难受了。' },
  ];
  for (const sample of samples) {
    const event = { ...sample, recent: [{ role: 'user', content: sample.user }, { role: 'assistant', content: sample.assistant }] };
    const result = await settle(newState(cfg, at), event, cfg);
    results.push({ sample: sample.id, source: result.source, error: result.fallbackReason || '', delta: result.delta,
      moodDelta: result.moodDelta, reason: result.reason, responseFormat: result.responseFormatUsed, usage: result.usage, durationMs: result.durationMs });
    if (result.source !== 'model') break;
  }
  const ok = results.length === samples.length && results.every(r => r.source === 'model');
  const differentiated = ok && JSON.stringify([results[0].delta, results[0].moodDelta]) !== JSON.stringify([results[1].delta, results[1].moodDelta]);
  return { ok: ok && differentiated, model: cfg.settlement.model, at, results,
    message: !ok ? results.find(r => r.source !== 'model')?.error || '结算测试失败'
      : !differentiated ? '模型已连接，但两种情境未产生不同变化，请检查模型表现'
      : '模型结算通过：亲昵与冲突分别返回不同的 11 维变化。' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const home = process.argv[2], command = process.argv[3];
    if (!home) throw new Error('缺少融合版数据目录。');
    const cfg = normalizeConfig(readJSON(join(home, 'config.json'), {}));
    if (command === 'test') {
      const result = await diagnoseModel({ ...cfg, settlement: { ...cfg.settlement, timeoutMs: 30000 } });
      atomicJSON(join(home, 'model-diagnostics.json'), result);
      console.log(result.message);
      for (const sample of result.results) console.log(sample.sample + '：' + sample.source + (sample.error ? ' · ' + sample.error : ' · ' + sample.responseFormat));
      if (!result.ok) process.exitCode = 1;
    } else if (command === 'configure') {
      const release = acquireLock(home);
      try {
        atomicJSON(join(home, 'config.before-settlement-repair.json'), cfg);
        cfg.settlement.timeoutMs = 30000;
        const report = readJSON(join(home, 'model-diagnostics.json'));
        if (report?.ok && report.model === cfg.settlement.model && report.results.some(r => r.responseFormat === 'json_object')) cfg.settlement.responseFormat = 'json_object';
        atomicJSON(join(home, 'config.json'), cfg);
        console.log('已保存兼容格式和 30 秒结算超时，其他设置保留。');
      } finally { release(); }
    } else throw new Error('请指定 test 或 configure。');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
