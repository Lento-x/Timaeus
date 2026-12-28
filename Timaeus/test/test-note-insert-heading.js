'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const links=require('../js/note-links');
require('../js/note-insert');
require('../js/document-session');
function element() {
  return {items:[],style:{},append(node){this.items.push(node);},querySelectorAll(){return this.items;},
    replaceChildren(){this.items=[];},remove(){},setAttribute(){},scrollIntoView(){}};
}
globalThis.window=globalThis;
MF.associations={element,same:(a,b)=>!!a&&a===b,
  button:(kind,label,activate)=>({...element(),activate})};
require('../js/app-note-picker');

// In-memory modal and range. Only the picker can choose the address and
// only the actual write callbacks below can record an edit.
async function choose(marked,index,source=true,search=null,completion=false) {
  const raw=marked.replaceAll('◇',''),from=marked.indexOf('◇'),to=Math.max(from,marked.lastIndexOf('◇')-1);
  const {li,blocks}=MF.lex(raw),opts={noteLinks:true,refs:MF.collectRefDefs(li,blocks)};
  const writes=[],notices=[],prefixes=[],reparsed=[];
  let list,drafts=0;
  const input={value:search?'搜索':'#',after(node){list=node;},setAttribute(){},removeAttribute(){},
    addEventListener(){},removeEventListener(){}};
  globalThis.document={getElementById:()=>input,body:{append(node){list=node.items[0];}}};
  const position=p=>li.lineStart(p.line)+p.ch;
  const cm={getValue:()=>raw,getLine:i=>li.get(i),listSelections:()=>[{}],cursorCoords:()=>null,
    getCursor:end=>li.position(end==='from'?from:to),setCursor(){},focus(){},operation:fn=>fn(),
    replaceRange(text,a,b){writes.push(raw.slice(0,position(a))+text+raw.slice(position(b)));}};
  const app={filePath:'Q:\\本篇.md',fileName:'本篇.md',mode:source?'source':'live',settings:opts,
    renderOpts:()=>opts,toast:msg=>notices.push(msg),sourcePane:{active:source,cm,selectionCheck:()=>()=>true},
    showDialog(q){return q.title==='选择本地笔记'?new Promise(r=>{this._modalResolve=r;}):'note';},
    closeDialog(value){this._modalResolve(value);this._modalResolve=null;},
    doc:{sourceLineOf:i=>blocks[i].start+1},
    editor:{currentRange:()=>null,noteSelection(){
      const first=blocks.findIndex(b=>b.start<=li.position(from).line&&b.end>li.position(from).line);
      const block=blocks[first],text=MF.blockText(li,block),at=li.lineStart(block.start);
      const run=MF.containers.textMap(block,MF.blockSyntax.body(text),opts).runs[0];
      return {first,draft:{},from:from-at,to:to-at,raw:text,opts,run};
    },selectionBounds:()=>({start:{},end:{}}),isCurrentEdit:()=>true,activeView(){},syncRichHistoryCaret(){},
    transact({first,raw:text}){
      const block=blocks[first],start=li.lineStart(block.start);
      writes.push(raw.slice(0,start)+text+raw.slice(start+MF.blockText(li,block).length));return true;
    }}};
  const notes=app.notes={app,active:true,state:{root:'Q:\\'},draft(){drafts++;return raw;},
    request:async op=>op==='search'?{rows:[search]}:true};
  const picker=MF.notePicker(notes);
  const original=links.headingTable,relex=MF.relex;
  links.headingTable=rows=>{prefixes.push(rows.length);return original(rows);};
  MF.relex=(text,...args)=>{reparsed.push(text);return relex(text,...args);};
  try{
    const start=completion?picker.typed('#'):source?picker.sourceCommand():picker.prompt({});
    if (completion) await new Promise(resolve=>setTimeout(resolve,0));
    else await new Promise(resolve=>setImmediate(resolve));
    assert.ok(list?.items[index]?.activate,marked);
    await list.items[index].activate();
    await start;
  } finally {
    links.headingTable=original;
    MF.relex=relex;
    picker.dispose();
  }
  return {raw,writes,notices,drafts,prefixes,reparsed};
}

for(const source of [true,false]){
  const mode=source?'source':'rich';
  test(mode+' keeps the chosen line when its suffix changes in this edit',async()=>{
    for(const [marked,index,link,line] of [
      ['# 甲◇\n\n# 甲\n\n# 甲\n',1,'[甲](#甲)',2],
      ['# 甲◇\n\n# 甲\n',1,'[甲](#甲)',2],
      ['# 甲◇\n\n# 甲\n',0,'[甲](#甲甲)',0],
      ['# 自己◇\n',0,'[自己](#自己自己)',0],
      ['# ◇\n\n# 乙\n',0,'[乙](#乙-1)',2],
      ['# （◇）\n\n# 乙\n',0,'[乙](#乙-1)',2],
      ['甲◇\n===\n\n甲\n===\n\n甲\n===\n',1,'[甲](#甲)',3],
      ['# 甲◇\n\n# 甲\n\n# 甲-1\n',1,'[甲](#甲)',2],
      ['# 甲◇\n\n# 甲\n\n[原来的](#甲-1)\n',1,'[甲](#甲)',2]
    ]){
      const result=await choose(marked,index,source);
      assert.deepEqual(result.writes,[marked.replace('◇',link)],marked);
      const {headings,uses}=links.analyze(result.writes[0]);
      assert.equal(links.heading(headings,uses[0].url.slice(1)).line,line);
      assert.equal(result.drafts,1);
      assert.ok(result.reparsed.length<=2);
    }
  });
  test(mode+' completion and search also recheck the current target',async()=>{
    const goal='# 甲[甲](#甲)\n\n# 甲\n\n# 甲\n';
    const typed=await choose('# 甲[[#◇\n\n# 甲\n\n# 甲\n',1,source,null,true);
    assert.deepEqual(typed.writes,[goal]);
    assert.equal(typed.drafts,1);
    const item={path:'Q:\\本篇.md',section:{line:2,slug:'甲-1',text:'甲'}};
    const search=await choose('# 甲◇\n\n# 甲\n\n# 甲\n',0,source,item);
    assert.deepEqual(search.writes,[goal]);
    assert.equal(search.drafts,1);
    for(const marked of ['# 甲◇\n\n# 乙\n\n# 甲\n','正文◇\n\n# 乙\n\n# 甲\n']){
      const stale=await choose(marked,0,source,item);
      assert.deepEqual(stale.writes,[],marked);
      assert.match(stale.notices[0],/小节地址/);
    }
  });
  test(mode+' selected spelling, earlier targets, ordinary prose and other files keep their meaning',async()=>{
    for(const [marked,index,expected,count] of [
      ['# ◇甲◇\n\n# 甲\n',1,'# [甲](#甲-1)\n\n# 甲\n',1],
      ['# 甲\n\n# 乙◇\n',0,'# 甲\n\n# 乙[甲](#甲)\n',0],
      ['# 甲\n\n正文◇\n',0,'# 甲\n\n正文[甲](#甲)\n',0],
      ['> # 引文◇\n\n# 甲\n',0,'> # 引文[甲](#甲)\n\n# 甲\n',0],
      ['# 甲◇\n\n# 乙\n\n# 丙\n',1,'# 甲[乙](#乙)\n\n# 乙\n\n# 丙\n',1]
    ]){
      const result=await choose(marked,index,source);
      assert.deepEqual(result.writes,[expected],marked);
      assert.equal(result.drafts,1);
      assert.ok(result.reparsed.length<=count);
      assert.ok(!result.prefixes.length || (marked.includes('丙') && result.prefixes.join()==='2'));
    }
    const other=await choose('# 甲◇\n',0,source,{path:'Q:\\别稿.md',section:{line:0,slug:'甲',text:'甲'}});
    assert.deepEqual(other.writes,['# 甲[甲](./别稿.md#甲)\n']);
    assert.equal(other.drafts,0);
    assert.deepEqual(other.reparsed,[]);
    const external=await choose('另读◇\n',0,source,{path:'S:\\文稿\\别稿.md',section:{line:0,slug:'甲',text:'甲'}});
    assert.deepEqual(external.writes,['另读[甲](file:///S:/文稿/别稿.md#甲)\n']);
  });
}
