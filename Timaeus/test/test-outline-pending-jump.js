'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
globalThis.PF={isElectron:false};
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/app.js');
const {MF}=globalThis;
globalThis.document={activeElement:null,createRange:()=>({setStart(){},collapse(){}})};
const chapter=i=>'## 同名\r\n\r\n序言。\n\n#### 附录\n\n第'+i+'回。\n\n';
const text=keys=>Array.from(keys,chapter).join('');
const last='# 尾声\n';
function jump(mode,keys,steps,index,sub=0) {
  const a=new MF.App(),d=a.doc;
  d.load(text(keys)+last);
  const out=a.outline=MF.outline.headings(d), end=out.at(-1).idx;
  const selected=out[index*2+sub];
  let visited=-1,remembered=0;
  a.mode=mode;
  a.beginNavigation=()=>({});a.resumeReading=()=>{};
  a.rememberOrigin=()=>remembered++;
  a.dom={outline:{contains:()=>false}};
  a.closeOverlaySidebar=()=>{};
  a.editor={enter(i){visited=i;}};
  a.virt={scrollToIndex(){return {querySelector:()=>({})};}};
  a.sourcePane={active:mode==='source',cm:{getLine:l=>d.serialize().split('\n')[l]},
    goto(line){visited=d.sourceLines.indexAt(line);}};
  for(const step of steps) {
    const receipt=step==='undo'?d.undo():d.mergeBlocks(0,end-1,text(step));
    a.scheduleOutline(receipt);
  }
  const pending=a._olT;
  let accepted;
  try { accepted=a.focusOutlineHeading(selected.id); }
  finally {clearTimeout(a._olT?.timer);}
  assert.equal(a._olT,pending);
  assert.equal(a.outline,out);
  assert.equal(remembered,Number(accepted));
  if(!accepted)return null;
  return MF.blockText(d.li,d.getBlock(visited+(sub?2:6))).trim();
}

for(const mode of ['source','live']) {
  test('activation before the outline refresh follows old rows and nested results in '+mode,()=>{
    for(const i of [0,1,2])for(const sub of [0,1]){
      assert.equal(jump(mode,'甲乙丙',['丙甲乙'],i,sub),'第'+'甲乙丙'[i]+'回。');
    }
  });
  test('two immediate moves and an undo all resolve the requested row in '+mode,()=>{
    assert.equal(jump(mode,'甲乙丙',['丙甲乙','乙丙甲'],2),'第丙回。');
    assert.equal(jump(mode,'甲乙丙',['丙甲乙','乙丙甲','undo'],0),'第甲回。');
    assert.equal(jump(mode,'甲乙丙',['丙甲乙','undo'],1),'第乙回。');
  });
  test('an identical pair never activates the new owner of a reused row in '+mode,()=>{
    assert.equal(jump(mode,'甲甲乙',['乙甲甲'],0),null);
    assert.equal(jump(mode,'甲甲乙',['乙甲甲'],2),'第乙回。');
  });
}
