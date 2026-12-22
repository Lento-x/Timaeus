'use strict';

module.exports=async function({run,rec,wait,sendKey,sendChars,shot}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw='两岸猿声啼不住，轻舟已过万重山。\r\n\r\n[古诗](./轻舟.md "夜泊")\r\n\r\n~~~\n轻舟\n~~~\n';
  const open=async(text,find,rep,mode='live',regex=false)=>{
    await call(async(text,find,rep,mode,regex)=>{
      const a=__app,f=a.finder;
      if(a._modalResolve)a.closeDialog('cancel');
      if(f.isOpen())a.closeFind();
      a.setMode('live');await a.openText(text,'早发白帝城.md',null);a.setMode(mode);
      a.openFind(true);f.useRegex=regex;
      a.dom.findInput.value=find;a.dom.replaceInput.value=rep;
      a.dom.replaceInput.focus();f.runFind(find,{jump:false});
    },text,find,rep,mode,regex);
  };
  const state=()=>call(()=>{
    const a=__app,f=a.finder,d=a.dom;
    const val=a.sourcePane?.active?a.sourcePane.snapshot():a.doc.serializeDraft(a.editor.snapshotEdit());
    const inside=selector=>Array.from(document.querySelectorAll('#modal-detail '+selector),n=>n.textContent);
    return {review:!!a._modalResolve,title:document.getElementById('modal-title').textContent,
      reason:document.getElementById('modal-message').textContent,labels:inside('.source-sample strong'),old:inside('mark'),
      preview:inside('ins'),deletions:inside('em'),literal:inside('b').length===0,choice:document.activeElement.dataset.choice,field:document.activeElement.id,
      text:val.length<320?val:val.slice(0,42),size:val.length,undo:a.doc.undoStack.length,dirty:a.dirty,working:!!f.replacement,
      done:f.done,count:f.matches.length,toast:d.toast.textContent};
  });
  async function settle(test){
    for(let i=0;i<120;i++){
      const s=await state();
      if(test(s))return s;
      await wait(32);
    }
    return state();
  }
  const preview=async key=>{
    if(key)await sendKey('Enter',['control']);
    else await call(()=>{__app.dom.btnReplaceAll.click()});
    return settle(s=>s.review||s.dirty||(s.done&&!s.count&&!s.working));
  };
  const confirm=async()=>{
    await call(()=>document.querySelector('#modal-actions [data-choice="replace"]')?.focus());
    await sendKey('Space');
    return settle(s=>!s.review&&!s.working&&s.done);
  };
  for(const mode of ['live','source']){
    const regex=mode==='source',repl=regex?'$2·$1':'小舟';
    await open(raw,regex?'(轻)(舟)':'轻舟',repl,mode,regex);
    const first=await preview(mode==='live');
    if(shot&&mode==='live'){await wait(230);await shot('batch-review')}
    rec(mode+' preview lists source contexts and expanded replacements before any write',
      first.review&&first.text===raw&&!first.undo&&!first.dirty&&first.choice==='cancel'&&first.title.includes('3')&&
      first.reason.includes('标记')&&first.reason.includes('链接')&&first.reason.includes('代码')&&first.old.join(',')==='轻舟,轻舟,轻舟'&&
      first.preview.join(',')===Array(3).fill(regex?'舟·轻':'小舟').join(','),first);
    if(!first.review)continue;
    await sendKey('Escape');const cancelled=await state();
    rec(mode+' Escape leaves the replacement field, original text and history ready',
      !cancelled.review&&cancelled.field==='replace-input'&&cancelled.text===raw&&!cancelled.undo&&!cancelled.dirty,cancelled);
    await preview(mode!=='live');const applied=await confirm();
    await sendKey('Escape');await sendKey('Z',['control']);const undo=await state();
    await sendKey('Y',['control']);const redo=await state();
    const after=raw.replaceAll('轻舟',regex?'舟·轻':'小舟');
    rec(mode+' confirmed preview, one undo and redo cover link and code too',
      applied.text===after&&applied.undo===1&&!applied.review&&undo.text===raw&&redo.text===after,{applied,undo,redo});
  }
  for(const action of ['field','edit','close']){
    await open(raw,'轻舟','<b>船</b>');
    const shown=await preview(false);
    if(!shown.review){rec('review '+action,false,shown);continue}
    await call(action=>{
      const a=__app;
      if(action==='field')a.dom.replaceInput.value='江岸';
      if(action==='edit')a.applyEdit(0,'临时新稿。\r\n');
      if(action==='close')a.closeFind();
    },action);
    const stopped=await confirm();
    rec('stale '+action+' prevents applying an old review and treats HTML as text',
      !stopped.review&&shown.literal&&shown.preview[0]==='<b>船</b>'&&
      stopped.text===(action==='edit'?raw.replace(/^[^\r]*/,'临时新稿。'):raw)&&!stopped.working,stopped);
  }
  await open('轻舟','轻舟','删除此处');
  const literal=await preview(true);
  rec('literal replacement text cannot be confused with a deletion',
    literal.preview[0]==='删除此处'&&!literal.deletions.length,literal);
  if(literal.review)await sendKey('Escape');
  const big='轻舟。\r\n\r\n'.repeat(12232);
  await open(big,'轻舟','');
  const result=await preview(true);
  rec('full count precedes mass deletion, including a request during scanning',
    result.review&&result.count===12232&&result.done&&!result.dirty&&!result.undo&&!result.preview.length&&
    result.deletions.length===3&&result.deletions.every(t=>t==='删除此处'),result);
  if(result.review)await sendKey('Escape');
  const clean=await call(raw=>__app.doc.serialize()===raw&&!__app.dirty&&!__app.doc.undoStack.length,big);
  rec('cancel mass deletion without model or history changes',clean);
  await call(()=>{const a=__app;a.finder.useRegex=false;a.closeFind();a.setMode('live')});
};
