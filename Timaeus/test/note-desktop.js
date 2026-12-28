/* Non-interactive Electron acceptance tests. Real isolated renderer and IPC,
 * unfocusable, hidden on the left display by default. TIMAEUS_NOTE_PRIMARY_HIDDEN=1
 * also permits a single monitor. No desktop input or clipboard. */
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
const out = process.env.TIMAEUS_NOTE_OUT || path.join(__dirname,'..','release','notes-margin-1226','desktop');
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
const compareReader = process.env.TIMAEUS_NOTE_COMPARE==='1';
const docs = sample(compareReader ? 0 : 2600);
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
  focusWindowByFile(name,other) { return !!this.findWindowByFile(name,other); },
  async openFileInWindow(name) {
    const reader = this.lastWindow = await create();
    await reader.until('a.notes?.state.enabled');
    setTimeout(()=>reader.run('return a.openPath('+encode(name)+',{skipFocusOther:true})'),50);
    return {window:reader.win};
  }
};
const encode = JSON.stringify;
function verifyWindow(win) {
  const bounds = win.getBounds(), box = display.bounds;
  assert.ok(!win.isVisible() && !win.isFocused() && !win.isFocusable(),'test window must stay hidden');
  assert.ok(bounds.x>=box.x && bounds.x+bounds.width<=box.x+box.width &&
    bounds.y>=box.y && bounds.y+bounds.height<=box.y+box.height,JSON.stringify({bounds,box}));
}
async function create(baseDir=base) {
  const area = display.workArea;
  const win = new BrowserWindow({x:area.x+32,y:area.y+28,width:Math.min(1140,area.width-64),height:Math.min(795,area.height-60),
    show:false,focusable:false,skipTaskbar:true,paintWhenInitiallyHidden:true,title:'Timaeus · 笔记测试',
    frame:false,webPreferences:{preload:path.join(baseDir,'electron/preload.js'),contextIsolation:true,
      offscreen:process.env.TIMAEUS_NOTE_FIELDS === '1',
      nodeIntegration:false,sandbox:false,spellcheck:false,backgroundThrottling:false}});
  verifyWindow(win);
  if (win.webContents.isOffscreen()) {
    win.webContents.setFrameRate(60);
    win.webContents.on('paint',()=>{});
    win.webContents.startPainting();
  }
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

// Alternate the order so a cold renderer or the last round does not always
// belong to one switch position. Measure layout, not a physical display.
async function compare() {
  app.on('window-all-closed',()=>{});
  const rounds = [false,true,true,false,true,false];
  const samples = [0,1].map(()=>({open:[],input:[],inLibrary:[]}));
  const metrics = values=>{
    const times = values.slice().sort((a,b)=>a-b);
    const at = p=>+times[Math.ceil(times.length*p)-1].toFixed(2);
    return {count:times.length,p50:at(.50),p95:at(.95),max:at(1)};
  };
  let shown = false;
  for (const on of rounds) {
    const w = await create();
    await w.run('a.toggleSettings();$("settings-tab-association").click()');
    if (on!==await w.run('return $("set-note-links").checked')) await w.run('$("set-note-links").click()');
    if (on) {
      await w.until('a.notes?.state.enabled');
      if (!await w.run('return a.notes.state.root')) await w.run('$("note-choose").click()');
      await w.until('a.notes.state.phase==="ready" && a.notes.state.total===5');
    } else await w.until('!a.notes');
    await w.run('a.closeSettings()');
    if (on && !shown) {
      await w.run('await a.openPath('+encode(file(concept))+');a.showSidebarTab("relations")');
      await w.until('$("note-relations").innerText.includes("2 篇 · 3 处")');
      await w.shot('sample');
      await w.run('a.showSidebarTab("outline")');
      shown = true;
    }
    console.log('Comparing reader with notes',on?'enabled':'disabled');
    // Measure an actual indexed file as well as the untitled long draft.
    // Time through synchronous layout. No native keyboard, IME or paint time.
    assert.ok(await w.run('return await a.openPath('+encode(file(article))+')'));
    await w.run('if(!a.dom.outline.classList.contains("hidden")) a.toggleOutline()');
    const settled = 'document.querySelectorAll(".margin-entry").length==='+(on?2:0);
    await w.until(settled);
    const sample = samples[Number(on)];
    const active = await w.run(`
      let lookups=0;
      if(a.notes) {
        const ask=a.notes.request.bind(a.notes);
        a.notes.request=(op,...args)=>{if(op==="captions") lookups++;return ask(op,...args)};
      }
      const times=[];
      a.editor.enter(0,{atStart:true});
      for(let i=0;i<70;i++){
        await new Promise(r=>setTimeout(r,16));
        const start=performance.now();
        if(!document.execCommand("insertText",false,"中")) throw new Error("typing failed");
        void a.editor.activeView().offsetHeight;
        if(i>=10) times.push(performance.now()-start);
      }
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return {times,lookups,text:a.editor.activeView().textContent};`);
    assert.ok(active.text.startsWith('中'.repeat(70)));
    assert.equal(active.lookups,0,'typing in plain text must reuse caption facts');
    await w.until(settled);
    sample.inLibrary.push(...active.times);
    assert.equal(fs.readFileSync(file(article),'utf8'),docs[article]);
    const times = await w.run(`
      const pause=()=>new Promise(r=>setTimeout(r,16));
      const body="纸上这句话留给明天再读。\\n\\n"+("## 阅读札记\\n\\n翻到[原文](./原文.md#出处)，核对 *一处* 引文与用词。\\n\\n").repeat(240);
      const open=[],input=[];
      for(let i=0;i<24;i++){
        await pause();
        const start=performance.now();
        if(!await a.openText(body,"比较.md",null)) throw new Error('open failed');
        void a.content.scrollHeight;
        if(i>=4)open.push(performance.now()-start);
      }
      a.editor.enter(0,{atStart:true});
      for(let i=0;i<70;i++){
        await pause();
        const start=performance.now();
        if(!document.execCommand("insertText",false,"中"))throw new Error('typing failed');
        void a.editor.activeView().offsetHeight;
        if(i>=10)input.push(performance.now()-start);
      }
      if(!a.editor.activeView().textContent.includes("中".repeat(70)))throw new Error('unexpected text');
      return {open,input};`);
    sample.open.push(...times.open);
    sample.input.push(...times.input);
    verifyWindow(w.win);
    w.win.destroy();
  }
  for (const [i,times] of samples.entries()) console.log('READER_LAYOUT_MS',JSON.stringify({
    enabled:!!i,open:metrics(times.open),input:metrics(times.input),inLibrary:metrics(times.inLibrary)
  }));
  assert.deepEqual(failures,[]);
  assert.equal(fs.readFileSync(file(article),'utf8'),docs[article]);
  console.log('PASS hidden reader comparison and five-note example');
  app.exit(0);
}

async function test() {
  // The active portable directory may already contain the new release.
  // Only the explicit reference folder promises the unmodified reader.
  const oldDir = process.env.TIMAEUS_NOTE_LEGACY && path.resolve(process.env.TIMAEUS_NOTE_LEGACY);
  if (oldDir) {
    assert.ok(fs.existsSync(path.join(oldDir,'index.html')),'missing v4.0.1 reference reader');
    assert.equal(require(path.join(oldDir,'package.json')).version,'4.0.1');
    assert.equal(fs.existsSync(path.join(oldDir,'js/note-links.js')),false);
  }
  const primary = screen.getPrimaryDisplay(), single = process.env.TIMAEUS_NOTE_PRIMARY_HIDDEN==='1';
  display = single ? primary : screen.getAllDisplays().find(d=>d.id!==primary.id &&
    d.bounds.x+d.bounds.width<=primary.bounds.x && d.bounds.width>720);
  assert.ok(display,'no left external screen — no test windows were created');
  console.log(single?'Hidden primary':'Hidden left display',JSON.stringify(display.bounds));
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
  if (process.env.TIMAEUS_NOTE_PATHS==='1') {
    await require('./note-paths')({create,profile,oldDir,verifyWindow,choose:file=>{ chosen=file; },
      targetWindow:()=>manager.lastWindow});
    for (const w of manager.getWindows()) verifyWindow(w);
    assert.deepEqual(failures,[]);
    console.log('PASS address tests remained hidden and unfocusable');
    return app.exit(0);
  }
  if (process.env.TIMAEUS_NOTE_FIELDS === '1') {
    await require('./source-fields-desktop')({create,file,verifyWindow});
    for (const w of manager.getWindows()) verifyWindow(w);
    assert.deepEqual(failures,[]);
    console.log('PASS in-place source tests remained hidden and unfocusable',out);
    return app.exit(0);
  }
  const behavior = process.env.TIMAEUS_NOTE_BEHAVIOR==='1';
  if (behavior || process.env.TIMAEUS_NOTE_MARGINS==='1') {
    const check = behavior ? require('./note-margin-behavior') : require('./note-margin-desktop');
    await check({create,manager,file,docs,verifyWindow,display,oldDir});
    for (const w of manager.getWindows()) verifyWindow(w);
    assert.deepEqual(failures,[]);
    console.log('PASS margin tests remained hidden and unfocusable',out);
    return app.exit(0);
  }
  if (compareReader) return compare();
  const first = await create();
  const {run,shot,until} = first;
  assert.ok(await run('return await a.openPath('+encode(file(concept))+')'));
  assert.ok(await run('return !a.notes && $("tab-btn-relations").hidden'));
  await run('a.toggleSettings();$("settings-tab-association").click()');
  await shot('settings-off');
  const preset = async (name,enabled) => {
    const applied = await run('const b=document.querySelector("[data-act='+name+']");b.click();await a._settingsWrite;return b.getAttribute("aria-pressed")==="true"');
    assert.ok(applied,name+' did not apply');
    assert.equal(await run('return a.settings.noteLinks && !!a.notes && $("set-note-links").checked'),enabled);
  };
  for (const name of ['extCM','extGFM','extAll']) await preset(name,false);
  await run('$("set-math").click();await a._settingsWrite');
  await run('$("set-note-links").click()');
  await until('a.notes?.state.phase==="single"');
  assert.equal(await run('return a.settings.math'),false);
  for (const name of ['extCM','extGFM','extAll']) await preset(name,true);
  assert.equal(await run('return a.notes.state.phase'),'single');
  console.log('PASS CommonMark, GFM, all and custom settings are independent of note associations');
  await run('$("note-choose").click()');
  await until('a.notes?.state.phase==="ready" && a.notes.state.total===5');
  assert.ok(await run('return $("set-note-links").checked'));
  await shot('settings-on');
  const beforeScope = await run('return $("note-exclusions").value');
  await run('$("note-scope").open=true;const f=$("note-exclusions");f.value+="，00_收集";f.dispatchEvent(new Event("input"));$("note-apply").click()');
  await until('a.notes.state.phase==="ready" && a.notes.state.total===4');
  await shot('scope');
  await run('const f=$("note-exclusions");f.value='+encode(beforeScope)+';f.dispatchEvent(new Event("input"));$("note-apply").click()');
  await until('a.notes.state.phase==="ready" && a.notes.state.total===5');
  console.log('PASS per-library exclusions can be applied and removed');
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
  await second.until('document.querySelectorAll(".margin-entry").length===2');
  await wait(350);
  assert.equal(await second.run('return !!document.querySelector(".note-preview") || !!a._panel'),false);
  await second.run('document.querySelector(".margin-entry").click()');
  await second.until('$("link-reader").querySelector(".note-text").innerText.includes("第二处")');
  assert.equal(await second.run('return $("link-reader").querySelector(".margin-path").textContent.includes("辨析")'),true);
  assert.equal(await second.run('return $("link-reader").querySelector(".linked-scroll").scrollTop>50000'),true);
  assert.equal(await second.run('return a._trail.length'),0);
  await second.shot('preview');
  await second.run('$("link-reader").querySelector(".linked-close").click()');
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
  console.log('PASS explicit margin preview, cross-window duplicate headings in live/source, pinned backlinks, history');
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
  const slow = 'const request=a.notes.request.bind(a.notes);a.notes.request=async(op,...args)=>{if(op==="search")await new Promise(r=>setTimeout(r,200));return request(op,...args)}';
  await second.run('const cm=a.sourcePane.cm;cm.setCursor(0,0);cm.replaceSelection("[[","end","+input")');
  await second.until(list,'source [[ completion');
  await second.run(key('Enter',true));
  assert.equal(await second.run('return a.notes.draft()'),'[['+docs[article]);
  await second.run(key('Escape'));
  assert.equal(await second.run('return a.notes.draft()'),'[['+docs[article]);
  await second.run('await a.undo();await a.setMode("live");a.editor.enter(0,{atStart:true});document.execCommand("insertText",false,"[");document.execCommand("insertText",false,"[")');
  await second.until(list,'live [[ completion');
  await second.run(slow+';document.execCommand("insertText",false,"10_概念/赠予")');
  await wait(55);
  assert.equal(await second.run('return !!'+list),false,'old rows cannot be chosen when the query changes');
  await second.run(key('Enter'));
  const beforeCompletion = await second.run('return a.notes.draft()');
  assert.ok(beforeCompletion.startsWith('[['));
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
  assert.equal(await second.run('return a.doc && a.settings.math && !a.settings.noteLinks'),true);
  assert.equal(await second.run('return a.readDraft()'),beforeCompletion);
  await run('a.closeSettings()');
  for (const [rel,text] of Object.entries(docs)) assert.equal(fs.readFileSync(file(rel),'utf8'),text);
  console.log('PASS cross-window switch without changing any file');
  const manuscript = file('20_写作/论文/原稿往返.md');
  const original = '这里的 don 不能直接理解为交换。\r\n\r\n[核对另一篇](<../../10_概念/原典 摘录.md> "保留说明")。\r\n';
  const link = '../../10_概念/赠予.md#核心论点-1';
  const written = original.replace('don','[don]('+link+')');
  fs.writeFileSync(manuscript,original,{flag:'wx'});
  assert.ok(await run('return await a.openPath('+encode(manuscript)+')'));
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('a.notes?.state.phase==="ready"');
  await run('a.closeSettings();a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"don");a.fmt("link")');
  await chooseHeading(first);
  assert.equal(await run('return a.notes.draft()'),written);
  assert.ok(await run('return await a.save()'));
  assert.deepEqual(fs.readFileSync(manuscript),Buffer.from(written));
  assert.equal(await run('return a.dirty'),false);
  const exported = await run('const html=a.buildExportHtml(); return [...new DOMParser().parseFromString(html,"text/html").links].map(n=>n.getAttribute("href"))');
  assert.deepEqual(exported,[link,'../../10_概念/原典%20摘录.md']);
  if (oldDir) {
    const legacy = await create(oldDir);
    assert.ok(await legacy.run('return await a.openPath('+encode(manuscript)+',{skipFocusOther:true})'));
    assert.deepEqual(await legacy.run('return [...a.content.querySelectorAll("a.mf-link")].map(n=>[n.textContent,MF.inline.sourceUrl(n,a.renderOpts())])'),
      [['don',link],['核对另一篇','../../10_概念/原典 摘录.md']]);
    assert.equal(await legacy.run('await a.setMode("source");return a.sourcePane.snapshot()'),written);
    assert.equal(await legacy.run('await a.setMode("live");return a.doc.serialize()'),written);
    legacy.win.destroy();
    console.log('PASS unmodified v4.0.1 renderer opens saved Markdown, both links, source/live and CRLF');
  } else console.log('SKIP set TIMAEUS_NOTE_LEGACY to an unmodified v4.0.1 resources/app directory');
  for (const syntax of ['commonmark','gfm']) {
    const pandoc = require('node:child_process').spawnSync('pandoc',['-f',syntax,'-t','json',manuscript],{windowsHide:true,encoding:'utf8'});
    if (pandoc.error?.code==='ENOENT') { console.log('SKIP Pandoc unavailable'); break; }
    assert.equal(pandoc.status,0,pandoc.stderr);
    const refs = JSON.parse(pandoc.stdout).blocks.flatMap(b=>b.c.filter(n=>n.t==='Link'));
    assert.deepEqual(refs.map(n=>n.c[1].map(t=>t.c).join('')),['don','核对另一篇']);
    assert.deepEqual(refs.map(n=>n.c[2]),[[link,''],['../../10_概念/原典 摘录.md','保留说明']]);
    for (const {c} of refs) assert.ok(fs.existsSync(path.resolve(path.dirname(manuscript),c[2][0].split('#')[0])));
    console.log('PASS Pandoc',syntax,'reads both labels, destinations, fragment and original title');
  }
  await run('await a.setMode("source");await a.loadFolderForPath('+encode(root)+');a.showSidebarTab("files")');
  await until('$("files-list").querySelectorAll(".file-item[draggable]").length>=5');
  const drag = await run('const cm=a.sourcePane.cm,rect=cm.cursorCoords({line:0,ch:2},"window");'+
    'const target=document.elementFromPoint(rect.left+1,(rect.top+rect.bottom)/2);'+
    'const dataTransfer=new DataTransfer(), event=type=>new DragEvent(type,{dataTransfer,clientX:rect.left+1,clientY:(rect.top+rect.bottom)/2,bubbles:true,cancelable:true});'+
    'const item=[...document.querySelectorAll(".file-row")].find(r=>r.dataset.path==='+encode(file(other))+');'+
    'item.querySelector(".file-item").dispatchEvent(event("dragstart"));target.dispatchEvent(event("dragover"));'+
    'const guide=!!document.querySelector(".note-drop-guide");target.dispatchEvent(event("drop"));return guide');
  assert.equal(drag,true);
  await until('a.notes.draft().includes("30_译名")');
  assert.equal(await run('return a.notes.draft()'),written.replace('这里','这里[赠予](../../30_译名/赠予.md)'));
  await run('await a.undo()');
  assert.equal(await run('return a.notes.draft()'),written);
  await run('const cm=a.sourcePane.cm,r=cm.cursorCoords({line:0,ch:7},"window");'+
    'document.elementFromPoint(r.left+1,(r.top+r.bottom)/2).dispatchEvent(new MouseEvent("mousedown",{ctrlKey:true,clientX:r.left+1,clientY:(r.top+r.bottom)/2,bubbles:true,cancelable:true}))');
  await until('a.filePath==='+encode(file(concept))+' && a.sourcePane.cm.getCursor().line==='+line);
  await run('a.showSidebarTab("outline");a.editor.copyText=async t=>{window.__section=t;return true}');
  await until('document.querySelectorAll(".ol-item").length===5');
  await run('[...document.querySelectorAll(".ol-item")].at(-1).dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));document.querySelector("[data-choice=copy]").click()');
  await until('window.__section');
  assert.equal(await run('return window.__section'),'[核心论点](#核心论点-1)');
  console.log('PASS internal drag, precise source Ctrl-click and chapter copy payload (clipboard stub)');
  const mixed = file('20_写作/论文/旧稿.md');
  const wikiText = '核对 [[10_概念/赠予#辨析|don]] 与 [[赠予]]。\n\n用词赠予只在这里出现。';
  fs.writeFileSync(mixed,wikiText,{flag:'wx'});
  await until('a.notes.state.total===7');
  await run('await a.setMode("live");await a.openPath('+encode(mixed)+');a.showSidebarTab("relations")');
  await until('!!$("note-relations").querySelector("[data-kind=issues]")');
  await run('$("note-relations").querySelector("[data-kind=issues]").open=true');
  assert.ok(await run('return $("note-relations").innerText.includes("有多个同名目标")'));
  assert.equal(await run('return document.querySelectorAll(".mf-wiki").length'),2);
  await run('a.editor.enter(0,{atStart:true});document.execCommand("insertText",false,"改");');
  assert.equal(await run('return a.notes.draft()'),'改'+wikiText);
  await run('await a.undo();a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"don");a.fmt("link")');
  await until('!!document.querySelector("[data-choice=convert]")','explicit wiki conversion available');
  await run('document.querySelector("[data-choice=convert]").click()');
  await until('$("modal-title").textContent.includes("转为标准链接")');
  await run('document.querySelector("[data-choice=convert]").click()');
  const canonical = wikiText.replace('[[10_概念/赠予#辨析|don]]','[don](../../10_概念/赠予.md#辨析)');
  await until('a.notes.draft()==='+encode(canonical));
  assert.equal(await run('return a.notes.draft()'),canonical);
  await run('await a.undo()');
  assert.equal(await run('return a.notes.draft()'),wikiText);
  await run('a.toggleSettings();$("settings-tab-association").click();$("note-leave").click()');
  await until('a.notes.state.phase==="single" && $("tab-btn-relations").hidden');
  await run('a.closeSettings();a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"核对");a.fmt("link")');
  await run(pickLocal);
  await until('$("note-options")?.innerText.includes("选择本地文件")');
  chosen = file(excerpt);
  await run('$("note-options").querySelector(".note-option").click()');
  await until('$("note-options")?.innerText.includes("整篇笔记")');
  fs.writeFileSync(chosen,'# 目标换稿');
  await run('$("note-options").querySelector(".note-option").click()');
  await until('$("toast").textContent.includes("目标笔记已变化")');
  assert.equal(await run('return a.notes.draft()'),wikiText);
  fs.writeFileSync(chosen,docs[excerpt]);
  console.log('PASS when the chosen file changes before confirmation no edit is made');
  await run('a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"核对");a.fmt("link")');
  await run(pickLocal);
  await until('$("note-options")?.innerText.includes("选择本地文件")');
  await run('$("note-options").querySelector(".note-option").click()');
  await until('$("note-options")?.innerText.includes("整篇笔记")');
  await run('$("note-options").querySelector(".note-option").click()');
  await wait(100);
  const withoutLibrary = await run('return a.notes.draft()');
  const address = /^\[核对\]\((file:\/\/\/[^)]+)\)/.exec(withoutLibrary)?.[1];
  assert.ok(address?.endsWith('/10_概念/原典%20摘录.md'));
  assert.equal(require('node:url').fileURLToPath(address),file(excerpt));
  assert.equal(withoutLibrary,wikiText.replace('核对','[核对]('+address+')'));
  assert.equal(fs.readFileSync(mixed,'utf8'),wikiText);
  console.log('PASS old Wiki text preserved through neighbour edit, ambiguity, confirmed conversion, undo and no-library picker');
  const unsaved = await create();
  await unsaved.until('a.notes?.state.phase==="single"');
  const headings = '[看第二处](#核心论点-1)\n\n### 核心论点\n\n第一处\n\n### 核心论点\n\n第二处';
  assert.ok(await unsaved.run('return await a.openText('+encode(headings)+',"新稿.md",null)'));
  const anchor = await unsaved.run('const html=a.buildExportHtml(),doc=new DOMParser().parseFromString(html,"text/html");return [doc.links[0].getAttribute("href"),"#"+doc.querySelectorAll("h3")[1].id]');
  assert.equal(anchor[0],anchor[1]);
  await unsaved.run(follow);
  await unsaved.until('!!document.querySelector(".note-landed h3")');
  assert.equal(await unsaved.run('return document.querySelector(".note-landed h3").id'),anchor[1].slice(1));
  assert.equal(await unsaved.run('return a.notes.draft()'),headings);
  console.log('PASS HTML and live reader resolve the same duplicate heading, no absolute library paths in exported note links');
  await unsaved.run('await a.setMode("source");const cm=a.sourcePane.cm;cm.setCursor(0,0);cm.replaceSelection("[[","end","+input")');
  await wait(60);
  assert.equal(await unsaved.run('return !!'+list),false);
  await unsaved.run('a.sourcePane.cm.replaceSelection("#","end","+input")');
  await unsaved.until(list+'?.textContent.includes("核心论点")');
  await unsaved.run(key('ArrowDown')+';'+key('Enter'));
  await unsaved.until('a.notes.draft().startsWith("[核心论点](#核心论点-1)")');
  await unsaved.run('await a.undo();await a.undo();await a.setMode("live")');
  assert.equal(await unsaved.run('return a.notes.draft()'),headings);
  console.log('PASS [[# in an unsaved source document works without a library and undoes cleanly');
  const draft='# 甲\n\n# 甲\n\n# 甲', inserted='# 甲[甲](#甲)\n\n# 甲\n\n# 甲';
  await unsaved.run('await a.openText('+encode(draft)+',"同名.md",null)');
  for (const mode of ['live','source']) {
    await unsaved.run('await a.setMode('+encode(mode)+');'+(mode==='source'
      ? 'const cm=a.sourcePane.cm;cm.focus();cm.setCursor(0,3);'
      : 'a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"甲");getSelection().collapseToEnd();')+'a.fmt("link")');
    await unsaved.until('!!document.querySelector("#modal-actions [data-choice=note]")');
    await unsaved.run(pickLocal);
    await unsaved.until('$("note-options")?.innerText.includes("本篇小节")');
    await unsaved.run('[...$("note-options").querySelectorAll(".note-option")].find(n=>n.innerText.includes("本篇小节")).click()');
    await unsaved.until('$("note-options")?.innerText.includes("甲-1")');
    await unsaved.run('$("note-options").querySelectorAll(".note-option")[1].click()');
    await unsaved.until('a.notes.draft()==='+encode(inserted));
    await unsaved.run('await a.undo()');
    assert.equal(await unsaved.run('return a.notes.draft()'),draft);
  }
  await unsaved.run('await a.setMode("live")');
  console.log('PASS selecting the second namesake while editing the first heading keeps the intended target');
  const dirtyText = await run('return a.notes.draft()');
  assert.ok(await run('return await a.notes.navigation.go({path:'+encode(file(excerpt))+'})'));
  const extra = manager.lastWindow;
  assert.ok(extra);
  assert.equal(await extra.run('return a.filePath'),file(excerpt));
  assert.equal(await run('return a.notes.draft()'),dirtyText);
  assert.ok(await extra.run('return await a.returnToReading()'));
  assert.equal(await run('return a.notes.draft()'),dirtyText);
  assert.equal(fs.readFileSync(mixed,'utf8'),wikiText);
  assert.ok(await run('return a.dirty'));
  await extra.run('await a.setMode("source");const cm=a.sourcePane.cm;cm.setCursor(0,0);cm.replaceSelection("## 新加标题\\n\\n","end","+input")');
  assert.ok(await run('return await a.notes.navigation.go({path:'+encode(file(excerpt))+',fragment:"新加标题"})'));
  assert.equal(await extra.run('return a.sourcePane.cm.getCursor().line'),0);
  assert.equal(await extra.run('return a.sourcePane.cm.getLine(0)'),'## 新加标题');
  assert.equal(fs.readFileSync(file(excerpt),'utf8'),docs[excerpt]);
  console.log('PASS dirty source retained in own window and target heading located in another window’s unsaved draft');
  await unsaved.run('await a.openText("甲乙丙丁","验收.md",null);a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"甲乙");window.__slot=MF.noteInsert.capture(a);a.editor.selectText(a.editor.activeView(),"丙丁")');
  for (const mode of ['live','source']) {
    if (mode==='source') await unsaved.run('await a.setMode("source");const cm=a.sourcePane.cm;cm.setSelection({line:0,ch:0},{line:0,ch:2});window.__slot=MF.noteInsert.capture(a);cm.setCursor(0,4)');
    assert.equal(await unsaved.run('return MF.noteInsert.apply(a,window.__slot,"#例","例")'),false);
    assert.equal(await unsaved.run('return a.notes.draft()'),'甲乙丙丁');
  }
  console.log('PASS stale selection cannot insert in live or source mode');
  const deepDir = file('一/二/三/四/五/六/七/八');
  fs.mkdirSync(deepDir,{recursive:true});
  for (let i=0;i<616;i++) fs.writeFileSync(path.join(deepDir,'短稿'+i+'.md'),'仅一处[概念]('+'../'.repeat(8)+concept+')');
  chosen = root;
  await unsaved.run('await a.setMode("live");await a.openPath('+encode(file(concept))+');await a.notes.request("choose")');
  await unsaved.until('a.notes.state.total===623 && a.notes.state.phase==="ready"');
  await unsaved.run('a.showSidebarTab("relations")');
  await unsaved.until('$("note-relations").innerText.includes("621 处")');
  assert.equal(await unsaved.run('return $("note-relations").querySelectorAll("[data-kind=incoming] .note-use").length'),60);
  const metrics = await unsaved.run('const times=[];for(let i=0;i<20;i++){const t=performance.now();await a.notes.refresh();void $("note-relations").scrollHeight;times.push(performance.now()-t)}return times.sort((a,b)=>a-b)[18]');
  console.log('PASS 623 files, eight levels, 621 uses, query through DOM layout p95, ms',metrics);
  const external = performance.now();
  fs.writeFileSync(file(card),docs[card].split('\r\n\r\n').slice(1).join('\r\n\r\n'));
  await unsaved.until('$("note-relations").innerText.includes("620 处")');
  console.log('PASS external edit reached sidebar, ms',Math.round(performance.now()-external));
  await unsaved.run('const filter=document.querySelector(".note-filter");filter.value="核心论点-1";filter.dispatchEvent(new Event("change"));');
  await unsaved.until('$("note-relations").innerText.includes("2 篇 · 2 处")');
  assert.equal(await unsaved.run('return document.querySelector(".note-filter").selectedOptions[0].text'),'辨析 › 核心论点');
  await unsaved.run('a.applyTheme("dark");a.dom.outline.style.setProperty("--sidebar-width","204px")');
  await unsaved.shot('narrow-dark');
  assert.ok(await unsaved.run('const tabs=document.querySelector(".sb-tabs");return tabs.scrollWidth<=tabs.clientWidth+1 && $("pane-relations").scrollWidth<=$("pane-relations").clientWidth+1'));
  await unsaved.run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await unsaved.until('!a.notes');
  fs.writeFileSync(file(card),'赠予只是普通文字。');
  await unsaved.run('$("set-note-links").click()');
  await unsaved.until('a.notes?.state.phase==="ready" && a.notes.state.total===623');
  await unsaved.run('a.closeSettings();a.showSidebarTab("relations")');
  await unsaved.until('$("note-relations").innerText.includes("619 处")');
  console.log('PASS narrow sidebar, section filter and fresh reconciliation after editing while disabled');
  const search = value=>'const q=$("note-search");q.value='+encode(value)+';q.dispatchEvent(new Event("input",{bubbles:true}))';
  await unsaved.run(search('短稿'));
  await unsaved.until('$("note-results").querySelector(".note-hit")');
  await unsaved.run(slow+';'+search('绝无此稿')+';q.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))');
  await unsaved.until('$("note-results").textContent.includes("没有匹配结果")');
  assert.equal(await unsaved.run('return a.filePath'),file(concept));
  console.log('PASS delayed picker and sidebar do not accept the previous result on Enter');
  for (const w of manager.getWindows()) verifyWindow(w);
  assert.deepEqual(failures,[]);
  console.log('PASS all windows remained hidden and unfocusable',out);
  app.exit(0);
}
app.whenReady().then(test).catch(fail);
