// node 规划/99分/验收/1227-O2.cjs [--raw]
// By default this reads only the checked, synthetic results next to it.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(path.join(__dirname,file),'utf8'));
const rounded=x=>Math.round(x*10)/10;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const dist=times=>{
  const a=times.slice().sort((a,b)=>a-b),n=a.length;
  const q=p=>rounded(a[Math.ceil(p*n)-1]);
  return {n,p50:q(.5),p95:q(.95),p99:n>=100?q(.99):null,max:q(1),over50:a.filter(x=>x>50).length};
};
const samples=(type,position=1)=>{
 const tex=' $\\frac{a_i+b_i}{\\sqrt{x^2+y^2}}$ ';
 if(type==='short')return ['甲乙今日渡口江水平静','今日渡口甲乙江水平静','今日渡口江水平静甲乙'][position];
 const units={plain:['春',99998],marks:['江**水**月',2800],formulas:['江'+tex+'舟',40],
     mixed:['夜间渡口，落笔记下 **潮声** 与 *潮位*，核对 [这是原稿](./渡口.md#桥) 再看 $n+1$。',35],
     html:['水<ruby>渡<rt>dù</rt></ruby>过桥',80],comments:['水<!-- 舟过桥洞，已近黄昏。 -->波',64],
     image:['水![点](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)上',80]};
 if(units[type]){const [unit,n]=units[type],a=n*position/2|0;return unit.repeat(a)+'甲乙'+unit.repeat(n-a);}
 if(['high','low','book'].includes(type)){
    const many=type!=='book',n=many?40960:2048;
    const index=[0,n>>1,n-1][position], lines=new Array(n);
    for(let i=0;i<n;i++){
       let s=type==='low'?('Passage '+i+' '+('River on a winter night: '+(i*1741%320971)+' '+(i*41413%598123)+' ').repeat(20)).slice(0,508)
          :'An evening at the ferry. '.repeat(22).slice(0,508);
       lines[i]=(i===index?s.slice(0,249)+'甲乙'+s.slice(255):s)+'\r\n\r\n';
    }
    return lines.join('');
 }
 throw Error('unknown corpus '+type);
};
// Reuse exactly the same synthetic books in subsequent offline checks.
module.exports={samples};
if(require.main!==module)return;
function raw(s){
  const dir=path.resolve(__dirname,'../../../Timaeus/release/plan-1227',
    s.revision.startsWith('5f22c37')?'base':'gate','release/plan-1227/two-hours');
  const get=file=>fs.readFileSync(path.join(dir,file));
  for(const file of ['events.jsonl','resources.jsonl','results.json'])assert.equal(sha(get(file)),s.fingerprints[file]);
  const r=JSON.parse(get('results.json'));
  assert.ok(r.complete&&!r.paused&&!r.failures.length);
  assert.equal(r.tests,s.checks);
  const events=get('events.jsonl').toString('utf8').trim().split(/\r?\n/).map(JSON.parse);
  const finished=events.filter(e=>e.name==='finished');
  const runs=events.filter(e=>e.name==='paragraph');
  const times=[];
  assert.equal(finished.length,24);
  assert.equal(runs.length,s.paragraphs);
  assert.ok(!events.some(e=>e.name==='failure'));
  const words=['昨晚有人把水尺上的粉笔字擦了，今早只剩淡淡的横痕。','过桥以后，船工抬起手，朝芦苇那头指了指。',
    '我走到岸边才看清，灰蒙蒙的一片其实是雨。','南面那只船回来了。木桨在船舷上轻轻碰了两下。'];
  for(const [n,row] of s.records.entries()){
    const part=runs.filter(e=>e.n===n);
    assert.equal(part.length,row.paragraphs);
    const f=finished[n];
    assert.equal(f.hash,row.expected);
    assert.ok(f.actual.before&&f.actual.committed&&f.actual.valid);
    const latencies=[],typed=[];
    for(const [i,p] of part.entries()){
      assert.ok(p.got&&p.active&&p.visible&&p.redone&&p.restored&&p.steps>0);
      assert.equal(p.i,i);
      assert.equal(p.keys.map(k=>k.key).join(''),words[(n+i)%4]);
      for(const k of p.keys){latencies.push(k.two-k.trigger);typed.push(k.key);}
    }
    const original=samples(row.kind,n%3), at=original.indexOf('甲乙')+1;
    assert.ok(at>0);
    const text=original.slice(0,at)+typed.join('')+original.slice(at);
    assert.equal(sha(text),row.expected);
    assert.equal(Buffer.byteLength(text),row.bytes);
    assert.equal(f.actual.length,text.length);
    assert.deepEqual(dist(latencies),row.input);
    times.push(...latencies);
  }
  assert.deepEqual(dist(times),s.timing);
}
const files=fs.readdirSync(__dirname).filter(f=>/^1227-O2-[a-f0-9]{7,40}\.json$/.test(f));
assert.ok(files.length);
for(const file of files){
  const s=read(file);
  assert.ok(s.revision.startsWith(file.split('-').at(-1).split('.')[0]));
  assert.ok(s.pass&&s.measuredMs>=7201000&&s.wallMs>=7200000);
  assert.equal(s.records.length,24);
  assert.equal(s.bursts.length,52);
  assert.equal(s.momentsLog.length,9);
  assert.equal(s.keys,s.characters+s.bursts.length*2);
  assert.equal(s.characters,sum(s.records.map(r=>r.input.n)));
  assert.equal(s.characters,s.timing.n);
  assert.equal(s.paragraphs,sum(s.records.map(r=>r.paragraphs)));
  assert.equal(s.timing.over50,sum(s.records.map(r=>r.input.over50)));
  assert.equal(s.slow.length,s.timing.over50);
  assert.equal(s.slow[0].two,s.timing.max);
  const kinds='plain marks formulas mixed book comments html image plain marks low high'.split(' ');
  for(const [n,r] of s.records.entries()){
    assert.equal(r.n,n);
    assert.equal(r.kind,kinds[n%12]);
    assert.ok(r.resources.images>=10&&r.resources.charts>=2&&r.resources.formulas>0);
    assert.match(r.expected,/^[a-f0-9]{64}$/);
    assert.equal(r.afterSource.map(k=>k[0]).join(''),n%2?'zhong中文':'中文');
  }
  for(const b of s.bursts)assert.equal(b.keys.map(k=>k[0]).join(''),'中文');
  for(const m of [0,60,120]){
    const log=s.momentsLog.filter(e=>e.name.startsWith('session-'+m+'-'));
    assert.equal(log.length,3);
    assert.ok(log.every(x=>x.at>=m*60000));
    const [move,confirm,cancel]=log;
    assert.equal(move.keys.map(k=>k[0]).join(''),'中文');
    assert.ok(confirm.valid&&!confirm.cancel&&cancel.valid&&cancel.cancel);
    assert.equal(cancel.steps,0);
    assert.ok(confirm.steps>0);
  }
  const i=k=>s.resourceKeys.indexOf(k);
  assert.equal(s.resources.filter(r=>r[1].startsWith('short-')).length,24);
  assert.ok(s.resources.every(r=>r[i('windows')]===1&&r[i('forced')]===false));
  assert.equal(s.resources.at(-1)[1],'final');
  if(process.argv.includes('--raw'))raw(s);
  const marks=s.records.filter(r=>r.kind==='marks');
  console.log(file,s.checks,s.paragraphs,s.timing,'marks',sum(marks.map(x=>x.input.over50)),'/',sum(marks.map(x=>x.input.n)));
}
