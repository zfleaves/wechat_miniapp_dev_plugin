#!/usr/bin/env node
// cli.js — wx-devtool 手工命令行（与 MCP 工具共用同一套 ops 引擎，输出 JSON）
// 用法：node cli.js <命令> [参数] [--flags]；node cli.js help 查看全部命令
'use strict';
const fs = require('fs');
const platform = require('./platform');
const ops = require('./client');

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const rest = argv.slice(1);
const flag = (name) => {
  const i = rest.indexOf('--' + name);
  return i >= 0 ? rest[i + 1] : null;
};
const numFlag = (name) => { const v = flag(name); return v === null || v === undefined || v === '' ? undefined : Number(v); };
const pos = rest.filter((x, i) => !String(x).startsWith('--') && !(i > 0 && String(rest[i - 1]).startsWith('--')));
const parseVal = (s) => { try { return JSON.parse(s); } catch (e) { return s; } };
const out = (r) => console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 2));

const HELP = `wx-devtool CLI（微信开发者工具运行时调试）
用法：node cli.js <命令> [参数]

  inspect [methods|instance|structure|data|all] [--path 字段] [--selector 选择器] [--no-structure]
  global [--path 字段] [--only] / store [--path 字段] [--expression 表达式]
  init [--cli <cli路径>] [--project <项目根>] [--port 9420]   探测/登记本机配置（~/.wx-devtool/config.json）
  artifacts get|set|reset [文件夹]                          设置面板、CLI 和 AI 共用保存目录
  status                                                    环境与连接状态
  launch [--project <根>] [--port 9420]                     启动开发者工具 + 自动化端口并连接
  open [--project <根>]                                     只在开发者工具打开项目

  pages                                                     页面栈
  data [--path <点路径>]                                    当前页 data
  axml <selector>                                           查询元素（wxml/offset/size/text）
  tap <selector>                                            点击元素
  input <selector> <value>                                  输入框赋值
  scroll <y>                                                页面滚动
  setdata '<json>'                                          当前页 setData
  eval <表达式> / seval <表达式>                             逻辑层求值（seval 抛错返回 {__error__}）
  call <method> ['<jsonArgs>']                              调用 wx.* 方法
  mock <method> '<jsonResult>' / unmock <method>            mock / 恢复 wx.* 方法
  shot [文件路径]                                            截图（默认 共享保存目录下的 shots/）
  storage list|get <k>|set <k> <v>|remove <k>|clear         Storage 操作
  console [条数] / network                                   console / 网络捕获
  nav <url> [navigateTo|redirectTo|reLaunch|switchTab|back]  页面跳转
  reload [--url <路由>]                                      重载当前页（保页面栈）
  device                                                     设备/系统信息
  app [点路径]                                                getApp().globalData（可取子字段）
  component <selector> [--path <点路径>] [--prop <属性>]      读组件 data / property
  ccall <selector> <method> ['<jsonArgs>']                   调组件方法
  snapshot dump|restore [file] [--prune]                     Storage 快照 / 恢复
  shotdiff <before> <after> [--out <差异图>] [--threshold 0.1]  截图比对
  mockreq set '<jsonRules>' | list | clear                    请求级 mock（按 URL 匹配拦截 wx.request）
  perf [type]                                                性能 entries（wx.getPerformance）
  processes                                                   IDE 进程列表
  services                                                    IDE 通道信息（端口/目录/服务端口状态）
  remotelog [行数]                                             IDE 原生日志尾部 + console
  plugin <pluginId> <method> ['<jsonArgs>']                   调小程序插件方法
  record start|stop|status [--scope window|sim] [--out <mp4>]  录制：window=整个工具窗口(sim=只录手机模拟器)
  rdebug start|stop|status                                    真机调试（走官方 remote，需实机）
  elements [selector] [--limit N]                             枚举可点击元素（文本/矩形/中心点）
  test run <spec.json>                                        跑自动化测试步骤脚本，产出 HTML 报告
  test demo                                                   跑内置示例（点底部 tab 并断言画面变化）
`;

(async () => {
  switch (cmd) {
    case 'init': {
      const patch = {};
      if (flag('cli')) patch.cliPath = flag('cli');
      if (flag('project')) patch.project = flag('project');
      if (flag('port')) patch.port = Number(flag('port'));
      const cfg = platform.writeConfig(patch);
      out({
        configFile: platform.CONFIG_FILE,
        config: cfg,
        detectedCli: platform.findCli(),
        cliCandidates: platform.cliCandidates(),
        project: platform.findProjectRoot(cfg.project || process.cwd()),
      });
      break;
    }
    case 'artifacts': out(await ops.artifactSettings({action: pos[0] || 'get', path: pos[1] && require('path').resolve(pos[1])})); break;
    case 'status': out(await ops.status()); break;
    case 'launch': out(await ops.launch({ project: flag('project') || pos[0], port: Number(flag('port')) || undefined })); break;
    case 'open': out(await ops.openProject({ project: flag('project') || pos[0] })); break;
    case 'pages': out(await ops.pages()); break;
    case 'inspect': out(await ops.pageInspect({ part: pos[0], path: flag('path'), selector: flag('selector'), structure: !argv.includes('--no-structure') })); break;
    case 'global': out(await ops.globalData({ path: flag('path'), only: argv.includes('--only') })); break;
    case 'store': out(await ops.store({ path: flag('path'), expression: flag('expression') })); break;
    case 'data': out(await ops.pageData({ view: argv.includes('--raw') ? 'raw' : 'state', path: flag('path') || pos[0] })); break;
    case 'axml': out(await ops.axml({ selector: pos[0], outer: argv.includes('--outer') })); break;
    case 'bytext': out(await ops.elementByText({ selector: pos[0], text: pos[1] })); break;
    case 'byindex': out(await ops.elementByIndex({ selector: pos[0], child: flag('child') || '', tag: flag('tag') || '', index: Number(flag('index') || pos[1] || 1) })); break;
    case 'tap': out(await ops.tap({ selector: pos[0], x: numFlag('x'), y: numFlag('y'), wait: flag('wait'), waitForSelector: flag('wait-forsel'), longpress: argv.includes('--longpress'), text: flag('text'), index: numFlag('index'), child: flag('child'), tag: flag('tag') })); break;
    case 'elements': out(await ops.elements({ bindings: argv.includes('--bindings'), selector: pos[0] || undefined, limit: Number(flag('limit')) || undefined })); break;
    case 'crop': out({ desktopLogical: platform.primaryScreenLogical(), simCrop: platform.simCrop({ dpr: Number(flag('dpr')) || undefined }) }); break;
    case 'test': {
      const kit = require('./testkit');
      if (pos[0] === 'demo') { out(await kit.run(kit.demoSpec())); break; }
      if (pos[0] === 'run') {
        const f = pos[1];
        if (!f) throw new Error('需要 spec 文件：node cli.js test run <spec.json>');
        out(await kit.run(JSON.parse(fs.readFileSync(f, 'utf8'))));
        break;
      }
      throw new Error('用法：test run <spec.json> | test demo');
    }
    case 'input': out(await ops.input({ selector: pos[0], value: pos[1] })); break;
    case 'scroll': out(await ops.scroll({ y: Number(pos[0]) || 0 })); break;
    case 'setdata': out(await ops.setData({ data: JSON.parse(pos[0] || '{}') })); break;
    case 'eval': out(await ops.evaluate({ code: pos.join(' ') })); break;
    case 'seval': out(await ops.evaluate({ code: pos.join(' '), safe: true })); break;
    case 'call': out(await ops.callWx({ method: pos[0], args: pos[1] ? JSON.parse(pos[1]) : [] })); break;
    case 'mock': out(await ops.mock({ method: pos[0], result: pos[1] ? parseVal(pos[1]) : null })); break;
    case 'unmock': out(await ops.unmock({ method: pos[0] })); break;
    case 'shot': out(await ops.screenshot({ path: pos[0] })); break;
    case 'storage': out(await ops.storage({ action: pos[0] || 'list', key: pos[1], value: pos[2] !== undefined ? parseVal(pos[2]) : undefined })); break;
    case 'console': out(await ops.consoleRead({ lines: Number(pos[0]) || 50 })); break;
    case 'network': out(await ops.networkRead()); break;
    case 'nav': out(await ops.nav({ url: pos[0], mode: pos[1] })); break;
    case 'reload': out(await ops.reload({ url: flag('url') || pos[0] })); break;
    case 'device': out(await ops.device()); break;
    case 'app': out(await ops.app({ path: flag('path') || pos[0] })); break;
    case 'component': out(await ops.component({ selector: pos[0], path: flag('path'), prop: flag('prop') })); break;
    case 'ccall': out(await ops.componentCall({ selector: pos[0], method: pos[1], args: pos[2] ? JSON.parse(pos[2]) : [] })); break;
    case 'snapshot': out(await ops.storageSnapshot({ action: pos[0] || 'dump', file: flag('file') || pos[1], prune: !!flag('prune') })); break;
    case 'shotdiff': out(await ops.shotDiff({ before: pos[0], after: pos[1], out: flag('out'), threshold: Number(flag('threshold')) || undefined })); break;
    case 'mockreq': out(await ops.mockRequest({ action: pos[0] || 'list', rules: pos[1] ? JSON.parse(pos[1]) : undefined })); break;
    case 'perf': out(await ops.perf({ type: flag('type') || pos[0] })); break;
    case 'processes': out(await ops.processes()); break;
    case 'services': out(await ops.services()); break;
    case 'remotelog': out(await ops.remotelog({ lines: Number(pos[0]) || 40 })); break;
    case 'plugin': out(await ops.pluginCall({ pluginId: pos[0], method: pos[1], args: pos[2] ? JSON.parse(pos[2]) : [] })); break;
    case 'record': out(await ops.record({ action: pos[0] || 'status', scope: flag('scope') || 'sim', crop: flag('crop'), out: flag('out'), fps: Number(flag('fps')) || undefined, intervalMs: Number(flag('interval')) || undefined })); break;
    case 'rdebug': out(await ops.rdebug({ action: pos[0] || 'status' })); break;
    default: console.log(HELP); break;
  }
})().catch((e) => {
  console.error('✗ ' + String((e && e.message) || e));
  process.exitCode = 1;
});
