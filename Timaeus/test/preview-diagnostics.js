'use strict';

module.exports=async function({run,rec,sendKey,sendChars,wait,shot}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw='~~~mermaid\r\nflowchart LR\r\nA[轻舟] --> B[江陵]\r\n~~~\r\n';
  const inspect=()=>call(()=>{
    const a=__app,e=a.editor,box=a.dom.content.querySelector('.mf-mermaid'),field=e.editTarget()?.el.querySelector('.mf-code-area');
    return {svg:box?.querySelector('svg')?.textContent.slice(-80),error:box?.querySelector('.mf-diagram-error')?.textContent||'',
      bad:field?.getAttribute('aria-invalid'),desc:field?.getAttribute('aria-describedby'),
      focused:!!field&&document.activeElement===field,at:field?.selectionStart,clean:!a.dirty,
      text:a.doc.serializeDraft(e.snapshotEdit())};
  });
  const settle=async ready=>{
    for(let i=0;i<42;i++){
      const s=await inspect();if(ready(s))return s;
      await wait(50);
    }
    return inspect();
  };
  await call(async raw=>{
    const a=__app;a.setMode('live');await a.openText(raw,'轻舟图.md',null);
    const render=MF.renderDiagram;
    window.restoreDiagram=()=>{MF.renderDiagram=render;delete window.restoreDiagram};
    MF.renderDiagram=async(...args)=>{
      if(window.deferDiagram){
        delete window.deferDiagram;
        return new Promise(resolve=>{window.oldDiagram=()=>resolve('<svg>旧预览</svg>')});
      }
      try{return await render(...args)}
      catch(error){
        window.lastMermaidError={message:String(error.message).slice(0,120),line:error.hash?.loc?.first_line};throw error;
      }
    };
  },raw);
  try{
    const start=await settle(s=>s.svg);
    rec('diagram initial preview',start.svg?.includes('江陵')&&start.text===raw&&start.clean,start);
    await call(()=>{
      const a=__app;a.editor.enter(0);const field=document.activeElement;
      field.setSelectionRange(field.value.length,field.value.length);
    });
    await sendKey('Backspace');
    const broken=await settle(s=>s.error);
    const detail=await run('window.lastMermaidError');
    if(shot){await wait(160);await shot('diagram-broken')}
    rec('incomplete second line cannot leave a successful old diagram on screen',
      broken.text===raw.replace('陵]','陵')&&!broken.svg&&/第 2 行/.test(broken.error)&&broken.focused&&
      broken.bad==='true'&&broken.desc,{broken,detail});
    await sendChars('中');
    const typed=await inspect();
    rec('typing after error remains in the active diagram',typed.text===raw.replace('陵]','陵中')&&typed.focused,typed);
    await sendChars(']');
    const ok=await settle(s=>s.svg?.includes('江陵中'));
    if(shot){await wait(120);await shot('diagram-corrected')}
    rec('correction replaces the diagnostic and leaves the fence and line endings alone',
      ok.text===raw.replace('陵]','陵中]')&&!ok.error&&ok.bad!=='true'&&!ok.desc&&ok.svg?.includes('江陵中')&&ok.focused,ok);
    await sendKey('Z',['control']);
    const undo=await settle(s=>s.error);
    await sendKey('Y',['control']);
    const redo=await settle(s=>s.svg?.includes('江陵中'));
    rec('undo and redo rebuild the matching error and diagram',!!undo.error&&!undo.svg&&undo.focused&&
      !redo.error&&redo.svg?.includes('江陵中')&&redo.text===ok.text&&redo.focused,{undo,redo});
    await run('window.deferDiagram=true');
    await sendKey('Backspace');
    for(let i=0;i<42&&!await run('!!window.oldDiagram');i++)await wait(50);
    await sendChars('舟');
    const recent=await settle(s=>s.error);
    const released=await call(()=>{
      if(!window.oldDiagram)return false;
      window.oldDiagram();delete window.oldDiagram;return true;
    });
    await wait(100);
    const kept=await inspect();
    rec('late diagram cannot overwrite a newer invalid draft',
      released&&!!recent.error&&!kept.svg&&kept.error===recent.error&&kept.text===recent.text&&kept.focused,kept);
    await call(async raw=>{
      const a=__app;await a.openText(raw,'轻舟图.md',null);
    },raw.replace('陵]','陵'));
    const read=await settle(s=>s.error);
    rec('read mode names the same diagram source line and leaves original bytes alone',
      /第 2 行/.test(read.error)&&read.text===raw.replace('陵]','陵')&&read.clean,read);
    const skipped=await call(async raw=>{
      const a=__app,render=MF.renderDiagram;
      let count=0;
      MF.renderDiagram=(...args)=>{count++;return render(...args)};
      try{
        await a.openText(raw,'离开的图.md');
        await a.openText('后来打开的书。','新稿.md');
        await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,45)));
        return !count&&!a.dirty&&a.serialize()==='后来打开的书。';
      }finally{MF.renderDiagram=render}
    },raw);
    rec('leaving a diagram before first paint cancels its layout',skipped);
    await call(async raw=>{
      const a=__app;
      window.deferDiagram=true;
      await a.openText('归舟\r\n\r\n'+raw,'图前加段.md');
      a.editor.enter(0,{atEnd:true});
    },raw);
    for(let i=0;i<42&&!await run('!!window.oldDiagram');i++)await wait(30);
    const row=()=>run('Number(__app.dom.content.querySelector(".mf-mermaid").closest("[data-idx]").dataset.idx)');
    const before=await row();
    await sendKey('Enter');
    await sendChars('中');
    const after=await row();
    await run('window.oldDiagram?.();delete window.oldDiagram');
    const moved=await settle(s=>s.svg);
    rec('an unchanged diagram follows its block when a paragraph is added above it',
      after>before&&moved.svg?.includes('旧预览')&&moved.text==='归舟\r\n\r\n中\r\n\r\n'+raw,{before,after,moved});
  }finally{await run('window.oldDiagram?.();delete window.oldDiagram;delete window.deferDiagram;window.restoreDiagram?.()')}
};
