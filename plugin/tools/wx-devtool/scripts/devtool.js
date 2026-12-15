// devtool.js — 微信开发者工具连接生命周期与逻辑层捕获
//
// 连接模型：
//   launch：cli auto --project <root> --auto-port 9420（开发者工具打开项目并开自动化端口）
//          → 轮询端口 → miniprogram-automator.connect(ws://127.0.0.1:9420)
//   getConnection：缓存连接，先 ping（pageStack）再复用；断了自动重连一次
// 捕获：console / wx.request 包装代码通过 evaluate 注入 AppService（__WX_CAP_V 幂等标记）
'use strict';
const net = require('net');
const platform = require('./platform');
const automatorLib = require('./automator');

const DEFAULT_PORT = 9420;
let conn = null; // { miniProgram, port }

/** 轮询 TCP 端口直到可连（开发者工具就绪需数秒到数十秒） */
const waitPort = (port, timeoutMs) => new Promise((resolve, reject) => {
  const t0 = Date.now();
  const tick = () => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(); });
    s.once('error', () => {
      s.destroy();
      if (Date.now() - t0 > timeoutMs) {
        reject(new Error('等待自动化端口 ' + port + ' 超时：确认开发者工具已打开项目，且「设置 → 安全设置 → CLI/HTTP 调用」已开启'));
      } else setTimeout(tick, 500);
    });
  };
  tick();
});

async function connect({ port = DEFAULT_PORT } = {}) {
  const mp = await automatorLib.load().connect({ wsEndpoint: 'ws://127.0.0.1:' + port });
  conn = { miniProgram: mp, port: Number(port) || DEFAULT_PORT };
  return conn;
}

/** 取连接：缓存优先（ping pageStack 验证）；未连接返回带指引的错误 */
async function getConnection() {
  const cfg = platform.readConfig();
  const port = Number(cfg.port) || DEFAULT_PORT;
  if (conn) {
    try { await conn.miniProgram.pageStack(); return conn; } catch (e) { conn = null; }
  }
  try {
    return await connect({ port });
  } catch (e) {
    throw new Error('连不上自动化端口 ' + port + '（' + String(e.message || e).slice(0, 160) + '）。先运行 launch：node cli.js launch --project <小程序项目根>');
  }
}

/** launch：启动/复用开发者工具并开自动化端口，等就绪后连接 */
async function launch({ project, port = DEFAULT_PORT } = {}) {
  const pr = platform.findProjectRoot(project || platform.readConfig().project);
  if (!pr) throw new Error('没找到 project.config.json（在本项目根或子目录执行，或用 --project 指定）');
  const child = platform.spawnCli(['auto', '--project', pr.root, '--auto-port', String(port)]);
  if (!child) throw new Error('未找到微信开发者工具 CLI：装好开发者工具后运行 `node cli.js init`，或手工在 ~/.wx-devtool/config.json 写 {"cliPath": "<cli 绝对路径>"}');
  await waitPort(port, 120000);
  await connect({ port });
  return { root: pr.root, appid: pr.appid, port: Number(port) };
}

/** open：只在开发者工具里打开项目（不开自动化端口） */
function openProject({ project } = {}) {
  const pr = platform.findProjectRoot(project || platform.readConfig().project);
  if (!pr) throw new Error('没找到 project.config.json（用 --project 指定）');
  const child = platform.spawnCli(['open', '--project', pr.root]);
  if (!child) throw new Error('未找到微信开发者工具 CLI（先运行 node cli.js init）');
  return { root: pr.root, appid: pr.appid };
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
  DEFAULT_PORT, waitPort, connect, getConnection, launch, openProject,
  ensureCapture, readConsole, readNetwork,
};