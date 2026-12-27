'use strict';
// 在 Timaeus 目录执行 node ../规划/99分/验收/1227-O2-draft.cjs . <b6f6dc9 对应的 Timaeus 归档目录>
// 两个目录都用原样模块，不在产品代码里注入计时。不读取用户稿件。
const path = require('node:path');
const assert = require('node:assert/strict');
function load(dir) {
  globalThis.MF = {};
  require(path.resolve(dir,'js','serializer.js'));
  return globalThis.MF;
}
assert.ok(process.argv[3],'请提供对照版本的归档目录');
const a = load(process.argv[3]);
const b = load(process.argv[2]);
assert.notEqual(a.escapeMarkdownText,b.escapeMarkdownText);
let seed = 1227002;
const rand = n => (seed = (Math.imul(1664525,seed)+1013904223)>>>0)%n;
const pick = xs => xs[rand(xs.length)];
const alphabet = ['\u200b','\u00a0',' ','中','𠀀','é','🌧️','\r\n','\n','\t','。','*','_','**','__','\x60','[',']','|','\\','&','$','+','-','>','<','[江]','[^甲]','](','[甲]:','==','~~~','1. ',' # ','  12) ','---\n','\\@','a_b_c','\n---'];
const tags = ['STRONG','EM','B','I','DEL','MARK'];
const keys = ['mark','math','strike','table','referenceText','notLineStart','footnotes'];
const refs = Object.freeze({江:1,a:1,甲:1});
function el(tagName,kids,props={},cls=[]) {
  const node = {nodeType:1,tagName,dataset:{},childNodes:kids,
    getAttribute(attr){return props[attr] ?? null;},
    classList:{length:cls.length,contains:c=>cls.includes(c)},
    textContent:kids.map(k=>k.nodeType===3?k.nodeValue:k.textContent).join('')};
  for(const k of kids) k.parentElement=node;
  return node;
}
const t = nodeValue=>({nodeType:3,nodeValue});
let n=0;
function check(word) {
  const opts = {refs:rand(5)===0?undefined:refs,underscoreWidth:rand(4)};
  for(const k of keys) opts[k]=rand(997)<500;
  Object.freeze(opts);
  const special = rand(13)===1;
  const style = rand(5)===0 ? 'STRONG' : pick(tags);
  const attr = style==='STRONG' && rand(2) ? {'data-mf-open':'__','data-mf-close':'__'} : {};
  const mark = el(style,[t(word)],attr,special?['mf-escape']:[]);
  const view = el('P',[t(pick(alphabet)),mark,t(pick(alphabet)),t(word)]);
  if(rand(9)===1)view.dataset.mfIndent='   ';
  assert.equal(b.escapeMarkdownText(word,opts),a.escapeMarkdownText(word,opts));
  assert.equal(b.inlineMarkdown(view,opts),a.inlineMarkdown(view,opts));
  n++;
}
for(let i=0;i<=0xffff;i++) check(String.fromCharCode(i));
for(let i=0;i<128;i++) for(let j=0;j<128;j++) check(String.fromCharCode(i,j));
for(const pre of ['','\n','  ','\n   ','\n    ','前']) for(const start of ['#','+','-','>','1.','123456789)','===','~~~','***','[甲]:']) for(const end of ['',' ', '\t后', '\n1. ',' a','\n---\n']) check(pre+start+end);
for(let i=0;i<38000;i++) {
  const len=rand(31);
  let s='';
  for(let j=0;j<len;j++) s+=rand(3)===2?String.fromCharCode(rand(128)):pick(alphabet);
  check(s);
}
console.log('PASS',n,'paste and',n,'inline drafts');


// 每个输入项分别保留同步耗时与画面回调，按同一笔的开始和结束计算总时间。
const fs = require('node:fs');
const evidence = file => JSON.parse(fs.readFileSync(path.join(__dirname,file),'utf8'));
const individual = evidence('1227-O2-draft.json');
const paired = evidence('1227-O2-draft-paired.json');
for(const k of ['base','candidate','sample','inputs','unit']) assert.deepEqual(paired[k],individual[k]);
assert.deepEqual(paired.runs.map(r=>[r.nullPair,r.order]),[[true,0],[false,0],[false,1],[false,0]]);
assert.equal(individual.rounds.length,6);
const rank=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
function checkTimings(item,size=36) {
  assert.equal(item.length,size);
  for (const row of item) {
    assert.equal(row.length,6);
    assert.ok(row.every(x=>Number.isFinite(x)&&x>=0));
    assert.ok(row[3]>=row[2]&&row[2]>=row[1]);
    assert.ok(Math.abs(row[0]+row[3]-row[4])<.03);
  }
}
for(const {series} of individual.rounds){
  assert.equal(series.length,paired.inputs.length);
  for(const [i,r] of series.entries()){
    assert.equal(r.checked,paired.inputs[i][1]==='next'?42:2);
    checkTimings(r.samples);
  }
}
for(const {nullPair,series} of paired.runs){
  assert.equal(series.length,nullPair?10:18);
  for(const {input,checked,samples} of series){
    assert.equal(checked,paired.inputs[input][1]==='next'?87:3);
    assert.equal(samples.length,2);
    samples.forEach(s=>checkTimings(s));
  }
}
const stats = [0,0];
for(const [i,[kind,mode]] of paired.inputs.entries()){
  const parts = paired.runs.slice(1).map(r=>r.series.find(s=>s.input===i));
  const row = [kind,mode];
  for(const j of [0,1]){
    const v=parts.flatMap(r=>r.samples[j]);
    assert.equal(v.length,108);
    const all=v.map(s=>s[4]);
    stats[j]+=all.filter(x=>x>50).length;
    row.push([rank(v.map(s=>s[0]),.5),rank(all,.95),rank(all,.99),Math.max(...all)].join('/'));
  }
  console.log(row.join(' '));
}
console.log('read median, total p95/p99/max, total over 50ms',stats);
