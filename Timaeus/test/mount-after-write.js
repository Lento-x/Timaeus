'use strict';
module.exports=async({run,rec})=>{
 const call=(f,...args)=>run('('+f+')(...'+JSON.stringify(args)+')');
 async function test(raw,method,limit){
   const a=__app,e=a.editor;
   await a.setMode('live');await a.openText(raw,'位置.md',null);
   e.enter(0);
   const field=document.activeElement;
   if(e.rich){
     const w=document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
     while(w.nextNode()){
       const n=w.currentNode,i=n.data.indexOf('落款');if(i<0)continue;
       getSelection().setBaseAndExtent(n,i+2,n,i);e.syncRichHistoryCaret(e.activeView());break;
     }
   }else{
     const i=field.value.indexOf('落款');field.setSelectionRange(i,i+2,'backward');e.syncFieldCaret(field);
   }
   const inserted=document.execCommand('insertText',false,'中')&&a.commitActiveEdit({keepEditing:true})&&a.doc.serialize()===raw.replace('落款','中');
   const owner=method==='invalidate'?e.viewport:e;
   const old=owner[method],own=Object.hasOwn(owner,method),undo=a.doc.undo;
   let hits=0,writes=0,ok,err;
   try{
     a.doc.undo=function(...args){writes++;return undo.apply(this,args);};
     owner[method]=function(...args){
       if(++hits<=limit)throw Error('injected '+method);
       return old.apply(this,args);
     };
     ok=a.undo();
   }catch(error){err=error.message;}finally{if(own)owner[method]=old;else delete owner[method];delete a.doc.undo;}
   const exact=a.doc.serialize()===raw&&a.readDraft()===raw;
   const t=e.editTarget();
   const clean=!e.isEditing()&&!a.dom.content.querySelector('.mf-editing,[contenteditable="true"]');
   const active=!!(t&&e._draftHistory&&t.el.contains(document.activeElement));
   const reverse=active&&(e.rich?getSelection().toString()==='落款'&&getSelection().anchorOffset>getSelection().focusOffset:
      document.activeElement.selectionDirection==='backward'&&document.activeElement.value.slice(document.activeElement.selectionStart,document.activeElement.selectionEnd)==='落款');
   const more=active&&document.execCommand('insertText',false,'写')&&a.readDraft()===raw.replace('落款','写')&&a.undo()&&a.readDraft()===raw;
   const retry=clean&&a.redo()&&a.readDraft()===raw.replace('落款','中');
   return {inserted,hits,writes,ok,err,exact,clean,active,reverse,more,retry,pass:inserted&&hits>=1&&writes===1&&ok&&exact&&(reverse&&more||limit>1&&retry)};
 }
 for(const [name,raw] of [['text','渡口落款舟'],['quote','> 渡口落款舟'],['table','|日期|姓名|\n|---|---|\n|今天|渡口落款舟|'],['code','~~~js\n渡口落款舟\n~~~']]){
   for(const method of name==='code'?['startFieldHistory','restoreFieldCaret']:['startRichHistory','restoreRichCaret','invalidate','focusRichView']){
     for(const n of [1,2]){
       const r=await call(test,raw,method,n);
       rec([name,method,n].join(' '),r.pass,r);
     }
   }
 }
 for(const path of ['history','insert'])for(const action of ['once','twice','elsewhere','continue','branch']){
   const r=await call(async(path,action)=>{
     const a=__app,e=a.editor,raw='原来的落款。\n\n末段。';
     await a.setMode('live');await a.openText(raw,'落点.md',null);
     const doc=a.doc;
     e.enter(0);
     const start=e.activeView().querySelector('p').firstChild;
     getSelection().setBaseAndExtent(start,5,start,3);
     e.syncRichHistoryCaret(e.activeView());
     if(path==='history'){
       if(!document.execCommand('insertText',false,'中')||!a.commitActiveEdit({keepEditing:true}))throw Error('commit');
     }
     const method=path==='history'?'undo':'insertBlockAfter';
     const place=e.startRichHistory,apply=doc[method];
     let mounts=0,writes=0,session,ok,transferred=false;
     doc[method]=function(...args){writes++;return apply.apply(this,args);};
     e.startRichHistory=function(...args){
       if(++mounts>1&&action!=='twice')return place.apply(this,args);
       if(action==='elsewhere'||action==='continue'||action==='branch'){
         place.apply(this,args);
         if(action!=='continue')e.enter(2,{atStart:true});
         session=e._editSession;
         if(action!=='elsewhere')transferred=document.execCommand('insertText',false,'新');
       }
       throw Error('injected after acquiring a view');
     };
     try{
       ok=path==='history'?a.undo():a.insertBlock('独立一段。',{select:'独立'});
     }finally{e.startRichHistory=place;delete doc[method];}
     const model=doc.serialize(),text=a.readDraft(),end=e.editing;
     const exact=model===(path==='history'?raw:raw+'\n\n独立一段。');
     const state={model,text,key:getSelection().toString(),mounts,writes,session,live:e._editSession,end,exact};
     if(!ok||!exact||writes!==1)return state;
     if(action==='twice'){
       const clean=!e.isEditing()&&!a.dom.content.querySelector('.mf-editing,[contenteditable="true"]');
       return {...state,pass:mounts===2&&clean&&text===model&&
         (path==='history'?a.redo()&&a.readDraft()===raw.replace('落款','中'):a.undo()&&a.readDraft()===raw)};
     }
     const selected=path==='history'?'落款':'独立';
     let expected;
     if(action==='elsewhere'||action==='branch'){
       if(session!==e._editSession||end!==2||mounts!==2)return state;
       expected=model.replace('末段',(action==='branch'?'新':'')+'文末段');
     }else if(action==='continue'){
       if(!transferred||session!==e._editSession||mounts!==1)return state;
       expected=model.replace(selected,'新文');
     }else{
       if(mounts!==2||state.key!==selected)return state;
       expected=model.replace(selected,'文');
     }
     const pass=document.execCommand('insertText',false,'文')&&a.readDraft()===expected;
     return {...state,pass,expected,actual:a.readDraft()};
   },path,action);
   rec(path+' ownership '+action,r.pass,r);
 }
};
