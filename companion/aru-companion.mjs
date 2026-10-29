#!/usr/bin/env node
// Aru 情绪伴侣（aru-companion）：给 Aru Host 的电脑协作者加上「焦虑追发」和「主动找你」。
//
//   node aru-companion.mjs pair [--name Ke] [--link aru://pair?...] [--reuse-wechat]
//   node aru-companion.mjs run
//   node aru-companion.mjs persona          打印要粘到协作者人设里的状态值说明
//   node aru-companion.mjs config           显示配置文件位置和当前配置
//   node aru-companion.mjs status
//   node aru-companion.mjs install-service | uninstall-service | restart   (开机自启：macOS / Linux / Windows)
//
// 工作方式：程序盯着协作者最近的对话。协作者每次回复都带一行状态值（如 [焦虑值:60]），
// 程序据此算出追发时间；到点而用户还没回，就通过 Aru 自带的「主动约定」让协作者自己
// 再说一句——用的是协作者完整的人设、记忆和对话上下文，记录也留在 Aru 里。
// 用户长时间不说话时，同样方式触发「主动找你」。睡眠时段内保持安静。
//
// 零依赖，Node >= 18。MIT License。

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { settingsPageHTML } from "./settings-page.mjs";
import { findAruHost, hostBaseUrl, installService, requestPairingLink, restartService, uninstallService } from "./platform.mjs";

const DATA_DIR = process.env.ARU_COMPANION_HOME || join(homedir(), ".aru-companion");
const FILES = {
  aru: join(DATA_DIR, "aru.json"),
  config: join(DATA_DIR, "config.json"),
  state: join(DATA_DIR, "state.json"),
  log: join(DATA_DIR, "companion.log"),
};
const SERVICE_NAME = "aru-companion";
const TICK_MS = Number(process.env.ARU_COMPANION_TICK_MS) || 3000;
const ACTIVE = new Set(["queued", "starting", "streaming", "waitingApproval", "toolRunning"]);

const DEFAULT_CONFIG = {
  // 规则标题前缀。装了 Aru 微信桥并想让追发同时发到微信，就保留「微信·」。
  titlePrefix: "",
  anxiety: {
    enabled: true,
    field: "焦虑值",        // 状态值字段名
    threshold: 50,          // 低于这个值不追发（0-100）
    minDelaySec: 15,        // 焦虑值 = 100 时等多久
    maxDelaySec: 180,       // 焦虑值 = 阈值 时等多久
    maxChain: 10,           // 用户不回时最多连续追发几次
    risePerMinute: 1,       // 你不说话时，焦虑值每分钟自动 +几（0 = 不自动涨）
    stepPerFollowUp: 10,    // 每追发一次，焦虑值至少比上一次高几（0 = 完全听协作者自己的）
    // 追发时交给协作者的提示词。可用变量：{{count}} 第几次 {{max}} 上限 {{silence}} 对方多久没说话
    // {{now}} 当前时间 {{field}} 字段名 {{value}} 上一条的焦虑值 {{name}} 协作者名字
    prompt: [
      "[对方没有回复你的消息，距对方上次说话已过约 {{silence}}。这是你第 {{count}} 次追发。]",
      "现在是 {{now}}。按你此刻的{{field}}（上一条是 {{value}}）和人设，决定要不要再发、发什么。",
      "像真人发手机消息一样用短句，想连发几条就用空行隔开，不要重复之前说过的话；也可以选择不说话，只输出状态值。",
      "照常在回复开头输出状态值（包括{{field}}）。",
    ],
  },
  idle: {
    enabled: true,
    minMinutes: 180,        // 用户多久没说话后主动找（在 min~max 之间随机）
    maxMinutes: 300,
    maxConsecutive: 3,      // 用户一直不回时最多主动找几次
    // 主动找你时交给协作者的提示词，变量同上
    prompt: [
      "[对方已经约 {{silence}} 没有和你说话了。这是你第 {{count}} 次主动找对方。]",
      "现在是 {{now}}。按你的人设、你们现在的关系和最近聊过的内容，自然地主动找对方。不要编造没发生过的事。",
      "像真人发手机消息一样用短句，想连发几条就用空行隔开。照常在回复开头输出状态值。",
    ],
  },
  quietHours: {
    enabled: true,
    start: "23:00",
    end: "07:00",
    appliesToAnxiety: true, // 睡眠时段内焦虑追发也暂停
  },
  delivery: {
    phoneNotify: true,      // 触发时同时推送通知到手机 Aru App（只想收微信就关掉）
    followChannel: true,    // 装了微信桥时：你最后在 App 里说话 → 推到 App；最后在微信里说话 → 只走微信
  },
  timeZone: "",             // 留空用电脑时区
};

// ───────────────────────── 小工具 ─────────────────────────

function ensureDir() { mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 }); try { chmodSync(DATA_DIR, 0o700); } catch {} }
function readJSON(path, fallback = null) { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; } }
function writeJSON(path, value) {
  ensureDir();
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, path);
}
function log(msg) {
  const line = `[${new Date().toLocaleString("zh-CN", { hour12: false })}] ${msg}`;
  console.log(line);
  try { ensureDir(); writeFileSync(FILES.log, line + "\n", { flag: "a", mode: 0o600 }); } catch {}
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function arg(name) { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; }
const flag = (name) => process.argv.includes(`--${name}`);
function die(msg) { console.error(`❌ ${msg}`); process.exit(1); }

const PAGE_KEYS = ["anxiety", "idle", "quietHours", "delivery"]; // 设置页能改的部分
function mergeConfig(base, extra) {
  return Object.fromEntries(Object.entries(base).map(([k, v]) =>
    [k, v && typeof v === "object" && !Array.isArray(v) ? mergeConfig(v, extra?.[k] ?? {}) : (extra?.[k] ?? v)]));
}
// 优先级：默认值 < config.json < Aru 设置页里保存的设置
function loadConfig(pageSettings = null) {
  const file = mergeConfig(DEFAULT_CONFIG, readJSON(FILES.config, {}));
  if (!pageSettings) return file;
  return mergeConfig(file, Object.fromEntries(PAGE_KEYS.filter((k) => pageSettings[k]).map((k) => [k, pageSettings[k]])));
}
const pick = (cfg) => Object.fromEntries(PAGE_KEYS.map((k) => [k, cfg[k]]));

function clockMinutes(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      ...(timeZone ? { timeZone } : {}) }).formatToParts(date);
    const get = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    return get("hour") * 60 + get("minute");
  } catch { return date.getHours() * 60 + date.getMinutes(); }
}
function parseHHMM(s) { const [h, m] = String(s).split(":").map(Number); return (h || 0) * 60 + (m || 0); }
export function inQuietHours(cfg, date = new Date()) {
  if (!cfg.quietHours.enabled) return false;
  const now = clockMinutes(date, cfg.timeZone), s = parseHHMM(cfg.quietHours.start), e = parseHHMM(cfg.quietHours.end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}
function nowText(cfg) {
  try {
    return new Intl.DateTimeFormat("zh-CN", { dateStyle: "full", timeStyle: "short",
      ...(cfg.timeZone ? { timeZone: cfg.timeZone } : {}) }).format(new Date());
  } catch { return new Date().toLocaleString("zh-CN"); }
}
function durationText(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 90) return `${s} 秒`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} 分钟`;
  const h = Math.floor(m / 60), rest = m % 60;
  return rest ? `${h} 小时 ${rest} 分钟` : `${h} 小时`;
}

export function renderPrompt(template, vars) {
  const text = Array.isArray(template) ? template.join("\n") : String(template ?? "");
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

// 从回复里读状态值：支持 [焦虑值:60] / [焦虑值：60] / 焦虑值: 60%
export function readStateValue(text, field) {
  const esc = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = String(text ?? "").match(new RegExp(`${esc}\\s*[:：]\\s*(-?\\d+(?:\\.\\d+)?)`));
  return m ? Number(m[1]) : null;
}
// 焦虑值随沉默上涨：从 start 开始每分钟 +rate；找到「焦虑值够高且已经等够对应时间」的最早时刻（毫秒，相对上一条回复）
export function anxietyDue(start, a, horizonMs = 24 * 3600_000) {
  const rate = Math.max(0, Number(a.risePerMinute) || 0);
  const effAt = (ms) => Math.min(100, start + (rate * ms) / 60_000);
  for (let ms = 0; ms <= horizonMs; ms += 5000) {
    const d = anxietyDelaySec(effAt(ms), a);
    if (d !== null && ms >= d * 1000) return { dueMs: ms, effAt };
    if (rate === 0 && d === null) break; // 不会涨，也就永远到不了阈值
  }
  return { dueMs: null, effAt };
}

// 焦虑值 → 等待秒数：阈值 → 最长等待，100 → 最短等待，中间线性
export function anxietyDelaySec(value, a) {
  if (value === null || value < a.threshold) return null;
  const range = 100 - a.threshold;
  const t = range > 0 ? Math.min(1, (value - a.threshold) / range) : 1;
  return Math.round(a.maxDelaySec + t * (a.minDelaySec - a.maxDelaySec));
}

// ───────────────────────── Aru Host ─────────────────────────


class AruError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
async function aruFetch(cfg, method, path, body) {
  const res = await fetch(cfg.baseUrl + path, {
    method,
    headers: { authorization: `Bearer ${cfg.credential}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new AruError(res.status, data?.error ?? data?.code ?? `http_${res.status}`, data?.message ?? text.slice(0, 200));
  return data;
}

async function cmdPair() {
  let cfg;
  const wechat = join(homedir(), ".aru-wechat/aru.json");
  if (flag("reuse-wechat")) {
    cfg = readJSON(wechat);
    if (!cfg) die("没找到 Aru 微信桥的配对信息（~/.aru-wechat/aru.json）");
    cfg = { baseUrl: cfg.baseUrl, serverId: cfg.serverId, deviceId: cfg.deviceId, credential: cfg.credential };
    console.log("沿用 Aru 微信桥的配对凭证（不需要重启 Aru Host）");
  } else {
    let link = arg("link");
    const host = link ? null : findAruHost();
    if (!link) {
      if (!host) die("没找到这台电脑上的 Aru Host。请先装好 Aru Host；如果 Aru 装在别的机器上，用 --link 传入它的配对链接。");
      console.log(`正在向${host.label}申请一次性配对链接（Host 会重启几秒）…`);
      link = requestPairingLink(host);
      if (!link) die("没拿到配对链接，请检查 Aru Host 是否在运行。");
    }
    const q = new URL(link).searchParams;
    const baseUrl = arg("base-url") || hostBaseUrl(host, link);
    const res = await fetch(`${baseUrl}/aru/v1/pair`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ pairingToken: q.get("pairingToken"), deviceLabel: "情绪伴侣" }),
    });
    const grant = await res.json().catch(() => ({}));
    if (!res.ok || !grant.credentialSecret) die(`配对失败：${grant.message ?? res.status}`);
    cfg = { baseUrl, serverId: grant.serverId, deviceId: grant.deviceId, credential: grant.credentialSecret };
  }
  const inv = await aruFetch(cfg, "GET", "/aru/v1/hosted-collaborators");
  const list = (inv?.collaborators ?? []).filter((c) => !c.archivedAt);
  if (!list.length) die("Aru Host 里还没有电脑协作者");
  const wanted = arg("name");
  const pick = wanted ? list.find((c) => c.displayName === wanted) : list.length === 1 ? list[0] : null;
  if (!pick) { console.log("有多个协作者，请用 --name 指定："); list.forEach((c) => console.log(`  - ${c.displayName}`)); die("未选择协作者"); }
  writeJSON(FILES.aru, { ...cfg, collaboratorId: pick.collaboratorId, collaboratorName: pick.displayName });
  if (!existsSync(FILES.config)) {
    const initial = structuredClone(DEFAULT_CONFIG);
    if (existsSync(wechat)) { initial.titlePrefix = "微信·"; initial.delivery.phoneNotify = false; }
    writeJSON(FILES.config, initial);
  }
  console.log(`✅ 已配对协作者「${pick.displayName}」。配置文件：${FILES.config}`);
  console.log("下一步：运行 persona，把输出的说明粘到协作者的「指令与记忆」里。");
}

// ───────────────────────── 伴侣 ─────────────────────────

const KIND = {
  anxiety: { title: "情绪追发", goal: "用户没回消息时，按自己此刻的情绪决定是否追发" },
  idle: { title: "主动找你", goal: "用户很久没说话时，按人设自然地主动开启聊天" },
};

class Companion {
  constructor() {
    this.aru = readJSON(FILES.aru);
    if (!this.aru) die("还没配对，请先运行：node aru-companion.mjs pair");
    this.base = `/aru/v1/hosted-collaborators/${this.aru.collaboratorId}`;
    this.state = { rules: {}, convs: {}, ...readJSON(FILES.state, {}) };
    // 第一次运行：从现在开始计时，不为装之前的旧对话突然发消息
    this.state.since ??= Date.now();
    this.name = this.aru.collaboratorName || "协作者";
    this.cache = new Map(); // conversationId → { updatedAt, data }
  }
  save() { writeJSON(FILES.state, this.state); }

  // 确保两条专用主动约定存在（停用状态，只在需要时由本程序手动触发）
  async ensureRules(cfg) {
    const init = await aruFetch(this.aru, "GET", `${this.base}/initiative`);
    for (const kind of Object.keys(KIND)) {
      const title = cfg.titlePrefix + KIND[kind].title;
      let rule = (init.rules ?? []).find((r) => r.ruleId === this.state.rules[kind] && !r.archivedAt);
      if (!rule) {
        const created = await aruFetch(this.aru, "POST", `${this.base}/initiative`, {
          expectedRevision: (await aruFetch(this.aru, "GET", `${this.base}/initiative`)).revision,
          title, goal: KIND[kind].goal, instructions: "由情绪伴侣程序在触发时填写", enabled: false,
          scheduleKind: "one_time", notificationsEnabled: true,
        });
        rule = created.rules.at(-1);
        this.state.rules[kind] = rule.ruleId; this.save();
        log(`🆕 已在 Aru 建立主动约定「${title}」`);
      } else if (rule.title !== title) {
        await this.updateRule(rule.ruleId, { title });
      }
    }
  }
  async updateRule(ruleId, body) {
    const init = await aruFetch(this.aru, "GET", `${this.base}/initiative`);
    return aruFetch(this.aru, "PUT", `${this.base}/initiative/rules/${ruleId}`, { expectedRevision: init.revision, ...body });
  }
  async fire(kind, conversationId, instructions, notify) {
    const ruleId = this.state.rules[kind];
    await this.updateRule(ruleId, { instructions, conversationMode: "fixed", conversationId, enabled: false,
      notificationsEnabled: notify !== false });
    const init = await aruFetch(this.aru, "GET", `${this.base}/initiative`);
    await aruFetch(this.aru, "POST", `${this.base}/initiative/rules/${ruleId}/run`, { expectedRevision: init.revision });
  }

  // 手机通知开不开：跟着你最后说话的渠道走（读微信桥记下的「哪些话来自微信」）
  notifyFor(cfg, lastUserId) {
    if (!cfg.delivery.followChannel) return cfg.delivery.phoneNotify;
    const wx = readJSON(join(process.env.ARU_WECHAT_HOME || join(homedir(), ".aru-wechat"), "state.json"));
    if (!wx) return cfg.delivery.phoneNotify; // 没装微信桥
    return !(wx.wxUserIds ?? []).includes(lastUserId);
  }

  async conversation(meta) {
    const hit = this.cache.get(meta.conversationId);
    if (hit && hit.updatedAt === meta.updatedAt) return hit.data;
    const data = await aruFetch(this.aru, "GET", `${this.base}/conversations/${meta.conversationId}?window=1`);
    this.cache.set(meta.conversationId, { updatedAt: meta.updatedAt, data });
    return data;
  }

  async tick(cfg) {
    const inv = await aruFetch(this.aru, "GET", `${this.base}/conversations`);
    const conv = (inv?.conversations ?? []).filter((c) => !c.archivedAt).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!conv || (conv.activeTurn && ACTIVE.has(conv.activeTurn.state))) return;
    const data = await this.conversation(conv);
    const msgs = (data.messages ?? []).filter((m) => m.status === "completed" || m.role === "user");
    const lastUserIdx = msgs.map((m) => m.role).lastIndexOf("user");
    if (lastUserIdx < 0) return;
    const lastUser = msgs[lastUserIdx];
    const after = msgs.slice(lastUserIdx + 1).filter((m) => m.role === "assistant" && m.status === "completed");
    const last = after.at(-1);
    if (!last) return; // 还没回复这条

    // 每段「用户说话 → 后续」一套计数；用户一开口就重置
    let st = this.state.convs[conv.conversationId];
    if (!st || st.lastUserId !== lastUser.messageId) {
      st = this.state.convs[conv.conversationId] = { lastUserId: lastUser.messageId, anxiety: 0, idle: 0, firedFor: null, idleDelayMs: null, retryAt: 0 };
      this.state.convs = Object.fromEntries(Object.entries(this.state.convs).slice(-20));
      this.save();
    }
    if (st.firedFor === last.messageId) return;      // 这条回复已经触发过一次
    const now = Date.now();
    if (now < st.retryAt) return;
    const lastAt = Math.max(Number(last.updatedAt) || 0, Number(last.createdAt) || 0, this.state.since);
    const userAt = Number(lastUser.createdAt) || now;
    const quiet = inQuietHours(cfg);

    // 1) 焦虑追发
    const a = cfg.anxiety;
    const value = a.enabled ? readStateValue(last.content, a.field) : null;
    // 起点：协作者自己给的值；追发链里每次至少比上一次高 stepPerFollowUp
    const start = value === null ? null
      : Math.min(100, st.anxiety > 0 && st.effAnxiety != null ? Math.max(value, st.effAnxiety + (Number(a.stepPerFollowUp) || 0)) : value);
    const { dueMs, effAt } = start === null ? { dueMs: null } : anxietyDue(start, a);
    // 追发过期：错过太久（比如整晚都在睡眠时段）就不再补发「你在忙吗」，交给下面的主动找你
    const overdue = dueMs !== null && now > lastAt + dueMs + 30 * 60_000;
    if (dueMs !== null && st.anxiety < a.maxChain && !overdue) {
      if (now < lastAt + dueMs) return;
      if (quiet && cfg.quietHours.appliesToAnxiety) return;
      const k = st.anxiety + 1;
      const eff = Math.round(effAt(now - lastAt));
      const text = renderPrompt(a.prompt, { count: k, max: a.maxChain, silence: durationText(now - userAt),
        now: nowText(cfg), field: a.field, value: eff, name: this.name })
        + (eff > value ? `\n（你的${a.field}因为一直等不到回复，已经涨到 ${eff} 了，回复开头的${a.field}不要低于它。）` : "");
      st.effAnxiety = eff;
      return this.trigger("anxiety", conv.conversationId, text, st, last.messageId, cfg,
        `焦虑值 ${value}${eff !== value ? ` → 涨到 ${eff}` : ""} → 第 ${k} 次追发`);
    }

    // 2) 主动找你（焦虑追发不再进行时才考虑）
    const i = cfg.idle;
    if (!i.enabled || st.idle >= i.maxConsecutive) return;
    if (!st.idleDelayMs || st.idleFor !== last.messageId) {
      const min = Math.max(1, i.minMinutes), max = Math.max(min, i.maxMinutes);
      st.idleDelayMs = Math.round((min + Math.random() * (max - min)) * 60_000);
      st.idleFor = last.messageId; this.save();
    }
    if (now < lastAt + st.idleDelayMs || quiet) return;
    const text = renderPrompt(i.prompt, { count: st.idle + 1, max: i.maxConsecutive, silence: durationText(now - userAt),
      now: nowText(cfg), field: a.field, value: value ?? "", name: this.name });
    return this.trigger("idle", conv.conversationId, text, st, last.messageId, cfg, `已 ${durationText(now - userAt)} 没说话 → 第 ${st.idle + 1} 次主动找`);
  }

  async trigger(kind, conversationId, text, st, forMessageId, cfg, note) {
    try {
      await this.fire(kind, conversationId, text, this.notifyFor(cfg, st.lastUserId));
      st[kind] += 1; st.firedFor = forMessageId; this.save();
      log(`💬 ${note}`);
    } catch (e) {
      st.retryAt = Date.now() + 30_000; this.save();
      log(`⚠️ 触发失败（30 秒后重试）：${e.message}`);
    }
  }

  // —— Aru 设置页 ——
  async readPageSettings() {
    if (!this.state.surfaceId) return null;
    const path = `${this.base}/surfaces/${this.state.surfaceId}`;
    const surface = await aruFetch(this.aru, "GET", path);
    let best = null;
    try { const st = JSON.parse(surface.stateJSON || "{}"); if (st?.settings) best = st; } catch {}
    try {
      const ev = await aruFetch(this.aru, "GET", `${path}/events`);
      const last = [...(ev?.events ?? [])].reverse().find((e) => e.type === "settings" && e.payload?.settings);
      if (last && (!best || (last.payload.savedAt ?? last.createdAt) > (best.savedAt ?? 0))) best = last.payload;
    } catch {}
    const savedAt = best?.savedAt ?? null;
    if (this.pageRead && savedAt !== this.pageSavedAt) log("⚙️ 已应用设置页里的新设置");
    this.pageSavedAt = savedAt; this.pageRead = true;
    return best?.settings ?? null;
  }
  async ensurePage(effective) {
    const html = settingsPageHTML({ ...pick(effective), __defaults: pick(DEFAULT_CONFIG) });
    if (this.state.surfaceId) {
      try {
        const cur = await aruFetch(this.aru, "GET", `${this.base}/surfaces/${this.state.surfaceId}`);
        if (cur.archivedAt) throw new AruError(404, "archived", "archived");
        if (cur.sourceHTML !== html) {
          await aruFetch(this.aru, "PUT", `${this.base}/surfaces/${this.state.surfaceId}`, { expectedRevision: cur.revision, sourceHTML: html, note: "同步当前设置" });
        }
        return;
      } catch (e) { if (e.status !== 404) throw e; }
    }
    const created = await aruFetch(this.aru, "POST", `${this.base}/surfaces`, { title: "情绪伴侣设置", sourceHTML: html, networkAccess: "none" });
    this.state.surfaceId = created.surfaceId; this.save();
    log("🆕 已在 Aru 发布「情绪伴侣设置」页面：在 Aru App 里打开协作者的「页面」就能调整");
  }

  async run() {
    try { fillConfigFile(); } catch {}
    log(`🚀 情绪伴侣启动：协作者「${this.name}」（${this.aru.baseUrl}）`);
    let ready = false, lastErr = "", pageSettings = null, pageCheckedAt = 0, pageSyncedAt = 0;
    for (;;) {
      try {
        if (Date.now() - pageCheckedAt > 5000) {
          pageCheckedAt = Date.now();
          pageSettings = await this.readPageSettings().catch(() => pageSettings);
        }
      } catch {}
      const cfg = loadConfig(pageSettings);
      try {
        if (!ready) { await this.ensureRules(cfg); ready = true; }
        if (Date.now() - pageSyncedAt > 60_000) { pageSyncedAt = Date.now(); await this.ensurePage(cfg); }
        await this.tick(cfg);
        lastErr = "";
      } catch (e) {
        const msg = /fetch failed/.test(e.message) ? "连不上 Aru Host，等它启动" : e.message;
        if (msg !== lastErr) log(`⚠️ ${msg}`);
        lastErr = msg;
        if (e.status === 401) { log("❌ 凭证失效，请重新运行 pair"); await sleep(60_000); }
        if (e.status === 404) ready = false; // 规则可能被删了，重新建
        await sleep(5000);
      }
      await sleep(TICK_MS);
    }
  }
}

// ───────────────────────── 其他命令 ─────────────────────────

function cmdPersona() {
  const cfg = loadConfig();
  console.log(`把下面这段加到协作者「指令与记忆」的人设末尾：

【状态值】
每次回复的第一行，先输出你此刻的状态值，格式固定为：
[好感度:X][占有欲:X][${cfg.anxiety.field}:X]
X 是 0-100 的整数，根据这一轮对话的情绪起伏在上一次的基础上增减。
${cfg.anxiety.field}表示你有多在意对方没回你、有多想再找对方：越高，越容易追着发消息。
状态值只是给系统看的，不要在正文里提到它。

【聊天方式】
像真人发手机消息一样说话：用短句，想分几条发就用空行隔开，不要长篇大论。`);
}
function fillConfigFile() {
  // 把新版本增加的设置项补进用户的配置文件（保留用户已改的值），方便直接编辑
  const merged = loadConfig();
  if (JSON.stringify(readJSON(FILES.config)) !== JSON.stringify(merged)) writeJSON(FILES.config, merged);
}
function cmdConfig() {
  fillConfigFile();
  console.log(`配置文件：${FILES.config}（改完保存即可，几秒内自动生效）\n`);
  console.log(JSON.stringify(loadConfig(), null, 2));
}
function cmdStatus() {
  const aru = readJSON(FILES.aru), cfg = loadConfig();
  console.log(`配对：${aru ? `✅ 协作者「${aru.collaboratorName}」 @ ${aru.baseUrl}` : "❌ 未配对"}`);
  console.log(`焦虑追发：${cfg.anxiety.enabled ? `开（${cfg.anxiety.field} ≥ ${cfg.anxiety.threshold} 时，${cfg.anxiety.maxDelaySec}–${cfg.anxiety.minDelaySec} 秒后追发，最多 ${cfg.anxiety.maxChain} 次）` : "关"}`);
  console.log(`主动找你：${cfg.idle.enabled ? `开（${cfg.idle.minMinutes}–${cfg.idle.maxMinutes} 分钟没说话时，最多 ${cfg.idle.maxConsecutive} 次）` : "关"}`);
  console.log(`睡眠免打扰：${cfg.quietHours.enabled ? `${cfg.quietHours.start}–${cfg.quietHours.end}${inQuietHours(cfg) ? "（现在是睡眠时段）" : ""}` : "关"}`);
}
function cmdInstallService() {
  const msg = installService({ name: SERVICE_NAME, description: "Aru 情绪伴侣", script: fileURLToPath(import.meta.url),
    logFile: join(DATA_DIR, "service.log") });
  console.log(`✅ ${msg}，并已启动。日志：${FILES.log}`);
}
function cmdUninstallService() { uninstallService(SERVICE_NAME); console.log("已停止自动运行"); }
function cmdRestart() {
  const a = restartService(SERVICE_NAME), b = restartService("aru-wechat");
  console.log(a ? "✅ 已重启情绪伴侣" : "情绪伴侣还没设置自动运行（先运行 install-service）");
  if (b) console.log("✅ 已重启微信桥");
}

const commands = {
  pair: cmdPair, run: () => new Companion().run(), persona: cmdPersona, config: cmdConfig, status: cmdStatus,
  "install-service": cmdInstallService, "uninstall-service": cmdUninstallService, restart: cmdRestart,
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = commands[process.argv[2]];
  if (!cmd) { console.log("用法：node aru-companion.mjs <pair|run|persona|config|status|install-service|uninstall-service|restart>"); process.exit(process.argv[2] ? 1 : 0); }
  Promise.resolve().then(cmd).catch((e) => die(e.message));
}
