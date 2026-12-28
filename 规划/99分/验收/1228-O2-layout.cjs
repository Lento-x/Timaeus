'use strict';
// Run in Timaeus. Pass --slow for the five slowest operations in each cell.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const source=path.join(__dirname,'1228-O2-layout.json');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const ref=read(path.join(__dirname,'1227-O2-undo-committed.json')).docs;
const names=['short','paper','marks','plain','mix','anchor','trad','latin'];
const headings=['undo','undoToFrame2','redo','redoToFrame2','viewsKept','priorWrite','priorInput','priorInputToFrame2','back','backToFrame2'];
function verify(data) {
  assert.deepEqual(data.order,[0,1,0]);
  assert.deepEqual(data.columns,headings);
  assert.deepEqual(data.modes,['before','after']);
  assert.deepEqual(Object.keys(data.docs),names);
  assert.equal(data.rounds.length,3);
  const rank=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
  let count=0;
  for(const kind of names) {
    assert.deepEqual(data.docs[kind],ref[kind]);
    const rows=data.modes.map((m,j)=>data.rounds.flatMap((r,round)=>{
      assert.equal(r[kind].length,2);
      assert.equal(r[kind][j].length,36);
      return r[kind][j].map((sample,i)=>{
        assert.equal(sample.length,10);
        assert.ok(sample.every(n=>Number.isFinite(n)&&n>=0));
        assert.ok(sample[0]<=sample[1] && sample[2]<=sample[3] && sample[6]<=sample[7] && sample[8]<=sample[9]);
        assert.equal(sample[4],['anchor','latin'].includes(kind)?0:3);
        count++;
        return {sample,round:round+1,pair:i+1,first:(data.order[round]+i)%2===j};
      });
    }));
    console.log(kind,data.docs[kind].length);
    for(const col of [0,1,2,3,5,6,7,8,9]){
      const values=rows.map(group=>group.map(t=>t.sample[col]));
      const summary=a=>[.5,.95,.99,1].map(p=>rank(a,p)).join('/')+' ('+a.filter(x=>x>100).length+')';
      console.log(' ',headings[col],...values.map(summary));
      if(!process.argv.includes('--slow'))continue;
      for(const group of rows){
        const order=group.slice().sort((a,b)=>b.sample[col]-a.sample[col]);
        for(const item of order.slice(0,5)){
          console.log('   ',item.round,item.pair,item.first?'first':'second',item.sample.join('/'));
        }
      }
    }
  }
  console.log('PASS',count,'writing and replay sequences');
  assert.equal(data.sameCode.length,3);
  assert.equal(data.together.length,3);
  assert.deepEqual(data.combinedModes,['before','same','after']);
  assert.deepEqual(data.rotation,[0,1,2]);
  for (const kind of ['short','paper','marks']) {
    const pairs=data.sameCode.map(r=>r[kind]);
    const median=table=>[0,8].map(col=>rank(table.map(row=>row[col]),.5));
    for (const r of pairs) {
      assert.equal(r.length,2);
      for (const side of r) {
        assert.equal(side.length,12);
        assert.ok(side.every(row=>row.length===10 && row.every(n=>Number.isFinite(n)&&n>=0) && row[4]===3));
      }
    }
    console.log('Same code on both sides, median undo/back',kind,pairs.map(p=>p.map(median)));
    for (const r of data.together) {
      const p=r[kind];
      assert.equal(p.length,3);
      for (const side of p) {
        assert.equal(side.length,36);
        assert.ok(side.every(row=>row.length===10 && row.every(n=>Number.isFinite(n)&&n>=0) && row[4]===3 &&
          row[0]<=row[1] && row[2]<=row[3] && row[6]<=row[7] && row[8]<=row[9]));
      }
      const ratio=(a,b)=>Math.round(1000*rank(a.map((row,i)=>1-b[i][0]/row[0]),.5))/10;
      console.log('Rotating three ways, median undo/back and paired change (%)',kind,p.map(median),
        [ratio(p[0],p[1]),ratio(p[0],p[2]),ratio(p[1],p[2])]);
    }
  }
}
if(process.argv.includes('--record')){
  const trials=[1,2,3].map(n=>read('release/plan-1228/clean/release/plan-1228/layout3-'+n+'/results.json'));
  const data={unit:'ms',order:[0,1,0],modes:['before','after'],columns:headings,docs:{},rounds:[],files:{}};
  const dir='release/plan-1228/clean/';
  for(const file of ['editor-markers','editor-history']){
    const sig=p=>hash(fs.readFileSync(dir+p+'.js','utf8').replaceAll('\r\n','\n'));
    data.files['js/'+file+'.js']=[sig('js/'+file),sig('release/plan-1228/'+file+'-new')];
  }
  data.base='99d1c81';
  data.probe=hash(fs.readFileSync(dir+'release/plan-1228/probe-pair3.cjs','utf8').replaceAll('\r\n','\n'));
  for(const trial of trials){
    const r={};
    assert.deepEqual(trial.map(x=>x.kind),names);
    for(const row of trial){
      const {kind,modes,steps,length,count,hash,samples}=row;
      assert.equal(steps,74);
      assert.deepEqual(modes,data.modes);
      const d=data.docs[kind]??={length,count,hash};
      assert.deepEqual(d,{length,count,hash});
      r[kind]=samples;
    }
    data.rounds.push(r);
  }
  data.sameCode=[1,2,3].map(n=>{
    const rows=read(dir+'release/plan-1228/layout-aa-'+n+'/results.json');
    assert.deepEqual(rows.map(r=>r.kind),['short','paper','marks']);
    return Object.fromEntries(rows.map(r=>{
      const {kind,length,count,hash}=r;
      assert.equal(r.steps,26);
      assert.deepEqual(r.modes,data.modes);
      assert.deepEqual({length,count,hash},data.docs[kind]);
      return [kind,r.samples];
    }));
  });
  data.rotation=[0,1,2];
  data.combinedModes=['before','same','after'];
  data.together=[1,2,3].map(n=>{
    const rows=read(dir+'release/plan-1228/layout-same-'+n+'/results.json');
    assert.deepEqual(rows.map(r=>r.kind),['short','paper','marks']);
    return Object.fromEntries(rows.map(r=>{
      const {kind,length,count,hash}=r;
      assert.equal(r.steps,111);
      assert.deepEqual(r.modes,data.combinedModes);
      assert.deepEqual({length,count,hash},data.docs[kind]);
      return [kind,r.samples];
    }));
  });
  verify(data);
  fs.writeFileSync(process.argv.includes('--lab')?'release/plan-1228/layout-verified.json':source,JSON.stringify(data).replaceAll('":[[[','":\n[[[')+'\n',{flag:'wx'});
}else verify(read(source));
