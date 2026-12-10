import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { heartPageHTML } from './ui.mjs';

// This adapter is a demo transport. It uses the actual pure engine modules below;
// it does not connect to Host, read credentials, or pretend to be an installed service.
function offlineTransport() {
  let cfg = normalizeConfig({}), offset = 0, state;
  const now = () => Date.now() + offset;
  try {
    const saved = JSON.parse(localStorage.getItem('aruFusionOfflineV1') || 'null');
    if ([2, 3].includes(saved?.state?.schemaVersion)) {
      if (saved.state.schemaVersion === 2 && !localStorage.getItem('aruFusionOfflineV2Backup')) localStorage.setItem('aruFusionOfflineV2Backup', JSON.stringify(saved));
      state = validateState(saved.state); cfg = normalizeConfig(saved.config); offset = saved.offset || 0;
    }
  } catch {}
  state ||= newState(cfg, now());
  function save() { try { localStorage.setItem('aruFusionOfflineV1', JSON.stringify({ state, config: cfg, offset })); } catch {} }
  function round(user, assistant) {
    const at = now(), id = randomUUID(), uid = randomUUID();
    state = observeUser(state, { messageId: uid, conversationId: 'offline-demo', at }, cfg, at);
    const event = { id, at, user, assistant, epoch: state.epoch };
    state = applySettlement(state, fallbackSettlement(event, cfg), event, cfg, at);
    const exemption = reportExemption(user, cfg, at);
    if (exemption) state.phone.exemptions.push(exemption);
    save(); return { id };
  }
  if (!state.journal.length) round('我有点想你了。', '我在。慢慢说，不着急。');
  function tick() {
    const at = now(), projected = projectState(state, cfg, at);
    const pick = pickCandidate(projected, cfg, at);
    if (pick.allowed) {
      state = reserveTrigger(projected, pick.candidate, cfg, at);
      acceptTrigger(state, cfg, at); state.delivery.pending = null;
      addJournal(state, { id: randomUUID(), type: 'proactive', at, assistant: '【演示】刚刚想起你了。忙完了，回来聊两句吧。', reason: '演示调度达到阈值；没有向真实 Aru 发送', innerNote: '', source: 'demo', drives: { ...state.drives } }, cfg, at);
      save();
    }
  }
  function snapshot() {
    tick(); const at = now(), st = projectState(state, cfg, at), selected = pickCandidate(st, cfg, at);
    return { version: VERSION, demo: true, now: at, status: { mode: 'offline-demo', hostConnected: false, lastError: '' }, config: publicConfig(cfg),
      drives: st.drives, emotion: st.emotion, axes: st.axes, pulse: computePulse(st, at), lastSettlement: st.lastSettlement, lastUser: st.lastUser,
      journal: st.journal.slice(-160), chain: st.chain.count,
      delivery: { daily: st.delivery.daily, pending: null, reason: selected.reason || '达到触发条件', nextAt: selected.nextAt || null },
      phone: { devices: st.phone.devices, sessions: phoneSessions(st, cfg, at).slice(-30), exemptions: st.phone.exemptions.filter(e => e.until > at) } };
  }
  window.aruOfflineAPI = async (path, method, body = {}) => {
    if (path === '/api/state') return snapshot();
    if (path === '/api/config') { state = projectState(state, cfg, now()); state.epoch++; cfg = normalizeConfig(merge(cfg, body)); save(); return snapshot(); }
    if (path === '/api/action') {
      if (body.kind === 'demo.advance') offset += Math.max(0, Math.min(1440, Number(body.minutes) || 0)) * 60000;
      else if (body.kind === 'pause') { state = projectState(state, cfg, now()); state.epoch++; cfg.simulation.paused = body.paused !== false; }
      else if (body.kind === 'calibrate') state = calibrate(state, body.values || {}, cfg, now());
      else if (body.kind !== 'release-pending') throw new Error('不支持的演示操作');
      save(); return snapshot();
    }
    if (path === '/api/demo/message') {
      const user = String(body.user || '').trim().slice(0, 3000); if (!user) throw new Error('请输入一句话');
      const assistant = /学习|工作|查资料/.test(user) ? '好，你去忙正事。我记得你说过了。' : /晚安|睡/.test(user) ? '好，休息吧。醒了再找我。' : '嗯，我听见了。过来陪你待一会儿。';
      round(user, assistant); return { snapshot: snapshot(), reply: assistant };
    }
    if (path === '/api/demo/phone') {
      const event = normalizePhoneEvent({ eventId: randomUUID(), kind: 'app.opened', app: '小红书', at: now() - 45 * 60000 }, 'demo-phone', now());
      state = ingestPhoneEvent(state, event, cfg, now()).state; save();
      return { snapshot: snapshot(), decision: phoneDecision(state, cfg, now()) };
    }
    if (path === '/api/devices') return { deviceId: 'offline-demo-device', token: 'DEMO_ONLY_NOT_A_REAL_DEVICE_TOKEN', name: '演示 iPhone' };
    throw new Error('离线演示不支持此接口');
  };
}
export function standalonePreview() {
  const root = dirname(fileURLToPath(import.meta.url));
  const modules = ['dimensions.mjs', 'config.mjs', 'emotion-engine.mjs', 'emotion-settlement.mjs', 'pulse.mjs', 'phone-events.mjs', 'phone-policy.mjs', 'proactive-policy.mjs'];
  const sources = modules.map(file => readFileSync(join(root, file), 'utf8').replace(/^import .*;\s*$/gm, '').replace(/^export /gm, '').replace(/^const configDigest = .*;$/gm, ''));
  const prelude = "const randomUUID = () => window.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2);\n";
  const script = prelude + sources.join('\n') + '\n(' + offlineTransport.toString() + ')();';
  return heartPageHTML('offline').replace('<script>', '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script><script>');
}
export function writeStandalonePreview(file) {
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, standalonePreview()); return file;
}
