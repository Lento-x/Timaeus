// Recompute the stopped run. No desktop, application state, or raw manuscript required.
'use strict';
const assert = require('node:assert/strict');
const log = require('./1226-O4-中止.json');
assert.equal(log.complete,false);
assert.equal(log.exitCode,7);
assert.ok(log.lastLineMs<log.limit && log.lastLineMs>log.lastCheckpointMs);
assert.equal(log.recordedFailures,0);
assert.equal(log.records.length,23);
assert.equal(log.partialRound.finished,false);
assert.equal(log.partialRound.shortReturn,false);
const rounds = [...log.records,log.partialRound];
const groups = rounds.map(()=>[]);
const sentenceCounts = rounds.map(()=>0);
for(const [n,i,...values] of log.sentences) {
  assert.equal(i,sentenceCounts[n]++);
  assert.ok(values.length>0 && values.length%5===0);
  for (let j=0;j<values.length;j+=5) {
    const [at,pre,end,one,two] = values.slice(j,j+5);
    assert.ok(0<=at && at<=pre && pre<=end && end<=one && one<=two);
    groups[n].push({round:n+1, sentence:i+1, letter:1+j/5, kind:rounds[n].kind,
      queue:at, before:pre-at, write:end-pre, input:end-at, first:one-end,
      between:two-one, after:two-end, total:two});
  }
}
function stats(list,field='total') {
  const a=list.map(x=>x[field]).sort((x,y)=>x-y);
  const p=f=>a[Math.ceil(f*a.length)-1]/10;
  return {n:a.length,p50:p(.5),p95:p(.95),p99:a.length>=100?p(.99):null,max:p(1),
    over50:a.filter(x=>x>500).length};
}
for (const [i,items] of groups.entries()){
  assert.equal(i,rounds[i].n);
  assert.equal(sentenceCounts[i],rounds[i].paragraphs);
  assert.deepEqual(stats(items),rounds[i].input);
}
const all = groups.flat(), finished = groups.slice(0,-1).flat();
assert.deepEqual(stats(all),log.includingPartialTiming);
assert.deepEqual(stats(finished),log.timing);
assert.equal(finished.length,log.characters);
assert.equal(all.length,log.loggedCharacters);
assert.equal(log.sentences.length,log.loggedSentences);
assert.equal(sentenceCounts.slice(0,-1).reduce((a,b)=>a+b),log.paragraphs);
const rich = finished.filter(x=>x.kind==='marks');
const slow = rich.filter(x=>x.total>500);
const output = {
  complete:log.complete, lastLineMs:log.lastLineMs,
  completeRounds:stats(finished),partialRound:stats(groups.at(-1)),allLogged:stats(all),
  marks:stats(rich),other:stats(finished.filter(x=>x.kind!=='marks')),
  initial:stats(rich.filter(x=>x.letter===1)),subsequent:stats(rich.filter(x=>x.letter>1)),
  largerInputInterval:slow.filter(x=>x.input>x.after).length,
  phases:{},earlierProbe:[]
};
for(const field of ['queue','before','write','input','first','between','after','total']){
  output.phases[field]={...stats(slow,field),meanMs:Number((slow.reduce((n,x)=>n+x[field],0)/slow.length/10).toFixed(3))};
}
for(const {pos,values} of log.earlierProbe.cases) {
  assert.equal(values.length,12);
  const medians=log.earlierProbe.fields.map((name,index)=>stats(values.slice(1),index).p50);
  output.earlierProbe.push({pos,medians});
}
console.log(JSON.stringify(output,null,2));
