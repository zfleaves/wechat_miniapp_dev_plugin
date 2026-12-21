// 与用户后台隔离。连接真实 IDE，只断开本测试的 WebSocket。
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const platform = require('../plugin/tools/wx-devtool/scripts/platform');
const dev = require('../plugin/tools/wx-devtool/scripts/devtool');
const endpoint = platform.serviceEndpoint() + '.test-' + (process.argv[2] || process.pid);
platform.serviceEndpoint = () => endpoint;
if (process.argv[2]) {
  process.env.WX_DEVTOOL_IDLE_MS = '1400';
  require('../plugin/tools/wx-devtool/scripts/service');
} else {
  const client = require('../plugin/tools/wx-devtool/scripts/client');
  const children = [];
  platform.spawnService = () => {
    const child = spawn(process.execPath, [__filename, String(process.pid)], { windowsHide: true });
    child.stderr.pipe(process.stderr);
    children.push(child);
    return child;
  };
  async function run() {
    const first = await Promise.all(Array.from({length: 8}, () => client.pages()));
    assert(first.every(r => r.via === 'automator' && r.pages.length));
    const status = await client.status();
    assert.equal(status.service.connections, 1);
    const child = children.find(c => c.pid === status.service.pid);
    assert(child);
    const exited = once(child, 'exit');
    await sleep(700);
    assert.equal((await client.status()).service.pid, child.pid);
    await Promise.race([exited, sleep(2000).then(() => { throw Error('未空闲退出'); })]);
    assert.equal(child.exitCode, 0);
    assert.equal((await client.pages()).via, 'automator');
    assert.notEqual((await client.status()).service.pid, child.pid);
    console.log('idle exit, status does not extend TTL, restart OK');
    const c = await dev.getConnection();
    const ws = c.miniProgram.connection.transport.ws;
    const closed = once(ws, 'close');
    ws.terminate();
    await closed;
    const next = await dev.getConnection();
    assert.notEqual(next, c);
    assert((await next.miniProgram.pageStack()).length);
    console.log('live disconnect, reconnect OK');
    // 模拟通道吞掉一帧，真实的截止计时及连接释放仍须生效。
    next.miniProgram.connection.transport.send = () => {};
    const t = Date.now();
    await assert.rejects(next.miniProgram.pageStack(), /超时/);
    console.log('stalled frame', Date.now() - t, 'ms');
    assert(Date.now() - t < 2100);
    assert((await (await dev.getConnection()).miniProgram.pageStack()).length);
    console.log('recovered after timeout');
  }
  run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => dev.closeConnection());
}
