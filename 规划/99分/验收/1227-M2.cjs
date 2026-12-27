'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL,fileURLToPath}=require('node:url');
// Node-only synthetic audit. Usage: node check-m2.cjs <path/to/Timaeus> [--privacy]
// Uses a new scratch folder alongside this script. No real documents or user settings.
if (!process.argv[2]) throw Error('Pass the application source directory containing js/ and electron/');
const base=path.resolve(process.argv[2]),privacy=process.argv.includes('--privacy');
const scratch=path.resolve(__dirname);
const mod=name=>require(path.join(base,name));
for(const name of ['lexer','inline','highlighter','render','height-map','document-model'])mod('js/'+name);
const {MF}=globalThis;
const {createDocumentStore}=mod('electron/document-store');
const {registerDocumentIPC}=mod('electron/document-ipc');
const {createManagedImages}=mod('electron/managed-images');
const nameSet=arr=>[...new Set(arr)].sort();
const slash=folder=>pathToFileURL(folder+path.sep).href;
const classify=html=>[...html.matchAll(/<img class="mf-img(?: [^"]*)?"[^>]*? src="([^"]*)"/g)].map(m=>m[1].replaceAll('&amp;','&'));
function view(text,syntax={},dir='',mode='live'){
 const opts={...MF.markdownSyntax(syntax),live:mode==='live',forExport:mode==='export',forClipboard:mode==='clipboard',katex:false};
 // The actual open path retains structural switches only. Using a second
 // full-options lex here would miss divergence between Save As and the view.
 const doc=new MF.DocumentModel(opts);doc.load(text);
 const {li,blocks}=doc;opts.refs=MF.collectRefDefs(li,blocks);
 if(dir)opts.baseUrl=slash(dir);
 const html=blocks.map(b=>MF.renderBlock(li,b,opts)).join('\n');
 const src=classify(html);
 return {src,html,types:blocks.map(b=>b.type)};
}
async function make(){
 const root=await fs.mkdtemp(path.join(scratch,'m2-synthetic-')),srcdir=path.join(root,'试 稿 #25% (中文)');
 await fs.mkdir(srcdir);
 const srcfile=path.join(srcdir,'岸边 (一) 23%.md'),cache=path.join(root,'缓存');
 const store=createDocumentStore(),images=createManagedImages(cache);
 const props=[];
 for(const color of ['red','blue','green']){
  const bytes=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="'+color+'"/></svg>');
  const item=await images.paste(srcfile,bytes,'svg');
  props.push({...item,name:path.basename(item.src),bytes,color});
 }
 const pending=new Map(props.map(p=>[p.name,srcfile]));
 const used=async(text,syntax)=>nameSet((await images.originsFor(text,syntax,pending)||[]).map(([key])=>key));
 const rendered=(text,syntax={},mode='live')=>{
  const v=view(text,syntax,srcdir,mode);
  const src=v.src.filter(s=>s.startsWith(slash(srcdir)+'.assets/timaeus-'));
  const names=nameSet(src.map(s=>path.basename(fileURLToPath(s))).filter(n=>pending.has(n)));
  return {...v,names};
 };
 let no=0;
 const saveAs=async(text,syntax={})=>{
  const destdir=path.join(root,'交稿 #25% (异地) '+ ++no),target=path.join(destdir,'副本 (岸) %.md');
  await fs.mkdir(destdir);await fs.writeFile(srcfile,'\ufeff'+text,'utf8');
  const handlers=new Map(),sender={mainFrame:{},isDestroyed:()=>false,isCrashed:()=>false};
  const owner={webContents:sender,isDestroyed:()=>false};
  registerDocumentIPC({handle:(name,fn)=>handlers.set(name,fn),senderWin:()=>owner,addRecent(){},store,images,
   windowManager:{rendererEpoch:()=>1,setWindowFile:()=>true},dialog:{showSaveDialog:async()=>({filePath:target})}});
  const call=(name,arg)=>handlers.get(name)(arg,{sender});
  const doc=await call('doc:read',{path:srcfile,opening:true});
  await call('win:setFile',{path:srcfile,documentId:1,name:doc.name});
  const a={sourcePath:srcfile,text,syntax:MF.markdownSyntax(syntax),format:doc.format,expectedVersion:doc.version,expectedMtime:doc.mtime};
  const reads=[],lstats=[],oldRead=fs.readFile,oldLstat=fs.lstat;
  fs.readFile=async(p,...args)=>{reads.push(p);return oldRead(p,...args);};
  fs.lstat=async(p,...args)=>{lstats.push(p);return oldLstat(p,...args);};
  let result;
  try{result=await call('doc:saveAs',a);}finally{fs.readFile=oldRead;fs.lstat=oldLstat;}
  const names=await fs.readdir(path.join(destdir,'.assets')).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
  if(!result.error){
   assert.deepEqual(await fs.readFile(target),await fs.readFile(srcfile));
   const reopened=(await store.readDoc(target)).text;
   assert.equal(reopened,text);
  }
  for(const name of names)assert.deepEqual(await fs.readFile(path.join(destdir,'.assets',name)),props.find(p=>p.name===name).bytes);
  return {destdir,target,names:names.sort(),reads,lstats,result,call};
 };
 return {root,srcdir,props,used,rendered,saveAs};
}
// Only the pure URL rebasing routine is used. Never load an Electron runtime.
const Module=require('node:module'),load=Module._load;
let rebaseHtml;
try{
 Module._load=function(name,...rest){return name==='electron'?{}:load.call(this,name,...rest);};
 ({rebaseHtml}=mod('electron/export'));
}finally{Module._load=load;}
const strip=classify;
const marker='timaeus-12345678-0000-4000-9999-123456789abc/';
const report={seed:'0x1327a8d4',forms:{},containers:{},all:0,withImg:0,offline:0,reopened:0,denied:0,large:0,diff:{},examples:[]};
let seed=0x1327a8d4;
function next(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed;}
const pref=(s,p)=>p+s.replaceAll('\n','\n'+p);
const multiline=s=>'<!-- 隐藏 ![藏]('+picHidden+')\n\n校对 --> '+s;
let picHidden;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function audit(f){
 const [a,b,c]=f.props;picHidden=b.src;
 const examples={
  direct:'![图]('+a.src+')',dot:'![图](./'+a.src+')',ref:'![图][锚]',bare:'![锚]',collapsed:'![锚][]',
  linked:'[![图](./'+a.src+')](<札 记.md#甲>)',linkedRef:'[![图][锚]][书]',
  angle:'![图](<./'+a.src+'?图=中 文%25&卷=三#页(一)> "标题")',escape:'![图]('+a.src+'?q=\\(附\\)%25#图)',
  mixed:'![甲]('+a.src+') ![乙][图二] ![甲]('+a.src+')',text:'正文 [岸]('+c.src+')',
  code:'\x60![甲]('+a.src+')\x60 [正文](岸.md)',escaped:'\\![甲]('+a.src+')',html:'<!-- ![甲]('+a.src+') -->',
  adjacent:'-- ![甲]('+a.src+') <!-- ![乙]('+c.src+') --> [正文](岸.md)',
  percent:'![图](./'+a.src+'?s=%E6%B5%B7%20%2525#%28%E5%9B%BE%29)',
  math:'$![甲]('+a.src+')$',alt:'![甲 ![乙]('+c.src+')]('+a.src+')',
 };
 const def='\n\n[锚]: <./'+a.src+'> "图"\n[图二]: '+c.src+'\n[书]: <文 章.md>';
 const wrappers={
  p:s=>'头 '+s,h:s=>'## 小标题 '+s,q:s=>pref(s,'> '),qq:s=>pref(s,'> > '),list:s=>'- 条目 '+s,
  table:s=>'| 甲 | 乙 |\n|---|---|\n|图|'+s+'|',excess:s=>'| 甲 | 乙 |\n|---|---|\n|图|空|'+s+'|',
  foot:s=>'见[^甲]\n\n[^甲]: 脚注 '+s,task:s=>'- [x] 条目 '+s,fence:s=>'~~~md\n'+s+'\n~~~',pre:s=>'    '+s,
  math:s=>'$$\n'+s+'\n$$',top:multiline,space:s=>'   '+multiline(s),blank:s=>'<!-- 私注\n  \n  -->'+s,
  short:s=>'<!-- 私注\n--> '+s,inline:s=>'<!-- 私注 --> '+s,quoted:s=>pref(multiline(s),'> > '),
  nested:s=>'- '+pref(multiline(s),'> ').replaceAll('\n','\n  '),item:s=>'- '+multiline(s).replaceAll('\n','\n  '),
  note:s=>'[^甲]: '+multiline(s).replaceAll('\n','\n    ')+'\n\n见[^甲]',nearby:s=>'> <!-- 私 -->\n>\n'+pref(multiline(s),'> ')+'\n>\n> [后](后.md)',
  twin:s=>multiline(s)+' <!-- ![藏]('+b.src+') --> 尾',pure:s=>'<!-- 私注\n\n'+s+'\n-->',
  insideCode:s=>'~~~html\n'+multiline(s)+'\n~~~',split:s=>multiline(s)+'\n\n后',
  d16:s=>pref(multiline(s),'> '.repeat(16)),d17:s=>pref(multiline(s),'> '.repeat(17)),d18:s=>pref(multiline(s),'> '.repeat(18)),
 };
 const flags=[{}, {html:false},{tables:false,footnotes:false,tasks:false,math:false},{html:false,tables:false,footnotes:false,tasks:false,math:false}];
 const fail=(what,ctx,live,actual)=>{
  const tag=ctx.container+':'+what;report.diff[tag]=(report.diff[tag]||0)+1;
  if(report.examples.length<8)report.examples.push({what,ctx,live,actual});
 };
 async function check(text,syntax,ctx,disk=false){
  ++report.all;for(const [key,value] of [['forms',ctx.form],['containers',ctx.container]])report[key][value]=(report[key][value]||0)+1;
  const v=f.rendered(text,syntax),inventory=await f.used(text,syntax),ex=f.rendered(text,syntax,'export');
  if(v.names.length)++report.withImg;
  if(!same(v.names,inventory))fail('inventory',ctx,v.names,inventory);
  if(!same(v.names,ex.names))fail('export',ctx,v.names,ex.names);
  if(!disk)return;
  const r=await f.saveAs(text,syntax);++report.offline;
  if(r.result.error||!same(v.names,r.names))fail('save',ctx,v.names,r.names);
  if(!same(r.reads.slice().sort(),v.names.map(n=>path.join(f.srcdir,'.assets',n)).sort()))fail('reads',ctx,v.names,r.reads);
  const reopened=view(text,syntax,r.destdir);
  const opts=MF.markdownSyntax(syntax),{li,blocks}=MF.lex(text,opts);
  const html=MF.renderDocument(li,blocks,{...opts,forExport:true,katex:false,relativeExport:true,baseUrl:marker});
  const file=path.join(r.destdir,'离 线 #25% (稿).html'),warnings=[];
  const converted=rebaseHtml(html,file,{marker,url:pathToFileURL(r.destdir+path.sep).href},warnings);
  assert.deepEqual(warnings,[]);assert.ok(!converted.includes(marker));
  await fs.writeFile(file,converted);
  for (const [kind,src] of [['reopen',reopened.src],['offline',strip(await fs.readFile(file,'utf8'))]]){
    const files=src.map(x=>fileURLToPath(new URL(x,pathToFileURL(file))));
    const names=nameSet(files.map(x=>path.basename(x)));
    if(!same(names,v.names))fail(kind,ctx,v.names,names);
    for(const n of files){
      assert.equal(path.dirname(n),path.join(r.destdir,'.assets'));
      const bytes=await fs.readFile(n).catch(e=>e.code);
      if(!Buffer.isBuffer(bytes)){fail(kind+'-missing',ctx,n,bytes); continue;}
      assert.deepEqual(bytes,f.props.find(p=>p.name===path.basename(n)).bytes);
      report.reopened++;
    }
  }
 }
 let i=0;
 for(const [container,wrap] of Object.entries(wrappers)){
  let j=0;
  for(const [form,body] of Object.entries(examples)){
   let k=0;
   for(const syntax of flags){
    for(const crlf of [false,true]){
     let text=wrap(body)+def;
     if(crlf)text=text.replaceAll('\n','\r\n');
     const disk=((k===0&&crlf&&((i*3)%18===j||j===6))||(k===1&&!crlf&&j===0));
     await check(text,syntax,{container,form,k,crlf},disk);
    }
    k++;
   }
   j++;
  }
  i++;
 }
 for(let n=0;n<240;n++){
  const body=Object.values(examples)[next()%18];
  const w=Object.values(wrappers)[next()%29];
  const syntax=flags[next()>>>30],indent=' '.repeat(next()>>>30),eol=(next()>>>31)?'\r\n':'\n';
  const text=(indent+'<!-- 私注\n'+'\n'.repeat(1+next()%3)+indent+'校 -->'+indent+w(body)+def).replaceAll('\n',eol);
  await check(text,syntax,{container:'mutation',form:'seed',n});
 }
 for(const count of [0,1,2]){
  const padding=('叙述'.repeat(160)+'\n\n').repeat(1700);
  const text=(count===1?padding:'')+pref(multiline(examples.linkedRef),'> > ')+'\n\n'+(count!==1?padding:'')+def;
  await check(text,count===2?{html:false}:{},{container:'large',form:'chunked',count},true);
  report.large++;
 }
 const external=path.join(f.root,'.assets');await fs.mkdir(external);
 await fs.writeFile(path.join(external,a.name),a.bytes);
 const outside=[ '../'+a.src, './附录/'+a.src, '../其他/'+a.src, pathToFileURL(path.join(external,a.name)).href, 'https://example.invalid/'+a.src, '.assets/other.png',a.src+'.manual', 'folder/'+a.src];
 for(const url of outside){
  const text=multiline('![外](<'+url+'>) [旧]('+c.src+')');
  const saved=await f.saveAs(text);
  assert.equal(!!saved.result.error,false);assert.deepEqual(saved.names,[]);assert.deepEqual(saved.reads,[]);
  assert.ok(saved.lstats.every(p=>path.dirname(p)===saved.destdir&&path.basename(p).startsWith('.timaeus-tmp-')));
  report.denied++;
 }
 console.log(JSON.stringify({...report,forms:undefined,containers:undefined},null,2));
 assert.deepEqual(report.diff,{});
 assert.equal(report.all,4419);assert.equal(report.offline,85);assert.equal(report.reopened,112);assert.equal(report.denied,8);
}
async function auditPrivacy(f){
 const links=mod('js/note-links');
 const report={total:0,copies:0,fail:{},examples:[]};
 const [a,b,c]=f.props;
 const opener='<!-- 私稿 [私稿](私稿.md)\n\n私末 --> 正文 [河](河.md) ![岸]('+a.src+') ';
 const secret='私密 [密](密.md) ![藏]('+b.src+')',rest=' [外](外.md) ![舟](./'+c.src+')';
 const forms=[
 ['open','<!-- '+secret,true,false],
 ['open-multi','<!-- 秘录\n'+secret,true,false],
 ['open3','<!-- 已闭合 --> <!-- '+secret,true,false],
 ['closed','<!-- '+secret+' -->'+rest,false,true],
 ['two','<!-- 秘录\n'+secret+'\n注末 -->'+rest,false,true],
 ['two-blank','<!-- 秘录\n\n'+secret+'\n注末 -->'+rest,false,true],
 ['two-open3','<!-- 秘录\n'+secret+'\n注末 -->'+rest+' <!-- '+secret,true,true],
 ['code','\x60<!-- 示例\x60'+rest,false,true],
 ['escape','\\<!-- 示例'+rest,false,true],
 ['title','[标题](河.md "<!-- 示例")'+rest,false,true],
 ['math','$x<!-- y$'+rest,false,true],
 ['attribute','<span title="<!-- 标题">示例</span>'+rest,false,true],
 ['strong','**正文 <!-- '+secret+'**',true,false],
 ['code-then-open','\x60<!-- 示例\x60 <!-- '+secret,true,false],
 ['open-immediate','<!--'+secret,true,false],
 ];
 const wrappers={top:s=>s,quote:s=>'> > '+s.replaceAll('\n','\n> > '),item:s=>'- '+s.replaceAll('\n','\n  '),note:s=>'[^甲]: '+s.replaceAll('\n','\n    '),nested:s=>'- > '+s.replaceAll('\n','\n  > '),deep:s=>'> '.repeat(17)+s.replaceAll('\n','\n'+'> '.repeat(17))};
 const check=(cond,tag,ctx,detail)=>{if(cond)return;report.fail[tag]=(report.fail[tag]||0)+1;if(report.examples.length<6)report.examples.push({tag,ctx,detail});};
 for (const crlf of [false,true])for(const [container,wrap] of Object.entries(wrappers))for(const [kind,tail,incomplete,other] of forms){
  const ctx=[kind,container,crlf].join('-');
  const text=(wrap(opener+tail)+'\n\n另段 [独](独.md)').replaceAll('\n',crlf?'\r\n':'\n');
  report.total++;
  const syntax=MF.markdownSyntax({noteLinks:true}),{li,blocks}=MF.lex(text,syntax);
  const opts={...syntax,refs:MF.collectRefDefs(li,blocks)};
  const live=f.rendered(text,syntax),wanted=other?[a.name,c.name].sort():[a.name];
  const inventory=await f.used(text,syntax);
  const notes=links.analyze(text,syntax).uses;
  let warnings=0;
  const out=MF.renderDocument(li,blocks,{...opts,forExport:true,isolateHtml(prefix){warnings++;return prefix;}});
  const copy=MF.clipboardBlocks({li,getBlock:i=>blocks[i],serialize:()=>text},0,blocks.length,{...opts,forClipboard:true},0);
  check(live.names.join()===wanted.join(),'live',ctx,live.names);
  check(inventory.join()===wanted.join(),'inventory',ctx,inventory);
  check(!JSON.stringify(notes).match(/私稿|私末|私密|秘录|注末|密\.md/),'note-privacy',ctx,notes.map(u=>u.url));
  check(notes.some(u=>u.url==='河.md')&&notes.some(u=>u.url==='独.md')&&notes.some(u=>u.url==='外.md')===other&&notes.every(u=>text.slice(u.addressStart,u.addressEnd)===u.url),'note-address',ctx,notes.map(u=>u.url));
  check(!copy.text.match(/藏|私密|私稿|秘录|注末|私末/)&&!copy.html.match(/藏|私密|私稿|秘录|注末|私末/),'copy',ctx,copy.text);
  check(copy.text.includes('另段')&&copy.text.includes('正文')&&copy.text.includes('舟')===other,'prose',ctx,copy.text);
  check(copy.markdown===text,'markdown',ctx);
  check(warnings===+incomplete&&live.html.includes('data-mf-error')===incomplete,'notice',ctx,warnings);
  check(!out.replace(/<!--[\s\S]*?-->/g,'').match(/藏|私密|私稿|秘录|注末|私末/),'export',ctx,out.slice(-100));
  const body=MF.blockText(li,blocks[0]).replace(/\r?\n$/,'');
  const spans=MF.containers.inlineMap(blocks[0],body,opts).runs;
  if(other)check(spans.some(r=>r?.src.includes('[外]')&&r.toRaw(r.src.indexOf('[外]'))===text.indexOf('[外]')),'map',ctx);
  if(crlf&&['top','nested','note'].includes(container)){
   const save=await f.saveAs(text,syntax);report.copies++;
   check(!save.result.error&&save.names.join()===wanted.join()&&save.reads.every(p=>wanted.includes(path.basename(p))),'save',ctx,save.names);
  }
 }
 console.log(JSON.stringify(report,null,2));
 assert.equal(report.total,180);assert.equal(report.copies,45);assert.deepEqual(report.fail,{});
}
(async()=>{
 const f=await make();
 try{await audit(f);if(privacy)await auditPrivacy(f);}
 finally{
  // Remove only this run's synthetic directory, never the input tree.
  const root=await fs.realpath(f.root),parent=await fs.realpath(scratch);
  assert.equal(path.dirname(root),parent);assert.match(path.basename(root),/^m2-synthetic-[a-zA-Z0-9]{6}$/);
  await fs.rm(root,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
