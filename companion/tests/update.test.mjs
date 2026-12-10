import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicJSON, atomicText, readJSON } from '../storage.mjs';
import { updateProject } from '../update-project.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'aru-five-update-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'staging'), destination = join(root, 'Aru Workspace/project'), home = join(root, 'profile');
  atomicText(join(source, 'companion/aru-companion.mjs'), 'new-code');
  atomicText(join(destination, 'companion/aru-companion.mjs'), 'old-code');
  atomicText(join(home, 'service-entry.mjs'), 'import ' + JSON.stringify(pathToFileURL(join(destination, 'companion/aru-companion.mjs')).href));
  atomicJSON(join(home, 'state.json'), { schemaVersion: 2, drives: { possess: 44 }, journal: ['keep-history'] });
  atomicJSON(join(home, 'config.json'), { schemaVersion: 2, custom: 'keep-config' });
  atomicJSON(join(home, 'secrets.json'), { adminToken: 'do-not-change', devices: { phone: 'keep' } });
  const calls = [], service = { stop: async () => calls.push('stop'), start: async () => calls.push('start'), verify: async () => calls.push('verify') };
  return { source, destination, home, service, calls, log: () => {} };
}
test('updater installs verified code into the permanent path and retains both kinds of backups', async t => {
  const f = fixture(t), result = await updateProject(f);
  assert.deepEqual(f.calls, ['stop', 'start', 'verify']);
  assert.equal(readFileSync(join(f.destination, 'companion/aru-companion.mjs'), 'utf8'), 'new-code');
  assert.equal(readFileSync(join(result.backupProject, 'companion/aru-companion.mjs'), 'utf8'), 'old-code');
  assert.equal(readJSON(join(result.profileBackup, 'state.json')).drives.possess, 44);
  assert.equal(readJSON(join(f.home, 'project-update.json')).status, 'committed');
  assert.equal(readJSON(join(f.home, 'secrets.json')).adminToken, 'do-not-change');
});
test('failed new service restores old code and state even after an attempted data migration', async t => {
  const f = fixture(t);
  f.service.verify = async () => {
    atomicJSON(join(f.home, 'state.json'), { schemaVersion: 3, changed: true });
    atomicJSON(join(f.home, 'config.json'), { schemaVersion: 3 });
    atomicJSON(join(f.home, 'five-dimension-migration.json'), { status: 'committed' });
    throw new Error('service failed');
  };
  await assert.rejects(updateProject(f), /已恢复原代码和情绪数据/);
  assert.equal(readFileSync(join(f.destination, 'companion/aru-companion.mjs'), 'utf8'), 'old-code');
  assert.deepEqual(readJSON(join(f.home, 'state.json')).journal, ['keep-history']);
  assert.equal(readJSON(join(f.home, 'config.json')).custom, 'keep-config');
  assert.equal(existsSync(join(f.home, 'five-dimension-migration.json')), false);
  assert.equal(readJSON(join(f.home, 'project-update.json')).status, 'rolled-back');
});
test('dirty destination and copy errors never interrupt the running service', async t => {
  const f = fixture(t);
  await assert.rejects(updateProject({ ...f, preflight: async () => { throw new Error('local edits'); } }), /local edits/);
  await assert.rejects(updateProject({ ...f, copy: () => { throw new Error('no space'); } }), /no space/);
  assert.deepEqual(f.calls, []);
  assert.equal(readFileSync(join(f.destination, 'companion/aru-companion.mjs'), 'utf8'), 'old-code');
});
