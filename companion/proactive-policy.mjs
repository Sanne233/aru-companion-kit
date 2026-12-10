import { randomUUID } from 'node:crypto';
import { dominantOf, inQuietHours, localClock } from './emotion-engine.mjs';
import { DIMENSIONS } from './dimensions.mjs';
import { phoneDecision } from './phone-policy.mjs';

export function pickCandidate(state, cfg, now) {
  if (!cfg.proactive.enabled || cfg.simulation.paused) return { allowed: false, reason: '主动陪伴已暂停' };
  if (!state.lastUser) return { allowed: false, reason: '等待首轮真实对话' };
  if (state.delivery.pending) return { allowed: false, reason: '正在核对上一条主动消息' };
  if (now < state.delivery.retryAt) return { allowed: false, reason: '请求退避中' };
  if (inQuietHours(cfg, now)) return { allowed: false, reason: '夜间静音，情绪仍可积累' };
  if (state.chain.count >= cfg.proactive.maxConsecutive) return { allowed: false, reason: '已到连续次数上限' };
  const day = localClock(now, cfg.timeZone).day;
  const used = state.delivery.daily.day === day ? state.delivery.daily.count : 0;
  if (used >= cfg.proactive.dailyLimit) return { allowed: false, reason: '已到每日上限' };
  const phone = phoneDecision(state, cfg, now).candidate;
  const key = dominantOf(state.drives, cfg, true);
  if (!phone && !key) return { allowed: false, reason: '情绪未到阈值' };
  const full = !phone && state.drives[key] >= 100;
  const cooldown = (full ? cfg.proactive.fullCooldownSec : cfg.proactive.normalCooldownSec) * 1000;
  const from = state.delivery.lastTriggeredAt ?? state.silenceSince;
  if (now < from + cooldown) return { allowed: false, reason: '全局冷却中', nextAt: from + cooldown };
  return { allowed: true, candidate: phone || { id: randomUUID(), kind: 'emotion', key, value: state.drives[key], at: now }, full };
}
export function reserveTrigger(state, candidate, cfg, now) {
  const day = localClock(now, cfg.timeZone).day;
  state.delivery.pending = { id: candidate.id, candidate, userId: state.lastUser.messageId, conversationId: state.lastUser.conversationId,
    at: now, status: 'reserved', epoch: state.epoch, superseded: false };
  if (state.delivery.daily.day !== day) state.delivery.daily = { day, count: 0 };
  state.revision++; return state;
}
export function acceptTrigger(state, cfg, now) {
  const p = state.delivery.pending; if (!p) return state;
  if (!p.counted) {
    if (state.delivery.daily.day !== localClock(now, cfg.timeZone).day) state.delivery.daily = { day: localClock(now, cfg.timeZone).day, count: 0 };
    state.delivery.daily.count++; state.delivery.lastTriggeredAt = now;
    if (!p.superseded && state.lastUser?.messageId === p.userId) state.chain.count++;
    if (p.candidate.kind === 'phone') state.phone.notified[p.candidate.id] = now;
    p.counted = true;
  }
  p.status = 'accepted'; state.revision++; return state;
}
export function triggerInstructions(pending, state, cfg, now) {
  const c = pending.candidate, elapsed = Math.max(0, Math.round((now - state.lastUser.at) / 60000));
  const reason = c.kind === 'phone'
    ? '已收到本人设置的手机自动化记录：' + c.app + ' 本次约 ' + c.minutes + ' 分钟' + (c.estimated ? '，这是估算，不能确定此刻仍在使用。' : '。')
    : '此刻主导驱力是' + DIMENSIONS[c.key].name + '，原因参考：' + (state.lastSettlement?.reason || '离开后的自然积累') + '。';
  return [
    '[伴侣事件:' + pending.id + ']',
    '现在是 ' + new Date(now).toLocaleString('zh-CN', { timeZone: cfg.timeZone, hour12: false }) + '，距对方上次实际发消息约 ' + elapsed + ' 分钟。',
    reason,
    '结合你完整的人设、记忆和本对话，自然决定这次说什么；只提供状态参考，不替你写台词。',
    '用适合你人设的简短手机消息，不复读催促，不编造对方的位置、手机内容或真实发生的事。可以轻轻吃味，但尊重正事报备与暂停。',
    '正常说话，不输出情绪数值、JSON、系统标签或后台心情备注。对方一回应，这一轮追发就结束。',
  ].join('\n');
}
