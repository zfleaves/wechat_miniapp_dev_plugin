#!/usr/bin/env node
// install.js — 把工具面板装进微信开发者工具的「编辑器自定义扩展」目录
//
// 为什么需要它：开发者工具的扩展目录没有公开固定路径（在设置里用「打开扩展文件夹」定位），
// 所以本脚本用 --dest 显式指定；拷贝完成后写入 .engine-path.json（面板据此找到 wx-devtool 引擎）。
'use strict';
const fs = require('fs');
const path = require('path');


const SRC = __dirname;
const VERSION = require(path.join(SRC, 'package.json')).version;
const SCRIPTS = path.resolve(SRC, '..', '..', 'scripts'); // <插件>/tools/wx-devtool/scripts


const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };
const has = (n) => argv.includes('--' + n);

const dest = flag('dest');
if (!dest) {
  console.error(`用法：node install.js --dest "<扩展目录>" [--force]

扩展目录怎么拿：打开微信开发者工具（项目窗口）→ 菜单「设置」→「拓展设置」→ 选「编辑器自定义扩展」
→ 点「打开扩展文件夹」，把该目录的绝对路径粘过来。
建议目标目录以 wechat-miniapp-devkit.wx-devtool-panel-${VERSION} 结尾（publisher.extension-id 形式，便于识别与卸载）。`);
  process.exit(2);
}

const target = path.resolve(dest);
const SKIP = new Set(['.state', 'node_modules', '.engine-path.json']);
const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (SKIP.has(name)) continue;
    const s = path.join(from, name);
    const d = path.join(to, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
};

if (fs.existsSync(target) && fs.readdirSync(target).length && !has('force')) {
  console.error('目标目录已存在且非空：' + target + '\n确认要覆盖请加 --force');
  process.exit(3);
}
copyDir(SRC, target);

// 面板据此找到引擎（与 MCP/CLI 同一套 ops.js）
const marker = {
  scripts: SCRIPTS,
  version: VERSION,
  installedAt: new Date().toISOString(),
  source: SRC,
};
fs.writeFileSync(path.join(target, '.engine-path.json'), JSON.stringify(marker, null, 2));

console.log('已安装，重新加载编辑器扩展后点击状态栏「小程序调试」', target);
