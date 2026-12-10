import { randomUUID } from 'node:crypto';
export class DemoHost {
  constructor(clock = () => Date.now()) {
    this.clock = clock; this.rules = []; this.surfaces = new Map(); this.fired = [];
    this.conv = { conversationId: 'demo-conversation', updatedAt: clock() - 600000, messages: [], activeTurn: null };
    this.addRound('今天想找你待一会儿。', '我在。慢慢说，不着急。', clock() - 600000);
  }
  addRound(user, assistant, at) {
    const uid = 'user-' + randomUUID(), aid = 'assistant-' + randomUUID();
    this.conv.messages.push({ messageId: uid, role: 'user', status: 'completed', content: user, createdAt: at, updatedAt: at },
      { messageId: aid, role: 'assistant', status: 'completed', content: assistant, createdAt: at, updatedAt: at });
    this.conv.activeTurn = { source: 'client', state: 'completed', userMessageId: uid, assistantMessageId: aid, createdAt: at };
    this.conv.updatedAt = Math.max(at, this.conv.updatedAt + 1);
    return { id: aid, userMessageId: uid };
  }
  demoMessage(user, assistant) { return this.addRound(user, assistant, this.clock()); }
  async conversations() { return { conversations: [{ conversationId: this.conv.conversationId, updatedAt: this.conv.updatedAt, activeTurn: this.conv.activeTurn }] }; }
  async conversation() {
    const value = structuredClone(this.conv);
    value.messages = value.messages.map((m, position) => ({ ...m, position })).filter(m => m.role !== 'system');
    return value;
  }
  async initiative() { return { revision: 1 + this.fired.length, rules: structuredClone(this.rules) }; }
  async ensureRule(id) {
    if (this.rules.some(r => r.ruleId === id)) return id;
    const rule = { ruleId: 'demo-rule-' + randomUUID(), title: '情绪伴侣·融合版', enabled: false, lastAttemptAt: null, lastDeliveredAt: null };
    this.rules.push(rule); return rule.ruleId;
  }
  async fire(ruleId, conversationId, instructions) {
    const now = this.clock(), rule = this.rules.find(r => r.ruleId === ruleId);
    if (!rule) throw Object.assign(new Error('规则不存在'), { status: 404 });
    rule.instructions = instructions; rule.lastAttemptAt = now; rule.lastDeliveredAt = now; rule.runningAt = null;
    this.fired.push({ ruleId, conversationId, instructions, at: now });
    this.conv.messages.push({ messageId: 'system-' + randomUUID(), role: 'system', status: 'completed', content: instructions, createdAt: now, updatedAt: now },
      { messageId: 'proactive-' + randomUUID(), role: 'assistant', status: 'completed', content: '刚刚想起你了。忙完了，回来跟我说说今天吧。', createdAt: now, updatedAt: now });
    this.conv.activeTurn = { source: 'proactive', state: 'completed', ruleId, assistantMessageId: this.conv.messages.at(-1).messageId, createdAt: now };
    this.conv.updatedAt = Math.max(now, this.conv.updatedAt + 1);
    return structuredClone(rule);
  }
  async ensureSurface(id, title, html) {
    if (id && this.surfaces.has(id)) return id;
    id = 'surface-' + randomUUID(); this.surfaces.set(id, { surfaceId: id, title, sourceHTML: html, stateJSON: '{}', stateRevision: 1, revision: 1, events: [] }); return id;
  }
  async surface(id) {
    const s = this.surfaces.get(id); if (!s) throw Object.assign(new Error('页面不存在'), { status: 404 }); return structuredClone(s);
  }
  async surfaceEvents(id) { return { events: (await this.surface(id)).events }; }
  async surfaceState(id, updater) {
    const s = this.surfaces.get(id); s.stateJSON = JSON.stringify(updater(JSON.parse(s.stateJSON))); s.stateRevision++; return structuredClone(s);
  }
}
