import { localClock } from './emotion-engine.mjs';

const KINDS = ['app.opened', 'app.closed', 'battery', 'focus', 'action'];
export function normalizePhoneEvent(body, deviceId, now) {
  if (!body || !KINDS.includes(body.kind)) throw new Error('不支持的手机事件');
  if (typeof body.eventId !== 'string' || !/^[\w.-]{1,120}$/.test(body.eventId)) throw new Error('eventId 无效');
  const at = typeof body.at === 'number' ? body.at : Date.parse(body.at);
  if (!Number.isFinite(at) || at > now + 120000 || at < now - 2 * 86400000) throw new Error('事件时间超出接收范围');
  const event = { id: deviceId + ':' + body.eventId, deviceId, kind: body.kind, at, receivedAt: now };
  if (body.kind.startsWith('app.')) {
    if (typeof body.app !== 'string' || !body.app.trim() || body.app.length > 40) throw new Error('App 名称无效');
    event.app = body.app.trim();
  } else if (body.kind === 'battery') {
    if (typeof body.level !== 'number' || !Number.isFinite(body.level) || body.level < 0 || body.level > 100) throw new Error('电量无效');
    event.level = body.level; event.charging = body.charging === true;
  } else if (body.kind === 'focus') {
    if (!['normal', 'work', 'study', 'rest', 'paused'].includes(body.mode)) throw new Error('模式无效');
    event.mode = body.mode;
  } else {
    if (!['pass', 'later', 'return', 'pause', 'resume'].includes(body.action)) throw new Error('动作无效');
    event.action = body.action;
    event.app = typeof body.app === 'string' ? body.app.slice(0, 40) : '';
  }
  return event;
}
export function ingestPhoneEvent(input, event, cfg, now) {
  const st = structuredClone(input);
  if (st.phone.events.some(e => e.id === event.id)) return { state: st, duplicate: true };
  st.phone.events = [...st.phone.events.filter(e => e.at >= now - 2 * 86400000), event].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(-1500);
  const device = st.phone.devices[event.deviceId] ||= { mode: cfg.phone.mode };
  device.lastSeenAt = Math.max(device.lastSeenAt || 0, event.at);
  if (event.kind === 'battery' && event.at >= (device.batteryAt || 0)) { device.level = event.level; device.charging = event.charging; device.batteryAt = event.at; }
  if (event.kind === 'focus' && event.at >= (device.modeAt || 0)) { device.mode = event.mode; device.modeAt = event.at; }
  if (event.kind === 'action' && now - event.at < 300000) {
    if (['pause', 'resume'].includes(event.action)) { device.mode = event.action === 'pause' ? 'paused' : 'normal'; device.modeAt = event.at; }
    if (['pass', 'later'].includes(event.action) && event.app) st.phone.exemptions.push({ app: event.app, deviceId: event.deviceId, until: now + (event.action === 'pass' ? 20 : 10) * 60000, reason: event.action === 'pass' ? '这次办正事' : '稍后提醒', source: 'phone' });
  }
  st.phone.exemptions = st.phone.exemptions.filter(e => e.until > now).slice(-50);
  st.revision++; return { state: st, duplicate: false };
}
export function phoneSessions(state, cfg, now) {
  const active = new Map(), done = [], cap = cfg.phone.maxSessionMinutes * 60000;
  for (const e of state.phone.events) {
    if (!e.kind.startsWith('app.')) continue;
    const previous = active.get(e.deviceId);
    if (e.kind === 'app.opened') {
      if (previous) done.push({ ...previous, end: Math.min(e.at, previous.start + cap), estimated: true, live: false });
      active.set(e.deviceId, { id: e.id, app: e.app, deviceId: e.deviceId, start: e.at });
    } else if (previous?.app === e.app) {
      done.push({ ...previous, end: Math.min(e.at, previous.start + cap), estimated: e.at - previous.start > cap, live: false }); active.delete(e.deviceId);
    }
  }
  for (const s of active.values()) done.push({ ...s, end: Math.min(now, s.start + cap), estimated: true, live: now < s.start + cap });
  return done.filter(s => s.end >= s.start).map(s => ({ ...s, minutes: Math.max(0, (s.end - s.start) / 60000) }));
}
export function dailyAppMinutes(sessions, app, deviceId, cfg, now) {
  const day = localClock(now, cfg.timeZone).day; let total = 0;
  for (const s of sessions.filter(s => s.app === app && s.deviceId === deviceId)) {
    let t = s.start;
    while (t < s.end) {
      const clock = localClock(t, cfg.timeZone);
      const untilMidnight = (1440 - clock.minute) * 60000 - (t % 60000);
      const end = Math.min(s.end, t + untilMidnight, (Math.floor(t / 3600000) + 1) * 3600000);
      if (clock.day === day) total += (end - t) / 60000;
      t = end;
    }
  }
  return total;
}
