'use strict';
// node 1228-P2-landing.cjs [--rows]
// 对照打开第二处同名章节后的实际位置。单位为相对滚动区内缘的 CSS 像素。
const assert = require('node:assert/strict');
const data = require('./1228-P2-landing.json');
const rows = process.argv.includes('--rows');
const near = (x,y=0)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<=1;
const stages = ['now','initial','height','width','restore'];
const identity = ({zoom,w,h,pre,post,b})=>[zoom,w,h,pre,post,b];
assert.match(data.before,/^f60c3b3/);
assert.match(data.after,/^6c61d16/);
assert.equal(data.original.length,90);
assert.deepEqual(data.original.map(identity),data.actual.map(identity));
assert.equal(new Set(data.actual.map(s=>identity(s).join('/'))).size,90);
assert.equal(data.long.length,4);
assert.ok(data.long.every(t=>t.pre===201000&&t.b&&t.initial.total>=8000000));
for(const name of ['original','actual','long']){
  for(const b of [false,true]){
    const set = data[name].filter(t=>t.b===b);
    if(!set.length)continue;
    const counts = [];
    for (const when of stages) {
      const bad = set.filter(t=>!near(t[when].error)||t[when].prior>1);
      counts.push(bad.length);
      if(rows)for(const t of set)console.log(name,identity(t).join('/'),when,t[when].error,t[when].prior);
      if(name!=='original') assert.deepEqual(bad,[]);
    }
    const peak = Math.max(...set.flatMap(t=>stages.map(k=>Math.abs(t[k].error))));
    assert.ok(set.every(t=>t.atHome&&t.atEnd));
    if(name==='original')assert.equal(counts[1],b?25:27);
    console.log(name,b?'virtual':'static',set.length,'misses',counts,'peak',peak);
  }
}
assert.equal(data.errors.length,20);
for(const t of data.errors)assert.deepEqual(t.errors,[]);
assert.equal(data.reading.length,48);
const unique = new Set();
let drift=0;
for(const t of data.reading) {
  assert.ok(near(t.firstY));
  assert.equal(t.steps.length,5);
  const key = [t.zoom,t.len,t.where,t.selected].join('/');
  unique.add(key);
  if(rows)console.log(key,t.original,t.steps);
  for(const v of [t.original,...t.steps]) {
    if(t.where==='start')assert.ok(near(v.st),key);
    else if(t.where==='end'||t.where==='drag')assert.ok(near(v.st,v.max),key);
    else if(t.where==='initial')assert.ok(near(v.heading),key);
    else{
      assert.ok(['before','after'].includes(t.where));
      assert.ok(v.connected&&near(v.y,t.original.y),key);
      assert.equal(v.selected,t.selected);
      drift=Math.max(drift,Math.abs(v.y-t.original.y));
    }
  }
}
assert.equal(unique.size,48);
console.log('reading',unique.size,'steps',unique.size*5,'peak line drift',Math.round(100*drift)/100);

// 每十次读完的旁注记一行，另每五次读之前做一次打开后立即取消。
// 点击到 aria-busy 结束是 DOM 就绪的时间。重启有独立样本。
assert.equal(data.package.length,2);
for(const [i,run] of data.package.entries()){
  assert.equal(run.length,13);
  assert.deepEqual(run.map(t=>t.stage),['before',...Array(10).fill('reading'),'idle','restart']);
  const before=run[0],idle=run.at(-2),again=run.at(-1);
  const listeners=t=>[t.appListeners,t.ipcListeners,t.processListeners,t.winListeners,t.contentListeners];
  assert.ok([1,2].includes(idle.undo));
  const all=[];
  for(const [index,t] of run.entries()) {
    assert.equal(t.isForced,!!i);
    assert.deepEqual([t.windows,t.renderers,t.registered,t.created],[1,1,1,1]);
    assert.equal(t.n,Math.min(index*10,100));
    if(t.stage==='reading'){
      assert.equal(t.times.length,10);
      assert.ok(t.times.every(n=>Number.isFinite(n)&&n>=0));
      all.push(...t.times);
    }
    if(t!==again)assert.deepEqual(listeners(t),listeners(before));
    assert.equal(t.own.sectionSizes[262144],before.own.sectionSizes[262144]);
    if(rows)console.log(i,t.stage,t.n,t.times||[],t.groupPrivateKiB,t.mainHandles,t.own.counts.Section);
  }
  all.sort((a,b)=>a-b);
  assert.equal(all.length,100);
  const at=[before,idle,again];
  console.log(i?'forced':'natural','count',all.length,'ms P50/P95/max',[all[49],all[94],all[99]],
    'listeners',listeners(before),'shared',before.own.sectionSizes[262144],
    'KiB',at.map(t=>t.groupPrivateKiB),'main handles',at.map(t=>t.mainHandles));
}
