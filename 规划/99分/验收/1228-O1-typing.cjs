// Run with Node next to 1228-O1-typing.json. --tails lists the five slowest
// inputs per side, width, kind of manuscript, route and position.
// --verify-text also regenerates each document and checks its fingerprint.
// --checks uses the separate 120 Hz and verifier data. Both sets use
// beforeinput and animation callbacks, not physical keystrokes or paint.
'use strict';
const assert=require('node:assert/strict');
const checks=process.argv.includes('--checks');
const originalRun=require('./1228-O1-typing.json');
const data=checks?require('./1228-O1-checks.json'):originalRun;
if(checks)for(const field of ['control','trial','chars','interval','columns','manuscript'])
  assert.deepEqual(data[field],originalRun[field]);
const {runs,columns,chars,manuscript}=data;
const places=['start','middle','end'];
const modes=checks?['natural','after']:['natural','after','verify'];
const widths=checks?[760,1216]:[1210,760];
const tails=process.argv.includes('--tails');
const rows=[];
// Regenerate the exact test string, including CRLF and the insertion point.
// Run separately from the interactive measurement.
function original(kind,pos){
  if(kind==='short')return ['甲乙今日渡口江水平静','今日渡口甲乙江水平静','今日渡口江水平静甲乙'][pos];
  const size=40960,at=[0,size>>1,size-1][pos],lines=[];
  for(let i=0;i<size;i++){
    const passage=kind==='low'
      ? 'Passage '+i+' '+('River on a winter night: '+i*1741%320971+' '+i*41413%598123+' ').repeat(20)
      : 'An evening at the ferry. '.repeat(22);
    const line=passage.slice(0,508);
    lines.push((i===at?line.slice(0,249)+'甲乙'+line.slice(255):line)+'\r\n\r\n');
  }
  return lines.join('');
}
assert.equal(runs.length,12);
assert.equal(chars.length,12);
assert.equal(Object.keys(manuscript).length,9);
for(const [id,[bytes,length,hash,blocks]]of Object.entries(manuscript)){
  assert.match(id,/^(low|high|short)[012]$/);
  assert.equal(bytes,id.startsWith('short')?30:20971520);
  assert.equal(length,bytes===30?10:bytes-4);
  assert.match(hash,/^[0-9a-f]{64}$/);
  assert.equal(blocks,bytes===30?1:81921);
  if(process.argv.includes('--verify-text')){
    const source=original(id.slice(0,-1),+id.at(-1));
    assert.equal(Buffer.byteLength(source),bytes);
    assert.equal(source.length,length);
    assert.equal(require('node:crypto').createHash('sha256').update(source).digest('hex'),hash);
  }
}
for(const [i,run] of runs.entries()){
  const {w,r,side}=run;
  assert.equal(w,widths[Math.floor(i/6)]);
  assert.equal(r,1+Math.floor(i%6/2));
  assert.equal(side,[0,1,1,0,0,1][i%6]);
  assert.equal(run.rows.length,modes.length*9);
  if(checks){
    assert.equal(data.settings.targetHz,120);
    assert.equal(run.zoom,i<6?100:62.5);
    assert.equal(run.dpr,run.zoom/50);
    assert.deepEqual([w,run.height],data.settings.outer.map(n=>Math.round(n*100/run.zoom)));
    assert.equal(run.frames.length,32);assert.ok(run.frames.every(x=>x>0));
  }
  const seen=new Set();
  for(const m of run.rows){
    const {id,route,failures,keys}=m;
    const name=id+'/'+route;
    assert.ok(manuscript[id]&&modes.includes(route)&&!seen.has(name));
    seen.add(name);
    assert.deepEqual(failures,[]);
    assert.equal(keys.length,chars.length);
    assert.equal(m.beforeRead!=null,route==='after');
    for(const [n,row]of keys.entries()){
      assert.equal(row.length,columns.length);
      const d=Object.fromEntries(columns.map((f,k)=>[f,row[k]]));
      const {sent,event,received,pre,end,first,second,read,compare}=d;
      assert.ok([sent,event,received,pre,end,first,second].every(Number.isFinite));
      assert.ok(received<=pre&&pre<=end&&end<=first&&first<=second);
      assert.equal(read!=null,route==='verify');assert.equal(compare!=null,route==='verify');
      const overlap=m.long.filter(([start,duration])=>start<=second&&start+duration>=event);
      rows.push({w,r,side,id,route,n:n+1,...d,overlap,sync:end-received,frame:second-event,
        kind:id.slice(0,-1),place:places[id.slice(-1)]});
    }
  }
}
assert.equal(rows.length,checks?2592:3888);
function stats(values){
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  const p=f=>+a[Math.ceil(f*n)-1].toFixed(2);
  return [n,p(.5),p(.95),n>=100?p(.99):null,p(1),values.filter(x=>x>50).length];
}
function slowest(z){
  const nearby=(x,n)=>z.find(p=>p.r===x.r&&p.n===n)?.frame??null;
  for(const x of z.sort((a,b)=>b.frame-a.frame).slice(0,5))
    console.log(JSON.stringify({x,previous:nearby(x,x.n-1),next:nearby(x,x.n+1)}));
}
if(!tails)console.log(data.control,data.trial,rows.length,'per field: n median p95 p99 max above50ms');
for(const w of widths)for(const side of [0,1])for(const route of modes){
  const s=rows.filter(x=>x.w===w&&x.side===side&&x.route===route);
  if(checks&&!tails&&route==='natural')console.log(JSON.stringify({w,side,
    intervals:stats(runs.filter(x=>x.w===w&&x.side===side).flatMap(x=>x.frames))}));
  if(tails){
    for(const id of Object.keys(manuscript))slowest(s.filter(x=>x.id===id));
    continue;
  }
  for(const kind of ['books','low','high','short']){
    const group=s.filter(x=>kind==='books'?x.kind!=='short':x.kind===kind);
    const time=(set,col='frame')=>stats(set.map(x=>x[col]));
    const all={w,side,route,kind,frame:time(group),sync:time(group,'sync'),
      rounds:[1,2,3].map(r=>time(group.filter(x=>x.r===r))[2]),
      first:time(group.filter(x=>x.n===1)),end:time(group.filter(x=>x.place==='end'))};
    if(route==='verify')Object.assign(all,{read:time(group,'read'),compare:time(group,'compare')});
    console.log(JSON.stringify(all));
  }
}

// The separate 760 CSS px comparison changes only the verifier. Every
// sequence still checks the entire text, undo, redo and final model.
if(checks){
  const {trial,columns,ordered}=data.each;
  assert.equal(trial,data.trial);
  assert.deepEqual(columns,['event','received','end','first','second','read','check']);
  const rows=[],seen=new Set(),routes=['read','parts','verify'];
  for(const {r,kind,pos,route,times,long} of ordered){
    assert.ok([1,2,3].includes(r)&&['low','high'].includes(kind)&&places[pos]&&routes.includes(route));
    const id=kind+pos,tag=r+'/'+id+'/'+route;
    assert.ok(!seen.has(tag));seen.add(tag);
    assert.equal(times.length,chars.length);
    for(const [j,v]of times.entries()){
      assert.equal(v.length,columns.length);
      assert.ok(v.every(Number.isFinite));
      const [event,received,end,first,second,read,compare]=v;
      assert.ok(received<=end&&end<=first&&first<=second);
      rows.push({r,id,route,n:j+1,event,received,end,first,second,read,compare,
        frame:second-event,sync:end-received,overlap:long.filter(([a,b])=>a<=second&&a+b>=event)});
    }
  }
  assert.equal(rows.length,648);
  for(const route of routes){
    const group=rows.filter(x=>x.route===route);
    const summarize=field=>stats(group.map(x=>x[field]));
    if(!tails) console.log(JSON.stringify({comparison:route,frame:summarize('frame'),sync:summarize('sync'),
      read:summarize('read'),compare:summarize('compare'),rounds:[1,2,3].map(r=>stats(group.filter(x=>x.r===r).map(x=>x.frame))[2])}));
    else for(const id of new Set(group.map(x=>x.id)))slowest(group.filter(x=>x.id===id));
  }
}
