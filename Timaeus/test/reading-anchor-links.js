'use strict';
// Isolated desktop fixture. The HTML is captured before the native file dialog.
module.exports=async function({run,rec,win,wait}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const before=await call(()=>[__app.settings.noteLinks,__app.settings.footnotes]);
  const open=async(enabled)=>{
    const a=__app;
    await a.setMode('live');
    a.settings.noteLinks=enabled;a.settings.footnotes=true;a.syncAssociations();
    const raw=['# 引言','读[甲](#fn-x) [乙](#fnref-x) [丙](#fn-x-1) [丁](#h-99999)。',
      '第一次[^x]。','第二次[^x]。','# fn-x','# fnref-x','# fn-x','# fn-x-1','# H-99999','[^x]: 这是注释。'].join('\n\n');
    await a.openText(raw,'章节与脚注.md',null);
    const scroll=a.virt.scrollToIndex;
    const seen=[];
    a.virt.scrollToIndex=function(idx,...args){seen.push(idx);return scroll.call(this,idx,...args);};
    window._anchorCheck={raw,scroll,seen};
    return {headings:[1,2,enabled?3:4,5].map(i=>a.outline[i].idx),
      footnote:a.blocks.findIndex(b=>b.type==='footnote')};
  };
  const exported=async()=>{
    const a=__app,original=PF.export;
    let html;
    const capture=async(_,text)=>{html=text;return {name:'样稿.html'};};
    try{
      PF.export=capture;
      if(PF.export!==capture)throw Error('Cannot isolate export');
      await a.exportHtml();
    }finally{PF.export=original;}
    const doc=new DOMParser().parseFromString(html,'text/html');
    const targets=selector=>[...doc.querySelectorAll(selector)].map(el=>{
      const id=decodeURIComponent(el.getAttribute('href').slice(1));
      return doc.getElementById(id)?.id||null;
    });
    return {links:targets('a.mf-link'),refs:targets('.mf-fnref a'),returns:targets('.mf-returns a'),
      unchanged:a.doc.serialize()===_anchorCheck.raw&&!a.dirty};
  };
  const click=async(selector,index,control=true)=>{
    const where=await call((selector,index)=>{
      const a=__app;
      const label=selector==='a.mf-link'?'读[甲]':selector==='.mf-fn-back'?'[^x]:':'第二次';
      const idx=a.blocks.findIndex((_,i)=>a.doc.searchTextAt(i)?.startsWith(label));
      const block=a.virt.scrollToIndex(idx,'center');
      const node=block?.querySelectorAll(selector)[index];
      if(!node)return null;
      node.scrollIntoView({block:'nearest'});
      const b=node.getBoundingClientRect();
      _anchorCheck.seen.length=0;
      return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};
    },selector,index);
    if(!where)return -2;
    for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...where,modifiers:control?['control']:[],button:'left',clickCount:1});
    await wait(110);
    return call(()=>_anchorCheck.seen.at(-1)??-1);
  };
  try{
    for(const enabled of [true,false]){
      const where=await call(open,enabled);
      await wait(115);
      const ids=await call(idx=>idx.map(i=>'h-'+__app.doc.getBlock(i).id),where.headings);
      const rows=[];
      for(let i=0;i<4;i++)rows.push(await click('a.mf-link',i));
      rec('Ctrl+click on authored heading names '+enabled,JSON.stringify(rows)===JSON.stringify(where.headings),{rows,where});
      const trail=await call(()=>__app._trail.length);
      const definition=await click('.mf-fnref a',0);
      const from=await call(()=>__app._trail.at(-1)?.target);
      const back=await click('.mf-fn-back',0,false);
      const restored=await call(()=>({raw:__app.readDraft()===_anchorCheck.raw,count:__app._trail.length,
        current:__app.doc.undoStack.length,dirty:__app.dirty}));
      rec('real footnotes still reach the definition '+enabled,from==='fn-x'&&definition===where.footnote&&back!==-2&&restored.count===trail&&restored.raw&&!restored.dirty&&restored.current===0,
        {definition,trail,from,back,where,restored});
      for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Left',modifiers:['alt']});
      await wait(100);
      const count=await call(()=>__app._trail.length);
      rec('Alt+Left in an untitled draft '+enabled,trail===4&&count===3,{trail,count});
      const html=await call(exported);
      rec('export disambiguates headings, two references and two return links '+enabled,
        html.unchanged&&JSON.stringify(html.links)===JSON.stringify(ids)&&html.refs.join()==='fn-x,fn-x'&&
        html.returns.join()==='fnref-x,fnref:2:x',{html,ids});
      if(enabled){
        const moved=await call(async()=>{
          const a=__app;
          await a.setMode('source');
          const cm=a.sourcePane.cm;
          cm.focus();
          cm.setSelection({line:4,ch:3},{line:4,ch:1});
          const ok=await a.notes.navigation.go({fragment:'fn-x-1'});
          return {ok,line:cm.getCursor().line};
        });
        for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Left',modifiers:['alt']});
        await wait(100);
        const returned=await call(()=>{
          const a=__app,cm=a.sourcePane.cm;
          return {from:cm.getCursor('anchor'),to:cm.getCursor('head'),active:cm.hasFocus(),same:a.readDraft()===_anchorCheck.raw};
        });
        rec('unnamed source navigation returns to the original reverse selection',
          moved.ok&&moved.line===12&&returned.active&&returned.same&&returned.from.line===4&&returned.from.ch===3&&
          returned.to.line===4&&returned.to.ch===1,{moved,returned});
        await call(()=>__app.setMode('live'));
      }
      await call(()=>{__app.virt.scrollToIndex=_anchorCheck.scroll;delete window._anchorCheck;});
    }
  }finally{
    await call(async([notes,footnotes])=>{
      if(window._anchorCheck){__app.virt.scrollToIndex=_anchorCheck.scroll;delete window._anchorCheck;}
      const a=__app;a.settings.noteLinks=notes;a.settings.footnotes=footnotes;a.syncAssociations();
      await a.openText('收尾。','试读收尾.md',null);
    },before);
  }
};
