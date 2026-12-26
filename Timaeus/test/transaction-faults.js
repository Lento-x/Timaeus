'use strict';

// Faults before and after model acceptance must have opposite outcomes.
// Throw once, so a *view* retry is possible. Count every model write.
module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const raw='> - 江边的**小船慢慢**靠岸[^潮]，桥上的人停住了脚步。\r\n> - [ ] 收绳\n\n[^潮]: 还在。\n';
  const changed=raw.replace('慢慢**靠岸[^潮]，桥上的人停住了','**');
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),f=window.fault;
    return {raw:a.readDraft(),model:a.doc.serialize(),undo:a.doc.undoStack.length,
      active:!!e.activeView()&&e.activeView()===document.activeElement,
      selected:s.toString(),reversed:!s.isCollapsed&&s.anchorNode===s.getRangeAt(0).endContainer&&
        s.anchorOffset===s.getRangeAt(0).endOffset,
      dirty:a.dirty,toast:a.dom.toast.textContent,calls:f?.calls,writes:f?.writes};
  });
  const reset=()=>call(()=>{
    const a=__app,e=a.editor;
    window.fault?.restore();
    if(e.isEditing()&&!e.editTarget())e.endEditSession();
  });
  for(const [owner,method,committed,stale] of [
    ['editor','historyBeforeWrite',false],['editor','historyBeforeWrite',false,true],
    ['model','mergeBlocks',false],['model','_record',false],
    ['app','reportEdit',true],['editor','hideFloatingTableTools',true],
    ['app','syncDirty',true],['view','replaceRange',true],
    ['window','resumeAutoSave',true],['editor','restoreSourcePosition',true]
  ]){
    try{
      await call(async raw=>{
        const a=__app,e=a.editor;a.setMode('live');await a.openText(raw,'临时校样.md',null);
        a.dom.toast.textContent='';
        e.enter(0,{placeCaret(v){
          const p=v.querySelector('li p'),t=p.lastChild;
          getSelection().setBaseAndExtent(t,t.data.indexOf('脚步'),p.querySelector('strong').firstChild,2);
        }});
      },raw);
      await wait(70);
      const original=await state();
      await call((owner,method,stale)=>{
        const a=__app,e=a.editor;
        const target={app:a,editor:e,view:a.virt,model:a.doc,window:e.window}[owner];
        const write=e.doc.mergeBlocks,fn=target[method];
        const fault=window.fault={calls:0,writes:0,restore(){
          target[method]=fn;e.doc.mergeBlocks=write;window.fault=null;
        }};
        e.doc.mergeBlocks=function(...args){fault.writes++;return write.apply(this,args)};
        target[method]=function(...args){
          fault.calls++;
          if(stale) this._draftRevision++;
          else if(fault.calls===1)throw Error('Injected '+method);
          return fn.apply(this,args);
        };
      },owner,method,stale);
      await sendKey('Delete');
      const action=await state();
      await reset();
      await sendChars('中');const more=await state();
      if(committed)await sendKey('Z',['control']);
      await sendKey('Z',['control']);const undo=await state();
      const expected=committed?changed:raw;
      rec('transaction '+method+(stale?' stale':'')+' never replays the write and keeps the next 中',
        action.calls>=1&&action.writes===(method==='historyBeforeWrite'?0:1)&&action.raw===expected&&action.model===expected&&
        action.active&&action.dirty===committed&&action.undo===Number(committed)&&
        (committed?!action.toast.includes('保留原文'):action.selected===original.selected&&action.reversed)&&
        more.raw===changed.replace('小船','小船中')&&undo.raw===raw&&undo.selected===original.selected&&undo.reversed,
        {action,more,undo});
    } finally {await reset();}
  }

  const kept=await call(async()=>{
    const a=__app,e=a.editor;
    await a.openText('甲乙\r\n\r\n尾声。','临时校样.md',null);
    e.enter(0,{placeCaret(v){getSelection().collapse(v.querySelector('p').firstChild,1)}});
    e.changed=true; // typed and deleted, serialized draft is identical
    const cleanup=e.cleanupWidgets;
    let called=false;
    e.cleanupWidgets=function(...args){
      if(called)return cleanup.apply(this,args);
      called=true;
      throw Error('Injected cleanupWidgets');
    };
    try{return a.commitActiveEdit({keepEditing:true})&&called}
    finally{e.cleanupWidgets=cleanup}
  });
  await sendChars('中');
  const more=await state();
  rec('cleanup failure rebuilds the same draft before the next 中',kept&&more.active&&more.undo===0&&
    more.model==='甲乙\r\n\r\n尾声。'&&more.raw==='甲中乙\r\n\r\n尾声。',{kept,more});
};
