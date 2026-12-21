'use strict';
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const actions = require('./actions');
let panel, last, artifact;
const stateDir = path.join(__dirname, '.state');

// 升级时只恢复旧扩展刚才打开的面板一次，其他启动保持静默。
function restoreLegacyPanel() {
  const marker = path.join(stateDir, 'heartbeat.json');
  try {
    const old = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (!old.panelOpen || !(Math.abs(Date.now() - Date.parse(old.ts)) < 90000)) return;
    fs.writeFileSync(path.join(stateDir, 'panel-migrated'), old.ts, { flag: 'wx' });
  } catch { return; }
  show(true);
}

function engine() {
  const scripts = process.env.WX_DEVTOOL_SCRIPTS || require('./.engine-path.json').scripts;
  return require(path.join(scripts, 'client.js'));
}

function html() {
  const nonce = crypto.randomBytes(16).toString('hex');
  const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
  return read('panel.html').replace(/__NONCE__/g, nonce)
    .replace('__CSS__', () => read('panel.css'))
    .replace('__JS__', () => 'const actions = ' + JSON.stringify(actions) + ';\n' + read('panel.js').replace('/* network-view */', () => read('network-view.js')));
}

async function receive(view, msg) {
  if (!msg || view !== panel) return;
  if (msg.type === 'artifact-settings') {
    try {
      const before = await engine().artifactSettings({action:'get'});
      if (msg.action === 'choose') {
        const selected = await vscode.window.showOpenDialog({canSelectFiles:false, canSelectFolders:true, canSelectMany:false, defaultUri:vscode.Uri.file(before.root), openLabel:'设为保存位置', title:'选择调试文件保存文件夹'});
        if (!selected || !selected[0]) return view.webview.postMessage({type:'artifact-settings', cancelled:true});
        const data = await engine().artifactSettings({action:'set', path:selected[0].fsPath});
        return view.webview.postMessage({type:'artifact-settings', data});
      }
      const data = await engine().artifactSettings({action:'reset'});
      view.webview.postMessage({type:'artifact-settings', data});
    } catch (e) { view.webview.postMessage({type:'artifact-settings', error:e.message}); }
    return;
  }
  if (msg.type === 'page-state' || msg.type === 'storage-detail') {
    const started=Date.now();
    try {
      const data=msg.type === 'page-state'
        ? await engine().pageData({view:msg.full?'full':'state'})
        : await engine().storage({action:'get', key:msg.key});
      if (panel !== view) return;
      if (msg.type === 'page-state') last=data;
      view.webview.postMessage({type:msg.type,seq:msg.seq,data,elapsed:Date.now()-started});
    } catch(e) {
      if (panel === view) view.webview.postMessage({type:msg.type,seq:msg.seq,error:e.message});
    }
    return;
  }
  if (msg.type === 'net') {
    const reply = { type: 'net', op: msg.op, key: msg.key };
    try {
      const result = await view.network(msg);
      if (view === panel) view.webview.postMessage({ ...reply, ...result });
    } catch (err) {
      if (view === panel) view.webview.postMessage({ ...reply, error: err.message });
    }
    return;
  }
  if (msg.type === 'ready') {
    try {
      const settings=await engine().artifactSettings({action:'get'});
      if(view===panel)view.webview.postMessage({type:'artifact-settings',data:settings});
      fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync(path.join(stateDir, 'panel-ready.json'), JSON.stringify({
        ts: new Date().toISOString(), visible: view.visible, groups: Number(msg.groups), width: Number(msg.width), picker: !!msg.picker, network: !!msg.network, stateView:!!msg.stateView,
      }));
    } catch { /* 诊断信息不可写不影响使用 */ }
    return;
  }
  if (msg.type === 'copy' && last) return vscode.env.clipboard.writeText(JSON.stringify(last, null, 2));
  if (msg.type === 'reveal' && artifact) return vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(artifact));
  if (msg.type === 'targets') {
    try {
      const result = await engine().elements({bindings: true});
      if (panel === view) view.webview.postMessage({targets: result.nodes, route: result.route, seq:msg.seq});
    } catch (err) {
      if (panel === view) view.webview.postMessage({targets: [], issue: err.message, seq:msg.seq});
    }
    return;
  }
  const item = actions.find(a => a.id === msg.id);
  if (!item) return;
  const start = Date.now();
  try {
    const args = { ...item.args };
    for (const field of item.fields || []) {
      const [key, label, , type] = field;
      const text = msg.values[key];
      if (!text) continue;
      if (type === 'json') {
        try { args[key] = JSON.parse(text); } catch { throw new Error(label + ' 需要有效的 JSON'); }
      } else args[key] = type === 'number' ? Number(text) : text;
    }
    if (item.id === 'apply' && !Array.isArray(args.rules)) throw new Error('需要 JSON 规则数组');
    if (item.write && item.id !== 'stop') {
      const choice = await vscode.window.showWarningMessage(item.hint, { modal: true }, item.label);
      if (panel !== view) return;
      if (choice !== item.label) return view.webview.postMessage({ cancelled: true });
    }
    if (item.id === 'tap' && msg.route) {
      const stack = await engine().pages();
      if (!stack.pages.some(p => p.current && p.path === msg.route)) throw new Error('页面已变化，请重新读取目标');
    }
    const data = await engine()[item.method](args);
    if (view !== panel) return;
    last = data;
    artifact = ['shot','stop'].includes(item.id) && data.file;
    view.webview.postMessage({ id: item.id, data, elapsed: Date.now() - start, artifact: !!artifact });
  } catch (e) {
    if (view === panel) view.webview.postMessage({ error: e.message });
  }
}

function show(preserveFocus = false) {
  if (panel) return panel.reveal();
  const view = panel = vscode.window.createWebviewPanel('wxdevtool.panel', '小程序调试', { viewColumn: vscode.ViewColumn.One, preserveFocus },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
  view.network = require('./network').createNetwork(engine, async text =>
    await vscode.window.showWarningMessage(text, { modal: true }, '重试') === '重试' && panel === view);
  if (view.onDidChangeViewState) view.onDidChangeViewState(() =>
    view.webview.postMessage({ type: 'visibility', visible: view.visible }));
  view.onDidDispose(() => { panel = last = artifact = null; });
  view.webview.onDidReceiveMessage(msg => receive(view, msg));
  view.webview.html = html();
}

function activate(context) {
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  bar.text = '$(pulse) 小程序调试';
  bar.command = 'wxdevtool.showPanel';
  bar.tooltip = '查看页面、应用状态与调试记录';
  bar.show();
  const command = (key, fn) => vscode.commands.registerCommand('wxdevtool.' + key, fn);
  context.subscriptions.push(bar, command('showPanel', () => show()),
    command('refresh', () => panel ? panel.webview.postMessage({ refresh: true }) : show()),
    command('dump', async () => {
      if (!last) return vscode.window.showInformationMessage('请先读取一项数据');
      const file = await vscode.window.showSaveDialog({ filters: { JSON: ['json'] } });
      if (file) await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify(last, null, 2)));
    }));
  const restore = path.join(stateDir, 'restore-once');
  if (fs.existsSync(restore)) {
    const until = Number(fs.readFileSync(restore,'utf8'));
    fs.unlinkSync(restore);
    if (Date.now() < until) show(true);
  } else restoreLegacyPanel();
}
module.exports = { activate, deactivate: () => { if (panel) panel.dispose(); } };
