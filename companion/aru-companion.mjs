#!/usr/bin/env node
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readJSON, atomicJSON, atomicText, acquireLock } from './storage.mjs';
import { DEFAULT_CONFIG, normalizeConfig, publicConfig, VERSION } from './config.mjs';
import { FusionRuntime } from './runtime.mjs';
import { AruClient } from './aru-client.mjs';
import { DemoHost } from './demo-host.mjs';
import { startServer } from './http-server.mjs';
import { importLegacy } from './migration.mjs';
import { connectLocal } from './connect-local.mjs';
import { assertBindingReady, switchCollaborator } from './collaborator-binding.mjs';
import { findAruHost, requestPairingLink, hostBaseUrl, installService, uninstallService, restartService, openFile, serviceRunning } from './platform.mjs';

export const SERVICE_NAME = 'aru-companion-fusion';
const HERE = dirname(fileURLToPath(import.meta.url));
function arg(name) { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : undefined; }
const flag = name => process.argv.includes('--' + name);
const directory = () => resolve(arg('home') || process.env.ARU_COMPANION_HOME || join(homedir(), '.aru-companion-fusion'));
export async function startCompanion({ home = directory(), demo = false, observeOnly = false, port, open = false } = {}) {
  if (!demo) assertBindingReady(home);
  if (!demo && !observeOnly && serviceRunning('aru-companion')) throw new Error('原版情绪伴侣服务仍在运行。先用 run --observe-only 只读试用；正式切换前请自行停止原版，融合版不会代你停止。');
  const release = acquireLock(home);
  let runtime, web;
  try {
    const credentials = demo ? null : readJSON(join(home, 'aru.json'));
    if (!demo && !credentials) throw new Error('尚未配对。可先运行 import-legacy --dry-run 预览导入，或运行 pair。');
    let virtualClock = () => runtime ? runtime.clock() : Date.now();
    const aru = demo ? new DemoHost(virtualClock) : new AruClient(credentials);
    runtime = new FusionRuntime({ directory: home, aru, demo, observeOnly, log: text => console.log('[融合伴侣] ' + text) });
    try { web = await startServer(runtime, { ...(port === undefined ? {} : { port }) }); }
    catch (e) { if (!demo || e.code !== 'EADDRINUSE') throw e; web = await startServer(runtime, { port: 0 }); }
    await runtime.start();
    if (demo && !runtime.store.read().journal.length) {
      aru.demoMessage('今天想认真陪你待一会儿。', '嗯，我在这里。你不用赶着说什么。');
      await runtime.scan(); await runtime.waitForSettlements();
    }
    console.log('Aru 融合伴侣 ' + VERSION + (demo ? ' · 本地演示（不连接真实 Aru）' : ' · Aru 模式'));
    console.log('面板：' + web.url);
    if (!demo) console.log('本机管理口令：' + join(home, 'secrets.json') + ' 中的 adminToken。手机使用单独设备令牌。');
    console.log('数据目录：' + home);
    if (open) openFile(web.url);
    const close = async () => { await runtime.close(); await web.close(); release(); };
    return { runtime, web, close };
  } catch (e) {
    if (runtime) await runtime.close();
    if (web) await web.close();
    release(); throw e;
  }
}
async function pair() {
  const home = directory(); let link = arg('link'), host;
  if (!link) {
    host = findAruHost(); if (!host) throw new Error('未找到本机 Aru Host；远程 Host 可用 --link 配对链接。');
    console.log('正在申请一次性配对链接，Aru Host 可能短暂重启。');
    link = requestPairingLink(host);
  }
  if (!link) throw new Error('没有取得配对链接');
  const parsed = new URL(link), pairingToken = parsed.searchParams.get('pairingToken');
  if (!pairingToken) throw new Error('配对链接缺少 pairingToken');
  const baseUrl = arg('base-url') || hostBaseUrl(host, link);
  if (!baseUrl || !/^https?:\/\//.test(baseUrl)) throw new Error('Host 地址无效');
  const ctrl = new AbortController(), timeout = setTimeout(() => ctrl.abort(), 15000);
  let grant;
  try {
    const response = await fetch(baseUrl.replace(/\/$/, '') + '/aru/v1/pair', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pairingToken, deviceLabel: '情绪伴侣·融合版' }), signal: ctrl.signal });
    grant = await response.json();
    if (!response.ok || !grant.credentialSecret) throw new Error('配对失败（HTTP ' + response.status + '）');
  } finally { clearTimeout(timeout); }
  const credentials = { baseUrl, serverId: grant.serverId, deviceId: grant.deviceId, credential: grant.credentialSecret };
  const client = new AruClient(credentials);
  const inventory = await client.request('GET', '/aru/v1/hosted-collaborators');
  const list = (inventory.collaborators || []).filter(c => !c.archivedAt);
  const selected = arg('name') ? list.find(c => c.displayName === arg('name')) : list.length === 1 ? list[0] : null;
  if (!selected) throw new Error('请用 --name 指定协作者：' + list.map(c => c.displayName).join('、'));
  atomicJSON(join(home, 'aru.json'), { ...credentials, collaboratorId: selected.collaboratorId, collaboratorName: selected.displayName });
  if (!readJSON(join(home, 'config.json'))) atomicJSON(join(home, 'config.json'), DEFAULT_CONFIG);
  console.log('已配对「' + selected.displayName + '」。没有修改原版配置或安装服务。');
}
async function main() {
  const command = process.argv[2];
  if (command === 'demo' || command === 'run') {
    const home = command === 'demo' ? resolve(arg('home') || join(HERE, '..', '.demo')) : directory();
    const port = arg('port') === undefined ? undefined : Number(arg('port'));
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) throw new Error('端口无效');
    const app = await startCompanion({ home, demo: command === 'demo', observeOnly: flag('observe-only'), port, open: flag('open') });
    let closing = false;
    const close = async () => { if (closing) return; closing = true; await app.close(); process.exit(0); };
    process.once('SIGINT', close); process.once('SIGTERM', close); return;
  }
  if (command === 'pair') return pair();
  if (command === 'switch') {
    const result = await switchCollaborator({ home: directory(), name: arg('name') });
    console.log(result.changed ? '已切换到「' + result.name + '」，' + (result.restored ? '恢复该角色独立情绪存档。' : '建立新的独立情绪状态。') : '当前已经绑定「' + result.name + '」。');
    console.log('Aru 配对凭证和管理口令保持不变；原角色的情绪数据已保留。');
    return;
  }
  if (command === 'connect') return connectLocal({ home: directory(), name: arg('name'), restart: flag('restart') });
  if (command === 'import-legacy') {
    const result = await importLegacy(resolve(arg('from') || join(homedir(), '.aru-companion')), directory(), { dryRun: flag('dry-run'), readPage: !flag('offline') });
    console.log(JSON.stringify(result, null, 2)); return;
  }
  if (command === 'status' || command === 'config') {
    const home = directory(), cfg = normalizeConfig(readJSON(join(home, 'config.json'), {})), st = readJSON(join(home, 'state.json')), aru = readJSON(join(home, 'aru.json'));
    console.log(JSON.stringify(command === 'config' ? publicConfig(cfg) : { version: VERSION, directory: home, paired: !!aru, collaborator: aru?.collaboratorName || null,
      paused: cfg.simulation.paused, lastSettlement: st?.lastSettlement ? { source: st.lastSettlement.source, reason: st.lastSettlement.reason } : null, consecutive: st?.chain?.count || 0 }, null, 2)); return;
  }
  if (command === 'persona') {
    console.log('融合版不要求回复数值标签。请删除旧人设中强制输出【状态值】的片段，保留原有性格和记忆。\\n正常聊天可通过只读 /api/context 接入状态摘要；后台小模型只负责结算，主动消息仍由原协作者生成。'); return;
  }
  if (command === 'install-service') {
    const home = directory();
    if (serviceRunning('aru-companion')) throw new Error('原版服务仍运行；请先使用观察模式试用。不会自动停用原版或安装第二个主动服务。');
    if (!readJSON(join(home, 'aru.json'))) throw new Error('先 pair 或 import-legacy，再安装融合版服务');
    // A profile-specific entry keeps custom homes working on all existing platform installers.
    const script = join(home, 'service-entry.mjs');
    const content = 'import { startCompanion } from ' + JSON.stringify(pathToFileURL(fileURLToPath(import.meta.url)).href) + ';\\nawait startCompanion({ home: ' + JSON.stringify(home) + ' });\\n';
    atomicText(script, content.replaceAll('\\n', '\n'));
    console.log(installService({ name: SERVICE_NAME, description: 'Aru 融合伴侣', script, logFile: join(home, 'service.log') })); return;
  }
  if (command === 'uninstall-service') { uninstallService(SERVICE_NAME); console.log('已停止融合版服务；数据和原版服务保留。'); return; }
  if (command === 'restart') {
    const ok = restartService(SERVICE_NAME);
    console.log(ok ? '已重启融合版服务。' : '无法重启融合版服务；请检查服务是否已安装及当前终端权限。');
    if (!ok) process.exitCode = 1;
    return;
  }
  console.log('用法：node companion/aru-companion.mjs <demo|run|connect|switch|pair|import-legacy|status|config|persona|install-service|uninstall-service|restart> [--home 路径]\\n先体验：node companion/aru-companion.mjs demo --open');
  if (command) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error('融合伴侣：' + e.message); process.exitCode = 1; });
