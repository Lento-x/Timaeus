'use strict';
// All probes use in-memory samples and synthetic DOM input.
module.exports = async function({run,rec}){
  const trial = async () => {
    const a=__app,e=a.editor,sel=getSelection(),z='\u200b',tick='\x60';
    const results=[];
    const open=async raw=>{
      await a.setMode('live');
      await a.openText(raw,'临时字面字符.md',null);
      e.enter(0);
      const v=e.activeView();
      if(!v)throw Error('No active rich view');
      v.focus({preventScroll:true});
      return v;
    };
    try {
      for(const [name,token,selector] of [
        ['code',tick+'水'+z+'尺'+tick,'code'],
        ['code-break',tick+tick+' 水'+z+'\r\n🚣尺 '+tick+tick,'code'],
        ['comment','<!--水'+z+'尺-->','.mf-comment-body'],
        ['raw','<custom title="水'+z+'尺">','.mf-inline-html-raw'],
        ['pair','<kbd title="水'+z+'尺">舟'+z+'影</kbd>','kbd']
      ]){
        try {
          const raw='甲🚣'+token+'尾',changed='乙🚣'+token+'尾',v=await open(raw);
          const target=v.querySelector(selector);
          if(!target)throw Error('Missing literal target');
          if(name==='pair'){
            e.updateInlineMarkers(v,[target]);
            e.updateInlineMarkers(v,[]);
          }
          const first=v.querySelector('p').firstChild;
          sel.setBaseAndExtent(first,1,first,0);e.syncRichHistoryCaret(v);
          const typed=document.execCommand('insertText',false,'乙')&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');
          const source=a.readDraft()===changed;
          results.push({name,typed,undo,redo,source});
        }catch(err){results.push({name,error:String(err)});}
      }
      for(const grapheme of ['🚣','𠮷','e\u0301','👩🏽‍🚀']){
        const name='comment-erase-'+grapheme;
        try {
          const raw='甲<!--岸'+z+grapheme+'-->尾',changed='甲<!--岸'+z+'-->尾';
          const v=await open(raw),c=v.querySelector('.mf-comment');
          e.expandComment(c,{focus:true,silent:true});
          const close=c.querySelector('.mf-comment-close').firstChild;
          sel.collapse(close,0);e.syncRichHistoryCaret(v);
          const handled=!v.dispatchEvent(new KeyboardEvent('keydown',{
            key:'Backspace',code:'Backspace',bubbles:true,cancelable:true
          }));
          const erased=a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          results.push({name,handled,erased,undo,redo});
        }catch(err){results.push({name,error:String(err)});}
      }
      return results;
    } finally {
      await a.setMode('live');
      await a.openText('收尾。','验收收尾.md',null);
    }
  };
  for(const {name,...report} of await run('('+trial+')()')){
    rec('literal character integrity '+name,!report.error&&Object.values(report).every(x=>x===true),report);
  }
};
