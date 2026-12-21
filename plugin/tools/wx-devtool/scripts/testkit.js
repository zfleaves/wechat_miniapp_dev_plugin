// testkit.js — 自动化测试运行器（对齐支付宝版 rec/assert 的形态，走微信官方通道）
//
// 用法：
//   node cli.js test run <spec.json>        跑一个步骤脚本
//   node cli.js test demo                   跑内置示例（点底部 tab 并断言画面变化）
//
// spec 结构：{ name, appId?, steps: [ {op, ...}, ... ] }
// 支持的 op：
//   tap      { selector } 或 { x, y }        点击（x/y 为视口 CSS 像素）
//   input    { selector, value }             输入
//   scroll   { y }                           滚动到 y
//   nav      { url }                         页面跳转
//   eval     { code, expect? }               逻辑层求值；给 expect 时断言包含该串
//   waitEl   { selector, timeout? }          等元素出现（轮询，默认 5s；对齐支付宝 assertEl）
//   assertChanged { }                        与上一步之前的状态指纹比较，断言"画面/状态变了"
//   assertEl { selector, exists?, text? }    断言元素存在/不存在/文案包含（立即判，不轮询）
//   shot     { name? }                       截图存报告目录
//   sleep    { ms }                          等待
'use strict';
const fs = require('fs');
const path = require('path');
const platform = require('./platform');
const ops = require('./client');

const STEP_TIMEOUT = 90000;   // 录屏期间窗口抓取可能拖慢 IDE 自动化响应

/** 状态指纹：对「渲染树 JSON」取长度 + djb2 哈希（不依赖页面内部字段，Taro/原生都适用） */
const fingerprint = (data) => {
  const s = JSON.stringify(data || {});
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return { len: s.length, hash: h.toString(16) };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const reportDir = (projectRoot) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(platform.artifactDir(projectRoot || process.cwd(), 'tests'), stamp);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

/** 跑单个步骤；返回 { ok, detail } */
async function runStep(step, ctx) {
  const op = step.op;
  const t0 = Date.now();
  const done = (ok, detail) => ({ op, ok, detail, ms: Date.now() - t0 });

  if (op === 'recordStart') {
    // 录屏：scope=sim（默认，只录手机模拟器屏，纯计算裁剪 + 系统录屏）/ window（整个工具窗口）
    const r = await ops.record({ action: 'start', scope: step.scope || 'sim', fps: step.fps, crop: step.crop });
    ctx.video = { file: r.file, rect: r.rect || r.simRect, scope: r.scope, ready: r.ready, via: r.via };
    return done(!!r.file, { file: r.file, rect: r.rect || r.simRect, scope: r.scope, via: r.via, ready: r.ready });
  }
  if (op === 'recordStop') {
    const r = await ops.record({ action: 'stop' });
    ctx.video = Object.assign(ctx.video || {}, { file: r.file, size: r.size, tsSize: r.tsSize, stopped: true, restored: r.restored });
    // 停录后 automator 桥还在恢复期（最后一次点击的卡顿尾），等它能应答再继续，否则下一步会莫名超时
    const t0 = Date.now();
    let recovered = false;
    while (Date.now() - t0 < 25000) {
      try { await ops.pages(); recovered = true; break; } catch (e) { await sleep(700); }
    }
    return done(!!r.exists, { file: r.file, size: r.size, exists: r.exists, tsSize: r.tsSize, remux: r.remux, restored: r.restored, automatorRecovered: recovered, recoveredMs: Date.now() - t0 });
  }
  if (op === 'tapRoute') {
    // 跳转只点击一次，避免目标页等待超时后再次触发相同业务操作。
    const per = Number(step.timeout) || 15000;
    const t0 = Date.now();
    const tp = await ops.tap({ selector: step.selector, text: step.text, index: step.index, child: step.child, tag: step.tag, x: step.x, y: step.y }).catch((e) => ({ error: String(e.message).slice(0, 120) }));
    if (tp && tp.error) return done(false, { phase: 'tap', error: tp.error });
    const tapped = tp && tp.resolvedBy ? tp.resolvedBy : tp;
    const deadline = Date.now() + per;
    let route = '';
    while (Date.now() < deadline) {
      if (step.expectSelector) {
        const r = await ops.exists({ selector: step.expectSelector }).catch(() => ({ matched: 0 }));
        if (r.matched > 0) {
          return done(true, { via: 'selector', expectSelector: step.expectSelector, waitedMs: Date.now() - t0, tapped });
        }
      } else {
        const p = await ops.pages().catch(() => ({}));
        route = ((p.pages || []).slice(-1)[0] || {}).path || '';
        if (step.expectRoute && String(route).indexOf(String(step.expectRoute)) >= 0) {
          return done(true, { route, waitedMs: Date.now() - t0, tapped });
        }
      }
      await sleep(250);
    }
    const expected = step.expectRoute || step.expectSelector || '(未配置目标)';
    return done(false, { phase: 'wait', error: `点击已完成，但等待 ${per}ms 后未到达目标「${expected}」`, route, tapped });
  }
  if (op === 'tap') {
    // thenChanged：**点击前先取基准**，点完轮询到结构变化为止。
    // （独立成一步会误报：tap 自身耗时（重试）里切换就完成了，之后再取基准就永远等不到"变化"）
    const watch = step.thenChanged;
    let base = null;
    if (watch) base = await ops.outerHtml({ selector: watch }).then((r) => (r && r.html) || null).catch(() => null);
    const r = await ops.tap({
      selector: step.selector, x: step.x, y: step.y, wait: step.wait, waitForSelector: step.waitForSelector, longpress: step.longpress,
      text: step.text, index: step.index, child: step.child, tag: step.tag,
    });
    if (watch) {
      const timeout = Number(step.timeout) || 8000;
      const t = Date.now();
      let polls = 0, fails = 0, cur = null;
      while (Date.now() - t < timeout) {
        cur = await ops.outerHtml({ selector: watch }).then((x) => (x && x.html) || null).catch(() => null);
        polls += 1;
        if (!cur) { fails += 1; await sleep(400); continue; }
        if (!base || cur !== base) break;                 // 基准读不到时以"能读到"为止
        await sleep(400);
      }
      const changed = !base ? !!cur : cur !== base;
      return done(changed, { resolvedBy: r.resolvedBy, tapped: r.tapped, thenChanged: { selector: watch, changed, waitedMs: Date.now() - t, polls, fails } });
    }
    return done(true, r.resolvedBy ? { resolvedBy: r.resolvedBy, tapped: r.tapped } : r.tapped);
  }
  if (op === 'input') {
    return done(true, await ops.input({ selector: step.selector, value: step.value }));
  }
  if (op === 'scroll') {
    return done(true, await ops.scroll({ y: step.y }));
  }
  if (op === 'reload') {
    const r = await ops.reload({ url: step.url });
    // automator 通道的 redirectTo **本身就会等新页面就绪**，不需要再等 pageId 变化（那是 MCP 通道才需要的兜底）
    if (r && r.via === 'automator') return done(true, Object.assign({ reload: r, note: 'redirectTo 已等待新页就绪' }, r));
    const pre = await ops.currentPageRaw().catch(() => null);
    const prevId = pre && pre.currentPage ? pre.currentPage.pageId : null;
    const waited = await ops.waitReload({ prevPageId: prevId, timeoutMs: Number(step.timeout) || 15000 });
    return done(waited.ok || step.allowTimeout, Object.assign({ reload: r, waitReload: waited }, r));
  }
  if (op === 'nav') {
    const r = await ops.nav({ url: step.url, mode: step.mode, delta: step.delta });
    if (step.expectRoute !== undefined) {
      const stack = await ops.pages();
      const cur = ((stack.pages || []).slice(-1)[0] || {}).path || '';
      if (String(cur).indexOf(String(step.expectRoute)) < 0) {
        return done(false, { error: '当前路由不含 ' + step.expectRoute, route: cur });
      }
    }
    return done(true, r);
  }
  if (op === 'pages') {
    const r = await ops.pages();
    return done(true, (r.pages || []).map((p) => p.path));
  }
  if (op === 'console') {
    const r = await ops.consoleRead({ lines: Number(step.lines) || 50 });
    ctx.logs.push({ kind: 'console', at: new Date().toISOString(), data: r.raw !== undefined ? r.raw : (r.entries || r) });
    return done(true, { captured: true });
  }
  if (op === 'network') {
    const r = await ops.networkRead();
    ctx.logs.push({ kind: 'network', at: new Date().toISOString(), data: r.raw !== undefined ? r.raw : (r.entries || r) });
    return done(true, { captured: true });
  }
  if (op === 'eval') {
    const r = await ops.evaluate({ code: step.code });
    const s = typeof r.result === 'string' ? r.result : JSON.stringify(r.result);
    if (step.expect !== undefined && String(s).indexOf(String(step.expect)) < 0) {
      return done(false, { error: '未命中期望值：' + step.expect, actual: String(s).slice(0, 200) });
    }
    return done(true, { result: String(s).slice(0, 300) });
  }
  if (op === 'waitChanged') {
    // 等「局部结构真的变了」：进入本步先取快照，再轮询到快照变化为止（替代固定 sleep）。
    // 用 outerHtml（**单次调用**）轮询：axml({outer:true}) 要 5 次调用，在限流下轮不过来。
    const sel = step.selector || 'view';
    const snapOf = async () => {
      const r = await ops.outerHtml({ selector: sel }).catch(() => null);
      return r && r.html ? r.html : null;          // 读失败返回 null（区别于"没变"）
    };
    const timeout = Number(step.timeout) || 10000;
    const t = Date.now();
    const base = await snapOf();
    let polls = 0, fails = 0;
    while (Date.now() - t < timeout) {
      const cur = await snapOf();
      polls += 1;
      if (!cur) { fails += 1; await sleep(400); continue; }
      if (!base) return done(true, { selector: sel, waitedMs: Date.now() - t, note: '基准读取失败，本次以能读到内容视为就绪' });
      if (cur !== base) return done(true, { selector: sel, waitedMs: Date.now() - t, polls });
      await sleep(400);
    }
    return done(false, { error: `等 ${timeout}ms 结构未变化：${sel}（采样 ${polls} 次，读取失败 ${fails} 次）` });
  }
  if (op === 'waitStable') {
    // 等"页面结构重新出现并稳定"：reload 后旧 DOM 还会在，必须**先看到它变过一次**（重建发生了），
    // 再连续 N 次读到同一份 markup 才算收工。不需要等数据全部加载完 —— 结构出现即说明编译完成。
    const sel = step.selector;
    const timeout = Number(step.timeout) || 20000;
    const need = Number(step.quietReads) || 3;          // 连续相同次数
    const gap = Number(step.gapMs) || 700;
    const mustChange = step.mustChange !== false;        // 默认要求先观察到一次变化
    // 页面里常有时间/日期这类一直在变的文案 → 比「结构指纹」（剥掉文字、只留标签与属性）才稳定得下来
    const structOf = (h) => (h ? h.replace(/>[^<]*</g, '><').replace(/\s+/g, ' ') : h);
    const t = Date.now();
    let first = null, changed = false, prev = null, same = 0, reads = 0;
    while (Date.now() - t < timeout) {
      const raw = await ops.outerHtml({ selector: sel }).then((r) => (r && r.html) || null).catch(() => null);
      const cur = structOf(raw);
      reads += 1;
      if (cur && !first) first = cur;
      if (cur && first && cur !== first) changed = true;
      if (cur && prev && cur === prev) {
        same += 1;
        if (same >= need - 1 && (changed || !mustChange)) {
          return done(true, { selector: sel, reads, waitedMs: Date.now() - t, structLen: cur.length, sawRebuild: changed });
        }
      } else {
        same = 0;
      }
      prev = cur || prev;
      await sleep(gap);
    }
    return done(false, { error: `等结构稳定超时 ${timeout}ms：${sel}（读 ${reads} 次，重建=${changed}）` });
  }
  if (op === 'waitActiveIndex') {
    // 精确判据：同一容器内几个分支靠 display:block/none 切换时，直接读 display 判断当前处于第几个。
    // （比"结构变了没"的模糊比对准，且每次轮询只 1 次调用）
    const timeout = Number(step.timeout) || 8000;
    const t = Date.now();
    let polls = 0, last = null;
    while (Date.now() - t < timeout) {
      try {
        const r = await ops.activeIndex({ container: step.selector, prop: step.prop, value: step.value });
        last = r;
        polls += 1;
        if (r.activeIndex === Number(step.index)) {
          return done(true, { container: step.selector, index: r.activeIndex, values: r.values, waitedMs: Date.now() - t, polls });
        }
      } catch (e) { /* 通道抖动，继续等 */ }
      await sleep(400);
    }
    return done(false, { error: `等 activeIndex=${step.index} 超时 ${timeout}ms：${step.selector}`, last });
  }
  if (op === 'waitPageReady') {
    const r = await ops.waitPageReady({ expect: step.expect, minElements: step.minElements, quietMs: step.quietMs, timeoutMs: step.timeout, selector: step.selector });
    return done(r.ok, r);
  }
  if (op === 'waitEl') {
    const timeout = Number(step.timeout) || 5000;
    const t = Date.now();
    let matched = 0, polls = 0, slow = 0;
    // 单次探测加超时：页面加载/跳转期间通道可能卡住，不能让一次卡死吃掉整个轮询窗口
    const probe = (ms) => Promise.race([
      ops.exists({ selector: step.selector }),
      new Promise((res) => setTimeout(() => res({ matched: -1, timeout: true }), ms)),
    ]).catch(() => ({ matched: -1 }));
    while (Date.now() - t < timeout) {
      const r = await probe(2500);
      if (r.timeout) slow += 1; else {
        polls += 1;
        matched = r.matched || 0;
        if (step.exists === false ? matched === 0 : matched > 0) {
          return done(true, { matched, waitedMs: Date.now() - t, polls, slow });
        }
      }
      await sleep(300);
    }
    return done(false, { error: `等元素${step.exists === false ? '消失' : '出现'}超时 ${timeout}ms：${step.selector}（成功采样 ${polls} 次，超时 ${slow} 次）` });
  }
  if (op === 'assertEl') {
    const r = await ops.exists({ selector: step.selector });
    const matched = r.matched || 0;
    if (step.exists === false) {
      return matched === 0 ? done(true, { matched }) : done(false, { error: '元素应不存在但命中了 ' + matched });
    }
    if (matched === 0) return done(false, { error: '元素不存在：' + step.selector });
    if (step.text !== undefined) {
      const o = await ops.outerHtml({ selector: step.selector }).catch(() => null);
      const html = (o && o.html) || '';
      if (html.indexOf(String(step.text)) < 0) return done(false, { error: '文案未包含：' + step.text, actual: html.slice(0, 200) });
    }
    return done(true, { matched });
  }
  if (op === 'assertRoute') {
    // 用「页面栈栈顶路由」做断言：确定性最高，不受渲染噪声影响
    const timeout = Number(step.timeout) || 8000;
    const t = Date.now();
    let cur = '';
    while (Date.now() - t < timeout) {
      const p = await ops.pages();
      cur = ((p.pages || []).slice(-1)[0] || {}).path || '';
      const hit = step.expect ? String(cur).indexOf(String(step.expect)) >= 0 : !!cur;
      if (hit) return done(true, { route: cur, waitedMs: Date.now() - t });
      await sleep(500);
    }
    return done(false, { error: `等路由超时 ${timeout}ms，期望含「${step.expect || '(任意)'}」，实际：${cur}` });
  }
  if (op === 'assertChanged') {
    // ⚠ 渲染层比逻辑层滞后：tap 之后立刻采样会读到旧状态 —— 轮询等待，而不是死等一次
    const timeout = Number(step.timeout) || 5000;
    const t = Date.now();
    const before = ctx.lastFingerprint;
    let cur = null;
    while (Date.now() - t < timeout) {
      cur = fingerprint((await ops.pageData({view:'raw'})).data);
      if (!before || before.hash !== cur.hash) {
        ctx.lastFingerprint = cur;
        return done(true, { before, after: cur, changed: !!before, waitedMs: Date.now() - t });
      }
      await sleep(400);
    }
    ctx.lastFingerprint = cur;
    return done(false, { error: `等待 ${timeout}ms 画面/状态没有变化`, before, after: cur });
  }
  if (op === 'shot') {
    const r = await ops.screenshot({});
    const name = (step.name || 'shot-' + Date.now()) + '.png';
    let saved = r.file;
    try {
      fs.mkdirSync(ctx.dir, { recursive: true });
      if (r.file && fs.existsSync(r.file)) { fs.copyFileSync(r.file, path.join(ctx.dir, name)); saved = path.join(ctx.dir, name); }
    } catch (e) { /* 保留原路径 */ }
    ctx.shots.push(saved);
    return done(true, { file: saved });
  }
  if (op === 'sleep') {
    await sleep(Number(step.ms) || 800);
    return done(true, { ms: Number(step.ms) || 800 });
  }
  return done(false, { error: '未知 op：' + op });
}

const esc = (s) => String(s === undefined ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function writeReport(ctx, spec, results) {
  const failed = results.filter((r) => !r.ok).length;
  const rows = results.map((r, i) => `<tr class="${r.ok ? 'ok' : 'bad'}">
    <td>${i + 1}</td><td>${esc(r.op)}</td><td>${r.ok ? '✅' : '❌'}</td><td>${r.ms}ms</td>
    <td><pre>${esc(JSON.stringify(r.detail).slice(0, 500))}</pre></td></tr>`).join('\n');
  const shots = ctx.shots.map((p) => `<figure><img src="file:///${String(p).replace(/\\/g, '/')}"><figcaption>${esc(path.basename(p))}</figcaption></figure>`).join('\n');
  const logs = (ctx.logs || []).map((l) => `<h3 style="font-size:14px;margin:16px 0 4px">${esc(l.kind)} <span style="color:#86909c;font-weight:400">${esc(l.at)}</span></h3>
    <pre style="max-height:320px;overflow:auto;background:#f7f8fa;padding:10px;border-radius:6px">${esc(typeof l.data === 'string' ? l.data : JSON.stringify(l.data, null, 1)).slice(0, 4000)}</pre>`).join('\n');
  const vid = ctx.video && ctx.video.file && fs.existsSync(ctx.video.file)
    ? `<h2 style="font-size:16px;margin-top:24px">录屏</h2>
       <video controls preload="metadata" style="width:340px;border:1px solid #e5e6eb;border-radius:8px"
              src="file:///${String(ctx.video.file).replace(/\\/g, '/')}"></video>
       <div style="font-size:12px;color:#86909c">${esc(path.basename(ctx.video.file))} · ${(Number(ctx.video.size || 0) / 1024).toFixed(0)} KB · scope=${esc(ctx.video.scope || '')}${ctx.video.rect ? ' · rect=' + esc(JSON.stringify(ctx.video.rect)) : ''}</div>`
    : '';
  const html = `<!doctype html><meta charset="utf-8"><title>自动化测试报告 · ${esc(spec.name || 'run')}</title>
<style>
 body{font:14px/1.6 -apple-system,"Segoe UI",sans-serif;margin:24px;color:#1d2129;background:#fff}
 h1{font-size:20px;margin:0 0 4px} .meta{color:#86909c;margin-bottom:16px}
 .sum{padding:10px 14px;border-radius:8px;margin-bottom:16px;background:${failed ? '#fff1f0' : '#f0f9eb'};color:${failed ? '#cb2634' : '#1a7f37'}}
 table{border-collapse:collapse;width:100%} th,td{border:1px solid #e5e6eb;padding:8px;text-align:left;vertical-align:top}
 th{background:#f7f8fa} tr.bad td{background:#fff7f7}
 pre{margin:0;white-space:pre-wrap;word-break:break-all;font-size:12px;color:#4e5969}
 figure{display:inline-block;margin:12px 12px 0 0} img{max-width:320px;border:1px solid #e5e6eb;border-radius:6px}
 figcaption{font-size:12px;color:#86909c}
</style>
<h1>自动化测试报告 · ${esc(spec.name || 'run')}</h1>
<div class="meta">开始 ${esc(ctx.startedAt)} · 共 ${results.length} 步 · 用时 ${Date.now() - ctx.t0}ms</div>
<div class="sum">${failed ? `❌ 失败 ${failed} / ${results.length} 步` : `✅ 全部通过（${results.length} 步）`}</div>
<table><thead><tr><th>#</th><th>op</th><th>结果</th><th>耗时</th><th>明细</th></tr></thead><tbody>
${rows}</tbody></table>
${shots ? '<h2 style="font-size:16px;margin-top:24px">截图</h2>' + shots : ''}
${vid}
${logs ? '<h2 style="font-size:16px;margin-top:24px">日志与接口</h2>' + logs : ''}`;
  const file = path.join(ctx.dir, 'report.html');
  fs.writeFileSync(file, html, 'utf8');
  fs.writeFileSync(path.join(ctx.dir, 'result.json'), JSON.stringify({ spec: spec.name, passed: !failed, total: results.length, failed, results }, null, 2), 'utf8');
  return file;
}

/** 跑一个 spec，返回 { ok, passed, total, failed, dir, report, results } */
async function run(spec) {
  const cfg = platform.readConfig();
  const pr = platform.findProjectRoot(cfg.project || process.cwd());
  const ctx = {
    dir: reportDir(pr ? pr.root : process.cwd()),
    startedAt: new Date().toISOString(),
    t0: Date.now(),
    shots: [],
    logs: [],
    lastFingerprint: null,
  };
  // 起点指纹：让第一条 assertChanged 也有基准
  try { ctx.lastFingerprint = fingerprint((await ops.pageData({view:'raw'})).data); } catch (e) { /* 拿不到就空着 */ }

  const results = [];
  try {
    for (const step of (spec.steps || [])) {
      let r;
      try {
        r = await Promise.race([
          runStep(step, ctx),
          new Promise((res) => setTimeout(() => res({ op: step.op, ok: false, detail: { error: '步骤超时 ' + STEP_TIMEOUT + 'ms' }, ms: STEP_TIMEOUT }), STEP_TIMEOUT)),
        ]);
      } catch (e) {
        r = { op: step.op, ok: false, detail: { error: String((e && e.message) || e).slice(0, 300) }, ms: 0 };
      }
      results.push(r);
      if (!r.ok && !step.continueOnFail) break;   // 默认失败即停
    }
  } finally {
    // 收尾：用例中途失败时 recordStart 可能没有配对的 recordStop → 录制会泄漏（ffmpeg 一直在跑）。
    // 这里兜底停一次，并把产物补进报告。
    if (ctx.video && !ctx.video.stopped) {
      try {
        const r = await ops.record({ action: 'stop' });
        ctx.video = Object.assign(ctx.video, { file: r.file, size: r.size, stopped: true, autoStopped: true });
        results.push({ op: 'recordStop(兜底)', ok: !!r.exists, detail: { file: r.file, size: r.size }, ms: 0 });
      } catch (e) { /* 没有进行中的录制就算了 */ }
    }
  }
  const report = writeReport(ctx, spec, results);
  const failed = results.filter((r) => !r.ok).length;
  return { ok: failed === 0, passed: failed === 0, total: results.length, failed, dir: ctx.dir, report, results };
}

/** 内置示例：严格按用户指定的链路（重新加载 → tab 切换 → 账号管理 → 用户协议），全程系统录屏 */
const demoSpec = () => ({
  name: '底部tab → 我的 → 账号管理 → 用户协议（含录屏）',
  steps: [
    // ── 全部准备工作（重新加载 + 等就绪）都放在**录屏之前**，视频从"已加载好的页面"开始 ──
    { op: 'nav', url: '/sub-public/pages/user-home/index', mode: 'reLaunch' },
    { op: 'waitEl', selector: '[class*="btns_tabbar"]', timeout: 30000 },
    { op: 'reload', timeout: 15000, allowTimeout: true },                        // 重新加载 + 等重启（pageId 变化；超时不算失败，后面还有就绪判据兜底）
    { op: 'waitEl', selector: '[class*="btns_tabbar"]', timeout: 20000 },
    // 把起点状态锁死：显式点回第 1 个 tab（报告管理），再断言它确实在显示
    { op: 'tap', selector: '[class*="btns_tabbar"]', child: 'btns_tabbar_item_img', tag: 'image', index: 1 },
    { op: 'waitActiveIndex', selector: '[class*="user_detail_wrap"]', index: 0, timeout: 12000 },   // 报告管理在显示

    // ── 开始录屏 ──
    { op: 'recordStart' },

    // ② 报告管理 → 运动记录：点 tab 的 <image>（handler 在它上面），再用 display 精确判定已切到第 2 个分支
    { op: 'tap', selector: '[class*="btns_tabbar"]', child: 'btns_tabbar_item_img', tag: 'image', index: 2 },
    { op: 'waitActiveIndex', selector: '[class*="user_detail_wrap"]', index: 1, timeout: 8000 },
    // ③ → 我的（第 3 个分支）
    { op: 'tap', selector: '[class*="btns_tabbar"]', child: 'btns_tabbar_item_img', tag: 'image', index: 3 },
    { op: 'waitActiveIndex', selector: '[class*="user_detail_wrap"]', index: 2, timeout: 8000 },
    // ④ 我的 → 账号管理（按文案模糊定位）→ 等账号管理页容器出现
    { op: 'tapRoute', selector: '[class*="mine-main-content-item"]', text: '账号管理', expectSelector: '[class*="AccountAdminContent"]', tries: 2, timeout: 6000 },
    // ⑤ 账号管理 → 用户协议（H5，走 pages/h5-webview/index）
    //    加载完成判据（源码结构）：`{loading && <View 浮层>}` —— 浮层是该页唯一的 view，它消失即加载完成
    { op: 'tapRoute', selector: '[class*="nutui-cell-clickable"]', text: '用户协议', expectSelector: 'web-view', tries: 2, timeout: 6000 },
    { op: 'waitEl', selector: 'web-view', timeout: 8000 },
    { op: 'waitEl', selector: 'view', exists: false, timeout: 15000 },
    { op: 'network' },
    { op: 'recordStop' },
    { op: 'nav', url: '/sub-public/pages/user-home/index', mode: 'reLaunch' },   // 还原到首页
  ],
});

module.exports = { run, demoSpec, fingerprint };
