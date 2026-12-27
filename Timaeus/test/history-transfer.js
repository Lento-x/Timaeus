'use strict';
// A successful write must not reclaim a view that the next keystroke
// has already acquired, even when history capture is interrupted.
module.exports=async({run,rec,sendChars})=>{
 const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
 async function prepare(kind,dest,fault){
   const a=__app,e=a.editor;
   const before='岸边落款。\n\n末段。',after='岸中边落款。\n\n末段。';
   await a.setMode('live');await a.openText(before,'落款.md',null);
   e.enter(0);
   const view=e.activeView();
   getSelection().collapse(view.querySelector('p').firstChild,1);
   e.syncRichHistoryCaret(view);
   if(!document.execCommand('insertText',false,'中'))throw Error('new char');
   if(kind==='undo'&&!a.commitActiveEdit({keepEditing:true}))throw Error('commit');
   const original=e.activeView();
   const name=kind==='undo'?'restoreStructuralCaret':'startRichHistory';
   const own=Object.hasOwn(e,name),fn=e[name];
   let calls=0,alive=false,session,ok,threw=false;
   try{
     e[name]=function(...args){
       if(++calls!==1)return fn.apply(this,args);
       const result=kind==='save'&&fn.apply(this,args);
       if(dest==='source'&&e.isEditing()&&!e.commit(false))throw Error('release');
       e.enter(dest==='last'?2:0,{atStart:true,blockSource:dest==='source'});
       session=e._editSession;
       alive=document.execCommand('insertText',false,'新');
       if(fault||kind==='undo')throw Error('injected before landing');
       return result;
     };
     ok=kind==='undo'?a.undo():a.commitActiveEdit({keepEditing:true});
   }catch(error){threw=error.message;}finally{if(own)e[name]=fn;else delete e[name];}
   const goal=kind==='undo'?before:after;
   const expected=dest==='last'?goal.replace('末段','新末段'):'新'+goal;
   window._handover={expected,session};
   const target=e.editTarget();
   return {ok,threw,calls,alive,session,current:e._editSession,editing:e.editing,history:e._draftHistory?.idx,
     model:a.doc.serialize(),goal,dirty:e.changed,expected,read:a.readDraft(),focus:!!target&&target.el.contains(document.activeElement),
     connected:original?.isConnected,old:!!original?.isConnected&&original.isContentEditable,
     open:[...a.dom.content.querySelectorAll('.mf-editing')].map(n=>n.dataset.idx)};
 }
 for(const [kind,fail] of [['save',false],['save',true],['undo',true]])for(const dest of ['last','source']){
   const r=await call(prepare,kind,dest,fail);
   await sendChars('文');
   const end=await call(()=>{
     const a=__app,e=a.editor,{session,expected}=window._handover;
     delete window._handover;
     const raw=a.readDraft(),next=raw===expected.replace('新','新文'),same=session===e._editSession;
     const write=a.commitActiveEdit()&&a.doc.serialize()===raw;
     return {next,raw,same,write};
   });
   rec(kind+' hands off to '+dest+(fail?' before an interruption':''),r.ok&&!r.threw&&r.alive&&r.session===r.current&&r.editing===r.history&&r.model===r.goal&&
      r.dirty&&r.read===r.expected&&r.focus&&!r.old&&r.open.length===1&&end.next&&end.same&&end.write,{...r,end});
 }

 const go=async (after,fail)=>{
   const a=__app,e=a.editor;
   await a.setMode('live');await a.openText('江边落款。\n\n新行。','试验.md',null);
   e.enter(0);const first=e.activeView();
   getSelection().collapse(first.querySelector('p').firstChild,1);
   e.syncRichHistoryCaret(first);
   if(!document.execCommand('insertText',false,'中'))throw Error('new char');
   const init=e.startRichHistory;let calls=0;
   e.startRichHistory=function(...args){
     ++calls;
     if(calls>fail)return init.apply(this,args);
     if(after)init.apply(this,args);
     throw Error('injected history capture failure');
   };
   let done;try{done=a.commitActiveEdit({keepEditing:true});}finally{delete e.startRichHistory;}
   const clean=a.readDraft()==='江中边落款。\n\n新行。'&&a.readDraft()===a.doc.serialize();
   const active=e.isEditing()&&e._draftHistory?.idx===0&&document.activeElement===e.activeView();
   const closed=!e.isEditing()&&!a.dom.content.querySelector('.mf-editing,[contenteditable=true]');
   const length=a.doc.undoStack.length;
   if(!e.isEditing())e.enter(0,{placeCaret:v=>getSelection().collapse(v.querySelector('p').firstChild,2)});
   return {calls,done,active,closed,clean,length};
 };
 for(const after of [false,true])for(const fail of [1,2,3]){
   const state=await call(go,after,fail);await sendChars('文');
   const end=await call(()=>{
      const a=__app;
      const wrote=a.readDraft()==='江中文边落款。\n\n新行。';
      const undo=a.undo()&&a.readDraft()==='江中边落款。\n\n新行。';
      const two=a.undo()&&a.readDraft()==='江边落款。\n\n新行。';
      const redo=a.redo()&&a.readDraft()==='江中边落款。\n\n新行。'&&a.redo()&&a.readDraft()==='江中文边落款。\n\n新行。';
      return {wrote,undo,two,redo};
   });
   rec(['save interruption',after?'after':'before',fail].join(' '),state.calls===Math.min(3,fail+1)&&state.done&&state.clean&&
       state.length===1&&(fail===3?state.closed:state.active)&&end.wrote&&end.undo&&end.two&&end.redo,{...state,...end});
 }
};
