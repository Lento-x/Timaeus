'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
for(const js of ['document-model','lexer','height-map','outline'])require('../js/'+js+'.js');
const {MF}=globalThis;
const part=i=>'## 同名'+i%11+'\n\n### 附录\n\n第'+i+'回，1,23 / 12,3。\n\n';

function fixture(n,change=s=>s,section=part) {
  const d=new MF.DocumentModel();
  const order=Array.from({length:n},(_,i)=>i);
  const body=()=>order.map(section).join('');
  const original=body()+'# 终章\n';
  d.load(original);
  const heads=()=>MF.outline.headings(d);
  const from=heads(), end=from.at(-1).idx;
  order.unshift(order.pop());
  const raw=change(body());
  const receipt=d.mergeBlocks(0,end-1,raw);
  assert.equal(d.serialize(),raw+'# 终章\n');
  return {d,original,from,to:heads(),receipt,end};
}

test('a repeated lead does not require a second read of every exact source string',()=>{
  const {d,original,from,to,receipt,end}=fixture(160);
  const raw=MF.blockText;
  let reads=0;
  MF.blockText=(...args)=>{reads++;return raw(...args);};
  try {
    assert.equal(receipt.headingMoves(()=>false),undefined);
    assert.equal(reads,0);
    assert.deepEqual(receipt.headingMoves(id=>id===from[0].id),[[[from[0].id],[to[2].id]]]);
    // Each side once, plus the first candidate collision before switching paths.
    assert.ok(reads<=2*end+16,'unexpected blockText calls for '+end+' blocks per side: '+reads);
  } finally { MF.blockText=raw; }
  assert.deepEqual(d.undo().headingMoves(id=>id===to[2].id),[[[to[2].id],[from[0].id]]]);
  assert.equal(d.serialize(),original);
});

test('matching text still requires every structural property on the exact comparison path',()=>{
  for(const patch of [{empty:true},{ephemeral:true},{isComment:true},{hadNl:true},
    {type:'html'},{level:5},{end:999999}]) {
    const {receipt}=fixture(25);
    // An isolated malformed receipt simulates an equal source slice with
    // inconsistent parse metadata. Keep the raw string fixed in every case.
    const child=receipt.inserted[2];
    const key=Object.keys(patch)[0];
    if(typeof patch[key]==='boolean')patch[key]=!child[key];
    Object.assign(child,patch);
    assert.equal(receipt.headingMoves(()=>true),undefined,key);
  }
});

test('changed source can never pass by sharing a key or by sharing all block types',()=>{
  for(const change of [
    s=>s.replace('第24回','第23回'),
    s=>s.replace('第24回','第2４回'),
    s=>s.replace('1,23 / 12,3','12,3 / 1,23'),
    s=>s.replace('附录\n','附录\r\n')
  ]) {
    const {receipt}=fixture(25,change);
    assert.equal(receipt.headingMoves(()=>true),undefined);
  }
  const direct=i=>'## 重名\n\n第'+i+'章。\n\n### 附录\n\n共同结语。\n\n';
  const {receipt}=fixture(25,s=>s.replace('共同结语','不同结语'),direct);
  assert.equal(receipt.headingMoves(()=>true),undefined);
});
