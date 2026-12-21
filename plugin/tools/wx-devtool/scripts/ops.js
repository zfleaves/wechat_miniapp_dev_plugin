// ops.js — 运行时操作集合（MCP 工具与 CLI 共用，全部返回可 JSON 序列化的普通对象）
'use strict';
const fs = require('fs');
const path = require('path');
const platform = require('./platform');
const devtool = require('./devtool');
const automator = require('./automator');
const ideMcp = require('./ide-mcp');

/** 当前项目根（官方 MCP 的工具都要 project 参数） */
const projectRoot = () => {
  const pr = platform.findProjectRoot(platform.readConfig().project || platform.callerDirectory());
  return pr ? pr.root : null;
};

let cachedProject = null;
/** 解析 project：配置/上溯 → 官方 project_list → 缓存并回写本机配置 */
async function resolveProject() {
  const local = projectRoot();
  if (local) return local;
  if (cachedProject) return cachedProject;
  try {
    const list = await ideMcp.callTool('project_list', {});
    const items = (list && (list.projects || list.list || list.items)) || [];
    const first = items.find((x) => x && (x.path || x.projectPath || x.projectpath)) || {};
    cachedProject = first.path || first.projectPath || first.projectpath || null;
    if (cachedProject) platform.writeConfig({ project: cachedProject });
  } catch (e) { /* 拿不到就保持 null */ }
  return cachedProject;
}

const ideCall = async (name, args, opts) => {
  const project = await resolveProject();
  if (!project) throw new Error('拿不到当前项目路径（官方工具需要 project）：先 `node cli.js init --project <小程序根>`');
  const full = Object.assign({ project }, args);
  return ideMcp.callTool(name, full, opts);
};

/** 后台操作只连接已有通道，不自动开窗口。 */
const automatorReady = async () => {
  try { await devtool.getConnection(); return true; } catch { return false; }
};

const tryCall = async (fn, fb) => {
  try { return await fn(); } catch (e) { return fb; }
};

const inspector = require('./inspect');
async function runtimeInspect(kind, path, expression) {
  const response = await evaluate({ code: inspector.expression(kind, path, expression) });
  if (!response.result || typeof response.result !== 'object') throw new Error('IDE 未返回实例信息');
  return { via: response.via || 'automator', result: response.result };
}

async function pageInspect({ selector, structure = true, part = 'all', path } = {}) {
  if (!['all', 'structure', 'methods', 'instance', 'data'].includes(part)) throw new Error('无效的 part');
  if (part === 'data') return pageData({ path });
  if (part === 'methods' || part === 'instance') {
    const { via, result } = await runtimeInspect(part, path);
    return { via, route: result.route, pageInstance: result };
  }
  async function render() {
    if (!structure && part === 'all') return { renderedStructure: null, structureStatus: 'skipped' };
    for (const target of (selector ? [selector] : ['*', 'page', 'view'])) {
      const r = await outerHtml({ selector: target });
      if (r.html) return { renderedStructure: r.html, renderedStructureVia: r.via,
        selector: target, structureStatus: target === '*' ? 'root' : 'subtree' };
    }
    return { renderedStructure: null, structureStatus: 'unavailable' };
  }
  if (part === 'structure') {
    const value = await render();
    return { via: value.renderedStructureVia, ...value };
  }
  const [instance, rendered] = await Promise.all([runtimeInspect('page', path), render()]);
  const { data, ...pageInstance } = instance.result;
  return { via: instance.via, route: pageInstance.route, pageInstance, frameworkData: data, ...rendered };
}

async function globalData({ path, only } = {}) {
  const r = await runtimeInspect(only ? 'globalOnly' : 'global', path);
  if (!path && !only) return r;
  return { via: r.via, path, result: r.result.value, undefined: r.result.undefined, truncated: r.result.truncated };
}
function store({ expression, path } = {}) { return runtimeInspect('store', path, expression); }

const currentPage = async (mp) => {
  const p = await mp.currentPage();
  if (!p) throw new Error('当前没有打开的页面（开发者工具里项目是否已加载？）');
  return p;
};

/** 环境状态：CLI 探测 / 项目根 / 端口 / 是否已连通 */
async function status() {
  const cfg = platform.readConfig();
  const cli = platform.findCli();
  const pr = platform.findProjectRoot(cfg.project || platform.callerDirectory());
  const port = Number(cfg.port) || devtool.DEFAULT_PORT;
  let connected = false;
  let pages = null;
  try {
    const { miniProgram: mp } = await devtool.getConnection();
    pages = (await mp.pageStack()).map((p) => p.path);
    connected = true;
  } catch (e) { /* 未连接不算错误，由 connected:false 表达 */ }
  return { artifacts: platform.artifactInfo(pr ? pr.root : platform.callerDirectory()), cli: cli || null, cliCandidates: platform.cliCandidates(), project: pr, port, connected, pages, configFile: platform.CONFIG_FILE };
}

/** 页面栈（当前页标 current） */
async function pages() {
  const direct = await automatorReady();
  let list;
  if (direct) {
    const { miniProgram } = await devtool.getConnection();
    list = await miniProgram.pageStack();
    if (!list.length) {
      const cur = await tryCall(() => miniProgram.currentPage(), null);
      if (cur && cur.path) list = [cur];
    }
  } else {
    const r = await ideCall('automation_runtime_info', { action: 'pageStack' });
    const stack = r && (r.result || r);
    list = Array.isArray(stack) ? stack : stack && (stack.pageStack || stack.pages);
  }
  if (direct && Array.isArray(list) && !list.length) {
    devtool.closeConnection();
    throw new Error('Connection closed: 页面栈为空');
  }
  if (!Array.isArray(list)) throw new Error('无效的页面栈');
  return {
    via: direct ? 'automator' : 'ide-mcp',
    pages: list.map((p, i) => ({ path: p.path || p.route, query: p.query || null, current: i === list.length - 1 })),
  };
}

/** 当前页 data（可传点路径取子字段） */
async function pageData({ path, view = 'state' } = {}) {
  const r = await runtimeInspect(view === 'raw' || path ? 'data' : view === 'full' ? 'fullState' : 'state', path);
  return { via: r.via, ...r.result };
}

/** 元素查询：WXML 选择器（同小程序 querySelector 语法）→ 命中节点的 wxml / 位置 / 尺寸 / 文本。
 *  `outer: true` 时额外返回 `outerWxml`（**整段子树**）—— 用于按文案/id 定位同 class 的多个节点。 */
async function axml({ selector, outer } = {}) {
  if (!selector) throw new Error('需要 selector（WXML 选择器，如 ".btn-primary" 或 "#id"）');
  if (!(await automatorReady())) {
    const all = await tryCall(() => ideCall('automation_page_action', { action: 'querySelectorAll', selector }), null);
    const els = (all && (all.elements || all.result)) || [];
    const one = async (action) => {
      const r = await tryCall(() => ideCall('automation_element_action', { action, selector }), null);
      let v = r && r.result !== undefined ? r.result : r;
      if (v && typeof v === 'object' && 'success' in v) { v = Object.assign({}, v); delete v.success; }   // 去掉官方包装字段
      return v;
    };
    const nodes = els.slice(0, 30).map((el) => ({ elementId: el && el.elementId }));
    const first = {
      wxml: await one('wxml'), offset: await one('offset'), size: await one('size'), text: await one('text'),
    };
    if (outer) first.outerWxml = await one('outerWxml');
    return { via: 'ide-mcp', selector, matched: els.length, nodes, first };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const els = await page.$$(selector);
  const nodes = [];
  for (const el of els.slice(0, 30)) {
    nodes.push({
      wxml: await tryCall(() => el.wxml(), null),
      offset: await tryCall(() => el.offset(), null),
      size: await tryCall(() => el.size(), null),
      text: await tryCall(() => el.text(), null),
    });
  }
  return { route: page.path, selector, matched: els.length, nodes };
}

/** 读单个元素的摘要（官方通道：wxml + offset + size；3 次调用，注意 60 次/分钟限流） */
async function elementInfo(selector) {
  const one = async (action) => {
    const r = await tryCall(() => ideCall('automation_element_action', { action, selector }), null);
    if (!r) return null;
    let v = r && r.result !== undefined ? r.result : r;
    if (v && typeof v === 'object' && 'success' in v) { v = Object.assign({}, v); delete v.success; }
    return v;
  };
  const [wxml, offset, size] = [await one('wxml'), await one('offset'), await one('size')];
  const cls = typeof wxml === 'string' ? ((wxml.match(/class="([^"]*)"/) || [])[1] || null) : null;
  const text = typeof wxml === 'string'
    ? String(wxml.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 60) || null
    : null;
  const o = offset || {};
  const s = size || {};
  return {
    selector, class: cls, text,
    x: o.left !== undefined ? Math.round(o.left) : null,
    y: o.top !== undefined ? Math.round(o.top) : null,
    w: s.width !== undefined ? Math.round(s.width) : null,
    h: s.height !== undefined ? Math.round(s.height) : null,
    center: (o.left !== undefined && s.width !== undefined)
      ? { x: Math.round(o.left + s.width / 2), y: Math.round(o.top + s.height / 2) } : null,
  };
}

/** 枚举页面上可点击的元素（对齐支付宝版 domSnapshot）：选择器 → 命中列表 → 逐个取 文本/矩形/中心点。
 *  官方通道没有"一次拿全 DOM + rect"的接口，只能逐个取；因此 limit 默认 8（每个元素 3 次调用，60 次/分钟限流），
 *  并在元素之间留间隔。返回的 center 可直接喂给 tap({x,y})。 */
async function elements({ bindings, selector = 'button, [class*="btn"], [class*="item"], [class*="tab"]', limit = 8, gapMs = 350 } = {}) {
  if (bindings) {
    const { markup, targets } = require('./targets');
    const [page, structure] = await Promise.all([pageData({view:'raw'}), pageInspect({ part: 'structure' })]);
    const source = markup(projectRoot(), page.route);
    const nodes = targets(structure.renderedStructure || '', source, page.data);
    return { via: page.via, route: page.route, count: nodes.length, nodes };
  }
  if (await automatorReady()) {
    const { miniProgram: mp } = await devtool.getConnection();
    const page = await currentPage(mp);
    const list = [];
    for (const sel of String(selector).split(',').map((s) => s.trim()).filter(Boolean)) {
      const els = await tryCall(() => page.$$(sel), []);
      for (const el of els.slice(0, limit)) {
        list.push({
          selector: sel,
          text: await tryCall(() => el.text(), null),
          offset: await tryCall(() => el.offset(), null),
          size: await tryCall(() => el.size(), null),
        });
      }
      if (list.length >= limit) break;
    }
    return { via: 'automator', route: page.path, selector, count: list.length, items: list.slice(0, limit) };
  }

  const groups = [];
  let total = 0;
  for (const sel of String(selector).split(',').map((s) => s.trim()).filter(Boolean)) {
    const r = await tryCall(() => ideCall('automation_page_action', { action: 'querySelectorAll', selector: sel }), null);
    const hits = (r && (r.elements || r.result)) || [];
    if (!hits.length) continue;
    const items = [];
    for (const h of hits.slice(0, limit)) {
      const tag = h && h.tagName ? h.tagName : null;
      // 官方 selectors 只回 elementId，不能直接再用；能用的稳定定位是「选择器 + 坐标」
      const first = await elementInfo(sel);
      items.push(Object.assign({ tag }, first));
      total += 1;
      if (items.length >= limit) break;
      await new Promise((x) => setTimeout(x, gapMs));
    }
    groups.push({ selector: sel, hits: hits.length, items });
    if (total >= limit) break;
  }
  return { via: 'ide-mcp', selector, count: total, groups, note: '官方通道：同选择器多个命中项共用首个的矩形，按坐标点第 N 个请用 center 微调或换更精确的选择器' };
}

/** 当前页原始信息（含 pageId）——重启/重载后 pageId 必然变化，用它判定"真的重载了" */
async function currentPageRaw() {
  if (!(await automatorReady())) {
    const r = await ideCall('automation_runtime_info', { action: 'currentPage' });
    return { via: 'ide-mcp', currentPage: (r && r.currentPage) || null };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  return { via: 'automator', currentPage: { path: page.path, pageId: page.id } };
}

/** 等页面重载完成：轮询 currentPage.pageId，直到与旧值不同（= 小程序已重启/重新渲染）。
 *  比"等 markup 稳定"可靠：Taro 每次重渲染节点 id 都会变，比对 markup 永远不会稳定。 */
async function waitReload({ prevPageId, timeoutMs = 20000 } = {}) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await currentPageRaw();
      const cp = r.currentPage || {};
      last = { path: cp.path, pageId: cp.pageId };
      if (cp.path && cp.pageId != null && cp.pageId !== prevPageId) {
        return { ok: true, waitedMs: Date.now() - t0, via: 'pageId', ...last };
      }
    } catch (e) { /* 重启中，接口可能短暂不可用 */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return { ok: false, waitedMs: Date.now() - t0, via: 'pageId', ...(last || {}) };
}

/** 元素是否存在（**单次调用**，等价官方 waitForSelector 的判据）。
 *  `axml` 要 4~5 次调用，在 60 次/分钟限流下做轮询太贵；只要"有没有"就用这个。 */
async function exists({ selector } = {}) {
  if (!selector) throw new Error('需要 selector');
  if (await automatorReady()) {
    const { miniProgram: mp } = await devtool.getConnection();
    const page = await currentPage(mp);
    const els = await page.$$(selector);
    return { selector, matched: (els || []).length };
  }
  const r = await ideCall('automation_page_action', { action: 'querySelectorAll', selector });
  const matches = r && (r.elements || r.result);
  if (!Array.isArray(matches)) throw new Error('IDE 未返回有效的元素列表');
  const n = matches.length;
  return { via: 'ide-mcp', selector, matched: n };
}

/** 只读元素子树 markup（**单次调用**，省限流额度）。
 *  对比用：`axml({outer:true})` 要 5 次调用，在 60 次/分钟限流下做轮询太贵。 */
async function outerHtml({ selector } = {}) {
  if (!selector) throw new Error('需要 selector');
  if (await automatorReady()) {
    const { miniProgram: mp } = await devtool.getConnection();
    const page = await currentPage(mp);
    const el = await page.$(selector);
    // 必须用 outerWxml()：wxml() 只有元素自身、不含子节点的 id 与内联 style（activeIndex 靠 style 判断）
    return { via: 'automator', selector, html: el ? await el.outerWxml() : null };
  }
  const r = await ideCall('automation_element_action', { action: 'outerWxml', selector });
  let v = r && r.result !== undefined ? r.result : r;
  if (v && typeof v === 'object' && 'success' in v) { v = Object.assign({}, v); delete v.success; }
  return { via: 'ide-mcp', selector, html: typeof v === 'string' ? v : (v && v.html) || null };
}

/** 解析容器 markup，取出**直接子节点**的某个内联样式值（默认 display）。
 *  为什么要它：像「同一容器内几个分支靠 display:block/none 切换」这种结构，
 *  读 display 就是**精确**的"当前处于第几个状态"判据（比"结构变了没"这种模糊比对准且快）。 */
function directChildStyles(html, prop = 'display') {
  if (typeof html !== 'string') return [];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const out = [];
  let depth = 0;
  let m = null;
  while ((m = re.exec(html))) {
    const attrs = m[3] || '';
    if (m[1] === '/') { depth = Math.max(0, depth - 1); continue; }
    if (/\/$/.test(attrs.trim())) {           // 自闭合
      if (depth === 1) out.push(attrs);
      continue;
    }
    depth += 1;
    if (depth === 2) out.push(attrs);         // 根(root, depth1) 的直接子节点
  }
  return out.map((a) => {
    const style = (a.match(/style="([^"]*)"/) || [])[1] || '';
    const mm = style.match(new RegExp(prop + '\\s*:\\s*([^;"]+)'));
    return mm ? mm[1].trim() : null;
  });
}

/** 当前「第几个分支在显示」：读容器直接子节点的 display，返回 display==='block' 的序号（从 0 起）。
 *  单次调用，适合轮询。 */
async function activeIndex({ container, prop = 'display', value = 'block' } = {}) {
  if (!container) throw new Error('需要 container（容器选择器）');
  const r = await outerHtml({ selector: container });
  const values = directChildStyles(r.html || '', prop);
  return { via: r.via, container, values, activeIndex: values.findIndex((v) => v === value) };
}

/** 在整段 WXML 里按可见文案找最深的那个节点，返回它的 id → 可用 `#id` 精确定位。
 *  为什么要它：微信的选择器引擎**不支持 `:nth-child`**（多个同 class 节点只能点中第 1 个），
 *  而同页出现「用户协议 / 隐私政策」这类同 class 的兄弟节点时，只能靠文案区分（等价支付宝版的 `text=` 兜底）。 */
function findNodeByText(html, text) {
  const want = String(text).trim();
  if (!want || typeof html !== 'string') return null;
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack = [];
  const done = [];
  let m = null, last = 0;
  while ((m = re.exec(html))) {
    const between = html.slice(last, m.index).replace(/&nbsp;|&amp;|&lt;|&gt;/g, ' ').trim();
    if (between && stack.length) stack[stack.length - 1].text += between;
    last = re.lastIndex;
    const tag = m[2], attrs = m[3] || '', selfClose = /\/$/.test(attrs.trim());
    if (m[1] === '/') { const t = stack.pop(); if (t) done.push(t); }
    else if (!selfClose && !/^(image|input|textarea)$/i.test(tag)) stack.push({ tag, attrs, text: '' });
  }
  const hits = done.filter((n) => n.text.indexOf(want) >= 0);
  if (!hits.length) return null;
  hits.sort((a, b) => a.text.length - b.text.length);          // 文本最短者 = 最深的那个节点
  const best = hits[0];
  const id = (best.attrs.match(/id="([^"]*)"/) || [])[1] || null;
  const cls = (best.attrs.match(/class="([^"]*)"/) || [])[1] || null;
  return {
    selector: id ? '#' + id : null, id, class: cls, tag: best.tag,
    text: best.text.replace(/\s+/g, ' ').trim().slice(0, 80),
  };
}

/** 按「容器内第 N 个匹配节点」定位：读容器子树 → 按 class 片段（可选 tag）筛出同层节点 → 取第 index 个的 id。
 *  为什么要它：微信选择器不支持 `:nth-child`，底部 tabbar 这类「同 class、无文案、靠顺序区分」的节点只能这样定位。 */
async function elementByIndex({ selector, child = '', tag = '', index = 1 } = {}) {
  if (!selector) throw new Error('需要 selector（容器选择器）');
  const r = await axml({ selector, outer: true });
  const html = (r.first && (r.first.outerWxml || r.first.wxml)) || '';
  const found = listNodes(html).filter((n) => {
    if (tag && String(n.tag).toLowerCase() !== String(tag).toLowerCase()) return false;
    if (child && String(n.class || '').indexOf(child) < 0) return false;
    return true;
  });
  const pick = found[Number(index) - 1];
  return Object.assign(
    { via: 'ide-mcp', container: selector, child, tag, index, count: found.length },
    pick ? { selector: '#' + pick.id, id: pick.id, class: pick.class, nodeText: pick.text } : { error: '没有第 ' + index + ' 个匹配节点' }
  );
}

/** 列出 WXML 里所有带 id 的节点（顺序 = 文档顺序） */
function listNodes(html) {
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack = [];
  const done = [];
  let m = null, last = 0;
  while ((m = re.exec(html))) {
    const between = html.slice(last, m.index).replace(/&nbsp;|&amp;|&lt;|&gt;/g, ' ').trim();
    if (between && stack.length) stack[stack.length - 1].text += between;
    last = re.lastIndex;
    const t = m[2], attrs = m[3] || '', selfClose = /\/$/.test(attrs.trim());
    if (m[1] === '/') { const top = stack.pop(); if (top) done.push(top); }
    else if (selfClose) {
      // 自闭合节点（<image> / <input> 等）也要进候选：小程序里点击回调常直接挂在这些节点上
      done.push({
        tag: t,
        attrs,
        id: (attrs.match(/id="([^"]*)"/) || [])[1] || null,
        class: (attrs.match(/class="([^"]*)"/) || [])[1] || null,
        text: '',
      });
    } else {
      stack.push({
        tag: t,
        attrs,
        id: (attrs.match(/id="([^"]*)"/) || [])[1] || null,
        class: (attrs.match(/class="([^"]*)"/) || [])[1] || null,
        text: '',
      });
    }
  }
  return done.filter((n) => n.id).map((n) => ({
    tag: n.tag, id: n.id, class: n.class, text: n.text.replace(/\s+/g, ' ').trim().slice(0, 40),
  }));
}

/** 按文案定位元素：传容器选择器 + 文案 → 读容器整段子树 → 返回 `#id` 选择器（可直接喂 tap） */
async function elementByText({ selector, text } = {}) {
  if (!selector || !text) throw new Error('需要 selector（容器选择器）与 text（可见文案）');
  const r = await axml({ selector, outer: true });
  const html = (r.first && (r.first.outerWxml || r.first.wxml)) || '';
  const hit = findNodeByText(html, text);
  return Object.assign({ via: 'ide-mcp', container: selector, matched: r.matched, htmlLen: html.length }, hit || { error: '容器子树里没找到该文案' });
}

/** 点击元素（触发真实 tap 事件链）。
 *  两种定位：① `selector` 点中该元素（官方通道只点第 1 个匹配项）；② `x,y` 视口 CSS 坐标直接点
 *  （官方接口的坐标模式，`{mode:'coordinate'}`；用于点同一选择器的第 N 个、或页面上没有稳定选择器的控件）。
 *  官方通道额外支持：`wait`（操作前固定等待秒）/`waitForSelector`（等选择器出现）/`longpress`（长按）。 */
async function tap({ selector, x, y, wait, waitForSelector, longpress, text, index, child, tag, detail } = {}) {
  const byXY = x !== undefined && y !== undefined;
  if (!selector && !byXY) throw new Error('需要 selector 或 x,y');
  // text/index 的解析要分通道做：automator 用元素数组直接点（不需要 id）；MCP 才需要 outerWxml 取 #id
  const useAutomator = !byXY && !longpress && await automatorReady();
  let resolvedBy = null;
  if (!useAutomator) {
    if (text && selector) {
      const hit = await elementByText({ selector, text });
      if (!hit.selector) throw new Error('按文案未定位到元素：' + text + '（' + (hit.error || '') + '）');
      resolvedBy = { by: 'text', text, selector: hit.selector, class: hit.class, nodeText: hit.text };
      selector = hit.selector;
    } else if (index && selector) {
      const hit = await elementByIndex({ selector, child, tag, index });
      if (!hit.selector) throw new Error('按序号未定位到元素：第 ' + index + ' 个（' + (hit.error || '') + '）');
      resolvedBy = { by: 'index', index, selector: hit.selector, class: hit.class, count: hit.count };
      selector = hit.selector;
    }
  }
  const extra = {};
  if (wait !== undefined && wait !== null) extra.wait = Math.max(0, Math.min(10, Number(wait)));
  if (waitForSelector) extra.waitForSelector = String(waitForSelector);
  if (useAutomator) {
    const { miniProgram: mp } = await devtool.getConnection();
    const page = await currentPage(mp);
    if (extra.wait) await page.waitFor(extra.wait * 1000);
    if (waitForSelector) await page.waitFor(waitForSelector);
    let el = null;
    let all = await page.$$(selector);
    if (!all || !all.length) throw new Error('元素不存在: ' + selector);
    // child 过滤：容器选择器会把子节点也命中（[class*="btns_tabbar"] 命中 7 个），按类名片段再收窄
    if (child) {
      const filtered = [];
      for (const e of all) {
        const cls = await tryCall(() => e.attribute('class'), '');
        if (String(cls || '').indexOf(child) >= 0) filtered.push(e);
      }
      if (!filtered.length) throw new Error('没有匹配 child 的节点：' + child);
      all = filtered;
    }
    if (text) {
      // 取"文本最短且包含目标"的那个 = 最深/最贴近文案的节点；否则会命中包住整个列表的外层容器（点了没反应）
      const cands = [];
      for (const e of all) {
        const t = await tryCall(() => e.text(), '');
        if (t && String(t).indexOf(String(text)) >= 0) cands.push({ e, t: String(t) });
      }
      if (!cands.length) throw new Error('按文案未定位到元素：' + text + '（命中 ' + all.length + ' 个节点）');
      cands.sort((a, b) => a.t.length - b.t.length);
      el = cands[0].e;
      resolvedBy = { by: 'text', text, count: all.length, nodeText: cands[0].t.slice(0, 40) };
    } else if (index) {
      el = all[Number(index) - 1] || null;                 // tag/child 过滤对 MCP 通道有意义，automator 直接用序号
      if (!el) throw new Error('按序号未定位到元素：第 ' + index + ' 个（命中 ' + all.length + ' 个）');
      resolvedBy = { by: 'index', index, count: all.length };
    } else {
      el = all[0];
    }
    const rc = detail ? await tryCall(() => el.offset(), null) : undefined;
    await el.tap();
    return { via: 'automator', route: page.path, tapped: resolvedBy || selector, resolvedBy, offset: rc };
  }
  const action = longpress ? 'longpress' : 'tap';
  const args = Object.assign({ action }, extra, byXY ? { x: Number(x), y: Number(y) } : { selector });
  const target = byXY ? { x: Number(x), y: Number(y) } : (detail ? await elementInfo(selector) : { selector });
  const r = await ideCall('automation_element_action', args);
  return { via: 'ide-mcp', action, tapped: target, resolvedBy, mode: r && r.mode };
}

/** 输入框赋值（input 事件） */
async function input({ selector, value } = {}) {
  if (!selector) throw new Error('需要 selector');
  if (!(await automatorReady())) {
    await ideCall('automation_element_action', { action: 'input', selector, value: String(value === undefined ? '' : value) });
    return { via: 'ide-mcp', input: selector, value: String(value) };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const el = await page.$(selector);
  if (!el) throw new Error('元素不存在: ' + selector);
  await el.input(String(value === undefined ? '' : value));
  return { route: page.path, input: selector, value: String(value) };
}

/** 页面滚动（px） */
async function scroll({ y } = {}) {
  if (!(await automatorReady())) {
    await ideCall('automation_viewport_action', { action: 'pageScrollTo', scrollTop: Number(y) || 0 });
    return { via: 'ide-mcp', scrollTop: Number(y) || 0 };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.pageScrollTo(Number(y) || 0);
  return { scrollTop: Number(y) || 0 };
}

/** 当前页 setData（合并更新） */
async function setData({ data } = {}) {
  if (!data || typeof data !== 'object') throw new Error('需要 data 对象，如 {"key": 1}');
  if (!(await automatorReady())) {
    await ideCall('automation_page_action', { action: 'setData', patch: JSON.stringify(data) });
    return { via: 'ide-mcp', appliedKeys: Object.keys(data) };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  await page.setData(data);
  return { route: page.path, appliedKeys: Object.keys(data) };
}

/** 在 AppService（逻辑层）执行表达式；safe=true 时抛错返回 {__error__} */
async function evaluate({ code, safe } = {}) {
  if (!code) throw new Error('需要 code（表达式，如 getApp().globalData）');
  if (!(await automatorReady())) {
    const fnSource = safe
      ? 'function(){ try { return (' + code + ') } catch (e) { return { __error__: String((e && e.message) || e) } } }'
      : 'function(){ return (' + code + ') }';
    const r = await ideCall('automation_evaluate', { action: 'evaluate', fnSource });
    let v = r && r.result !== undefined ? r.result : r;
    // 官方 evaluate 会把返回值再包一层 {result: …}：只在"仅此一键"时拆掉，避免误伤真对象
    if (v && typeof v === 'object' && Object.keys(v).length === 1 && 'result' in v) v = v.result;
    return { via: 'ide-mcp', result: v };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const fn = safe
    ? new Function('try{return (' + code + ')}catch(e){return {__error__: String((e && e.message) || e)}}')
    : new Function('return (' + code + ')');
  return { result: await mp.evaluate(fn) };
}

/** 调 wx.* 方法（同步方法取返回值，如 getStorageSync） */
async function callWx({ method, args } = {}) {
  if (!method) throw new Error('需要 method（如 getStorageSync）');
  const list = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  if (!(await automatorReady())) {
    const r = await ideCall('automation_wx_api', { action: 'call', method, args: list });
    return { via: 'ide-mcp', method, args: list, result: r && r.result !== undefined ? r.result : r };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  return { method, args: list, result: await mp.callWxMethod(method, ...list) };
}

/** mock wx.* 方法的返回值（幂等） */
async function mock({ method, result } = {}) {
  if (!method) throw new Error('需要 method');
  if (!(await automatorReady())) {
    await ideCall('automation_wx_api', { action: 'mock', method, result });
    return { via: 'ide-mcp', method, mocked: true, result: result === undefined ? null : result };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.mockWxMethod(method, result);
  return { method, mocked: true, result: result === undefined ? null : result };
}

/** 恢复被 mock 的 wx.* 方法 */
async function unmock({ method } = {}) {
  if (!method) throw new Error('需要 method');
  if (!(await automatorReady())) {
    await ideCall('automation_wx_api', { action: 'restore', method });
    return { via: 'ide-mcp', method, restored: true };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  await mp.restoreWxMethod(method);
  return { method, restored: true };
}

/** 截图（默认落 ~/.wx-devtool/artifacts/<项目标识>/shots/）；automator 通道在 IDE 2.02 上不可用时走官方通道 */
async function screenshot({ path: out } = {}) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(cfg.project || platform.callerDirectory());
  const base = pr ? pr.root : platform.callerDirectory();
  const file = out || path.join(platform.artifactDir(base, 'shots'), 'sim-' + Date.now() + '-' + require('crypto').randomBytes(3).toString('hex') + '.png');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let r;
  try { r = await ideCall('simulator_screenshot', {}, { timeoutMs: 4500 }); }
  catch (e) {
    // 旧版 IDE 可能只有 Automator 通道。
    const { miniProgram } = await devtool.getConnection().catch(() => { throw e; });
    await miniProgram.screenshot({ path: file });
    return { file: path.resolve(file), exists: fs.existsSync(file), via: 'automator' };
  }
  // 部分 IDE 返回 JPEG，不能把 JPEG 数据直接写入 .png。
  if (/\.png$/i.test(file) && !/\.png$/i.test(r.path)) {
    const image = await automator.loadJimp().read(r.path);
    await image.writeAsync(file);
  } else if (path.resolve(r.path) !== path.resolve(file)) {
    fs.copyFileSync(r.path, file);
  }
  return { file: path.resolve(file), source: r.path, exists: fs.existsSync(file), width: r.imageWidth, height: r.imageHeight, via: 'ide-mcp' };
}

/** Storage：list / get / set / remove / clear（走 wx.*StorageSync） */
async function storage({ action = 'list', key, value } = {}) {
  if (!(await automatorReady())) {
    const wxApi = async (m, a) => {
      const r = await ideCall('automation_wx_api', { action: 'call', method: m, args: a || [] });
      return r && r.result !== undefined ? r.result : r;
    };
    if (action === 'list') return { via: 'ide-mcp', action, info: await wxApi('getStorageInfoSync') };
    if (action === 'get') return { via: 'ide-mcp', action, key, value: await wxApi('getStorageSync', [key]) };
    if (action === 'set') { await wxApi('setStorageSync', [key, value]); return { via: 'ide-mcp', action, key, value }; }
    if (action === 'remove') { await wxApi('removeStorageSync', [key]); return { via: 'ide-mcp', action, key }; }
    if (action === 'clear') { await wxApi('clearStorageSync'); return { via: 'ide-mcp', action }; }
    throw new Error('action 只支持 list/get/set/remove/clear');
  }
  const { miniProgram: mp } = await devtool.getConnection();
  if (action === 'list') {
    const info = await mp.callWxMethod('getStorageInfoSync');
    return { action, info };
  }
  if (action === 'get') return { action, key, value: await mp.callWxMethod('getStorageSync', key) };
  if (action === 'set') { await mp.callWxMethod('setStorageSync', key, value); return { action, key, value }; }
  if (action === 'remove') { await mp.callWxMethod('removeStorageSync', key); return { action, key }; }
  if (action === 'clear') { await mp.callWxMethod('clearStorageSync'); return { action }; }
  throw new Error('action 只支持 list/get/set/remove/clear');
}

/** console 捕获读取（首次调用自动注入包装）；automator 不可用时走官方缓冲区 */
async function consoleRead({ lines = 50 } = {}) {
  const n = Math.max(1, Math.min(500, Number(lines) || 50));
  if (!(await automatorReady())) {
    const r = await ideCall('get_simulator_console', { command: 'tail -n ' + n });
    return { via: 'ide-mcp', raw: r };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const cap = await devtool.ensureCapture(mp);
  const entries = await devtool.readConsole(mp, { lines: n });
  return { capture: cap, entries };
}

// 微信 IDE 返回按行编号的请求/响应事件，响应不一定紧邻请求。
function parseNetwork(raw) {
  const entries = [];
  const pending = new Map();
  for (const line of raw.split(/\r?\n/)) {
    let event;
    try { event = JSON.parse(line.replace(/^\s*\d+:\s*/, '')); } catch { continue; }
    const d = event.detail;
    if (!d || !d.url) continue;
    const { method, url } = d;
    const key = method + ' ' + url;
    if (event.type === 'HTTP_REQUEST') {
      const headers = d.headers || {};
      const row = { method, url, data: d.data, line: line.match(/^\s*(\d+):/)?.[1],
        contentType: headers['Content-Type'] || headers['content-type'] };
      entries.push(row);
      if (!pending.has(key)) pending.set(key, []);
      pending.get(key).push(row);
    } else if (event.type === 'HTTP_RESPONSE') {
      const queue = pending.get(key);
      const row = queue && queue.shift();
      const rawHeaders = d.headers || {};
      const mime = typeof rawHeaders === 'string' ? (rawHeaders.match(/content-type["']?\s*:\s*["']?([^;,"'\r\n]+)/i)||[])[1]
        : rawHeaders['content-type'] || rawHeaders['Content-Type'];
      const response = { method, url, responseType:mime, status: d.status, duration: d.duration, body: d.response };
      if (row) Object.assign(row, response);
      else entries.push({ ...response, responseOnly: true, line: line.match(/^\s*(\d+):/)?.[1] });
    }
  }
  return entries;
}

// 只从当前项目近期记录中选择。模拟器自行处理当前会话，不复制历史凭据。
async function retryNetwork({ project, entry }) {
  if (!project || project !== projectRoot()) throw Error('项目已切换，请重新选择请求');
  const { url, method, contentType, data } = entry;
  if (entry.responseOnly || !/^https?:\/\//i.test(url) ||
      !/^(GET|HEAD|POST|PUT|DELETE|OPTIONS|PATCH)$/i.test(method)) throw Error('无法重试这条记录');
  const opt = { url, method };
  if (contentType) opt.header = { 'content-type': contentType };
  if (!/^(GET|HEAD)$/i.test(method) || !url.includes('?')) {
    if (entry.partial) throw Error('请求体可能被截断，请从完整记录重试');
    if (data != null && data !== '') {
      opt.data = data;
      if (typeof data === 'string' && /^[{[]/.test(data.trim())) {
        try { opt.data = JSON.parse(data); } catch { throw Error('原始请求体不完整，已取消发送'); }
      }
    }
  }
  const { miniProgram } = await devtool.getConnection();
  const key = '__wxReplay_' + require('crypto').randomBytes(12).toString('hex');
  // 只发一次请求，异步查询结果，避免慢接口触发 Automator 的 1.5 秒超时。
  await miniProgram.evaluate(function(id, options) {
    var start = Date.now();
    var g = typeof globalThis === 'object' ? globalThis : window;
    options.timeout = 12000;
    options.success = function(r) {
      g[id] = { status: r.statusCode, duration: (Date.now() - start) + 'ms', body: r.data };
    };
    options.fail = function(e) { g[id] = { error: e.errMsg || '请求失败' }; };
    setTimeout(function(){ delete g[id]; }, 20000);
    wx.request(options);
    return true;
  }, key, opt);
  const until = Date.now() + 13500;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 220));
    const result = await miniProgram.evaluate(function(id) {
      var g = typeof globalThis === 'object' ? globalThis : window;
      var value = g[id];
      if (value) delete g[id];
      return value || null;
    }, key);
    if (result && result.error) throw Error(result.error);
    if (result) return result;
  }
  throw Error('未收到响应，请核对请求结果后再决定是否重试');
}

async function networkRead() {
  let warning;
  try {
    const raw = await ideCall('get_simulator_network', { command: 'tail -n 200' });
    const entries = typeof raw === 'string' ? parseNetwork(raw) : [];
    if (entries.length) return { project: projectRoot(), via: 'ide-mcp', scope: '模拟器最近 200 条事件', entries };
    warning = 'IDE 没有返回可解析的历史记录';
    if (raw && !(await automatorReady())) return { project: projectRoot(), via: 'ide-mcp', raw, warning };
  } catch (err) { warning = err.message; }
  const { miniProgram: mp } = await devtool.getConnection();
  const capture = await devtool.ensureCapture(mp);
  const entries = (await devtool.readNetwork(mp)).map(entry => ({
    ...entry, partial: typeof entry.data === 'string' && entry.data.length >= 1000,
  }));
  return { project: projectRoot(), via: 'automator', warning, scope: '仅含监听启动后的请求', capture, entries };
}

/** 页面跳转：navigateTo / redirectTo / reLaunch / switchTab / back */
async function nav({ url, mode = 'navigateTo', delta = 1 } = {}) {
  if (!(await automatorReady())) {
    const map = { navigateTo: 'navigateTo', redirectTo: 'redirectTo', reLaunch: 'reLaunch', switchTab: 'switchTab', back: 'navigateBack' };
    const act = map[mode] || 'navigateTo';
    if (act === 'navigateBack') {
      await ideCall('automation_navigate', { action: act, delta: Number(delta) || 1 });
      return { via: 'ide-mcp', mode, url: null, route: null };
    }
    if (!url) throw new Error('navigateTo/redirectTo/reLaunch/switchTab 需要 url');
    const target = String(url).trim();
    const full = target.charAt(0) === '/' ? target : '/' + target;
    await ideCall('automation_navigate', { action: act, url: full });
    const cp = await tryCall(() => ideCall('automation_runtime_info', { action: 'currentPage' }), null);
    return { via: 'ide-mcp', mode, url: full, route: cp && cp.currentPage ? cp.currentPage.path : null };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  let page = null;
  if (mode === 'back') {
    page = await mp.navigateBack({ delta: Number(delta) || 1 });
  } else {
    if (!url) throw new Error('navigateTo/redirectTo/reLaunch/switchTab 需要 url');
    // 小程序路由要绝对路径：少写前导 '/' 会被 IDE 拒（实测回 "Uncaught [object Object]"）
    const target = String(url).trim();
    const full = target.charAt(0) === '/' ? target : '/' + target;
    if (mode === 'redirectTo') page = await mp.redirectTo(full);
    else if (mode === 'reLaunch') page = await mp.reLaunch(full);
    else if (mode === 'switchTab') page = await mp.switchTab(full);
    else page = await mp.navigateTo(full);
  }
  return { mode, url: url || null, route: page ? page.path : null };
}

/** 页面重载（对齐支付宝版 reload）：带 url 走 redirectTo；不带 url 对当前 route 走 redirectTo（**保页面栈**） */
async function reload({ url } = {}) {
  if (!(await automatorReady())) {
    // 官方通道：simulator_refresh（在正常窗口里触发重新编译/刷新当前页）
    const r = await ideCall('simulator_refresh', {});
    return { via: 'ide-mcp', url: url || null, result: r };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const raw = url ? String(url).trim() : '/' + page.path;
  const target = raw.charAt(0) === '/' ? raw : '/' + raw;
  const next = await mp.redirectTo(target);
  return { via: 'automator', route: next ? next.path : target, url: url || null };
}

/** 设备/系统信息（对齐支付宝版 device） */
async function device() {
  const { miniProgram: mp } = await devtool.getConnection();
  return { systemInfo: await mp.systemInfo() };
}

/** 应用实例数据（对齐支付宝版 app）：默认取 getApp().globalData，可传点路径 */
async function app({ path } = {}) {
  const field = (path || 'globalData').replace(/^\./, '');
  const { via, result } = await runtimeInspect('appValue', field);
  return { via, expr: 'getApp().' + field, result: result.undefined ? null : result.value,
    undefined: result.undefined, truncated: result.truncated };
}

/** 自定义组件读取（对齐支付宝版 component）：读元素（组件）的 data / property */
async function component({ selector, path: p, prop } = {}) {
  if (!selector) throw new Error('需要 selector（组件选择器）');
  if (!(await automatorReady())) {
    if (!prop) throw new Error('官方通道只支持按 prop 读组件属性（automator 通道可用时才能整体读 data）');
    const r = await ideCall('automation_element_action', { action: 'property', selector, name: prop });
    return { via: 'ide-mcp', selector, property: prop, value: r.result === undefined ? r : r.result };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const el = await page.$(selector);
  if (!el) throw new Error('元素不存在: ' + selector);
  if (prop) return { selector, property: prop, value: await tryCall(() => el.property(prop), null) };
  return { route: page.path, selector, data: p ? await el.data(p) : await el.data() };
}

/** 调组件方法（对齐支付宝版 component_call） */
async function componentCall({ selector, method, args } = {}) {
  if (!selector || !method) throw new Error('需要 selector 与 method');
  const list = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  if (!(await automatorReady())) {
    const r = await ideCall('automation_page_action', { action: 'callMethod', selector, method, args: list });
    return { via: 'ide-mcp', selector, method, args: list, result: r.result === undefined ? r : r.result };
  }
  const { miniProgram: mp } = await devtool.getConnection();
  const page = await currentPage(mp);
  const el = await page.$(selector);
  if (!el) throw new Error('元素不存在: ' + selector);
  return { selector, method, args: list, result: await el.callMethod(method, ...list) };
}

/** Storage 快照/恢复（对齐支付宝版 storage_snapshot）：dump 落 JSON，restore 写回 */
async function storageSnapshot({ action = 'dump', file, prune } = {}) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(cfg.project || platform.callerDirectory());
  const base = pr ? pr.root : platform.callerDirectory();
  const dir = file ? path.dirname(file) : platform.artifactDir(base, 'storage');
  const wxApi = async (method, args) => {
    const r = await ideCall('automation_wx_api', { action: 'call', method, args: args || [] });
    return r.result === undefined ? r : r.result;
  };

  if (!(await automatorReady())) {   // 官方通道：逐 key 走 wx_api
    const info = (await wxApi('getStorageInfoSync')) || {};
    const keys = info.keys || [];
    if (action === 'dump') {
      const values = {};
      for (const k of keys) values[k] = await tryCall(() => wxApi('getStorageSync', [k]), null);
      fs.mkdirSync(dir, { recursive: true });
      const out = file || path.join(dir, 'storage-' + Date.now() + '.json');
      fs.writeFileSync(out, JSON.stringify({ ts: new Date().toISOString(), values }, null, 2));
      return { via: 'ide-mcp', action, file: path.resolve(out), keys: keys.length, size: info.currentSize || 0 };
    }
    if (action === 'restore') {
      if (!file) throw new Error('restore 需要 file（dump 生成的 JSON 路径）');
      const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
      const values = (snap && snap.values) || {};
      const want = Object.keys(values);
      for (const k of want) await wxApi('setStorageSync', [k, values[k]]);
      const removed = [];
      if (prune) for (const k of keys) if (!want.includes(k)) { await wxApi('removeStorageSync', [k]); removed.push(k); }
      return { via: 'ide-mcp', action, file: path.resolve(file), restored: want.length, removed };
    }
    throw new Error('action 只支持 dump/restore');
  }

  const { miniProgram: mp } = await devtool.getConnection();
  const info = await mp.callWxMethod('getStorageInfoSync') || {};
  const keys = info.keys || [];

  if (action === 'dump') {
    const values = {};
    for (const k of keys) values[k] = await tryCall(() => mp.callWxMethod('getStorageSync', k), null);
    fs.mkdirSync(dir, { recursive: true });
    const out = file || path.join(dir, 'storage-' + Date.now() + '.json');
    fs.writeFileSync(out, JSON.stringify({ ts: new Date().toISOString(), values }, null, 2));
    return { action, file: path.resolve(out), keys: keys.length, size: info.currentSize || 0 };
  }
  if (action === 'restore') {
    if (!file) throw new Error('restore 需要 file（dump 生成的 JSON 路径）');
    const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    const values = (snap && snap.values) || {};
    const want = Object.keys(values);
    for (const k of want) await mp.callWxMethod('setStorageSync', k, values[k]);
    let removed = [];
    if (prune) {
      removed = keys.filter((k) => !want.includes(k));
      for (const k of removed) await mp.callWxMethod('removeStorageSync', k);
    }
    return { action, file: path.resolve(file), restored: want.length, removed };
  }
  throw new Error('action 只支持 dump/restore');
}

/** 截图比对（对齐支付宝版 shot_diff）：同尺寸逐像素比对，输出差异比例/边界框，可选落差异图 */
async function shotDiff({ before, after, out, threshold } = {}) {
  if (!before || !after) throw new Error('需要 before 与 after（两张 PNG 路径）');
  const jimp = automator.loadJimp();
  const t = Number(threshold) > 0 ? Number(threshold) : 0.1; // 单通道差值阈值（0-1 的比例）
  const a = await jimp.read(before);
  const b = await jimp.read(after);
  if (a.getWidth() !== b.getWidth() || a.getHeight() !== b.getHeight()) {
    throw new Error('两张图尺寸不一致：' + a.getWidth() + 'x' + a.getHeight() + ' vs ' + b.getWidth() + 'x' + b.getHeight());
  }
  const limit = Math.round(t * 255);
  const w = a.getWidth();
  const h = a.getHeight();
  let diff = 0;
  let bx1 = w, by1 = h, bx2 = -1, by2 = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const pa = jimp.intToRGBA(a.getPixelColor(x, y));
      const pb = jimp.intToRGBA(b.getPixelColor(x, y));
      const d = Math.max(Math.abs(pa.r - pb.r), Math.abs(pa.g - pb.g), Math.abs(pa.b - pb.b), Math.abs(pa.a - pb.a));
      if (d > limit) {
        diff += 1;
        if (x < bx1) bx1 = x;
        if (y < by1) by1 = y;
        if (x > bx2) bx2 = x;
        if (y > by2) by2 = y;
        if (out) b.setPixelColor(0xff0000ff, x, y); // 差异点标红，便于人看
      }
    }
  }
  if (out && diff) {
    if (typeof b.writeAsync === 'function') await b.writeAsync(out);
    else await new Promise((resolve, reject) => b.write(out, (e) => (e ? reject(e) : resolve())));
  }
  return {
    before: path.resolve(before), after: path.resolve(after), size: w + 'x' + h,
    total: w * h, diff, ratio: Number((diff / (w * h)).toFixed(4)),
    bbox: diff ? { x1: bx1, y1: by1, x2: bx2, y2: by2 } : null,
    diffFile: out && diff ? path.resolve(out) : null,
  };
}

// ── 请求级 Mock（对齐支付宝面板的 Mock tab：按 URL 匹配返回 canned 响应）─────────
const REQ_MOCK_SETUP = `(function(){
  var g = window;
  g.__WX_MOCK_RULES = g.__WX_MOCK_RULES || [];
  if (g.__WX_REQ_MOCK_V === 1) return 'already';
  g.__WX_REQ_MOCK_V = 1;
  try {
    if (typeof wx !== 'undefined' && wx.request && !wx.__wxMockWrapped) {
      var orig = wx.request;
      wx.request = function (opt) {
        opt = opt || {};
        var rules = g.__WX_MOCK_RULES || [];
        for (var i = 0; i < rules.length; i++) {
          var r = rules[i];
          if (!r || r.enabled === false) continue;
          var url = String(opt.url || '');
          if (r.match && url.indexOf(String(r.match)) < 0) continue;
          if (r.method && String(opt.method || 'GET').toUpperCase() !== String(r.method).toUpperCase()) continue;
          var res = { statusCode: r.statusCode || 200, data: r.data === undefined ? {} : r.data, header: r.header || { 'content-type': 'application/json' } };
          var fire = function () {
            try { opt.success && opt.success(res); } catch (e) {}
            try { opt.complete && opt.complete(res); } catch (e) {}
          };
          var delay = Number(r.delay) || 0;
          if (delay > 0) setTimeout(fire, delay); else fire();
          return { errMsg: 'request:ok', mocked: true };
        }
        return orig.call(wx, opt);
      };
      wx.__wxMockWrapped = true;
    }
  } catch (e) {}
  return 'installed';
})()`;

const normalizeRules = (rules) => (Array.isArray(rules) ? rules : []).map((r) => ({
  match: String((r && r.match) || ''),
  method: String((r && r.method) || ''),
  data: r ? r.data : undefined,
  statusCode: Number((r && r.statusCode) || 200),
  delay: Number((r && r.delay) || 0),
  enabled: !(r && r.enabled === false),
}));

/** 请求级 mock：action = set（下发规则）/ list（读当前规则）/ clear */
async function mockRequest({ action = 'list', rules } = {}) {
  const evalFn = (fnSource) => ideCall('automation_evaluate', { action: 'evaluate', fnSource })
    .then((r) => (r.result === undefined ? r : r.result));

  if (!(await automatorReady())) {   // 官方通道：把拦截层注入进当前运行时的逻辑层
    // 注意：官方 automation_evaluate 的 fnSource 必须是**函数**（它内部会调用），不能传 IIFE 值
    await evalFn('function(){ return ' + REQ_MOCK_SETUP + ' }');
    if (action === 'set') {
      const list = normalizeRules(rules);
      await evalFn('function(){ window.__WX_MOCK_RULES=' + JSON.stringify(list) + '; return true }');
      return { via: 'ide-mcp', action: 'set', applied: list.filter((r) => r.enabled).length, rules: list };
    }
    if (action === 'clear') {
      await evalFn('function(){ window.__WX_MOCK_RULES=[]; return true }');
      return { via: 'ide-mcp', action: 'clear', rules: [] };
    }
    const raw = await evalFn('function(){ return JSON.stringify(window.__WX_MOCK_RULES||[]) }');
    const rules = typeof raw === 'string'
      ? JSON.parse(raw || '[]')
      : (Array.isArray(raw) ? raw : ((raw && raw.rules) || []));
    return { via: 'ide-mcp', action: 'list', rules };
  }

  const { miniProgram: mp } = await devtool.getConnection();
  await devtool.ensureCapture(mp);
  await mp.evaluate(new Function('return ' + REQ_MOCK_SETUP));
  if (action === 'set') {
    const list = normalizeRules(rules);
    const json = JSON.stringify(list).replace(/</g, '\\u003c');
    await mp.evaluate(new Function('return (window.__WX_MOCK_RULES = ' + json + ', true)'));
    return { action: 'set', applied: list.filter((r) => r.enabled).length, rules: list };
  }
  if (action === 'clear') {
    await mp.evaluate(new Function('return (window.__WX_MOCK_RULES = [], true)'));
    return { action: 'clear', rules: [] };
  }
  const raw = await mp.evaluate(new Function('return JSON.stringify(window.__WX_MOCK_RULES || [])'));
  return { action: 'list', rules: JSON.parse(raw || '[]') };
}

/** 性能数据（对齐支付宝版 perf）：wx.getPerformance 的 entries（基础库不支持时如实说明） */
async function perf({ type } = {}) {
  const { miniProgram: mp } = await devtool.getConnection();
  const list = type ? 'p.getEntriesByType(' + JSON.stringify(type) + ')' : 'p.getEntries()';
  const probe = '(function(){var out={available:false,entries:[]};try{' +
    'if(typeof wx.getPerformance!=="function"){out.why="wx.getPerformance 不可用（基础库需 2.11+）";return out;}' +
    'var p=wx.getPerformance();out.available=!!p;var l=(' + list + ')||[];' +
    'out.entries=l.map(function(e){return{name:e.name,entryType:e.entryType,startTime:e.startTime,duration:e.duration}}).slice(-80);' +
    '}catch(err){out.why=String((err&&err.message)||err)}return out})()';
  const data = await mp.evaluate(new Function('return ' + probe));
  let systemInfo = null;
  try { systemInfo = await mp.systemInfo(); } catch (e) { /* 可选 */ }
  return Object.assign({ systemInfo }, data || {});
}

/** IDE 进程列表（对齐支付宝版 processes）：平台差异在 platform.js */
async function processes() {
  const list = platform.listIdeProcesses();
  return { count: list.length, processes: list };
}

/** IDE 通道/服务信息（对齐支付宝版 services）：CLI 端口、服务端口、用户目录、安装目录、自动化端口 */
async function services() {
  const cfg = platform.readConfig();
  return Object.assign({ autoPort: Number(cfg.port) || devtool.DEFAULT_PORT, configFile: platform.CONFIG_FILE },
    platform.ideChannelInfo());
}

/** 读 IDE 原生日志尾部 + console 捕获（对齐支付宝版 remotelog 的排查用途） */
async function remotelog({ lines = 40 } = {}) {
  const n = Math.max(1, Math.min(500, Number(lines) || 40));
  const ideLog = platform.readIdeLogTail(n);
  let consoleEntries = [];
  try {
    const { miniProgram: mp } = await devtool.getConnection();
    await devtool.ensureCapture(mp);
    consoleEntries = await devtool.readConsole(mp, { lines: 20 });
  } catch (e) { /* 未连上也能看 IDE 日志 */ }
  return { ideLog, console: consoleEntries };
}

/** 调小程序插件方法（对齐支付宝版 plugin）：automator 的 callPluginWxMethod */
async function pluginCall({ pluginId, method, args } = {}) {
  if (!pluginId || !method) throw new Error('需要 pluginId 与 method');
  const { miniProgram: mp } = await devtool.getConnection();
  const list = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  return { pluginId, method, args: list, result: await mp.callPluginWxMethod(pluginId, method, ...list) };
}

/** 等「模拟器加载完成」：当前页已就绪 且 截图有实际内容（空白/未渲染的图压缩后很小）——录制与截屏共用 */
/** 等「模拟器加载完成」——**纯 API 判断，不用截图**：
 *  ① currentPage 就绪；② 页面元素数量达标（渲染完成）；③ 可选指定选择器出现。 */
async function waitSimReady({ timeoutMs = 20000, waitForSelector, minElements = 5 } = {}) {
  const t0 = Date.now();
  let last = { route: null, elements: 0 };
  // 官方通道限流 60 次/分钟：未就绪时每轮只发 1 次调用；判定就绪时再补 1 次元素查询
  while (Date.now() - t0 < timeoutMs) {
    try {
      const cp = await ideCall('automation_runtime_info', { action: 'currentPage' });
      if (cp && cp.currentPage && cp.currentPage.path) {
        const sel = waitForSelector || 'view';
        const r = await ideCall('automation_page_action', { action: 'querySelectorAll', selector: sel });
        const n = ((r && (r.elements || r.result)) || []).length;
        last = { route: cp.currentPage.path, elements: n, selector: sel };
        if (n >= (waitForSelector ? 1 : minElements)) {
          return Object.assign({ ok: true, waitedMs: Date.now() - t0, via: 'api' }, last);
        }
      }
    } catch (e) { /* 未就绪/限流继续等 */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return Object.assign({ ok: false, waitedMs: Date.now() - t0, via: 'api' }, last);
}

/** 等「页面就绪」——**不靠固定 sleep**，用三条框架级判据组合：
 *  ① 栈顶路由符合预期（或任意）；② 该页渲染出了节点（≈ onLoad/onShow 已跑、首屏已画）；
 *  ③ 网络静默：连续两轮没有新的请求（≈ onLoad 里的数据请求都已发出/返回）。
 *  对应「页面什么时候算加载完」的通用判据；比固定等待稳，也比死等快。 */
async function waitPageReady({ expect, minElements = 1, quietMs = 800, timeoutMs = 20000, selector } = {}) {
  const t0 = Date.now();
  let lastNetLen = -1;
  let quietSince = 0;
  let last = { route: '', elements: 0, netLen: 0 };
  while (Date.now() - t0 < timeoutMs) {
    try {
      const p = await pages();
      const route = ((p.pages || []).slice(-1)[0] || {}).path || '';
      const net = await networkRead();
      const raw = typeof net.raw === 'string' ? net.raw : JSON.stringify(net.entries || net);
      const netLen = String(raw || '').length;
      const a = await exists({ selector: selector || 'view' });
      const elements = a.matched || 0;
      last = { route, elements, netLen };
      const routeOk = !expect || String(route).indexOf(String(expect)) >= 0;
      const renderOk = elements >= minElements;
      if (netLen !== lastNetLen) { lastNetLen = netLen; quietSince = Date.now(); }
      const quiet = quietSince > 0 && Date.now() - quietSince >= quietMs;
      if (routeOk && renderOk && quiet) {
        return { ok: true, waitedMs: Date.now() - t0, via: 'route+render+netIdle', ...last };
      }
    } catch (e) { /* 未就绪/通道抖动，继续等 */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { ok: false, waitedMs: Date.now() - t0, via: 'route+render+netIdle', ...last };
}

/** sim 由系统采集模拟器，window 沿用桌面录制。录制期间不改变窗口层级。 */
let recordingTask;
async function record(args = {}) {
  if (recordingTask) throw Error('正在切换录制状态');
  recordingTask = recordOnce(args);
  try { return await recordingTask; } finally { recordingTask = null; }
}
async function recordOnce({ action = 'status', out, fps, scope = 'sim', intervalMs, waitReady, waitSelector, crop } = {}) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(cfg.project || platform.callerDirectory());
  const base = pr ? pr.root : platform.callerDirectory();
  const dir = out ? path.dirname(out) : platform.artifactDir(base, 'rec');
  const stateDir = platform.recordingStateDir(base);
  const stateFile = path.join(stateDir, 'record.json');
  if (!['window','sim'].includes(scope)) throw Error('scope 只支持 sim 或 window');
  const sc = scope;

  if (action === 'start') {
    let cur = null;
    try { cur = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { /* 无进行中的 */ }
    if (cur && cur.engine === 'WGC' && fs.existsSync(cur.stopFile+'.done')) {
      const done = JSON.parse(fs.readFileSync(cur.stopFile+'.done','utf8'));
      throw Error((done.error || '上次录制已经结束') + '，请先 stop 收尾');
    }
    if (cur && cur.pid) throw new Error('已有录制在进行中（先 stop）：' + cur.file);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    const file = out || path.join(dir, (sc === 'sim' ? 'sim-' : 'win-') + Date.now() + '.mp4');
    const winState = null; // 不改变用户窗口层级，桌面录制需保证目标区域可见
    let r;
    const ready = sc === 'sim' ? undefined : (await waitSimReady({
      timeoutMs: waitReady === undefined ? 20000 : Math.max(0, Number(waitReady) * 1000),
      waitForSelector: waitSelector || undefined,
    })).ok;
    if (sc === 'sim') {
      if (!pr) throw Error('模拟器录制需要绑定项目');
      if (fs.existsSync(file)) throw Error('录屏文件已存在，请更换输出路径');
      if (process.platform === 'darwin') {
        const stopFile = path.join(stateDir, 'stop-' + Date.now() + '.flag');
        r = platform.startMacSimRecord({ worker: path.join(__dirname, 'rec-sim-worker.js'),
          project: base, out: file, intervalMs: Number(intervalMs) || 700, stopFile });
      } else {
      const win = platform.selectCaptureWindow(await platform.captureWindows());
      const dev = await tryCall(() => ideCall('simulator_get_device', {}), null);
      const current = dev && dev.current || {};
      const match = String(current.desc || '').match(/(\d+)\s*[x×]\s*(\d+)/i);
      const device = match ? { w:Number(match[1]), h:Number(match[2]) } : null;
      const geometry = platform.geometryPhoneRect(win, device);
      const stopFile = path.join(stateDir, 'stop-' + Date.now() + '.flag');
      r = platform.startPhoneCapture({ ...geometry, file, stopFile,
        fps:Math.max(1, Math.min(60, Math.round(Number(fps)||24))) });
      const until = Date.now()+4000;
      while (!fs.existsSync(stopFile+'.ready') && !fs.existsSync(stopFile+'.done') && Date.now()<until)
        await new Promise(resolve=>setTimeout(resolve,80));
      if (!fs.existsSync(stopFile+'.ready') || fs.existsSync(stopFile+'.done')) {
        fs.writeFileSync(stopFile,'stop');
        const deadline = Date.now()+2000;
        while (!fs.existsSync(stopFile+'.done') && Date.now()<deadline)
          await new Promise(resolve=>setTimeout(resolve,80));
        let reason = '系统窗口捕获未就绪，请检查窗口和编码器';
        if (fs.existsSync(stopFile+'.done')) {
          reason = JSON.parse(fs.readFileSync(stopFile+'.done','utf8')).error || reason;
          for (const suffix of ['', '.ready', '.done']) fs.rmSync(stopFile+suffix,{force:true});
        }
        throw Error(reason);
      }
      }
    } else {
      let rectOverride = null;
      if (typeof crop === 'string' && crop.split(',').length === 4) {
        const a = crop.split(',').map(Number);
        rectOverride = { x: a[0], y: a[1], w: a[2] - (a[2] % 2), h: a[3] - (a[3] % 2) };
      }
      r = platform.startWindowRecord({ out: file, fps: Number(fps) || 15, rect: rectOverride });
    }
    fs.writeFileSync(stateFile, JSON.stringify(Object.assign({
      startedAt: new Date().toISOString(), scope: sc, file, winState, ready,
      intervalMs: Number(intervalMs) || 1100,
    }, r), null, 2));
    return Object.assign({ action: 'start', scope: sc, file, winState, calibration: r.calibration || null }, r);
  }

  if (action === 'stop') {
    let cur = null;
    try { cur = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { /* 下面报错 */ }
    if (!cur || !cur.pid) throw new Error('没有进行中的录制（先 start）');
    let extra = {};
    if (cur.engine === 'screenshot-frames') {
      fs.writeFileSync(cur.stopFile, 'stop');
      const doneFile = path.join(cur.out, 'done.json');
      const until = Date.now() + 10000;
      while (!fs.existsSync(doneFile) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 100));
      if (!fs.existsSync(doneFile)) throw Error('截图取帧仍在收尾，请再次停止');
      const done = JSON.parse(fs.readFileSync(doneFile, 'utf8'));
      fs.rmSync(cur.stopFile, { force: true });
      if (!done.frames) throw Error(done.error || 'macOS 模拟器没有返回截图');
      const encode = await platform.encodeFramesToMp4(path.join(cur.out, 'frames'), cur.file, done);
      const exists = fs.existsSync(cur.file);
      fs.rmSync(stateFile, { force: true });
      return { action, scope: cur.scope, file: cur.file, engine: cur.engine, frames: done.frames,
        encode, exists, size: exists ? fs.statSync(cur.file).size : 0 };
    }
    if (cur.engine === 'WGC' || cur.engine === 'PrintWindow') {
      fs.writeFileSync(cur.stopFile,'stop');
      const until = Date.now()+10000;
      while (!fs.existsSync(cur.stopFile+'.done') && Date.now()<until)
        await new Promise(resolve=>setTimeout(resolve,100));
      if (!fs.existsSync(cur.stopFile+'.done')) throw Error('录屏仍在收尾，请稍后重试停止');
      const done = JSON.parse(fs.readFileSync(cur.stopFile+'.done','utf8'));
      for (const f of [stateFile,cur.stopFile,cur.stopFile+'.ready',cur.stopFile+'.done']) {
        if(fs.existsSync(f)) fs.unlinkSync(f);
      }
      if(!done.ok || !fs.existsSync(cur.file)) throw Error(done.error||'模拟器录制失败');
      return { action, scope:cur.scope, file:cur.file, exists:true, size:fs.statSync(cur.file).size,
        frames:done.frames, fps:cur.fps, engine:cur.engine, simRect:cur.simRect, warning:done.error || undefined };
    }
    if (cur.scope === 'sim' && cur.raw) {
      platform.stopWindowRecord({ pid: cur.pid });
      await new Promise((x) => setTimeout(x, 1000));
      const ts = cur.raw;
      const tsExists = fs.existsSync(ts);
      const remux = tsExists ? platform.remuxToMp4(ts, cur.file) : { ok: false, err: 'TS 未生成' };
      const exists = fs.existsSync(cur.file);
      const restored = { restored: false };
      try { fs.unlinkSync(stateFile); } catch (e) { /* ignore */ }
      return Object.assign({ action: 'stop', scope: cur.scope, via: 'sim-window', file: cur.file, startedAt: cur.startedAt,
        simRect: cur.simRect, restored, tsFile: ts, tsSize: tsExists ? fs.statSync(ts).size : 0, remux,
        exists, size: exists ? fs.statSync(cur.file).size : 0 }, extra);
    }
    if (cur.scope === 'sim') {
      fs.writeFileSync(cur.stopFile, 'stop');
      const framesDir = path.join(cur.out, 'frames');
      const doneFile = path.join(cur.out, 'done.json');
      const until = Date.now() + 9500;
      while (!fs.existsSync(doneFile) && Date.now() < until) await new Promise(r => setTimeout(r, 100));
      if (!fs.existsSync(doneFile)) throw Error('等待模拟器录制收尾超时，请再次结束录屏');
      const done = JSON.parse(fs.readFileSync(doneFile, 'utf8'));
      if (!done.timestamps && done.frames) {
        done.timestamps = Array.from({length:done.frames}, (_, i) => i * done.interval);
        done.end = done.frames * done.interval;
      }
      fs.unlinkSync(cur.stopFile);
      if (!done.frames) {
        fs.unlinkSync(stateFile);
        throw Error('模拟器未返回画面，未生成录像。' + (done.error || '请检查模拟器状态'));
      }
      const encode = await platform.encodeFramesToMp4(framesDir, cur.file, done);
      if (!encode.ok) throw Error('录像合成失败 ' + encode.err);
      const exists = fs.existsSync(cur.file);
      extra = { frames: done ? done.frames : null, framesDir, encode, exists, size: exists ? fs.statSync(cur.file).size : 0 };
    } else {
      platform.stopWindowRecord({ pid: cur.pid });
      await new Promise((r) => setTimeout(r, 1000));
      const ts = cur.raw || String(cur.file).replace(/\.mp4$/i, '') + '.ts';
      const tsExists = fs.existsSync(ts);
      const remux = tsExists ? platform.remuxToMp4(ts, cur.file) : { ok: false, err: 'TS 未生成' };
      const exists = fs.existsSync(cur.file);
      extra = { tsFile: ts, tsSize: tsExists ? fs.statSync(ts).size : 0, remux, exists, size: exists ? fs.statSync(cur.file).size : 0 };
    }
    const restored = { restored: false };
    try { fs.unlinkSync(stateFile); } catch (e) { /* ignore */ }
    return Object.assign({ action: 'stop', scope: cur.scope, file: cur.file, startedAt: cur.startedAt, title: cur.title, restored }, extra);
  }
  try {
    const cur = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (cur.engine === 'WGC' && fs.existsSync(cur.stopFile+'.done')) {
      const done = JSON.parse(fs.readFileSync(cur.stopFile+'.done','utf8'));
      return { action:'status', recording:false, engine:cur.engine, file:cur.file, error:done.error, pendingStop:true };
    }
    return { action: 'status', recording: true, engine:cur.engine, scope: cur.scope, file: cur.file, startedAt: cur.startedAt, title: cur.title, exists: fs.existsSync(cur.file) };
  } catch (e) { return { action: 'status', recording: false }; }
}

/** 真机调试（对齐支付宝版 rdebug_*）：走官方 automation_viewport_action 的 remote / close；连真机需在 IDE 里扫码 */
async function rdebug({ action = 'status' } = {}) {
  if (action === 'start') {
    const r = await ideCall('automation_viewport_action', { action: 'remote', auto: true });
    return { action, via: 'ide-mcp', result: r, note: '已请求进入真机调试；扫码/授权在 IDE 里完成' };
  }
  if (action === 'stop') {
    const r = await ideCall('automation_viewport_action', { action: 'close' });
    return { action, via: 'ide-mcp', result: r };
  }
  return { action: 'status', via: 'ide-mcp', note: '真机调试状态看 IDE 界面 / wx_status（本工具需实机验证）' };
}

module.exports = {
  artifactSettings: platform.configureArtifacts,
  status, pages, pageData, axml, tap, input, scroll, setData, evaluate, callWx,
  mock, unmock, screenshot, storage, consoleRead, networkRead, retryNetwork, nav,
  reload, device, app, pageInspect, globalData, store, component, componentCall, storageSnapshot, shotDiff, mockRequest,
  perf, processes, services, remotelog, pluginCall, record, rdebug, waitSimReady, waitPageReady,
  elements, elementInfo, elementByText, elementByIndex, findNodeByText, listNodes, outerHtml, exists,
  activeIndex, directChildStyles, currentPageRaw, waitReload,
};
