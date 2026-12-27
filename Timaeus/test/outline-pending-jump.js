'use strict';

module.exports=async function({run,rec}){
  const results=await run('('+(async()=>{
    const a=__app;
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const settle=async()=>{
      const limit=performance.now()+2000;
      do{await frame();}while(a._olT && performance.now()<limit);
      if(a._olT)throw Error('Outline did not settle');
    };
    const chapter=i=>'## 同名\n\n序言。\n\n#### 附录\n\n第'+i+'回。\n\n';
    const text=keys=>Array.from(keys,chapter).join('');
    const tail='# 尾声\n',out=[];
    for(const mode of ['live','source'])for(const action of ['enter','child','ambiguous']){
      const before=action==='ambiguous'?'甲甲乙':'甲乙丙', after=action==='ambiguous'?'乙甲甲':'丙甲乙';
      await a.openText(text(before)+tail,'旧大纲跳转.md',null);
      await a.setMode(mode);
      a.showSidebarTab('outline'); await settle();
      const v=a._outlineView, filter=a.dom.outlineFilter;
      const child=action==='child';
      filter.value=child?'附录':'同名';
      filter.dispatchEvent(new Event('input'));
      filter.focus();
      const slot=child?1:0, item=v.rows[slot];
      const button=v.buttons.get(item.id);
      if(child)v.focusRow(slot);
      const end=a.outline.at(-1).idx;
      a.mergeBlocks(0,end-1,text(after));
      const pending=!!a._olT,connected=button.isConnected;
      if(child)button.click();
      else filter.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      const index=mode==='source'?a.doc.sourceLines.indexAt(a.sourcePane.cm.getCursor().line):a.editor.editing;
      const body=a.doc.getBlock(index+(child?2:6));
      const target=body && MF.blockText(a.doc.li,body).trim();
      const arrived=action==='ambiguous'?a._trail.length===0:
        a._trail.length===1 && target==='第'+before[slot]+'回。';
      await settle();
      const retained=mode==='source'?a.sourcePane.cm.hasFocus() : action==='ambiguous'?
        !a.editor.isEditing():a.editor.editing===index && document.activeElement===a.editor.activeView();
      const intact=a.readDraft()===text(after)+tail;
      a.commitActiveEdit();
      const undo=!!a.undo() && a.readDraft()===text(before)+tail;
      await settle();
      out.push({mode,action,pending,connected,index,target,arrived,retained,intact,undo});
    }
    await a.setMode('live');
    return out;
  }).toString()+')()');
  for(const r of results)rec('old outline before refresh: '+r.mode+' '+r.action,
    r.pending && r.connected && r.arrived && r.retained && r.intact && r.undo,r);
};
