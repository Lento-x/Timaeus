'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/document-model.js');
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/outline.js');

const {DocumentModel,outline} = globalThis.MF;
function snapshot(items) {
  return items.map(x => [x.id,x.idx,x.text,x.level,x.depth,!!x.branch,x.parent?.id]);
}
function check(items,doc,receipt) {
  if (receipt.changed && receipt.anyHeading) assert.ok(outline.update(items,doc,receipt));
  const full = outline.headings(doc);
  assert.deepEqual(snapshot(items),snapshot(full));
  for (const item of items) {
    assert.equal(doc.getBlock(item.idx).id,item.id);
    assert.equal(outline.at(items,item.idx),item);
    assert.equal(item.parent && outline.at(items,item.parent.idx),item.parent);
  }
}

test('a changed ancestor remains in scope across repeated names and skipped levels', () => {
  const doc = new DocumentModel();
  const raw = '# 甲\n\n## 同名\n\n#### 同名\n\n###### 同名\n\n### 同名\n\n## 同名\n\n# 乙\n\n### 同名\n';
  doc.load(raw);
  const items = outline.headings(doc), last = items.at(-1);
  const proposals = ['#### 同名\n','正文。\n','## 同名\n\n### 同名\n\n# 同名\n','# 同名\n'];
  for (const proposal of proposals) {
    check(items,doc,doc.applyEdit(items[1].idx,proposal));
    assert.equal(items.at(-1),last);
    check(items,doc,doc.undo());
    assert.equal(doc.serialize(),raw);
  }
  check(items,doc,doc.applyEdit(items.at(-1).idx,'已经没有子章。\n'));
  assert.equal(items.at(-1).branch,false);
  check(items,doc,doc.undo());
  check(items,doc,doc.applyEdit(0,'只留正文。\n'));
  assert.equal(items[0].parent,undefined);
  check(items,doc,doc.undo());
});

test('local hierarchy agrees with a fresh outline after paragraph shifts, reparse, undo and redo', () => {
  const doc = new DocumentModel();
  const raw = Array.from({length:40},(_,i) => '#'.repeat(1+i%6)+' 同名'+i%3+'\r\n\r\n第'+i+'段。\n').join('\n');
  doc.load(raw);
  const items = outline.headings(doc);
  const proposals = ['### 移入\n','#### 同名0\n','正文。\n','甲\n===\n','# 标题\n\n## 标题\n\n续。\n',
    '###### 深层\n','甲。\n\n乙。\n','x\n---\n','> # 引文\n','尾。\n'];
  let seed = 1226;
  const pick = n => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) % n);
  let changes = 0;
  for (let i=0;i<180;i++) {
    const idx = (i%3 && items.length) ? items[pick(items.length)].idx : pick(doc.blockCount());
    const edit = doc.applyEdit(idx,proposals[pick(proposals.length)]);
    assert.ok(edit.ok);
    check(items,doc,edit);
    if (!edit.changed) continue;
    changes++;
    if (i%4===0) {
      check(items,doc,doc.undo());
      check(items,doc,doc.redo());
    }
  }
  while (changes--) check(items,doc,doc.undo());
  assert.equal(doc.serialize(),raw);
});

test('wide or repartitioned changes fall back without mutating the last tree', () => {
  const doc = new DocumentModel();
  doc.load('# 起点\n\n## 终点\n');
  const items = outline.headings(doc), before = snapshot(items);
  const change = doc.applyEdit(0,'#### 起点\n');
  for (const flags of [{fullRefresh:true},{removedCount:100000},{insertedCount:100000},{inserted:[]}]) {
    assert.equal(outline.update(items,doc,{...change,...flags}),false);
    assert.deepEqual(snapshot(items),before);
  }
});
