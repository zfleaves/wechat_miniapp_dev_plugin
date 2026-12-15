#!/usr/bin/env node
// server.js — wx-devtool MCP server（stdio JSON-RPC 2.0，逐行消息，无第三方依赖）
// 协议：initialize / notifications/initialized / ping / tools/list / tools/call
// 工具实现全部走 ops.js（与 cli.js 共用同一套执行引擎）
'use strict';
const readline = require('readline');
const ops = require('./ops');
const devtool = require('./devtool');

const VERSION = '0.1.0';

const TOOLS = [
  {
    name: 'wx_status',
    description: '检查微信开发者工具通道：CLI 是否找到、项目根/appid、自动化端口、是否已连通、页面栈。调试类任务开始前先调用这个确认通道。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.status(),
  },
  {
    name: 'wx_launch',
    description: '启动/复用微信开发者工具并开启自动化端口（cli auto --project ... --auto-port 9420），等就绪后建立连接。前提：开发者工具已安装、「设置 → 安全设置 → CLI/HTTP 调用」已开启。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '小程序项目根或任意子目录（默认从 cwd 上溯找 project.config.json）' },
        port: { type: 'number', description: '自动化端口，默认 9420' },
      },
    },
    run: ({ project, port }) => devtool.launch({ project, port: Number(port) || undefined }),
  },
  {
    name: 'wx_open',
    description: '只在开发者工具里打开项目（cli open，不开自动化端口，不建立连接）。',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: '项目根或子目录' } } },
    run: ({ project }) => devtool.openProject({ project }),
  },
  {
    name: 'wx_pages',
    description: '读页面栈（当前页标 current），返回 route 与 query。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.pages(),
  },
  {
    name: 'wx_page_data',
    description: '读当前页 data，可按点路径取子字段（如 "list.0.title"）。',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: '点路径（可选）' } } },
    run: ({ path }) => ops.pageData({ path }),
  },
  {
    name: 'wx_axml',
    description: '按 WXML 选择器查询当前页元素（同小程序 querySelector 语法），返回命中节点的 wxml 片段、位置 offset、尺寸 size、文本。',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'WXML 选择器，如 ".btn-primary" 或 "#id"' } }, required: ['selector'] },
    run: ({ selector }) => ops.axml({ selector }),
  },
  {
    name: 'wx_tap',
    description: '点击当前页元素（派发真实 tap 事件链，会触发页面业务 handler）。',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'WXML 选择器' } }, required: ['selector'] },
    run: ({ selector }) => ops.tap({ selector }),
  },
  {
    name: 'wx_input',
    description: '给输入框赋值（派发 input 事件）。',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, value: { type: 'string' } }, required: ['selector', 'value'] },
    run: ({ selector, value }) => ops.input({ selector, value }),
  },
  {
    name: 'wx_scroll',
    description: '页面滚动到指定 y（px）。',
    inputSchema: { type: 'object', properties: { y: { type: 'number', description: '目标 scrollTop' } }, required: ['y'] },
    run: ({ y }) => ops.scroll({ y }),
  },
  {
    name: 'wx_setdata',
    description: '对当前页 setData（合并更新），用于状态注入。',
    inputSchema: { type: 'object', properties: { data: { type: 'object', description: '要合并的数据对象' } }, required: ['data'] },
    run: ({ data }) => ops.setData({ data }),
  },
  {
    name: 'wx_eval',
    description: '在 AppService（逻辑层）执行表达式并返回结果。常用：getApp().globalData、getCurrentPages()、wx.getSystemInfoSync()。表达式抛错时返回 undefined，用 safe=true 取错误信息。',
    inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'JS 表达式' }, safe: { type: 'boolean', description: '安全模式：抛错返回 {__error__}' } }, required: ['code'] },
    run: ({ code, safe }) => ops.evaluate({ code, safe }),
  },
  {
    name: 'wx_call',
    description: '调用 wx.* 方法并返回结果（同步方法如 getStorageSync；异步回调方法不适用，用 wx_eval）。',
    inputSchema: { type: 'object', properties: { method: { type: 'string', description: '如 getStorageSync' }, args: { type: 'array', description: '参数数组（可选）' } }, required: ['method'] },
    run: ({ method, args }) => ops.callWx({ method, args }),
  },
  {
    name: 'wx_mock',
    description: 'mock 指定 wx.* 方法的返回值（幂等，如 mock wx.request / getStorageSync），配合 wx_unmock 恢复。',
    inputSchema: { type: 'object', properties: { method: { type: 'string' }, result: { description: '返回值（任意 JSON）' } }, required: ['method', 'result'] },
    run: ({ method, result }) => ops.mock({ method, result }),
  },
  {
    name: 'wx_unmock',
    description: '恢复被 mock 的 wx.* 方法。',
    inputSchema: { type: 'object', properties: { method: { type: 'string' } }, required: ['method'] },
    run: ({ method }) => ops.unmock({ method }),
  },
  {
    name: 'wx_screenshot',
    description: '对模拟器截图，保存 PNG（默认 <项目根>/.wx-devtool/shots/），返回文件路径。',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: '保存路径（可选）' } } },
    run: ({ path }) => ops.screenshot({ path }),
  },
  {
    name: 'wx_storage',
    description: 'Storage 操作：list（信息概览）/ get <key> / set <key> <value> / remove <key> / clear（⚠ 清空全部）。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'get', 'set', 'remove', 'clear'] },
        key: { type: 'string' }, value: { description: 'set 时的值（任意 JSON）' },
      },
      required: ['action'],
    },
    run: (a) => ops.storage(a),
  },
  {
    name: 'wx_console',
    description: '读取逻辑层 console 输出（首次调用自动注入捕获包装；返回最近 N 条）。',
    inputSchema: { type: 'object', properties: { lines: { type: 'number', description: '条数，默认 50' } } },
    run: ({ lines }) => ops.consoleRead({ lines }),
  },
  {
    name: 'wx_network',
    description: '读取逻辑层网络请求记录（包装 wx.request，首次调用自动注入；含 url/method/status/响应体前 2KB）。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.networkRead(),
  },
  {
    name: 'wx_nav',
    description: '页面跳转：navigateTo / redirectTo / reLaunch / switchTab / back。back 时可传 delta。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '目标页面路径（back 时可省略）' },
        mode: { type: 'string', enum: ['navigateTo', 'redirectTo', 'reLaunch', 'switchTab', 'back'], description: '默认 navigateTo' },
        delta: { type: 'number', description: 'back 的返回层数' },
      },
    },
    run: ({ url, mode, delta }) => ops.nav({ url, mode, delta }),
  },
];

const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const ok = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });
const text = (s) => ({ content: [{ type: 'text', text: String(s) }] });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return ok(id, {
      protocolVersion: (params && params.protocolVersion) || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'wx-devtool', version: VERSION },
    });
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') return ok(id, {});
  if (method === 'tools/list') {
    return ok(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  }
  if (method === 'tools/call') {
    const t = TOOLS.find((x) => x.name === (params && params.name));
    if (!t) return ok(id, Object.assign(text('unknown tool: ' + (params && params.name)), { isError: true }));
    try {
      const r = await t.run((params && params.arguments) || {});
      return ok(id, text(typeof r === 'string' ? r : JSON.stringify(r)));
    } catch (e) {
      return ok(id, Object.assign(text('error: ' + String((e && e.message) || e)), { isError: true }));
    }
  }
  if (id !== undefined) fail(id, -32601, 'method not found: ' + method);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let m = null;
  try { m = JSON.parse(s); } catch (e) { return; }
  handle(m).catch((e) => {
    if (m && m.id !== undefined) fail(m.id, -32603, String((e && e.message) || e));
  });
});
process.stderr.write('[wx-devtool] MCP server ready (stdio), tools=' + TOOLS.length + '\n');