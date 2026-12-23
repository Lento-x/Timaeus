'use strict';

// Only check the saved measurements and local images. No window or clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const d = JSON.parse(read('复核数据.json'));
const html = read('界面对照.html');
const pictures = new Set(Array.from(html.matchAll(/"([a-z0-9-]+\.(?:jpg|png))"/gi),m=>m[1]));
const groups = new Set(Array.from(html.matchAll(/^  \["([a-z]+)","/gm),m=>m[1]));
for (const scan of [d.gallery.a,d.gallery.b]) {
  assert.deepEqual(scan.bad,[]);
  assert.equal(scan.total,pictures.size);
  assert.equal(scan.groups,groups.size);
}
for (const name of pictures) assert(fs.statSync(path.join(__dirname,'实拍',name)).size>0,name);
console.log('图册',groups.size,'组，实拍',pictures.size,'张');

assert(d.tests.code===0 && d.tests.package && d.smoke.fail===0);
for (const suite of Object.values(d.smoke.window)) assert(suite.pass>0 && suite.fail===0);
for (const test of d.smoke.samples) assert(test.ok,test.name);
for (const test of Object.values(d.stories).flat()) assert(test.ok,test.label);
assert(d.smoke.book.saved && d.smoke.book.equal);
assert(d.smoke.table.every(t=>t.frames>0 && t.max===0));
assert.equal(d.smoke.frames,d.smoke.table.reduce((n,t)=>n+t.frames,0));
assert(d.clipboard.summaries.every(t=>t.count && t.count===t.ok));
console.log('核心',d.tests.corePass,'Node',d.tests.nodePass,'Electron',d.smoke.pass,'表格取样',d.smoke.frames,'帧');

assert(d.neighbours.baseline.obstructed.length>0);
for (const scale of ['final1x','final2x']) {
  const n=d.neighbours[scale];
  assert.equal(n.typedAndUndone,n.layouts);
  assert.equal(n.layouts,Object.keys(n.rectangles).length);
  for (const pos of Object.values(n.rectangles)) assert(pos.bar[2] && !pos.hit.some(Boolean));
  for (const p of d.resize[scale]) {
    assert(p.returnY.every(y=>Math.abs(y-p.start)<=1.01));
    if (p.focus) assert(p.selected && p.max-p.min<=2);
  }
}
for (const group of Object.values(d.end)) {
  assert(group.passed && !group.failed);
  for (const p of group.compact) assert(p.visible && p.end && p.margin>=-1 && p.mainScroll===0);
}
assert(d.large.middle.states>0 && d.large.reach.checks.every(t=>t.pass));
for (const run of d.bench.runs) for (const doc of run) {
  assert(doc.samples>0 && Object.values(doc.ms).every(n=>Number.isFinite(n) && n>=0));
}
console.log('20 MiB 第二帧各轮最高值（毫秒）',d.bench.runs.map(run=>run.find(v=>v.targetMiB===20).ms.frameMs));

assert.deepEqual(d.bundle.bundle,d.bundle.extracted);
const {clean,rich,source}=d.packageChecks;
assert(clean.matchesFixture && clean.roundTrip && rich.roundTrip && source.restored && source.roundTrip);
for (const test of d.packagedTrial.checks) assert(test.pass,test.where);
const {selected,insert,after,afterCommitUndo}=d.packagedTrial.positions;
for (const pos of [selected,after,afterCommitUndo]) {
  assert.equal(pos.selected,'末一班');
  assert(pos.anchor>pos.focus && !pos.dirty);
}
assert.equal(insert.focus,selected.focus+1);
assert.equal(insert.focus,insert.anchor);
console.log('归档标识',d.bundle.archive.name,d.bundle.archive.sha256);
console.log('上述记录彼此一致。未启动软件，未读取本机压缩包。');
