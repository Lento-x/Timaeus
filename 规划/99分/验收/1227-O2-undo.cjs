'use strict';
// Run in Timaeus. Pass --slow for the five slowest operations in each cell.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const source=path.join(__dirname,'1227-O2-undo-committed.json');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const ref=read(path.join(__dirname,'1227-O2-keep.json')).docs;
const paper='文字 **校勘** 舟与 ~~渡船~~，记于 _桨_ 后。'.repeat(650);
const md=paper+'甲乙'+paper;
ref.paper={length:md.length,count:18202,hash:hash(md)};
const names=['short','marks','plain','trad','mix','latin','paper','anchor'];
const headings=['undo','undoToFrame2','redo','redoToFrame2','viewsKept','priorWrite','priorInput','priorInputToFrame2'];
function verify(data) {
  assert.deepEqual(data.order,[0,1,0]);
  assert.deepEqual(data.columns,headings);
  assert.deepEqual(data.modes,['normal','patch']);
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
        assert.equal(sample.length,8);
        assert.ok(sample.every(n=>Number.isFinite(n)&&n>=0));
        assert.ok(sample[0]<=sample[1] && sample[2]<=sample[3] && sample[6]<=sample[7]);
        assert.equal(sample[4],kind==='anchor'?0:j*3);
        count++;
        return {sample,round:round+1,pair:i+1,first:(data.order[round]+i)%2===j};
      });
    }));
    console.log(kind,data.docs[kind].length);
    for(const col of [0,1,2,3,5,6,7]){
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
}
if(process.argv.includes('--record')){
  const trials=[1,2,3].map(n=>read('release/plan-1227/undo-run-'+n+'/results.json'));
  const data={unit:'ms',order:[0,1,0],modes:['normal','patch'],columns:headings,docs:{},rounds:[],files:{}};
  for(const file of ['js/editor-transaction.js','js/app-document.js']){
    data.files[file]=hash(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'));
  }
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
  verify(data);
  fs.writeFileSync(source,JSON.stringify(data).replaceAll('":[[[','":\n[[[')+'\n',{flag:'wx'});
}else verify(read(source));
