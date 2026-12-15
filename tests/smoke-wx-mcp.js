// smoke-wx-mcp.js — wx-devtool MCP server 冒烟：initialize → tools/list → 未知工具错误路径
'use strict';
const { spawn } = require('child_process');

const SERVER = process.argv[2];
if (!SERVER) { console.error('用法: node smoke-wx-mcp.js <server.js>'); process.exit(2); }
const child = spawn('node', [SERVER]);
let buf = '';
const timer = setTimeout(() => { console.error('TIMEOUT'); child.kill(); process.exit(1); }, 30000);

child.stdout.setEncoding('utf8');
child.stdout.on('data', (c) => {
  buf += c;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let m;
    try { m = JSON.parse(line); } catch (e) { continue; }
    if (m.id === 1) {
      console.log('1 initialize →', m.result.serverInfo.name, m.result.serverInfo.version);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
    } else if (m.id === 2) {
      const names = m.result.tools.map((t) => t.name);
      console.log('2 tools/list →', names.length, '个工具');
      console.log('   ', names.join(', '));
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'wx_no_such_tool', arguments: {} } }) + '\n');
    } else if (m.id === 3) {
      console.log('3 未知工具错误路径 →', JSON.stringify(m.result).slice(0, 120));
      clearTimeout(timer);
      child.kill();
      process.exit(0);
    }
  }
});
child.stderr.on('data', (c) => process.stderr.write('[srv] ' + c));
child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');