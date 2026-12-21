// 仅在网络页可见时取历史。离开时保留筛选条件和已展开的行。
const network = (() => {
  let rows = [], revision = -1, timer, query = '', visible = true, loading = false;
  const open = new Set(), retrying = new Set();
  const onPage = () => current && current.id === 'network';
  const active = () => onPage() && visible && !document.hidden;

  function send(op, key) {
    api.postMessage({ type: 'net', op, key, version: revision });
  }
  function pause() { clearTimeout(timer); }
  function poll() {
    pause();
    if (!active() || loading) return;
    loading = true;
    send('poll');
  }
  let type='All', method='全部方法';
  const types=['All','Fetch/XHR','Doc','CSS','JS','Font','Img','Media','WS','Wasm','Other'];
  function category(row) {
    const path=(row.url||'').split(/[?#]/)[0].toLowerCase();
    const mime=String(row.responseType||'').toLowerCase();
    if (/^wss?:/.test(path) || /websocket/i.test(row.resourceType||'')) return 'WS';
    if (/image\//.test(mime)||/\.(png|jpe?g|gif|avif|webp|svg|ico|bmp)$/.test(path)) return 'Img';
    if (/audio|video/.test(mime)||/\.(mp4|mp3|m3u8|webm|wav|aac)$/.test(path)) return 'Media';
    if (/font/.test(mime)||/\.(woff2?|ttf|otf|eot)$/.test(path)) return 'Font';
    if (/javascript/.test(mime)||/\.m?js$/.test(path)) return 'JS';
    if (/text\/css/.test(mime)||/\.css$/.test(path)) return 'CSS';
    if (/html/.test(mime)||/\.html?$/.test(path)) return 'Doc';
    if (/wasm/.test(mime)||/\.wasm$/.test(path)) return 'Wasm';
    return row.method ? 'Fetch/XHR' : 'Other';
  }
  function filters() {
    const group=make('div','');
    group.className='netfilters';
    for(const name of types) {
      const b=make('button',name);
      b.type='button';
      b.setAttribute('aria-pressed',String(name===type));
      b.onclick=()=>{
        type=name;
        for (const child of group.querySelectorAll('button')) child.setAttribute('aria-pressed',String(child===b));
        render();
      };
      group.append(b);
    }
    const select=make('select','');
    select.setAttribute('aria-label','请求方法');
    for(const value of ['全部方法','GET','POST','PUT','DELETE','PATCH','HEAD','OPTIONS'])select.append(make('option',value));
    select.value=method;
    select.onchange=()=>{method=select.value;render();};
    group.append(select);
    return group;
  }
  function enter() {
    const bar = make('div','');
    bar.className = 'netbar';
    const search = make('input','');
    search.type = 'search';
    search.placeholder = '查询接口、地址、方法、状态码或内容';
    search.value = query;
    search.oninput = () => { query = search.value; render(); };
    const clear = make('button','清空');
    clear.type = 'button';
    clear.title = '仅清空当前面板的请求列表';
    clear.onclick = () => { open.clear(); send('clear'); };
    bar.append(search, clear);
    const warning = make('p',''), notice = make('p','');
    warning.id = 'warning';
    warning.className = 'error';
    notice.id = 'notice';
    notice.setAttribute('role','status');
    $('#inputs').append(bar, filters(), warning, notice);
    $('#output').className = 'network';
    render();
    poll();
  }

  function detail(entry) {
    const box = make('aside','');
    box.append(make('p',entry.url));
    if (entry.contentType) box.append(make('p', entry.contentType));
    if (entry.error) box.append(make('p', entry.error));
    for (const [key, label] of [['data','请求参数'], ['body','响应内容'], ['retry','上次重试结果']]) {
      let value = entry[key];
      if (key === 'retry' && !value) continue;
      if (typeof value === 'string') { try { value = JSON.parse(value); } catch {} }
      tree(box, label, value === undefined ? '未捕获' : value, 0);
    }
    return box;
  }

  function renderRow(item) {
    const row = make('article','');
    const bar = make('section','');
    const title = make('button', '');
    title.title = category(item)+' · '+item.url;
    const name = item.url.split('?')[0].split('/').pop() || item.url;
    const code = make('span', item.status || '—');
    code.className = item.status >= 400 ? 'error' : item.status ? 'ok' : '';
    title.append(make('span', item.method), make('strong', name), code, make('small', item.duration || '—'));
    title.onclick = () => {
      if (open.has(item.id)) open.delete(item.id); else open.add(item.id);
      row.replaceWith(renderRow(item));
    };
    title.setAttribute('aria-expanded', open.has(item.id));
    const retry = make('button', retrying.has(item.id) ? '重试中' : '重试');
    retry.disabled = !!item.responseOnly || retrying.has(item.id);
    retry.title = item.responseOnly ? '未捕获请求参数' : '通过当前模拟器重新发送';
    retry.onclick = () => {
      retrying.add(item.id);
      retry.disabled = true;
      retry.textContent = '重试中';
      $('#notice').textContent = '等待重试结果…';
      send('retry', item.id);
    };
    const remove = make('button','删除');
    remove.onclick = () => { open.delete(item.id); send('delete', item.id); };
    bar.append(title, retry, remove);
    row.append(bar);
    if (open.has(item.id)) row.append(detail(item));
    return row;
  }

  function render() {
    const output = $('#output');
    const needle = query.trim().toLowerCase();
    const list = rows.filter(row => (type==='All'||category(row)===type) &&
      (method==='全部方法'||method===row.method) && (!needle||JSON.stringify(row).toLowerCase().includes(needle)));
    $('#meta').textContent = list.length + ' / ' + rows.length + ' 条 · 自动更新';
    const scroll = output.scrollTop;
    output.textContent = '';
    const head = make('section','');
    head.className = 'nethead';
    for (const name of ['方法','接口名称','状态','耗时','操作']) head.append(make('span',name));
    output.append(head);
    if (!list.length) output.append(make('p', needle || type!=='All' || method!=='全部方法' ? '没有匹配的请求' : revision < 0 ? '正在获取历史请求…' : '等待网络请求…'));
    for (const row of list) output.append(renderRow(row));
    output.scrollTop = scroll;
  }

  function receive(msg) {
    if (msg.type === 'visibility') {
      visible = msg.visible;
      return poll();
    }
    if (msg.op === 'poll') loading = false;
    if (msg.op === 'retry') retrying.delete(msg.key);
    const changed = msg.entries && msg.revision > revision;
    if (changed) {
      rows = msg.entries;
      revision = msg.revision;
      const ids = new Set(rows.map(row => row.id));
      for (const id of open) if (!ids.has(id)) open.delete(id);
    }
    if (!onPage()) return;
    if (changed || msg.op === 'retry') render();
    if (msg.op === 'poll') {
      $('#warning').textContent = msg.error || msg.notice || '';
      if (active()) timer = setTimeout(poll, msg.error ? 6000 : 2000);
    } else {
      $('#notice').textContent = msg.error || msg.notice || '';
      if (msg.op === 'retry' && !msg.error) poll();
    }
  }
  document.addEventListener('visibilitychange', poll);
  return { poll, enter, pause, receive };
})();
