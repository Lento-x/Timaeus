'use strict';

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function source(name) {
  return fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8');
}

const platform = source('math-sheet.js') + '\n' + source('image-formats.js') + '\n' + source('platform.js');
const documentModule = source('app-document.js');

function browser(overrides = {}) {
  const state = { open: [], save: [], saveCalls: [] };
  const context = vm.createContext({
    Blob, TextEncoder, TextDecoder, crypto: webcrypto,
    showOpenFilePicker: async () => [state.open.shift()],
    showSaveFilePicker: async (options) => {
      state.saveCalls.push(options.suggestedName);
      return state.save.shift();
    },
    ...overrides
  });
  vm.runInContext(platform, context);
  return { PF: context.PF, state, context };
}

test('dropped image types round-trip through canonical file names and browser data URLs', async () => {
  const {PF,context} = browser();
  const images = context.MF.imageFormats;
  assert.deepEqual([...images.pickerExtensions].sort(),['avif','bmp','gif','jpeg','jpg','png','svg','webp']);
  for (const ext of images.pickerExtensions) {
    const file = 'timaeus-'+'a'.repeat(64)+'.'+ext;
    assert.equal(images.managedImage.exec('./.assets/'+file+'#图')?.[1],file);
    assert.equal(images.managedImage.test('../.assets/'+file),false);
    assert.equal(images.managedImage.test('.assets/'+file+'.html'),false);
    assert.equal(images.fileExtension({name:file}),ext);
    assert.ok(images.dataPrefix(ext));
  }
  for (const [type,ext,mime] of [
    ['image/svg+xml','svg','svg+xml'],['IMAGE/SVG+XML; charset=utf-8','svg','svg+xml'],
    ['image/png','png','png'],['image/jpeg','jpg','jpeg'],['image/tiff','tiff','tiff'],
    ['image/vnd.microsoft.icon','ico','x-icon'],['image/webp','webp','webp']
  ]) {
    assert.equal(images.fileExtension({type,name:'图'}),ext);
    const {src} = await PF.saveImage(null,'YWJj',ext);
    assert.equal(src,'data:image/'+mime+';base64,YWJj');
    assert.equal(images.base64Info(src).dataBytes,3);
  }
  for (const type of ['','text/xml','application/xml','application/octet-stream']) {
    assert.equal(images.fileExtension({type,name:'渡口.新.SVG'}),'svg');
    assert.equal(images.fileExtension({type,name:'渡口.svg.xml'}),'');
  }
  for (const type of ['text/html','image/svg+xml-extra','application/javascript']) {
    assert.equal(images.fileExtension({type,name:'渡口.svg'}),'');
  }
  assert.equal((await PF.saveImage(null,'YWJj','svg+xml')).src,'data:image/svg+xml;base64,YWJj');
  assert.ok((await PF.saveImage(null,'YWJj','html')).error);
});

class Handle {
  constructor(text, name = 'note.md') {
    Object.assign(this, { name, text, mtime: 100, writes: [], opens: 0, aborts: 0 });
  }

  async getFile() {
    if (this.readError) throw this.readError;
    const file = new Blob([this.text]);
    return Object.assign(file, { name: this.name, lastModified: this.mtime });
  }

  async isSameEntry(other) { return this === other; }

  async createWritable() {
    if (this.writeError) throw this.writeError;
    this.opens++;
    let staged;
    return {
      write: async (bytes) => {
        staged = new TextDecoder().decode(bytes);
        if (this.onStage) await this.onStage();
      },
      close: async () => {
        if (this.closeError) throw this.closeError;
        this.text = staged;
        this.mtime++;
        this.writes.push(staged);
        if (this.onClose) this.onClose();
      },
      abort: async () => { this.aborts++; }
    };
  }
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function appFor(context) {
  function App() {}
  App._internal = { FENCE: '```' };
  context.MF.App = App;
  vm.runInContext(source('lexer.js'), context);
  vm.runInContext(source('document-session.js'), context);
  vm.runInContext(source('app-save.js'), context);
  vm.runInContext(documentModule, context);
  const app = Object.assign(new App(), {
    _docId: 0,
    _autoSaveT: null,
    doc: { revision: 0, serialize: () => app.text },
    commitActiveEdit: () => true,
    _resumeAutoSave() {},
    syncDirty() { this.dirty = this.doc.revision !== this._savedRevision; },
    updateTitle() { this.syncWindowMeta(); },
    isBlankWindow: () => false,
    updateStatus() {}, refreshRecent() {}, loadFolderForPath() {}, toast() {},
    showDialog: async () => app.choice,
    async openDoc(doc) {
      if (doc.error) return false;
      this._docId++;
      Object.assign(this, { filePath: doc.path, fileName: doc.name, fileMtime: doc.mtime, text: doc.text, dirty: false });
      this.updateTitle();
      return true;
    },
    save() { return this._writeSave({ docId: this._docId, saveAs: false, silent: false }, false); }
  });
  return app;
}

for (const choice of ['cancel', 'save']) {
  test(`same-name candidate with ${choice} keeps each write on its selected handle`, async () => {
    const { state, context } = browser();
    const a = new Handle('A');
    const b = new Handle('B');
    state.open.push(a, b);
    const app = appFor(context);
    assert.equal(await app.openFileDialog(), true);
    const originalPath = app.filePath;
    assert.notEqual(originalPath, a.name);
    app.text = 'edited A';
    app.doc.revision++;
    app.dirty = true;
    app.choice = choice;

    if (choice === 'cancel') {
      assert.equal(await app.openFileDialog(), false);
      assert.equal(app.filePath, originalPath);
      assert.equal(await app.save(), true);
    } else {
      assert.equal(await app.openFileDialog(), true);
      assert.notEqual(app.filePath, originalPath);
      assert.equal(app.text, 'B');
      app.text = 'edited B';
      app.doc.revision++;
      app.dirty = true;
      assert.equal(await app.save(), true);
    }
    assert.equal(app.fileName, 'note.md');
    assert.deepEqual(a.writes, ['edited A']);
    assert.deepEqual(b.writes, choice === 'save' ? ['edited B'] : []);
  });
}

test('checks content at the same mtime and limits overwrite to the observed version', async () => {
  const { PF, state } = browser();
  const file = new Handle('aaaa');
  state.open.push(file);
  const original = await PF.open();
  file.text = 'bbbb';
  assert.equal((await PF.save(original.path, 'mine', original.mtime)).code, 'external-modified');
  assert.equal(file.opens, 0);
  file.text = 'cccc';
  assert.equal((await PF.save(original.path, 'mine', original.mtime, true)).code, 'external-modified');
  assert.equal(file.text, 'cccc');
  const saved = await PF.save(original.path, '中文', original.mtime, true);
  assert.equal(saved.ok, true);
  assert.equal(saved.bytes, 6);
  assert.equal(saved.path, original.path);
  assert.equal((await PF.save(original.path, 'next', saved.mtime)).ok, true);
  assert.deepEqual(file.writes, ['中文', 'next']);
});

test('aborts a staged write if the target changes before close', async () => {
  const { PF, state } = browser();
  const file = new Handle('A');
  state.open.push(file);
  const original = await PF.open();
  file.onStage = () => { file.text = 'B'; };
  assert.equal((await PF.save(original.path, 'mine', original.mtime)).code, 'external-modified');
  assert.equal(file.text, 'B');
  assert.equal(file.aborts, 1);
  assert.deepEqual(file.writes, []);
});

test('does not adopt an external version that appears immediately after close', async () => {
  const { PF, state } = browser();
  const file = new Handle('A');
  state.open.push(file);
  const original = await PF.open();
  file.onClose = () => { file.text = 'external'; };
  assert.equal((await PF.save(original.path, 'mine', original.mtime)).code, 'external-modified');
  assert.equal(file.text, 'external');
  assert.equal((await PF.save(original.path, 'again', original.mtime)).code, 'external-modified');
  assert.deepEqual(file.writes, ['mine']);
});

test('denied permission and write failures leave the original handle usable', async () => {
  const { PF, state } = browser();
  const file = new Handle('A');
  state.open.push(file);
  const original = await PF.open();
  file.writeError = new DOMException('Permission denied', 'NotAllowedError');
  assert.match((await PF.save(original.path, 'mine', original.mtime)).error, /Permission denied/);
  file.writeError = null;
  file.closeError = new Error('Write failed');
  assert.match((await PF.save(original.path, 'mine', original.mtime)).error, /Write failed/);
  assert.equal(file.aborts, 1);
  assert.equal(file.text, 'A');
  file.closeError = null;
  assert.equal((await PF.save(original.path, 'mine', original.mtime)).ok, true);
  assert.deepEqual(file.writes, ['mine']);
  file.readError = new DOMException('Missing', 'NotFoundError');
  assert.equal((await PF.save(original.path, 'again')).code, 'external-modified');
  assert.deepEqual(file.writes, ['mine']);
});

test('save as issues a new ID only on success and checks the source if selected again', async () => {
  const { PF, state } = browser();
  const a = new Handle('A');
  const b = new Handle('B');
  state.open.push(a);
  state.save.push(a, b, b);
  const original = await PF.open();
  await PF.setWindowFile({ path: original.path });
  a.text = 'external';
  assert.equal((await PF.saveAs(original.name, 'mine', original.path)).code, 'external-modified');
  b.closeError = new Error('Write failed');
  assert.match((await PF.saveAs(original.name, 'mine', original.path)).error, /Write failed/);
  b.closeError = null;
  const copy = await PF.saveAs(original.name, 'copy', original.path);
  assert.equal(copy.ok, true);
  assert.notEqual(copy.path, original.path);
  assert.equal(copy.name, original.name);
  await PF.setWindowFile({ path: copy.path });
  assert.ok((await PF.save(original.path, 'stale')).error);
  assert.equal((await PF.save(copy.path, 'copy edit', copy.mtime)).ok, true);
  assert.deepEqual(a.writes, []);
  assert.deepEqual(b.writes, ['copy', 'copy edit']);
  assert.deepEqual(state.saveCalls, Array(3).fill('note.md'));
});

test('finishing a write after switching documents cannot apply the old receipt', async () => {
  const { state, context, PF } = browser();
  const a = new Handle('A');
  const b = new Handle('B');
  state.open.push(a, b);
  const app = appFor(context);
  await app.openFileDialog();
  const oldPath = app.filePath;
  const staged = deferred();
  const proceed = deferred();
  a.onStage = () => { staged.resolve(); return proceed.promise; };
  app.text = 'edited A';
  app.doc.revision++;
  const saving = app.save();
  await staged.promise;
  try {
    assert.equal(await app.openFileDialog(), true);
    assert.notEqual(app.filePath, oldPath);
  } finally { proceed.resolve(); }
  assert.equal(await saving, false);
  assert.equal(app.text, 'B');
  assert.equal(await app.save(), true);
  assert.ok((await PF.save(oldPath, 'stale')).error);
  assert.deepEqual(a.writes, ['edited A']);
  assert.deepEqual(b.writes, ['B']);
});

test('cleaning up an abandoned candidate leaves the installed handle alone', async () => {
  const registrations = new Map();
  let finalize;
  class ControlledFinalizer {
    constructor(callback) { finalize = callback; }
    register(receipt, id, entry) { registrations.set(entry, id); }
    unregister(entry) { registrations.delete(entry); }
  }
  const { PF, state } = browser({ FinalizationRegistry: ControlledFinalizer });
  state.open.push(new Handle('A'), new Handle('B'));
  const a = await PF.open();
  await PF.setWindowFile({ path: a.path });
  const b = await PF.open();
  assert.deepEqual([...registrations.values()], [b.path]);
  finalize(b.path);
  assert.ok((await PF.save(b.path, 'stale')).error);
  assert.equal((await PF.save(a.path, 'edited A', a.mtime)).ok, true);
});

test('picker cancellation and a download request do not mark the document as saved', async () => {
  const downloads = [], cancelled = [];
  const cancelPicker = async () => { throw new DOMException('Cancelled', 'AbortError'); };
  const { PF, context } = browser({
    showOpenFilePicker: cancelPicker,
    showSaveFilePicker: cancelPicker,
    document: {
      createElement: () => ({ click() { downloads.push(this.download); }, remove() {} }),
      body: { appendChild() {} }
    },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    setTimeout: (fn) => fn(),
    clearTimeout: id => cancelled.push(id)
  });
  assert.equal(await PF.open(), null);
  assert.equal(await PF.saveAs('draft.md', 'draft'), null);
  context.showSaveFilePicker = undefined;
  const app = appFor(context);
  Object.assign(app, { text: 'draft', fileName: 'draft.md', dirty: true, _autoSaveT: 41, _autoSavePending: true });
  assert.equal(await app.save(), false);
  assert.equal(app.dirty, true);
  assert.equal(app.filePath, undefined);
  assert.deepEqual(downloads, ['draft.md']);
  assert.deepEqual(cancelled, [41]);
  assert.equal(app._autoSaveT, null);
  assert.equal(app._autoSavePending, false);
  assert.ok(app._savePause);
});

test('browser settings use one independent store and surface write failures', async () => {
  const values = new Map([['markflow.settings','{"theme":"night"}']]);
  const localStorage = {getItem:k=>values.get(k) ?? null,setItem:(k,v)=>values.set(k,v)};
  const {PF}=browser({localStorage});
  assert.equal(PF.loadSettingsSync(),null);
  const request = {data:{theme:'paper'},changedKeys:['theme'],requestId:3};
  const receipt = await PF.patchSettings(request);
  assert.ok(receipt.ok && receipt.requestId===3 && receipt.settings.theme==='paper');
  assert.equal(PF.loadSettingsSync().theme,'paper');
  localStorage.setItem = () => { throw Error('quota'); };
  await assert.rejects(PF.patchSettings({...request,data:{theme:'night'}}),/quota/);
  assert.equal(PF.loadSettingsSync().theme,'paper');
  assert.equal(values.get('markflow.settings'),'{"theme":"night"}');
});

test('offline formula pages use the local stylesheet, retry a missing font, and share one complete sheet', async () => {
  const mathSheet = require('../js/math-sheet');
  const page = '<head>'+mathSheet.marker+'</head><body>甲</body>';
  const folder = path.join(__dirname,'..');
  const reads = new Map();
  let fail = true;
  const prepare = mathSheet(async file => {
    reads.set(file,(reads.get(file)||0)+1);
    if (fail && file.endsWith('.woff2')) throw new Error('missing font');
    return fs.promises.readFile(path.join(folder,file),file.endsWith('.css') ? 'utf8' : 'base64');
  });
  assert.equal(await prepare('无公式'),'无公式');
  assert.equal(reads.size,0);
  await assert.rejects(prepare(page),/missing font/);
  fail=false;
  reads.clear();
  const [a,b]=await Promise.all([prepare(page),prepare(page.replace('甲','乙'))]);
  assert.equal(a.replace('甲','乙'),b);
  assert.equal(await prepare(page),a);
  assert.equal(reads.get('assets/notices/katex.css'),1);
  assert.match(a,/Copyright \(c\) 2013-2020 Khan Academy/);
  assert.match(a,/SIL OPEN FONT LICENSE Version 1\.1/);
  assert.equal((a.match(/with Reserved Font Name KaTeX_\w+\./g)||[]).length,12);
  assert.equal((a.match(/url\(data:font\//g)||[]).length,60);
  assert.equal((a.match(/<\/style>/gi)||[]).length,1);
  assert.match(a,/url\(data:font\/woff2;base64,d09GMg/);
  assert.doesNotMatch(a,/MARKFLOW_KATEX|url\((?!data:)|https?:\/\//);
  assert.ok(reads.size>1 && [...reads.values()].every(n=>n===1));
});

test('browser HTML and print share local fonts and leave the destination closed on resource failure', async () => {
  let ok=false, printed='';
  const requests=[];
  const {PF,state}=browser({
    fetch: async (file,opts)=>{
      requests.push(file);
      assert.equal(opts.mode,'same-origin');
      if(file==='assets/notices/katex.css')return {ok:true,text:async()=>'/* font notice */'};
      if(file==='node_modules/katex/dist/katex.min.css')
        return {ok:true,text:async()=>'@font-face{src:url("fonts/Test.woff2")}'};
      assert.equal(file,'node_modules/katex/dist/fonts/Test.woff2');
      return {ok,blob:async()=>new Blob(['font'])};
    },
    FileReader:class {
      readAsDataURL() { this.result='data:font/woff2;base64,Zm9udA=='; this.onload(); }
    },
    open:()=>({document:{write:value=>{printed=value;},close(){},fonts:{ready:Promise.resolve()}},focus(){},print(){}})
  });
  const target=new Handle('旧校样','校样.html');
  const page='<head><!-- MARKFLOW_KATEX --></head><body>正文</body>';
  state.save.push(target,target);
  assert.match((await PF.export(target.name,page)).error,/Test.woff2/);
  assert.equal(target.opens,0);
  assert.equal(target.text,'旧校样');
  ok=true;
  assert.equal((await PF.export(target.name,page)).name,target.name);
  assert.equal(target.opens,1);
  const html=target.text;
  assert.match(html,/url\(data:font\/woff2;base64,Zm9udA==\)/);
  assert.ok((await PF.print(page)).printed);
  assert.equal(printed,html);
  assert.ok(html.includes('/* font notice */'));
  assert.equal(requests.length,5);
});

test('browser export preserves the open draft and aborts if the destination changes', async () => {
  const { PF, state } = browser();
  const draft = new Handle('原稿'), page = new Handle('旧校样','稿.html');
  state.open.push(draft);
  await PF.setWindowFile(await PF.open());
  state.save.push(draft,page,page);
  assert.match((await PF.export(page.name,'html')).error,/原稿/);
  assert.equal(draft.opens,0);
  page.onStage = () => { page.text = '另一份'; };
  assert.equal((await PF.export(page.name,'html')).code,'external-modified');
  delete page.onStage;
  page.closeError = new Error('写入未完成');
  assert.equal((await PF.export(page.name,'html')).error,'写入未完成');
  assert.equal(page.aborts,2);
  assert.equal(page.text,'另一份');
});
