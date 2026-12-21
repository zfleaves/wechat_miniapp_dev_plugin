'use strict';
// 这段函数在小程序逻辑层运行。只读取当前页已挂载的状态，不从样式、节点文案反推变量。
function inspectState(p, read) {
  var result = {route:p.route || p.__route__, data:{}, props:{}, components:{}};
  var data = p.data || p.__data__ || {};
  var tree = data.root && Array.isArray(data.root.cn) && data.root.cn.some(function(n){return n && n.nn !== undefined;});
  function fields(value, skip) {
    var out = {};
    Object.keys(value || {}).forEach(function(k) {
      if (skip.test(k) || k === '__proto__') return;
      try {
        var v = value[k];
        if (v !== undefined && typeof v !== 'function' && !(v && v.$$typeof)) out[k] = read(v);
      } catch (e) {}
    });
    return out;
  }
  result.data = fields(data, tree ? /^(root|__webviewId__)$/ : /^__webviewId__$/);
  var vm = p.$vm;
  if (vm && vm.$data) result.vmData = fields(vm.$data,/^__/);
  var props = p.props || p.$props || (vm && vm.$props) || p.properties;
  if (props && props !== data) result.props = fields(props, /^__/);
  else result.propsNote = props === data ? 'properties 与 data 指向同一对象' : '未暴露独立 props';
  if (p.state && p.state !== data) result.state = fields(p.state,/^__/);
  result.source = 'Page';
  if (!tree || !p.$taroPath) return result;

  function runtime() {
    var w = wx.webpackJsonp;
    if (!Array.isArray(w)) return;
    if (w.__wxDevtoolRuntime) return w.__wxDevtoolRuntime;
    var mod, req;
    for (var i=0; i<w.length && !mod; i++) {
      mod = Object.keys(w[i][1] || {}).find(function(k){ return /\/@tarojs\/runtime\/dist\/runtime(\.esm)?\.js$/.test(k); });
    }
    if (!mod) return;
    // webpack 5 的运行时回调只取已加载的 Taro runtime，移除临时队列项。
    var marker = [['wx-devtool-state-' + Date.now()],{},function(r){req=r;}];
    try { w.push(marker); } finally { if (w[w.length-1] === marker) w.pop(); }
    if (!req) return;
    var rt = req(mod);
    Object.defineProperty(w,'__wxDevtoolRuntime',{value:rt,configurable:true});
    return rt;
  }

  var names = Object.create(null), visited = 0;
  function walk(fiber,depth) {
    if (!fiber || depth>80 || ++visited>1800) return;
    if (typeof fiber.type === 'function') {
      var name = fiber.type.displayName || fiber.type.name || 'Component';
      names[name]=(names[name] || 0)+1;
      if (names[name]>1) name += '#' + names[name];
      var props = fields(fiber.memoizedProps,/^(children|tid|forwardedRef|reactReduxForwardedRef|ref|__.*)$/);
      var state = {};
      if (fiber.tag === 1) state = fields(fiber.memoizedState,/^__/);
      else {
        var hook = fiber.memoizedState;
        for (var i=0;hook && i<80;hook=hook.next,i++) {
          var value=hook.memoizedState;
          if (hook.queue && typeof hook.queue.dispatch === 'function') {
            if (value !== undefined && typeof value !== 'function') state['hook['+i+']']=read(value);
          } else if (hook.queue && typeof hook.queue.getSnapshot === 'function') {
            state['store['+i+']']=read(value);
          }
        }
      }
      if ((Object.keys(props).length || Object.keys(state).length) && name!=='__proto__')
        result.components[name]={data:state,props:props};
    }
    for(var child=fiber.child;child && visited<=1800;child=child.sibling) walk(child,depth+1);
  }
  try {
    var rt=runtime(), node=rt && rt.document.getElementById(p.$taroPath);
    var key=Object.keys(node||{}).find(function(k){return k.indexOf('__reactFiber$')===0;});
    var root=node && node[key];
    if(root) {
      var top=root;
      while(top.return) top=top.return;
      if (top.stateNode && top.stateNode.current !== top && root.alternate) root=root.alternate;
      walk(root,0);
      result.source='Page + React';
    }
  } catch (e) { result.note='当前运行时无法读取组件数据'; }
  if (!Object.keys(result.components).length) result.note='页面只暴露了渲染树，未找到可读取的组件状态';
  return result;
}
module.exports = inspectState;
