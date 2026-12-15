#!/usr/bin/env node
// cli.js — wx-devtool 手工命令行（与 MCP 工具共用同一套 ops 引擎，输出 JSON）
// 用法：node cli.js <命令> [参数] [--flags]；node cli.js help 查看全部命令
'use strict';
const platform = require('./platform');
const devtool = require('./devtool');
const ops = require('./ops');

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const rest = argv.slice(1);
const flag = (name) => {
  const i = rest.indexOf('--' + name);
  return i >= 0 ? rest[i + 1] : null;
};
const pos = rest.filter((x, i) => !String(x).startsWith('--') && !(i > 0 && String(rest[i - 1]).startsWith('--')));
const parseVal = (s) => { try { return JSON.parse(s); } catch (e) { return s; } };
const out = (r) => console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 2));

const HELP = `wx-devtool CLI（微信开发者工具运行时调试）
用法：node cli.js <命令> [参数]

  init [--cli <cli路径>] [--project <项目根>] [--port 9420]   探测/登记本机配置（~/.wx-devtool/config.json）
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
  shot [文件路径]                                            截图（默认 <项目根>/.wx-devtool/shots/）
  storage list|get <k>|set <k> <v>|remove <k>|clear         Storage 操作
  console [条数] / network                                   console / 网络捕获
  nav <url> [navigateTo|redirectTo|reLaunch|switchTab|back]  页面跳转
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
    case 'status': out(await ops.status()); break;
    case 'launch': out(await devtool.launch({ project: flag('project') || pos[0], port: Number(flag('port')) || undefined })); break;
    case 'open': out(devtool.openProject({ project: flag('project') || pos[0] })); break;
    case 'pages': out(await ops.pages()); break;
    case 'data': out(await ops.pageData({ path: flag('path') || pos[0] })); break;
    case 'axml': out(await ops.axml({ selector: pos[0] })); break;
    case 'tap': out(await ops.tap({ selector: pos[0] })); break;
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
    default: console.log(HELP); break;
  }
})().catch((e) => {
  console.error('✗ ' + String((e && e.message) || e));
  process.exitCode = 1;
});