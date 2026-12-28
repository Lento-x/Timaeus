// node 规划/99分/验收/1228-O4-writing.cjs [--tails | --rounds | --switches | --next] [--raw]
// Send times are integer milliseconds on the sender's clock. All other
// sentence columns are tenths of a millisecond on the receiving clock.
'use strict';
const assert = require('node:assert/strict');
const log = require('./1228-O4-writing.json');
const cycles = require('./1228-O4-cycles.json');
assert.equal(log.revision,cycles.revision);
assert.ok(log.pass && log.measuredMs>=7201000);
assert.equal(log.records.length,24);
assert.equal(log.sentences.length,log.paragraphs);
assert.deepEqual(log.times,['send','trigger','at','pre','end','one','two']);
const {samples}=require('./1227-O2.cjs');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
if(process.argv.includes('--raw')){
  const fs=require('node:fs'),path=require('node:path');
  const id=log.revision.slice(0,7);
  assert.match(id,/^[a-f0-9]{7}$/);
  const base=path.resolve(__dirname,'../../../Timaeus/release/plan-1228/p-'+id);
  assert.equal(fs.readFileSync(path.join(base,'revision.txt'),'utf8').trim(),log.revision);
  for(const name of ['events.jsonl','results.json','resources.jsonl']){
    const bytes=fs.readFileSync(path.join(base,'release/plan-1228/soak-'+id,name));
    assert.equal(sha(bytes),log.fingerprints[name]);
  }
}
const n=log.times.length;
const groups=log.records.map(()=>[]), counts=groups.map(()=>0);
const nearby=new Map(log.tasks.map(([i,j,...spans])=>[i+'/'+j,spans]));
const words=['昨晚有人把水尺上的粉笔字擦了，今早只剩淡淡的横痕。','过桥以后，船工抬起手，朝芦苇那头指了指。','我走到岸边才看清，灰蒙蒙的一片其实是雨。','南面那只船回来了。木桨在船舷上轻轻碰了两下。'];
for (const [round,sentence,started,steps,...values] of log.sentences) {
  assert.equal(sentence,counts[round]++);
  const phrase=words[(sentence+round)%words.length];
  assert.ok(steps>0 && steps<=phrase.length);
  assert.equal(values.length,phrase.length*n);
  const tasks=nearby.get(round+'/'+sentence)||[];
  for(let j=0;j<values.length;j+=n){
    const [send,trigger,at,pre,end,one,two]=values.slice(j,j+n);
    assert.ok(trigger<=at && at<=pre && pre<=end && end<=one && one<=two);
    assert.ok(!j || send>=values[j-n]);
    const overlap=[];
    for(let k=0;k<tasks.length;k+=2)if(tasks[k]<=two && tasks[k]+tasks[k+1]>=trigger)
      overlap.push([tasks[k]-trigger,tasks[k+1]]);
    groups[round].push({round:round+1,sentence:sentence+1,letter:j/n+1,key:phrase[j/n],steps,
      t:started+send,kind:log.records[round].kind,queue:at-trigger,before:pre-at,input:end-pre,
      sync:end-at,wait:one-end,gap:two-one,total:two-trigger,
      afterPrevious:j?(trigger-values[j-1]):null,overlap});
  }
}
const all=groups.flat();
assert.equal(all.length,log.characters);
assert.equal(all.length+104,log.keys);
function stats(a,k='total'){
  const v=a.map(t=>t[k]).sort((x,y)=>x-y),p=q=>v[Math.ceil(q*v.length)-1]/10;
  return {n:v.length,p50:p(.5),p95:p(.95),p99:v.length>=100?p(.99):null,max:p(1),over50:v.filter(t=>t>500).length};
}
function validate(group,original) {
  const current=stats(group);
  for (const k of ['n','p50','p95','p99','max'])assert.equal(current[k],original[k]);
  // A duration shown as 50.0 may have had a positive fractional remainder.
  assert.ok(current.over50<=original.over50 && original.over50<=group.filter(t=>t.total>=500).length);
}
for(const [i,group]of groups.entries()){
  const r=log.records[i];
  assert.equal(i,r.n);
  assert.equal(counts[i],r.paragraphs);
  validate(group,r.input);
  const kinds='plain marks formulas mixed book comments html image plain marks low high'.split(' ');
  assert.equal(r.kind,kinds[i%12]);
  const original=samples(r.kind,i%3), where=original.indexOf('甲乙')+1;
  assert.ok(where>0);
  const text=original.slice(0,where)+group.map(t=>t.key).join('')+original.slice(where);
  assert.equal(Buffer.byteLength(text),r.bytes);
  assert.equal(sha(text),r.expected);
  assert.ok(r.resources.images>=10 && r.resources.charts>=2 && r.resources.formulas>0);
}
validate(all,log.timing);
assert.equal(log.switching.length,24);
assert.equal(log.posture.length,52);
assert.equal(log.momentsLog.length,9);
assert.equal(log.bursts.length,log.posture.length);
const typed=keys=>keys.map(k=>k[0]).join('');
for(const [i,row]of log.posture.entries()){
  assert.equal(typed(row.keys),'中文');
  assert.deepEqual([row.at,row.where,row.kind],[log.bursts[i].at,log.bursts[i].name,log.bursts[i].kind]);
  assert.equal(typed(log.bursts[i].keys),'中文');
}
for(const [i,row]of log.switching.entries()){
  assert.equal(row.n,i);
  assert.equal(typed(row.keys),i%2?'zhong中文':'中文');
  assert.equal(typed(log.records[i].afterSource),typed(row.keys));
}
for(const [i,prefix]of ['session-0-book','session-60-book','session-120-short'].entries()){
  const [mode,confirm,cancel]=log.momentsLog.slice(i*3,i*3+3);
  assert.equal(mode.name,prefix+'-mode');
  assert.equal(typed(mode.keys),'中文');
  for(const [c,cancelled]of [[confirm,false],[cancel,true]]){
    assert.equal(c.name,prefix+'-candidate');
    assert.equal(c.valid,true);
    assert.equal(c.cancel,cancelled);
    assert.ok(cancelled?c.steps===0:c.steps>0);
    assert.ok(c.at>=[0,60,120][i]*60000);
    assert.ok(Number.isFinite(c.drift));
  }
}
const index=k=>log.resourceKeys.indexOf(k);
const readings=log.resources;
const short=readings.filter(t=>t[index('label')].startsWith('short-'));
assert.equal(short.length,24);
assert.ok(readings.every(t=>t[index('windows')]===1 && !t[index('forced')]));
const kinds=[...new Set(all.map(t=>t.kind))];
if(process.argv.includes('--next')){
  // Within one sentence only. The trigger clock and the second callback
  // share a time origin. The wall clock of the sender does not.
  const next=all.filter(t=>t.letter>1);
  assert.equal(next.length,all.length-log.paragraphs);
  const pending=next.filter(t=>t.afterPrevious<=0);
  const nearest=next.slice().sort((a,b)=>a.afterPrevious-b.afterPrevious).slice(0,5);
  console.log(JSON.stringify({pairs:next.length,atOrBefore:pending.length,
    minimumMs:nearest[0].afterPrevious/10,medianMs:stats(next,'afterPrevious').p50}));
  for(const cur of nearest){
    const group=groups[cur.round-1],i=group.indexOf(cur);
    console.log(JSON.stringify({previous:group[i-1],current:cur}));
  }
}else if(process.argv.includes('--tails')){
  for(const kind of kinds){
    const slow=all.filter(t=>t.kind===kind).sort((a,b)=>b.total-a.total).slice(0,5);
    for(const t of slow){
      const group=groups[t.round-1], i=group.indexOf(t);
      console.log(JSON.stringify({previous:group[i-1],current:t,next:group[i+1]}));
    }
  }
}else if(process.argv.includes('--rounds')){
  for(const [i,a]of groups.entries())console.log(JSON.stringify({round:i+1,kind:a[0].kind,steps:counts[i],
    total:stats(a),first:stats(a.filter(t=>t.letter===1)),sync:stats(a,'sync'),gap:stats(a,'gap')}));
}else if(process.argv.includes('--switches')){
  for(const r of log.switching)console.log(JSON.stringify(r));
  for(const r of log.momentsLog)console.log(JSON.stringify(r));
}else{
  console.log({revision:log.revision,elapsed:log.measuredMs,checks:log.checks,sentences:log.paragraphs,keys:all.length,
    total:stats(all),sync:stats(all,'sync'),begin:stats(all.filter(t=>t.letter===1)),rest:stats(all.filter(t=>t.letter>1))});
  for(const kind of kinds)console.log(kind,JSON.stringify(stats(all.filter(t=>t.kind===kind))));
  for (const field of log.resourceKeys.slice(2,-1)){
    const values=list=>list.map(t=>t[index(field)]),a=values(short),b=values(readings);
    if(a.every(Number.isFinite))console.log(field,[a[0],Math.min(...a),Math.max(...a),a.at(-1),Math.max(...b),b.at(-1)].join(' '));
  }
}
