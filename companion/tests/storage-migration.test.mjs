import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, readdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atomicJSON, readJSON, acquireLock, StateStore } from '../storage.mjs';
import { importLegacy } from '../migration.mjs';
import { T0 } from './helpers.mjs';
function temp(t) { const dir = mkdtempSync(join(tmpdir(), 'aru-fusion-test-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
test('atomic saves enforce permissions, replace old contents and leave no temporary files', t => {
  const dir = temp(t), file = join(dir, 'data', 'state.json');
  atomicJSON(file, { a: 1 }); atomicJSON(file, { b: 2 }); assert.deepEqual(readJSON(file), { b: 2 });
  if (process.platform !== 'win32') { assert.equal(statSync(file).mode & 0o777, 0o600); assert.equal(statSync(join(dir, 'data')).mode & 0o777, 0o700); }
  assert.deepEqual(readdirSync(join(dir, 'data')), ['state.json']);
  writeFileSync(file, 'broken'); assert.throws(() => readJSON(file, {})); assert.equal(readFileSync(file, 'utf8'), 'broken');
});
test('serialized mutations do not lose concurrent updates; one live process owns a profile', async t => {
  const dir = temp(t), store = new StateStore(join(dir, 'state.json'), () => ({ count: 0 }));
  await Promise.all(Array.from({ length: 20 }, () => store.update(async s => { await Promise.resolve(); s.count++; return s; })));
  assert.equal(store.read().count, 20);
  const release = acquireLock(dir); assert.throws(() => acquireLock(dir), /已经运行/); release();
  const again = acquireLock(dir); again();
});
test('legacy preview is read-only; import preserves credentials and isolates old resources', async t => {
  const root = temp(t), old = join(root, 'old'), target = join(root, 'fusion');
  const credentials = { credential: 'test-only-credential', baseUrl: 'http://localhost:8787', collaboratorId: 'c1', collaboratorName: 'Aru' };
  atomicJSON(join(old, 'aru.json'), credentials);
  atomicJSON(join(old, 'config.json'), { anxiety: { enabled: true, threshold: 60, risePerMinute: 1, minDelaySec: 15, maxDelaySec: 180, maxChain: 10 }, idle: { enabled: true, minMinutes: 180, maxMinutes: 300, maxConsecutive: 3 }, quietHours: { enabled: true, start: '02:00', end: '10:00' } });
  atomicJSON(join(old, 'state.json'), { rules: { anxiety: 'old-rule' }, surfaceId: 'old-page', convs: { c1: { effAnxiety: 77, anxiety: 1, idle: 1 } } });
  const bytes = Object.fromEntries(readdirSync(old).map(f => [f, readFileSync(join(old, f), 'utf8')]));
  const preview = await importLegacy(old, target, { now: T0, dryRun: true, readPage: false });
  assert.equal(existsSync(target), false); assert.equal(preview.config.drives.possess.threshold, 60); assert.equal(preview.config.proactive.maxConsecutive, 3);
  assert.equal(JSON.stringify(preview).includes('test-only-credential'), false);
  await importLegacy(old, target, { now: T0, readPage: false });
  assert.deepEqual(readJSON(join(target, 'aru.json')), credentials);
  assert.deepEqual(readJSON(join(target, 'state.json')).rules, {});
  assert.equal(readJSON(join(target, 'state.json')).drives.possess, 77);
  assert.equal(readJSON(join(target, 'config.json')).delivery.phoneNotify, true);
  assert.equal((await importLegacy(old, target)).alreadyImported, true);
  for (const [f, text] of Object.entries(bytes)) assert.equal(readFileSync(join(old, f), 'utf8'), text);
});
test('migration refuses source overlap or overwriting another populated profile', async t => {
  const root = temp(t), old = join(root, 'old'), target = join(root, 'new');
  atomicJSON(join(old, 'aru.json'), { credential: 'test', collaboratorId: 'c' }); atomicJSON(join(old, 'config.json'), { anxiety: {} });
  await assert.rejects(() => importLegacy(old, old, { readPage: false }), /独立/);
  atomicJSON(join(target, 'config.json'), {});
  await assert.rejects(() => importLegacy(old, target, { readPage: false }), /拒绝覆盖/);
});
