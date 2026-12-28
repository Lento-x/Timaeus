// node 规划/99分/验收/1228-O4-cycles.cjs [--growth | --all | --notes]
// Read only the retained counters. Missing counters are null.
'use strict';
const {revision,metrics,groups,address} = require('./1228-O4-cycles.json');
const assert = require('node:assert/strict');
const detail=process.argv.includes('--all'),growth=process.argv.includes('--growth');
const notes=process.argv.includes('--notes');
const tests=[];
assert.match(revision,/^[0-9a-f]{40}$/);
assert.equal(groups.length,6);
assert.equal(new Set(metrics).size,metrics.length);
assert.equal(new Set(groups.map(g=>g.short.hash)).size,1);
assert.equal(new Set(groups.filter(g=>g.mixed).map(g=>g.mixed.hash)).size,1);
const sample=groups.find(g=>g.mixed).mixed;
assert.equal(sample.hash,address.hash);
assert.equal(sample.bytes,address.bytes);
const widths=[48,49,50,51,52,53,54,56,1,1];
assert.deepEqual(address.cases.map(c=>[c.mode,c.directory]),[
  ['unplaced','A'],['placed','A'],['unplaced','A'],['placed','B'],['placed','A'],['unplaced','B']
]);
for(const c of address.cases){
  assert.equal(c.matched,true);
  const delta=c.directory==='A'?0:11;
  assert.deepEqual(c.widths,widths.map((x,i)=>i>=8?x:c.mode==='unplaced'?0:x+delta));
}
function range(a){
  const valid=a.every(Number.isFinite);
  return valid?[Math.min(...a),Math.max(...a)]:null;
}
function trend(a){
  if(!a.every(Number.isFinite))return null;
  const delta=a.at(-1)-a[0],m=(a.length-1)/2;
  const rate=a.reduce((s,x,i)=>s+(i-m)*x,0)/a.reduce((s,_,i)=>s+(i-m)**2,0);
  const change=a.slice(1).map((v,i)=>v-a[i]);
  return {start:a[0],end:a.at(-1),delta,slope:+rate.toFixed(3),
    rising:change.filter(x=>x>0).length,monotone:delta>0&&change.every(x=>x>=0)};
}
for(const [n,g] of groups.entries()){
  const {settings,short,issues,tasks}=g,{kind,gc,settleMs,idleMs}=settings;
  assert.deepEqual([gc,kind,short.bytes,settleMs,idleMs],[n<3?'natural':'forced',['blank','short','mixed'][n%3],30,650,3200]);
  assert.deepEqual(Object.keys(tasks).sort(),['switch','windows']);
  assert.deepEqual(issues,[],JSON.stringify({kind,gc,issues}));
  for (const [name,t] of Object.entries(tasks)) {
    const windows=name==='windows',count=windows?30:12;
    assert.equal(t.rows.length,count);
    for(const r of t.rows){
      assert.ok(r.polls>0 && r.duration>=settleMs && r.returned.length===metrics.length);
      if(kind!=='blank')assert.ok(Number.isFinite(r.openMs));
      if(kind==='mixed')assert.ok(r.images===10 && r.charts===2 && r.math===41 && r.note.length===2 && r.note.every(Number.isFinite));
      assert.equal(r.active.length,metrics.length);
      assert.equal(r.peak.length,metrics.length);
      assert.equal(r.exitPending,false);
      if(kind==='mixed'){
        assert.ok(settings.localPath&&r.exact);
        assert.deepEqual(r.sizes,widths);
        tests.push({gc,name,time:r.note});
      }
      const value=(key,column=r.returned)=>column[metrics.indexOf(key)];
      assert.equal(value('windows',r.active),windows?2:1);
      assert.equal(value('windows'),1);
      assert.equal(value('renderers'),1);
      if(kind!=='blank')assert.equal(value('mounted'),1);
      if(gc==='forced'){
        for(const key of ['oldIndexes','oldBlockArrays','oldImages','oldDiagrams','oldNotes','oldWindows','oldContents'])
          assert.equal(value(key),0,key);
      }
      for (const key of ['pendingImages','imageBases','visibleImages','diagrams','diagramRunning','noteNodes','detachedMounts'])assert.equal(value(key),0,key);
    }
    const fields={};
    for(const [index,k] of metrics.entries()){
      const v=t.rows.map(r=>r.returned[index]);
      const high=t.rows.map(r=>r.peak[index]).filter(Number.isFinite);
      if(high.length)assert.equal(Math.max(...high),t.high[index]);
      if(!range(v))continue;
      fields[k]={initial:t.initial[index],peak:t.high[index],range:range(v),last:v.at(-1),idle:t.idle[index],
        first:trend(v.slice(5,12)),later:trend(v.slice(5)),last10:windows?trend(v.slice(-10)):null};
    }
    const key=kind+'/'+gc+'/'+name;
    if(notes)continue;
    if(detail||growth){
      for(const [k,v]of Object.entries(fields)){
        if(detail||v.first?.monotone||v.later?.monotone||v.last10?.monotone)
          console.log(JSON.stringify({key,field:k,...v}));
      }
    }else{
      const summary={key,exitPending:t.rows.filter(r=>r.exitPending).length};
      for(const k of ['groupPrivateKiB','heapBytes','mainHandles','jsListeners','mounted','imageCacheLiveBytes']){
        const v=fields[k];
        if(v)summary[k]=[v.initial,v.peak,v.first.start,v.first.end,v.last,v.idle];
      }
      console.log(JSON.stringify(summary));
    }
  }
}
assert.equal(tests.length,84);
if(notes){
  const dist=(a,index)=>{
    const times=a.map(t=>t.time[index]).sort((a,b)=>a-b);
    return [.5,.95,1].map(p=>times[Math.ceil(p*times.length)-1]);
  };
  for (const gc of ['natural','forced'])for(const name of ['switch','windows']){
    const rows=tests.filter(t=>t.gc===gc&&t.name===name);
    console.log(JSON.stringify({gc,name,count:rows.length,summary:dist(rows,0),open:dist(rows,1)}));
  }
  console.log(JSON.stringify({count:tests.length,summary:dist(tests,0),open:dist(tests,1)}));
}
