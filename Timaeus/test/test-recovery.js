'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createRecovery } = require('../electron/recovery');
require('../js/lexer');

// Test the renderer's clock independently of disk/IPC latency. Each test
// owns its settings, timer and draft directory substitute.
async function writingSession(t) {
  const writes = [], removed = [];
  class App {}
  const PF = {async recovery(op,data) {
    if (op === 'write') { writes.push(data.text); return {id:'current'}; }
    if (op === 'remove') removed.push(data.id);
  }};
  t.mock.timers.enable({apis:['Date','setTimeout']});
  const source = await fs.readFile(path.join(__dirname,'../js/app-recovery.js'),'utf8');
  require('node:vm').runInNewContext(source,{
    MF:{App,markdownSyntax:globalThis.MF.markdownSyntax},PF,setTimeout,clearTimeout,performance:{now:() => Date.now()},Blob
  });
  const a = Object.assign(new App(),{
    dirty:true,settings:{recovery:true},doc:{charCount:1,serializeDraft:edit => edit.text},
    editor:{hasUncommittedChanges:() => true,snapshotEdit:() => ({text:a.latest})},
    toast:message => assert.fail(message)
  });
  const type = text => { a.latest = text; a.scheduleRecovery(); };
  return {a,PF,writes,removed,type,tick:ms => t.mock.timers.tick(ms)};
}

test('continuous typing checkpoints the latest draft, then idle catches the last character', async t => {
  const {a,writes,type,tick} = await writingSession(t);
  for (let i=0; i<11; i++) {
    type('甲'+i);
    tick(500);
    await a._draft.tail;
  }
  assert.deepEqual(writes,['甲9']);
  tick(700);
  await a._draft.tail;
  assert.deepEqual(writes,['甲9','甲10']);
  type('乙');
  a.settings.recovery = false;
  a.scheduleRecovery();
  tick(6000);
  await a._draft.tail;
  assert.equal(writes.length,2);
});

test('a slow backup coalesces waiting edits and cleanup follows the last write',async t => {
  const {a,PF,writes,removed,type,tick} = await writingSession(t);
  let release, started;
  const wait = new Promise(resolve => { release = resolve; });
  const active = new Promise(resolve => { started = resolve; });
  const original = PF.recovery;
  PF.recovery = async (op,data) => {
    if (!writes.length) { started(); await wait; }
    return original(op,data);
  };
  type('甲');
  tick(1200);
  await active;
  for (const text of ['甲乙','甲乙丙','甲乙丙丁']) {
    type(text);
    tick(1500);
  }
  release();
  await a._draft.tail;
  assert.deepEqual(writes,['甲','甲乙丙丁']);
  type('下一稿');
  a.dirty = false;
  await a.scheduleRecovery();
  tick(6500);
  assert.deepEqual(removed,['current']);
  assert.equal(writes.length,2);
});

test('multibyte snapshots hit the byte limit exactly, preserve the last receipt and recover on retry', async t => {
  const {a,writes,type,tick,PF} = await writingSession(t);
  const raw = '舟'.repeat(Math.floor(8388608 / 3))+'ab';
  const original = PF.recovery;
  PF.recovery = async (...args) => ({...await original(...args),time:1200,path:'draft.json'});
  const write = async text => {type(text); tick(1200); await a._draft.tail};
  await write(raw);
  const session = a._draft;
  assert.equal(session.receipt?.time,1200);
  assert.equal(session.receipt?.path,'draft.json');
  await write(raw+'c');
  assert.equal(writes.length,1);
  assert.match(session.failure,/8 MiB/);
  assert.equal(session.receipt.time,1200);
  a.doc.charCount = 8388609; // the earlier, much longer paragraph
  await write('中');
  assert.equal(writes.at(-1),'中');
  assert.equal(session.failure,'');
});

test('a retired draft can neither warn for nor confirm its replacement',async t => {
  const {a,type,tick,PF} = await writingSession(t);
  let release, started;
  const waiting = new Promise(resolve=>{started=resolve});
  const original = PF.recovery;
  PF.recovery = async () => new Promise(resolve=>{started();release=resolve});
  const observed=[];
  a.updateFileStatus=()=>observed.push(a._draft);
  type('上篇');
  tick(1200);
  await waiting;
  const end = a.endRecovery();
  PF.recovery=original;
  type('下篇');
  const count=observed.length;
  release({error:'空间已满'});
  await end;
  assert.equal(observed.length,count);
  assert.ok(!a._draft.failure && !a._draft.receipt);
  tick(1200);
  await a._draft.tail;
  assert.equal(a._draft.receipt?.id,'current');
});

test('atomic drafts survive interrupted publication and only inactive snapshots are offered', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'timaeus-recovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const disk = Object.create(fs);
  const request = createRecovery(root, { disk, limit: 1024 });
  const first = { name: '记录.md', text: '初稿', source: 'original.md' };
  const { id, time, path:location } = await request(1, 'write', first);
  assert.equal(location,path.join(root,id+'.json'));
  assert.ok(time > 0 && time <= Date.now());
  assert.deepEqual(await request(2, 'list'), []);
  await assert.rejects(request(2, 'remove', { id }));
  await assert.rejects(request(1, 'write', { ...first, id, text: 'x'.repeat(1024) }), /空间已满/);
  disk.rename = async () => { throw new Error('ENOSPC'); };
  await assert.rejects(request(1, 'write', { ...first, id, text: 'later' }), /ENOSPC/);
  assert.deepEqual(await fs.readdir(root), [id + '.json']);
  await request(1, 'release');
  const orphan = path.join(root, id + '.tmp');
  await fs.writeFile(orphan, 'partial plaintext');
  const restarted = createRecovery(root);
  assert.equal((await restarted(3, 'list'))[0].id, id);
  await assert.rejects(fs.stat(orphan), { code: 'ENOENT' });
  assert.deepEqual(await restarted(3, 'read', { id }), { ...first, id });
  await fs.writeFile(path.join(root, id + '.json'), '{');
  assert.equal((await restarted(3, 'list'))[0].damaged, true);
  await assert.rejects(restarted(3, 'read', { id: '../file' }));
  await restarted(3, 'remove', { id });
  assert.deepEqual(await restarted(3, 'list'), []);
  await restarted(3, 'write', first);
  await restarted(3, 'discard');
  assert.deepEqual(await fs.readdir(root), []);
});
