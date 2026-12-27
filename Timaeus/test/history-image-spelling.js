'use strict';
// Reopen the editor output so an unescaped pipe cannot silently split a table cell.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),result=[];
    const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    const open=async raw=>{
      await a.setMode('live');await a.openText(raw,'图片标签逐字核对.md',null);e.enter(0);
      const v=e.activeView();v.focus({preventScroll:true});return v;
    };
    const input=(node,from,to,value,view)=>{
      sel.setBaseAndExtent(node,to,node,from);e.syncRichHistoryCaret(view);
      return document.execCommand('insertText',false,value);
    };
    const head='| 栏 | 邻 |\r\n| --- | --- |\r\n',tail=' | 乙 |\r\n';
    try {
      for(const [name,token,table=false,label='r'] of [
        ['full','![a\\Q][r]'],['quoted','![a\\\\Q][r]'],['shortcut','![a\\Q]',false,'a\\Q'],
        ['collapsed','![a\\Q][]',false,'a\\Q'],['direct','![a\\Q]('+gif+' "题名🚣")'],
        ['pipe-direct','![水\\|尺]('+gif+' "舟\\|影")',true],
        ['pipe-reference','![水\\|尺][r]',true],['pipe-target','![水\\|尺][r\\|n]',true,'r|n'],
        ['slash-pipe','![水\\\\\\|尺][r]',true]
      ]){
        try {
          const raw=(table?head+'| 甲'+token+tail:'甲'+token+'尾\r\n')+
            '\r\n['+label+']: '+gif+' "题名🚣"\r\n';
          const changed=raw.replace('甲','新'),v=await open(raw),img=v.querySelector('img');
          if(!img)throw Error('Image did not resolve');
          const alt=img.alt,first=v.querySelector(table?'td':'p').firstChild;
          const typed=input(first,0,1,'新',v)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');const written=a.readDraft(),source=written===changed;
          const again=await open(written),image=again.querySelector('img'),reread=image?.alt===alt;
          const columns=!table||(again.querySelectorAll('td').length===2&&again.querySelectorAll('td')[1].textContent==='乙');
          result.push({name,typed,undo,redo,source,reread,columns});
        }catch(error){result.push({name,error:String(error)});}
      }
      for(const [name,first,from,to,value,want,shown] of [
        ['add-prefix','a\\Q',0,0,'舟','舟a\\Q','舟a\\Q'],
        ['change-after-slash','a\\Q',2,3,'舟','a\\舟','a\\舟'],
        ['add-slash','甲',0,1,'a\\Q','a\\\\Q','a\\Q'],
        ['closing-bracket','a\\Q',2,3,']','a\\\\\\]','a\\]']
      ]){
        try{
          const raw='甲!['+first+'][r]尾\r\n\r\n[r]: '+gif+' "题名🚣"\r\n';
          const changed=raw.replace('!['+first+']','!['+want+']'),v=await open(raw),img=v.querySelector('img');
          e.updateInlineMarkers(v,[img]);const span=e.inlineMarkerGroupFor(img).spans.alt;
          span.focus({preventScroll:true});
          const typed=input(span.firstChild,from,to,value,v)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');const written=a.readDraft(),source=written===changed;
          const again=await open(written),reread=again.querySelector('img')?.alt===shown;
          result.push({name,typed,undo,redo,source,reread});
        }catch(error){result.push({name,error:String(error)});}
      }
      return result;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags} of await run('('+trial+')()'))rec('image spelling '+name,
    !flags.error&&Object.values(flags).every(v=>v===true),flags);
};
