import http from 'node:http';
import { timingSafeEqual, randomUUID } from 'node:crypto';
import { settingsPageHTML, heartPageHTML } from './settings-page.mjs';
import { contextSummary } from './context-summary.mjs';

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
async function readBody(req) {
  let bytes = 0, chunks = [];
  for await (const c of req) {
    bytes += c.length;
    if (bytes > 65536) throw Object.assign(new Error('请求过大'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('JSON 格式无效'), { status: 400 }); }
}
const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'" });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};
export function createRequestHandler(runtime) {
  const limits = new Map();
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/settings')) return send(res, 200, url.pathname === '/' ? heartPageHTML('web') : settingsPageHTML('web'), 'text/html; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, version: runtime.snapshot().version, mode: runtime.demo ? 'demo' : 'live' });
      const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
      const admin = runtime.demo || same(bearer, runtime.secrets.adminToken);
      const device = Object.entries(runtime.secrets.devices).find(([, d]) => same(bearer, d.token));
      const context = same(bearer, runtime.secrets.contextToken);
      if (!admin && !device && !context) return send(res, 401, { error: '需要有效的设备或管理令牌' });
      const actor = admin ? 'admin' : device ? device[0] : 'context';
      const bucket = limits.get(actor) || { from: Date.now(), count: 0 };
      if (Date.now() - bucket.from > 60000) { bucket.from = Date.now(); bucket.count = 0; }
      if (++bucket.count > 120) return send(res, 429, { error: '请求过于频繁' });
      limits.set(actor, bucket);
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host) return send(res, 403, { error: '来源不匹配' });
      }
      if (url.pathname === '/api/phone/events' && req.method === 'POST') {
        if (!device && !runtime.demo) return send(res, 403, { error: '请使用独立的手机设备令牌' });
        const body = await readBody(req);
        return send(res, 200, await runtime.receivePhone(body, device?.[0] || 'demo-phone'));
      }
      if (url.pathname === '/api/context' && req.method === 'GET' && (admin || context)) return send(res, 200, runtime.summary(), 'text/plain; charset=utf-8');
      if (!admin) return send(res, 403, { error: '此令牌无权访问管理功能' });
      if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, runtime.snapshot());
      if (url.pathname === '/api/config' && req.method === 'PUT') return send(res, 200, await runtime.applyConfig(await readBody(req)));
      if (url.pathname === '/api/model-key' && req.method === 'POST') { const body = await readBody(req); return send(res, 200, await runtime.setModelKey(body.key)); }
      if (url.pathname === '/api/model/test' && req.method === 'POST') return send(res, 200, await runtime.testModel());
      if (url.pathname === '/api/action' && req.method === 'POST') return send(res, 200, await runtime.action(await readBody(req)));
      if (url.pathname === '/api/devices' && req.method === 'POST') {
        const body = await readBody(req);
        if (Object.keys(runtime.secrets.devices).length >= 10) return send(res, 400, { error: '设备数量已达上限' });
        return send(res, 201, runtime.createDevice(body.name));
      }
      if (url.pathname.startsWith('/api/devices/') && req.method === 'DELETE') { runtime.revokeDevice(url.pathname.split('/').at(-1)); return send(res, 200, { ok: true }); }
      if (url.pathname === '/api/context-token' && req.method === 'POST') {
        runtime.secrets.contextToken = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
        runtime.persistSecrets();
        return send(res, 201, { token: runtime.secrets.contextToken, path: '/api/context' });
      }
      if (url.pathname === '/api/demo/message' && req.method === 'POST') {
        if (!runtime.demo || !runtime.aru.demoMessage) return send(res, 403, { error: '仅演示模式可用' });
        const body = await readBody(req), user = String(body.user || '').trim().slice(0, 3000);
        if (!user) return send(res, 400, { error: '请输入一句话' });
        const assistant = /学习|工作|查资料/.test(user) ? '好，去忙你的正事。我记得你说过了。' : /晚安|睡/.test(user) ? '好，休息吧。醒了再来找我。' : '嗯，我听见了。过来陪你待一会儿。';
        const event = runtime.aru.demoMessage(user, assistant);
        await runtime.scan();
        // The demo round is an actual fake-Host round, using the same observer and worker.
        await runtime.waitForSettlements(); return send(res, 200, { snapshot: runtime.snapshot(), reply: assistant, eventId: event.id });
      }
      if (url.pathname === '/api/demo/phone' && req.method === 'POST') {
        if (!runtime.demo) return send(res, 403, { error: '仅演示模式可用' });
        const now = runtime.clock(), id = randomUUID();
        await runtime.receivePhone({ kind: 'app.opened', eventId: id, app: '小红书', at: now - 45 * 60000 }, 'demo-phone');
        return send(res, 200, { snapshot: runtime.snapshot(), decision: (await import('./phone-policy.mjs')).phoneDecision(runtime.store.read(), runtime.cfg, now) });
      }
      return send(res, 404, { error: '没有这个接口' });
    } catch (e) {
      // Do not echo model responses, request headers, or filesystem credential data.
      return send(res, e.status || 400, { error: e.status === 413 ? '请求过大' : '请求未通过校验或暂时无法处理，请查看本机状态' });
    }
  };
}
export async function startServer(runtime, { host = runtime.cfg.server.host, port = runtime.cfg.server.port } = {}) {
  if (runtime.demo && !['127.0.0.1', '::1'].includes(host)) throw new Error('演示模式只允许本机回环地址');
  const server = http.createServer(createRequestHandler(runtime));
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return { server, url: 'http://' + (host === '::1' ? '[::1]' : host) + ':' + server.address().port,
    close: () => new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())) };
}
