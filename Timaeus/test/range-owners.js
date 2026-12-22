'use strict';

module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const ctrl=k=>sendKey(k,['control']);
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),r=s.rangeCount&&s.getRangeAt(0);
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),selected:s.toString(),focus:e.activeView()===document.activeElement,
      endpoints:[s.anchorNode?.textContent,s.anchorOffset,s.focusNode?.textContent,s.focusOffset],
      reversed:!!r&&!s.isCollapsed&&s.focusNode===r.startContainer&&s.focusOffset===r.startOffset,
      message:a.dom.toast.textContent,history:a.doc.undoStack.length,session:e._draftHistory?.pos,dirty:a.dirty};
  });
  const open=async(md,word='小船')=>{
    await call(async (md,word)=>{
      const a=__app,e=a.editor;a.setMode('live');await a.openText(md,'范围.md',null);
      a.dom.toast.textContent='';
      e.enter(0,{placeCaret(v){
        const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const t=w.currentNode,i=t.data.indexOf(word);
          if(i>=0){getSelection().setBaseAndExtent(t,i+word.length,t,i);return;}
        }
        throw Error(word);
      }});
    },md,word);
    await wait(40);
  };
  for (const [raw,expected,k='['] of [
    ['- 前文\r\n- 小船\n- [x] 另项  \r\n','- 前文\r\n1. 小船\n- [x] 另项  \r\n'],
    ['- [X]  小船\n- 尾声','1. [X]  小船\n- 尾声'],
    ['3) 前文\n4) 小船\n5) 尾声','3) 前文\n- 小船\n5) 尾声',']'],
    ['> - 甲乙\n> - 小船\n> - [ ] 收绳','> - 甲乙\n> 1. 小船\n> - [ ] 收绳'],
    ['> 7. [x]  小船\n> 8. 后文','> - [x]  小船\n> 8. 后文',']'],
    ['> - 航记\n>   - 小船\n>   - 另一项','> - 航记\n>   1. 小船\n>   - 另一项'],
    ['[^潮]: - 小船\r\n    - 另项','[^潮]: 1. 小船\r\n    - 另项'],
    ['- **小船**靠岸[^注]\n- 尾声\n\n[^注]: 注释','1. **小船**靠岸[^注]\n- 尾声\n\n[^注]: 注释']
  ]) {
    await open(raw);
    await sendKey(k,['control','shift']);const after=await state();
    await sendChars('中');const next=await state();
    await ctrl('Z');const once=await state();
    await ctrl('Z');const undo=await state();
    rec('change only the selected marker in '+JSON.stringify(raw),
      after.raw===expected&&after.reversed&&after.selected==='小船'&&next.raw===expected.replace('小船','中')&&
      once.raw===expected&&once.reversed&&undo.raw===raw&&undo.reversed,{after,next,once,undo});
  }

  for (const [kind,md,selector] of [
    ['footnote','> - 船靠岸[^江南]，再启程。\n\n[^江南]: 原注。','.mf-fnref a'],
    ['formula','> - 船靠岸 $x+12$，再启程。','.katex .base .mord'],
    ['broken','> - 船靠岸 $x_{12$，再启程。','.mf-math-error']
  ]) {
    await open(md,'靠岸');
    const located=await call(sel=>{
      const v=__app.editor.activeView(),t=v.querySelector(sel)?.firstChild;
      const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
      while(t&&w.nextNode()){
        const n=w.currentNode,i=n.data.indexOf('启程');
        if(i>=0){getSelection().setBaseAndExtent(n,i,t,1);return true;}
      }
      return false;
    },selector);
    const before=await state();
    await sendKey('Delete');const refused=await state();
    const safe=located&&before.reversed&&refused.raw===md&&refused.reversed&&!!refused.message&&
      // Live delimiters can disappear from Selection.toString() on the next frame.
      JSON.stringify(refused.endpoints)===JSON.stringify(before.endpoints)&&
      !refused.history&&!refused.session&&!refused.dirty;
    await call(()=>{
      const s=getSelection();s.collapse(s.anchorNode,s.anchorOffset);
    });
    await sendChars('中');const more=await state();
    rec('a partial '+kind+' stays selected, then the next safe edit works',
      safe&&more.raw===md.replace('启程','中启程'),{before,refused,more});
  }
};
