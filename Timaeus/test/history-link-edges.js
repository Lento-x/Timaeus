'use strict';
// The visual position can be reported on either the label or a marker.
// Native input followed by one undo must agree for both representations.
module.exports=async function({run,rec,sendChars}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=async(raw,where)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText(raw,'链接边缘.md',null);e.enter(0);
    const v=e.activeView();v.focus({preventScroll:true});
    const link=v.querySelector('a.mf-link');
    e.updateInlineMarkers(v,[link]);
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
      for(const [where,next] of Object.entries(cases)){
        const raw=sample(token);
        await call(open,raw,where);
        await sendChars('中');
        const r=await call(inspect,raw,sample(next));
        rec('native link edge '+token+' '+where,r.exact&&r.owner&&r.steps===1&&r.undo&&r.redo&&r.saved,r);
      }
    }
  }finally{await call(async()=>{await __app.setMode('live');await __app.openText('收尾。','验收收尾.md',null);});}
};
