'use strict';
// 以 Timaeus 为工作目录。约需两分半钟和 200 MiB 临时空间。
// node --test --test-concurrency=1 --test-timeout=40000 ../规划/99分/验收/1227-M34.cjs
// 模拟窗口、对话框和回执顺序。实际调用文件、恢复、IPC 的处理函数和编辑会话。
// 每项都从新建的空目录开始。保留真实计时器，以便长稿分片能够让出控制。
const test=require('node:test');
const {tmpdir}=require('node:os');
const afterIdle=()=>new Promise(r=>setTimeout(r,1270));
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const mod=f=>require(path.resolve(process.cwd(),f));
const {createDocumentStore}=mod('electron/document-store');
const {registerDocumentIPC}=mod('electron/document-ipc');
const {createManagedImages}=mod('electron/managed-images');
const {createRecovery,limits}=mod('electron/recovery');
const limit=limits.textBytes,PF=globalThis.PF={isElectron:true,recoveryLimits:limits,recovery(){},setTitle(){}};
for(const f of ['lexer','height-map','inline','highlighter','render','app'])mod('js/'+f);
const {MF}=globalThis;
assert.equal(limit,8*1024*1024);
assert.equal(limits.totalBytes,64*1024*1024);
const pre='河'.repeat(Math.floor(limit/3)),over=pre+'河',exact=pre+'ab',under=pre+'a';

// The main process has already written the new bytes when the renderer
// enters this barrier. Both sides advance independently until go().
function barrier(){
  const at=Promise.withResolvers();
  const go=Promise.withResolvers();
  return {
    at:at.promise,
    go:go.resolve,
    async stop(message){at.resolve(message);await go.promise;}
  };
}
function bytes(text,encoding='utf8'){
 if(encoding==='utf16be')return Buffer.concat([Buffer.from([254,255]),Buffer.from(text,'utf16le').swap16()]);
 if(encoding==='utf16le')return Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]);
 return Buffer.concat([Buffer.from([239,187,191]),Buffer.from(text)]);
}
async function paper(t,initial=over,encoding='utf8'){
 const parent=await fs.realpath(tmpdir());
 const root=await fs.mkdtemp(path.join(parent,'timaeus-receipt-'));
 t.after(async()=>{
   const actual=await fs.realpath(root);
   assert.equal(path.dirname(actual),parent);
   assert.equal(path.basename(actual),path.basename(root));
   assert.match(path.basename(actual),/^timaeus-receipt-[a-zA-Z0-9]{6}$/);
   await fs.rm(actual,{recursive:true,maxRetries:3});
 });
 const file=path.join(root,'甲.md'),other=path.join(root,'乙.md'),third=path.join(root,'丙.md'),backup=path.join(root,'恢复');
 await fs.writeFile(file,bytes(initial,encoding));await fs.writeFile(other,bytes('C',encoding));
 const store=createDocumentStore(),recovery=createRecovery(backup);
 const images=createManagedImages(path.join(root,'缓存'));
 return {root,file,other,third,backup,initial,encoding,store,recovery,images};
}
async function windowFor(p,open=true){
 const handlers=new Map(),actions=[],messages=[];
 const sender=Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,isCrashed:()=>false});
 const owner={webContents:sender,isDestroyed:()=>false};
 const state={epoch:1,choice:'cancel',saveTarget:p.third,saved:[]};
 const request=(op,arg)=>handlers.get(op)(arg,{sender});
 registerDocumentIPC({handle:(name,fn)=>handlers.set(name,fn),senderWin:()=>owner,addRecent(){},store:p.store,images:p.images,
    dialog:{showSaveDialog:async()=>state.saveTarget?{filePath:state.saveTarget}:{canceled:true}},
    windowManager:{rendererEpoch:()=>state.epoch,closingNormally:()=>false,setWindowFile:()=>true},
    recoveryEnabled:async()=>true,recovery:p.recovery
 });
 const app=new MF.App(),noop=()=>{};
 app.dom={findbar:{classList:{contains:()=>true}},welcome:{classList:{add:noop,contains:()=>true}}};
 app.virt={replaceRange:noop,setDocument:noop,setScrollTop:noop};
 app.editor={isEditing:()=>false,hasDocSelection:()=>false,clearDocSelection:noop,hideFloatingTableTools:noop};
 app.showLoading=app.hideLoading=app.setLoadProgress=app.hideFloatingBar=app.buildOutline=app.refreshRecent=noop;
 app.renderFilesList=app.updateStatus=app.updateChrome=app.scheduleCounts=app.scheduleOutline=noop;
 app.updateFileStatus=app.loadFolderForPath=app.focusReader=noop;
 app.updateTitle=()=>app.syncWindowMeta();
 app.toast=(...a)=>messages.push(a);
 app.showDialog=async d=>{actions.push(d);return typeof state.choice==='function'?state.choice(d):state.choice;};
 const rec=async(op,data)=>{
   const r=await request('draft:request',{op,data});
   if(op==='write'&&state.holdDraft){const h=state.holdDraft;state.holdDraft=null;await h.stop(r);}
   return r;
 };
 const write=async(op,args)=>{
  const mode=state.mode;state.mode=null;
  const actual=mode==='permission'?{error:'拒写',code:'permission'}:await request(op,args);
  state.saved.push({args,actual,mode});
  if(state.hold){const h=state.hold;state.hold=null;await h.stop(actual);}
  if(mode==='lost')throw new Error('回执丢失');
  if(mode==='io')return {error:'回执不明',code:'io-error'};
  return actual;
 };
 Object.assign(PF,{recovery:rec,setWindowFile:info=>request('win:setFile',info),
  read:(file,opts={})=>request('doc:read',{path:file,opening:true,...opts}),
  save:(file,text,expectedMtime,force,o)=>write('doc:save',{path:file,text,expectedMtime,force,...o}),
  saveAs:(name,text,defaultPath,o)=>write('doc:saveAs',{name,text,defaultPath,...o})});
 const load=async file=>app.openDoc(await PF.read(file));
 if(open){assert.ok(await load(p.file),JSON.stringify(messages));assert.equal(app.doc.serialize(),p.initial);}
 app.settings.recovery=true;app.settings.autoSave=false;
 const release=async()=>{
  clearTimeout(app._draft?.timer);app.cancelAutoSave();
  sender.emit('render-process-gone');state.epoch++;
  await p.recovery({},'list');
 };
 const tick=async()=>{const current=app._draft;await afterIdle();await current?.tail;};
 const edit=text=>{const result=app.applyEdit(0,text);assert.ok(result);assert.equal(app.doc.serialize(),text);};
 return {app,state,actions,messages,release,load,tick,edit};
}

// Each encoding includes a BOM. Read the bytes independently of the editor.

for(const mode of ['ok','lost','io'])for(const encoding of ['utf8','utf16le','utf16be']){
 test('late '+mode+' '+encoding+' then undo back above quota and restore twice',async t=>{

  const p=await paper(t,over,encoding),w=await windowFor(p),{app,state,actions}=w;
  assert.equal(Buffer.byteLength(over),limit+1);
  assert.equal(Buffer.byteLength(exact),limit);
  w.edit('R');
  await w.tick();
  const retained=app._draft.id;
  assert.ok(retained);
  const hold=state.hold=barrier();state.mode=mode;
  w.edit('A');const pending=app.save();
  const real=await hold.at;
  assert.ok(!real.error,JSON.stringify(real));
  assert.deepEqual(await fs.readFile(p.file),bytes('A',encoding));
  assert.ok(app.undo()&&app.undo());
  assert.equal(app.doc.serialize(),over);
  await w.tick();
  assert.match(app._draft.failure,/超过/);
  assert.equal(app._draft.id,retained);
  assert.equal(await app.confirmWindowClose(),'cancel');
  assert.equal(await app.replaceDocument(()=>w.load(p.other)),false);
  assert.equal(app.filePath,p.file);
  hold.go();
  assert.equal(await pending,mode==='ok');
  assert.ok(app.dirty);
  await w.tick();assert.match(app._draft.failure,/超过/);
  assert.equal(await app.confirmWindowClose(),'cancel');
  assert.match(actions.at(-1).detail,/本次未备份/);
  await w.release();
  const ids=await p.recovery({},'list');
  assert.deepEqual(ids.map(x=>x.id),[retained]);
  assert.equal((await p.recovery({},'read',{id:retained})).text,'R');
  const r=await windowFor(p,false);
  assert.ok(await r.app.restoreDraft(retained),JSON.stringify(r.messages));
  assert.equal(r.app.doc.serialize(),'R');
  assert.ok(r.app.dirty);
  assert.equal(r.app.filePath,null);
  assert.ok(r.messages.some(([m])=>m.includes('原件已变化')),JSON.stringify(r.messages));
  await r.tick();
  const id2=r.app._draft.id;
  assert.notEqual(id2,retained);
  r.edit(over);
  await r.tick();
  assert.match(r.app._draft.failure,/超过/);
  await r.release();
  const s=await windowFor(p,false);
  assert.ok(await s.app.restoreDraft(id2));
  assert.equal(s.app.doc.serialize(),'R');
  assert.ok(s.app.dirty);
  assert.deepEqual(await fs.readFile(p.file),bytes('A',encoding));
  assert.deepEqual(await fs.readFile(p.other),bytes('C',encoding));
  await s.release();
 });
}

// R is the last usable backup. Save A, undo twice before the reply, and
// resume the original document just above the single-draft quota.
async function begin(t,delayed=false,mode='ok'){

 const p=await paper(t,over,'utf16be'),w=await windowFor(p),{app,state}=w;
 w.edit('R');const old=app._draft;
 let draft,id;
 if(delayed){draft=state.holdDraft=barrier();await afterIdle();id=(await draft.at).id;}
 else {await w.tick();id=old.id;}
 assert.ok(id);
 const h=state.hold=barrier();state.mode=mode;
 if(mode==='cancelAs')state.saveTarget=null;
 w.edit('A');
 const pending=mode==='cancelAs'?app.saveAs():app.save();
 await h.at;
 if(mode==='ok')assert.deepEqual(await fs.readFile(p.file),bytes('A',p.encoding));
 assert.ok(app.undo()&&app.undo());
 assert.equal(app.doc.serialize(),over);
 assert.ok(app.dirty);
 if(!delayed)await w.tick();else await afterIdle();
 return {p,w,app,state,old,id,draft,h,pending};
}
const read=(p,id)=>p.recovery({},'read',{id});
const list=async p=>(await p.recovery({},'list')).map(x=>x.id);
const flush=async old=>{await old.tail;await new Promise(setImmediate);};

const sequences=[[under],[exact],[over],[exact,over],[under,over,exact,over]];
for(const seq of sequences)test('cross boundary '+seq.map(x=>Buffer.byteLength(x)).join('/'),async t=>{
 const {p,w,app,id,h,pending}=await begin(t);let expected='R';
 let a=0;
 for(const text of seq){
  if(app.doc.serialize()!==text)w.edit(text);
  await w.tick();
  if(Buffer.byteLength(text)>limit)assert.match(app._draft.failure,/超过/);
  else{expected=text;assert.equal(app._draft.failure,'');}
  if(!a++){h.go();assert.ok(await pending);assert.ok(app.dirty);await w.tick();}
  assert.equal(app._draft.id,id);
 }
 await w.release();assert.deepEqual(await list(p),[id]);
 const r=await windowFor(p,false);
 assert.ok(await r.app.restoreDraft(id));
 assert.equal(r.app.doc.serialize(),expected);
 assert.ok(r.app.dirty);
 await r.release();
 assert.deepEqual(await fs.readFile(p.file),bytes('A',p.encoding));
});

for(const draftFirst of [false,true])test('delayed draft before delayed save? '+draftFirst,async t=>{
 const {p,w,app,id,h,pending,draft,old}=await begin(t,true);
 if(draftFirst){draft.go();await old.tail;h.go();assert.ok(await pending);}
 else {h.go();assert.ok(await pending);draft.go();await old.tail;}
 await w.tick();
 assert.equal(app._draft.id,id);
 assert.match(app._draft.failure,/超过/);
 assert.ok(app.dirty);
 assert.equal(await app.confirmWindowClose(),'cancel');
 await w.release();
 assert.deepEqual(await list(p),[id]);
 assert.equal((await read(p,id)).text,'R');
});

for(const external of [false,true])test('queued save B with external change? '+external,async t=>{
 const {p,w,app,state,old,id,h,pending}=await begin(t);
 const queued=app.save();if(external)await fs.writeFile(p.file,bytes('外改C',p.encoding));
 h.go();
 assert.ok(await pending);
 assert.equal(await queued,!external);
 assert.equal(state.saved.length,2);
 assert.ok(state.saved[0].actual.version.digest);
 assert.equal(state.saved[1].args.expectedVersion.digest,state.saved[0].actual.version.digest);
 if(external){
  assert.ok(app.dirty);assert.ok(app._savePause);
  assert.equal(await app.confirmWindowClose(),'cancel');
  await w.tick();assert.match(app._draft.failure,/超过/);
  await w.release();
  assert.deepEqual(await list(p),[id]);
  assert.equal((await read(p,id)).text,'R');
  assert.deepEqual(await fs.readFile(p.file),bytes('外改C',p.encoding));
 }else{
  assert.ok(!app.dirty);
  assert.equal(app._draft,null);
  await flush(old);
  await w.release();
  assert.deepEqual(await list(p),[]);
  assert.deepEqual(await fs.readFile(p.file),bytes(over,p.encoding));
 }
});

for(const mode of ['permission','cancelAs'])test('known no publish '+mode,async t=>{
 const {p,w,app,old,h,pending}=await begin(t,false,mode);
 h.go();assert.equal(await pending,false);
 assert.ok(!app.dirty);
 assert.equal(app._draft,null);
 await flush(old);
 await w.release();
 assert.deepEqual(await list(p),[]);
 assert.deepEqual(await fs.readFile(p.file),bytes(over,p.encoding));
});

for(const draftFirst of [false,true])test('discard and switch with pending save, queue and draft, draft first? '+draftFirst,async t=>{
 const {p,w,app,id,h,pending,draft,old,state}=await begin(t,true);
 const queued=app.save();state.choice='discard';
 assert.ok(await app.replaceDocument(()=>w.load(p.other)));
 w.edit('C-新字');
 await w.tick();
 const id2=app._draft.id;
 assert.ok(id2&&id2!==id);
 if(draftFirst){draft.go();await flush(old);h.go();}else{h.go();await pending;draft.go();await flush(old);}
 assert.equal(await pending,false);
 assert.equal(await queued,false);
 assert.equal(app.doc.serialize(),'C-新字');
 assert.ok(app.dirty);
 assert.equal(app.filePath,p.other);
 assert.equal(app._draft.id,id2);
 assert.equal(app._draft.failure,'');
 assert.equal(state.saved.length,1);
 await w.release();
 assert.deepEqual(await list(p),[id2]);
 assert.equal((await read(p,id2)).text,'C-新字');
 assert.deepEqual(await fs.readFile(p.file),bytes('A',p.encoding));
 assert.deepEqual(await fs.readFile(p.other),bytes('C',p.encoding));
});

test('restore as untitled and save as copy while crossing quota',async t=>{
 const {p,w,id,h,pending}=await begin(t);
 h.go();
 assert.ok(await pending);
 await w.release();
 const r=await windowFor(p,false),{app,state}=r;
 assert.ok(await app.restoreDraft(id));
 await r.tick();
 const id2=app._draft.id;assert.ok(id2&&id2!==id);
 r.edit('A副');
 const g=state.hold=barrier(),s=app.saveAs();
 const real=await g.at;
 assert.ok(real&&!real.error,JSON.stringify(real));
 r.edit(over);
 await r.tick();
 g.go();
 assert.ok(await s);
 assert.ok(app.dirty);
 assert.equal(app.filePath,p.third);
 await r.tick();
 assert.match(app._draft.failure,/超过/);
 assert.equal(await app.confirmWindowClose(),'cancel');
 assert.equal(await app.replaceDocument(()=>r.load(p.other)),false);
 assert.deepEqual(await fs.readFile(p.file),bytes('A',p.encoding));
 assert.deepEqual(await fs.readFile(p.third),bytes('A副',p.encoding));
 await r.release();
 assert.equal((await read(p,id)).text,'R');
 assert.equal((await read(p,id2)).text,'R');
 const u=await windowFor(p,false);
 assert.ok(await u.app.restoreDraft(id2));
 assert.equal(u.app.fileFormat.encoding,p.encoding);
 assert.equal(u.app.fileFormat.bom,true);
 assert.equal(u.app.doc.serialize(),'R');
 assert.ok(u.app.dirty);
 await u.release();
});

// The JSON budget is shared by all windows. Other sessions keep their own
// active files while this writer is waiting for its save acknowledgement.
async function fillRecovery(p,owner){
  const names=await fs.readdir(p.backup);
  const sizes=await Promise.all(names.map(n=>fs.stat(path.join(p.backup,n))));
  let room=limits.totalBytes-sizes.reduce((s,f)=>s+f.size,0);
  const name='余量.md';
  const header=Buffer.byteLength(JSON.stringify({name,text:'',id:'0'.repeat(36)}));
  const drafts=[];
  while(room>0){
    assert.ok(room>=header);
    const text=room-header>=limit?exact:'a'.repeat(room-header);
    const added=await p.recovery(owner,'write',{name,text});
    drafts.push(added);
    const stat=await fs.stat(added.path);
    assert.equal(stat.size,header+Buffer.byteLength(text));
    room-=stat.size;
  }
  assert.equal(room,0);
  return drafts;
}

for(const freeSpace of [false,true])test('full shared recovery directory, clear one slot? '+freeSpace,async t=>{
  const {p,w,app,id,h,pending}=await begin(t);
  const other={},drafts=await fillRecovery(p,other);
  w.edit('已确认的下一句'.repeat(80));
  await w.tick();
  assert.match(app._draft.failure,/空间已满/);
  assert.equal(app._draft.id,id);
  h.go();
  assert.ok(await pending);
  await w.tick();
  assert.ok(app.dirty);
  assert.equal(await app.confirmWindowClose(),'cancel');
  assert.match(w.actions.at(-1).detail,/本次未备份/);
  assert.match(app._draft.failure,/空间已满/);
  const expected=freeSpace?'中。':'R';
  if(freeSpace){
    await p.recovery(other,'remove',{id:drafts.pop().id});
    w.edit(expected);
    await w.tick();
    assert.equal(app._draft.id,id);
    assert.equal(app._draft.failure,'');
  }
  await w.release();
  assert.deepEqual(await list(p),[id]);
  assert.equal((await read(p,id)).text,expected);
  const r=await windowFor(p,false);
  assert.ok(await r.app.restoreDraft(id));
  assert.equal(r.app.doc.serialize(),expected);
  assert.ok(r.app.dirty);
  assert.equal(r.app.filePath,null);
  if(!freeSpace){
    await r.tick();
    assert.match(r.app._draft.failure,/空间已满/);
    assert.equal((await read(p,id)).text,'R');
    assert.equal(await r.app.confirmWindowClose(),'cancel');
  }
  await r.release();
  await p.recovery(other,'release');
  const all=await list(p);
  for(const draft of drafts)assert.ok(all.includes(draft.id));
  assert.deepEqual(await fs.readFile(p.file),bytes('A',p.encoding));
});
