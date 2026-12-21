// 共享服务内复用一个 Automator。绑定仅由显式 launch 触发。
'use strict';
const net = require('net');
const platform = require('./platform');
const automatorLib = require('./automator');
const DEFAULT_PORT = 9420;
let conn, connecting, failed, connections = 0, timeouts = 0;
const stats = () => ({ connections, timeouts });
const timeoutMs = 1500;

async function deadline(task, ms, label, onTimeout) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => {
        timeouts++;
        reject(new Error(label + ' 超时 ' + ms + 'ms'));
        onTimeout();
      }, ms);
    })]);
  } finally { clearTimeout(timer); }
}

function drop(c) {
  if (!c || c.closed) return;
  c.closed = true;
  if (conn === c) conn = null;
  // SDK disconnect 会先清空 callbacks，先关闭 transport 才能让在途请求收到拒绝。
  const mp = c.miniProgram;
  const transport = mp.connection && mp.connection.transport;
  Promise.resolve(transport ? transport.close() : mp.disconnect()).catch(() => {});
}

async function establish(port, project) {
  const lib = automatorLib.load();
  const options = { wsEndpoint: 'ws://127.0.0.1:' + port };
  // 0.13 的 connect() 在 checkVersion 卡住时不会交还可关闭的句柄。
  const launcher = lib.launcher && lib.launcher.connectTool ? lib.launcher : null;
  const task = launcher ? launcher.connectTool(options) : lib.connect(options);
  let expired = false;
  const mp = await deadline(task.then(value => {
    if (expired) drop({ miniProgram: value });
    return value;
  }), 1000, 'Automator 握手', () => { expired = true; });
  const c = { port, project, miniProgram: mp };
  const channel = mp.connection;
  if (channel && channel.transport) {
    channel.transport.once('close', () => {
      c.closed = true;
      if (conn === c) conn = null;
    });
    // Page / Element / MiniProgram 最终都经 Connection.send。
    const send = channel.send.bind(channel);
    channel.send = (method, params) => {
      if (c.closed) return Promise.reject(new Error('Connection closed'));
      return deadline(send(method, params), timeoutMs, method, () => drop(c));
    };
  }
  try {
    if (launcher) await mp.checkVersion();
    if (c.closed) throw new Error('Connection closed');
    connections++;
    conn = c;
    failed = null;
    return c;
  } catch (e) { drop(c); throw e; }
}

async function connect({ port = DEFAULT_PORT, project, force = false } = {}) {
  if (conn && conn.port === port && conn.project === project) return conn;
  if (connecting) {
    if (connecting.port === port && connecting.project === project) return connecting.task;
    throw new Error('正在连接其他项目');
  }
  if (!force && failed && failed.port === port && Date.now() < failed.until) throw failed.error;
  drop(conn);
  const task = establish(port, project);
  connecting = { port, project, task };
  try { return await task; }
  catch (e) {
    const error = new Error('自动化端口 ' + port + ' 不可用，请检查 wx_launch (' + e.message + ')');
    failed = { port, until: Date.now() + 750, error };
    throw error;
  } finally { connecting = null; }
}

async function getConnection() {
  const cfg = platform.readConfig();
  return connect({ project: cfg.project, port: Number(cfg.port) || DEFAULT_PORT });
}

function closeConnection() {
  const closed = !!conn;
  drop(conn);
  return { closed };
}

/** 轮询 TCP 端口直到可连（开发者工具就绪需数秒到数十秒） */
const waitPort = (port, timeoutMs) => new Promise((resolve, reject) => {
  const t0 = Date.now();
  const tick = () => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(); });
    s.once('error', () => {
      s.destroy();
      if (Date.now() - t0 > timeoutMs) {
        reject(new Error('等待自动化端口 ' + port + ' 超时：确认开发者工具已打开项目，且「设置 → 安全设置 → 服务端口（CLI/HTTP 调用）」已开启（首次开启需在 IDE 界面确认）'));
      } else setTimeout(tick, 500);
    });
  };
  tick();
});

/** launch：启动/复用开发者工具并开自动化端口，等就绪后连接 */
async function launch({ project, port } = {}) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(project || cfg.project);
  if (!pr) throw new Error('找不到 project.config.json');
  const target = Number(port || cfg.port || DEFAULT_PORT);
  if (!Number.isInteger(target) || target < 1 || target > 65535) throw new Error('无效的自动化端口');
  if (pr.root === cfg.project && target === (Number(cfg.port) || DEFAULT_PORT)) {
    try {
      await connect({ project: pr.root, port: target, force: true });
      return { root: pr.root, appid: pr.appid, port: target, autoPort: target,
        type: 'reuse', openedProjectWindow: false };
    } catch { /* 尚未绑定自动化，显式请求 fullMode */ }
  }
  const info = await platform.ensureAutomation({ project: pr.root, autoPort: target });
  await waitPort(info.autoPort, 3500);
  drop(conn);
  await connect({ project: pr.root, port: info.autoPort, force: true });
  if (cfg.project !== pr.root || (Number(cfg.port) || DEFAULT_PORT) !== info.autoPort) {
    platform.writeConfig({ project: pr.root, port: info.autoPort });
  }
  return { ...info, root: pr.root, appid: pr.appid, port: info.autoPort };
}

async function openProject({ project } = {}) {
  const pr = platform.findProjectRoot(project || platform.readConfig().project);
  if (!pr) throw new Error('找不到 project.config.json');
  return { root: pr.root, appid: pr.appid, ...await platform.openFull(pr.root) };
}

// ── 逻辑层捕获（console / wx.request）──────────────────────────
const CAP_SETUP = `(function(){
  var g = window;
  if (g.__WX_CAP_V === 1) return 'already';
  g.__WX_CAP_V = 1;
  g.__WX_LOG_BUF = [];
  g.__WX_NET_BUF = [];
  try {
    ['log','info','warn','error','debug'].forEach(function (k) {
      var o = console[k];
      console[k] = function () {
        try {
          g.__WX_LOG_BUF.push({ t: Date.now(), k: k, m: [].slice.call(arguments).map(function (x) {
            try { return typeof x === 'object' ? JSON.stringify(x).slice(0, 500) : String(x); } catch (e) { return ''; }
          }).join(' ') });
          if (g.__WX_LOG_BUF.length > 800) g.__WX_LOG_BUF.shift();
        } catch (e) {}
        try { o && o.apply(console, arguments); } catch (e) {}
      };
    });
  } catch (e) {}
  try {
    if (typeof wx !== 'undefined' && wx.request) {
      var oreq = wx.request;
      wx.request = function (opt) {
        opt = opt || {};
        var rec = { t: Date.now(), url: opt.url, method: opt.method || 'GET', data: (function (d) { try { return d == null ? '' : JSON.stringify(d).slice(0, 1000); } catch (e) { return ''; } })(opt.data) };
        try {
          var ok = opt.success, fl = opt.fail;
          opt.success = function (r) {
            rec.status = r && r.statusCode;
            try { rec.body = r && r.data != null ? (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 2000) : ''; } catch (e) {}
            g.__WX_NET_BUF.push(rec); if (g.__WX_NET_BUF.length > 200) g.__WX_NET_BUF.shift();
            ok && ok(r);
          };
          opt.fail = function (e) { rec.error = String((e && e.errMsg) || e); g.__WX_NET_BUF.push(rec); fl && fl(e); };
        } catch (e) {}
        return oreq.call(wx, opt);
      };
    }
  } catch (e) {}
  return 'installed';
})()`;

async function ensureCapture(mp) {
  try { return await mp.evaluate(new Function('return ' + CAP_SETUP)); } catch (e) { return 'ERR:' + String(e.message || e).slice(0, 200); }
}

async function readConsole(mp, { lines = 50 } = {}) {
  const n = Math.max(1, Math.min(500, Number(lines) || 50));
  const raw = await mp.evaluate(new Function('return JSON.stringify((window.__WX_LOG_BUF || []).slice(-' + n + '))'));
  return JSON.parse(raw || '[]');
}

async function readNetwork(mp) {
  const raw = await mp.evaluate(new Function('return JSON.stringify((window.__WX_NET_BUF || []).slice(-100))'));
  return JSON.parse(raw || '[]');
}

module.exports = {
  stats,
  DEFAULT_PORT, waitPort, connect, getConnection, launch, openProject, closeConnection,
  ensureCapture, readConsole, readNetwork,
};
