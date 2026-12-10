import { DIMENSIONS, DRIVE_KEYS } from './dimensions.mjs';
export function contextSummary(state, cfg, now) {
  const top = DRIVE_KEYS.filter(k => cfg.drives[k].enabled && state.drives[k] >= 35).sort((a, b) => state.drives[b] - state.drives[a]).slice(0, 3);
  const words = top.map(k => DIMENSIONS[k].name + (state.drives[k] >= 80 ? '明显' : '渐起'));
  const recentPhones = Object.entries(state.phone.devices).filter(([, d]) => d.lastSeenAt && now - d.lastSeenAt < 2 * 3600000);
  const battery = recentPhones.find(([, d]) => d.level <= 20 && now - d.batteryAt < 3600000);
  return [
    '【伴侣此刻｜背景参考】',
    '心情：' + state.emotion.label + (words.length ? '；' + words.join('、') : '，平稳。'),
    state.lastSettlement?.reason ? '近期起因：' + state.lastSettlement.reason.slice(0, 100) : '',
    cfg.phone.mode !== 'normal' ? '本人设置的模式：' + cfg.phone.mode : '',
    battery ? '最近一次手机上报电量偏低；这是带时间的记录，不代表实时读数。' : '',
    '结合原人设与记忆自然交流，不播报数值，不将缺失手机记录当作事实。',
  ].filter(Boolean).join('\n');
}
