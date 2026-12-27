'use strict';
// Exercise the same cell through a nearby edit, local history, source and reopen.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),rows=[],tick='\x60';
    const head='| 名称 | 栏 |\r\n| --- | --- |\r\n| 甲',tail='末 | 乙 |\r\n',ref='\r\n[水|尺]: ./f.md "题名"\r\n\r\n[r]: ./r.md\r\n\r\n[^水|尺]: 尺。\r\n';
    async function open(raw){
      await a.setMode('live');await a.openText(raw,'单元格源文.md',null);e.enter(0);
      const v=e.activeView(); v.focus({preventScroll:true});return v;
    }
    try {
     for(const [name,token,selector] of [
      ['text','水\\|尺'],['strong','**水\\|尺**','strong'],
      ['code',tick+'水\\|尺'+tick,'code'],['math','$水\\|尺$','.katex,.mf-math-inline'],
      ['direct','[水\\|尺](./a.md "水\\|尺")','a.mf-link'],
      ['href','[水](./a\\|b.md)','a.mf-link'],
      ['shortcut','[水\\|尺]','a.mf-link'],
      ['full','[题][水\\|尺]','a.mf-link'],['coll','[水\\|尺][]','a.mf-link'],
      ['fulltext','[水\\|尺][r]','a.mf-link'],['both','[水\\|尺][水\\|尺]','a.mf-link'],
      ['html','<kbd title="水\\|尺">字</kbd>','kbd'],['raw','<cc title="水\\|尺">','.mf-inline-html-raw'],
      ['note','[^水\\|尺]','.mf-fnref'],['comment','<!--水\\|尺-->','.mf-comment'],
      ['auto','<https://test.invalid/a\\|b>','a.mf-link'],['bare text','https://test.invalid/a\\|b'],
      ['formula','$(1 \\| 2)$','.katex,.mf-math-inline'],['multiple','水\\\\\\|尺'],
     ]) {
       const raw=head+token+tail+ref,want=raw.replace('甲','新'),r={name};
       try{
         const v=await open(raw),td=v.querySelector('td'),first=td.firstChild,target=selector&&td.querySelector(selector);
         if(selector&&!target) throw Error('Missing format '+selector);
         if(target?.matches('a.mf-link,img,kbd,.mf-fnref')){
           e.updateInlineMarkers(v,[target]);e.updateInlineMarkers(v,[]);
         }
         sel.setBaseAndExtent(first,1,first,0);e.syncRichHistoryCaret(v);
         const typed=document.execCommand('insertText',false,'新');
         r.exact=typed&&a.readDraft()===want;
         r.undo=a.undo()&&a.readDraft()===raw;
         r.redo=a.redo()&&a.readDraft()===want;
         await a.setMode('source');const written=a.readDraft();
         r.source=written===want;
         if(!r.source)r.got=written.split('\n')[2];
         const again=await open(written),cells=again.querySelectorAll('td');
         r.columns=cells.length===2&&cells[1].textContent==='乙';
       }catch(e){r.error=String(e);}
       rows.push(r);
     }
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
    return rows;
  };
  for(const r of await run('('+trial+')()')){
    rec('escaped table pipe '+r.name,r.exact&&r.undo&&r.redo&&r.source&&r.columns,r);
  }

  // A newly typed pipe and the backslash for an existing table cell are
  // different inputs. Plain paste also rescans the unselected second cell.
  const raw='名 | 右列\r\n:---|---:\r\n前甲乙后 | 旧\\|稿 | 隐藏\r\n短行\r\n';
  const edit=async(raw,mode,chars,written)=>{
    const a=__app,e=a.editor;
    await a.openText(raw,'竖线.md',null);
    e.enter(0,{placeCaret(view){
      const n=view.querySelector('td').firstChild;
      getSelection().setBaseAndExtent(n,3,n,1);
    }});
    const selected=getSelection().toString()==='甲乙';
    e.syncRichHistoryCaret(e.activeView());
    const input=mode==='type'?document.execCommand('insertText',false,chars):
      mode==='plain'?e.pastePlainText(chars):e.pasteMarkdownText(chars);
    const next=raw.replace('甲乙',written);
    const exact=a.readDraft()===next;
    const undo=a.undo()&&a.readDraft()===raw;
    const redo=a.redo()&&a.readDraft()===next;
    const commit=a.commitActiveEdit()&&a.doc.serialize()===next;
    await a.openText(a.doc.serialize(),'重开.md',null);
    const cells=a.dom.content.querySelector('tbody tr')?.cells;
    const shown=mode==='markdown'?chars.replace('\\|','|'):chars;
    const reopen=cells?.length===2&&cells[0].textContent==='前'+shown+'后'&&cells[1].textContent==='旧|稿';
    return {selected,input,exact,undo,redo,commit,reopen};
  };
  for(const mode of ['type','plain','markdown']){
    // In Markdown input the supplied slash is syntax. In literal input
    // the slash itself must remain visible in addition to the pipe.
    const escaped=mode==='markdown'?'\\\\|':'\\\\\\|';
    for(const [chars,written] of [['新|稿','新\\|稿'],['||','\\|\\|'],['\\|',escaped]]){
      const r=await run('('+edit+')(...'+JSON.stringify([raw,mode,chars,written])+')');
      rec('table cell '+mode+' '+chars+' keeps its neighbour and hidden column',Object.values(r).every(Boolean),r);
    }
  }
};
