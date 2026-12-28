'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createRecovery,limits } = require('../electron/recovery');
require('../js/lexer');
require('../js/document-session');

// Test the renderer's clock independently of disk/IPC latency. Each test
// owns its settings, timer and draft directory substitute.
async function writingSession(t) {
  const writes = [], removed = [];
  class App {}
  const PF = {recoveryLimits:limits,async recovery(op,data) {
    if (op === 'write') { writes.push(data.text); return {id:'current'}; }
    if (op === 'remove') removed.push(data.id);
  }};
  t.mock.timers.enable({apis:['Date','setTimeout']});
  const source = await fs.readFile(path.join(__dirname,'../js/app-recovery.js'),'utf8');
  require('node:vm').runInNewContext(source,{
    MF:{App,markdownSyntax:globalThis.MF.markdownSyntax,DocumentSession:globalThis.MF.DocumentSession},PF,setTimeout,clearTimeout,performance:{now:() => Date.now()},TextEncoder
  });
  const a = Object.assign(new App(),{
    dirty:true,settings:{recovery:true},doc:{charCount:1,serializeDraft:edit => edit.text},
    editor:{hasUncommittedChanges:() => true,snapshotEdit:() => ({text:a.latest})},
    toast:message => assert.fail(message)
  });
  const type = text => { a.latest = text; a.scheduleRecovery(); };
  return {a,PF,writes,removed,type,tick:ms => t.mock.timers.tick(ms)};
}

test('a pause is measured from the last edit and one quiet draft is written only once', async t => {
  const {a,writes,type,tick} = await writingSession(t);
  type('甲');
  tick(3000);
  await a._draft.tail;
  assert.deepEqual(writes,[]);
  type('甲乙');
  tick(4999);
  await a._draft.tail;
  assert.deepEqual(writes,[]);
  tick(1);
  await a._draft.tail;
  assert.deepEqual(writes,['甲乙']);
  tick(30000);
  await a._draft.tail;
  assert.deepEqual(writes,['甲乙']);
});

test('continuous writing backs up every ten seconds, then idle catches the last character', async t => {
  const {a,writes,type,tick} = await writingSession(t);
  for (let i=0; i<20; i++) {
    type('甲'+i);
    tick(999);
    await a._draft.tail;
    assert.equal(writes.length,Math.floor(i/10));
    tick(1);
    await a._draft.tail;
    assert.equal(writes.length,Math.floor((i+1)/10));
  }
  assert.deepEqual(writes,['甲9','甲19']);
  type('甲20');
  tick(4999);
  await a._draft.tail;
  assert.equal(writes.length,2);
  tick(1);
  await a._draft.tail;
  assert.deepEqual(writes,['甲9','甲19','甲20']);
  tick(30000);
  await a._draft.tail;
  assert.equal(writes.length,3);
});

test('an approaching ten-second deadline wins over a shorter pause and waits for confirmed input',async t => {
  const {a,writes,type,tick} = await writingSession(t);
  type('春'); tick(4000);
  type('春风'); tick(4000);
  type('春风又'); tick(1999);
  await a._draft.tail;
  assert.deepEqual(writes,[]);
  tick(1);
  await a._draft.tail;
  assert.deepEqual(writes,['春风又']);
  type('春风又绿');
  a.editor.composing=true;
  tick(10000);
  await a._draft.tail;
  assert.equal(writes.length,1);
  a.editor.composing=false;
  type('春风又绿江');
  tick(1);
  await a._draft.tail;
  assert.deepEqual(writes,['春风又','春风又绿江']);
});

test('disabling recovery cancels the current deadline and re-enabling starts a fresh wait', async t => {
  const {a,writes,type,tick} = await writingSession(t);
  type('乙');
  tick(4900);
  a.settings.recovery = false;
  a.scheduleRecovery();
  tick(30000);
  await a._draft.tail;
  assert.deepEqual(writes,[]);
  a.settings.recovery = true;
  a.scheduleRecovery();
  tick(4999);
  await a._draft.tail;
  assert.deepEqual(writes,[]);
  tick(1);
  await a._draft.tail;
  assert.deepEqual(writes,['乙']);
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
  tick(5000);
  await active;
  for (const text of ['甲乙','甲乙丙','甲乙丙丁']) {
    type(text);
    tick(5000);
  }
  release();
  await a._draft.tail;
  assert.deepEqual(writes,['甲','甲乙丙丁']);
  type('下一稿');
  a.dirty = false;
  await a.scheduleRecovery();
  tick(30000);
  assert.deepEqual(removed,['current']);
  assert.equal(writes.length,2);
});

test('multibyte snapshots hit the byte limit exactly, preserve the last receipt and recover on retry', async t => {
  const {a,writes,type,tick,PF} = await writingSession(t);
  const raw = '舟'.repeat(Math.floor(8388608 / 3))+'ab';
  const original = PF.recovery;
  PF.recovery = async (...args) => ({...await original(...args),time:1200,path:'draft.json'});
  const write = async text => {type(text); tick(5000); await a._draft.tail};
  await write(raw);
  const session = a._draft;
  assert.equal(session.receipt?.time,1200);
  assert.equal(session.receipt?.path,'draft.json');
  await write(raw+'c');
  assert.equal(writes.length,1);
  assert.match(session.failure,/8 MiB/);
  assert.equal(session.receipt.time,1200);
  const pair='a'.repeat(65535)+'🌉';
  const split=pair+'b'.repeat(limits.textBytes-Buffer.byteLength(pair));
  await write(split);
  assert.equal(writes.at(-1),split);
  await write(split+'a');
  assert.equal(writes.length,2);
  assert.match(session.failure,/8 MiB/);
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
  tick(5000);
  await waiting;
  const end = a.endRecovery();
  PF.recovery=original;
  type('下篇');
  const count=observed.length;
  release({error:'空间已满'});
  await end;
  assert.equal(observed.length,count);
  assert.ok(!a._draft.failure && !a._draft.receipt);
  tick(5000);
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

test('a candidate never leaks into a backup, a failed read cannot acknowledge old text, and an empty draft is valid',async t=>{
  const {a,writes,type,tick}=await writingSession(t);
  const write=async text=>{type(text);tick(5000);await a._draft.tail;};
  await write('早稿');
  a.editor.composing=true;
  await write('早稿中zhong');
  assert.deepEqual(writes,['早稿']);
  a.editor.composing=false;
  await write('早稿中');
  assert.equal(writes.at(-1),'早稿中');
  const read=a.editor.snapshotEdit;
  a.editor.snapshotEdit=()=>null;
  await write('待重试');
  assert.match(a._draft.failure,/读取/);
  assert.equal(writes.length,2);
  a.editor.snapshotEdit=read;
  await write('');
  assert.equal(writes.at(-1),'');
  assert.ok(!a._draft.failure);
  a.settings.recovery=false;
  a.editor.snapshotEdit=()=>assert.fail('disabled backup read the editor');
  await write('关闭后');
  assert.equal(writes.length,3);
});

test('a damaged temporary draft never replaces the last known good text',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-draft-readback-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const disk=Object.create(fs), use=createRecovery(root,{disk});
  const {id}=await use(1,'write',{name:'过桥.md',text:'完整春'});
  for (const mode of ['truncated','same-length']) {
    disk.writeFile=async(file,input,opts)=>{
      const bytes=Buffer.from(input);
      if (mode==='same-length') bytes[bytes.length-2]^=1;
      await fs.writeFile(file,mode==='truncated'?bytes.subarray(0,7):bytes,opts);
    };
    await assert.rejects(use(1,'write',{name:'过桥.md',id,text:'完整春中'}),/核对/);
    assert.equal((await use(1,'read',{id})).text,'完整春');
    assert.deepEqual(await fs.readdir(root),[id+'.json']);
  }
  delete disk.writeFile;
  await use(1,'write',{name:'过桥.md',id,text:'完整春中'});
  assert.equal((await use(1,'read',{id})).text,'完整春中');
});

test('a fresh process can recover the last complete character after four different interruption points',async t=>{
  async function writer(root,stage,store) {
    const disk=Object.create(require('node:fs/promises'));
    const request=require(store).createRecovery(root,{disk});
    const name='渡口.md';
    const {id}=await request(1,'write',{name,text:'轻舟春'});
    // Exit this disposable process without running the writer's finally.
    if (stage==='before') process.exit(41);
    if (stage==='writing') disk.writeFile=async (file,bytes,options)=>{
      await require('node:fs/promises').writeFile(file,Buffer.from(bytes).subarray(0,16),options);
      process.exit(42);
    };
    if (stage==='published') disk.rename=async (...args)=>{
      await require('node:fs/promises').rename(...args);
      process.exit(43);
    };
    await request(1,'write',{name,text:'轻舟春中',id});
    process.exit(44);
  }
  for (const [i,stage] of ['before','writing','published','receipt'].entries()) {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-stop-'+stage+'-'));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    const child=require('node:child_process').spawnSync(process.execPath,[
      '-e','('+writer.toString()+')(...process.argv.slice(1))',root,stage,require.resolve('../electron/recovery')
    ],{windowsHide:true,timeout:12000,encoding:'utf8'});
    assert.equal(child.status,41+i,child.stderr||child.error?.message);
    const files=await fs.readdir(root);
    assert.equal(files.some(name=>name.endsWith('.tmp')),stage==='writing');
    const restart=createRecovery(root), drafts=await restart(2,'list');
    assert.equal(drafts.length,1);
    const {id}=drafts[0];
    const copy=await restart(2,'read',{id});
    assert.equal(copy.text,i<2?'轻舟春':'轻舟春中');
    assert.deepEqual(await fs.readdir(root),[id+'.json']);
  }
});

test('failed cleanup makes the retained copy discoverable and releases the rest of the closed session',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-close-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const disk=Object.create(fs), use=createRecovery(root,{disk});
  const old=await use(1,'write',{name:'桥.md',text:'上一稿'});
  const current=await use(1,'write',{name:'岸.md',text:'下一稿'});
  const other=await use(2,'write',{name:'岸.md',text:'另一窗'});
  disk.unlink=async file=>{
    if (file===old.path) throw Object.assign(Error('in use'),{code:'EBUSY'});
    return fs.unlink(file);
  };
  await assert.rejects(use(1,'discard'),{code:'EBUSY'});
  assert.deepEqual((await use(3,'list')).map(d=>d.id),[old.id]);
  assert.equal((await use(3,'read',{id:old.id})).text,'上一稿');
  assert.equal((await use(2,'read',{id:other.id})).text,'另一窗');
  await assert.rejects(fs.stat(current.path),{code:'ENOENT'});
  delete disk.unlink;
  await use(3,'remove',{id:old.id});
  await use(2,'discard');
  assert.deepEqual(await fs.readdir(root),[]);
});
