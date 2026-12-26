'use strict';
module.exports = async function ({run,rec,wait,win,sendKey,sendChars,sendMouseClick,sendMouseDrag,shot}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const click = (...args) => sendMouseClick(...args);
  const move = (x,y) => win.webContents.sendInputEvent({type:'mouseMove',x,y});
  const open = async text => {
    move(8,10);
    await call(async text => {
      const a=__app;
      await a.setMode('live');
      await a.openText(text,'木尺.md',null);
      a.dom.scroller.focus({preventScroll:true});
    },text);
    await wait(125);
  };
  const current = () => call(() => {
    const tip = document.getElementById('note-peek'), target = document.querySelector('.mf-fnref a');
    const r = tip.getBoundingClientRect(), a = target?.getBoundingClientRect();
    return {
      show:tip.classList.contains('show'), text:tip.innerText.slice(0,140),
      linked:target?.getAttribute('aria-describedby') === 'note-summary',
      passive:!tip.querySelector('a,img,script,input,[contenteditable],button:not([hidden])'),
      more:!tip.querySelector('button').hidden,bold:tip.querySelector('strong')?.textContent,
      edge:r.top>=a?.bottom?r.top:r.bottom,
      within:r.x>=0 && r.right<=innerWidth && r.y>=0 && r.bottom<=innerHeight &&
        (r.bottom<=a?.y || r.y>=a?.bottom),
      point:a && [Math.round(a.x+a.width/2),Math.round(a.y+a.height/2)],
      top:__app.dom.scroller.scrollTop, trail:__app._trail.length, editing:__app.editor.editing
    };
  });
  const note = '外公让我找一道铅笔线。[^水尺]';
  const sample = note+'\n\n```md\n[^水尺]: 这是代码。\n```\n\n'+
    '江水流过石阶。\n\n'.repeat(930)+'> - [^水尺]: 此处的**尺**是[木尺](./岸边.md)，零点在石阶。![图注](./没有这张图.png)\n';
  await open(sample);
  const initial = await current();
  move(...initial.point);
  await wait(95);
  const transient = await current();
  move(6,10);
  await wait(320);
  rec('moving past a footnote never leaves a floating card',!transient.show && !(await current()).show);
  move(...initial.point);
  await wait(530);
  const preview = await current();
  const intact = await call(s => !__app.dirty && __app.doc.serialize()===s && !document.querySelector('.mf-footnote-def'),sample);
  rec('unmounted note in a quoted list uses the real definition, typesetting and no active resources',
    preview.show && preview.within && preview.passive && preview.bold==='尺' && preview.text.includes('此处的尺是木尺，零点在石阶。图注') &&
    !preview.text.includes('代码') && preview.top===initial.top && !preview.trail && preview.editing<0 && intact,preview);
  await shot('tip-nested');
  await click(...initial.point,['control']);
  await wait(210);
  const arrived = await call(() => document.querySelector('.mf-footnote-def')?.textContent.includes('石阶'));
  await sendKey('Left',['alt']);await wait(180);
  const returned=await current();
  rec('the pointer can jump to the previewed definition and come back',
    arrived && !returned.trail && Math.abs(returned.top-initial.top)<2,returned);

  await open(note+'\n\n[^水尺]: 抬头看一看。');
  await sendKey('Tab');await wait(200);
  const focus=await current();
  await sendKey('Escape');await wait(35);
  const hide=await current();
  rec('keyboard preview describes the focused link and Escape leaves it ready to follow',
    focus.show && focus.linked && focus.text.includes('抬头看') && !hide.show && !hide.linked &&
    await run('document.activeElement.matches(".mf-fnref a")'),{focus,hide});
  await sendKey('Enter');await wait(85);
  rec('Enter follows the note after dismissing the preview',await run('__app._trail.length===1'));
  await open(note);
  move(...(await current()).point);
  await wait(390);
  rec('a missing definition is explicit and does not start a draft',(await current()).text.includes('未找到') && !await run('__app.dirty'));
  const source = () => run('__app.readDraft()');
  const point = (selector,start,end) => call((selector,start,end) => {
    const el = document.querySelector(selector);
    if (!el || !el.getClientRects().length) throw new Error('Missing '+selector);
    if (start == null) {
      const r = el.getBoundingClientRect();
      return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)];
    }
    const range = new Range();
    const pos = at => {
      range.setStart(el.firstChild,at);
      range.collapse(true);
      const r = range.getBoundingClientRect();
      return [Math.round(r.left+(at===start?-2:2)),Math.round(r.top+r.height/2)];
    };
    return [...pos(start),...pos(end)];
  },selector,start,end);
  const opened = () => call(() => {
    const page=document.querySelector('.note-page'), body=page.querySelector('.note-text');
    return {
      open:!!page.clientHeight,focus:document.activeElement===page,top:page.scrollTop,
      length:page.scrollHeight,atEnd:Math.abs(page.scrollTop+page.clientHeight-page.scrollHeight)<1,
      end:body.textContent.slice(-30),busy:body.hasAttribute('aria-busy'),
      safe:!body.querySelector('a,img,iframe,script,style,button,input,textarea,[contenteditable],[id],[style]:not(.mf-block),[src],[href]') &&
        !body.isContentEditable && !document.getElementById('write').contains(body),
      prologue:body.querySelector('strong')?.textContent, br:body.querySelectorAll('br').length,
      quote:body.querySelector('blockquote')?.textContent, list:body.querySelectorAll('ol li').length,
      code:body.querySelector('pre code')?.textContent,table:body.querySelector('td')?.textContent
    };
  });
  const expand = async () => {
    const first=await current();
    move(...first.point);
    let hint;
    for (let frame=0;frame<25;frame++) {
      await wait(60);
      hint=await current();
      if (hint.show) break;
    }
    if (!hint.show || !hint.more) throw new Error('No expandable preview '+JSON.stringify(hint));
    const button=await point('.note-open');
    move(first.point[0],Math.round((first.point[1]+hint.edge)/2));
    await wait(65);
    move(...button);
    await wait(225);
    if (!(await current()).show) throw new Error('The preview closed before the click '+JSON.stringify({first,hint,button}));
    await click(...button);
    await wait(205);
    return opened();
  };
  // A key, whatever its length, belongs to the reference and the reader's
  // footer. The first line and every continuation get the full text area.
  const lineLayout = selector => call(selector=>{
    const root=document.querySelector(selector);
    const page=root.querySelector('.note-page')||root;
    const p=page.querySelector('p'), range=new Range();
    if (!p || !p.offsetWidth) return {};
    range.selectNodeContents(p);
    const lines=[...range.getClientRects()].filter(x=>x.width>0);
    const left=page.getBoundingClientRect().left+page.clientLeft+parseFloat(getComputedStyle(page).paddingLeft);
    const key=root.querySelector('.note-name');
    return {
      flush:lines.length>=2 && lines.every(x=>Math.abs(x.left-left)<1),
      first:page.innerText.trimStart().startsWith('此处的尺'),
      title:root.querySelector('[role=dialog]')?.ariaLabel,
      footer:key?.textContent, below:key?.getBoundingClientRect().top>=page.getBoundingClientRect().bottom
    };
  },selector);
  for (const id of ['水尺','初七傍晚的水位记录']) {
    const text='渡口。[^'+id+']\n\n[^'+id+']: '+'此处的尺是石栏上的木尺。零点取最下面一级石阶，和河道测站的水位不同。'.repeat(2);
    await open(text);
    await sendKey('Tab');await wait(200);
    const peek=await lineLayout('#note-peek');
    await sendKey('Space');await wait(205);
    const page=await lineLayout('#note-reader');
    await sendKey('Escape');
    rec('both note views start with the sentence and keep the key in the footer for '+id,
      peek.first && peek.flush && page.first && page.flush && page.below && page.footer==='['+id+']' &&
      page.title==='脚注 '+id && await source()===text,{peek,page});
  }

  const pair='我问他，北岸的水位，到底是从哪儿量起的？[^水尺]\n\n他说，先把手放在石栏上。[^1]\n\n'+
    '[^1]: 左手。\n\n[^水尺]: 木尺固定在北岸。初七入夜时，水面正好齐到那道铅笔线。量的是石阶上的高度。\n';
  await open(pair);
  await run('document.querySelectorAll(".mf-fnref")[1].closest("p").style.textAlign="right"');
  const visit=async index=>{
    move(8,10);await wait(200);
    const xy=await call(i=>{
      const r=document.querySelectorAll('.mf-fnref a')[i].getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
    },index);
    move(...xy);await wait(440);
    return call(()=>{
      const t=document.querySelector('#note-peek'), r=t.getBoundingClientRect();
      return {shown:t.classList.contains('show'),x:r.x,y:r.y,width:r.width,height:r.height};
    });
  };
  const first=await visit(0), right=await visit(1), again=await visit(0);
  rec('a previous short note near the right edge cannot displace the next one',
    first.shown && right.shown && right.width<first.width/2 && again.shown &&
    ['x','y','width','height'].every(k=>Math.abs(first[k]-again[k])<1) && await source()===pair,
    {first,right,again});

  // The footer and last line both fit. No wheel movement should be
  // necessary just because the content fills most of the window.
  const bounds = win.getContentSize();
  try {
    win.setContentSize(1110,820);
    await wait(170);
    const ledger = note+'\n\n[^水尺]: '+'记录北岸的刻度。  \n'.repeat(20)+'记得把尺收回来。';
    await open(ledger);
    await sendKey('Tab');await sendKey('Space');await wait(205);
    const fit = await call(()=>{
      const page=document.querySelector('.note-page'), box=page.getBoundingClientRect();
      const p=page.querySelector('p'), range=new Range();
      if (!p) return {};
      range.selectNodeContents(p);
      const last=[...range.getClientRects()].filter(r=>r.width).at(-1);
      return {lines:p.querySelectorAll('br').length+1, overflow:page.scrollHeight-page.clientHeight,
        below:box.bottom-last.bottom,footer:document.querySelector('#note-reader footer').getBoundingClientRect().bottom,
        height:innerHeight};
    });
    rec('a nearly full note shows its last line above the footer on first opening',
      fit.lines===21 && fit.overflow===0 && fit.below>0 && fit.footer<fit.height && await source()===ledger,fit);
    await sendKey('Escape');
  } finally {
    win.setContentSize(...bounds);
    await wait(170);
  }

  const longText = note+'\n\n[^水尺]: 先看**水线**。  \n再量一次。\n\n'+
    '    > 看石头。\n\n    1. 午班\n    2. 晚班\n\n'+
    '    | 岸 | 读数 |\n    | --- | ---: |\n    | 左岸 | 62 |\n\n'+
    '    ```txt\n    [^别处]: 这是代码。\n    ```\n\n'+
    '    [不跟随](./elsewhere.md) ![图注](./missing.png) <img src="missing.png" alt="空图">\n\n'+
    '    江水流过石阶。\n\n'.repeat(95)+'    船回来了。\n\n[^别处]: 这不是注文的一部分。\n';
  for (const nl of ['\n','\r\n']) {
    const text = longText.replaceAll('\n',nl);
    await open(text);
    await sendKey('Tab');await wait(110);
    const hint=await current();
    rec('the first paragraph keeps emphasis and a hard line break, without a separate title',
      hint.show&&hint.within&&hint.more&&hint.bold==='水线'&&hint.text.includes('再量一次')&&!hint.text.includes('脚注'),hint);
    await sendKey('Space');await wait(205);
    const reading=await opened();
    rec('a read-only note keeps continued lines, nested blocks and definition boundaries '+JSON.stringify(nl),
      reading.open && reading.focus && reading.safe && reading.prologue==='水线' && reading.br===1 &&
      reading.quote==='看石头。' && reading.table==='左岸' && reading.list===2 &&
      reading.code==='[^别处]: 这是代码。' && reading.end.endsWith('船回来了。'),reading);
    await sendKey('PageDown');await wait(280);
    const page=await opened();
    await sendKey('End');await wait(270);
    const end=await opened();
    rec('PageDown and End move the note alone',page.top>0 && end.atEnd && !(await current()).top,end);
    await sendKey('Tab');
    const trapped=await run('document.activeElement.matches("#note-reader button")');
    await sendKey('Tab');await sendKey('Escape');await wait(120);
    const back=await current();
    rec('Tab cycles locally and Esc leaves the reference focused with the original bytes and history',
      trapped && !(await opened()).open && !back.show && await run('document.activeElement.matches(".mf-fnref a") && !__app.dirty && !__app.undoStack.length && !__app._trail.length') &&
      await source()===text,back);
    if (nl==='\r\n') {
      await click(...await point('#btn-source'));
      await wait(150);
      const code=await run('__app.mode==="source" && __app.sourcePane.cm.getValue()');
      rec('source mode shows the exact multi-line note and no reader',code===text.replaceAll('\r\n','\n') && !(await opened()).open);
      await click(...await point('#btn-source'));await wait(190);
      rec('returning to the page leaves the note markup untouched',await source()===text && await run('!!document.querySelector(".mf-fnref a")'));
    }
  }

  await open(longText);
  const drag=await point('#write .mf-p',4,1);
  await sendMouseDrag(...drag);
  const selection=()=>call(() => {
    const s=getSelection();
    return [s.toString(),!s.isCollapsed && MF.editContent.selectionReversed(s,s.getRangeAt(0))];
  });
  const before=await selection();
  const reading=await expand();
  rec('reading a note leaves no editing tools visible behind the page',
    await run('!__app.dom.floatBar.checkVisibility({visibilityProperty:true})'));
  await shot('tip-long');
  const from=await point('.note-text p',2,0);
  move(from[0],from[1]);
  await wait(80);
  await sendMouseDrag(...from);
  const selected=await run('getSelection().toString()');
  for (const k of ['X','V','B','Z','Y']) await sendKey(k,['control']);
  await sendKey('Delete');await sendKey('Backspace');await sendChars('中');await wait(90);
  const same=await opened();
  rec('selecting words in the note never lets commands cut, paste, format or type over the draft',
    reading.open && same.open && same.prologue===reading.prologue && selected==='先看' &&
    await source()===longText && await run('!__app.dirty && !__app.undoStack.length'),{selected,from,same});
  await sendKey('Escape');await wait(135);
  const after=await selection();
  rec('closing restores the exact backwards selection',before[1] && before[0]==='公让我' &&
    before[0]===after[0] && before[1]===after[1],{before,after});
  await sendChars('中');
  rec('immediate 中 replaces the original selection',await source()===longText.replace('公让我','中'));
  await sendKey('Z',['control']);await wait(95);
  rec('one undo after reading restores the entire original source',await source()===longText);

  const live = note+'\n\n[^水尺]: 北岸量水。\n\n    以石阶为准。';
  await open(live);
  await click(...(await current()).point);
  await wait(95);
  const mark=await call(() => {
    const ref=document.querySelector('.mf-fnref');
    return {active:ref.classList.contains('mf-has-markers'),text:ref.closest('.mf-view').innerText};
  });
  move(...(await current()).point);
  await wait(390);
  rec('ordinary clicks keep the editable reference delimiters and never show a second layer',
    mark.active && mark.text.includes('[^水尺]') && !(await current()).show && await source()===live,mark);
  await open(live);
  const at=await point('.mf-fn-body p',2,2);
  await click(at[0],at[1]);await sendChars('正');await wait(120);
  const draft=await source(),version=await run('__app.editor.editVersion()');
  const pending=await expand();
  await sendKey('Escape');await wait(115);
  rec('the reader sees the active footnote draft without committing or replacing its owner',
    draft===live.replace('北岸','北岸正') && pending.end.includes('北岸正量水') &&
    await call(v=>__app.editor.isCurrentEdit(v),version),{draft,pending});
  await sendChars('中');
  rec('immediate 中 continues the same footnote after the reader closes',await source()===live.replace('北岸','北岸正中'));

  const tail=()=>call(() => {
    const body=document.querySelector('.note-text'), view=body.closest('.note-page').getBoundingClientRect();
    const last=body.lastElementChild;
    const node=(last?.matches('p') ? last : last?.querySelector('p'))?.lastChild;
    if (node?.data!=='这就是最后一行。') return {visible:false};
    const glyph=new Range();
    glyph.setStart(node,node.length-1);
    glyph.setEnd(node,node.length);
    const box=glyph.getBoundingClientRect();
    return {visible:box.height>0 && box.top>=view.top && box.bottom<=view.bottom,margin:view.bottom-box.bottom,
      count:body.childElementCount,reader:__app.dom.scroller.scrollTop};
  });
  const zoom=win.webContents.getZoomFactor(), size=win.getContentSize();
  const readingLine = set => call(set => {
    const page=document.querySelector('.note-page'), sel=getSelection();
    const node=Array.from(page.querySelectorAll('p')).find(p=>p.textContent.includes('半途停船'))?.firstChild;
    if (!node) return {};
    const i=node.data.indexOf('半途停船'), range=new Range();
    range.setStart(node,i);
    range.setEnd(node,i+1);
    const y=()=>range.getBoundingClientRect().top-page.getBoundingClientRect().top;
    if (set) {
      page.scrollTop += y()-80;
      sel.setBaseAndExtent(node,i+4,node,i);
    }
    return {y:y(),reverse:sel.anchorOffset>sel.focusOffset && sel.toString()==='半途停船'};
  },set);
  for (const [name,body] of [
    ['continuous','    '+'岸边的水尺。'.repeat(180)+'半途停船。'+'回到岸边。'.repeat(175)+'\n\n'],
    ['single long paragraph','    '+'岸边的水尺。'.repeat(4500)+'\n\n'],
    ['virtual paragraphs','    岸边的**水尺**。\n\n'.repeat(2300)]
  ]) {
    const text = note+'\n\n'+'远处。\n\n'.repeat(140)+'[^水尺]: 第一行。\n\n'+body+'    这就是最后一行。';
    try {
      win.setContentSize(1170,756);
      await open(text);
      await expand();
      await sendKey('End');await wait(260);
      const last=await tail();
      // Force two separate layouts. Coalescing them can hide an intermediate
      // clamp that used to move the bottom before the page got shorter.
      win.webContents.setZoomFactor(1.45);
      await wait(200);
      win.setContentSize(790,496);
      await wait(280);
      const narrow=await tail();
      await sendKey('Home');await wait(230);
      const start=await opened();
      await sendKey('End');await wait(270);
      const back=await tail();
      rec('End keeps the final glyph in view through zoom and resize, '+name,
        !start.top && [last,narrow,back].every(p=>p.visible && !p.reader && p.count<80),{last,narrow,back});
      await sendKey('PageUp');await wait(260);
      win.setContentSize(790,445);
      await wait(150);
      const away=await opened();
      rec('PageUp releases the end across a second resize, '+name,
        away.top>0 && !away.atEnd && !(await tail()).visible && !(await current()).top,away);
      if (name==='continuous') {
        const before=await readingLine(true);
        await wait(165);
        win.webContents.setZoomFactor(1);
        await wait(200);
        const normal=await readingLine(false);
        win.setContentSize(1070,570);
        await wait(250);
        const after=await readingLine(false);
        rec('the selected phrase in a note stays on its line while it rewraps',
          before.reverse && [normal,after].every(p=>p.reverse && Math.abs(before.y-p.y)<=2),{before,normal,after});
      }
    } finally {
      await sendKey('Escape');
      win.webContents.setZoomFactor(zoom);
      win.setContentSize(...size);
      await wait(235);
    }
    rec('closing releases the reader and preserves the manuscript, '+name,
      !(await opened()).end && await source()===text && await run('!document.querySelector(".note-book")'));
  }

  const huge = note+'\n\n'+'远处。\n\n'.repeat(140)+'[^水尺]: 第一行。\n\n'+'    一条多段长注。\n\n'.repeat(1800);
  await open(huge);
  await call(async () => {
    const a=__app;
    const visit=a.readNote('水尺');
    await new Promise(r=>setTimeout(r,1));
    await a.openText('换了另一篇。','新稿.md',null);
    await visit;
  });
  await wait(170);
  const gone=await opened();
  rec('changing manuscript cancels unfinished pages and releases the reader',
    !gone.open && !gone.busy && !gone.end && await source()==='换了另一篇。' && await run('!document.getElementById("app").inert'),gone);

  const big = note+'\n\n'+'另一页。\n\n'.repeat(150)+'[^水尺]: 第一句。'+'长注。'.repeat(6200)+'尾声。';
  await open(big);
  const volume=await expand();
  rec('a single long paragraph opens all the way to the end',volume.open && volume.end.endsWith('尾声。') && volume.top===0,volume);
  await click(...await point('.note-page'),['control']);
  await wait(260);
  const firstLine = await call(() => {
    const y=document.querySelector('.mf-footnote-def')?.getBoundingClientRect().top;
    const r=__app.dom.scroller.getBoundingClientRect();
    return y>=r.y-1 && y<r.bottom-30 && __app._trail.length===1;
  });
  await sendKey('Left',['alt']);await wait(190);
  rec('Ctrl+click in the reader jumps to the first line and Alt+Left returns to the exact page',
    firstLine && !(await opened()).open && !(await current()).top && await source()===big);

  await open(sample);
  move(...(await current()).point);
  await wait(140);
  await call(async() => { await __app.openText('另一篇。','已切换.md',null); });
  await wait(330);
  rec('a delayed hover never publishes over a different document',!(await current()).show);
  await require('./reading-footnotes')({call,open,wait,sendKey,sendChars,sendMouseClick,rec});
};
