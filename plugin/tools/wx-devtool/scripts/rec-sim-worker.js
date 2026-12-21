// rec-sim-worker.js — 「只录模拟器」采样 worker（detached，跑在录制期间）
//
// 思路：官方 MCP 的 simulator_screenshot 拿到的正是手机预览画面（不含工具栏/编辑器）。
// 本 worker 复用插件后台，按 intervalMs 采样，帧落到 <outDir>/frames/f-000001.jpg；
// 停止由 stop 文件触发，退出前写 done.json（帧数 + 首末时间）。
'use strict';
const fs = require('fs');
const path = require('path');
const client = require('./client');

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };

const project = flag('project');
const outDir = flag('out');
const interval = Math.max(200, Number(flag('interval')) || 1100);
const stopFile = flag('stop');

if (!project || !outDir || !stopFile) {
  console.error('用法: node rec-sim-worker.js --project <根> --out <帧目录> --stop <停止标记> [--interval 800]');
  process.exit(2);
}
const framesDir = path.join(outDir, 'frames');
fs.mkdirSync(framesDir, { recursive: true });

const timestamps = [];
const started = Date.now();
let error;
async function run() {
  while (!fs.existsSync(stopFile)) {
    const time = Date.now();
    const file = path.join(framesDir, 'f-' + String(timestamps.length + 1).padStart(6, '0') + '.jpg');
    try {
      await client.captureSimFrame({project, file});
      timestamps.push(timestamps.length ? time : started);
    } catch (e) {
      error = e.message;
      if (error.includes('项目已切换')) break;
    }
    while (Date.now() - time < interval && !fs.existsSync(stopFile)) await new Promise(r => setTimeout(r, 100));
  }
  const end = fs.existsSync(stopFile) ? fs.statSync(stopFile).mtimeMs : Date.now();
  const done = path.join(outDir, 'done.json');
  fs.writeFileSync(done + '.tmp', JSON.stringify({frames: timestamps.length, timestamps, end, error}));
  fs.renameSync(done + '.tmp', done);
}
run().catch(() => { process.exitCode = 1; });
