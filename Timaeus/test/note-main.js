/* Exercise the packaged entry, main process, renderer, worker, IPC and
 * restart. Only the native chooser and window presentation are suppressed. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {setTimeout:wait} = require('node:timers/promises');
const sample = require('./note-sample');
const base = process.env.TIMAEUS_NOTE_APP;
assert.ok(base && path.isAbsolute(base),'Set TIMAEUS_NOTE_APP to the packaged resources/app directory');
const manifest = require(path.join(base,'package.json'));
const preview = manifest.main==='electron/note-preview-entry.js';
const profileName = preview ? 'Timaeus Notes Preview' : 'Timaeus Package Check';
assert.equal(manifest.main,preview ? 'electron/note-preview-entry.js' : 'electron/main.js');
assert.equal(manifest.productName,preview ? profileName : 'Timaeus');

// The distribution stays byte-for-byte untouched. Copy its executable
// and runtime to the test profile. The temporary launcher installs the
// display guard before loading the *original* packaged application.
function packagedRunner(scratch) {
  const bundle = path.resolve(base,'../..'), dest = path.join(scratch,'runtime');
  assert.equal(path.basename(bundle),'Timaeus-win32-x64');
  assert.equal(path.join(bundle,'resources','app'),base);
  const exe = path.join(dest,'Timaeus.exe');
  fs.cpSync(bundle,dest,{recursive:true,filter:p=>p!==base && p!==path.join(bundle,'示例笔记库')});
  const fingerprint = p => require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  assert.equal(fingerprint(exe),fingerprint(path.join(bundle,'Timaeus.exe')));
  const entry = path.join(dest,'resources','app');
  fs.mkdirSync(entry);
  fs.writeFileSync(path.join(entry,'package.json'),JSON.stringify({
    name:'timaeus-package-check',productName:profileName,version:manifest.version,main:'check.js'
  }));
  fs.writeFileSync(path.join(entry,'check.js'),'require('+JSON.stringify(__filename)+');\n');
  return exe;
}

if (!process.versions.electron) {
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'timaeus-main-notes-')));
  const env = {...process.env,TIMAEUS_TEST_DATA:scratch};
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const runner = preview ? require('electron') : packagedRunner(scratch);
    for (const pass of ['first','restart']) {
      const child = require('node:child_process').spawnSync(runner,
        [...(preview ? [__filename] : []),'--user-data-dir='+path.join(scratch,profileName),'--disable-gpu'],
        {env:{...env,TIMAEUS_PASS:pass},windowsHide:true,stdio:'inherit',timeout:60000});
      if (child.error) throw child.error;
      if (child.status!==0) { process.exitCode = child.status || 1; break; }
    }
  } finally {
    fs.rmSync(scratch,{recursive:true,force:true,maxRetries:6,retryDelay:140});
  }
  return;
}

const {app,dialog,screen} = require('electron');
const restart = process.env.TIMAEUS_PASS==='restart', scratch = process.env.TIMAEUS_TEST_DATA;
assert.ok(scratch && path.isAbsolute(scratch));
app.setPath('appData',scratch);
app.commandLine.appendSwitch('disable-background-timer-throttling');
const notes = sample(1800);
const [card,concept,,article] = Object.keys(notes);
const root = path.join(scratch,'测试札记'), file = rel=>path.join(root,rel);
const profile = path.join(scratch,profileName);
if (!preview) {
  assert.equal(app.getVersion(),manifest.version);
  assert.ok(app.isPackaged);
  const temp = path.join(profile,'Temp');
  fs.mkdirSync(temp,{recursive:true});
  app.setPath('userData',profile);
  app.setPath('sessionData',profile);
  app.setPath('temp',temp);
  app.setAppPath(base);
  app.setAppUserModelId('Timaeus.PackageCheck');
  process.env.TMP = process.env.TEMP = temp;
  console.log('Windows executable with shipped runtime and production entry',manifest.version);
}
const fail = e=>{ console.error(e?.stack || e); app.exit(1); };
process.on('uncaughtException',fail);
process.on('unhandledRejection',fail);
dialog.showErrorBox = (heading,body)=>fail(new Error(heading+' '+body));
dialog.showOpenDialog = async(_owner,opts)=>{
  assert.deepEqual(opts.properties,['openDirectory']);
  return {filePaths:[root],canceled:false};
};
dialog.showSaveDialog = async()=>({canceled:true});
dialog.showMessageBox = async()=>({response:0});
if (!restart) for (const [name,body] of Object.entries(notes)) {
  fs.mkdirSync(path.dirname(file(name)),{recursive:true});
  fs.writeFileSync(file(name),body,{flag:'wx'});
}
process.argv.push(file(restart?concept:article));

const single = process.env.TIMAEUS_NOTE_PRIMARY_HIDDEN==='1';
let surface;
const hidden = w=>{
  const b = w.getBounds();
  assert.ok(!w.isVisible() && !w.isFocused() && !w.isFocusable());
  assert.ok(b.x>=surface.x && b.y>=surface.y && b.x+b.width<=surface.x+surface.width &&
    b.y+b.height<=surface.y+surface.height,JSON.stringify({b,surface}));
};
const created = [];
app.on('browser-window-created',(_event,w)=>{
  // In production the first paint and the theme handshake call show().
  // Suppress presentation before either asynchronous event can fire.
  for (const name of ['show','showInactive','focus','maximize','restore'])
    Object.defineProperty(w,name,{value:()=>{},configurable:true});
  w.setFocusable(false);
  w.setSkipTaskbar(true);
  w.once('show',()=>fail(new Error('test window appeared')));
  w.once('focus',()=>fail(new Error('test took focus')));
  // The native constructor applies x/y after the creation event. Verify
  // placement when construction is finished, before loading any page.
  assert.ok(!w.isVisible() && !w.isFocused());
  const load = w.loadFile;
  w.loadFile = function (...args) {
    hidden(w);
    return load.apply(w,args);
  };
  created.push(w);
});
app.whenReady().then(()=>{
  const primary = screen.getPrimaryDisplay();
  surface = single ? primary.bounds : screen.getAllDisplays().find(d=>d.id!==primary.id &&
    d.bounds.x+d.bounds.width<=primary.bounds.x && d.workArea.width>=800 && d.workArea.height>=560)?.bounds;
  if (!surface) fail(new Error('no left external display'));
  if (!preview && surface) {
    const state = path.join(profile,'window-state.json');
    if (!fs.existsSync(state)) {
      const box = screen.getDisplayMatching(surface).workArea;
      fs.writeFileSync(state,JSON.stringify({x:box.x+24,y:box.y+24,
        width:Math.min(1140,box.width-64),height:Math.min(795,box.height-64)}),{flag:'wx'});
    }
  }
});
require(path.join(base,manifest.main));

const encode = JSON.stringify;
function run(w,body) {
  return w.webContents.executeJavaScript('(async()=>{const a=window.__app,$=id=>document.getElementById(id);'+body+'})()',true);
}
async function until(w,test) {
  const start = Date.now();
  while (Date.now()-start<12000) {
    if (!w.webContents.isLoadingMainFrame() && await run(w,'return !!('+test+')')) return;
    await wait(35);
  }
  const info = await run(w,'return [a?.filePath,a?.notes?.state,$("toast")?.textContent]');
  throw new Error('Timed out '+test+' '+JSON.stringify(info));
}

async function test() {
  assert.equal(app.getPath('userData'),profile);
  assert.equal(app.getPath('sessionData'),profile);
  assert.equal(app.getPath('temp'),path.join(profile,'Temp'));
  assert.ok(app.hasSingleInstanceLock());
  const main = global.__markflowWindows;
  for (let tries=0;tries<80 && !main.getWindows().length;tries++) await wait(25);
  const [w] = main.getWindows();
  assert.ok(w,'window registration missing, created '+created.length);
  const startFile = file(restart?concept:article);
  await until(w,'a?.filePath==='+encode(startFile));
  hidden(w);
  assert.equal(main.findWindowByFile(startFile),w);
  console.log('PASS isolated main, instance lock, hidden startup file',single?'primary':'left',JSON.stringify(w.getBounds()));
  if (restart) {
    await until(w,'a.notes?.state.phase==="ready"');
    assert.equal(await run(w,'return a.notes.state.root'),root);
    await run(w,'a.showSidebarTab("relations")');
    await until(w,'$("note-relations").textContent.includes("1 篇 · 2 处")');
    assert.equal(await run(w,'return $("note-relations").querySelectorAll("[data-kind=incoming] .note-use").length'),2);
    console.log('PASS full application restart remembers library and rechecks the saved references');
  } else {
    assert.equal(await run(w,'return !!a.notes'),false);
    await run(w,'a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
    await until(w,'a.notes?.state.phase==="single"');
    await run(w,'$("note-choose").click()');
    await until(w,'a.notes?.state.phase==="ready" && a.notes.state.total===5');
    await run(w,'a.closeSettings()');
    await until(w,'document.querySelectorAll(".margin-entry").length===2');
    assert.deepEqual(await run(w,'return [...document.querySelectorAll(".margin-dir")].map(n=>n.textContent)'),['10_概念/','30_译名/']);
    await run(w,'document.querySelector(".margin-entry").click()');
    await until(w,'$("link-reader").querySelector(".note-text").textContent.includes("第二处，讨论赠予与交换")');
    assert.equal(main.getWindows().length,1);
    assert.ok(await run(w,'return $("link-reader").querySelector(".linked-scroll").scrollTop>50000 && !a._trail.length && !a.dirty'));
    await run(w,'$("link-reader").querySelector(".linked-close").click()');
    assert.equal(await run(w,'return a.notes.draft()'),notes[article]);
    console.log('PASS two same-name files, in-place preview of the second section, zero navigation or draft changes');
    const destination = file(concept);
    assert.equal(await run(w,'return await a.notes.navigation.go({path:'+encode(destination)+',fragment:"核心论点-1",newWindow:true})'),true);
    const target = main.findWindowByFile(destination);
    assert.ok(target && target!==w);
    assert.equal(main.getWindows().length,2);
    hidden(target);
    await until(target,'a.virt.getScrollTop()>60000 && !!a._trail.at(-1)?.association');
    await run(target,'a.showSidebarTab("relations")');
    await until(target,'$("note-relations").textContent.includes("2 篇 · 3 处")');
    assert.ok(await run(target,'return await a.returnToReading()'));
    assert.equal(main.findWindowByFile(file(article)),w);
    assert.ok(await run(w,'return await a.notes.navigation.travel(1)'));
    assert.equal(main.getWindows().length,2);
    console.log('PASS production window routing, second duplicate section, Back, Forward and reuse');
    await run(w,'await a.setMode("source");const cm=a.sourcePane.cm;cm.replaceRange("保留正文",{line:0,ch:0},{line:0,ch:cm.getLine(0).length},"+input")');
    await until(target,'$("note-relations").textContent.includes("有未保存修改")');
    assert.equal(fs.readFileSync(file(article),'utf8'),notes[article]);
    const start = performance.now();
    assert.ok(await run(w,'return await a.save()'));
    await until(target,'$("note-relations").textContent.includes("1 篇 · 2 处")');
    assert.equal(fs.readFileSync(file(article),'utf8'),notes[article].replace(/^[^\n]+/,'保留正文'));
    console.log('PASS real save to neighbouring window update, ms',Math.round(performance.now()-start));
    if(process.platform==='win32') {
      const original=file('école.md'),alt=file('École.md');
      fs.writeFileSync(original,'# École\n\n## Leçon\n\nTexte.',{flag:'wx'});
      if(fs.existsSync(alt)) {
        const open=path=>run(w,'return await a.notes.navigation.go({path:'+encode(path)+',fragment:"leçon",newWindow:true})');
        assert.ok(await open(alt));
        const book=main.findWindowByFile(original);
        assert.ok(book && book!==w && book!==target);
        await until(book,'a.filePath==='+encode(original)+' && document.querySelector(".note-landed h2")');
        hidden(book);
        const count=main.getWindows().length;
        await run(book,'await a.setMode("source");const cm=a.sourcePane.cm;cm.replaceRange("保留",{line:4,ch:0},undefined,"+input")');
        await until(book,'a.notes.draft().includes("保留Texte.")');
        assert.equal(main.findWindowByFile(alt),book);
        assert.ok(await open(alt));
        assert.equal(main.getWindows().length,count);
        assert.equal(await run(book,'return a.notes.draft()'),'# École\n\n## Leçon\n\n保留Texte.');
        assert.equal(fs.readFileSync(original,'utf8'),'# École\n\n## Leçon\n\nTexte.');
        await run(book,'await a.undo()');
        assert.equal(await run(book,'return a.notes.draft()'),fs.readFileSync(original,'utf8'));
        console.log('PASS alternate spelling routes back to the same unsaved note and preserves undo');
      }
    }
  }
  for (const w of created) hidden(w);
  for (const name of [card,concept]) assert.equal(fs.readFileSync(file(name),'utf8'),notes[name]);
  console.log('PASS no desktop input or visible windows during',restart?'restart':'first launch');
  app.exit(0);
}
app.whenReady().then(test).catch(fail);
