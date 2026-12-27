'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
globalThis.PF={isElectron:false};
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/app.js');
const {MF}=globalThis;
globalThis.getSelection=()=>({});

const prefix='# 卷首\n\n引言。\n\n';
const chapter=i=>'## 同名\r\n\r\n共同引言。\n\n### 附录\n\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
const end='# 尾声\n\n终。\n';
const write=keys=>keys.map(chapter).join('');
const original=[0,1,2,3], rotated=[3,0,1,2], again=[1,2,3,0];

function fixture(keys=original) {
  const a=new MF.App(),d=a.doc;
  d.load(prefix+write(keys)+end);
  let visible=0, line=0, mark, focused, warning;
  a.dom={back:{classList:{remove(){},toggle(){}}},content:{contains:()=>false},
    scroller:{focus(){focused='live';}}};
  a.toast=s=>{warning=s;};
  a.virt={getScrollTop:()=>visible*24,count:()=>d.blockCount(),currentLine:()=>null,
    visibleRange:()=>({first:visible}),topOf:i=>i*24,topOffset:()=>0,getMountedElement:i=>({idx:i})};
  a.editor={navigationCaret:()=>null,clearDocSelection(){},isEditing:()=>false,
    alignPoint:p=>{visible=p.node.idx;},sourcePosition:()=>null,
    restoreSourcePosition:p=>{mark=p;line=p.source[p.primary].head.line;visible=d.sourceLines.indexAt(line);}};
  a.sourcePane={get active(){return a.mode==='source';},commit:()=>true,cm:{focus(){focused='source';}},
    livePosition:()=>({source:[{anchor:{line,ch:5},head:{line,ch:2}}],primary:0,y:85}),
    restorePosition:p=>{mark=p;line=p.source[p.primary].head.line;},goto:n=>{line=n;}};
  const roots=()=>MF.outline.headings(d).filter(h=>h.level===2);
  function leave(i,mode,offset=6) {
    a.mode=mode;
    visible=roots()[i].idx+offset;
    line=d.sourceLineOf(visible)-1+(mode==='source' && offset===6 ? 1 : 0);
    const origin=a.beginNavigation('outline');
    a.rememberOrigin(origin);
    visible=line=0;
    return origin;
  }
  function move(order) {
    const last=MF.outline.headings(d).at(-1);
    const receipt=d.mergeBlocks(roots()[0].idx,last.idx-1,write(order));
    assert.ok(receipt.headingMoves);
    return receipt;
  }
  function back(mode,expected,offset=6,subline=0) {
    a.mode=mode;
    const revision=d.revision, undo=d.undoStack.slice(), redo=d.redoStack.slice(), raw=d.serialize();
    assert.ok(a.returnToReading());
    assert.equal(d.revision,revision);
    assert.deepEqual(d.undoStack,undo);
    assert.deepEqual(d.redoStack,redo);
    assert.equal(d.serialize(),raw);
    assert.equal(focused,mode);
    const actual=mode==='source'?d.sourceLines.indexAt(line):visible;
    const where=roots()[expected].idx+offset;
    assert.equal(actual,where,'arrive at the exact block in the original chapter');
    if (mode==='source' || mark) assert.equal(line,d.sourceLineOf(where)-1+subline);
    return mark;
  }
  return {a,d,roots,leave,move,back,state:()=>({visible,line,mark,focused,warning})};
}

for(const from of ['source','live']) for(const into of ['source','live'])
test('a complete chapter move follows the reading passage from '+from+' into '+into,()=>{
  const {a,d,leave,move,back}=fixture();
  leave(3,from);
  move(rotated);
  const m=back(into,0,6,from==='source'?1:0);
  if (from==='source') {
    assert.equal(m.reading,true);
    assert.equal(m.source[0].head.ch,2);
    assert.deepEqual(m.source[0].head,m.source[0].anchor);
  }
  assert.equal(a._trail.length,0);
  assert.equal(d.serialize(),prefix+write(rotated)+end);
  d.undo();
  assert.equal(d.serialize(),prefix+write(original)+end);
});

test('a recycled first heading ID cannot change the identity of a live bookmark',()=>{
  const {roots,leave,move,back}=fixture();
  const id=roots()[0].id;
  leave(0,'live',0);
  move(rotated);
  assert.equal(roots()[0].id,id);
  back('source',1,0);
});

test('two moves, an unrelated rename and two saved positions use their own revisions',()=>{
  const {d,leave,move,back}=fixture();
  leave(3,'source');
  move(rotated);
  d.applyEdit(0,'# 新卷首\n');
  leave(1,'source',2);
  move(again);
  back('source',3,2);
  back('source',2,6,1);
});

test('bookmarks made after moving follow multiple undo operations in reverse order',()=>{
  const {d,leave,move,back}=fixture();
  move(rotated);move(again);
  leave(2,'source');
  d.undo();d.undo();
  back('live',3,6,1);
  assert.equal(d.serialize(),prefix+write(original)+end);
});

test('redo tracks a moved nested heading and undo to the original restores the exact selection',()=>{
  const {d,leave,move,back}=fixture();
  const saved=leave(3,'source');
  leave(3,'live',4);
  move(rotated);d.undo();d.redo();
  back('live',0,4);
  d.undo();
  assert.deepEqual(back('source',3,6,1),saved.source);
});

test('fully identical copies do not point the user at an unrelated owner of a reused ID',()=>{
  const {a,d,leave,move,state}=fixture([0,0,1,2]);
  leave(0,'live',0);
  move([1,2,0,0]);
  assert.equal(a.returnToReading(),false);
  assert.equal(state().focused,undefined);
  assert.ok(state().warning);
  assert.equal(d.serialize(),prefix+write([1,2,0,0])+end);
});

test('a unique chapter is still identifiable next to two identical siblings',()=>{
  const {leave,move,back}=fixture([0,0,1,2]);
  leave(2,'source');
  move([1,2,0,0]);
  back('source',0,6,1);
});

test('lost history and repartitioning never traverse an invalid block range',()=>{
  for(const reset of [d=>{d.undoStack=[];},d=>{d.partitionEpoch++;}]) {
    const {d,leave,move,back}=fixture();
    leave(3,'source');
    move(rotated);
    reset(d);
    back('source',3,6,1);
  }
});
