'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
require('../js/document-model.js');
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/outline.js');
const {MF} = globalThis;

// Keep the real receipt, scheduler, incremental tree, reset, and fold command.
// Replace only the timer, mounted buttons, and document focus in this process.
let timer;
globalThis.setTimeout = (fn,ms) => {
  assert.equal(ms,40);
  assert.ok(!timer,'one refresh, measured from the first change');
  return timer = fn;
};
globalThis.clearTimeout = key => { if (key === timer) timer = null; };
const command = {setAttribute(){},querySelector(){ return this; }};
globalThis.document = {activeElement:null};
MF.App = class App {};
MF.App._internal = {byId:() => command};
require('../js/app-chrome.js');

const section = (id,prefix='') => '# 同名\r\n\r\n'+prefix+'序'+id+'。\n\n## 附录\n\n### 索引\n\n第'+id+'页。\n\n';
const tail = '# 终章\n';
function book(order='甲乙丙',prefix='') {
  timer = null;
  document.activeElement = null;
  const text = keys => Array.from(keys,id=>section(id,prefix)).join('');
  const doc = new MF.DocumentModel();
  doc.load(text(order)+tail);
  const items = MF.outline.headings(doc);
  const limit = items.at(-1).idx;
  const filter = {focus(){document.activeElement=this;}};
  const view = Object.assign(Object.create(MF.outline.OutlineList.prototype),{
    el:{contains:x=>!!x?.dataset,scrollTop:0,clientHeight:140},
    rows:items.slice(),buttons:new Map(),holder:{style:{}},filter,paint(){},
    focusRow(row,disclosure=false) {
      const item = this.rows[Math.min(row,this.rows.length-1)];
      document.activeElement = {
        dataset:{id:String(item.id)},parentElement:{dataset:{row:String(item.row)}},
        classList:{contains:()=>disclosure},closest(){return this;}
      };
    }
  });
  let reading = limit;
  const a = Object.assign(new MF.App(),{
    doc,dom:{},_outlineView:view,outline:items,_folded:new Set(),outlineQuery:'',
    virt:{readingBlock:()=>reading},updateChapter(){}
  });
  a.renderOutline();
  const item = (i,sub=0) => a.outline[i*3+sub];
  const focus = (i,sub=0,turn=false) => {
    assert.ok(item(i,sub).row>=0);
    view.focusRow(item(i,sub).row,turn);
  };
  const fold = (i,sub=0) => {
    const id = item(i,sub).id;
    if (!a._folded.delete(id)) a._folded.add(id);
    a.renderOutline(true);
  };
  function accept(r) {
    assert.ok(r?.changed);
    if (r.anyHeading || r.fullRefresh && !r.sameBlockOrder) a.scheduleOutline(r);
    return r;
  }
  const move = keys => accept(doc.mergeBlocks(0,limit-1,text(keys)));
  function flush() {
    assert.ok(timer);
    timer();
    assert.ok(!timer && !a._olT);
  }
  function check(keys,folds,keyboard,turn=false) {
    assert.equal(doc.serialize(),text(keys)+tail);
    const state = out => out.map(h=>[h.id,h.idx,h.text,h.level,h.parent?.id,h.depth,h.branch]);
    assert.deepEqual(state(a.outline),state(MF.outline.headings(doc)));
    const label = h => {
      const root = h.level===1 ? h : h.level===2 ? h.parent : h.parent.parent;
      const raw = MF.blockText(doc.li,doc.getBlock(root.idx+2));
      return /序(.)。/.exec(raw)[1]+h.level;
    };
    const actual = a.outline.filter(h=>a._folded.has(h.id)).map(label);
    assert.deepEqual(actual.sort(),folds.slice().sort());
    for(const h of a.outline) {
      let visible=true;
      for(let p=h.parent;p;p=p.parent) if (a._folded.has(p.id)) visible=false;
      assert.equal(h.row>=0,a.outlineQuery?h.text.includes(a.outlineQuery):visible);
    }
    assert.equal(command.title,folds.length===2*keys.length?'全部展开':'全部收起');
    const btn=document.activeElement;
    if (keyboard==='filter') return assert.equal(btn,filter);
    if (keyboard===null) return assert.equal(btn,null);
    assert.equal(label(a.outline.find(h=>h.id===+btn.dataset.id)),keyboard);
    assert.equal(btn.classList.contains('ol-turn'),turn);
  }
  return {a,doc,item,focus,fold,accept,move,flush,check,view,filter,text,read:i=>{reading=i;}};
}

test('folded ancestors, disclosure and keyboard focus survive a reused first ID in both directions',()=>{
  const {a,doc,item,fold,focus,move,flush,accept,check}=book();
  const id=item(0).id;
  fold(0); fold(1,1); focus(2);
  move('丙甲乙'); flush();
  assert.equal(item(0).id,id);
  check('丙甲乙',['甲1','乙2'],'丙1');
  focus(2,1,true);
  accept(doc.undo()); flush();
  check('甲乙丙',['甲1','乙2'],'乙2',true);
  fold(0); fold(2);
  accept(doc.redo()); flush();
  check('丙甲乙',['丙1','乙2'],'乙2',true);
  a._folded=new Set();
  accept(doc.undo()); flush();
  check('甲乙丙',[],'乙2',true);
});

test('a reused ID and a repeated source prefix do not identify the same chapter',()=>{
  const {focus,move,flush,check}=book('甲乙丙','共用开头。'.repeat(40));
  focus(0);
  move('丙甲乙'); flush();
  check('丙甲乙',[],'甲1');
});

test('partial duplicate choices never fold the new owner of the first ID or guess a keyboard target',()=>{
  const {fold,focus,move,flush,check,doc,accept,item}=book('甲甲乙');
  fold(0); focus(0);
  move('乙甲甲'); flush();
  check('乙甲甲',[],'filter');
  accept(doc.undo()); flush();
  check('甲甲乙',['甲1'],'filter');
  assert.ok(item(1,1).row>=0 && item(0,1).row<0);
});

test('identical copies share a unanimous choice, apart from uniquely identified chapters',()=>{
  const {a,focus,move,flush,check,doc,accept}=book('甲甲乙');
  a._folded=new Set(a.outline.filter(h=>h.branch).map(h=>h.id));
  a.renderOutline(true);
  focus(2);
  move('乙甲甲'); flush();
  check('乙甲甲',['甲1','甲1','甲2','甲2','乙1','乙2'],'乙1');
  a._folded=new Set();
  accept(doc.undo()); flush();
  check('甲甲乙',[],'乙1');
});

test('an intervening duplicate move and its undo cancel before a later unrelated refresh',()=>{
  const {doc,accept,move,fold,focus,flush,item}=book('甲甲乙');
  fold(0); focus(0);
  move('乙甲甲');
  accept(doc.undo());
  accept(doc.applyEdit(doc.blockCount()-2,'## 尾声\n'));
  flush();
  assert.equal(+document.activeElement.dataset.id,item(0).id);
  assert.ok(item(0,1).row<0 && item(1,1).row>=0 && item(2,1).row>=0);
});

test('mixed fold choices return only for their own history entry and respect expand-all',()=>{
  const {a,doc,accept,move,fold,flush,check,item}=book('甲甲乙');
  fold(0); fold(1,1);
  move('乙甲甲'); flush();
  check('乙甲甲',[],null);
  fold(2);
  accept(doc.undo()); flush();
  check('甲甲乙',['甲1','甲2'],null);
  assert.ok(item(0,1).row<0 && item(1,1).row>=0 && item(1,2).row<0);
  accept(doc.redo()); flush();
  check('乙甲甲',['甲1'],null);
  assert.ok(item(2,1).row<0 && item(1,1).row>=0);
  a._folded=new Set(); a.renderOutline(true);
  accept(doc.undo()); flush();
  check('甲甲乙',[],null);
  move('甲乙甲'); flush();
  check('甲乙甲',[],null);
  assert.ok(!doc.canRedo());
});

test('two moves share one deadline, with the latest focus, fold, filter and reading position',()=>{
  const {a,view,focus,move,fold,flush,check,read,item}=book();
  focus(0); move('丙甲乙');
  const first=timer;
  move('乙丙甲');
  assert.equal(timer,first);
  fold(1);
  a.outlineQuery='附录'; a.renderOutline(true);
  focus(2,1);
  read(0);
  flush();
  check('乙丙甲',['乙1'],'丙2');
  assert.equal(view.active,item(0));
  assert.equal(view.rows.length,3);
});

test('a body edit after the move invalidates the fast update but not the moved headings',()=>{
  const {focus,fold,move,doc,accept,flush,check}=book();
  fold(0); focus(1);
  move('丙甲乙');
  accept(doc.applyEdit(2,'续写。\n'));
  flush();
  assert.ok(doc.serialize().includes('续写。'));
  accept(doc.undo());
  assert.ok(!timer);
  check('丙甲乙',['甲1'],'乙1');
});

test('reopening the outline flushes a pending move once, without reclaiming focus',()=>{
  const {a,focus,fold,move,check}=book();
  fold(0); focus(1);
  move('丙甲乙');
  document.activeElement=null;
  a.buildOutline();
  assert.ok(!timer);
  check('丙甲乙',['甲1'],null);
});

test('a late cancelled callback cannot publish over a reset or cancel the new timer',()=>{
  const {a,doc,move,fold,flush,check,text}=book();
  fold(0);
  move('丙甲乙');
  const stale=timer;
  const fresh=new MF.DocumentModel();
  fresh.load(text('乙丙甲')+tail);
  Object.assign(doc,fresh); // openDoc reuses the model and can repeat the epoch.
  a._folded.clear(); a.buildOutline();
  fold(1);
  move('甲乙丙');
  const current=timer;
  stale();
  assert.equal(timer,current);
  flush();
  check('甲乙丙',['丙1'],null);
});

test('only the delayed refresh needs source matching, and cancelled moves cost no reads',()=>{
  for (const kind of ['focus','quiet','cancel']) {
    const {a,focus,doc,accept,flush,check,text}=book();
    const change=doc.mergeBlocks(0,a.outline.at(-1).idx-1,text('丙甲乙'));
    const original=MF.blockText;
    let reads=0;
    MF.blockText=(...args)=>{reads++;return original(...args);};
    try {
      if (kind!=='quiet') focus(0);
      accept(change);
      assert.equal(reads,0);
      if (kind==='cancel') accept(doc.undo());
      reads=0;
      flush();
      if (kind!=='focus') assert.equal(reads,0);
    } finally { MF.blockText=original; }
    check(kind==='cancel'?'甲乙丙':'丙甲乙',[],kind==='quiet'?null:'甲1');
  }
});

test('the zero-width end marker belongs to the manuscript, real blank lines belong to their section',()=>{
  for(const gap of ['\n','\n\n','\r\n\r\n']) for(const skip of [0,1]) {
    const part=id=>'# 同名\n\n## 子节\n\n文'+id+gap;
    const before=part(1)+part(2), after=part(2)+part(1);
    const doc=new MF.DocumentModel();
    doc.load(before);
    const heads=()=>MF.outline.headings(doc).map(h=>h.id);
    const from=heads(), end=doc.blockCount()-1-skip;
    const move=doc.mergeBlocks(0,end,after), to=heads();
    assert.equal(doc.serialize(),after);
    assert.deepEqual(move.headingMoves?.(id=>id===from[0]),[[[from[0]],[to[2]]]]);
    assert.deepEqual(doc.undo().headingMoves?.(id=>id===to[2]),[[[to[2]],[from[0]]]]);
    assert.equal(doc.serialize(),before);
    const changed=doc.mergeBlocks(0,end,after.replace('文1','改1'));
    assert.equal(changed.headingMoves?.(()=>true),undefined);
  }
});

test('no guessing across edits, missing copies, syntax changes or a cut through a parent',()=>{
  const a=section('甲'),b=section('乙'),c=section('丙');
  for(const [after,suffix] of [[c+a+b.replace('第乙页','改乙页'),tail],
    [c+a+b.replace('### 索引','#### 索引'),tail],[c+a+a,tail],[c+a+b,'## 后文\n'],
    [c+a+b,'继续写。\n'],[c+a+b.replace('序乙。\n','序乙。\r\n'),tail]]) {
    const doc=new MF.DocumentModel();
    doc.load(a+b+c+suffix);
    const end=doc.blocks.findIndex(block=>MF.blockText(doc.li,block)===suffix);
    const change=doc.mergeBlocks(0,end-1,after);
    assert.ok(change?.changed);
    assert.equal(change.headingMoves?.(()=>true),undefined);
    doc.undo();
    assert.equal(doc.serialize(),a+b+c+suffix);
  }
});

test('only a final descendant distinguishes these identical leads and literal heading examples',()=>{
  const part=id=>'## 同名\n\n共同序言。\n\n#### 附录\n\n~~~md\n## 仅为示例\n~~~\n\n末段'+id+'。\n\n';
  const old=part(0)+part(1)+part(1),raw=part(1)+part(1)+part(0);
  const doc=new MF.DocumentModel();
  doc.load(old+tail);
  const ids=()=>MF.outline.headings(doc).map(h=>h.id),from=ids();
  const move=doc.mergeBlocks(0,doc.indexOfId(from.at(-1))-1,raw),to=ids();
  const groups=move.headingMoves(id=>id===from[0] || id===from[3]);
  assert.deepEqual(groups,[[[from[0]],[to[4]]],[[from[3],from[5]],[to[1],to[3]]]]);
  assert.equal(doc.serialize(),raw+tail);
  assert.deepEqual(doc.undo().headingMoves(id=>id===to[4]),[[[to[4]],[from[0]]]]);
  assert.equal(doc.serialize(),old+tail);
});
