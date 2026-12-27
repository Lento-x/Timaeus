'use strict';
// Write the label today, define it later. Even the controls must be
// checked by the text that actually becomes clickable after reopening.
module.exports=async function({run,rec}){
 const trial=async()=>{
  const a=__app,e=a.editor,sel=getSelection(),rows=[];
  const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  const open=async raw=>{await a.setMode('live');await a.openText(raw,'稍后补定义.md',null);e.enter(0);const v=e.activeView();v.focus({preventScroll:true});return v;};
  try {
   for(const [name,token,label,table=false] of [
     ['link','[水尺][舟]','舟'],['collapsed','[水尺][]','水尺'],['image','![水尺][舟]','舟'],['image-short','![水尺][]','水尺'],
     ['pipe','[水\\|尺][舟]','舟',true],['star','[*水尺*][舟]','舟'],['unicode','[水尺\u200b][舟]','舟'],
     ['literal','[水尺][舟]','舟'],['literal-image','![水尺][舟]','舟'],['edited-key','[水尺][舟]','舟'],
     ['label-space','[水尺][轻 舟]','轻 舟'],['link-escaped','[水尺][舟\\Q]','舟\\Q'],
     ['plain-control','\\[水尺][舟]','舟'],['escaped-star','\\*水尺\\*','舟'],
     ['unresolved-in-format','**[水尺][舟]**','舟'],['resolved','[水尺][舟]','舟']
   ]){
    const r={name};
    try {
      const image=token.startsWith('!'),def='\r\n\r\n['+label+']: '+(image?gif:'./boat.md')+'\r\n';
      const raw=(table?'| 名 | 邻 |\r\n|---|---|\r\n| 甲'+token+'末 | 乙 |':'甲'+token+'末')+(name==='resolved'?def:'');
      const v=await open(raw),p=v.querySelector(table?'td':'p'),first=p.firstChild,w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      let target=first,from='甲',to='新',at=0;
      if(name.startsWith('literal')||name==='edited-key'){
        from=name==='edited-key'?'舟':'水';
        to=name==='edited-key'?'船':'潮';
        while(w.nextNode())if(w.currentNode.data.includes(from)){target=w.currentNode;break;}
        at=target.data.indexOf(from);
      }
      sel.setBaseAndExtent(target,at+1,target,at);e.syncRichHistoryCaret(v);
      const want=raw.replace(from,to),cmd=document.execCommand('insertText',false,to);
      r.exact=cmd&&a.readDraft()===want;
      r.undo=a.undo()&&a.readDraft()===raw;
      r.redo=a.redo()&&a.readDraft()===want;
      await a.setMode('source');const written=a.readDraft();
      r.source=written===want;
      if(!r.source) r.got=written.slice(0,70);
      const again=await open(written+(name==='resolved'?'':def.replace(from,to)));
      const link=again.querySelector(image?'img':'a.mf-link');
      const title=name.startsWith('literal')?'潮尺':name==='pipe'?'水|尺':name==='unicode'?'水尺\u200b':'水尺';
      r.follows=name==='plain-control'?link?.textContent==='舟':name==='escaped-star'?!link:
        (image?link?.alt:link?.textContent)===title;
      if(!r.follows) r.shown=link?.textContent||link?.alt;
    }catch(err){r.error=String(err);}
    rows.push(r);
   }
  }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  return rows;
 };
 for(const r of await run('('+trial+')()')){
   rec('deferred link definition '+r.name,r.exact&&r.undo&&r.redo&&r.source&&r.follows,r);
 }
};
