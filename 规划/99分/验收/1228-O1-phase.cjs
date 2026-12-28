// node 规划/99分/验收/1228-O1-phase.cjs [--625] [--tails | --rounds | --raw | --review]
// This diagnostic times the two callbacks separately, including the pair
// after positioning the current paragraph, before the actual edit begins.
'use strict';
const assert = require('node:assert/strict');
const data = require(process.argv.includes('--625') ? './1228-O1-phase-625.json' : './1228-O1-phase.json');
const plain = require('./1228-O1.json');
assert.equal(data.trial,plain.trial);
assert.equal(data.control,plain.control);
assert.deepEqual(data.corpus,plain.corpus);
const tails=process.argv.includes('--tails'), detail=process.argv.includes('--rounds'), raw=process.argv.includes('--raw');
const fmt=t=>+t.toFixed(3);
const stats=v=>{
  const t=v.slice().sort((a,b)=>a-b),p=q=>t[Math.ceil(t.length*q)-1];
  return [p(.5),p(.95),t.length>=100?p(.99):null,p(1),t.filter(x=>x>50).length];
};
assert.equal(data.runs.length,6);
const all=[];
for (const [i,run] of data.runs.entries()) {
  const {round,side,original}=run, ref=plain.runs[original];
  assert.equal(round,1+Math.floor(i/2));
  assert.equal(side,[0,1,1,0,0,1][i]);
  assert.deepEqual([round,side,data.group],[ref.round,ref.ref,ref.name]);
  assert.equal(run.cells.length,18);
  for (const {mb,position,op,rows} of run.cells) {
    assert.equal(rows.length,36);
    for(const [n,t] of rows.entries()) {
      assert.equal(t.length,data.columns.length);
      assert.ok(t.every(Number.isFinite));
      const [start,sync,view,doc,read,first,total,s1,s2,prev,a,b,u,v,sidebar]=t;
      assert.ok(prev<=a && a<=b && b<=0 && sync<=first && first<=total);
      const tasks=run.tasks.filter(([time,d])=>time+d>=start+prev && time<=start+total+read);
      const item={mb,position,op,n:n+1,round,side,original,start,sync,view,doc,read,total,
        wait:fmt(first-sync),gap:fmt(total-first),ticks:fmt(s2-s1),lag1:fmt(first-s1),lag2:fmt(total-s2),
        control:fmt(b-prev),controlWait:fmt(a-prev),controlGap:fmt(b-a),controlTicks:fmt(v-u),sidebar,tasks};
      all.push(item);
      if(raw)console.log(JSON.stringify(item));
    }
  }
}
assert.equal(all.length,3888);
if(process.argv.includes('--review')){
  for(const mb of [5,20])for(const position of ['start','middle','end'])for(const op of ['charEdit','enterSplit','backspaceMerge']){
    const set=all.filter(t=>t.mb===mb&&t.position===position&&t.op===op);
    for(const col of ['total','sync','view','doc','read','wait','gap','ticks','control','controlGap']){
      const [base,next]=[0,1].map(side=>[1,2,3].map(round=>
        stats(set.filter(t=>t.side===side&&t.round===round).map(t=>t[col]))[1]));
      if(base.every((v,i)=>v>0&&Math.round(11000*v)<=Math.round(10000*next[i])))
        console.log(JSON.stringify({mb,position,op,col,base,next}));
    }
  }
  return;
}
if(!raw)for(const mb of [5,20])for(const side of [0,1]){
  const part=all.filter(x=>x.mb===mb&&x.side===side);
  assert.equal(part.length,972);
  if(tails){
    for(const pos of ['start','middle','end'])for(const op of ['charEdit','enterSplit','backspaceMerge']){
      const rows=part.filter(x=>x.position===pos&&x.op===op).sort((a,b)=>b.total-a.total);
      for(const current of rows.slice(0,5)){
        const seq=part.filter(t=>t.original===current.original).sort((a,b)=>a.start-b.start);
        const i=seq.indexOf(current);
        console.log(JSON.stringify({current,previous:seq[i-1],next:seq[i+1]}));
      }
    }
    continue;
  }
  const group=detail?[1,2,3]:[0];
  for (const round of group) for (const position of detail?['all','start','middle','end']:['all','end']){
    const rows=part.filter(t=>(!round||t.round===round)&&(position==='all'||position===t.position));
    const result={mb,side,round,position,n:rows.length,sidebar:[...new Set(rows.map(t=>t.sidebar))]};
    for(const k of ['total','sync','view','doc','read','wait','gap','ticks','lag1','lag2','control','controlWait','controlGap','controlTicks']){
      result[k]=stats(rows.map(t=>t[k]));
    }
    console.log(JSON.stringify(result));
  }
}
