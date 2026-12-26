'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const disk = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {Library,preview,outline} = require('../electron/note-library');
const sample = require('./note-sample');
const [card,concept,excerpt,article,other] = Object.keys(sample());

async function fixture(t,notes=sample()) {
  const root = await disk.realpath(await disk.mkdtemp(path.join(os.tmpdir(),'timaeus-notes-')));
  const file = rel => path.join(root,rel);
  const write = async (rel,text) => {
    await disk.mkdir(path.dirname(file(rel)),{recursive:true});
    return disk.writeFile(file(rel),text);
  };
  const updates = [];
  const lib = new Library(root,{},s=>updates.push(s));
  t.after(async ()=>{
    lib.close();
    await disk.rm(root,{recursive:true,force:true,maxRetries:3});
  });
  for (const [rel,text] of Object.entries(notes)) await write(rel,text);
  const relations = (name=concept,draft) => lib.relations(file(name),draft);
  return {root,file,lib,write,relations,updates};
}

async function eventually(fn) {
  const start = Date.now();
  while (Date.now()-start<5500) {
    if (fn()) return;
    await wait(30);
  }
  assert.ok(fn(),'expected file change was not observed');
}

test('existing folder is indexed read-only, including the 626th file eight levels down',async t=>{
  const {root,file,lib,write,relations,updates} = await fixture(t);
  for (let i=0;i<620;i+=20) {
    await Promise.all(Array.from({length:20},(_,j)=>write('其他/短稿'+(i+j)+'.md','正文提到了赠予。')));
  }
  const deep = '一/二/三/四/五/六/七/八/深处.md';
  await write(deep,'[概念]('+'../'.repeat(8)+concept+')');
  for (const dir of ['.git','node_modules','图片.assets']) await write(dir+'/不可见.md','[链](../'+concept+')');
  const before = await disk.readdir(root,{recursive:true});
  const stamp = (await disk.stat(file(card))).mtimeMs;
  await lib.start();
  assert.equal(lib.status().checked,626);
  assert.equal(lib.status().excluded,3);
  assert.equal(lib.status().failed,0);
  assert.equal(lib.search('深处')[0].rel,deep);
  assert.deepEqual(lib.search('赠予').map(x=>x.rel),[concept,other]);
  assert.equal(lib.search('核心论点',[],true).length,2);
  assert.equal(lib.search('',[file(article)])[0].rel,article);
  assert.equal(relations().incoming.length,4);
  assert.equal(relations().outgoing[0].target.rel,excerpt);
  assert.equal(relations(other).incoming.length,1);
  assert.deepEqual(lib.report(),[]);
  assert.ok(updates.some(s=>s.phase==='scanning' && s.total===626));
  lib.queue();
  await lib.drain();
  assert.equal(lib.reads,626,'a periodic reconciliation does not reread unchanged notes');
  assert.equal((await disk.stat(file(card))).mtimeMs,stamp);
  assert.deepEqual(await disk.readdir(root,{recursive:true}),before);
  assert.equal(await disk.readFile(file(card),'utf8'),sample()[card]);
  lib.close();
  assert.equal(lib.watchers.size,0);
});

test('watch updates uses, shared definitions, target changes and atomic replacements',async t=>{
  const {file,lib,write,relations} = await fixture(t);
  await lib.start();
  assert.equal(relations().incoming.length,3);
  assert.equal(new Set(relations().incoming.map(x=>x.rel)).size,2);
  const one = sample()[card].split('\r\n\r\n').slice(1).join('\r\n\r\n');
  await write(card,one);
  await eventually(()=>relations().incoming.length===2);
  await write(card,'[赠予][gift]');
  await eventually(()=>relations().incoming.length===1);
  await write(card,sample()[card].replace('10_概念','30_译名'));
  await eventually(()=>relations(other).incoming.length===3);
  assert.notEqual(lib.reads,5);
  await write(card,sample()[card]);
  await eventually(()=>relations().incoming.length===3);
  const moved = '10_概念/旧文.md';
  await disk.rename(file(concept),file(moved));
  await eventually(()=>lib.report().filter(r=>r.target?.problem==='missing').length===3);
  assert.equal(relations(moved).incoming.length,0);
  await write(concept,'# 占据旧地址的另一篇');
  await eventually(()=>relations().incoming?.length===3);
  assert.equal(relations().incoming.filter(r=>r.target.problem==='section').length,1);
  assert.equal(lib.report().length,1);
  await write('tmp',sample()[concept]);
  await disk.rename(file('tmp'),file(concept));
  await eventually(()=>!lib.report().length);
  assert.equal(relations().incoming.find(r=>r.rel===article).target.slug,'核心论点-1');
  assert.equal(await disk.readFile(file(card),'utf8'),sample()[card]);
  lib.close();
  const reads = lib.reads;
  await write(card,'关闭时删掉两处');
  lib.queue(file(card));
  await wait(220);
  assert.equal(lib.reads,reads);
  const reloaded = new Library(lib.root);
  t.after(()=>reloaded.close());
  await reloaded.start();
  assert.equal(reloaded.relations(file(concept)).incoming.length,1);
});

test('draft overlays stay local, wiki duplicates never win by folder order, changes equal a rebuild',async t=>{
  const {file,root,lib,write,relations} = await fixture(t);
  await lib.start();
  const mix = sample()[article]+'\n\n[[10_概念/赠予]] [[赠予]] [[读书卡]] [不猜测](赠予.md)';
  const local = relations(article,mix);
  assert.equal(local.outgoing.length,4);
  assert.deepEqual(local.issues.map(x=>x.target.problem),['ambiguous','missing']);
  assert.equal(relations().incoming.length,3);
  assert.equal(relations(article).issues.length,0);
  await write(article,mix);
  await eventually(()=>relations().incoming.length===4);
  await write('新建/读书卡.md','相同文件名');
  await eventually(()=>relations(article).issues.length===3);
  await disk.rm(file('新建'),{recursive:true});
  await eventually(()=>relations(article).issues.length===2);
  const rebuilt = new Library(root);
  t.after(()=>rebuilt.close());
  await rebuilt.start();
  for (const name of Object.keys(sample())) assert.deepEqual(relations(name),rebuilt.relations(file(name)));
  assert.deepEqual(lib.report(),rebuilt.report());
});

test('failed reads stay visible, missed changes reconcile, delayed old reads stop',async t=>{
  const {file,lib,write,relations,updates} = await fixture(t);
  await write('坏稿.md',Buffer.from([0,10,0,0,0,0]));
  await lib.start();
  assert.equal(lib.status().failed,1);
  assert.ok(lib.report().some(x=>x.error && x.rel==='坏稿.md'));
  for (const w of lib.watchers.values()) w.close();
  lib.watchers.clear();
  await disk.unlink(file('坏稿.md'));
  await write(card,'无链接');
  await disk.mkdir(file('资料'));
  await disk.rename(file(article),file('资料/初稿.md'));
  lib.queue();
  await lib.drain();
  assert.equal(relations().incoming.length,0);
  assert.equal(lib.status().failed,0);
  assert.ok(lib.report().some(x=>x.rel==='资料/初稿.md' && x.target.problem==='outside'));
  lib.queue();
  const pending = lib.drain();
  lib.close();
  const final = updates.length;
  await pending;
  assert.equal(updates.length,final);
  assert.equal(lib.watchers.size,0);
});

test('previews are a bounded plain string, exact chapter only, no document rendering',()=>{
  const raw = sample(100)[concept];
  const list = outline(raw,{});
  assert.equal(list.at(-1).slug,'核心论点-1');
  assert.match(list.at(-1).hint,/第二处/);
  assert.ok(!preview(raw,{},'核心论点').text.includes('第二处'));
  assert.equal(preview(raw,{},'消失').problem,'section');
  const result = preview(raw,{},'核心论点-1');
  assert.match(result.text,/第二处/);
  assert.ok(result.text.length<=550);
});
