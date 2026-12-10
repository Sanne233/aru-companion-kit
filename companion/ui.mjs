import { publicConfig, DEFAULT_CONFIG, VERSION } from './config.mjs';
import { DIMENSIONS } from './dimensions.mjs';

const CSS = `
:root{color-scheme:dark;--bg:#100d16;--card:#1b1522;--line:#ffffff12;--text:#eee7ea;--muted:#a598a7;--rose:#eaa9b9;--gold:#dac8a3;--green:#a5c6b7}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 50% 0%,#35202f 0%,#17111d 38%,var(--bg) 75%);color:var(--text);font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;min-height:100vh}
button,input,select,textarea{font:inherit}button,a{ -webkit-tap-highlight-color:transparent}button{cursor:pointer;border:1px solid var(--line);border-radius:12px;background:#ffffff07;color:var(--text);padding:9px 14px}button:hover{border-color:#eaa9b955;background:#eaa9b912}button:disabled{opacity:.5;cursor:wait}.primary{background:#d59aaa;color:#241620;font-weight:650;border:0}.subtle{color:var(--muted);font-size:12px}.eyebrow{font:10px/1.8 Georgia,serif;letter-spacing:3px;color:var(--gold);text-transform:uppercase}
header{max-width:1160px;margin:auto;padding:32px 32px 22px;display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid var(--line)}.brand{font:26px Georgia,serif;letter-spacing:1px}.brand span{font:11px sans-serif;letter-spacing:2px;color:var(--muted);margin-left:12px}nav{display:flex;gap:6px}nav button{border:0;color:var(--muted)}nav button.active{color:var(--rose);background:#eaa9b910}
main{max-width:1160px;margin:auto;padding:28px 32px 60px}.notice{padding:10px 16px;border:1px solid #dac8a326;border-radius:12px;color:var(--gold);background:#dac8a307;font-size:12px;margin-bottom:24px}.topline{display:flex;align-items:end;justify-content:space-between;gap:16px;margin-bottom:25px}h1{font:36px/1.3 Georgia,"Songti SC",serif;font-weight:400;margin:8px 0}h2{font:21px/1.5 Georgia,"Songti SC",serif;font-weight:400;margin:0 0 12px}h3{font-size:14px;font-weight:500;margin:0 0 8px}p{margin:8px 0}.pill{font-size:11px;color:var(--green);border:1px solid #a5c6b72d;padding:5px 10px;border-radius:30px;white-space:nowrap}.pill.warn{color:var(--gold)}
.grid{display:grid;grid-template-columns:1.08fr 1fr;gap:20px}.card{border:1px solid var(--line);border-radius:22px;background:linear-gradient(145deg,#241a2bc4,#17121dc9);padding:24px;box-shadow:0 12px 50px #00000012}.heartCard{position:relative;min-height:385px;overflow:hidden}.heartCanvas{height:280px;width:100%;display:block}.heartFooter{display:flex;align-items:center;justify-content:space-between}.bpm{font:38px Georgia,serif;font-variant-numeric:tabular-nums}.bpm small{font:10px sans-serif;letter-spacing:2px;color:var(--muted);margin-left:8px}.mood{font:24px Georgia,"Songti SC",serif;color:var(--rose);text-align:right}.heartCard:before{content:"";position:absolute;left:18%;top:16%;width:65%;height:60%;background:radial-gradient(ellipse,#ba55781a,transparent 70%);pointer-events:none}.statusline{color:var(--muted);font-size:12px}.drives{display:grid;gap:9px}.drive{display:grid;grid-template-columns:90px 1fr 32px;align-items:center;gap:12px;font-size:12px}.track{height:4px;background:#ffffff09;border-radius:4px;overflow:hidden}.fill{height:100%;border-radius:4px;background:linear-gradient(90deg,#9b6c8c,var(--rose));transition:width .8s}.drive .num{text-align:right;color:var(--gold);font:12px Georgia,serif}.divider{height:1px;background:var(--line);margin:20px 0}.wide{margin-top:20px}.wave{width:100%;height:135px;display:block;cursor:pointer}.smallcaps{font-size:10px;letter-spacing:2px;color:var(--muted)}.detail{border-left:2px solid #eaa9b955;padding:8px 0 8px 18px;min-height:100px}.detail blockquote{margin:8px 0 0;font:18px/1.8 Georgia,"Songti SC",serif;color:var(--rose)}.journal{display:flex;gap:8px;overflow:auto;padding:12px 0 4px}.journal button{min-width:100px;font-size:12px;text-align:left}.journal button.selected{border-color:var(--rose)}.journal .date{display:block;color:var(--muted);font-size:10px}.split{display:grid;grid-template-columns:1fr 1fr;gap:16px}.stack{display:grid;gap:16px}.toolbar{display:flex;gap:8px;flex-wrap:wrap}.demoInput{width:100%;min-height:72px;resize:vertical;margin:10px 0}.input,input[type=text],input[type=password],input[type=number],input[type=time],textarea,select{background:#100e1777;border:1px solid #ffffff18;color:var(--text);border-radius:10px;padding:9px 11px;outline:none}input:focus,textarea:focus,select:focus{border-color:#eaa9b966}input[type=number]{width:88px}input[type=checkbox],input[type=range]{accent-color:var(--rose)}.row{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 0;border-bottom:1px solid var(--line)}.row:last-child{border-bottom:0}.row label{flex:1}.hint{color:var(--muted);font-size:11px;line-height:1.5}.settings{max-width:820px}.settings .card{margin-bottom:16px}details summary{cursor:pointer;color:var(--gold);padding:5px 0;list-style:none}details summary:after{content:"＋";float:right;color:var(--muted)}details[open] summary:after{content:"－"}.driveSettings{padding-top:12px;margin-top:14px;border-top:1px solid var(--line)}.driveSettings .fields{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}.savebar{position:sticky;bottom:12px;display:flex;align-items:center;gap:12px;background:#1b1427ee;border:1px solid var(--line);padding:12px;border-radius:16px;backdrop-filter:blur(12px)}.savebar .primary{min-width:120px}.savebar .hint{flex:1}.token{width:100%;min-height:120px;font:12px/1.6 ui-monospace,monospace;margin-top:12px}.steps{padding-left:20px;color:#c7bac7;font-size:13px}.steps li{margin:8px 0}#toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);padding:10px 18px;background:#e8d3dd;color:#241b25;border-radius:30px;z-index:10;box-shadow:0 8px 30px #0005;max-width:90vw;text-align:center}#login{max-width:420px;margin:15vh auto;padding:30px}#login input{width:100%;margin:12px 0}.error{color:#e5a0a4}.empty{color:var(--muted);padding:16px 0}.metric{font:24px Georgia,serif;color:var(--gold)}code{color:var(--rose);font-size:12px;word-break:break-all}footer{max-width:1160px;margin:auto;padding:0 32px 24px;color:#6e6275;font-size:10px;letter-spacing:1px}
@media(max-width:760px){header{padding:22px 18px 16px}.brand span{display:none}nav{gap:0}nav button{padding:7px 10px;font-size:12px}main{padding:22px 16px 45px}.grid,.split{grid-template-columns:1fr}.topline{align-items:start}h1{font-size:29px}.card{padding:20px}.heartCard{min-height:340px}.heartCanvas{height:245px}.grid{gap:14px}.driveSettings .fields{grid-template-columns:1fr}.savebar .hint{display:none}.settings .row{font-size:13px}.notice{font-size:11px}footer{padding-left:18px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
`;

function browserApp(boot) {
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const uid = () => window.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2);
  const labels = boot.labels;
  let snapshot, draft, dirty = false, lastConfig = '', selectedId = null, view = boot.view, pageState = {}, nextTimer;
  const room = window.PolarisRoom || {};
  let admin = '';
  try {
    admin = new URLSearchParams(location.hash.slice(1)).get('token') || sessionStorage.getItem('aruFusionAdmin') || '';
    if (admin) { sessionStorage.setItem('aruFusionAdmin', admin); history.replaceState(null, '', location.pathname); }
  } catch {}
  function toast(text) { const t = $('#toast'); t.hidden = false; t.textContent = text; clearTimeout(nextTimer); nextTimer = setTimeout(() => t.hidden = true, 3500); }
  async function api(path, method = 'GET', body) {
    if (boot.mode === 'offline') return window.aruOfflineAPI(path, method, body);
    const res = await fetch(path, { method, headers: { authorization: 'Bearer ' + admin, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await res.json();
    if (res.status === 401) { showLogin(); throw new Error('请输入管理口令'); }
    if (!res.ok) throw new Error(data.error || '请求失败'); return data;
  }
  async function action(kind, extra = {}) {
    if (boot.mode === 'aru') {
      if (!room.emit) throw new Error('Aru 页面桥暂不可用');
      await room.emit('companion.action', { id: uid(), kind, ...extra }); toast('已提交，稍后同步'); return;
    }
    snapshot = await api('/api/action', 'POST', { id: uid(), kind, ...extra }); render();
  }
  async function guarded(fn) { try { await fn(); } catch (e) { toast(e.message); } }
  function showLogin() {
    $('#content').hidden = true; $('#login').hidden = false;
    $('#loginButton').onclick = () => guarded(async () => {
      admin = $('#adminToken').value.trim(); sessionStorage.setItem('aruFusionAdmin', admin);
      await refresh(); $('#login').hidden = true; $('#content').hidden = false;
    });
  }
  function nav(next) {
    view = next; $('main').replaceChildren();
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'heart') buildHeart(); else if (view === 'settings') buildSettings(); else buildPhone();
    render();
  }
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => nav(b.dataset.view));
  const date = t => new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  function top(title, sub) {
    const row = el('div', 'topline'), left = el('div');
    left.append(el('div', 'eyebrow', 'A quieter kind of presence'), el('h1', '', title), el('div', 'subtle', sub));
    const status = el('span', 'pill', '同步中'); status.id = 'connection'; row.append(left, status); $('main').append(row);
  }
  function notice() {
    const n = el('div', 'notice', '本地演示 · 使用虚拟协作者和模拟数据，不会向你的真实 Aru 发送消息。'); n.id = 'demoNotice'; $('main').append(n);
  }
  function buildHeart() {
    notice(); top('此刻，在这里。', '情绪有来处，时间有回声。');
    const grid = el('div', 'grid');
    const heart = el('section', 'card heartCard');
    heart.innerHTML = '<div class="smallcaps">PULSE / 心脉</div><canvas class="heartCanvas" id="heartCanvas"></canvas><div class="heartFooter"><div><span class="bpm" id="bpm">—</span><span class="smallcaps"> BPM</span><div class="hint">角色模拟心率</div></div><div><div class="mood" id="mood">—</div><div class="hint" id="breathing"></div></div></div>';
    const drives = el('section', 'card');
    drives.append(el('div', 'eyebrow', 'Inner tides'), el('h2', '', '为什么想来找你'));
    const list = el('div', 'drives');
    for (const [key, name] of Object.entries(labels)) {
      const row = el('div', 'drive'); row.append(el('span', '', name));
      const track = el('div', 'track'), fill = el('div', 'fill'); fill.id = 'drive-' + key; track.append(fill);
      const num = el('span', 'num', '0'); num.id = 'num-' + key; row.append(track, num); list.append(row);
    }
    drives.append(list, el('div', 'divider'));
    const reason = el('div', 'hint'); reason.id = 'lastReason'; drives.append(reason); grid.append(heart, drives); $('main').append(grid);
    const history = el('section', 'card wide');
    history.innerHTML = '<div class="smallcaps">PULSE WAVE / 回合的回声</div><canvas id="waveCanvas" class="wave"></canvas><div class="hint">点选节点，看看那一刻留下的心情。曲线为模拟心电，节点对应实际事件。</div><div id="journal" class="journal"></div><div id="detail" class="detail"></div>';
    $('main').append(history);
    $('#waveCanvas').onclick = e => {
      const events = (snapshot?.journal || []).slice(-24), rect = e.currentTarget.getBoundingClientRect();
      if (!events.length) return;
      const idx = Math.max(0, Math.min(events.length - 1, Math.round(((e.clientX - rect.left - 18) / Math.max(1, rect.width - 36)) * Math.max(1, events.length - 1))));
      selectedId = events[idx].id; renderJournal();
    };
    const extras = el('div', 'split wide');
    const limits = el('section', 'card'); limits.innerHTML = '<div class="eyebrow">A gentle rhythm</div><h2>陪伴的节奏</h2><div id="deliveryState" class="statusline"></div><div class="toolbar" style="margin-top:16px"><button id="pauseButton">暂停推演</button><button id="goSettings">调整节奏</button></div>';
    const demo = el('section', 'card'); demo.id = 'demoCard'; demo.innerHTML = '<div class="eyebrow">Try a moment</div><h2>体验一轮对话</h2><div class="hint">这是演示回复；真实模式由原 Aru 协作者说话。</div><textarea id="demoUser" class="demoInput" placeholder="比如：我去小红书查资料，晚点回来"></textarea><div class="toolbar"><button id="demoSend" class="primary">发送一句</button><button id="advance">快进 2 小时</button><button id="demoPhone">模拟刷小红书</button></div><p class="subtle" id="demoReply"></p>';
    extras.append(limits, demo); $('main').append(extras);
    $('#pauseButton').onclick = () => guarded(() => action('pause', { paused: !snapshot.config.simulation.paused }));
    $('#goSettings').onclick = () => nav('settings');
    $('#demoSend').onclick = () => guarded(async () => {
      const button = $('#demoSend'); button.disabled = true;
      try { const res = await api('/api/demo/message', 'POST', { user: $('#demoUser').value }); snapshot = res.snapshot; $('#demoReply').textContent = res.reply; $('#demoUser').value = ''; render(); }
      finally { button.disabled = false; }
    });
    $('#advance').onclick = () => guarded(() => action('demo.advance', { minutes: 120 }));
    $('#demoPhone').onclick = () => guarded(async () => { const res = await api('/api/demo/phone', 'POST', {}); snapshot = res.snapshot; toast(res.decision.reason); render(); });
  }
  function renderJournal() {
    const list = $('#journal'), detail = $('#detail'); if (!list) return;
    const events = (snapshot.journal || []).slice(-24); list.replaceChildren(); detail.replaceChildren();
    const selected = events.find(e => e.id === selectedId) || events.at(-1);
    if (!selected) { detail.append(el('p', 'empty', '还没有回合记录。聊一句，时间线上就会留下一个节点。')); return; }
    for (const event of events) {
      const b = el('button', event.id === selected.id ? 'selected' : '');
      b.append(el('span', 'date', date(event.at)), el('span', '', event.type === 'dialogue' ? event.mood || '一次回应' : event.type === 'proactive' ? '主动消息' : '手机事件'));
      b.onclick = () => { selectedId = event.id; renderJournal(); }; list.append(b);
    }
    detail.append(el('div', 'smallcaps', date(selected.at) + ' · ' + (selected.source === 'model' ? '模型结算' : selected.source === 'aru' ? 'Aru 原生回合' : '规则结算')));
    if (selected.user) detail.append(el('p', '', '你：' + selected.user));
    if (selected.assistant) detail.append(el('p', 'subtle', '回应：' + selected.assistant));
    if (selected.innerNote) detail.append(el('blockquote', '', selected.innerNote));
    detail.append(el('p', 'hint', selected.reason || ''));
    if (selected.fallbackReason) detail.append(el('p', 'error', '规则降级原因：' + selected.fallbackReason));
  }
  const get = (obj, path) => path.split('.').reduce((x, k) => x?.[k], obj);
  const set = (obj, path, value) => { const ks = path.split('.'), key = ks.pop(); ks.reduce((x, k) => x[k] ??= {}, obj)[key] = value; };
  function field(parent, label, path, type = 'number', min, max, hint) {
    const row = el('div', 'row'), desc = el('label'), input = el(type === 'select' ? 'select' : 'input');
    const id = 'field-' + path.replaceAll('.', '-'); input.id = id; desc.htmlFor = id; desc.append(el('span', '', label)); if (hint) desc.append(el('div', 'hint', hint));
    if (type === 'select') for (const [value, name] of (path === 'settlement.responseFormat' ? [['json_schema', '严格 JSON Schema'], ['json_object', 'JSON Object（兼容接口）']] : [['normal', '日常'], ['study', '学习'], ['work', '工作'], ['rest', '休息'], ['paused', '暂停查岗']])) { const option = el('option', '', name); option.value = value; input.append(option); }
    else { input.type = type; if (min !== undefined) input.min = min; if (max !== undefined) input.max = max; if (type === 'number') input.step = 'any'; }
    const value = get(draft, path);
    if (type === 'checkbox') input.checked = !!value; else input.value = value ?? '';
    input.oninput = () => {
      set(draft, path, type === 'checkbox' ? input.checked : type === 'number' ? Number(input.value) : input.value);
      dirty = true; const status = $('#saveStatus'); if (status) status.textContent = '有未保存的调整';
    };
    row.append(desc, input); parent.append(row);
  }
  function buildSettings() {
    notice(); top('调整陪伴的方式。', '常用开关放在前面，细节按需展开。');
    const root = el('div', 'settings'); root.id = 'settingsRoot'; $('main').append(root);
    if (!draft && snapshot) draft = structuredClone(snapshot.config);
    if (draft) buildForm();
  }
  function buildForm() {
    const root = $('#settingsRoot'); if (!root || !draft) return; root.replaceChildren();
    const quick = el('section', 'card'); quick.append(el('h2', '', '日常开关'));
    field(quick, '主动来找我', 'proactive.enabled', 'checkbox');
    field(quick, '手机查岗', 'phone.enabled', 'checkbox');
    field(quick, '当前模式', 'phone.mode', 'select');
    field(quick, '暂停推演与主动消息', 'simulation.paused', 'checkbox');
    field(quick, '心脏动画', 'panel.animation', 'checkbox');
    root.append(quick);
    const rhythm = el('section', 'card'); rhythm.append(el('h2', '', '安静与节奏'));
    field(rhythm, '夜间静音', 'quietHours.enabled', 'checkbox');
    field(rhythm, '从', 'quietHours.start', 'time'); field(rhythm, '到', 'quietHours.end', 'time');
    field(rhythm, '时区', 'timeZone', 'text');
    field(rhythm, '普通冷却 / 秒', 'proactive.normalCooldownSec', 'number', 10, 86400);
    field(rhythm, '满值冷却 / 秒', 'proactive.fullCooldownSec', 'number', 10, 86400);
    field(rhythm, '最多连续次数', 'proactive.maxConsecutive', 'number', 0, 50);
    field(rhythm, '每日上限', 'proactive.dailyLimit', 'number', 0, 100);
    root.append(rhythm);
    const advanced = el('details', 'card'); advanced.append(el('summary', '', '五种敲门动机'));
    advanced.append(el('p', 'hint', '达到门槛后，还会检查冷却、静音和次数限制。默认就能使用，增长细节按需展开。'));
    for (const [key, name] of Object.entries(labels)) {
      const section = el('div', 'driveSettings'); section.append(el('h3', '', name)); const fields = el('div', 'fields');
      field(fields, '允许敲门', 'drives.' + key + '.canInitiate', 'checkbox');
      field(fields, '敲门门槛', 'drives.' + key + '.threshold', 'number', 0, 100);
      const tuning = el('details'); tuning.append(el('summary', '', '增长与计算 · 高级'));
      field(tuning, '计算这项状态', 'drives.' + key + '.enabled', 'checkbox');
      field(tuning, '基线', 'drives.' + key + '.baseline', 'number', 0, 100);
      field(tuning, '每小时增长', 'drives.' + key + '.growthPerHour', 'number', 0, 600);
      field(tuning, '衰减半衰期 / 小时', 'drives.' + key + '.decayHalfLifeHours', 'number', 0, 720, '0 表示不自然衰减');
      field(tuning, '沉默多久开始增长 / 分钟', 'drives.' + key + '.silenceAfterMinutes', 'number', 0, 10080);
      field(tuning, '自然增长上限', 'drives.' + key + '.naturalCeiling', 'number', 0, 100);
      section.append(fields, tuning); advanced.append(section);
    }
    root.append(advanced);
    const phone = el('details', 'card'); phone.append(el('summary', '', '查岗 · App 与临时放行'));
    field(phone, '聊天后的免检期 / 分钟', 'phone.graceMinutes', 'number', 0, 120);
    field(phone, '手机提醒间隔 / 分钟', 'phone.reminderGapMinutes', 'number', 5, 180);
    field(phone, '缺少关闭记录时的单次计时上限 / 分钟', 'phone.maxSessionMinutes', 'number', 5, 240);
    field(phone, '严格模式（快捷指令可提供锁屏选项）', 'phone.strictMode', 'checkbox');
    field(phone, '快捷指令朗读提醒', 'phone.speech', 'checkbox');
    const apps = el('textarea', 'token'); apps.value = JSON.stringify(draft.phone.apps, null, 2); apps.setAttribute('aria-label', 'App 规则 JSON');
    phone.append(el('p', 'hint', 'App 名称须与自动化里填写的一致。work / study 不计作娱乐；singleMinutes 和 dailyMinutes 为 0 表示该项不限制。'), apps);
    apps.onchange = () => { try { const value = JSON.parse(apps.value); if (!Array.isArray(value)) throw new Error(); draft.phone.apps = value; dirty = true; } catch { toast('App 规则需要有效的 JSON 数组'); } };
    root.append(phone);
    const model = el('details', 'card'); model.append(el('summary', '', '后台小模型'));
    field(model, '启用小模型结算', 'settlement.enabled', 'checkbox');
    field(model, 'OpenAI 兼容 Base URL（含 /v1）', 'settlement.baseUrl', 'text');
    field(model, '模型名称', 'settlement.model', 'text');
    field(model, '结构化输出格式', 'settlement.responseFormat', 'select');
    field(model, '结算超时 / 毫秒', 'settlement.timeoutMs', 'number', 500, 30000);
    model.append(el('p', snapshot.lastSettlement?.source === 'fallback' ? 'error' : 'hint', snapshot.lastSettlement?.source === 'fallback'
      ? '最近一轮使用规则降级：' + (snapshot.lastSettlement.fallbackReason || '结算模型未成功')
      : snapshot.lastSettlement?.source === 'model' ? '最近一轮：模型结算成功' : '尚无成功的模型结算记录'));
    model.append(el('p', 'hint', '密钥只在本机配置。未配置或请求失败时使用规则结算，聊天与主动循环继续工作。'));
    if (boot.mode === 'web' && !snapshot.demo) {
      const key = el('input'); key.type = 'password'; key.placeholder = '后台小模型 API Key'; key.autocomplete = 'new-password'; key.setAttribute('aria-label', '后台小模型密钥');
      const setKey = el('button', '', '保存密钥');
      setKey.onclick = () => guarded(async () => { await api('/api/model-key', 'POST', { key: key.value.trim() }); key.value = ''; toast('已保存至本机私有文件'); });
      const keyRow = el('div', 'toolbar'); keyRow.append(key, setKey); model.append(keyRow);
      const test = el('button', '', '测试结算模型'), result = el('p', 'hint', '使用两组示例测试，不发送真实聊天，不改变当前情绪。');
      test.onclick = () => guarded(async () => {
        if (dirty) { toast('请先保存设置再测试'); return; }
        test.disabled = true; result.textContent = '正在测试亲昵和冲突两种情境…';
        try { const report = await api('/api/model/test', 'POST', {}); result.textContent = report.message; result.className = report.ok ? 'hint' : 'error'; }
        finally { test.disabled = false; }
      });
      model.append(test, result);
    }
    root.append(model);
    const manual = el('details', 'card'); manual.append(el('summary', '', '手动校准当前值'));
    const values = {};
    for (const [k, name] of Object.entries(labels)) {
      const row = el('div', 'row'), input = el('input'); input.type = 'number'; input.min = 0; input.max = 100; input.value = Math.round(snapshot?.drives[k] || 0); input.setAttribute('aria-label', '校准' + name);
      values[k] = input; row.append(el('label', '', name), input); manual.append(row);
    }
    const apply = el('button', '', '应用校准'); apply.onclick = () => guarded(() => action('calibrate', { values: Object.fromEntries(Object.entries(values).map(([k, e]) => [k, Number(e.value)])) }));
    manual.append(apply); root.append(manual);
    if (snapshot?.delivery.pending) {
      const recovery = el('details', 'card'); recovery.append(el('summary', '', '主动请求结果核对'));
      recovery.append(el('p', 'hint', '先在 Aru 对话中检查是否已经产生主动消息。只有确认没有发送，才允许清除待核对记录。'));
      const check = el('input'); check.type = 'checkbox'; const row = el('label', 'row', '我已核对，确实没有发送'); row.append(check); recovery.append(row);
      const reset = el('button', '', '清除待核对记录'); reset.onclick = () => guarded(() => action('release-pending', { confirmedNotSent: check.checked })); recovery.append(reset); root.append(recovery);
    }
    const bar = el('div', 'savebar'), save = el('button', 'primary', '保存设置'), reset = el('button', '', '恢复默认'), status = el('span', 'hint', dirty ? '有未保存的调整' : '已同步'); status.id = 'saveStatus';
    save.onclick = () => guarded(async () => {
      save.disabled = true;
      try {
        if (boot.mode === 'aru') {
          const payload = { ...pageState, settings: draft, savedAt: Date.now(), pageVersion: 3 };
          let ok = false;
          if (room.saveState) { await room.saveState(payload); ok = true; }
          if (room.emit) { await room.emit('settings', payload); ok = true; }
          if (!ok) throw new Error('Aru 页面桥暂不可用');
        } else snapshot = await api('/api/config', 'PUT', draft);
        dirty = false; lastConfig = ''; status.textContent = '已保存'; toast('已保存，稍后同步');
      } finally { save.disabled = false; }
    });
    reset.onclick = () => { draft = structuredClone(boot.defaults); dirty = true; buildForm(); toast('已载入默认值，保存后生效'); };
    bar.append(save, reset, status); root.append(bar);
  }
  function buildPhone() {
    notice(); top('让手机，也接上陪伴。', '选定 App 的自动化 → 一个主快捷指令 → 同一个 Aru 协作者。');
    const root = el('div', 'settings'), setup = el('section', 'card');
    setup.append(el('h2', '', '一次配置，之后复用'));
    const steps = el('ol', 'steps');
    for (const text of ['在下方生成独立手机令牌；手机不需要 Aru 配对凭证。', '用手机可访问的 HTTPS 地址配置主快捷指令。', '为选定 App 的打开与关闭分别建自动化，传入 App 名称和事件类型。', '主指令 POST 上报，根据返回值显示放行、稍后提醒或回 Aru 的选项。']) steps.append(el('li', '', text));
    setup.append(steps, el('p', 'hint', '使用时长依据上报估算。跳转、朗读、锁屏由正在执行的快捷指令完成。'));
    const button = el('button', 'primary', '生成我的 iPhone 配置');
    const output = el('textarea', 'token'); output.hidden = true; output.readOnly = true; output.setAttribute('aria-label', '手机接入配置');
    const copy = el('button', '', '复制配置'); copy.hidden = true;
    button.onclick = () => guarded(async () => {
      if (boot.mode === 'aru') { toast('请在电脑本地网页生成手机配置，设备令牌不写入 Aru 页面'); return; }
      const device = await api('/api/devices', 'POST', { name: '我的 iPhone' });
      output.value = JSON.stringify({ baseUrl: location.origin, deviceId: device.deviceId, token: device.token, endpoint: '/api/phone/events', inputExample: { kind: 'app.opened', app: '小红书' } }, null, 2);
      output.hidden = false; copy.hidden = false;
      toast(snapshot.demo ? '演示设备配置，仅用于本地测试' : '设备令牌已生成，请保存在主快捷指令中');
    });
    copy.onclick = () => guarded(async () => { await navigator.clipboard.writeText(output.value); toast('已复制'); });
    setup.append(button, output, copy); root.append(setup);
    const current = el('section', 'card'); current.innerHTML = '<h2>最近的手机记录</h2><div id="phoneStatus" class="statusline"></div>'; root.append(current);
    const guide = el('section', 'card'); guide.append(el('h2', '', '快捷指令里的最小上报'));
    guide.append(el('p', 'subtle', '获取 URL 内容 → POST → JSON。头部 Authorization 使用 Bearer 加上手机令牌；每次生成新的 eventId，并使用当前 ISO 8601 时间。'));
    const pre = el('pre'); pre.style.whiteSpace = 'pre-wrap'; pre.textContent = JSON.stringify({ eventId: '每次生成的 UUID', kind: 'app.opened', app: '小红书', at: '当前日期的 ISO 8601 文本' }, null, 2); guide.append(pre);
    guide.append(el('p', 'hint', '关闭时将 kind 改为 app.closed。完整主快捷指令、自动化接法与语音/返回菜单见随版本附带的 iOS 指南。')); root.append(guide);
    $('main').append(root);
  }
  function render() {
    if (!snapshot) return;
    $('#login').hidden = true; $('#content').hidden = false;
    const demoNotice = $('#demoNotice'); if (demoNotice) demoNotice.hidden = !snapshot.demo;
    const connection = $('#connection');
    if (connection) { const label = snapshot.config.simulation.paused ? '已暂停' : snapshot.demo ? '演示中' : snapshot.status.hostConnected ? 'Aru 已连接' : '等待 Aru'; connection.textContent = (snapshot.status.collaboratorName ? snapshot.status.collaboratorName + ' · ' : '') + label; connection.className = snapshot.status.hostConnected || snapshot.demo ? 'pill' : 'pill warn'; }
    const cfg = JSON.stringify(snapshot.config);
    if (!dirty && cfg !== lastConfig) { draft = structuredClone(snapshot.config); lastConfig = cfg; if (view === 'settings') buildForm(); }
    if (view === 'heart') {
      $('#bpm').textContent = snapshot.pulse.hr; $('#mood').textContent = snapshot.emotion.label; $('#breathing').textContent = '呼吸' + snapshot.pulse.breathing;
      for (const k of Object.keys(labels)) { $('#drive-' + k).style.width = snapshot.drives[k] + '%'; $('#num-' + k).textContent = Math.round(snapshot.drives[k]); }
      $('#lastReason').textContent = snapshot.lastSettlement ? (snapshot.lastSettlement.source === 'fallback' ? '规则降级（' + (snapshot.lastSettlement.fallbackReason || '模型未成功结算') + '） · ' : snapshot.lastSettlement.source === 'model' ? '模型结算 · ' : '最近结算 · ') + snapshot.lastSettlement.reason : '等待下一轮真实互动，状态由后台保存。';
      $('#deliveryState').textContent = '本轮已主动 ' + snapshot.chain + ' 次 · 今日 ' + snapshot.delivery.daily.count + ' 次\n' + snapshot.delivery.reason + (snapshot.status.lastError ? ' · ' + snapshot.status.lastError : '');
      $('#pauseButton').textContent = snapshot.config.simulation.paused ? '继续推演' : '暂停推演'; $('#demoCard').hidden = !snapshot.demo || boot.mode === 'aru';
      renderJournal();
    }
    if (view === 'phone') {
      const sessions = snapshot.phone.sessions.slice(-5).reverse(), out = $('#phoneStatus'); out.replaceChildren();
      if (!sessions.length) out.append(el('p', 'empty', '还没有手机上报。配置后打开一次选定 App 即可测试。'));
      for (const s of sessions) out.append(el('p', '', s.app + ' · ' + Math.round(s.minutes) + ' 分钟' + (s.estimated ? '（估算）' : '') + ' · ' + date(s.start)));
      for (const e of snapshot.phone.exemptions) out.append(el('p', 'hint', e.app + ' 已临时放行至 ' + date(e.until)));
    }
  }
  async function refresh() {
    if (boot.mode === 'aru') {
      const raw = room.getState ? await room.getState() : null; pageState = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {};
      if (pageState.telemetry) snapshot = pageState.telemetry;
      else { $('#waiting').hidden = false; return; }
    } else snapshot = await api('/api/state');
    $('#waiting').hidden = true; render();
  }
  const points = Array.from({ length: 1000 }, (_, i) => {
    const t = i * 2.3999632297, r = Math.sqrt((i + .5) / 1000), x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return { x: x * r, y: -y * r, z: Math.sqrt(1 - r * r) * Math.sin(t * 1.3) * 7, light: .45 + (i % 13) / 22 };
  });
  function canvasContext(canvas) {
    const rect = canvas.getBoundingClientRect(); if (!rect.width) return null;
    const ratio = Math.min(2, devicePixelRatio || 1), w = Math.round(rect.width * ratio), h = Math.round(rect.height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx, w: rect.width, h: rect.height };
  }
  let lastFrame = 0;
  function frame(time) {
    requestAnimationFrame(frame);
    if (!snapshot || view !== 'heart' || document.hidden || time - lastFrame < 32) return;
    const animated = snapshot.config.panel.animation && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animated && time - lastFrame < 1000) return;
    lastFrame = time;
    const heart = $('#heartCanvas'), wave = $('#waveCanvas'); if (!heart || !wave) return;
    const hc = canvasContext(heart), wc = canvasContext(wave);
    if (hc) {
      const { ctx, w, h } = hc, phase = animated ? (time / 60000 * snapshot.pulse.hr) % 1 : .5;
      const beat = 1 + .045 * Math.exp(-Math.pow((phase - .15) / .09, 2)) + .025 * Math.exp(-Math.pow((phase - .34) / .1, 2));
      const rotation = animated ? Math.sin(time / 6500) * .18 : .08, scale = Math.min(w / 38, h / 35) * beat;
      for (const p of points) {
        const x = p.x * Math.cos(rotation) + p.z * Math.sin(rotation), z = -p.x * Math.sin(rotation) + p.z * Math.cos(rotation);
        ctx.fillStyle = 'rgba(' + Math.round(197 + z * 4) + ',' + Math.round(91 + z * 5) + ',' + Math.round(125 + z * 5) + ',' + p.light + ')';
        ctx.beginPath(); ctx.arc(w / 2 + x * scale, h / 2 + p.y * scale, .65 + (z + 7) / 16, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (wc) {
      const { ctx, w, h } = wc;
      ctx.strokeStyle = '#ffffff05'; ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      ctx.strokeStyle = '#d6a7b8'; ctx.lineWidth = 1.4; ctx.beginPath();
      const pulse = t => 3 * Math.exp(-Math.pow((t - .17) / .04, 2)) - 5 * Math.exp(-Math.pow((t - .37) / .025, 2)) + 34 * Math.exp(-Math.pow((t - .42) / .014, 2)) - 11 * Math.exp(-Math.pow((t - .46) / .025, 2)) + 7 * Math.exp(-Math.pow((t - .66) / .07, 2));
      for (let x = 0; x <= w; x++) {
        const t = ((x / 170) + (animated ? time / 1800 : 0)) % 1, y = h * .59 - pulse(t);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const events = snapshot.journal.slice(-24);
      events.forEach((e, i) => {
        const x = 18 + i / Math.max(1, events.length - 1) * (w - 36), y = h * .78;
        ctx.fillStyle = e.type === 'dialogue' ? '#f1a9bb' : '#b8cdbd'; ctx.beginPath(); ctx.arc(x, y, e.id === selectedId ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#dca1b434'; ctx.beginPath(); ctx.moveTo(x, h * .62); ctx.lineTo(x, y - 6); ctx.stroke();
      });
    }
  }
  nav(view); guarded(refresh); setInterval(() => { guarded(refresh); }, 5000); requestAnimationFrame(frame);
}
function page(mode, view) {
  const boot = { mode, view, labels: Object.fromEntries(Object.entries(DIMENSIONS).map(([k, d]) => [k, d.name])), defaults: publicConfig(DEFAULT_CONFIG) };
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Aru · 心智伴侣</title><style>' + CSS + '</style></head><body>' +
    '<header><div class="brand">aru<span>COMPANION / FUSION</span></div><nav><button data-view="heart">心智</button><button data-view="settings">设置</button><button data-view="phone">快捷指令</button></nav></header>' +
    '<section id="login" class="card" hidden><div class="eyebrow">Private space</div><h2>进入你的伴侣面板</h2><p class="hint">管理口令保存在本机融合版数据目录的 secrets.json 中。</p><input id="adminToken" type="password" placeholder="管理口令" autocomplete="current-password"><button id="loginButton" class="primary">进入</button></section>' +
    '<div id="content"><div id="waiting" class="subtle" style="text-align:center;padding-top:20px">正在同步状态…</div><main></main></div><div id="toast" hidden></div>' +
    '<footer>ARU COMPANION FUSION · ' + VERSION + ' · 情绪由后台保存，心率为角色模拟</footer><script>(' + browserApp.toString() + ')(' + JSON.stringify(boot).replace(/</g, '\\u003c') + ')</script></body></html>';
}
export const settingsPageHTML = (mode = 'web') => page(mode, 'settings');
export const heartPageHTML = (mode = 'web') => page(mode, 'heart');
