'use strict';
// 仅替代 VS Code 宿主。真实扩展消息、IPC 和 IDE 都参与。
const assert = require('node:assert/strict');
const Module = require('module');
const commands = new Map();
let receive, reply;
const view = {
  onDidDispose() {},
  webview: { onDidReceiveMessage(fn) { receive = fn; }, postMessage(msg) { reply = msg; } },
};
const vscode = {
  window: { createStatusBarItem: () => ({show(){}}), createWebviewPanel: () => view,
    showWarningMessage: async () => undefined },
  commands: { registerCommand: (name, f) => commands.set(name, f) },
  StatusBarAlignment: {}, ViewColumn: {},
};
const load = Module._load;
Module._load = function(name, ...args) {
  if (name === 'vscode') return vscode;
  return load.call(this, name, ...args);
};
const extension = require(process.argv[2] || '../plugin/tools/wx-devtool/extension/panel/extension');
Module._load = load;
if (!process.argv[2]) process.env.WX_DEVTOOL_SCRIPTS = require('path').resolve(__dirname, '../plugin/tools/wx-devtool/scripts');
async function run() {
  extension.activate({ subscriptions: [] });
  assert(!receive);
  commands.get('wxdevtool.showPanel')();
  assert(view.webview.html.includes('连接概览'));
  for (const id of ['status','methods','instance','structure','global','store','data','pages']) {
    reply = null;
    await receive({id, values:{}});
    assert(reply && reply.data, reply && reply.error);
    if (id === 'status') assert(reply.data.connected);
    else assert.equal(reply.data.via,'automator');
    console.log(id, reply.elapsed, 'ms');
  }
  await receive({ id: 'tap', values: { selector:'#cancel' } });
  assert(reply.cancelled);
}
run().catch(e => { console.error(e); process.exitCode = 1; });
