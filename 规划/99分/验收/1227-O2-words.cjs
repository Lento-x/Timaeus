'use strict';
// 从 Timaeus 运行 node ../规划/99分/验收/1227-O2-words.cjs [8ec7cb7 的 Timaeus 归档目录]
// 无参只核对试验读数。有对照目录时还逐个检查字符、混排句和长段。
const assert=require('node:assert/strict'),path=require('node:path');
function take(root){
  globalThis.MF={};
  require(path.resolve(root,'js/lexer.js'));
  return MF.countWords;
}
if(process.argv[2]){
  const old=take(process.argv[2]),next=take('.');
  assert.notEqual(old,next);
  let n=0,seed=12270827;
  const rand=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)%n);
  const words=['汉','繁','漢字','가', '가나', '◆','假名','\ud800','🌧‍☃️','\u0000','_','a_b','\t', '\r\n','$$', '1', 'é','Süd','Æschylus','--','𠀀','かな','𠮷'];
  const check=s=>{assert.equal(next(s),old(s));n++;};
  for(let i=0;i<=65535;i++)check('A'+String.fromCharCode(i)+'b');
  for(let i=0;i<50000;i++){
   let s='';
   for(let j=rand(121);j;j--)s+=rand(4)>1?words[rand(words.length)]:String.fromCharCode(rand(65536));
   check(s);
  }
  for(const s of ['甲乙','word 1.00','A甲乙b','[河](./舟.md)','a', '；'])check(s.repeat(25000));
  console.log('PASS',n);
}

const {readFileSync}=require('node:fs');
const data=JSON.parse(readFileSync(path.join(__dirname,'1227-O2-words.json'),'utf8'));
assert.deepEqual(data.order,[0,1,0]);
assert.equal(data.pairs,36);
let checks=0;
for(const [doc,meta] of Object.entries(data.docs)){
  const records=[0,1].map(j=>data.rounds.flatMap(r=>r[doc][j]));
  const rank=(x,p)=>x.slice().sort((a,b)=>a-b)[Math.ceil(p*x.length)-1];
  const dist=a=>[.5,.95,.99,1].map(p=>rank(a,p));
  for(const group of records){
    assert.equal(group.length,108);
    for(const [apply,input,twoFrames,undo,redo,total] of group){
      assert.ok([apply,input,twoFrames,undo,redo,total].every(t=>Number.isFinite(t)&&t>=0));
      // The clock is read twice between committing and sending the next key.
      const gap=total-apply-twoFrames;
      assert.ok(twoFrames>=input&&gap>=-.015&&gap<=.115);
      checks++;
    }
  }
  console.log(doc,meta.length,meta.count);
  for(const [index,label] of data.columns.entries()){
    console.log(' ',label,...records.map(a=>dist(a.map(r=>r[index])).join('/')));
  }
}
console.log('PASS',checks,'commits with next input, undo and redo');

// Retain the diagnostic rerun separately. A timer inside countWords changes
// the measurement itself. Standalone clocks are never added to other tails.
const repeat = data.diagnostic;
assert.deepEqual(repeat.order,[1,0,1]);
const stress=repeat.rounds;
for(const row of stress){
  assert.equal(row.hash,data.docs.marks.hash);
  for(const sample of row.samples){
    assert.equal(sample.length,36);
    for(const [apply,,seen,undo,redo,count,undoCount,redoCount,calls,total] of sample){
      assert.ok(count<=apply+.11&&undoCount<=undo+.11&&redoCount<=redo+.11);
      assert.ok(total>=apply&&total>=seen&&calls>0);
    }
  }
}
console.log('PASS',stress.length,'extra rounds on the same bold paragraph');
