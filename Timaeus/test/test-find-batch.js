'use strict';
// The model may pause inside a single replacement callback. No partial
// result, old revision or rejected edit may be published while it is paused.
const assert = require('node:assert/strict');
for (const file of ['lexer','height-map','document-model']) require('../js/'+file);
const {DocumentModel,work}=globalThis.MF;
const original = '舟行。\r\n\r\n舟行。  \n\n舟行。';
function make() {
  const doc = new DocumentModel();
  doc.load(original);
  return doc;
}
function* change(raw) {
  yield 0.2;
  yield 0.8;
  return {text:raw.replace('舟行','帆起'),count:1};
}
for (const action of ['return','open','edit','undo','fail','finish']) {
  const doc=make();
  let entered=0, resumed=0;
  const steps=doc.batchReplaceSteps(function* (raw) {
    entered++;
    if (entered===1) return {text:raw.replace('舟行','帆起'),count:1};
    yield 0.1;
    resumed++;
    if (action==='fail') throw Error('test failure');
    return yield* change(raw);
  });
  const first=steps.next();
  assert.ok(!first.done && first.value>0 && first.value<0.8);
  assert.equal(entered,2);
  assert.equal(doc.serialize(),original);
  assert.equal(doc.undoStack.length,0);
  if (action==='finish') {
    let part=first;
    for (;;) {
      const next=steps.next();
      if (next.done) {
        assert.equal(next.value.totalReplaced,3);
        break;
      }
      assert.ok(next.value>=part.value && next.value<=1);
      assert.equal(doc.serialize(),original);
      part=next;
    }
    const changed=original.replaceAll('舟行','帆起');
    assert.equal(doc.serialize(),changed);
    assert.equal(doc.undoStack.length,1);
    assert.ok(doc.undo());
    assert.equal(doc.serialize(),original);
    assert.ok(doc.redo());
    assert.equal(doc.serialize(),changed);
    continue;
  }
  if (action==='open') doc.load('一份新稿。');
  if (action==='edit' || action==='undo') doc.applyEdit(0,'新句。\r\n');
  if (action==='undo') assert.ok(doc.undo());
  const before=[doc.serialize(),doc.revision,doc.changeSeq,doc.undoStack.length,doc.redoStack.length];
  if (action==='return') steps.return();
  else if (action==='fail') assert.throws(()=>work.finish(steps),/test failure/);
  else assert.equal(work.finish(steps),null);
  assert.equal(resumed,action==='fail'?1:0);
  assert.deepEqual([doc.serialize(),doc.revision,doc.changeSeq,doc.undoStack.length,doc.redoStack.length],before);
}
const doc=make();
assert.equal(doc.applyBatchReplace(change).totalReplaced,3);
assert.equal(doc.serialize(),original.replaceAll('舟行','帆起'));
assert.equal(doc.undoStack.length,1);
console.log('PASS batch replace — 6 pause/resume paths and synchronous drain');
