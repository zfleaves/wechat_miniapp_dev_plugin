// 运行前确保 wx_launch 已连接并打开页面。包含 stdio、IPC 和返回体解析。
'use strict';
const { spawn } = require('child_process');
const { createInterface } = require('readline');
const assert = require('assert').strict;
const server = require.resolve('../plugin/tools/wx-devtool/scripts/server');
const checks = [
  ['pages', 'pages', {}, x => x.pages.some(p => p.current && p.path)],
  ['data', 'page_data', {}, x => x.route && x.data != null],
  ['methods', 'page_inspect', { part: 'methods' }, x => Array.isArray(x.pageInstance.methods) && !x.frameworkData && !x.pageInstance.attached],
  ['instance', 'page_inspect', { part: 'instance' }, x => x.pageInstance.attached && !x.frameworkData],
  ['global', 'global_data', { only: true }, x => typeof x.undefined === 'boolean'],
  ['store', 'store', {}, x => Array.isArray(x.result.candidates)],
  ['structure', 'page_inspect', { part: 'structure' }, x => x.renderedStructure && !x.pageInstance],
];
function client() {
  const child = spawn(process.execPath, [server], { windowsHide: true, stdio: ['pipe','pipe','inherit'] });
  const pending = new Map();
  let next = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    const { id, result, error } = JSON.parse(line);
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    if (error || result.isError) p.reject(Error(error ? error.message : result.content[0].text));
    else p.resolve(result);
  });
  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('MCP timeout')); }, 10000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  return {
    init: () => rpc('initialize', {}),
    call: async (name, args) => JSON.parse((await rpc('tools/call', {name: 'wx_' + name, arguments: args})).content[0].text),
    close: () => child.stdin.end(),
  };
}
const clients = Array.from({length: 4}, client);
async function run(label, workload, width) {
  let next = 0, failures = 0;
  const samples = [];
  await Promise.all(Array.from({length: width}, async (_, worker) => {
    while (next < 100) {
      const [, name, args, check] = workload[next++ % workload.length];
      const t = performance.now();
      try {
        const r = await clients[worker % clients.length].call(name, args);
        assert(r.via === 'automator' && check(r), 'invalid ' + name + ' via ' + r.via);
      } catch (e) {
        if (!failures++) console.error(label, e.message);
        process.exitCode = 1;
      }
      samples.push(performance.now() - t);
    }
  }));
  samples.sort((a, b) => a - b);
  console.log(label, 'n=100 width=' + width, 'p95=' + samples[94].toFixed(1), 'max=' + samples[99].toFixed(1), 'fail=' + failures + '%');
}
async function main() {
  await Promise.all(clients.map(c => c.init()));
  const status = await Promise.all(clients.map(c => c.call('status', {})));
  const { pid, connections } = status[0].service;
  assert(status.every(s => s.connected && s.service.pid === pid), 'need shared Automator');
  console.log({ pid, connections });
  for (const check of checks) await run(check[0], [check], 1);
  await run('mixed', checks, 8);
  const end = await clients[0].call('status', {});
  assert.equal(end.service.pid, pid);
  assert.equal(end.service.connections, connections);
  console.log('same service & connection', end.service.timeouts);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => clients.forEach(c => c.close()));
