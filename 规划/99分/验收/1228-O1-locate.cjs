// node 规划/99分/验收/1228-O1-locate.cjs [--tasks]
// Compare matching positions with the historical block walk and source line index.
// Time intervals include measurement through serialization, excluding value equality
// checks and setup of the next edit. Both tasks and samples use the page clock.
'use strict';
const assert=require('node:assert/strict');
const baseline=require('./1228-O1-close.json');
const indexed=require('./1228-O1-locate.json');
for (const field of ['trial','control','numbers','corpus']) assert.deepEqual(indexed[field],baseline[field]);
const select=(data,i)=>data.samples.filter(t=>t.run===i);
const settings=({tasks,headings,frames,lookup,...info})=>info;
const position=({run,values,...loc})=>loc;
const rows=(data,i)=>select(data,i).flatMap(t=>t.values.map(row=>{
  const vals=Object.fromEntries(data.numbers.map((name,k)=>[name,row[k]]));
  assert.ok(Object.values(vals).every(Number.isFinite));
  return {...position(t),...vals};
}));
assert.equal(indexed.runs.length,6);
assert.equal(indexed.samples.length,108);
for(const [i,r] of indexed.runs.entries()){
  const before=baseline.runs[i+12];
  assert.equal(r.name,'p062');
  assert.equal(r.lookup,'source');
  assert.equal(before.lookup,'walk');
  assert.deepEqual(settings(r),settings(before));
  assert.deepEqual(select(indexed,i).map(position),select(baseline,i+12).map(position));
  assert.equal(rows(indexed,i).length,648);
}
const metric=(arr,p)=>arr.length?arr.slice().sort((a,b)=>a-b)[Math.ceil(arr.length*p)-1]:null;
for(const data of [baseline,indexed]) for (const name of (data===indexed?['p062']:['p100','p062'])) for(const ref of [0,1]){
  const out=[],book=[],total=[],byRound=[];
  for(const [i,r] of data.runs.entries()){
    if(r.name!==name||r.ref!==ref)continue;
    const items=rows(data,i);
    assert.equal(items.length,648);
    assert.equal(r.headings.length,18);
    total.push(...items);
    book.push(...items.filter(t=>t.mb===20));
    for(const task of r.tasks){
      const start=task.startTime,end=start+task.duration;
      const h=r.headings.filter(a=>a.started<=start+1).at(-1);
      const lag=h?Math.round(10*(start-h.started-h.settledMs))/10:null;
      const label=h?[h.targetMiB,h.label,h.op].join('/'):'';
      const overlaps=items.filter(t=>end>t.started&&start<t.started+t.frameMs+t.serializeMs);
      out.push({round:r.round,start,duration:task.duration,label,lag,overlaps:overlaps.map(t=>[t.mb,t.position,t.operation,t.started])});
    }
    byRound.push(out.filter(t=>t.round===r.round&&t.duration>=100).length);
  }
  const slow=out.filter(t=>t.duration>=100);
  const near=slow.filter(t=>t.label.endsWith('/add')&&!t.label.endsWith('/end/add')&&Math.abs(t.lag)<2);
  console.log(JSON.stringify({name,ref,lookup:data===indexed?'source':'walk',n:total.length,book:book.length,
    frame95:metric(book.map(t=>t.frameMs),.95),frameMax:metric(book.map(t=>t.frameMs),1),
    tasks:out.length,slow:slow.length,byRound,near:near.length,anyOverlap:out.filter(t=>t.overlaps.length).length,
    slowOverlap:slow.filter(t=>t.overlaps.length).length,max:metric(out.map(t=>t.duration),1)}));
  if(process.argv.includes('--tasks'))for (const t of out)console.log(JSON.stringify(t));
}
