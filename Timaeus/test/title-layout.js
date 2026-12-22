'use strict';

module.exports = async function({run,rec,win,wait,sendKey,sendChars,shot}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const web=win.webContents,zoom=web.getZoomFactor(),size=win.getContentSize();
  const initial=await call(()=>__app.settings.fontSize);
  const font=async n=>{
    await call(n=>{const a=__app;if(a.settings.fontSize!==n)a.zoomText(n-a.settings.fontSize)},n);
    await wait(180);
  };
  const title='第十二章　沿着江堤，走到渡口，看见一叶轻舟';
  const subtitle='那天在桥边等船的人与迟来的春天　江上旧事第三次校订（上篇）';
  const text=['# '+title,'## '+subtitle,'“等一等……”  \r\n她问：「船呢？」',
    '## '+('长标题没有句读'.repeat(9)), '## HTTPS://example.org/'+('long'.repeat(24))].join('\r\n\r\n');
  const measure=()=>call(()=>{
    const a=__app, scroller=a.dom.scroller;
    const headings=[...document.querySelectorAll('#write .mf-h')].map(h=>{
      const walker=document.createTreeWalker(h,NodeFilter.SHOW_TEXT),r=document.createRange(),lines=[];
      while(walker.nextNode()) {
        const t=walker.currentNode;
        for(let i=0;i<t.length;i++){
          r.setStart(t,i);r.setEnd(t,i+1);
          const box=r.getBoundingClientRect();
          if(!box.width)continue;
          if(!lines.length||Math.abs(lines.at(-1).top-box.top)>12)lines.push({top:box.top,text:''});
          lines.at(-1).text+=t.data[i];
        }
      }
      return {width:h.clientWidth,flow:getComputedStyle(h).wordBreak,lines:lines.map(l=>l.text),
        over:h.scrollWidth>h.clientWidth+1};
    });
    return {headings,over:scroller.scrollWidth>scroller.clientWidth+1,dirty:a.dirty||!!a.doc.undoStack.length};
  });
  try {
    await font(16);
    web.setZoomFactor(1.5);win.setContentSize(740,719);await wait(165);
    await call(async text=>{
      const a=__app;
      if(!a.dom.outline.classList.contains('hidden'))a.toggleOutline();
      a.setMode('live');await a.openText(text,'江上.md',null);await document.fonts.ready;
    },text);
    await wait(150);
    const m=await measure(),[first,second]=m.headings;
    rec('chapter titles break at punctuation and ideographic spaces without changing the text',
      !m.dirty&&!m.over&&!m.headings.some(h=>h.over)&&first.lines.length===2&&second.lines.length===2&&
      first.lines[0].endsWith('江堤，')&&second.lines[0].trimEnd().endsWith('春天'),m);
    await shot('chapter-wrap');
    await call(title=>{
      __app.editor.enter(0,{placeCaret(view){
        const n=view.querySelector('.mf-h').firstChild;
        getSelection().setBaseAndExtent(n,title.indexOf('渡口'),n,title.indexOf('江堤'));
      }});
    },title);
    await sendChars('中');
    const state=()=>call(()=>{
      const a=__app,s=getSelection(),r=s.rangeCount&&s.getRangeAt(0);
      return {raw:a.doc.serializeDraft(a.editor.snapshotEdit()),selected:s.toString(),
        reverse:!s.isCollapsed&&r&&r.startContainer===s.focusNode&&r.startOffset===s.focusOffset};
    });
    const changed=await state();
    rec('typing across the title line break replaces the reversed span once',
      changed.raw===text.replace('江堤，走到','中'),changed);
    await sendKey('Z',['control']);await wait(85);
    const back=await state();
    rec('undo restores the title selection direction, CRLF and hard break',
      back.raw===text&&back.reverse&&back.selected==='江堤，走到',back);
    await call(()=>__app.focusReader());
    await font(20);
    const larger=await measure();
    rec('increasing the font releases the chapter break constraint at the same window width',
      larger.headings[0].width===first.width&&larger.headings[0].flow!=='keep-all'&&!larger.over&&!larger.dirty,
      {width:first.width,normal:first.flow,large:larger.headings[0].flow,initial});
    await font(16);
    web.setZoomFactor(2);await wait(210);
    const narrow=await measure();
    rec('very narrow chapters and long unbroken text stay within the reading column',
      narrow.headings.length>=2&&!narrow.over&&narrow.headings.every(h=>!h.over&&h.flow!=='keep-all')&&
      !narrow.dirty&&await call(text=>__app.doc.serialize()===text,text),narrow);
  } finally {
    await font(initial);
    web.setZoomFactor(zoom);win.setContentSize(...size);await wait(170);
  }
};
