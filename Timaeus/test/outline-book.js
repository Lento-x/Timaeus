'use strict';
module.exports = async function ({run,rec,sendKey,wait}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw = Array.from({length:120},(_,i) => '## 第'+(i+1)+'回　江中看轻舟　过渡口再问归程\n\n舟人答曰，风正好。').join('\n\n');
  const first = await call(async raw => {
    const a=__app;
    await a.openText(raw,'一百二十回.md');
    a.showSidebarTab('outline');
    const v=a._outlineView;
    v.focusRow(0);
    return {height:v.el.clientHeight,row:v.el.querySelector('.ol-row').offsetHeight,
      items:v.rows.length,mounted:v.buttons.size,
      logical:v.buttons.get(v.rows[0].id)?.parentElement.getAttribute('aria-setsize')};
  },raw);
  rec('an ordinary 120-chapter book has only a viewport of controls and reports the full list size',
    first.items===120&&first.row>=24&&first.row<=28&&first.mounted<=Math.ceil(first.height/first.row)+13&&first.logical==='120',first);
  const fast = await call(async () => {
    const v=__app._outlineView, el=v.el, focus=document.activeElement;
    const frame=()=>new Promise(r=>requestAnimationFrame(r));
    const hits=[];
    const row=el.querySelector('.ol-row').offsetHeight;
    const padding=parseFloat(getComputedStyle(el).paddingTop);
    for (const part of [1,.25,.81,.04,.65,.42,0]) {
      el.scrollTop=part*(el.scrollHeight-el.clientHeight);
      await frame();
      const {top,bottom,left,width}=el.getBoundingClientRect();
      const first=Math.max(0,Math.ceil((el.scrollTop-padding)/row));
      const end=Math.min(v.rows.length,Math.floor((el.scrollTop+el.clientHeight-padding)/row));
      const missing=[];
      for (let i=first;i<end;i++) {
        const y=top+padding+(i+.5)*row-el.scrollTop;
        const item=document.elementFromPoint(left+width/2,y)?.closest('.ol-item');
        if(y>=bottom||Number(item?.dataset.id)!==v.rows[i].id) missing.push(i);
      }
      hits.push({first,end,missing,kept:focus===document.activeElement});
    }
    return hits;
  });
  rec('a jump of multiple outline pages leaves every onscreen chapter clickable with keyboard focus retained',
    fast.every(s=>s.end>s.first&&s.kept&&!s.missing.length),fast);
  await sendKey('End');
  await wait(100);
  const last = await call(() => {
    const el=document.activeElement;
    return {text:el.textContent.slice(0,15),at:el.parentElement.getAttribute('aria-posinset'),
      stops:__app.dom.outlineList.querySelectorAll('.ol-item[tabindex="0"]').length};
  });
  await sendKey('Home');
  await wait(80);
  const back=await call(raw => document.activeElement.textContent.startsWith('第1回') &&
    __app.serialize()===raw&&!__app.dirty&&!__app.doc.undoStack.length,raw);
  rec('End and Home reach the last and first logical chapters and keep one tab stop without editing',
    last.text.startsWith('第120回')&&last.at==='120'&&last.stops===1&&back,{last,back});
};
