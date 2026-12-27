'use strict';
// All sources are synthetic and the copied payload stays in memory.
module.exports = async function({run,rec}) {
  const trial = async () => {
    const a=__app,e=a.editor,sel=getSelection(),z='\u200b';
    const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    const cases=[
      ['paragraph','甲🚣水'+z+z+'尺尾','p','甲🚣水'+z+z+'尺尾'],
      ['link','甲🚣[水'+z+'尺](./r'+z+'.md "舟'+z+'影")尾','p','甲🚣水'+z+'尺尾'],
      ['image','甲🚣![水'+z+'尺]('+gif+' "舟'+z+'影")尾','p','甲🚣水'+z+'尺尾'],
      ['footnote','甲🚣[^[舟'+z+'影]尾\r\n\r\n[^[舟'+z+'影]: 注','p','甲🚣[舟'+z+'影尾'],
      ['table','| 列 | 邻列 |\r\n| --- | --- |\r\n| 甲🚣[水'+z+'尺](./r.md)尾 | 乙 |\r\n','td','甲🚣水'+z+'尺尾'],
      ['definition','  [^水'+z+'尺]: \t甲🚣水'+z+'尺尾\r\n\r\n    乙。','p','甲🚣水'+z+'尺尾']
    ];
    const results=[];
    const open=async raw=>{
      await a.setMode('live');
      await a.openText(raw,'临时零宽核对.md',null);
      e.enter(0);
      const view=e.activeView();
      if(!view)throw Error('No active rich view');
      view.focus({preventScroll:true});
      return view;
    };
    try {
      for(const [name,raw,selector,wanted] of cases){
        try {
          const view=await open(raw),p=view.querySelector(selector),range=document.createRange();
          range.selectNodeContents(p);
          const payload=e.extractCleanSelection(range),copy=payload.text===wanted&&!payload.html.includes('data-mf-spacing');
          const first=p.firstChild;
          if(first?.nodeType!==3||first.data[0]!=='甲')throw Error('Missing leading character');
          const last=p.lastChild,offset=MF.editContent.charOffsetAtPoint(p,last,last.length);
          const count=offset===wanted.length;
          const ref=p.querySelector('.mf-fnref'),id=!ref||e.getFootnoteId(ref)==='[舟'+z+'影';
          sel.setBaseAndExtent(first,1,first,0);
          e.syncRichHistoryCaret(view);
          const command=document.execCommand('insertText',false,'乙');
          const changed=raw.replace('甲','乙');
          const typed=command&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const reversed=sel.anchorNode===sel.focusNode&&sel.anchorOffset===1&&sel.focusOffset===0&&sel.toString()==='甲';
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');
          const source=a.readDraft()===changed&&a.undo()&&a.readDraft()===raw&&a.redo()&&a.readDraft()===changed;
          results.push({name,copy,count,id,typed,undo,reversed,redo,source});
        } catch(error){results.push({name,error:String(error)});}
      }
      for(const [name,raw,selector,role,from,to] of [
        ['link-field','甲[水'+z+'尺](./r'+z+'.md "舟'+z+'影")尾','a.mf-link','url','r','s'],
        ['image-field','甲![水'+z+'尺]('+gif+' "舟'+z+'影")尾','img','alt','水','河']
      ]){
        try {
          const view=await open(raw),owner=view.querySelector(selector);
          if(!e.inlineMarkerGroupFor(owner))e.createInlineMarkers(owner);
          const group=e.inlineMarkerGroupFor(owner),span=group.spans[role];
          const enter=a.readDraft()===raw,first=span.firstChild,at=first.data.indexOf(from);
          if(at<0)throw Error('Missing marker source');
          span.focus({preventScroll:true});
          sel.setBaseAndExtent(first,at+1,first,at);e.syncRichHistoryCaret(view);
          const changed=raw.replace(from,to);
          const typed=document.execCommand('insertText',false,to)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          results.push({name,enter,typed,undo,redo});
        } catch(error){results.push({name,error:String(error)});}
      }
      return results;
    } finally {
      await a.setMode('live');
      await a.openText('收尾。','验收收尾.md',null);
    }
  };
  const results=await run('('+trial+')()');
  for(const {name,...report} of results)rec('authored spacing and footnote label '+name,
    !report.error && Object.values(report).every(v=>v===true),report);
};
