'use strict';
// Run from the application directory. --slow prints the five longest writing sequences per cell.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const file=path.join(__dirname,'1228-O2-write.json');
const base=read(path.join(__dirname,'1228-O2-layout.json'));
const names=['short','paper','marks','mix','anchor'];
const lab='release/plan-1228/clean/';
const out=lab+'release/plan-1228/';
const hash=p=>require('node:crypto').createHash('sha256').update(fs.readFileSync(p,'utf8').replaceAll('\r\n','\n')).digest('hex');
const rec=process.argv.includes('--record');
const data=rec?{
  unit:'ms',base:base.base,layout:base.files,columns:base.columns,order:base.order,
  files:[hash(lab+'js/serializer.js'),hash(out+'serializer-final.js')],
  mixControl:[1,2,3].map(i=>read(out+'serial-mix-'+i+'/results.json')[0]),
  checks:read(out+'serial-proof/checked.json'),
  sameMarkup:[1,2,3].map(i=>read(out+'ms-serial-'+i+'/results.json')),
  sequences:[1,2,3].map(i=>read(out+'serial-ab-'+i+'/results.json'))
}:read(file);
assert.equal(data.unit,'ms');
assert.equal(data.base,base.base);
assert.deepEqual(data.layout,base.files);
assert.deepEqual(data.columns,base.columns);
assert.deepEqual(data.order,[0,1,0]);
assert.equal(data.sequences.length,3);
assert.equal(data.sameMarkup.length,3);
assert.equal(data.mixControl.length,3);
assert.equal(data.checks.n,42240);
assert.deepEqual(data.checks.diff,[0,0]);
assert.deepEqual(data.checks.errors,[]);
const rank=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
const show=a=>[.5,.95,...(a.length<100?[]:[.99]),1].map(p=>rank(a,p)).join('/');
for(const round of data.sameMarkup) {
  assert.deepEqual(round.map(r=>r.kind),['short','paper','marks','mix','italic','anchor','nested','code']);
  for(const r of round){
    assert.ok(r.same);
    assert.equal(r.rounds.length,2);
    assert.ok(r.rounds.every(g=>g.length===108&&g.every(x=>x>=0&&Number.isFinite(x))));
    console.log('conversion',r.kind,r.bytes,...r.rounds.map(show));
  }
}
for(const row of data.mixControl){
  const {steps,modes,length,count,hash,samples}=row;
  assert.equal(steps,111);
  assert.deepEqual(modes,['before','same','after']);
  assert.deepEqual({length,count,hash},base.docs.mix);
  assert.equal(samples.length,3);
  for (const side of samples){
    assert.equal(side.length,36);
    assert.ok(side.every(v=>v.length===10 && v[0]<=v[1] && v[4]===3 && v.every(x=>x>=0&&Number.isFinite(x))));
  }
  console.log('Mixed rotating, undo to frame 2',...samples.map(g=>show(g.map(v=>v[1]))));
}
let checked=0;
for(const [i,kind] of names.entries()){
  const cells=data.sequences.map(round=>{
    assert.deepEqual(round.map(r=>r.kind),names);
    const {steps,modes,length,count,hash,samples}=round[i];
    assert.equal(steps,74);
    assert.deepEqual(modes,base.modes);
    assert.deepEqual({length,count,hash},base.docs[kind]);
    assert.equal(samples.length,2);
    for(const side of samples){
      assert.equal(side.length,36);
      for(const v of side){
        assert.equal(v.length,base.columns.length);
        assert.ok(v.every(x=>x>=0&&Number.isFinite(x)));
        assert.ok(v[0]<=v[1]&&v[2]<=v[3]&&v[6]<=v[7]&&v[8]<=v[9]);
        assert.equal(v[4],kind==='anchor'?0:3);
        checked++;
      }
    }
    return samples;
  });
  for (const col of [0,1,2,3,5,6,7,8,9]){
    const slow=cells.every(pair=>rank(pair[1].map(s=>s[col]),.95)>1.1*rank(pair[0].map(s=>s[col]),.95));
    const groups=base.modes.map((m,j)=>cells.flatMap((r,n)=>r[j].map((s,i)=>({round:n+1,pair:i+1,first:(data.order[n]+i)%2===j,s}))));
    console.log(kind,base.columns[col],...groups.map(g=>show(g.map(x=>x.s[col]))),slow?'REVIEW':'');
    if(process.argv.includes('--slow'))for(const g of groups)for(const x of g.sort((a,b)=>b.s[col]-a.s[col]).slice(0,5)){
      console.log('   ',x.round,x.pair,x.first?'first':'second',x.s.join('/'));
    }
  }
}
console.log('PASS',checked,'sequences and',data.checks.n,'same-source checks');
if(rec)fs.writeFileSync(process.argv.includes('--lab')?out+'serial-all.json':file,JSON.stringify(data).replaceAll(',"samples":[','\n,"samples":[')+'\n',{flag:'wx'});
