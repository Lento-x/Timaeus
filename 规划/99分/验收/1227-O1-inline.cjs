'use strict';
// Run from Timaeus. Baseline is pinned. Only generated input, no app or personal manuscript.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const before = '3ee3a5dde1b67e56b2fd99976d2cfea5193dc208';
const target = path.resolve(process.argv.find(s => s.startsWith('--file='))?.slice(7) || 'js/inline.js');
const digest = data => crypto.createHash('sha256').update(data).digest('hex');
const original = execFileSync('git',['show',before+':Timaeus/js/inline.js'],{windowsHide:true});
const actual = fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n');
require(path.resolve('js/lexer.js'));
const grammar = globalThis.MF;
function load(file) {
  globalThis.MF = {...grammar};
  try { require(file); return globalThis.MF.inline; }
  finally { globalThis.MF = grammar; }
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'timaeus-check-'));
const file = path.join(temp,'before.cjs');
let a;
try {
  fs.writeFileSync(file,original,{flag:'wx'});
  a = load(file);
} finally {
  if (fs.existsSync(file)) fs.unlinkSync(file);
  fs.rmdirSync(temp);
}
const b = load(target);
const report = {before,original:digest(original),target:digest(actual),node:process.version};
const refs = {a:{url:'a.md',title:'A'},'舟':{url:'舟.md',title:'小舟'}};
const contexts = [{},{live:true,refs},{forClipboard:true,refs},{forExport:true,refs},
  {live:true,mark:false,math:false,footnotes:false},{live:true,inLink:true,refs},{forPlainText:true,refs}];
function tokens(r,raw,opts) {
  const result = [];
  const html = r.render(raw,opts,(name,i,j,code,m) => result.push([name,i,j,code,m?.slice(),m?.groups]));
  return JSON.stringify([result,html]);
}
function compare() {
  let n=0, seed=0x12271227;
  const pick = size => ((seed = (Math.imul(seed,1664525) + 1013904223)>>>0)>>>4)%size;
  const seen = crypto.createHash('sha256');
  function check(raw) {
    const opts = contexts[n%contexts.length];
    assert.equal(b.render(raw,{live:true,refs}), a.render(raw,{live:true,refs}), 'edit '+n+' '+raw);
    assert.equal(b.render(raw,opts),a.render(raw,opts),'render '+n+' '+raw);
    assert.equal(tokens(b,raw,opts),tokens(a,raw,opts),'tokens '+n+' '+raw);
    seen.update(JSON.stringify(raw)+'\n');
    n++;
  }
  function all(prefix,chars,remain) {
    check(prefix);
    if (remain) for (const ch of chars) all(prefix+ch,chars,remain-1);
  }
  for (const mark of ['*','_','=']) all('',['a',' ',mark,'\\'],8);
  const short=n;
  const items=['a','中','舟','笺','𠮷','🛶','\r','\n','\t',' ','  ','\u00a0','\u3000','\u200b','&nbsp;',
    '\\','\\_','\\*','\\\\','_','__','___','____','*','**','***','****','=','==','===','_x','a_x','a_b',
    ' _c','~','~~','[舟]','[a](a_1.md)','![x](x_1.png)','[***舟***][a]','[^a]','<i>','</i>','<a_b>','<!-- _ -->',
    '$a_i$','https://site.invalid/a_b','||','>','[',']',String.fromCharCode(96)];
  for(let i=0;i<30000;i++) {
    let raw='';
    for(let j=pick(28)+1;j>0;j--)raw+=items[pick(items.length)];
    check(raw);
  }
  for (const left of [' _a',' *a',' _a _b',' ___a',' ==b',' __c',' **d','_a\\_ ',' _\\_','_a_\\','___',' **','\\_*']) {
    for(const right of [' _x_y',' x_y_','_z','__x','x__y_','_a__ _b_','x__y__','x___y','\\_b_',' *x*',' ==y==',
                         '***','_','_x_! **z**','x _a_','中__b_','x_ _y_','_a_b _c_','[a]',' _d_ ','']) {
      for(const between of ['',' ','\\','\\\\','\n','a','中','_','__','\u00a0']) check(left.repeat(4)+between+right);
    }
  }
  report.check = {short,mixed:30000,edges:n-short-30000,total:n,seed:'12271227',digest:seen.digest('hex')};
}
function time() {
  const shapes = {
    orphanStar:' *a'.repeat(2400),orphanWord:' _a'.repeat(2400),orphanTriple:' ___a'.repeat(2400),
    orphanHighlight:' ==a'.repeat(2400),rejectedClose:' _a'.repeat(2400)+' _zZ_Z',
    escaped:'_a\\_ '.repeat(2400),mixed:' _a *b ==c _d \\_e'.repeat(620),
    bold:'江**水**月'.repeat(2800),identifier:' 甲 __a_b___x 尾'.repeat(1000),
    ordinary:'春天的字句，水边的船。'.repeat(6000),article:'夜里 **潮声** 和 *潮位* [小舟](舟.md#岸) $n+1$ a_b\n'.repeat(380)
  };
  const mode={live:true,refs};
  const row=(r,s,n)=>{
    let len=0, start=performance.now();
    for(let i=0;i<n;i++)len+=r.render(s,mode).length;
    return [+(performance.now()-start).toFixed(3),len];
  };
  report.time={};
  for(const [name,s] of Object.entries(shapes)){
    assert.equal(a.render(s,mode),b.render(s,mode));
    const heavy = /^(orphan|rejected|escaped|mixed)/.test(name);
    const n = heavy ? 1 : (name==='ordinary'?20:4);
    const raw=[],med=[];
    for(const flip of [false,true,false]){
      const one=[[],[]];
      for(let k=0;k<(heavy?5:9);k++){
        const pair=[];
        for(const i of flip ? [1,0] : [0,1])pair[i]=row(i?b:a,s,n);
        assert.equal(pair[0][1],pair[1][1]);
        for(const i of [0,1])one[i].push(pair[i][0]/n);
      }
      med.push(one.map(xs=>+xs.slice().sort((x,y)=>x-y)[xs.length>>1].toFixed(3)));
      raw.push(one);
    }
    report.time[name]={unit:s.length,repeat:n,med,raw};
  }
}
if(!process.argv.includes('--time-only'))compare();
if(process.argv.includes('--time')||process.argv.includes('--time-only'))time();
console.log(JSON.stringify(report));
