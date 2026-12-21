'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { expression } = require('../plugin/tools/wx-devtool/scripts/inspect');
const read = (p, a, kind, path, expr) => new Function('getCurrentPages', 'getApp',
  'return ' + expression(kind, path, expr))(() => [p], () => a);

test('native / prototype methods and targeted reads avoid unrelated getters', () => {
  const page = Object.assign(Object.create({ onLoad() {} }), { save(){}, items: [{id: 3}] });
  Object.defineProperty(page, 'data', { get(){ throw Error('unexpected data'); } });
  assert.deepEqual(read(page, {}, 'methods').methods.sort(), ['onLoad','save']);
  assert.equal(read(page, {}, 'instance', 'items[0].id').value, 3);
  assert.equal(read(page, { globalData: { ok: false } }, 'globalOnly', 'ok').value, false);
  assert.throws(() => expression('data', 'constructor.name'));
});
test('Taro render data / uni-app Vue / circular references', () => {
  const page = { data: {root: {cn: [1]}}, flag: 0 };
  const r = read(page, {}, 'page');
  assert.equal(r.data.root.cn[0], 1);
  assert.equal(r.attached.flag, 0);
  assert(!('data' in r.attached));
  const data = { n: 1 };
  data.self = data;
  assert.equal(read({$vm:{$data:data}}, {}, 'data').data.self.__type, 'circular');
  assert.equal(read({__data__: {x:2}}, {}, 'data', 'x').data, 2);
});
test('Redux / Zustand / Vuex / Pinia / MobX and explicit paths', () => {
  const app = { store: { getState: () => ({n:1}) }, mobxStore: {n:2} };
  const page = { $vm: { $store:{state:{n:3}}, $pinia:{state:{}, _s:new Map([['a',{$state:{n:4}}]])} },
    zustand: Object.assign(()=>{}, {getState:()=>({n:5})}) };
  const stores = read(page, app, 'store', 'n').candidates;
  assert.deepEqual(stores.map(x => x.value).sort(), [1,2,3,4,5]);
  assert.equal(read(page, app, 'store', 'n', 'getApp().store').value, 1);
  assert.equal(read({}, {}, 'store').candidates.length, 0);
});

test('deep page data and native tap events', () => {
  const data = {root: {}};
  let n = data.root;
  for (let i = 0; i < 20; i++) { n.cn = [{}]; n = n.cn[0]; }
  assert.deepEqual(read({data}, {}, 'data').data, data);
  const { targets } = require('../plugin/tools/wx-devtool/scripts/targets');
  const list = targets('<view id="x">选择</view><view style="display:none"><button id="y"/></view>', '<view id="x" bind:tap="choose" />');
  assert.equal(list.length, 1);
  assert.equal(list[0].handler, 'choose');
});
