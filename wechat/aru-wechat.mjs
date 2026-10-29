#!/usr/bin/env node
// aru-wechat：把微信接到 Aru Host 的电脑协作者（例如 Ke）。
//
//   node aru-wechat.mjs pair [--name Ke] [--link aru://pair?...]   与本机 Aru Host 配对
//   node aru-wechat.mjs login                                      扫码绑定微信机器人
//   node aru-wechat.mjs run                                        前台运行桥
//   node aru-wechat.mjs install-service | uninstall-service | restart   开机自动运行（macOS / Linux / Windows）
//   node aru-wechat.mjs status                                     查看状态
//
// 零依赖，Node >= 18。微信走腾讯官方 iLink Bot 通道；协议参考
// wechat-channel (MIT, https://github.com/li1bai0/wechat-channel)。
// Aru 一侧只用 Aru Host 公开的设备 HTTP 接口（配对 + hosted-collaborators conversations）。

import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findAruHost, hostBaseUrl, installService, openFile, qrToTerminal, requestPairingLink, restartService, uninstallService } from "./platform.mjs";

const DATA_DIR = process.env.ARU_WECHAT_HOME || join(homedir(), ".aru-wechat");
const FILES = {
  aru: join(DATA_DIR, "aru.json"),          // Host 地址、设备凭证、协作者
  account: join(DATA_DIR, "account.json"),  // 微信机器人凭证
  state: join(DATA_DIR, "state.json"),      // 游标、当前对话、待确认请求
  log: join(DATA_DIR, "bridge.log"),
  qr: join(DATA_DIR, "login-qr.html"),
};
const ILINK_BASE = process.env.ARU_WECHAT_ILINK_BASE || "https://ilinkai.weixin.qq.com";
const BASE_INFO = { channel_version: "1.0.2" };
const SERVICE_NAME = "aru-wechat";
const MAX_PART = 900;      // 单条微信字数
const MAX_PARTS = 5;       // 对单条入站消息最多回几条（iLink 有上限）
const POLL_MS = 1500;      // 等待 Ke 回复时的轮询间隔
const NUDGE_AFTER_MS = 45_000;
const PROACTIVE_POLL_MS = 4_000;   // 检查主动消息的间隔
const PROACTIVE_TAG = process.env.ARU_WECHAT_TAG || "微信"; // 主动约定标题含这个词才转发到微信
// 主动消息发到哪：lastChannel = 你最后一句在微信里说的才转发（在 App 里聊时不打扰微信）；always = 总是转发
const FORWARD_MODE = process.env.ARU_WECHAT_FORWARD === "always" ? "always" : "lastChannel";

const DECISIONS = [
  { decision: "allowSession", words: ["都允许", "全部允许", "一直允许", "总是允许", "本次对话都允许", "以后都允许"] },
  { decision: "allowOnce", words: ["允许", "同意", "可以", "好", "好的", "行", "ok", "yes", "批准", "确认"] },
  { decision: "deny", words: ["拒绝", "不允许", "不行", "不要", "不可以", "no", "取消"] },
];
const NEW_WORDS = ["/new", "/新对话", "新对话", "开新对话", "重新开始"];
const STOP_WORDS = ["/stop", "/停", "停", "停下", "别做了"];
const STATUS_WORDS = ["/status", "/状态"];

// ───────────────────────── 小工具 ─────────────────────────

function ensureDir() {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try { chmodSync(DATA_DIR, 0o700); } catch {}
}
function readJSON(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; }
}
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
const norm = (t) => String(t ?? "").replace(/[\s，。？！!?、,.~～]+/g, "").toLowerCase();
function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
function die(msg) { console.error(`❌ ${msg}`); process.exit(1); }

// ───────────────────────── Aru Host ─────────────────────────

class AruError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

async function aruFetch(cfg, method, path, body) {
  const res = await fetch(cfg.baseUrl + path, {
    method,
    headers: { authorization: `Bearer ${cfg.credential}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    throw new AruError(res.status, data?.error ?? data?.code ?? `http_${res.status}`,
      data?.message ?? text.slice(0, 200) ?? `HTTP ${res.status}`);
  }
  return data;
}

async function cmdPair() {
  let link = arg("link");
  const host = link ? null : findAruHost();
  if (!link) {
    if (!host) die("没找到这台电脑上的 Aru Host。请先装好 Aru Host；如果 Aru 装在别的机器上，用 --link 传入它的配对链接。");
    console.log(`正在向${host.label}申请一次性配对链接（Host 会重启几秒，手机端稍后自动重连）…`);
    link = requestPairingLink(host);
    if (!link) die("没拿到配对链接，请检查 Aru Host 是否在运行。");
  }
  const q = new URL(link).searchParams;
  const token = q.get("pairingToken");
  if (!token) die("配对链接里没有 pairingToken");
  // 桥和 Host 在同一台电脑上：直接走本机回环地址，不经过局域网。
  const baseUrl = arg("base-url") || hostBaseUrl(host, link);
  const res = await fetch(`${baseUrl}/aru/v1/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pairingToken: token, deviceLabel: "微信桥" }),
  });
  const grant = await res.json().catch(() => ({}));
  if (!res.ok || !grant.credentialSecret) die(`配对失败：${grant.message ?? res.status}`);
  const cfg = { baseUrl, serverId: grant.serverId, deviceId: grant.deviceId, credential: grant.credentialSecret };

  const inv = await aruFetch(cfg, "GET", "/aru/v1/hosted-collaborators");
  const list = (inv?.collaborators ?? []).filter((c) => !c.archivedAt);
  if (list.length === 0) die("Aru Host 里还没有电脑协作者，请先在「电脑协作者」里新建一个。");
  const wanted = arg("name");
  const pick = wanted ? list.find((c) => c.displayName === wanted) : list.length === 1 ? list[0] : null;
  if (!pick) {
    console.log("有多个协作者，请用 --name 指定：");
    for (const c of list) console.log(`  - ${c.displayName}`);
    die("未选择协作者");
  }
  cfg.collaboratorId = pick.collaboratorId;
  cfg.collaboratorName = pick.displayName;
  writeJSON(FILES.aru, cfg);
  console.log(`✅ 已配对，微信消息将交给协作者「${pick.displayName}」`);
  if (pick.approvalMode === "always_allow") {
    console.log("⚠️ 这个协作者设成了「总是允许」：它调用工具不会来微信问你。想在微信里确认，请在 Aru 里把它改回「每次确认」。");
  }
}

// ───────────────────────── 微信 iLink ─────────────────────────

function ilinkHeaders(token) {
  const h = { "content-type": "application/json", AuthorizationType: "ilink_bot_token", "iLink-App-ClientVersion": "1" };
  if (token) {
    h.authorization = `Bearer ${token}`;
    h["X-WECHAT-UIN"] = Buffer.from(String(randomBytes(4).readUInt32BE(0))).toString("base64");
  }
  return h;
}
async function ilink(base, path, token, body, timeoutMs = 20_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: ilinkHeaders(token),
      body: body === undefined ? undefined : JSON.stringify({ ...body, base_info: BASE_INFO }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`iLink HTTP ${res.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  } finally { clearTimeout(t); }
}

function writeQrPage(data) {
  const html = `<!doctype html><meta charset="utf-8"><title>扫码绑定微信</title>
<style>body{font-family:-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f4fb}
main{background:#fff;padding:32px;border-radius:20px;text-align:center;box-shadow:0 10px 40px #0001}#qr{margin:20px auto}</style>
<main><h2>用微信扫码，绑定 Aru 微信桥</h2><div id="qr"></div><p>扫完在手机上点确认。二维码几分钟内有效，过期会自动刷新，刷新后请重新打开本页。</p></main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>new QRCode(document.getElementById("qr"),{text:${JSON.stringify(data)},width:260,height:260});</script>`;
  ensureDir();
  writeFileSync(FILES.qr, html, { mode: 0o600 });
  return openFile(FILES.qr);
}

async function cmdLogin() {
  let base = ILINK_BASE;
  const fetchQr = async () => {
    const qr = await ilink(base, "ilink/bot/get_bot_qrcode?bot_type=3", null, undefined, 40_000);
    const value = String(qr.qrcode ?? "");
    const scan = String(qr.qrcode_img_content ?? "") || value;
    if (!value) throw new Error(`获取二维码失败：${JSON.stringify(qr).slice(0, 200)}`);
    const opened = writeQrPage(scan);
    console.log("\n用你要聊天的那个微信扫下面的二维码（只有扫码的这个微信能和协作者说话）：\n");
    try { console.log(qrToTerminal(scan)); } catch {}
    console.log(opened ? `\n浏览器里也打开了一份：${FILES.qr}` : `\n二维码显示不全就把窗口拉大；也可以用浏览器打开 ${FILES.qr}`);
    return value;
  };
  let value = await fetchQr();
  let refresh = 0;
  for (;;) {
    let st;
    try {
      st = await ilink(base, `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(value)}`, null, undefined, 40_000);
    } catch (e) { await sleep(2000); continue; }
    const status = String(st.status ?? "wait");
    if (status === "scaned") process.stdout.write("\n已扫码，请在手机上确认…\n");
    else if (status === "scaned_but_redirect" && st.redirect_host) base = `https://${st.redirect_host}`;
    else if (status === "expired") {
      if (++refresh > 3) die("二维码多次过期，请重新运行 login");
      console.log("二维码过期，正在刷新…");
      value = await fetchQr();
    } else if (status === "confirmed") {
      const account = {
        botId: String(st.ilink_bot_id ?? ""),
        token: String(st.bot_token ?? ""),
        baseUrl: String(st.baseurl ?? base) || base,
        userId: String(st.ilink_user_id ?? ""),
        savedAt: new Date().toISOString(),
      };
      if (!account.botId || !account.token) die("确认成功但凭据不完整，请重试");
      writeJSON(FILES.account, account);
      const state = readJSON(FILES.state, {});
      writeJSON(FILES.state, { ...state, syncBuf: "", contextToken: "", typing: null });
      console.log("✅ 微信绑定成功。下一步：node aru-wechat.mjs run（或 install-service 开机自启）");
      return;
    } else process.stdout.write(".");
    await sleep(1500);
  }
}

// ───────────────────────── 桥 ─────────────────────────

// 去掉只给系统看的内容：状态值标签 [好感度:72][焦虑值:60]、[内心]…[/内心]
export function cleanForWeChat(text) {
  return String(text ?? "")
    .replace(/<message_meta>[\s\S]*?<\/message_meta>/g, "") // 模型有时会照抄 Aru 给消息加的时间元数据
    .replace(/\[内心\][\s\S]*?\[\/内心\]/g, "")
    .replace(/\[[^\[\]\n:：]{1,8}[:：]\s*-?\d+(?:\.\d+)?%?\]/g, "")
    .split("\n").map((l) => l.trimEnd()).join("\n")
    .replace(/^\s+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// 像真人连发：按 ||| 和空行拆成几条；条数太多或单条太长时再合并
export function splitText(text) {
  const segments = String(text).split("|||").flatMap((s) => s.split(/\n{2,}/)).map((s) => s.trim()).filter(Boolean);
  if (segments.length > 1 && segments.length <= MAX_PARTS && segments.every((s) => s.length <= MAX_PART)) return segments;
  const parts = [];
  let buf = "";
  for (const para of segments) {
    let p = para.trim();
    if (!p) continue;
    while (p.length > MAX_PART) {
      if (buf) { parts.push(buf); buf = ""; }
      let cut = p.lastIndexOf("\n", MAX_PART);
      if (cut < MAX_PART / 2) cut = Math.max(p.lastIndexOf("。", MAX_PART) + 1, 0);
      if (cut < MAX_PART / 2) cut = MAX_PART;
      parts.push(p.slice(0, cut).trim());
      p = p.slice(cut).trim();
    }
    if (buf && buf.length + p.length + 2 > MAX_PART) { parts.push(buf); buf = ""; }
    buf = buf ? `${buf}\n\n${p}` : p;
  }
  if (buf) parts.push(buf);
  if (parts.length > MAX_PARTS) {
    const kept = parts.slice(0, MAX_PARTS);
    kept[MAX_PARTS - 1] += "\n\n（内容较长，后面省略了，完整回复在 Aru 里看）";
    return kept;
  }
  return parts;
}

function approvalText(approval, name) {
  const d = approval.detail ?? {};
  const what = approval.title || d.toolName || "一个操作";
  let args = "";
  if (d.arguments && Object.keys(d.arguments).length) args = JSON.stringify(d.arguments);
  else if (d.command) args = String(d.command);
  if (args.length > 300) args = args.slice(0, 300) + "…";
  return `🔐 ${name} 想执行：${what}${args ? `\n参数：${args}` : ""}\n\n回复「允许」执行一次，「都允许」本次对话不再问，「拒绝」不执行。`;
}

class Bridge {
  constructor() {
    this.aru = readJSON(FILES.aru);
    this.account = readJSON(FILES.account);
    if (!this.aru) die("还没和 Aru 配对，请先运行：node aru-wechat.mjs pair");
    if (!this.account) die("还没绑定微信，请先运行：node aru-wechat.mjs login");
    this.state = { syncBuf: "", contextToken: "", conversationId: null, pendingApproval: null,
      waitingTurnId: null, seen: [], delivered: [], wxUserIds: [], proactiveSince: Date.now(), ...readJSON(FILES.state, {}) };
    this.state.wxUserIds ??= [];
    this.state.delivered ??= [];
    this.state.proactiveSince ??= Date.now();
    this.queue = [];
    this.working = false;
    this.name = this.aru.collaboratorName || "Ke";
  }
  save() { writeJSON(FILES.state, this.state); }

  // —— 微信发送 ——
  async send(text) {
    const to = this.account.userId;
    const cleaned = cleanForWeChat(text);
    if (!cleaned) return; // 只有状态值（角色选择不说话）
    for (const part of splitText(cleaned)) {
      const msg = {
        from_user_id: "", to_user_id: to, client_id: randomUUID(),
        message_type: 2, message_state: 2,
        item_list: [{ type: 1, text_item: { text: part } }],
      };
      if (this.state.contextToken) msg.context_token = this.state.contextToken;
      try {
        const r = await ilink(this.account.baseUrl, "ilink/bot/sendmessage", this.account.token, { msg });
        if (r?.errcode && r.errcode !== 0) log(`⚠️ 微信发送被拒 errcode=${r.errcode} ${r.errmsg ?? ""}`);
        else log(`📤 已发微信：${part.slice(0, 40)}`);
      } catch (e) { log(`⚠️ 微信发送失败：${e.message}`); }
      await sleep(700);
    }
  }
  async typing(status = 1) {
    try {
      const now = Date.now();
      if (!this.state.typing || now - this.state.typing.at > 600_000) {
        const cfg = await ilink(this.account.baseUrl, "ilink/bot/getconfig", this.account.token,
          { ilink_user_id: this.account.userId, context_token: this.state.contextToken });
        if (!cfg?.typing_ticket) return;
        this.state.typing = { ticket: cfg.typing_ticket, at: now };
      }
      await ilink(this.account.baseUrl, "ilink/bot/sendtyping", this.account.token,
        { ilink_user_id: this.account.userId, typing_ticket: this.state.typing.ticket, status }, 10_000);
    } catch {}
  }

  // —— Aru ——
  async conversation() {
    if (this.state.conversationId) {
      try {
        const c = await aruFetch(this.aru, "GET",
          `/aru/v1/hosted-collaborators/${this.aru.collaboratorId}/conversations/${this.state.conversationId}?window=1`);
        if (!c.archivedAt) return c;
      } catch (e) { if (e.status !== 404) throw e; }
    }
    const c = await aruFetch(this.aru, "POST",
      `/aru/v1/hosted-collaborators/${this.aru.collaboratorId}/conversations`, { title: "微信" });
    this.state.conversationId = c.conversationId;
    this.save();
    log(`🆕 新建 Aru 对话 ${c.conversationId}`);
    return c;
  }
  convPath(suffix = "") {
    return `/aru/v1/hosted-collaborators/${this.aru.collaboratorId}/conversations/${this.state.conversationId}${suffix}`;
  }

  // 等当前回合结束：完成→发回复；需要确认→问微信并返回（不阻塞）。
  async waitTurn(turnId) {
    this.state.waitingTurnId = turnId; this.save();
    const started = Date.now();
    let nudged = false, lastTyping = 0;
    for (;;) {
      const c = await aruFetch(this.aru, "GET", this.convPath("?window=1"));
      const pending = (c.approvals ?? []).find((a) => a.state === "pending" && a.turnId === turnId);
      if (pending) {
        if (this.state.pendingApproval?.approvalId !== pending.approvalId) {
          this.state.pendingApproval = { approvalId: pending.approvalId, turnId };
          this.save();
          await this.typing(2);
          await this.send(approvalText(pending, this.name));
        }
        return;
      }
      const turn = c.activeTurn;
      if (!turn || turn.turnId !== turnId || !["queued", "starting", "streaming", "waitingApproval", "toolRunning"].includes(turn.state)) {
        await this.typing(2);
        const state = turn?.turnId === turnId ? turn.state : "completed";
        const reply = (c.messages ?? []).find((m) => m.messageId === turn?.assistantMessageId)
          ?? [...(c.messages ?? [])].reverse().find((m) => m.role === "assistant");
        if (state === "completed") {
          const text = String(reply?.content ?? "").trim();
          const files = (reply?.attachments ?? []).map((a) => a.filename).filter(Boolean);
          if (files.length) await this.send(`${text}\n\n📎 附件请到 Aru 里查看：${files.join("、")}`);
          else if (text) await this.send(text);
          else await this.send(`（${this.name} 没有文字回复）`);
        } else if (state === "cancelled" || state === "interrupted") {
          if (this.stopping !== turnId) await this.send(`（这次回复被中断了${turn?.failure ? `：${turn.failure}` : ""}）`);
        } else {
          await this.send(`（${this.name} 出错了：${turn?.failure ?? state}）`);
        }
        this.markDelivered(turnId);
        this.state.waitingTurnId = null; this.state.pendingApproval = null; this.save();
        return;
      }
      const now = Date.now();
      if (now - lastTyping > 5000) { lastTyping = now; void this.typing(1); }
      if (!nudged && now - started > NUDGE_AFTER_MS) {
        nudged = true;
        await this.send(`⏳ ${this.name} 还在处理，好了会马上发你。`);
      }
      await sleep(POLL_MS);
    }
  }

  markDelivered(turnId) {
    if (!this.state.delivered.includes(turnId)) this.state.delivered = [...this.state.delivered, turnId].slice(-200);
  }

  // 主动约定：标题含「微信」的，完成后把 Ke 的消息转到微信
  async checkProactive() {
    const base = `/aru/v1/hosted-collaborators/${this.aru.collaboratorId}`;
    const initiative = await aruFetch(this.aru, "GET", `${base}/initiative`);
    this.state.ruleSeen ??= {};
    // 每条约定成功送达后，Host 会更新它的 lastDeliveredAt：以此判断「有新的主动消息」
    const fresh = (initiative?.rules ?? []).filter((r) => String(r.title ?? "").includes(PROACTIVE_TAG)
      && r.lastDeliveredAt && r.lastAttemptAt
      && r.lastDeliveredAt > Math.max(this.state.ruleSeen[r.ruleId] ?? 0, this.state.proactiveSince));
    if (fresh.length === 0) return;
    const inv = await aruFetch(this.aru, "GET", `${base}/conversations`);
    for (const rule of fresh) {
      this.state.ruleSeen[rule.ruleId] = rule.lastDeliveredAt; this.save();
      const found = await this.findProactiveReply(base, inv?.conversations ?? [], rule);
      if (!found) { log(`⚠️ 没找到主动消息「${rule.title}」的内容`); continue; }
      if (this.state.delivered.includes(found.turnId)) continue; // 已在微信对话里发过
      this.markDelivered(found.turnId); this.save();
      if (FORWARD_MODE === "lastChannel" && found.lastUserId && !this.state.wxUserIds.includes(found.lastUserId)) {
        log(`📱 主动消息「${rule.title}」：你最近在 App 里聊，这条只留在 App，不发微信`);
        continue;
      }
      if (!this.state.contextToken) {
        log(`⚠️ 主动消息「${rule.title}」没法发到微信：还没在微信里给机器人发过消息`);
        continue;
      }
      log(`⏰ 转发主动消息「${rule.title}」`);
      await this.send(found.text);
    }
  }
  // 主动回合在 Host 里是「一条系统消息 + Ke 的回复」，按触发时间在对话事件里找到它
  async findProactiveReply(base, conversations, rule) {
    const candidates = conversations.filter((c) => (c.updatedAt ?? 0) >= rule.lastAttemptAt - 5000);
    for (const conv of candidates) {
      const ev = await aruFetch(this.aru, "GET", `${base}/conversations/${conv.conversationId}/events?after=0`);
      const events = ev?.events ?? [];
      const completed = new Set(events.filter((e) => e.kind === "turn.completed").map((e) => e.payload?.turnId));
      const accepted = events
        .filter((e) => e.kind === "message.accepted" && completed.has(e.payload?.turnId)
          && Math.abs(e.at - rule.lastAttemptAt) < 5000)
        .sort((a, b) => Math.abs(a.at - rule.lastAttemptAt) - Math.abs(b.at - rule.lastAttemptAt))[0];
      if (!accepted) continue;
      const full = await aruFetch(this.aru, "GET", `${base}/conversations/${conv.conversationId}`);
      const msgs = full.messages ?? [];
      const idx = msgs.findIndex((m) => m.messageId === accepted.payload.assistantMessageId);
      const text = String(msgs[idx]?.content ?? "").trim();
      const lastUser = idx > 0 ? [...msgs.slice(0, idx)].reverse().find((m) => m.role === "user") : null;
      if (text) return { turnId: accepted.payload.turnId, text, lastUserId: lastUser?.messageId ?? null };
    }
    return null;
  }
  async proactiveLoop() {
    for (;;) {
      await sleep(PROACTIVE_POLL_MS);
      try { await this.checkProactive(); }
      catch (e) { if (!/fetch failed/.test(e.message)) log(`⚠️ 检查主动消息失败：${e.message}`); }
    }
  }

  // 「停」和「状态」不排队，立刻处理
  async stop() {
    this.queue = this.queue.filter((job) => job.resumeTurnId);
    try {
      if (this.state.conversationId) {
        const c = await aruFetch(this.aru, "GET", this.convPath("?window=1"));
        if (c.activeTurn?.canCancel) {
          this.stopping = c.activeTurn.turnId;
          this.state.pendingApproval = null; this.save();
          await aruFetch(this.aru, "POST", this.convPath(`/turns/${c.activeTurn.turnId}/cancel`), {});
          return this.send(`好，已让 ${this.name} 停下。`);
        }
      }
    } catch (e) { log(`⚠️ 停止失败：${e.message}`); }
    return this.send("现在没有在进行的任务。");
  }

  async handle(text) {
    const n = norm(text);
    if (NEW_WORDS.includes(n)) {
      this.state.conversationId = null; this.state.pendingApproval = null; this.state.waitingTurnId = null;
      this.save();
      return this.send("好，下一条消息开始新对话。");
    }
    // 有操作在等确认：这条消息当作回答
    if (this.state.pendingApproval) {
      const hit = DECISIONS.find((d) => d.words.some((w) => n === norm(w)));
      if (!hit) {
        return this.send(`${this.name} 还在等你确认上一个操作：回复「允许」「都允许」或「拒绝」。想放弃就回「停」。`);
      }
      const { approvalId, turnId } = this.state.pendingApproval;
      try {
        await aruFetch(this.aru, "POST", this.convPath(`/approvals/${approvalId}`), { decision: hit.decision });
      } catch (e) {
        this.state.pendingApproval = null; this.save();
        if (e.code === "approval.turn_interrupted" || e.status === 404 || e.status === 409) {
          return this.send("这个确认已经失效了（可能 Aru 重启过），请重新说一遍要做的事。");
        }
        throw e;
      }
      this.state.pendingApproval = null; this.save();
      await this.send(hit.decision === "deny" ? "好，已拒绝。" : "好，已允许，继续中…");
      return this.waitTurn(turnId);
    }

    // 普通消息：交给 Ke
    let c = await this.conversation();
    if (c.activeTurn && ["queued", "starting", "streaming", "toolRunning", "waitingApproval"].includes(c.activeTurn.state)) {
      // 上一条还没完成（例如桥重启过）：先接着等它
      await this.waitTurn(c.activeTurn.turnId);
      if (this.state.pendingApproval) return this.send(`（刚才那条消息「${text.slice(0, 20)}」没发出去，确认完再发一次）`);
      c = await this.conversation();
    }
    const clientRequestId = `wx_${randomUUID().replace(/-/g, "")}`;
    let sent;
    try {
      sent = await aruFetch(this.aru, "POST", this.convPath("/messages"), { clientRequestId, text });
    } catch (e) {
      if (e.code === "conversation.archived" || e.status === 404) {
        this.state.conversationId = null; this.save();
        await this.conversation();
        sent = await aruFetch(this.aru, "POST", this.convPath("/messages"), { clientRequestId, text });
      } else throw e;
    }
    // 记下哪些话是从微信发的：主动消息据此判断你最后在哪个渠道
    const uid = sent?.activeTurn?.userMessageId;
    if (uid) { this.state.wxUserIds = [...this.state.wxUserIds, uid].slice(-500); this.save(); }
    void this.typing(1);
    await this.waitTurn(sent.activeTurn.turnId);
  }

  enqueue(job) { this.queue.push(job); void this.drain(); }
  async drain() {
    if (this.working) return;
    this.working = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift();
        try { await (job.resumeTurnId ? this.waitTurn(job.resumeTurnId) : this.handle(job.text)); }
        catch (e) {
          log(`⚠️ 处理失败：${e.message}`);
          if (e.status === 401) await this.send("（微信桥的 Aru 凭证失效了，请在电脑上重新运行 pair）");
          else if (e.cause?.code === "ECONNREFUSED" || /fetch failed/.test(e.message)) await this.send("（连不上电脑上的 Aru Host，它可能没在运行）");
          else await this.send(`（出错了：${e.message.slice(0, 120)}）`);
        }
      }
    } finally { this.working = false; }
  }

  onMessage(m) {
    if (!m || m.message_type === 2) return;
    const id = String(m.message_id ?? m.client_id ?? "");
    if (id && this.state.seen.includes(id)) return;
    if (m.from_user_id !== this.account.userId) {
      log(`⛔ 忽略非绑定用户的消息：${String(m.from_user_id).slice(0, 12)}…`);
      return;
    }
    if (id) { this.state.seen.push(id); this.state.seen = this.state.seen.slice(-300); }
    if (m.context_token) this.state.contextToken = m.context_token;
    this.save();
    const texts = [];
    let other = 0;
    for (const item of m.item_list ?? []) {
      if (item?.type === 1 && item.text_item?.text) texts.push(item.text_item.text);
      else other++;
    }
    const text = texts.join("\n").trim();
    if (!text) {
      if (other) void this.send("目前只支持文字消息，图片、语音和文件还发不了给 " + this.name + "。");
      return;
    }
    log(`📩 微信：${text.slice(0, 60)}`);
    const n = norm(text);
    if (STOP_WORDS.includes(n)) { void this.stop(); return; }
    if (STATUS_WORDS.includes(n)) {
      void this.send(`微信桥在线，对接协作者「${this.name}」。${this.working ? `${this.name} 正在处理消息。` : ""}${this.state.pendingApproval ? "有一个操作在等你确认。" : ""}`);
      return;
    }
    if (this.working && !this.state.pendingApproval) void this.send(`收到，等 ${this.name} 回完上一条就处理这条。`);
    this.enqueue({ text });
  }

  async run() {
    log(`🚀 微信桥启动：微信 ⇄ Aru 协作者「${this.name}」（${this.aru.baseUrl}）`);
    try {
      await aruFetch(this.aru, "GET", "/aru/v1/hosted-collaborators");
    } catch (e) {
      log(`⚠️ 暂时连不上 Aru Host（${e.message}），会继续重试`);
    }
    // 桥重启前还有回复没送到：接着等它
    if (this.state.waitingTurnId && this.state.conversationId && !this.state.pendingApproval) {
      this.enqueue({ resumeTurnId: this.state.waitingTurnId });
    }
    void this.proactiveLoop();
    let failures = 0, pauseUntil = 0;
    for (;;) {
      if (Date.now() < pauseUntil) { await sleep(5000); continue; }
      let r;
      try {
        r = await ilink(this.account.baseUrl, "ilink/bot/getupdates", this.account.token,
          { get_updates_buf: this.state.syncBuf || "" }, 60_000);
      } catch (e) {
        failures++;
        const wait = Math.min(60, 2 ** Math.min(failures, 6)) * 1000;
        if (failures <= 3 || failures % 10 === 0) log(`⚠️ 拉取微信消息失败（${e.name === "AbortError" ? "超时" : e.message}），${wait / 1000}s 后重试`);
        await sleep(wait);
        continue;
      }
      const err = r.errcode ?? r.error_code ?? 0;
      if (err === -14) {
        log("❌ 微信登录已过期：请运行 node aru-wechat.mjs login 重新扫码（10 分钟后自动重试）");
        pauseUntil = Date.now() + 600_000;
        this.account = readJSON(FILES.account) ?? this.account;
        continue;
      }
      if (err && err !== 0) {
        failures++;
        log(`⚠️ getupdates errcode=${err} ${r.errmsg ?? ""}`);
        await sleep(Math.min(60, 2 ** Math.min(failures, 6)) * 1000);
        continue;
      }
      failures = 0;
      if (r.get_updates_buf) { this.state.syncBuf = r.get_updates_buf; this.save(); }
      for (const m of r.msgs ?? []) {
        try { this.onMessage(m); } catch (e) { log(`⚠️ 单条消息处理异常：${e.message}`); }
      }
    }
  }
}

// ───────────────────────── 常驻服务 ─────────────────────────

function cmdInstallService() {
  const msg = installService({ name: SERVICE_NAME, description: "Aru 微信桥", script: fileURLToPath(import.meta.url),
    logFile: join(DATA_DIR, "service.log") });
  console.log(`✅ ${msg}，并已启动。日志：${FILES.log}`);
}
function cmdUninstallService() {
  uninstallService(SERVICE_NAME);
  console.log("已停止自动运行（配置文件保留在 " + DATA_DIR + "）");
}
function cmdRestart() {
  console.log(restartService(SERVICE_NAME) ? "✅ 已重启微信桥" : "没能重启：还没设置自动运行？先运行 install-service");
}
function cmdStatus() {
  const aru = readJSON(FILES.aru), acc = readJSON(FILES.account), st = readJSON(FILES.state, {});
  console.log(`Aru 配对：${aru ? `✅ 协作者「${aru.collaboratorName}」 @ ${aru.baseUrl}` : "❌ 未配对（运行 pair）"}`);
  console.log(`微信绑定：${acc ? `✅ 机器人 ${acc.botId}` : "❌ 未绑定（运行 login）"}`);
  console.log(`当前对话：${st.conversationId ?? "（还没有）"}${st.pendingApproval ? "  · 有操作待确认" : ""}`);
}

// ───────────────────────── 入口 ─────────────────────────

const commands = {
  pair: cmdPair, login: cmdLogin, run: () => new Bridge().run(),
  "install-service": cmdInstallService, "uninstall-service": cmdUninstallService, restart: cmdRestart, status: cmdStatus,
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = commands[process.argv[2]];
  if (!cmd) {
    console.log("用法：node aru-wechat.mjs <pair|login|run|install-service|uninstall-service|restart|status>");
    process.exit(process.argv[2] ? 1 : 0);
  }
  Promise.resolve().then(cmd).catch((e) => die(e.message));
}
