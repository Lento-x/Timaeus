'use strict';
const {clipboard}=require('electron');

module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=(raw='甲乙 **轻舟**')=>call(async raw=>{
    const a=__app,e=a.editor;
    a.setMode('live');await a.openText(raw,'轻舟.md',null);
    e.enter(0);
    const p=e.activeView()?.querySelector('p');
    if(p)getSelection().collapse(p.firstChild,1);
  },raw);
  const copy=async(action='keys')=>{
    clipboard.writeText('空白测试');
    if(action==='keys')await sendKey('C',['control','shift']);
    else if(action==='rich')await sendKey('C',['control']);
    else await call(k=>__app.dispatch(k),action);
    await wait(65);
    return {value:clipboard.readText().replaceAll('\r\n','\n'),rich:!!clipboard.readHTML()};
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection();
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),dirty:a.dirty,editing:e.editing,pos:s.focusOffset,
      anchor:s.anchorOffset,selection:s.toString(),undo:a.doc.undoStack.length};
  });
  await open();await sendChars('中');
  const before=await state(),draft=await copy(),after=await state();
  rec('Ctrl+Shift+C includes newly typed text without committing or moving the caret',
    draft.value==='甲中乙 **轻舟**'&&!draft.rich&&JSON.stringify(before)===JSON.stringify(after),{draft,before,after});
  await sendKey('Z',['control']);
  rec('one undo after copying the current block only undoes typing',(await state()).raw==='甲乙 **轻舟**');
  await open();
  await call(()=>{
    const e=__app.editor,s=getSelection(),text=Array.from(e.activeView().querySelector('strong').childNodes).find(n=>n.data==='轻舟');
    s.setBaseAndExtent(text,2,text,0);
  });
  const selected=await state(),markdown=await copy(),rich=await copy('rich'),plain=await copy('copyPlain'),kept=await state();
  rec('one reverse selection copies Markdown, rich and plain forms without moving',
    markdown.value==='**轻舟**'&&!markdown.rich&&rich.value==='轻舟'&&rich.rich&&
    plain.value==='轻舟'&&!plain.rich&&selected.anchor>selected.pos&&JSON.stringify(selected)===JSON.stringify(kept),
    {markdown,rich,plain,selected,kept});
  await sendChars('中');
  const typed=await state();
  rec('type immediately after plain copy replaces the original selection',typed.raw==='甲乙 **中**',typed);
  for(const [kind,raw] of [['code','~~~txt\n轻舟已过\n~~~\n'],['math','$$\n轻舟已过\n$$\n'],['html','<div>轻舟已过</div>\n']]){
    await open(raw);
    const control=await call(()=>{
      const field=document.activeElement;
      if(!field.matches('textarea'))return field.className;
      const at=field.value.indexOf('轻舟');field.setSelectionRange(at,at+2,'backward');return at>=0;
    });
    const snippet=await copy(),plain=await copy('copyPlain');
    const back=await call(()=>document.activeElement.selectionDirection==='backward');
    rec(kind+' active control takes priority over the hidden Markdown field and preview',
      control===true&&snippet.value==='轻舟'&&plain.value==='轻舟'&&back,{snippet,plain,control,back});
    await sendChars('中');
    const typed=await state();
    rec(kind+' next character remains inside the object',typed.raw===raw.replace('轻舟','中'),typed);
  }
  await call(async()=>{
    const a=__app;await a.openText('甲乙 **轻舟**','轻舟.md',null);a.setMode('source');
    const cm=a.sourcePane.cm;cm.focus();cm.setSelection({line:0,ch:9},{line:0,ch:3});
  });
  const source=await copy('copyPlain');
  rec('source mode plain copy takes the selected source literally',source.value==='**轻舟**'&&!source.rich,source);
  await call(()=>__app.setMode('live'));
  await open();
  const failed=await call(async()=>{
    const a=__app,c=navigator.clipboard;
    Object.defineProperty(c,'writeText',{configurable:true,value:async()=>{throw new Error('模拟剪贴板忙')}});
    try{return {ok:!!await a.dispatch('copyMarkdown'),msg:a.dom.toast.textContent,dirty:a.dirty}}
    finally{delete c.writeText}
  });
  rec('clipboard refusal does not claim success or change manuscript',!failed.ok&&!failed.dirty&&/未能复制|操作未完成/.test(failed.msg),failed);
  const code=await call(async()=>{
    const a=__app,c=navigator.clipboard;
    await a.openText('~~~txt\n轻舟\n~~~\n','轻舟.md',null);
    const button=a.dom.content.querySelector('[data-copy]');
    Object.defineProperty(c,'writeText',{configurable:true,value:async()=>{throw new Error('占用')}});
    try{
      button.click();await new Promise(r=>requestAnimationFrame(r));
      return {label:button.textContent,msg:a.dom.toast.textContent,clean:!a.dirty};
    }finally{delete c.writeText}
  });
  rec('code button refuses failed writes too',code.clean&&code.label==='复制'&&code.msg.includes('未能复制'),code);
  const long='甲乙 **轻舟**。\r\n\r\n'.repeat(600)+'完。';
  await call(async raw=>{
    const a=__app;await a.openText(raw,'摘录.md',null);a.editor.selectDocument();
  },long);
  const all=await copy('copyPlain'),original=await copy();
  const untouched=await call(raw=>!__app.dirty&&!!__app.editor.activeDocSelectionBounds()&&__app.doc.serialize()===raw,long);
  rec('copy plain and Markdown from unmounted blocks, original selection remains intact',
    !all.rich&&!original.rich&&untouched&&original.value===long.replaceAll('\r\n','\n')&&
    !all.value.includes('*')&&(all.value.match(/甲乙 轻舟。/g)||[]).length===600&&all.value.endsWith('完。'),
    {untouched,chars:all.value.length,tail:all.value.slice(-20),original:original.value.length});
  await call(()=>__app.editor.clearDocSelection(true));
};
