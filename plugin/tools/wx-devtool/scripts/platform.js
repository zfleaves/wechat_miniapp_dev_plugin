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
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const CONFIG_FILE = path.join(os.homedir(), '.wx-devtool', 'config.json');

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

/** 项目根：从 start 向上找 project.config.json / project.private.config.json，返回 {root, appid} */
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

/** 起 CLI 子进程（detached 不阻塞）。Windows 的 cli.bat 经 cmd /c 启动、参数带引号；
 *  macOS 直接 exec。平台差异只在本文件。找不到 CLI 返回 null。 */
function spawnCli(args, opts = {}) {
  const cli = findCli();
  if (!cli) return null;
  const base = { detached: true, stdio: 'ignore', windowsHide: true };
  const child = IS_WIN
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cli].concat(args), Object.assign(base, opts))
    : spawn(cli, args, Object.assign(base, opts));
  child.unref();
  return child;
}

module.exports = { IS_WIN, CONFIG_FILE, readConfig, writeConfig, cliCandidates, findCli, findProjectRoot, spawnCli };