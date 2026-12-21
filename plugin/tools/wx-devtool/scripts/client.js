'use strict';
// 每次只转发一次操作。只有连接未建立时才允许拉起服务并重新投递。
const http = require('http');
const path = require('path');
const platform = require('./platform');
const agent = new http.Agent({ keepAlive: true });
let endpoint, starting;

function request(method, args, timeout) {
  endpoint ||= platform.serviceEndpoint();
  return new Promise((resolve, reject) => {
    let connected = false;
    const req = http.request({ method: 'POST', agent, socketPath: endpoint }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', part => { raw += part; });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const reply = JSON.parse(raw);
          if (reply.error) throw new Error(reply.error);
          resolve(reply.value);
        } catch (err) { reject(err); }
      });
    });
    req.on('socket', socket => {
      if (!socket.connecting) connected = true;
      else socket.once('connect', () => { connected = true; });
    });
    req.on('error', err => {
      if (!connected && ['ENOENT', 'ECONNREFUSED', 'EBUSY'].includes(err.code)) err.missing = true;
      reject(err);
    });
    const timer = setTimeout(() => req.destroy(new Error('后台请求超时 ' + method)), timeout);
    req.on('close', () => clearTimeout(timer));
    req.end(JSON.stringify({ method, args, cwd: process.cwd() }));
  });
}

async function start() {
  const release = platform.startupLock(endpoint);
  let failure;
  try {
    if (release) {
      try { await request('ping', {}, 800); return; }
      catch (e) {
        if (!e.missing) throw e;
        platform.clearDeadSocket(endpoint, e);
      }
      platform.spawnService().on('error', e => { failure = e; });
    }
    const until = Date.now() + 3500;
    do {
      await new Promise(resolve => setTimeout(resolve, 40));
      if (failure) throw failure;
      try { await request('ping', {}, 800); return; }
      catch (e) { if (!e.missing) throw e; }
    } while (Date.now() < until);
    throw new Error('共享服务启动超时');
  } finally { if (release) release(); }
}

async function call(method, args = {}) {
  const files = { launch: ['project'], openProject: ['project'], screenshot: ['path'],
    storageSnapshot: ['file'], shotDiff: ['before', 'after', 'out'], record: ['out'] };
  args = { ...args };
  for (const key of files[method] || []) if (args[key]) args[key] = path.resolve(args[key]);
  const timeout = /^(launch|openProject|record|elements|axml|wait.*)$/.test(method) ? 210000 :
    /^(pages|pageData|pageInspect|globalData|app|store|status|outerHtml)$/.test(method) ? 6000 : 35000;
  try { return await request(method, args, timeout); }
  catch (e) {
    if (!e.missing) throw e;
    starting ||= start().finally(() => { starting = null; });
    await starting;
    return request(method, args, timeout);
  }
}

module.exports = new Proxy({}, { get: (_, method) => method === 'then' ? undefined : args => call(method, args) });
