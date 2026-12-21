'use strict';
const crypto = require('crypto');

// 每个面板单独维护视图。刷新仅补录与更新，不改变 IDE 里的日志。
function createNetwork(engine, confirm) {
  const rows = new Map();
  const hidden = new Set();
  const retrying = new Set();
  let project, poll, revision = 0;

  function merge(data) {
    if (project !== data.project) {
      rows.clear();
      hidden.clear();
      project = data.project;
      revision++;
    }
    const seen = new Map();
    for (const item of data.entries || []) {
      const { method, url, data: body, t, line, responseOnly } = item;
      const fingerprint = JSON.stringify([data.via,line,t,method,url,body,responseOnly]);
      const count = (seen.get(fingerprint) || 0) + 1;
      seen.set(fingerprint, count);
      const id = crypto.createHash('sha256').update(fingerprint + count).digest('hex').slice(0,24);
      if (hidden.has(id)) continue;
      const old = rows.get(id);
      if (old && old.status === item.status && old.duration === item.duration && old.body === item.body) continue;
      rows.set(id, { ...old, ...item, id });
      revision++;
    }
    while (rows.size > 500) rows.delete(rows.keys().next().value);
    return data.warning;
  }

  async function retry(key) {
    const entry = rows.get(key);
    if (!entry || entry.responseOnly) throw Error('缺少原请求');
    if (retrying.has(key)) throw Error('这条请求正在重试');
    retrying.add(key);
    try {
      const target = new URL(entry.url);
      if (!/^https?:$/.test(target.protocol) || target.username || target.password) throw Error('不支持该地址');
      const label = entry.method + ' ' + target.origin + target.pathname;
      if (!await confirm(label + '\n在当前模拟器重新发送。写入操作可能造成重复提交。')) return '已取消重试';
      if (!rows.has(key)) throw Error('记录已失效');
      const { url, method, contentType, data, partial } = entry;
      const result = await engine().retryNetwork({ project, entry: { url, method, contentType, data, partial } });
      // 新请求由 IDE 历史补入，避免手工再添加一条重复记录。
      if (rows.has(key)) {
        rows.get(key).retry = result;
        revision++;
      }
      return '重试完成 · HTTP ' + result.status + ' · ' + result.duration;
    } finally { retrying.delete(key); }
  }

  return async ({ op, key, version }) => {
    let notice;
    if (op === 'poll') {
      if (!poll) poll = engine().networkRead().then(merge).finally(() => { poll = null; });
      notice = await poll;
    } else if (op === 'clear' || op === 'delete') {
      for (const id of rows.keys()) {
        if (op === 'delete' && id !== key) continue;
        rows.delete(id);
        hidden.add(id);
        revision++;
      }
      while (hidden.size > 1000) hidden.delete(hidden.values().next().value);
    } else if (op === 'retry') notice = await retry(key);
    else throw Error('未知的请求操作');
    return { notice, revision, entries: version === revision ? undefined : Array.from(rows.values()).reverse() };
  };
}

module.exports = { createNetwork };
