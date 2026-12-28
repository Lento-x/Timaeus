// Offline. node 1228-O1-repeat.cjs [--tails | --all | --raw]
// All durations are in ms. The wall-clock times of animation callbacks
// and the compositor timestamps passed to those callbacks are different.
'use strict';
const assert=require('node:assert/strict');
const data=require('./1228-O1-repeat.json');
const first=require('./1228-O1-typing.json');
const {control,trial,runs,columns,fields,chars,interval,jobs}=data;
const tail=process.argv.includes('--tails');
const all=process.argv.includes('--all');
const raw=process.argv.includes('--raw');
const configs=[[60,100],[120,100],[120,62.5]];
assert.equal(control,first.control);assert.equal(chars,first.chars);
assert.match(trial,/^[a-f0-9]{40}$/);assert.equal(interval,95);
assert.equal(jobs.length,8);assert.equal(new Set(jobs).size,8);
assert.equal(runs.length,18);
const round=x=>+x.toFixed(3);
const stats=a=>{
  const v=a.slice().sort((x,y)=>x-y),p=t=>round(v[Math.ceil(v.length*t)-1]);
  return [p(.50),p(.95),v.length>=100?p(.99):null,p(1),v.filter(x=>x>50).length];
};
const rows=[];
for(const [n,run]of runs.entries()){
  const {rate,z,side,r}=run;
  assert.deepEqual([rate,z],configs[Math.floor(n/6)]);
  assert.equal(r,1+Math.floor(n%6/2));
  assert.equal(side,[0,1,1,0,0,1][n%6]);
  assert.equal(run.frames.length,32);assert.ok(run.frames.every(x=>x>0));
  assert.equal(run.rows.length,24);
  for(const [i,row] of run.rows.entries()){
    const {block,id,metrics,history,long,keys}=row;
    assert.equal(block,Math.floor(i/jobs.length));
    assert.equal(id,(i+(r-1+block)*3)%jobs.length);
    const [kind,pos,route]=jobs[id].split('/');
    assert.ok(first.manuscript[kind+pos]);
    assert.equal(row.read!==null,route==='after');
    assert.equal(metrics.length,fields.length);
    assert.ok(metrics.every(Number.isFinite)&&history.every(Number.isFinite));
    assert.equal(keys.length,chars.length);
    for(const [j,v]of keys.entries()){
      assert.equal(v.length,columns.length);assert.ok(v.every(Number.isFinite));
      const t=Object.fromEntries(columns.map((c,k)=>[c,v[k]]));
      const {sent,event,received,pre,end,first,second,stamp1,stamp2}=t;
      assert.ok(received<=pre&&pre<=end&&end<=first&&first<=second);
      rows.push({n,i,j,rate,z,side,r,block,id,kind,pos,route,time:t,
        sendGap:j?round(sent-keys[j-1][0]):null,queue:round(received-event),sync:round(end-received),
        before:round(pre-received),input:round(end-pre),wait:round(first-end),
        gap:round(second-first),frames:round(stamp2-stamp1),elapsed:round(second-event),
        overlap:long.filter(([at,ms])=>at+ms>=event&&at<=second)});
    }
  }
}
assert.equal(rows.length,5184);
if(!tail&&!raw)console.log(JSON.stringify({control,trial,n:rows.length,
  order:'median p95 p99 maximum above50ms',tasks:runs.flatMap(r=>r.rows.flatMap(t=>t.long)).length}));
for(const [rate,z]of configs){
  const set=rows.filter(x=>x.rate===rate&&x.z===z);
  for(const side of [0,1]){
    const a=set.filter(x=>x.side===side);
    const desc=(l,col)=>stats(l.map(x=>x[col]));
    const books=a.filter(x=>x.kind!=='short');
    const tests=data.runs.filter(t=>t.rate===rate && t.z===z && t.side===side);
    const layout=fields.indexOf('LayoutDuration');
    assert.ok(layout!==-1);
    if(!tail&&!raw)console.log(JSON.stringify({rate,z,side,frames:desc(a,'frames'),gap:desc(a,'gap'),
      sent:desc(a.filter(x=>x.sendGap!=null),'sendGap'),books:desc(books,'elapsed'),
      first:desc(books.filter(x=>x.j===0),'elapsed'),end:desc(books.filter(x=>x.pos==='2'),'elapsed'),
      bookSync:desc(books,'sync'),idle:stats(tests.flatMap(t=>t.frames)),
      same:a.filter(x=>Math.abs(x.frames)<.01).length,under4:a.filter(x=>x.gap<4).length,
      layout:stats(tests.flatMap(t=>t.rows.map(v=>v.metrics[layout]))),
      short:desc(a.filter(x=>x.kind==='short'),'elapsed')}));
  }
  for(const [id,job]of jobs.entries()){
    const groups=[0,1].map(side=>set.filter(x=>x.id===id&&x.side===side));
    for(const [side,g]of groups.entries()){
      assert.equal(g.length,108);
      if(tail){
        for(const x of g.slice().sort((a,b)=>b.elapsed-a.elapsed).slice(0,5)){
          const row=runs[x.n].rows[x.i];
          const same=j=>g.find(p=>p.n===x.n&&p.i===x.i&&p.j===j)?.elapsed??null;
          const {metrics,history,opened,read}=row;
          console.log(JSON.stringify({job,x,previous:same(x.j-1),next:same(x.j+1),metrics,history,opened,read}));
        }
      }
      if(raw)for(const x of g)console.log(JSON.stringify(x));
    }
    if(tail||raw)continue;
    const metrics={};
    for(const col of ['elapsed','sync','queue','before','input','wait','gap','frames']){
      const rounds=groups.map(g=>[1,2,3].map(k=>stats(g.filter(x=>x.r===k).map(x=>x[col]))[1]));
      const totals=groups.map(g=>stats(g.map(x=>x[col])));
      const review=rounds[0].every((v,i)=>v>0&&Math.round(10000*rounds[1][i])>=Math.round(11000*v));
      if(all||col==='elapsed'||col==='sync')metrics[col]={review,rounds,totals};
    }
    console.log(JSON.stringify({rate,z,job,...metrics}));
  }
}
