/* Invoked by TIMAEUS_NOTE_FIELDS=1 node test/note-desktop.js.
 * All clipboard payloads are synthetic and all saves target the test profile. */
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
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
  assert.equal(await run('return a.serialize()'),'[^a]甲乙\n');
  assert.equal(await run('return !!document.querySelector(".mf-footnote-def")'),false);

  assert.ok(await load(short));
  await click(label);
  await select(1);
  await key('Delete');
  assert.equal(await draft(),'[a]:甲乙\n');
  await key('Escape');
  assert.equal(await run('return a.serialize()'),short);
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
  assert.equal(await run('return a.serialize()'),'[^雨]:起甲乙\n');
  console.log('PASS keyboard boundary, incomplete delimiters, cancellation, literal cut and paste, body edit with no padding');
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
    assert.equal(await run('return a.serialize()'),after);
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
    assert.equal(await run('return a.serialize()'),src.replace('说明','新题'));
  }
  console.log('PASS direct links and images expose exact target syntax with notes off, including titles around folded image data');
  verifyWindow(win);
};
