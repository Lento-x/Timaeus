'use strict';
// The live editor may split ordinary prose into several spacing spans.
// The first save must not move the second edit, even between identical URLs.
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({run,rec,dir,sendKey,sendChars}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  await savedFiles(call,rec,dir,sendKey,sendChars);
  await formats(call,rec,sendChars);
  await edges(call,rec,sendChars);
  await withinSpace(call,rec,sendChars);
  await terminalSpaces(call,rec,sendChars);
  await terminalContainers(call,rec,sendChars);
};

async function savedFiles(call,rec,dir,sendKey,sendChars){
  async function open(file,split){
     const a=__app,e=a.editor;
     await a.setMode('live');await a.openDoc(await PF.read(file));
     e.enter(0,{placeCaret(v){
       const p=v.querySelector('p'),n=p.querySelector('[data-mf-spacing]')?.firstChild;
       getSelection().collapse(split?n:p.firstChild,1);
     }});
  }
  async function select(kind,reverse){
     const a=__app,e=a.editor,v=e.activeView(),s=getSelection();
     const owner=v.querySelector(kind==='strong'?'strong':'a.mf-link');
     let n=owner.firstChild;
     if(kind==='url'){
       e.updateInlineMarkers(v,[owner]);n=e.inlineMarkerGroupFor(owner).spans.url.firstChild;
     }
     const end=kind==='url'?1:2;
     s.setBaseAndExtent(n,reverse?end:0,n,reverse?0:end);
     e.syncRichHistoryCaret(v);
     await new Promise(requestAnimationFrame);
     return [s.toString(),s.anchorOffset>s.focusOffset];
  }
  const read=async()=>{
     const a=__app,s=getSelection();
     await a._savePromise;
     return {model:a.doc.serialize(),sel:s.toString(),reverse:s.anchorOffset>s.focusOffset,dirty:a.dirty};
  };
  const work=fs.mkdtempSync(path.join(dir,'保存后落点 '));
  const edits=[['split','中'],['add','  '],['entity','&copy;'],['pair','&copy;&reg;'],['link',' https://a.org ']];
  for(const kind of ['strong','label','url'])for(const [edit,typed] of edits)for(const reverse of [true,false]){
     const split=edit==='split';
     const name=[kind,edit,reverse?'backward':'forward'].join(' ');
     const file=path.join(work,name+'.md');
     const body=kind==='strong'?'**落款**丙*尾*丁**北岸**':'[落款](a.md)丙*尾*丁[北岸](a.md)';
     const original=(split?'甲  乙':'甲乙')+body+'\r\n\r\n末段。';
     const first=(split?'甲 中 乙':'甲'+typed+'乙')+body+'\r\n\r\n末段。';
     const next=kind==='url'?first.replace('a.md','c.md'):first.replace('落款','文');
     const bytes=s=>Buffer.from('\ufeff'+s);
     fs.writeFileSync(file,bytes(original));
     await call(open,file,split);
     await sendChars(typed);
     const [old,direction]=await call(select,kind,reverse);
     await sendKey('S',['control']);
     const firstState=await call(read);
     const disk=fs.readFileSync(file).equals(bytes(first));
     await sendChars(kind==='url'?'c':'文');
     await sendKey('S',['control']);
     const secondState=await call(read);
     const disk2=fs.readFileSync(file).equals(bytes(next));
     const travel=await call((first,original,next)=>{
       const a=__app,doc=()=>a.doc.serialize();
       const one=a.undo()&&doc()===first,sel=getSelection().toString(),back=getSelection().anchorOffset>getSelection().focusOffset;
       const two=a.undo()&&doc()===original;
       const redo=a.redo()&&doc()===first&&a.redo()&&doc()===next;
       return {one,sel,back,two,redo};
     },first,original,next);
     const opened=await call(async file=>{const a=__app;await a.openDoc(await PF.read(file));return a.doc.serialize();},file);
     rec('Ctrl+S keeps '+name,old===(kind==='url'?'a':'落款')&&direction===reverse&&firstState.sel===old&&firstState.reverse===reverse&&
         !firstState.dirty&&disk&&firstState.model===first&&!secondState.dirty&&disk2&&secondState.model===next&&
         travel.one&&travel.sel===old&&travel.back===reverse&&travel.two&&travel.redo&&opened===next,
         {old,direction,firstState,disk,secondState,disk2,travel,opened});
  }
}

async function formats(call,rec,sendChars){
  const prepare=async(raw,split)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');await a.openText(raw,'校样.md',null);
    e.enter(0,{placeCaret(view){
      const n=split?view.querySelector('[data-mf-spacing]').firstChild:view.querySelector('p').firstChild;
      getSelection().collapse(n,split?1:n.data.indexOf('甲')+1);
    }});
  };
  const select=async(reverse)=>{
    const a=__app,e=a.editor,v=e.activeView(),sel=getSelection();
    const walk=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
    let found=false;
    while(walk.nextNode()){
      const n=walk.currentNode,i=n.data.indexOf('落款');if(i<0)continue;
      sel.setBaseAndExtent(n,i+(reverse?2:0),n,i+(reverse?0:2));
      found=true;break;
    }
    if(!found)throw Error('missing selection');
    e.syncRichHistoryCaret(v);
    await new Promise(requestAnimationFrame);
    const before=sel.toString(),caret=e.navigationCaret(),raw=a.readDraft();
    const ok=a.commitActiveEdit({keepEditing:true});
    const clean=a.readDraft()===raw&&a.doc.serialize()===raw;
    return {ok,clean,raw,before,after:sel.toString(),active:e.isEditing()&&e.activeView()===document.activeElement,
      dir:sel.anchorNode===sel.focusNode?sel.anchorOffset>sel.focusOffset:sel.direction==='backward',caret};
  };
  const read=()=>{
    const a=__app,e=a.editor;
    const text=a.readDraft(),undo=a.undo(),restored=a.readDraft(),selection=getSelection().toString();
    return {text,undo,restored,selection};
  };
  for(const [name,label] of [['bold','**落款**'],['italic','*落款*'],['plain','，落款，'],['link','[落款](./稿.md)'],['nested','**甲*落款*乙**'],['del','~~落款~~']]){
    for(const split of [true,false])for(const reverse of [true,false]){
      const gap=split?'甲  乙':'甲乙';
      const tail=label+'丙*尾*丁**北岸**戊';
      await call(prepare,gap+tail,split);
      await sendChars(split?'中':'  ');
      const r=await call(select,reverse);
      await sendChars('文');
      const out=await call(read);
      const raw=(split?'甲 中 乙':'甲  乙')+tail;
      const ok=r.ok&&r.clean&&r.raw===raw&&r.active&&r.before==='落款'&&r.after==='落款'&&r.dir===reverse&&
         out.text===raw.replace('落款','文')&&out.undo&&out.restored===raw&&out.selection==='落款';
      rec([name,split?'split':'add',reverse?'back':'forward'].join(' '),ok,{...r,...out});
    }
  }
}

async function edges(call,rec,sendChars){
  const setup=async raw=>{
    const a=__app,e=a.editor;
    await a.setMode('live');await a.openText(raw,'位置.md',null);
    e.enter(0,{placeCaret(v){getSelection().collapse(v.querySelector('[data-mf-spacing]').firstChild,1);}});
  };
  const save=async (kind,mode)=>{
    const a=__app,e=a.editor,v=e.activeView(),s=getSelection();
    const owner=v.querySelector(kind==='bold'?'strong':'a.mf-link');
    let text=owner.firstChild;
    if(kind==='address'){
       e.updateInlineMarkers(v,[owner]);
       const group=e.inlineMarkerGroupFor(owner);
       text=group.spans.url.firstChild;
    }
    const end=mode==='start'?0:mode==='end'?text.length:1;
    s.setBaseAndExtent(text,end,text,mode==='back'?0:end);
    e.syncRichHistoryCaret(v);await new Promise(requestAnimationFrame);
    const raw=a.readDraft(),before=s.toString(),caret=e.navigationCaret(),valid=!!caret;
    const saved=a.commitActiveEdit({keepEditing:true});
    return {valid,saved,raw,before,caret,after:s.toString(),node:s.anchorNode?.data,dir:s.direction,idx:s.anchorOffset};
  };
  for(const kind of ['bold','link','address'])for(const tail of ['short','same','distinct'])for(const mode of ['start','end','back']){
    const core=kind==='bold'?'**落款**':'[落款](a.md)';
    const more=tail==='short'?'':kind==='bold'?'*尾*丁**北岸**':'*尾*丁[北岸]('+(tail==='same'?'a':'b')+'.md)';
    const raw='甲  乙'+core+'丙'+more;const one=raw.replace('  ',' 中 ');
    await call(setup,raw);await sendChars('中');const ready=await call(save,kind,mode);
    const word=kind==='address'?'c':'新';
    const replacement=kind==='address'?(mode==='start'?'ca.md':mode==='end'?'a.mdc':'c.md'):(mode==='start'?'新落款':mode==='end'?'落款新':'新款');
    const want=one.replace(kind==='address'?'a.md':'落款',replacement);
    await sendChars(word);
    const r=await call(()=>{const a=__app;const actual=a.readDraft();return {actual,undo:a.undo(),again:a.readDraft()};});
    rec([kind,tail,mode].join(' '),ready.saved&&ready.valid&&ready.raw===one&&ready.before===ready.after&&r.actual===want&&r.undo&&r.again===one,{...ready,...r,want});
  }
}

async function withinSpace(call,rec,sendChars){
  async function go(gap,where,wrap){
     const a=__app,e=a.editor;
     const label='甲'+gap+'乙';
     const line=wrap?'**'+label+'**':'甲'+gap+'乙**落款**';
     const raw='首句。'+line+'丙*尾*丁[北岸](a.md)';
     await a.setMode('live');await a.openText(raw,'弦.md',null);
     e.enter(0,{placeCaret(v){
       const walker=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
       while(walker.nextNode()){
         const n=walker.currentNode;
         if(n.data.includes('丙')){getSelection().collapse(n,n.data.indexOf('丙')+1);return;}
       }
     }});
     if(!document.execCommand('insertText',false,'中'))throw Error('setup');
     const one=raw.replace('丙','丙中');
     const v=e.activeView(),n=v.querySelector('[data-mf-spacing]')?.firstChild;
     if(!n||n.length!==gap.length)return {skip:true,raw,content:v.querySelector('p').innerHTML.slice(0,210)};
     const s=getSelection(),lo=where==='end'?gap.length:where==='mid'?1:0;
     s.setBaseAndExtent(n,where==='back'?gap.length:lo,n,lo);
     e.syncRichHistoryCaret(v);
     const valid=a.readDraft()===one;
     const ok=a.commitActiveEdit({keepEditing:true});
     const selected=s.toString(),read=a.readDraft();
     const want=one.replace(gap,where==='back'?'文':gap.slice(0,lo)+'文'+gap.slice(lo));
     return {one,want,valid,ok,clean:read===one,selected,after:s.focusNode?.data};
  }
  const finish=()=>{
     const a=__app;
     const actual=a.readDraft();
     const undo=a.undo(),again=a.readDraft();
     const redo=a.redo(),end=a.readDraft();
     return {actual,undo,again,redo,end};
  };
  for(const gap of ['  ','    ','\t\t','\u200b\u200b','\u00a0'])for(const wrap of [false,true])for(const spot of ['start','end','mid','back']){
    if(spot==='mid'&&gap.length<2)continue;
    const prep=await call(go,gap,spot,wrap);
    const label='space itself '+gap.charCodeAt(0)+' x '+gap.length+' '+spot+' '+wrap;
    if(prep.skip){rec(label,false,prep);continue;}
    await sendChars('文');const end=await call(finish);
    rec(label,prep.ok&&prep.valid&&prep.clean&&end.actual===prep.want&&end.undo&&end.again===prep.one&&end.redo&&end.end===prep.want,{...prep,...end});
  }
}


async function terminalSpaces(call,rec,sendChars) {
  async function open(gap,suffix,side){
    const a=__app,e=a.editor,raw='甲'+gap+suffix;
    await a.setMode('live');await a.openText(raw,'尾字.md',null);
    e.enter(0);
    const v=e.activeView(),p=v.querySelector('p'),walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
    let offset=side==='end'?1+gap.length:1,here,all=[];while(walker.nextNode()){
       const n=walker.currentNode;all.push(n.data);
       if(!here){if(n.length>=offset)here=[n,offset];else offset-=n.length;}
    }
    if(!here)return {skip:true,all,raw,html:p.innerHTML.slice(0,90)};
    getSelection().collapse(...here);e.syncRichHistoryCaret(v);
    const before=a.readDraft(),want=(side==='end'?'甲'+gap+'文':'甲文'+gap)+suffix;
    return {before,want,raw,all,has:here[0].data,at:here[1]};
  }
  const check=()=>{
     const a=__app,e=a.editor,v=e.activeView();
     const html=v.querySelector('p')?.innerHTML.slice(0,120),sel=getSelection().focusOffset;
     const text=a.readDraft(),saved=a.commitActiveEdit({keepEditing:true}),raw=a.doc.serialize();
     const undo=a.undo(),back=a.readDraft(),redo=a.redo(),forward=a.readDraft();
     return {text,raw,saved,undo,back,redo,forward,html,sel};
  };
  for(const gap of [' ','  ','   ','\t','\u00a0','\u200b'])for(const suffix of ['','\r\n','\n\n乙','乙'])for(const side of ['start','end']){
    const name=JSON.stringify([gap,suffix,side]),o=await call(open,gap,suffix,side);
    if(o.skip){rec("terminal gap "+name,false,o);continue;}
    await sendChars('文');const r=await call(check);
    rec("terminal gap "+name,o.before===o.raw&&r.saved&&r.text===o.want&&r.raw===o.want&&r.undo&&r.back===o.raw&&r.redo&&r.forward===o.want,{o,r});
  }
}

async function terminalContainers(call,rec,sendChars) {
  async function setup(lead,trail){
    const a=__app,e=a.editor;
    const raw=lead+' '+trail;
    await a.setMode('live'); await a.openText(raw,'末字.md',null);e.enter(0);
    const v=e.activeView();
    const n=[...v.querySelectorAll('span[data-mf-spacing]')].find(t=>t.textContent===' ')?.firstChild;
    if(!n)return {skip:true,content:v.innerHTML.slice(0,148)};
    getSelection().collapse(n,1);
    e.syncRichHistoryCaret(v);
    const expected=lead+' 文'+trail;
    return {raw,expected};
  }
  for(const [lead,rest] of [['> 甲',''],['- 甲',''],['- [ ] 甲',''],['[^路]: 甲',''],['**甲**',''],['[甲](a.md)',''],['[甲','](a.md)'],['甲&copy;',''],['## 甲',''],['注<!-- 已 -->',''],['<b>甲</b>','']]){
    const r=await call(setup,lead,rest);
    if(r.skip){rec('terminal gap after '+lead,false,r);continue;}
    await sendChars('文');
    const out=await call(()=>{
      const a=__app,e=a.editor,text=a.readDraft(),saved=a.commitActiveEdit({keepEditing:true}),raw=a.doc.serialize();
      const undo=a.undo(),back=a.readDraft(),redo=a.redo(),again=a.readDraft();
      return {text,saved,raw,undo,back,redo,again};
    });
    rec('terminal gap after '+lead,r.expected===out.text&&out.saved&&out.raw===out.text&&out.undo&&out.back===r.raw&&out.redo&&out.again===r.expected,{...r,...out});
  }
}
