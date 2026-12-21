// platform.js — 平台/路径探测（微信开发者工具 CLI、小程序项目根、本机配置）
//
// 约定：平台差异只允许写在本文件；业务模块（devtool/ops/server/cli）零平台分支。
// 微信开发者工具 CLI：
//   Windows: <安装目录>\cli.bat（典型 C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat）
//   macOS:   /Applications/wechatwebdevtools.app/Contents/MacOS/cli
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const CONFIG_FILE = path.join(os.homedir(), '.wx-devtool', 'config.json');
const CLI_LOG = path.join(os.homedir(), '.wx-devtool', 'cli.log');

/** 本机配置（~/.wx-devtool/config.json）：cliPath / port / project 可手工覆盖探测结果 */
function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { return {}; }
}

function writeConfig(patch) {
  const cur = readConfig();
  const next = Object.assign({}, cur, patch || {});
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2));
  return next;
}

/** Windows 上存在的盘根（IDE 常装在非 C 盘：D:\微信web开发者工具 等，只查 Program Files 会扑空） */
function winDriveRoots() {
  const out = [];
  for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
    const root = letter + ':\\';
    try { if (fs.existsSync(root)) out.push(root); } catch (e) { /* 盘不存在/无权限：跳过 */ }
  }
  return out;
}

/** 开发者工具 CLI 常见安装路径候选（按优先级） */
function cliCandidates() {
  const out = [];
  if (IS_WIN) {
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    out.push(path.join(pf86, 'Tencent', '微信web开发者工具', 'cli.bat'));
    out.push(path.join(pf, 'Tencent', '微信web开发者工具', 'cli.bat'));
    out.push(path.join(local, 'Programs', '微信web开发者工具', 'cli.bat'));
    // 非默认盘：装到别的盘时（安装器可选目录），上面三条全部扑空
    for (const root of winDriveRoots()) {
      out.push(path.join(root, '微信web开发者工具', 'cli.bat'));
      out.push(path.join(root, 'Tencent', '微信web开发者工具', 'cli.bat'));
      out.push(path.join(root, 'Program Files (x86)', 'Tencent', '微信web开发者工具', 'cli.bat'));
      out.push(path.join(root, 'Program Files', 'Tencent', '微信web开发者工具', 'cli.bat'));
    }
  } else if (process.platform === 'darwin') {
    out.push('/Applications/wechatwebdevtools.app/Contents/MacOS/cli');
    out.push(path.join(os.homedir(), 'Applications', 'wechatwebdevtools.app', 'Contents', 'MacOS', 'cli'));
  }
  return out;
}

/** 找 CLI：配置优先 → 常见路径探测；找不到返回 null（调用方给出手工配置指引） */
function findCli() {
  const cfg = readConfig();
  if (cfg.cliPath && fs.existsSync(cfg.cliPath)) return cfg.cliPath;
  return cliCandidates().find((p) => fs.existsSync(p)) || null;
}

/** 微信开发者工具的用户数据根：%LOCALAPPDATA%\微信开发者工具\User Data（内含按账号哈希分的目录） */
function userDataRoots() {
  const bases = IS_WIN
    ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), '微信开发者工具', 'User Data')]
    : [path.join(os.homedir(), 'Library', 'Application Support', '微信开发者工具', 'User Data')];
  const out = [];
  for (const base of bases) {
    try {
      if (!fs.existsSync(base)) continue;
      for (const name of fs.readdirSync(base)) {
        const p = path.join(base, name);
        try { if (fs.statSync(p).isDirectory()) out.push(p); } catch (e) { /* 跳过 */ }
      }
    } catch (e) { /* 无权限/不存在 */ }
  }
  return out;
}

/** 定位当前账号目录（含 Default 子目录、且 Default 里有 Editor 的那个） */
function findUserDir() {
  for (const root of userDataRoots()) {
    if (fs.existsSync(path.join(root, 'Default', 'Editor'))) return path.join(root, 'Default');
  }
  return null;
}

/** IDE 通道信息：cli 端口文件（.cli）、服务端口状态（.ide-status）、用户目录、安装目录 */
function ideChannelInfo() {
  const dir = findUserDir();
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim(); } catch (e) { return null; } };
  const cli = findCli();
  return {
    userDir: dir,
    cliPortFile: dir ? read('.cli') : null,
    servicePort: dir ? read('.ide-status') : null,   // 'On' = 服务端口已开
    installDir: cli ? path.dirname(cli) : null,
  };
}

/** 最新一份 IDE 日志的尾部（对齐"看原生日志"的用途） */
function readIdeLogTail(lines = 40) {
  const roots = userDataRoots();
  let newest = null;
  for (const root of roots) {
    const dir = path.join(root, 'WeappLog', 'logs');
    try {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        const st = fs.statSync(p);
        if (!st.isFile()) continue;
        if (!newest || st.mtimeMs > newest.mtimeMs) newest = { p, mtimeMs: st.mtimeMs };
      }
    } catch (e) { /* 跳过 */ }
  }
  if (!newest) return { file: null, lines: [] };
  try {
    const txt = fs.readFileSync(newest.p, 'utf8').split(/\r?\n/).filter((s) => s.trim());
    return { file: newest.p, lines: txt.slice(-Math.max(1, lines)) };
  } catch (e) { return { file: newest.p, lines: [], error: String((e && e.message) || e) }; }
}

/** IDE 主窗口标题（仅作录制元数据；显式要求 PowerShell 以 UTF-8 输出） */
function ideWindowTitle() {
  if (!IS_WIN) return null;
  try {
    const cmd = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; '
      + "Get-Process | Where-Object { $_.MainWindowTitle -ne '' -and $_.ProcessName -like '*微信开发者工具*' } | Select-Object -First 1 -ExpandProperty MainWindowTitle";
    const r = spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    return String((r && r.stdout) || '').trim() || null;
  } catch (e) { return null; }
}

/** IDE 主窗口矩形：取枚举到的可见窗口里面积最大的那个（与 ShowWindow 作用的是同一个窗口） */
function ideWindowRect() {
  const wins = listIdeWindows().filter((w) => w.x > -10000 && w.title);
  if (wins.length) {
    const pick = wins.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
    return { x: pick.x, y: pick.y, w: pick.w - (pick.w % 2), h: pick.h - (pick.h % 2) };
  }
  if (!IS_WIN) return null;
  return null;
}

/** 列出「微信开发者工具」进程的全部可见窗口（找弹出的模拟器窗口 / 最大化目标窗口用） */
function listIdeWindows() {
  if (!IS_WIN) return [];
  try {
    const script = path.join(__dirname, 'win-list-windows.ps1');
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    const out = [];
    for (const line of String((r && r.stdout) || '').split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
      if (m) out.push({ hwnd: Number(m[1]), x: Number(m[2]), y: Number(m[3]), w: Number(m[4]), h: Number(m[5]), title: m[6] });
    }
    return out;
  } catch (e) { return []; }
}

/** 找「模拟器独立窗口」的矩形（竖长形：高>宽且宽<900；找不到取最小的那个窗口） */
function ideSimWindowRect() {
  const wins = listIdeWindows().filter((w) => w.x > -10000 && w.title);
  const phone = wins.filter((w) => w.h > w.w && w.w < 900);
  const pick = (phone.length ? phone : wins.slice().sort((a, b) => a.w * a.h - b.w * b.h)).slice(-1)[0];
  if (!pick) return null;
  return { x: pick.x, y: pick.y, w: pick.w - (pick.w % 2), h: pick.h - (pick.h % 2), title: pick.title };
}

/** CLI HTTP 端口：IDE 写在 <UserData>/Default/.cli 文件里（本机 15872）。
 *  这个 HTTP 接口延迟只有 3~6ms（对比官方 MCP 的 600~1500ms），是直连自动化的入口。 */
function cliHttpPort() {
  const override = Number(readConfig().ideHttpPort);
  if (Number.isInteger(override) && override > 0 && override <= 65535) return override;
  try {
    const dir = findUserDir();
    if (!dir) return null;
    const f = path.join(dir, '.cli');
    const v = String(fs.readFileSync(f, 'utf8') || '').trim();
    const n = Number(v);
    return n > 0 ? n : null;
  } catch (e) { return null; }
}

/** 通过 IDE 的 HTTP 接口（/v2/*）发一次 GET，返回解析后的 JSON。延迟约 3~6ms。 */
function ideHttpGet(apiPath, { timeoutMs = 25000 } = {}) {
  const port = cliHttpPort();
  if (!port) return Promise.reject(new Error('找不到 IDE 的 CLI HTTP 端口（<UserData>/Default/.cli）'));
  return new Promise((resolve, reject) => {
    const req = require('http').get({ host: '127.0.0.1', port, path: apiPath, timeout: timeoutMs }, (res) => {
      let buf = '';
      res.on('data', (d) => { buf += d; });
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch (e) { resolve({ raw: buf, status: res.statusCode }); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('IDE HTTP 超时：' + apiPath)); });
    req.on('error', reject);
  });
}

// 官方 CLI 支持多行 JSON，进度信息可能在 JSON 前后输出。
function cliResult(stdout) {
  const lines = stdout.trim().split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('{')) continue;
    for (let j = i; j < lines.length; j++) {
      if (!lines[j].endsWith('}')) continue;
      try { return JSON.parse(lines.slice(i, j + 1).join('\n')); } catch { /* 继续读 */ }
    }
  }
  throw new Error('未收到 IDE 的 JSON 结果');
}

async function runProjectCli(project, agentPort) {
  const install = ideChannelInfo().installDir;
  if (!install) throw new Error('找不到微信开发者工具 CLI');
  const name = agentPort ? 'wechatidecli' : 'wechatide';
  const bin = path.join(install, name + (IS_WIN ? '.cmd' : ''));
  if (!fs.existsSync(bin)) throw new Error('找不到 ' + bin);
  const args = agentPort
    ? ['agent', 'start', '--project', project, '--auto-port', String(agentPort)]
    : ['-c', 'wx-devtool-panel', 'open_project_window', '--project', project, '--window-mode', 'fullMode'];
  if (IS_WIN && [bin, ...args].some((s) => /["%\r\n]/.test(s))) throw new Error('CLI 路径含不支持的字符');
  const cmd = IS_WIN ? process.env.ComSpec || 'cmd.exe' : bin;
  const params = IS_WIN ? ['/d', '/v:off', '/s', '/c', '"' + [bin, ...args].map(s => '"' + s + '"').join(' ') + '"'] : args;
  return new Promise((resolve, reject) => {
    require('child_process').execFile(cmd, params, {
      windowsHide: true, windowsVerbatimArguments: IS_WIN, timeout: 45000,
    }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).slice(-400)));
      try { resolve(cliResult(stdout)); } catch (e) { reject(e); }
    });
  });
}

async function openFull(project) {
  const response = await runProjectCli(project);
  const result = response.result;
  if (!response.ok || !result || !result.success || !result.winId) {
    throw new Error('无法确认编辑器窗口，请检查 IDE 授权和项目路径');
  }
  if (result.windowMode === 'liteMode') throw new Error('项目处于简洁模式，请先切换至完整编辑器');
  return { winId: result.winId, type: result.type, requestedMode: 'fullMode' };
}

async function ensureAutomation({ project, autoPort = 9420 }) {
  if (!Number.isInteger(autoPort) || autoPort < 1 || autoPort > 65535) throw new Error('无效的自动化端口');
  const window = await openFull(project);
  const r = await runProjectCli(project, autoPort);
  if (r.status !== 'ok' || r.openedProjectWindow !== false || !Number(r.autoPort)) {
    throw new Error('自动化服务未确认复用项目窗口，已停止连接');
  }
  return { ...window, autoPort: Number(r.autoPort), openedProjectWindow: false };
}

/** 主屏尺寸（**逻辑像素**）：powershell 进程 DPI-unaware，取到的就是逻辑值（本机 1536×864） */
function primaryScreenLogical() {
  if (!IS_WIN) return null;
  try {
    const ps = 'Add-Type -AssemblyName System.Windows.Forms;'
      + '$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;'
      + "Write-Output ($b.Width.ToString()+'x'+$b.Height.ToString())";
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    const m = String((r && r.stdout) || '').trim().match(/^(\d+)x(\d+)$/);
    return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
  } catch (e) { return null; }
}

/** 「模拟器内容区」在屏幕上的矩形（物理像素）—— **纯计算，零截图**，可直接喂 ffmpeg crop。
 *  基准必须是**桌面尺寸**：最大化时 GetWindowRect 含 ±7px 不可见边框，用它算会横移 ~321px（踩过）。
 *  依据（微信开发者工具界面源码）：
 *    · `.simulator-container { width: 30%; min-width: 320px }`（右侧停靠，纵向铺满）
 *    · `.simulator { top: 30px }`，设备外框 = 设备屏 + 30/60，`deviceScaleAutoFit` 自适应缩放
 *  三个常量（右留白 24 / 工具栏 46.8 逻辑px / 内容高占屏 73.5%）由一次实测反解：
 *  本机（dpr 1.25、iPhone 12/13 Pro 390×844、窗口最大化）真值 x1424 y96 368×794，公式误差 ≤2px。 */
function simCrop({ device, dpr, desktop } = {}) {
  const cfg = readConfig();
  const k = Number(dpr) || Number(cfg.dpr) || 1.25;
  const log = desktop || primaryScreenLogical();
  if (!log) return null;
  const D = { w: Math.round(log.w * k), h: Math.round(log.h * k) };   // 物理像素
  const dev = device && device.w && device.h ? device : { w: 390, h: 844 };
  const Wlog = D.w / k;
  const contW = Math.max(0.3 * Wlog, 320);
  const centerX = (Wlog - contW + contW / 2) * k;
  const h = Math.round(D.h * 0.735);
  const w = Math.round(h * (dev.w / dev.h));
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
  return {
    x: even(Math.round(centerX - w / 2 - 24)),
    y: even(Math.round(46.8 * k + 30 * k)),
    w: even(w),
    h: even(h),
  };
}

/** 记录「录屏前哪个窗口在最前」——录完要把它放回前台。
 *  （不是只记 TOPMOST：多数时候用户并没有钉置顶，只抓 TOPMOST 会记成空、什么都不还原）
 *  返回 { hwnd, wasTopMost, title } 或 null。 */
function topMostCapture() {
  if (!IS_WIN) return null;
  try {
    const script = path.join(__dirname, 'win-topmost.ps1');
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Capture'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    const m = String((r && r.stdout) || '').match(/CAPTURE\s+(\d+)\s+(\d)\s*(.*)/);
    if (!m || m[1] === '0') return null;
    return { hwnd: Number(m[1]), wasTopMost: m[2] === '1', title: (m[3] || '').trim() };
  } catch (e) { return null; }
}

/** 录屏结束：把「录屏前在最前的那个窗口」放回前台（它原先置顶就同时补回置顶） */
function topMostRestore(state) {
  if (!IS_WIN || !state || !state.hwnd) return { restored: false };
  try {
    const script = path.join(__dirname, 'win-topmost.ps1');
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Restore', '-Hwnd', String(state.hwnd)];
    if (state.wasTopMost) args.push('-WasTopMost');
    const r = spawnSync('powershell', args, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    return { restored: String((r && r.stdout) || '').indexOf('RESTORED') >= 0, hwnd: state.hwnd, title: state.title || null, wasTopMost: !!state.wasTopMost };
  } catch (e) { return { restored: false }; }
}

/** 把 IDE 窗口置顶 + 最大化（录制前调用）。**幂等**：已最大化（且已置顶）时脚本输出 ALREADY，这里直接返回、不动窗口。
 *  用 win-show-maximize.ps1（EnumWindows 选面积最大的可见窗口）：MainWindowHandle 常指向不是实际显示的那个窗口，
 *  且中文标题/参数在该脚本里靠 UTF-8 BOM 才能正确解析。返回 PRE 状态供录制结束后恢复。 */
function ideWindowShow() {
  if (!IS_WIN) return { ok: false };
  const prevTopMost = topMostCapture();      // 先记下"用户原来置顶的是哪个窗口"，录完要还给他
  try {
    const script = path.join(__dirname, 'win-show-maximize.ps1');
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TopMost'], { encoding: 'utf8', windowsHide: true, timeout: 40000 });
    const out = String((r && r.stdout) || '');
    const pre = out.match(/PRE (True|False) (True|False)/);
    const already = out.match(/ALREADY (True|False) (True|False) (-?\d+) (-?\d+) (\d+) (\d+) (\d+)/);
    if (already) {
      return {
        ok: true, alreadyMaximized: true, wasMinimized: false, wasMaximized: true, hwnd: Number(already[7]),
        prevTopMost,
        rect: { x: Number(already[3]), y: Number(already[4]), w: Number(already[5]), h: Number(already[6]) },
      };
    }
    const stat = out.match(/STAT (True|False) (True|False) (-?\d+) (-?\d+) (\d+) (\d+) (\d+)/);
    if (!stat) return { ok: false, raw: out.trim().slice(0, 120) };
    return {
      ok: stat[1] === 'True',
      wasMinimized: pre ? pre[2] === 'True' : false,
      wasMaximized: pre ? pre[1] === 'True' : false,
      hwnd: Number(stat[7]),
      prevTopMost,
      rect: { x: Number(stat[3]), y: Number(stat[4]), w: Number(stat[5]), h: Number(stat[6]) },
    };
  } catch (e) { return { ok: false }; }
}

/** 录制结束后恢复：
 *  ① 清掉我们加的**置顶标志**（SetWindowPos HWND_NOTOPMOST = 去掉 WS_EX_TOPMOST 位）；
 *  ② 把「录制前在最前的那个应用」放回前台。
 *  **绝对不动窗口大小/最大化状态** —— 用户本来是什么样就是什么样，不再"还原原始几何"（那会把最大化窗口变回普通窗口）。 */
function ideWindowRestore(state) {
  if (!IS_WIN || !state) return { restored: false };
  try {   // 只清置顶标志（对应录制前的 -TopMost）
    const script = path.join(__dirname, 'win-show-maximize.ps1');
    spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-ClearTopMost'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  } catch (e) { /* 忽略 */ }
  // 再把录制前在前台的应用提回来
  const prev = topMostRestore(state.prevTopMost);
  return { restored: true, touchedSize: false, prevTopMost: prev };
}

/** 开始「只录模拟器」采样 worker（detached；帧由 worker 自己落盘） */
function startSimRecord({ worker, project, out, intervalMs, stopFile }) {
  fs.mkdirSync(out, { recursive: true });
  const args = [worker, '--project', project, '--out', out, '--stop', stopFile, '--interval', String(intervalMs)];
  const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return { pid: child.pid, out };
}
function startMacSimRecord({ worker, project, out, intervalMs, stopFile }) {
  const outDir = out + '.frames';
  fs.mkdirSync(outDir, { recursive: true });
  const child = spawn(process.execPath, [worker, '--project', project, '--out', outDir,
    '--stop', stopFile, '--interval', String(intervalMs || 700)], { detached: true, stdio: 'ignore' });
  child.unref();
  return { pid: child.pid, out: outDir, file: out, stopFile, engine: 'screenshot-frames' };
}
/** ffmpeg 是否支持 ddagrab（Windows 桌面复制 API，GPU 直取，开销远低于 gdigrab）。
 *  gdigrab 在装了安全代理（Sangfor/360 等 hook 图形栈）的机器上会**偶发长时间阻塞 IDE**，
 *  实测会把同时进行的自动化卡住几十秒 —— 能用 GPU 抓屏就优先用它。 */
let ddagrabSupport = null;
function ffmpegHasDdagrab() {
  if (ddagrabSupport !== null) return ddagrabSupport;
  try {
    const r = spawnSync(ffmpegPath(), ['-hide_banner', '-h', 'filter=ddagrab'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    const out = String((r && r.stdout) || '') + String((r && r.stderr) || '');
    // 注意：老版本会输出 "Unknown filter 'ddagrab'."，其中也含关键词 —— 必须排除这种误判
    ddagrabSupport = /ddagrab/i.test(out) && !/unknown filter/i.test(out);
  } catch (e) { ddagrabSupport = false; }
  return ddagrabSupport;
}

/** ffmpeg 可执行路径：优先环境变量 FFMPEG_BIN → PATH 上的 ffmpeg（可能是新版，带 ddagrab）→ 项目自带。
 *  自带的是 2018 版（无 GPU 抓屏），在装了安全代理的机器上抓屏会偶发卡住 IDE。 */
function ffmpegPath() {
  if (process.env.FFMPEG_BIN) { try { if (fs.existsSync(process.env.FFMPEG_BIN)) return process.env.FFMPEG_BIN; } catch (e) { /* ignore */ } }
  const cands = [
    path.join(process.cwd(), 'node_modules', '@ffmpeg-installer', 'ffmpeg', 'node_modules', '@ffmpeg-installer', process.platform === 'win32' ? 'win32-x64' : 'darwin-x64', 'ffmpeg.exe'),
    'C:/ffmpeg/bin/ffmpeg.exe',
    'C:/Program Files/ffmpeg/bin/ffmpeg.exe',
    'C:/nvm4w/nodejs/node_modules/@ffmpeg-installer/ffmpeg/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe',
  ];
  const hit = cands.find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
  if (hit) return hit;
  return 'ffmpeg';   // 交给 PATH
}

/** 系统自带的 ffmpeg（项目里已装过 @ffmpeg-installer；找不到返回 null） */

/** 抓 IDE 窗口（**gdigrab 原生区域**：-offset_x/-offset_y/-video_size，只抓目标区域）。
 *  为什么不用 `-i desktop -vf crop`：那会每次抓满 1920×1080 全屏再裁，开销大得多，
 *  实测会明显拖慢 IDE、干扰同时进行的自动化（点击丢失）。原生区域抓取自支付宝版同款做法。
 *  ffmpeg 支持 ddagrab 时优先用它（GPU 桌面复制，对 IDE 干扰最小）。 */
function startWindowRecord({ out, fps = 15, rect: rectIn }) {
  const r0 = rectIn || ideWindowRect();
  if (!r0) throw new Error('拿不到开发者工具窗口矩形（窗口不存在或已最小化且还原失败）');
  // gdigrab 要求区域完全落在屏内，且宽高为偶数
  const screen = primaryScreenLogical();
  const dpr = Number(readConfig().dpr) || 1.25;
  const max = screen ? { w: Math.round(screen.w * dpr), h: Math.round(screen.h * dpr) } : null;
  let x = Math.max(0, Math.round(r0.x)), y = Math.max(0, Math.round(r0.y));
  let w = Math.floor(Number(r0.w) / 2) * 2, h = Math.floor(Number(r0.h) / 2) * 2;
  if (max) { if (x + w > max.w) w = Math.floor((max.w - x) / 2) * 2; if (y + h > max.h) h = Math.floor((max.h - y) / 2) * 2; }
  if (w < 16 || h < 16) throw new Error('可录区域太小：' + w + 'x' + h);
  const rect = { x, y, w, h };
  // 录成 MPEG-TS：流式容器，硬杀也能拿到完整内容；停止时再 remux 成 mp4
  const ts = String(out).replace(/\.mp4$/i, '') + '.ts';
  fs.mkdirSync(path.dirname(ts), { recursive: true });
  const encodeArgs = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-force_key_frames', 'expr:gte(t,n_forced*2)',
    '-f', 'mpegts', '-flush_packets', '1', '-y', ts];
  const useDda = ffmpegHasDdagrab();
  const args = useDda
    ? ['-f', 'lavfi', '-i', 'ddagrab=framerate=' + fps, '-vf', 'crop=' + w + ':' + h + ':' + x + ':' + y + ',format=yuv420p']
      .concat(encodeArgs)
    : ['-f', 'gdigrab', '-framerate', String(fps),
      '-offset_x', String(x), '-offset_y', String(y), '-video_size', w + 'x' + h,
      '-i', 'desktop'].concat(encodeArgs);
  const child = spawn(ffmpegPath(), args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return { pid: child.pid, file: out, raw: ts, rect, fps, engine: useDda ? 'ddagrab' : 'gdigrab', title: ideWindowTitle() };
}

/** TS → MP4 收尾（-c copy，不重编码） */
function remuxToMp4(ts, out) {
  const r = spawnSync(ffmpegPath(), ['-i', ts, '-c', 'copy', '-movflags', '+faststart', '-y', out],
    { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  return { ok: r.status === 0, err: r.status === 0 ? null : String((r && r.stderr) || '').split('\n').filter((l) => l.trim()).slice(-3).join(' | ') };
}

// 使用真实采样时间。重复最后一帧让 concat 保留它的显示时长。
async function encodeFramesToMp4(framesDir, out, done) {
  const stamps = done.timestamps;
  const lines = ['ffconcat version 1.0'];
  for (let i = 0; i < stamps.length; i++) {
    const file = 'f-' + String(i + 1).padStart(6, '0') + '.jpg';
    lines.push('file ' + file, 'duration ' + Math.max(0.04, ((stamps[i+1] || done.end) - stamps[i]) / 1000));
    if (i === stamps.length - 1) lines.push('file ' + file);
  }
  const manifest = path.join(framesDir, 'frames.ffconcat');
  fs.writeFileSync(manifest, lines.join('\n') + '\n');
  const args = ['-loglevel','error','-f','concat','-i','frames.ffconcat',
    '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2,fps=15','-c:v','libx264','-pix_fmt','yuv420p',
    '-preset','veryfast','-movflags','+faststart','-y',out];
  return new Promise(resolve => require('child_process').execFile(ffmpegPath(), args,
    { cwd:framesDir, windowsHide:true, timeout:180000 }, (err, stdout, stderr) =>
      resolve({ok:!err, err:err && (stderr || err.message).slice(-300)})));
}

/** 停止抓窗录制（/F 结束；TS 流不需要写尾部，随后 remux 即可） */
function stopWindowRecord({ pid }) {
  try {
    spawnSync('taskkill', ['/F', '/PID', String(pid)], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    return true;
  } catch (e) { return false; }
}

/** 帧序列 → mp4（「只录模拟器」通道：按采样间隔定帧率，播放速度≈真实速度） */

/** 停止抓窗录制（/F 结束；TS 流不需要写尾部，随后 remux 即可） */
function listIdeProcesses() {
  const out = [];
  const decode = (buf) => {
    try { return new TextDecoder('gbk').decode(buf); } catch (e) { return Buffer.from(buf).toString('utf8'); }
  };
  try {
    if (IS_WIN) {
      const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq 微信开发者工具.exe', '/FO', 'CSV', '/NH'],
        { encoding: 'buffer', windowsHide: true, timeout: 20000 });
      for (const line of decode((r && r.stdout) || []).split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (m) out.push({ name: m[1], pid: Number(m[2]) });
      }
    } else {
      const r = spawnSync('ps', ['-Ao', 'pid=,comm='], { encoding: 'utf8', timeout: 20000 });
      for (const line of String((r && r.stdout) || '').split(/\r?\n/)) {
        const m = line.trim().match(/^(\d+)\s+(.+)$/);
        if (m && /wechatwebdevtools|微信开发者工具/i.test(m[2])) out.push({ name: m[2], pid: Number(m[1]) });
      }
    }
  } catch (e) { /* 拿不到进程列表时返回空 */ }
  return out;
}
function findProjectRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    for (const f of ['project.config.json', 'project.private.config.json']) {
      const p = path.join(dir, f);
      if (fs.existsSync(p)) {
        let appid = null;
        try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); appid = j.appid || null; } catch (e) { /* 坏 JSON 不阻断 */ }
        return { root: dir, appid };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** 起 CLI 子进程（detached 不阻塞）。stdout/stderr 落到 ~/.wx-devtool/cli.log ——
 *  实测踩过：stdio:'ignore' 会把「服务端口未开」这类失败吞掉，只剩一句超时无从排查。
 *  Windows 的 cli.bat 经 cmd /c 启动、参数带引号；macOS 直接 exec。找不到 CLI 返回 null。 */
function spawnCli(args, opts = {}) {
  const cli = findCli();
  if (!cli) return null;
  let fd = null;
  try {
    fs.mkdirSync(path.dirname(CLI_LOG), { recursive: true });
    fd = fs.openSync(CLI_LOG, 'a');
    fs.writeSync(fd, '\n[' + new Date().toISOString() + '] $ ' + ['cli'].concat(args).join(' ') + '\n');
  } catch (e) { fd = null; /* 建不出日志就退回丢弃输出 */ }
  const base = { detached: true, stdio: fd === null ? 'ignore' : ['ignore', fd, fd], windowsHide: true };
  const child = IS_WIN
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cli].concat(args), Object.assign(base, opts))
    : spawn(cli, args, Object.assign(base, opts));
  if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* 子进程已继承 fd */ } }
  child.logFile = fd === null ? null : CLI_LOG;
  child.unref();
  return child;
}

/** 读 CLI 日志尾部（失败时把真实报错带进错误信息，不用再去翻文件） */
function readLogTail(lines = 12) {
  try {
    const txt = fs.readFileSync(CLI_LOG, 'utf8').split('\n').filter((s) => s.trim());
    return txt.slice(-lines).join(' | ');
  } catch (e) { return '（无 CLI 日志）'; }
}


// 每个用户独立的本地 IPC，随机管道名仅保存在用户配置目录。
function serviceEndpoint() {
  const dir = path.join(path.dirname(CONFIG_FILE), 'ipc');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!IS_WIN) return path.join(dir, 'runtime.sock');
  const key = path.join(dir, 'runtime.id');
  try {
    fs.writeFileSync(key, require('crypto').randomBytes(24).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (e) { if (e.code !== 'EEXIST') throw e; }
  let id = fs.readFileSync(key, 'utf8');
  for (let i = 0; !id && i < 5; i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    id = fs.readFileSync(key, 'utf8');
  }
  if (!/^[a-f0-9]{48}$/.test(id)) throw new Error('IPC 配置无效');
  return '\\\\.\\pipe\\wx-devtool-' + id;
}

// 并发冷启动时仅锁持有者 spawn；子进程仍需成功 listen 才获得服务所有权。
function startupLock(endpoint) {
  const id = require('crypto').createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
  const lock = path.join(path.dirname(CONFIG_FILE), 'ipc', id + '.starting');
  try {
    fs.mkdirSync(lock);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > 5000) {
        fs.rmdirSync(lock);
        return startupLock(endpoint);
      }
    } catch { /* 其他客户端已接管 */ }
    return null;
  }
  return () => { try { fs.rmdirSync(lock); } catch { /* 已释放 */ } };
}

function clearDeadSocket(endpoint, err) {
  if (IS_WIN || err.code !== 'ECONNREFUSED') return;
  try { if (fs.lstatSync(endpoint).isSocket()) fs.unlinkSync(endpoint); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}

function spawnService() {
  const node = /^node(?:\.exe)?$/i.test(path.basename(process.execPath)) ? process.execPath : 'node';
  const child = spawn(node, [path.join(__dirname, 'service.js')], {
    detached: true, windowsHide: true, stdio: 'ignore', cwd: __dirname,
  });
  child.unref();
  return child;
}

const directories = new (require('async_hooks').AsyncLocalStorage)();
const withDirectory = (cwd, fn) => directories.run(cwd, fn);
const callerDirectory = () => directories.getStore() || process.cwd();


function startBridge(token) {
  const cmd = IS_WIN ? path.join(ideChannelInfo().installDir, 'wechatide.cmd') : 'wechatide';
  if (IS_WIN && /[%"\r\n&|<>^]/.test(token + cmd)) throw new Error('IDE MCP 参数格式错误');
  return spawn(IS_WIN ? '"' + cmd + '"' : cmd, ['mcp', '--token=' + token], {
    stdio: 'pipe', windowsHide: true, shell: IS_WIN,
  });
}

function stopBridge(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (!IS_WIN) return child.kill();
  spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    .on('error', () => child.kill());
}

// 配置保存根目录，项目标识沿用旧版，录制状态始终从固定位置读取。
const defaultRoot = path.join(path.dirname(CONFIG_FILE), 'artifacts');

function projectKey(project) {
  return require('crypto').createHash('sha256').update(path.resolve(project)).digest('hex').slice(0, 16);
}

function artifactInfo(project) {
  const configured = readConfig().artifactRoot;
  const root = configured && path.isAbsolute(configured) ? configured : defaultRoot;
  return { root, defaultRoot, projectDir: path.join(root, projectKey(project)), custom: root !== defaultRoot };
}

function artifactDir(project, kind) {
  return path.join(artifactInfo(project).projectDir, kind);
}

function recordingStateDir(project) {
  // 保持旧版状态文件位置，切换输出目录后仍能结束当前录制。
  return path.join(defaultRoot, projectKey(project), 'rec');
}

function configureArtifacts({ action = 'get', path: folder } = {}) {
  const cfg = readConfig();
  const pr = findProjectRoot(cfg.project || callerDirectory());
  const base = pr ? pr.root : callerDirectory();
  if (action === 'get') return artifactInfo(base);
  if (action === 'set') {
    if (typeof folder !== 'string' || !folder.trim() || !path.isAbsolute(folder)) throw Error('请选择绝对目录');
    const root = path.resolve(folder);
    if (pr) {
      const rel = path.relative(pr.root, root);
      if (!rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))) {
        throw Error('该目录会触发小程序重新编译，请选项目外的文件夹');
      }
    }
    fs.mkdirSync(root, { recursive: true });
    fs.accessSync(root, fs.constants.W_OK);
    writeConfig({ artifactRoot: root });
  } else if (action === 'reset') {
    writeConfig({ artifactRoot: undefined });
  } else throw Error('请选择 get、set 或 reset');
  return artifactInfo(base);
}


// 系统窗口采集。编译产物放用户缓存，按源文件内容更新。
function captureHelper() {
  if (!IS_WIN) throw Error('模拟器窗口捕获当前支持 Windows');
  const src = path.join(__dirname, 'win-capture.cs');
  const hash = require('crypto').createHash('sha256').update(fs.readFileSync(src)).digest('hex').slice(0,16);
  const binary = path.join(path.dirname(CONFIG_FILE),'runtime','capture-' + hash + '.exe');
  if (!fs.existsSync(binary)) {
    fs.mkdirSync(path.dirname(binary),{recursive:true});
    const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const meta = path.join(process.env.SystemRoot, 'System32', 'WinMetadata');
    const refs = ['System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Runtime.dll',
      'System.Runtime.WindowsRuntime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll',
      ...['Graphics', 'Foundation', 'Storage'].map(name => path.join(meta, 'Windows.' + name + '.winmd'))];
    const r = spawnSync(compiler, ['/nologo','/codepage:65001',...refs.map(ref => '/r:' + ref),'/out:' + binary,src],
      {encoding:'utf8',windowsHide:true,timeout:15000});
    if (r.status !== 0) throw Error('系统捕获模块编译失败 ' + (r.error || r.stdout));
  }
  return binary;
}

function captureCommand(args) {
  return new Promise((resolve,reject) => require('child_process').execFile(captureHelper(), args.map(String),
    {windowsHide:true,timeout:4500,encoding:'buffer',maxBuffer:32*1024*1024},
    (err,data) => err ? reject(err) : resolve(data)));
}

async function captureWindows() {
  const list = String(await captureCommand([])).trim();
  if (!list) return [];
  return list.split(/\r?\n/).map(line => {
    const [metrics,title] = line.split('|');
    const [hwnd,x,y,width,height,zoom,min,background,dpi,screenW,screenH,pid] = metrics.trim().split(/\s+/).map(Number);
    return { hwnd,x,y,width,height,maximized:!!zoom,minimized:!!min,background:!!background,dpi,screenW,screenH,pid,title:title || '' };
  }).filter(item => Number.isFinite(item.hwnd));
}

function selectCaptureWindow(windows) {
  const targets = windows.filter(item => item.title === 'WeChat Web Devtools');
  const candidates = targets.filter(item => item.maximized && !item.minimized && item.width > 900);
  if (candidates.length > 1) throw Error('有多个最大化的微信开发者工具窗口，无法唯一定位录制目标');
  if (!candidates.length && targets.some(item => item.minimized)) throw Error('微信开发者工具已最小化，请恢复并最大化后再录制');
  if (!candidates.length) throw Error('没有找到最大化的微信开发者工具窗口');
  return candidates[0];
}

function geometryPhoneRect(win, device) {
  if (!win || win.minimized) throw Error('微信开发者工具已最小化，无法后台录屏');
  if (!win.maximized) throw Error('请先最大化微信开发者工具，再开始录屏');
  const dpr = win.dpi / 96;
  const desktop = simCrop({ device, dpr, desktop: { w: win.screenW / dpr, h: win.screenH / dpr } });
  // WGC 使用去掉隐形边框的窗口坐标。右侧停靠布局实测需去除设备外框。
  const rect = {
    x: desktop.x + 3,
    y: desktop.y + 17,
    w: desktop.w - 4,
    h: desktop.h - 12,
  };
  if (![rect.x,rect.y,rect.w,rect.h].every(Number.isFinite) || rect.w <= 0 || rect.h <= 0 ||
      rect.x < 0 || rect.y < 0 || rect.x + rect.w > win.width || rect.y + rect.h > win.height)
    throw Error('按窗口和设备尺寸计算的模拟器区域越界：' + JSON.stringify({ win, rect, desktop }));
  return { win, rect, desktopRect: desktop, calibration: 'geometry' };
}

function startPhoneCapture({win,rect,file,stopFile,fps}) {
  const config={win,rect,file,stopFile,fps,helper:captureHelper(),ffmpeg:ffmpegPath()};
  const worker=spawn(process.execPath,[path.join(__dirname,'system-record.js'),JSON.stringify(config)],
    {detached:true,stdio:'ignore',windowsHide:true});
  worker.unref();
  return {pid:worker.pid,engine:'WGC',calibration:'geometry',maximized:win.maximized,background:win.background,simRect:rect,stopFile,fps};
}

module.exports = {
  startPhoneCapture, startMacSimRecord,
  geometryPhoneRect, selectCaptureWindow,
  captureHelper, captureWindows, captureCommand,
  artifactDir, artifactInfo, configureArtifacts, recordingStateDir,
  startBridge, stopBridge,
  serviceEndpoint, spawnService, startupLock, clearDeadSocket, withDirectory, callerDirectory,
  IS_WIN, CONFIG_FILE, CLI_LOG, readConfig, writeConfig, cliCandidates, findCli, findProjectRoot, spawnCli, readLogTail,
  userDataRoots, findUserDir, ideChannelInfo, readIdeLogTail, listIdeProcesses,
  ideWindowTitle, ideWindowRect, listIdeWindows, ideSimWindowRect, ffmpegPath, ideWindowShow, ideWindowRestore, startWindowRecord, startSimRecord, remuxToMp4, encodeFramesToMp4, stopWindowRecord,
  primaryScreenLogical, simCrop, topMostCapture, topMostRestore,
  cliHttpPort, ideHttpGet, ensureAutomation, openFull, cliResult, ffmpegHasDdagrab,
};
