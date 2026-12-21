'use strict';
const fs = require('fs');
const path = require('path');

function attribute(attrs, key) {
  const m = new RegExp('(?:^|\\s)' + key + '\\s*=\\s*([\\x22\\x27])([\\s\\S]*?)\\1', 'i').exec(attrs);
  return m && m[2];
}
const tap = attrs => attribute(attrs, '(?:capture-)?(?:bind|catch|mut-bind):?tap');
const tags = /<(\/?)([\w:-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

function markup(project, route) {
  if (!project || !route || !/^[\w/-]+$/.test(route)) return '';
  let root = project;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(project, 'project.config.json'), 'utf8'));
    root = path.resolve(project, cfg.miniprogramRoot || '.');
  } catch { /* 编译输出目录 */ }
  const seen = new Set();
  function read(file) {
    const relative = path.relative(project, file);
    if (relative.startsWith('..') || path.isAbsolute(relative) || seen.has(file) ||
        seen.size > 16 || !file.endsWith('.wxml')) return '';
    seen.add(file);
    try {
      const source = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      const parts = [source];
      for (const m of source.matchAll(/<(?:import|include)\s+[^>]*src=["']([^"']+)["']/g)) {
        parts.push(read(m[1].startsWith('/') ? path.join(root, m[1]) : path.resolve(path.dirname(file), m[1])));
      }
      return parts.join('\n');
    } catch { return ''; }
  }
  return read(path.join(root, route + '.wxml')) + '\n' + read(path.join(root, 'base.wxml'));
}

function targets(html, source, data) {
  // 先匹配实际事件属性，再对照静态 WXML。动态模板仅作候选。
  const fixed = new Map(), templates = new Map(), bySid = new Map();
  for (const [, closing, tag, attrs] of source.matchAll(tags)) {
    if (closing || !tap(attrs)) continue;
    for (const key of ['id','class']) {
      const val = attribute(attrs, key);
      if (!val || val.includes('{{')) continue;
      const id = [tag,key,val].join(':');
      fixed.set(id, fixed.has(id) ? null : tap(attrs));
    }
  }
  for (const m of source.matchAll(/<template\s+name=["']tmpl_\d+_(\w+)["']>\s*<([\w-]+)([^>]*)>/g)) {
    const handler = tap(m[3]);
    if (handler) templates.set(m[1] + ':' + m[2], handler);
  }
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.sid) bySid.set(node.sid, node.nn);
    if (Array.isArray(node.cn)) node.cn.forEach(visit);
  }
  visit(data && data.root);
  const rows = [], stack = [], counts = new Map();
  let last = 0;
  for (const m of html.matchAll(tags)) {
    const text = html.slice(last,m.index).trim();
    if (text) for (const parent of stack) parent.text = (parent.text + text).slice(0,64);
    last = m.index + m[0].length;
    const [, closing, tag, attrs] = m;
    if (closing) { stack.pop(); continue; }
    const id = attribute(attrs,'id'), cls = attribute(attrs,'class') || '';
    const sid = attribute(attrs,'data-sid') || id;
    const style = attribute(attrs,'style') || '';
    const hidden = stack.some(p => p.hidden) || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)
      || /\s(?:hidden|disabled)(?=\s|$|=["'](?:true|1|hidden|disabled)["'])/.test(attrs);
    const row = { tag, text:'', hidden, class:cls };
    if (!/\/\s*$/.test(attrs)) stack.push(row);
    const css = cls.split(/\s+/).find(v => /^[\w-]+$/.test(v));
    const selector = id && /^[\w-]+$/.test(id) ? '#' + id : css ? '.' + css : tag;
    counts.set(selector, (counts.get(selector) || 0) + 1);
    if (hidden) continue;
    const direct = tap(attrs);
    const exact = id && fixed.get([tag,'id',id].join(':'));
    const handler = direct || exact || fixed.get([tag,'class',cls].join(':')) || templates.get(bySid.get(sid) + ':' + tag);
    const native = /^(button|navigator|checkbox|radio|switch|picker)$/.test(tag);
    if (!handler && !native && !/(btn|button|clickable|tabbar|link)/i.test(cls)) continue;
    const evidence = direct ? '运行时绑定' : exact ? 'WXML 同 ID 绑定' : handler ? '模板候选' : native ? '原生控件' : '样式候选';
    rows.push(Object.assign(row, { selector, handler, evidence }));
  }
  return rows.filter(r => counts.get(r.selector) === 1);
}
module.exports = { markup, targets };
