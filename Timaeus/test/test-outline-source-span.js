'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const js of ['document-model','lexer','height-map','block-syntax','source-pane','outline'])
  require('../js/'+js+'.js');
const {MF}=globalThis;
const prefix='# 卷首\n\n引言。\n\n';
const section=i=>'## 同名\n\n共同引言。\n\n### 附录\n\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
const book=ids=>ids.map(section).join('');
const initial=book([0,1,2,3]), moved=book([3,0,1,2]);

// All three inputs produce the same bytes, with three distinct splice ranges.
function fixture(trim,header='# 尾声',eol='\n',raw=moved) {
  const tail=header+'\n\n末段。\n';
  const lines=s=>s.replaceAll('\n',eol);
  const doc=new MF.DocumentModel();
  doc.load(lines(prefix+initial+tail));
  const pane=Object.assign(Object.create(MF.SourcePane.prototype),{app:{doc},eol});
  const from={line:prefix.split('\n').length-1,ch:0};
  const to={line:(prefix+initial).split('\n').length-1-trim,ch:trim===2?initial.split('\n').at(-3).length:0};
  const cut=text=>(trim?text.slice(0,-trim):text).split('\n');
  const patch=pane.patch([{from,to,removed:cut(initial),text:cut(raw)}]);
  const heads=()=>MF.outline.headings(doc);
  const before=heads();
  const r=doc.mergeBlocks(patch.first,patch.last,patch.raw);
  assert.equal(r.idx,patch.first);
  assert.equal(r.removedCount,patch.last+1-patch.first);
  const source=lines(prefix+initial+tail), expected=lines(prefix+raw+tail);
  assert.equal(doc.serialize(),expected);
  return {doc,r,before,after:heads(),source,expected};
}

for(const [trim,description] of [[0,'start of the next heading'],[1,'blank separator'],[2,'end of the last paragraph']])
for(const eol of ['\n','\r\n'])test('source selection to '+description+' with '+JSON.stringify(eol),()=>{
  const {doc,r,before,after,source,expected}=fixture(trim,'# 尾声',eol);
  const view=Object.create(MF.outline.OutlineList.prototype);
  const oldRoot=before[1].id,newRoot=after[3].id;
  const oldEnd=before.at(-1).id,newEnd=after.at(-1).id;
  const oldSub=before[8].id,newSub=after[2].id;
  const oldGap=before.at(-1).idx-1;
  const priorGap=trim===2?doc.getBlock(oldGap).id:r.inserted.change.beforeBlocks.at(trim===0?-2:-1).id;
  const firstGap=doc.getBlock(after[3].idx-1).id;
  const folded=new Set([oldRoot,oldEnd]);
  const apply=(receipt,id)=>{
    assert.equal(typeof receipt.headingMoves,'function');
    return view.followMoves([receipt.headingMoves],folded,id);
  };
  assert.equal(apply(r,oldSub),newSub);
  assert.deepEqual(folded,new Set([newRoot,newEnd]));
  assert.equal(doc.readingId(oldSub,0),newSub);
  assert.equal(doc.readingId(priorGap,0),firstGap);
  assert.equal(doc.readingId(oldEnd,0),newEnd);
  const undo=doc.undo();
  assert.equal(apply(undo,newRoot),oldRoot);
  assert.deepEqual(folded,new Set([oldRoot,oldEnd]));
  assert.equal(doc.readingId(newSub,r.revision),oldSub);
  assert.equal(doc.readingId(firstGap,r.revision),priorGap);
  assert.equal(doc.serialize(),source);
  const redo=doc.redo();
  assert.equal(apply(redo,oldRoot),newRoot);
  assert.equal(doc.serialize(),expected);
});

test('an included next sibling can keep its own identity after relexing',()=>{
  const {r,before,after}=fixture(0,'## 同名');
  const target=before.at(-1).id;
  assert.deepEqual(r.headingMoves?.(id=>id===target),[[[target],[after.at(-1).id]]]);
});

test('an unchanged higher-level heading at the very end closes the moved siblings',()=>{
  const doc=new MF.DocumentModel();
  doc.load(initial+'# 尾声\n');
  const before=MF.outline.headings(doc),target=before[0].id;
  const r=doc.mergeBlocks(0,before.at(-1).idx,moved+'# 尾声\n');
  const after=MF.outline.headings(doc);
  assert.deepEqual(r.headingMoves?.(id=>id===target),[[[target],[after[2].id]]]);
});

test('cuts inside the final parent, changed endings and real edits cannot prove a permutation',()=>{
  for(const trim of [0,2]){
    const {r}=fixture(trim,'### 后续内容');
    assert.equal(r.headingMoves?.(()=>true),undefined);
    const edited=fixture(trim,'# 尾声','\n',moved.replace('编号2','编号9'));
    assert.equal(edited.r.headingMoves?.(()=>true),undefined);
  }
  const d=new MF.DocumentModel();
  d.load(initial+'# 尾声\n\n终。\n');
  const end=MF.outline.headings(d).at(-1);
  const edit=d.mergeBlocks(0,end.idx,moved+'# 已变更\n');
  assert.equal(edit.headingMoves?.(()=>true),undefined);
  d.undo();
  const altered=d.mergeBlocks(0,end.idx-2,moved.slice(0,-1).replace('行程第3里。\n\n','行程第3里。\n\r\n'));
  assert.equal(altered.headingMoves?.(()=>true),undefined);
});
