'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
globalThis.PF={isElectron:false};
for(const name of ['lexer','inline','render','height-map','app'])require('../js/'+name);
const {MF}=globalThis;
const section=key=>'## '+key+'\n\n'+key+'正文。\n\n';
const text=order=>Array.from(order,section).join('');
const tail='# 尾声\n';
function fixture(t,order='甲乙丙'){
  t.mock.timers.enable({apis:['setTimeout']});
  const a=new MF.App(),d=a.doc;
  d.load(text(order)+tail);
  const tree=a.outline=MF.outline.headings(d),stop=tree.at(-1).idx;
  let visited=-1,marks=0;
  a.dom={scroller:{focus(){}}};
  a.beginNavigation=()=>({});
  a.rememberOrigin=()=>{marks++;};
  a.virt={scrollToIndex:i=>{visited=i;}};
  const move=next=>a.scheduleOutline(d.mergeBlocks(0,stop-1,text(next)));
  const jump=fragment=>{visited=-1;return a.scrollToAnchor(fragment)?visited:-1;};
  const state=()=>({visited,marks});
  return {a,d,tree,move,jump,state};
}

test('a named anchor resolves the current chapter even while the old button ID has a new owner',t=>{
  const {a,d,tree,move,jump}=fixture(t);
  move('丙甲乙');
  const pending=a._olT, revision=d.revision;
  const old=d.getBlock;
  let reads=0;
  d.getBlock=function(i){reads++;return old.call(this,i);};
  const target=jump(encodeURIComponent('甲'));
  assert.equal(target,4);
  assert.ok(reads<=5,'stop at the first match without rebuilding the remaining tree');
  assert.equal(MF.blockText(d.li,d.getBlock(target+2)),'甲正文。\n');
  assert.equal(a._olT,pending);
  assert.equal(a.outline,tree);
  assert.equal(d.revision,revision);
  assert.equal(d.serialize(),text('丙甲乙')+tail);
  assert.equal(jump('h-'+tree[0].id),0,'explicit block IDs have their existing meaning');
});

test('the first matching name follows two pending edits and their undo and redo',t=>{
  const {a,d,move,jump}=fixture(t,'乙甲丙');
  move('丙甲乙');move('甲甲乙');
  assert.equal(jump('甲'),0);
  assert.equal(jump('甲-1'),-1);
  a.scheduleOutline(d.undo());
  assert.equal(jump('甲'),4);
  a.scheduleOutline(d.redo());
  assert.equal(jump('甲'),0);
  assert.equal(d.serialize(),text('甲甲乙')+tail);
});

test('a heading changed by the navigation commit is resolved after that commit',t=>{
  const {a,d,jump,state}=fixture(t);
  a.beginNavigation=()=>{
    a.beginNavigation=()=>({});
    a.scheduleOutline(d.applyEdit(0,'### New Name\n'));
    return {};
  };
  assert.equal(jump('甲'),-1);
  assert.equal(state().marks,0);
  assert.equal(jump('new-name'),0);
  assert.equal(state().marks,1);
  assert.equal(jump('%ZZ'),-1);
});

test('a settled outline keeps its indexed path without re-reading document blocks',t=>{
  const {d,jump}=fixture(t);
  d.getBlock=()=>assert.fail('ordinary navigation must use the settled outline');
  assert.equal(jump('乙'),4);
  assert.equal(jump('丙'),8);
});
