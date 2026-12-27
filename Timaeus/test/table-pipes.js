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
};
