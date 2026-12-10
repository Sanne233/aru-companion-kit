import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { atomicJSON, readJSON } from './storage.mjs';
import { normalizeConfig } from './config.mjs';
import { validateState } from './emotion-engine.mjs';

// Called under the runtime/profile lock. Old data is backed up before either
// live file changes; interrupted migrations resume from that immutable snapshot.
export function upgradeToFive(directory) {
  const marker = join(directory, 'five-dimension-migration.json');
  let transaction = readJSON(marker);
  let config = readJSON(join(directory, 'config.json'), {}), state = readJSON(join(directory, 'state.json'));
  if (transaction?.status === 'prepared') {
    if (!/^[a-f0-9-]{36}$/.test(transaction.id || '')) throw new Error('五维迁移记录损坏，请保留备份检查。');
    const backup = join(directory, 'dimension-backups', transaction.id);
    config = readJSON(join(backup, 'config.json'));
    state = transaction.hadState ? readJSON(join(backup, 'state.json')) : null;
    if (!config || (transaction.hadState && !state)) throw new Error('五维迁移备份不完整，没有继续覆盖数据。');
  } else {
    if (config.schemaVersion !== 2 && state?.schemaVersion !== 2) return { upgraded: false };
    // Validate first, so a corrupt source is never replaced by fresh defaults.
    if (state) validateState(state);
    transaction = { id: randomUUID(), status: 'prepared', from: 2, to: 3, hadState: !!state, at: Date.now() };
    const backup = join(directory, 'dimension-backups', transaction.id);
    atomicJSON(join(backup, 'config.json'), config);
    if (state) atomicJSON(join(backup, 'state.json'), state);
    atomicJSON(marker, transaction);
  }
  const nextConfig = normalizeConfig(config), nextState = state ? validateState(state) : null;
  atomicJSON(join(directory, 'config.json'), nextConfig);
  if (nextState) atomicJSON(join(directory, 'state.json'), nextState);
  atomicJSON(marker, { ...transaction, status: 'committed', completedAt: Date.now() });
  return { upgraded: true, backup: join(directory, 'dimension-backups', transaction.id) };
}
