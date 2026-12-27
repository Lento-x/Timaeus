'use strict';
// node ../规划/99分/验收/1227-O2-keep.cjs [--slow]
const path = require('node:path'), assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const digest = s => require('node:crypto').createHash('sha256').update(s).digest('hex');
const read = file => JSON.parse(readFileSync(path.join(__dirname,file),'utf8'));
const first = read('1227-O2-keep.json'), next = read('1227-O2-next.json');
assert.equal(next.sha,first.sha);
assert.deepEqual(next.docs,first.docs);
assert.equal(next.waitFrames,2);
const units = {
  short:['今日渡口','江水平静'],
  marks:['江**水**月',1400], plain:['春',49999],
  trad:['與此同時，江邊舊有的渡口仍在使用。',2777],
  mix:['文章中的一段文字，古书与译本，来源可查。Aussage 1978 年。',1420],
  latin:['The reader at the ferry, late in the winter, passed through the door. ',715],
  anchor:['读[水尺](./舟.md)与[原稿](./河.md)，',220]
};
const rank = (a,p) => a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
for (const data of [first,next]) {
  console.log('intervening animation frames',data.waitFrames||0);
  assert.deepEqual(data.order,[0,1,0]);
  assert.equal(data.pairs,36);
  assert.equal(data.rounds.length,3);
  assert.deepEqual(Object.keys(data.docs),Object.keys(units));
  let n=0;
  for(const [name,[unit,times]] of Object.entries(units)){
    const raw = name==='short' ? unit+'甲乙'+times : [unit.repeat(times),unit.repeat(times)].join('甲乙');
    const meta = data.docs[name];
    if(name==='anchor')assert.equal(raw.split('](').length-1,880);
    assert.equal(raw.length,meta.length);
    assert.equal(digest(raw),meta.hash);
    console.log(name,meta.length,meta.count);
    const records = [0,1].map(j=>data.rounds.flatMap((r,round)=>{
      assert.equal(r[name][j].length,36);
      return r[name][j].map((row,i)=>{
        const [write,sync,seen,,,total,retained,gap]=row;
        assert.equal(row.length,8);
        assert.ok(row.every(t=>Number.isFinite(t)&&t>=0));
        assert.ok(seen>=sync&&total>=seen&&Math.abs(write+gap+seen-total)<.03);
        assert.equal(retained,name==='anchor'?0:j);
        if(data.waitFrames)assert.ok(gap>0);
        n++;
        return {row,round:round+1,pair:i+1,first:(data.order[round]+i)%2===j};
      });
    }));
    for(let col=0;col<6;col++){
      const samples = records.map(a=>a.map(v=>v.row[col]));
      const line = samples.map(a=>[.5,.95,.99,1].map(p=>rank(a,p)).join('/'));
      console.log(' ',data.columns[col],...line);
      if(process.argv.includes('--slow')) for(const run of records){
        const desc = run.slice().sort((a,b)=>b.row[col]-a.row[col]);
        console.log('    ',desc.slice(0,5).map(x=>[x.round,x.pair,x.first?'first':'second',x.row[col]].join('/')).join(' '));
      }
    }
  }
  console.log('PASS',n,'paragraph writes with next input and history replay');
}


const links = read('1227-O2-links.json');
assert.equal(links.sha,first.sha);
assert.deepEqual(links.order,[0,1,0]);
assert.deepEqual(Object.keys(links.docs),['neither','compare','both']);
for(const [name,meta] of Object.entries(links.docs)){
  assert.deepEqual(meta,first.docs.anchor);
  assert.equal(links.rounds.length,3);
  for(const [i,r] of links.rounds.entries()){
    const p95=r[name].map(group=>{
      assert.equal(group.length,36);
      for(const row of group){
        assert.equal(row[6],0);
        assert.ok(row.every(t=>Number.isFinite(t)&&t>=0));
        assert.ok(row[2]>=row[1]&&Math.abs(row[0]+row[2]+row[7]-row[5])<.03);
      }
      return rank(group.map(row=>row[5]),.95);
    });
    console.log('links',name,i+1,...p95);
  }
}
