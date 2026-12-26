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
  const rich = '40_旁注/书写.md', many = '40_旁注/长卷.md';
  const pieces = {
    ...sample(),
    [rich]:'甲[诗](  <./春夜喜雨.md#随风潜入夜>   "保留说明"  )乙，[第一处][gift]和[第二处][gift]。\r\n\r\n'+
      '春夜喜雨。忽略 '+String.fromCharCode(96)+'[示例](./春夜喜雨.md)'+String.fromCharCode(96)+' 和 [外网](https://example.org/a.md)。\r\n\r\n'+
      '[gift]: ./父亲的节气簿.md#谷雨-1 "说明"\r\n',
    [many]:Array.from({length:900},(_,i)=>'第'+i+'段，重读[这首诗](./春夜喜雨.md#随风潜入夜)。').join('\n\n')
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
      'return {fullWidth:s.clientWidth,excess:s.scrollWidth-s.clientWidth,scroll:s.scrollTop,shift:r.left+s.clientWidth/2-v.left-v.width/2,'+
      'lineRight:v.right,lineBottom:v.bottom,narrow:s.classList.contains("after-note-margin"),'+
      'cards:cards.map(el=>{const b=rect(el),k=q=>el.querySelector(q),mid=q=>{const p=rect(k(q));return p.left+p.width/2};'+
      'return {x:b.left,y:b.top,bottom:b.bottom,right:b.right,book:mid(".margin-book"),sign:k(".margin-sign")?mid(".margin-sign"):null,'+
      'column:[".margin-title",".margin-section",".margin-original",".margin-path"].map(k).filter(n=>n?.offsetWidth).map(n=>rect(n).left),'+
      'overflow:[el,...el.querySelectorAll("button,span")].some(n=>n.scrollWidth-n.clientWidth>1)}})}');
    assert.equal(result.narrow,narrow,JSON.stringify(result));
    assert.ok(result.excess<=1,JSON.stringify(result));
    assert.ok(narrow ? Math.abs(result.shift)<1.5 : result.shift>3 && result.shift<9,JSON.stringify(result));
    for (const [i,b] of result.cards.entries()) {
      assert.ok(narrow ? b.y>=result.lineBottom-1 : b.x>=result.lineRight+8,JSON.stringify(result));
      assert.ok(b.right<=result.fullWidth+1 && !b.overflow,JSON.stringify(result));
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
  await geometry(false);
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
  await load(rich,3);
  await shot('references');
  await original(rich);
  for (const [i,name] of Object.keys(copy).entries()) {
    assert.equal(fs.readFileSync(file(name),'utf8'),copy[name]);
    assert.equal(fs.statSync(file(name)).mtimeMs,times[i]);
  }
  console.log('PASS all fixture bytes and write times unchanged');
};
