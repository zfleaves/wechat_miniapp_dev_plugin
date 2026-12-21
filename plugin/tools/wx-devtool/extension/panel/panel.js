'use strict';
const api = acquireVsCodeApi();
const $ = q => document.querySelector(q);
const make = (tag, text) => {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
};
const icons = [
  'M4 4H20V20H4Z M4 9H20 M10 9V20',
  'M3 7L12 3L21 7L12 11Z M3 12L12 16L21 12 M3 17L12 21L21 17',
  'M4 5H20V19H4Z M7 9L10 12L7 15 M13 15H17',
  'M4 3L10 20L13 14L19 20L21 18L15 12L21 9Z',
  'M4 7H20L16 3 M20 17H4L8 21 M6 12H18',
  'M9 3V8 M15 3V8 M6 8H18V12Q18 17 12 17Q6 17 6 12Z M12 17V21',
];
let current, busy = false, seq = 0, route;

function listTargets() {
  route = null;
  const list = make('div','正在读取点击目标…');
  list.id = 'targets';
  const refresh = make('button','重新读取');
  refresh.type = 'button';
  refresh.onclick = () => {
    list.textContent = '正在读取…';
    $('input[name=selector]').value = '';
    api.postMessage({ type:'targets', seq:++seq });
  };
  $('#inputs').append(refresh, list);
  api.postMessage({ type:'targets', seq:++seq });
}

function displayTargets(msg) {
  if (msg.seq !== seq || current.id !== 'tap') return;
  route = msg.route;
  const list = $('#targets');
  list.textContent = msg.issue || (msg.targets.length ? msg.targets.length + ' 个可选目标' : '没有可确认的目标，可手动输入选择器');
  const input = $('input[name=selector]');
  input.oninput = () => { route = null; list.querySelectorAll('button').forEach(b => b.removeAttribute('aria-current')); };
  for (const [i,n] of msg.targets.entries()) {
    const b = make('button', '');
    b.type = 'button';
    const title = n.text || n.class.split(/\s+/).filter(Boolean).pop() || n.tag;
    b.append(make('strong', (i+1) + '. ' + title), make('span', n.tag + ' ' + n.selector + ' · ' + n.evidence + (n.handler ? ' · ' + n.handler : '')));
    b.onclick = () => {
      input.oninput();
      route = msg.route;
      input.value = n.selector;
      b.setAttribute('aria-current','true');
    };
    list.append(b);
  }
}

const groups = [...new Set(actions.map(a => a.group))];
groups.forEach((group, i) => {
  const button = make('button', group);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d', icons[i]);
  svg.append(path);
  button.prepend(svg);
  button.onclick = () => select(actions.find(a => a.group === group));
  $('nav').append(button);
});

/* network-view */

const stateView = (() => {
  let previous, timer, full=false, paused=false, pending=false, visible=true, changes=[];
  function stop() { clearTimeout(timer); }
  function active() { return current && current.id === 'data' && !document.hidden && visible; }
  function poll(force=false) {
    stop();
    if (!active() || pending || (!force && paused)) return;
    pending=true;
    api.postMessage({type:'page-state',full});
  }
  function enter() {
    previous=null;
    changes=[];
    const pause=make('button',paused?'继续更新':'暂停更新');
    pause.type='button';
    pause.onclick=()=>{
      paused=!paused;
      pause.textContent=paused?'继续更新':'暂停更新';
      poll();
    };
    const toggle=make('button',full?'折叠长数组':'展开长数组');
    toggle.type='button';
    toggle.onclick=()=>{
      if(pending)return;
      full=!full;
      previous=null;
      toggle.textContent=full?'折叠长数组':'展开长数组';
      poll(true);
    };
    $('#inputs').append(pause,toggle);
    $('#output').textContent='正在读取页面数据…';
    poll(true);
  }
  function diff(a,b,key,items) {
    if (a===b || items.length>=80) return;
    if (a && b && typeof a==='object' && typeof b==='object' && Array.isArray(a)===Array.isArray(b)) {
      for (const k of new Set([...Object.keys(a),...Object.keys(b)])) diff(a[k],b[k],key ? key+'.'+k : k,items);
    } else items.push({字段:key,之前:a===undefined?'（不存在）':a,现在:b===undefined?'（已删除）':b});
  }
  function receive(msg) {
    pending=false;
    if (!active()) return;
    if (!paused) timer=setTimeout(poll,msg.error ? 2500 : 1000);
    if (msg.error) { $('#meta').textContent=msg.error; return; }
    const d=msg.data;
    $('#meta').textContent=(paused?'已暂停':'自动更新')+' · '+msg.elapsed+' ms · '+d.source;
    $('#route').textContent=d.route||'';
    if (previous && previous.route===d.route) {
      const updates=[];
      diff(previous,d,'',updates);
      if(!updates.length) return;
      changes=updates;
    } else changes=[];
    previous=d;
    $('#copy').hidden=false;
    const out=$('#output'), scroll=out.scrollTop;
    const expanded=new Set(Array.from(out.querySelectorAll('details[open]')).map(n=>n.dataset.key));
    out.textContent='';
    if (d.note || d.truncated) out.append(make('p',d.note || '数据较大，部分字段已截断。'));
    if (changes.length) tree(out,'最近变化',changes,0);
    if (Object.keys(d.data||{}).length || !Object.keys(d.components||{}).length) tree(out,'data',d.data,0);
    if (d.state) tree(out,'state',d.state,0);
    if (d.vmData) tree(out,'$vm.$data',d.vmData,0);
    if (Object.keys(d.props||{}).length) tree(out,'props',d.props,0);
    else if (d.propsNote) out.append(make('p',d.propsNote));
    for (const [name,value] of Object.entries(d.components||{})) {
      const box=make('article','');
      box.className='component';
      box.append(make('strong',name));
      for (const k of ['data','props']) {
        if (Object.keys(value[k]||{}).length) tree(box,k,value[k],0,name);
      }
      out.append(box);
    }
    for (const el of out.querySelectorAll('details')) if (expanded.has(el.dataset.key)) el.open=true;
    out.scrollTop=scroll;
  }
  document.addEventListener('visibilitychange',()=>poll());
  return {stop,enter,poll,receive,visibility(value){visible=value;poll();}};
})();

function renderStorage(out, info) {
  const keys=info.keys||[];
  out.append(make('p',keys.length+' 条缓存 · 已用 '+(info.currentSize||0)+' KB'));
  for(const key of keys) {
    const block=make('details','');
    block.className='storage-key';
    const target=make('aside','');
    block.append(make('summary',key),target);
    block.ontoggle=()=>{
      if (!block.open) return;
      target.textContent='读取中…';
      const id=++seq;
      target.dataset.storage=String(id);
      api.postMessage({type:'storage-detail',key,seq:id});
    };
    out.append(block);
  }
}

function select(item) {
  if (busy) return;
  network.pause();
  stateView.stop();
  current = item;
  $('#run').hidden = current.id === 'network';
  api.setState({ id: item.id });
  document.querySelectorAll('nav button').forEach((b,i) => b.setAttribute('aria-current', groups[i] === item.group));
  $('#tools').textContent = '';
  for (const a of actions.filter(a => a.group === item.group)) {
    const b = make('button', a.label);
    b.setAttribute('aria-current', a === item);
    b.onclick = () => select(a);
    $('#tools').append(b);
    if (item === a) $('#tools').scrollLeft = b.offsetLeft - $('#tools').offsetLeft - 15;
  }
  $('h1').textContent = item.label;
  $('#hint').textContent = item.hint;
  $('#run').className = item.write ? 'write' : '';
  $('#run').textContent = item.write ? item.label : '读取';
  $('#inputs').textContent = '';
  for (const [key, label, placeholder, type, required] of item.fields) {
    const el = make('label', label + (required ? ' *' : ''));
    const input = make(['json','code'].includes(type) ? 'textarea' : 'input', '');
    if (type === 'number') input.type = type;
    Object.assign(input, { name: key, required: !!required, placeholder });
    el.append(input);
    $('#inputs').append(el);
  }
  route = null;
  if (item.id === 'tap') listTargets();
  $('#meta').textContent = '';
  $('#output').className = '';
  $('#output').textContent = item.write ? '等待操作' : '点击「读取」查看最新结果';
  $('#copy').hidden = $('#reveal').hidden = true;
  if (item.id === 'network') network.enter();
  if (item.id === 'data') stateView.enter();
  if (item.id === 'storage') run();
}

function tree(parent, key, value, depth, prefix='') {
  const object = value !== null && typeof value === 'object';
  const row = make(object ? 'details' : 'div', '');
  const title = object ? make('summary', '') : row;
  title.append(make('b', key), '  ');
  if (object) {
    row.dataset.key=prefix+'.'+key;
    const keys = Object.keys(value);
    title.append((Array.isArray(value) ? '数组' : '对象') + ' · ' + keys.length);
    row.append(title);
    const expand = () => keys.forEach(k => tree(row, k, value[k], depth + 1, row.dataset.key));
    if (depth === 0) { row.open = true; expand(); }
    else row.addEventListener('toggle', expand, { once: true });
  } else title.append(JSON.stringify(value));
  parent.append(row);
}

function run() {
  if (current.id==='data') return stateView.poll(true);
  if (current.id === 'network') return network.poll();
  if (busy || !$('form').reportValidity()) return;
  busy = $('#run').disabled = true;
  $('#meta').textContent = '处理中…';
  $('#copy').hidden = $('#reveal').hidden = true;
  $('#output').textContent = '';
  api.postMessage({ id: current.id, route, values: Object.fromEntries(new FormData($('form'))) });
}
$('form').onsubmit = e => { e.preventDefault(); run(); };
$('#link').onclick = () => { if (!busy) { select(actions.find(a => a.id === 'status')); run(); } };
$('#copy').onclick = () => api.postMessage({type:'copy'});
$('#reveal').onclick = () => api.postMessage({type:'reveal'});
const saveButton = $('#save-location');
saveButton.onclick = () => api.postMessage({type:'artifact-settings', action:'choose'});
saveButton.oncontextmenu = e => { e.preventDefault(); api.postMessage({type:'artifact-settings', action:'reset'}); };
window.addEventListener('message', ({data: msg}) => {
  if (msg.type === 'artifact-settings') {
    if (msg.data) { saveButton.textContent = '保存位置' + (msg.data.custom ? ' ·' : ''); saveButton.title = msg.data.root + '\n项目文件夹：' + msg.data.projectDir + '\n右键恢复默认位置'; }
    if (msg.error) $('#route').textContent = '保存目录设置失败：' + msg.error;
    return;
  }
  if (msg.type==='page-state') return stateView.receive(msg);
  if (msg.type==='visibility') stateView.visibility(msg.visible);
  if (msg.type==='storage-detail') {
    const el=document.querySelector('[data-storage="'+Number(msg.seq)+'"]');
    if (el) {
      el.textContent=msg.error || '';
      if (!msg.error) tree(el,'value',msg.data.value === undefined ? 'undefined' : msg.data.value,0);
    }
    return;
  }
  if (msg.type === 'net' || msg.type === 'visibility') return network.receive(msg);
  if (msg.targets) return displayTargets(msg);
  if (msg.refresh) return current.write ? $('#link').click() : run();
  busy = $('#run').disabled = false;
  const out = $('#output');
  out.className = msg.error ? 'error' : '';
  $('#meta').textContent = msg.cancelled ? '已取消' : msg.error ? '执行失败' : msg.elapsed + ' ms';
  if (msg.error || msg.cancelled) {
    if (msg.error) { $('#link').className = ''; $('#link').textContent = '检查连接'; }
    out.textContent = msg.error || '';
    return;
  }
  const d = msg.data;
  $('#copy').hidden = false;
  $('#reveal').hidden = !msg.artifact;
  if (msg.id === 'status' || msg.id === 'launch' || d.via === 'automator') {
    const connected = msg.id === 'status' ? d.connected : true;
    $('#link').textContent = connected ? '已连接' : '未连接';
    $('#link').className = connected ? 'live' : '';
  }
  if (msg.id === 'status' || d.route || d.pages) {
    const top = (d.pages || []).slice(-1)[0];
    $('#route').textContent = d.route || (top && top.path) || top || '';
    $('#route').title = $('#route').textContent;
  }
  if (msg.id === 'status') {
    tree(out, '连接信息', { 项目: d.project && d.project.root, 当前页: $('#route').textContent,
      自动化端口: d.port, 后台进程: d.service.pid, 累计建连: d.service.connections, 空闲回收: d.service.autoStopMs / 60000 + ' 分钟' }, 0);
    if (!d.connected) out.prepend(make('p', '请选择上方「连接项目」绑定自动化端口。'));
  } else if (msg.id === 'structure') out.textContent = d.renderedStructure || '没有匹配的结构，请检查选择器。';
  else if (msg.id === 'storage') renderStorage(out,d.info && d.info.result || d.info || {});
  else if (msg.id === 'store' && !d.result.candidates.length) out.textContent = '未发现公开的 Store。可在「运行表达式」中指定已知的状态对象。';
  else if (d.undefined) out.textContent = '字段未定义（undefined）';
  else if (msg.id === 'data') {
    if (d.truncated) out.append(make('p','数据超过读取上限，请指定字段路径。'));
    tree(out, d.source, d.data, 0);
  } else tree(out, current.label, d.pageInstance || d, 0);
});
const saved = api.getState();
select(actions.find(a => saved && a.id === saved.id) || actions.find(a => a.id === 'status'));
if (current.id === 'status') run();

requestAnimationFrame(() => api.postMessage({ type:'ready', stateView:!!stateView, network: !!network.enter, picker: typeof listTargets === 'function', groups: document.querySelectorAll('nav button').length, width: document.body.clientWidth }));
