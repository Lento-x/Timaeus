'use strict';
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { fileURLToPath } = require('node:url');

const ROOT = path.join(__dirname, '..');
const fixture = path.join(ROOT, 'test', 'fixtures', 'stress-5MB.md');

function executableFromArgs(args) {
  if (!args.length) {
    const out = process.env.TIMAEUS_PACK_OUT || path.join(ROOT, 'release');
    return process.env.TIMAEUS_PACK_EXE || path.join(out, 'Timaeus-win32-x64', 'Timaeus.exe');
  }
  if (args.length === 2 && args[0] === '--exe' && args[1]) return args[1];
  if (args.length === 1 && args[0].startsWith('--exe=') && args[0].length > 6) return args[0].slice(6);
  if (args.length === 1 && args[0] && !args[0].startsWith('--')) return args[0];
  throw new Error('Usage: node test/verify-packaged.js [--exe] [PATH_TO_EXE]');
}

async function debuggingPort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function findPage(child, port, exe) {
  const index = path.join(path.dirname(exe), 'resources', 'app', 'index.html').toLowerCase();
  let lastError;
  for (let attempt = 0; attempt < 80 && child.exitCode === null && child.signalCode === null; attempt++) {
    await sleep(500);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
      const targets = await response.json();
      const page = targets.find(target => target.type === 'page' && target.url.startsWith('file:')
        && fileURLToPath(target.url).toLowerCase() === index);
      if (page) return page;
      lastError = targets.map(target => target.url).join(', ');
    } catch (error) {
      lastError = error.message;
    }
  }
  console.log('NO_PAGE ' + (lastError || ''));
}

function stopApp(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
      if (error && child.exitCode === null) child.kill();
      resolve();
    });
  });
}

async function verifyPage(page, shot, document) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`DevTools command timed out: ${method}`));
    }, 15000);
    pending.set(requestId, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  };
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevTools connection timed out')), 10000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('DevTools connection failed')); };
    });
    return await runChecks(send, shot, document);
  } finally {
    ws.close();
  }
}

async function runChecks(send, shot, document) {
  await send('Runtime.enable');
  await send('Page.enable');
  const metricsExpression = 'JSON.stringify({app:!!window.__app,blocks:window.__app?window.__app.blocks.length:0,nodes:window.__app?window.__app.virt.nodes.size:0,name:window.__app?window.__app.fileName:"",roundTrip:window.__app?(window.__app.doc.serialize()===window.__app.originalText):false})';
  let metrics;
  for (let attempt = 0; attempt < 30; attempt++) {
    const evaluation = await send('Runtime.evaluate', { expression: metricsExpression, returnByValue: true });
    metrics = JSON.parse(evaluation.result.value);
    if (metrics.app && metrics.blocks > 0 && metrics.nodes > 0 && metrics.name === path.basename(fixture) && metrics.roundTrip) break;
    await sleep(500);
  }
  console.log('PACKAGED_METRICS ' + JSON.stringify(metrics));
  if (!metrics.app || !metrics.blocks || !metrics.nodes || metrics.name !== path.basename(fixture) || !metrics.roundTrip) return 9;
  const screenshot = await send('Page.captureScreenshot', { format: 'png' });
  const image = Buffer.from(screenshot.data, 'base64');
  if (!image.length) throw new Error('Packaged screenshot is empty');
  fs.mkdirSync(path.dirname(shot), { recursive: true });
  fs.writeFileSync(shot, image);
  console.log('SHOT_BYTES ' + image.length);
  const sourceCheck = await send('Runtime.evaluate', {
    expression: '(' + (async () => {
      const a = window.__app, start = performance.now();
      await a.setMode('source');
      if (a.mode !== 'source') throw Error('Source preparation failed');
      const cm = a.sourcePane.cm, lines = cm.lineCount(), mid = Math.floor(lines/2);
      const openMs = Math.round(performance.now() - start);
      a.sourcePane.goto(mid);
      const at = cm.indexFromPos({line:mid,ch:0}), before = cm.getValue();
      if (before !== a.originalText.replace(/\r\n?/g,'\n')) throw Error('Source is incomplete before editing');
      cm.replaceSelection('检查\n\n');
      const raw = a.readDraft().replace(/\r\n/g,'\n');
      const changed = raw === before.slice(0,at) + '检查\n\n' + before.slice(at);
      const nodes = cm.getWrapperElement().querySelectorAll('.CodeMirror-line').length;
      a.undo();
      const restored = cm.getValue() === before;
      await a.setMode('live');
      return {openMs,lines,nodes,changed,restored,roundTrip:a.mode === 'live' && a.doc.serialize() === a.originalText};
    }).toString() + ')()', awaitPromise:true, returnByValue:true
  });
  if (sourceCheck.exceptionDetails) throw Error(sourceCheck.exceptionDetails.exception?.description || 'Source check failed');
  const source = sourceCheck.result.value;
  console.log('PACKAGED_SOURCE ' + JSON.stringify(source));
  if (!source || !source.changed || !source.restored || !source.roundTrip || !source.nodes || source.nodes >= 200) return 12;
  // Only the private copy created by main is eligible for this write.
  const saved = await send('Runtime.evaluate', {
    expression:'('+(async expectedPath => {
      const a = window.__app, pf = window.markflow, file = a.filePath;
      if (file !== expectedPath) throw Error('Unexpected packaged test target');
      const original = await pf.read(file);
      const put = (text,version) => pf.save(file,text,version.mtimeMs,false,{expectedVersion:version,format:original.format});
      const first = await put('> 验证保存\r\n',original.version);
      if (!first?.ok) throw Error(JSON.stringify(first));
      const stale = await put('不应写入',original.version);
      const read = await pf.read(file);
      const restored = await put(original.text,first.version);
      return {ok:stale.code === 'external-modified' && read.text === '> 验证保存\r\n' &&
        restored.ok && (await pf.read(file)).text === original.text};
    }).toString()+')('+JSON.stringify(document)+')',awaitPromise:true,returnByValue:true
  });
  if (!saved.result?.value?.ok) throw Error(saved.exceptionDetails?.exception?.description || 'Packaged save failed');
  console.log('PACKAGED_PASS save, reject stale revision and restore private 5 MB copy');
  const quotes = await send('Runtime.evaluate', {
    expression: '(' + (async () => {
      const a = window.__app;
      await a.openText('甲\n\n乙', 'packaged-quote.md', null);
      a.editor.selectDocument();
      a.action('quote');
      const joined = a.dom.content.querySelectorAll('blockquote').length;
      a.action('bold');
      const raw = a.readDraft();
      await a.openText('> 甲\n>\n> 乙', 'connected.md', null);
      return { joined, raw, connected: a.dom.content.querySelectorAll('blockquote').length };
    }).toString() + ')()', awaitPromise: true, returnByValue: true
  });
  const q = quotes.result.value;
  console.log('PACKAGED_QUOTES ' + JSON.stringify(q));
  if (!q || q.joined !== 1 || q.connected !== 1 || q.raw !== '> **甲**\n>\n> **乙**') return 10;
  const multi = await send('Runtime.evaluate', {
    expression: '(' + (async () => {
      const a = window.__app, e = a.editor;
      const raw = '~~甲~~和乙\n\n丙';
      await a.openText(raw, 'packaged-formats.md', null);
      e.selectDocument();
      a.action('strike');
      const mixed = a.readDraft();
      a.undo();
      e.selectDocument();
      a.action('list');
      a.action('bold');
      const list = a.readDraft();
      await a.openText(raw, 'packaged-code.md', null);
      e.selectDocument();
      a.action('codeblock');
      const code = a.dom.content.querySelector('pre code')?.textContent;
      a.undo();
      return { mixed, list, code, undo:a.readDraft() === raw };
    }).toString() + ')()', awaitPromise: true, returnByValue: true
  });
  const m = multi.result.value;
  console.log('PACKAGED_FORMATS ' + JSON.stringify(m));
  if (!m || m.mixed !== '~~甲和乙~~\n\n~~丙~~' || m.list !== '- **~~甲~~和乙**\n\n- **丙**' ||
      m.code !== '~~甲~~和乙\n\n丙' || !m.undo) return 11;
  const rich = await send('Runtime.evaluate', { expression: '(async()=>{const a=window.__app;await a.openText("打包 选区"+String.fromCharCode(10),"packaged-edit.md",null);const view=a.dom.content.querySelector(".mf-view");a.editor.selectText(view,"选区");a.action("bold");const editing=view.contentEditable==="true";const raw=a.readDraft();return {editing:editing,raw:raw,ok:raw.indexOf("**选区**")>=0};})()', awaitPromise: true, returnByValue: true });
  console.log('PACKAGED_EDIT ' + JSON.stringify(rich.result.value));
  if (!rich.result.value || !rich.result.value.editing || !rich.result.value.ok) return 6;
  const delimiters = await send('Runtime.evaluate', { expression: '(async()=>{const a=window.__app;await a.openText("普通 **粗体**"+String.fromCharCode(10),"packaged-delimiters.md",null);a.editor.enter(0);const strong=a.dom.content.querySelector("strong"),r=document.createRange();r.setStart(strong.firstChild,1);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);a.editor.updateContext();const markers=Array.from(a.dom.content.querySelectorAll(".mf-delimiter"));return {count:markers.length,editable:markers.every(m=>m.contentEditable==="true"&&m.getBoundingClientRect().width>0),before:getComputedStyle(strong,"::before").content,after:getComputedStyle(strong,"::after").content};})()', awaitPromise: true, returnByValue: true });
  console.log('PACKAGED_DELIMITERS ' + JSON.stringify(delimiters.result.value));
  const d = delimiters.result.value;
  if (!d || d.count !== 2 || !d.editable || d.before !== 'none' || d.after !== 'none') return 7;
  const emptyTask = await send('Runtime.evaluate', { expression: '(async()=>{const a=window.__app;await a.openText("- [ ] "+String.fromCharCode(10),"packaged-empty-task.md",null);a.dom.content.querySelector(".mf-task").click();await new Promise(r=>setTimeout(r,0));const box=a.dom.content.querySelector(".mf-task");return {raw:a.readDraft(),hasTask:!!box,checked:!!(box&&box.checked)};})()', awaitPromise: true, returnByValue: true });
  console.log('PACKAGED_EMPTY_TASK ' + JSON.stringify(emptyTask.result.value));
  const task = emptyTask.result.value;
  if (!task || task.raw !== '- [x] \n' || !task.hasTask || !task.checked) return 8;
  const flow = {
    wait:sleep,
    async run(expression) {
      const result = await send('Runtime.evaluate', {expression,awaitPromise:true,returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || expression);
      return result.result.value;
    },
    sendChars: text => send('Input.insertText',{text}),
    async sendKey(key, mods = []) {
      const code = {Tab:9,Enter:13,Escape:27,End:35,Home:36,Left:37,Right:39,Delete:46,Backspace:8,F3:114}[key]
        ?? (key.length===1 ? key.toUpperCase().charCodeAt(0) : undefined);
      if (key==='Left' || key==='Right') key='Arrow'+key;
      const modifiers = (mods.includes('control') ? 2 : 0) | (mods.includes('shift') ? 8 : 0);
      for (const type of ['keyDown','keyUp']) {
        await send('Input.dispatchKeyEvent', {
          type,key,code:key.length === 1 ? 'Key' + key : key,modifiers,
          windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,
          ...(type === 'keyDown' && key === 'Enter' ? {text:'\r'} : {})
        });
      }
      await sleep(30);
    },
    rec(name, ok, details) {
      if (!ok) throw Error(name + ' ' + JSON.stringify(details));
      console.log('PACKAGED_PASS ' + name);
    }
  };
  const about = await flow.run('(' + (async () => {
    const app = window.__app;
    await app.action('about');
    return { label: app.dom.toast.textContent, visible: app.dom.toast.classList.contains('show'),
      version: (await window.markflow.info()).version };
  }).toString() + ')()');
  flow.rec('About shows the full application version v' + about.version,
    about.visible && about.version === require('../package.json').version &&
    about.label.startsWith('Timaeus v' + about.version + ' · '), about);
  const cells = await flow.run('(' + (async () => {
    const a = window.__app;
    const raw = '| A | B |\n|---|---|\n| 前甲 | 乙后 |';
    await a.openText(raw,'table-format.md',null);
    a.editor.enter(0);
    const [left,right] = a.dom.content.querySelectorAll('td');
    getSelection().setBaseAndExtent(left.firstChild,1,right.firstChild,1);
    a.editor.updateContext();
    const button = document.querySelector('#toolbar [data-act=codeblock]');
    const muted = button.getAttribute('aria-disabled') === 'true' && !button.title;
    button.click();
    const guided = a.dom.toast.textContent.includes('表格内请使用行内代码') &&
      !a.dom.content.querySelector('td pre');
    a.action('mark');
    const after = a.readDraft(), marks = a.dom.content.querySelectorAll('td mark').length;
    a.undo();
    return {muted,guided,marks,changed:after===raw.replace('甲 | 乙','==甲== | ==乙=='),restored:a.readDraft()===raw};
  }).toString() + ')()');
  flow.rec('table code block muted and click shows guidance',cells.muted && cells.guided,cells);
  flow.rec('cross-cell highlight and undo',cells.marks===2 && cells.changed && cells.restored,cells);
  const pane = await flow.run('(' + (async () => {
    const a = window.__app;
    await a.openText('# 甲\n\n## 乙\n\n正文','source.md',null);
    a.showSidebarTab('outline');
    document.getElementById('outline-fold').click();
    const folded = a.dom.outlineList.querySelectorAll('.ol-item').length;
    document.getElementById('outline-fold').click();
    const clickHeading = () => a.dom.outlineList.querySelectorAll('.ol-item')[1].click();
    clickHeading();
    const view = a.editor.activeView(), sel = getSelection();
    const clean = view && view.cloneNode(true);
    if (clean) clean.querySelectorAll('.mf-delimiter').forEach(el => el.remove());
    const liveCaret = clean?.textContent.replace(/\u200b/g, '') === '乙' && view === document.activeElement &&
      view.contains(sel.anchorNode) && sel.isCollapsed && sel.anchorOffset === 0 &&
      !(sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest('.mf-delimiter'));
    await a.setMode('source');
    const cm = a.sourcePane.cm;
    clickHeading();
    const sourceCaret = cm.hasFocus() && cm.getCursor().line === 2 && cm.getCursor().ch === 3;
    const styled = getComputedStyle(cm.getWrapperElement()).position === 'relative' && cm.hasFocus();
    cm.setSelection({line:0,ch:3},{line:4,ch:0});
    cm.replaceSelection('\n\n');
    await a.setMode('live');
    return {folded,liveCaret,sourceCaret,styled,raw:a.readDraft()};
  }).toString() + ')()');
  flow.rec('continuous source editor and outline', pane.folded === 1 && pane.liveCaret && pane.sourceCaret && pane.styled && pane.raw === '# 甲\n\n正文',pane);
  await require('./writing-flow')(flow);
  await require('./paragraph-keys')(flow);
  await require('./quote-boundaries')(flow);
  await require('./code-editing')(flow);
  await require('./content-boundaries')(flow);
  await require('./editing-phases')(flow);
  await require('./block-paste')(flow);
  await require('./svg-images')({...flow,profile:path.dirname(document),
    async dragFile(file,point) {
      const data = {items:[],files:[file],dragOperationsMask:1};
      for (const type of ['dragEnter','dragOver','drop']) {
        await send('Input.dispatchDragEvent',{type,...point,data});
      }
    }
  });
  await require('./save-transfer')(flow);
  await require('./search-objects')({...flow,...require('./search-fixture')(flow)});
  await flow.run('__app.finder.close(false)');
  for (const [source, pos, expected] of [
    ['~~~\nabc\n~~~', 0, '~~~\n\nXabc\n~~~'],
    ['~~~\nabc\n~~~', 1, '~~~\na\nXbc\n~~~'],
    ['~~~js\nif (a) {\n~~~', 8, '~~~js\nif (a) {\n  X\n~~~'],
    ['> ~~~\n> abc\n> ~~~', 1, '> ~~~\n> a\n> Xbc\n> ~~~'],
    ['- item\n\n  ~~~\n  abc\n  ~~~', 3, '- item\n\n  ~~~\n  abc\n  X\n  ~~~']
  ]) {
    await flow.run('(' + (async (source,pos) => {
      const a = window.__app, e = a.editor;
      await a.openText(source,'position.md',null);
      e.enter(0);
      if (e.rich) getSelection().collapse(e.activeView().querySelector('pre code').firstChild,pos);
      else document.activeElement.setSelectionRange(pos,pos);
    }).toString() + ')(' + JSON.stringify(source) + ',' + pos + ')');
    await flow.sendKey('Enter');
    await send('Input.insertText',{text:'X'});
    const result = await flow.run('window.__app.editor.snapshotEdit()?.text');
    flow.rec('type after Enter at offset ' + pos, result === expected, {source,expected,result});
  }
  await verifyOfflineReading(send,flow);
  return 0;
}

async function verifyOfflineReading(send,flow) {
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',{
    offline:true,latency:0,downloadThroughput:0,uploadThroughput:0
  });
  const move = (x,y) => send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  await require('./reading-ink').checkInk({
    ...flow,wait:sleep,moveAside:()=>move(3,4),
    async sendMouseClick(x,y) {
      await move(x,y);
      for (const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      }
      await sleep(45);
    }
  });
  const sample = await flow.run('(' + (async () => {
    const a=__app;
    const raw='船期 $h=5.8$。[^水尺]\r\n\r\n[^水尺]: 北岸的**铅笔线**。\r\n\r\n    第二段记潮水。\r\n';
    await a.openText(raw,'水尺.md',null);
    const font = await document.fonts.load('16px KaTeX_Main');
    const diagram = await MF.renderDiagram('packaged-ferry','graph TD; A[北岸]-->B[南岸];');
    const ref = document.querySelector('#write .mf-fnref a');
    ref.focus();
    const visible = sel=>document.querySelector(sel)?.getClientRects().length>0;
    for (let i=0;i<40 && !visible('#note-peek.show .note-open:not([hidden])');i++)
      await new Promise(resolve=>setTimeout(resolve,25));
    const text=document.getElementById('note-summary').innerText.trim();
    const preview=visible('#note-peek.show .note-open') && text.startsWith('北岸的铅笔线。') &&
      !text.includes('水尺') && ref.getAttribute('aria-describedby')==='note-summary';
    document.querySelector('#note-peek .note-open').click();
    await new Promise(requestAnimationFrame);
    const page=document.querySelector('#note-reader .note-page');
    return {
      offline:!navigator.onLine,math:font.length>0 && visible('#write .katex'),
      diagram:diagram.includes('<svg'),preview,
      full:visible('#note-reader .note-page') && !page.isContentEditable &&
        page.querySelector('strong')?.textContent==='铅笔线' && page.innerText.includes('第二段记潮水。'),
      intact:!a.dirty && a.readDraft()===raw
    };
  }).toString() + ')()');
  flow.rec('offline formula font, diagram and read-only multi-paragraph note',Object.values(sample).every(Boolean),sample);
}

async function main() {
  const requestedExe = path.resolve(executableFromArgs(process.argv.slice(2)));
  if (!fs.existsSync(requestedExe)) {
    console.log('NO_EXE ' + requestedExe);
    return 3;
  }
  const exe = fs.realpathSync(requestedExe);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'timaeus-verify-'));
  let child;
  try {
    const port = await debuggingPort();
    const env = { ...process.env, APPDATA: profile, LOCALAPPDATA: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    const userData = path.join(profile, 'user-data');
    require('./window-origin')(userData);
    const document = path.join(profile, path.basename(fixture));
    if (fs.existsSync(fixture)) fs.copyFileSync(fixture, document);
    else fs.writeFileSync(document, '# Packaged verification\n\n' + 'A paragraph loaded from the command line. '.repeat(100).concat('\n\n').repeat(1250));
    // The paper checks wait for a real animation frame even if another window covers this test.
    child = spawn(exe, [
      '--no-sandbox', '--disable-gpu', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=' + port,
      '--user-data-dir=' + userData, document,
    ], { stdio: 'ignore', env });
    await once(child, 'spawn');
    const page = await findPage(child, port, exe);
    if (!page) return 4;
    const shot = process.env.TIMAEUS_PACK_SHOT || path.join(__dirname, 'shots', '09-packaged-5MB.png');
    return await verifyPage(page, shot, document);
  } finally {
    await stopApp(child);
    // Windows may release Chromium's profile handles after taskkill returns.
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}

main().then(code => { process.exitCode = code; }).catch(error => {
  console.error('VERIFY_ERROR ' + error.message);
  process.exitCode = 5;
});
