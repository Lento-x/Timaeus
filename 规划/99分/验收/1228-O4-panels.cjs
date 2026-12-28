// node 1228-O4-panels.cjs [--rows]
// No application or input required. Memory units follow the column names.
'use strict';
const assert=require('node:assert/strict');
const {commit,groups}=require('./1228-O4-panels.json');
assert.match(commit,/^6c61d16/);
assert.equal(groups.length,2);
const zero=t=>Object.values(t.weak).every(x=>x===0);
const span=(a,k)=>[Math.min(...a.map(t=>t[k])),Math.max(...a.map(t=>t[k]))];
for(const [mode,g] of groups.entries()){
  assert.equal(g.length,27);
  const reads=g.filter(t=>t.stage==='reading');
  const timeline=g.slice(1,-1);
  const start=g[0],last=reads.at(-1);
  assert.equal(start.stage,'before');
  assert.equal(reads.length,20);
  assert.deepEqual(g.slice(-7).map(t=>t.stage),['reading','idle','settled','settled','collected','collected','restart']);
  const times=[];
  for(const [index,t] of g.entries()){
    assert.equal(!!mode,t.isForced);
    assert.equal(t.n,Math.min(500,index*25));
    assert.equal(t.forced,t.stage==='collected'||(t.isForced&&t.stage!=='restart'));
    assert.deepEqual([t.created,t.registered,t.renderers,t.windows],[1,1,1,1]);
    assert.equal(t.panel,false);
    assert.equal(t.detachedMounts,0);
    assert.equal(t.mounted,1);
    assert.equal(t.dirty,index<=20);
    if(t.stage==='reading'){
      assert.equal(t.times.length,25);
      times.push(...t.times);
      if(t.forced)assert.ok(zero(t));
    }
    if(t.stage==='idle')assert.ok([1,2].includes(t.undo));
    if(process.argv.includes('--rows'))console.log(mode,t.stage,t.n,t.elapsed,t.groupPrivateKiB,t.rendererPrivateKiB,t.heapBytes,t.domNodes,t.jsListeners,t.weak);
  }
  assert.ok(times.length===500&&times.every(x=>x>0));
  const settled=timeline.find(t=>t.n>=500&&zero(t));
  assert.ok(settled);
  assert.ok(timeline.slice(-4).every(zero));
  const late=reads.slice(-10);
  const d=g.at(-2);
  console.log(mode?'forced':'natural',{count:times.length,firstClearAfter500:settled.elapsed-last.elapsed,
    p95:times.sort((a,b)=>a-b)[474],max:times.at(-1),lateRendererKiB:span(late,'rendererPrivateKiB'),
    lateHeapBytes:span(late,'heapBytes'),lateNodes:span(late,'domNodes'),lateListeners:span(late,'jsListeners'),
    peakKiB:span(g,'groupPrivateKiB')[1],sampledKiB:[start,last,settled,d,g.at(-1)].map(t=>t.groupPrivateKiB),
    end:[d.heapBytes,d.domNodes,d.jsListeners,d.mainHandles,d.rendererHandles]});
}
