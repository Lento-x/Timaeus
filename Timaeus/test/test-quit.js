'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { setImmediate: tick } = require('node:timers/promises');
const vm = require('node:vm');
const { createQuitCoordinator } = require('../electron/quit-coordinator');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function page(sender, ipcMain) {
  const document = { body: { inert: false } };
  const events = new Map();
  const window = {
    __app: undefined,
    addEventListener: (type, listener) => events.set(type, listener),
    removeEventListener: type => events.delete(type)
  };
  return require('./desktop-page')({ document, window, events, clearTimeout() {} }, sender, ipcMain.emit.bind(ipcMain));
}

async function boot(t, switches = new Map()) {
  const ipcMain = new EventEmitter();
  let manager, focused, exited = 0;
  const app = Object.assign(new EventEmitter(), {
    commandLine: {
      getSwitchValue: key => switches.get(key) || '',
      appendSwitch: (key, value) => switches.set(key, value)
    },
    isReady: () => true, whenReady: async () => {}, requestSingleInstanceLock: () => true,
    getPath: () => '.', quit() {
      let prevented = false;
      this.emit('before-quit', { preventDefault() { prevented = true; } });
      if (!prevented) exited++;
      return prevented;
    }
  });
  const dialog = { showMessageBox: async () => ({ response: 2 }) };
  class MockWindow extends EventEmitter {
    static getFocusedWindow() { return focused; }

    constructor() {
      super();
      this.sent = [];
      this.webContents = Object.assign(new EventEmitter(), {
        isDestroyed: () => this.isDestroyed(),
        isCrashed: () => !!this.crashed,
        setWindowOpenHandler() {},
        send: (...args) => this.sent.push(args)
      });
    }

    isDestroyed() { return !!this.destroyed; }
    isMinimized() { return false; }
    isMaximized() { return false; }
    getBounds() { return { x: 0, y: 0, width: 1240, height: 840 }; }
    isFullScreen() { return false; }
    setMenuBarVisibility() {}
    show() {}
    focus() { focused = this; this.emit('focus'); }
    loadFile() {
      this.webContents.emit('did-start-navigation', {}, '', false, true);
      this.page = page(this.webContents, ipcMain);
      return Promise.resolve();
    }
    ready(renderer) {
      this.page.window.__app = renderer;
      this.webContents.emit('did-finish-load');
    }
    close() {
      let prevented = false;
      this.emit('close', { preventDefault() { prevented = true; } });
      if (!prevented) this.destroy();
    }
    destroy() {
      this.destroyed = true;
      this.webContents.emit('destroyed');
      this.emit('closed');
      if (!manager.getWindows().length) app.emit('window-all-closed');
    }
  }

  const electron = {
    app, ipcMain, dialog, BrowserWindow: MockWindow, screen: { getDisplayMatching: () => null },
    Menu: { buildFromTemplate: items => items, setApplicationMenu() {} }
  };
  const dependencies = {
    electron,
    fs: { mkdirSync() {}, writeFileSync() {} },
    './handlers': { registerHandlers: opts => { manager = opts.windowManager; }, getRecent: () => [] },
    './desktop-ipc': require('../electron/desktop-ipc'),
    './window-frame': require('../electron/window-frame'),
    './quit-coordinator': require('../electron/quit-coordinator')
  };
  const mainSource = fs.readFileSync(require.resolve('../electron/main'), 'utf8');
  vm.runInNewContext(`(() => { ${mainSource}\n})()`, {
    require: name => dependencies[name] ?? require(name),
    __dirname: require('node:path').dirname(require.resolve('../electron/main')),
    global: {}, process, setTimeout, clearTimeout, AbortController
  });
  await tick();
  t.after(() => { for (const w of manager.getWindows()) w.destroy(); });
  return {
    app, dialog, manager, first: manager.getWindows()[0], exits: () => exited,
    add(renderer) {
      const w = manager.createWindow();
      w.ready(renderer);
      return w;
    }
  };
}

test('Windows UI Automation retains other browser options and honours explicit choices', async t => {
  for (const [enabled, disabled] of [['', ''], ['Another', 'Other'], ['UiaProvider,Another', ''], ['Another', 'Other,UiaProvider']]) {
    const flags = new Map([['enable-features', enabled], ['disable-features', disabled]]);
    await boot(t, flags);
    const offer = process.platform === 'win32' && !enabled.includes('UiaProvider') && !disabled.includes('UiaProvider');
    assert.equal(flags.get('enable-features'), offer ? [enabled, 'UiaProvider'].filter(Boolean).join(',') : enabled);
    assert.equal(flags.get('disable-features'), disabled);
    assert.equal(flags.has('force-renderer-accessibility'), false);
  }
});

function renderer(dirty = false) {
  const prompt = deferred();
  const opened = deferred();
  return {
    dirty, prompt, opened, _docId: 1, _openToken: 1,
    filePath: dirty ? 'notes.md' : null, doc: { revision: 1, changeSeq: 1 },
    editor: { changed: false, composing: false },
    autosaveSchedules: 0, confirmCount: 0,
    commitActiveEdit() { this.editor.changed = false; this.dirty = true; return true; },
    scheduleAutoSave() { this.autosaveSchedules++; this._autoSaveT = 1; },
    cancelAutoSave() {
      const pending = !!(this._autoSaveT || this._autoSavePending);
      this._autoSavePending = false;
      this._autoSaveT = null;
      return pending;
    },
    async confirmWindowClose({ quitting }) {
      this.confirmCount++;
      this._modalResolve = prompt.resolve;
      opened.resolve(quitting);
      const outcome = await prompt.promise;
      this._modalResolve = null;
      if (outcome === 'discard') this.cancelAutoSave();
      return outcome;
    },
    closeDialog(outcome) { this._modalResolve?.(outcome); }
  };
}

test('all authorizations are required, and duplicate quits and window close share one request', async t => {
  const { app, first, add, exits } = await boot(t);
  first.ready(renderer());
  const b = renderer(true);
  const peer = add(b);
  assert.equal(app.quit(), true);
  assert.equal(await b.opened.promise, true);
  assert.equal(first.page.document.body.inert, true);
  assert.ok(first.page.events.has('beforeinput'));
  assert.equal(peer.page.document.body.inert, false);
  first.close();
  peer.close();
  assert.equal(app.quit(), true);
  assert.equal(b.confirmCount, 1);
  assert.equal(first.isDestroyed(), false);
  b.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), true);
  assert.equal(peer.isDestroyed(), true);
  assert.equal(exits(), 1);
});

test('a prior single-window confirmation keeps ownership of its window', async t => {
  const { app, first, add } = await boot(t);
  const a = renderer(true);
  first.ready(a);
  const peer = add(renderer());
  first.close();
  assert.equal(await a.opened.promise, false);
  assert.equal(app.quit(), true);
  a.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), true);
  assert.equal(peer.isDestroyed(), false);
  assert.equal(a.confirmCount, 1);
});

for (const decision of ['clean', 'saved', 'discard']) {
  test('closing one window guards the last keystroke before sending '+decision, async t => {
    const { first, add } = await boot(t);
    const a = renderer(decision !== 'clean');
    first.ready(a);
    const peer = add(renderer());
    const { document, events } = first.page;
    let guard;
    first.page.beforeReply = (method, [op]) => {
      // Model an input while the reply is in transit. Use the same hook
      // at the first affirmative reply, before the final version check.
      if (guard || (decision !== 'clean' && method !== 'confirm' && op !== 'confirm')) return;
      guard = [document.body.inert, events.has('beforeinput')];
      if (!guard.some(Boolean)) a.dirty = a.editor.changed = true;
    };
    first.close();
    if (decision !== 'clean') {
      assert.equal(await a.opened.promise, false);
      if (decision === 'saved') a.dirty = false;
      a.prompt.resolve(decision);
    }
    await tick();
    assert.ok(!a.editor.changed || !first.isDestroyed(), 'an accepted edit must keep its window');
    assert.deepEqual(guard, [true, true]);
    assert.equal(first.isDestroyed(), true);
    assert.equal(peer.isDestroyed(), false);
    assert.equal(peer.page.document.body.inert, false);
  });
}

test('a newer edit while the single-window discard question is open keeps the document', async t => {
  const { first } = await boot(t);
  const a = renderer(true);
  a._autoSavePending = true;
  first.ready(a);
  first.close();
  await a.opened.promise;
  a.doc.revision++;
  a.doc.changeSeq++;
  a.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(first.page.events.size, 0);
  assert.equal(a.autosaveSchedules, 1);
});

test('a late draft after single-window confirmation cancels only that close', async t => {
  const { first, add } = await boot(t);
  const a = renderer(true), b = renderer(true);
  first.ready(a);
  const peer = add(b);
  first.page.beforeReply = (method, [op]) => {
    if (method === 'confirm' || op === 'confirm') a.editor.changed = true;
  };
  first.close();
  peer.close();
  assert.deepEqual(await Promise.all([a.opened.promise,b.opened.promise]),[false,false]);
  a.prompt.resolve('discard');
  b.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(first.page.events.size, 0);
  assert.equal(a.editor.changed, true);
  assert.equal(peer.isDestroyed(), true);
});

test('a single-window close waits until the active save settles before asking', async t => {
  const { first } = await boot(t);
  const a = renderer(true), write = deferred();
  a._savePromise = write.promise.then(() => { a._savePromise = null; });
  first.ready(a);
  first.close();
  await tick();
  assert.equal(a.confirmCount, 0);
  a.editor.changed = true;
  write.resolve();
  assert.equal(await a.opened.promise, false);
  a.prompt.resolve('cancel');
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(a.dirty, true);
});

test('a close awaiting the old save never applies to a newly opened manuscript', async t => {
  const { first } = await boot(t);
  const a = renderer(), write = deferred();
  a._savePromise = write.promise.then(() => { a._savePromise = null; });
  first.ready(a);
  first.close();
  await tick();
  a._docId++;
  write.resolve();
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(a.confirmCount, 0);
  first.close();
  await tick();
  assert.equal(first.isDestroyed(), true);
});

test('a dirty update before the last single-window reply cancels the permit and allows another close', async t => {
  const { first, manager } = await boot(t);
  const a = renderer();
  first.ready(a);
  first.page.beforeReply = (method, [op]) => {
    if (op !== 'validate') return;
    a.dirty = true;
    manager.setWindowFile(first, { dirty: true });
  };
  first.close();
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(first.page.events.size, 0);
  first.page.beforeReply = null;
  first.close();
  assert.equal(await a.opened.promise, false);
  a.prompt.resolve('cancel');
  await tick();
  assert.equal(first.isDestroyed(), false);
});

test('a slow first reply offers native cancel and returns the original input when the window responds', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const { first, dialog } = await boot(t);
  const a = renderer(), { document, events } = first.page;
  const active = {}, delayed = deferred();
  document.activeElement = active;
  let inert = false, nativeQuestion;
  Object.defineProperty(document.body,'inert',{
    set(value) { inert = value; if (value) document.activeElement = document.body; },
    get() { return inert; }
  });
  a.chromeFocus = () => ({el:document.activeElement});
  a.restoreChromeFocus = previous => { document.activeElement = previous.el; };
  dialog.showMessageBox = async (_w, options) => { nativeQuestion = options; return {response:options.cancelId}; };
  first.ready(a);
  first.page.beforeReply = (_, [op]) => op === 'prepareClose' ? delayed.promise : undefined;
  first.close();
  await tick();
  assert.ok(inert && events.has('beforeinput'));
  t.mock.timers.tick(300000);
  await tick();
  assert.match(nativeQuestion.detail,/关闭前/);
  assert.deepEqual([...nativeQuestion.buttons],['取消','不保存并关闭']);
  assert.equal(nativeQuestion.cancelId,0);
  assert.equal(nativeQuestion.defaultId,0);
  assert.match(nativeQuestion.detail,/丢失/);
  assert.equal(first.isDestroyed(), false);
  assert.equal(inert, false);
  assert.equal(events.size, 0);
  assert.equal(document.activeElement, active);
  a.dirty = true;
  delayed.resolve();
  await tick();
  assert.equal(first.isDestroyed(), false);
});

test('a loading window has to ask again if a renderer appeared during its native question', async t => {
  const { first, dialog } = await boot(t);
  const choice = deferred(), entered = deferred();
  dialog.showMessageBox = () => { entered.resolve(); return choice.promise; };
  first.close();
  await entered.promise;
  const a = renderer(true);
  first.ready(a);
  choice.resolve({response:1});
  await tick();
  assert.equal(first.isDestroyed(), false);
  first.close();
  assert.equal(await a.opened.promise, false);
  a.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), true);
});

test('opening the same path releases its single-window question without cancelling a different close', async t => {
  const { first, add, manager } = await boot(t);
  const a = renderer(true), b = renderer(true);
  first.ready(a);
  const peer = add(b);
  manager.setWindowFile(first, { path: a.filePath, dirty: true });
  first.close();
  peer.close();
  await Promise.all([a.opened.promise, b.opened.promise]);
  assert.equal(manager.openFileInWindow(a.filePath).window, first);
  b.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(a._modalResolve, null);
  assert.equal(peer.isDestroyed(), true);
});

test('a native single-window save requires a clean confirmed result', async t => {
  const { first, dialog } = await boot(t);
  const a = renderer(true);
  delete a.confirmWindowClose;
  let saves = 0;
  a.save = async () => { a.dirty = ++saves === 1; return true; };
  dialog.showMessageBox = async (_w,options) => {
    assert.deepEqual([...options.buttons],['保存','不保存','取消']);
    assert.equal(options.cancelId,2);
    return {response:0};
  };
  first.ready(a);
  first.close();
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(a.dirty, true);
  first.close();
  await tick();
  assert.equal(saves, 2);
  assert.equal(first.isDestroyed(), true);
});

test('an interrupted destroy releases input and cannot preauthorize a later close', async t => {
  const { first } = await boot(t);
  const a = renderer();
  first.ready(a);
  const destroy = t.mock.method(first, 'destroy', () => { throw Error('native close failed'); });
  first.close();
  await tick();
  destroy.mock.restore();
  assert.equal(first.isDestroyed(), false);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(first.page.events.size, 0);
  a.dirty = true;
  first.close();
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(a.confirmCount, 1);
  a.prompt.resolve('discard');
  await tick();
  assert.equal(first.isDestroyed(), true);
});

test('neither editing surface can lose an active composition to a single-window close', async t => {
  const { first } = await boot(t);
  const a = renderer();
  a.sourcePane = {};
  first.ready(a);
  for (const surface of [a.editor, a.sourcePane]) {
    surface.composing = true;
    first.close();
    await tick();
    assert.equal(a.confirmCount, 0);
    assert.equal(surface.composing, true);
    assert.equal(first.isDestroyed(), false);
    assert.equal(first.page.document.body.inert, false);
    surface.composing = false;
  }
  first.close();
  await tick();
  assert.equal(first.isDestroyed(), true);
});

test('cancel restores a discarded window and resumes both forms of pending autosave', async t => {
  const { app, first, add } = await boot(t);
  const a = renderer(true);
  const b = renderer(true);
  const c = renderer(true);
  a._autoSaveT = 1;
  b._autoSavePending = true;
  first.ready(a);
  const second = add(b);
  const third = add(c);
  app.quit();
  await a.opened.promise;
  a.prompt.resolve('discard');
  await b.opened.promise;
  b.prompt.resolve('discard');
  await c.opened.promise;
  assert.equal(first.page.document.body.inert, true);
  assert.equal(second.page.document.body.inert, true);
  assert.equal(a._autoSaveT, null);
  assert.equal(b._autoSavePending, false);
  c.prompt.resolve('cancel'); // Same outcome as canceling the Save As picker.
  await tick();
  assert.equal(a.autosaveSchedules, 1);
  assert.equal(b.autosaveSchedules, 1);
  for (const w of [first, second, third]) {
    assert.equal(w.isDestroyed(), false);
    assert.equal(w.page.document.body.inert, false);
    assert.equal(w.page.events.size, 0);
  }
  assert.equal(a.dirty, true);
  assert.equal(b.dirty, true);
});

test('A/B/C race aborts the old cohort and delivers the open request', async t => {
  const { app, first, add, manager, exits } = await boot(t);
  const a = renderer();
  first.ready(a);
  const b = renderer(true);
  const peer = add(b);
  app.quit();
  await b.opened.promise;
  a.dirty = true;
  a.doc.revision++;
  a.doc.changeSeq++;
  manager.setWindowFile(first, { name: 'A.md', dirty: true });
  const c = manager.openFileInWindow('C.md', { forceNewWindow: true });
  assert.equal(c.reused, false);
  assert.equal(manager.findWindowByFile('C.md'), c.window);
  b.prompt.resolve('discard');
  await tick();
  assert.deepEqual(Array.from(manager.getWindows()), [first, peer, c.window]);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(exits(), 0);
});

test('an external open alone cancels quit and is delivered once', async t => {
  const { app, first, add, manager } = await boot(t);
  first.ready(renderer());
  const b = renderer(true);
  const peer = add(b);
  manager.setWindowFile(first, { path: 'first.md', dirty: false });
  manager.setWindowFile(peer, { path: 'notes.md', dirty: true });
  app.quit();
  await b.opened.promise;
  app.emit('open-file', { preventDefault() {} }, 'external.md');
  await tick();
  assert.equal(first.page.document.body.inert, false);
  assert.equal(peer.isDestroyed(), false);
  assert.ok(manager.findWindowByFile('external.md'));
  assert.equal(manager.getWindows().length, 3);
});

for (const lifecycle of ['reload', 'crash']) {
  test(`${lifecycle} during confirmation invalidates the transaction and releases other windows`, async t => {
    const { app, first, add, exits } = await boot(t);
    first.ready(renderer());
    const b = renderer(true);
    const peer = add(b);
    app.quit();
    await b.opened.promise;
    if (lifecycle === 'reload') {
      await peer.loadFile();
      peer.ready(renderer());
    } else {
      peer.crashed = true;
      peer.webContents.emit('render-process-gone');
    }
    b.prompt.resolve('discard');
    await tick();
    assert.equal(first.page.document.body.inert, false);
    assert.equal(first.isDestroyed(), false);
    assert.equal(peer.isDestroyed(), false);
    assert.equal(exits(), 0);
  });
}

for (const lateChange of ['draft', 'undo then redo', 'replacement', 'composition']) {
  test(`a ${lateChange} after discard invalidates the renderer permit`, async t => {
    const { app, first, add } = await boot(t);
    const a = renderer(true);
    const b = renderer(true);
    first.ready(a);
    const peer = add(b);
    app.quit();
    await a.opened.promise;
    a.prompt.resolve('discard');
    await b.opened.promise;
    assert.equal(first.page.document.body.inert, true);
    if (lateChange === 'draft') a.editor.changed = true;
    if (lateChange === 'undo then redo') a.doc.changeSeq += 2;
    if (lateChange === 'replacement') a._docId++;
    if (lateChange === 'composition') a.editor.composing = true;
    b.prompt.resolve('discard');
    await tick();
    assert.equal(first.isDestroyed(), false);
    assert.equal(peer.isDestroyed(), false);
    assert.equal(first.page.document.body.inert, false);
  });
}

test('a dirty update during the final renderer checks cancels all permits', async t => {
  const { app, first, add, manager } = await boot(t);
  first.ready(renderer());
  const peer = add(renderer());
  const validationStarted = deferred();
  const allowValidation = deferred();
  peer.page.beforeReply = async (method, args) => {
    if (method === 'quit' && args[0] === 'validate' && args[1] === 1) {
      validationStarted.resolve();
      await allowValidation.promise;
    }
  };
  app.quit();
  await validationStarted.promise;
  manager.setWindowFile(first, { dirty: true });
  allowValidation.resolve();
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(peer.isDestroyed(), false);
});

test('quit waits for queued disk writes and preserves an already successful save on cancellation', async t => {
  const { app, first, add } = await boot(t);
  const a = renderer(true);
  const b = renderer(true);
  const write = deferred();
  const nextWrite = deferred();
  a._savePromise = write.promise.then(() => {
    a._savePromise = nextWrite.promise.then(() => {
      a.dirty = false;
      a._savePromise = null;
    });
  });
  first.ready(a);
  add(b);
  app.quit();
  await tick();
  assert.equal(a.confirmCount, 0);
  assert.equal(b.confirmCount, 0);
  write.resolve();
  await tick();
  assert.equal(b.confirmCount, 0);
  nextWrite.resolve();
  await b.opened.promise;
  assert.equal(a.confirmCount, 0);
  b.prompt.resolve('cancel');
  await tick();
  assert.equal(first.isDestroyed(), false);
  assert.equal(first.page.document.body.inert, false);
  assert.equal(a.dirty, false);
  assert.equal(a.autosaveSchedules, 0);
});

for (const reverse of [false,true]) {
  test('same named windows keep separate permits when '+(reverse?'the newer':'the first')+' document is still writing', async t=>{
    const {app,first,add}=await boot(t);
    const a=renderer(true), b=renderer(true), written=reverse ? b : a, waiting=reverse ? a : b;
    a.filePath=path.join('one','渡口.md');
    b.filePath=path.join('two','渡口.md');
    const gate=deferred();
    written._savePromise=gate.promise.then(()=>{
      written._savePromise=null;
      written.dirty=false;
    });
    first.ready(a);
    const peer=add(b);
    app.quit();
    await tick();
    waiting.doc.changeSeq++;
    waiting.doc.revision++;
    waiting.editor.changed=true;
    gate.resolve();
    await waiting.opened.promise;
    waiting.prompt.resolve('cancel');
    await tick();
    assert.equal(first.isDestroyed(),false);
    assert.equal(peer.isDestroyed(),false);
    assert.equal(written.dirty,false);
    assert.equal(waiting.dirty,true);
    assert.equal(waiting.doc.revision,2);
    assert.notEqual(a.filePath,b.filePath);
    assert.equal(written.confirmCount,0);
    assert.equal(waiting.confirmCount,1);
  });
}

test('native confirmation stays available when a renderer cannot confirm', async t => {
  const { app, dialog, first, exits } = await boot(t);
  first.ready(null);
  app.quit();
  await tick();
  assert.equal(first.isDestroyed(), false);
  dialog.showMessageBox = async (_w, options) => {
    assert.match(options.detail, /退出前/);
    assert.deepEqual([...options.buttons],['取消','不保存并退出']);
    assert.equal(options.defaultId,0);
    assert.equal(options.cancelId,0);
    return { response: 1 };
  };
  app.quit();
  await tick();
  assert.equal(first.isDestroyed(), true);
  assert.equal(exits(), 1);
});

test('timeout revokes permits and a late confirmation cannot affect a new request', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = {}, b = {};
  const waiting = deferred();
  const entered = deferred();
  const releases = [];
  const finished = [];
  const quit = createQuitCoordinator({
    listWindows: () => [a, b], epoch: () => 1, focus() {}, timeoutMs: 10,
    async authorize(w, id) {
      if (w === b && id === 1) { entered.resolve(); return waiting.promise; }
      return { decision: 'clean' };
    },
    validate: () => true,
    release: (window, id) => releases.push([window, id]),
    finish: cohort => finished.push(cohort)
  });
  quit.start();
  await entered.promise;
  t.mock.timers.tick(10);
  assert.deepEqual(releases, [[a, 1], [b, 1]]);
  quit.start();
  await tick();
  assert.deepEqual(finished, [[a, b]]);
  waiting.resolve({ decision: 'discard' });
  await tick();
  assert.deepEqual(finished, [[a, b]]);
});

test('pending preferences keep clean documents in both window and application close checks', async t => {
  const { app, first, exits } = await boot(t);
  for (const quitting of [false, true]) {
    const a = renderer(false);
    a.hasPendingSettings = () => true;
    first.ready(a);
    if (quitting) app.quit(); else first.close();
    assert.equal(await a.opened.promise, quitting);
    a.prompt.resolve('cancel');
    await tick();
    assert.equal(first.isDestroyed(), false);
    assert.equal(exits(), 0);
  }
});
