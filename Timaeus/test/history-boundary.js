'use strict';
// A document undo can fail even when canUndo() is true. The view, its
// selection and its local future must survive that decision together.
module.exports=async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const types=[
    ['prose','江上落款轻舟。'],['bold','江**水**，落款轻舟。'],['quote','> 右岸落款轻舟。'],
    ['table','|岸|舟|\n|---|---|\n|右岸落款轻舟|左岸|'],
    ['code','~~~js\r\n落款轻舟。\r\n~~~'],['math','$$\n落款轻舟\n$$'],
    ['html','<div>落款轻舟。</div>'],['block','上岸落款轻舟。',{blockSource:true}],
    ['image','[落款轻舟]: <data:image/png;base64,'+'AAAA'.repeat(80)+'>',{refdefInline:true}]
  ];
  const attempt=async(raw,opts,cmd,fail)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');await a.openText(raw,'未落笔.md',null);
    const first=raw.replace('轻舟','小舟');a.applyEdit(0,first);
    if(cmd==='redo'&&!a.undo())throw Error('no undo');
    const goal=cmd==='redo'?raw:first;
    if(e.isEditing())e.commit(false);
    e.enter(0,opts || {});
    const origin=document.activeElement,field=origin.isContentEditable?null:origin;
    function select(){
      if(!field){
        const w=document.createTreeWalker(origin,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const n=w.currentNode,i=n.data.indexOf('落款');
          if(i>=0){getSelection().setBaseAndExtent(n,i+2,n,i);break;}
        }
      }else{
        const i=field.value.indexOf('落款');field.setSelectionRange(i,i+2,'backward');
      }
    }
    select();
    const o=a.doc;
    const status=()=>({view:e.isEditing(),direction:field?field.selectionDirection==='backward':getSelection().anchorOffset>getSelection().focusOffset,
      selection:field?field.value.slice(field.selectionStart,field.selectionEnd):getSelection().toString(),
      read:a.readDraft()===goal,undo:o.undoStack.length,redo:o.redoStack.length,version:e.editVersion()});
    const before=status(),own=Object.hasOwn(o,cmd),method=o[cmd];
    let count=0,result,threw=false;
    if(fail==='key'){
      o[cmd]=()=>{count++;return null;};
      window.historyBoundaryCheck=(end)=>{
        if(end){
          if(own)o[cmd]=method;else delete o[cmd];
          delete window.historyBoundaryCheck;
        }
        return {count,focus:document.activeElement===origin,
          same:JSON.stringify(before)===JSON.stringify(status()),typed:a.readDraft()===goal.replace('落款','中')};
      };
      return before;
    }
    try{
      o[cmd]=()=>{count++;if(fail)throw Error('injected');return null;};
      result=a[cmd]();
    }catch{threw=true;}finally{if(own)o[cmd]=method;else delete o[cmd];}
    const after=status(),focus=document.activeElement===origin;
    const typed=document.execCommand('insertText',false,'中')&&a.readDraft()===goal.replace('落款','中');
    return {count,result,threw,before,after,focus,typed};
  };
  for(const [name,raw,opts] of types)for(const cmd of ['undo','redo'])for(const fail of [false,true]){
    const r=await call(attempt,raw,opts,cmd,fail);
    rec('rejected history preserves '+name+' '+cmd+' '+(fail?'throw':'reject'),
      r.count===1&&r.result===false&&!r.threw&&r.focus&&r.typed&&r.before.view&&r.before.read&&r.before.direction&&
      r.before.selection==='落款'&&JSON.stringify(r.before)===JSON.stringify(r.after),r);
  }

  for(const [name,raw,opts] of types)for(const cmd of ['undo','redo']){
    const before=await call(attempt,raw,opts,cmd,'key');
    let after,final;
    try{
      await sendKey(cmd==='undo'?'Z':'Y',['control']);
      after=await run('window.historyBoundaryCheck(false)');
      await sendChars('中');
    }finally{final=await run('window.historyBoundaryCheck(true)');}
    rec('first key after rejected '+name+' '+cmd, before.direction&&before.selection==='落款'&&
        after.count===1&&after.focus&&after.same&&final.count===1&&final.typed,{before,after,final});
  }

  for(const [name,raw,opts] of types){
    const r=await call(async(raw,opts)=>{
      const a=__app,e=a.editor;
      await a.openText(raw,'留住重做.md',null);
      const o=a.doc,first=raw.replace('轻舟','小舟'),next=first.replace('落款','中');
      a.applyEdit(0,first);
      a.applyEdit(0,first.replace('落款','旧'));
      if(!a.undo())throw Error('no undo');
      if(e.isEditing())e.commit(false);
      e.enter(0,opts || {});
      const el=document.activeElement;
      if(el.isContentEditable){
        const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const n=w.currentNode,i=n.data.indexOf('落款');
          if(i>=0){getSelection().setBaseAndExtent(n,i+2,n,i);break;}
        }
        if(e.rich)e.syncRichHistoryCaret(el);
      }else{
        const i=el.value.indexOf('落款');
        el.setSelectionRange(i,i+2,'backward');e.syncFieldCaret(el);
      }
      const typed=document.execCommand('insertText',false,'中')&&a.readDraft()===next;
      const local=a.undo()&&a.readDraft()===first&&e.canRedo();
      const old=o.redoStack.at(-1),index=o.revision,seq=o.changeSeq;
      const top=o.undoStack.at(-1),version=top.afterRevision;
      let declined;
      try{
        top.afterRevision=-1;
        declined=!a.undo()&&a.readDraft()===first&&o.redoStack.at(-1)===old&&o.changeSeq===seq&&
          o.revision===index&&document.activeElement===el&&e.canRedo();
      }finally{top.afterRevision=version;}
      const ok=a.undo()&&a.readDraft()===raw&&o.redoStack.length===2&&o.redoStack[0]!==old;
      const redo=a.redo()&&a.readDraft()===first&&a.redo()&&a.readDraft()===next;
      const back=a.undo()&&a.readDraft()===first;
      return {typed,local,declined,ok,redo,back};
    },raw,opts);
    rec('stale undo keeps local '+name+' redo until retry',Object.values(r).every(Boolean),r);
  }
  // Undo in a different block may also move the current block's index.
  // It must survive as its own non-editing rendering when it is not removed.
  for(const [name,raw,opts] of types)for(const above of [true,false]){
    const r=await call(async(raw,opts,above)=>{
      const a=__app,e=a.editor,head='渡口',tail='远山',sep='\n\n';
      const md=head+sep+raw+sep+tail;
      await a.openText(md,'另一段.md',null);
      const o=a.doc, idx=above?0:o.blocks.length-1;
      const first=MF.blockText(o.li,o.getBlock(idx)),initial=o.serialize();
      const changed=first.replace(above?head:tail,'旧岸\n\n新岸');
      if(!a.applyEdit(idx,changed)?.ok)throw Error('setup');
      const next=o.serialize();
      const find=()=>o.blocks.findIndex((b,i)=>MF.blockText(o.li,b).includes('落款'));
      const start=find(),id=o.getBlock(start).id;
      let resets=0;
      const rebuild=e.viewport.rebuild;
      e.viewport.rebuild=function(){resets++;return rebuild.apply(this,arguments);};
      try{
        const enter=()=>{const at=find();e.enter(at,opts || {});return e.isEditing()&&e.editing===at;};
        const clean=()=>{
          const i=find(),box=a.virt.getMountedElement(i);
          return o.getBlock(i)?.id===id&&!e.isEditing()&&!box?.classList.contains('mf-editing')&&
            !!box?.querySelector('.mf-view')&&!box.querySelector('[contenteditable=true],.mf-code-editor,.mf-math-editor,.mf-raw-editing');
        };
        const undo=enter()&&a.undo()&&a.readDraft()===initial&&clean();
        const shifted=above?find()!==start:find()===start;
        const redo=enter()&&a.redo()&&a.readDraft()===next&&clean();
        const again=enter()&&a.readDraft()===next&&e.commit(false)&&o.serialize()===next;
        return {undo,redo,again,shifted,stable:resets===0};
      }finally{e.viewport.rebuild=rebuild;}
    },raw,opts,above);
    rec('history beyond '+name+' '+(above?'above':'below'),Object.values(r).every(Boolean),r);
  }
};
