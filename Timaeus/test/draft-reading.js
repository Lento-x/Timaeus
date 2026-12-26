'use strict';

// Observing the writing surface must not be the act that commits the edit.
// Compare DOM node identities inside the renderer, not just printed text.
module.exports = async function({run,rec,sendKey,sendChars,wait,win}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const sample='> - 江心的**轻舟**靠岸。[^水尺]\r\n\r\n[^水尺]: 春水。  \n';
  const typed=sample.replace('轻舟','轻中舟');
  const debug=win.webContents.debugger, disconnect=require('./debug-session')(debug);
  const compose=text=>debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  async function check(name,expected) {
    const state=await call(()=>{
      const a=__app,e=a.editor,p=a.sourcePane, d=a.doc, s=getSelection();
      const snap=()=>[a._docId,d.revision,d.changeSeq,d.partitionEpoch,e.editing,e._editSession,e._draftRevision,
        d.undoStack.length,d.redoStack.length,e._draftHistory?.entries.length,e._draftHistory?.pos,p?.steps?.length,
        a.dirty,a.virt.nodes.size,e.composing,!!p?.composing,s.anchorOffset,s.focusOffset,s.toString(),
        p?.active?p.cm.listSelections():null,document.activeElement.tagName];
      const refs=()=>[s.anchorNode,s.focusNode,document.activeElement,e.activeView(),e._draftHistory];
      const before=snap(), nodes=refs();
      let commits=0;
      const commit=a.commitActiveEdit;
      a.commitActiveEdit=function(...args){commits++;return commit.apply(this,args)};
      try {
        const reads=[a.readDraft(),a.readDraft()];
        const after=snap();
        return {reads,commits,stable:JSON.stringify(before)===JSON.stringify(after)&&refs().every((n,i)=>n===nodes[i]),
          before,after};
      } finally {a.commitActiveEdit=commit;}
    });
    rec('reading twice leaves '+name+' untouched',
      state.reads.every(v=>v===expected)&&state.commits===0&&state.stable,state);
  }
  try {
    await call(async sample=>{
      const a=__app;
      await a.setMode('live');
      await a.openText(sample,'渡口.md',null);
      a.editor.enter(0,{placeCaret(view){getSelection().collapse(view.querySelector('strong').firstChild,1)}});
    },sample);
    await sendChars('中');
    await check('a pending edit inside a quoted list',typed);
    await call(()=>{
      const n=__app.editor.activeView().querySelector('strong').firstChild;
      getSelection().setBaseAndExtent(n,3,n,1);
    });
    await check('a backward selection across the newly typed character',typed);
    await compose('zhong');
    await wait(60);
    await check('an unconfirmed composition over an earlier draft',null);
    await compose('');
    await wait(60);
    await check('the range restored by IME cancellation',typed);
    await sendKey('Z',['control']);
    await check('a draft with redo still available',sample);
    await sendKey('Y',['control']);
    const explicit=await call(()=>{
      const a=__app;
      const pending=a.editor.hasUncommittedChanges() && !a.doc.undoStack.length;
      const ok=a.commitActiveEdit();
      return {pending,ok,steps:a.doc.undoStack.length,model:a.doc.serialize(),closed:!a.editor.isEditing()};
    });
    rec('only an explicit commit writes the revised quote once',
      explicit.pending&&explicit.ok&&explicit.steps===1&&explicit.model===typed&&explicit.closed,explicit);
    await call(async()=>{
      const a=__app;
      await a.openText('舟','空稿.md',null);
      a.editor.enter(0);
      a.editor.selectText(a.editor.activeView(),'舟');
    });
    await sendKey('Backspace');
    await check('an intentionally empty draft','');
    await call(async()=>__app.openText('岸','另一本.md',null));
    await check('a newly installed manuscript','岸');
    await call(async()=>{
      const a=__app;
      await a.setMode('source');
      a.sourcePane.cm.focus();
      a.sourcePane.cm.setCursor({line:0,ch:0});
    });
    await sendChars('中');
    await compose('zhong');
    await wait(60);
    await check('accepted source steps during an IME candidate','中岸');
    await compose('');
    await wait(60);
    await check('a pending source step after cancellation','中岸');
    const accepted=await call(()=>{
      const a=__app;
      return a.commitActiveEdit()&&a.doc.serialize()==='中岸'&&a.doc.undoStack.length===1;
    });
    rec('the pending source step is accepted once on request',accepted);
  } finally {
    disconnect();
    await call(()=>__app.setMode('live'));
  }
};
