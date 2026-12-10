import { DIMENSIONS, DRIVE_KEYS, NEGATIVE, clamp, round } from './dimensions.mjs';

const HOUR = 3600000, MIN = 60000;
const formats = new Map();
export function localClock(now, zone = 'Asia/Shanghai') {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(formats.get(zone).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return { minute: Number(p.hour) * 60 + Number(p.minute), day: p.year + '-' + p.month + '-' + p.day };
}
export const hhmm = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export function inTimeRange(now, range, zone) {
  const m = localClock(now, zone).minute, a = hhmm(range.start), b = hhmm(range.end);
  return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b;
}
export const inQuietHours = (cfg, now = Date.now()) => cfg.quietHours.enabled && inTimeRange(now, cfg.quietHours, cfg.timeZone);
export function newState(cfg, now = Date.now()) {
  return {
    schemaVersion: 3, revision: 0, epoch: 0, since: now, anchorAt: now, silenceSince: now,
    drives: Object.fromEntries(DRIVE_KEYS.map(k => [k, cfg.drives[k].baseline])),
    emotion: { valence: 55, arousal: 30, label: '平静', cause: '', since: now },
    axes: { security: 60, confidence: 60, mood: 55 }, ferment: {}, reliefUntil: {},
    lastUser: null, lastSettlement: null, chain: { anchorUserId: null, count: 0 },
    delivery: { lastTriggeredAt: null, daily: { day: localClock(now, cfg.timeZone).day, count: 0 }, pending: null, retryAt: 0 },
    conversations: {}, settledIds: [], journal: [], rules: {}, surfaces: {}, pageSequences: {}, pageSavedAt: 0, processedActions: [],
    phone: { events: [], exemptions: [], notified: {}, devices: {}, lastCandidate: null },
  };
}
export function validateState(state) {
  if (![2, 3].includes(state?.schemaVersion) || !state.drives || !state.delivery || !Array.isArray(state.journal)) throw new Error('状态文件格式不兼容；请先使用 import-legacy 或备份检查');
  if (state.schemaVersion === 2) {
    state = structuredClone(state);
    const keep = value => Object.fromEntries(DRIVE_KEYS.filter(k => Object.hasOwn(value || {}, k)).map(k => [k, value[k]]));
    state.drives = keep(state.drives); state.ferment = keep(state.ferment); state.reliefUntil = keep(state.reliefUntil);
    if (state.lastSettlement) {
      state.lastSettlement.delta = keep(state.lastSettlement.delta);
      if (!DRIVE_KEYS.includes(state.lastSettlement.dominant)) state.lastSettlement.dominant = DRIVE_KEYS.slice().sort((a, b) => state.drives[b] - state.drives[a])[0];
    }
    state.schemaVersion = 3;
  }
  if (Object.keys(state.drives).length !== DRIVE_KEYS.length) throw new Error('当前状态必须只有五种敲门动机。');
  for (const k of DRIVE_KEYS) {
    if (typeof state.drives[k] !== 'number' || !Number.isFinite(state.drives[k])) throw new Error('状态维度损坏：' + k);
    state.drives[k] = clamp(state.drives[k]);
  }
  return state;
}
function segments(a, b, cfg, extra = []) {
  const out = []; let t = a;
  while (t < b) {
    const m = localClock(t, cfg.timeZone).minute;
    const bounds = [hhmm(cfg.night.start), hhmm(cfg.night.end)];
    let end = Math.min(b, (Math.floor(t / HOUR) + 1) * HOUR);
    for (const bound of bounds) {
      let distance = (bound - m + 1440) % 1440;
      if (distance === 0) distance = 1440;
      end = Math.min(end, t + distance * MIN - (t % MIN));
    }
    for (const x of extra) if (x > t && x < end) end = x;
    if (end <= t) end = Math.min(b, t + MIN);
    out.push([t, end]); t = end;
  }
  return out;
}
export function moodLabel(e) {
  if (e.valence >= 68 && e.arousal >= 50) return '雀跃';
  if (e.valence >= 65) return '安心';
  if (e.valence <= 38 && e.arousal >= 48) return '烦躁';
  if (e.valence <= 38) return '低落';
  if (e.arousal >= 65) return '紧绷';
  if (e.arousal <= 18) return '松弛';
  return '平静';
}
export function dominantOf(drives, cfg, eligible = false) {
  return DRIVE_KEYS.filter(k => cfg.drives[k].enabled && (!eligible || (cfg.drives[k].canInitiate && drives[k] >= cfg.drives[k].threshold)))
    .sort((a, b) => drives[b] - drives[a] || DRIVE_KEYS.indexOf(a) - DRIVE_KEYS.indexOf(b))[0] ?? null;
}
export function projectState(input, cfg, now = Date.now()) {
  const st = structuredClone(input), start = Number(st.anchorAt) || now;
  if (now <= start) return st;
  if (cfg.simulation.paused) { st.anchorAt = now; return st; }
  const silence = Number(st.silenceSince) || start;
  // All gates use absolute times; a checkpoint does not restart fermentation or grace periods.
  const extra = DRIVE_KEYS.flatMap(k => [silence + cfg.drives[k].silenceAfterMinutes * MIN, st.reliefUntil?.[k] || 0, st.ferment?.[k]?.until || 0]);
  for (const [a, b] of segments(start, now, cfg, extra)) {
    const hours = (b - a) / HOUR, night = inTimeRange(a, cfg.night, cfg.timeZone);
    for (const k of DRIVE_KEYS) {
      const d = cfg.drives[k]; if (!d.enabled) continue;
      let v = st.drives[k], growth = 0;
      const ready = a >= silence + d.silenceAfterMinutes * MIN && a >= (st.reliefUntil?.[k] || 0);
      if (ready) {
        if (NEGATIVE.has(k)) {
          const f = st.ferment?.[k];
          if (f && a < f.until && v > d.baseline && v < f.ceiling) growth = cfg.simulation.fermentPerHour;
        } else growth = d.growthPerHour * (night ? d.nightMultiplier : 1);
      }
      const decay = d.decayHalfLifeHours > 0 ? Math.LN2 / d.decayHalfLifeHours : 0;
      const eq = decay ? d.baseline + growth / decay : 0;
      let next = decay ? eq + (v - eq) * Math.exp(-decay * hours) : v + growth * hours;
      if (!NEGATIVE.has(k) && v > d.naturalCeiling && !decay) next = d.naturalCeiling + (v - d.naturalCeiling) * Math.pow(.5, hours / 12);
      if (NEGATIVE.has(k) && growth > 0) next = Math.min(next, st.ferment[k].ceiling);
      if (!NEGATIVE.has(k) && next > d.naturalCeiling && v <= d.naturalCeiling) next = d.naturalCeiling;
      st.drives[k] = clamp(next);
    }
    st.emotion.valence = 55 + (st.emotion.valence - 55) * Math.pow(.5, hours / 6);
    st.emotion.arousal = 30 + (st.emotion.arousal - 30) * Math.pow(.5, hours / 3);
    for (const [k, base] of Object.entries({ security: 60, confidence: 60, mood: 55 })) st.axes[k] = base + (st.axes[k] - base) * Math.pow(.5, hours / (24 * 14));
  }
  for (const k of DRIVE_KEYS) st.drives[k] = round(st.drives[k]);
  st.emotion.valence = round(clamp(st.emotion.valence)); st.emotion.arousal = round(clamp(st.emotion.arousal));
  const nextLabel = moodLabel(st.emotion);
  if (nextLabel !== st.emotion.label && now - st.emotion.since >= 10 * MIN) { st.emotion.label = nextLabel; st.emotion.since = now; }
  st.anchorAt = now; return st;
}
export function observeUser(input, user, cfg, now = Date.now()) {
  if (input.lastUser?.messageId === user.messageId) return input;
  const st = projectState(input, cfg, now);
  st.lastUser = { ...user }; st.silenceSince = now;
  st.chain = { anchorUserId: user.messageId, count: 0 };
  // A request already sent to Host must still be reconciled, but may never restart this old chain.
  if (st.delivery.pending) st.delivery.pending.superseded = true;
  st.revision++; return st;
}
export function addJournal(st, entry, cfg, now) {
  st.journal.push(entry);
  const cutoff = now - cfg.panel.historyDays * 86400000;
  st.journal = st.journal.filter(e => e.at >= cutoff).slice(-cfg.panel.maxEntries);
}
export function applySettlement(input, result, event, cfg, now = Date.now()) {
  const st = projectState(input, cfg, now);
  if (st.settledIds.includes(event.id)) return st;
  st.settledIds = [...st.settledIds, event.id].slice(-2000);
  if (cfg.simulation.paused || event.epoch !== st.epoch) return st;
  const applied = {};
  for (const k of DRIVE_KEYS) {
    const delta = cfg.drives[k].enabled ? result.delta[k] : 0;
    const before = st.drives[k];
    st.drives[k] = round(clamp(before + delta)); applied[k] = round(st.drives[k] - before);
    if (NEGATIVE.has(k) && applied[k] > 0) st.ferment[k] = { until: now + cfg.simulation.fermentMinutes * MIN, ceiling: Math.min(100, st.drives[k] + cfg.simulation.fermentMax) };
    if (applied[k] < -2) { st.reliefUntil[k] = now + 45 * MIN; delete st.ferment[k]; }
  }
  st.emotion.valence = clamp(st.emotion.valence + result.moodDelta.valence);
  st.emotion.arousal = clamp(st.emotion.arousal + result.moodDelta.arousal);
  st.emotion.cause = result.reason; st.emotion.label = moodLabel(st.emotion); st.emotion.since = now;
  st.lastSettlement = { ...result, delta: applied, dominant: dominantOf(st.drives, cfg), at: now, eventId: event.id };
  const entry = { id: event.id, type: 'dialogue', at: now, eventAt: event.at, user: event.user.slice(0, 300), assistant: event.assistant.slice(0, 300),
    drives: { ...st.drives }, delta: applied, mood: st.emotion.label, reason: result.reason, innerNote: result.innerNote, source: result.source,
    ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}), ...(result.usage ? { usage: result.usage } : {}) };
  addJournal(st, entry, cfg, now); st.revision++; return st;
}
export function calibrate(input, values, cfg, now = Date.now()) {
  const st = projectState(input, cfg, now);
  for (const k of DRIVE_KEYS) if (Object.hasOwn(values, k)) {
    if (typeof values[k] !== 'number' || !Number.isFinite(values[k])) throw new Error('校准必须是有限数字');
    st.drives[k] = clamp(values[k]);
  }
  st.epoch++; st.revision++; st.ferment = {}; st.anchorAt = now;
  st.lastSettlement = { at: now, reason: '手动校准', source: 'manual', delta: {}, innerNote: '', dominant: dominantOf(st.drives, cfg) };
  return st;
}
