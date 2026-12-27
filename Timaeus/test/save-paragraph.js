'use strict';
const fs = require('node:fs'), path = require('node:path');

module.exports = async function ({run,rec,sendKey,sendChars,dir}) {
  const call = (f,...args) => run('('+f+')(...'+JSON.stringify(args)+')');
  const folder = fs.mkdtempSync(path.join(dir,'笔下 '));
  const key = k => sendKey(k,['control']);
  const bytes = value => Buffer.from('\ufeff'+value);
  const tail = '\r\n\r\n另一段落。  \n\n[^岸]: 江南。\n';
  const begin = async (file,side) => {
    const a = __app, e = a.editor;
    await a.setMode('live');
    await a.openDoc(await PF.read(file));
    const idx = a.blocks.findIndex(b=>MF.blockText(a.li,b).includes('甲乙'));
    a.virt.scrollToIndex(idx,'center');
    e.enter(idx);
    const view=e.activeView(), s=getSelection();
    let at=view.textContent.indexOf('甲乙')+1;
    const w=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
    if (!at) throw Error('Cannot find the expected text');
    while(w.nextNode()) {
      const n=w.currentNode;
      if (at<n.length || at===n.length && !side) {
        s.collapse(n,at);
        const y=s.getRangeAt(0).getBoundingClientRect().top;
        const box=a.dom.scroller.getBoundingClientRect();
        a.virt.setScrollTop(a.virt.getScrollTop()+y-box.top-box.height/2);
        e.syncRichHistoryCaret(view);
        return;
      }
      at-=n.length;
    }
    throw Error('No insertion point');
  };
  const remember = reverse => {
    const a=__app, e=a.editor, view=e.activeView(), s=getSelection();
    if (reverse) {
      const node=s.focusNode, i=node.data.indexOf('落款');
      if (i<0) throw Error('No phrase to select');
      s.setBaseAndExtent(node,i+2,node,i);
    }
    const r=s.getRangeAt(0).getBoundingClientRect();
    window.__savedLine = {view,node:s.focusNode,offset:s.focusOffset,session:e._editSession,
      y:r.top,history:a.doc.undoStack.length,rev:a.doc.revision};
    return {visible:!!e.navigationCaret(),selected:s.toString(),draft:e.changed};
  };
  const state = expected => {
    const a=__app,e=a.editor,b=window.__savedLine,s=getSelection();
    const same=e.activeView()===b.view;
    return {
      exact:a.readDraft()===expected, applied:a.doc.serialize()===expected,
      focus:e.activeView()===document.activeElement, dirty:a.dirty,
      same, node:s.focusNode===b.node&&s.focusOffset===b.offset,
      newSession:e._editSession!==b.session, delta:a.doc.undoStack.length-b.history,
      selected:s.toString(), reverse:s.anchorNode===s.focusNode&&s.anchorOffset>s.focusOffset,
      drift:s.rangeCount?Math.abs(s.getRangeAt(0).getBoundingClientRect().top-b.y):null
    };
  };
  // At the split, an offset can be the end of one text node or the
  // beginning of its neighbour. Keep the actual point in both cases.
  // Other block types and paragraphs with widgets must use a fresh view.
  for (const [name,body,keep,side=false,reverse=false] of [
    ['plain','江上甲乙舟',true],
    ['backwards','正文落款短句，甲乙舟',true,false,true],
    ['emphasis','江**水**月'.repeat(520)+'甲乙'+'山*舟*石'.repeat(520),true],
    ['left','河'.repeat(65535)+'甲乙'+'云'.repeat(32000),true],
    ['right','河'.repeat(65535)+'甲乙'+'云'.repeat(32000),true,true],
    ['next','河'.repeat(65536)+'甲乙'+'舟'.repeat(3000),true],
    ['link','见[往录](./江.md)一文，甲乙舟',false],
    ['footnote','河畔[^岸]，题记甲乙舟',false],
    ['source-space','江&thinsp;河，题记甲乙舟',false],
    ['title','## 夏日甲乙',false],
    ['quote','> 初夏甲乙舟',false],
    ['table','| 标题 | 岸 |\r\n|---|---|\r\n| 甲乙 | 舟 |',false]
  ]) {
    const file=path.join(folder,name+'.md');
    const original=body+tail, first=original.replace('甲乙','甲中乙');
    const next=reverse?first.replace('落款','文'):first.replace('甲中乙','甲中文乙');
    fs.writeFileSync(file,bytes(original),{flag:'wx'});
    await call(begin,file,side);
    await sendChars('中');
    const before=await call(remember,reverse);
    await key('S');
    await run('Promise.resolve(__app._savePromise).then(()=>true)');
    const saved=await call(state,first), disk=fs.readFileSync(file).equals(bytes(first));
    await sendChars('文');
    const typed=await call(state,next);
    await key('Z');
    const one=await call(state,first);
    await key('Z');
    const two=await call(state,original);
    await key('Y');
    const redo=await call(state,first);
    await key('Y');
    const again=await call(state,next);
    await key('S');
    await run('Promise.resolve(__app._savePromise).then(()=>true)');
    const final=fs.readFileSync(file).equals(bytes(next));
    await call(async file=>{
      const a=__app;
      delete window.__savedLine;
      await a.openDoc(await PF.read(file));
    },file);
    const reopen=await call(text=>__app.readDraft()===text&&!__app.dirty,next);
    const pass=before.draft&&before.visible&&disk&&saved.exact&&saved.applied&&!saved.dirty&&saved.focus&&
      saved.delta===1&&saved.newSession&&saved.same===keep&&(!keep||saved.node&&saved.drift!=null&&saved.drift<=1)&&
      (!reverse||saved.selected==='落款'&&saved.reverse&&one.selected==='落款'&&one.reverse)&&
      typed.exact&&typed.dirty&&one.exact&&!one.dirty&&two.exact&&two.dirty&&redo.exact&&!redo.dirty&&
      again.exact&&again.dirty&&final&&reopen;
    rec('Ctrl+S at the same line, two undo and redo steps, reopen '+name,pass,
      pass ? {same:saved.same,dy:saved.drift,reopen} : {before,saved,disk,typed,one,two,redo,again,final,reopen});
  }
  await interruptedCommit(run,rec);
};

// Fail each side of the receipt separately, including the new comparison
// and the first snapshot of the continued session. Never retry acceptance.
async function interruptedCommit(run,rec) {
  const attempt=async mode=>{
    const a=__app, e=a.editor;
    const raw='第一句，甲乙。'+(mode==='remount'?'[落款](./稿.md)':'')+'\r\n\r\n第二段。\n';
    const current=raw.replace('甲乙','甲中乙'), next=raw.replace('甲乙','甲中文乙');
    await a.setMode('live');
    await a.openText(raw,'笔下.md',null);
    e.enter(0,{placeCaret(view){getSelection().collapse(view.querySelector('p').firstChild,5);}});
    const view=e.activeView(), oldSession=e._editSession, oldDoc=a.doc;
    const type=s=>document.execCommand('insertText',false,s);
    const setup=type('中')&&a.readDraft()===current;
    const before=a.doc.revision, oldUndo=a.doc.undoStack.length;
    const targets = {
      verify:[MF,'renderBlock'], history:[e,'startRichHistory'],
      layout:[a.virt,'replaceRange'], late:[a.virt,'replaceRange'], report:[a,'reportEdit'],
      notice:[e.window,'onDirtyChange'], ui:[e.ui,'hideTip'],
      focus:[e,'revealEditingCaret'], remount:[e,'enterKeepingScroll'], close:[e,'scheduleContext']
    };
    const cleanups=[];
    function replace(o,k,f){
      const own=Object.hasOwn(o,k),old=o[k];
      if(typeof old!=='function')throw Error('unknown '+k);
      o[k]=function(...args){return f(()=>old.apply(this,args));};
      cleanups.push(()=>own?o[k]=old:delete o[k]);
    }
    let failures=0, attempts=0;
    const inject=()=>{failures++;throw Error('injected '+mode);};
    const result={};
    try{
      replace(oldDoc,'applyEdit',invoke=>{
        attempts++;
        if(mode==='reject'){failures++;return null;}
        if(mode==='throw')inject();
        return invoke();
      });
      if(targets[mode]){
        const [o,k]=targets[mode];
        replace(o,k,invoke=>{
          if(failures)return invoke();
          if(mode==='late')invoke();
          inject();
        });
      }
      if(mode==='composition')e.composing=true;
      result.accepted=a.commitActiveEdit({keepEditing:true});
    } finally {
      e.composing=false;
      for(const f of cleanups.reverse())f();
    }
    const rejected=['composition','reject','throw'].includes(mode);
    const state={
      failures,attempts,setup,expected:result.accepted===!rejected,
      live:a.readDraft()===current, model:oldDoc.serialize()===(rejected?raw:current),
      delta:oldDoc.undoStack.length-oldUndo, revision:oldDoc.revision!==before,
      active:e.activeView()===document.activeElement,same:e.activeView()===view,
      session:e._editSession!==oldSession, dirty:a.dirty
    };
    state.retry=!rejected||a.commitActiveEdit({keepEditing:true});
    state.once=oldDoc.undoStack.length===oldUndo+1&&oldDoc.serialize()===current;
    state.typed=type('文')&&a.readDraft()===next;
    state.undo=a.undo()&&a.readDraft()===current;
    state.back=a.undo()&&a.readDraft()===raw;
    state.forward=a.redo()&&a.readDraft()===current;
    const pass=setup&&failures===(mode==='composition'?0:1)&&attempts===(mode==='composition'?0:1)&&
      state.expected&&state.live&&state.model&&state.active&&state.dirty&&state.delta===(rejected?0:1)&&
      state.revision===!rejected&&state.session===!rejected&&(!rejected||state.same)&&
      state.retry&&state.once&&state.typed&&state.undo&&state.back&&state.forward;
    return {pass,...state};
  };
  for(const mode of ['verify','history','layout','late','report','notice','ui','focus','remount','close','composition','reject','throw']){
    const r=await run('('+attempt+')('+JSON.stringify(mode)+')');
    rec('continue after '+mode,r.pass,r);
  }
}
