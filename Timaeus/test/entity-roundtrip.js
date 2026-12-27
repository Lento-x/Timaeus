'use strict';

module.exports=async function({run,rec}){
  const call=fn=>run('('+fn.toString()+')()');
  const result=await call(()=>{
    const tokens=Object.keys(MF.characterEntities),named=tokens.length;
    const points=new Set([
      ...Array.from({length:512},(_,i)=>i),
      ...Array.from({length:128},(_,i)=>0x2000+i),
      ...Array.from({length:2048},(_,i)=>i*8161%0x110000),
      0xd7ff,0xd800,0xdfff,0xe000,0xfeff,0xffff,0x10000,0x1f6f6,0x10ffff,0x110000,0xffffff
    ]);
    for(const cp of points){
      if(cp<=9999999)tokens.push('&#'+String(cp).padStart(7,'0')+';');
      tokens.push('&#X'+cp.toString(16).toUpperCase().padStart(6,'0')+';');
    }
    const opts={live:true,katex:false};
    const src=tokens.map(raw=>'## A'+raw+'B').join('\n');
    const blocks=MF.lex(src,opts).blocks.filter(x=>x.type==='heading');
    const headings=MF.noteLinks.analyze(src,opts,true).headings;
    // An ordinary text node is the reference. A textarea normalizes CR to LF.
    const oracle=document.createElement('span'),view=document.createElement('div');
    const failures=[];
    for(const [i,raw] of tokens.entries()){
      const md='A'+raw+'B';
      oracle.innerHTML=raw;
      const value=oracle.textContent;
      if(MF.inline.decodeEntity(raw)!==value)failures.push(['value',raw]);
      view.innerHTML='<p class="mf-p">'+MF.inline.render(md,opts)+'</p>';
      const shown='A'+(MF.inline.ENTITY_ZW_RE.test(raw)?raw:value)+'B';
      if(view.textContent!==shown)failures.push(['render',raw]);
      if(MF.viewToMarkdown(view,{hadNewline:false})!==md)failures.push(['source',raw]);
      if(MF.inline.plainText(md,{...opts,forPlainText:true})!==shown)failures.push(['copy',raw]);
      const title=shown.replace(/\s+/g,' ');
      if(!blocks[i]||MF.headingLabel(blocks[i],null,opts).text!==title)failures.push(['label',raw]);
      if(headings[i]?.text!==title)failures.push(['note',raw]);
    }
    return {named,numeric:tokens.length-named,count:failures.length,first:failures.slice(0,5)};
  });
  rec('browser glyphs, Markdown, copy, headings and notes agree on named and numeric references',
    result.named===2125&&result.numeric===5395&&!result.count,result);

  const typed=await call(async()=>{
    const a=__app,e=a.editor;
    const raw='水&#13;岸&#x0D;&#x0a;河&alpha;流&copycat;甲乙。\r\n';
    const next=raw.replace('甲乙','甲中乙');
    await a.setMode('live');
    await a.openText(raw,'字符的写法.md',null);
    e.enter(0,{placeCaret(view){
      const n=view.querySelector('p').lastChild;
      getSelection().collapse(n,n.data.indexOf('甲乙')+1);
    }});
    const type=document.execCommand('insertText',false,'中')&&a.readDraft()===next;
    const back=a.undo()&&a.readDraft()===raw;
    const redo=a.redo()&&a.readDraft()===next;
    const commit=a.commitActiveEdit()&&a.doc.serialize()===next;
    return {type,back,redo,commit};
  });
  rec('typing near a numeric carriage return does not split the paragraph or rewrite the reference',
    Object.values(typed).every(Boolean),typed);
};
