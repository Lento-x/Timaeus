'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
globalThis.PF={isElectron:false};
// The index worker loads note-links alone. Capture its results before the
// application or its block renderer could install any additional helpers.
const links=require('../js/note-links');
const image='甲![a\\](other)](right.png)尾';
const label='甲a](other)尾';
const manuscript='# '+image+' ###\r\n\r\n## a_b_c\n\n## abc\n\n## 同名\n\n## 同名\n';
const indexed=links.analyze(manuscript,{},true).headings;
const {MF}=globalThis;
require('../js/render');
require('../js/height-map');
require('../js/app');
globalThis.window=globalThis;
require('../js/app-associations');
require('../js/app-note-navigation');
globalThis.document={documentElement:{}};
globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
globalThis.getSelection=()=>({});

const samples=[
  [image,label],
  ['甲[![城门[左]](图.png)](外层.md)尾','甲城门[左]尾'],
  ['甲[含\\](内)](外)尾','甲含](内)尾'],
  ['甲![a__b**__](右.png)尾','甲a__b**__尾'],
  ['![D:\\图\\原稿_2](贴.png)','D:\\图\\原稿_2'],
  ['a__b__c 与 _强调_','a__b__c 与 强调'],
  ['a___强调___b','a强调b'],
  ['甲\\_乙\\*丙\\~丁','甲_乙*丙~丁'],
  ['甲\x60a_b*[x](url)\x60尾','甲a_b*[x](url)尾'],
  ['**原字** [跳转](file.md) 与 &amp;','原字 跳转 与 &'],
  ['甲 ![待补][id] 乙','甲 ![待补][id] 乙'],
  ['![](图.png)','']
];
for(const [body,expected] of samples)test('heading text follows visible inline spelling: '+body,()=>{
  for(const source of ['# '+body+' ###\r\n',body+'\r\n=====\r\n']){
    const d=new MF.DocumentModel();d.load(source);
    const h=MF.outline.headings(d)[0],b=d.getBlock(h.idx);
    assert.equal(b.text,expected);
    assert.equal(h.text,expected);
    assert.equal(MF.blockToPlainText(d.li,b,{}).replace(/\s+/g,' ').trim(),expected);
    assert.equal(links.analyze(source).headings[0].text,expected);
    assert.equal(d.serialize(),source);
    assert.equal(d.undoStack.length,0);
  }
});

test('worker labels and note suffixes agree with the document outline',()=>{
  const d=new MF.DocumentModel();d.load(manuscript);
  const expected=[[label,'甲aother尾'],['a_b_c','a_b_c'],['abc','abc'],['同名','同名'],['同名','同名-1']];
  for(const items of [indexed,links.analyze(manuscript).headings,links.headingTable(MF.outline.headings(d))]){
    assert.deepEqual(items.map(h=>[h.text,h.slug]),expected);
    assert.equal(links.heading(items,'abc'),items[2]);
    assert.equal(links.heading(items,'同名-1'),items[4]);
  }
});

test('plain identifiers need no inline rendering and only a formatted heading calls it',()=>{
  const render=MF.inline.render;
  let calls=0;
  MF.inline.render=(...args)=>{calls++;return render(...args);};
  try{
    const d=new MF.DocumentModel();
    d.load('# 文稿 2026\n\n## item_4_version\n\n## A__b_C\n\n');
    assert.deepEqual(MF.outline.headings(d).map(h=>h.text),['文稿 2026','item_4_version','A__b_C']);
    assert.equal(calls,0);
    d.load('# '+image+'\n');
    assert.equal(calls,1);
    MF.outline.headings(d);
    MF.outline.headings(d);
    assert.equal(calls,1);
  }finally{MF.inline.render=render;}
});

function appFor(text){
  const a=new MF.App();
  a.doc.load(text);
  a.outline=MF.outline.headings(a.doc);
  a.dom={scroller:{focus(){}},back:{classList:{toggle(){}}},content:{contains:()=>false}};
  a.content=a.dom.content;
  a.editor={clearDocSelection(){},isEditing:()=>false};
  a.virt={scrollToIndex(i){a.landed=i;}};
  a.toast=msg=>{a.message=msg;};
  a.beginNavigation=()=>({});
  a.rememberOrigin=()=>{};
  a.renderOpts=()=>({noteLinks:!!a.settings.noteLinks});
  return a;
}
test('ordinary anchor selection distinguishes a_b_c from abc and keeps the first repeated name',()=>{
  const a=appFor(manuscript);
  for(const [fragment,slot] of [['abc',2],['a_b_c',1],[label,0],['同名',3]]){
    assert.ok(a.scrollToAnchor(encodeURIComponent(fragment)));
    assert.equal(a.landed,a.outline[slot].idx,fragment);
  }
  assert.equal(a.scrollToAnchor('同名-1'),false);
  assert.equal(a.doc.serialize(),manuscript);
});

test('local note navigation retains its own numbered anchor rule in both reading modes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const mode of ['live','source']){
    const a=appFor(manuscript);
    a.mode=mode;
    a.sourcePane={active:mode==='source',commit:()=>true,cm:{addLineClass:()=>null},
      goto(line){a.landed=a.doc.sourceLines.indexAt(line);}};
    const notes=a.notes={app:a};
    const nav=MF.noteNavigation(notes);
    for(const [fragment,slot] of [['abc',2],['a_b_c',1],['甲aother尾',0],['同名',3],['同名-1',4]]){
      assert.ok(await nav.go({fragment}),a.message || fragment);
      assert.equal(a.landed,a.outline[slot].idx,fragment);
    }
    nav.dispose();
    assert.equal(a.doc.serialize(),manuscript);
  }
});

test('export resolves literal underscores and assigns duplicate suffixes only with notes enabled',()=>{
  const source=manuscript+'\n[one](#abc) [two](#a_b_c) [three](#同名) [four](#同名-1)\n';
  const a=appFor(source);
  for(const mode of [false,true]){
    a.settings.noteLinks=mode;
    const html=a.buildExportHtml();
    const hrefs=Array.from(html.matchAll(/<a [^>]*href="([^"]*)"/g),m=>m[1]);
    const id=n=>'#h-'+a.outline[n].id;
    assert.deepEqual(hrefs,[id(2),id(1),id(3),mode?id(4):'#同名-1']);
  }
  assert.equal(a.doc.serialize(),source);
});

test('rename, undo and redo reuse parsed titles without re-rendering every outline row',()=>{
  const d=new MF.DocumentModel();d.load(manuscript);
  const out=MF.outline.headings(d);
  const check=(r,expected)=>{
    assert.ok(MF.outline.update(out,d,r));
    assert.equal(out[1].text,expected);
    assert.equal(MF.outline.headings(d)[1].text,expected);
  };
  check(d.applyEdit(out[1].idx,'## '+image+'\n'),label);
  check(d.undo(),'a_b_c');
  check(d.redo(),label);
  d.undo();
  assert.equal(d.serialize(),manuscript);
  const render=MF.inline.render;
  try{
    let calls=0;
    MF.inline.render=(...args)=>{calls++;return render(...args);};
    for(let i=0;i<3;i++)links.headingTable(MF.outline.headings(d));
    assert.equal(calls,0);
  }finally{MF.inline.render=render;}
});


const referenced='# **[小船][甲]** ###\r\n\r\n![江_岸][  甲 ]\n=====\n\n## [远帆][]\n\n### [远帆]\n\n'+
  '## [示例][未定]\n\n## \x60[示例][甲]\x60\n\n[甲]: a.md "题名"\n[远帆]: b.md\n\n[跳转](#江_岸)';
const displayed=['小船','江_岸','远帆','远帆','[示例][未定]','[示例][甲]'];
test('headings, note lookup, local links and export can read definitions written below the title',()=>{
  const a=appFor(referenced);
  for(const only of [true,false]){
    const titles=links.analyze(referenced,{},only).headings;
    assert.deepEqual(titles.map(h=>h.text),displayed);
    assert.equal(links.heading(titles,'远帆-1').line,7);
    assert.equal(links.heading(titles,'江_岸').line,2);
  }
  assert.deepEqual(a.outline.map(h=>h.text),displayed);
  assert.ok(a.scrollToAnchor('江_岸'));
  assert.equal(a.landed,a.outline[1].idx);
  assert.ok(a.buildExportHtml().includes('href="#h-'+a.outline[1].id+'"'));
  assert.equal(a.doc.serialize(),referenced);
});
test('adding, losing and undoing a definition relabels only dependent chapters',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const a=appFor(referenced),d=a.doc;
  a.updateTitle=a.updateStatus=a.scheduleCounts=()=>{};
  a.buildOutline=out=>{a._olT=null;a.outline=out||MF.outline.headings(d);};
  const changed=['[小船][甲]','![江_岸][ 甲 ]','远帆','远帆','示例','[示例][甲]'];
  const verify=(receipt,want,index)=>{
    a.reportEdit(receipt);
    assert.ok(a._olT,'a changed reference should schedule new labels');
    assert.ok(a.scrollToAnchor(want[index]));
    assert.equal(a.landed,a.outline[index].idx);
    t.mock.timers.tick(41);
    assert.deepEqual(a.outline.map(h=>h.text),want);
    assert.deepEqual(links.analyze(d.serialize(),{},true).headings.map(h=>h.text),want);
  };
  verify(d.applyEdit(d.blocks.findIndex(b=>b.type==='refdef'),'[未定]: a.md "题名"\n'),changed,4);
  verify(d.undo(),displayed,0);
  verify(d.redo(),changed,4);
  verify(d.undo(),displayed,1);
  assert.equal(d.serialize(),referenced);
});
