// Windows. node 规划/99分/验收/1228-note-volumes.cjs [application directory]
// Requires the checkout and OS temp directory to have distinct drive letters.
// Generates private test folders only. No existing library or profile is read.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL,fileURLToPath} = require('node:url');
const {setTimeout: wait} = require('node:timers/promises');
const app = path.resolve(process.argv[2]||path.join(__dirname,'../../../Timaeus'));
const {Library} = require(path.join(app,'electron/note-library'));
const links = require(path.join(app,'js/note-links'));
const N=512, ix=n=>(n+N)%N;
const ext=['.md','.markdown','.MD','.mkd'];
const rootOf=file=>path.parse(file).root.toLowerCase();
const rel=i=>path.join('第 '+Math.floor(i/16)+' 辑','校记 #1','赠予 '+(i%16)+' ('+
  ['附录','K','e\u0301','100%'][i%4]+')'+ext[i%4]);
const file=(root,i)=>path.join(root,rel(ix(i)));
const read=p=>fs.readFile(p);
const url=p=>pathToFileURL(p).href;
const target=(source,href)=>fileURLToPath(new URL(href,url(source)));
const fmt=(i,s)=>i%4===0?Buffer.from(s):i%4===1?Buffer.from('\uFEFF'+s):
  i%4===2?Buffer.from('\uFEFF'+s,'utf16le'):Buffer.from('\uFEFF'+s,'utf16le').swap16();
const key=t=>[t.path,t.label];
const order=(a,b)=>a[1].localeCompare(b[1]);
// Handwritten reference definitions never pass through the code under test.
function authored(from,to){
  const p=path.relative(path.dirname(from),to);
  const parts=p.split(path.sep).map(encodeURIComponent);
  return (parts[0]==='..'?'':'./')+parts.join('/')+'#小节';
}
function generate(root,outside,i){
  const source=file(root,i),other=outside[i%2];
  const next=file(root,i+1),previous=file(root,i-37);
  const href=links.address(source,next,'小节-1',root);
  assert.ok(href.startsWith(i%16===15?'../':'./'));
  assert.equal(target(source,href),next);
  const fixed=links.promptAddress(source,'"'+other+'"',root);
  assert.match(fixed,/^file:\/\/\//);
  assert.equal(target(source,fixed),other);
  const prose=['# 第'+i+'稿','## 小节','第一处。','## 小节','第二处，校本'+i+'。',
    '读[后篇]('+href+')和[前篇][节]，另见[外篇]('+fixed+')。',
    '仅仅写下赠予。 '+String.fromCharCode(96)+'[例](./误收.md)'+String.fromCharCode(96),
    '<!-- [旧校](./误收.md) -->',
    '[节]: <'+authored(source,previous)+'>  "原来就有的说明"'];
  if(!i)prose.push('[原址]('+url(file(root,2))+')');
  return prose.join(i%8<4?'\r\n\r\n':'\n\n')+'\n';
}
async function put(p,body){
  await fs.mkdir(path.dirname(p),{recursive:true});
  await fs.writeFile(p,body,{flag:'wx'});
}
async function signature(p){
  const st=await fs.stat(p,{bigint:true});
  return [st.size,st.mtimeNs,st.ino];
}
const nums=Array.from({length:N},(_,i)=>i);
async function stamps(dir,documents,baseline){
  const result=[];
  for(const i of nums){
    const p=file(dir,i);
    assert.deepEqual(await read(p),fmt(i,documents[i]));
    const s=await signature(p);
    if(baseline)assert.deepEqual(s,baseline[i]);
    result.push(s);
  }
  return result;
}
async function eventually(condition){
  const start=Date.now();
  while(!condition()){
    assert.ok(Date.now()-start<12000,'change was not reflected');
    await wait(35);
  }
  return Date.now()-start;
}
async function check(lib,old,outside,documents){
  const root=lib.root,moved=root!==old;
  const clock=Date.now();
  await lib.start();
  const indexMs=Date.now()-clock;
  const {phase,total,failed,watching}=lib.status();
  assert.deepEqual({phase,total,failed,watching},{phase:'ready',total:N,failed:0,watching:true});
  let inward=0,previews=0,outer=0;
  for(const i of nums){
    const source=file(root,i),hits=lib.relations(source);
    const expected=[[file(root,i-1),'后篇'],[file(root,i+37),'前篇']];
    if(!moved&&i===2)expected.push([file(root,0),'原址']);
    assert.deepEqual(hits.incoming.map(key).sort(order),expected.sort(order));
    inward+=hits.incoming.length;
    assert.equal(hits.sections.length,2);
    assert.deepEqual(hits.sections.map(s=>s[0]),['小节','小节-1']);
    assert.deepEqual(lib.relations(source,undefined,{section:'小节-1'}).incoming.map(key),
      [[file(root,i-1),'后篇']]);
    assert.equal(hits.outgoing.length,2+Number(i===0&&!moved));
    assert.equal(hits.issues.length,1+Number(i===0&&moved));
    for(const use of hits.issues){
      const dest=use.label==='原址'?file(old,2):outside[i%2];
      assert.equal(use.target.problem,'outside');
      assert.equal(use.target.path,dest);
      assert.equal(target(source,use.url),dest);
      assert.equal(lib.caption(source,use),null);
      assert.ok(lib.relations(dest).outside);
      outer++;
    }
    for(const use of hits.outgoing){
      if(use.label==='原址'){
        assert.ok(!i&&!moved);
        assert.equal(use.target.path,file(old,2));
        continue;
      }
      const ahead=use.label==='后篇',j=ix(ahead?i+1:i-37),where=file(root,j);
      assert.equal(use.label,ahead?'后篇':'前篇');
      assert.equal(use.kind,ahead?'inline':'reference');
      assert.equal(use.target.path,where);
      assert.equal(target(source,use.url),where);
      assert.equal(use.target.slug,ahead?'小节-1':'小节');
      const cap=lib.caption(source,use);
      assert.equal(cap.path,where);
      assert.equal(cap.chapter.line,ahead?6:2);
      const answer=await lib.readNote(source,use,cap);
      assert.equal(answer.text,documents[j]);
      assert.equal(answer.target.path,where);
      previews++;
    }
  }
  assert.equal(inward,N*2+Number(!moved));
  assert.equal(previews,N*2);
  assert.equal(outer,N+Number(moved));
  const issues=lib.report();
  assert.equal(issues.length,outer);
  assert.ok(issues.every(r=>r.target.problem==='outside'));
  return {moved,indexMs,total,inward,previews,outer};
}
async function refresh(a,b,documents){
  const i=32,j=i+1,third=82;
  const src=file(b.root,i),dst=file(b.root,j),elsewhere=file(b.root,third);
  const use=b.relations(src).outgoing.find(t=>t.label==='后篇');
  const old=b.caption(src,use);
  const original=documents[i];
  const replacement=links.promptAddress(src,url(elsewhere)+'#小节-1',b.root);
  assert.match(replacement,/^\.\.\//);
  assert.equal(target(src,replacement),elsewhere);
  const draft=original.replace(use.url,replacement);
  assert.notEqual(draft,original);
  const count=(library,t)=>library.relations(file(library.root,t)).incoming.length;
  const edit=text=>fs.writeFile(src,fmt(i,text));
  await edit(draft);
  const changedMs=await eventually(()=>count(b,j)===1&&count(b,third)===3);
  assert.deepEqual([count(a,j),count(a,third)],[2,2]);
  assert.equal(b.relations(src).outgoing[0].target.path,elsewhere);
  await edit(original);
  const restoredMs=await eventually(()=>count(b,j)===2&&count(b,third)===2);
  const initial=documents[j],rev=initial+'\n新库里的校记。';
  const write=async s=>fs.writeFile(dst,fmt(j,s));
  await write(rev);
  const previewMs=await eventually(()=>b.caption(src,use)?.digest!==old.digest);
  assert.equal((await b.readNote(src,use,old)).problem,'changed');
  assert.equal((await b.readNote(src,use,b.caption(src,use))).text,rev);
  const from=file(a.root,i);
  assert.equal((await a.readNote(from,use,a.caption(from,use))).text,initial);
  await write(initial);
  await eventually(()=>b.caption(src,use)?.digest===old.digest);
  return {changedMs,restoredMs,previewMs};
}
async function exercise(){
  assert.equal(process.platform,'win32');
  const repo=await fs.realpath(path.resolve(__dirname,'../../../Timaeus'));
  const temp=await fs.realpath(os.tmpdir());
  assert.notEqual(rootOf(repo),rootOf(temp),'The OS temp directory must be on a second drive');
  const disposable=[],libs=[];
  async function create(base){
    const prefix='timaeus-note-migration-';
    const dir=await fs.mkdtemp(path.join(base,prefix));
    assert.equal(path.dirname(await fs.realpath(dir)),base);
    disposable.push({base,dir,prefix});
    return dir;
  }
  try{
    const first=await create(repo),second=await create(temp);
    const old=path.join(first,'库'),moved=path.join(second,'迁移 #1','新的藏书位置');
    const outside=[first,second].map(p=>path.join(p,'库附录',path.basename(rel(1))));
    for(const [i,p] of outside.entries())await put(p,'另存的同名外篇 '+i);
    const documents=nums.map(i=>generate(old,outside,i));
    for(const i of nums)await put(file(old,i),fmt(i,documents[i]));
    const original=await stamps(old,documents);
    const a=new Library(old);
    libs.push(a);
    console.log('first',await check(a,old,outside,documents));
    for(const i of nums){
      const dest=file(moved,i);
      await fs.mkdir(path.dirname(dest),{recursive:true});
      await fs.copyFile(file(old,i),dest,fs.constants.COPYFILE_EXCL);
    }
    const copy=await stamps(moved,documents);
    const b=new Library(moved);
    libs.push(b);
    console.log('copy',await check(b,old,outside,documents));
    await stamps(moved,documents,copy);
    console.log('watch',await refresh(a,b,documents));
    await stamps(old,documents,original);
    await stamps(moved,documents);
    for(const [i,p] of outside.entries())assert.equal((await read(p)).toString(),'另存的同名外篇 '+i);
    console.log('PASS separate drives, both libraries open, bytes, timestamps before deliberate edits, original addresses');
  }finally{
    for(const lib of libs)lib.close();
    for(const {dir,base,prefix} of disposable){
      const actual=await fs.realpath(dir);
      assert.equal(actual,dir);
      assert.equal(path.dirname(actual),base);
      assert.ok(path.basename(actual).startsWith(prefix));
      await fs.rm(actual,{recursive:true,maxRetries:6,retryDelay:150});
    }
  }
}
exercise().catch(e=>{console.error(e);process.exitCode=1;});
