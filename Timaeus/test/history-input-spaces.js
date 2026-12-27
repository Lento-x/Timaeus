'use strict';
// Compare the draft, copy, next key and history. A correct first draft alone
// does not catch Chromium collapsing two ordinary spaces on the next input.
module.exports = async function({run,rec}) {
  const trial=async()=>{
    const a=__app,e=a.editor,s=getSelection(),rows=[],z='\u200b',n='\u00a0';
    await a.setMode('live');
    const open=async(raw,selector='p')=>{
      await a.openText(raw,'字间校样.md',null);e.enter(0);
      const v=e.activeView();v.focus({preventScroll:true});
      return [v,v.querySelector(selector)];
    };
    const paste=(v,text,html)=>{
      const clip=new DataTransfer();clip.setData('text/plain',text);
      if(html)clip.setData('text/html',html);
      v.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
    };
    const type=value=>document.execCommand('insertText',false,value);
    const inspect=async (name,v,raw,want,copy=true)=>{
      const got=a.readDraft(),flat=!v.querySelector('[data-mf-spacing] [data-mf-spacing]');
      type('舟');
      const after=want.replace('乙丙','舟乙丙'),next=a.readDraft()===after;
      let count=0;
      while(count<30&&a.readDraft()!==raw&&a.undo())count++;
      const undo=count>0&&a.readDraft()===raw;
      const redo=Array.from({length:count}).every(()=>a.redo())&&a.readDraft()===after;
      await a.setMode('source');const source=a.readDraft()===after;await a.setMode('live');
      rows.push({name,copy,flat,exact:got===want,next,undo,redo,source,...(got===want?{}:{got,want})});
    };
    for(const [tag,raw] of [['p','甲乙丙。'],['strong','**甲乙丙。**'],['a','[甲乙丙。](舟.md)'],['code','\x60甲乙丙。\x60']]){
      for(const [route,value] of [['paste','  '],['typed','  '+n+z+'  '],['many',z.repeat(18)],['mixed',n.repeat(4)+z+'词'+z+n],
          ['html','水'+z+'尺'+n+'中'],['pad','水尺'],['tab','水\t尺']]){
        const [v,p]=await open(raw,tag);
        s.collapse(p.firstChild,1);e.syncRichHistoryCaret(v);
        if(route==='typed'||route==='many')for(const t of value)type(t);
        else if(route==='mixed')type(value);
        else paste(v,value,route==='html'||route==='pad'?'<span>'+z+value.replace(n,' ').replace(z,'')+z+'</span>':'');
        const r=document.createRange();r.selectNodeContents(p);
        const clip=e.extractCleanSelection(r);
        const copy=clip.text==='甲'+value+'乙丙。'&&!clip.html.includes('data-mf-spacing');
        await inspect(tag+' '+route,v,raw,raw.replace('甲','甲'+value),copy);
      }
    }
    for(const token of [n,z,'  ','&nbsp;','&#8203;','\\*']){
      const raw='甲'+token+'乙丙。';
      const [v,p]=await open(raw);
      s.collapse(p.lastChild,0);e.syncRichHistoryCaret(v);
      type(z+'中'+n);
      await inspect('after '+JSON.stringify(token),v,raw,raw.replace('乙',z+'中'+n+'乙'));
    }
    for(const [name,prefix,split] of [['plain','','\n\n'],['quote','> ','  \n> '],['task','- [ ] ','  \n  '],['note','[^z]: ','  \n    ']]){
      const raw=prefix+'甲乙丙。';
      const [v,p]=await open(raw);
      const first=[...p.childNodes].find(n=>n.nodeType===3);
      s.collapse(first,1);e.syncRichHistoryCaret(v);
      paste(v,'水'+z+'尺\r\n轻'+n+'舟');
      await inspect('multiline '+name,v,raw,raw.replace('甲','甲水'+z+'尺'+split+'轻'+n+'舟'));
    }
    const raw='| 栏 |\r\n| --- |\r\n| 甲反选乙丙。 |\r\n';
    const [v,p]=await open(raw,'td');
    s.setBaseAndExtent(p.firstChild,3,p.firstChild,1);e.syncRichHistoryCaret(v);
    paste(v,z+'中'+n);
    await inspect('reverse cell',v,raw,raw.replace('反选',z+'中'+n));
    return rows;
  };
  const results=await run('('+trial+')()');
  for(const r of results)rec('authored whitespace '+r.name,
    r.copy&&r.flat&&r.exact&&r.next&&r.undo&&r.redo&&r.source,r);
};
