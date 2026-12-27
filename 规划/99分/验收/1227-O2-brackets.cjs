'use strict';
// 执行 node ../规划/99分/验收/1227-O2-brackets.cjs . [3b60ac0 的 Timaeus 归档目录]。
// 固定样本只含人工生成的标点和短词。计时另在桌面逐笔核对。
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(process.argv[2] || '.');
function load(dir) {
  globalThis.MF = {};
  for (const m of ['lexer','inline','serializer']) require(path.join(dir,'js',m+'.js'));
  return globalThis.MF;
}
const before = process.argv[3] && load(path.resolve(process.argv[3]));
const now = load(root);
function independent(text,opts,refs) {
  const found = new Set();
  function add(rule) { for(const m of text.matchAll(rule)) found.add(m.index); }
  add(/\[(?=[^\]]*\]\()/g);
  add(/\[(?=[^\]]*\]\[)/g);
  if (opts.footnotes !== false) add(/\[(?=\^[^\]\s]+\](?!:))/g);
  if (refs) for (const m of text.matchAll(/\[([^\[\]\n]+)\]/g)) {
    const key = m[1].trim().replace(/\s+/g,' ').toLowerCase();
    if (Object.hasOwn(refs,key)) found.add(m.index);
  }
  return [...found].sort((a,b)=>b-a);
}
const defs=Object.assign(Object.create(null),{'a':1,'b':1,'a b':1,'水':1,'':1,'^舟':1,'^':false,'　':false,'constructor':1});
let samples=0, comparisons=0, output=0,selected=0;
function check(s,full=true) {
  samples++;
  const opts={};
  for(const f of [true,false]) for(const refs of [undefined,defs]) {
    opts.footnotes=f;
    const actual=now.inline.literalBrackets(s,opts,refs);
    const expected=independent(s,opts,refs);
    assert.deepEqual(actual,expected,s);
    comparisons++;
    if(before && full) {
      const settings={...opts,refs,table:!!(samples%2),notLineStart:samples%3!==0,referenceText:samples%17===0};
      assert.equal(now.escapeMarkdownText(s,settings),before.escapeMarkdownText(s,settings),s);
      output++;
    }
  }
  const label=s.replace(/\\./g,'');
  assert.equal(/\[[^\]]*\]/.test(label),/\[[^\[\]]*\]/.test(label),s);
  selected++;
}
const chars='[]^(a :\n';
function grow(prefix,n) {
  if(!n) return check(prefix,false);
  for(const c of chars) grow(prefix+c,n-1);
}
for(let len=0;len<=5;len++) grow('',len);
let seed=0x12272026;
function pick(v) {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return v[(seed>>>8)%v.length];}
const alphabet=['[','[',']',']','](','][','/','(',')','^',':','^','A','a','b','甲','水','舟','🌊','**','\\','\n','\r','|',' ','\u00a0','\u200b','\t','　','{','}','$','^舟','constructor','e\u0301'];
for(let i=0;i<12000;i++) {
  const size=1+(i*113%97);
  let s='';
  for(let k=0;k<size;k++) s+=pick(alphabet);
  check(s);
}
for(const s of ['[x[甲](', '[^a[^b]', '[^b[^a ](', '[^a \n[^舟]', '[^舟]:', '[[ [[', '^[A][^]', '[A\rB]', '[constructor]','[ ]','複[舟'.repeat(800)+'[水]']) check(s);
for(const n of [4096,1048576]) {
  const head='首'+'[舟'.repeat(n/2);
  for(const tail of ['字','末]字','[^舟]','[^a [A]','[a b]']) {
    const v=head+tail;
    assert.deepEqual(now.inline.literalBrackets(v,{footnotes:true},defs),independent(tail,{},defs).map(i=>i+head.length));
    assert.ok(now.escapeMarkdownText(v,{refs:defs}).startsWith(head));
  }
}
console.log({samples,comparisons,output,selected,large:10});
