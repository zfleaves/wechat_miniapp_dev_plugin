// automator.js — miniprogram-automator 依赖加载（唯一第三方依赖）
//
// 插件安装不走 npm install，所以这里做「首次按需安装」：
// 缺 node_modules/miniprogram-automator 时在 tools/wx-devtool 下跑一次 npm install，之后复用。
// 公司内网/离线环境装不上时给出清晰错误，不影响 MCP server 启动与 tools/list。
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const TOOLS_DIR = path.join(__dirname, '..');
const MOD_DIR = path.join(TOOLS_DIR, 'node_modules', 'miniprogram-automator');

const installed = () => fs.existsSync(path.join(MOD_DIR, 'package.json'));

let tried = false;
function ensure() {
  if (installed()) return { ok: true, fresh: false };
  if (tried) return { ok: false, error: 'miniprogram-automator 安装失败（已尝试过，不再重试）：修复后删除 node_modules 重试，或手动在 ' + TOOLS_DIR + ' 执行 npm install' };
  tried = true;
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: TOOLS_DIR, shell: true, encoding: 'utf8', timeout: 180000, windowsHide: true,
  });
  if (!installed()) {
    return { ok: false, error: '安装 miniprogram-automator 失败：' + String((r && (r.stderr || r.stdout || r.error)) || '').slice(0, 600) + '\n可手动执行：cd ' + TOOLS_DIR + ' && npm install' };
  }
  return { ok: true, fresh: true };
}

function load() {
  const e = ensure();
  if (!e.ok) throw new Error(e.error);
  return require(MOD_DIR);
}

/** 借 automator 自带的 jimp 做图像处理（不新增第三方依赖）；装不上时给出清晰报错 */
function loadJimp() {
  const e = ensure();
  if (!e.ok) throw new Error(e.error);
  try {
    return require(path.join(TOOLS_DIR, 'node_modules', 'jimp'));
  } catch (err) {
    throw new Error('jimp 不可用（随 miniprogram-automator 一起安装）：' + String((err && err.message) || err));
  }
}

module.exports = { TOOLS_DIR, installed, ensure, load, loadJimp };