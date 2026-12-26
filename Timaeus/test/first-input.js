'use strict';

// One case per new process and isolated profile. Chromium supplies actual
// composition events here, not the Windows input method or candidate window.
module.exports=async function({run,rec,win,wait,sendKey,shot,scenario}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const [kind,action]=scenario.split('-');
  const samples={
    reading:'一叶轻舟过江南。', paragraph:'一叶轻舟过江南。',
    strong:'一叶**轻舟**过江南。',link:'一叶[轻舟](boat.md)过江南。',
    virtual:'一叶轻舟\n\n'+Array.from({length:5000},(_,i)=>'江岸第'+i+'段。').join('\n\n')+'\n\n## 下一节\n\n平安过江南。',
    table:'| 船 | 方向 |\r\n|---|---:|\r\n| 轻舟 | 东 |',
    code:'~~~js\r\n轻舟 + 2\r\n~~~',math:'$$\n轻舟 + x\n$$',
    html:'<div>轻舟</div>',source:'一叶轻舟过江南。'
  };
  const raw=samples[kind],cancel=action==='cancel';
  if (!raw || !['cancel','confirm'].includes(action)) throw Error('Unknown first input case');
  const expected=kind==='virtual'?'一叶中过江南。':
    raw.replace('轻舟',kind==='link'?'轻舟中':kind==='strong'?'轻中舟':'中');
  const debug=win.webContents.debugger,disconnect=require('./debug-session')(debug);
  const compose=text=>debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  try {
    const initial=await call(async(kind,raw)=>{
      const a=__app,e=a.editor,v=a.virt;
      const fresh=e._editSession===0 && !e.isEditing();
      await a.openText(raw,'首笔.md',null);
      if(kind==='reading'||kind==='virtual') {
        const last=a.blocks.length-1;
        const pos=(i,n)=>({blockIdx:i,blockId:a.blocks[i].id,charOffset:n});
        a.dom.scroller.focus({preventScroll:true});
        e.showSelection(pos(0,2),pos(last,kind==='virtual'?2:4),true);
        if(kind==='virtual') {
          v.scrollToIndex(5000,'center');v.render(true);
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        }
      } else if(kind==='source') {
        await a.setMode('source');
        const cm=a.sourcePane.cm;cm.focus();cm.setSelection({line:0,ch:4},{line:0,ch:2});
      } else {
        e.enter(0);
        if(!e.rich) {
          const field=document.activeElement, at=field.value.indexOf('轻舟');
          field.setSelectionRange(at,at+2,'backward');
        } else {
          const view=e.activeView(),tag={strong:'strong',link:'a',table:'td',paragraph:'p'}[kind];
          const root=view.querySelector(tag);
          const it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
          while(it.nextNode()) {
            const n=it.currentNode,at=n.data.indexOf('轻舟');
            if(at<0) continue;
            if(kind==='link'||kind==='strong')getSelection().collapse(n,at+(kind==='link'?2:1));
            else getSelection().setBaseAndExtent(n,at+2,n,at);
            break;
          }
          e.updateContext();
        }
      }
      window.firstInputLog={start:0,end:[]};
      for(const target of [document,a.dom.scroller.editContext].filter(Boolean)){
        target.addEventListener('compositionstart',()=>window.firstInputLog.start++,true);
        target.addEventListener('compositionend',event=>window.firstInputLog.end.push({
          source:event.target.constructor.name,value:event.data}),true);
      }
      return {fresh,mode:a.mode,mounted:v.nodes.size,off:!v.getMountedElement(0)&&!v.getMountedElement(a.blocks.length-1)};
    },kind,raw);
    const state=()=>call(()=>{
      const a=__app,e=a.editor,s=getSelection(),c=a.dom.scroller.editContext,cm=a.sourcePane?.active&&a.sourcePane.cm;
      const f=document.activeElement,field=!cm&&typeof f.selectionStart==='number',b=e.getDocSelectionBounds();
      const text=c?.text||cm&&cm.getValue()||field&&f.value||e.activeView()?.textContent||'';
      const rev=b?b.reversed:cm?CodeMirror.cmpPos(cm.getCursor('anchor'),cm.getCursor())>0:
        field?f.selectionDirection==='backward':s.anchorNode===s.focusNode && s.anchorOffset>s.focusOffset;
      const draft=a.readDraft(),hint=document.querySelector('.mf-selection-preedit');
      const r=hint?.getBoundingClientRect(), box=a.dom.scroller.getBoundingClientRect();
      const visible=!!r && !!r.width && !!r.height && r.left>=box.left && r.top>=box.top &&
        r.bottom<=box.bottom && r.right<=box.right && hint.checkVisibility({visibilityProperty:true});
      // The union rectangle of a cross-chapter selection includes the
      // entire blank margin. Check the actual mounted lines of prose.
      let covers=false;
      if(r) {
        const it=document.createTreeWalker(a.dom.content,NodeFilter.SHOW_TEXT),row=new Range();
        while(it.nextNode()&&!covers) {
          if(!it.currentNode.data.trim()) continue;
          row.selectNodeContents(it.currentNode);
          covers=Array.from(row.getClientRects()).some(t=>t.width && t.height &&
            r.top<t.bottom && r.bottom>t.top && r.right>t.left && r.left<t.right);
        }
      }
      return {rev,hint:hint?.textContent,visible,covers,
        steps:a.doc.undoStack.length+(e._draftHistory?.pos||0)+(a.sourcePane?.steps?.length||0),range:b?[b.start.blockIdx,b.start.charOffset,b.end.blockIdx,b.end.charOffset]:
        cm?[cm.getCursor('anchor').ch,cm.getCursor().ch]:field?[f.selectionStart,f.selectionEnd]:[s.anchorOffset,s.focusOffset],
        composing:!!(e.composing||a.sourcePane?.composing),candidate:/zhong|z/.exec(text)?.[0],
        original:a.doc.serialize()===window.firstRaw,dirty:a.dirty,history:a.doc.undoStack.length,
        draft:draft===window.firstRaw?'original':draft?.slice(0,65),mode:a.mode,...window.firstInputLog};
    });
    await call(()=>{window.firstRaw=__app.doc.serialize();});
    const before=await state();
    await compose('z');await wait(45);
    const first=await state();
    await compose('zh');await compose('zhong');await wait(60);
    const pending=await state();
    const virtual=kind==='reading'||kind==='virtual';
    if(virtual && !cancel) await shot('first-composition-'+kind);
    const guard=await call(async()=>{
      const a=__app,mode=a.mode;
      if(!a.editor.composing && !a.sourcePane?.composing) return false;
      const show=a.showDialog,save=PF.save,as=PF.saveAs;
      let dialogs=0,writes=0;
      a.showDialog=async()=>{dialogs++;return 'cancel';};
      PF.save=PF.saveAs=async()=>{writes++;return {canceled:true};};
      try {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
          key:'Enter',keyCode:229,bubbles:true,cancelable:true,isComposing:true}));
        await a.setMode(mode==='live'?'source':'live');
        const blocked=!await a.save() && await a.confirmWindowClose()==='cancel';
        return blocked && !dialogs && !writes && a.mode===mode && !a.undo() &&
          !a.commitActiveEdit() && a.doc.serialize()===window.firstRaw;
      } finally {a.showDialog=show;PF.save=save;PF.saveAs=as;}
    });
    if(cancel) await compose('');
    else await debug.sendCommand('Input.insertText',{text:'中'});
    await wait(90);
    const result=await state(),exact=await call(text=>__app.readDraft()===text,cancel?raw:expected);
    if(!cancel) await sendKey('Z',['control']);
    const back=await state();
    const same=JSON.stringify(before.range)===JSON.stringify(back.range) && before.rev===back.rev;
    rec('fresh first input '+scenario,
      initial.fresh && (kind!=='virtual'||initial.off) && first.composing && pending.composing && first.original &&
      pending.original && first.candidate==='z' && pending.candidate==='zhong' && guard && !result.composing &&
      (!virtual || !first.covers && !pending.covers) &&
      (!virtual || first.visible && first.hint==='z' && pending.visible && pending.hint==='zhong') &&
      !result.hint && !back.hint && exact && result.dirty===!cancel && result.start===1 &&
      result.end.length>=1 && result.end.filter(e=>e.value).map(e=>e.value).join('')===(cancel?'':'中') &&
      result.steps===Number(!cancel) && same && !back.dirty && back.draft==='original' && !back.steps,
      {initial,before,first,pending,guard,result,exact,back});
  } finally {disconnect();}
};
