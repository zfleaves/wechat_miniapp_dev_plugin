'use strict';

// 仅传输当前检查需要的函数，保留逻辑层支持的简单语法。
function readRuntime(kind, parts, collect, custom) {
  var needPage = kind !== 'globalOnly' && kind !== 'global' && kind !== 'appValue';
  var list = needPage && typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  var p = list[list.length - 1], a = (!needPage || kind === 'store') && typeof getApp === 'function' ? getApp() : null;
  var pageData = kind === 'data' || kind === 'page';
  var left = pageData ? 30000 : 1500, truncated = false;
  function pick(value) {
    for (var i = 0; i < parts.length; i++) {
      if (value == null) return undefined;
      value = value[parts[i]];
    }
    return value;
  }
  function copy(value, depth, stack) {
    if (value === undefined) return { __type: 'undefined' };
    if (typeof value === 'function') return { __type: 'function' };
    if (typeof value === 'bigint') return String(value);
    if (typeof value === 'string' && value.length > 4096) {
      truncated = true;
      return value.slice(0, 4096);
    }
    if (value === null || typeof value !== 'object') return value;
    if (Object.prototype.toString.call(value) === '[object Date]') return String(value.toISOString());
    if (kind === 'state' && Array.isArray(value) && value.length > 80) {
      var hash = 0, text = '';
      try { text = JSON.stringify(value); } catch (e) {}
      for (var j=0;j<text.length;j++) hash = ((hash << 5)-hash+text.charCodeAt(j))|0;
      return { length:value.length, version:hash, preview:copy(value.slice(0,5), depth, stack) };
    }
    if (stack.indexOf(value) >= 0) return { __type: 'circular' };
    if (depth === 0 || left <= 0) { truncated = true; return { __type: 'truncated' }; }
    var out = Array.isArray(value) ? [] : {};
    stack.push(value);
    var keys;
    try { keys = Object.keys(value); } catch (e) { stack.pop(); return { __type: 'unreadable' }; }
    for (var i = 0; i < keys.length; i++) {
      if (--left < 0 || i >= (pageData ? 5000 : 200)) { truncated = true; break; }
      var k = keys[i];
      if (k === '__proto__') continue;
      try {
        var child = value[k];
        if (typeof child !== 'function') out[k] = copy(child, depth - 1, stack);
      } catch (e) { out[k] = { __type: 'unreadable' }; }
    }
    stack.pop();
    return out;
  }
  function read(value) { return copy(value, pageData ? 96 : 10, []); }
  function fields(obj, skip, namesOnly) {
    var info = { keys: [], methods: [], attached: {} };
    var seen = [];
    for (var cur = obj, i = 0; cur && cur !== Object.prototype && i < 5; i++, cur = Object.getPrototypeOf(cur)) {
      Object.getOwnPropertyNames(cur).forEach(function(k) {
        if (k in Object.prototype || /^__|^nv_/.test(k) || seen.indexOf(k) >= 0) return;
        seen.push(k);
        try {
          var d = Object.getOwnPropertyDescriptor(cur, k);
          if (typeof d.value === 'function') info.methods.push(k);
          else {
            info.keys.push(k);
            if (!namesOnly && !i && k !== skip && k !== '__data__' && d.enumerable) info.attached[k] = d.get ? { __type: 'accessor' } : read(d.value);
          }
        } catch (e) {}
      });
    }
    return info;
  }
  var result, v;
  if (kind === 'state' || kind === 'fullState') {
    if (!p) throw Error('no current page');
    left = 100000;
    pageData = true;
    result = collect(p, read);
    result.truncated = truncated;
    return result;
  }
  if (kind === 'methods' || kind === 'instance' || kind === 'page' || kind === 'data') {
    if (!p) throw new Error('no current page');
    var route = p.route || p.__route__ || null;
    if (kind === 'methods') return { route: route, methods: fields(p, 'data', true).methods };
    if (kind === 'instance' && parts.length) {
      v = pick(p);
      return { route: route, value: read(v), undefined: v === undefined, truncated: truncated };
    }
    if (kind === 'instance') {
      result = fields(p, 'data');
      result.route = route;
      result.truncated = truncated;
      return result;
    }
    var data = p.data, source = 'Page.data';
    if (data === undefined) { data = p.__data__; source = 'Page.__data__'; }
    if (data === undefined && p.$vm) { data = p.$vm.$data; source = 'Page.$vm.$data'; }
    v = pick(data);
    result = { route: route, source: source, data: v === undefined ? null : read(v), undefined: v === undefined };
    if (kind === 'page') {
      pageData = false;
      left = 1500;
      var meta = fields(p, 'data');
      result.attached = meta.attached;
      result.methods = meta.methods;
      result.keys = meta.keys;
    }
  } else if (kind === 'store') {
    result = collect(p, a, read, pick, custom);
  } else if (kind === 'global' && !parts.length) {
    result = fields(a, 'globalData');
    result.app = result.attached;
    delete result.attached;
    result.globalData = read(a ? a.globalData : undefined);
  } else {
    v = pick(kind === 'global' || kind === 'globalOnly' ? a && a.globalData : a);
    result = { value: read(v), undefined: v === undefined };
  }
  result.truncated = truncated;
  return result;
}

function findStores(p, a, read, pick, custom) {
  var found = [], seen = [];
  function add(path, store) {
    if (seen.length >= 32 || store == null || seen.indexOf(store) >= 0) return;
    seen.push(store);
    var value = store, source = path;
    try {
      if (typeof store.getState === 'function') { value = store.getState(); source += '.getState()'; }
      else if (store._s && typeof store._s.forEach === 'function') {
        store._s.forEach(function(s, id) { add(path + '._s[' + id + ']', s); });
        return;
      }
      else if (store.$state !== undefined) { value = store.$state; source += '.$state'; }
      else if (store.state !== undefined) { value = store.state; source += '.state'; }
      found.push({ path: path, source: source, value: read(pick(value)) });
    } catch (e) { found.push({ path: path, error: String(e.message || e) }); }
  }
  if (custom) {
    var v = custom();
    if (v == null) return { value: read(pick(v)), candidates: [] };
    add('expression', v);
    return { value: found.length ? found[0].value : read(v), candidates: found };
  }
  var roots = { app: a, page: p };
  ['app.globalData', 'page.data', 'app.$app', 'app.$vm', 'page.$vm', 'page.$scope'].forEach(function(key) {
    var pair = key.split('.');
    try { roots[key] = roots[pair[0]] && roots[pair[0]][pair[1]]; } catch (e) {}
  });
  if (typeof globalThis === 'object') roots.globalThis = globalThis;
  Object.keys(roots).forEach(function(name) {
    var root = roots[name];
    if (!root) return;
    var keys;
    try { keys = Object.getOwnPropertyNames(root); } catch (e) { return; }
    ['store', '$store', '$pinia'].filter(function(k) { return keys.indexOf(k) < 0; }).concat(keys).forEach(function(k) {
      if (!/(store$|^store|redux|mobx|pinia|zustand|vuex|^models?$)/i.test(k)) return;
      try {
        var s = root[k];
        if (s && (typeof s === 'object' || typeof s.getState === 'function')) add(name + '.' + k, s);
      } catch (e) {}
    });
  });
  return { candidates: found };
}

function expression(kind, path, custom) {
  const parts = path ? String(path).replace(/^\./, '').replace(/\[(\d+)\]/g, '.$1').split('.') : [];
  if (parts.some(k => !k || /^(?:__proto__|prototype|constructor)$/.test(k) || /[()[\]]/.test(k))) throw new Error('需要字段点路径，如 list.0.name');
  const fn = custom ? 'function(){return (' + custom + ')}' : 'null';
  const stores = kind === 'state' || kind === 'fullState' ? require('./page-state').toString() : kind === 'store' ? findStores.toString() : 'null';
  return '(' + readRuntime.toString() + ')(' + JSON.stringify(kind) + ',' + JSON.stringify(parts) + ',' + stores + ',' + fn + ')';
}

module.exports = { expression };
