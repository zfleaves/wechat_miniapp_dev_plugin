#!/usr/bin/env node
// server.js — wx-devtool MCP server（stdio JSON-RPC 2.0，逐行消息，无第三方依赖）
// 协议：initialize / notifications/initialized / ping / tools/list / tools/call
// 工具实现全部走 ops.js（与 cli.js 共用同一套执行引擎）
'use strict';
const readline = require('readline');
const ops = require('./client');
const testkit = require('./testkit');

const VERSION = '0.1.0';

const TOOLS = [
  {
    name: 'wx_status',
    description: '检查共享保存目录 artifacts 和微信开发者工具通道：CLI 是否找到、项目根/appid、自动化端口、是否已连通、页面栈。调试类任务开始前先调用这个确认通道。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.status(),
  },
  {
    name: 'wx_artifact_settings',
    description: '查看或修改面板、CLI 与 AI 共用的截图、录屏、快照和测试报告目录。不会移动已有文件。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'reset'] },
        path: { type: 'string', description: 'set 时提供项目外的绝对文件夹路径' },
      },
      required: ['action'],
    },
    run: a => ops.artifactSettings(a),
  },
  {
    name: 'wx_launch',
    description: '请求 fullMode 编辑器窗口，通过 IDE agent-start 复用项目窗口并开启自动化端口，随后连接。普通读取工具不会启动或切换 IDE 窗口。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '小程序项目根或任意子目录（默认从 cwd 上溯找 project.config.json）' },
        port: { type: 'number', description: '自动化端口，默认 9420' },
      },
    },
    run: ({ project, port }) => ops.launch({ project, port: Number(port) || undefined }),
  },
  {
    name: 'wx_open',
    description: '只在开发者工具里打开项目（cli open，不开自动化端口，不建立连接）。',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: '项目根或子目录' } } },
    run: ({ project }) => ops.openProject({ project }),
  },
  {
    name: 'wx_pages',
    description: '读页面栈（当前页标 current），返回 route 与 query。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.pages(),
  },
  {
    name: 'wx_page_data',
    description: '读取当前页面及组件的业务 data、props 和状态。view=raw 或指定 path 时读原始 Page.data。',
    inputSchema: { type: 'object', properties: { view: { type:'string', enum:['state','raw','full'] }, path: { type: 'string', description: '原始 data 点路径（可选）' } } },
    run: a => ops.pageData(a),
  },
  {
    name: 'wx_axml',
    description: '按 WXML 选择器查询当前页元素（同小程序 querySelector 语法），返回命中节点的 wxml 片段、位置 offset、尺寸 size、文本。',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'WXML 选择器，如 ".btn-primary" 或 "#id"' } }, required: ['selector'] },
    run: ({ selector }) => ops.axml({ selector }),
  },
  {
    name: 'wx_tap',
    description: '点击当前页元素（派发真实 tap 事件链，会触发页面业务 handler），并回报点中的目标（类名/文本/矩形/中心点）。'
      + '两种定位：selector，或 x/y（视口 CSS 像素坐标，用于同一选择器的第 N 个匹配项）。',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'WXML 选择器（与 x/y 二选一）' },
        x: { type: 'number', description: '视口 CSS 像素 x（坐标模式）' },
        y: { type: 'number', description: '视口 CSS 像素 y（坐标模式）' },
        longpress: { type: 'boolean', description: '长按而非点击' },
        wait: { type: 'number', description: '操作前固定等待秒数（0-10）' },
        waitForSelector: { type: 'string', description: '操作前等待该选择器出现（推荐）' },
      },
    },
    run: ({ selector, x, y, longpress, wait, waitForSelector }) => ops.tap({ selector, x, y, longpress, wait, waitForSelector }),
  },
  {
    name: 'wx_elements',
    description: '枚举页面上可点击的元素（对齐支付宝版 domSnapshot）：返回文本/矩形/中心点，center 可直接喂给 wx_tap 的 x/y。'
      + '官方通道没有"一次拿全 DOM+rect"的接口，因此 limit 默认 8（每个元素 3 次调用，官方限流 60 次/分钟）。',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS 选择器（可逗号分隔多个），默认 button/[class*=btn]/[class*=item]/[class*=tab]' },
        bindings: { type: 'boolean', description: '仅列出当前页点击目标和绑定依据' },
        limit: { type: 'number', description: '最多枚举多少个（默认 8）' },
      },
    },
    run: a => ops.elements(a),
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
    description: '对模拟器截图，未指定路径时沿用面板设置，保存 PNG（默认 面板设置的项目保存目录/shots/），返回文件路径。',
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
    description: '优先读取模拟器历史请求和响应，历史不可用时回退逻辑层实时监听。',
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
  {
    name: 'wx_reload',
    description: '重载当前页：不带 url 时对当前 route 走 redirectTo（保页面栈）；带 url 时跳到该路由（须以 / 开头，缺了会自动补）。',
    inputSchema: { type: 'object', properties: { url: { type: 'string', description: '目标路由（可选）' } } },
    run: ({ url }) => ops.reload({ url }),
  },
  {
    name: 'wx_device',
    description: '设备/系统信息（对齐 systemInfo）：品牌、型号、平台、系统版本、SDK 版本、窗口尺寸、像素比等。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.device(),
  },
  {
    name: 'wx_app',
    description: '应用实例数据：默认取 getApp().globalData，可传点路径取子字段（如 "userInfo.uid"）。',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: '点路径（可选）' } } },
    run: ({ path }) => ops.app({ path }),
  },
  {
    name: 'wx_page_inspect',
    description: '读取当前页面结构、页面 data、页面实例挂载字段和方法。结构来源是渲染层 WXML，实例来源是当前 Page，不依赖 Taro。',
    inputSchema: { type: 'object', properties: {
      part: { type: 'string', enum: ['all', 'structure', 'methods', 'instance', 'data'] },
      path: { type: 'string', description: 'instance 相对 Page，data 相对 Page.data' },
      structure: { type: 'boolean', description: 'all 模式是否包含 WXML' },
      selector: { type: 'string', description: '限定 WXML 子树' },
    } },
    run: a => ops.pageInspect(a),
  },
  {
    name: 'wx_global_data',
    description: '读取全局 App 实例、globalData、App 挂载字段和方法。globalData 不存在时明确返回 undefined 类型。',
    inputSchema: { type: 'object', properties: { only: { type: 'boolean', description: '仅读 globalData' }, path: { type: 'string', description: '可选路径，如 userInfo.uid' } } },
    run: a => ops.globalData(a),
  },
  {
    name: 'wx_store',
    description: '读取框架无关的状态 store。默认扫描 App/Page 上包含 store、redux、mobx、pinia、zustand、vuex、model 的字段，也可传运行时表达式。',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, expression: { type: 'string', description: '可选表达式，如 getApp().$app.store 或 getApp().store' } } },
    run: a => ops.store(a),
  },
  {
    name: 'wx_component',
    description: '读自定义组件：按选择器定位，取组件 data（可传点路径）或某个 property（prop 参数）。',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '组件选择器' },
        path: { type: 'string', description: 'data 点路径（可选）' },
        prop: { type: 'string', description: '要读的属性名（可选；给了就读 property）' },
      },
      required: ['selector'],
    },
    run: ({ selector, path, prop }) => ops.component({ selector, path, prop }),
  },
  {
    name: 'wx_component_call',
    description: '调自定义组件的方法（selector 定位 + method + args 数组），返回方法返回值。',
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string' }, method: { type: 'string' }, args: { type: 'array' } },
      required: ['selector', 'method'],
    },
    run: ({ selector, method, args }) => ops.componentCall({ selector, method, args }),
  },
  {
    name: 'wx_storage_snapshot',
    description: 'Storage 快照/恢复：dump 把全部 key 落成 JSON（默认 面板设置的项目保存目录/storage/）；restore 写回（prune=true 时清掉快照里没有的 key）。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['dump', 'restore'] },
        file: { type: 'string', description: 'restore 时的快照路径；dump 时可指定输出路径' },
        prune: { type: 'boolean', description: 'restore 时是否清掉快照外的 key（默认否）' },
      },
      required: ['action'],
    },
    run: (a) => ops.storageSnapshot(a),
  },
  {
    name: 'wx_shot_diff',
    description: '截图比对：两张同尺寸 PNG 逐像素比对，返回差异比例、差异边界框，可用 out 落到差异图（差异点标红）。',
    inputSchema: {
      type: 'object',
      properties: {
        before: { type: 'string', description: '基准图路径' },
        after: { type: 'string', description: '对比图路径' },
        out: { type: 'string', description: '差异图输出路径（可选）' },
        threshold: { type: 'number', description: '单通道差值阈值（0-1，默认 0.1）' },
      },
      required: ['before', 'after'],
    },
    run: (a) => ops.shotDiff(a),
  },
  {
    name: 'wx_mock_request',
    description: '请求级 mock（对齐支付宝面板的 Mock tab）：按 URL 子串 + 方法匹配拦截 wx.request 返回 canned 响应（可设延迟）。action=set 下发规则 / list 读当前规则 / clear 清空。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['set', 'list', 'clear'] },
        rules: { type: 'array', description: '规则数组：[{match, method, data, statusCode, delay, enabled}]' },
      },
      required: ['action'],
    },
    run: (a) => ops.mockRequest(a),
  },
  {
    name: 'wx_perf',
    description: '性能数据：wx.getPerformance 的 entries（可按 type 过滤，如 navigation/render/script；基础库不支持时如实返回 available:false），附带 systemInfo。',
    inputSchema: { type: 'object', properties: { type: { type: 'string', description: 'entry 类型过滤（可选）' } } },
    run: ({ type }) => ops.perf({ type }),
  },
  {
    name: 'wx_processes',
    description: 'IDE 进程列表（pid + 名称）：排查卡死、多开、残留进程时用。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.processes(),
  },
  {
    name: 'wx_services',
    description: 'IDE 通道信息：CLI 端口文件（.cli）、服务端口状态（.ide-status，On=已开）、用户目录、安装目录、自动化端口。',
    inputSchema: { type: 'object', properties: {} },
    run: () => ops.services(),
  },
  {
    name: 'wx_remotelog',
    description: '读 IDE 原生日志尾部（WeappLog 最新一份）+ 逻辑层 console 捕获；未连上自动化端口时仍能读 IDE 日志。',
    inputSchema: { type: 'object', properties: { lines: { type: 'number', description: '日志行数，默认 40' } } },
    run: ({ lines }) => ops.remotelog({ lines }),
  },
  {
    name: 'wx_plugin_call',
    description: '调小程序插件的方法（pluginId + method + args）：走 automator 的 callPluginWxMethod，需项目已声明该插件。',
    inputSchema: {
      type: 'object',
      properties: { pluginId: { type: 'string' }, method: { type: 'string' }, args: { type: 'array' } },
      required: ['pluginId', 'method'],
    },
    run: ({ pluginId, method, args }) => ops.pluginCall({ pluginId, method, args }),
  },
  {
    name: 'wx_test',
    description: '执行多步小程序自动化流程并产出 HTML 报告。步骤支持点击、页面等待/断言、导航、日志/网络采集、截图与录屏。每步返回耗时和通过状态。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '测试名称' },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } }, additionalProperties: true },
        },
      },
      required: ['steps'],
    },
    run: ({ name, steps }) => testkit.run({ name: name || 'Codex automation', steps }),
  },
  {
    name: 'wx_record',
    description: '默认只录模拟器手机画面，scope=window 时录制完整工具窗口：start 用 ffmpeg 抓窗、stop 收尾落 mp4、status 查状态；文件在 面板设置的项目保存目录/rec/。',
    inputSchema: {
      type: 'object',
      properties: { scope: { type:'string',enum:['sim','window'],default:'sim' }, action: { type: 'string', enum: ['start', 'stop', 'status'] }, out: { type: 'string' }, fps: { type: 'number' } },
      required: ['action'],
    },
    run: (a) => ops.record(a),
  },
  {
    name: 'wx_rdebug',
    description: '真机调试（对齐支付宝版 rdebug_*）：start 走官方 automation_viewport_action(remote) 进入真机调试、stop 用 close 退出；扫码/授权在 IDE 界面完成（需实机验证）。',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'stop', 'status'] } }, required: ['action'] },
    run: (a) => ops.rdebug(a),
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
