import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { atomicJSON, atomicText, readJSON, StateStore } from './storage.mjs';
import { normalizeConfig, merge, publicConfig, VERSION } from './config.mjs';
import { newState, validateState, projectState, observeUser, applySettlement, calibrate, addJournal, localClock } from './emotion-engine.mjs';
import { settleEmotion, reportExemption } from './emotion-settlement.mjs';
import { pickCandidate, reserveTrigger, acceptTrigger, triggerInstructions } from './proactive-policy.mjs';
import { ACTIVE, latestUser, completedRounds } from './aru-client.mjs';
import { normalizePhoneEvent, ingestPhoneEvent, phoneSessions } from './phone-events.mjs';
import { phoneDecision } from './phone-policy.mjs';
import { contextSummary } from './context-summary.mjs';
import { computePulse } from './pulse.mjs';
import { diagnoseModel } from './model-diagnostics.mjs';
import { upgradeToFive } from './five-dimension-migration.mjs';
import { settingsPageHTML, heartPageHTML } from './settings-page.mjs';

class MemoryStore {
  constructor(value) { this.value = value; this.tail = Promise.resolve(); }
  read() { return structuredClone(this.value); }
  update(fn) { const job = this.tail.then(async () => { this.value = await fn(this.read()); return this.read(); }); this.tail = job.catch(() => {}); return job; }
  idle() { return this.tail; }
}
export class FusionRuntime {
  constructor({ directory, aru = null, demo = false, memory = false, observeOnly = false, clock = () => Date.now(), settlement = settleEmotion, log = console.log }) {
    if (memory && !demo) throw new Error('内存运行只适用于演示模式');
    this.memory = memory; this.observeOnly = observeOnly;
    this.directory = directory; this.aru = aru; this.demo = demo; this.baseClock = clock; this.offset = 0; this.clock = () => this.baseClock() + this.offset;
    if (!memory) upgradeToFive(directory);
    this.cfg = normalizeConfig(memory ? {} : readJSON(join(directory, 'config.json'), {}));
    if (!memory) atomicJSON(join(directory, 'config.json'), this.cfg);
    this.store = memory ? new MemoryStore(newState(this.cfg, this.clock())) : new StateStore(join(directory, 'state.json'), () => newState(this.cfg, this.clock()), validateState);
    this.secrets = (memory ? null : readJSON(join(directory, 'secrets.json'))) || { adminToken: randomBytes(32).toString('hex'), devices: {} };
    this.persistSecrets();
    this.settlement = settlement; this.log = log; this.queue = []; this.queued = new Set(); this.cache = new Map(); this.worker = null; this.running = false;
    this.status = { mode: demo ? 'demo' : observeOnly ? 'observe' : 'live', collaboratorName: aru?.credentials?.collaboratorName || (demo ? '演示协作者' : ''), hostConnected: false, lastError: '', lastScanAt: null, contextAdapter: '外部变量 /api/context（需在 Aru 中接入）' };
    this.lastCheckpoint = this.clock(); this.lastPageRead = 0; this.lastPagePublish = 0; this.ready = false; this.tickPromise = null;
  }
  snapshot() {
    const now = this.clock(), st = projectState(this.store.read(), this.cfg, now);
    const selected = pickCandidate(st, this.cfg, now);
    return {
      version: VERSION, demo: this.demo, now, status: { ...this.status }, config: publicConfig(this.cfg),
      drives: st.drives, emotion: st.emotion, axes: st.axes, pulse: computePulse(st, now),
      lastSettlement: st.lastSettlement, lastUser: st.lastUser ? { at: st.lastUser.at } : null,
      journal: st.journal.slice(-160), chain: st.chain.count,
      delivery: { daily: st.delivery.daily.day === localClock(now, this.cfg.timeZone).day ? st.delivery.daily : { day: localClock(now, this.cfg.timeZone).day, count: 0 }, pending: st.delivery.pending ? { status: st.delivery.pending.status, at: st.delivery.pending.at } : null, reason: this.observeOnly ? '观察模式：不创建页面、不运行主动约定' : selected.reason || '满足触发条件', nextAt: selected.nextAt || null },
      phone: { devices: st.phone.devices, sessions: phoneSessions(st, this.cfg, now).slice(-30), exemptions: st.phone.exemptions.filter(e => e.until > now) },
    };
  }
  async applyConfig(patch, savedAt = this.clock()) {
    const now = this.clock(), next = normalizeConfig(merge(this.cfg, patch));
    await this.store.update(s => {
      const st = projectState(s, this.cfg, now); st.epoch++; st.revision++; st.pageSavedAt = savedAt;
      if (st.delivery.pending?.status === 'reserved') st.delivery.pending = null;
      return st;
    });
    if (!this.memory) atomicJSON(join(this.directory, 'config.json'), next); this.cfg = next;
    this.log('已应用融合伴侣设置'); return this.snapshot();
  }
  action(action) {
    const job = (this.actionTail || Promise.resolve()).then(() => this._action(action));
    this.actionTail = job.catch(() => {}); return job;
  }
  async _action(action) {
    if (!action || typeof action.id !== 'string' || action.id.length > 120) throw new Error('操作 ID 无效');
    const already = this.store.read().processedActions.includes(action.id);
    if (already) return this.snapshot();
    const now = this.clock();
    const mark = async () => { await this.store.update(s => { s.processedActions = [...s.processedActions, action.id].slice(-500); return s; }); return this.snapshot(); };
    if (action.kind === 'pause') { await this.applyConfig({ simulation: { paused: action.paused !== false } }); return mark(); }
    if (action.kind === 'defaults') {
      const { DEFAULT_CONFIG } = await import('./config.mjs');
      await this.applyConfig(publicConfig(DEFAULT_CONFIG)); return mark();
    }
    if (action.kind === 'demo.advance') {
      if (!this.demo) throw new Error('只有演示模式允许快进');
      const minutes = Number(action.minutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) throw new Error('快进时间无效');
      this.offset += minutes * 60000; await this.tick(); return mark();
    }
    await this.store.update(s => {
      if (s.processedActions.includes(action.id)) return s;
      let st = s;
      if (action.kind === 'calibrate') st = calibrate(s, action.values || {}, this.cfg, now);
      else if (action.kind === 'release-pending') {
        // Explicit operator recovery after checking Host; never automatic after a timeout.
        if (action.confirmedNotSent !== true) throw new Error('请先核对 Aru 中确实未发送');
        st.delivery.pending = null; st.delivery.retryAt = now + 30000;
      } else throw new Error('不支持的操作');
      st.processedActions = [...st.processedActions, action.id].slice(-500); return st;
    });
    return this.snapshot();
  }
  enqueue(event) {
    if (this.queued.has(event.id) || this.store.read().settledIds.includes(event.id)) return;
    this.queued.add(event.id); this.queue.push({ ...event, epoch: this.store.read().epoch });
    if (!this.worker) this.worker = this.drain().finally(() => { this.worker = null; if (this.queue.length) this.enqueueDrain(); });
  }
  enqueueDrain() { if (!this.worker && this.queue.length) this.worker = this.drain().finally(() => { this.worker = null; }); }
  async drain() {
    while (this.queue.length) {
      const event = this.queue.shift();
      try {
        const before = this.store.read();
        if (this.cfg.simulation.paused || event.epoch !== before.epoch) {
          await this.store.update(s => { s.settledIds = [...s.settledIds, event.id].slice(-2000); return s; }); continue;
        }
        const cfg = this.cfg;
        const result = await this.settlement(projectState(before, cfg, this.clock()), event, cfg);
        await this.store.update(s => {
          const st = applySettlement(s, result, event, this.cfg, this.clock());
          if (event.epoch === s.epoch && !this.cfg.simulation.paused) {
            const exemption = reportExemption(event.user, this.cfg, this.clock());
            if (exemption) st.phone.exemptions = [...st.phone.exemptions.filter(e => e.until > this.clock()), exemption].slice(-50);
          }
          return st;
        });
      } catch (e) { this.status.lastError = '后台结算失败，主循环继续运行'; this.log(this.status.lastError); }
      finally { this.queued.delete(event.id); }
    }
  }
  async waitForSettlements() { while (this.worker) await this.worker; await this.store.idle(); }
  async scan() {
    const inventory = await this.aru.conversations();
    const metas = (inventory.conversations || []).filter(c => !c.archivedAt).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
    const results = await Promise.allSettled(metas.map(async meta => {
      let hit = this.cache.get(meta.conversationId);
      if (!hit || hit.updatedAt !== meta.updatedAt || ACTIVE.has(meta.activeTurn?.state)) {
        hit = { updatedAt: meta.updatedAt, data: await this.aru.conversation(meta.conversationId) };
        this.cache.set(meta.conversationId, hit);
      }
      return { meta, data: hit.data };
    }));
    const records = [], rounds = [];
    for (const r of results) if (r.status === 'fulfilled') records.push(r.value); else throw r.reason;
    const before = this.store.read();
    const users = records.map(({ meta, data }) => {
      const user = latestUser(data);
      return user ? { messageId: user.messageId, conversationId: meta.conversationId, at: Number(user.createdAt) || this.clock() } : null;
    }).filter(Boolean).sort((a, b) => b.at - a.at);
    const newest = users[0];
    const now = this.clock();
    let changed = false;
    for (const { meta, data } of records) {
      const id = meta.conversationId, known = before.conversations[id];
      const completed = completedRounds(data);
      if (!known) {
        changed = true;
        before.conversations[id] = { primedAt: now, updatedAt: meta.updatedAt };
        // Old finished history is a baseline, not a burst of chargeable model calls.
        before.settledIds = [...before.settledIds, ...completed.filter(e => e.at < before.since).map(e => e.id)].slice(-2000);
        for (const event of completed.filter(e => e.at >= before.since)) rounds.push({ ...event, conversationId: id });
      } else for (const event of completed) if (!before.settledIds.includes(event.id)) rounds.push({ ...event, conversationId: id });
    }
    if (newest && before.lastUser?.messageId !== newest.messageId && (!before.lastUser || newest.at >= before.lastUser.at)) {
      changed = true;
      const observedAt = newest.at >= before.since ? now : before.since;
      Object.assign(before, observeUser(before, newest, this.cfg, observedAt));
    }
    if (changed) await this.store.update(current => {
      // Merge only observer-owned fields, not an old copy of the full emotion state.
      current.conversations = { ...current.conversations, ...before.conversations };
      current.settledIds = [...new Set([...current.settledIds, ...before.settledIds])].slice(-2000);
      if (newest && current.lastUser?.messageId !== newest.messageId && (!current.lastUser || newest.at >= current.lastUser.at)) {
        if (!current.lastUser && newest.at < current.since) {
          current.lastUser = newest; current.chain.anchorUserId = newest.messageId; return current;
        }
        return observeUser(current, newest, this.cfg, now);
      }
      return current;
    });
    for (const event of rounds.sort((a, b) => a.at - b.at)) this.enqueue(event);
    this.status.hostConnected = true; this.status.lastScanAt = now; this.status.lastError = '';
  }
  async ensureReady() {
    if (this.ready) return;
    const st = this.store.read();
    const ruleId = await this.aru.ensureRule(st.rules.emotion);
    const dashboard = await this.aru.ensureSurface(st.surfaces.dashboard, '心智面板·融合版', heartPageHTML('aru'));
    const settings = await this.aru.ensureSurface(st.surfaces.settings, '伴侣设置·融合版', settingsPageHTML('aru'));
    await this.store.update(s => { s.rules.emotion = ruleId; s.surfaces = { dashboard, settings }; return s; });
    this.ready = true;
  }
  async readPages() {
    for (const id of Object.values(this.store.read().surfaces)) {
      const surface = await this.aru.surface(id);
      let page = {}; try { page = JSON.parse(surface.stateJSON || '{}'); } catch {}
      if (page.settings && Number(page.savedAt) > this.store.read().pageSavedAt) await this.applyConfig(page.settings, Number(page.savedAt));
      const events = await this.aru.surfaceEvents(id);
      for (const e of (events.events || []).filter(e => e.sequence > (this.store.read().pageSequences[id] || 0))) {
        try {
          if (e.type === 'companion.action') await this.action(e.payload);
          if (e.type === 'settings' && e.payload?.settings && Number(e.payload.savedAt) > this.store.read().pageSavedAt)
            await this.applyConfig(e.payload.settings, Number(e.payload.savedAt));
        } catch { this.log('页面操作未通过校验'); }
        await this.store.update(s => { s.pageSequences[id] = e.sequence; return s; });
      }
    }
  }
  async publishTelemetry() {
    const snap = this.snapshot();
    for (const id of Object.values(this.store.read().surfaces)) {
      await this.aru.surfaceState(id, previous => ({
        ...previous, schemaVersion: 3, telemetry: snap,
        // Never replace a phone save that this process has not applied yet.
        settings: Number(previous.savedAt) > this.store.read().pageSavedAt ? previous.settings : publicConfig(this.cfg),
        savedAt: Math.max(Number(previous.savedAt) || 0, this.store.read().pageSavedAt),
      }));
    }
  }
  async reconcile() {
    const p = this.store.read().delivery.pending;
    if (!p) return;
    if (p.status === 'reserved') {
      await this.store.update(s => { if (s.delivery.pending?.id === p.id) s.delivery.pending = null; return s; }); return;
    }
    const data = await this.aru.conversation(p.conversationId, true);
    const messages = data.messages || [];
    const index = messages.findIndex(m => m.role === 'system' && String(m.content).includes('[伴侣事件:' + p.id + ']'));
    const ruleId = this.store.read().rules.emotion;
    const turn = data.activeTurn;
    const matchingTurn = turn?.source === 'proactive' && turn.ruleId === ruleId && turn.createdAt >= (p.requestedAt || p.at);
    const replyId = p.assistantMessageId || (matchingTurn ? turn.assistantMessageId : null);
    if (index >= 0 || replyId) {
      const reply = replyId ? messages.find(m => m.messageId === replyId && m.role === 'assistant')
        : messages.slice(index + 1).find(m => m.role === 'assistant');
      await this.store.update(s => {
        if (s.delivery.pending?.id !== p.id) return s;
        if (reply?.messageId) s.delivery.pending.assistantMessageId = reply.messageId;
        acceptTrigger(s, this.cfg, p.requestedAt || this.clock());
        if (reply && ['completed', 'failed', 'cancelled', 'interrupted'].includes(reply.status)) {
          // Remove only an older version's misclassified copy of this same
          // proactive reply. It must never look like a fresh user response.
          s.journal = s.journal.filter(e => !(e.type === 'dialogue' && e.id === reply.messageId));
          addJournal(s, { id: 'sent:' + p.id, type: 'proactive', at: this.clock(), assistant: String(reply.content || '').slice(0, 300),
            reason: reply.status === 'completed' ? 'Aru 原生主动回合完成' : '主动回合已结束：' + reply.status, innerNote: '', source: 'aru', drives: { ...projectState(s, this.cfg, this.clock()).drives } }, this.cfg, this.clock());
          s.delivery.pending = null;
        }
        return s;
      });
    } else {
      const init = await this.aru.initiative(), rule = init.rules?.find(r => r.ruleId === ruleId);
      // A user can replace activeTurn before the next observer poll. The
      // native rule's durable outcome still confirms this exact instruction
      // marker; never associate an unrelated assistant message by timing alone.
      const sameAttempt = rule?.instructions?.includes('[伴侣事件:' + p.id + ']') && rule.lastAttemptAt >= (p.requestedAt || p.at);
      if (sameAttempt && !rule.runningAt && !rule.lastFailure && rule.lastDeliveredAt >= (p.requestedAt || p.at)) await this.store.update(s => {
        if (s.delivery.pending?.id !== p.id) return s;
        acceptTrigger(s, this.cfg, rule.lastAttemptAt);
        addJournal(s, { id: 'sent:' + p.id, type: 'proactive', at: rule.lastDeliveredAt, assistant: '',
          reason: 'Aru 已确认主动回合完成；内容可在原对话中查看', innerNote: '', source: 'aru', drives: { ...projectState(s, this.cfg, this.clock()).drives } }, this.cfg, this.clock());
        s.delivery.pending = null; return s;
      });
      else if (rule?.lastFailure && rule.lastAttemptAt >= (p.requestedAt || p.at)) await this.store.update(s => {
        if (s.delivery.pending?.id === p.id) { s.delivery.pending = null; s.delivery.retryAt = this.clock() + 30000; } return s;
      });
      else if (this.clock() - p.at > 60000) this.status.lastError = '主动请求结果待核对；为避免重复，暂不再次发送';
    }
  }
  async maybeTrigger() {
    if (this.observeOnly) return;
    const cfg = this.cfg, now = this.clock(), selected = pickCandidate(projectState(this.store.read(), cfg, now), cfg, now);
    if (!selected.allowed || this.worker || this.queue.length) return;
    const user = this.store.read().lastUser;
    const data = await this.aru.conversation(user.conversationId);
    const actualUser = latestUser(data);
    if (ACTIVE.has(data.activeTurn?.state)) return;
    if (actualUser?.messageId !== user.messageId) {
      if (actualUser) await this.store.update(s => observeUser(s, { conversationId: user.conversationId, messageId: actualUser.messageId, at: actualUser.createdAt }, this.cfg, now));
      return;
    }
    await this.store.update(s => {
      const current = pickCandidate(projectState(s, this.cfg, now), this.cfg, now);
      if (!current.allowed || s.lastUser.messageId !== user.messageId) return s;
      return reserveTrigger(s, current.candidate, this.cfg, now);
    });
    const p = this.store.read().delivery.pending;
    if (!p || p.status !== 'reserved' || p.userId !== user.messageId) return;
    await this.store.update(s => { s.delivery.pending.status = 'requested'; s.delivery.pending.requestedAt = this.clock(); return s; });
    try {
      const snapshot = projectState(this.store.read(), cfg, now);
      const rule = await this.aru.fire(snapshot.rules.emotion, p.conversationId, triggerInstructions(p, snapshot, cfg, now), cfg.delivery.phoneNotify);
      if (rule.runningAt || rule.lastDeliveredAt >= (p.requestedAt || p.at)) await this.store.update(s => {
        if (s.delivery.pending?.id === p.id) acceptTrigger(s, this.cfg, this.clock()); return s;
      });
      await this.reconcile();
    } catch (e) {
      await this.store.update(s => {
        if (s.delivery.pending?.id !== p.id) return s;
        if (e.status && e.status < 500) { s.delivery.pending = null; s.delivery.retryAt = this.clock() + 30000; }
        else s.delivery.pending.status = 'unknown';
        return s;
      });
      this.status.lastError = '主动消息请求未确认，正在核对'; this.log(this.status.lastError);
    }
  }
  async _tick() {
    if (!this.aru) return;
    try {
      await this.scan();
      if (!this.observeOnly) { await this.ensureReady(); await this.reconcile(); }
      if (!this.observeOnly && this.clock() - this.lastPageRead >= 5000) { this.lastPageRead = this.clock(); await this.readPages(); }
      await this.maybeTrigger();
      if (!this.observeOnly && this.clock() - this.lastPagePublish >= 15000) { this.lastPagePublish = this.clock(); await this.publishTelemetry(); }
      if (this.clock() - this.lastCheckpoint >= this.cfg.simulation.checkpointMinutes * 60000) {
        await this.store.update(s => projectState(s, this.cfg, this.clock())); this.lastCheckpoint = this.clock();
      }
    } catch (e) {
      this.status.hostConnected = false; this.status.lastError = e.status === 401 ? 'Aru 配对凭证已失效，请重新配对' : '暂时无法连接或同步 Aru Host，稍后重试';
      if (e.status === 404) this.ready = false;
    }
  }
  tick() {
    if (!this.tickPromise) this.tickPromise = this._tick().finally(() => { this.tickPromise = null; });
    return this.tickPromise;
  }
  async receivePhone(body, deviceId) {
    const now = this.clock(), event = normalizePhoneEvent(body, deviceId, now);
    let duplicate = false;
    await this.store.update(s => { const result = ingestPhoneEvent(s, event, this.cfg, now); duplicate = result.duplicate; return result.state; });
    const decision = phoneDecision(projectState(this.store.read(), this.cfg, now), this.cfg, now, { deviceId, fresh: now - event.at < 30000 && event.kind === 'app.opened' });
    // Old/replayed events update history only, not current handset actions.
    if (duplicate || now - event.at > 30000) return { ok: true, duplicate, action: 'PASS', reason: '历史或重复事件已记录', spokenText: '' };
    return { ok: true, duplicate, ...decision, candidate: undefined };
  }
  createDevice(name) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    this.secrets.devices[id] = { name: String(name || '我的 iPhone').slice(0, 40), token, createdAt: this.clock() };
    this.persistSecrets();
    return { deviceId: id, token, name: this.secrets.devices[id].name };
  }
  revokeDevice(id) {
    delete this.secrets.devices[id]; this.persistSecrets();
  }
  persistSecrets() { if (!this.memory) atomicJSON(join(this.directory, 'secrets.json'), this.secrets); }
  async setModelKey(key) {
    if (typeof key !== 'string' || key.length > 2000 || /[\r\n]/.test(key)) throw new Error('密钥格式无效');
    if (this.memory) throw new Error('内存演示不保存真实模型密钥');
    const file = join(this.directory, 'model-key.txt');
    atomicText(file, key.trim());
    await this.applyConfig({ settlement: { apiKeyFile: key.trim() ? file : '' } });
    return { ok: true, configured: !!key.trim() };
  }
  async testModel() {
    if (this.modelTest) return this.modelTest;
    this.modelTest = diagnoseModel(this.cfg).finally(() => { this.modelTest = null; });
    return this.modelTest;
  }
  async start() { this.running = true; await this.tick(); this.timer = setInterval(() => { void this.tick(); }, 3000); }
  async close() { this.running = false; clearInterval(this.timer); await this.tickPromise; await this.waitForSettlements(); await this.store.idle(); }
  summary() { return contextSummary(projectState(this.store.read(), this.cfg, this.clock()), this.cfg, this.clock()); }
}
