import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicJSON, readJSON } from '../storage.mjs';
import { DEFAULT_CONFIG, normalizeConfig } from '../config.mjs';
import { newState, validateState } from '../emotion-engine.mjs';
import { DRIVE_KEYS } from '../dimensions.mjs';
import { upgradeToFive } from '../five-dimension-migration.mjs';
import { FusionRuntime } from '../runtime.mjs';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'aru-five-dimensions-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = structuredClone(DEFAULT_CONFIG); config.schemaVersion = 2;
  config.drives.possess.threshold = 50; config.drives.share.threshold = 50;
  config.settlement = { ...config.settlement, baseUrl: 'https://model.invalid/v1', model: 'custom-model', apiKeyFile: '/private/test-model-key' };
  const state = newState(DEFAULT_CONFIG, 1796913000000); state.schemaVersion = 2;
  state.ownerCollaboratorId = 'hostcol_luc'; state.drives.possess = 15.161; state.drives.share = 14.521;
  state.lastUser = { messageId: 'user-existing', conversationId: 'conversation-existing', at: 1796913000000 };
  state.rules = { emotion: 'existing-rule' }; state.surfaces = { dashboard: 'existing-heart', settings: 'existing-settings' };
  for (const k of ['libido', 'curiosity', 'boredom', 'duty', 'reflection', 'favored']) {
    config.drives[k] = { enabled: true, threshold: 30 }; state.drives[k] = 23;
  }
  state.journal.push({ id: 'old-round', type: 'dialogue', drives: { ...state.drives }, innerNote: '原来的心情备注' });
  state.lastSettlement = { source: 'model', dominant: 'curiosity', delta: { ...state.drives }, reason: '旧结算', innerNote: '旧备注' };
  atomicJSON(join(home, 'config.json'), config); atomicJSON(join(home, 'state.json'), state);
  atomicJSON(join(home, 'aru.json'), { collaboratorId: 'hostcol_luc', credential: 'host-test-only' });
  atomicJSON(join(home, 'secrets.json'), { adminToken: 'local-test', devices: { phone: { token: 'phone-test' } } });
  return { home, config, state };
}
test('eleven-to-five upgrade keeps retained values, custom thresholds, history, pairing and native resources', t => {
  const { home, config, state } = fixture(t), result = upgradeToFive(home);
  const savedConfig = readJSON(join(home, 'config.json')), saved = readJSON(join(home, 'state.json'));
  assert.equal(result.upgraded, true); assert.equal(saved.schemaVersion, 3); assert.equal(savedConfig.schemaVersion, 3);
  assert.deepEqual(Object.keys(saved.drives), DRIVE_KEYS); assert.deepEqual(Object.keys(savedConfig.drives), DRIVE_KEYS);
  assert.equal(saved.drives.possess, 15.161); assert.equal(saved.drives.share, 14.521);
  assert.equal(savedConfig.drives.possess.threshold, 50); assert.equal(savedConfig.drives.share.threshold, 50);
  assert.deepEqual(saved.journal, state.journal); assert.deepEqual(saved.rules, state.rules); assert.deepEqual(saved.surfaces, state.surfaces);
  assert.deepEqual(saved.lastUser, state.lastUser); assert.equal(saved.ownerCollaboratorId, 'hostcol_luc');
  assert.equal(savedConfig.settlement.apiKeyFile, '/private/test-model-key');
  assert.equal(readJSON(join(home, 'aru.json')).credential, 'host-test-only');
  assert.equal(readJSON(join(home, 'secrets.json')).devices.phone.token, 'phone-test');
  assert.deepEqual(readJSON(join(result.backup, 'state.json')), state);
  assert.deepEqual(readJSON(join(result.backup, 'config.json')), config);
  if (process.platform !== 'win32') assert.equal(statSync(join(result.backup, 'state.json')).mode & 0o777, 0o600);
  assert.equal(upgradeToFive(home).upgraded, false);
});
test('prepared dimension migration resumes from its original snapshot without clearing journal', t => {
  const { home, config, state } = fixture(t), id = randomUUID(), backup = join(home, 'dimension-backups', id);
  atomicJSON(join(backup, 'config.json'), config); atomicJSON(join(backup, 'state.json'), state);
  atomicJSON(join(home, 'five-dimension-migration.json'), { id, status: 'prepared', hadState: true });
  atomicJSON(join(home, 'config.json'), normalizeConfig(config));
  upgradeToFive(home);
  assert.deepEqual(readJSON(join(home, 'state.json')).journal, state.journal);
  assert.equal(readJSON(join(home, 'five-dimension-migration.json')).status, 'committed');
});
test('corrupt legacy values cannot silently become a fresh state', t => {
  const { home, state } = fixture(t); state.drives.anger = 'broken'; atomicJSON(join(home, 'state.json'), state);
  assert.throws(() => upgradeToFive(home), /状态维度损坏/);
  assert.equal(readJSON(join(home, 'state.json')).drives.anger, 'broken');
  assert.equal(existsSync(join(home, 'five-dimension-migration.json')), false);
});
test('runtime startup upgrades an existing profile while historical eleven-value nodes remain readable', t => {
  const { home, state } = fixture(t);
  const runtime = new FusionRuntime({ directory: home, aru: { credentials: { collaboratorName: 'LUC' } } });
  const snapshot = runtime.snapshot();
  assert.deepEqual(Object.keys(snapshot.drives), DRIVE_KEYS); assert.equal(Number.isFinite(snapshot.pulse.hr), true);
  assert.deepEqual(snapshot.journal, state.journal); assert.equal(snapshot.status.collaboratorName, 'LUC');
  assert.throws(() => validateState({ ...runtime.store.read(), drives: { ...snapshot.drives, libido: 50 } }), /只有五种/);
});
