import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { standalonePreview } from '../offline-preview.mjs';
import { heartPageHTML } from '../ui.mjs';
test('self-contained preview parses and exercises the same engine without a server', async () => {
  const html = standalonePreview(), scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2); for (const s of scripts) new vm.Script(s[1]);
  const context = vm.createContext({ window: {}, localStorage: { getItem: () => null, setItem: () => {} }, structuredClone, Date, Math, Intl, URL, Set, Map });
  vm.runInContext(scripts[0][1], context);
  const api = context.window.aruOfflineAPI, initial = await api('/api/state');
  assert.equal(initial.demo, true); assert.equal(Object.keys(initial.drives).length, 11); assert.equal(initial.journal.length, 1);
  const result = await api('/api/demo/message', 'POST', { user: '我去小红书查资料' });
  assert.equal(result.snapshot.journal.length, 2); assert.equal(result.snapshot.phone.exemptions.length, 1);
  const paused = await api('/api/action', 'POST', { kind: 'pause', paused: true }); assert.equal(paused.config.simulation.paused, true);
  await api('/api/action', 'POST', { kind: 'demo.advance', minutes: 120 });
  const after = await api('/api/state'); assert.equal(after.drives.possess, paused.drives.possess);
});
test('Aru page is self-contained, uses the room bridge and renders notes as text', () => {
  const html = heartPageHTML('aru'); assert.equal(/<script[^>]+src=/.test(html), false);
  assert.match(html, /PolarisRoom/); assert.match(html, /textContent/); assert.match(html, /pageVersion: 3/);
  assert.equal(html.includes('apiKeyFile'), false);
});
