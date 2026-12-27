'use strict';
module.exports=async({run,rec})=>{
 const trial=async()=>{
  const a=__app,e=a.editor,sel=getSelection(),result=[];
  const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  for(const [label,from,to] of [
    ['舟\\](other)尾','尾','新'],['舟\\[春\\]尾','尾','新'],['舟\\\\题尾','尾','新'],
    ['舟\\Q\\]尾','尾','新'],['舟 [内](other)尾','尾','新'],['舟\\!题尾','尾','新'],
    ['舟\\]尾','尾','新'],['舟\\]尾','\\]','\\['],['舟\\\\题尾','\\\\','\\'],
    ['舟\\[春\\]尾','\\[春\\]','\\[雨\\]']
  ])for(const mode of ['direct','full','short','collapsed']){
    if(['short','collapsed'].includes(mode)&&label.includes('[内]'))continue;
    const def=['full','direct'].includes(mode)?'r':label;
    const part='!['+label+']';
    const refs='\r\n\r\n['+def+']: '+gif+'\r\n',tail=mode==='direct'?'('+gif+')':mode==='full'?'[r]':mode==='short'?'':'[]';
    const raw='起'+part+tail+'止'+refs;
    const row={label,mode,from,to};result.push(row);
    try{
      await a.setMode('live');await a.openText(raw,'图注.md',null);
      const v=()=>{e.enter(0);const view=e.activeView();view.focus({preventScroll:true});return view;};
      const view=v(),img=view.querySelector('img');
      row.gotImage=!!img;if(!img)continue;
      const show=(v,i)=>{e.updateInlineMarkers(v,[i]);return e.inlineMarkerGroupFor(i).spans.alt;};
      const span=show(view,img);row.shown=span.textContent;row.same=row.shown===label;
      span.focus({preventScroll:true});const n=span.firstChild,t=n.data;
      const pos=t.indexOf(from);if(pos<0)continue;
      sel.setBaseAndExtent(n,pos+from.length,n,pos);e.syncRichHistoryCaret(view);
      const expect=raw.replace(part+tail,part.replace(from,to)+(['short','collapsed'].includes(mode)?'['+def+']':tail));
      row.typed=document.execCommand('insertText',false,to)&&a.readDraft()===expect;
      if(!row.typed)row.got=a.readDraft().split('data:image')[0];
      row.undo=a.undo()&&a.readDraft()===raw;row.redo=a.redo()&&a.readDraft()===expect;
      await a.setMode('source');const saved=a.readDraft();
      row.source=saved===expect;await a.setMode('live');await a.openText(saved,'重读图注.md',null);
      const next=v(),i=next.querySelector('img');
      row.next=!!i&&i.src===gif&&show(next,i).textContent===label.replace(from,to);
    }catch(err){row.error=String(err);}
  }
  await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);
  return result;
 };
 const rows=await run('('+trial+')()');
 for(const r of rows)rec('editable image caption '+r.mode+' '+r.label+' '+r.from,
   r.same&&r.typed&&r.undo&&r.redo&&r.source&&r.next,r);

  // Deleting ! and typing one character are two distinct edits.
  const converted=async()=>{
   const a=__app,e=a.editor,gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=',rows=[];
   for(const kind of ['direct','full','short','collapsed'])for(const label of ['甲','甲\\]乙','甲\\[字\\]乙','甲\\Q','甲\\\\题','**题**','\x60](other)\x60','']){
     if((kind==='short'||kind==='collapsed')&&(!label||label.startsWith('\x60')))continue;
     const target=kind==='full'?'[r]':kind==='short'?'':kind==='collapsed'?'[]':'( <'+gif+'>  "字" )';
     const ref=kind==='direct'||kind==='full'?'r':label;
     const start='前!['+label+']'+target+'后\r\n\r\n['+ref+']: '+gif;
     const wanted=start.replace('前![','前[');
     const row={kind,label};rows.push(row);
     try{
       await a.setMode('live');await a.openText(start,'图转链接.md',null);e.enter(0);
       const view=e.activeView();view.focus({preventScroll:true});
       const img=view.querySelector('img');if(!img)continue;
       e.updateInlineMarkers(view,[img]);
       const of=e.inlineMarkerGroupFor(img).spans.open;of.focus({preventScroll:true});
       getSelection().setBaseAndExtent(of.firstChild,1,of.firstChild,0);
       e.syncRichHistoryCaret(view);
       row.did=document.execCommand('delete');
       const got=a.readDraft();row.first=got===wanted;
       row.link=!!view.querySelector('a.mf-link')&&!view.querySelector('img');
       const expanded=kind==='short'||kind==='collapsed'?'['+ref+']':target;
       const prefix=label.startsWith('**')?2:label.startsWith('\x60')?1:0;
       const next=label.slice(0,prefix)+'中'+label.slice(prefix);
       const changed=wanted.replace('['+label+']'+target,'['+next+']'+expanded);
       row.letter=document.execCommand('insertText',false,'中')&&a.readDraft()===changed;
       row.once=a.undo()&&a.readDraft()===wanted;
       row.undo=a.undo()&&a.readDraft()===start;
       row.redo=a.redo()&&a.readDraft()===wanted;
       await a.setMode('source');row.source=a.readDraft()===wanted;
     }catch(error){row.error=String(error);}
   }
   await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);
   return rows;
  };
  for(const r of await run('('+converted+')()'))rec('delete image bang and type inside '+r.kind+' '+r.label,
    r.did&&r.first&&r.link&&r.letter&&r.once&&r.undo&&r.redo&&r.source,r);
};
