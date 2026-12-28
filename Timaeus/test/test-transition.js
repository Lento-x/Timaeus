'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

globalThis.PF = { isElectron: false, recoveryLimits:require('../electron/recovery').limits, recovery() {} };
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/app.js');

const { MF, PF } = globalThis;
const original = { path: '/docs/a.md', name: 'a.md', text: 'Original\n', mtime: 1 };
const next = { path: '/docs/b.md', name: 'b.md', text: 'Next\n', mtime: 2 };
const large = { ...next, text: 'Candidate '.repeat(50000) + '\n' };

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function holdMethod(t, target, name) {
  const entered = deferred();
  const result = deferred();
  t.mock.method(target, name, (...args) => {
    entered.resolve(args);
    return result.promise;
  });
  return { entered: entered.promise, ...result };
}

async function fixture() {
  const app = new MF.App();
  const noop = () => {};
  app.dom = {
    findbar: { classList: { contains: () => true } },
    welcome: { classList: { add: noop } }
  };
  app.virt = { replaceRange: noop, setDocument: noop, setScrollTop: noop };
  app.editor = {
    draft: null,
    isEditing() { return this.draft !== null || this.composing; },
    hasUncommittedChanges() { return this.draft !== null; },
    commit() {
      const draft = this.draft;
      this.draft = null;
      return !!app.applyEdit(0,draft);
    },
    hasDocSelection: () => false,
    clearDocSelection() { this.selection = null; },
    hideFloatingTableTools: noop
  };
  app.showLoading = () => { app.loading = true; };
  app.hideLoading = () => { app.loading = false; };
  app.setLoadProgress = noop;
  app.hideFloatingBar = app.buildOutline = app.refreshRecent = app.renderFilesList = noop;
  app.updateTitle = app.updateStatus = app.updateChrome = app.scheduleCounts = app.scheduleOutline = noop;
  app.messages = [];
  app.toast = message => app.messages.push(message);
  app.showDialog = async () => { assert.fail('Unexpected confirmation dialog'); };
  assert.equal(await app.openDoc(original), true);
  app.messages.length = 0;
  return app;
}

// Supply a default for the platform method so tests can mock individual reads.
PF.read = async () => next;
PF.save = async () => { assert.fail('Unexpected save'); };

test('an edit during a small file read cancels installation and keeps undo', async t => {
  const app = await fixture();
  const docId = app._docId;
  const read = holdMethod(t, PF, 'read');
  const opening = app.openPath(next.path);
  assert.deepEqual(await read.entered, [next.path]);
  assert.equal(app.loading, true);
  assert.equal(app.applyEdit(0, 'Typed during read\n').changed, true);
  read.resolve(next);

  assert.equal(await opening, false);
  assert.equal(app._docId, docId);
  assert.equal(app.filePath, original.path);
  assert.equal(app.fileMtime, original.mtime);
  assert.equal(app.doc.serialize(), 'Typed during read\n');
  assert.equal(app.dirty, true);
  assert.equal(app.loading, false);
  assert.equal(app._transitioning, false);
  assert.match(app.messages.at(-1), /已取消切换/);
  assert.equal(app.undo(), true);
  assert.equal(app.doc.serialize(), original.text);
});

test('discard approval only covers the text that was confirmed', async t => {
  const app = await fixture();
  app.applyEdit(0, 'Approved discard\n');
  app.showDialog = async () => 'discard';
  const read = holdMethod(t, PF, 'read');
  const opening = app.openPath(next.path);
  await read.entered;
  app.applyEdit(0, 'Still editing\n');
  read.resolve(next);
  assert.equal(await opening, false);
  assert.equal(app.doc.serialize(), 'Still editing\n');
  assert.equal(app.undo(), true);
  assert.equal(app.doc.serialize(), 'Approved discard\n');

  assert.equal(await app.openPath(next.path), true);
  assert.equal(app.doc.serialize(), next.text);
  assert.equal(app.dirty, false);
});

test('an edit while the confirmation is open invalidates the discard choice', async t => {
  const app = await fixture();
  app.applyEdit(0, 'Shown for confirmation\n');
  const dialog = holdMethod(t, app, 'showDialog');
  const read = t.mock.method(PF, 'read');
  const opening = app.openPath(next.path);
  await dialog.entered;
  app.applyEdit(0, 'Typed before confirming\n');
  dialog.resolve('discard');

  assert.equal(await opening, false);
  assert.equal(read.mock.callCount(), 0);
  assert.equal(app.doc.serialize(), 'Typed before confirming\n');
  assert.equal(app.dirty, true);
});

test('a draft typed during a read is left in the editor', async t => {
  const app = await fixture();
  const read = holdMethod(t, PF, 'read');
  const opening = app.openPath(next.path);
  await read.entered;
  app.editor.draft = 'Uncommitted input\n';
  app.syncDirty();
  read.resolve(next);

  assert.equal(await opening, false);
  assert.equal(app.editor.draft, 'Uncommitted input\n');
  assert.equal(app.doc.serialize(), original.text);
  assert.equal(app.dirty, true);
  assert.equal(app.commitActiveEdit(), true);
  assert.equal(app.doc.serialize(), 'Uncommitted input\n');
});

test('a composition during a direct chunked open remains active', async t => {
  const app = await fixture();
  const parse = holdMethod(t, MF, 'lexChunked');
  const opening = app.openDoc(large);
  const [text, , , , syntax] = await parse.entered;
  app.editor.composing = true;
  parse.resolve(MF.lex(text, syntax));

  assert.equal(await opening, false);
  assert.equal(app.editor.composing, true);
  assert.equal(app.filePath, original.path);
  assert.equal(app.doc.serialize(), original.text);
  assert.equal(app.loading, false);
});

test('undo during chunked parsing invalidates the approved version', async t => {
  const app = await fixture();
  app.applyEdit(0, 'Approved discard\n');
  app.showDialog = async () => 'discard';
  t.mock.method(PF, 'read', async () => large);
  const parse = holdMethod(t, MF, 'lexChunked');
  const opening = app.openPath(next.path);
  const [text, , , , syntax] = await parse.entered;
  assert.equal(app.undo(), true);
  parse.resolve(MF.lex(text, syntax));

  assert.equal(await opening, false);
  assert.equal(app.doc.serialize(), original.text);
  assert.equal(app.dirty, false);
  assert.equal(app.redo(), true);
  assert.equal(app.doc.serialize(), 'Approved discard\n');
});

test('a new edit followed by undo still invalidates the transition', async t => {
  const app = await fixture();
  const read = holdMethod(t, PF, 'read');
  const opening = app.openPath(next.path);
  await read.entered;
  const revision = app.doc.revision;
  app.applyEdit(0, 'New edit\n');
  app.undo();
  assert.equal(app.doc.revision, revision);
  read.resolve(next);

  assert.equal(await opening, false);
  assert.equal(app.doc.serialize(), original.text);
  assert.equal(app.redo(), true);
  assert.equal(app.doc.serialize(), 'New edit\n');
});

test('a syntax-only change restarts chunked parsing and installs the new partition', async t => {
  const app = await fixture();
  const candidate = { ...large, text: '| A | B |\n|---|---|\n| 1 | 2 |\n\n' + large.text };
  const first = deferred();
  const calls = [];
  t.mock.method(MF, 'lexChunked', (text, progress, chunkLines, shouldAbort, syntax) => {
    calls.push(syntax.tables);
    if (calls.length === 1) return first.promise.then(() => shouldAbort() ? null : MF.lex(text, syntax));
    return Promise.resolve(MF.lex(text, syntax));
  });
  const model = app.doc;
  const opening = app.openDoc(candidate);
  assert.deepEqual(calls, [true]);
  assert.equal(app.doc.setSyntax({ tables: false }), true);
  first.resolve();

  assert.equal(await opening, true);
  assert.deepEqual(calls, [true, false]);
  assert.equal(app.doc, model);
  assert.equal(app.doc.syntax.tables, false);
  assert.equal(app.doc.blocks.some(block => block.type === 'table'), false);
  assert.equal(app.doc.serialize(), candidate.text);
});

test('a superseded parser cannot hide the current request’s loading indicator', async t => {
  const app = await fixture();
  const first = deferred();
  const second = deferred();
  const newer = { ...large, path: '/docs/c.md', name: 'c.md' };
  const parse = t.mock.method(MF, 'lexChunked', () => first.promise);
  const olderOpen = app.openDoc(large);
  parse.mock.mockImplementation(() => second.promise);
  const newerOpen = app.openDoc(newer);
  first.resolve(MF.lex(large.text, app.doc.syntax));

  assert.equal(await olderOpen, false);
  assert.equal(app.loading, true);
  assert.equal(app.filePath, original.path);
  second.resolve(MF.lex(newer.text, app.doc.syntax));
  assert.equal(await newerOpen, true);
  assert.equal(app.filePath, newer.path);
  assert.equal(app.loading, false);
});

test('a rejected read or failed candidate preparation preserves state and permits retry', async t => {
  const app = await fixture();
  app.applyEdit(0, 'Keep me\n');
  app.showDialog = async () => 'discard';
  const selection = {};
  app.editor.selection = selection;
  const undo = app.doc.undoStack;
  const saveQueue = app._saveQueue;
  const activeSave = {};
  app._activeSave = activeSave;
  let abandoned = false;
  saveQueue.push({ resolve() { abandoned = true; } });
  const read = holdMethod(t, PF, 'read');
  const opening = app.openPath(next.path);
  await read.entered;
  read.reject(new Error('read failed'));
  assert.equal(await opening, false);
  assert.match(app.messages.at(-1), /read failed/);
  assert.equal(app.loading, false);
  t.mock.restoreAll();

  const prepare = t.mock.method(MF, 'collectRefDefs', () => { throw new Error('invalid candidate'); });
  assert.equal(await app.openPath(next.path), false);
  assert.match(app.messages.at(-1), /invalid candidate/);
  assert.equal(app.loading, false);
  assert.equal(app.editor.selection, selection);
  assert.equal(app.doc.undoStack, undo);
  assert.equal(app.doc.serialize(), 'Keep me\n');
  assert.equal(app.dirty, true);
  assert.equal(app._activeSave, activeSave);
  assert.equal(app._saveQueue, saveQueue);
  assert.equal(saveQueue.length, 1);
  assert.equal(abandoned, false);

  prepare.mock.restore();
  assert.equal(await app.openPath(next.path), true);
  assert.equal(app.doc.serialize(), next.text);
  assert.equal(abandoned, true);
  assert.equal(app.loading, false);
});

test('an edit during save-and-continue stays dirty and prevents reading', async t => {
  const app = await fixture();
  app.applyEdit(0, 'Saved version\n');
  app.showDialog = async () => 'save';
  const save = holdMethod(t, PF, 'save');
  const read = t.mock.method(PF, 'read');
  const opening = app.openPath(next.path);
  const [path, text] = await save.entered;
  assert.equal(path, original.path);
  assert.equal(text, 'Saved version\n');
  app.applyEdit(0, 'Newer version\n');
  save.resolve({ path, mtime: 3 });

  assert.equal(await opening, false);
  assert.equal(read.mock.callCount(), 0);
  assert.equal(app.doc.serialize(), 'Newer version\n');
  assert.equal(app.dirty, true);
});

test('undo to the old receipt while saving protects close, switch and the queued restoration', async t => {
  const app = await fixture(), dialogs = [], writes = [], backups = [], removals = [];
  let dispatch;
  const document = {body:{inert:false}};
  const window = {__app:app, MF, PF:{registerDesktop(fn) { dispatch = fn; }},
    addEventListener() {}, removeEventListener() {}};
  require('node:vm').runInNewContext(require('node:fs').readFileSync(
    require.resolve('../js/desktop-requests'),'utf8'),{window,document});
  t.mock.timers.enable({apis:['setTimeout']});
  app.settings.recovery = true;
  app.showDialog = async dialog => { dialogs.push(dialog.title); return 'cancel'; };
  const read = t.mock.method(PF,'read');
  const backup = deferred(), started = deferred();
  t.mock.method(PF,'recovery',async (op,data) => {
    if (op === 'remove') return removals.push(data.id);
    backups.push([data.text,data.id]);
    if (backups.length === 1) { started.resolve(); await backup.promise; }
    return {id:'one'};
  });
  t.mock.method(PF,'save',(path,text,mtime) => {
    const result = deferred();
    writes.push({text,mtime,finish:time => result.resolve({path,mtime:time})});
    return result.promise;
  });
  app.applyEdit(0,'A\n');
  const session = app._draft;
  t.mock.timers.tick(5000);
  await started.promise;
  const saving = app.save();
  assert.ok(app.undo());
  assert.equal(app.doc.serialize(),original.text);
  assert.equal(app.doc.revision,app._savedRevision);
  assert.equal(MF.DocumentSession.needsDecision(app),true);
  assert.equal(await app.confirmWindowClose(),'cancel');
  assert.equal(await app.openPath(next.path),false);
  assert.equal(read.mock.callCount(),0);
  assert.deepEqual(dialogs,['关闭前保存更改？','切换前保存更改？']);
  assert.equal(app._draft,session);
  let answered = false;
  const closing = dispatch('quit',['prepareClose',1]).then(r => { answered = true; return r; });
  const queued = app.save();
  assert.equal(writes.length,1);
  t.mock.timers.tick(5000);
  writes[0].finish(2);
  assert.ok(await saving && app.dirty);
  assert.equal(answered,false);
  assert.deepEqual(writes.map(w=>[w.text,w.mtime]),[['A\n',1],[original.text,2]]);
  backup.resolve();
  await session.tail;
  t.mock.timers.tick(5000);
  await session.tail;
  assert.deepEqual(backups,[['A\n',undefined],[original.text,'one']]);
  assert.deepEqual(removals,[]);
  writes[1].finish(3);
  assert.ok(await queued && !app.dirty);
  assert.equal(MF.DocumentSession.needsDecision(app),false);
  assert.equal(await closing,'clean');
  assert.equal(document.body.inert,true);
  assert.equal(await dispatch('quit',['validate',1]),true);
  await dispatch('quit',['release',1]);
  assert.equal(document.body.inert,false);
  assert.deepEqual(removals,['one']);
});

test('a confirmed autosave retires the five-second recovery timer before it can write', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const app = await fixture(), saving = holdMethod(t,PF,'save');
  const recovery = t.mock.method(PF,'recovery');
  app.settings.recovery = app.settings.autoSave = true;
  app.applyEdit(0,'A\n');
  const session = app._draft;
  assert.ok(session);
  t.mock.timers.tick(1800);
  assert.deepEqual((await saving.entered).slice(0,3),[original.path,'A\n',1]);
  saving.resolve({mtime:2});
  assert.ok(await app._savePromise && !app.dirty);
  assert.equal(app._draft,null);
  t.mock.timers.tick(30000);
  await session.tail;
  assert.equal(recovery.mock.callCount(),0);
});

test('failed publication or cancelled Save As clears only the provisional undo warning', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const removed = [];
  t.mock.method(PF,'recovery',async (op,data) => {
    if (op === 'remove') removed.push(data.id);
    return {id:'draft'};
  });
  PF.saveAs = PF.save;
  t.after(() => { delete PF.saveAs; });
  for (const code of ['permission','disk-full','busy',null]) {
    const method = code ? 'save' : 'saveAs';
    const app = await fixture(), saving = holdMethod(t,PF,method);
    app.settings.recovery = app.settings.autoSave = true;
    // An active editor defers autosave (1.8 s) but permits recovery (5 s).
    const editing = app.editor.isEditing;
    app.editor.isEditing = () => true;
    app.applyEdit(0,'A\n');
    t.mock.timers.tick(5000);
    const session = app._draft;
    await session.tail;
    assert.equal(session.id,'draft');
    app.editor.isEditing = editing;
    const result = app[method]();
    assert.ok(app.undo() && app.dirty && app._draft);
    saving.resolve(code ? {error:'refused',code} : null);
    assert.equal(await result,false);
    assert.equal(app.dirty,false);
    assert.equal(app._draft,null);
    await session.tail;
    assert.deepEqual(removed.splice(0),['draft']);
    assert.equal(app._autoSaveT,null);
    assert.equal(app.doc.serialize(),original.text);
    assert.ok(app.redo() && app.dirty);
    assert.ok(app.undo() && !app.dirty);
  }
});

test('a changed file or lost receipt cannot certify the old revision after undo', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const version = {digest:'old'};
  for (const early of [true,false]) for (const outcome of [
    new Error('lost'),{error:'race',recoveryPath:'old.bak'},
    ...['save-race','missing','external-modified','io-error'].map(code=>({error:'failed',code}))
  ]) {
    const app = await fixture();
    t.mock.method(PF,'save',async()=>({mtime:2,version}));
    assert.ok(await app.save());
    const last = app._lastWrite, saving = holdMethod(t,PF,'save');
    app.settings.autoSave = true;
    app.showDialog = async () => 'cancel';
    app.applyEdit(0,'A\n');
    const result = app.save();
    if (early) assert.ok(app.undo());
    if (outcome instanceof Error) saving.reject(outcome);
    else saving.resolve(outcome);
    assert.equal(await result,false);
    if (!early) assert.ok(app.undo());
    assert.equal(app.doc.serialize(),original.text);
    assert.ok(app.dirty && app._savePause);
    assert.equal(app._lastWrite,last);
    assert.equal(app.fileMtime,2);
    assert.equal(app.fileVersion,version);
    assert.equal(await app.confirmWindowClose(),'cancel');
    t.mock.timers.tick(2000);
    assert.equal(await app.save({silent:true}),false);
    const retry = holdMethod(t,PF,'save'), restored = app.save();
    const [file,text,mtime,force,options] = await retry.entered;
    assert.deepEqual([file,text,mtime,force,options.expectedVersion],[original.path,original.text,2,false,version]);
    retry.resolve({mtime:3});
    assert.ok(await restored && !app.dirty);
  }
});

test('a failed independent copy preserves the original baseline and its autosave',async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  PF.saveAs = PF.save;
  t.after(() => { delete PF.saveAs; });
  for (const failure of [{code:'external-modified'},{code:'save-race',recoveryPath:'copy.bak'},{code:'io-error'}]) {
    const app = await fixture(), save = holdMethod(t,PF,'save');
    const dialogs = [];
    app.showDialog = async dialog => { dialogs.push(dialog); return 'cancel'; };
    app.settings.autoSave = true;
    t.mock.method(PF,'saveAs',async()=>({path:next.path,copyTarget:true,error:'failed',...failure}));
    app.applyEdit(0,'A\n');
    assert.equal(await app.saveAs(),false);
    assert.equal(app.filePath,original.path);
    assert.ok(!app._savePause);
    if (failure.recoveryPath) {
      assert.equal(app._saveRecoveryPath,failure.recoveryPath);
      assert.ok(dialogs[0].detail.includes(failure.recoveryPath));
    }
    assert.ok(app.undo() && !app.dirty);
    assert.ok(app.redo() && app.dirty);
    t.mock.timers.tick(1800);
    assert.deepEqual((await save.entered).slice(0,4),[original.path,'A\n',1,false]);
    save.resolve({mtime:2});
    assert.ok(await app._savePromise && !app.dirty);
  }
});

test('undo to an over-limit original keeps the last readable backup through the receipt',async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const fs = require('node:fs/promises');
  const root = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'timaeus-undo-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const app = await fixture(), writer = {}, reader = {};
  const recovery = require('../electron/recovery').createRecovery(root);
  t.mock.method(PF,'recovery',(op,data)=>recovery(writer,op,data));
  const large = '河'.repeat(Math.floor(PF.recoveryLimits.textBytes/3)+1);
  assert.equal(Buffer.byteLength(large),PF.recoveryLimits.textBytes+1);
  t.mock.method(PF,'save',async()=>({mtime:2}));
  app.applyEdit(0,large);
  assert.ok(await app.save());
  app.settings.recovery = true;
  app.applyEdit(0,'R');
  const draft = app._draft;
  const idle = async () => { t.mock.timers.tick(5000); await draft.tail; };
  await idle();
  const id = draft.id;
  assert.equal((await recovery(writer,'read',{id})).text,'R');
  const saving = holdMethod(t,PF,'save');
  app.applyEdit(0,'A');
  const result = app.save();
  assert.ok(app.undo() && app.undo());
  assert.equal(app.doc.serialize().length,large.length);
  await idle();
  assert.equal(app._draft,draft);
  assert.match(draft.failure,/超过 8 MiB/);
  saving.resolve({mtime:3});
  assert.ok(await result && app.dirty && app._lastWrite.behind);
  await idle();
  assert.equal(app._draft,draft);
  assert.match(draft.failure,/超过 8 MiB/);
  let detail;
  app.showDialog = async dialog => { detail = dialog.detail; return 'cancel'; };
  assert.equal(await app.confirmWindowClose(),'cancel');
  assert.match(detail,/本次未备份.*超过 8 MiB/);
  await recovery(writer,'release');
  assert.deepEqual((await recovery(reader,'list')).map(d=>d.id),[id]);
  assert.equal((await recovery(reader,'read',{id})).text,'R');
});

test('a committed edit remains dirty and undoable if the viewport fails', async () => {
  for (const rebuildFails of [false, true]) {
    const app = await fixture();
    let attempts = 0, dirtyAtRender;
    app.virt.replaceRange = () => {
      dirtyAtRender = app.dirty;
      throw new Error('incremental render');
    };
    app.virt.setDocument = () => {
      attempts++;
      if (rebuildFails) throw new Error('full render');
    };
    assert.equal(app.applyEdit(0, 'Changed\n').changed, true);
    assert.equal(dirtyAtRender, true);
    assert.equal(attempts, 1);
    assert.equal(app.messages.length, Number(rebuildFails));
    assert.equal(app.doc.serialize(), 'Changed\n');
    assert.equal(app.doc.undoStack.length, 1);
    app.virt.replaceRange = () => {};
    assert.equal(app.undo(), true);
    assert.equal(app.doc.serialize(), original.text);
    assert.equal(app.dirty, false);
  }
});

test('rejected model commits leave the document selection intact', async t => {
  const app = await fixture();
  app.editor.selection = 'selected';
  app.editor.hasDocSelection = () => !!app.editor.selection;
  t.mock.method(app.doc, '_record', () => { throw new Error('history'); });
  assert.throws(() => app.applyEdit(0, 'New'), /history/);
  assert.equal(app.editor.selection, 'selected');
  assert.equal(app.doc.serialize(), original.text);
  assert.equal(app.dirty, false);
});

test('source draft survives a rejected, throwing or composing commit', () => {
  require('../js/editor.js');
  for (const mode of ['rejected', 'throw', 'composing']) {
    const input = { value: 'Draft' };
    const el = { getAttribute: () => '7', querySelector: selector => selector === '.mf-src' ? input : null };
    let calls = 0;
    const editor = Object.assign(Object.create(MF.Editor.prototype), {
      editing: 0, rich: false, changed: true, composing: mode === 'composing',
      _draftHistory: { raw:{source:'Original'} },
      ui: { toast() {} },
      viewport: { getMountedElement: () => el },
      doc: {
        getBlock: () => ({ id: 7 }), getBlockText: () => 'Original\n',
        applyEdit() {
          calls++;
          if (mode === 'throw') throw new Error('rejected');
          return false;
        }
      }
    });
    assert.equal(editor.commit(false), false);
    assert.equal(calls, mode === 'composing' ? 0 : 1);
    assert.equal(input.value, 'Draft');
    assert.equal(editor.editing, 0);
    assert.equal(editor.changed, true);
    assert.equal(editor._draftHistory.raw.source, 'Original');
  }
});

test('rejected widget drafts prevent whole-table deletion and trailing paragraph insertion', () => {
  require('../js/editor.js');
  require('../js/editor-widgets.js');
  let attempts = 0;
  const view = {contains:() => true,children:[{}]};
  const editor = Object.assign(Object.create(MF.Editor.prototype), {
    editing:0, syncRichHistoryCaret() {}, activeView:() => view,
    editTarget:() => ({el:{}}), historyBeforeWrite() {},
    ui:{toast() {}}, changed:true,
    commit() { attempts++; return false; },
    doc: {
      blockCount: () => 1, getBlock:() => ({type:'table'}),
      convertBlockToEmptyParagraph() { attempts++; return false; },
      appendEmptyParagraphAfter: () => assert.fail('paragraph inserted')
    }
  });
  const table = { rows: [{ cells: [{ parentElement: { rowIndex: 0 }, cellIndex: 0 }] }], tBodies: [{}] };
  const previous = globalThis.getSelection;
  try {
    globalThis.getSelection = () => null;
    editor.handleTableAction('colDel', { parentNode:view, querySelector: () => table, closest: () => view });
    assert.equal(editor.changed,true);
    assert.equal(editor.editing,0);
  } finally {
    if (previous === undefined) delete globalThis.getSelection;
    else globalThis.getSelection = previous;
  }
  assert.equal(attempts, 1);
  editor.onWidgetKey({ key: 'ArrowDown', preventDefault() {} },
    { value: 'x', selectionStart: 1, selectionEnd: 1 }, true);
  assert.equal(attempts, 2);
});

test('ordinary save updates file size and time without rescanning or changing the sidebar root', async t => {
  const app = await fixture();
  const file = { path: original.path };
  app.folderData = { root: '/', files: [file] };
  t.mock.method(app, 'loadFolderForPath', () => assert.fail('unexpected scan'));
  t.mock.method(PF, 'save', async () => ({ path: original.path, bytes: 6, mtime: 77 }));
  app.applyEdit(0, 'saved\n');
  assert.equal(await app.save(), true);
  assert.deepEqual(file, { path: original.path, size: 6, mtime: 77 });
  assert.equal(app.folderData.root, '/');
});

test('paper names come from a fixed catalogue, other preferences survive an unknown name', async t => {
  const app = await fixture();
  t.after(() => { delete PF.loadSettingsSync; });
  for (const theme of ['blueprint','gazette','night','folio','ivory','typora:night','constructor',null,['paper']]) {
    PF.loadSettingsSync = () => ({theme,fontSize:21,lineWidth:846,gfm:false});
    app.loadSettings();
    const accepted = ['blueprint','gazette','night','folio','ivory'].includes(theme);
    assert.equal(app.settings.theme,accepted ? theme : 'light');
    assert.equal(app.settings.fontSize,21);
    assert.equal(app.settings.lineWidth,846);
    assert.equal(app.settings.tables,true);
    assert.equal('gfm' in app.settings,false);
  }
});

test('settings acknowledgements keep newer edits and retry failed keys', async t => {
  const app = await fixture();
  const requests = [];
  PF.isElectron = true;
  PF.loadSettingsSync = () => ({ fontSize: 16 });
  PF.patchSettings = patch => {
    const next = deferred();
    requests.push({ patch, reply: (ok, version) => next.resolve({ ok, version, requestId: patch.requestId, settings: patch.data }) });
    return next.promise;
  };
  t.after(() => { PF.isElectron = false; delete PF.loadSettingsSync; delete PF.patchSettings; });
  app.loadSettings();
  app.settings.fontSize = 22;
  const first = app.saveSettings();
  app.settings.fontSize = 16;
  const second = app.saveSettings();
  requests[0].reply(true, 1);
  await first;
  assert.equal(app.settings.fontSize, 16);
  assert.equal(app._settingsPending.size, 1);
  requests[1].reply(true, 2);
  await second;
  app.syncSettingsReceipt({ settings: { fontSize: 22 }, version: 1 });
  assert.equal(app.settings.fontSize, 16);
  app.settings.lineWidth = 1090;
  const failed = app.saveSettings();
  requests[2].reply(false);
  assert.equal(await failed, false);
  const flushed = app.flushSettings();
  assert.deepEqual(requests[3].patch.changedKeys, ['lineWidth']);
  requests[3].reply(true, 3);
  assert.equal(await flushed, true);
  assert.equal(app._settingsBaseline.lineWidth, 1090);

  app.settings.fontSize = 18;
  const failedFont = app.saveSettings();
  app.settings.lineWidth = 860;
  const savedWidth = app.saveSettings();
  requests[4].reply(false);
  await failedFont;
  requests[5].reply(true, 4);
  await savedWidth;
  assert.equal(app.hasPendingSettings(), true, 'saving width cannot acknowledge the failed font size');
  const retry = app.flushSettings();
  assert.deepEqual(requests[6].patch.changedKeys,['fontSize']);
  requests[6].reply(true, 5);
  assert.equal(await retry,true);
  assert.equal(app.hasPendingSettings(),false);
});

test('only the frozen outcome and actual focus cross the editor bridge', async () => {
  const app = await fixture(), initial = app.doc.revision;
  let notifications = 0, repaints = 0;
  app.reportEdit = () => { notifications++; };
  app.virt.replaceRange = () => { repaints++; };
  const same = app.applyEdit(0,original.text);
  assert.deepEqual(same,{ok:true,changed:false,idx:0,removedCount:0,insertedCount:0,focusIndex:0,
    beforeRevision:initial,revision:initial});
  assert.ok(Object.isFrozen(same));
  assert.equal(app.applyEdit(-1,''),null);
  assert.equal(app.dirty,false);
  assert.equal(notifications + repaints,0);
  const split = app.splitBlockIntoTwo(0,'原','稿');
  assert.ok(Object.isFrozen(split));
  assert.deepEqual(split,{ok:true,changed:true,idx:0,removedCount:1,insertedCount:3,focusIndex:2,
    beforeRevision:initial,revision:app.doc.revision});
  assert.equal(notifications,1);
  assert.equal(repaints,1);
  const merge = app.mergeBlocks(0,2,original.text);
  assert.ok(merge.changed && merge.focusIndex === 0 && merge.removedCount === 3);
  const empty = app.applyEdit(0,'');
  assert.ok(empty.changed && empty.focusIndex === 0);
  assert.equal(app.doc.serialize(),'');
  assert.equal(notifications,3);
  assert.equal(app.doc.undoStack.length,3);
});

test('a Setext underline belongs to the heading even when the old index still exists', async () => {
  for (const newline of ['\n','\r\n']) {
    for (const more of ['',newline+'正文'+newline]) {
      const app=await fixture(), raw='标题'+newline+newline+'尾声';
      assert.ok(await app.openText(raw,'岸.md',null));
      const receipt=app.applyEdit(1,'---'+newline+more);
      assert.equal(receipt.idx,0);
      assert.equal(receipt.removedCount,more?3:2);
      assert.equal(receipt.insertedCount,more?3:1);
      assert.equal(receipt.focusIndex,0);
      assert.equal(app.blocks[receipt.focusIndex].type,'heading');
      assert.equal(app.doc.serialize(),'标题'+newline+'---'+newline+more+'尾声');
      assert.ok(app.undo());
      assert.equal(app.doc.serialize(),raw);
    }
  }
});
