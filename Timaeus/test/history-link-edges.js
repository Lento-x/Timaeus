'use strict';
// The visual position can be reported on either the label or a marker.
// Native input followed by one undo must agree for both representations.
module.exports=async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=async(raw,where)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText(raw,'链接边缘.md',null);e.enter(0);
    const v=e.activeView();v.focus({preventScroll:true});
    const link=v.querySelector('a.mf-link');
    e.updateInlineMarkers(v,[link]);
    if (where==='label' || where==='object') {
      const sel=getSelection();
      if(where==='object'){
        const range=document.createRange();
        range.selectNode(link);sel.removeAllRanges();sel.addRange(range);
      }else{
        const [start,end]=link.querySelectorAll('strong');
        sel.setBaseAndExtent(end.firstChild,1,start.firstChild,0);
      }
      e.syncRichHistoryCaret(v);
      return;
    }
    const {spans}=e.inlineMarkerGroupFor(link);
    const node=where==='outside-left'?spans.open.previousSibling:
      where==='outside-right'?spans.close.nextSibling:
      where.includes('-')?spans[where.split('-')[0]]?.firstChild:link.firstChild;
    if(!node)throw Error('Missing label or marker '+where);
    const end=where.endsWith('after')||where==='end'||where==='outside-left';
    getSelection().collapse(node,end?node.length:0);e.syncRichHistoryCaret(v);
  };
  const inspect=(raw,want)=>{
    const a=__app,e=a.editor;
    const got=a.readDraft(),link=e.activeView().querySelector('a.mf-link');
    const owner=!!link,steps=e._draftHistory.pos;
    const undo=a.undo()&&a.readDraft()===raw;
    const redo=a.redo()&&a.readDraft()===want;
    const saved=a.commitActiveEdit()&&a.doc.serialize()===want;
    return {owner,steps,exact:got===want,undo,redo,saved,...(got===want?{}:{got})};
  };
  const sample=body=>'前'+body+'后\r\n\r\n[甲]: ./舟.md\r\n[尺]: ./舟.md\r\n';
  try{
    for(const token of ['[甲](./舟.md)','[甲][尺]','[甲]','[甲][]']){
      const direct=token.includes('('),full=token==='[甲][尺]';
      const tail=direct?'(./舟.md)':full?'[尺]':'[甲]';
      const cases={
        start:'[中甲]'+tail,end:'[甲中]'+tail,
        'open-before':'中'+token,'open-after':'[中甲]'+tail,
        'outside-left':'中'+token,'outside-right':token+'中',
        'close-before':direct?'[甲](./舟.md中)':full?'[甲][尺中]':'[甲中]'+tail,
        'close-after':token+'中'
      };
      if(direct||full){
        cases['sep-before']='[甲中]'+tail;
        cases['sep-after']=direct?'[甲](中./舟.md)':'[甲][中尺]';
      }
      for(const bracket of ['[',']']){
        await call(open,sample(token),'start');
        await sendChars(bracket);
        const protectedText=sample('[\\'+bracket+'甲]'+tail);
        const {visible,first}=await call(async expected=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const a=__app,e=a.editor,v=e.activeView(),slash=v.querySelector('a .mf-delimiter-escape');
          const first=a.readDraft();
          const visible=first===expected && slash?.textContent==='\\';
          if(visible){getSelection().collapse(slash.firstChild,1);e.syncRichHistoryCaret(v);}
          return {visible,first};
        },protectedText);
        if(visible)await sendKey('Backspace');
        const r=await call((before,want)=>{
          const a=__app;
          const edit=a.readDraft()===want;
          const undo=!!a.undo() && a.readDraft()===before;
          const redo=!!a.redo() && a.readDraft()===want;
          return {edit,undo,redo};
        },protectedText,sample('['+bracket+'甲]'+tail));
        rec('editable bracket escape '+token+' '+bracket,visible&&r.edit&&r.undo&&r.redo,{visible,first,...r});
      }
      await call(open,sample(token),'start');
      await sendChars('[尺]中');
      const pair=await call(want=>{
        const a=__app,v=a.editor.activeView();
        const got=a.readDraft(),plain=!v.querySelector('a .mf-escape');
        const saved=!!a.commitActiveEdit() && a.doc.serialize()===want;
        return {got,want,plain,saved};
      },sample('[[尺]中甲]'+tail));
      rec('paired literal keeps link destination '+token,pair.plain&&pair.got===pair.want&&pair.saved,pair);
      for(const [where,next] of Object.entries(cases)){
        const raw=sample(token);
        await call(open,raw,where);
        await sendChars('中');
        const r=await call(inspect,raw,sample(next));
        rec('native link edge '+token+' '+where,r.exact&&r.owner&&r.steps===1&&r.undo&&r.redo&&r.saved,r);
      }
    }
    for(const [prefix,gap] of [['','\n\n'],['> ','\n>\n> '],['- ','\n- '],['[^尺]: ','\n\n    ']]){
      for(const [where,left,right,label='点我'] of [['start','','[点我](x)'],['end','[点我](x)',''],
          ['reverse','','[我](x)'],['label','','[](x)','**甲**乙**丙**'],['object','','','**甲**乙**丙**']]){
        const raw=prefix+'前['+label+'](x)后[](z)';
        const want=prefix+'前'+left+gap+right+'后[](z)';
        await call(open,raw,where);
        if(where==='reverse')await call(()=>{
          const e=__app.editor,v=e.activeView(),n=v.querySelector('a.mf-link').firstChild;
          getSelection().setBaseAndExtent(n,1,n,0);e.syncRichHistoryCaret(v);
        });
        await sendKey('Enter');
        await sendChars('中');
        const r=await call((raw,want,typed)=>{
          const a=__app,next=a.readDraft()===typed&&a.undo(),got=a.readDraft();
          const undo=!!a.undo()&&a.readDraft()===raw,redo=!!a.redo()&&a.readDraft()===want;
          const saved=!!a.commitActiveEdit()&&a.doc.serialize()===want;
          return {got,next,undo,redo,saved};
        },raw,want,prefix+'前'+left+gap+'中'+right+'后[](z)');
        rec('link split '+JSON.stringify(prefix)+' '+where,r.next&&r.got===want&&r.undo&&r.redo&&r.saved,{...r,want});
      }
    }
  }finally{await call(async()=>{await __app.setMode('live');await __app.openText('收尾。','验收收尾.md',null);});}
};
