'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
globalThis.PF={isElectron:false};
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/app.js');
require('../js/source-pane.js');
const {MF}=globalThis;
globalThis.getSelection=()=>({});
globalThis.CodeMirror={cmpPos:(a,b)=>a.line-b.line || a.ch-b.ch};
const chapter=i=>'## 同名\r\n\r\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
const manuscript=Array.from({length:98},(_,i)=>chapter(i)).join('')+'# 尾声\n\n结句。\n';
const extra=Array.from({length:13},(_,i)=>chapter('增'+i)).join('');

function fixture(mode='source') {
  const a=new MF.App(),d=a.doc;
  d.load(manuscript);
  const block=d.blocks.findIndex(b=>MF.blockText(d.li,b).startsWith('舟人编号96。'));
  const id=d.getBlock(block).id, line=d.sourceLineOf(block);
  let selected=[{anchor:{line,ch:6},head:{line,ch:2}}], visible=block, aligned, focus;
  const getCursor=()=>selected[0].head;
  const pane=a.sourcePane=Object.assign(Object.create(MF.SourcePane.prototype),{
    app:a,cm:{
      getCursor,listSelections:()=>selected,setSelections:s=>{selected=s;},
      setCursor:(line,ch)=>{selected=[{anchor:{line,ch},head:{line,ch}}];},
      getScrollInfo:()=>({top:100,height:1000,clientHeight:300}),
      cursorCoords:()=>({top:150,bottom:175}),lastLine:()=>d.totalSourceLines()-1,
      heightAtLine:i=>i*24,scrollIntoView(){},scrollTo(){},focus(){focus='source';}
    },align(){}
  });
  a.mode=mode;
  a.dom={back:{classList:{remove(){},toggle(){}}},content:{contains:()=>false},
    scroller:{focus(){focus='live';}}};
  a.virt={getScrollTop:()=>visible*24,maxScrollTop:()=>(d.blockCount()-10)*24,count:()=>d.blockCount(),
    currentLine:()=>null,visibleRange:()=>({first:visible}),topOf:i=>i*24,topOffset:()=>0,
    setScrollTop:y=>{visible=Math.floor(y/24);},render(){},getMountedElement:i=>({idx:i})};
  a.editor={navigationCaret:()=>null,clearDocSelection(){},isEditing:()=>false,
    alignPoint:(p,y)=>{visible=p.node.idx;aligned=y;},sourcePosition:()=>null,
    restoreSourcePosition:p=>{selected=p.source;visible=d.sourceLines.indexAt(getCursor().line);aligned=p.y;
      assert.equal(p.reading,true,'a changed document never reactivates an old selection');}};
  function leave(){
    const origin=a.beginNavigation('outline');
    assert.ok(origin);
    a.rememberOrigin(origin);
    visible=0;
    pane.cm.setCursor(0,0);
    return origin;
  }
  const enter=target=>{a.mode=target;assert.ok(a.returnToReading());assert.equal(focus,target);};
  const insert=()=>d.mergeBlocks(0,3,extra+chapter(0));
  const state=()=>({visible,selected,aligned});
  return {a,d,id,line,leave,enter,insert,state,getCursor};
}

for(const mode of ['source','live']) test('return from an outline jump follows a shifted source line in '+mode,()=>{
  const {a,d,id,leave,enter,insert,state,getCursor}=fixture();
  leave(); insert();
  const expected=d.sourceLineOf(d.indexOfId(id));
  const rev=d.revision;
  enter(mode);
  assert.equal(getCursor().line,expected);
  assert.equal(getCursor().ch,2);
  assert.deepEqual(state().selected[0].anchor,getCursor());
  if(mode==='live')assert.equal(state().visible,d.indexOfId(id));
  assert.equal(d.serialize(),extra+manuscript);
  assert.equal(d.revision,rev);
  assert.equal(a._trail.length,0);
  d.undo(); assert.equal(d.serialize(),manuscript);
});

test('after a full undo the original reverse source selection is still valid',()=>{
  const {d,leave,enter,insert,state}=fixture();
  const origin=leave(); insert(); d.undo();
  enter('source');
  assert.deepEqual(state().selected,origin.source.source);
  assert.equal(d.serialize(),manuscript);
});

test('a source reading bookmark remains a reading point for the next switch to live',()=>{
  const {a,line,leave,enter}=fixture();
  a.sourcePane.cm.setCursor(line,2);
  a.sourcePane.reading=true;
  leave();
  a.sourcePane.reading=false;
  enter('source');
  assert.equal(a.sourcePane.livePosition().reading,true);
});

test('bare CR source coordinates are not clamped by the LF-only model',()=>{
  const {a,d,leave,enter,getCursor}=fixture();
  a.sourcePane.bareCR=true;
  a.sourcePane.cm.lastLine=()=>901;
  a.sourcePane.cm.setCursor(900,1);
  leave();d.applyEdit(0,'## 更名\r\n');enter('source');
  assert.equal(getCursor().line,900);
});

test('a shortened source block cannot return into the following chapter',()=>{
  const {d,id,leave,enter,getCursor}=fixture();
  leave();
  const i=d.indexOfId(id);
  d.applyEdit(i,'一行。\n');
  enter('source');
  assert.equal(getCursor().line,d.sourceLineOf(i)-1);
});

for(const mode of ['source','live']) test('the last visible page follows its passage after earlier insertions in '+mode,()=>{
  const {a,d,id,leave,enter,insert,state,getCursor}=fixture('live');
  assert.equal(a.virt.getScrollTop(),a.virt.maxScrollTop());
  leave();insert();enter(mode);
  if (mode==='source') assert.equal(getCursor().line,d.sourceLineOf(d.indexOfId(id))-1);
  else {
    assert.equal(state().visible,d.indexOfId(id));
    assert.equal(a.virt.getScrollTop(),a.virt.maxScrollTop());
  }
});

test('legacy numeric scroll marks and rejected navigation remain harmless',()=>{
  const {a,d,leave}=fixture('live');
  a.restorePage({scroll:240});
  assert.equal(a.virt.getScrollTop(),240);
  const origin=leave();
  a._docId++;
  assert.equal(a.resumeReading(origin),false);
  assert.equal(d.serialize(),manuscript);
});
