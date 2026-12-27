'use strict';
module.exports=async function({run,rec}){
  const rows=await run('('+(async()=>{
    const a=__app,out=[];
    const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const chapter=i=>'## 重名\n\n第'+i+'回，风平浪静。\n\n';
    const raw=Array.from({length:120},(_,i)=>chapter(i)).join('');
    for(const changed of [false,true]){
      await a.openText(raw,'从正文返回源码再切回.md',null);
      await a.setMode('live');
      a.showSidebarTab('outline');
      await frame();
      a.virt.scrollToIndex(a.outline[93].idx+2,'start');
      a.dom.scroller.focus({preventScroll:true});
      await frame();
      const jumped=a.focusOutlineHeading(a.outline[1].id);
      const origin=a._trail.at(-1);
      await a.setMode('source');
      const pane=a.sourcePane,cm=pane.cm;
      if(changed)cm.replaceRange(chapter('增'),{line:0,ch:0});
      const accepted=a.commitActiveEdit();
      const target=a.doc.indexOfId(origin.page.id),expected=a.doc.sourceLineOf(target)-1;
      const returned=a.returnToReading();
      await frame();
      const actual=cm.getCursor('head'), mark=pane.livePosition();
      const arrived=actual.line===expected && cm.hasFocus() && !cm.somethingSelected();
      await a.setMode('live');
      await frame();
      const rect=a.virt.getMountedElement(target)?.getBoundingClientRect();
      const box=a.dom.scroller.getBoundingClientRect();
      const visible=!!rect && rect.bottom>box.top && rect.top<box.bottom;
      const reading=!a.editor.isEditing() && document.activeElement===a.dom.scroller;
      const intact=a.readDraft()===(changed?chapter('增'):'')+raw;
      const restored=!changed || !!a.undo() && a.readDraft()===raw;
      out.push({changed,jumped,accepted,returned,expected,actual,arrived,mark:mark.reading,visible,reading,intact,restored,
        ok:jumped && accepted && returned && arrived && !!mark.reading && visible && reading && intact && restored});
    }
    return out;
  }).toString()+')()');
  for(const r of rows)rec('live reading survives return in source '+(r.changed?'with preceding edits':'without edits'),!!r.ok,r);
};
