/* Invoked by TIMAEUS_NOTE_FIELDS=1 node test/note-desktop.js.
 * All clipboard payloads are synthetic and all saves target the test profile. */
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {setTimeout:wait} = require('node:timers/promises');
const encode = JSON.stringify;

module.exports = async function ({create,file,verifyWindow}) {
  const {win,run,shot} = await create();
  const editor = code => run('const e=a.editor,v=e.activeView(),s=getSelection(),head=v?.querySelector(".mf-fn-label");'+code);
  const click = selector => run('const n=document.querySelector('+encode(selector)+');'+
    'if(!n)throw new Error("Missing "+'+encode(selector)+');const r=n.getBoundingClientRect();'+
    'for(const type of ["mousedown","mouseup","click"]) n.dispatchEvent(new MouseEvent(type,{detail:1,button:0,'+
    'buttons:type==="mousedown"?1:0,clientX:r.left+r.width/2,clientY:r.top+r.height/2,view:window,bubbles:true,cancelable:true}));');
  const select = (from,to=from) => editor('const n=head.firstChild;s.setBaseAndExtent(n,'+from+',n,'+to+');e.updateContext()');
  const key = name => editor('return !v.dispatchEvent(new KeyboardEvent("keydown",{key:'+encode(name)+',bubbles:true,cancelable:true}))');
  const type = text => editor('v.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertText",data:'+encode(text)+',bubbles:true,cancelable:true}))');
  const draft = () => editor('return e.snapshotEdit()?.text');
  const load = text => editor('e.commit(true);return await a.openText('+encode(text)+',"校读.md",null)');
  const label = '#write .mf-footnote-def > .mf-fn-label';
  const raw = '正文[^1]，还有一处[^1]。\r\n\r\n  [^1]:\t **雨** 和 [出处](./等一场雨.md "题")\r\n\r\n    - 第二段\r\n    - 第三段\r\n';
  const start = raw.indexOf('  [^');
  const target = file('校读脚注.md');
  fs.writeFileSync(target,raw,{flag:'wx'});
  assert.ok(await run('return await a.openPath('+encode(target)+')'));
  assert.equal(await run('return document.querySelector('+encode(label)+')?.textContent'),'[1]');
  await click(label);
  assert.deepEqual(await editor('return [e.rich,head?.textContent,head?.isContentEditable,head?.contains(s.focusNode),!!v?.querySelector("strong"),!!v?.querySelector("ul")]'),
    [true,'  [^1]:\t ',true,true,true,true]);
  assert.equal(await draft(),raw.slice(start));
  assert.equal(await editor('return e.changed'),false);
  await shot('definition');
  await select(5,4);
  assert.deepEqual(await editor('const data=new DataTransfer();v.dispatchEvent(new ClipboardEvent("copy",{bubbles:true,cancelable:true,clipboardData:data}));return [data.getData("text/plain"),s.toString()]'),['1','1']);
  await run('await a.setMode("source")');
  assert.deepEqual(await run('const c=a.sourcePane.cm;return [c.getSelection(),c.getCursor("anchor").ch,c.getCursor("head").ch]'),['1',5,4]);
  await run('await a.setMode("live")');
  assert.deepEqual(await editor('return [s.toString(),head?.contains(s.focusNode),s.anchorOffset,s.focusOffset]'),['1',true,5,4]);
  await type('来历');
  const changed = raw.replace('  [^1]:','  [^来历]:');
  assert.equal(await draft(),changed.slice(start));
  await run('await a.undo()');
  assert.equal(await draft(),raw.slice(start));
  assert.deepEqual(await editor('return [s.toString(),head.contains(s.focusNode)]'),['1',true]);
  await run('await a.redo()');
  assert.equal(await draft(),changed.slice(start));
  assert.ok(await run('return await a.save()'));
  assert.equal(fs.readFileSync(target,'utf8'),changed);
  assert.ok(await editor('return e.commit(false)'));
  assert.deepEqual(await run('const d=document.querySelector(".mf-footnote-def");return [d.id,d.querySelector(".mf-fn-label").textContent,d.querySelector(".mf-fn-back").getAttribute("href"),document.querySelectorAll(".mf-fnref[data-fn-id=\\"1\\"]").length]'),
    ['fn-来历','[来历]','#fnref-来历',2]);
  console.log('PASS definition click, raw spacing, descending selection, mode round trip, history, CRLF save, independent references');

  const short = '[^a]:甲乙\n';
  assert.ok(await load(short));
  await click(label);
  await select(5);
  assert.ok(await key('ArrowRight'));
  assert.ok(await editor('return v.querySelector(".mf-fn-body").contains(s.focusNode) && s.focusOffset===0'));
  assert.ok(await key('ArrowLeft'));
  assert.ok(await editor('return head.contains(s.focusNode) && s.focusOffset===5'));
  assert.ok(await key('Backspace'));
  assert.equal(await draft(),'[^a]甲乙\n');
  assert.ok(await editor('return e.commit(false)'));
  assert.equal(await run('return a.doc.serialize()'),'[^a]甲乙\n');
  assert.equal(await run('return !!document.querySelector(".mf-footnote-def")'),false);

  assert.ok(await load(short));
  await click(label);
  await select(1);
  await key('Delete');
  assert.equal(await draft(),'[a]:甲乙\n');
  await key('Escape');
  assert.equal(await run('return a.readDraft()'),short);
  await click(label);
  await select(0,5);
  assert.deepEqual(await editor('const d=new DataTransfer();v.dispatchEvent(new ClipboardEvent("cut",{bubbles:true,cancelable:true,clipboardData:d}));return [d.getData("text/plain"),head.textContent]'),['[^a]:','']);
  assert.equal(await draft(),'甲乙\n');
  await type('[^新]:');
  assert.equal(await draft(),'[^新]:甲乙\n');
  await select(2,3);
  await editor('const d=new DataTransfer();d.setData("text/plain","雨");d.setData("text/html","<b>错</b>");v.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:d}))');
  assert.equal(await draft(),'[^雨]:甲乙\n');
  await select(5);
  await key('ArrowRight');
  await editor('document.execCommand("insertText",false,"起")');
  assert.equal(await draft(),'[^雨]:起甲乙\n');
  await editor('e.commit(false)');
  assert.equal(await run('return a.doc.serialize()'),'[^雨]:起甲乙\n');
  console.log('PASS keyboard boundary, incomplete delimiters, cancellation, literal cut and paste, body edit with no padding');
  for (const prefix of ['[^n]: ','[^n]: > ']) {
    assert.ok(await load(prefix+'## 甲'));
    await editor('e.enter(0,{atStart:true});const h=e.activeView().querySelector("h2");'+
      'const t=[...h.childNodes].find(n=>n.nodeType===3 && n.data==="甲");s.collapse(t,0);e.updateContext()');
    await key('Backspace');
    assert.equal(await draft(),prefix+'甲');
    await run('await a.undo()');
    assert.equal(await draft(),prefix+'## 甲');
  }
  console.log('PASS Backspace at nested headings edits the inner syntax before the footnote prefix');
  for (const [before,after] of [
    ['[^a]:\n','[^山]:\n'],
    ['[^a]:\n\n    首段。\n\n    > 引文。','[^山]:\n\n    首段。\n\n    > 引文。'],
    ['[^a]:\t一行。  \r\n\t下一行。\r\n','[^山]:\t一行。  \r\n\t下一行。\r\n']
  ]) {
    assert.ok(await load(before));
    await click(label);
    await select(2,3);
    assert.ok(await editor('return document.execCommand("insertText",false,"山")'));
    assert.equal(await draft(),after);
    assert.ok(await editor('return e.commit(false)'));
    assert.equal(await run('return a.doc.serialize()'),after);
  }
  assert.ok(await load('[^👩‍💻]: 原文'));
  await click(label);
  await select(2+'👩‍💻'.length);
  await key('Backspace');
  assert.equal(await draft(),'[^]: 原文');
  await type('甲');
  assert.equal(await draft(),'[^甲]: 原文');
  console.log('PASS empty and multiline definitions, native text insertion, whole grapheme deletion');
  const data = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  for (const [token,img] of [
    ['[前文](  <./原 文.md#小节>  "说明"  )',false],
    ["[外链](<https://example.org/1>  '说明' )",false],
    ['[外链](https://example.org/1\n  "说明")',false],
    ['![图]( <./图 片.png>   "说明" )',true],
    ['![图]('+data+'  "说明" )',true]
  ]) {
    const src = '甲'+token+'乙\n';
    assert.ok(await load(src));
    const owner = img ? 'img.mf-img' : 'a.mf-link';
    await click('#write '+owner);
    const group = 'const o=v.querySelector('+encode(owner)+'),g=e.inlineMarkerGroupFor(o);';
    const shown = () => editor(group+'return g?.order.map(k=>k?g.spans[k].textContent:o.textContent).join("")');
    const visible = token.includes(data) ? token.replace(data,data.slice(0,32)+'…') : token;
    assert.equal(await shown(),visible);
    assert.equal(await draft(),src);
    await editor(group+'const n=g.spans.close.firstChild,i=n.data.indexOf("说明");g.spans.close.focus();'+
      's.setBaseAndExtent(n,i+2,n,i);document.execCommand("insertText",false,"新题")');
    assert.equal(await draft(),src.replace('说明','新题'));
    await run('await a.undo()');
    assert.equal(await draft(),src);
    await run('await a.redo()');
    assert.equal(await draft(),src.replace('说明','新题'));
    assert.ok(await editor('return e.commit(false)'));
    assert.equal(await run('return a.doc.serialize()'),src.replace('说明','新题'));
  }
  console.log('PASS direct links and images expose exact target syntax with notes off, including titles around folded image data');
  const f2 = () => run('return !document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"F2",code:"F2",bubbles:true,cancelable:true}))');
  const current = () => editor('const t=e.editTarget()?.ta;return t?._mfBlockSource ? t.value : null');
  const replace = (old,text) => editor('const t=e.editTarget().ta,i=t.value.indexOf('+encode(old)+');'+
    'if(i<0)throw new Error(t.value);t.setSelectionRange(i,i+'+old.length+');return document.execCommand("insertText",false,'+encode(text)+')');
  const alt = selector => run('const n=document.querySelector('+encode(selector)+');n.dispatchEvent(new MouseEvent("click",{altKey:true,detail:1,bubbles:true,cancelable:true}))');
  const context = selector => run('const n=document.querySelector('+encode(selector)+'),rect=n.getBoundingClientRect();'+
    'n.dispatchEvent(new MouseEvent("contextmenu",{button:2,bubbles:true,cancelable:true,clientX:rect.x+15,clientY:rect.y+4}));'+
    'const b=document.querySelector("#ctx-menu [data-act=blockSource]");if(!b.offsetWidth)throw new Error("missing command");b.click()');
  const sample = [
    ['  ##  小题  ###  ','###  ','####  '],
    ['副题\r\n====  ','====','----'],
    ['1) 第一项\r\n2) 第二项','2)','3)'],
    ['* [x] 待办','[x]','[ ]'],
    ['> 引语\r\n> - 说明','> -','> +'],
    ['甲 | 乙\r\n:--- | ---:\r\na | b | 隐藏','---:',':---:'],
    ['~~~js  title\r\nlet a=0;\r\n~~~~','~~~~','~~~~~'],
    ['$$\nx+y\n$$','y','z'],
    ['<div>甲</div>','甲','乙'],
    ['[稿]: <./旧 稿.md> "说明"','旧','新'],
    ['一般文字  \n接下一行','  \n','\\\n'],
    ['![图]('+data+')','图','封面']
  ];
  for (const [i,[raw,old,text]] of sample.entries()) {
    const body = '前文\r\n\r\n'+raw+'\r\n\r\n后文。';
    assert.ok(await load(body));
    const selector = '#write .mf-block[data-idx="2"] > .mf-view';
    if (i===5) await context(selector+' td');
    else if (i%2) await alt(selector);
    else {
      await editor('e.enter(2,{atStart:true})');
      assert.ok(await f2());
    }
    assert.equal(await current(),raw.replace(/\r\n/g,'\n'),'exact block '+i);
    assert.equal(await run('return a.mode==="live" && !a.dirty && !!document.querySelector("#write .mf-block[data-idx=\\"0\\"] p")'),true);
    if (i===5) await shot('table-source');
    assert.ok(await replace(old,text));
    const changed = raw.replace(/\r\n/g,'\n').replace(old,text);
    assert.equal(await current(),changed);
    await run('await a.undo()');
    assert.equal(await current(),raw.replace(/\r\n/g,'\n'));
    await run('await a.redo()');
    assert.equal(await current(),changed);
    assert.ok(await f2());
    assert.equal(await current(),null);
    assert.equal(await run('return a.readDraft()'),body.replace(old,text),'preserve adjacent blocks '+i);
  }
  console.log('PASS in-place source via F2, context menu and Alt+click for '+sample.length+' block spellings');
  assert.ok(await load('上\n\n* * *\n\n下'));
  await click('#write hr.mf-hr');
  assert.equal(await current(),'* * *');
  await replace('* * *','___');
  await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))');
  assert.equal(await run('return a.readDraft()'),'上\n\n* * *\n\n下');
  console.log('PASS direct rule editing and local cancellation');
  const live = file('源码位置.md'), first = '前文。', last = '结尾。';
  const middle = '甲**校读**乙', all = [first,middle,last].join('\r\n\r\n');
  fs.writeFileSync(live,all,{flag:'wx'});
  assert.ok(await run('return await a.openPath('+encode(live)+')'));
  await editor('e.enter(2,{atStart:true});const t=e.activeView().querySelector("strong").firstChild;s.setBaseAndExtent(t,2,t,0);e.updateContext()');
  await f2();
  assert.equal(await current(),middle);
  assert.deepEqual(await editor('const t=e.editTarget().ta;return [t.value.slice(t.selectionStart,t.selectionEnd),t.selectionDirection]'),['校读','backward']);
  assert.ok(await replace('校读','细读'));
  assert.ok(await run('return await a.save()'));
  assert.equal(fs.readFileSync(live,'utf8'),all.replace('校读','细读'));
  assert.equal(await current(),middle.replace('校读','细读'));
  assert.equal(await editor('return e.editTarget().ta.selectionStart'),5);
  await run('await a.setMode("source")');
  assert.deepEqual(await run('const p=a.sourcePane.cm.getCursor();return [p.line,p.ch]'),[2,5]);
  await run('await a.setMode("live")');
  assert.equal(await run('return a.readDraft()'),all.replace('校读','细读'));
  console.log('PASS local source selection and save continuation, CRLF file, caret in document source');
  const editHeading = (role,from,to,value) => editor('const d=v.querySelector(".mf-delimiter-'+role+'"),n=d.firstChild;'+
    's.setBaseAndExtent(n,'+from+',n,'+to+');e.updateContext();return document.execCommand("insertText",false,'+encode(value)+')');
  const atx = '  ##  题目  ###  \r\n';
  assert.ok(await load(atx));
  await editor('e.enter(0,{atStart:true})');
  const syntax = () => editor('return [...v.querySelectorAll(".mf-delimiter")].map(d=>d.textContent)');
  assert.deepEqual(await syntax(),['  ##  ','  ###  ']);
  assert.equal(await draft(),atx);
  assert.ok(await editHeading('headingTail',2,5,'##'));
  assert.equal(await draft(),atx.replace('###','##'));
  assert.ok(await editHeading('heading',2,4,'####'));
  assert.equal(await draft(),'  ####  题目  ##  \r\n');
  assert.ok(await editor('return !!v.querySelector("h4")'));
  await run('await a.undo()');
  assert.equal(await draft(),atx.replace('###','##'));
  await run('await a.undo()');
  assert.equal(await draft(),atx);
  const underlined = '  题目\r\n  ====  \r\n';
  assert.ok(await load(underlined));
  await editor('e.enter(0,{atStart:true})');
  assert.deepEqual(await syntax(),['  ====  ']);
  assert.ok(await editHeading('headingTail',2,6,'---'));
  assert.equal(await draft(),underlined.replace('====','---'));
  assert.ok(await editor('return !!v.querySelector("h2")'));
  assert.ok(await editHeading('headingTail',2,5,'--?'));
  assert.equal(await run('return a.readDraft()'),underlined.replace('====','--?'));
  // An unfinished underline stays editable until the author leaves it.
  // Observing the draft must not itself finish this edit.
  assert.ok(await editor('return e.changed && v.querySelector(".mf-delimiter-headingTail")?.contains(s.focusNode)'));
  assert.ok(await editor('return e.commit(false)'));
  assert.equal(await run('return a.doc.serialize()'),underlined.replace('====','--?'));
  assert.equal(await run('return !!document.querySelector("#write h1,#write h2")'),false);
  console.log('PASS real ATX prefixes and closing hashes, Setext underline, changes of level and unfinished syntax');

  // Target only this offscreen WebContents. No operating-system mouse,
  // keyboard, clipboard, IME settings or focused window is involved.
  const wc = win.webContents, debug = wc.debugger;
  const press = async (keyCode,modifiers=[])=>{
    for (const type of ['keyDown','keyUp']) wc.sendInputEvent({type,keyCode,modifiers});
    await wait(55);
  };
  const paint = () => run('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const point = async (selector,modifiers=[])=>{
    await paint();
    const p = await run('const n=document.querySelector('+encode(selector)+'),r=n.getBoundingClientRect();'+
      'return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}');
    for (const type of ['mouseDown','mouseUp']) {
      wc.sendInputEvent({type,...p,button:'left',clickCount:1,modifiers});
      await wait(35);
    }
  };
  const compose = text => debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  const insert = text => debug.sendCommand('Input.insertText',{text});
  const alone = '[^1]: 一段**注文**。';
  debug.attach('1.3');
  try {
    await debug.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    assert.ok(await load(alone));
    await point(label);
    assert.deepEqual(await editor('return [head?.textContent,head?.contains(s.anchorNode),!!v?.querySelector("strong")]'),['[^1]: ',true,true]);
    await select(3,2);
    await compose('yu');
    await wait(50);
    assert.ok(await editor('return e.composing && a.doc.serialize()==='+encode(alone)));
    await compose('');
    await paint();
    assert.equal(await draft(),alone);
    await select(3,2);
    await compose('yu');
    await insert('雨');
    await paint();
    assert.equal(await draft(),alone.replace('1','雨'));
    await press('Z',['control']);
    assert.equal(await draft(),alone);
    await press('Y',['control']);
    assert.equal(await draft(),alone.replace('1','雨'));
    await press('Enter',['control']);
    assert.equal(await run('return document.querySelector("#write .mf-fn-label").textContent'),'[雨]');
    await point('#write .mf-fn-body strong',['alt']);
    assert.equal(await current(),alone.replace('1','雨'));
    await press('F2');
    assert.equal(await current(),null);
    await press('F2');
    assert.equal(await current(),alone.replace('1','雨'));
    await press('Escape');
    assert.equal(await run('return a.readDraft()'),alone.replace('1','雨'));
    console.log('PASS Chromium click, IME cancellation and replacement, native undo/redo, Alt+click and F2');
  } finally {debug.detach();}
  verifyWindow(win);
};
