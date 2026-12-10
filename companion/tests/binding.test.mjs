import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicJSON, readJSON, acquireLock } from '../storage.mjs';
import { DEFAULT_CONFIG } from '../config.mjs';
import { newState } from '../emotion-engine.mjs';
import { switchCollaborator, assertBindingReady } from '../collaborator-binding.mjs';

const now = 1796913000000;
const inventory = { collaborators: [{ collaboratorId: 'hostcol_mouse', displayName: '鼠鼠' }, { collaboratorId: 'hostcol_luc', displayName: 'Luc Cheviot' }] };
const fetchImpl = async (_url, options) => {
  assert.equal(options.method, 'GET');
  return { ok: true, json: async () => _url.endsWith('/hosted-collaborators') ? inventory : { conversations: [{ conversationId: 'existing' }] } };
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'aru-binding-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  atomicJSON(join(home, 'aru.json'), { baseUrl: 'http://host.invalid', collaboratorId: 'hostcol_mouse', collaboratorName: '鼠鼠', credential: 'test-host' });
  atomicJSON(join(home, 'config.json'), DEFAULT_CONFIG);
  const state = newState(DEFAULT_CONFIG, now); state.drives.possess = 49; state.rules.emotion = 'mouse-rule'; state.surfaces.dashboard = 'mouse-heart';
  atomicJSON(join(home, 'state.json'), state);
  atomicJSON(join(home, 'secrets.json'), { adminToken: 'test-admin', devices: { phone: { token: 'test-phone' } } });
  return home;
}
test('switch uses existing Host credentials and fresh isolated emotion without carrying old pages or rules', async t => {
  const home = fixture(t);
  const result = await switchCollaborator({ home, name: 'Luc Cheviot', fetchImpl, now });
  assert.equal(result.conversations, 1); assert.equal(result.restored, false);
  const credentials = readJSON(join(home, 'aru.json')), state = readJSON(join(home, 'state.json'));
  assert.equal(credentials.collaboratorId, 'hostcol_luc'); assert.equal(credentials.credential, 'test-host');
  assert.equal(state.ownerCollaboratorId, 'hostcol_luc'); assert.equal(state.drives.possess, DEFAULT_CONFIG.drives.possess.baseline);
  assert.deepEqual(state.rules, {}); assert.deepEqual(state.surfaces, {}); assert.equal(state.lastUser, null);
  assert.equal(readJSON(join(home, 'profiles/hostcol_mouse/state.json')).drives.possess, 49);
  assert.equal(readJSON(join(home, 'secrets.json')).adminToken, 'test-admin');
  assertBindingReady(home);
  if (process.platform !== 'win32') assert.equal(statSync(join(home, 'aru.json')).mode & 0o777, 0o600);
});
test('switching back restores the previous role while retaining both role archives', async t => {
  const home = fixture(t);
  await switchCollaborator({ home, name: 'Luc Cheviot', fetchImpl, now });
  const state = readJSON(join(home, 'state.json')); state.drives.possess = 66; state.rules.emotion = 'luc-rule'; atomicJSON(join(home, 'state.json'), state);
  const result = await switchCollaborator({ home, name: '鼠鼠', fetchImpl, now: now + 1000 });
  assert.equal(result.restored, true);
  assert.equal(readJSON(join(home, 'state.json')).drives.possess, 49);
  assert.equal(readJSON(join(home, 'state.json')).rules.emotion, 'mouse-rule');
  assert.equal(readJSON(join(home, 'profiles/hostcol_luc/state.json')).drives.possess, 66);
});
test('running process, missing target, and pending delivery all stop switching before binding changes', async t => {
  const home = fixture(t), release = acquireLock(home);
  await assert.rejects(switchCollaborator({ home, name: 'Luc Cheviot', fetchImpl, now }), /已经运行/); release();
  await assert.rejects(switchCollaborator({ home, name: 'unknown', fetchImpl, now }), /唯一的同名/);
  const state = readJSON(join(home, 'state.json')); state.delivery.pending = { id: 'not-finished' }; atomicJSON(join(home, 'state.json'), state);
  await assert.rejects(switchCollaborator({ home, name: 'Luc Cheviot', fetchImpl, now }), /待核对/);
  assert.equal(readJSON(join(home, 'aru.json')).collaboratorId, 'hostcol_mouse');
});
test('interrupted switching blocks startup and restores a coherent binding before another attempt', async t => {
  const home = fixture(t), id = randomUUID(), backup = join(home, 'profile-transactions', id);
  for (const file of ['aru.json', 'config.json', 'state.json']) atomicJSON(join(backup, file), readJSON(join(home, file)));
  atomicJSON(join(home, 'profile-switch.json'), { id, status: 'prepared' });
  atomicJSON(join(home, 'state.json'), { ...newState(DEFAULT_CONFIG, now), ownerCollaboratorId: 'hostcol_luc' });
  assert.throws(() => assertBindingReady(home), /尚未完成/);
  await assert.rejects(switchCollaborator({ home, name: 'missing', fetchImpl, now }), /唯一的同名/);
  assertBindingReady(home);
  assert.equal(readJSON(join(home, 'aru.json')).collaboratorId, 'hostcol_mouse');
  assert.equal(readJSON(join(home, 'state.json')).drives.possess, 49);
});
