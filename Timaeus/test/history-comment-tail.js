'use strict';

// The closing line contains real prose, even when another comment follows it.
// All drafts, clipboard data and export targets below stay in memory.
module.exports = async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=async (raw,point)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText(raw,'校样.md',null);e.enter(0);
    const v=e.activeView();v.focus({preventScroll:true});
    const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
    let n;
    while((n=w.nextNode())&&!n.data.includes(point)){}
    if(!n)throw Error('missing '+point);
    getSelection().collapse(n,n.data.indexOf(point)+point.length);
    e.syncRichHistoryCaret(v);
    const warn=v.querySelector('.mf-inline-html-raw[data-mf-error]');
    return {exact:a.readDraft()===raw,warning:!!(warn&&warn.offsetWidth&&getComputedStyle(warn,'::before').content!=='none')};
  };
  const inspect=async (raw,want)=>{
    const a=__app,e=a.editor,got=a.readDraft();
    const warning=!!e.activeView()?.querySelector('.mf-inline-html-raw[data-mf-error]');
    let n=0;
    while(n<8&&a.readDraft()!==raw&&a.undo())n++;
    const undo=n>0&&a.readDraft()===raw;
    const redo=Array.from({length:n}).every(()=>a.redo())&&a.readDraft()===want;
    await a.setMode('source');const source=a.readDraft()===want;
    await a.setMode('live');const saved=a.doc.serialize()===want;
    const after=!!a.dom.content.querySelector('.mf-inline-html-raw[data-mf-error]');
    const body=new DOMParser().parseFromString(a.buildExportHtml({}),'text/html').body;
    const prose=body.textContent.includes('正文')&&body.textContent.includes('尾声')&&body.querySelector('a')&&
      !/私稿|保密/.test(body.textContent)&&!body.querySelector('img[alt="藏"]');
    return {exact:got===want,warning,undo,redo,source,saved,after,prose,...(got===want?{}:{got})};
  };
  const first='<!-- 私稿\r\n\r\n校完 --> 正文 [岸](岸.md) ';
  const last='保密 [密](密.md) ![藏](缺.png)';
  const pending='<!-- 备注\r\n'+last;
  const cases=[
    ['closed','<!-- 备注\r\n\r\n'+last+'\r\n收尾 --> [舟](舟.md)','正文','中'],
    ['open',pending,'保密','中'],
    ['finish',pending,'缺.png)',' -->'],
    ['paste',pending,'缺.png)','\r\n尾注 -->'],
    ['enter',pending,'保密','\r\n']
  ];
  try{
    for(const [kind,tail,point,value] of cases)for(const prefix of ['', '> > ','- ','[^注]: ']){
      if(prefix&&(kind==='paste'||kind==='enter'))continue;
      const indent=prefix==='- '?'  ':prefix==='[^注]: '?'    ':prefix;
      const doc=s=>prefix+s.replaceAll('\r\n','\r\n'+indent)+'\r\n\r\n尾声。\r\n';
      const raw=doc(first+tail),want=doc((first+tail).replace(point,point+value));
      const start=await call(open,raw,point);
      if(kind==='paste')await call(text=>{
        const data=new DataTransfer();data.setData('text/plain',text);
        __app.editor.activeView().dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      },value);
      else if(kind==='enter')await sendKey('Enter');
      else await sendChars(value);
      const r=await call(inspect,raw,want);
      const warn=kind==='open'||kind==='enter';
      rec('preserve original and private text after comment '+kind+' '+(prefix||'paragraph'),
        start.exact&&start.warning===(kind!=='closed')&&r.exact&&r.undo&&r.redo&&r.source&&r.saved&&
        r.prose&&r.warning===warn&&r.after===warn,{start,r});
    }
  }finally{await call(()=>__app.setMode('live'));}
};
