'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

assert.equal(typeof window, 'undefined');
assert.equal(typeof document, 'undefined');
require('../js/document-model.js');
require('../js/lexer.js');
require('../js/height-map.js');

const MF = globalThis.MF;
const FENCE = String.fromCharCode(96).repeat(3);

function load(text) {
  const doc = new MF.DocumentModel();
  doc.load(text);
  return doc;
}

test('serialization joins untouched runs once across a mixed-EOL middle edit and replay', () => {
  const md = Array.from({length:5000},(_,i) => '段'+i+'  '+(i%2 ? '\n\n' : '\r\n\r\n')).join('')+'尾';
  const doc = load(md), slice = doc.li.sliceLines;
  let reads = 0;
  doc.li.sliceLines = function (...args) { reads++; return slice.apply(this,args); };
  function check(text,limit) {
    reads = 0;
    assert.equal(doc.serialize(),text);
    assert.ok(reads <= limit,reads+' reads, expected at most '+limit);
  }
  check(md,1);
  const idx = doc.blocks.findIndex(b => MF.blockText(doc.li,b).startsWith('段2500 '));
  const changed = md.replace('段2500  ','新段 ');
  assert.ok(doc.applyEdit(idx,'新段 \r\n'));
  check(changed,2);
  assert.ok(doc.undo());
  // Undo may materialize the changed block. It matches the original span again.
  check(md,1);
  assert.ok(doc.redo());
  check(changed,2);
});

test('paged ids, heights and line counts match a flat scan across repeated page splits', () => {
  let seed = 24531, next = 0;
  const pick = n => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) % n;
  const make = n => Array.from({length:n},() => ({id:++next,v:pick(13)}));
  const rows = make(12288), ids = new MF.BlockIndex();
  for (let i = 1024; i <= 3072; i++) rows[i].v = 0;
  const measure = b => b.v;
  ids.rebuild(rows);
  const values = new MF.PagedMetrics().rebuild(rows,measure,true);
  function verify() {
    assert.equal(values.size,rows.length);
    assert.equal(ids.size,rows.length);
    let sum = 0;
    rows.forEach(({id,v},i) => {
      assert.equal(ids.get(id),i);
      assert.equal(values.get(i),v);
      assert.equal(values.prefix(i),sum);
      if (sum && v) assert.equal(values.indexAt(sum),i);
      sum += v;
    });
    assert.equal(values.total,sum);
  }
  function splice(at,count,insert) {
    const removed = rows.splice(at,count,...insert);
    ids.splice(rows,at,removed,insert.length);
    values.splice(at,removed.length,insert,measure);
    verify();
  }
  verify();
  const snapshot = values.clone(), original = snapshot.total;
  const indexCopy = new MF.BlockIndex(ids);
  rows[1023].v = 200;
  values.set(1023,200);
  const same = rows[1023];
  splice(1023,2,[...make(5),same]);
  assert.equal(indexCopy.get(same.id),1023);
  assert.equal(snapshot.total,original);
  values.splice(1028,1,[same],() => { throw Error('lost measured height'); });
  for (let i = 0; i < 65; i++) {
    const pos = [0,rows.length,pick(rows.length+1)][i%3];
    splice(pos,pick(1400),make(pick(800)));
  }
  splice(0,rows.length,[]);
  splice(0,0,make(1201));
});

test('a failed middle split restores paged line positions and block identities', () => {
  const raw = '甲\r\n\r\n'.repeat(5500)+'末尾', doc = load(raw);
  const before = doc.blocks.map((b,i) => [b.id,doc.sourceLineOf(i)]);
  assert.ok(doc.sourceLines instanceof MF.PagedMetrics);
  doc._record = () => { throw Error('history failed'); };
  assert.throws(() => doc.splitBlockIntoTwo(4096,'前','后'),/history failed/);
  delete doc._record;
  for (const round of [0,1]) {
    if (round) {
      doc.splitBlockIntoTwo(4096,'前','后');
      assert.ok(doc.undo());
    }
    assert.equal(doc.serialize(),raw);
    assert.equal(doc.blockCount(),before.length);
    before.forEach(([id,line],i) => {
      assert.equal(doc.indexOfId(id),i);
      assert.equal(doc.sourceLineOf(i),line);
    });
  }
});

function state(doc) {
  return doc.blocks.map(b => [b.id, b.type, MF.blockText(doc.li, b), b.empty, b.ephemeral, b.hadNl]);
}

function partition(doc) {
  return doc.blocks.map(b => [b.type, MF.blockText(doc.li, b), b.closed, b.level]);
}

test('source and viewport indexes reuse capacity and roll back overlapping shifts', () => {
  const map = new MF.HeightMap(0);
  let serial = 0;
  const rows = n => Array.from({length:n},() => ({id:++serial}));
  const source = rows(5000), estimate = b => b.id % 13;
  map.rebuild(source,estimate);
  map.splice(1,1,rows(3),estimate);
  const keys = ['h','ids','bit'], buffers = keys.map(k => map[k].buffer);
  for (const [at,removed,added] of [[0,1,4],[1701,6,1],[4999,3,1],[30,3000,2],[15,1,3000]]) {
    const original = keys.map(k => map[k]);
    const snapshot = map.clone(), undo = map.checkpoint(Math.max(0,at-1),at+removed,true);
    const entries = rows(added), expected = Array.from(snapshot.h);
    expected.splice(at,removed,...entries.map(estimate));
    map.splice(at,removed,entries,estimate);
    if (added + removed < 10) keys.forEach((k,i) => assert.equal(map[k].buffer,buffers[i]));
    assert.deepEqual(Array.from(map.h),expected);
    let sum = 0;
    expected.forEach((value,i) => assert.equal(map.prefix(i+1),sum+=value));
    if (at) map.set(at-1,83);
    undo();
    for (const [i,key] of keys.entries()) {
      assert.equal(map[key],original[i]);
      assert.deepEqual(map[key],snapshot[key]);
    }
    assert.equal(map.total,snapshot.total);
  }
});

test('a draft cannot overwrite a new revision or a recycled block at the same index', () => {
  const doc = load('甲\n\n乙');
  const draft = {idx:2,id:doc.getBlock(2).id,text:'草稿',sequence:doc.changeSeq,revision:doc.revision,epoch:doc.partitionEpoch};
  assert.equal(doc.serializeDraft(draft),'甲\n\n草稿');
  for (const key of ['idx','id','epoch','revision','sequence']) {
    assert.throws(() => doc.serializeDraft({...draft,[key]:draft[key]+1}),/过期/);
  }
  doc.applyEdit(0,'新甲\n');
  assert.throws(() => doc.serializeDraft(draft),/过期/);
  assert.equal(doc.serialize(),'新甲\n\n乙');
  assert.ok(doc.undo());
  assert.equal(doc.revision,draft.revision);
  assert.throws(() => doc.serializeDraft(draft),/过期/);
});

test('draft checkpoints replay on both sides of a split, including after syntax changes', () => {
  for (const changeSyntax of [false,true]) {
    const doc = load('前\n\n甲\n\n后');
    const history = {id:doc.getBlock(2).id,steps:['甲乙\n','**甲乙**\n']};
    const receipt = doc.splitBlockIntoTwo(2,'**甲**','**乙**',{history});
    const texts = ['甲','甲乙','**甲乙**','**甲**\n\n**乙**'].map(s=>'前\n\n'+s+'\n\n后');
    assert.equal(doc.serialize(),texts[3]);
    assert.equal(receipt.focusIndex,4);
    if (changeSyntax) doc.setSyntax({tables:false});
    for (const i of [2,1,0,1,2,3]) {
      assert.ok(i < 3 && doc.undoStack.length > i ? doc.undo() : doc.redo());
      assert.equal(doc.serialize(),texts[i]);
      checkIndexes(doc);
    }
  }
});

test('redo across a rich session keeps the current text, revision, logical points and branch', () => {
  const doc = load('前\r\n\r\n> - 甲乙\r\n\r\n后');
  const states = ['> - 甲乙','> - 甲\r\n> - 乙','> - 甲\r\n> - 中乙','> - 甲\r\n> - 中文乙'];
  doc.applyEdit(2,states[1]+'\r\n');
  const id = doc.getBlock(2).id, revision = doc.revision;
  const caret = pos => ({id,caret:{pos}});
  const steps = [2,3].map(i=>({text:states[i]+'\r\n',caret:caret(i)}));
  assert.equal(doc.retainDraftRedo(2,id+1,caret(1),steps),false);
  assert.equal(doc.retainDraftRedo(2,id,caret(1),[{text:'意外的段落\r\n'}]),false);
  assert.equal(doc.canRedo(),false);
  assert.ok(doc.retainDraftRedo(2,id,caret(1),steps));
  assert.equal(doc.revision,revision);
  assert.equal(doc.serialize(),'前\r\n\r\n'+states[1]+'\r\n\r\n后');
  for (const i of [0,1,2,3,2,1]) {
    const receipt = i < doc.undoStack.length ? doc.undo() : doc.redo();
    assert.ok(receipt);
    assert.equal(doc.serialize(),'前\r\n\r\n'+states[i]+'\r\n\r\n后');
    if (receipt.caret || i >= 2) assert.deepEqual(receipt.caret,caret(i));
    checkIndexes(doc);
  }
  doc.applyEdit(2,'> - 新分支\r\n');
  assert.equal(doc.canRedo(),false);
});

test('a partial draft crosses a normal commit without losing its future, even after a failed transfer', t => {
  const doc=load('前\r\n\r\n甲乙\r\n\r\n后');
  const raw=doc.serialize(), id=doc.getBlock(2).id;
  const point=n=>({id,caret:{n}}), current='甲一乙\r\n';
  const history={id,initial:point(0),steps:[],last:point(1),
    future:[{text:'甲二乙\r\n',caret:point(2)},{text:'甲三乙\r\n',caret:point(3)}]};
  // A failure constructing the second future entry must roll back the
  // document, its revision and the existing redo path as one operation.
  doc.applyEdit(2,'旧路\r\n');
  doc.undo();
  const prior=doc.redoStack.slice(), rev=doc.revision, seq=doc.changeSeq;
  const parse=doc._isolatedDraft;
  const mock=t.mock.method(doc,'_isolatedDraft',function(idx,b,text){
    if(text==='甲三乙\r\n')throw Error('injected redo parse');
    return parse.call(this,idx,b,text);
  });
  assert.throws(()=>doc.applyEdit(2,current,{history}),/injected redo parse/);
  mock.mock.restore();
  assert.equal(doc.serialize(),raw);
  assert.equal(doc.revision,rev);
  assert.equal(doc.changeSeq,seq);
  assert.equal(doc.undoStack.length,0);
  assert.deepEqual(doc.redoStack,prior);
  checkIndexes(doc);
  const receipt=doc.applyEdit(2,current,{history});
  assert.equal(receipt.revision,doc.revision);
  assert.equal(doc.redoStack.length,2);
  for(const i of [2,3,2,1,0,1,2]){
    const step=doc.undoStack.length>i?doc.undo():doc.redo();
    assert.deepEqual(step.caret,point(i));
    assert.equal(doc.serialize(),raw.replace('甲乙',['甲乙','甲一乙','甲二乙','甲三乙'][i]));
    checkIndexes(doc);
  }
  doc.applyEdit(2,'新路\r\n');
  assert.equal(doc.canRedo(),false);
});

test('undo publishes a local future only with the accepted document revision', t=>{
  for(const partition of [false,true]){
    const raw='上\r\n\r\n甲乙\r\n\r\n下',doc=load(raw);
    doc.applyEdit(2,'甲中乙\r\n');
    doc.applyEdit(2,'甲旧乙\r\n');
    assert.ok(doc.undo());
    if(partition)doc.setSyntax({tables:false});
    const id=doc.getBlock(2).id, point=i=>({id,caret:{i}});
    const future={idx:2,id,initial:point(1),steps:[{text:'甲中文乙\r\n',caret:point(2)}]};
    const error=Error('stopped before accepting history');
    assertEditFailure(doc,error,()=>doc.undo({future,beforeCommit(){throw error;}}));
    const prepare=doc._prepareDraftRedo;
    let published=false;
    const mock=t.mock.method(doc,'_prepareDraftRedo',function(...args){
      const publish=prepare.apply(this,args);
      return ()=>{publish();published=true;throw error;};
    });
    assertEditFailure(doc,error,()=>doc.undo({future}));
    assert.ok(published);
    mock.mock.restore();
    assert.ok(doc.undo({future}));
    assert.equal(doc.serialize(),raw);
    assert.equal(doc.redoStack.length,2);
    for(const part of ['甲中乙','甲中文乙']){
      assert.ok(doc.redo());
      assert.equal(doc.serialize(),raw.replace('甲乙',part));
      checkIndexes(doc);
    }
    assert.equal(doc.redo(),null);
  }
});

test('a partial redo cannot enter a different owner or a split manuscript',()=>{
  for(const [value,stale] of [['甲\n\n乙',false],['## 甲乙',false],['甲乙',true]]){
    const doc=load('水尺'), id=doc.getBlock(0).id+(stale?1:0);
    const history={id,initial:{id},steps:[],last:{id},future:[{text:'下一步',caret:{id}}]};
    assert.ok(doc.applyEdit(0,value,{history}));
    assert.equal(doc.canRedo(),false);
    assert.ok(doc.undo());
    assert.equal(doc.serialize(),'水尺');
    checkIndexes(doc);
  }
});

test('pasted blocks keep existing line endings and focus the last real block', () => {
  const source='原稿\n\n甲删乙\r\n\r\n## 下篇';
  const content='新段  \r\n换行\n\n尾声。';
  for (const nl of ['\r\n','\n']) {
    for (const [lead,left] of [['',nl+nl],['\n',nl],['\r\n\r\n','']]) {
      for (const [end,right] of [['',nl+nl],['\r\n',nl],['\n\r\n',''],['\n  \n',''],['\r\n\n\r\n','']]) {
        const doc=load(source),value=lead+content+end;
        const result=doc.replaceWithBlocks(2,2,{prefix:'甲',suffix:'乙',nl,terminal:'\r\n',value});
        const expected=source.replace('删',left+value+right);
        assert.equal(doc.serialize(),expected);
        assert.equal(MF.blockSyntax.body(MF.blockText(doc.li,doc.blocks[result.focusIndex])),'尾声。');
        assert.ok(doc.undo());
        assert.equal(doc.serialize(),source);
        assert.ok(doc.redo());
        assert.equal(doc.serialize(),expected);
        checkIndexes(doc);
      }
    }
  }
});

test('a block paste in context cannot absorb the next chapter or change a retained paragraph into a list', () => {
  for (const [suffix,value] of [['乙','~~~js\n甲'],['','~~~js\n甲'],['- [x] 乙','## 新段']]) {
    const source='甲删'+suffix+'\n\n## 下篇\n\n作者注。';
    const doc=load(source),revision=doc.revision;
    assert.equal(doc.replaceWithBlocks(0,0,{prefix:'甲',suffix,nl:'\n',terminal:'\n',value}),null);
    assert.equal(doc.serialize(),source);
    assert.equal(doc.revision,revision);
    assert.equal(doc.canUndo(),false);
    checkIndexes(doc);
  }
});

test('placing one object validates both fragments and the object in the document grammar', () => {
  const sample='前\n\n甲水位乙\r\n\r\n<!-- 旧  稿 -->  \n';
  const parts={prefix:'甲',suffix:'乙',type:'math',value:'$$\r\n水位\r\n$$',nl:'\r\n',terminal:'\r\n'};
  const doc=load(sample);
  const op=doc.replaceWithBlocks(2,2,parts);
  const expected=sample.replace('水位',()=>'\r\n\r\n'+parts.value+'\r\n\r\n');
  assert.equal(doc.serialize(),expected);
  assert.equal(doc.getBlock(op.focusIndex).type,'math');
  assert.ok(doc.undo());
  assert.equal(doc.serialize(),sample);
  assert.ok(doc.redo());
  assert.equal(doc.serialize(),expected);

  const denied=load(sample);
  denied.setSyntax({tables:false});
  const revision=denied.revision;
  for (const bad of [
    {prefix:'# 新标题'}, {suffix:'> 新引用'}, {value:'$$\r\n吐出'}, {type:'code'},
    {type:'table',value:'| a |\r\n| --- |\r\n| b |'}, {value:parts.value+'\r\n\r\n旁支'}
  ]) {
    assert.equal(denied.replaceWithBlocks(2,2,{...parts,...bad}),null);
    assert.equal(denied.serialize(),sample);
    assert.equal(denied.revision,revision);
    assert.equal(denied.canUndo(),false);
  }
  const failure=new Error('injected object history error');
  denied._record=()=>{ throw failure; };
  assertEditFailure(denied,failure,()=>denied.replaceWithBlocks(2,2,parts));
});

test('history publication failure rolls back the entire pending structure edit', () => {
  const doc = load('前\n\n- [x] 任务\n\n后');
  const history = {id:doc.getBlock(2).id,steps:['- [x] \n','- \n']};
  const failure = new Error('history failure');
  const record = doc._record;
  let count = 0;
  doc._record = function (...args) {
    record.apply(this,args);
    if (++count===3) throw failure;
  };
  assertEditFailure(doc,failure,()=>doc.mergeBlocks(2,2,'',{history,focusEmpty:true}));
  assert.equal(count,3);
});

function checkIndexes(doc) {
  assert.equal(doc.blockCount(), doc.blocks.length);
  assert.equal(doc.idIndex.size, doc.blocks.length);
  for (const [i, block] of doc.blocks.entries()) {
    assert.equal(doc.getBlock(i), block);
    assert.equal(doc.getBlockById(block.id), block);
    assert.equal(doc.indexOfId(block.id), i);
    assert.equal(doc.sourceLineOf(i), doc.serialize(0, i).split('\n').length);
  }
  assert.equal(doc.totalSourceLines(), doc.serialize().split('\n').length);
}

function checkReceipt(doc, before, receipt) {
  assert.equal(receipt.ok, true);
  assert.equal(receipt.beforeRevision, before.revision);
  assert.equal(receipt.revision, doc.revision);
  assert.equal(receipt.oldLines, before.lines);
  assert.equal(receipt.newLines, doc.totalSourceLines());
  assert.equal(receipt.lineDelta, receipt.newLines - receipt.oldLines);
  assert.equal(receipt.delta, receipt.insertedCount - receipt.removedCount);
  assert.equal(receipt.insertedCount, receipt.inserted.length);
  const ids = before.ids.slice();
  ids.splice(receipt.idx, receipt.removedCount, ...receipt.inserted.map(b => b.id));
  assert.deepEqual(ids, doc.blocks.map(b => b.id));
  checkIndexes(doc);
  return receipt;
}

function transact(doc, fn) {
  const before = { revision: doc.revision, lines: doc.totalSourceLines(), ids: doc.blocks.map(b => b.id) };
  return checkReceipt(doc, before, fn());
}

function batchState(doc) {
  return {
    text: doc.serialize(), blocks: state(doc), idIndex: new Map(doc.idIndex),
    sourceLines: doc.blocks.map((_, i) => doc.sourceLineOf(i)), totalSourceLines: doc.totalSourceLines(),
    refs: structuredClone(doc.refs), countsReady: doc.countsReady,
    charCount: doc.charCount, wordCount: doc.wordCount, revision: doc.revision
  };
}

function assertEditFailure(doc, error, run) {
  const before = batchState(doc);
  const changeSeq = doc.changeSeq;
  const history = structuredClone([doc.undoStack, doc.redoStack]);
  const availability = [doc.canUndo(), doc.canRedo()];
  const blocks = doc.blocks.slice();
  const undo = doc.undoStack.slice(), redo = doc.redoStack.slice();
  const fields = ['li', 'blocks', 'idIndex', 'sourceLines', 'refs', '_emptyStates', 'undoStack', 'redoStack'];
  const references = fields.map(field => doc[field]);
  const { h, bit, ids, total, size } = doc.sourceLines;
  const lineArrays = [h.slice(), bit.slice(), ids.slice()];

  assert.throws(run, err => err === error);
  assert.deepEqual(batchState(doc), before);
  assert.equal(doc.changeSeq, changeSeq);
  assert.deepEqual([doc.undoStack, doc.redoStack], history);
  assert.deepEqual([doc.canUndo(), doc.canRedo()], availability);
  fields.forEach((field, i) => assert.equal(doc[field], references[i], field));
  for (const [i, field] of ['h', 'bit', 'ids'].entries()) {
    assert.equal(doc.sourceLines[field], [h, bit, ids][i]);
    assert.deepEqual(doc.sourceLines[field], lineArrays[i]);
  }
  assert.deepEqual([doc.sourceLines.total, doc.sourceLines.size], [total, size]);
  blocks.forEach((block, i) => assert.equal(doc.blocks[i], block));
  undo.forEach((op, i) => assert.equal(doc.undoStack[i], op));
  redo.forEach((op, i) => assert.equal(doc.redoStack[i], op));
}

function structuralBatchDocument() {
  const text = 'alpha open\n\n# inside\n\nalpha close\n\n[link]: https://example.com/old\n\nlast';
  const doc = load(text);
  doc.setCounts(text.length, MF.countWords(text));
  return doc;
}

function replaceFenceAndRef(raw, block) {
  if (raw === 'alpha open\n') return { text: FENCE + 'txt\nbody\n', count: 1 };
  if (raw === 'alpha close\n') return { text: FENCE + '\n', count: 1 };
  if (block.type === 'refdef') return { text: '[link]: https://example.com/new\n', count: 1 };
  return null;
}

test('loads ordinary, empty, terminal LF and CRLF Markdown without a DOM', () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(typeof document, 'undefined');
  assert.equal(process.versions.electron, undefined);
  assert.equal(typeof MF.App, 'undefined');
  for (const text of ['first\n\n# second', '', 'end\n', 'end\n\n', '\n',
    '# first\r\n\r\nsecond', '\r\n\r\nend\r\n', '  \r\n\r\n']) {
    const doc = load(text);
    assert.equal(doc.serialize(), text);
    assert.equal(doc.revision, 0);
    assert.equal(doc.changeSeq, 0);
    assert.equal(doc.getBlockById(-1), undefined);
    assert.equal(doc.indexOfId(-1), -1);
    checkIndexes(doc);
    if (!text) assert.equal(doc.getBlock(0).empty, true);
  }

  const doc = load('old');
  doc.applyEdit(0, 'new');
  doc.undo();
  doc.setCounts(3, 1);
  const text = '[picture]: https://example.com/image.png\n\n';
  const lexed = MF.lex(text);
  doc.loadLexed(lexed.li, lexed.blocks, text);
  assert.equal(doc.li, lexed.li);
  assert.equal(doc.serialize(), text);
  assert.equal(doc.refs.picture.url, 'https://example.com/image.png');
  assert.deepEqual([doc.revision, doc.changeSeq, doc.charCount, doc.wordCount], [0, 0, 0, 0]);
  assert.equal(doc.countsReady, false);
  assert.equal(doc.canUndo(), false);
  assert.equal(doc.canRedo(), false);
});

test('cooperative construction indexes each batch once before publication and counts the same text as a local edit', async () => {
  const text = ('## 轻舟\r\n\r\n> 甲\n>\n> - **乙**\n\n\n风起。  \r\n\r\n').repeat(5000) + '末行';
  const doc = new MF.DocumentModel();
  const parsed = await MF.lexChunked(text,null,4096);
  let num=0, seen=0, line=1;
  for (const batch of doc.loadSteps(parsed.li,parsed.blocks,text)) {
    num++;
    for (const b of batch) {
      assert.equal(doc.getBlock(seen),b);
      assert.equal(doc.indexOfId(b.id),seen);
      assert.equal(doc.sourceLineOf(seen),line);
      line += MF.blockText(doc.li,b).split('\n').length-1;
      seen++;
    }
  }
  assert.ok(num > 1);
  assert.equal(seen,doc.blockCount());
  assert.equal(line,text.split('\n').length);
  assert.equal(doc.serialize(),text);
  const {chars,words} = await MF.work.inSlices(doc.countSteps(),()=>true);
  assert.equal(chars,text.length);
  assert.equal(words,MF.countWords(text));
  doc.setCounts(chars,words);
  const middle = doc.blocks.findIndex((b,i)=>i>seen/2 && b.type==='heading');
  assert.ok(doc.applyEdit(middle,'## 轻舟中\r\n'));
  assert.deepEqual([doc.wordCount,doc.charCount],[words+1,chars+1]);
  doc.undo();
  assert.equal(doc.serialize(),text);
  assert.deepEqual([doc.wordCount,doc.charCount],[words,chars]);
});

test('edits with stable anchors, shifts source lines and maintains ready counts', () => {
  const original = 'one\r\n\r\nlast';
  const doc = load(original);
  const before = state(doc);
  const first = doc.getBlock(0);
  const last = doc.getBlock(2);
  const sourceLine = last.start;
  doc.setCounts(original.length, 2);
  const editedRaw = 'one two\r\nthree\r\n';
  const edit = transact(doc, () => doc.applyEdit(0, editedRaw));
  assert.deepEqual([edit.idx, edit.removedCount, edit.focusIndex, edit.lineDelta], [0, 1, 0, 1]);
  assert.equal(edit.fullRefresh, false);
  assert.equal(edit.anyHeading, false);
  assert.equal(edit.touchesRefs, false);
  assert.equal(doc.getBlock(0).id, first.id);
  assert.equal(doc.getBlock(2), last);
  assert.equal(last.start, sourceLine);
  assert.equal(doc.sourceGutter(2, 2), '4\n5');
  assert.deepEqual([doc.charCount, doc.wordCount], [doc.serialize().length, 4]);
  const after = state(doc);

  const undo = transact(doc, () => doc.undo());
  assert.deepEqual([undo.beforeRevision, undo.revision, doc.changeSeq], [1, 0, 1]);
  assert.deepEqual(state(doc), before);
  assert.deepEqual([doc.charCount, doc.wordCount], [original.length, 2]);
  assert.equal(doc.sourceGutter(2, 1), '3');
  const redo = transact(doc, () => doc.redo());
  assert.deepEqual([redo.beforeRevision, redo.revision, doc.changeSeq], [0, 1, 1]);
  assert.deepEqual(state(doc), after);
  assert.deepEqual([doc.charCount, doc.wordCount], [doc.serialize().length, 4]);

  doc.undo();
  const branch = transact(doc, () => doc.applyEdit(0, 'branch\r\n'));
  assert.deepEqual([branch.beforeRevision, branch.revision, doc.changeSeq], [0, 2, 2]);
  assert.equal(doc.canRedo(), false);
  const unrecorded = transact(doc, () => doc.applyEdit(0, 'unrecorded\r\n', { record: false }));
  assert.equal(unrecorded.revision, 3);
  assert.equal(doc.undoStack.length, 1);
  assert.equal(doc.undo(), null);
  doc.clearCounts();
  assert.equal(doc.countsReady, false);
});

test('an empty paragraph from Enter and one from reopening accept the same next character', () => {
  const visible = doc => doc.blocks.map((b,i) =>
    [b.type, !!b.empty, !!b.hadNl, doc.sourceLineOf(i), MF.blockText(doc.li,b)]);
  for (const nl of ['\n','\r\n']) {
    const original = '甲乙'+nl, split = '甲'+nl.repeat(3)+'乙'+nl;
    const doc = load(original);
    const {focusIndex} = doc.splitBlockIntoTwo(0,'甲','乙',{emptyBeforeRight:true});
    assert.equal(doc.serialize(),split);
    assert.equal(focusIndex,2);
    const reopened = load(doc.serialize());
    assert.deepEqual(visible(doc),visible(reopened));
    for (const draft of [doc,reopened]) {
      assert.equal(draft.getBlock(focusIndex).empty,true);
      assert.equal(draft.sourceLineOf(focusIndex),3);
      draft.applyEdit(focusIndex,'中'+nl);
      assert.equal(draft.serialize(),['甲','','中','','乙',''].join(nl));
      draft.undo();
      assert.equal(draft.serialize(),split);
    }
    doc.undo();
    assert.equal(doc.serialize(),original);
  }
});

test('split can open an empty paragraph before the right-hand content in one undo step', () => {
  const doc = load('one two');
  const original = state(doc);
  const split = transact(doc, () => doc.splitBlockIntoTwo(0, 'one', 'two', { emptyBeforeRight: true }));
  assert.equal(split.focusIndex, 2);
  assert.equal(doc.getBlock(2).type, 'paragraph');
  assert.equal(doc.getBlock(2).empty, true);
  assert.equal(doc.getBlock(4).type, 'paragraph');
  assert.ok(/two/.test(doc.serialize()));
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), original);
});

test('split uses the local line ending and keeps supplied internal separators', () => {
  const cases = [
    ['one two\r\n', 0, 'one', 'two', {}, 'one\r\n\r\ntwo\r\n'],
    ['one two\r\n', 0, 'one', 'two', { emptyBeforeRight: true }, 'one\r\n\r\n\r\ntwo\r\n'],
    ['# earlier\n\none two\r\n\r\n# later\n', 2, 'one', 'two', {},
      '# earlier\n\none\r\n\r\ntwo\r\n\r\n# later\n'],
    ['# earlier\n\r\none two', 2, 'one', 'two', {}, '# earlier\n\r\none\r\n\r\ntwo\r\n'],
    ['one\r\ntwo three\n', 0, 'one\r\ntwo', 'three', {}, 'one\r\ntwo\n\nthree\n'],
    ['one\r\ntwo three', 0, 'one\r\ntwo', 'three', {}, 'one\r\ntwo\r\n\r\nthree\r\n'],
    ['one', 0, 'one', '', {}, 'one\n\n']
  ];
  for (const [original, idx, left, right, opts, expected] of cases) {
    const doc = load(original);
    transact(doc, () => doc.splitBlockIntoTwo(idx, left, right, opts));
    assert.equal(doc.serialize(), expected);
    transact(doc, () => doc.undo());
    assert.equal(doc.serialize(), original);
    transact(doc, () => doc.redo());
    assert.equal(doc.serialize(), expected);
  }
});

test('guarded merge rejects a new list or an absorbed neighbor without publishing history', () => {
  const doc = load('1\n\n. 甲\n\n后文');
  const original = state(doc);
  const guard = {joinTypes:['paragraph']};
  assert.equal(doc.mergeBlocks(0,2,'1. 甲\n',guard),null);
  assert.deepEqual(state(doc),original);
  assert.equal(doc.canUndo(),false);
  assert.equal(doc.revision,0);
  const adjacent = load('甲\n\n乙\n# 标题\n');
  const untouched = state(adjacent);
  assert.equal(adjacent.mergeBlocks(0,2,'甲乙',guard),null);
  assert.deepEqual(state(adjacent),untouched);
  assert.equal(adjacent.canUndo(),false);
  checkIndexes(adjacent);
});

test('rich split and heading insertion preserve EOF and have a single undo entry', () => {
  const doc = load('甲乙');
  transact(doc, () => doc.splitBlockIntoTwo(0,'甲','乙',{preserveTerminal:true}));
  assert.equal(doc.serialize(),'甲\n\n乙');
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(),'甲乙');
  const title = load('原文\r\n---');
  const inserted = transact(title, () => title.insertEmptyParagraphBefore(0,{headingRaw:'新文\r\n---'}));
  assert.equal(title.serialize(),'\r\n新文\r\n---');
  assert.ok(title.getBlock(inserted.focusIndex).empty);
  transact(title, () => title.undo());
  assert.equal(title.serialize(),'原文\r\n---');
  assert.equal(title.canUndo(),false);
});

test('consecutive Enter at a CRLF heading and its empty paragraph keeps CRLF through reopen', () => {
  const original = '### first\r\n\r\n### second\r\n';
  const doc = load(original);
  const first = transact(doc, () => doc.splitBlockIntoTwo(0, '### first', ''));
  assert.equal(doc.serialize(), '### first\r\n\r\n\r\n### second\r\n');
  transact(doc, () => doc.splitBlockIntoTwo(first.focusIndex, '', ''));
  const saved = '### first\r\n\r\n\r\n\r\n### second\r\n';
  assert.equal(doc.serialize(), saved);
  const reopened = load(saved);
  assert.equal(reopened.serialize(), saved);
  assert.equal(reopened.blocks.filter(block => block.empty).length, 2);
  checkIndexes(reopened);
});

test('insert, append and empty replacement take their separators from live blocks', () => {
  const original = '# first\n\r\nlast';
  const doc = load(original);
  const inserted = transact(doc, () => doc.insertEmptyParagraphBefore(2));
  assert.equal(doc.serialize(), '# first\n\r\n\r\nlast');
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(), original);
  transact(doc, () => doc.redo());
  assert.equal(doc.serialize(), '# first\n\r\n\r\nlast');

  const last = inserted.focusIndex + 2;
  transact(doc, () => doc.applyEdit(last, 'last\n'));
  const appended = transact(doc, () => doc.appendEmptyParagraphAfter(last, true));
  assert.equal(doc.serialize(), '# first\n\r\n\r\nlast\n');
  const empty = doc.getBlock(appended.focusIndex);
  empty.empty = empty.ephemeral = false;
  transact(doc, () => doc.applyEdit(appended.focusIndex, 'new tail'));
  assert.equal(doc.serialize(), '# first\n\r\n\r\nlast\n\nnew tail');

  const crlf = load('# first\r\n\r\nlast');
  transact(crlf, () => crlf.appendEmptyParagraphAfter(2, false));
  assert.equal(crlf.serialize(), '# first\r\n\r\nlast\r\n\r\n');
  transact(crlf, () => crlf.undo());
  transact(crlf, () => crlf.replaceBlocks(2, 1, []));
  assert.equal(crlf.serialize(), '# first\r\n\r\n\r\n');
});

test('splits, merges, inserts, converts and removes empty paragraphs', () => {
  const doc = load('hello world');
  const original = state(doc);
  const split = transact(doc, () => doc.splitBlockIntoTwo(0, 'hello', 'world'));
  assert.equal(split.focusIndex, 2);
  assert.equal(doc.serialize(), 'hello\n\nworld\n');
  const splitState = state(doc);
  const merge = transact(doc, () => doc.mergeBlocks(0, split.focusIndex, 'hello world'));
  assert.equal(merge.focusIndex, 0);
  assert.deepEqual(state(doc), original);
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), splitState);

  const before = transact(doc, () => doc.insertEmptyParagraphBefore(2));
  assert.equal(before.focusIndex, 2);
  assert.equal(doc.getBlock(2).empty, true);
  assert.equal(doc.getBlock(2).id, splitState[2][0]);
  assert.equal(doc.serialize(), 'hello\n\n\nworld\n');
  const insertedState = state(doc);
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), splitState);
  transact(doc, () => doc.redo());
  assert.deepEqual(state(doc), insertedState);

  const appended = transact(doc, () => doc.appendEmptyParagraphAfter(doc.blocks.length - 1, false));
  assert.equal(doc.getBlock(appended.focusIndex).empty, true);
  assert.equal(doc.serialize(), 'hello\n\n\nworld\n\n');
  transact(doc, () => doc.removeEmptyBlockAt(appended.focusIndex));
  assert.equal(doc.serialize(), 'hello\n\n\nworld\n');
  transact(doc, () => doc.convertBlockToEmptyParagraph(0));
  assert.equal(doc.getBlock(0).empty, true);
  assert.equal(doc.serialize(), '\n\nworld\n');
  assert.equal(doc.convertBlockToEmptyParagraph(0).changed, false);
  assert.equal(doc.removeEmptyBlockAt(0), null);
});

test('ephemeral paragraph undo restores a dormant separator and committed flags', () => {
  const doc = load('text');
  const original = state(doc);
  const appended = transact(doc, () => doc.appendEmptyParagraphAfter(0, true));
  const placeholder = state(doc);
  assert.equal(appended.focusIndex, 2);
  assert.equal(doc.serialize(), 'text\n');
  assert.equal(doc.sourceLineOf(appended.focusIndex), 2);
  const empty = doc.getBlock(appended.focusIndex);
  empty.empty = empty.ephemeral = false; // Rich editor commit clears live flags first.
  transact(doc, () => doc.applyEdit(appended.focusIndex, 'written'));
  const written = state(doc);
  assert.equal(doc.serialize(), 'text\n\nwritten');
  assert.equal(doc.sourceLineOf(appended.focusIndex), 3);
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), placeholder);
  assert.equal(doc.serialize(), 'text\n');
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), original);
  transact(doc, () => doc.redo());
  assert.deepEqual(state(doc), placeholder);
  transact(doc, () => doc.redo());
  assert.deepEqual(state(doc), written);
});

test('a plain edit rolls back revision and redo clearing when recording throws', () => {
  const doc = load('paragraph\n\ntail');
  doc.applyEdit(0, 'earlier edit\n');
  doc.applyEdit(0, 'future edit\n');
  doc.undo();
  doc.setCounts(doc.serialize().length, MF.countWords(doc.serialize()));
  const error = new Error('record failed after clearing redo');
  const before = batchState(doc);
  const record = doc._record;
  doc._record = function (op, receipt) {
    record.call(this, op, receipt);
    assert.equal(this.serialize(), 'replacement with\nmore words\n\ntail');
    assert.equal(this.revision, 3);
    assert.equal(this.canRedo(), false);
    throw error;
  };
  assertEditFailure(doc, error, () => doc.applyEdit(0, 'replacement with\nmore words\n', {
    beforeCommit() { assert.deepEqual(batchState(doc), before); }
  }));
  delete doc._record;
  transact(doc, () => doc.redo());
  transact(doc, () => doc.undo());
  assert.deepEqual(batchState(doc), before);
  transact(doc, () => doc.applyEdit(0, 'replacement with\nmore words\n'));
  assert.equal(doc.revision, 3);
  assert.equal(doc.undoStack.length, 2);
});

test('a split rolls back the splice and a pruned history entry when recording throws', () => {
  const doc = load('start\n\ntail');
  for (let i = 0; i < 300; i++) doc.applyEdit(0, 'edit ' + i + '\n');
  const first = doc.undoStack[0];
  const error = new Error('record failed after pruning history');
  const record = doc._record;
  doc._record = function (op, receipt) {
    record.call(this, op, receipt);
    assert.equal(this.blockCount(), 5);
    assert.equal(this.undoStack.length, 300);
    assert.notEqual(this.undoStack[0], first);
    throw error;
  };
  assertEditFailure(doc, error, () => doc.splitBlockIntoTwo(0, 'left', 'right'));
  delete doc._record;
  const before = batchState(doc);
  transact(doc, () => doc.splitBlockIntoTwo(0, 'left', 'right'));
  transact(doc, () => doc.undo());
  assert.deepEqual(batchState(doc), before);
});

test('an exact staged replacement rolls back partially updated source lines', () => {
  const doc = load('text');
  const { focusIndex } = doc.appendEmptyParagraphAfter(0, true);
  const original = doc.getBlock(focusIndex);
  const { set } = doc.sourceLines;
  const error = new Error('source line update failed');
  doc.sourceLines.set = function (idx, height) {
    set.call(this, idx, height);
    if (idx === focusIndex) {
      assert.equal(this.get(idx - 1), 1);
      throw error;
    }
  };
  const blocks = [{ ...original, raw: 'written\n', empty: false, ephemeral: false }];
  const replace = () => doc.replaceBlocks(focusIndex, 1, blocks, { stage: true, exact: true });
  assertEditFailure(doc, error, replace);
  delete doc.sourceLines.set;
  const receipt = transact(doc, replace);
  assert.equal(receipt.revision, 1);
  assert.equal(doc.undoStack.length, 1);
  assert.equal(doc.getBlock(focusIndex).id, original.id);
  assert.equal(doc.serialize(), 'text\n\nwritten\n');
});

test('a reference refresh failure rolls back a structural edit and its statistics', () => {
  const doc = structuralBatchDocument();
  const { collectRefDefs } = MF;
  const error = new Error('reference refresh failed');
  const before = batchState(doc);
  MF.collectRefDefs = (li, blocks) => {
    assert.equal(blocks, doc.blocks);
    assert.equal(collectRefDefs(li, blocks).link.url, 'https://example.com/new');
    assert.notEqual(doc.charCount, before.charCount);
    assert.notEqual(doc.wordCount, before.wordCount);
    throw error;
  };
  const edit = () => doc.applyEdit(6, '[link]: https://example.com/new\n\nmore words here\n');
  try {
    assertEditFailure(doc, error, edit);
  } finally {
    MF.collectRefDefs = collectRefDefs;
  }
  const receipt = transact(doc, edit);
  assert.ok(receipt.delta > 0);
  assert.equal(doc.refs.link.url, 'https://example.com/new');
});

test('undo rolls back when publishing redo history fails with or without a syntax switch', () => {
  for (const changedSyntax of [false, true]) {
    const doc = load('| header |\n| --- |\nold\n\ntail');
    const initial = doc.serialize();
    doc.applyEdit(0, '| header |\n| --- |\nnew\n');
    if (changedSyntax) doc.setSyntax({ tables: false });
    const error = new Error('redo publication failed');
    Object.defineProperty(doc.redoStack, 'push', {
      configurable: true,
      value(op) {
        Array.prototype.push.call(this, op);
        assert.equal(doc.serialize(), initial);
        assert.equal(doc.canUndo(), false);
        throw error;
      }
    });
    assertEditFailure(doc, error, () => doc.undo());
    delete doc.redoStack.push;
    transact(doc, () => doc.undo());
    assert.equal(doc.serialize(), initial);
    transact(doc, () => doc.redo());
    assert.match(doc.serialize(), /\bnew\b/);
  }
});

test('front splits shift the origin, keep suffix positions and survive mixed undo/redo', () => {
  const doc = load('paragraph\n\n'.repeat(50) + 'tail');
  const index = doc.idIndex, set = index.set;
  const tail = doc.blocks.at(-1);
  let writes = 0;
  index.set = function (id, position) { writes++; return set.call(this, id, position); };
  doc.applyEdit(2, 'a\n\nb\n');
  assert.ok(writes < 10);
  assert.equal(index.get(tail.id), 102);
  doc.applyEdit(100, 'c\n\nd\n');
  const verify = () => {
    checkIndexes(doc);
    assert.deepEqual(new Map(doc.idIndex), new Map(doc.blocks.map((b, i) => [b.id, i])));
  };
  verify();
  for (const action of ['undo', 'undo', 'redo', 'redo']) {
    assert.ok(doc[action]());
    verify();
  }
});

test('a successful small edit updates the existing indexes only within its splice', () => {
  const doc = load('paragraph\n\n'.repeat(1000) + 'tail');
  const { blocks, idIndex, sourceLines } = doc;
  const { h, bit } = sourceLines;
  const setId = idIndex.set;
  const idx = 1000;
  let updates = 0;
  idIndex.set = function (id, position) {
    assert.equal(position, idx);
    updates++;
    return setId.call(this, id, position);
  };
  const receipt = doc.applyEdit(idx, 'new\nline\n');
  assert.equal(receipt.insertedCount, 1);
  assert.equal(receipt.lineDelta, 1);
  assert.equal(doc.sourceLineOf(idx + 1), idx + 3);
  assert.equal(updates, 1);
  assert.equal(doc.blocks, blocks);
  assert.equal(doc.idIndex, idIndex);
  assert.equal(doc.sourceLines, sourceLines);
  assert.equal(sourceLines.h, h);
  assert.equal(sourceLines.bit, bit);
});

test('a disjoint structural batch reports one splice and replays atomically', () => {
  const doc = load('prefix\n\nleft\n\nkeep\n\nright\n\nend');
  const initial = batchState(doc);
  const kept = doc.getBlock(4);
  const tail = doc.getBlock(8);
  let prepared = 0;
  const batch = transact(doc, () => doc.applyBatchReplace(raw => {
    if (raw === 'left\n') return { text: '# left\n', count: 1 };
    if (raw === 'right\n') return { text: 'right one\n\nright two\n', count: 2 };
    return null;
  }, { beforeCommit() { assert.deepEqual(batchState(doc), initial); prepared++; } }));
  assert.equal(prepared, 1);
  assert.equal(batch.fullRefresh, true);
  assert.equal(batch.anyHeading, true);
  assert.equal(batch.touchesRefs, false);
  assert.equal(batch.totalReplaced, 3);
  assert.deepEqual([batch.idx, batch.removedCount, batch.insertedCount, batch.lineDelta], [2, 5, 7, 2]);
  assert.equal(doc.getBlockById(kept.id), kept);
  assert.equal(doc.getBlockById(tail.id), tail);
  assert.deepEqual(batch.inserted, doc.blocks.slice(batch.idx, batch.idx + batch.insertedCount));
  assert.deepEqual(partition(doc), partition(load(doc.serialize())));
  assert.equal(doc.undoStack.length, 1);
  const edited = batchState(doc);

  const op = doc.undoStack[0];
  const first = op.batch[0];
  const id = first.id;
  first.id = -1;
  assert.equal(doc.undo({ beforeCommit() { assert.fail('invalid history cannot prepare a commit'); } }), null);
  assert.deepEqual(batchState(doc), edited);
  assert.equal(doc.revision, 1);
  assert.equal(doc.undoStack[0], op);
  assert.equal(doc.canRedo(), false);
  first.id = id;
  transact(doc, () => doc.undo());
  assert.deepEqual(batchState(doc), initial);
  assert.equal(doc.revision, 0);

  const last = op.batch.at(-1);
  last.beforeCount++;
  assert.equal(doc.redo({ beforeCommit() { assert.fail('invalid history cannot prepare a commit'); } }), null);
  assert.deepEqual(batchState(doc), initial);
  assert.equal(doc.redoStack[0], op);
  assert.equal(doc.canUndo(), false);
  last.beforeCount--;
  transact(doc, () => doc.redo());
  assert.deepEqual(batchState(doc), edited);
  assert.equal(doc.revision, 1);
});

test('a full-span batch reuses the live blocks for its refresh receipt', () => {
  const doc = load('first\n\n# middle\n\nlast');
  const heading = doc.getBlock(2);
  const batch = transact(doc, () => doc.applyBatchReplace(raw => {
    if (raw === 'first\n' || raw === 'last') return { text: raw.toUpperCase(), count: 1 };
    return null;
  }));
  assert.equal(batch.fullRefresh, true);
  assert.equal(batch.inserted, doc.blocks);
  assert.deepEqual([batch.idx, batch.removedCount, batch.insertedCount, batch.totalReplaced], [0, 5, 5, 2]);
  assert.equal(doc.getBlock(2), heading);
});

test('batch callbacks visit later matches before an opening fence consumes them', () => {
  const doc = load('before\n\nopen\n\n# middle\n\nclose\n\n# after');
  const before = state(doc);
  const first = doc.getBlock(0);
  const last = doc.blocks.at(-1);
  const batch = transact(doc, () => doc.applyBatchReplace(raw => {
    if (raw === 'open\n') return { text: FENCE + 'txt\n', count: 1 };
    if (raw === 'close\n') return { text: FENCE + '\n', count: 1 };
    return null;
  }));
  assert.equal(batch.totalReplaced, 2);
  assert.equal(batch.anyHeading, true);
  assert.equal(doc.getBlock(0), first);
  assert.equal(doc.blocks.at(-1), last);
  assert.equal(doc.getBlock(2).closed, true);
  assert.equal(MF.blockText(doc.li, doc.getBlock(2)), FENCE + 'txt\n\n# middle\n\n' + FENCE + '\n');
  assert.deepEqual(partition(doc), partition(load(doc.serialize())));
  const after = state(doc);
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), before);
  transact(doc, () => doc.redo());
  assert.deepEqual(state(doc), after);
});

test('batch callback failure after a match leaves the document and selection untouched', () => {
  const doc = load('alpha\n\nalpha');
  const error = new Error('second match failed');
  const before = batchState(doc);
  let matches = 0;
  assertEditFailure(doc, error, () => doc.applyBatchReplace(raw => {
    assert.deepEqual(batchState(doc), before);
    if (++matches === 2) throw error;
    return { text: raw.replace('alpha', 'beta'), count: 1 };
  }, { beforeCommit() { assert.fail('callback failure cannot prepare a commit'); } }));
  assert.equal(matches, 2);
});

test('batch finalization failure discards plain and structural replacements', () => {
  const plain = load('alpha\n\nalpha');
  const structural = structuralBatchDocument();
  const error = new Error('batch finalization failed');
  for (const [doc, replace] of [
    [plain, raw => ({ text: raw.replace('alpha', 'beta'), count: 1 })],
    [structural, replaceFenceAndRef]
  ]) {
    const before = batchState(doc);
    const finish = doc._finishRangeBatch;
    doc._finishRangeBatch = function (changes) {
      assert.notEqual(this, doc);
      const normalized = finish.call(this, changes);
      assert.deepEqual(batchState(doc), before);
      if (doc === structural) {
        assert.ok(normalized);
        assert.equal(this.getBlock(0).closed, true);
        assert.equal(this.refs.link.url, 'https://example.com/new');
        assert.equal(this.totalSourceLines(), before.totalSourceLines + 1);
        assert.notEqual(this.charCount, before.charCount);
        assert.notEqual(this.wordCount, before.wordCount);
      }
      throw error;
    };
    assertEditFailure(doc, error, () => doc.applyBatchReplace(replace, {
      beforeCommit() { assert.fail('finalization failure cannot prepare a commit'); }
    }));
  }
});

test('batch beforeCommit failure leaves the live document untouched after finalization', () => {
  const doc = structuralBatchDocument();
  const before = batchState(doc);
  const error = new Error('beforeCommit failed');
  const finish = doc._finishRangeBatch;
  let finalized = false;
  doc._finishRangeBatch = function (changes) {
    const normalized = finish.call(this, changes);
    finalized = true;
    return normalized;
  };
  assertEditFailure(doc, error, () => doc.applyBatchReplace(replaceFenceAndRef, {
    beforeCommit() {
      assert.equal(finalized, true);
      assert.deepEqual(batchState(doc), before);
      throw error;
    }
  }));
});

test('batch record failure rolls back publication with existing undo and redo history', () => {
  const doc = structuralBatchDocument();
  doc.applyEdit(doc.blocks.length - 1, 'earlier edit');
  doc.applyEdit(doc.blocks.length - 1, 'future edit');
  doc.undo();
  assert.equal(doc.canUndo(), true);
  assert.equal(doc.canRedo(), true);
  const before = batchState(doc);
  const error = new Error('history publication failed');
  const record = doc._record;
  doc._record = function (op, receipt) {
    assert.equal(this, doc);
    assert.equal(this.revision, 3);
    assert.equal(this.refs.link.url, 'https://example.com/new');
    record.call(this, op, receipt);
    assert.equal(this.undoStack.length, 2);
    assert.equal(this.canRedo(), false);
    throw error;
  };
  assertEditFailure(doc, error, () => doc.applyBatchReplace(replaceFenceAndRef, {
    beforeCommit() { assert.deepEqual(batchState(doc), before); }
  }));
  transact(doc, () => doc.redo());
  assert.equal(doc.revision, 2);
  transact(doc, () => doc.undo());
  assert.deepEqual(batchState(doc), before);
});

test('a fence and changed reference replay together in one undo and redo', () => {
  const doc = structuralBatchDocument();
  const before = batchState(doc);
  const receipt = transact(doc, () => doc.applyBatchReplace(replaceFenceAndRef));
  assert.equal(receipt.totalReplaced, 3);
  assert.equal(receipt.touchesRefs, true);
  assert.equal(receipt.lineDelta, 1);
  assert.equal(doc.getBlock(0).closed, true);
  assert.equal(doc.refs.link.url, 'https://example.com/new');
  assert.equal(doc.serialize(), FENCE + 'txt\nbody\n\n# inside\n\n' + FENCE +
    '\n\n[link]: https://example.com/new\n\nlast');
  assert.deepEqual(partition(doc), partition(load(doc.serialize())));
  assert.deepEqual([doc.charCount, doc.wordCount], [doc.serialize().length, MF.countWords(doc.serialize())]);
  const after = batchState(doc);
  assert.equal(after.revision, 1);
  assert.equal(doc.undoStack.length, 1);
  transact(doc, () => doc.undo());
  assert.deepEqual(batchState(doc), before);
  transact(doc, () => doc.redo());
  assert.deepEqual(batchState(doc), after);
  assert.equal(doc.changeSeq, 1);
});

test('a normalized full-span batch returns the published block array', () => {
  const doc = load('open\n\nclose');
  const receipt = transact(doc, () => doc.applyBatchReplace(raw =>
    ({ text: FENCE + (raw.endsWith('\n') ? 'txt\n' : ''), count: 1 })));
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.getBlock(0).closed, true);
  assert.equal(receipt.inserted, doc.blocks);
});

test('reparses fence and YAML boundaries and restores original block snapshots', () => {
  const doc = load('before\n\nold\n\ncode body\n' + FENCE + '\n\n# tail');
  const before = state(doc);
  const closeFence = transact(doc, () => doc.applyEdit(2, FENCE + 'txt\n'));
  assert.equal(closeFence.anyHeading, true);
  assert.equal(doc.getBlock(2).closed, true);
  assert.equal(doc.blocks.at(-1).type, 'heading');
  const fenced = state(doc);
  transact(doc, () => doc.applyEdit(2, 'old\n\ncode body\n'));
  assert.equal(doc.blocks.some(b => b.type === 'code'), false);
  assert.deepEqual(partition(doc), partition(load(doc.serialize())));
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), fenced);
  transact(doc, () => doc.undo());
  assert.deepEqual(state(doc), before);

  const yaml = load('---\n\nkey: value\n\nlast');
  const yamlBefore = state(yaml);
  const closing = transact(yaml, () => yaml.applyEdit(4, '...'));
  assert.deepEqual([closing.idx, closing.removedCount, closing.insertedCount], [0, 5, 1]);
  assert.equal(yaml.getBlock(0).type, 'frontmatter');
  const yamlClosed = state(yaml);
  transact(yaml, () => yaml.applyEdit(0, '---\n\nkey: value\n\nlast'));
  assert.equal(yaml.getBlock(0).type, 'hr');
  assert.deepEqual(partition(yaml), partition(load(yaml.serialize())));
  transact(yaml, () => yaml.undo());
  assert.deepEqual(state(yaml), yamlClosed);
  transact(yaml, () => yaml.undo());
  assert.deepEqual(state(yaml), yamlBefore);
});

test('reference image edits refresh the reference map and skip data URLs in word counts', () => {
  const original = '![icon][icon]\n\nplaceholder';
  const doc = load(original);
  doc.setCounts(original.length, 3);
  const first = 'data:image/png;base64,AAAA';
  const second = 'data:image/gif;base64,BBBB';
  const add = transact(doc, () => doc.applyEdit(2, '[icon]: ' + first));
  assert.equal(add.touchesRefs, true);
  assert.equal(doc.refs.icon.isDataImg, true);
  assert.equal(doc.refs.icon.url, first);
  assert.deepEqual([doc.charCount, doc.wordCount], [doc.serialize().length, 2]);
  assert.equal(transact(doc, () => doc.applyEdit(2, '[icon]: ' + second)).touchesRefs, true);
  assert.equal(doc.refs.icon.url, second);
  const batch = transact(doc, () => doc.applyBatchReplace((raw, block) =>
    block.type === 'refdef' ? { text: 'removed image', count: 1 } : null));
  assert.equal(batch.fullRefresh, true);
  assert.equal(batch.touchesRefs, true);
  assert.equal(doc.refs.icon, undefined);
  assert.deepEqual([doc.charCount, doc.wordCount], [doc.serialize().length, 4]);
  assert.equal(transact(doc, () => doc.undo()).touchesRefs, true);
  assert.equal(doc.refs.icon.url, second);
  assert.equal(transact(doc, () => doc.undo()).touchesRefs, true);
  assert.equal(doc.refs.icon.url, first);
  assert.equal(transact(doc, () => doc.undo()).touchesRefs, true);
  assert.equal(doc.refs.icon, undefined);
  assert.equal(doc.serialize(), original);
  assert.equal(transact(doc, () => doc.redo()).touchesRefs, true);
  assert.equal(doc.refs.icon.url, first);
});

test('invalid ranges, unchanged edits and empty history leave selection hooks untouched', () => {
  const doc = load('unchanged');
  const initial = state(doc);
  const opts = { beforeCommit() { assert.fail('a no-op cannot prepare a commit'); } };
  for (const receipt of [doc.applyEdit(0,'unchanged',opts),doc.mergeBlocks(0,0,'unchanged',opts)]) {
    assert.equal(receipt.ok,true);
    assert.equal(receipt.changed,false);
    assert.equal(receipt.focusIndex,0);
    assert.equal(receipt.removedCount + receipt.insertedCount,0);
    assert.equal(receipt.beforeRevision,receipt.revision);
  }
  assert.equal(doc.applyEdit(-1, 'invalid', opts), null);
  assert.equal(doc.mergeBlocks(0, 1, 'invalid', opts), null);
  assert.equal(doc.applyBatchReplace(() => null, opts), null);
  assert.equal(doc.applyBatchReplace(raw => ({ text: raw, count: 1 }), opts), null);
  assert.equal(doc.undo(opts), null);
  assert.equal(doc.redo(opts), null);
  assert.equal(doc.revision, 0);
  assert.deepEqual(state(doc), initial);
});

test('syntax repartition preserves bytes, revisions and undo/redo through changed block boundaries', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = ['# 文档', '', '| 表格 |', '---', '行', '', '[^注]: 首段', '', '\t续段', '', '结尾', ''].join(eol);
    const doc = load(text);
    const headingId = doc.blocks[0].id;
    const tableIndex = doc.blocks.findIndex(b => b.type === 'table');
    const tableRaw = doc.serialize(tableIndex, 1);
    transact(doc, () => doc.applyEdit(tableIndex, tableRaw.replace('表格', '修订')));
    const edited = doc.serialize();
    const revision = doc.revision;
    const commonMark = { tables: false, footnotes: false };
    assert.equal(doc.setSyntax(commonMark), true);
    assert.equal(doc.blocks[0].id, headingId);
    assert.equal(doc.serialize(), edited);
    assert.equal(doc.revision, revision);
    const expected = new MF.DocumentModel(commonMark);
    expected.load(edited);
    assert.deepEqual(partition(doc), partition(expected));
    transact(doc, () => doc.undo());
    assert.equal(doc.serialize(), text);
    assert.equal(doc.revision, 0);
    expected.load(text);
    assert.deepEqual(partition(doc), partition(expected));
    assert.equal(doc.setSyntax({ tables: false, footnotes: true }), true);
    assert.equal(doc.blocks.find(b => b.type === 'footnote').footnoteId, '注');
    transact(doc, () => doc.redo());
    assert.equal(doc.serialize(), edited);
    assert.equal(doc.revision, revision);
  }
});

test('batched history remains atomic across a table and footnote syntax switch', () => {
  const raw = '| x |\n| --- |\nrow\n\n[^n]: x\n\n    x\n\ntrailing\n';
  const doc = load(raw);
  transact(doc, () => doc.applyBatchReplace(text => {
    const count = (text.match(/x/g) || []).length;
    return { text: text.replaceAll('x', 'edited'), count };
  }));
  const edited = doc.serialize();
  doc.setSyntax({ tables: false, footnotes: false });
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(), raw);
  assert.equal(doc.revision, 0);
  transact(doc, () => doc.redo());
  assert.equal(doc.serialize(), edited);
});

test('undo and redo restore exact source after switching away and back to the same syntax', () => {
  for (const eol of ['\n', '\r\n']) {
    const original = ['前言', '', '[^n]: 脚注', '', '    续段', '', '末段', ''].join(eol);
    const doc = load(original);
    const lastParagraph = doc.blocks.findIndex((_, idx) => doc.serialize(idx, 1) === '末段' + eol);
    assert.ok(lastParagraph >= 0);
    transact(doc, () => doc.applyEdit(lastParagraph, ''));
    const edited = doc.serialize();
    doc.setSyntax({ tables: false, footnotes: false });
    doc.setSyntax({});
    transact(doc, () => doc.undo());
    assert.equal(doc.serialize(), original);
    transact(doc, () => doc.redo());
    assert.equal(doc.serialize(), edited);
  }
});

test('footnote indentation changes reparse locally with current options and chunked boundaries', async () => {
  const text = '前言\r\n\r\n[^续]: 首段\r\n\r\n续段\r\n\r\n尾段\r\n\r\n# 稳定尾部\r\n';
  const doc = load(text);
  const continuation = doc.blocks.findIndex(b => doc.serialize(doc.indexOfId(b.id), 1) === '续段\r\n');
  transact(doc, () => doc.applyEdit(continuation, '    续段\r\n'));
  const edited = doc.serialize();
  assert.match(doc.serialize(doc.blocks.findIndex(b => b.type === 'footnote'), 1), /\r\n\r\n    续段/);
  for (const opts of [{}, { tables: false, footnotes: false }]) {
    doc.setSyntax(opts);
    const chunked = await MF.lexChunked(edited, null, 1, null, opts);
    const sync = MF.lex(edited, opts);
    assert.deepEqual(chunked.blocks.map(b => [b.type, MF.blockText(chunked.li, b)]),
      sync.blocks.map(b => [b.type, MF.blockText(sync.li, b)]));
    assert.equal(doc.serialize(), edited);
    const idx = doc.blocks.findIndex(b => b.type === 'code' || b.type === 'footnote');
    transact(doc, () => doc.applyEdit(idx, doc.serialize(idx, 1).replace('续段', '新段')));
    const expected = new MF.DocumentModel(opts);
    expected.load(doc.serialize());
    assert.deepEqual(partition(doc), partition(expected));
    transact(doc, () => doc.undo());
  }
});

test('statistics reject stale versions, including a syntax change without revision change', () => {
  const doc = load('hello');
  const epoch = doc.partitionEpoch;
  doc.setSyntax({ tables: false });
  assert.equal(doc.publishCounts(0, epoch, 100, 10), false);
  assert.equal(doc.publishCounts(0, doc.partitionEpoch, 5, 1), true);
  doc.applyEdit(0, 'new');
  assert.equal(doc.publishCounts(0, doc.partitionEpoch, 100, 10), false);
  assert.equal(doc.charCount, 3);
});

test('dense structural edits preserve callback coordinates, identity and a single history range', () => {
  const source = 'item\nnext\n\n'.repeat(40) + 'keep\n\n' + 'item\nnext\n\n'.repeat(40) + 'tail';
  const doc = load(source);
  const keep = doc.getBlock(80);
  const calls = [];
  const receipt = transact(doc, () => doc.applyBatchReplace((text, block, idx) => {
    calls.push(idx);
    return text.startsWith('item') ? { text: text.replace('item', '# head'), count: 1 } : null;
  }));
  assert.equal(receipt.totalReplaced, 80);
  assert.deepEqual(calls.slice(0, 3), [0, 3, 6]);
  assert.equal(doc.getBlockById(keep.id), keep);
  assert.equal(doc.undoStack[0].batch.length, 1);
  const expected = source.replaceAll('item', '# head');
  assert.equal(doc.serialize(), expected);
  assert.deepEqual(partition(doc), partition(load(expected)));
  checkIndexes(doc);
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(), source);
  transact(doc, () => doc.redo());
  assert.equal(doc.serialize(), expected);
  doc.setSyntax({ tables: false });
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(), source);
});

test('dense changes across fences, references and blank lines agree with a fresh parse', () => {
  const source = 'item\nnext\n\n'.repeat(33) + 'open\n\ninside\n\nclose\n\n[ref]: https://example.org/old\n\n\n\nend';
  const doc = load(source);
  const replace = raw => ({ text: raw.replace('item', '# head').replace('open', '~~~js')
    .replace('close', '~~~').replace('old', 'new'), count: 1 });
  const error = new Error('reject dense publication');
  assertEditFailure(doc, error, () => doc.applyBatchReplace(replace, { beforeCommit() { throw error; } }));
  transact(doc, () => doc.applyBatchReplace(replace));
  const expected = replace(source.replaceAll('item', '# head')).text;
  assert.equal(doc.serialize(), expected);
  assert.equal(doc.refs.ref.url, 'https://example.org/new');
  assert.deepEqual(partition(doc), partition(load(expected)));
  transact(doc, () => doc.undo());
  assert.equal(doc.serialize(), source);
  transact(doc, () => doc.redo());
  assert.equal(doc.serialize(), expected);
});

test('disjoint paragraph history touches only matched prose and survives grammar changes', () => {
  const text = '甲风  \r\n\r\n| 项 |\n|---|\n| 1 |\n\n# 附录\n\n乙风\t\n\n末尾风';
  const doc = load(text), {idIndex,sourceLines} = doc, middle = doc.getBlock(2);
  const count = () => doc._measureDeltaStats(doc.blocks);
  const {chars,words} = count();
  doc.setCounts(chars,words);
  const before = batchState(doc), edited = text.replaceAll('风','山川');
  const receipt = transact(doc,()=>doc.applyBatchReplace(raw=>({text:raw.replace('风','山川'),count:1})));
  assert.equal(receipt.sameBlockOrder,true);
  assert.equal(doc.undoStack[0].paragraphs.length,3);
  assert.equal(doc.serialize(),edited);
  assert.deepEqual(count(),{chars:doc.charCount,words:doc.wordCount});
  const after = batchState(doc);
  for (const undo of [true,false]) {
    transact(doc,()=>undo ? doc.undo() : doc.redo());
    assert.deepEqual(batchState(doc),undo ? before : after);
    assert.equal(doc.idIndex,idIndex);
    assert.equal(doc.sourceLines,sourceLines);
    assert.equal(doc.getBlock(2),middle);
    if (undo) assert.equal(doc.getBlock(0).raw,null);
  }
  doc.setSyntax({tables:false});
  transact(doc,()=>doc.undo());
  assert.equal(doc.serialize(),text);
  transact(doc,()=>doc.redo());
  assert.equal(doc.serialize(),edited);
});

test('staged paragraphs reject stale content, a new branch and publication failure', () => {
  const original = '一次\n\n再次\n\n三次';
  const doc = load(original);
  const edit = () => doc.applyBatchReplace(raw=>({text:raw.replace('次','遍'),count:1}));
  const fail = new Error('cannot publish');
  const record = doc._record;
  doc._record = function (...args) { record.apply(this,args); throw fail; };
  assertEditFailure(doc,fail,edit);
  delete doc._record;
  transact(doc,edit);
  const tail = doc.blocks.at(-1);
  doc.blocks[doc.blocks.length-1] = {...tail,raw:'不覆盖'};
  assert.equal(doc.undo(),null);
  assert.equal(doc.serialize(),'一遍\n\n再遍\n\n不覆盖');
  doc.blocks[doc.blocks.length-1] = tail;
  transact(doc,()=>doc.undo());
  assert.equal(doc.redo({beforeCommit() { doc.applyEdit(0,'新稿\n'); }}),null);
  assert.equal(doc.serialize(),'新稿\n\n再次\n\n三次');
  assert.equal(doc.redoStack.length,0);
});

test('offsetting newline shifts still use structural batch history', () => {
  const src = '甲\r\n\r\n乙\n丙\n\n尾\n', doc = load(src);
  const change = transact(doc,()=>doc.applyBatchReplace(raw=>({
    text:raw.replace('甲','甲\n丁').replace('乙\n丙','乙丙'),count:1
  })));
  assert.ok(!change.sameBlockOrder);
  assert.equal(doc.serialize(),'甲\n丁\r\n\r\n乙丙\n\n尾\n');
  transact(doc,()=>doc.undo());
  assert.equal(doc.serialize(),src);
});

test('prepared replacement slices are read-only until publication, even after a reload', () => {
  const raw = '旧稿\n\n'.repeat(1800)+'尾';
  const replace = value=>({text:value.replace('旧','新'),count:1});
  for (const action of ['edit','undo','reload','syntax','cancel','complete']) {
    const doc=load(raw);
    const steps=doc.batchReplaceSteps(replace);
    for (let part=steps.next(); ;part=steps.next()) {
      if (part.done) {
        if (action==='complete') assert.equal(part.value.totalReplaced,1800);
        else assert.equal(part.value,null);
        break;
      }
      assert.equal(doc.serialize(),raw);
      assert.equal(doc.revision,0);
      if (part.value < 0.8) continue;
      if (action==='cancel') { steps.return(); break; }
      if (action==='reload') doc.load(raw+'新文件');
      if (action==='syntax') doc.setSyntax({tables:false});
      if (action==='edit' || action==='undo') doc.applyEdit(0,'中旧稿\n');
      if (action==='undo') doc.undo();
    }
    const expected = {edit:'中'+raw,reload:raw+'新文件',complete:raw.replaceAll('旧','新')};
    assert.equal(doc.serialize(),expected[action] || raw);
    assert.equal(doc.canUndo(),action==='edit' || action==='complete');
    assert.equal(doc.canRedo(),action==='undo');
  }
});

test('a newer edit invalidates a prepared batch before publication', () => {
  const doc = load('item\nnext\n\n'.repeat(40));
  assert.equal(doc.applyBatchReplace(raw => ({ text: raw.replace('item', '# head'), count: 1 }),
    { beforeCommit() { doc.applyEdit(0, 'newer\n'); } }), null);
  assert.ok(doc.serialize().startsWith('newer\n'));
  assert.equal(doc.undoStack.length, 1);
});

test('failed grammar repartition leaves the current syntax and line index intact', t => {
  const doc = load('a | b\n---|---\nc | d\n');
  const initial = doc.syntax, epoch = doc.partitionEpoch;
  const failure = new Error('index failed');
  t.mock.method(MF.HeightMap.prototype, 'rebuild', () => { throw failure; });
  assertEditFailure(doc, failure, () => doc.setSyntax({ tables: false }));
  assert.equal(doc.syntax, initial);
  assert.equal(doc.partitionEpoch, epoch);
});

require('../js/block-syntax.js');
require('../js/source-pane.js');

function sourceDraft(doc, eol, steps) {
  const noop = () => {};
  return Object.assign(Object.create(MF.SourcePane.prototype), {
    app:{doc,reportDraft:noop,toast:noop,_applyModelReceipt:noop},
    cm:{clearHistory:noop},eol,steps
  });
}

test('source line patches round-trip multiline edits at arbitrary block boundaries', () => {
  let seed = 129;
  const pick = n => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) % n;
  for (const nl of ['\n','\r\n']) {
    let text = '\n\n# 标题\n\n正文\n\n> 引用\n>\n> 引文\n\n~~~\nx\n~~~\n\n末尾';
    const doc = load(text.replaceAll('\n',nl));
    for (let i=0; i<350; i++) {
      const a = pick(text.length+1), b = a + pick(Math.min(6,text.length-a+1));
      const insert = ['\n','\n\n','测试','\n> a\n','## x\n','','- a\n'][pick(7)];
      const next = text.slice(0,a) + insert + text.slice(b);
      const pos = n => {
        const lines = text.slice(0,n).split('\n');
        return {line:lines.length-1,ch:lines.at(-1).length};
      };
      const change = {from:pos(a),to:pos(b),text:insert.split('\n'),removed:text.slice(a,b).split('\n')};
      const pane = sourceDraft(doc,nl,[{changes:[change]}]);
      const expected = next.replaceAll('\n',nl);
      assert.equal(pane.snapshot(),expected);
      const p = pane.patch();
      if (p.old !== p.raw) doc.mergeBlocks(p.first,p.last,p.raw);
      assert.equal(doc.serialize(),expected);
      text = next;
    }
  }
});

test('source patches use the real span of identical lines, including legacy CR and the final newline', () => {
  const pos = (line,ch=0) => ({line,ch});
  for (const [raw,from,to,removed,text,expected] of [
    ['甲\r\n同\n同\r\n尾',pos(1),pos(2),'同\n','','甲\r\n同\r\n尾'],
    ['甲\r\n同\n同\r\n尾',pos(1),pos(1),'','同\n','甲\r\n同\r\n同\n同\r\n尾'],
    ['甲\r\n同\n同\r\n尾',pos(1,1),pos(2),'\n','','甲\r\n同同\r\n尾'],
    ['甲\r\n同\n同\r\n',pos(2,1),pos(3),'\n','','甲\r\n同\n同'],
    ['甲\r\n\r\n \t',pos(2,1),pos(2,1),'','中','甲\r\n\r\n 中\t'],
    ['甲\n\n  ',pos(2),pos(2,2),'  ','中','甲\n\n中'],
    ['甲\r乙\n\n丙',pos(1,1),pos(1,1),'','中','甲\r乙中\n\n丙'],
    ['甲\r乙\n丙',pos(1),pos(1,1),'乙','','甲\r\r\n丙'],
    ['甲\r乙\r丙',pos(1),pos(2),'乙\n','中\n','甲\r中\r丙'],
    ['~~~js\r\nbefore\nafter\r\n~~~\n',pos(1),pos(2),'before\n','extra\nbefore\n',
      '~~~js\r\nextra\r\nbefore\nafter\r\n~~~\n']
  ]) {
    const doc = load(raw);
    const change = {from,to,removed:removed.split('\n'),text:text.split('\n')};
    const pane = sourceDraft(doc,raw.match(/\r\n?|\n/)[0],[{changes:[change]}]);
    pane.bareCR = /\r(?!\n)/.test(raw);
    assert.equal(pane.snapshot(),expected);
    assert.ok(pane.commit());
    assert.equal(doc.serialize(),expected);
    assert.ok(doc.undo());
    assert.equal(doc.serialize(),raw);
    assert.ok(doc.redo());
    assert.equal(doc.serialize(),expected);
  }
});

test('source retry after a rejected operation never duplicates an accepted one', t => {
  const doc = load('甲\r\n\r\n> 乙\n\n尾');
  const point = (line,ch) => ({line,ch});
  const insert = (at,str) => ({from:at,to:at,removed:[''],text:str.split('\n')});
  const first = {changes:[insert(point(0,1),'一\n二')]};
  const second = {changes:[insert(point(3,3),'三'),insert(point(1,1),'四')]};
  const pane = sourceDraft(doc,'\r\n',[first,second]);
  const expected = '甲一\r\n二四\r\n\r\n> 乙三\n\n尾';
  const merge = doc.mergeBlocks;
  t.mock.method(console,'error',() => {});
  t.mock.method(doc,'mergeBlocks',function (...args) {
    return this.canUndo() ? null : merge.apply(this,args);
  });
  assert.equal(pane.snapshot(),expected);
  assert.equal(pane.commit(),false);
  assert.equal(doc.serialize(),'甲一\r\n二\r\n\r\n> 乙\n\n尾');
  assert.equal(pane.pending,true);
  assert.equal(pane.snapshot(),expected);
  doc.mergeBlocks.mock.restore();
  assert.ok(pane.commit());
  assert.equal(pane.pending,false);
  assert.equal(doc.serialize(),expected);
  assert.equal(doc.undoStack.length,2);
  doc.undo();
  doc.undo();
  assert.equal(doc.serialize(),'甲\r\n\r\n> 乙\n\n尾');
});

test('a stale source range cannot silently overwrite a different selection', () => {
  const doc = load('原稿');
  const change = {from:{line:0,ch:0},to:{line:0,ch:1},removed:['旧'],text:['新']};
  const pane = sourceDraft(doc,'\n',[{changes:[change]}]);
  assert.throws(() => pane.snapshot(),/no longer matches/);
  assert.equal(doc.serialize(),'原稿');
  assert.equal(doc.canUndo(),false);
});

test('continuous source typing and candidate updates need one replacement on a long line', () => {
  const side = '甲'.repeat(130000), doc = load(side+side), pane = sourceDraft(doc,'\n',[]);
  const type = (offset,removed,text) => {
    const from = {line:0,ch:side.length+offset}, to = {line:0,ch:from.ch+removed.length};
    pane.record([{from,to,removed:[removed],text:[text]}],1);
  };
  for (let i=0;i<500;i++) type(i,'','中');
  type(500,'','zh');
  type(502,'','ong');
  type(500,'zhong','终');
  assert.equal(pane.steps.length,1);
  assert.equal(pane.steps[0].changes.length,1);
  const expected = side+'中'.repeat(500)+'终'+side;
  assert.equal(pane.snapshot() === expected,true);
  assert.ok(pane.commit());
  assert.equal(doc.serialize() === expected,true);
  doc.undo();
  assert.equal(doc.serialize() === side+side,true);
});

test('source history retains its selection after grammar changes invalidate block identities', () => {
  const original = '序言\n\n[^n]: 说明\n\n末尾';
  const doc = load(original);
  const point = ch => ({line:2,ch});
  const before = {source:[{anchor:point(8),head:point(6)}],primary:0};
  const after = {source:[{anchor:point(7),head:point(7)}],primary:0};
  const change = {from:point(6),to:point(8),removed:['说明'],text:['注']};
  const pane = sourceDraft(doc,'\n',[{changes:[change],carets:{before,after}}]);
  assert.ok(pane.commit());
  doc.setSyntax({footnotes:false});
  const undo = doc.undo();
  assert.equal(doc.serialize(),original);
  assert.deepEqual(undo.caret,before);
  assert.equal(undo.sourcePatch,undefined);
  assert.deepEqual(doc.redo().caret,after);
  assert.equal(doc.serialize(),original.replace('说明','注'));
});

test('a write or replay prepared against an older draft cannot cover a later one', () => {
  for (const action of ['edit','merge','split','clear','append','undo','redo','reparse']) {
    const doc = load('原稿');
    const options = {beforeCommit() { doc.applyEdit(0,'刚写完的新稿'); }};
    if (['undo','redo','reparse'].includes(action)) doc.applyEdit(0,'校样');
    if (action === 'redo') doc.undo();
    if (action === 'reparse') assert.ok(doc.setSyntax({tables:false}));
    const prior = doc.serialize(), steps = doc.undoStack.length;
    const write = {
      edit:() => doc.applyEdit(0,'过期修改',options),
      merge:() => doc.mergeBlocks(0,0,'合并',options),
      split:() => doc.splitBlockIntoTwo(0,'原','稿',options),
      clear:() => doc.convertBlockToEmptyParagraph(0,options),
      append:() => doc.appendEmptyParagraphAfter(0,false,options),
      undo:() => doc.undo(options), redo:() => doc.redo(options), reparse:() => doc.undo(options)
    }[action];
    assert.equal(write(),null,action);
    assert.equal(doc.serialize(),'刚写完的新稿',action);
    assert.equal(doc.undoStack.length,steps+1,action);
    assert.ok(doc.undo());
    assert.equal(doc.serialize(),prior,action);
    assert.ok(doc.redo());
    assert.equal(doc.serialize(),'刚写完的新稿',action);
  }
});

test('a no-op range keeps the redo branch and respects structural guards', () => {
  const raw='甲\r\n\r\n乙  \n续行';
  const doc=load(raw);
  doc.applyEdit(0,'中\r\n');
  doc.undo();
  const branch=doc.redoStack.at(-1),initial=state(doc);
  const guard={beforeCommit:()=>assert.fail('unchanged edit')};
  for (const receipt of [
    doc.applyEdit(0,'甲\r\n',guard),
    doc.mergeBlocks(0,2,raw,guard),
    doc.replaceWithBlocks(0,2,{prefix:'',suffix:'',nl:'\r\n',terminal:'',value:raw})
  ]) {
    assert.equal(receipt.changed,false);
    assert.equal(receipt.revision,0);
    assert.equal(doc.undoStack.length,0);
    assert.equal(doc.redoStack.at(-1),branch);
    assert.deepEqual(state(doc),initial);
  }
  assert.equal(doc.mergeBlocks(0,2,raw,{...guard,joinTypes:['paragraph']}),null);
  assert.equal(doc.mergeBlocks(0,0,'甲\r\n',{...guard,joinTypes:['heading']}),null);
  doc.redo();
  assert.equal(doc.serialize(),'中\r\n\r\n乙  \n续行');
});


test('a reader can follow an unchanged passage through a move but never ambiguous text', () => {
  const section = i => '## 同名\r\n\r\n第'+i+'章正文。\n\n';
  const rows = [0,1,2,3,4,5,6,7,8];
  const text = rows.map(section).join('')+'# 终点\n';
  const doc = load(text);
  const find = value => doc.blocks.findIndex(b => MF.blockText(doc.li,b) === value);
  const heading = find('第3章正文。\n')-2;
  const end = doc.blocks.findIndex(b => b.text === '终点');
  const rotated = [8,0,1,2,3,4,5,6,7].map(section).join('');
  const r = doc.mergeBlocks(0,end-1,rotated);
  assert.equal(r.matchBlock(-1),-1);
  assert.equal(r.matchBlock(end),-1);
  const moved = r.matchBlock(heading);
  assert.equal(moved,find('第3章正文。\n')-2);
  assert.equal(doc.undo().matchBlock(moved),heading);
  assert.equal(doc.serialize(),text);
  assert.equal(doc.redo().matchBlock(heading),moved);
  const repeat = section(1).repeat(9);
  const repeated = load(repeat+'# 终点\n');
  const change = repeated.mergeBlocks(0,end-1,section(2)+section(1).repeat(8));
  assert.equal(change.matchBlock(heading),-1);
  const duplicate = doc.mergeBlocks(0,end-1,section(2)+section(3)+section(4)+rotated);
  assert.equal(duplicate.matchBlock(moved),-1);
});

test('a single chapter move keeps its own heading and last paragraph through undo and redo', () => {
  for (const repeated of [false,true]) {
    const section = i => '## '+(repeated?'同名':'第'+i+'章')+'\r\n\r\n潮水第'+i+'尺。  \n\n';
    const rows = Array.from({length:9},(_,i)=>section(i));
    const original = rows.join('')+'# 尾声\n', doc = load(original);
    const heading = () => doc.blocks.findIndex(b=>MF.blockText(doc.li,b).startsWith('潮水第6尺'))-2;
    const from = heading(), end = doc.blocks.findIndex(b=>b.text==='尾声');
    rows.splice(2,0,rows.splice(6,1)[0]);
    const edit = doc.mergeBlocks(0,end-1,rows.join(''));
    const to = heading();
    assert.notEqual(from,to);
    const check = (change,a,b) => {
      assert.equal(change.matchBlock(a),b);
      assert.equal(change.matchBlock(a+2),b+2);
    };
    check(edit,from,to);
    check(doc.undo(),to,from);
    assert.equal(doc.serialize(),original);
    check(doc.redo(),from,to);
    assert.equal(doc.serialize(),rows.join('')+'# 尾声\n');
  }
});

test('chapter edges reject ambiguous, changed or incomplete sections and literal heading examples', () => {
  const row = i => '## 同名\n\n第'+i+'页。\n\n';
  const a=row(1), b=row(2), c=row(3), target=row(4);
  const probe = (before,after,tail='# 尾声\n') => {
    const doc = load(before+tail);
    const at = doc.blocks.findIndex(b=>MF.blockText(doc.li,b)==='第4页。\n')-2;
    const count = doc.blocks.findIndex(b=>MF.blockText(doc.li,b)===tail);
    assert.ok(at>=0 && count>at);
    return doc.mergeBlocks(0,count-1,after).matchBlock(at);
  };
  const old = a+target+b+c;
  assert.equal(probe(old+target,b+target+a+c),-1);
  assert.equal(probe(old,b+target+a+c+target),-1);
  assert.equal(probe(old,b+target+'新增一段。\n\n'+a+c),-1);
  assert.equal(probe(old,b+a+c+target,'下一段尚未移走。\n'),-1);
  const example = '~~~md\n'+target+'~~~\n\n';
  assert.equal(probe(old,b+example+a+c),-1);
  assert.equal(probe(old,b+target+a+example+c),4);
});
