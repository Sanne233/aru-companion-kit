import { phoneSessions, dailyAppMinutes } from './phone-events.mjs';

export function phoneDecision(state, cfg, now, { deviceId = null, fresh = false } = {}) {
  const pass = reason => ({ action: 'PASS', reason, spokenText: '', candidate: null });
  if (!cfg.phone.enabled || cfg.simulation.paused || ['paused', 'rest'].includes(cfg.phone.mode)) return pass('查岗已暂停或处于休息模式');
  if (state.lastUser && now - state.lastUser.at < cfg.phone.graceMinutes * 60000) return pass('正在聊天或等待回复的免检期');
  const sessions = phoneSessions(state, cfg, now);
  const candidates = sessions.filter(s => s.live && (!deviceId || s.deviceId === deviceId)).sort((a, b) => b.start - a.start);
  for (const s of candidates) {
    const rule = cfg.phone.apps.find(a => a.name.toLowerCase() === s.app.toLowerCase());
    if (!rule || rule.category !== 'leisure') continue;
    const mode = state.phone.devices[s.deviceId]?.mode || cfg.phone.mode;
    if (['paused', 'rest'].includes(mode)) continue;
    if (state.phone.exemptions.some(e => (!e.deviceId || e.deviceId === s.deviceId) && e.app === s.app && e.until > now)) continue;
    const daily = dailyAppMinutes(sessions, s.app, s.deviceId, cfg, now);
    const over = (rule.singleMinutes > 0 && s.minutes >= rule.singleMinutes) || (rule.dailyMinutes > 0 && daily >= rule.dailyMinutes);
    if (!over) continue;
    const id = 'phone:' + s.id;
    if (state.phone.notified[id]) continue;
    const recent = Object.values(state.phone.notified).some(at => now - at < cfg.phone.reminderGapMinutes * 60000);
    if (recent) continue;
    const strict = cfg.phone.strictMode && fresh;
    return { action: strict ? 'LOCK_OFFER' : fresh ? 'RETURN_OFFER' : 'REMIND',
      reason: s.app + ' 的使用记录达到设定提醒时间' + (s.estimated ? '（时长为估算）' : ''),
      spokenText: cfg.phone.speech ? '歇一下吧。要回来聊两句，还是这次在办正事？' : '',
      candidate: { id, kind: 'phone', deviceId: s.deviceId, app: s.app, minutes: Math.round(s.minutes), dailyMinutes: Math.round(daily), estimated: s.estimated, at: now },
    };
  }
  return pass('未到提醒时间，或已放行');
}
