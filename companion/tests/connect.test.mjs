import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atomicJSON, readJSON } from '../storage.mjs';
import { connectLocal, verifyConnection, verifyTarget } from '../connect-local.mjs';

const credentials = { baseUrl: 'http://127.0.0.1:8787', collaboratorId: 'mouse', collaboratorName: '鼠鼠', credential: 'test-only' };
const inventory = { collaborators: [{ collaboratorId: 'mouse', displayName: '鼠鼠' }] };
const response = data => ({ ok: true, json: async () => data });
function profile(t, paired = true) {
  const home = mkdtempSync(join(tmpdir(), 'aru-connect-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  if (paired) atomicJSON(join(home, 'aru.json'), credentials);
  return home;
}
const verified = { url: 'http://127.0.0.1:18190', hasConversation: false, settlementModelConfigured: false };
const apiFetch = async url => response(url.endsWith('/hosted-collaborators') ? inventory : { conversations: [] });

test('connection refuses a different or archived collaborator without replacing credentials', t => {
  const home = profile(t);
  assert.throws(() => verifyTarget(credentials, inventory, '另一位'), /指定协作者/);
  assert.throws(() => verifyTarget(credentials, { collaborators: [{ ...inventory.collaborators[0], archivedAt: 1 }] }), /指定协作者/);
  assert.deepEqual(readJSON(join(home, 'aru.json')), credentials);
});
test('unreachable Host does not request pairing or install a service', async t => {
  const home = profile(t, false), commands = [];
  await assert.rejects(connectLocal({ home, hostFinder: () => ({ port: 8787 }), running: () => false,
    fetchImpl: async () => { throw new Error('offline'); }, run: args => commands.push(args) }), /连不到本机/);
  assert.equal(commands.length, 0);
  assert.equal(readJSON(join(home, 'aru.json')), null);
});
test('connection keeps existing credentials and verifies pages after installing only its own service', async t => {
  const home = profile(t), commands = [], opened = [], logs = [];
  const result = await connectLocal({ home, name: '鼠鼠', running: () => false, fetchImpl: apiFetch,
    run: args => commands.push(args), verify: async () => verified, open: url => opened.push(url), log: line => logs.push(line) });
  assert.deepEqual(commands, [['install-service', '--home', home]]);
  assert.deepEqual(readJSON(join(home, 'aru.json')), credentials);
  assert.equal(result.url, verified.url);
  assert.deepEqual(opened, [verified.url]);
  assert.match(logs.join('\n'), /确定性规则/);
  assert.equal(logs.join('\n').includes('test-only'), false);
});
test('already running fusion service is verified without repeated installation or pairing', async t => {
  const home = profile(t), commands = [];
  await connectLocal({ home, name: '鼠鼠', running: name => name === 'aru-companion-fusion', fetchImpl: apiFetch,
    run: args => commands.push(args), verify: async () => verified, open: () => {}, log: () => {} });
  assert.equal(commands.length, 0);
});
test('explicit restart reloads an existing service without replacing pairing or installing again', async t => {
  const home = profile(t), commands = [];
  await connectLocal({ home, name: '鼠鼠', restart: true, running: name => name === 'aru-companion-fusion', fetchImpl: apiFetch,
    run: args => commands.push(args), verify: async () => verified, open: () => {}, log: () => {} });
  assert.deepEqual(commands, [['restart', '--home', home]]);
  assert.deepEqual(readJSON(join(home, 'aru.json')), credentials);
});
test('old active service and failed synchronization cannot produce a success message', async t => {
  const home = profile(t), logs = [];
  await assert.rejects(connectLocal({ home, running: () => true }), /原版伴侣服务/);
  await assert.rejects(connectLocal({ home, running: () => false, fetchImpl: apiFetch, run: () => {},
    verify: async () => null, attempts: 2, sleep: async () => {}, log: line => logs.push(line) }), /尚未验证/);
  assert.equal(logs.some(line => line.startsWith('连接成功')), false);
});
test('successful verification requires live local telemetry and both native pages', async t => {
  const home = profile(t);
  atomicJSON(join(home, 'secrets.json'), { adminToken: 'admin-test' });
  atomicJSON(join(home, 'state.json'), { rules: { emotion: 'rule' }, surfaces: { dashboard: 'heart', settings: 'settings' } });
  const live = { demo: false, status: { mode: 'live', hostConnected: true, lastError: '' } };
  let stale = true;
  const client = { initiative: async () => ({ rules: [{ ruleId: 'rule' }] }),
    surface: async id => ({ stateJSON: JSON.stringify({ telemetry: stale && id === 'settings' ? { status: { mode: 'demo' } } : live }) }) };
  const fetchImpl = async (_url, opts) => {
    assert.equal(opts.headers.authorization, 'Bearer admin-test');
    return response(live);
  };
  assert.equal(await verifyConnection({ home, client, fetchImpl }), null);
  stale = false;
  assert.equal((await verifyConnection({ home, client, fetchImpl })).url, verified.url);
});
