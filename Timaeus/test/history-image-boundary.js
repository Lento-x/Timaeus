'use strict';
// Check the actual image, surrounding link and table cells again after editing.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),result=[];
    const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    const head='| 栏 | 邻 |\r\n| --- | --- |\r\n';
    const defs='\r\n\r\n[r]: '+gif+' "题名🚣"\r\n[o]: outer.md\r\n';
    const open=async raw=>{
      await a.setMode('live');await a.openText(raw,'图片方括号核验.md',null);e.enter(0);
      const view=e.activeView();view.focus({preventScroll:true});return view;
    };
    const input=(node,from,to,value,view)=>{
      sel.setBaseAndExtent(node,to,node,from);e.syncRichHistoryCaret(view);
      return document.execCommand('insertText',false,value);
    };
    const doc=(token,table)=>(table?head+'| 甲'+token+'尾 | 乙 |':'甲'+token+'尾')+defs;
    const direct='('+gif+' "题名🚣")';
    const check=(view,alt,outer,table,unresolved,title='题名🚣')=>{
      const images=view.querySelectorAll('img'),links=view.querySelectorAll('a.mf-link'),image=images[0];
      if(table&&(view.querySelectorAll('td').length!==2||view.querySelectorAll('td')[1].textContent!=='乙'))return false;
      if(unresolved)return images.length===0&&links.length===0&&view.querySelector('[data-mf-ref-literal]')?.textContent===unresolved;
      if(images.length!==1||image.alt!==alt||image.getAttribute('src')!==gif||image.getAttribute('title')!==title)return false;
      return outer?links.length===1&&links[0].contains(image)&&links[0].getAttribute('href')?.endsWith('outer.md'):links.length===0;
    };
    const wrap=(inner,outer)=>outer?'['+inner+']'+outer:inner;
    try {
      const nested='舟 ](other) 影',inner='[尺](x "'+nested+'")';
      const samples=[
        ['ref','a\\](other)','a](other)','[r]'],
        ['direct','a\\](other)','a](other)',direct],
        ['literal-slash','a\\\\\\](other)','a\\](other)',direct],
        ['ref-direct','a\\](other)','a](other)','[r]','(outer.md)',true],
        ['direct-ref','a\\](other)','a](other)',direct,'[o]',true],
        ['ref-ref','a\\](other)','a](other)','[r]','[o]'],
        ['direct-direct','a\\](other)','a](other)',direct,'(outer.md)'],
        ['alt-inner-link','舟 [尺](other)','舟 [尺](other)',direct,'[o]'],
        ['alt-inner-image','舟 ![尺](other)','舟 ![尺](other)','[r]','(outer.md)',true],
        ['unknown','a\\](other)',null,'[missing]','',true,true],
        ['unknown-outer','a\\](other)',null,'[r]','[missing]',false,true],
        ['wrapped-slash','a\\','a\\',direct,'(outer.md)']
      ];
      for(const table of [false,true]){
        const where=table?'-table':'-body';
        samples.push(['title-in-wrapped-image'+where,'x','x','('+gif+' "'+nested+'")','[o]',table,false,nested]);
        for(const [key,label] of [
          ['title-in-link','图 '+inner],['title-in-image','图 !'+inner],
          ['pairs','图 [第一卷[序]](other)'],['inline-code','图 \x60](other)\x60 尾'],
          ['inline-html','图 <span title="](other)">尾</span>'],['inline-math','图 $](other)$']
        ])samples.push([key+where,label,label,table?'[r]':direct,'(outer.md)',table]);
      }
      for(const [name,label,shown,target,outer='',table=false,unresolved=false,title] of samples){
        try {
          const token=wrap('!['+label+']'+target,outer),raw=doc(token,table),v=await open(raw);
          const first=check(v,shown,outer,table,unresolved&&token,title);
          const changed=raw.replace('甲','新'),node=v.querySelector(table?'td':'p').firstChild;
          const typed=input(node,0,1,'新',v)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw,redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');const saved=a.readDraft(),source=saved===changed;
          const again=await open(saved),reread=check(again,shown,outer,table,unresolved&&token,title);
          result.push({name,first,typed,undo,redo,source,reread});
        }catch(error){result.push({name,error:String(error)});}
      }
      for(const [name,target,outer,table] of [
        ['edit-ref','[r]','',false],['edit-direct',direct,'',true],
        ['edit-direct-ref',direct,'[o]',false],['edit-ref-direct','[r]','(outer.md)',true]
      ]){
        try {
          const token=wrap('![图]'+target,outer),raw=doc(token,table),v=await open(raw);
          const image=v.querySelector('img');e.updateInlineMarkers(v,[image]);
          const span=e.inlineMarkerGroupFor(image).spans.alt;span.focus({preventScroll:true});
          const changed=raw.replace('![图]','![a\\](other)]');
          const typed=input(span.firstChild,0,1,'a](other)',v)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw,redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');const saved=a.readDraft(),source=saved===changed;
          const again=await open(saved),reread=check(again,'a](other)',outer,table,false);
          result.push({name,typed,undo,redo,source,reread});
        }catch(error){result.push({name,error:String(error)});}
      }
      return result;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags} of await run('('+trial+')()'))rec('image bracket '+name,
    !flags.error&&Object.values(flags).every(v=>v===true),flags);
};
