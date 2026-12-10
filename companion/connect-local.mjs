import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJSON } from './storage.mjs';
import { normalizeConfig } from './config.mjs';
import { AruClient } from './aru-client.mjs';
import { findAruHost, serviceRunning, openFile } from './platform.mjs';

const CLI = fileURLToPath(new URL('./aru-companion.mjs', import.meta.url));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function verifyTarget(credentials, inventory, name) {
  const target = inventory.collaborators?.find(c => c.collaboratorId === credentials.collaboratorId && !c.archivedAt);
  if (!target || (name && target.displayName !== name)) throw new Error('现有融合版配对不属于指定协作者，已保留配置；请检查后选择独立目录。');
  return target;
}

// Check both authenticated local telemetry and the Host's own persisted pages.
// A loaded launchd job alone does not prove successful integration.
export async function verifyConnection({ home, client, fetchImpl = fetch }) {
  const cfg = normalizeConfig(readJSON(join(home, 'config.json'), {}));
  const secrets = readJSON(join(home, 'secrets.json'));
  const state = readJSON(join(home, 'state.json'));
  if (!secrets?.adminToken || !state?.rules?.emotion || !state?.surfaces?.dashboard || !state?.surfaces?.settings) return null;
  if (!['127.0.0.1', '::1'].includes(cfg.server.host) || !cfg.server.port) throw new Error('一键连接只支持固定的本机面板端口；请先检查融合版 server 配置。');
  const url = 'http://' + (cfg.server.host === '::1' ? '[::1]' : cfg.server.host) + ':' + cfg.server.port;
  const response = await fetchImpl(url + '/api/state', {
    headers: { authorization: 'Bearer ' + secrets.adminToken }, signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) return null;
  const snapshot = await response.json();
  if (snapshot.demo || snapshot.status?.mode !== 'live' || !snapshot.status?.hostConnected || snapshot.status?.lastError) return null;
  const [initiative, dashboard, settings] = await Promise.all([
    client.initiative(), client.surface(state.surfaces.dashboard), client.surface(state.surfaces.settings),
  ]);
  if (!initiative.rules?.some(r => r.ruleId === state.rules.emotion && !r.archivedAt)) return null;
  for (const surface of [dashboard, settings]) {
    let page;
    try { page = JSON.parse(surface.stateJSON); } catch { return null; }
    if (surface.archivedAt || page.telemetry?.status?.mode !== 'live' || !page.telemetry?.status?.hostConnected) return null;
  }
  return { url, hasConversation: !!snapshot.lastUser, settlementModelConfigured: !!(cfg.settlement.baseUrl && cfg.settlement.model && (cfg.settlement.apiKeyFile || process.env[cfg.settlement.apiKeyEnv])) };
}

export async function connectLocal({ home, name, restart = false, log = console.log, fetchImpl = fetch,
  run = args => execFileSync(process.execPath, [CLI, ...args], { stdio: 'inherit' }),
  hostFinder = findAruHost, running = serviceRunning, verify = verifyConnection,
  open = openFile, sleep = wait, attempts = 20,
} = {}) {
  if (running('aru-companion')) throw new Error('原版伴侣服务正在运行；请先停止原版，避免两个主动消息服务同时工作。');
  let credentials = readJSON(join(home, 'aru.json'));
  if (!credentials) {
    const host = hostFinder();
    if (!host?.port) throw new Error('没有找到本机 Aru Host；请先在 Aru Host 中启动服务。');
    // No pairing command or service write before verifying Host reachability.
    try { await fetchImpl('http://127.0.0.1:' + host.port + '/', { signal: AbortSignal.timeout(3000) }); }
    catch { throw new Error('连不到本机 Aru Host。请先确认 Aru Host 正在运行，再双击连接文件。'); }
    log('正在为融合版建立独立配对，Aru Host 可能短暂重启。');
    run(['pair', '--home', home, ...(name ? ['--name', name] : [])]);
    credentials = readJSON(join(home, 'aru.json'));
    if (!credentials) throw new Error('配对没有完成；尚未安装服务。');
  }
  const client = new AruClient(credentials, { fetchImpl });
  const target = verifyTarget(credentials, await client.request('GET', '/aru/v1/hosted-collaborators'), name);
  await client.conversations();
  const cfg = normalizeConfig(readJSON(join(home, 'config.json'), {}));
  if (!['127.0.0.1', '::1'].includes(cfg.server.host) || !cfg.server.port) throw new Error('请使用固定的本机面板端口后再连接。');
  log('已确认目标：' + target.displayName + '。正在启动融合版独立服务。');
  if (!running('aru-companion-fusion')) run(['install-service', '--home', home]);
  else if (restart) { log('正在重启已有融合版服务以加载更新；保留配对与设置。'); run(['restart', '--home', home]); }
  else log('融合版服务已运行，正在核对连接；不会重复配对或重装。');
  let result;
  for (let i = 0; i < attempts; i++) {
    try { result = await verify({ home, client, fetchImpl }); } catch { /* Startup may not have published telemetry yet. */ }
    if (result) break;
    if (i + 1 < attempts) await sleep(1000);
  }
  if (!result) throw new Error('服务已申请启动，但尚未验证到 Host 页面与状态同步。请查看 ' + join(home, 'service.log') + '；不要反复配对。');
  log('连接成功：' + target.displayName + ' 的心智面板、设置页和原生主动约定已核对。');
  if (!result.hasConversation) log(target.displayName + '还没有对话。请在 Aru 里聊一轮，随后面板会产生第一条心情记录。');
  if (!result.settlementModelConfigured) log('小模型尚未配置密钥，目前使用确定性规则结算；可在本机设置页单独配置。不会读取 Aru 钥匙串。');
  log('开机启动已启用。数据目录：' + home);
  log('面板：' + result.url + '（Aru 内的两个页面也可直接打开）');
  open(result.url);
  return result;
}
