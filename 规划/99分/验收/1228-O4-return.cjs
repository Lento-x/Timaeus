// node 规划/99分/验收/1228-O4-return.cjs [--all] [--raw]
// One continuous session and three independent, shorter startup trials.
// Memory is in KiB except for the two V8 heap counters (bytes).
'use strict';
const assert=require('node:assert/strict');
const {revision,labels,series}=require('./1228-O4-return.json');
const book=require('./1228-O4-writing.json');
assert.equal(revision,book.revision);
assert.deepEqual(series.map(t=>t.mode),['soak','control','single','repeat']);
assert.deepEqual(series[0].hash,book.fingerprints);
assert.deepEqual(series[0].peak,book.peaks.groupPrivateKiB);
assert.equal(series[0].characters,book.characters);
const first=t=>t.samples[0];
for(const t of series){
  const {mode,stints,chapters,returns,phrases,characters,peak,wall,hash}=t;
  assert.ok(peak.at>0 && peak.at<wall && peak.value>0 && characters>=phrases*20);
  assert.ok(first(t).length===labels.length);
  const rows=t.samples.map(line=>{
    assert.equal(line.length,labels.length);
    return Object.fromEntries(labels.map((name,i)=>[name,line[i]]));
  });
  for (const [i,q]of rows.entries()){
    assert.ok(q.windows===1&&q.detachedMounts===0);
    assert.ok(!i||q.elapsedMs>rows[i-1].elapsedMs);
    assert.ok(q.groupPrivateKiB>=q.rendererPrivateKiB&&q.rendererPrivateKiB>0);
    assert.ok(q.heapBytes>0&&q.mainHeapBytes>0);
    assert.equal(q.forced,q.label==='collected');
    if(process.argv.includes('--all'))console.log(JSON.stringify({mode,...q}));
  }
  const when=name=>rows.filter(q=>q.label===name);
  const weak=r=>[r.index,r.blocks,r.image,r.diagram];
  if(mode==='soak'){
    assert.equal(stints,24);
    assert.equal(phrases,book.paragraphs);
    assert.deepEqual([returns,chapters],[24,24]);
    const plain=when('writing-plain');
    assert.ok(plain[0].elapsedMs<peak.at&&plain[1].elapsedMs>peak.at);
    assert.deepEqual(weak(plain[1]),[0,0,0,0]);
  }else{
    const count=mode==='repeat'?3:1;
    assert.equal(stints,count);
    assert.equal(returns,count+1);
    assert.equal(chapters,mode==='control'?0:count);
    assert.equal(phrases,mode==='repeat'?15:11);
    assert.equal(when('written-1').length,count);
    const fourth=when('written-4');
    assert.equal(fourth.length,count);
    for(const sample of fourth)assert.deepEqual(weak(sample),[0,0,0,0]);
    if(mode==='repeat'){
      const returns=rows.filter(q=>q.label.startsWith('short-'));
      assert.equal(returns.length,3);
      assert.ok(returns.every((q,i)=>!i||q.groupPrivateKiB<=returns[i-1].groupPrivateKiB));
    }
    assert.deepEqual(rows.slice(-3).map(r=>r.label),['idle','collected','later']);
    for(const t of rows.slice(-2))assert.deepEqual(weak(t),[0,0,0,0]);
  }
  if(process.argv.includes('--raw')){
    const fs=require('node:fs'),path=require('node:path');
    const id=revision.slice(0,7);
    assert.match(id,/^[a-f0-9]{7}$/);
    const folder=mode==='soak'?'soak-'+id:'return-x-'+mode;
    const base=path.join(__dirname,'../../../Timaeus/release/plan-1228/p-'+id,'release/plan-1228',folder);
    for(const name of ['events.jsonl','resources.jsonl','results.json']){
      const bytes=fs.readFileSync(path.join(base,name));
      assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),hash[name]);
    }
    const result=JSON.parse(fs.readFileSync(path.join(base,'results.json'),'utf8'));
    assert.ok(result.complete && !result.paused && !result.failures.length);
    assert.equal(result.tests,t.checks);
    assert.deepEqual(result.max.groupPrivateKiB,peak);
  }
  if(!process.argv.includes('--all')){
    const sample=rows.filter(q=>q.label.startsWith('short-')||['first-return','idle','collected','later'].includes(q.label));
    console.log(JSON.stringify({mode,peak,checks:t.checks,phrases,characters,
      privateKiB:sample.map(q=>q.groupPrivateKiB),weak:sample.map(weak)}));
  }
}
