import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { atomicText, readJSON } from '../storage.mjs';
import { relocateProject } from '../relocate-project.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'aru-relocation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'Codex/project'), destination = join(root, 'Aru Workspace/aru-companion-kit'), home = join(root, 'profile');
  atomicText(join(source, 'companion/aru-companion.mjs'), 'export const fake = true;');
  atomicText(join(source, 'package.json'), '{}'); atomicText(join(source, '.git/HEAD'), 'ref: refs/heads/test');
  atomicText(join(home, 'service-entry.mjs'), 'old-entry'); atomicText(join(home, 'secrets.json'), 'do-not-touch');
  const calls = [], service = { stop: async () => calls.push('stop'), start: async () => calls.push('start'), verify: async () => calls.push('verify') };
  return { source, destination, home, calls, service, log: () => {} };
}
test('relocation copies git history and code, changes the entry only after verification, and preserves profile data', async t => {
  const f = fixture(t); const result = await relocateProject(f);
  assert.equal(result.alreadyMoved, false); assert.deepEqual(f.calls, ['stop', 'start', 'verify']);
  assert.equal(readFileSync(join(f.destination, '.git/HEAD'), 'utf8'), 'ref: refs/heads/test');
  assert.equal(readFileSync(join(f.home, 'secrets.json'), 'utf8'), 'do-not-touch');
  assert.match(readFileSync(join(f.home, 'service-entry.mjs'), 'utf8'), /Aru%20Workspace/);
  assert.equal(readJSON(join(f.home, 'project-relocation.json')).status, 'committed');
  assert.equal(existsSync(f.source), true);
  const repeated = await relocateProject(f); assert.equal(repeated.alreadyMoved, true);
});
test('existing destination and corrupt copy cannot replace files or stop the current service', async t => {
  const f = fixture(t); mkdirSync(f.destination, { recursive: true });
  await assert.rejects(relocateProject(f), /目标目录已存在/); assert.deepEqual(f.calls, []);
  rmSync(f.destination, { recursive: true });
  await assert.rejects(relocateProject({ ...f, copy: (a, b, opts) => { cpSync(a, b, opts); writeFileSync(join(b, 'package.json'), 'corrupted'); } }), /校验失败/);
  assert.deepEqual(f.calls, []); assert.equal(readFileSync(join(f.home, 'service-entry.mjs'), 'utf8'), 'old-entry');
});
test('failed service validation restores the original entry and retains both project copies', async t => {
  const f = fixture(t); f.service.verify = async () => { throw new Error('offline'); };
  await assert.rejects(relocateProject(f), /后台已恢复原位置/);
  assert.equal(readFileSync(join(f.home, 'service-entry.mjs'), 'utf8'), 'old-entry');
  assert.equal(readJSON(join(f.home, 'project-relocation.json')).status, 'rolled-back');
  assert.equal(existsSync(f.source), true); assert.equal(existsSync(f.destination), true);
});
