'use strict';
const {clipboard} = require('electron');

module.exports = async function ({run,rec,sendKey,wait,win}) {
  await require('./clipboard-cases')({run,rec});
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const waitFor = async predicate => {
    const start=Date.now();
    while (Date.now()-start<6000) {
      if (await predicate()) return true;
      await wait(25);
    }
    return false;
  };
  const seed='这是上一份剪贴板内容。';
  const load=async()=>{
    clipboard.writeText(seed);
    await call(async()=>{
      const app=__app,editor=app.editor;
      const raw=Array.from({length:6500},(_,i)=>'桥上第'+i+'艘**轻舟**，见[校记](./'+i+'.md)。').join('\r\n\r\n');
      await app.openText(raw,'临时船册.md');
      app.focusReader();
      editor.selectDocument();
      const {start,end}=editor.getDocSelectionBounds();
      editor.showSelection(start,end,true);
    });
  };
  const snapshot=()=>call(()=>{
    const a=__app,e=a.editor;
    return {reversed:e.getDocSelectionBounds()?.reversed,clean:!a.dirty&&!a.doc.undoStack.length,
      same:a.doc.serialize()===a.doc.li.text,toast:a.dom.toast.textContent};
  });
  const copy=()=>sendKey('C',['control']);
  const plain=()=>clipboard.readText().replace(/\r\n/g,'\n');
  const expected=Array.from({length:6500},(_,i)=>'桥上第'+i+'艘轻舟，见校记。').join('\n\n');

  await load();
  await copy();
  const done=await waitFor(()=>plain()===expected);
  const state=await snapshot();
  const inspectPaste=(asText=false)=>call(asText=>{
    const focus=()=>document.activeElement===__app.dom.scroller?'reader':
      document.activeElement===__app.editor.activeView()?'editor':'outside';
    // Keep the first attempt, even if an event or a format never arrives.
    // Diagnostics describe the transport, never the manuscript or clipboard.
    const result=window.roundtrip={step:1,branch:asText?'text':'markdown',focus:focus(),
      received:false,types:[],lengths:{},exact:false,reason:'missing-event'};
    window.addEventListener('paste',e=>{
      e.preventDefault();e.stopImmediatePropagation();
      result.received=true;
      result.focus=focus();
      const wanted=asText?'text/plain':MF.clipboardTypes.TIMAEUS_MARKDOWN;
      try {
        result.types=[...e.clipboardData.types];
        for (const type of result.types) {
          const text=e.clipboardData.getData(type);
          result.lengths[type]=text.length;
          if (!asText && type===wanted) result.exact=text===__app.doc.li.text;
        }
        result.reason=!result.types.includes(wanted)?'missing-format':!result.lengths[wanted]?'empty-format':
          !asText&&!result.exact?'different-source':null;
      } catch (_) {result.reason='read-failed';}
    },{once:true,capture:true});
  },asText);
  const pasted=async()=>{
    await waitFor(()=>call(()=>window.roundtrip.received));
    return call(()=>window.roundtrip);
  };
  const pasteBack=async asText=>{
    await inspectPaste(asText);
    win.webContents.paste();
    return pasted();
  };
  const restored=await pasteBack();
  rec('large Ctrl+C carries exact CRLF source and visible text through a native clipboard round trip',
    done&&restored?.exact&&!restored.reason&&state.reversed&&state.clean&&state.same,{state,restored});

  await load();
  await call(()=>{window.pendingCopy=__app.dispatch('ctxCopy')});
  await sendKey('Escape');
  const cancelled=await call(()=>window.pendingCopy);
  await wait(260);
  const untouched=await snapshot();
  rec('Escape during copy preparation keeps the clipboard, reverse selection, manuscript and history',
    !cancelled&&clipboard.readText()===seed&&untouched.reversed&&untouched.clean&&untouched.same,untouched);

  await load();
  await inspectPaste();
  for (const keyCode of ['C','V']) {
    for (const type of ['keyDown','keyUp']) win.webContents.sendInputEvent({type,keyCode,modifiers:['control']});
  }
  const soon=await pasted();
  rec('an immediately following paste shortcut sees the new copy before native paste',
    plain()===expected&&soon?.exact&&!soon.reason,soon);

  await load();
  const rejected=await call(async()=>{
    const a=__app,doc=a.editor.doc,previous=doc.clipboardSteps;
    doc.clipboardSteps=function*(){yield;throw Error('copy interrupted')};
    try {
      const task=a.dispatch('ctxCopy');
      const event=new KeyboardEvent('keydown',{key:'v',ctrlKey:true,bubbles:true,cancelable:true});
      document.dispatchEvent(event);
      return {prevented:event.defaultPrevented,copied:await task};
    } finally {doc.clipboardSteps=previous}
  });
  const failed=await snapshot();
  rec('preparation failure prevents the following paste from replacing a selection with stale text',
    rejected.prevented&&!rejected.copied&&clipboard.readText()===seed&&failed.clean&&failed.reversed&&failed.same&&
      failed.toast.includes('未能复制'),{rejected,failed});

  await load();
  const late=await call(async()=>{
    const a=__app,task=a.copySelectionText('text');
    await a.openText('桥下的人。','新稿.md');
    return {copied:await task,raw:a.doc.serialize(),dirty:a.dirty};
  });
  await wait(250);
  rec('changing documents cancels an obsolete large copy without replacing the clipboard',
    !late.copied&&clipboard.readText()===seed&&late.raw==='桥下的人。'&&!late.dirty,late);
  await load();
  const samePage=await call(async()=>{
    const e=__app.editor,task=__app.dispatch('ctxCopy');
    e.clearDocSelection();
    e.enter(0,{caretOffset:1});
    return await task;
  });
  await wait(200);
  rec('moving the caret cancels an outstanding range copy and leaves the clipboard alone',
    !samePage&&clipboard.readText()===seed&&await call(()=>__app.editor.editing===0&&!__app.dirty));
  await load();
  for (const asText of [false,true]) {
    const first=await call(asText=>{
      const copy=plain=>plain?__app.copySelectionText('text'):__app.dispatch('ctxCopy');
      return Promise.all([copy(!asText),copy(asText)]);
    },asText);
    const newest=await pasteBack(asText);
    rec('only the latest request writes '+(asText?'plain text':'Markdown')+' for the same selection',
      !first[0]&&first[1]&&plain()===expected&&!newest?.reason&&
      (asText?newest?.types.join()==='text/plain':newest?.exact),{first,newest});
    await load();
  }
  const only=await call(()=>__app.copySelectionText('text'));
  const plainOnly=await pasteBack(true);
  rec('explicit plain copy carries only the requested text, even for a large virtual selection',
    only&&plain()===expected&&plainOnly?.types.join()==='text/plain'&&!plainOnly.reason,plainOnly);
  await load();
  await sendKey('X',['control']);
  const cut=await call(()=>({raw:__app.readDraft().slice(0,30),undos:__app.doc.undoStack.length}));
  await sendKey('Z',['control']);
  const undo=await snapshot();
  rec('large cut writes the selection before deleting and one undo restores the reverse range',
    plain()===expected&&!cut.raw.trim()&&cut.undos===1&&undo.reversed&&undo.clean&&undo.same,{cut,undo});
  for (const kind of ['markdown','inline-markdown']) {
    const result=await call(async kind=>{
      const a=__app,e=a.editor,raw='未改的**轻舟**。\r\n\r\n风从桥上来。';
      await a.openText(raw,'小稿.md');
      e.selectDocument();
      const {start,end}=e.getDocSelectionBounds();
      e.showSelection(start,end,true);
      const cd=new DataTransfer();
      cd.setData('text/plain','桥下');
      cd.setData('application/x-timaeus-'+kind,'');
      const ev=new ClipboardEvent('paste',{cancelable:true,clipboardData:cd});
      e.onPaste(ev);
      return {same:a.readDraft()===raw,cancelled:ev.defaultPrevented,reversed:e.getDocSelectionBounds()?.reversed,
        clean:!a.dirty&&!a.doc.undoStack.length,toast:a.dom.toast.textContent};
    },kind);
    rec('a temporarily unreadable '+kind+' clipboard entry cannot silently downgrade the paste',
      result.same&&result.cancelled&&result.reversed&&result.clean&&result.toast.includes('粘贴'),result);
  }
  await call(async()=>{await __app.openText('轻舟','小稿.md')});
};
