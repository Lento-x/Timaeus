'use strict';

// Cutting inside a wrapper must leave its authored delimiters and destination
// on the surviving side. A pasted fragment brings its own formatting.
module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const ctrl=k=>sendKey(k,['control']);
  const middle='靠岸[^潮]，$x^2$ 与 $\\frac{a$。桥上的人停住了';
  const open=async(md,from,to)=>{
    await call(async (md,from,to)=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(md,'船篷.md',null);
      e.enter(0,{placeCaret(view){
        const point=word=>{
          const walker=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
          while(walker.nextNode()){
            const t=walker.currentNode,at=t.data.indexOf(word);
            if(at>=0)return [t,at];
          }
          throw Error('Missing '+word);
        };
        getSelection().setBaseAndExtent(...point(to),...point(from));
      }});
    },md,from,to);
    await wait(35);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),r=s.rangeCount&&s.getRangeAt(0);
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),focus:e.activeView()===document.activeElement,
      collapsed:s.isCollapsed,reverse:!!r&&!s.isCollapsed&&s.focusNode===r.startContainer&&s.focusOffset===r.startOffset,
      selected:s.toString(),message:a.dom.toast.textContent,depth:a.doc.undoStack.length,local:e._draftHistory?.pos};
  });
  const paste=()=>call(()=>__app.editor.pasteMarkdownText('泊**岸**'));
  const cases=[
    ['bold','**','**'],['underscore','__','__'],['mark','==','=='],['strike','~~','~~'],
    ['code','\x60','\x60'],['italic','_','_'],['HTML','<u>','</u>'],
    ['link','[','](./%E6%B1%9F.md#岸 "泊舟")'],['double','**_','_**'],
    ['cluster','**','**','e\u0301👩‍💻'],['whole','**','**','']
  ];
  const note='\n\n[^潮]: 留注。\r\n';
  for(const [owner,prefix,split,suffix,styles] of [
    ['task','> - [X]  江边的','\r\n> - [ ]  ','脚步，又回头看了一眼。  \r\n> - [ ] 收绳'+note,cases],
    ['prose','江边的','\n\n','脚步，又回头看了一眼。  '+note,[cases[4],cases[7],cases[10]]],
    ['heading','## 江边的','\n\n','脚步，又回头看了一眼。'+note,[cases[0],cases[7]]],
  ]) for(const [label,start,end,kept='小船'] of styles){
    const left=kept?prefix+start+kept:prefix,right=kept?end:'';
    const raw=prefix+start+kept+'慢慢'+end+middle+suffix;
    for(const op of ['type','Delete','Backspace','Enter','paste']){
      await open(raw,'慢慢','脚步');
      const before=await state();
      if(op==='type')await sendChars('新');
      else if(op==='paste')await paste();
      else await sendKey(op);
      const after=await state();
      await sendChars('中');const typed=await state();
      const next=op==='Enter'?left+right+split+'¦':op==='paste'?left+right+'泊**岸**¦':
        left+(op==='type'?'新':'')+'¦'+right;
      const changed=next.replace('¦','')+suffix,continued=next.replace('¦','中')+suffix;
      await ctrl('Z');const once=await state();
      if(once.raw!==raw)await ctrl('Z');
      const undo=await state();
      const valid=before.reverse&&after.raw===changed&&after.focus&&after.collapsed&&typed.raw===continued&&
        (once.raw===changed||op==='type'&&once.raw===raw)&&undo.raw===raw&&undo.reverse&&undo.selected===before.selected;
      rec('style cut '+owner+' '+label+' '+op,valid,valid?{selected:before.selected.length}:
        {before,after,typed,once,undo,changed,continued});
    }
  }
};
