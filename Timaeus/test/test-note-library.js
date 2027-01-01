'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const disk = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {Library,preview,outline,inside} = require('../electron/note-library');
const sample = require('./note-sample');
const {createNoteService} = require('../electron/note-ipc');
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

test('real files with the same lowercase spelling keep their own previews, backlinks and edits',async t=>{
  const names=['K','K','Å','Å','Ω','Ω','İ','i\u0307','e\u0301','é','𐐀','𐐨','ß','ẞ'];
  const {file,root,relations,write,lib}=await fixture(t,{});
  const files=names.map(n=>n+'.md'), labels=files.map((p,i)=>'[校本'+i+'](./'+p+'#第二节)');
  const page='手稿.md';
  const inFolder=path.join('K','原作.md'),sibling=path.join('K','原作.md');
  const body=i=>'# 原作\n\n## 第二节\n\n校本'+i;
  for(const [i,p] of files.entries())await write(p,body(i));
  await write(inFolder,'第一本');await write(sibling,'第二本');
  await write(page,labels.join('\n\n'));
  // Some volumes treat these spellings as aliases. Do not assert a
  // distinction unless it really exists on the disk under test.
  if((await disk.readdir(root)).length!==files.length+3)return t.skip('volume aliases Unicode names');
  await lib.start();
  assert.deepEqual(lib.report(),[]);
  assert.equal(inside(file('K'),file(sibling)),false);
  assert.equal(inside(file('K'),file(inFolder)),true);
  const outgoing=relations(page);
  assert.equal(outgoing.outgoing.length,files.length);
  assert.equal(outgoing.issues.length,0);
  for(const [i,p]of files.entries()){
    const hit=relations(p);
    assert.equal(hit.incoming.length,1,p);
    assert.equal(hit.incoming[0].label,'校本'+i,p);
    const use={kind:'inline',url:'./'+p+'#第二节'};
    const target=lib.caption(file(page),use);
    assert.equal(target.path,file(p));
    assert.equal((await lib.readNote(file(page),use,target)).text,body(i));
  }
  for(const name of names) {
    const hit=lib.caption(file(page),{kind:'wiki',url:name});
    assert.equal(hit?.path,file(name+'.md'),name);
  }
  assert.equal(lib.caption(file(page),{kind:'wiki',url:'SS'}),null);
  await write('K.md',body(199));
  await eventually(()=>lib.reads>files.length+3 && lib.status().phase==='ready');
  for (const [n,id]of [['K',0],['K',199]]){
    const use={kind:'inline',url:'./'+n+'.md#第二节'};
    const hit=lib.caption(file(page),use);
    assert.equal((await lib.readNote(file(page),use,hit)).text,body(id));
  }
  assert.equal(await disk.readFile(file(page),'utf8'),labels.join('\n\n'));
});

test('only disk-confirmed spelling variants can share an indexed note',async t=>{
  const spelling='manuscrits/école.md', alternative='MANUSCRITS/École.md';
  const {file,write,lib,relations}=await fixture(t,{
    [spelling]:'# Avant','细读.md':'[标题](./'+alternative+'#avant) [相似](./K.md)',
    'K.md':'# 另外一本'
  });
  const same=await disk.stat(file(alternative)).then(()=>true,()=>false);
  await lib.start();
  assert.equal(relations(spelling).incoming.length,same?1:0);
  assert.equal(relations('K.md').incoming.length,0);
  const use={kind:'inline',url:'./'+alternative+'#avant'};
  assert.equal(lib.caption(file('细读.md'),use)?.path,same?file(spelling):undefined);
  assert.equal(lib.caption(file('细读.md'),{kind:'inline',url:'./K.md'}),null);
  if(same) {
    const target=lib.caption(file('细读.md'),use);
    assert.equal((await lib.readNote(file('细读.md'),use,target)).text,'# Avant');
    const problems=lib.report();
    assert.deepEqual(problems.map(r=>r.label),['相似']);
    lib.queue(file(alternative));
    await lib.drain();
    assert.deepEqual(lib.report(),problems);
    assert.deepEqual(relations(alternative),relations(spelling));
    assert.equal(lib.caption(file('细读.md'),use)?.path,file(spelling));
    assert.equal(relations(spelling).incoming.length,1);
  }
  await write('K.md','# 新增');
  await eventually(()=>relations('K.md').incoming?.length===1);
  assert.equal(relations('K.md').incoming.length,0);
  await disk.unlink(file(spelling));
  await eventually(()=>!lib.caption(file('细读.md'),use));
  await write(spelling,'# Avant\n\n回来。');
  await eventually(()=>relations(spelling).incoming?.length===(same?1:0));
  assert.equal(lib.caption(file('细读.md'),use)?.path,same?file(spelling):undefined);
});

test('a Windows junction that uppercases like the target is not a spelling variant',
  {skip:process.platform!=='win32'},async t=>{
    const {file,lib}=await fixture(t,{'SS/原作.md':'# 开篇','手稿.md':'[校记](./ß/原作.md)'});
    assert.equal(file('SS').toUpperCase(),file('ß').toUpperCase());
    await disk.symlink(file('SS'),file('ß'),'junction');
    const junction=file('ß/原作.md');
    assert.equal(await disk.realpath(junction),await disk.realpath(file('SS/原作.md')));
    await lib.start();
    const result=lib.relations(file('手稿.md'));
    assert.equal(result.outgoing.length,0);
    assert.equal(lib.relations(file('SS/原作.md')).incoming.length,0);
    assert.equal(lib.caption(file('手稿.md'),{kind:'inline',url:'./ß/原作.md'}),null);
    await assert.rejects(require('../electron/note-library').snapshot(junction),/联接目录/);
  });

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
  assert.deepEqual(relations().sections,[['核心论点-1','辨析 › 核心论点']]);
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

test('a target changed between choosing and confirming is rejected even before watch delivery',async t=>{
  const {lib,write,file} = await fixture(t);
  await lib.start();
  const pick = lib.search('10_概念/赠予')[0];
  assert.ok(await lib.verify(pick.path,pick.digest));
  await write(concept,'# 新标题');
  assert.equal(await lib.verify(pick.path,pick.digest),false);
  await eventually(()=>lib.search('10_概念/赠予')[0].digest!==pick.digest);
  assert.equal(await lib.verify(pick.path,pick.digest),false);
  const next = lib.search('10_概念/赠予')[0];
  assert.ok(await lib.verify(next.path,next.digest));
  await disk.unlink(file(concept));
  assert.equal(await lib.verify(next.path,next.digest),false);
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
  await eventually(()=>lib.phase==='ready' && relations(article).issues.length===3);
  // Simulate the Windows child handle failing before the parent notification.
  const watcher = lib.watchers.get(file('新建'));
  watcher?.emit('error',Object.assign(new Error('folder removed'),{code:'EPERM'}));
  await disk.rm(file('新建'),{recursive:true});
  await eventually(()=>lib.phase==='ready' && relations(article).issues.length===2);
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

test('explicit IDs are local destinations without becoming outline chapters',async t=>{
  const notes = sample(), url = '../日记.md#春';
  const text = '# 春\n\n同名标题\n\n<a name="春"></a>\n\n## 雨\n\n<!-- 校样 -->写在雨中。\n\n<a id="春"></a>';
  notes['日记.md'] = text;
  notes[card] = '<sup>[一]('+url+')</sup>';
  const {lib,file} = await fixture(t,notes);
  await lib.start();
  const use = {url,kind:'inline'}, caption = lib.caption(file(card),use);
  assert.deepEqual(caption.chapter,{anchor:'春',text:'春',line:4,parents:[]});
  const {target} = await lib.readNote(file(card),use,caption);
  assert.deepEqual(target.chapter,caption.chapter);
  const peek = preview(text,{},'春');
  assert.match(peek.text,/写在雨中/);
  assert.doesNotMatch(peek.text,/校样|同名标题|<a/);
  assert.equal(outline(text,{}).length,2);
  assert.equal(lib.relations(file('日记.md')).incoming.length,1);
});

test('margin labels use the actual file, heading hierarchy and use, without reading any files',async t=>{
  const notes = sample();
  notes['日记.md'] = '# 《日记》\n\n## 一九六三年 › 四月\n\n#### 春\n\n###### 谷雨\n\n'+
    '## 一九六四年\n\n### 春\n\n#### 谷雨\n\n又是一年。';
  const {lib,file} = await fixture(t,notes);
  await lib.start();
  const count = lib.reads;
  const see = (url,kind='inline')=>lib.caption(file(card),{url,kind});
  const first = see('../日记.md#谷雨');
  assert.deepEqual(first.chapter,{text:'谷雨',parents:['一九六三年 › 四月','春'],line:6,level:6});
  assert.equal(first.name,'日记');
  assert.deepEqual(see('日记#谷雨-1','wiki').chapter,
    {text:'谷雨',parents:['一九六四年','春'],level:4,line:12});
  assert.equal(see('../日记.md#失效').problem,'section');
  assert.equal(see('../日记.md').chapter,undefined);
  assert.equal(see('赠予','wiki'),null);
  assert.equal(see('../10_概念/赠予.md','reference').directory,'10_概念');
  assert.equal(see('../30_译名/赠予.md').directory,'30_译名');
  for (const url of ['../无此文件.md','../../库外.md','#谷雨','./读书卡.md','../a.png','https://example.org/a.md']) {
    assert.equal(see(url),null,url);
  }
  assert.equal(lib.caption(file('../../库外.md'),{url:'日记',kind:'wiki'}),null);
  assert.equal(lib.reads,count);
  assert.equal(lib.relations(file('日记.md')).incoming.length,0);
});

test('a reading request returns both sides of the exact heading and refuses stale or mismatched captions',async t=>{
  const notes = sample(250);
  const {lib,file,write} = await fixture(t,notes);
  await lib.start();
  const source = file(article), use = {url:'../../10_概念/赠予.md#核心论点-1'};
  const label = lib.caption(source,use);
  const opened = await lib.readNote(source,use,label);
  assert.equal(opened.text,notes[concept]);
  assert.deepEqual(opened.target.chapter.parents,['辨析']);
  assert.equal(opened.text.split('\n')[label.chapter.line],'### 核心论点');
  assert.ok(opened.text.length>550);
  assert.deepEqual(await lib.readNote(source,use,{...label,path:file(other)}),{problem:'changed'});
  await write(concept,'# 赠予\n\n已改写。');
  assert.deepEqual(await lib.readNote(source,use,label),{problem:'changed'});
  await eventually(()=>lib.caption(source,use)?.problem==='section');
  assert.equal((await lib.readNote(source,use,lib.caption(source,use))).text,undefined);
});

test('paged views count the entire library and filter before pagination',async t=>{
  const notes = sample();
  for (let i=0;i<129;i++) notes['稿件'+i+'.md'] = '[出典](./10_概念/赠予.md#辨析)';
  const {lib,file} = await fixture(t,notes);
  await lib.start();
  const page = (incoming,section)=>lib.relations(file(concept),null,{limit:60,pages:{incoming},section});
  assert.deepEqual(page(0).counts.incoming,{notes:131,uses:132,offset:0});
  assert.equal(page(120).incoming.length,12);
  const all = [0,60,120].flatMap(i=>page(i).incoming.map(r=>r.path+' '+r.from));
  assert.equal(new Set(all).size,132);
  assert.equal(page(0,'辨析').counts.incoming.uses,129);
  assert.equal(page(120,'辨析').incoming.length,9);
  assert.equal(page(120,'核心论点-1').incoming[0].rel,article);
  assert.equal(page(120,'核心论点-1').sections.length,2);
});

test('master switch, explicit selection, pause, cross-window drafts, library isolation and restart',async t=>{
  const {root,file,write} = await fixture(t);
  const alternate = await fixture(t,{'本库笔记.md':'只属于另一个资料夹'});
  const profile = await disk.mkdtemp(path.join(os.tmpdir(),'timaeus-profile-test-'));
  const powerMonitor = new (require('node:events').EventEmitter)();
  const notices = [], fs = require('node:fs');
  let chosen = root;
  const owner = {isDestroyed:()=>false};
  const service = createNoteService({
    profile,powerMonitor,notify:(type,data)=>notices.push(data),getRecent:()=>[{path:file(article)}],
    writeProfileJson:(f,data)=>fs.writeFileSync(f,JSON.stringify(data)),
    dialog:{showOpenDialog:async()=>({filePaths:[chosen]})},
    windows:{getWindows:()=>[owner],rendererEpoch:()=>1,noteDocument:()=>({filePath:file(article),dirty:true})}
  });
  t.after(async()=>{
    service.stop();
    await disk.rm(profile,{recursive:true,force:true,maxRetries:3});
  });
  const call = (op,data)=>service.request({op,epoch:service.state().epoch,...data},owner);
  const ready = ()=>eventually(()=>service.state().phase==='ready');
  service.settings({});
  assert.equal((await call('choose')).cancelled,true);
  service.saved(file(card));
  assert.equal(notices.length,0);
  service.settings({noteLinks:true});
  assert.equal((await call('status')).phase,'single');
  const uses = [{url:'../../10_概念/赠予.md#核心论点-1'},{url:'../../30_译名/赠予.md'}];
  const captions = ()=>call('captions',{file:file(article),uses});
  assert.ok((await captions()).cancelled);
  chosen = file(concept);
  assert.equal((await call('pick')).headings.at(-1).slug,'核心论点-1');
  assert.equal((await call('status')).root,'');
  assert.deepEqual(await disk.readdir(profile),[]);
  chosen = root;
  await call('choose');
  await ready();
  const stats = await call('relations',{file:file(concept)});
  assert.equal(stats.incoming.length,3);
  assert.deepEqual(stats.dirty,[file(article)]);
  const labels = await captions();
  assert.deepEqual(labels.map(l=>l.directory),['10_概念','30_译名']);
  assert.equal(labels[0].chapter.text,'核心论点');
  const read = ()=>call('readNote',{file:file(article),use:uses[0],expected:labels[0]});
  assert.equal((await read()).text,sample()[concept]);
  const defaults = service.state().exclusions.join(', ');
  await assert.rejects(call('scope',{text:'../另一个库'}),/文件或文件夹/);
  assert.equal(service.state().phase,'ready');
  await call('scope',{text:defaults+'，00_收集、00_收集, 本库笔记.md'});
  await ready();
  assert.equal(service.state().total,4);
  assert.equal(service.state().exclusions.filter(s=>s==='00_收集').length,1);
  assert.equal((await call('relations',{file:file(concept)})).incoming.length,1);
  assert.equal((await call('resolve',{file:file(article),use:{kind:'inline',url:'../../00_收集/读书卡.md'}})).problem,'excluded');
  service.saved(file(card));
  await wait(180);
  assert.equal(service.state().total,4);
  service.settings({noteLinks:false});
  service.settings({noteLinks:true});
  await ready();
  assert.equal(service.state().total,4);
  await call('scope',{text:defaults+', 本库笔记.md'});
  await ready();
  assert.equal((await call('relations',{file:file(concept)})).incoming.length,3);
  assert.equal(powerMonitor.listenerCount('resume'),1);
  const epoch = service.state().epoch;
  const inFlight = call('search',{query:''});
  service.settings({noteLinks:false});
  assert.ok((await inFlight).cancelled);
  assert.ok((await read()).cancelled);
  assert.ok((await captions()).cancelled);
  assert.equal(powerMonitor.listenerCount('resume'),0);
  const count = notices.length;
  await write(card,'取消了两条关联');
  service.saved(file(card));
  await wait(200);
  assert.equal(notices.length,count);
  assert.ok((await call('relations',{file:file(concept)})).cancelled);
  service.settings({noteLinks:true});
  await ready();
  assert.ok((await call('leave',{epoch})).cancelled);
  assert.equal((await call('relations',{file:file(concept)})).incoming.length,1);
  assert.equal((await call('search',{query:''})).rows[0].rel,article);
  assert.equal((await call('preview',{file:alternate.file('本库笔记.md')})).problem,'outside');
  assert.equal((await call('pause')).phase,'paused');
  assert.ok((await captions()).cancelled);
  assert.ok((await read()).cancelled);
  assert.equal(powerMonitor.listenerCount('resume'),0);
  assert.ok((await call('search',{query:''})).cancelled);
  await call('rebuild');
  chosen = alternate.root;
  await call('choose');
  await ready();
  assert.equal(service.state().root,alternate.root);
  assert.equal(service.state().exclusions.join(', '),defaults);
  assert.equal((await call('search',{query:''})).rows.length,1);
  assert.ok((await call('relations',{file:file(concept)})).outside);
  await call('leave');
  assert.equal(service.state().phase,'single');
  assert.equal(service.state().root,'');
  assert.equal(powerMonitor.listenerCount('resume'),0);
});


test('local anchors use real controls, honour explicit headings and stay within their manuscript',async t=>{
  const chapter = '正文[^甲]。\n\n> [^甲]: 见水位。\n\n';
  const local = '[脚注](#fn-%E7%94%B2) [首处][返回]\n\n[返回]: #fnref-甲';
  const missing = '[别篇](另一篇.md#fn-甲) [显式文件名](原稿.md#fn-甲)';
  const hidden = '\x60[^x]\x60 <span id="fnref-x">说明</span>\n\n~~~\n[^x]: 只是代码\n~~~\n\n[样例](#fnref-x) [不存在](#fn-x)';
  const conflict = '# fn-X\n\n# fn-X\n\n[^X]: 注\n\n[重名](#fn-X) [标题](#fn-x) [第二处](#fn-x-1)';
  const {lib,relations} = await fixture(t,{'原稿.md':chapter+local+'\n\n'+missing,'另一篇.md':chapter,
    '例子.md':hidden,'同名.md':conflict,'临时.md':'[位置](#h-127)'});
  await lib.start();
  const issues = name=>relations(name).issues.map(r=>r.label);
  assert.deepEqual(issues('原稿.md'),['别篇','显式文件名']);
  assert.deepEqual(issues('例子.md'),['样例','不存在']);
  assert.deepEqual(issues('同名.md'),['重名']);
  assert.equal(relations('临时.md').issues[0]?.target.problem,'session');
  assert.deepEqual(relations('原稿.md',local).issues.map(r=>r.label),['脚注','首处']);
  assert.deepEqual(relations('原稿.md',chapter+local).issues,[]);
  assert.deepEqual(lib.report().map(r=>r.label).sort(),['别篇','显式文件名','样例','不存在','重名','位置'].sort());
});
