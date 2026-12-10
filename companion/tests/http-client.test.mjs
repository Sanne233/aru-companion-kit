import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createRequestHandler } from '../http-server.mjs';
import { AruClient, completedRounds } from '../aru-client.mjs';
import { fixture, T0 } from './helpers.mjs';
function request(handler, path, method = 'GET', data, token = '') {
  return new Promise((resolve, reject) => {
    const req = Readable.from(data === undefined ? [] : [Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))]);
    Object.assign(req, { url: path, method, headers: { host: 'localhost', authorization: 'Bearer ' + token } });
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { resolve({ status: this.status, headers: this.headers, body: String(body) }); } };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}
test('HTTP handler separates phone, context and admin capabilities without exposing credentials', async () => {
  const f = fixture(); f.runtime.demo = false;
  f.runtime.secrets.adminToken = 'admin-test'; f.runtime.secrets.contextToken = 'context-test';
  f.runtime.secrets.devices.iphone = { token: 'phone-test', name: 'iPhone' };
  const handler = createRequestHandler(f.runtime);
  assert.equal((await request(handler, '/api/state')).status, 401);
  assert.equal((await request(handler, '/api/state', 'GET', undefined, 'phone-test')).status, 403);
  const result = await request(handler, '/api/state', 'GET', undefined, 'admin-test'); assert.equal(result.status, 200);
  for (const secret of ['admin-test', 'context-test', 'phone-test', 'apiKeyFile']) assert.equal(result.body.includes(secret), false);
  assert.equal((await request(handler, '/api/context', 'GET', undefined, 'context-test')).status, 200);
  assert.equal((await request(handler, '/api/config', 'PUT', {}, 'context-test')).status, 403);
  f.runtime.testModel = async () => ({ ok: true, message: 'test-only' });
  assert.equal((await request(handler, '/api/model/test', 'POST', {}, 'phone-test')).status, 403);
  assert.equal((await request(handler, '/api/model/test', 'POST', {}, 'admin-test')).status, 200);
  const event = { eventId: 'app-1', kind: 'app.opened', app: '小红书', at: T0 };
  assert.equal((await request(handler, '/api/phone/events', 'POST', event, 'admin-test')).status, 403);
  const phone = await request(handler, '/api/phone/events', 'POST', event, 'phone-test'); assert.equal(phone.status, 200);
  assert.equal(JSON.parse((await request(handler, '/api/phone/events', 'POST', event, 'phone-test')).body).duplicate, true);
  assert.equal((await request(handler, '/api/phone/events', 'POST', 'not json', 'phone-test')).status, 400);
});
test('Aru uses expected revisions and treats HTTP 202 with lastFailure as failure', async () => {
  let revision = 1, requests = [];
  const client = new AruClient({ baseUrl: 'http://host.invalid', collaboratorId: 'c1', credential: 'test' }, {
    fetchImpl: async (url, init) => {
      requests.push({ url, ...init }); const body = init.body ? JSON.parse(init.body) : null;
      if (init.method === 'GET') return { ok: true, json: async () => ({ revision, rules: [{ ruleId: 'r1' }] }) };
      assert.equal(body.expectedRevision, revision); revision++;
      return { ok: true, json: async () => ({ revision, rules: [{ ruleId: 'r1', lastAttemptAt: T0, lastFailure: url.endsWith('/run') ? 'busy' : null }] }) };
    },
  });
  await assert.rejects(() => client.fire('r1', 'original-conversation', 'context', true), /未能启动/);
  const update = requests.find(r => r.method === 'PUT'); const body = JSON.parse(update.body);
  assert.equal(body.conversationMode, 'fixed'); assert.equal(body.conversationId, 'original-conversation'); assert.equal(body.enabled, false);
});
test('conflicting revisions are refreshed before a bounded mutation retry', async () => {
  let gets = 0, puts = 0;
  const client = new AruClient({ baseUrl: 'http://host.invalid', collaboratorId: 'c', credential: 'test' }, { fetchImpl: async (url, init) => {
    if (init.method === 'GET') return { ok: true, json: async () => ({ revision: ++gets }) };
    if (++puts === 1) return { ok: false, status: 409, json: async () => ({ error: 'revision_conflict' }) };
    assert.equal(JSON.parse(init.body).expectedRevision, 2); return { ok: true, json: async () => ({ revision: 3 }) };
  } });
  await client.revisionMutation(client.base + '/initiative/rules/r', { title: 'x' }); assert.equal(puts, 2); assert.equal(gets, 2);
});
test('hidden proactive system seeds never reuse the previous real user for settlement', () => {
  const message = (messageId, role, position, status = 'completed') => ({ messageId, role, position, status, content: messageId, createdAt: T0, updatedAt: T0 });
  const messages = [message('u1', 'user', 0), message('a1', 'assistant', 1), message('p1', 'assistant', 3),
    message('p2', 'assistant', 5), message('u2', 'user', 6), message('a2', 'assistant', 7)];
  assert.deepEqual(completedRounds({ messages }).map(e => [e.userMessageId, e.id]), [['u1', 'a1'], ['u2', 'a2']]);
  assert.deepEqual(completedRounds({ messages: [message('u', 'user', 0), message('p', 'assistant', 2)] }), []);
  assert.deepEqual(completedRounds({ messages: [message('u', 'user', 0), message('failed', 'assistant', 1, 'failed'), message('p', 'assistant', 3)] }), []);
});
