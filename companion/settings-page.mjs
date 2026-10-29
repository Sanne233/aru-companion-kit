// 情绪伴侣设置页：发布为 Aru「页面」，在手机 Aru App 里打开调整。
// 保存时写入页面状态（PolarisRoom.saveState）并发一个 settings 事件，伴侣程序读取后立即生效。
export const SETTINGS_PAGE_VERSION = 2;

export function settingsPageHTML(baseline) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>情绪伴侣设置</title>
<style>
  :root { color-scheme: light dark; --bg:#f4f1fb; --card:rgba(255,255,255,.78); --text:#2a2533; --muted:#8a8296; --line:rgba(120,100,160,.14);
    --accent:#8d6cf0; --accent-soft:rgba(141,108,240,.14); --ok:#2e9e6a; }
  @media (prefers-color-scheme: dark) { :root { --bg:#17141d; --card:rgba(40,35,50,.85); --text:#eee9f6; --muted:#9a91a8; --line:rgba(200,180,255,.12); --accent-soft:rgba(141,108,240,.22); } }
  * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  body { margin:0; font-family:-apple-system,"PingFang SC",system-ui,sans-serif; background:linear-gradient(160deg,var(--bg),color-mix(in srgb,var(--bg) 80%,#ffd9e6)); color:var(--text); min-height:100vh; }
  /* 顶部留出灵动岛和 Aru App 悬浮导航栏的位置 */
  main { max-width:520px; margin:0 auto; padding:max(104px, calc(env(safe-area-inset-top, 0px) + 48px)) 16px 120px; }
  h1 { font-size:22px; margin:8px 4px 4px; }
  .sub { color:var(--muted); font-size:13px; margin:0 4px 18px; line-height:1.5; }
  section { background:var(--card); border-radius:20px; padding:4px 16px; margin-bottom:14px; box-shadow:0 6px 24px rgba(60,40,100,.06); backdrop-filter:blur(12px); }
  .head { display:flex; align-items:center; gap:10px; padding:14px 0 10px; }
  .head h2 { font-size:16px; margin:0; flex:1; }
  .icon { width:32px; height:32px; border-radius:10px; display:grid; place-items:center; background:var(--accent-soft); font-size:16px; }
  .row { padding:12px 0; border-top:1px solid var(--line); }
  .row label, .lbl { display:flex; justify-content:space-between; align-items:center; font-size:14px; gap:12px; }
  .val { color:var(--accent); font-weight:600; font-variant-numeric:tabular-nums; }
  .hint { color:var(--muted); font-size:12px; margin-top:4px; line-height:1.5; }
  input[type=range] { width:100%; margin-top:10px; accent-color:var(--accent); }
  input[type=time], input[type=number], input[type=text], textarea { font:inherit; color:var(--text); background:color-mix(in srgb,var(--card) 60%,transparent); border:1px solid var(--line); border-radius:12px; padding:8px 10px; }
  input[type=number] { width:84px; text-align:center; }
  textarea { width:100%; min-height:120px; margin-top:8px; font-size:13px; line-height:1.5; resize:vertical; }
  .times { display:flex; align-items:center; gap:8px; }
  .switch { position:relative; width:48px; height:28px; flex:none; }
  .switch input { opacity:0; width:0; height:0; }
  .switch span { position:absolute; inset:0; border-radius:28px; background:var(--line); transition:.2s; }
  .switch span::after { content:""; position:absolute; width:22px; height:22px; left:3px; top:3px; border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.2); transition:.2s; }
  .switch input:checked + span { background:var(--accent); }
  .switch input:checked + span::after { transform:translateX(20px); }
  .formula { background:var(--accent-soft); border-radius:12px; padding:10px 12px; font-size:12.5px; line-height:1.6; margin:4px 0 12px; }
  .bar { position:fixed; left:0; right:0; bottom:0; padding:12px 16px calc(12px + env(safe-area-inset-bottom)); background:linear-gradient(transparent,var(--bg) 35%); }
  .bar div { max-width:520px; margin:0 auto; display:flex; gap:10px; }
  button { font:inherit; border:0; border-radius:14px; padding:14px; font-weight:600; cursor:pointer; }
  #save { flex:1; background:var(--accent); color:#fff; }
  #reset { background:var(--card); color:var(--muted); }
  #msg { text-align:center; font-size:13px; color:var(--ok); min-height:18px; margin-top:6px; }
  details summary { font-size:14px; padding:12px 0; cursor:pointer; color:var(--muted); }
  .off { opacity:.45; pointer-events:none; }
</style>
</head>
<body>
<main>
  <h1>情绪伴侣设置</h1>
  <p class="sub">调整后点「保存」，几秒内生效。睡眠时段内两种主动都会保持安静。</p>

  <section>
    <div class="head"><div class="icon">💗</div><h2>焦虑追发</h2><label class="switch"><input type="checkbox" data-k="anxiety.enabled"><span></span></label></div>
    <div data-group="anxiety">
      <div class="formula" id="formula"></div>
      <div class="row"><label>触发阈值 <span class="val" data-show="anxiety.threshold"></span></label>
        <input type="range" min="0" max="100" step="1" data-k="anxiety.threshold">
        <div class="hint">焦虑值低于它就不追发</div></div>
      <div class="row"><label>最短等待 <span class="val" data-show="anxiety.minDelaySec" data-unit="秒"></span></label>
        <input type="range" min="5" max="600" step="5" data-k="anxiety.minDelaySec">
        <div class="hint">焦虑值 = 100 时等这么久</div></div>
      <div class="row"><label>最长等待 <span class="val" data-show="anxiety.maxDelaySec" data-unit="秒"></span></label>
        <input type="range" min="15" max="3600" step="15" data-k="anxiety.maxDelaySec">
        <div class="hint">焦虑值 = 阈值 时等这么久</div></div>
      <div class="row"><label>最多连续追发 <span class="val" data-show="anxiety.maxChain" data-unit="次"></span></label>
        <input type="range" min="1" max="20" step="1" data-k="anxiety.maxChain"></div>
      <div class="row"><label>不说话时每分钟自动上涨 <span class="val" data-show="anxiety.risePerMinute" data-unit=" 点"></span></label>
        <input type="range" min="0" max="10" step="0.5" data-k="anxiety.risePerMinute">
        <div class="hint">你越久不回，他越焦虑；就算他一开始很淡定，等久了也会追发。0 = 关闭</div></div>
      <div class="row"><label>每次追发后至少再涨 <span class="val" data-show="anxiety.stepPerFollowUp" data-unit=" 点"></span></label>
        <input type="range" min="0" max="30" step="1" data-k="anxiety.stepPerFollowUp">
        <div class="hint">追得越多越急。0 = 完全听他自己给的焦虑值</div></div>
      <details class="row"><summary>追发提示词（高级）</summary>
        <div class="hint">可用变量：{{count}} 第几次 · {{silence}} 多久没说话 · {{now}} 现在时间 · {{value}} 上一条焦虑值 · {{name}} 名字</div>
        <textarea data-k="anxiety.prompt" data-lines></textarea>
        <label style="margin-top:10px">状态值字段名 <input type="text" data-k="anxiety.field" style="width:110px"></label>
      </details>
    </div>
  </section>

  <section>
    <div class="head"><div class="icon">⏰</div><h2>主动找你</h2><label class="switch"><input type="checkbox" data-k="idle.enabled"><span></span></label></div>
    <div data-group="idle">
      <div class="row"><div class="lbl">多久没说话后
        <span class="times"><input type="number" min="1" max="1440" data-k="idle.minMinutes">–<input type="number" min="1" max="1440" data-k="idle.maxMinutes">分钟</span></div>
        <div class="hint">在这个区间里随机，更像真人</div></div>
      <div class="row"><label>最多连续主动找 <span class="val" data-show="idle.maxConsecutive" data-unit="次"></span></label>
        <input type="range" min="1" max="10" step="1" data-k="idle.maxConsecutive"></div>
      <details class="row"><summary>主动找你提示词（高级）</summary>
        <div class="hint">变量同上</div>
        <textarea data-k="idle.prompt" data-lines></textarea>
      </details>
    </div>
  </section>

  <section>
    <div class="head"><div class="icon">🔔</div><h2>通知</h2></div>
    <div class="row"><div class="lbl">同时推送到手机 Aru App <label class="switch"><input type="checkbox" data-k="delivery.phoneNotify"><span></span></label></div>
      <div class="hint">关掉后只在微信里收到（需要装了微信桥）；对话记录仍会留在 Aru 里</div></div>
    <div class="row"><div class="lbl">跟着我最后说话的地方提醒 <label class="switch"><input type="checkbox" data-k="delivery.followChannel"><span></span></label></div>
      <div class="hint">开启后：你最后在 App 里聊 → 追发推送到 App、不发微信；最后在微信里聊 → 只发微信。优先于上面的开关</div></div>
  </section>

  <section>
    <div class="head"><div class="icon">🌙</div><h2>睡眠免打扰</h2><label class="switch"><input type="checkbox" data-k="quietHours.enabled"><span></span></label></div>
    <div data-group="quietHours">
      <div class="row"><div class="lbl">时间段 <span class="times"><input type="time" data-k="quietHours.start">至<input type="time" data-k="quietHours.end"></span></div></div>
      <div class="row"><div class="lbl">睡眠时也暂停焦虑追发 <label class="switch"><input type="checkbox" data-k="quietHours.appliesToAnxiety"><span></span></label></div></div>
    </div>
  </section>
</main>
<div class="bar"><div><button id="reset">恢复默认</button><button id="save">保存</button></div><div id="msg"></div></div>

<script>
const BASELINE = ${JSON.stringify(baseline)};
const room = window.PolarisRoom || {};
let settings = structuredClone(BASELINE);

const get = (o, p) => p.split(".").reduce((x, k) => x?.[k], o);
const set = (o, p, v) => { const ks = p.split("."); const last = ks.pop(); ks.reduce((x, k) => (x[k] ??= {}), o)[last] = v; };
const merge = (base, extra) => { for (const [k, v] of Object.entries(extra || {})) {
  if (v && typeof v === "object" && !Array.isArray(v)) merge(base[k] ??= {}, v); else base[k] = v; } return base; };

function render() {
  document.querySelectorAll("[data-k]").forEach((el) => {
    const v = get(settings, el.dataset.k);
    if (el.type === "checkbox") el.checked = !!v;
    else if ("lines" in el.dataset) el.value = Array.isArray(v) ? v.join("\\n") : (v ?? "");
    else el.value = v ?? "";
  });
  document.querySelectorAll("[data-show]").forEach((el) => { el.textContent = get(settings, el.dataset.show) + (el.dataset.unit || ""); });
  ["anxiety", "idle", "quietHours"].forEach((g) => document.querySelector('[data-group="' + g + '"]').classList.toggle("off", !get(settings, g + ".enabled")));
  const a = settings.anxiety, mid = Math.round((a.threshold + 100) / 2);
  const delay = (v) => Math.round(a.maxDelaySec + ((v - a.threshold) / Math.max(1, 100 - a.threshold)) * (a.minDelaySec - a.maxDelaySec));
  const fmt = (s) => s >= 120 ? Math.round(s / 60) + " 分钟" : s + " 秒";
  document.getElementById("formula").innerHTML = "焦虑值 <b>" + a.threshold + "</b> → 等 " + fmt(a.maxDelaySec)
    + " ｜ <b>" + mid + "</b> → 等 " + fmt(delay(mid)) + " ｜ <b>100</b> → 等 " + fmt(a.minDelaySec)
    + "<br>低于 " + a.threshold + " 不追发；你一回消息就停。"
    + (Number(a.risePerMinute) > 0 ? "<br>你不说话时每分钟 +" + a.risePerMinute + "：焦虑值 20 的他大约 " + fmt(Math.max(0, Math.round((a.threshold - 20) / a.risePerMinute * 60))) + " 后会开始追发。" : "");
}

document.addEventListener("input", (e) => {
  const el = e.target, k = el.dataset?.k;
  if (!k) return;
  let v = el.type === "checkbox" ? el.checked
    : (el.type === "range" || el.type === "number") ? Number(el.value)
    : "lines" in el.dataset ? el.value.split("\\n") : el.value;
  set(settings, k, v);
  if (k === "anxiety.minDelaySec" && v > settings.anxiety.maxDelaySec) settings.anxiety.maxDelaySec = v;
  if (k === "anxiety.maxDelaySec" && v < settings.anxiety.minDelaySec) settings.anxiety.minDelaySec = v;
  if (k === "idle.minMinutes" && v > settings.idle.maxMinutes) settings.idle.maxMinutes = v;
  if (k === "idle.maxMinutes" && v < settings.idle.minMinutes) settings.idle.minMinutes = v;
  render();
});

function flash(text, ok = true) { const m = document.getElementById("msg"); m.style.color = ok ? "" : "#d9534f"; m.textContent = text; setTimeout(() => (m.textContent = ""), 3000); }

document.getElementById("save").onclick = async () => {
  const payload = { settings, savedAt: Date.now(), pageVersion: ${SETTINGS_PAGE_VERSION} };
  let ok = false;
  try { if (room.saveState) { await room.saveState(payload); ok = true; } } catch (e) {}
  try { if (room.emit) { await room.emit("settings", payload); ok = true; } } catch (e) {}
  flash(ok ? "✅ 已保存，几秒内生效" : "保存失败：请在 Aru App 里打开这个页面", ok);
};
document.getElementById("reset").onclick = () => { settings = structuredClone(BASELINE.__defaults || BASELINE); delete settings.__defaults; render(); flash("已恢复默认，点保存后生效"); };

(async () => {
  try {
    const st = room.getState ? await room.getState() : null;
    const saved = typeof st === "string" ? JSON.parse(st || "{}") : st;
    if (saved && saved.settings) merge(settings, saved.settings);
  } catch (e) {}
  delete settings.__defaults;
  render();
})();
</script>
</body>
</html>`;
}
