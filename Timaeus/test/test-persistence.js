'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const fsp = fs.promises;
const Module = require('node:module');
const publication = require('../electron/publication');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { setImmediate: tick, setTimeout: wait } = require('node:timers/promises');

const ipc = new Map();
const app = Object.assign(new EventEmitter(), {
  whenReady: async () => {}, requestSingleInstanceLock: () => true,
  isReady: () => true, quit() {}
});
const dialog = { async showOpenDialog() {}, async showSaveDialog() {}, async showMessageBox() {} };
let focused;

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function closeRenderer(fields) {
  return { dirty: false, _docId: 1, _openToken: 1, doc: { revision: 1, changeSeq: 1 },
    cancelAutoSave() {}, ...fields };
}

class MockWindow extends EventEmitter {
  static getFocusedWindow() { return focused; }
  static getAllWindows() { return global.__markflowWindows.getWindows(); }
  static fromWebContents(contents) { return contents.window; }

  constructor({ x = 0, y = 0, width, height, backgroundColor }) {
    super();
    this.backgroundColor = backgroundColor;
    this.bounds = { width, height, x, y };
    this.page = { addEventListener() {}, removeEventListener() {} };
    this.sent = [];
    this.webContents = Object.assign(new EventEmitter(), {
      window: this, mainFrame: {},
      isDestroyed: () => this.isDestroyed(),
      isCrashed: () => !!this.crashed,
      setWindowOpenHandler() {},
      send: (...args) => this.sent.push(args)
    });
    require('./desktop-page')({ window: this.page, document: { body: { inert: false } } },
      this.webContents, (channel, ...args) => ipc.get(channel)(...args));
  }

  getBounds() { return { ...this.bounds }; }
  setBounds(bounds) { this.bounds = { ...bounds }; }
  isDestroyed() { return !!this.destroyed; }
  isMinimized() { return false; }
  isFullScreen() { return false; }
  isFocused() { return focused === this; }
  setTitleBarOverlay(options) { this.caption = options; }
  setMenuBarVisibility(visible) { this.menuVisible = visible; }
  isMaximized() { return false; }
  setBackgroundColor(color) { this.backgroundColor = color; }
  show() { this.visible = true; }
  focus() { focused = this; this.emit('focus'); }

  loadFile() {
    this.webContents.emit('did-start-navigation', {}, '', false, true);
    this.loading = deferred();
    return this.loading.promise;
  }

  finishLoad(renderer) {
    this.page.__app = renderer;
    this.webContents.emit('did-finish-load');
    this.loading.resolve();
  }

  close() {
    let canceled = false;
    this.emit('close', { preventDefault() { canceled = true; } });
    if (!canceled) this.destroy();
  }

  destroy() {
    this.destroyed = true;
    this.webContents.emit('destroyed');
    this.emit('closed');
  }
}

const screen = { getDisplayMatching: () => null };
function bootMain(userData, menu) {
  app.getPath = () => userData;
  app.commandLine = { getSwitchValue: () => '', appendSwitch() {} };
  const electron = {
    app, dialog, BrowserWindow: MockWindow,
    ipcMain: {
      handle: (name, handler) => ipc.set(name, handler),
      on: (name, handler) => ipc.set(name, handler)
    },
    Menu: menu,
    screen
  };
  const load = Module._load;
  Module._load = function (name, ...args) {
    return name === 'electron' ? electron : load.call(this, name, ...args);
  };
  try {
    require('../electron/main');
  } finally {
    Module._load = load;
  }
}

function invoke(name, arg, window = global.__markflowWindows.getWindows()[0]) {
  return ipc.get(name)({ sender: window?.webContents, senderFrame: window?.webContents.mainFrame }, arg);
}

function invokeSync(name, arg, window, ...options) {
  let reply;
  const event = {
    sender: window?.webContents, senderFrame: window?.webContents.mainFrame,
    set returnValue(value) {
      assert.equal(reply, undefined, 'a synchronous IPC can only reply once');
      reply = value;
    }
  };
  ipc.get(name)(event, arg, ...options);
  return reply;
}

function save(file, text, expectedMtime, force) {
  return invoke('doc:save', { path: file, text, expectedMtime, force });
}

const alias = destination => path.dirname(destination) + '/./' +
  (process.platform === 'win32' ? path.basename(destination).toUpperCase() : path.basename(destination));

test('disk persistence and window lifecycle through Electron IPC', async t => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'timaeus-persistence-'));
  const profile = path.join(dir, 'profile');
  const stateFile = path.join(profile, 'window-state.json');
  const settingsFile = path.join(profile, 'settings.json');
  const recentFile = path.join(profile, 'recent.json');
  const first = { path: path.join(dir, 'first.md'), name: '原有名称', at: 100 };
  const second = { path: path.join(dir, 'offline.md'), name: 'offline.md' };
  const third = { path: path.join(dir, 'third.md'), name: 'third.md' };
  const extra = Array.from({ length: 10 }, (_, i) => ({ path: path.join(dir, `${i}.md`), name: `${i}.md` }));
  const expectedRecent = [first, second, third, ...extra.slice(0, 9)];
  const mixedRecent = JSON.stringify([
    null, {}, 'text', { path: 7 }, { path: ' ' }, { path: 'invalid\0path.md' }, first,
    { path: alias(first.path), name: 'duplicate' }, { path: second.path }, { ...third, name: 42 }, ...extra
  ]);
  await fsp.mkdir(profile);
  await fsp.writeFile(stateFile, JSON.stringify({ width: 1250, height: 850, themeBg: '#363B40' }));
  await fsp.writeFile(first.path, 'original');
  await fsp.writeFile(recentFile, mixedRecent);
  const menuAttempts = [];
  // Creating/closing another window schedules a normal menu rebuild.
  // Verify what was actually installed first, even if I/O took over 50 ms.
  let startupMenu, applicationMenu;
  bootMain(profile, {
    buildFromTemplate(items) {
      menuAttempts.push(items);
      if (menuAttempts.length === 1) throw new Error('simulated native menu failure');
      return items;
    },
    setApplicationMenu(items) { startupMenu ??= items; applicationMenu = items; }
  });
  await tick();
  const manager = global.__markflowWindows;
  const blank = manager.getWindows()[0];
  t.after(async () => {
    for (const w of manager.getWindows()) w.destroy();
    await fsp.rm(dir, { recursive: true, force: true });
  });

  await t.test('draft IPC rejects disabled writes, isolates windows and distinguishes crash from clean close', async () => {
    const draft = (op, data, w = blank) => invoke('draft:request', { op, data }, w);
    const payload = { name: 'draft.md', text: 'private' };
    assert.ok((await draft('write', payload)).error);
    await fsp.writeFile(settingsFile, JSON.stringify({ recovery: true }));
    const peer = manager.createWindow();
    peer.finishLoad({ dirty: false });
    const { id } = await draft('write', payload, peer);
    assert.ok(id);
    assert.ok((await draft('read', { id })).error);
    assert.deepEqual(await draft('list'), []);
    peer.webContents.emit('render-process-gone');
    peer.destroy();
    assert.equal((await draft('list'))[0].id, id);
    assert.equal((await draft('read', { id })).text, payload.text);
    await draft('remove', { id });
    const normal = manager.createWindow();
    normal.finishLoad(closeRenderer());
    assert.ok((await draft('write', payload, normal)).id);
    normal.close();
    await tick();
    assert.ok(normal.isDestroyed());
    assert.deepEqual(await draft('list'), []);
    await fsp.unlink(settingsFile);
  });

  const recentLabels = menu => menu.find(item => item.label === '文件(&F)').submenu
    .find(item => item.label === '最近打开').submenu.slice(0, -2).map(item => item.label);

  await t.test('native command names and accelerators follow the renderer, keeping Alt+Left local', () => {
    const items=menuAttempts[0].flatMap(group=>group.submenu||[]);
    for(const [label,key] of [['查找','F'],['查找与替换','H'],['切换源码模式','/']]){
      const entry=items.find(item=>item.label===label);
      assert.equal(entry.accelerator,'CmdOrCtrl+'+key);
    }
    const back=items.find(item=>item.label?.startsWith('返回原处'));
    assert.match(back.label,/Alt\+←/);
    assert.equal(back.accelerator,undefined);
    const {find,replace,source,back:previous,format}=require('../js/commands');
    for(const [id,cmd] of Object.entries(format)){
      const entry=items.find(item=>item.label===cmd.label);
      assert.equal(entry?.accelerator,cmd.accelerator,id);
      const keys=cmd.keys;
      const chord={key:keys.at(-1),ctrlKey:keys.includes('Ctrl'),altKey:keys.includes('Alt'),shiftKey:keys.includes('Shift')};
      assert.ok(cmd.matches(chord),id);
      for(const modifier of ['altKey','ctrlKey','shiftKey'])
        assert.ok(!cmd.matches({...chord,[modifier]:!chord[modifier]}),id+' '+modifier);
    }
    assert.ok(format.strike.matches({key:'%',code:'Digit5',altKey:true,shiftKey:true}));
    assert.ok(format.code.matches({key:'~',code:'Backquote',ctrlKey:true,shiftKey:true}));
    assert.ok(format.indent.matches({key:']',code:'Equal',ctrlKey:true}));
    const alternate={key:'X',code:'KeyQ',ctrlKey:true,shiftKey:true};
    assert.deepEqual(Object.keys(format).filter(id=>format[id].matches(alternate)),['quote']);
    for(const [action,key] of [[find,'F'],[replace,'h'],[source,'/']]){
      assert.ok(action.matches({key,ctrlKey:true}));
      assert.ok(action.matches({key,metaKey:true}));
      assert.ok(!action.matches({key,ctrlKey:true,altKey:true}));
      assert.ok(!action.matches({key,ctrlKey:true,shiftKey:true}));
    }
    assert.ok(previous.matches({key:'ArrowLeft',altKey:true}));
    assert.ok(!previous.matches({key:'ArrowLeft',ctrlKey:true,altKey:true}));
  });

  await t.test('mixed recent data preserves healthy entries and a failed menu cannot block the first window', async () => {
    assert.ok(blank);
    assert.deepEqual(recentLabels(menuAttempts[0]), expectedRecent.map(entry => entry.name));
    assert.equal(startupMenu,menuAttempts[1]);
    assert.deepEqual(startupMenu[0].submenu.map(item => item.label), ['打开…', '保存', '退出']);
    assert.deepEqual(await invoke('recent:get'), expectedRecent);
    assert.equal(await fsp.readFile(recentFile, 'utf8'), mixedRecent);

    for (const invalid of ['[', 'null', '{}', '[null]']) {
      await fsp.writeFile(recentFile, invalid);
      assert.deepEqual(await invoke('recent:get'), []);
      assert.equal(await fsp.readFile(recentFile, 'utf8'), invalid);
    }
    await fsp.writeFile(recentFile, mixedRecent);
  });

  await t.test('a recent list update preserves usable records and a profile write failure leaves the document save successful', async t => {
    const mkdir = fs.mkdirSync;
    const denied = t.mock.method(fs, 'mkdirSync', (name, ...options) => {
      if (name === profile) throw Object.assign(new Error('read-only profile'), { code: 'EACCES' });
      return mkdir(name, ...options);
    });
    const file = path.join(dir, 'new.md');
    t.mock.method(dialog, 'showSaveDialog', async () => ({ filePath: file, canceled: false }));
    assert.equal((await invoke('doc:saveAs', { text: 'saved' })).path, file);
    assert.equal(await fsp.readFile(file, 'utf8'), 'saved');
    assert.equal(await fsp.readFile(recentFile, 'utf8'), mixedRecent);
    assert.deepEqual(recentLabels(applicationMenu), expectedRecent.map(entry => entry.name));

    denied.mock.restore();
    const readFile = fs.readFileSync;
    const unreadable = t.mock.method(fs, 'readFileSync', (name, ...options) => {
      if (name === recentFile) throw Object.assign(new Error('unreadable recent list'), { code: 'EACCES' });
      return readFile(name, ...options);
    });
    assert.deepEqual(await invoke('recent:get'), []);
    assert.equal((await invoke('doc:read', file)).text, 'saved');
    assert.equal(await fsp.readFile(recentFile, 'utf8'), mixedRecent);

    unreadable.mock.restore();
    assert.equal((await invoke('doc:read', file)).text, 'saved');
    const recent = await invoke('recent:get');
    assert.equal(recent[0].path, file);
    assert.deepEqual(recent.slice(1), expectedRecent.slice(0, 11));
    assert.deepEqual(JSON.parse(await fsp.readFile(recentFile, 'utf8')), recent);
    assert.deepEqual(recentLabels(applicationMenu), recent.map(entry => entry.name));
  });

  await t.test('failed recent-list deletion reports failure and retains entries', async t => {
    const before = await invoke('recent:get');
    t.mock.method(fs, 'unlinkSync', () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); });
    assert.ok((await invoke('recent:clear')).error);
    assert.deepEqual(await invoke('recent:get'), before);
  });

  await t.test('directory scans share reads and distinguish inaccessible roots from empty roots', async t => {
    const root = path.join(dir, 'sidebar');
    await fsp.mkdir(root);
    const other = manager.createWindow();
    const readdir = t.mock.method(fsp, 'readdir', async () => { await wait(35); return []; });
    try {
      const [one, two] = await Promise.all([invoke('folder:list', root, blank), invoke('folder:list', root, other)]);
      assert.equal(readdir.mock.callCount(), 1);
      assert.deepEqual(one, two);
      assert.equal(one.partial, false);
      readdir.mock.mockImplementation(async () => { throw new Error('denied'); });
      assert.equal((await invoke('folder:list', root, blank)).partial, true);
    } finally { other.destroy(); }
  });

  await t.test('saved native background survives resize and close before the renderer reports', async t => {
    assert.equal(blank.backgroundColor, '#363B40');
    blank.bounds.width++;
    blank.emit('resize');
    await wait(300);
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).themeBg, '#363B40');
    const child = manager.createWindow();
    t.mock.method(dialog, 'showMessageBox', async () => ({ response: 1 }));
    child.close();
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).themeBg, '#363B40');
    await tick();
    assert.ok(child.isDestroyed());

    const themed = manager.createWindow();
    themed.emit('ready-to-show');
    assert.equal(themed.visible, undefined);
    await invoke('win:themeBg', '#363B40', themed);
    assert.equal(themed.visible, true);
    assert.equal(themed.backgroundColor, '#363B40');
    themed.destroy();
  });

  await t.test('settings IPC reads and atomically merges preferences and notifies peers', async t => {
    assert.ok(blank.sent.every(([channel,data]) => channel === 'recent:updated' && data === undefined));
    blank.sent.length = 0;
    const other = manager.createWindow();
    const destroyed = new MockWindow({});
    destroyed.destroy();
    const crashed = new MockWindow({});
    crashed.crashed = true;
    const disconnected = new MockWindow({});
    disconnected.webContents.isDestroyed = () => true;
    t.mock.method(MockWindow, 'getAllWindows', () => [blank, other, destroyed, crashed, disconnected]);
    t.after(() => { other.destroy(); blank.sent.length = 0; });
    const get = () => invokeSync('settings:getSync', undefined, blank);
    let seq = 0;
    const persist = async (data, w = blank, changedKeys) => {
      const requestId = ++seq;
      const receipt = await invoke('settings:patch', { data, requestId, changedKeys }, w);
      assert.equal(receipt.requestId, requestId);
      return receipt.ok;
    };
    const disk = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    assert.equal(get(), null);
    for (const invalid of ['broken', 'null', '[]', '"dark"', '42', '{}']) {
      fs.writeFileSync(settingsFile, invalid, 'utf8');
      assert.equal(get(), null);
    }
    for (const invalid of [null, [], 'dark', {}, new Date()]) assert.equal(await persist(invalid), false);

    const rename = fsp.rename;
    const transient = process.platform === 'win32' ? ['EPERM', 'EACCES', 'EBUSY'] : [];
    const observed = [];
    let blocked = false;
    const renameMock = t.mock.method(fsp, 'rename', async (tmp, destination) => {
      assert.equal(path.dirname(tmp), profile);
      assert.match(path.basename(tmp), /^\.settings-tmp-[\da-f-]{36}$/);
      assert.equal(destination, settingsFile);
      observed.push(JSON.parse(fs.readFileSync(tmp, 'utf8')));
      if (blocked) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      if (transient.length) throw Object.assign(new Error('locked'), { code: transient.shift() });
      await rename(tmp, destination);
    });
    const dark = { theme: 'dark' };
    assert.equal(await persist(dark), true);
    assert.equal(renameMock.mock.callCount(), process.platform === 'win32' ? 4 : 1);
    assert.deepEqual(get(), dark);
    assert.deepEqual(disk(), dark);
    const night = { theme: 'night' };
    assert.equal(await persist(night), true);
    assert.deepEqual(get(), night);
    assert.deepEqual(disk(), night);
    assert.equal(await persist({ theme: 'dark', fontSize: 22 }, other, ['fontSize']), true);
    const merged = { ...night, fontSize: 22 };
    assert.deepEqual(get(), merged);
    assert.deepEqual(disk(), merged);
    assert.deepEqual(observed.at(-1), merged);
    assert.deepEqual(blank.sent.map(([channel, r]) => [channel, r.settings]), [['settings:updated', merged]]);
    assert.deepEqual(other.sent.map(([channel, r]) => [channel, r.settings]), [['settings:updated', dark], ['settings:updated', night]]);
    for (const window of [destroyed, crashed, disconnected]) assert.deepEqual(window.sent, []);

    const receipts = await Promise.all([
      invoke('settings:patch', { data: { fontSize: 25 }, changedKeys: ['fontSize'] }, blank),
      invoke('settings:patch', { data: { theme: 'paper' }, changedKeys: ['theme'] }, other)
    ]);
    assert.ok(receipts[1].version > receipts[0].version);
    assert.deepEqual(disk(), { fontSize: 25, theme: 'paper' });
    blocked = true;
    assert.equal(await persist({ theme: 'light' }), false);
    assert.deepEqual(disk(), { fontSize: 25, theme: 'paper' });
    assert.equal(other.sent.length, 3);
    assert.ok(fs.readdirSync(profile).every(name => !name.startsWith('.settings-tmp-')));
  });

  await t.test('recent privacy and shared suffix labels apply to both the native menu and every window', async t => {
    const previous = fs.readFileSync(recentFile);
    const other = manager.createWindow();
    const visibleRecent = async () => {
      const items = await invoke('win:menu',false,other);
      return items.find(g=>g.key==='F').children.find(el=>el?.label==='最近打开')
        .children.filter(el=>el?.id&&el.label!=='清空最近').map(el=>el.label);
    };
    const paths = ['初稿','校订','终稿'].map(group => path.join(dir,group,'笔记','轻舟 & 月.md'));
    const expected = ['初稿','校订','终稿'].map(group => path.join(group,'笔记'));
    const records = paths.map(file => ({name:path.basename(file),path:file}));
    const patch = hideRecent => invoke('settings:patch', { data:{hideRecent},changedKeys:['hideRecent'] }, blank);
    t.after(() => { other.destroy(); fs.writeFileSync(recentFile,previous); });
    for (const file of paths) {
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'原文');
    }
    fs.writeFileSync(recentFile,JSON.stringify(records));
    const read = await invoke('recent:get');
    assert.deepEqual(read.map(f => f.folderLabel),expected);
    assert.deepEqual((await invoke('folder:list',dir)).files.filter(f => paths.includes(f.path)).map(f=>f.folderLabel).sort(),expected.slice().sort());
    assert.equal((await patch(true)).ok,true);
    assert.deepEqual(await invoke('recent:get',null,other),[]);
    assert.deepEqual(recentLabels(applicationMenu),[]);
    if (other.menuVisible===false) assert.deepEqual(await visibleRecent(),[]);
    assert.ok(other.sent.some(([event,data]) => event === 'recent:updated' && data === undefined));
    assert.equal(fs.readFileSync(recentFile,'utf8'),JSON.stringify(records));
    const denied=t.mock.method(fsp,'writeFile',async () => { throw Error('settings locked'); });
    assert.equal((await patch(false)).ok,false);
    assert.deepEqual(await invoke('recent:get'),[]);
    assert.deepEqual(recentLabels(applicationMenu),[]);
    denied.mock.restore();
    assert.equal((await patch(false)).ok,true);
    assert.deepEqual(recentLabels(applicationMenu),expected.map(p=>'轻舟 && 月.md　·　'+p));
    if (other.menuVisible===false) assert.deepEqual(await visibleRecent(),expected.map(p=>'轻舟 & 月.md　·　'+p));
    const blocked=t.mock.method(fs,'renameSync',()=>{ throw Error('recent locked'); });
    assert.ok((await invoke('recent:remove',paths[0])).error);
    assert.deepEqual(await invoke('recent:get'),read);
    blocked.mock.restore();
    assert.equal(await invoke('recent:remove',alias(paths[0])),true);
    assert.deepEqual(JSON.parse(fs.readFileSync(recentFile,'utf8')),records.slice(1));
    assert.equal(fs.readFileSync(paths[0],'utf8'),'原文');
    assert.equal(await invoke('recent:remove',paths[1]),true);
    assert.deepEqual(recentLabels(applicationMenu),['轻舟 && 月.md']);
  });

  await t.test('two Windows names that lowercase alike cannot share writes, recent entries or a window',async t=>{
    const first=path.join(dir,'K.md'),other=path.join(dir,'K.md');
    await fsp.writeFile(first,'西岸');
    try{await fsp.writeFile(other,'东岸',{flag:'wx'});}
    catch(err){if(err.code==='EEXIST')return t.skip('one file on this volume');throw err;}
    const owner=manager.createWindow(),peer=manager.createWindow();
    try {
      assert.equal((await invoke('doc:read',first,owner)).text,'西岸');
      await invoke('win:setFile',{path:first},owner);
      assert.equal(manager.findWindowByFile(first),owner);
      assert.equal(manager.findWindowByFile(other),null);
      const wrong=await invoke('doc:save',{path:other,text:'旧稿'},owner);
      assert.equal(wrong.code,'target-denied');
      assert.equal((await invoke('doc:read',other,peer)).text,'东岸');
      await invoke('win:setFile',{path:other},peer);
      assert.equal(manager.findWindowByFile(other),peer);
      const recent=await invoke('recent:get');
      assert.deepEqual(recent.slice(0,2).map(row=>row.path),[other,first]);
      assert.equal((await invoke('doc:save',{path:first,text:'西岸。'},owner)).ok,true);
      assert.equal(await fsp.readFile(first,'utf8'),'西岸。');
      assert.equal(await fsp.readFile(other,'utf8'),'东岸');
    } finally {owner.destroy();peer.destroy();}
  });

  await t.test('image selection respects real folders and literal URL punctuation',async t=>{
    const {pathToFileURL} = require('node:url');
    const doc = path.join(dir,'图册','K','手记.md'), owner = manager.createWindow();
    const filename = '插图 #2) &[仿]%20.png';
    let chosen;
    t.mock.method(dialog,'showOpenDialog',async()=>({filePaths:[chosen]}));
    try {
      for (const [sub,name,local] of [['K','插图.png',false],['K',filename,true],['原画',filename,false]]){
        chosen=path.join(dir,'图册',sub,name);
        await fsp.mkdir(path.dirname(chosen),{recursive:true});
        await fsp.writeFile(chosen,sub+' '+name);
        const image=await invoke('doc:pickImage',doc,owner);
        const at=new URL(image.src,pathToFileURL(doc));
        assert.equal(await fsp.readFile(at,'utf8'),sub+' '+name);
        assert.equal(at.hash,'');
        assert.equal(!image.src.startsWith('file:'),local);
        assert.doesNotMatch(image.src,/[\s()#&\[\]]/);
        assert.equal(image.name,name);
      }
    } finally { owner.destroy(); }
  });

  await t.test('an alternate spelling for an open file still finds its window on a case-insensitive volume',async t=>{
    const file=path.join(dir,'école.md'),alt=path.join(dir,'École.md');
    await fsp.writeFile(file,'法文');
    const same=await fsp.stat(alt).then(()=>true,()=>false);
    const window=manager.createWindow();
    try {
      assert.equal((await invoke('doc:read',file,window)).text,'法文');
      await invoke('win:setFile',{path:file},window);
      assert.equal(manager.findWindowByFile(alt),same?window:null);
    } finally {window.destroy();}
  });

  await t.test('a read in preparation grants no write or recent entry before that exact book is activated', async () => {
    const window = manager.createWindow();
    const [cancelled,opened] = ['cancelled.md','opened.md'].map(name => path.join(dir,name));
    try {
      for (const file of [cancelled, opened]) {
        await fsp.writeFile(file,'before');
        assert.equal((await invoke('doc:read',{path:file,opening:true},window)).text,'before');
        assert.equal((await invoke('doc:save',{path:file,text:'late'},window)).code,'target-denied');
        assert.equal((await invoke('recent:get')).some(item => item.path === file),false);
      }
      await invoke('win:setFile',{path:opened},window);
      const recent = await invoke('recent:get');
      assert.equal(recent[0].path,opened);
      assert.equal(recent.some(item => item.path === cancelled),false);
      assert.equal((await invoke('doc:save',{path:cancelled,text:'late'},window)).code,'target-denied');
      assert.equal((await invoke('doc:save',{path:opened,text:'saved'},window)).ok,true);
      assert.equal(await fsp.readFile(cancelled,'utf8'),'before');
    } finally { window.destroy(); }
  });

  await t.test('file writes require the opening window, its current main frame and a live target', async t => {
    const file = path.join(dir, 'ownership.md');
    await fsp.writeFile(file, 'before');
    const owner = manager.createWindow();
    const foreign = manager.createWindow();
    const payload = { path: file, text: 'after' };
    try {
      assert.equal((await invoke('doc:read', null, owner)).code, 'invalid-request');
      await invoke('doc:read', { path: file, preview: true }, owner);
      assert.equal((await invoke('doc:save', payload, owner)).code, 'target-denied');
      await invoke('doc:read', file, owner);
      assert.equal((await invoke('doc:save', payload, foreign)).code, 'target-denied');
      const frame = { sender: owner.webContents, senderFrame: {} };
      assert.equal((await ipc.get('doc:save')(frame, payload)).code, 'window-expired');
      assert.equal(await ipc.get('win:close')(frame), false);
      assert.equal(await ipc.get('win:new')(frame, {}), false);
      assert.equal((await ipc.get('folder:list')(frame, dir)).code, 'window-expired');
      assert.equal((await ipc.get('settings:patch')(frame, { data: { theme: 'dark' } })).ok, false);
      assert.equal((await invoke('doc:save', { ...payload, text: [] }, owner)).code, 'invalid-request');
      owner.webContents.emit('did-start-navigation', {}, '', false, true);
      assert.equal((await invoke('doc:save', payload, owner)).code, 'target-denied');
      t.mock.method(dialog, 'showSaveDialog', async () => {
        owner.destroy();
        return { filePath: file, canceled: false };
      });
      assert.equal((await invoke('doc:saveAs', payload, owner)).code, 'window-expired');
      assert.equal(await fsp.readFile(file, 'utf8'), 'before');
    } finally { if (!owner.isDestroyed()) owner.destroy(); foreign.destroy(); }
  });

  await t.test('large Save and Save As preserve complete text across slice boundaries and disk conflict', async t => {
    const pathA = path.join(dir,'大稿.md'), pathB = path.join(dir,'另存.md');
    const w = manager.createWindow(), sender = w.webContents;
    const part = 2*1024*1024;
    const text = '甲'.repeat(part-1)+'🚣'+'乙'.repeat(part-2)+'\r\n中e\u0301  ';
    const bytes = Buffer.from('\ufeff'+text,'utf16le');
    try {
      await fsp.writeFile(pathA,Buffer.from('\ufeff原件','utf16le'));
      const {version,format} = await invoke('doc:read',pathA,w);
      const save = s => sender.submit('doc:save',{path:pathA,text:s,format,expectedVersion:version});
      assert.equal((await save(text+'\ud800')).code,'invalid-text');
      assert.equal((await save(text)).ok,true);
      assert.deepEqual(await fsp.readFile(pathA),bytes);
      t.mock.method(dialog,'showSaveDialog',async()=>({canceled:false,filePath:pathB}));
      const copy = await sender.submit('doc:saveAs',{defaultName:'另存.md',sourcePath:pathA,format,text});
      assert.equal(copy.path,pathB);
      assert.deepEqual(await fsp.readFile(pathB),bytes);

      const frame = sender.mainFrame,send = frame.send;
      const open = await invoke('doc:read',pathA,w);
      frame.send = (channel,packet) => {
        if(packet.method==='saveSlice'&&packet.args[1]===part)fs.writeFileSync(pathA,'另一份原件');
        send(channel,packet);
      };
      const conflict = await sender.submit('doc:save',{path:pathA,text:text+'修订',format,expectedVersion:open.version});
      assert.equal(conflict.code,'external-modified');
      assert.equal(await fsp.readFile(pathA,'utf8'),'另一份原件');
    } finally { w.destroy(); }
  });

  await t.test('a failed snapshot transfer cannot touch the file or choose a Save As target', async t => {
    const file = path.join(dir,'保留此稿.md'), text = '甲乙'.repeat(3*1024*1024);
    await fsp.writeFile(file,'原稿');
    const dialogMock = t.mock.method(dialog,'showSaveDialog',async()=>({canceled:true}));
    for(const channel of ['doc:save','doc:saveAs'])for(const fault of ['missing','reload']) {
      const w = manager.createWindow(), sender = w.webContents, frame = sender.mainFrame;
      try {
        await invoke('doc:read',file,w);
        let reads=0;
        const send = frame.send;
        frame.send = (channel,packet) => {
          if(packet.method==='saveSlice'&&++reads===2) {
            if(fault==='reload')sender.emit('did-start-navigation',{},'',false,true);
            else packet.args[0]+=10;
          }
          send(channel,packet);
        };
        const failed = await sender.submit(channel,{path:file,sourcePath:file,text});
        assert.equal(reads,2);
        assert.equal(failed.code,'incomplete');
        assert.equal(await fsp.readFile(file,'utf8'),'原稿');
      } finally { w.destroy(); }
    }
    assert.equal(dialogMock.mock.callCount(),0);
  });

  await t.test('only one concurrent save can use the same mtime, even on the same tick', async t => {
    const file = path.join(dir, 'same-tick.md');
    await fsp.writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('原文\r\n', 'utf16le')]));
    const timestamp = new Date('2024-01-01T00:00:00Z');
    await fsp.utimes(file, timestamp, timestamp);
    const original = await invoke('doc:read', file);
    assert.equal(original.text, '原文\r\n');

    const open = fsp.open;
    let synced = false;
    let closed = false;
    t.mock.method(fsp, 'open', async (name, flags) => {
      const handle = await open(name, flags);
      if (flags !== 'wx') return handle;
      assert.equal(path.dirname(name), dir);
      const writeFile = handle.writeFile.bind(handle);
      const sync = handle.sync.bind(handle);
      const close = handle.close.bind(handle);
      handle.writeFile = async (...args) => {
        await writeFile(...args);
        await handle.utimes(timestamp, timestamp);
      };
      handle.sync = async () => { await sync(); synced = true; };
      handle.close = async () => { await close(); closed = true; };
      return handle;
    });
    const rename = publication.publish;
    t.mock.method(publication, 'publish', async (tmp, destination, backup) => {
      assert.ok(synced && closed);
      await rename(tmp, destination, backup);
    });

    const winnerText = '保存成功\r\n';
    const [winner, stale] = await Promise.all([
      save(file, winnerText, original.mtime),
      save(alias(file), 'stale edit', original.mtime)
    ]);
    const encoded = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(winnerText, 'utf16le')]);
    assert.deepEqual(winner, { ok: true, path: file, bytes: encoded.length, mtime: (await fsp.stat(file)).mtimeMs });
    assert.ok(winner.mtime - original.mtime > 0.5);
    assert.equal(stale.code, 'external-modified');
    assert.equal(stale.mtime, winner.mtime);
    assert.deepEqual(await fsp.readFile(file), encoded);
    assert.equal((await save(file, 'fresh', winner.mtime)).ok, true);
  });

  await t.test('HTML and PDF cannot overwrite manuscripts already open in this or a second window', async t => {
    const file = path.join(dir, '两岸 #.md'), peer = manager.createWindow();
    const original = '两岸猿声啼不住。\r\n';
    await fsp.writeFile(file,original);
    try {
      manager.setWindowFile(peer,{path:file,dirty:true});
      t.mock.method(dialog,'showSaveDialog',async () => ({filePath:alias(file),canceled:false}));
      for (const owner of [blank,peer]) {
        for (const channel of ['doc:export','doc:pdf']) {
          const result = await invoke(channel,{text:'html',html:'pdf'},owner);
          assert.match(result.error,/换一个导出文件名/);
        }
      }
      assert.equal(await fsp.readFile(file,'utf8'),original);
    } finally { peer.destroy(); }
  });

  await t.test('Save As guards the destination before, during and after copying managed images', async t => {
    const { registerDocumentIPC } = require('../electron/document-ipc');
    const { createDocumentStore } = require('../electron/document-store');
    const { createManagedImages } = require('../electron/managed-images');
    const images = createManagedImages(path.join(dir,'cache'));
    const src = path.join(dir,'渡口.md'), original = 'A\r\n';
    await fsp.writeFile(src,original);
    const bytes = await fsp.readFile(path.join(__dirname,'../assets/icon.png'));
    const img = await images.paste(src,bytes,'png');
    const body = 'B ![水尺]('+img.src+')';
    const handlers = new Map(), sender = blank.webContents;
    let target, phase, prepared, claimed;
    registerDocumentIPC({
      handle:(key,fn)=>handlers.set(key,fn),senderWin:()=>blank,addRecent(){},
      windowManager:{rendererEpoch:()=>1,findWindowByFile:()=>claimed},
      onSaved(){ if(phase==='clean') throw Object.assign(Error('stopped note index'),{code:'test-only'}); },
      store:createDocumentStore(),dialog:{showSaveDialog:async()=>({filePath:target,canceled:false})},
      images:{async prepare(from,to,text,...options) {
        assert.equal(from,src);
        assert.equal(to,target);
        const references=await images.prepare(from,to,text,...options);
        prepared++;
        if (phase==='appear') await fsp.writeFile(to,'C',{flag:'wx'});
        if (phase==='change') await fsp.writeFile(to,'D');
        if (phase==='claim') claimed=true;
        return references;
      }}
    });
    const call=(key,arg)=>handlers.get('doc:'+key)(arg,{sender});
    const a=await call('read',src);
    const opts={sourcePath:src,text:body,format:a.format,expectedVersion:a.version,expectedMtime:a.mtime};
    const retry=r=>call('save',{...opts,path:target,force:true,expectedVersion:r.observedVersion});
    for(const testCase of ['appear','existing','already-open','claim','clean']) {
      const out=path.join(dir,'另存 # '+testCase);
      await fsp.mkdir(out);
      target=path.join(out,'渡口.md');
      claimed=testCase==='already-open';
      prepared=0;
      phase=testCase;
      if(testCase==='existing')await fsp.writeFile(target,'T');
      const r=await call('saveAs',opts);
      const disk=()=>fsp.readFile(target,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return null});
      const early=testCase==='existing'||testCase==='already-open';
      assert.equal(prepared,early?0:1,testCase);
      assert.equal(fs.existsSync(path.join(out,img.src)),!early);
      assert.equal(await fsp.readFile(src,'utf8'),original);
      if(testCase==='clean'){
        assert.equal(await disk(),body);
        assert.deepEqual(await fsp.readFile(path.join(out,img.src)),bytes);
        assert.ok(r.version);
        const second=await call('save',{path:target,expectedVersion:r.version,text:'后续'});
        assert.ok(second.version);
        assert.equal(await disk(),'后续');
        continue;
      }
      assert.equal(await disk(),({appear:'C',existing:'T'})[testCase]??null,testCase);
      assert.equal(r.code,'external-modified');
      assert.equal(r.version,undefined);
      assert.equal(r.path,target);
      assert.equal(r.imageDirectory,early?undefined:path.join(out,'.assets'),testCase);
      assert.equal((await call('save',{path:target,text:'blind'})).code,'target-denied');
      assert.equal((await call('save',{path:target,text:'blind',force:true})).code,'invalid-request');
      if (claimed) continue;
      if(testCase==='appear'){
        // The copy is already complete and might be used by a second manuscript.
        const asset=path.join(out,img.src),stamp=new Date(1688888888000);
        await fsp.utimes(asset,stamp,stamp);
        const before=await fsp.stat(asset);
        phase='approved';
        assert.ok((await retry(r)).version);
        assert.equal(await disk(),body);
        assert.equal((await fsp.stat(asset)).mtimeMs,before.mtimeMs);
        assert.deepEqual(await fsp.readFile(asset),bytes);
        assert.deepEqual(await fsp.readdir(path.dirname(asset)),[path.basename(asset)]);
        assert.equal(await fsp.readFile(src,'utf8'),original);
      }
      // An explicit decision about T cannot replace C, even after delete + recreate.
      if(testCase==='existing'){
        await fsp.unlink(target);
        await fsp.writeFile(target,'C',{flag:'wx'});
        const stale=await retry(r);
        assert.equal(await disk(),'C');
        assert.equal(stale.code,'external-modified');
        assert.equal(prepared,0);
        phase='change';
        const changed=await retry(stale);
        assert.equal(await disk(),'D');
        assert.equal(changed.code,'external-modified');
        phase='approved';
        assert.ok((await retry(changed)).version);
        assert.equal(await disk(),body);
        assert.deepEqual(await fsp.readFile(path.join(out,img.src)),bytes);
      }
    }
    target=alias(src);
    await fsp.writeFile(src,'C');
    assert.equal((await call('saveAs',opts)).code,'external-modified');
    assert.equal(await fsp.readFile(src,'utf8'),'C');
  });

  await t.test('a Save As retry checks the current occupant before copying and again before publishing',async t=>{
    const {registerDocumentIPC} = require('../electron/document-ipc');
    const {createDocumentStore} = require('../electron/document-store');
    const src = path.join(dir,'独立作者.md');
    await fsp.writeFile(src,'A');
    const handlers = new Map(), writer = blank.webContents;
    const first = {id:101,epoch:1}, second = {id:102,epoch:1};
    let target, peer, acquired, preparations;
    registerDocumentIPC({
      handle:(key,fn)=>handlers.set(key,fn),senderWin:()=>blank,addRecent(){},
      store:createDocumentStore(),dialog:{showSaveDialog:async()=>({filePath:target})},
      windowManager:{rendererEpoch:w=>w.epoch||1,findWindowByFile:()=>peer},
      images:{async prepare(){ preparations++; if (acquired) peer=acquired; }}
    });
    const call=(key,arg)=>handlers.get('doc:'+key)(arg,{sender:writer});
    const a=await call('read',src);
    const opts={sourcePath:src,text:'B',format:a.format,expectedVersion:a.version};
    const retry=(r,notice=r.windowNotice)=>call('save',{...opts,path:target,force:true,
      expectedVersion:r.observedVersion,windowNotice:notice});
    for (const when of ['before','during']) {
      target=path.join(dir,'窗口后来打开-'+when+'.md');
      await fsp.writeFile(target,'C');
      const disk=()=>fsp.readFile(target,'utf8');
      peer=acquired=null;preparations=0;
      const initial=await call('saveAs',opts);
      assert.equal(initial.code,'external-modified');
      assert.ok(!initial.otherWindow);
      if (when==='before') peer=first; else acquired=first;
      const claimed=await retry(initial);
      assert.equal(await disk(),'C',when);
      assert.equal(claimed.otherWindow,true);
      assert.equal(claimed.code,'external-modified');
      assert.ok(claimed.windowNotice);
      assert.equal(preparations,when==='before'?0:1);
      acquired=null;
      peer=second;
      const swapped=await retry(claimed);
      assert.equal(swapped.otherWindow,true);
      assert.equal(await disk(),'C');
      second.epoch++;
      const reloaded=await retry(swapped);
      assert.equal(reloaded.otherWindow,true);
      assert.equal(await disk(),'C');
      const stale=await retry(reloaded,swapped.windowNotice);
      assert.equal(stale.otherWindow,true);
      assert.equal(await disk(),'C');
      const approved=await retry(stale);
      assert.ok(approved.version);
      assert.equal(await disk(),'B');
      assert.equal(await fsp.readFile(src,'utf8'),'A');
    }
  });

  await t.test('partial image copy reports its folder and retries without rewriting the first image',async t=>{
    const source=path.join(dir,'清单','岸.md'), target=path.join(dir,'副本 #%','岸.md');
    for (const file of [source,target]) await fsp.mkdir(path.dirname(file));
    await fsp.writeFile(source,'原稿');
    const w=manager.createWindow();
    w.finishLoad({dirty:false});
    t.after(()=>w.destroy());
    await invoke('doc:read',source,w);
    await invoke('win:setFile',{path:source,documentId:7},w);
    t.mock.method(dialog,'showSaveDialog',async()=>({filePath:target,canceled:false}));
    const bytes=await fsp.readFile(path.join(__dirname,'../assets/icon.png'));
    const paste=ext=>invoke('doc:saveImage',{docPath:source,dataBase64:bytes.toString('base64'),ext},w);
    const first=await paste('png'), second=await paste('ico');
    const text='![舟]('+first.src+')\r\n\r\n![岸][图]\r\n\r\n[图]: '+second.src;
    const save=()=>invoke('doc:saveAs',{text,sourcePath:source},w);
    await fsp.unlink(second.path);
    const failed=await save();
    const folder=path.join(path.dirname(target),'.assets'), copied=path.join(path.dirname(target),first.src);
    assert.equal(failed.code,'missing');
    assert.equal(failed.path,target);
    assert.equal(failed.imageDirectory,folder);
    assert.equal(fs.existsSync(target),false);
    assert.equal(await fsp.readFile(source,'utf8'),'原稿');
    assert.deepEqual(await fsp.readFile(copied),bytes);
    assert.ok(!JSON.stringify(await invoke('doc:diagnostics',null,w)).includes('岸'));
    await fsp.utimes(copied,123456789,123456789);
    const stamp=(await fsp.stat(copied)).mtimeMs;
    await paste('ico');
    assert.equal((await save()).path,target);
    assert.equal((await fsp.stat(copied)).mtimeMs,stamp);
    assert.equal((await fsp.readdir(folder)).length,2);
    assert.equal(await fsp.readFile(target,'utf8'),text);
  });

  await t.test('recovery uses the true origin of a pending image and ignores text examples and untrusted origins',async t=>{
    const source=path.join(dir,'粘贴','桥.md'), target=path.join(dir,'隔岸 #%','桥.md');
    for (const file of [source,target]) await fsp.mkdir(path.dirname(file));
    await fsp.writeFile(source,'原稿');
    await fsp.writeFile(settingsFile,JSON.stringify({recovery:true}));
    const w=manager.createWindow();
    w.finishLoad({dirty:false});
    t.after(async()=>{ if (!w.isDestroyed()) w.destroy(); await fsp.unlink(settingsFile); });
    await invoke('doc:read',source,w);
    await invoke('win:setFile',{path:source,documentId:9},w);
    const ready=Promise.withResolvers(), picked=Promise.withResolvers();
    t.mock.method(dialog,'showSaveDialog',()=>{ready.resolve();return picked.promise;});
    const saveA=invoke('doc:saveAs',{text:'原稿春',sourcePath:source},w);
    await ready.promise;
    const bytes=await fsp.readFile(path.join(__dirname,'../assets/icon.png'));
    const paste=ext=>invoke('doc:saveImage',{docPath:source,dataBase64:bytes.toString('base64'),ext},w);
    const image=await paste('png'), example=await paste('ico');
    picked.resolve({filePath:target,canceled:false});
    const receipt=await saveA;
    await invoke('win:setFile',{path:target,documentId:9},w);
    const text='原稿春中 ![岸][]\n\n[岸]: '+image.src+'\n\n    ![]('+example.src+')';
    const data={source:target,name:'桥.md',text,version:receipt.version,imageOrigins:[[path.basename(image.src),target]]};
    const draft=await invoke('draft:request',{op:'write',data},w);
    assert.ok(draft.id,draft.error);
    const raw=JSON.parse(await fsp.readFile(draft.path,'utf8'));
    assert.deepEqual(raw.imageOrigins,[[path.basename(image.src),source]]);
    w.destroy();
    const restored=await invoke('draft:request',{op:'read',data:{id:draft.id}},blank);
    assert.equal(restored.text,text);
    assert.ok(!restored.imageWarning && !restored.imageOrigins);
    const root=require('node:url').fileURLToPath(restored.assetBase);
    assert.deepEqual(await fsp.readFile(path.join(root,image.src)),bytes);
    assert.equal(fs.existsSync(path.join(root,example.src)),false);
    assert.equal(fs.existsSync(path.join(path.dirname(target),image.src)),false);
    assert.equal(await fsp.readFile(target,'utf8'),'原稿春');
    await invoke('draft:request',{op:'remove',data:{id:draft.id}},blank);
  });

  await t.test('switching manuscripts in the same renderer expires a pending write even at the same path',async t=>{
    const {registerDocumentIPC}=require('../electron/document-ipc');
    const {createDocumentStore}=require('../electron/document-store');
    const handlers=new Map(),sender=blank.webContents;
    const target=path.join(dir,'重开同一路径.md'),fresh=path.join(dir,'早已切走的草稿.md');
    await fsp.writeFile(target,'A');
    let phase;
    const call=(key,arg)=>handlers.get(key)(arg,{sender});
    registerDocumentIPC({
      handle:(key,fn)=>handlers.set(key,fn),senderWin:()=>blank,addRecent(){},
      store:createDocumentStore(),
      windowManager:{rendererEpoch:()=>1,setWindowFile:()=>true,findWindowByFile:()=>null,
        async receiveSnapshot(){
          await call('doc:read',{path:target,opening:true});
          await call('win:setFile',{documentId:4,path:target});
          return 'B';
        }},
      dialog:{async showSaveDialog(){
        if (phase==='picker') await call('win:setFile',{documentId:2,path:null});
        return {filePath:fresh,canceled:false};
      }},
      images:{async prepare(){if (phase==='images') await call('win:setFile',{documentId:3,path:target});}}
    });
    await call('win:setFile',{documentId:1,path:null});
    phase='picker';
    const first=await call('doc:saveAs',{text:'未命名的原稿'});
    assert.equal(first.code,'window-expired');
    assert.equal(fs.existsSync(fresh),false);
    const opened=await call('doc:read',{path:target,opening:true});
    phase='images';
    const second=await call('doc:saveAs',{text:'新的未命名稿'});
    assert.equal(second.code,'window-expired');
    assert.equal(fs.existsSync(fresh),false);
    const third=await call('doc:save',{path:target,sourcePath:target,
      text:{id:1,length:1},expectedVersion:opened.version});
    assert.equal(third.code,'window-expired');
    assert.equal(await fsp.readFile(target,'utf8'),'A');
    const allowed=await call('doc:save',{path:target,sourcePath:target,text:'D',expectedVersion:opened.version});
    assert.ok(allowed.version);
    assert.equal(await fsp.readFile(target,'utf8'),'D');
  });

  await t.test('undo after Save As reuses this manuscript’s original managed images only when referenced',async t=>{
    const {registerDocumentIPC}=require('../electron/document-ipc');
    const {createDocumentStore}=require('../electron/document-store');
    const {createManagedImages}=require('../electron/managed-images');
    const images=createManagedImages(path.join(dir,'撤销缓存'));
    const source=path.join(dir,'河岸原稿','桥.md'),target=path.join(dir,'重读副本','桥.md');
    await fsp.mkdir(path.dirname(source));
    await fsp.mkdir(path.dirname(target));
    const bytes=await fsp.readFile(path.join(__dirname,'../assets/icon.png'));
    const img=await images.paste(source,bytes,'png');
    const absent='.assets/timaeus-'+'d'.repeat(64)+'.png';
    const prose='斜阳落下。\r\n\r\n', example='`![]('+absent+')`';
    const body=prose+'![渡口][河]\r\n\r\n[河]: <./'+img.src+'>\r\n\r\n'+example;
    await fsp.writeFile(source,body);
    const handlers=new Map(),sender=blank.webContents;
    registerDocumentIPC({
      handle:(key,fn)=>handlers.set(key,fn),senderWin:()=>blank,addRecent(){},
      store:createDocumentStore(),images,dialog:{showSaveDialog:async()=>({filePath:target})},
      windowManager:{rendererEpoch:()=>1,setWindowFile:()=>true,findWindowByFile:()=>null}
    });
    const call=(key,arg)=>handlers.get(key)(arg,{sender});
    const opened=await call('doc:read',{path:source,opening:true});
    await call('win:setFile',{documentId:7,path:source});
    const snapshot=prose+example;
    const result=await call('doc:saveAs',{sourcePath:source,expectedVersion:opened.version,
      format:opened.format,text:snapshot});
    assert.ok(result.version);
    assert.equal(await fsp.readFile(target,'utf8'),snapshot);
    const folder=path.join(path.dirname(target),'.assets');
    assert.equal(fs.existsSync(folder),false);
    const pending=new Map(result.pendingImages);
    assert.equal(pending.get(img.src),require('node:url').pathToFileURL(path.dirname(source)+path.sep).href);
    await call('win:setFile',{documentId:7,path:target});
    const undo={path:target,sourcePath:target,expectedVersion:result.version,format:result.format,text:body};
    await fsp.rename(img.path,img.path+'.hold');
    assert.equal((await call('doc:save',undo)).code,'missing');
    assert.equal(await fsp.readFile(target,'utf8'),snapshot);
    await fsp.rename(img.path+'.hold',img.path);
    const saved=await call('doc:save',undo);
    assert.ok(saved.version);
    assert.ok(!new Map(saved.pendingImages).has(img.src));
    assert.deepEqual(await fsp.readFile(path.join(path.dirname(target),img.src)),bytes);
    assert.equal(await fsp.readFile(target,'utf8'),body);
    assert.equal(await fsp.readFile(source,'utf8'),body);
    assert.deepEqual(await fsp.readdir(folder),[path.basename(img.src)]);
    // A different manuscript does not inherit a past document’s fallback.
    const next=path.join(dir,'无关稿.md');
    await fsp.writeFile(next,'无关稿');
    const replacement=await call('doc:read',{path:next,opening:true});
    await call('win:setFile',{documentId:8,path:next});
    const separate=await call('doc:save',{path:next,sourcePath:next,text:'无关稿二',expectedVersion:replacement.version});
    assert.ok(separate.version);
    assert.equal(separate.pendingImages,undefined);
  });

  await t.test('two Save As pickers choose one empty path, only the first publishes',async t=>{
    const file=path.join(dir,'shared.md'), peer=manager.createWindow();
    t.mock.method(dialog,'showSaveDialog',async parent=>({canceled:false,filePath:parent===peer?alias(file):file}));
    try {
      const results=await Promise.all([blank,peer].map((win,i)=>invoke('doc:saveAs',{text:String(i)},win)));
      const index=results.findIndex(r=>r.version);
      assert.ok(index>=0);
      assert.equal(results[1-index].code,'external-modified');
      assert.deepEqual(results[1-index].observedVersion,results[index].version);
      assert.equal(await fsp.readFile(file,'utf8'),String(index));
    } finally {peer.destroy()}
  });

  await t.test('Save As and export serialize with saves to the same destination', { timeout: 3000 }, async t => {
    const file = path.join(dir, 'destination.md');
    await fsp.writeFile(file, 'original');
    t.mock.method(dialog, 'showSaveDialog', async () => ({ filePath: file, canceled: false }));
    const rename = publication.publish;
    for (const [channel, contents] of [['doc:saveAs', 'save as contents'], ['doc:export', '<p>export</p>']]) {
      // The queued ordinary writer has opened the target independently.
      // The picker alone does not grant permission for an unrelated save.
      const previous = (await invoke('doc:read', file)).mtime;
      const atRename = deferred();
      const release = deferred();
      const renameMock = t.mock.method(publication, 'publish', async (tmp, destination, backup) => {
        atRename.resolve();
        await release.promise;
        await rename(tmp, destination, backup);
      });
      const writing = channel === 'doc:saveAs'
        ? invoke(channel,{text:contents}).then(conflict=>{
            assert.equal(conflict.code,'external-modified');
            return invoke('doc:save',{path:file,text:contents,force:true,expectedVersion:conflict.observedVersion});
          })
        : invoke(channel,{text:contents});
      await Promise.race([atRename.promise, writing.then(result => assert.fail(JSON.stringify(result)))]);
      const staleSave = save(alias(file), 'stale', previous);
      await tick();
      release.resolve();
      assert.equal((await writing).path, file);
      assert.equal((await staleSave).code, 'external-modified');
      assert.equal(await fsp.readFile(file, 'utf8'), contents);
      renameMock.mock.restore();
    }
  });

  await t.test('blocked rename preserves the original and a later save can retry', async t => {
    const file = path.join(dir, 'locked.md');
    await fsp.writeFile(file, 'original');
    const expected = (await invoke('doc:read', file)).mtime;
    const rename = publication.publish;
    let locked = true;
    const renameMock = t.mock.method(publication, 'publish', async (...args) => {
      if (locked) throw Object.assign(new Error('rename blocked'), { code: 'EBUSY' });
      return rename(...args);
    });
    const fail = await save(file, 'must not replace original', expected);
    assert.deepEqual(fail, { code: 'busy', error: 'rename blocked' });
    const entries = await invoke('doc:diagnostics');
    assert.equal(entries.at(-1).code, 'busy');
    assert.equal(entries.at(-1).stage, 'publish');
    assert.equal(entries.at(-1).retries, process.platform === 'win32' ? 4 : 0);
    assert.ok(!JSON.stringify(entries).includes('locked.md'));
    assert.ok(!JSON.stringify(entries).includes('must not replace original'));
    assert.equal(renameMock.mock.callCount(), process.platform === 'win32' ? 5 : 1);
    assert.equal(await fsp.readFile(file, 'utf8'), 'original');
    assert.equal((await fsp.stat(file)).mtimeMs, expected);
    assert.ok(!(await fsp.readdir(dir)).some(name => name.startsWith('.timaeus-tmp-')));

    locked = false;
    assert.equal((await save(file, 'retry', expected)).ok, true);
    assert.equal(await fsp.readFile(file, 'utf8'), 'retry');
    assert.ok(!(await fsp.readdir(dir)).some(name => name.startsWith('.timaeus-tmp-')));
  });

  await t.test('Windows saves recover from transient rename errors', { skip: process.platform !== 'win32' }, async t => {
    const file = path.join(dir, 'transient.md');
    await fsp.writeFile(file, 'original');
    const rename = publication.publish;
    await invoke('doc:read', file);
    const errors = ['EPERM', 'EACCES', 'EBUSY'];
    const renameMock = t.mock.method(publication, 'publish', async (...args) => {
      if (errors.length) throw Object.assign(new Error('temporarily blocked'), { code: errors.shift() });
      return rename(...args);
    });
    assert.equal((await save(file, 'replacement')).ok, true);
    assert.equal(renameMock.mock.callCount(), 4);
    assert.equal(await fsp.readFile(file, 'utf8'), 'replacement');
  });

  await t.test('routed opens release paths on cancel and error and deduplicate success', async t => {
    assert.ok(blank.sent.every(([channel,data]) => channel === 'recent:updated' && data === undefined));
    blank.sent.length = 0;
    const file = path.join(dir, "quo'te\u2028.md");
    let launches = 0;
    const first = deferred();
    const renderer = {
      dirty: false,
      async openPath(p, opts) {
        assert.equal(p, file);
        assert.equal(opts.skipFocusOther, true);
        launches++;
        if (launches === 1) return first.promise;
        if (launches === 2) throw new Error('open failed');
        this.filePath = p;
        this.fileName = path.basename(p);
        return true;
      },
      toast(message) { assert.match(message, /open failed/); }
    };
    assert.deepEqual(await invoke('win:openPaths', { paths: [file] }, blank), { opened: 1 });
    assert.equal(manager.findWindowByFile(file), blank);
    blank.finishLoad(renderer);
    assert.equal(manager.openFileInWindow(file).focusedExisting, true);
    first.resolve(false);
    await tick();
    assert.equal(manager.findWindowByFile(file), null);
    assert.equal(manager.isWindowBlank(blank), true);
    assert.equal(manager.openFileInWindow(file).window, blank);
    await tick();
    assert.equal(manager.findWindowByFile(file), null);
    assert.equal(manager.openFileInWindow(file).window, blank);
    await tick();
    assert.equal(manager.openFileInWindow(file).focusedExisting, true);
    assert.equal(launches, 3);
    assert.deepEqual(blank.sent, []);

    const other = manager.createWindow();
    t.mock.method(dialog, 'showOpenDialog', async () => ({ filePaths: [file] }));
    assert.deepEqual(await invoke('doc:open', undefined, other), { openedInWindows: 1, paths: [file] });
    assert.equal(manager.isWindowBlank(other), true);
    assert.equal(manager.getFocusedWindow(), blank);
    other.destroy();
  });

  await t.test('load failure and crash release routes without clearing a newer request', async () => {
    const file = path.join(dir, 'load-fail.md');
    const failed = manager.openFileInWindow(file).window;
    failed.loading.reject(new Error('load failed'));
    await tick();
    assert.equal(manager.findWindowByFile(file), null);

    const retry = manager.openFileInWindow(file).window;
    assert.notEqual(retry, failed);
    const old = deferred();
    retry.finishLoad({ openPath: () => old.promise });
    retry.crashed = true;
    retry.webContents.emit('render-process-gone');
    assert.equal(manager.findWindowByFile(file), null);

    retry.crashed = false;
    retry.loadFile();
    const current = deferred();
    retry.finishLoad({ openPath: () => current.promise });
    assert.equal(manager.openFileInWindow(file, { preferredWindow: retry }).window, retry);
    old.resolve(false);
    await tick();
    assert.equal(manager.findWindowByFile(file), retry);
    current.resolve(false);
    await tick();
    assert.equal(manager.findWindowByFile(file), null);
    failed.destroy();
    retry.destroy();
  });

  await t.test('missing, loading and crashed renderers cannot clear dirty window state', async t => {
    const native = t.mock.method(dialog, 'showMessageBox', async () => ({ response: 2 }));
    for (const state of ['missing', 'loading', 'crashed']) {
      const w = manager.createWindow();
      await invoke('win:setFile', { name: state + '.md', dirty: true }, w);
      if (state !== 'loading') w.finishLoad(state === 'missing' ? null : { dirty: true });
      if (state === 'crashed') {
        w.crashed = true;
        w.webContents.emit('render-process-gone');
      }
      w.close();
      await tick();
      assert.equal(w.isDestroyed(), false);
      const [, options] = native.mock.calls.at(-1).arguments;
      assert.match(options.message, new RegExp(state + '\\.md.*未保存'));
      w.destroy();
    }
    assert.equal(native.mock.callCount(), 3);
    const w = manager.createWindow();
    const confirm = t.mock.fn(async () => 'cancel');
    w.finishLoad(closeRenderer({ editor: { changed: true }, confirmWindowClose: confirm,
      commitActiveEdit() { this.editor.changed = false; this.dirty = true; return true; } }));
    w.close();
    await tick();
    assert.equal(w.isDestroyed(), false);
    assert.equal(confirm.mock.callCount(), 1);
    w.page.__app.dirty = false;
    w.close();
    await tick();
    assert.equal(w.isDestroyed(), true);
    assert.equal(native.mock.callCount(), 3);
  });

  await t.test('recovery detects external changes without touching the source file', async () => {
    const file = path.join(dir, 'recover.md');
    await fsp.writeFile(file, 'original');
    await fsp.writeFile(settingsFile, JSON.stringify({ recovery: true }));
    const w = manager.createWindow();
    w.finishLoad({ dirty: false });
    const { version } = await invoke('doc:read', file, w);
    const data = { name: 'recover.md', text: 'unsaved', source: file, version, revision: 2 };
    const { id } = await invoke('draft:request', { op: 'write', data }, w);
    w.destroy();
    const read = () => invoke('draft:request', { op: 'read', data: { id } }, blank);
    assert.equal((await read()).sourceChanged, false);
    await fsp.writeFile(file, 'external');
    const copy = await read();
    assert.equal(copy.sourceChanged, true);
    assert.equal(copy.text, data.text);
    assert.equal(await fsp.readFile(file, 'utf8'), 'external');
  });

  await t.test('mixed DPI restores and cascades the same logical size without accumulating rounding', { skip: process.platform !== 'win32' }, async t => {
    for (const w of manager.getWindows()) w.destroy();
    const display = { workArea: { x: 1536, y: 0, width: 1299, height: 917 }, scaleFactor: 1.75 };
    const primary = { workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2 };
    screen.getAllDisplays = () => [primary, display];
    screen.getPrimaryDisplay = () => primary;
    t.mock.method(screen, 'getDisplayMatching', () => display);
    // Observed with Electron 33 on a 200% primary and a 175% secondary.
    t.mock.method(MockWindow.prototype, 'getBounds', function () {
      const { x, y, width, height } = this.bounds;
      if (!this.corrected && x >= display.workArea.x) {
        const scale = display.scaleFactor / primary.scaleFactor;
        return { x: x - 1, y: y - 1, width: Math.round(width * scale) + 2, height: Math.round(height * scale) + 4 };
      }
      return { ...this.bounds };
    });
    const corrections = t.mock.method(MockWindow.prototype, 'setBounds', function ({ x, y, width, height }) {
      assert.ok(!this.corrected);
      this.corrected = true;
      this.bounds = { x: x - 1, y: y - 1, width: width + 1, height: height + 2 };
    });
    const initial = { x: 1565, y: 38, width: 1240, height: 840 };
    await fsp.writeFile(stateFile, JSON.stringify(initial));
    async function close(w) {
      w.finishLoad(closeRenderer());
      w.close();
      await tick();
      assert.ok(w.isDestroyed());
      const { x, y, width, height } = JSON.parse(await fsp.readFile(stateFile, 'utf8'));
      return { x, y, width, height };
    }
    for (let i = 0; i < 4; ++i) {
      const w = manager.createWindow();
      assert.equal(w.getBounds().width, 1241);
      w.emit('resize');
      const child = manager.createWindow({ parentWindow: w });
      assert.equal(child.getBounds().width, 1241);
      assert.equal(child.getBounds().height, 842);
      child.destroy();
      assert.deepEqual(await close(w), initial);
    }
    assert.equal(corrections.mock.callCount(), 8);
    const w = manager.createWindow();
    const moved = { x: 1648, y: 90, width: 1018, height: 679 };
    w.bounds = moved;
    w.emit('move');
    w.isMinimized = () => true;
    w.bounds = { x: -32000, y: -32000, width: 168, height: 28 };
    assert.deepEqual(await close(w), moved);
    const next = manager.createWindow();
    next.bounds.width++;
    assert.deepEqual(await close(next), { ...moved, width: 1020 });
    primary.scaleFactor = 1.5;
    const larger = manager.createWindow();
    assert.equal(larger.getBounds().width, 1021);
    larger.isMaximized = () => true;
    larger.bounds = display.workArea;
    larger.emit('resize');
    assert.deepEqual(await close(larger), { ...moved, width: 1020 });
    assert.equal(JSON.parse(await fsp.readFile(stateFile, 'utf8')).maximized, true);
    screen.getAllDisplays = () => [primary];
    const disconnected = manager.createWindow();
    assert.equal(disconnected.getBounds().x, 0);
    assert.equal(disconnected.corrected, undefined);
    disconnected.destroy();
  });
});
