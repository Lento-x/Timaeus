'use strict';

module.exports=async function({run,rec,sendKey,sendChars,wait,shot}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const prose='桥上几片树叶慢慢落下来，江心的渔舟却已经走远。';
  const raw=Array.from({length:25},(_,i)=>'第'+(i+1)+'日，'+prose.repeat(4)).join('\n\n');
  for (const top of [10,130]) {
    await call(async(raw,top)=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(raw,'舟中札记.md',null);
      a.virt.scrollToIndex(8,'center');
      e.enter(8,{atStart:true});
      const p=e.activeView().querySelector('p');
      const t=[...p.childNodes].find(n=>n.data?.includes('树叶')),r=document.createRange();
      const at=t.data.indexOf('树叶');
      r.setStart(t,at);r.setEnd(t,at+2);
      a.dom.scroller.scrollTop+=r.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top-top;
    },raw,top);
    await wait(180);
    await call(()=>{
      const e=__app.editor,t=[...e.activeView().querySelector('p').childNodes].find(n=>n.data?.includes('树叶'));
      const at=t.data.indexOf('树叶');getSelection().setBaseAndExtent(t,at+2,t,at);
      e.updateContext();
    });
    await wait(120);
    const position=await call(()=>{
      const a=__app,s=getSelection(),range=s.getRangeAt(0),box=range.getBoundingClientRect();
      const all=document.createRange();all.selectNodeContents(range.startContainer.parentNode);
      const next=[...all.getClientRects()].find(r=>r.top>box.bottom-1);
      const bar=a.dom.floatBar.getBoundingClientRect(),view=a.dom.scroller.getBoundingClientRect();
      const hits=r=>r&&r.top<bar.bottom&&r.bottom>bar.top&&r.right>bar.left&&r.left<bar.right;
      const offsets=r=>r&&[r.top-view.top,r.bottom-view.top].map(Math.round);
      return {shown:!!bar.width,clear:!hits(box)&&!!next&&!hits(next),
        inView:bar.top>=view.top&&bar.bottom<=view.bottom&&bar.left>=view.left&&bar.right<=view.right,
        bar:offsets(bar),selected:offsets(box),next:offsets(next),text:s.toString()};
    });
    if(top===10&&shot)await shot('float-top');
    rec('inline tools clear both the selection and its following line at '+top,
      position.text==='树叶'&&position.shown&&position.inView&&position.clear,position);
    await sendKey('B',['control']);await sendChars('中');
    const state=()=>call(()=>{
      const a=__app,s=getSelection();
      return {line:a.doc.serializeDraft(a.editor.snapshotEdit()).split('\n\n')[4],
        reverse:!!s.rangeCount&&!s.isCollapsed&&s.anchorOffset>s.focusOffset};
    });
    const typed=await state();
    await sendKey('Z',['control']);await sendKey('Z',['control']);const back=await state();
    rec('inline shortcut and 中 still restore the reverse selection at '+top,
      typed.line===raw.split('\n\n')[4].replace('树叶','**中**')&&back.line===raw.split('\n\n')[4]&&back.reverse,
      {typed,back});
  }
};
