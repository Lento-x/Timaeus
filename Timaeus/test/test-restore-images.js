'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {registerDocumentIPC} = require('../electron/document-ipc');
const {createDocumentStore} = require('../electron/document-store');
const {createManagedImages} = require('../electron/managed-images');
const {createRecovery,limits} = require('../electron/recovery');

const PF = globalThis.PF = {isElectron:true,recoveryLimits:limits,recovery(){},setTitle(){}};
require('../js/lexer');
require('../js/height-map');
require('../js/inline');
require('../js/highlighter');
require('../js/render');
require('../js/app');
const {MF} = globalThis;
const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="7"><rect width="5" height="7" fill="blue"/></svg>');
const absent = file => assert.rejects(fs.stat(file),{code:'ENOENT'});

// Use real model history, restore, metadata and save requests. No live window.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-restore-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const cache = path.join(root,'cache'), drafts = path.join(root,'drafts');
  const images = createManagedImages(cache), recovery = createRecovery(drafts);
  const handlers = new Map(), sender = {mainFrame:{},isDestroyed:()=>false,isCrashed:()=>false};
  const owner = {webContents:sender,isDestroyed:()=>false};
  const state = {epoch:1,prompts:[],choice:0};
  const embedImages = registerDocumentIPC({
    handle:(key,fn)=>handlers.set(key,fn),senderWin:()=>owner,addRecent(){},
    windowManager:{rendererEpoch:()=>state.epoch,setWindowFile:()=>true},
    store:createDocumentStore(),images,dialog:{
      showSaveDialog:async()=>({filePath:state.target}),
      async showMessageBox(_owner,question) {
        state.prompts.push(question);
        await state.onQuestion?.();
        return {response:state.choice};
      }
    },
    async recovery(...args) {
      const result = await recovery(...args);
      if (args[1]==='read') await state.onRead?.(result);
      return result;
    }
  });
  const call = (key,arg) => handlers.get(key)(arg,{sender});
  Object.assign(PF,{
    recovery:(op,data)=>call('draft:request',{op,data}),
    setWindowFile:info=>call('win:setFile',info),
    saveAs:(_name,text,_defaultPath,options)=>call('doc:saveAs',{...options,text}),
    save:(path,text,expectedMtime,force,options)=>call('doc:save',{...options,path,text,expectedMtime,force})
  });
  const app = new MF.App(), noop = ()=>{}, messages=[];
  const classList = {contains:()=>true,add:noop};
  app.dom = {findbar:{classList},welcome:{classList}};
  app.virt = {setDocument:noop,setScrollTop:noop};
  app.editor = {isEditing:()=>false,hasDocSelection:()=>false,clearDocSelection:noop,hideFloatingTableTools:noop};
  app.showLoading = app.hideLoading = app.hideFloatingBar = app.buildOutline = app.refreshRecent = noop;
  app.renderFilesList = app.updateStatus = app.updateChrome = app.scheduleCounts = app.scheduleOutline = noop;
  app.updateFileStatus = app.loadFolderForPath = app.focusReader = noop;
  app.toast = app.showDialog = message=>{messages.push(message);};
  const backup = async (source,text,imageOrigins,format) => {
    const session = {};
    const {id} = await recovery(session,'write',{source,text,name:'岸.md',imageOrigins,format});
    await recovery(session,'release');
    return id;
  };
  const saveAs = async dir => {
    state.target = path.join(root,dir,'岸.md');
    await fs.mkdir(path.dirname(state.target),{recursive:true});
    assert.ok(await app.saveAs(),JSON.stringify(messages));
    assert.equal(app.filePath,state.target);
    return state.target;
  };
  return {root,cache,images,backup,call,app,state,saveAs,messages,embedImages,sender};
}

test('SVG drops retain exact bytes through IPC, first save and Save As',async t=>{
  const {call,images,root,app} = await fixture(t);
  assert.ok(await app.openText('原稿','图册.md',null));
  const source = Buffer.from('\ufeff<?xml version="1.0"?>\r\n<!-- 水色 -->\r\n'+bytes.toString()+'\r\n');
  const write = ext=>call('doc:saveImage',{docPath:null,dataBase64:source.toString('base64'),ext});
  const saved = await write(MF.imageFormats.fileExtension({type:'image/svg+xml'}));
  assert.match(saved.src,/^\.assets\/timaeus-[a-f0-9]{64}\.svg$/);
  for (const alias of ['SVG','svg+xml','svgxml']) assert.equal((await write(alias)).src,saved.src);
  for (const ext of ['..\\图.svg','svg.html','svg+xml;','__proto__',['svg']]) {
    await assert.rejects(images.paste(null,source,ext),/不支持/);
  }
  const first = path.join(root,'草稿','图册.md'), next = path.join(root,'清稿','图册.md');
  await images.prepare(null,first,'![原图]('+saved.src+')');
  await images.prepare(first,next,'![水][图]\r\n\r\n[图]: <./'+saved.src+'> "图名"');
  for (const file of [saved.path,...[first,next].map(md=>path.join(path.dirname(md),saved.src))]) {
    assert.deepEqual(await fs.readFile(file),source);
  }
});

test('optional recovery metadata never blocks access to the only copy of the text',async t=>{
  const {backup,app,messages,saveAs} = await fixture(t);
  const text = '旧渡口\r\n\r\n水深 3 尺。\n末页🌙';
  const invalid = [
    {encoding:'utf16le',bom:false,lossy:false}, {encoding:'utf8',bom:1,lossy:false},
    {encoding:'utf8',bom:true,lossy:'yes'}, {encoding:'constructor',bom:true,lossy:false}
  ];
  for (const [i,format] of [undefined,...invalid].entries()) {
    const id = await backup(null,text,undefined,format);
    messages.length = 0;
    assert.ok(await app.restoreDraft(id));
    assert.equal(app.fileFormat,null);
    assert.ok(!app.filePath && app.dirty);
    assert.equal(messages.some(m=>String(m).includes('编码记录不完整')),!!format);
    const copy = await saveAs('恢复'+i);
    assert.deepEqual(await fs.readFile(copy),Buffer.from(text));
  }
});

test('desktop HTML keeps a verified recovery picture after Save As and Undo without disclosing either directory',async t=>{
  const {root,images,backup,app,state,saveAs,embedImages,sender} = await fixture(t);
  const original = path.join(root,'原稿','岸.md');
  const image = await images.paste(original,bytes,'svg');
  const text = '正文 ![水尺][图]\r\n\r\n[图]: ./'+image.src;
  assert.ok(await app.restoreDraft(await backup(original,text)));
  const previous = [globalThis.document,globalThis.getComputedStyle,PF.export];
  t.after(()=>{ [globalThis.document,globalThis.getComputedStyle,PF.export] = previous; });
  globalThis.document = {documentElement:{},createElement:()=>({content:{querySelectorAll:()=>[]}})};
  globalThis.getComputedStyle = ()=>({getPropertyValue:()=>''});
  let page, proof, draft;
  PF.export = async (_name,html,_filters,_base,report)=>{
    draft = html;
    proof = report.portable;
    page = proof && await embedImages({sender},proof)(html);
    return {name:'交付.html'};
  };
  for (const step of ['restored','undone']) {
    if (step==='undone') {
      assert.ok(app.mergeBlocks(0,app.doc.blockCount()-1,'删图稿').changed);
      const copy = await saveAs('交付');
      assert.ok(app.undo());
      assert.equal(await fs.readFile(copy,'utf8'),'删图稿');
      await absent(path.join(path.dirname(copy),'.assets'));
    }
    assert.ok(await app.exportHtml());
    assert.ok(page?.includes('src="data:image/svg+xml;base64,'+bytes.toString('base64')+'"'),step);
    assert.doesNotMatch(page,/file:|timaeus-asset-/);
    assert.equal(app.doc.serialize(),text);
  }
  const other = await images.paste(null,Buffer.from('other window'),'png');
  const read = t.mock.method(fs,'readFile');
  for (const proposal of [
    {...proof,text:'\x60![]('+image.src+')\x60'},
    {...proof,text:'<img src="'+image.src+'" onerror="void 0">'},
    {...proof,text:'<img src="'+image.src+'">',syntax:{...proof.syntax,html:false}},
    {...proof,text:'<img src="'+other.src+'">',names:[other.src]},
    {...proof,text:'<!-- ![]('+image.src+') -->'},
    {...proof,text:'![]('+other.src+')',names:[other.src]},
    {...proof,text:'![]('+pathToFileURL(other.path).href+')'},
    {...proof,text:proof.text+'\n\ntimaeus-asset-'+proof.key+'-0/'}
  ]) assert.ok(!await embedImages({sender},proposal)(draft));
  const late = embedImages({sender},proof);
  const stat = fs.lstat;
  const repeated = t.mock.method(fs,'lstat',async file=>{
    const info = await stat(file);
    // One occurrence fits. Two would exceed the cap after Base64 expansion.
    if (info.isFile()) info.size = 13*1024*1024;
    return info;
  });
  await assert.rejects(late(draft+draft),{code:'image-limit'});
  repeated.mock.restore();
  t.mock.method(fs,'lstat',async file=>{
    const info = await stat(file);
    if (info.isFile()) state.epoch++;
    return info;
  });
  assert.ok(!await late(draft));
  assert.equal(late.valid(),false);
  assert.ok(!await late(draft));
  assert.equal(read.mock.callCount(),0);
});

for (const named of [true,false]) for (const reference of [true,false]) {
  test('restore '+(named?'named':'untitled')+' draft, remove '+(reference?'reference only':'direct image')+
    ', save in two folders and undo',async t=>{
    const {root,cache,images,backup,app,saveAs,messages} = await fixture(t);
    const source = named ? path.join(root,'原件','岸.md') : null;
    const image = await images.paste(source,bytes,'svg');
    const other = await images.paste(null,Buffer.from('example'),'png');
    const intro = '轻舟  \r\n\r\n', example = '\n\n    ![]('+other.src+')';
    const body = intro+(reference?'![岸][图]\r\n\r\n[图]: '+image.src:'![岸]('+image.src+')')+example;
    const cut = intro+(reference?'[图]: '+image.src:'去图稿')+example;
    if (source) await fs.writeFile(source,'校对者的原件');
    const id = await backup(source,body);
    assert.ok(await app.restoreDraft(id),JSON.stringify(messages));
    assert.ok(app.dirty && !app.filePath);
    const cached = path.join(cache,image.src);
    assert.deepEqual(await fs.readFile(cached),bytes);
    assert.ok(app.mergeBlocks(0,app.doc.blockCount()-1,cut).changed);
    assert.equal(app.doc.serialize(),cut);
    const first = await saveAs('初校 # %'), second = await saveAs('二校');
    for (const file of [first,second]) {
      await absent(path.join(path.dirname(file),'.assets'));
      assert.equal(await fs.readFile(file,'utf8'),cut);
    }
    assert.ok(app.undo() && app.dirty);
    assert.equal(app.doc.serialize(),body);
    const opts = app.renderOpts();
    const rendered = app.doc.blocks.map(b=>MF.renderBlock(app.doc.li,b,opts)).join('');
    const before = rendered.includes('src="'+pathToFileURL(cached).href+'"');
    assert.ok(await app.save());
    assert.equal(app.dirty,false);
    assert.equal((await createDocumentStore().readDoc(second)).text,body);
    const delivered = path.join(path.dirname(second),image.src);
    assert.deepEqual(await fs.readFile(delivered),bytes);
    assert.ok(before,'undo must resolve to the recovered image until it is copied');
    await absent(path.join(path.dirname(first),'.assets'));
    await absent(path.join(path.dirname(second),other.src));
    await fs.rename(cached,cached+'.away');
    const third = await saveAs('终稿');
    assert.deepEqual(await fs.readFile(path.join(path.dirname(third),image.src)),bytes);
    assert.equal(await fs.readFile(first,'utf8'),cut);
    if (source) assert.equal(await fs.readFile(source,'utf8'),'校对者的原件');
  });
}

test('missing or damaged recovery images warn and cannot pass an ordinary save after undo',async t=>{
  const {images,backup,app,saveAs,messages} = await fixture(t);
  const image = await images.paste(null,bytes,'svg');
  const body = '江心![舟]('+image.src+')', cut = '江心';
  const id = await backup(null,body);
  await fs.rename(image.path,image.path+'.away');
  assert.ok(await app.restoreDraft(id));
  assert.ok(messages.some(m=>typeof m==='string' && m.includes('图片')));
  assert.equal(MF.inline.resolveUrl(image.src,app.renderOpts(),true),'');
  assert.ok(app.applyEdit(0,cut).changed);
  const target = await saveAs('交稿');
  assert.ok(app.undo());
  for (const failure of ['missing','damaged']) {
    if (failure==='damaged') await fs.writeFile(image.path,'错图');
    assert.equal(MF.inline.resolveUrl('./'+image.src,app.renderOpts(),true),'',failure);
    assert.equal(await app.save(),false,failure);
    assert.ok(app.dirty);
    assert.equal(await fs.readFile(target,'utf8'),cut);
  }
  await fs.writeFile(image.path,bytes);
  assert.ok(await app.save());
  assert.equal(await fs.readFile(target,'utf8'),body);
  assert.deepEqual(await fs.readFile(path.join(path.dirname(target),image.src)),bytes);
});

test('a cancelled, outdated or consumed read cannot lend its recovery images to a different draft',async t=>{
  const {images,backup,app,saveAs,call,state} = await fixture(t);
  const image = await images.paste(null,bytes,'svg');
  const id = await backup(null,'![舟]('+image.src+')');
  const read = () => call('draft:request',{op:'read',data:{id}});
  const paused = Promise.withResolvers(), resume = Promise.withResolvers();
  state.onRead = () => { paused.resolve(); return resume.promise; };
  const stale = read();
  await paused.promise;
  state.onRead = null;
  const selected = await read();
  resume.resolve();
  assert.equal((await stale).code,'window-expired');
  assert.ok(await app.openText('无关短札','岸.md',null));
  await saveAs('另稿');
  assert.ok(!app._pendingImages?.size);
  assert.ok(await app.openDoc({name:'旧回执',text:'换稿',restoreTicket:selected.restoreTicket}));
  await saveAs('另稿二');
  assert.ok(!app._pendingImages?.size);
  const next = await read();
  state.epoch++;
  assert.ok(await app.openDoc({name:'另一窗口',text:'新文',restoreTicket:next.restoreTicket}));
  await saveAs('第三稿');
  assert.ok(!app._pendingImages?.size);
});

test('one missing original does not strand other images, including a paste still in the cache',async t=>{
  const {root,cache,images,backup,app,saveAs,messages} = await fixture(t);
  const source = path.join(root,'初稿','岸.md');
  const missing = await images.paste(source,Buffer.from('lost'),'png');
  const intact = await images.paste(source,bytes,'svg');
  const late = await images.paste(null,Buffer.from('late'),'png');
  const body = '![岸](<./'+intact.src+'>)\r\n\r\n![船]('+late.src+')';
  const id = await backup(source,'![旧]('+missing.src+')\r\n\r\n'+body,[[path.basename(late.src),null]]);
  await fs.rename(missing.path,missing.path+'.away');
  assert.ok(await app.restoreDraft(id));
  assert.ok(messages.some(m=>typeof m==='string' && m.includes('图片')));
  const opts = app.renderOpts();
  assert.equal(MF.inline.resolveUrl(missing.src,opts,true),'');
  assert.equal(MF.inline.resolveUrl('./'+intact.src+'#1',opts,true),images.cacheBase+intact.src+'#1');
  assert.equal(MF.inline.resolveUrl(late.src,opts,true),images.cacheBase+late.src);
  assert.deepEqual(await fs.readFile(path.join(cache,intact.src)),bytes);
  assert.equal(await fs.readFile(late.path,'utf8'),'late');
  await absent(path.join(path.dirname(source),late.src));
  assert.ok(app.mergeBlocks(0,app.doc.blockCount()-1,body).changed);
  const target = await saveAs('校稿');
  assert.equal(await fs.readFile(target,'utf8'),body);
  assert.deepEqual(await fs.readFile(path.join(path.dirname(target),intact.src)),bytes);
  assert.equal(await fs.readFile(path.join(path.dirname(target),late.src),'utf8'),'late');
  await absent(path.join(path.dirname(target),missing.src));
  assert.ok(app.undo());
  assert.equal(await app.save(),false);
  assert.ok(app.dirty);
  assert.equal(await fs.readFile(target,'utf8'),body);
});

for (const back of [false,true]) {
  test((back?'return to the original folder':'new name in the same folder')+
    ' checks a missing or changed image without borrowing a cached copy',async t=>{
    const {root,images,app,call,state,saveAs} = await fixture(t);
    const source = path.join(root,'Original','draft.md');
    const image = await images.paste(source,bytes,'svg');
    const cached = await images.paste(null,bytes,'svg');
    const body = '轻舟  \r\n\r\n![水尺][图]\r\n\r\n[图]: <./'+image.src+'>';
    const cut = '轻舟  \r\n\r\n[图]: <./'+image.src+'>';
    await fs.writeFile(source,body);
    assert.ok(await app.openDoc(await call('doc:read',{path:source,opening:true})));
    const prepare = t.mock.method(images,'prepare');
    assert.ok(await app.save());
    state.target = source;
    assert.ok(await app.saveAs());
    assert.equal(prepare.mock.callCount(),0,'ordinary saves keep their existing fast path');
    if (process.platform==='win32') {
      state.target = path.join(root,'ORIGINAL','DRAFT.MD');
      assert.ok(await app.saveAs());
      state.target = source;
      assert.ok(await app.saveAs());
    }
    const sameFileChecks = prepare.mock.callCount();
    if (back) {
      assert.ok(app.mergeBlocks(0,app.doc.blockCount()-1,cut).changed);
      const interim = await saveAs('中间稿');
      await absent(path.join(path.dirname(interim),'.assets'));
      assert.ok(app.undo());
      assert.equal(app.doc.serialize(),body);
    }
    const active = app.filePath;
    state.target = path.join(root,'Original','交稿.md');
    await fs.rename(image.path,image.path+'.away');
    for (const failure of ['missing','changed']) {
      if (failure==='changed') await fs.writeFile(image.path,'错图');
      assert.equal(await app.saveAs(),false,failure);
      assert.equal(app.filePath,active);
      assert.equal(app.doc.serialize(),body);
      assert.equal(await fs.readFile(source,'utf8'),body);
      assert.deepEqual(await fs.readFile(cached.path),bytes);
      await absent(state.target);
    }
    assert.equal(await fs.readFile(image.path,'utf8'),'错图');
    await fs.writeFile(image.path,bytes);
    const before = await fs.stat(image.path,{bigint:true});
    assert.ok(await app.saveAs());
    assert.equal(await fs.readFile(state.target,'utf8'),body);
    const after = await fs.stat(image.path,{bigint:true});
    assert.equal(after.ino,before.ino);
    assert.equal(after.mtimeNs,before.mtimeNs);
    const other = path.join(root,'另处');
    await fs.mkdir(other);
    state.target = path.join(other,'交稿.md');
    assert.ok(await app.saveAs());
    assert.deepEqual(await fs.readFile(path.join(other,image.src)),bytes);
    assert.equal(await fs.readFile(state.target,'utf8'),body);
    assert.equal(sameFileChecks,0,'a case alias is still the same file');
  });
}


test('first folder is an explicit choice for real relative pictures, before copying even a managed image',async t=>{
  const {app,state,images,backup,root} = await fixture(t);
  const src = path.join(root,'初稿','水上.md');
  const plate = await images.paste(src,bytes,'svg');
  const raw = '![原图]('+plate.src+')\r\n\r\n![新稿][船]\r\n\r\n[船]: ./图/江水.png';
  assert.ok(await app.restoreDraft(await backup(src,raw)));
  state.target = path.join(root,'复原','水上.md');
  await fs.mkdir(path.dirname(state.target));
  const image = path.join(path.dirname(state.target),plate.src);
  assert.equal(await app.save(),false);
  assert.equal(state.prompts.length,1);
  assert.equal(state.prompts[0].defaultId,0);
  assert.equal(state.prompts[0].cancelId,0);
  assert.match(state.prompts[0].detail,/同名/);
  await absent(state.target);
  await absent(image);
  assert.ok(app.dirty && !app.filePath);
  assert.equal(app.readDraft(),raw);
  state.choice = 1;
  assert.ok(await app.save());
  assert.deepEqual(await fs.readFile(image),bytes);
  assert.equal(await fs.readFile(state.target,'utf8'),raw);
  assert.ok(await app.save());
  assert.equal(state.prompts.length,2);
  assert.equal(await fs.readFile(state.target,'utf8'),raw);
});

test('a late folder confirmation cannot save another document',async t=>{
  const {app,state,root} = await fixture(t);
  assert.ok(await app.openText('<figure><img src="图.png"><figcaption>水尺</figcaption></figure>','稿.md',null));
  state.target = path.join(root,'岸.md');
  state.choice = 1;
  state.onQuestion = ()=>{ state.epoch++; };
  assert.equal(await app.save(),false);
  assert.equal(state.prompts.length,1);
  await absent(state.target);
});

test('examples, remote references, unused definitions and verified images need no folder warning',async t=>{
  const {app,state,images,backup,saveAs} = await fixture(t);
  const cached = await images.paste(null,bytes,'svg');
  const text = ['![水]('+cached.src+')','![外](https://example.org/1.png)','[不用]: ./图.png',
    '<div><picture><source srcset="图.png 1x, 大图.png 2x"></picture></div>',
    '<!-- ![图](图.png) -->','~~~\n<img src="图.png">\n~~~','\x60![图](图.png)\x60','\\![图](图.png)'].join('\n\n');
  assert.ok(await app.restoreDraft(await backup(null,text)));
  const file = await saveAs('证据');
  assert.equal(state.prompts.length,0);
  assert.equal(await fs.readFile(file,'utf8'),text);
  assert.deepEqual(await fs.readFile(path.join(path.dirname(file),cached.src)),bytes);
});

test('a generated name from another draft cannot read or copy that draft’s cache',async t=>{
  const {app,state,images,root,call} = await fixture(t);
  const other = await images.paste(null,bytes,'svg');
  const raw = '文中 ![船](./'+other.src+')';
  assert.ok(await app.openText(raw,'岛.md',null));
  const own = await call('doc:saveImage',{docPath:null,dataBase64:Buffer.from('my picture').toString('base64'),ext:'png'});
  app._imageBases.add(own.assetBase);
  app._pendingImages = new Map([[own.src,own.assetBase]]);
  assert.equal(MF.inline.resolveUrl(other.src,app.renderOpts(),true),'');
  const read = t.mock.method(fs,'readFile');
  state.target = path.join(root,'交付.md');
  state.choice = 1;
  assert.equal(await app.save(),false);
  assert.ok(read.mock.calls.every(c=>c.arguments[0]!==other.path));
  await absent(state.target);
  await absent(path.join(root,other.src));
  assert.equal(app.readDraft(),raw);
  assert.ok(!app.filePath);
});
