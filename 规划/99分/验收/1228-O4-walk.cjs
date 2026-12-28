// Offline check. node 规划/99分/验收/1228-O4-walk.cjs [--rows]
'use strict';
const assert=require('node:assert/strict');
const {revision,fields,tests}=require('./1228-O4-walk.json');
const rowsOut=process.argv.includes('--rows');
const counts={natural:30,forced:30,sections:36,objects:12};
assert.match(revision,/^[0-9a-f]{40}$/);
assert.deepEqual(tests.map(t=>t.name),Object.keys(counts));
const stats=v=>{
  const t=v.slice().sort((a,b)=>a-b);
  return [.5,.95,1].map(p=>t[Math.ceil(p*t.length)-1]);
};
for(const {name,n,forced,paint,rows} of tests){
  assert.equal(n,counts[name]);assert.equal(forced,name!=='natural');
  assert.equal(paint.length,3);
  const ready=paint.at(-1);
  assert.ok(ready.visible&&ready.enabled&&!ready.occluded&&!ready.busy);
  const values=rows.map(row=>{
    const {cells,...rest}=row;
    assert.equal(cells.length,fields.length);
    assert.ok(cells.every(Number.isFinite));
    return {...rest,...Object.fromEntries(fields.map((k,i)=>[k,cells[i]]))};
  });
  const start=values[0],idle=values.at(-2),restart=values.at(-1);
  assert.equal(start.stage,'before');
  assert.equal(restart.stage,'restart');
  assert.equal(restart.created,1);
  assert.equal(start.created,1);
  assert.ok(idle.stage.startsWith('idle'));
  let last=start.ms;
  for (const s of values){
    if(rowsOut) console.log(JSON.stringify({name,...s}));
    assert.ok(s.ms>=last);last=s.ms;
    const live=s.stage==='active'?2:1;
    assert.deepEqual([s.windows,s.registered,s.renderers],[live,live,live]);
    if(s.stage!=='restart'){
      for(const k of ['appListeners','ipcListeners','processListeners','winListeners','contentListeners'])
        assert.equal(s[k],start[k],k);
    }
    if(forced && s.stage!=='active') assert.deepEqual([s.children,s.tabs],[0,0]);
    if(s.objects) assert.equal(s.objects.reduce((a,b)=>a+b,0),s.size256);
  }
  const active=[],back=[];
  for(let i=0;i<n;i++){
    const [a,b]=values.slice(1+2*i,3+2*i);
    assert.deepEqual([a.stage,b.stage],['active','back']);
    for(const t of [a,b])assert.deepEqual([t.n,t.side,t.created],[i,i%2,i+2]);
    assert.ok(a.arrival>0&&b.closeMs>=0&&b.exitPending===false);
    assert.equal(b.processCount,start.processCount);
    active.push(a);back.push(b);
  }
  assert.equal(idle.created,n+1);
  const quiet=[start,...back,idle];
  const pick=k=>quiet.map(s=>s[k]);
  const ranges={};
  for(const k of fields){
    const a=pick(k);
    ranges[k]=[a[0],Math.min(...a),Math.max(...a),a.at(-1),restart[k]];
  }
  if(rowsOut)continue;
  console.log(JSON.stringify({name,n,forced,
    arrival:stats(active.map(t=>t.arrival)),close:stats(back.map(t=>t.closeMs)),
    inside:stats(active.filter(t=>!t.side).map(t=>t.arrival)),outside:stats(active.filter(t=>t.side).map(t=>t.arrival)),
    idleMs:idle.ms-back.at(-1).ms,ranges,
    ...(start.section?{section:pick('section'),size256:pick('size256'),restart:restart.size256}:{}),
    ...(start.objects?{objects:pick('objects'),restarted:restart.objects}:{})}));
}
const creator=require('./1228-O4-blank.json');
const {records,electron,chromium}=creator;
assert.equal(records.length,38);
const original=records[0].section;
for (const [index,t] of records.entries()){
  const empty=index>0&&index<=12, loaded=index>=13&&index<=36;
  const child=(empty||loaded)&&index%2===1;
  const expected=1+Math.min(12,Math.max(0,Math.ceil((index-12)/2)));
  if(index===0 || index===37)assert.equal(t.stage,index===0?'start':'idle');
  if(empty)assert.equal(t.stage,child?'created':'unloaded');
  if(loaded)assert.equal(t.stage,child?'opened':'closed');
  assert.equal(t.windows,child?2:1);
  assert.equal(t.rendererCount,loaded&&child?2:1);
  assert.deepEqual([t.notices,t.exists,t.match,t.inherited,t.distinct],Array(5).fill(expected));
  assert.deepEqual(t.objects,[[expected+3,expected]]);
  if(!child)assert.equal(t.section,original+expected-1);
}
if(!rowsOut)console.log(JSON.stringify({electron,chromium,empty:6,loaded:12,
  sections:[records[0].objects,records[12].objects,records[37].objects]}));
