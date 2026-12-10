import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { acquireLock, atomicJSON, readJSON } from './storage.mjs';
import { DEFAULT_CONFIG, normalizeConfig } from './config.mjs';
import { newState, validateState } from './emotion-engine.mjs';
import { AruClient } from './aru-client.mjs';
import { upgradeToFive } from './five-dimension-migration.mjs';

const safeId = id => typeof id === 'string' && /^hostcol_[a-zA-Z0-9-]+$/.test(id);
const FILES = ['aru.json', 'config.json', 'state.json'];

export function assertBindingReady(home) {
  if (readJSON(join(home, 'profile-switch.json'))?.status === 'prepared') throw new Error('协作者切换尚未完成；请重新运行切换文件恢复，避免串用角色状态。');
  const credentials = readJSON(join(home, 'aru.json')), state = readJSON(join(home, 'state.json'));
  if (state?.ownerCollaboratorId && state.ownerCollaboratorId !== credentials?.collaboratorId) throw new Error('情绪状态与绑定角色不一致；请使用 switch 切换，不要直接改配对文件。');
}

function recoverPrepared(home) {
  const transaction = readJSON(join(home, 'profile-switch.json'));
  if (transaction?.status !== 'prepared') return;
  if (!/^[a-f0-9-]{36}$/.test(transaction.id || '')) throw new Error('切换恢复记录损坏，请检查本地备份。');
  const backup = join(home, 'profile-transactions', transaction.id);
  const originals = FILES.map(file => [file, readJSON(join(backup, file))]);
  if (originals.some(([, value]) => !value)) throw new Error('切换恢复备份不完整，没有修改当前配置。');
  for (const [file, value] of originals) atomicJSON(join(home, file), value);
  atomicJSON(join(home, 'profile-switch.json'), { ...transaction, status: 'rolled-back' });
}

export async function switchCollaborator({ home, name, fetchImpl = fetch, now = Date.now() }) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('请指定协作者的完整名称。');
  const release = acquireLock(home);
  try {
    recoverPrepared(home);
    upgradeToFive(home);
    assertBindingReady(home);
    const oldCredentials = readJSON(join(home, 'aru.json'));
    if (!oldCredentials?.credential || !safeId(oldCredentials.collaboratorId)) throw new Error('没有可复用的 Aru 配对，请先完成配对。');
    const oldConfig = normalizeConfig(readJSON(join(home, 'config.json'), {}));
    const oldState = validateState(readJSON(join(home, 'state.json')));
    const sourceClient = new AruClient(oldCredentials, { fetchImpl });
    const inventory = await sourceClient.request('GET', '/aru/v1/hosted-collaborators');
    const matches = (inventory.collaborators || []).filter(c => !c.archivedAt && c.displayName?.toLowerCase() === name.trim().toLowerCase());
    if (matches.length !== 1 || !safeId(matches[0].collaboratorId)) throw new Error('没有找到唯一的同名 Host 协作者，请检查完整名称；手机本地角色须先完成 Host 关联。');
    const target = matches[0];
    if (target.collaboratorId === oldCredentials.collaboratorId) return { changed: false, name: target.displayName };
    if (oldState.delivery.pending) throw new Error('当前角色还有待核对的主动回合，请先等它完成再切换。');
    const credentials = { ...oldCredentials, collaboratorId: target.collaboratorId, collaboratorName: target.displayName };
    const targetClient = new AruClient(credentials, { fetchImpl });
    const conversations = await targetClient.conversations();
    const targetDirectory = join(home, 'profiles', target.collaboratorId);
    let previousState = readJSON(join(targetDirectory, 'state.json'));
    const metadata = readJSON(join(targetDirectory, 'profile.json'));
    if (previousState && (metadata?.collaboratorId !== target.collaboratorId || previousState.ownerCollaboratorId !== target.collaboratorId)) throw new Error('该角色的情绪存档身份不一致，没有切换。');
    if (previousState) { upgradeToFive(targetDirectory); previousState = readJSON(join(targetDirectory, 'state.json')); }
    const config = previousState ? normalizeConfig(readJSON(join(targetDirectory, 'config.json'), {}))
      : normalizeConfig({ ...DEFAULT_CONFIG, timeZone: oldConfig.timeZone, quietHours: oldConfig.quietHours, night: oldConfig.night,
        settlement: oldConfig.settlement, server: oldConfig.server, panel: oldConfig.panel });
    // The web address and credentials belong to the local manager, not a role.
    config.server = oldConfig.server;
    const state = previousState ? validateState(previousState) : newState(config, now);
    state.ownerCollaboratorId = target.collaboratorId;
    state.anchorAt = now; state.silenceSince = now; state.delivery.lastTriggeredAt = now;
    const sourceDirectory = join(home, 'profiles', oldCredentials.collaboratorId);
    atomicJSON(join(sourceDirectory, 'profile.json'), { collaboratorId: oldCredentials.collaboratorId, name: oldCredentials.collaboratorName, savedAt: now });
    atomicJSON(join(sourceDirectory, 'config.json'), oldConfig);
    atomicJSON(join(sourceDirectory, 'state.json'), { ...oldState, ownerCollaboratorId: oldCredentials.collaboratorId });
    const transaction = { id: randomUUID(), status: 'prepared', from: oldCredentials.collaboratorId, to: target.collaboratorId, at: now };
    const backup = join(home, 'profile-transactions', transaction.id);
    for (const [file, value] of [['aru.json', oldCredentials], ['config.json', oldConfig], ['state.json', oldState]]) atomicJSON(join(backup, file), value);
    atomicJSON(join(home, 'profile-switch.json'), transaction);
    try {
      atomicJSON(join(home, 'state.json'), state);
      atomicJSON(join(home, 'config.json'), config);
      atomicJSON(join(home, 'aru.json'), credentials);
      atomicJSON(join(home, 'profile-switch.json'), { ...transaction, status: 'committed' });
    } catch (error) { recoverPrepared(home); throw error; }
    return { changed: true, name: target.displayName, restored: !!previousState,
      conversations: (conversations.conversations || []).filter(c => !c.archivedAt).length };
  } finally { release(); }
}
