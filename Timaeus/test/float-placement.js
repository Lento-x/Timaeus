'use strict';

module.exports=async function({run,rec,sendKey,sendChars,sendMouseClick,wait,shot}){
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

  const note = '# 水边的刻度\r\n\r\n傍晚到北岸，渡船还没有回来。码头上只拴着一叶轻舟，绳结松松地搁在第三层石阶上。\r\n\r\n外公让我找一道铅笔线。我摸着石栏向下找，才发现线就在手下。\n';
  await call(async text => {
    const a=__app;
    await a.openText(text,'水边的刻度.md',null);
    a.editor.enter(2,{placeCaret(view) {
      a.editor.selectText(view,'轻舟');
      const s=getSelection();
      s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    }});
    a.editor.updateContext();
  },note);
  await wait(150);
  const inspect = () => call(() => {
    const a=__app,s=getSelection();
    const bar=a.dom.floatBar.getBoundingClientRect();
    const btn=a.dom.floatBar.querySelector('[data-act=bold]').getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(a.dom.content.querySelector('.mf-h'));
    const title=range.getBoundingClientRect(),selected=s.getRangeAt(0).getBoundingClientRect();
    const gap=selected.top-bar.bottom;
    return {text:s.toString(),reverse:s.anchorOffset>s.focusOffset,top:bar.top,left:bar.left,
      gap,near:bar.width>0&&gap>=4&&gap<=8,clear:bar.left>title.right||bar.top>title.bottom,
      x:Math.round(btn.left+btn.width/2),y:Math.round(btn.top+btn.height/2),
      raw:a.doc.serializeDraft(a.editor.snapshotEdit())};
  });
  const before=await inspect();
  rec('a short heading leaves a close slot above 轻舟 without hiding the next paragraph',
    before.near&&before.clear&&before.text==='轻舟'&&before.reverse&&before.raw===note,before);
  if (before.x && before.y) {
    await sendMouseClick(before.x,before.y);
    const after=await inspect();
    rec('revealing ** keeps the next target in place even across a transient render',
      after.near&&after.clear&&after.raw===note.replace('轻舟','**轻舟**')&&after.reverse&&
      after.left===before.left&&after.top===before.top,{before,after});
    await sendChars('中');
    const typed=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
    await sendKey('Z',['control']);await sendKey('Z',['control']);
    const restored=await inspect();
    await sendKey('Shift');
    const clear=await call(()=>!__app.dom.floatBar.offsetWidth&&getSelection().toString()==='轻舟');
    rec('immediate 中, two undos and Shift preserve the mixed line endings and reverse selection',
      typed===note.replace('轻舟','**中**')&&restored.raw===note&&restored.reverse&&clear,{typed,restored,clear});
  }
};
