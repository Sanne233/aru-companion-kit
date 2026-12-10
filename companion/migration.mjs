import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJSON, atomicJSON, acquireLock } from './storage.mjs';
import { DEFAULT_CONFIG, merge, normalizeConfig } from './config.mjs';
import { newState } from './emotion-engine.mjs';
import { clamp } from './dimensions.mjs';
import { AruClient } from './aru-client.mjs';

export async function legacyPreview(sourceDir, { now = Date.now(), readPage = true } = {}) {
  const credentials = readJSON(join(sourceDir, 'aru.json'));
  const originalConfig = readJSON(join(sourceDir, 'config.json'));
  const oldState = readJSON(join(sourceDir, 'state.json'), {});
  if (!credentials?.credential || !credentials.collaboratorId || !originalConfig) throw new Error('旧目录中没有完整配对和配置');
  let old = structuredClone(originalConfig), page = null, warning = '';
  if (readPage && oldState.surfaceId) {
    try {
      const client = new AruClient(credentials, { timeoutMs: 3000 });
      const surface = await client.surface(oldState.surfaceId);
      const saved = JSON.parse(surface.stateJSON || '{}');
      page = saved.settings ? saved : null;
      const events = await client.surfaceEvents(oldState.surfaceId).catch(() => ({ events: [] }));
      const event = (events.events || []).filter(e => e.type === 'settings' && e.payload?.settings).sort((a, b) => (b.payload.savedAt || b.createdAt) - (a.payload.savedAt || a.createdAt))[0];
      if (event && (!page || (event.payload.savedAt || event.createdAt) > (page.savedAt || 0))) page = event.payload;
      if (page) old = merge(old, page.settings);
    } catch { warning = '旧 Aru 页面暂不可读取；此次按本地配置导入，原页面不会被修改。'; }
  }
  if (!old.anxiety && ![2, 3].includes(old.schemaVersion)) throw new Error('没有识别到旧 anxiety 配置');
  let cfg;
  if ([2, 3].includes(old.schemaVersion) && old.drives) cfg = normalizeConfig(old);
  else {
    const a = old.anxiety || {}, idle = old.idle || {};
    const c = structuredClone(DEFAULT_CONFIG);
    c.timeZone = old.timeZone || c.timeZone;
    c.drives.possess.canInitiate = a.enabled !== false;
    c.drives.possess.threshold = a.threshold ?? c.drives.possess.threshold;
    c.drives.possess.growthPerHour = typeof a.risePerMinute === 'number' ? a.risePerMinute * 60 : c.drives.possess.growthPerHour;
    c.drives.possess.silenceAfterMinutes = 0;
    c.drives.share.canInitiate = idle.enabled !== false;
    if (typeof idle.minMinutes === 'number' && typeof idle.maxMinutes === 'number') {
      const target = Math.max(1, (idle.minMinutes + idle.maxMinutes) / 2);
      c.drives.share.silenceAfterMinutes = Math.max(0, target / 2);
      c.drives.share.growthPerHour = (c.drives.share.threshold - c.drives.share.baseline) / (target / 2) * 60;
    }
    const caps = [a.enabled !== false ? a.maxChain : null, idle.enabled !== false ? idle.maxConsecutive : null].filter(n => typeof n === 'number' && n >= 0);
    if (caps.length) c.proactive.maxConsecutive = Math.min(...caps);
    c.proactive.enabled = a.enabled !== false || idle.enabled !== false;
    c.proactive.normalCooldownSec = a.maxDelaySec ?? c.proactive.normalCooldownSec;
    c.proactive.fullCooldownSec = a.minDelaySec ?? c.proactive.fullCooldownSec;
    if (old.quietHours) c.quietHours = { enabled: old.quietHours.enabled !== false, start: old.quietHours.start, end: old.quietHours.end };
    cfg = normalizeConfig(c);
  }
  // New delivery is always Aru-only; source credentials remain exactly the same.
  cfg.delivery.phoneNotify = true;
  const state = newState(cfg, now);
  const convs = Object.values(oldState.convs || {});
  const latest = convs.at(-1);
  if (typeof latest?.effAnxiety === 'number') state.drives.possess = clamp(latest.effAnxiety);
  state.chain.count = Math.max(0, Number(latest?.anxiety || 0) + Number(latest?.idle || 0));
  state.delivery.lastTriggeredAt = now;
  state.legacySources = { importedAt: now, originalRules: oldState.rules || {}, originalSurfaceId: oldState.surfaceId || null };
  const fingerprint = createHash('sha256').update(JSON.stringify({ originalConfig, oldState, credentials, page })).digest('hex');
  return { config: cfg, state, credentials, originalConfig, oldState, page, fingerprint, warning };
}
export async function importLegacy(sourceDir, targetDir, options = {}) {
  const a = resolve(sourceDir), b = resolve(targetDir);
  if (a === b || b.startsWith(a + '/')) throw new Error('新版目录必须独立于旧目录');
  const txFile = join(targetDir, 'migration.json'), previous = readJSON(txFile);
  if (previous?.status === 'committed') return { imported: false, alreadyImported: true, warning: '' };
  const preview = await legacyPreview(sourceDir, options);
  if (options.dryRun) return { imported: false, config: preview.config, warning: preview.warning, sourceFingerprint: preview.fingerprint };
  const release = acquireLock(targetDir);
  try {
    if (!previous && ['config.json', 'state.json', 'aru.json'].some(f => existsSync(join(targetDir, f)))) throw new Error('目标目录已有数据，拒绝覆盖；请选择一个新的目录');
    if (previous && previous.fingerprint !== preview.fingerprint) throw new Error('迁移中源数据已变化；保留目标备份后重新选择空目录');
    atomicJSON(txFile, { status: 'prepared', fingerprint: preview.fingerprint, at: options.now || Date.now() });
    for (const [name, value] of Object.entries({ 'aru.json': preview.credentials, 'config.json': preview.originalConfig, 'state.json': preview.oldState, 'page.json': preview.page }))
      atomicJSON(join(targetDir, 'legacy-backup', name), value);
    atomicJSON(join(targetDir, 'config.json'), preview.config);
    atomicJSON(join(targetDir, 'state.json'), preview.state);
    atomicJSON(join(targetDir, 'aru.json'), preview.credentials);
    atomicJSON(txFile, { status: 'committed', fingerprint: preview.fingerprint, at: options.now || Date.now(), warning: preview.warning });
    return { imported: true, warning: preview.warning };
  } finally { release(); }
}
