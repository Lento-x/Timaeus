// node 规划/99分/验收/1226-O1.cjs [--tails]
// Offline only. Neither opens Electron nor reads a user's Markdown.
'use strict';
const assert = require('node:assert/strict');
const {runs, samples, numbers, control, trial} = require('./1226-O1.json');
const groups = ['q100','p100','p062'];
const positions = ['start','middle','end'];
const actions = ['charEdit','enterSplit','backspaceMerge'];
const rows = [];
const pairs = new Set();
assert.equal(runs.length,18);
assert.equal(samples.length,324);
for (const [i,r] of runs.entries()) {
  assert.equal(r.name,groups[Math.floor(i/6)]);
  assert.equal(r.ref,[0,1,1,0,0,1][i%6]);
  assert.equal(r.round,1+Math.floor((i%6)/2));
  assert.equal(r.profile,!r.name.startsWith('q'));
  assert.equal(r.samples,r.profile ? 36 : 9);
}
for (const {run,mb,position,operation,values,block,offset} of samples) {
  const r = runs[run];
  const key = [run,mb,position,operation].join('/');
  assert.ok(!pairs.has(key) && [5,20].includes(mb) &&
    positions.includes(position) && actions.includes(operation));
  pairs.add(key);
  assert.equal(values.length,r.samples);
  for (const [n,v] of values.entries()) {
    assert.equal(v.length,r.profile ? 7 : 4);
    assert.ok(v.every(Number.isFinite));
    rows.push({run,mb,position,operation,block,offset,n:n+1,
      ...Object.fromEntries(v.map((t,k) => [numbers[k],t]))});
  }
}
assert.equal(rows.length,8748);
function stats(seq,metric='frameMs') {
  const a = seq.map(x => x[metric]).sort((a,b) => a-b);
  assert.ok(a.length);
  const p = fraction => a[Math.ceil(fraction*a.length)-1];
  return {n:a.length,p50:p(.5),p95:p(.95),p99:a.length>=100 ? p(.99) : null,
    max:p(1),over50:a.filter(t => t>50).length};
}
const tails = process.argv.includes('--tails');
if (!tails) console.log({control,trial,observations:rows.length});
for (const name of groups) for (const ref of [0,1]) for (const mb of [5,20]) {
  const full = rows.filter(x => runs[x.run].name===name && runs[x.run].ref===ref && x.mb===mb);
  if (!tails) {
    for (const position of ['all','end']) {
      const set = position==='all' ? full : full.filter(x => x.position===position);
      const rounds = [1,2,3].map(i => stats(set.filter(x => runs[x.run].round===i)).p95);
      console.log(JSON.stringify({name,ref,mb,position,...stats(set),rounds,
        readP95:stats(set,'serializeMs').p95}));
    }
    continue;
  }
  // After each character edit the script restores that character without a timer.
  for (const position of positions) for (const operation of actions) {
    const seq = full.filter(x => x.position===position && x.operation===operation);
    const slow = seq.sort((a,b) => b.frameMs-a.frameMs).slice(0,5);
    for (const x of slow) {
      const nearby = (op,n) => full.find(t => t.run===x.run && t.position===position &&
        t.operation===op && t.n===n) || null;
      const previous = operation==='enterSplit' ? 'charRestore' :
        operation==='charEdit' ? nearby('backspaceMerge',x.n-1) : nearby('enterSplit',x.n);
      const next = operation==='charEdit' ? 'charRestore' :
        operation==='enterSplit' ? nearby('backspaceMerge',x.n) : nearby('charEdit',x.n+1);
      const tasks = runs[x.run].tasks?.filter(t => t.startTime<x.started+x.frameMs+x.serializeMs &&
        t.startTime+t.duration>=x.started-100);
      console.log(JSON.stringify({name,ref,x,previous,next,tasks}));
    }
  }
}
