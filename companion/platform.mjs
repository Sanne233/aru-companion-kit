// 跨平台小工具：找到本机 Aru Host、申请配对链接、开机自启、打开文件、终端二维码。
// macOS / Linux 电脑 / Linux 云服务器（VPS）/ Windows。零依赖。MIT License。

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const IS_WIN = process.platform === "win32";
export const IS_MAC = process.platform === "darwin";
const isRoot = () => typeof process.getuid === "function" && process.getuid() === 0;

function readPort(file) {
  try { const m = readFileSync(file, "utf8").match(/^ARU_PORT=["']?(\d+)/m); return m ? Number(m[1]) : null; } catch { return null; }
}
function pickInstance(dir, selected, preferred) {
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir).filter((n) => /^[a-z0-9][a-z0-9-]{0,31}$/.test(n)
    && existsSync(join(dir, n, "config")));
  if (names.includes(selected)) return selected;
  if (names.length === 1) return names[0];
  return names.includes(preferred) ? preferred : names[0] ?? null;
}
function readText(path) { try { return readFileSync(path, "utf8").trim(); } catch { return ""; } }

/** 找到本机的 Aru Host。返回 { kind, label, port, pairing: [命令, 参数...] } 或 null */
export function findAruHost() {
  const home = homedir();
  if (IS_MAC) {
    const base = join(home, "Library/Application Support/Aru Self-Hosted");
    const name = pickInstance(join(base, "instances"), readText(join(base, "desktop-instance")), "default");
    if (!name) return null;
    const root = join(base, "instances", name);
    return { kind: "macos", label: "Mac 上的 Aru Host", port: readPort(join(root, "config/node.env")) ?? 8787,
      pairing: [join(root, "current/aru-selfhost"), "--instance", name, "pairing"] };
  }
  if (IS_WIN) {
    const base = process.env.ARU_WINDOWS_BASE_ROOT || join(process.env.LOCALAPPDATA || join(home, "AppData/Local"), "AruHost");
    const name = pickInstance(join(base, "instances"), "", "home");
    if (!name) return null;
    const root = join(base, "instances", name);
    let ctl = join(root, "current", "aru-selfhostctl-windows.ps1");
    if (!existsSync(ctl)) {
      const release = readText(join(root, "current.release"));
      if (release) ctl = join(root, "releases", release, "aru-selfhostctl-windows.ps1");
    }
    return { kind: "windows", label: "Windows 上的 Aru Host", port: readPort(join(root, "config", "node.env")) ?? 8787,
      pairing: ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ctl, "-Instance", name, "pairing"] };
  }
  // Linux：先找云服务器版（系统服务），再找桌面版（用户服务）
  if (existsSync("/etc/aru-selfhost") || existsSync("/usr/local/bin/aru-selfhost") || existsSync("/opt/aru-selfhost")) {
    const cmd = ["/usr/local/bin/aru-selfhost", "pairing"];
    return { kind: "linux-vps", label: "云服务器上的 Aru Host", port: readPort("/etc/aru-selfhost/node.env"),
      pairing: isRoot() ? cmd : ["sudo", ...cmd] };
  }
  const base = process.env.ARU_LINUX_BASE_ROOT || join(process.env.XDG_DATA_HOME || join(home, ".local/share"), "aru-host");
  const name = pickInstance(join(base, "instances"), "", "default");
  if (!name) return null;
  const root = join(base, "instances", name);
  return { kind: "linux-desktop", label: "Linux 上的 Aru Host", port: readPort(join(root, "config/node.env")) ?? 8787,
    pairing: [join(root, "current/aru-selfhostctl-linux"), "--instance", name, "pairing"] };
}

/** 让 Aru Host 重启并给出一次性配对链接 */
export function requestPairingLink(host) {
  const [cmd, ...args] = host.pairing;
  // 云服务器上可能需要输入 sudo 密码：让输入/提示直接走终端
  const out = execFileSync(cmd, args, { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  return out.split(/\r?\n/).map((s) => s.trim()).find((s) => s.startsWith("aru://pair?")) ?? null;
}

/** Host 地址：同一台机器优先走本机回环；读不到端口就用配对链接里的地址 */
export function hostBaseUrl(host, link) {
  if (host?.port) return `http://127.0.0.1:${host.port}`;
  try { return new URL(link).searchParams.get("canonicalUrl"); } catch { return null; }
}

export function openFile(path) {
  try {
    if (IS_MAC) execFileSync("open", [path], { stdio: "ignore" });
    else if (IS_WIN) execFileSync("cmd", ["/c", "start", "", path], { stdio: "ignore" });
    else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) execFileSync("xdg-open", [path], { stdio: "ignore" });
    else return false;
    return true;
  } catch { return false; }
}

// ───────────────────────── 开机自启 ─────────────────────────

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** name 为独立服务标识；script 为程序绝对路径；logFile 为输出日志 */
export function installService({ name, description, script, logFile }) {
  const node = process.execPath;
  if (IS_MAC) {
    const label = `local.${name}`;
    const plist = join(homedir(), "Library/LaunchAgents", `${label}.plist`);
    mkdirSync(dirname(plist), { recursive: true });
    writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(script)}</string><string>run</string></array>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${xml(logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(logFile)}</string>
</dict></plist>
`);
    const domain = `gui/${process.getuid()}`;
    try { execFileSync("launchctl", ["bootout", domain, plist], { stdio: "ignore" }); } catch {}
    execFileSync("launchctl", ["bootstrap", domain, plist]);
    return `已设为开机自动运行（launchd：${label}）`;
  }
  if (IS_WIN) {
    const task = `AruCompanionKit-${name}`;
    // 用 PowerShell 隐藏窗口启动，登录时自动运行
    const inner = `& '${node.replace(/'/g, "''")}' '${script.replace(/'/g, "''")}' run *>> '${logFile.replace(/'/g, "''")}'`;
    const ps = [
      `$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "${inner.replace(/"/g, '\\"').replace(/'/g, "''")}"'`,
      `$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME`,
      `$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)`,
      `Register-ScheduledTask -TaskName '${task}' -Description '${description}' -Action $a -Trigger $t -Settings $s -Force | Out-Null`,
      `Stop-ScheduledTask -TaskName '${task}' -ErrorAction SilentlyContinue`,
      `Start-ScheduledTask -TaskName '${task}'`,
    ].join("; ");
    execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { stdio: "inherit" });
    return `已设为登录后自动运行（任务计划：${task}）`;
  }
  // Linux：root（云服务器）用系统服务，普通用户用用户服务
  try { execFileSync("systemctl", ["--version"], { stdio: "ignore" }); }
  catch { throw new Error(`这台机器没有 systemd，没法自动设置开机运行。可以用 tmux / screen / pm2 让「node ${script} run」一直运行。`); }
  const unit = `${name}.service`;
  const body = `[Unit]
Description=${description}
After=network-online.target
Wants=network-online.target

[Service]
ExecStart="${node}" "${script}" run
Restart=always
RestartSec=5
Environment=HOME=${homedir()}
StandardOutput=append:${logFile}
StandardError=append:${logFile}

[Install]
WantedBy=${isRoot() ? "multi-user.target" : "default.target"}
`;
  if (isRoot()) {
    writeFileSync(`/etc/systemd/system/${unit}`, body);
    execFileSync("systemctl", ["daemon-reload"]);
    execFileSync("systemctl", ["enable", "--now", unit]);
    execFileSync("systemctl", ["restart", unit]);
    return `已设为开机自动运行（systemd 系统服务：${unit}）`;
  }
  const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd/user");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, unit), body);
  execFileSync("systemctl", ["--user", "daemon-reload"]);
  execFileSync("systemctl", ["--user", "enable", "--now", unit]);
  execFileSync("systemctl", ["--user", "restart", unit]);
  let linger = "";
  try { execFileSync("loginctl", ["enable-linger", process.env.USER || ""], { stdio: "ignore" }); }
  catch { linger = `\n⚠️ 没能开启「未登录也运行」。无屏幕的电脑请执行一次：sudo loginctl enable-linger ${process.env.USER || "$USER"}`; }
  return `已设为开机自动运行（systemd 用户服务：${unit}）${linger}`;
}

export function uninstallService(name) {
  try {
    if (IS_MAC) {
      const plist = join(homedir(), "Library/LaunchAgents", `local.${name}.plist`);
      try { execFileSync("launchctl", ["bootout", `gui/${process.getuid()}`, plist], { stdio: "ignore" }); } catch {}
      rmSync(plist, { force: true });
    } else if (IS_WIN) {
      execFileSync("powershell.exe", ["-NoProfile", "-Command",
        `Stop-ScheduledTask -TaskName 'AruCompanionKit-${name}' -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName 'AruCompanionKit-${name}' -Confirm:$false -ErrorAction SilentlyContinue`], { stdio: "ignore" });
    } else if (isRoot()) {
      try { execFileSync("systemctl", ["disable", "--now", `${name}.service`], { stdio: "ignore" }); } catch {}
      rmSync(`/etc/systemd/system/${name}.service`, { force: true });
    } else {
      try { execFileSync("systemctl", ["--user", "disable", "--now", `${name}.service`], { stdio: "ignore" }); } catch {}
      rmSync(join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd/user", `${name}.service`), { force: true });
    }
  } catch {}
}

/** 重启已安装的服务（例如更新程序后）。成功返回 true */
export function restartService(name) {
  try {
    if (IS_MAC) execFileSync("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/local.${name}`], { stdio: "ignore" });
    else if (IS_WIN) execFileSync("powershell.exe", ["-NoProfile", "-Command",
      `Stop-ScheduledTask -TaskName 'AruCompanionKit-${name}' -ErrorAction Stop; Start-ScheduledTask -TaskName 'AruCompanionKit-${name}'`], { stdio: "ignore" });
    else if (isRoot()) execFileSync("systemctl", ["restart", `${name}.service`], { stdio: "ignore" });
    else execFileSync("systemctl", ["--user", "restart", `${name}.service`], { stdio: "ignore" });
    return true;
  } catch { return false; }
}

/** Read-only guard against accidentally enabling two companion services. */
export function serviceRunning(name) {
  try {
    if (IS_MAC) return /\bpid = \d+/.test(execFileSync('launchctl', ['print', 'gui/' + process.getuid() + '/local.' + name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    if (IS_WIN) return /Running/i.test(execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-ScheduledTask -TaskName 'AruCompanionKit-" + name + "' -ErrorAction SilentlyContinue).State"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    return execFileSync('systemctl', [...(isRoot() ? [] : ['--user']), 'is-active', name + '.service'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'active';
  } catch { return false; }
}

// ───────────────────────── 终端二维码（QR Model 2，字节模式，纠错 L/M，版本 1-10）─────────────────────────

const EC_TABLE = { // [每块纠错码字数, 第1组块数, 第1组每块数据码字, 第2组块数, 第2组每块数据码字]
  L: [[7,1,19,0,0],[10,1,34,0,0],[15,1,55,0,0],[20,1,80,0,0],[26,1,108,0,0],[18,2,68,0,0],[20,2,78,0,0],[24,2,97,0,0],[30,2,116,0,0],[18,2,68,2,69]],
  M: [[10,1,16,0,0],[16,1,28,0,0],[26,1,44,0,0],[18,2,32,0,0],[24,2,43,0,0],[16,4,27,0,0],[18,4,31,0,0],[22,2,38,2,39],[22,3,36,2,37],[26,4,43,1,44]],
};
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const GF_EXP = new Array(512), GF_LOG = new Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { GF_EXP[i] = x; GF_LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]; })();
const gfMul = (a, b) => (a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0);
function rsEncode(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= gfMul(c, GF_EXP[i]); });
    gen = next;
  }
  const res = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ res[0];
    res.shift(); res.push(0);
    for (let j = 0; j < n; j++) res[j] ^= gfMul(gen[j + 1], f);
  }
  return res;
}

export function qrMatrix(text, ecl = "M") {
  const bytes = [...Buffer.from(text, "utf8")];
  let ver = 0, spec;
  for (let v = 1; v <= 10; v++) {
    const s = EC_TABLE[ecl][v - 1], cap = s[1] * s[2] + s[3] * s[4];
    if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) { ver = v; spec = s; break; }
  }
  if (!ver) throw new Error("二维码内容太长");
  const [ecn, g1, d1, g2, d2] = spec, total = g1 * d1 + g2 * d2;
  // 数据位流
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0; data.length < total; pad++) data.push(pad % 2 ? 0x11 : 0xec);
  // 分块 + 纠错 + 交织
  const blocks = [], ecs = [];
  let off = 0;
  for (let i = 0; i < g1 + g2; i++) { const len = i < g1 ? d1 : d2; const b = data.slice(off, off + len); off += len; blocks.push(b); ecs.push(rsEncode(b, ecn)); }
  const codewords = [];
  for (let i = 0; i < Math.max(d1, d2); i++) blocks.forEach((b) => { if (i < b.length) codewords.push(b[i]); });
  for (let i = 0; i < ecn; i++) ecs.forEach((e) => codewords.push(e[i]));
  // 画功能图形
  const size = ver * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(null));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setF = (r, c, v) => { if (r >= 0 && c >= 0 && r < size && c < size) { m[r][c] = v; fn[r][c] = true; } };
  const finder = (r, c) => { for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
    const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
    setF(r + dr, c + dc, inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)));
  } };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
  const al = ALIGN[ver - 1];
  const last = al[al.length - 1];
  for (const r of al) for (const c of al) {
    // 只跳过和三个定位角重叠的位置（落在定时线上的要画）
    if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setF(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  setF(size - 8, 8, true); // 暗模块
  for (let i = 0; i < 9; i++) { if (!fn[8][i]) setF(8, i, false); if (!fn[i][8]) setF(i, 8, false); }
  for (let i = 0; i < 8; i++) { setF(8, size - 1 - i, false); setF(size - 1 - i, 8, false); }
  if (ver >= 7) for (let i = 0; i < 18; i++) { setF(Math.floor(i / 3), size - 11 + (i % 3), false); setF(size - 11 + (i % 3), Math.floor(i / 3), false); }
  // 放数据（之字形）
  const dataBits = [];
  codewords.forEach((cw) => { for (let i = 7; i >= 0; i--) dataBits.push((cw >> i) & 1); });
  let bi = 0, up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let k = 0; k < size; k++) {
      const row = up ? size - 1 - k : k;
      for (const c of [col, col - 1]) if (!fn[row][c]) m[row][c] = bi < dataBits.length ? dataBits[bi++] === 1 : false;
    }
    up = !up;
  }
  // 掩码：选惩罚最低的
  const masks = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
  const eclBits = { L: 1, M: 0 }[ecl];
  const withFormat = (grid, mask) => {
    let fmt = (eclBits << 3) | mask, rem = fmt;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    fmt = ((fmt << 10) | rem) ^ 0x5412;
    const b = (i) => ((fmt >> i) & 1) === 1;
    // grid[行][列]：左上角一份
    for (let i = 0; i <= 5; i++) grid[i][8] = b(i);
    grid[7][8] = b(6); grid[8][8] = b(7); grid[8][7] = b(8);
    for (let i = 9; i < 15; i++) grid[8][14 - i] = b(i);
    // 右上 + 左下一份
    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = b(i);
    for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = b(i);
    grid[size - 8][8] = true;
    if (ver >= 7) {
      let rem2 = ver;
      for (let i = 0; i < 12; i++) rem2 = (rem2 << 1) ^ ((rem2 >> 11) * 0x1f25);
      const vbits = (ver << 12) | rem2;
      for (let i = 0; i < 18; i++) {
        const v = ((vbits >> i) & 1) === 1, a = size - 11 + (i % 3), bb = Math.floor(i / 3);
        grid[bb][a] = v; grid[a][bb] = v;
      }
    }
    return grid;
  };
  const penalty = (g) => {
    let p = 0;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < size; i++) {
      let run = 1;
      for (let j = 1; j < size; j++) {
        const a = pass ? g[j][i] : g[i][j], b = pass ? g[j - 1][i] : g[i][j - 1];
        if (a === b) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
    }
    for (let i = 0; i < size - 1; i++) for (let j = 0; j < size - 1; j++) {
      const v = g[i][j]; if (v === g[i + 1][j] && v === g[i][j + 1] && v === g[i + 1][j + 1]) p += 3;
    }
    const pat = [true, false, true, true, true, false, true, false, false, false, false];
    for (let i = 0; i < size; i++) for (let j = 0; j <= size - 11; j++) {
      let h1 = true, h2 = true, v1 = true, v2 = true;
      for (let k = 0; k < 11; k++) {
        if (g[i][j + k] !== pat[k]) h1 = false; if (g[i][j + k] !== pat[10 - k]) h2 = false;
        if (g[j + k][i] !== pat[k]) v1 = false; if (g[j + k][i] !== pat[10 - k]) v2 = false;
      }
      p += 40 * (h1 + h2 + v1 + v2);
    }
    let dark = 0; g.forEach((r) => r.forEach((v) => (dark += v ? 1 : 0)));
    p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return p;
  };
  let best = null, bestP = Infinity;
  masks.forEach((fnMask, mi) => {
    const g = m.map((row, r) => row.map((v, c) => (fn[r][c] ? v : v !== fnMask(r, c))));
    withFormat(g, mi);
    const p = penalty(g);
    if (p < bestP) { bestP = p; best = g; }
  });
  return best;
}

/** 把二维码画成终端文字（每个字符 = 上下两个模块）。白底黑码，深色终端也能扫 */
export function qrToTerminal(text) {
  const g = qrMatrix(text, "M");
  const q = 2, n = g.length + q * 2;
  const at = (r, c) => r >= q && c >= q && r < n - q && c < n - q && g[r - q][c - q];
  const lines = [];
  for (let r = 0; r < n; r += 2) {
    let line = "\x1b[47m\x1b[30m";
    for (let c = 0; c < n; c++) {
      const top = at(r, c), bottom = r + 1 < n && at(r + 1, c);
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(line + "\x1b[0m");
  }
  return lines.join("\n");
}
