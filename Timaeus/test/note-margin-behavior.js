'use strict';
// TIMAEUS_NOTE_BEHAVIOR=1 node test/note-desktop.js. Only temporary notes,
// in an isolated profile. No native input or system clipboard access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout:wait} = require('node:timers/promises');
const encode = JSON.stringify;

module.exports = async function checkBehavior({create,file,manager,verifyWindow,display}) {
  const root = '50_阅读/';
  const source = root+'手记.md', target = root+'原典.md', many = root+'长卷.md', batch = root+'校勘.md';
  const line = '看[同上](./原典.md#细雨)和[同上](./春日.md)，这里还有[《原典》](./原典.md)。';
  const refs = root+'标签手记.md';
  const comments = root+'夹注手记.md';
  const labels = root+'图文手记.md';
  const landingPage = root+'再读.md';
  const pieces = {
    [landingPage]:'重读[末节](./雨.md#初版-1)。',
    [root+'雨.md']:['# 雨','## 初版','第一处。','## 初版','第二处。'].join('\r\n\r\n'),
    [labels]:'[由 **$x$** 求解](./原典.md)和[用 $x^2$](./春日.md)，[$x$](./x.md)，'+
      '[南  \r\n岸](./春日.md)和[参![水尺](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)](./原典.md)。',
    [root+'x.md']:'# x\n\n记作变量。',
    [comments]:'可见 [岸<!-- 私甲 -->边](./原典.md) <!-- 私乙\r\n私丙 --> 尾文 [舟](./春日.md)\r\n\r\n'+
      '<!-- 私丁\r\n\r\n私戊 --> 另读 [霁](./原典.md) <!-- 私己 [藏](./春日.md)',
    [refs]:'见[甲]。\n\n[甲]: ./原典.md#细雨\n[乙]: ./春日.md',
    [source]:[line,'原典、春日、细雨。这里提到了书名。[^1]',
      '正文只有这些。另见 [不存在](./失落.md)、[站外](https://example.invalid/网页.md)、[本文](./手记.md) 和 '+String.fromCharCode(96)+'[示例](./原典.md)'+String.fromCharCode(96)+'。',
      '[^1]: 脚注原文有 **自己的位置**。'].join('\n\n'),
    [target]:['# 原典','## 入春','### 细雨','天色 **渐明**。','[参读][例]。','![示意图](https://example.invalid/远处.png)',
      '<img src="https://example.invalid/图片.jpg" onerror="window.fromOther=true">','- [x] 勘误','[例]: ./春日.md'].join('\n\n'),
    [root+'春日.md']:'# 春日\n\n继续读下去。',
    [many]:Array.from({length:900},(_,i)=>'第'+i+'段，重读[春雨'+i+'](./原典.md#细雨)。').join('\n\n'),
    [batch]:Array.from({length:145},(_,i)=>'[节'+i+'](./长歌.md#重读-'+i+')').join('，'),
    [root+'长歌.md']:Array.from({length:145},(_,i)=>'## 重读 '+i+'\n\n第'+i+'页。').join('\n\n')
  };
  fs.mkdirSync(path.dirname(file(source)),{recursive:true});
  for (const [key,body] of Object.entries(pieces)) fs.writeFileSync(file(key),body,{flag:'wx'});
  const {run,win,until,shot} = await create();
  const requests = [];
  win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{
    requests.push(d.url);
    cb({cancel:true});
  });
  async function resize(width) {
    const b = display.workArea;
    win.setBounds({x:b.x+18,y:b.y+18,width:Math.min(width,b.width-44),height:Math.min(875,b.height-48)});
    verifyWindow(win);
    await wait(250);
  }
  const cards = 'document.querySelectorAll(".margin-entry")';
  const paint = ()=>run('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const load = async (name,n)=>{
    assert.ok(await run('return await a.openPath('+encode(file(name))+')'));
    await run('if(!a.dom.outline.classList.contains("hidden")) a.toggleOutline();a.virt.scrollToIndex(0)');
    if (n!=null) await until(cards+'.length==='+n);
    await wait(160);
  };
  const dismiss = async ()=>{
    await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))');
    await until('!a._panel');
  };
  const scrollStats = async ()=>run([
    'const s=$("scroller"), frame=s.getBoundingClientRect(), range=a.virt.visibleRange(),',
    'items=[...document.querySelectorAll(".margin-item:not([hidden])")],',
    'links=[...$("write").querySelectorAll("a.mf-link")], rows=items.map((el,i)=>{',
    'const b=el.getBoundingClientRect(),link=links[i],r=link?.getBoundingClientRect(),text=el.querySelector(".margin-original");',
    'return {label:link?.textContent,source:text?.textContent,top:b.top,bottom:b.bottom,origin:r?.top,visible:b.bottom>=frame.top && b.top<=frame.bottom}});',
    'const gaps=rows.slice(1).map((r,i)=>r.top-rows[i].bottom);',
    'return {range,count:items.length,links:links.length,scroll:Math.round(s.scrollTop),extra:s.scrollWidth-s.clientWidth,',
    'mismatch:rows.filter(r=>r.label!==r.source).length,first:rows.find(r=>r.visible)?.source,last:rows.filter(r=>r.visible).at(-1)?.source,',
    'minGap:Math.floor(Math.min(...gaps)),maxLag:Math.round(Math.max(...rows.map(r=>r.top-r.origin))),',
    'space:[...$("write").querySelectorAll(".mf-block")].filter(n=>n.style.getPropertyValue("--note-after")).length};'
  ].join(''));
  await resize(1190);
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('a.notes?.state.phase==="single"');
  await run('$("note-choose").click()');
  await until('a.notes?.state.phase==="ready"');
  await run('a.closeSettings()');
  await load(comments,3);
  const marginText=await run('return [...document.querySelectorAll(".margin-entry")].map(b=>b.getAttribute("aria-label")).join(" ")');
  await run('a.showSidebarTab("relations")');
  await until('$("note-relations").querySelectorAll("[data-kind=outgoing] .note-use").length===3','three public links');
  const contexts=await run('return [...$("note-relations").querySelectorAll("[data-kind=outgoing] .note-use")].map(n=>n.textContent).join(" ")');
  for(const text of [marginText,contexts]){
    assert.doesNotMatch(text,/私|藏|<!--|-->/);
    assert.match(text,/岸边/);
    assert.match(text,/舟/);
    assert.match(text,/霁/);
  }
  assert.match(contexts,/尾文/);
  assert.equal(await run('return a.readDraft()'),pieces[comments]);
  console.log('PASS comment text stays out of note margins and relationship excerpts');
  // A KaTeX formula has a visual, a MathML and a source representation.
  // The cue and its accessible name should read it only once.
  await load(labels,5);
  for (const math of [true,false,true]) {
    if ((await run('return a.settings.math'))!==math) {
      await run('a.setExtensions({math:'+math+'});await a._settingsWrite');
      await paint();
      await until('a.notes?.state.phase==="ready" && '+cards+'.length===5');
    }
    const result = await run('const links=[...$("write").querySelectorAll("a.mf-link")];'+
      'return {math:links.filter(l=>l.querySelector(".katex")).length,'+
      'alt:links.at(-1).querySelector("img").alt,br:!!links[3].querySelector("br"),'+
      'rows:[...document.querySelectorAll(".margin-item")].map(i=>['+
      'i.querySelector(".margin-origin:not([hidden]) .margin-original")?.textContent || "",'+
      'i.querySelector("button").getAttribute("aria-label")]),text:a.readDraft(),dirty:a.dirty}');
    assert.deepEqual(result,{math:math?3:0,alt:'水尺',br:true,text:pieces[labels],dirty:false,rows:[
      math?['由 x 求解','由 x 求解，预览《原典》']:['由 $x$ 求解','由 $x$ 求解，预览《原典》'],
      math?['用 x^2','用 x^2，预览《春日》']:['用 $x^2$','用 $x^2$，预览《春日》'],
      math?['','预览《x》']:['$x$','$x$，预览《x》'],
      ['南 岸','南 岸，预览《春日》'],['参水尺','参水尺，预览《原典》']
    ]});
  }
  console.log('PASS math, breaks, images and same-title cues agree with accessible names and preserve the links');
  // In a shorthand the caption can change while the target stays put.
  // A missing definition must immediately retire the old preview.
  await load(refs,1);
  const targetTitle = 'document.querySelector(".margin-title")?.textContent';
  const edit = async (field,text)=>run('return ('+((field,text)=>{
    const e=window.__app.editor;
    if (!e.activeView()) e.enter(0);
    const v=e.activeView(), link=v.querySelector('a.mf-link');
    v.focus({preventScroll:true});
    e.updateInlineMarkers(v,[link]);
    const node=(field?e.inlineMarkerGroupFor(link).spans.ref:link).firstChild;
    getSelection().setBaseAndExtent(node,node.length,node,0);
    e.endTypingGroup();e.syncRichHistoryCaret(v);
    return document.execCommand('insertText',false,text);
  })+')('+field+','+encode(text)+')');
  assert.ok(await edit(false,'舟'));
  await until('document.querySelector(".margin-original")?.textContent==="舟" && '+targetTitle+'==="原典"');
  assert.equal(await run('return a.readDraft()'),pieces[refs].replace('[甲]','[舟][甲]'));
  assert.ok(await edit(true,'未定'));
  await until(cards+'.length===0');
  assert.ok(await edit(true,'乙'));
  await until(targetTitle+'==="春日"');
  await run(cards+'[0].click()');
  await until('$("link-reader").querySelector(".note-text")?.textContent.includes("继续读下去。")');
  await dismiss();
  await run('a.undo()');
  await until(cards+'.length===0');
  await run('a.undo()');
  await until(targetTitle+'==="原典"');
  await run('a.undo()');
  assert.equal(await run('return a.readDraft()'),pieces[refs]);
  assert.equal(fs.readFileSync(file(refs),'utf8'),pieces[refs]);
  console.log('PASS live shorthand, explicit reference, missing, preview and undo share the same definition');
  await load(many);
  await until(cards+'.length>5');
  for (const i of [0,812,848,1798,0]) {
    await run('a.virt.scrollToIndex('+i+')');
    await paint();
    await paint();
    if (!i) await shot('dense');
    const t = await scrollStats();
    console.log('DENSE',i,JSON.stringify(t));
    await paint();
    assert.deepEqual(await scrollStats(),t);
    assert.equal(t.extra,0);
    assert.equal(t.mismatch,0);
    assert.equal(t.links,t.count);
    assert.ok(t.count>0 && t.count<85);
    assert.ok(t.minGap>=10 && Math.abs(t.maxLag)<4);
    assert.ok(await run('const row=a.virt.nodes.get('+i+')?.querySelector("a.mf-link")?.getBoundingClientRect(),box=$("scroller").getBoundingClientRect();return row && row.top>=box.top-1 && row.bottom<=box.bottom+1'),'requested paragraph '+i+' is visible');
  }
  await load(source,3);
  await shot('same-word');
  assert.equal(await run('return a.notes.draft()'),pieces[source]);
  const projection = await run('const v=$("write").querySelector(".mf-block-paragraph .mf-view"),r=new Range(); r.selectNodeContents(v);'+
    'return {copy:a.editor.markdownFromSelectionRange(r,{...a.renderOpts(),hadNewline:false}),html:a.buildExportHtml()}');
  assert.equal(projection.copy,line);
  assert.doesNotMatch(projection.html,/margin-entry|link-reader|note-margins|小节待核对|§|入春/);
  assert.match(projection.html,/脚注原文/);
  assert.equal(await run('return document.querySelectorAll(".margin-origin:not([hidden])").length'),2);
  assert.deepEqual(await run('return [...document.querySelectorAll(".margin-original")].map(n=>n.dataset.ordinal)'),['1','2']);
  await run('await a.readNote("1")');
  assert.ok(await run('return a._panel?.layer===a.dom.noteReader && a.dom.noteReader.querySelector(".note-text strong")?.textContent==="自己的位置"'));
  await shot('footnote');
  await dismiss();
  await run('const l=$("write").querySelector("a.mf-link");l.focus({preventScroll:true});'+
    'l.dispatchEvent(new KeyboardEvent("keydown",{key:" ",bubbles:true,cancelable:true}))');
  await until('a._panel?.layer===$("link-reader") && !$("link-reader").querySelector("[aria-busy]")');
  const passive = await run('const v=$("link-reader").querySelector(".note-text");return {text:v.textContent,live:!!v.querySelector("img,script,iframe,a,input,button,[id],[contenteditable],[onclick],[onerror]"),injected:!!window.fromOther}');
  assert.match(passive.text,/天色 渐明/);
  assert.match(passive.text,/示意图/);
  assert.ok(!passive.live && !passive.injected);
  assert.deepEqual(requests,[]);
  await shot('keyboard');
  assert.deepEqual(requests,[]);
  await run('$("link-reader").querySelector(".linked-open").click()');
  await until('a.filePath==='+encode(file(target)));
  assert.equal(manager.getWindows().length,1);
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",altKey:true,bubbles:true,cancelable:true}))');
  await until('a.filePath==='+encode(file(source))+' && '+cards+'.length===3');
  // The explicit full-document open is allowed to try its own images. The
  // test interceptor has refused them without any network access.
  assert.ok(requests.every(url=>url.startsWith('https://example.invalid/')));
  requests.length = 0;
  console.log('PASS explicit links only, selection/export, separate footnote, keyboard, inert preview, open and return');
  // Check an actual landing, not merely whether the words occur somewhere
  // in the scrollable preview. The two headings are deliberately identical.
  const reader='$("link-reader").querySelector(".linked-scroll")';
  const expectAtTop=async (tag,number,label)=>{
    await paint();
    const landing=await run('const v='+reader+',h=[...v.querySelectorAll('+encode(tag)+')].filter(x=>x.textContent==='+encode(label)+')['+number+'];'+
      'return h&&[h.textContent,h.getBoundingClientRect().top-v.getBoundingClientRect().top-v.clientTop]');
    assert.equal(landing?.[0],label);
    assert.ok(Math.abs(landing[1])<=1,'first line of '+label+' at '+landing[1]);
  };
  await load(landingPage,1);
  await run(cards+'[0].click()');
  await until(reader+'.querySelector(".note-text")?.textContent.includes("第二处。")');
  await expectAtTop('h2',1,'初版');
  await resize(605);
  await expectAtTop('h2',1,'初版');
  await run(reader+'.scrollTop=0');
  await paint();
  await resize(1190);
  await expectAtTop('h1',0,'雨');
  await dismiss();
  assert.equal(await run('return a.notes.draft()'),pieces[landingPage]);
  console.log('PASS repeated chapter in a short note, retained across resize until the reader scrolls away');
  await load(batch,145);
  assert.equal(await run('return '+cards+'[144].querySelector(".margin-section")?.textContent'),'重读 144');
  await run('const s=$("scroller");s.scrollTop=s.scrollHeight');
  await wait(190);
  const bottom = await scrollStats();
  console.log('BATCH',JSON.stringify(bottom));
  assert.equal(bottom.last,'节144');
  assert.ok(bottom.minGap>8 && !bottom.mismatch);
  await run(cards+'[144].click()');
  await until('$("link-reader").querySelector(".note-text")?.textContent.includes("第144页。")');
  await expectAtTop('h2',0,'重读 144');
  await dismiss();
  await run(cards+'[42].click()');
  await until(reader+'.querySelector(".note-text")?.textContent.includes("第42页。")');
  await expectAtTop('h2',0,'重读 42');
  await run(reader+'.dispatchEvent(new KeyboardEvent("keydown",{key:"End",bubbles:true,cancelable:true}))');
  await paint();
  const atEnd=async()=>{
    const bottom=await run('const v='+reader+';return [v.textContent.includes("第144页。"),v.scrollHeight-v.scrollTop-v.clientHeight]');
    assert.ok(bottom[0]&&Math.abs(bottom[1])<=1,'read to the end '+bottom);
  };
  await atEnd();
  await resize(605);
  await atEnd();
  await dismiss();
  await resize(1190);
  console.log('PASS one paragraph, 145 distinct destinations, middle, last section and End after resize');
  // The document can change independently of this window and its sidebar.
  await load(source,3);
  const header = 'document.querySelector(".note-margins .margin-path")?.textContent';
  assert.equal(await run('return '+header),'入春');
  fs.writeFileSync(file(target),pieces[target].replace('入春','仲春'));
  await until(header+'==="仲春"');
  fs.writeFileSync(file(target),pieces[target].replace('细雨','骤雨'));
  await until(cards+'[0]?.disabled && '+cards+'[0].textContent.includes("小节待核对")');
  await run(cards+'[0].click()');
  assert.ok(!await run('return !!a._panel'));
  fs.renameSync(file(target),file(root+'改名的原典.md'));
  await until(cards+'.length===1 && '+cards+'[0].textContent.includes("春日")');
  assert.equal(await run('return a.notes.draft()'),pieces[source]);
  fs.renameSync(file(root+'改名的原典.md'),file(target));
  fs.writeFileSync(file(target),pieces[target]);
  await until(cards+'.length===3 && '+header+'==="入春"');
  console.log('PASS parent changed, missing section, rename and restore without touching inbound links');
  const other = await create();
  await other.until('a.notes?.state.phase==="ready"');
  assert.ok(await other.run('return await a.openPath('+encode(file(root+'春日.md'))+')'));
  assert.ok(await other.run('a.editor.enter(2,{atStart:true});return document.execCommand("insertText",false,"未保存的字")'));
  await other.until('a.dirty');
  await wait(300);
  await run(cards+'[1].click()');
  await until('!$("link-reader").querySelector(".linked-notice").hidden && !$("link-reader").querySelector("[aria-busy]")');
  const savedText = await run('return $("link-reader").querySelector(".note-text").textContent');
  assert.match(savedText,/继续读下去/);
  assert.doesNotMatch(savedText,/未保存的字/);
  await dismiss();
  verifyWindow(other.win);
  other.win.destroy();
  console.log('PASS separate window has an unsaved draft, explicit warning and saved preview');

  // Hold a real IPC response until the reader, source view or library has
  // gone away. Delivering the old result must not recreate any UI or edits.
  const hold = async op=>run('const n=a.notes, request=n.request.bind(n);window.resumeNote=null;'+
    'n.request=async (kind,...args)=>{const value=await request(kind,...args);'+
    'if(kind==='+encode(op)+'){n.request=request;await new Promise(r=>window.resumeNote=r)}return value}');
  await hold('readNote');
  await run(cards+'[0].click()');
  await until('!!window.resumeNote');
  await dismiss();
  await run('window.resumeNote()');
  await paint();
  assert.ok(await run('return !a._panel && !$("link-reader").querySelector(".note-text").textContent'));
  await run('await a.setMode("source")');
  await hold('captions');
  await run('await a.setMode("live")');
  await until('!!window.resumeNote');
  await run('await a.setMode("source");window.resumeNote()');
  await paint();
  assert.ok(await run('return !document.querySelector(".note-margins")'));
  await run('await a.setMode("live")');
  await until(cards+'.length===3');
  await run('await a.notes.request("pause")');
  await until('a.notes.state.phase==="paused" && !document.querySelector(".note-margins")');
  await run('await a.notes.request("rebuild")');
  await until('a.notes.state.phase==="ready" && '+cards+'.length===3');
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('!a.notes && !document.querySelector(".note-margins") && !$("scroller").classList.contains("with-note-margin")');
  await run('a.closeSettings()');
  assert.ok(await run('return !a.dirty && !$("write").querySelector("[style*=note-after]") && !a.virt.overscanBefore'));
  assert.equal(await run('return a.doc.serialize()'),pieces[source]);
  console.log('PASS late replies discarded on close and mode change, clean pause, rebuild and disable');
  assert.deepEqual(requests,[]);
  for (const [key,body] of Object.entries(pieces)) assert.equal(fs.readFileSync(file(key),'utf8'),body);
};
