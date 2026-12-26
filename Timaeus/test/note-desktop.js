/* Non-interactive Electron acceptance tests. Real isolated renderer and IPC,
 * off focus, wholly inside the left monitor. No desktop input or clipboard. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {setTimeout:wait} = require('node:timers/promises');
const sample = require('./note-sample');
if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'timaeus-note-profile-'));
  const env = {...process.env,TIMAEUS_NOTE_PROFILE:profile};
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const child = require('node:child_process').spawnSync(require('electron'),
      [__filename,'--user-data-dir='+profile,'--disable-gpu'],{env,windowsHide:true,stdio:'inherit',timeout:120000});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
  return;
}

const {app,screen,BrowserWindow,Menu,dialog,ipcMain} = require('electron');
const profile = process.env.TIMAEUS_NOTE_PROFILE;
const out = path.join(__dirname,'..','release','notes-1226','desktop');
const base = process.env.TIMAEUS_NOTE_APP || path.resolve(__dirname,'..');
const failures = [];
function fail(e) { console.error(e?.stack||e); app.exit(1); }
process.on('uncaughtException',fail);
process.on('unhandledRejection',fail);
assert.ok(profile && path.isAbsolute(profile));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.setAppUserModelId('Timaeus.NoteAcceptance');
app.commandLine.appendSwitch('disable-background-timer-throttling');
const root = path.join(profile,'札记库');
const file = rel => path.join(root,rel);
const docs = sample(2600);
const [card,concept,excerpt,article,other] = Object.keys(docs);
let chosen = root, display;
const meta = new Map();
const desktop = require(path.join(base,'electron/desktop-ipc')).createDesktopIPC(ipcMain,()=>1);
const manager = {
  isDocumentWindow:w=>meta.has(w),rendererEpoch:()=>1,closingNormally:()=>false,
  receiveSnapshot:desktop.receiveSnapshot,readMenu:()=>[],chooseMenu:()=>false,
  getWindows:()=>[...meta.keys()].filter(w=>!w.isDestroyed()),
  setWindowFile(w,info) { meta.set(w,{filePath:info.path,dirty:info.dirty}); return true; },
  noteDocument:w=>meta.get(w),
  findWindowByFile(name,other) {
    return this.getWindows().find(w=>w!==other && meta.get(w)?.filePath===name);
  },
  focusWindowByFile(name,other) { return !!this.findWindowByFile(name,other); }
};
const encode = JSON.stringify;
function verifyWindow(win) {
  const bounds = win.getBounds(), box = display.bounds;
  assert.ok(!win.isVisible() && !win.isFocused(),'test window must stay hidden');
  assert.ok(bounds.x>=box.x && bounds.x+bounds.width<=box.x+box.width &&
    bounds.y>=box.y && bounds.y+bounds.height<=box.y+box.height,JSON.stringify({bounds,box}));
}
async function create(baseDir=base) {
  const area = display.workArea;
  const win = new BrowserWindow({x:area.x+32,y:area.y+28,width:Math.min(1140,area.width-64),height:Math.min(795,area.height-60),
    show:false,focusable:false,skipTaskbar:true,paintWhenInitiallyHidden:true,title:'Timaeus · 笔记测试',
    frame:false,webPreferences:{preload:path.join(baseDir,'electron/preload.js'),contextIsolation:true,
      nodeIntegration:false,sandbox:false,spellcheck:false,backgroundThrottling:false}});
  verifyWindow(win);
  win.on('show',()=>fail(new Error('unexpected show')));
  win.on('focus',()=>fail(new Error('unexpected focus')));
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('console-message',(_e,d)=>{
    if (d.level==='error' && !d.message.includes('DevTools')) {
      failures.push(d.message); console.error(d.message,d.sourceId,d.lineNumber);
    }
  });
  meta.set(win,{});
  await win.loadFile(path.join(baseDir,'index.html'));
  const run = s=>win.webContents.executeJavaScript('(async()=>{const a=window.__app,$=id=>document.getElementById(id);'+s+'})()',true);
  async function until(expression,label=expression) {
    const limit = Date.now()+8000;
    do {
      if (await run('return !!('+expression+')')) return;
      await wait(30);
    } while (Date.now()<limit);
    const detail = await run('return [a?.notes?.state, a?.filePath,$("toast")?.innerText,$("pane-relations")?.innerText.slice(0,300)]');
    throw new Error(label+' '+JSON.stringify(detail));
  }
  async function shot(name) {
    await win.webContents.capturePage();
    await run('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await wait(160);
    verifyWindow(win);
    await win.webContents.capturePage();
    await wait(70);
    const image = await win.webContents.capturePage();
    assert.ok(!image.isEmpty());
    fs.writeFileSync(path.join(out,name+'.png'),image.toPNG());
  }
  await until('a?.editor');
  return {run,win,until,shot};
}

async function test() {
  display = screen.getAllDisplays().find(d=>d.id!==screen.getPrimaryDisplay().id &&
    d.bounds.x+d.bounds.width<=screen.getPrimaryDisplay().bounds.x && d.bounds.width>720);
  assert.ok(display,'no left external screen — no test windows were created');
  console.log('Left display',JSON.stringify(display.bounds));
  fs.mkdirSync(out,{recursive:true});
  Menu.setApplicationMenu(null);
  dialog.showOpenDialog = async()=>({filePaths:[chosen],canceled:!chosen});
  dialog.showSaveDialog = async()=>({canceled:true});
  dialog.showMessageBox = async()=>({response:0});
  for (const [rel,body] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(file(rel)),{recursive:true});
    fs.writeFileSync(file(rel),body,{flag:'wx'});
  }
  require(path.join(base,'electron/handlers')).registerHandlers({windowManager:manager,trackRecent:false});
  const first = await create();
  const {run,shot,until} = first;
  assert.ok(await run('return await a.openPath('+encode(file(concept))+')'));
  assert.ok(await run('return !a.notes && $("tab-btn-relations").hidden'));
  await run('a.toggleSettings();$("settings-tab-association").click()');
  await shot('settings-off');
  await run('$("set-note-links").click()');
  await until('a.notes?.state.phase==="single"');
  await run('$("note-choose").click()');
  await until('a.notes?.state.phase==="ready" && a.notes.state.total===5');
  assert.ok(await run('return $("set-note-links").checked'));
  await shot('settings-on');
  await run('a.closeSettings(); $("tab-btn-relations").click()');
  await until('$("note-relations").innerText.includes("2 篇 · 3 处")');
  assert.equal(await run('return document.querySelectorAll("#note-relations .note-use").length'),4);
  assert.equal(await run('return a.dirty'),false);
  await shot('sidebar');
  console.log('PASS preferences and existing links');
  const second = await create();
  await second.until('a.notes?.state.phase==="ready"');
  assert.ok(await second.run('return await a.openPath('+encode(file(article))+')'));
  const follow = 'document.querySelector("#write a.mf-link").dispatchEvent(new MouseEvent("click",{ctrlKey:true,detail:1,bubbles:true,cancelable:true}))';
  const back = 'document.dispatchEvent(new KeyboardEvent("keydown",{altKey:true,key:"ArrowLeft",bubbles:true,cancelable:true}))';
  const forward = back.replace('Left','Right');
  const deep = 'a.virt.getScrollTop()>100000 && a._trail.at(-1)?.association';
  await second.run('document.querySelector("#write a.mf-link").dispatchEvent(new MouseEvent("mousemove",{ctrlKey:true,bubbles:true}))');
  await second.until('document.querySelector(".note-preview")?.innerText.includes("第二处")');
  assert.equal(await second.run('return a._trail.length'),0);
  await second.shot('hover');
  await second.run(follow);
  await until(deep);
  assert.equal(await run('return document.querySelector(".note-landed .mf-h")?.textContent'),'核心论点');
  await shot('jump');
  assert.equal(await second.run('return a.filePath'),file(article));
  await run(back);
  await wait(150);
  await second.run(forward);
  await until(deep);
  await run('await a.setMode("source");a.sourcePane.goto(0)');
  await second.run(follow);
  await until('a.sourcePane.cm.getCursor().line>5000');
  const line = docs[concept].slice(0,docs[concept].lastIndexOf('### 核心论点')).split('\n').length-1;
  assert.equal(await run('return a.sourcePane.cm.getCursor().line'),line);
  await run('await a.setMode("live");document.querySelector(".note-pin").click()');
  await until('a.notes.pin');
  const jumpToCard = 'document.querySelectorAll("#note-relations .note-use")[1].click()';
  await run(jumpToCard);
  await until('a.filePath==='+encode(file(card))+' && !!document.querySelector(".note-landed")');
  assert.equal(await run('return document.querySelector(".note-landed").textContent'),'赠予的条件');
  await until('$("note-relations").textContent.includes("取消固定")');
  await run(back);
  await until('a.filePath==='+encode(file(concept))+' && a.virt.getScrollTop()>100000');
  await run(forward);
  await until('a.filePath==='+encode(file(card)));
  assert.equal(await run('return a.dirty'),false);
  console.log('PASS modifier preview, cross-window duplicate headings in live/source, pinned backlinks, history');
  const expected = docs[article].replace('交换。','[交换](../../10_概念/赠予.md#核心论点-1)。');
  const pickLocal = 'document.querySelector("#modal-actions [data-choice=note]").click()';
  const filter = '$("modal-input").value="赠予"; $("modal-input").dispatchEvent(new Event("input",{bubbles:true}))';
  const chooseHeading = async w=>{
    await w.until('!!document.querySelector("#modal-actions [data-choice=note]")');
    await w.run(pickLocal);
    await w.until('!!$("note-options")');
    await w.run(filter);
    await w.until('$("note-options").querySelectorAll(".note-drill").length===2');
    await w.run('$("note-options").querySelector(".note-drill").click()');
    await w.until('$("note-options").innerText.includes("核心论点-1")');
    await w.shot('heading-picker');
    await w.run('[...$("note-options").querySelectorAll(".note-option")].find(n=>n.innerText.includes("核心论点-1")).click()');
    await wait(100);
  };
  await second.run('a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"交换");a.fmt("link")');
  await chooseHeading(second);
  assert.equal(await second.run('return a.notes.draft()'),expected);
  await second.run('document.execCommand("insertText",false,"中")');
  assert.equal(await second.run('return a.notes.draft()'),expected.replace('-1)。','-1)中。'));
  await second.run('await a.undo();await a.undo()');
  assert.equal(await second.run('return a.notes.draft()'),docs[article]);
  await second.run('await a.redo()');
  assert.equal(await second.run('return a.notes.draft()'),expected);
  await second.run('await a.undo();await a.setMode("source");const cm=a.sourcePane.cm,x=cm.getLine(0).indexOf("交换");cm.setSelection({line:0,ch:x+2},{line:0,ch:x});a.fmt("link")');
  await chooseHeading(second);
  assert.equal(await second.run('return a.notes.draft()'),expected);
  await second.run('await a.undo()');
  assert.equal(await second.run('return a.notes.draft()'),docs[article]);
  console.log('PASS Ctrl+K live and source, reverse selection, undo/redo and next character');
  const key = (name,ime=false)=>'window.dispatchEvent(new KeyboardEvent("keydown",{key:'+encode(name)+',isComposing:'+ime+',bubbles:true,cancelable:true}))';
  const list = 'document.querySelector(".note-suggest .note-option")';
  await second.run('const cm=a.sourcePane.cm;cm.setCursor(0,0);cm.replaceSelection("[[","end","+input")');
  await second.until(list,'source [[ completion');
  await second.run(key('Enter',true));
  assert.equal(await second.run('return a.notes.draft()'),'[['+docs[article]);
  await second.run(key('Escape'));
  assert.equal(await second.run('return a.notes.draft()'),'[['+docs[article]);
  await second.run('await a.undo();await a.setMode("live");a.editor.enter(0,{atStart:true});document.execCommand("insertText",false,"[");document.execCommand("insertText",false,"[")');
  await second.until(list,'live [[ completion');
  await second.run('document.execCommand("insertText",false,"10_概念/赠予")');
  await wait(150);
  const beforeCompletion = await second.run('return a.notes.draft()');
  await second.until(list+'?.innerText.includes("10_概念/赠予.md")');
  await second.shot('inline');
  await second.run(key('Enter'));
  await wait(80);
  const generated = '[赠予](../../10_概念/赠予.md)'+docs[article];
  assert.equal(await second.run('return a.notes.draft()'),generated);
  await second.run('await a.undo()');
  assert.equal(await second.run('return a.notes.draft()'),beforeCompletion);
  console.log('PASS inline and source [[, composition key isolation, Escape, CommonMark insertion and single undo');
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('!a.notes && $("tab-btn-relations").hidden');
  await second.until('!a.notes && $("tab-btn-relations").hidden');
  await run('a.closeSettings()');
  for (const [rel,text] of Object.entries(docs)) assert.equal(fs.readFileSync(file(rel),'utf8'),text);
  console.log('PASS cross-window switch without changing any file');
  for (const w of manager.getWindows()) verifyWindow(w);
  assert.deepEqual(failures,[]);
  console.log('PASS all windows remained hidden on left external screen',out);
  app.exit(0);
}
app.whenReady().then(test).catch(fail);
