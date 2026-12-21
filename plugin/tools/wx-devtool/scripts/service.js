'use strict';
// MCP/CLI/testkit 共用。仅持有插件连接，关闭服务不退出 IDE。
const http = require('http');
const platform = require('./platform');
const devtool = require('./devtool');
const ide = require('./ide-mcp');
const ops = require('./ops');
const handlers = { ...ops, launch: devtool.launch, openProject: devtool.openProject };
const idleMs = Math.max(250, Number(process.env.WX_DEVTOOL_IDLE_MS) || 1200000);
// 仅检查本安装目录的文件。升级后下一次调用自动进入新进程。
const fs = require('fs');
const files = ['service','devtool','ops','platform','ide-mcp','inspect','targets','page-state','capture-match'].map(name => require.resolve('./' + name));
const revision = () => files.map(file => fs.statSync(file).mtimeMs).join(',');
const initial = revision();
let active = 0, idleTimer, last = Date.now(), opening;
const reads = new Set(['pages', 'pageData', 'pageInspect', 'outerHtml', 'globalData', 'app', 'store', 'networkRead']);
const pending = new Map();

function arm() {
  clearTimeout(idleTimer);
  if (active) return;
  idleTimer = setTimeout(shutdown, Math.max(1, last + idleMs - Date.now()));
}

function shutdown() {
  clearTimeout(idleTimer);
  server.close();
  if (server.closeIdleConnections) server.closeIdleConnections();
  devtool.closeConnection();
  ide.close();
  setTimeout(() => process.exit(0), 1000).unref();
}

setInterval(() => {
  if (active || !server.listening) return;
  try { if (revision() !== initial) shutdown(); } catch { shutdown(); }
}, 3000).unref();

async function dispatch({ method, args, cwd }) {
  if (method === 'ping') return { pid: process.pid };
  if (!Object.hasOwn(handlers, method)) throw new Error('未知操作');
  const binding = method === 'launch' || method === 'openProject';
  const key = JSON.stringify([method, args, binding ? '' : cwd]);
  const invoke = () => platform.withDirectory(cwd, () => handlers[method](args));
  if (opening) {
    if (key === opening.key) return opening.task;
    throw new Error('正在绑定项目，请稍后重试');
  }
  if (binding) {
    if (active > 1 && (args.project || args.port || method === 'openProject')) throw new Error('仍有操作执行中，请稍后切换项目');
    const task = invoke().finally(() => { opening = null; });
    opening = { key, task };
    return task;
  }
  if (method === 'status') return { ...await invoke(),
    service: { pid: process.pid, idleMs: Date.now() - last, autoStopMs: idleMs, ...devtool.stats() } };
  // 只合并同时在途的无副作用查询。写入后立即隔离后续读取，永不缓存响应。
  if (!reads.has(method) || args.expression) {
    pending.clear();
    return invoke();
  }
  if (pending.has(key)) return pending.get(key);
  const task = (async () => {
    try { return await invoke(); }
    catch (err) {
      if (!/Connection closed|ECONNRESET|socket hang up/i.test(err.message)) throw err;
      return invoke();
    }
  })().finally(() => { if (pending.get(key) === task) pending.delete(key); });
  pending.set(key, task);
  return task;
}

const server = http.createServer(async (req, res) => {
  active++;
  clearTimeout(idleTimer);
  let method;
  try {
    req.setEncoding('utf8');
    let raw = '';
    for await (const part of req) {
      raw += part;
      if (raw.length > 16 * 1024 * 1024) throw new Error('IPC 请求过大');
    }
    const message = JSON.parse(raw);
    method = message.method;
    const value = await dispatch(message);
    res.end(JSON.stringify({ value }));
  } catch (e) {
    res.end(JSON.stringify({ error: String(e.message || e) }));
  } finally {
    if (method && !['ping', 'status', 'processes', 'services'].includes(method)) last = Date.now();
    active--;
    arm();
  }
});
server.requestTimeout = 10000;
server.on('error', err => {
  if (err.code === 'EADDRINUSE') process.exit(0);
  throw err;
});
server.listen(platform.serviceEndpoint(), arm);
