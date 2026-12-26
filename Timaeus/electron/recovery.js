'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { setImmediate: yieldToIO } = require('node:timers/promises');
const MiB = 1024 * 1024;
const limits = Object.freeze({textBytes:8*MiB,totalBytes:64*MiB});
const chunkUnits = 128 * 1024;

// A large draft can otherwise occupy the desktop process for an entire
// JSON.stringify plus a second full UTF-8 conversion. Keep the same bytes
// and field order, including any image origins after the manuscript.
async function encodeLargeDraft(draft) {
  const {text} = draft;
  const fields = Object.entries(draft);
  const index = fields.findIndex(([key]) => key === 'text');
  const before = Object.fromEntries(fields.slice(0,index));
  const after = JSON.stringify(Object.fromEntries(fields.slice(index+1)));
  const parts = [Buffer.from(JSON.stringify({...before,text:''}).slice(0,-2))];
  let until = 0;
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + chunkUnits,text.length);
    // JSON escapes unpaired surrogates. Never make one by dividing a pair.
    if (end < text.length && /[\ud800-\udbff]/.test(text[end-1])) end--;
    parts.push(Buffer.from(JSON.stringify(text.slice(start,end)).slice(1,-1)));
    start = end;
    if (performance.now() >= until) {
      await yieldToIO();
      until = performance.now() + 5;
    }
  }
  parts.push(Buffer.from(after === '{}' ? '"}' : '",'+after.slice(1)));
  return Buffer.concat(parts);
}

// Only IDs minted by this process can be updated. A restarted app can read
// old snapshots or explicitly delete them, never overwrite them in place.
function createRecovery(root, { disk = fs, limit = limits.totalBytes, textLimit = limits.textBytes } = {}) {
  const active = new Map();
  const valid = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
  const file = id => path.join(root, id + '.json');
  // The application owns the profile exclusively. A killed writer may have
  // left an unpublished plaintext snapshot behind.
  let tail = disk.readdir(root).then(names => Promise.all(names
    .filter(name => name.endsWith('.tmp') && valid(name.slice(0, -4)))
    .map(name => disk.unlink(path.join(root, name)).catch(() => {})))).catch(() => {});
  function enqueue(fn) {
    const next = tail.then(fn);
    tail = next.catch(() => {});
    return next;
  }
  async function entries() {
    let names;
    try { names = await disk.readdir(root); }
    catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    const list = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      if (!name.endsWith('.json') || !valid(id)) continue;
      const stat = await disk.lstat(file(id));
      if (stat.isFile()) list.push({ id, size: stat.size, time: stat.mtimeMs });
    }
    return list.sort((a, b) => b.time - a.time);
  }
  async function read(id) {
    const stat = await disk.lstat(file(id));
    if (!stat.isFile() || stat.size > limit) throw new Error('无法读取草稿');
    const data = JSON.parse(await disk.readFile(file(id), 'utf8'));
    if (data.id !== id || typeof data.text !== 'string' || typeof data.name !== 'string') throw new Error('草稿已损坏');
    return data;
  }
  return function request(owner, op, data = {}) {
    return enqueue(async () => {
      if (op === 'list') {
        const list = [];
        for (const { id, time } of await entries()) {
          if (active.has(id)) continue;
          try {
            const { name, source } = await read(id);
            list.push({ id, time, name, source });
          } catch { list.push({ id, time, name: '无法读取的草稿', damaged: true }); }
        }
        return list;
      }
      if (op === 'release' || op === 'discard') {
        // A busy file must not keep another draft owned by a dead window.
        let failure;
        for (const [id, current] of active) if (current === owner) {
          active.delete(id);
          if (op !== 'discard') continue;
          try { await disk.unlink(file(id)); }
          catch (error) { if (error.code !== 'ENOENT') failure ??= error; }
        }
        if (failure) throw failure;
        return true;
      }
      if (op === 'write') {
        const id = data.id || randomUUID();
        if (data.id && active.get(id) !== owner) throw new Error('草稿已失效');
        if (typeof data.text !== 'string' || typeof data.name !== 'string') throw new Error('无法读取当前草稿');
        if (Buffer.byteLength(data.text) > textLimit) throw new Error('草稿超过 '+textLimit/MiB+' MiB，未备份');
        const draft = { ...data, id };
        const bytes = draft.text.length <= 2*chunkUnits ?
          Buffer.from(JSON.stringify(draft)) : await encodeLargeDraft(draft);
        const used = (await entries()).reduce((sum, item) => sum + (item.id === id ? 0 : item.size), 0);
        if (used + bytes.length > limit) throw new Error('恢复空间已满，请清理旧草稿');
        await disk.mkdir(root, { recursive: true });
        const tmp = path.join(root, randomUUID() + '.tmp');
        try {
          await disk.writeFile(tmp, bytes, { flag: 'wx', flush: true, mode: 0o600 });
          // Never displace the previous complete draft with a short or
          // corrupted write, including a same-size change to the JSON.
          const stat = await disk.lstat(tmp);
          if (!stat.isFile() || stat.size !== bytes.length || !(await disk.readFile(tmp)).equals(bytes)) {
            throw new Error('临时草稿核对失败，未替换上次备份');
          }
          await disk.rename(tmp, file(id));
        } finally { await disk.unlink(tmp).catch(() => {}); }
        active.set(id, owner);
        return { id, path: file(id), time: Date.now() };
      }
      if (!valid(data.id) || (active.has(data.id) && active.get(data.id) !== owner)) throw new Error('草稿不可用');
      if (op === 'read') return read(data.id);
      if (op === 'remove') {
        await disk.unlink(file(data.id));
        active.delete(data.id);
        return true;
      }
      throw new Error('未知的恢复操作');
    });
  };
}
module.exports = { createRecovery, limits };
