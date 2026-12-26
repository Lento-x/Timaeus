'use strict';

// The measuring range is independent of the reader's own choice of anchor.
module.exports = async function ({run,rec,wait,win}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const size = win.getContentSize();
  win.setContentSize(1152,760);
  await wait(140);
  const around = '這一日，風定了，人們從門前的橋上走過。';
  const lead = (around.repeat(7)+'\r\n\r\n').repeat(30);
  const mark = '山重水复疑无路';
  const body = lead + around.repeat(135) + mark + around.repeat(140) + '\r\n\r\n' + lead;
  const initial = await call(() => __app.settings.fontSize);
  async function frame() {
    await wait(140);
    return call(() => {
      const a = __app, {idx,mark,raw} = window.readTest, el = a.virt.getMountedElement(idx);
      const box = a.dom.scroller.getBoundingClientRect();
      const node = el && window.readTest.locate();
      const range = document.createRange();
      let y = null;
      if (node?.data?.includes(mark)) {
        range.setStart(node,node.data.indexOf(mark));
        range.setEnd(node,range.startOffset+1);
        y = Math.round(range.getBoundingClientRect().top-box.top);
      }
      const s = getSelection();
      return {y,height:box.height,selected:s.toString(),reverse:s.anchorOffset>s.focusOffset,
        clean:!a.dirty && a.doc.serialize() === raw && !a.undoStack.length && !a.redoStack.length};
    });
  }
  async function open(raw,select = false) {
    await call(async (raw,mark,select) => {
      const a = __app;
      await a.openText(raw,'重排.md',null);
      const idx = a.blocks.findIndex(b => MF.blockText(a.li,b).includes(mark));
      window.readTest = {idx,mark,raw,locate() {
        const walker = document.createTreeWalker(a.virt.getMountedElement(idx),NodeFilter.SHOW_TEXT);
        let node;
        while (node = walker.nextNode()) if (node.data.includes(mark)) return node;
      }};
      const el = a.virt.scrollToIndex(idx,'start');
      if (select) a.editor.enter(idx);
      const node = window.readTest.locate(), at = node.data.indexOf(mark);
      if (select) getSelection().setBaseAndExtent(node,at+4,node,at);
      const range = document.createRange();
      range.setStart(node,at);
      range.collapse(true);
      a.virt.scrollBy(range.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top-108);
    },raw,mark,select);
    return frame();
  }
  const close = (x,y,limit) => x.clean && y.clean && x.y > 0 && y.y > 0 &&
    x.y < x.height && y.y < y.height && Math.abs(x.y-y.y) <= limit;
  const start = await open(body);
  // The last native PageDown step can be smaller than the zoom tolerance.
  // A subsequent measurement must not undo that real piece of scrolling.
  const beforeTail=await call(()=>__app.virt.getScrollTop());
  await call(()=>__app.virt.scrollBy(1.75));
  await frame();
  const tail=await call(()=>{
    const v=__app.virt, at=v.getScrollTop(), point=v.currentLine();
    v.invalidateAll();
    return {at,after:v.getScrollTop(),line:!!point&&!point.edge};
  });
  rec('the last small step of page scrolling survives the next measurement',
    tail.line&&tail.at>beforeTail+1&&Math.abs(tail.after-tail.at)<=0.5,{beforeTail,tail});
  win.setContentSize(695,760);
  const narrow = await frame();
  await call(() => __app.zoomText(4));
  const large = await frame();
  await call(() => __app.toggleOutline());
  const sidebar = await frame();
  await call(() => __app.toggleOutline());
  const back = await frame();
  rec('reflow in the middle of one tall paragraph keeps the same phrase in the reading area',
    [narrow,large,sidebar,back].every(x => close(start,x,40)),{start,narrow,large,sidebar,back});
  const away = await open(body+'\r\n\r\n## 文末');
  await call(() => {
    const a = __app, {idx} = window.readTest;
    a.editor.enter(idx,{atStart:true});
    getSelection().collapse(a.editor.activeView().querySelector('p').firstChild,1);
  });
  // Scroll back into the middle while the old editing point is still live.
  await call(() => {
    const a = __app, {mark} = window.readTest;
    const node = window.readTest.locate();
    const r = document.createRange();
    r.setStart(node,node.data.indexOf(mark)); r.collapse(true);
    a.virt.scrollBy(r.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top-108);
  });
  await wait(140);
  const reading = await call(() => {
    const a = __app;
    return a.focusOutlineHeading(a.outline.at(-1).id) && a.returnToReading() &&
      !a.editor.isEditing() && document.activeElement === a.dom.scroller;
  });
  const resumed = await frame();
  rec('a distant caret inside the same paragraph cannot intercept typing on return',
    reading && close(away,resumed,2),{reading,away,resumed});
  await call(initial => __app.zoomText(initial-__app.settings.fontSize),initial);
  win.setContentSize(...size);
  await wait(140);

  // Width and height change on successive frames during a native drag.
  // The reference glyph is independent of the point sampled by the reader.
  win.setContentSize(1190,760);
  const reference=await open('岸边的水尺。'.repeat(2050)+mark+'回到岸边。'.repeat(2050));
  const path=[];
  try {
    for (const step of [2,4,6,8,10,12,14,12,10,8,6,4,2,0]) {
      win.setContentSize(1190-step*44,760-step*14);
      path.push(await frame());
    }
    rec('a continuous resize cannot drift down a long paragraph after returning to the original width',
      path.every(p=>close(reference,p,40)) && close(reference,path.at(-1),2),
      {start:reference.y,path:path.map(p=>p.y)});
  } finally {
    win.setContentSize(...size);
    await wait(140);
  }

  const page = lead + '![图]()\r\n\r\n$$\r\nx\r\n$$\r\n\r\n' + mark + around.repeat(4) + '\r\n\r\n' + lead;
  const before = await open(page);
  const imageHeight = await call(async () => {
    const image = document.querySelector('#write .mf-img');
    const old = image.offsetHeight;
    image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="230" height="180"/>');
    await image.decode();
    return image.offsetHeight-old;
  });
  const loaded = await frame();
  const mathHeight = await call(() => {
    const formula = document.querySelector('#write .mf-math-block');
    const old = formula.offsetHeight;
    katex.render('\\begin{matrix}a\\\\b\\\\c\\\\d\\\\e\\end{matrix}',formula,{displayMode:true});
    return formula.offsetHeight-old;
  });
  const math = await frame();
  const fontHeight = await call(async () => {
    const view = __app.dom.content.querySelector('.mf-view'), old = view.offsetHeight;
    const sheet = document.createElement('style');
    sheet.textContent = '#write .mf-view {font-family: TestReader, var(--prose-font)}';
    document.head.appendChild(sheet);
    const face = new FontFace('TestReader','local("Microsoft YaHei"),local("Arial")',{sizeAdjust:'135%'});
    await face.load();
    document.fonts.add(face);
    window.readTest.cleanup = () => { sheet.remove(); document.fonts.delete(face); };
    return view.offsetHeight-old;
  });
  const font = await frame();
  const separated = await call(() => {
    const a = __app, el = a.virt.getMountedElement(window.readTest.idx);
    const formula = document.querySelector('#write .mf-math-block');
    const ok = el.getBoundingClientRect().top >= formula.getBoundingClientRect().bottom-1;
    window.readTest.cleanup();
    return ok;
  });
  rec('a decoded image, typeset formula and late font above a visible line preserve position and bytes',
    separated && imageHeight > 80 && mathHeight > 40 && fontHeight !== 0 && [loaded,math,font].every(x => close(before,x,30)),
    {before,loaded,math,font,imageHeight,mathHeight,fontHeight});

  await open(page);
  await call(() => {
    const a = __app, {idx,mark} = window.readTest;
    a.virt.scrollBy(-210);
    a.editor.enter(idx);
    getSelection().collapse(window.readTest.locate(),mark.length);
  });
  const caret = await frame();
  await call(async () => {
    const image = document.querySelector('#write .mf-img');
    image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480"/>');
    await image.decode();
  });
  const tall = await frame();
  await win.webContents.insertText('中');
  const caretTyped = await call((page,mark) => {
    const a = __app;
    const ok = a.readDraft() === page.replace(mark,mark+'中');
    a.undo();
    return ok && a.doc.serialize() === page;
  },page,mark);
  rec('a visible caret below a delayed tall picture takes priority over the text above',
    close(caret,tall,3) && caretTyped,{caret,tall,caretTyped});

  await open(lead+'![图]()\r\n\r\n'+mark);
  await call(() => __app.virt.setScrollTop(__app.dom.scroller.scrollHeight));
  const last = await frame();
  await call(async () => {
    const image = document.querySelector('#write .mf-img');
    image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="512"/>');
    await image.decode();
  });
  const loadedLast = await frame();
  rec('the final line remains visible after an image at the bottom loads',
    close(last,loadedLast,2),{last,loadedLast});

  // CSSOM scrollHeight and clientHeight are integers. At fractional DPI
  // their difference can exceed the actual bottom by more than one pixel.
  // Reproduce the intermediate size of an image before it decodes.
  const adjust = (gap, immediate) => call((gap,immediate) => {
    const a=__app, s=a.dom.scroller, v=a.virt;
    s.scrollTop=s.scrollHeight-s.clientHeight-gap;
    v.rememberLine();
    const y=window.readTest.locate().parentElement.getBoundingClientRect().top;
    if (immediate) {
      document.querySelector('#write .mf-img').style.height='288px';
      v.invalidateAll();
    }
    return {y,gap:s.scrollHeight-s.clientHeight-s.scrollTop,scroll:v.getScrollTop()};
  },gap,immediate);
  const edge=await adjust(1.5,false);
  const nearEnd=await frame();
  await call(()=>{ document.querySelector('#write .mf-img').style.height='196px'; });
  const resized=await frame();
  rec('rounded bottom keeps the last sentence across a second image resize',
    edge.gap<=2 && close(nearEnd,resized,2),{edge,nearEnd,resized});
  const up=await adjust(50,false);
  await frame();
  const awayFromEnd=await call(()=>{
    document.querySelector('#write .mf-img').style.height='220px';
    __app.virt.invalidateAll();
    return __app.virt.getScrollTop();
  });
  rec('scrolling away from the bottom releases the last sentence',
    Math.abs(up.scroll-awayFromEnd)<=2,{up,awayFromEnd});
  await frame();
  const immediate=await adjust(0,true);
  const settled=await frame();
  const nextY=await call(()=>window.readTest.locate().parentElement.getBoundingClientRect().top);
  rec('End immediately followed by an image resize keeps the final sentence',
    settled.clean && Math.abs(nextY-immediate.y)<=2,{immediate,nextY});
  const zoom=win.webContents.getZoomFactor();
  try {
    win.setContentSize(560,470);
    win.webContents.setZoomFactor(2);
    await wait(180);
    const end=await call(async raw=>{
      const a=__app, s=a.dom.scroller;
      await a.openText(raw,'末句.md',null);
      const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      a.virt.scrollToIndex(a.blocks.length-1,'end');
      await settle();
      s.scrollTop=s.scrollHeight;
      await settle();
      const p=a.virt.getMountedElement(a.blocks.findIndex(b=>b.type==='heading')).querySelector('.mf-view');
      const text=document.createTreeWalker(p,NodeFilter.SHOW_TEXT).nextNode();
      const range=document.createRange();
      range.setStart(text,text.length-1);
      range.setEnd(text,text.length);
      const r=range.getBoundingClientRect(),box=s.getBoundingClientRect();
      return {visible:r.height>0&&r.top>=box.top&&r.bottom<=box.bottom+1,y:r.top-box.top,height:box.height,
        clean:a.readDraft()===raw&&!a.dirty};
    },lead+'## 渡口的末班船');
    rec('a short window at double zoom leaves the final glyph fully visible at the physical bottom',
      end.visible&&end.clean,end);
    win.setContentSize(760,560);
    await wait(160);
    const top=await call(async raw=>{
      const a=__app;
      await a.openText(raw,'連讀.md',null);
      a.dom.scroller.focus({preventScroll:true});
      const line=getComputedStyle(a.dom.content.querySelector('.mf-view')).lineHeight;
      return {scroll:a.virt.getScrollTop(),height:a.dom.scroller.clientHeight,line:parseFloat(line)};
    },around.repeat(500));
    for (const type of ['keyDown','keyUp']) win.webContents.sendInputEvent({type,keyCode:'PageDown'});
    await wait(380);
    const moved=await call(()=>__app.virt.getScrollTop())-top.scroll;
    rec('native PageDown in a short scrollport keeps at least one line of context',
      moved>top.height/2 && moved<=top.height-top.line,{top,moved});
  } finally {
    win.webContents.setZoomFactor(zoom);
    win.setContentSize(...size);
    await wait(180);
  }
  const old = await open(body,true);
  try {
    win.webContents.setZoomFactor(1.45);
    const enlarged=await frame();
    win.setContentSize(790,496);
    const compact=await frame();
    rec('fractional window zoom keeps the selected line without rounding the scroll position away',
      [enlarged,compact].every(p=>close(old,p,2) && p.reverse && p.selected===mark.slice(0,4)),
      {old,enlarged,compact});
  } finally {
    win.webContents.setZoomFactor(zoom);
    win.setContentSize(...size);
    await wait(190);
  }
  await call(() => { __app.setTheme('dark'); __app.zoomText(3); });
  const changed = await frame();
  await win.webContents.insertText('中');
  const replay = await call((body,mark,initial) => {
    const a = __app;
    const typed = a.readDraft() === body.replace(mark.slice(0,4),'中');
    a.undo();
    const restored = a.doc.serialize() === body && getSelection().toString() === mark.slice(0,4);
    a.setTheme('light');
    a.zoomText(initial-a.settings.fontSize);
    delete window.readTest;
    return {typed,restored};
  },body,mark,initial);
  rec('theme and zoom keep the reversed selection and typing context without creating a change',
    close(old,changed,4) && changed.reverse && changed.selected === mark.slice(0,4) && replay.typed && replay.restored,
    {old,changed,replay});
};
