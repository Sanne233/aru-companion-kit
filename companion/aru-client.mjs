export const ACTIVE = new Set(['queued', 'starting', 'streaming', 'waitingApproval', 'toolRunning']);
export class AruError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export class AruClient {
  constructor(credentials, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
    this.credentials = credentials; this.fetchImpl = fetchImpl; this.timeoutMs = timeoutMs;
    this.base = '/aru/v1/hosted-collaborators/' + encodeURIComponent(credentials.collaboratorId);
  }
  async request(method, path, body) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(this.credentials.baseUrl.replace(/\/$/, '') + path, {
        method, signal: ctrl.signal, headers: { authorization: 'Bearer ' + this.credentials.credential, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new AruError(res.status, data?.error || data?.code || 'http_' + res.status, 'Aru Host 请求失败（' + res.status + '）');
      return data;
    } finally { clearTimeout(timer); }
  }
  conversations() { return this.request('GET', this.base + '/conversations'); }
  conversation(id, full = false) { return this.request('GET', this.base + '/conversations/' + encodeURIComponent(id) + (full ? '' : '?window=1')); }
  initiative() { return this.request('GET', this.base + '/initiative'); }
  surface(id) { return this.request('GET', this.base + '/surfaces/' + encodeURIComponent(id)); }
  surfaceEvents(id) { return this.request('GET', this.base + '/surfaces/' + encodeURIComponent(id) + '/events'); }
  async revisionMutation(path, body) {
    for (let i = 0; i < 3; i++) {
      const init = await this.initiative();
      try { return await this.request(path.endsWith('/run') || path === this.base + '/initiative' ? 'POST' : 'PUT', path, { ...body, expectedRevision: init.revision }); }
      catch (e) { if (e.status !== 409 || i === 2) throw e; }
    }
  }
  async ensureRule(ruleId) {
    const init = await this.initiative();
    const existing = init.rules?.find(r => r.ruleId === ruleId && !r.archivedAt);
    if (existing) return existing.ruleId;
    const created = await this.revisionMutation(this.base + '/initiative', {
      title: '情绪伴侣·融合版', goal: '按当前状态自然主动联系，尊重静音、正事报备与暂停',
      instructions: '由融合伴侣在需要时填写', enabled: false, scheduleKind: 'one_time', notificationsEnabled: true,
    });
    const oldIds = new Set((init.rules || []).map(r => r.ruleId));
    const rule = created.rules?.find(r => !oldIds.has(r.ruleId) && r.title === '情绪伴侣·融合版');
    if (!rule) throw new Error('无法确认新建主动约定');
    return rule.ruleId;
  }
  async fire(ruleId, conversationId, instructions, notify) {
    await this.revisionMutation(this.base + '/initiative/rules/' + ruleId, { instructions, conversationMode: 'fixed', conversationId, enabled: false, notificationsEnabled: notify });
    const result = await this.revisionMutation(this.base + '/initiative/rules/' + ruleId + '/run', {});
    const rule = result.rules?.find(r => r.ruleId === ruleId);
    if (!rule || rule.lastFailure) throw new AruError(502, 'initiative.failed', 'Host 未能启动主动回合');
    return rule;
  }
  async ensureSurface(id, title, html) {
    if (id) {
      try {
        const s = await this.surface(id);
        if (!s.archivedAt) {
          if (s.sourceHTML !== html) await this.request('PUT', this.base + '/surfaces/' + id, { expectedRevision: s.revision, sourceHTML: html, note: '融合伴侣页面版本更新' });
          return id;
        }
      } catch (e) { if (e.status !== 404) throw e; }
    }
    const s = await this.request('POST', this.base + '/surfaces', { title, sourceHTML: html, networkAccess: 'none' });
    return s.surfaceId;
  }
  async surfaceState(id, updater) {
    for (let i = 0; i < 3; i++) {
      const s = await this.surface(id); let previous;
      try { previous = JSON.parse(s.stateJSON || '{}'); } catch { previous = {}; }
      try {
        return await this.request('PUT', this.base + '/surfaces/' + id + '/state', { expectedStateRevision: s.stateRevision, stateJSON: JSON.stringify(updater(previous)) });
      } catch (e) { if (e.status !== 409 || i === 2) throw e; }
    }
  }
}
export const latestUser = data => (data.messages || []).filter(m => m.role === 'user').at(-1) || null;
export function completedRounds(data) {
  const rounds = []; let input = null;
  for (const m of data.messages || []) {
    if (m.role === 'user') { input = m; continue; }
    if (m.role === 'system') { input = null; continue; }
    if (m.role !== 'assistant') continue;
    const user = input; input = null;
    // Host 0.39 hides system seeds from public history. One real user may
    // therefore be followed by several assistants; only its own first reply
    // completes that dialogue. Ledger position gaps also reveal a hidden seed.
    if (!user || m.status !== 'completed') continue;
    if (Number.isSafeInteger(user.position) && Number.isSafeInteger(m.position) && m.position !== user.position + 1) continue;
    if (data.activeTurn?.assistantMessageId === m.messageId && data.activeTurn.source === 'proactive') continue;
    rounds.push({ id: m.messageId, userMessageId: user.messageId, at: Number(m.updatedAt) || Number(m.createdAt) || 0, userAt: Number(user.createdAt) || 0,
      user: String(user.content || ''), assistant: String(m.content || ''), recent: (data.messages || []).slice(0, (data.messages || []).indexOf(m) + 1).filter(x => ['user', 'assistant'].includes(x.role) && x.status === 'completed').slice(-12) });
  }
  return rounds;
}
