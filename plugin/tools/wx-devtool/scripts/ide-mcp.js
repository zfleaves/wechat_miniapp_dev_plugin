// 微信 IDE 官方 MCP 备用通道。
'use strict';
const fs = require('fs');
const path = require('path');
const platform = require('./platform');

const CLIENT_NAME = 'wx-devtool-panel';   // 已授权过的客户端名，改名会再次触发授权弹窗

/** 读取 IDE 写的 MCP 配置里的 token（<UserData>/Default/mcp.json） */
function readToken() {
  const dir = platform.findUserDir();
  if (!dir) return null;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'mcp.json'), 'utf8'));
    const args = (((cfg || {}).mcpServers || {})['wechat-devtools'] || {}).args || [];
    const hit = args.find((a) => String(a).startsWith('--token='));
    return hit ? String(hit).slice('--token='.length) : null;
  } catch (e) { return null; }
}

// 官方 HTTP 长会话，初始化和调用共享超时预算，不重放已发出的操作。
let session, nextId = 1, blockedUntil = 0;
const http = require('http');
const agent = new http.Agent({ keepAlive: true });

function post(port, body, sid, deadline) {
  const data = JSON.stringify(body);
  const headers = {
    'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
    Accept: 'application/json, text/event-stream',
  };
  if (sid) headers['Mcp-Session-Id'] = sid;
  const token = readToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  return new Promise((resolve, reject) => {
    if (Date.now() >= deadline) return reject(new Error('IDE MCP 超时'));
    const req = http.request({ agent, host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('error', reject);
      res.on('data', chunk => { buf += chunk; });
      res.on('end', () => {
        if (res.statusCode === 403) return reject(new Error('IDE 侧待授权'));
        if (res.statusCode >= 400) return reject(new Error('IDE HTTP ' + res.statusCode));
        if (!body.id) return resolve();
        try {
          const lines = buf.split(/\r?\n/).filter(s => s.startsWith('data:'));
          const packet = lines.length ? lines.map(s => JSON.parse(s.slice(5))).find(v => v.id === body.id) : JSON.parse(buf);
          if (!packet || packet.id !== body.id) throw new Error('IDE 返回无效会话响应');
          if (packet.error) throw new Error(packet.error.message || JSON.stringify(packet.error));
          resolve({ sid: res.headers['mcp-session-id'], result: packet.result });
        } catch (e) { reject(e); }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('IDE MCP 超时')), deadline - Date.now());
    req.once('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end(data);
  });
}

async function initialize(port, deadline) {
  const init = await post(port, {
    jsonrpc: '2.0', method: 'initialize', id: nextId++,
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' } },
  }, null, deadline);
  if (!init.sid) throw new Error('IDE 未返回会话 ID');
  await post(port, { jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, init.sid, deadline);
  return init.sid;
}


// 仅在 HTTP 未能建立连接时启用。一个子进程、一份初始化 Promise。
let bridge;
function stopBridge(c, reason) {
  if (!c || c.closed) return;
  c.closed = true;
  if (bridge === c) bridge = null;
  for (const entry of c.pending.values()) entry.reject(reason);
  c.pending.clear();
  c.child.stdin.end();
  if (c.child.exitCode !== null || c.child.signalCode !== null) return;
  const timer = setTimeout(() => platform.stopBridge(c.child), 400);
  c.child.once('exit', () => clearTimeout(timer));
}

function send(c, method, params) {
  if (c.closed) return Promise.reject(new Error('IDE stdio 已断开'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    c.pending.set(id, { resolve, reject });
    c.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

function getBridge() {
  if (bridge) return bridge;
  const token = readToken();
  if (!token) throw new Error('请开启 IDE 的 MCP 服务');
  const child = platform.startBridge(token);
  const c = bridge = { child, pending: new Map() };
  const fail = () => stopBridge(c, new Error('IDE stdio 连接已关闭'));
  child.on('exit', fail);
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.stderr.resume();
  require('readline').createInterface({ input: child.stdout }).on('line', line => {
    let value;
    try { value = JSON.parse(line); } catch { return; }
    const entry = c.pending.get(value.id);
    if (!entry) return;
    c.pending.delete(value.id);
    if (value.error) entry.reject(new Error(value.error.message));
    else entry.resolve(value.result);
  });
  c.ready = send(c, 'initialize', {
    protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' },
  }).then(() => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'));
  return c;
}

async function stdio(name, args, deadline) {
  const c = getBridge();
  const timer = setTimeout(() => stopBridge(c, new Error('IDE stdio 超时')), Math.max(1, deadline - Date.now()));
  try {
    await c.ready;
    return await send(c, 'tools/call', { name, arguments: args });
  } catch (e) {
    if (!c.closed && !c.pending.size) stopBridge(c, e);
    throw e;
  } finally { clearTimeout(timer); }
}

async function callTool(name, args = {}, { timeoutMs = 2500 } = {}) {
  const port = platform.cliHttpPort();
  if (Date.now() < blockedUntil) throw new Error('IDE 通道冷却中，请稍后重试');
  const deadline = Date.now() + timeoutMs;
  if (!session || session.port !== port) {
    const ready = port ? initialize(port, deadline).catch(e => {
      if (e.code === 'ECONNREFUSED' || e.message === 'IDE HTTP 404') return null;
      throw e;
    }) : Promise.resolve(null);
    session = { port, ready };
  }
  const current = session;
  try {
    const sid = await current.ready;
    current.readyDone = true;
    const result = sid ? (await post(port, {
      jsonrpc: '2.0', method: 'tools/call', id: nextId++, params: { name, arguments: args },
    }, sid, deadline)).result : await stdio(name, args, deadline);
    const text = result.content.map(x => x.text || '').join('\n');
    let data = text;
    try { data = JSON.parse(text); } catch { /* 文本响应 */ }
    if (result.isError || (data && data.success === false)) throw new Error(name + ' ' + text.slice(0, 300));
    return data;
  } catch (e) {
    if (session === current && (!current.readyDone || /超时|session|HTTP |ECONN|stdio|socket|timeout|会话/i.test(e.message))) {
      session = null;
      blockedUntil = Date.now() + 1000;
    }
    if (/-80408|频率限制/.test(e.message)) blockedUntil = Date.now() + 5000;
    throw e;
  }
}

function close() { stopBridge(bridge, new Error('服务关闭')); session = null; agent.destroy(); }
module.exports = { readToken, callTool, callToolHttp: callTool, close, CLIENT_NAME };
