'use strict';

// Delay the data, not the user's keys. No system clipboard or image files.
module.exports = async function ({run,sendKey,rec}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const text = '甲乙丙丁';
  const cases = [
    ['live','pasteMarkdown','start'], ['live','pasteMarkdown','end'],
    ['live','pasteMarkdown','reverse'], ['live','pastePlain','forward'],
    ['live','image','reverse'], ['code','pasteMarkdown','reverse'],
    ['math','pastePlain','reverse'], ['source','pasteMarkdown','reverse'],
    ['code','pasteMarkdown','start'], ['math','pastePlain','start'], ['source','pasteMarkdown','start'],
    ['live','pastePlain','find'], ['source','pasteMarkdown','find']
  ];
  for (const [mode,command,move] of cases) {
    const raw = mode === 'code' ? '~~~text\n'+text+'\n~~~' : mode === 'math' ? '$$\n'+text+'\n$$' : text;
    await call(async (mode,command,raw) => {
      const a=__app,e=a.editor;
      await a.setMode('live');
      await a.openText(raw,'异步插入.md',null);
      if (mode==='source') {
        await a.setMode('source');
        a.sourcePane.cm.setCursor(0,0);
        a.sourcePane.cm.focus();
      } else e.enter(0,{atStart:true});
      const job=window.delayedInsert={};
      const image=command==='image', host=image ? e.window : a;
      const name=image ? 'saveImage' : 'readClipboardPlainText', original=host[name];
      try {
        host[name]=()=>new Promise(resolve=>{ job.finish=resolve; });
        job.pending=image ? e.pasteImageFile(new File(['sample'],'test.png',{type:'image/png'})) : a.dispatch(command);
        for (let i=0;i<100 && !job.finish;i++) await new Promise(r=>setTimeout(r,10));
        if (!job.finish) throw Error('Waiting for '+name);
      } finally { host[name]=original; }
    },mode,command,raw);
    if (move==='find') {
      await sendKey('F',['control']);
      const stopped=await call(async()=>{
        const a=__app,e=a.editor,job=window.delayedInsert;
        delete window.delayedInsert;
        job.finish('**舟**');
        const applied=await job.pending;
        const text=a.sourcePane?.active ? a.sourcePane.snapshot() : a.doc.serializeDraft(e.snapshotEdit());
        const focus=document.activeElement.id;
        a.finder.close(false);
        return {applied,text,focus,dirty:a.dirty||e.changed||a.doc.canUndo()};
      });
      rec('deferred '+command+' in '+mode+' leaves the find field in control',
        !stopped.applied && !stopped.dirty && stopped.text===raw && stopped.focus==='find-input',stopped);
      continue;
    }
    if (move!=='start') await sendKey(move==='forward' ? 'Right' : 'End');
    if (move==='reverse'||move==='forward') {
      for (let i=0;i<2;i++) await sendKey(move==='forward'?'Right':'Left',['shift']);
    }
    const result = await call(async (command,payload) => {
      const a=__app,e=a.editor,cm=a.sourcePane?.active && a.sourcePane.cm;
      const value=()=>cm ? a.sourcePane.snapshot() : a.doc.serializeDraft(e.snapshotEdit());
      function points() {
        if (cm) return [cm.getCursor('anchor').ch,cm.getCursor('head').ch];
        if (e.rich) return [getSelection().anchorOffset,getSelection().focusOffset];
        const field=document.activeElement, p=[field.selectionStart,field.selectionEnd];
        return field.selectionDirection==='backward' ? p.reverse() : p;
      }
      const before=points(), job=window.delayedInsert;
      delete window.delayedInsert;
      job.finish(command==='image' ? {src:'sample.png'} : payload);
      const applied=await job.pending;
      const state={before,applied,raw:value(),after:points(),dirty:a.dirty||e.changed||a.doc.canUndo(),
        notice:a.dom.toast.textContent};
      if (cm) cm.replaceSelection('中','end','+input');
      else document.execCommand('insertText',false,'中');
      return {...state,next:value()};
    },command,command==='pasteMarkdown' && move!=='start' ? '**舟**' : '舟');
    const expected={start:'舟中甲乙丙丁',end:'甲乙丙丁中',reverse:'甲乙中',forward:'甲中丁'}[move];
    const points={start:'0,0',end:'4,4',reverse:'4,2',forward:'1,3'}[move];
    const ok = move==='start' ? result.applied && result.raw===raw.replace(text,'舟'+text) :
      !result.applied && !result.dirty && result.raw===raw && String(result.after)===points &&
      (command!=='image' || result.notice.includes('sample.png'));
    rec('deferred '+command+' in '+mode+' after '+move,
      String(result.before)===points && ok && result.next===raw.replace(text,expected),result);
    if (move!=='start') {
      await sendKey('Z',['control']);
      const restored=await call(()=>{
        const a=__app,e=a.editor;
        return a.sourcePane?.active ? a.sourcePane.snapshot() : a.doc.serializeDraft(e.snapshotEdit());
      });
      rec('one undo after '+command+' and 中 in '+mode+' '+move,restored===raw,restored);
    }
  }
  const extra=await call(()=>{
    const p=__app.sourcePane,cm=p.cm;
    const cursor=ch=>({anchor:{line:0,ch},head:{line:0,ch}});
    cm.setSelections([cursor(0),cursor(2)],0);
    const valid=p.selectionCheck(), before=valid();
    cm.setSelections([cursor(0),cursor(3)],0);
    return before && !valid();
  });
  rec('moving only the secondary source cursor invalidates a pending insert',extra);
  await call(()=>__app.setMode('live'));
};
