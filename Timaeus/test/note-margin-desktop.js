'use strict';
// TIMAEUS_NOTE_MARGINS=1 node test/note-desktop.js
// All input goes to the isolated renderer, never to the operating system.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout:wait} = require('node:timers/promises');
const sample = require('./note-reading-sample');
const encode = JSON.stringify;

module.exports = async function checkMargins({create,file,manager,verifyWindow,display,docs}) {
  const source = '40_旁注/等一场雨.md', pair = '40_旁注/两个谷雨.md';
  const rich = '40_旁注/书写.md';
  const preview = '40_旁注/读札记.md';
  const hidden = '<!-- 私注'+'密'.repeat(65536)+' -->';
  const pieces = {
    ...sample(),
    [preview]:'[留白](./来日.md)、[手稿](./长札.md)、[结尾](./长札.md#末页)。',
    '40_旁注/来日.md':'<!-- 明日再写 -->',
    '40_旁注/长札.md':hidden+'\n\n正文'+hidden+'尾声。\x60<!-- 示例 -->\x60![远景](data:image/png;base64,'+'A'.repeat(1024)+')\n\n'+
      '<div>北岸<!-- 未闭合'+'密'.repeat(65536)+'\n</div>\n\n'+
      '> <div>南岸<!-- 未闭合'+'密'.repeat(65536)+'\n> </div>\n\n'+
      '图版![全幅](data:image/png;base64,'+'A'.repeat(1024*1024)+')\n\n## 末页\n\n仅有一句。',
    [rich]:'甲[诗](  <./春夜喜雨.md#随风潜入夜>   "保留说明"  )乙，[第一处][gift]和[第二处][gift]。\r\n\r\n'+
      '春夜喜雨。忽略 '+String.fromCharCode(96)+'[示例](./春夜喜雨.md)'+String.fromCharCode(96)+' 和 [外网](https://example.org/a.md)。\r\n\r\n'+
      '[gift]: ./父亲的节气簿.md#谷雨-1 "说明"\r\n'
  };
  for (const [name,text] of Object.entries(pieces)) {
    fs.mkdirSync(path.dirname(file(name)),{recursive:true});
    fs.writeFileSync(file(name),text,{flag:'wx'});
  }
  const copy = {...docs,...pieces};
  const times = Object.keys(copy).map(k=>fs.statSync(file(k)).mtimeMs);
  const {run,win,until,shot} = await create();
  const count = (n)=>until('document.querySelectorAll(".margin-entry").length==='+n);
  const load = async (name,n)=>{
    assert.ok(await run('return await a.openPath('+encode(file(name))+')'));
    await run('if(!a.dom.outline.classList.contains("hidden")) a.toggleOutline();a.virt.scrollToIndex(0)');
    if (n!=null) await count(n);
    await wait(110);
  };
  const bounds = display.workArea;
  async function resize(width,height=835) {
    win.setBounds({x:bounds.x+22,y:bounds.y+16,width:Math.min(width,bounds.width-52),height:Math.min(height,bounds.height-40)});
    verifyWindow(win);
    await wait(220);
  }
  const open = async i=>{
    await run('document.querySelectorAll(".margin-entry")['+i+'].click()');
    await until('a._panel?.layer===$("link-reader") && !$("link-reader").querySelector("[aria-busy]")');
    await wait(70);
  };
  const close = async ()=>{
    await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))');
    await until('!a._panel');
  };
  const original = async name=>{
    assert.equal(await run('return a.notes.draft()'),copy[name]);
    assert.equal(await run('return a.dirty'),false);
  };
  async function geometry(narrow) {
    await wait(70);
    const result = await run('const cards=[...document.querySelectorAll(".margin-item:not([hidden])")],'+
      'rect=n=>n.getBoundingClientRect(),s=$("scroller"),r=rect(s),v=rect($("write").querySelector(".mf-block-paragraph .mf-view"));'+
      'return {width:s.clientWidth,rightEdge:r.left+s.clientWidth,excess:s.scrollWidth-s.clientWidth,scroll:s.scrollTop,shift:r.left+s.clientWidth/2-v.left-v.width/2,'+
      'lineRight:v.right,lineBottom:v.bottom,narrow:s.classList.contains("after-note-margin"),'+
      'cards:cards.map(el=>{const b=rect(el),k=q=>el.querySelector(q),mid=q=>{const p=rect(k(q));return p.left+p.width/2};'+
      'const bg=rect(k(".margin-entry"));return {x:b.left,y:b.top,bottom:b.bottom,right:b.right,bgLeft:bg.left,bgRight:bg.right,book:mid(".margin-book"),sign:k(".margin-sign")?mid(".margin-sign"):null,'+
      'column:[".margin-title",".margin-section",".margin-original",".margin-path"].map(k).filter(n=>n?.offsetWidth).map(n=>rect(n).left),'+
      'overflow:[el,...el.querySelectorAll("button,span")].some(n=>n.scrollWidth-n.clientWidth>1)}})}');
    assert.equal(result.narrow,narrow,JSON.stringify(result));
    assert.ok(result.excess<=1,JSON.stringify(result));
    assert.ok(narrow ? Math.abs(result.shift)<1.5 : result.shift>3 && result.shift<9,JSON.stringify(result));
    for (const [i,b] of result.cards.entries()) {
      assert.ok(narrow ? b.y>=result.lineBottom-1 : b.x>=result.lineRight+8,JSON.stringify(result));
      assert.ok(b.right<=result.rightEdge+1 && !b.overflow,JSON.stringify(result));
      if (!narrow) assert.ok(result.rightEdge-b.bgRight>=15.5,
        'leave space before the scrollbar, got '+(result.rightEdge-b.bgRight)+'px');
      assert.ok(Math.abs(b.bgLeft-result.cards[0].x)<.8 && Math.abs(b.bgRight-result.cards[0].right)<.8,
        'short titles and long titles must fill the same column '+JSON.stringify(b));
      assert.ok(!i || b.y>=result.cards[i-1].bottom+7,JSON.stringify(result));
      if (b.sign!=null) assert.ok(Math.abs(b.book-b.sign)<.8,JSON.stringify(b));
      assert.ok(Math.max(...b.column)-Math.min(...b.column)<.8,JSON.stringify(b));
    }
    return result;
  }

  await resize(1240,915);
  await load(source,0);
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('a.notes?.state.phase==="single"');
  assert.equal(await run('return !!document.querySelector(".note-margins")'),false);
  await run('$("note-choose").click()');
  await until('a.notes.state.phase==="ready"');
  await run('a.closeSettings()');
  await count(4);
  await shot('rain');
  const wide = await geometry(false);
  assert.equal(wide.cards.length,4);
  if (wide.width>=1230) {
    assert.ok(wide.cards.every(c=>wide.rightEdge-c.bgRight>=21.5 && c.bgRight-c.bgLeft>=215.5),
      'keep the full title width as well as the right gutter on wide pages');
  }
  console.log('Margin geometry',JSON.stringify({page:wide.width,outer:wide.rightEdge-wide.cards[0].bgRight,
    inner:wide.cards[0].bgLeft-wide.lineRight,column:wide.cards[0].bgRight-wide.cards[0].bgLeft}));
  assert.deepEqual(await run('return [...document.querySelectorAll(".margin-original")].map(n=>n.textContent)'),['嘱咐','落款','铅笔字']);
  assert.deepEqual(await run('return [...document.querySelectorAll(".margin-section")].map(n=>n.textContent)'),
    ['赠语的条件','谷雨','为什么整本书里，只有写到春雨的那一页留着一行铅笔字？','随风潜入夜']);
  assert.equal(await run('return document.querySelectorAll("#write .margin-item").length'),0);
  assert.ok(await run('return !!document.querySelector("#write .mf-fnref") && !!document.querySelector("#write .mf-comment")'));
  assert.deepEqual(await run('return [...document.querySelectorAll(".margin-path:not(:empty):not(#link-reader *)")].map(n=>n.textContent)'),
    ['春天的节气','重读唐诗›页边的字']);
  await original(source);
  console.log('PASS four ordered links and accurate titles beside prose, footnote and comment');
  const start = await run('return [a._trail.length,a.virt.getScrollTop(),a.doc.changeSeq]');
  await open(0);
  await shot('preview');
  assert.equal(manager.getWindows().length,1);
  assert.ok(await run('return $("link-reader").querySelector(".note-text").innerText.includes("赠语的条件")'));
  assert.ok(await run('const p=document.querySelector(".linked-scroll");return p.scrollTop>0&&p.scrollHeight>p.clientHeight'));
  await run('const p=document.querySelector(".linked-scroll");p.scrollTop=p.scrollHeight');
  await wait(70);
  await close();
  assert.deepEqual(await run('return [a._trail.length,a.virt.getScrollTop(),a.doc.changeSeq]'),start);
  await original(source);
  console.log('PASS preview scroll and Escape leave the manuscript, reading history and window count untouched');
  await resize(860);
  await geometry(false);
  await shot('middle');
  await resize(585);
  await shot('compact');
  const small = await geometry(true);
  assert.ok(await run('return document.querySelectorAll("#write .mf-block-paragraph")[1].getBoundingClientRect().top')>small.cards.at(-1).bottom);
  await open(2);
  await shot('compact-preview');
  await close();
  const zoom = win.webContents.getZoomFactor();
  try {
    await resize(560,470);
    win.webContents.setZoomFactor(2);
    await wait(240);
    await count(4);
    await open(2);
    const fit = await run('const layer=$("link-reader"),p=layer.querySelector(".linked-scroll"),'+
      'r=layer.querySelector(".linked-page").getBoundingClientRect(),'+
      'b=layer.querySelector(".linked-close").getBoundingClientRect();'+
      'return {height:p.clientHeight,inside:r.top>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1,'+
      'reachable:!!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest(".linked-close")};');
    assert.ok(fit.height>=90&&fit.inside&&fit.reachable,JSON.stringify(fit));
    await shot('zoom-preview');
    await close();
    await original(source);
    console.log('PASS long linked title leaves space to read and close at double zoom',fit);
  } finally {win.webContents.setZoomFactor(zoom);}
  await resize(1180);
  await geometry(false);
  await run('a.applyTheme("dark")');
  await shot('night');
  await run('a.applyTheme("light");await a.setMode("source")');
  assert.ok(await run('return !document.querySelector(".note-margins")'));
  await original(source);
  await run('await a.setMode("live")');
  await count(4);
  await original(source);
  console.log('PASS narrow after-paragraph layout, dark, source mode, and return to wide');
  await load(pair,3);
  await shot('two-years');
  await open(1);
  assert.ok(await run('return $("link-reader").querySelector(".margin-path").innerText.includes("一九六四年")'));
  assert.ok(await run('return $("link-reader").querySelector(".note-text").innerText.includes("有雨。")'));
  await shot('second-year');
  await close();
  await original(pair);
  console.log('PASS duplicate chapters open on the intended year');
  await load(preview,3);
  const pageText = () => run('return $("link-reader").querySelector(".note-text").textContent.slice(0,200)');
  await open(0);
  assert.equal(await pageText(),'这篇笔记没有可预览的正文。');
  await close();
  await open(1);
  const excerpt = await pageText();
  assert.match(excerpt,/正文尾声。<!-- 示例 -->远景/);
  assert.match(excerpt,/北岸/);
  assert.match(excerpt,/南岸/);
  assert.match(excerpt,/打开原文/);
  assert.doesNotMatch(excerpt,/私注|密|未闭合|base64|AAAA/);
  assert.ok(await run('return !$("link-reader").querySelector(".linked-open").disabled && !$("link-reader").querySelector(".note-text img")'));
  await close();
  await open(2);
  assert.match(await pageText(),/仅有一句。/);
  await close();
  await original(preview);
  console.log('PASS blank and very long linked notes distinguish prose, real comments, code samples and image data');
  await load(rich,3);
  await shot('references');
  await original(rich);
  const manuscript = pieces[rich];
  const clickText = async (selector)=>{
    await run('const n=document.querySelector('+encode(selector)+'),rect=n.getClientRects()[0];'+
      'for(const type of ["mousedown","mouseup","click"]) n.dispatchEvent(new MouseEvent(type,{detail:1,button:0,'+
      'buttons:type==="mousedown"?1:0,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2,'+
      'view:window,bubbles:true,cancelable:true}));');
    await wait(80);
  };
  const markers = () => run('const v=a.editor.activeView(),link=v?.querySelector("a.mf-link");'+
    'const g=a.editor.inlineMarkerGroupFor(link);if(!g)return "";'+
    'return g.order.map(role=>role?g.spans[role].textContent:link.textContent.replace(/\\u200b/g,"")).join("")');
  const raw = manuscript.slice(1,manuscript.indexOf('乙'));
  await clickText('#write a.mf-link');
  assert.ok(await run('return a.editor.rich && !a._panel && !!a.editor.activeView()'));
  assert.equal(await markers(),raw,'the working page must expose all the authored punctuation, spaces and title');
  await original(rich);
  await shot('markers');
  for (const before of [true,false]) {
    await run('const e=a.editor,v=e.activeView(),p=v.querySelector("p");'+
      'getSelection().collapse(p.lastChild,p.lastChild.length);e.updateContext();'+
      'const s='+before+'?p.firstChild:p.querySelector("a").nextSibling;'+
      'getSelection().collapse(s,'+before+'?s.length:0);e.updateContext()');
    assert.equal(await markers(),raw,'adjacent caret, before='+before);
  }
  const select = async (role,part,reverse=false)=>{
    await run('const e=a.editor,v=e.activeView(),g=e.inlineMarkerGroupFor(v.querySelector("a.mf-link"));'+
      'const n=g.spans['+encode(role)+'].firstChild,i=n.data.indexOf('+encode(part)+'),j=i+'+part.length+';'+
      'if(i<0)throw new Error(n.data);getSelection().setBaseAndExtent(n,'+(reverse?'j,n,i':'i,n,j')+');e.updateContext()');
  };
  await select('url','随风潜入夜',true);
  const selection = 'const s=getSelection();return [s.toString(),s.anchorOffset>s.focusOffset,s.anchorNode.parentElement.dataset.mfRole,a.editor.editing]';
  const selected = await run(selection);
  assert.deepEqual(selected,['随风潜入夜',true,'url',0]);
  await open(0);
  await run('const n=$("link-reader").querySelector("p").firstChild;getSelection().setBaseAndExtent(n,0,n,2)');
  await close();
  assert.deepEqual(await run(selection),selected);
  await original(rich);
  await run('document.execCommand("insertText",false,"失效")');
  const missing = manuscript.replace('随风潜入夜','失效');
  assert.equal(await run('return a.notes.draft()'),missing);
  await until('document.querySelector(".margin-entry:disabled")?.textContent.includes("失效")');
  await run('await a.undo()');
  assert.equal(await run('return a.notes.draft()'),manuscript);
  await until('document.querySelector(".margin-entry:enabled .margin-section")?.textContent==="随风潜入夜"');
  await run('await a.redo()');
  assert.equal(await run('return a.notes.draft()'),missing);
  await run('await a.undo()');
  await select('close','保留说明');
  await run('document.execCommand("insertText",false,"新的说明")');
  const retitled = manuscript.replace('保留说明','新的说明');
  assert.equal(await run('return a.notes.draft()'),retitled);
  assert.equal(await markers(),raw.replace('保留说明','新的说明'));
  await run('await a.setMode("source")');
  assert.equal(await run('return a.notes.draft()'),retitled);
  await run('await a.setMode("live");await a.undo()');
  assert.equal(await run('return a.notes.draft()'),manuscript);
  console.log('PASS click, both edges, full target spelling, reversed URL selection through preview, edits to URL and title, undo/redo');
  await run('a.commitActiveEdit();const e=a.editor;const i=Number(document.querySelector("#write .mf-block-refdef").dataset.idx);'+
    'e.enter(i);const t=document.activeElement;if(t.tagName!=="TEXTAREA")throw new Error("Expected the definition source");'+
    'const p=t.value.indexOf("谷雨-1");t.setSelectionRange(p,p+4);document.execCommand("insertText",false,"谷雨");a.commitActiveEdit()');
  assert.equal(await run('return a.notes.draft()'),manuscript.replace('谷雨-1','谷雨'));
  await until('[...document.querySelectorAll(".margin-entry .margin-path")].filter(n=>n.textContent.includes("一九六三年")).length===2');
  await run('await a.undo()');
  assert.equal(await run('return a.notes.draft()'),manuscript);
  await until('[...document.querySelectorAll(".margin-entry .margin-path")].filter(n=>n.textContent.includes("一九六四年")).length===2');
  console.log('PASS shared definition edits and undo move both occurrences, never the definition itself');
  for (const [i,name] of Object.keys(copy).entries()) {
    assert.equal(fs.readFileSync(file(name),'utf8'),copy[name]);
    assert.equal(fs.statSync(file(name)).mtimeMs,times[i]);
  }
  console.log('PASS all fixture bytes and write times unchanged');
  // Make a separate copy. Give the previous release an ordinary paragraph
  // edit. Reading that copy here must require no conversion or repair.
  const oldDir = process.env.TIMAEUS_NOTE_LEGACY || path.join(__dirname,'../release/Timaeus-win32-x64/resources/app');
  if (fs.existsSync(path.join(oldDir,'index.html'))) {
    const old = await create(oldDir);
    const oldFile = file('40_旁注/交给另一位读者.md');
    fs.writeFileSync(oldFile,pieces[source],{flag:'wx'});
    assert.ok(await old.run('return await a.openPath('+encode(oldFile)+')'));
    assert.equal(await old.run('return a.content.querySelectorAll("a.mf-link").length'),4);
    const edited = pieces[source].replace('我最喜欢','不过，我最喜欢');
    assert.ok(await old.run('const p=a.content.querySelectorAll(".mf-block-paragraph")[1];a.editor.enter(+p.dataset.idx,{atStart:true});'+
      'document.execCommand("insertText",false,"不过，");return await a.save()'));
    assert.deepEqual(fs.readFileSync(oldFile),Buffer.from(edited));
    verifyWindow(old.win);
    old.win.destroy();
    await load('40_旁注/交给另一位读者.md',4);
    assert.equal(await run('return a.notes.draft()'),edited);
    assert.deepEqual(fs.readFileSync(oldFile),Buffer.from(edited));
    console.log('PASS plain Markdown edited in v4.0.1 and reopened here, only the intended three characters changed');
  }
};
