// ops.js — 运行时操作集合（MCP 工具与 CLI 共用，全部返回可 JSON 序列化的普通对象）
'use strict';
const fs = require('fs');
const path = require('path');
const platform = require('./platform');
const devtool = require('./devtool');

const tryCall = async (fn, fb) => {
  try { return await fn(); } catch (e) { return fb; }
};

const currentPage = async (mp) => {
  const p = await mp.currentPage();
  if (!p) throw new Error('当前没有打开的页面（开发者工具里项目是否已加载？）');
  return p;
};

/** 环境状态：CLI 探测 / 项目根 / 端口 / 是否已连通 */
async function status() {
  const cfg = platform.readConfig();
  const cli = platform.findCli();
  const pr = platform.findProjectRoot(cfg.project || process.cwd());
  const port = Number(cfg.port) || devtool.DEFAULT_PORT;
  let connected = false;
  let pages = null;
  try {
    const { miniProgram: mp } = await devtool.getConnection();
    connected = true;
    pages = (await mp.pageStack()).map((p) => p.path);
  } catch (e) { /* 未连接不算错误，由 connected:false 表达 */ }
  return { cli: cli || null, cliCandidates: platform.cliCandidates(), project: pr, port, connected, pages, configFile: platform.CONFIG_FILE };
}

/** 页面栈（当前页标 current） */
async function pages() {
  const { miniProgram: mp } = await devtool.getConnection();
  const cur = await tryCall(() => mp.currentPage(), null);
  const list = await mp.pageStack();
  return list.map((p) => ({ path: p.path, query: p.query || null, current: !!(cur && p.path === cur.path) }));
}

/** 当前页 data（可传点路径取子字段） */
async function pageData({ path: p } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  return { route: page.path, data: p ? await page.data(p) : await page.data() };
}

/** 元素查询：WXML 选择器（同小程序 querySelector 语法）→ 命中节点的 wxml / 位置 / 尺寸 / 文本 */
async function axml({ selector } = {}) {
  if (!selector) throw new Error('需要 selector（WXML 选择器，如 ".btn-primary" 或 "#id"）');
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const els = await page.$$(selector);
  const nodes = [];
  for (const el of els.slice(0, 30)) {
    nodes.push({
      wxml: await tryCall(() => el.wxml(), null),
      offset: await tryCall(() => el.offset(), null),
      size: await tryCall(() => el.size(), null),
      text: await tryCall(() => el.text(), null),
    });
  }
  return { route: page.path, selector, matched: els.length, nodes };
}

/** 点击元素（触发真实 tap 事件链） */
async function tap({ selector } = {}) {
  if (!selector) throw new Error('需要 selector');
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const el = await page.$(selector);
  if (!el) throw new Error('元素不存在: ' + selector);
  await el.tap();
  return { route: page.path, tapped: selector };
}

/** 输入框赋值（input 事件） */
async function input({ selector, value } = {}) {
  if (!selector) throw new Error('需要 selector');
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const el = await page.$(selector);
  if (!el) throw new Error('元素不存在: ' + selector);
  await el.input(String(value === undefined ? '' : value));
  return { route: page.path, input: selector, value: String(value) };
}

/** 页面滚动（px） */
async function scroll({ y } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.pageScrollTo(Number(y) || 0);
  return { scrollTop: Number(y) || 0 };
}

/** 当前页 setData（合并更新） */
async function setData({ data } = {}) {
  if (!data || typeof data !== 'object') throw new Error('需要 data 对象，如 {"key": 1}');
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  await page.setData(data);
  return { route: page.path, appliedKeys: Object.keys(data) };
}

/** 在 AppService（逻辑层）执行表达式；safe=true 时抛错返回 {__error__} */
async function evaluate({ code, safe } = {}) {
  if (!code) throw new Error('需要 code（表达式，如 getApp().globalData）');
  const { miniProgram: mp } = await devtool.getConnection();
  const fn = safe
    ? new Function('try{return (' + code + ')}catch(e){return {__error__: String((e && e.message) || e)}}')
    : new Function('return (' + code + ')');
  return { result: await mp.evaluate(fn) };
}

/** 调 wx.* 方法（同步方法取返回值，如 getStorageSync） */
async function callWx({ method, args } = {}) {
  if (!method) throw new Error('需要 method（如 getStorageSync）');
  const { miniProgram: mp } = await devtool.getConnection();
  const list = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  return { method, args: list, result: await mp.callWxMethod(method, ...list) };
}

/** mock wx.* 方法的返回值（幂等） */
async function mock({ method, result } = {}) {
  if (!method) throw new Error('需要 method');
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.mockWxMethod(method, result);
  return { method, mocked: true, result: result === undefined ? null : result };
}

/** 恢复被 mock 的 wx.* 方法 */
async function unmock({ method } = {}) {
  if (!method) throw new Error('需要 method');
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.restoreWxMethod(method);
  return { method, restored: true };
}

/** 截图（默认落 <项目根>/.wx-devtool/shots/） */
async function screenshot({ path: out } = {}) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(cfg.project || process.cwd());
  const base = pr ? pr.root : process.cwd();
  const dir = path.join(base, '.wx-devtool', 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const file = out || path.join(dir, 'sim-' + Date.now() + '.png');
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.screenshot({ path: file });
  return { file: path.resolve(file), exists: fs.existsSync(file) };
}

/** Storage：list / get / set / remove / clear（走 wx.*StorageSync） */
async function storage({ action = 'list', key, value } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  if (action === 'list') {
    const info = await mp.callWxMethod('getStorageInfoSync');
    return { action, info };
  }
  if (action === 'get') return { action, key, value: await mp.callWxMethod('getStorageSync', key) };
  if (action === 'set') { await mp.callWxMethod('setStorageSync', key, value); return { action, key, value }; }
  if (action === 'remove') { await mp.callWxMethod('removeStorageSync', key); return { action, key }; }
  if (action === 'clear') { await mp.callWxMethod('clearStorageSync'); return { action }; }
  throw new Error('action 只支持 list/get/set/remove/clear');
}

/** console 捕获读取（首次调用自动注入包装） */
async function consoleRead({ lines = 50 } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  const cap = await devtool.ensureCapture(mp);
  const entries = await devtool.readConsole(mp, { lines });
  return { capture: cap, entries };
}

/** 网络捕获读取（wx.request 包装，首次调用自动注入） */
async function networkRead() {
  const { miniProgram: mp } = await devtool.getConnection();
  const cap = await devtool.ensureCapture(mp);
  const entries = await devtool.readNetwork(mp);
  return { capture: cap, entries };
}

/** 页面跳转：navigateTo / redirectTo / reLaunch / switchTab / back */
async function nav({ url, mode = 'navigateTo', delta = 1 } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  let page = null;
  if (mode === 'back') {
    page = await mp.navigateBack({ delta: Number(delta) || 1 });
  } else {
    if (!url) throw new Error('navigateTo/redirectTo/reLaunch/switchTab 需要 url');
    if (mode === 'redirectTo') page = await mp.redirectTo(url);
    else if (mode === 'reLaunch') page = await mp.reLaunch(url);
    else if (mode === 'switchTab') page = await mp.switchTab(url);
    else page = await mp.navigateTo(url);
  }
  return { mode, url: url || null, route: page ? page.path : null };
}

module.exports = {
  status, pages, pageData, axml, tap, input, scroll, setData, evaluate, callWx,
  mock, unmock, screenshot, storage, consoleRead, networkRead, nav,
};