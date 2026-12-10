import { createHash } from 'node:crypto';
import { DIMENSIONS, DRIVE_KEYS, clamp } from './dimensions.mjs';

export const VERSION = '0.2.0-preview';
export const DEFAULT_CONFIG = {
  schemaVersion: 3,
  timeZone: 'Asia/Shanghai',
  drives: Object.fromEntries(DRIVE_KEYS.map(k => [k, { ...DIMENSIONS[k], enabled: true }])),
  simulation: { paused: false, checkpointMinutes: 15, fermentPerHour: 2, fermentMinutes: 60, fermentMax: 5 },
  proactive: { enabled: true, normalCooldownSec: 3600, fullCooldownSec: 1800, maxConsecutive: 3, dailyLimit: 8 },
  quietHours: { enabled: true, start: '01:00', end: '08:30' },
  night: { start: '23:00', end: '08:30' },
  delivery: { phoneNotify: true },
  settlement: {
    enabled: true, baseUrl: '', model: '', apiKeyEnv: 'ARU_EMOTION_API_KEY', apiKeyFile: '',
    responseFormat: 'json_schema', timeoutMs: 8000, maxContextMessages: 12, maxContextChars: 10000, maxDelta: 15,
  },
  phone: {
    enabled: true, mode: 'normal', graceMinutes: 8, maxSessionMinutes: 90, reminderGapMinutes: 30,
    strictMode: false, speech: true,
    apps: [
      { name: '小红书', category: 'leisure', singleMinutes: 30, dailyMinutes: 90 },
      { name: '抖音', category: 'leisure', singleMinutes: 30, dailyMinutes: 60 },
      { name: '哔哩哔哩', category: 'leisure', singleMinutes: 45, dailyMinutes: 90 },
      { name: 'GPT', category: 'work', singleMinutes: 0, dailyMinutes: 0 },
      { name: 'ChatGPT', category: 'work', singleMinutes: 0, dailyMinutes: 0 },
      { name: 'Notion', category: 'work', singleMinutes: 0, dailyMinutes: 0 },
      { name: '扇贝单词', category: 'study', singleMinutes: 0, dailyMinutes: 0 },
    ],
  },
  panel: { animation: true, historyDays: 30, maxEntries: 1000 },
  server: { host: '127.0.0.1', port: 18190 },
};
const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
export function merge(base, extra) {
  const out = structuredClone(base);
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return out;
  for (const [k, v] of Object.entries(extra)) {
    if (unsafe.has(k)) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v)
      ? merge(out[k] && typeof out[k] === 'object' ? out[k] : {}, v) : structuredClone(v);
  }
  return out;
}
const numeric = (v, fallback, min, max) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
const bool = (v, fallback) => typeof v === 'boolean' ? v : fallback;
const text = (v, fallback = '', max = 300) => typeof v === 'string' ? v.trim().slice(0, max) : fallback;
export const validTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function normalizeConfig(input = {}) {
  const c = merge(DEFAULT_CONFIG, input), d = DEFAULT_CONFIG;
  for (const [key, value] of Object.entries(d)) if (value && typeof value === 'object' && !Array.isArray(value) && (!c[key] || typeof c[key] !== 'object' || Array.isArray(c[key]))) c[key] = structuredClone(value);
  const out = structuredClone(d);
  try { new Intl.DateTimeFormat('en', { timeZone: c.timeZone }).format(); out.timeZone = c.timeZone; } catch {}
  for (const k of DRIVE_KEYS) {
    const v = c.drives?.[k] || {}, def = d.drives[k];
    out.drives[k] = {
      name: def.name, enabled: bool(v.enabled, true), canInitiate: bool(v.canInitiate, def.canInitiate),
      baseline: numeric(v.baseline, def.baseline, 0, 100), threshold: numeric(v.threshold, def.threshold, 0, 100),
      growthPerHour: numeric(v.growthPerHour, def.growthPerHour, 0, 600),
      decayHalfLifeHours: numeric(v.decayHalfLifeHours, def.decayHalfLifeHours, 0, 720),
      silenceAfterMinutes: numeric(v.silenceAfterMinutes, def.silenceAfterMinutes, 0, 10080),
      naturalCeiling: numeric(v.naturalCeiling, def.naturalCeiling, 0, 100),
      nightMultiplier: numeric(v.nightMultiplier, def.nightMultiplier, 0, 2),
    };
  }
  out.simulation = { paused: bool(c.simulation.paused, false), checkpointMinutes: numeric(c.simulation.checkpointMinutes, 15, 5, 60),
    fermentPerHour: numeric(c.simulation.fermentPerHour, 2, 0, 10), fermentMinutes: numeric(c.simulation.fermentMinutes, 60, 0, 180), fermentMax: numeric(c.simulation.fermentMax, 5, 0, 15) };
  out.proactive = { enabled: bool(c.proactive.enabled, true), normalCooldownSec: numeric(c.proactive.normalCooldownSec, 3600, 10, 86400),
    fullCooldownSec: numeric(c.proactive.fullCooldownSec, 1800, 10, 86400), maxConsecutive: Math.floor(numeric(c.proactive.maxConsecutive, 3, 0, 50)), dailyLimit: Math.floor(numeric(c.proactive.dailyLimit, 8, 0, 100)) };
  out.proactive.fullCooldownSec = Math.min(out.proactive.normalCooldownSec, out.proactive.fullCooldownSec);
  for (const k of ['quietHours', 'night']) {
    out[k] = { ...(k === 'quietHours' ? { enabled: bool(c[k].enabled, true) } : {}),
      start: validTime(c[k].start) ? c[k].start : d[k].start, end: validTime(c[k].end) ? c[k].end : d[k].end };
  }
  out.delivery.phoneNotify = bool(c.delivery.phoneNotify, true);
  out.settlement = {
    enabled: bool(c.settlement.enabled, true), baseUrl: text(c.settlement.baseUrl), model: text(c.settlement.model),
    apiKeyEnv: /^[A-Za-z_]\w{0,99}$/.test(c.settlement.apiKeyEnv) ? c.settlement.apiKeyEnv : d.settlement.apiKeyEnv,
    apiKeyFile: text(c.settlement.apiKeyFile, '', 1000),
    responseFormat: c.settlement.responseFormat === 'json_object' ? 'json_object' : 'json_schema',
    timeoutMs: numeric(c.settlement.timeoutMs, 8000, 500, 30000), maxContextMessages: Math.floor(numeric(c.settlement.maxContextMessages, 12, 2, 30)),
    maxContextChars: Math.floor(numeric(c.settlement.maxContextChars, 10000, 1000, 30000)), maxDelta: numeric(c.settlement.maxDelta, 15, 1, 30),
  };
  out.phone = { enabled: bool(c.phone.enabled, true), mode: ['normal', 'study', 'work', 'rest', 'paused'].includes(c.phone.mode) ? c.phone.mode : 'normal',
    graceMinutes: numeric(c.phone.graceMinutes, 8, 0, 120), maxSessionMinutes: numeric(c.phone.maxSessionMinutes, 90, 5, 240),
    reminderGapMinutes: numeric(c.phone.reminderGapMinutes, 30, 5, 180), strictMode: bool(c.phone.strictMode, false), speech: bool(c.phone.speech, true),
    apps: (Array.isArray(c.phone.apps) ? c.phone.apps : d.phone.apps).slice(0, 50).filter(v => v && typeof v === 'object' && text(v.name)).map(v => ({
      name: text(v.name, '', 40), category: ['leisure', 'work', 'study', 'neutral'].includes(v.category) ? v.category : 'neutral',
      singleMinutes: numeric(v.singleMinutes, 30, 0, 1440), dailyMinutes: numeric(v.dailyMinutes, 90, 0, 1440),
    })),
  };
  out.panel = { animation: bool(c.panel.animation, true), historyDays: numeric(c.panel.historyDays, 30, 1, 90), maxEntries: Math.floor(numeric(c.panel.maxEntries, 1000, 50, 3000)) };
  out.server = { host: ['127.0.0.1', '::1', '0.0.0.0'].includes(c.server.host) ? c.server.host : '127.0.0.1', port: Math.floor(numeric(c.server.port, 18190, 0, 65535)) };
  return out;
}
export function publicConfig(cfg) {
  const c = structuredClone(cfg);
  delete c.settlement.apiKeyFile; delete c.settlement.apiKeyEnv; delete c.server;
  return c;
}
export const configDigest = cfg => createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0, 16);
