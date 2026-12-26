'use strict';

// Exercise input after changing owners. A callback from the first session
// must not commit a later one, even if they reuse the same mounted node.
module.exports=async function({run,rec,sendChars,sendKey,wait}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const delayed=await call(async()=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText('渡口','再回原段.md',null);
    e.enter(0,{atStart:true});
    const old=e.activeView(), session=e._editSession, later=[];
    const timeout=window.setTimeout;
    // Keep the old queued blur until the new field is live.
    window.setTimeout=function(fn,ms,...args){
      if(ms===0){later.push(fn);return 0;}
      return timeout.call(window,fn,ms,...args);
    };
    try {old.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));}
    finally {window.setTimeout=timeout;}
    e.exitRichInPlace(e.editTarget().el,old);
    e.enter(0,{atStart:true});
    document.execCommand('insertText',false,'中');
    const same=old===e.activeView() && old.isConnected, next=e._editSession;
    a.dom.scroller.focus({preventScroll:true});
    for (const fn of later) fn();
    const result={same,session,next,called:later.length,model:a.doc.serialize(),draft:a.readDraft(),
      editing:e.editing,steps:a.doc.undoStack.length};
    e.activeView()?.focus({preventScroll:true});
    return result;
  });
  rec('a previous focusout on the same live node cannot commit the new session',
    delayed.same && delayed.next>delayed.session && delayed.called && delayed.model==='渡口' &&
    delayed.draft==='中渡口' && delayed.editing===0 && delayed.steps===0,delayed);

  const definition=await call(async()=>{
    const a=__app,e=a.editor;
    const src='[图]: <data:image/png;base64,'+'AAAA'.repeat(80)+'>';
    await a.openText(src,'定义.md',null);
    e.enter(0,{refdefInline:true});
    const el=e.editTarget().el, syntax=el.querySelector('.mf-refdef-syntax');
    if (!syntax?._refdefState) return {mounted:false};
    const v0=e.editVersion(),before=syntax.textContent;
    syntax.textContent=before.replace('[图]','[舟]');
    e.onRefDefSyntaxInput(syntax);
    const v1=e.editVersion(),edited=a.readDraft(), stale=!e.isCurrentEdit(v0);
    const undo=e.applyRefDefHistory(el,'undo') && !e.isCurrentEdit(v1) && a.readDraft()===src;
    const v2=e.editVersion();
    const redo=e.applyRefDefHistory(el,'redo') && !e.isCurrentEdit(v2) && a.readDraft()===edited;
    const accepted=a.commitActiveEdit() && a.doc.undoStack.length===1 && a.doc.serialize()===edited;
    return {stale,undo,redo,accepted,full:edited===src.replace('[图]','[舟]')};
  });
  rec('the reference image field invalidates old targets on edit, undo and redo without losing the data',
    definition.stale && definition.undo && definition.redo && definition.full && definition.accepted,definition);

  const late=await call(async()=>{
    const a=__app,e=a.editor;
    await a.openText('<div>未改</div>\n\n末段','退场.md',null);
    e.enter(0);
    const ta=e.editTarget().ta;
    e.commit(false);
    e.enter(2,{atStart:true});
    const version=e.editVersion();
    ta.value='旧控件的迟到文字';
    e.onRawSrcInput(ta);
    return {unchanged:e.isCurrentEdit(version),raw:a.readDraft(),editing:e.editing,dirty:a.dirty};
  });
  rec('a retired source field cannot mark a new paragraph as changed',
    late.unchanged && late.editing===2 && !late.dirty && late.raw==='<div>未改</div>\n\n末段',late);

  const moved=await call(async()=>{
    const a=__app,e=a.editor;
    await a.openText('江水\n\n入海','改选.md',null);
    a.dom.scroller.focus({preventScroll:true});
    e.selectDocument();
    const selection=e.getDocSelectionBounds(),history=e.historyBeforeWrite;
    let writes=0;
    const merge=e.doc.mergeBlocks;
    e.doc.mergeBlocks=function(...args){writes++;return merge.apply(this,args);};
    e.historyBeforeWrite=function(...args){
      const previous=history.apply(this,args);
      e.clearDocSelection(false);
      return previous;
    };
    try {
      e.editDocumentRange(selection,{text:'旧请求'});
      return {writes,raw:a.readDraft(),dirty:a.dirty,bounds:e.getDocSelectionBounds(),steps:a.doc.undoStack.length};
    } finally {e.historyBeforeWrite=history;e.doc.mergeBlocks=merge;}
  });
  rec('a range intentionally cleared during preparation cannot be written or resurrected',
    !moved.writes && !moved.dirty && !moved.steps && !moved.bounds && moved.raw==='江水\n\n入海',moved);

  const previous=await call(async()=>{
    const a=__app;
    await a.openText('岸','末一笔.md',null);
    const old=a.settings.recovery;
    a.settings.recovery=true;await a.saveSettings();
    a.editor.enter(0,{atStart:true});
    const e=a.editor, dirty=e.window.onDirtyChange, backup=a.scheduleRecovery;
    window.draftCalls={dirty:0,backup:0,restore(){e.window.onDirtyChange=dirty;a.scheduleRecovery=backup;}};
    e.window.onDirtyChange=function(){window.draftCalls.dirty++;return dirty.apply(this,arguments);};
    a.scheduleRecovery=function(){window.draftCalls.backup++;return backup.apply(this,arguments);};
    return old;
  });
  try {
    const saved=async()=>{
      await wait(1500);
      return call(async()=>{
        const d=__app._draft;
        await d?.tail;
        return d?.id?(await PF.recovery('read',{id:d.id})).text:null;
      });
    };
    await sendChars('北');
    const first=await saved();
    await sendChars('海');
    await sendKey('Z',['control']);
    await sendKey('Y',['control']);
    const calls=await call(()=>{
      const {dirty,backup}=window.draftCalls;
      return {dirty,backup,raw:__app.readDraft(),model:__app.doc.serialize()};
    });
    const last=await saved();
    rec('continuous writing and undo/redo renew the backup without duplicate dirty-state transitions',
      first==='北岸' && last==='北海岸' && calls.raw===last && calls.model==='岸' &&
      calls.dirty===1 && calls.backup===4,{first,last,calls});
  } finally {
    await call(async previous=>{
      const a=__app;
      window.draftCalls.restore();delete window.draftCalls;
      a.settings.recovery=previous;await a.saveSettings();
      await a.openText('','空稿.md',null);
    },previous);
  }
};
