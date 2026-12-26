'use strict';

module.exports = async function ({ run, sendKey, sendChars, rec }) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');

  async function openAt(source, needle, idx = 0, offset = 1) {
    await call(async (md, text, index, offset) => {
      const a = window.__app;
      await a.openText(md, 'quote-boundaries.md', null);
      a.editor.enter(index, { atStart: true });
      const view = a.editor.activeView();
      const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const at = node.nodeValue.indexOf(text);
        if (at < 0 || node.parentElement.closest('.mf-quote-marker')) continue;
        getSelection().collapse(node, at + offset);
        return;
      }
      throw new Error('Missing quote text ' + text);
    }, source, needle, idx, offset);
  }

  const draft = () => call(() => {
    const a = window.__app, e = a.editor, view = e.activeView();
    const raw = a.readDraft();
    const clean = !view || [...view.querySelectorAll('.mf-quote-marker')].every(marker =>
      !marker.firstElementChild && /^[>\s\u200b]*$/.test(marker.textContent));
    return { raw, clean, dirty: a.dirty };
  });
  const accept = () => call(() => {
    const a = window.__app;
    if (!a.commitActiveEdit()) throw Error('Quote edit rejected');
    return a.doc.serialize();
  });

  // A line which belongs to a container need not repeat its prefix.
  // Inspect the draft too, as it can be saved before the author leaves it.
  async function checkContinuation(source,at='轻') {
    const expected = source.replace(at,at+'中');
    await openAt(source,at);
    await sendChars('中');
    const typed = await draft();
    await sendKey('Z',['control']);
    const undo = await draft();
    await sendKey('Z',['control','shift']);
    const redo = await draft(), saved = await accept();
    rec('Preserve continuation after '+at+' in '+JSON.stringify(source),
      typed.raw===expected && undo.raw===source && redo.raw===expected && saved===expected,
      {typed:typed.raw,undo:undo.raw,redo:redo.raw,saved,expected});
  }
  for (const gap of ['\n','  \n','\r\n','  \r\n']) {
    for (const [prefix,next] of [['',''],['> ',''],['- ',''],['> - ',''],['> - ','>   ']]) {
      await checkContinuation(prefix+'轻舟'+gap+next+'潮水刚落。');
    }
  }
  for (const source of [
    '> > 轻舟\n> 潮水刚落。','> - 轻舟\n> 潮水刚落。','- > 轻舟\n潮水刚落。',
    '> - 轻舟\n 潮水刚落。','7) 轻舟\n\t潮水刚落。','[^尺]: 轻舟\n潮水刚落。',
    '- [X] 轻舟\r\n潮水刚落。\n- 新船','> - 轻舟\r\n潮水刚落。\n>   新船靠岸。\r\n'
  ]) await checkContinuation(source,'潮');

  // Changing the structure is intentional. A saved prefix must never
  // resurrect a removed list or swallow the marker of a new item.
  for (const [op,expected] of [
    ['Backspace','> |轻舟\n> 潮水刚落。'],['list','> |轻舟\n> 潮水刚落。'],
    ['olist','> 1. |轻舟\n潮水刚落。'],['Enter','> - \n> - |轻舟\n>   潮水刚落。']
  ]) {
    const source='> - 轻舟\n潮水刚落。';
    await openAt(source,'轻',0,0);
    if (op==='list' || op==='olist') await call(k=>__app.fmt(k),op);
    else await sendKey(op);
    const structure=await draft();
    await sendChars('中');
    const typed=await draft();
    await sendKey('Z',['control']);
    const back=await draft();
    await sendKey('Z',['control']);
    const original=await draft();
    rec('Lazy continuation with '+op+', 中 and two undos',
      structure.raw===expected.replace('|','') && typed.raw===expected.replace('|','中') &&
      back.raw===structure.raw && original.raw===source,{structure,typed,back,original});
  }

  for (const [source,key,expected] of [
    ['> 甲乙','Enter','> 甲\n>\n> 乙'],
    ['> 甲乙','Backspace','> 乙'],
    ['> 甲乙','Delete','> 甲'],
    ['> **甲乙**','Enter','> **甲**\n>\n> **乙**'],
    ['> [甲乙](https://example.org)','Enter','> [甲](https://example.org)\n>\n> [乙](https://example.org)'],
    ['> > > 甲乙','Enter','> > > 甲\n> > >\n> > > 乙'],
    ['> ## 甲乙','Enter','> ## 甲\n>\n> 乙'],
    ['> 甲\n\n乙','Delete','> 甲乙'],
    ['> 甲\n\n## 乙 ##','Delete','> 甲乙'],
    ['> 甲\n\n## 乙\n丙','Delete','> 甲乙\n\n丙'],
    ['> 甲\n乙','Delete','> 甲乙'],
    ['> 甲\n> 乙','Delete','> 甲乙'],
    ['> ## 甲 ##\n>\n> 乙','Delete','> ## 甲乙 ##'],
    ['> 甲\r\n>\r\n> 乙\n>\n> 丙','Delete','> 甲乙\n>\n> 丙'],
    ['> 甲\n>\n> > ~~~~js\n> > a\n> > ~~~~','Enter','> 甲\n>\n> \n>\n> > ~~~~js\n> > a\n> > ~~~~'],
    ['> 甲\n>\n> > |A|B|\n> > |---|---|\n> > |x|y|z|','Enter','> 甲\n>\n> \n>\n> > |A|B|\n> > |---|---|\n> > |x|y|z|'],
    ['> > 甲\n>\n> 乙','Delete','> > 甲乙'],
    ['> 甲\n>\n> ## 乙','Delete','> 甲乙'],
    ['> 甲\n>\n> 乙','Delete','> 甲乙'],
    ['> 甲\n>\n> > 乙\n> >\n> > 丙','Delete','> 甲乙\n> >\n> > 丙'],
    ['> 甲\n>\n> $$\n> x\n> $$','Delete','> 甲\n>\n> $$\n> x\n> $$'],
    ['> 甲\n>\n> |A|B|\n> |---|---|\n> |x|y|z|','Delete','> 甲\n>\n> |A|B|\n> |---|---|\n> |x|y|z|'],
    ['> 甲\n>\n> ~~~js\n> x\n> ~~~','Enter','> 甲\n>\n> \n>\n> ~~~js\n> x\n> ~~~'],
    ['- > 甲乙','Enter','- > 甲\n  >\n  > 乙'],
    ['> - [x] 甲乙','Enter','> - [x] 甲\n> - [ ] 乙']
  ]) {
    await openAt(source,'甲');
    await sendKey(key);
    const after = await draft();
    rec('Quote '+key+' after 甲 in '+JSON.stringify(source),
      after.clean && after.raw === expected && after.dirty === (expected !== source), {after,expected});
  }
  for (const marker of ['> ','> > ','> > > ']) {
    const source = marker+'甲', separator = '\n'+marker.trim()+'\n'+marker;
    await openAt(source,'甲');
    for (let i = 1; i <= 3; i++) {
      await sendKey('Enter');
      const state = await draft();
      rec('Enter '+i+' adds two source lines at depth '+marker.length/2,
        state.raw === source + separator.repeat(i),state);
    }
    const raw = await accept();
    const count = await call(async md => {
      const a = window.__app;
      await a.openText(md,'reopen.md',null);
      a.editor.enter(0,{atStart:false});
      return a.editor.activeView().querySelectorAll('blockquote p').length;
    },raw);
    await run('document.execCommand("insertText",false,"乙")');
    const typed = await accept();
    rec('Empty paragraphs survive reopening and typing at depth '+marker.length/2,
      count === 4 && typed === raw+'乙',{raw,count,typed});
  }

  await openAt('> > > 甲乙','甲乙');
  await sendKey('Home');
  for (const expected of ['> > 甲乙','> 甲乙','甲乙']) {
    await sendKey('Backspace');
    const state = await draft();
    rec('Backspace removes one quote level to '+expected,state.raw === expected,state);
  }

  await openAt('> 甲\n>\n> 乙丙','乙丙');
  await call(() => {
    const marker = window.__app.editor.activeView().querySelectorAll('.mf-quote-marker')[1];
    getSelection().collapse(marker.firstChild,marker.textContent.length);
  });
  await sendKey('Backspace');
  const atMarker = await draft();
  await run('document.execCommand("insertText",false,"丁")');
  const continued = await accept();
  rec('Marker end is the paragraph start and typing continues outside the quote',
    atMarker.raw === '> 甲\n\n乙丙' && continued === '> 甲\n\n丁乙丙',{atMarker,continued});

  await openAt('> 甲乙','甲乙');
  await sendKey('Enter');
  await sendKey('Z',['control']);
  await run('document.execCommand("insertText",false,"中")');
  const restored = await accept();
  rec('Undo restores the original mid-paragraph caret',restored === '> 甲中乙',restored);

  for (const sibling of ['~~~~js\n> > x\n> > ~~~~','|A|B|\n> > |---|---|\n> > |x|y|hidden|']) {
    const raw = '> 甲乙\n>\n> > '+sibling;
    await openAt(raw,'甲乙');
    await run('document.execCommand("insertText",false,"中")');
    await sendKey('Enter');
    const result = await accept();
    rec('Draft and Enter retain the original nested object '+sibling.split('\n')[0],
      result === raw.replace('甲乙','甲中\n>\n> 乙'),result);
  }

  await openAt('> 甲乙','甲乙');
  const rejected = await call(() => {
    const e = window.__app.editor, view = e.activeView();
    document.execCommand('insertText',false,'改');
    const merge = e.doc.mergeBlocks, sel = getSelection(), node = sel.anchorNode, offset = sel.anchorOffset;
    try {
      e.doc.mergeBlocks = () => null;
      view.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      return {text:e.snapshotEdit()?.text,caret:node === sel.anchorNode && offset === sel.anchorOffset,
        sameView:view === e.activeView(),dirty:e.changed};
    } finally { e.doc.mergeBlocks = merge; }
  });
  rec('Rejected structural edits preserve draft, selection, and active view',
    rejected.text === '> 甲改乙' && rejected.caret && rejected.sameView && rejected.dirty,rejected);

  for (const [before, after, idx] of [
    ['> 测试\n>\n>\n>\n>\n\n> 测试\n>', '> 测试\n>\n>\n>\n>\n\n测试\n>', 2],
    ['> 测试\n>\n\n> 测试', '> 测试\n>\n\n测试', 2],
    ['> 测试\n>\n> 测试', '> 测试\n\n测试', 0]
  ]) {
    await openAt(before,'测试',idx);
    await call(() => {
      const e = window.__app.editor;
      const ps = [...e.activeView().querySelectorAll('blockquote p')];
      e.placeCaretInQuoteParagraph(ps.filter(p => p.textContent.includes('测试')).at(-1),true);
    });
    await sendKey('Backspace');
    const lifted = await draft();
    rec('Backspace lifts the second 测试, preserving other lines '+JSON.stringify(before),
      lifted.clean && lifted.raw === after, lifted);
    if (!idx) {
      await sendKey('Backspace');
      const joined = await draft();
      rec('Only the second Backspace joins the preceding quote', joined.raw === '> 测试测试',joined);
    }
  }

  for (const sibling of ['丁', '# 标题', '- [x] 已完成', '~~~\n> x\n> ~~~',
    '|甲|乙|\n> |---|---|\n> |一|二|额外单元格|']) {
    const source = '> 乙丙\n>\n> ' + sibling;
    const expected = '乙丙\n\n> ' + sibling;
    await openAt(source, '乙丙');
    await sendKey('Home');
    await sendKey('Backspace');
    const after = await draft();
    await sendKey('Z', ['control']);
    const undo = await draft();
    await sendKey('Z', ['control', 'shift']);
    const redo = await accept();
    rec('Home+Backspace unquotes only the first paragraph before ' + sibling.split('\n')[0],
      after.clean && after.raw === expected && undo.raw === source && redo === expected, { after, undo, redo });
  }

  for (const sibling of ['- 乙丙', '- [x] 乙丙', '> 乙丙', '~~~\n> 乙丙\n> ~~~']) {
    const source = '> 甲\n>\n> ' + sibling;
    for (const key of ['Delete', 'Backspace']) {
      await openAt(source, key === 'Delete' ? '甲' : '乙丙');
      await sendKey(key === 'Delete' ? 'End' : 'Home');
      await sendKey(key);
      const state = await draft();
      const raw = await accept();
      const expected = key === 'Backspace' && !sibling.startsWith('~~~')
        ? source.replace(sibling,sibling.replace(/^(?:- \[x\] |- |> )/,sibling.includes('[x]') ? '- ' : ''))
        : key === 'Delete' && sibling === '> 乙丙' ? '> 甲乙丙' : source;
      rec(key + ' acts on the nearest quote, task, list or fence before ' + sibling.split('\n')[0],
        state.clean && state.dirty === (expected !== source) && raw === expected, { state, raw, expected });
    }
  }

  for (const key of ['Delete', 'Backspace']) {
    for (const [nl, tail] of [['\n', ''], ['\n', '\n'], ['\r\n', ''], ['\r\n', '\r\n']]) {
      const source = '> 甲' + nl + nl + '> 乙' + tail;
      const connected = '> 甲' + nl + '>' + nl + '> 乙' + tail;
      const merged = '> 甲乙' + tail;
      await openAt(source, key === 'Delete' ? '甲' : '乙', key === 'Delete' ? 0 : 2);
      await sendKey(key === 'Delete' ? 'End' : 'Home');
      await sendKey(key);
      if (key === 'Backspace') {
        const lifted = await draft();
        rec('First Backspace only removes the quote marker '+JSON.stringify([nl,tail]),
          lifted.raw === '> 甲' + nl + nl + '乙' + tail,lifted);
        await sendKey(key);
      }
      const one = await draft();
      await sendKey('Enter');
      const two = await draft();
      await sendKey('Z', ['control']);
      const undoTwo = await draft();
      await sendKey('Z', ['control']);
      if (key === 'Backspace') await sendKey('Z',['control']);
      const undoOne = await draft();
      rec(key + ' joins separate quotes once and Enter separates paragraphs ' + JSON.stringify([nl, tail]),
        one.clean && one.raw === merged && two.clean && two.raw === connected &&
        undoTwo.raw === merged && undoOne.raw === source, { one, two, undoTwo, undoOne });
    }
    for (const [a,b,join] of [
      ['> 前\n> 甲','> 乙\n> 后','> 前\n> 甲乙\n> 后'],
      ['> 前\n>\n> 甲','> 乙\n>\n> 后','> 前\n>\n> 甲乙\n>\n> 后'],
      ['> - 前\n>\n> 甲','> 乙\n>\n> ~~~js\n> x\n> ~~~','> - 前\n>\n> 甲乙\n>\n> ~~~js\n> x\n> ~~~'],
      ['> 前\n> 甲','> 乙','> 前\n> 甲乙'],
      ['> 前\n>\n>\n> 甲','> 乙','> 前\n>\n>\n> 甲乙'],
      ['> 甲','> 乙\n> 后','> 甲乙\n> 后'],
      ['> **甲**','> **乙**','> **甲乙**'],
      ['> \x60甲\x60','> \x60乙\x60','> \x60甲乙\x60'],
      ['> **甲**','> [乙](https://x.org)','> **甲**[乙](https://x.org)']
    ]) {
      const source = a + '\n\n' + b;
      const back = key === 'Backspace';
      await openAt(source, back ? '乙' : '甲', back ? 2 : 0);
      await call(back => {
        const ps = window.__app.editor.activeView().querySelectorAll(':scope > blockquote > p');
        window.__app.editor.placeCaretInQuoteParagraph(back ? ps[0] : ps[ps.length-1], back);
      },back);
      await sendKey(key);
      if (back) {
        const lifted = await draft();
        const expected = a + '\n\n' + b.split('\n>\n')[0].replace(/^> /gm,'') +
          (b.includes('\n>\n') ? '\n\n' + b.split('\n>\n')[1] : '');
        rec('First Backspace lifts one paragraph ' + b, lifted.raw === expected,lifted);
        await sendKey(key);
      }
      const after = await draft();
      await sendKey('Enter');
      const split = await draft();
      await sendKey('Z',['control']);
      const undone = await draft();
      await sendKey('Z',['control']);
      if (back) await sendKey('Z',['control']);
      const tail = back ? b.replace('\n>\n','\n\n') : b;
      const original = await draft();
      rec(key + ' joins multi-line quote seam ' + a + ' / ' + b,
        after.raw === (back && b.includes('\n>\n') ? join.replace(b.slice(2),tail.slice(2)) : join) &&
        split.raw === a + '\n>\n' + tail && undone.raw === after.raw &&
        original.raw === source, {after,split,undone,original});
    }
  }

  async function openEmpty(md, n) {
    await call(async (md, n) => {
      const a = window.__app;
      await a.openText(md, 'empty.md', null);
      const e = a.editor;
      e.enter(a.blocks.findIndex(b => b.type === 'quote'));
      const p = e.activeView().querySelectorAll('blockquote p')[n];
      e.placeCaretInQuoteParagraph(p, true);
    },md,n);
  }
  const typeHere = () => run('document.execCommand("insertText",false,"中")');
  for (const [source,keys,expected] of [
    ['> 甲\n> \n\n> 乙',['Delete','Enter'],'> 甲\n> \n>\n> |乙'],
    ['> 甲\n> \n\n> 乙',['Delete','Backspace'],'> 甲|乙'],
    ['> 甲\n> \n\n> 乙',['Delete','Delete'],'> 甲\n> |'],
    ['> 甲\n> \n\n> 乙',['Delete','End','Backspace'],'> 甲\n> |'],
    ['> 甲\n> \n\n> 乙',['Delete','Delete','Enter'],'> 甲\n> \n>\n> |'],
    ['> 甲\n> \n\n> 乙',['Delete','Enter','Backspace'],'> 甲\n> \n\n|乙'],
    ['> 甲\n> \n\n> 乙',['Delete','Enter','Enter'],'> 甲\n> \n>\n> \n>\n> |乙'],
    ['> 甲\n> \n\n> 乙',['Enter'],'> 甲\n> \n>\n> |\n\n> 乙'],
    ['> 甲\n> \n\n> 乙',['Backspace'],'> 甲\n\n|\n\n> 乙'],
    ['> 甲\n> \n\n> 乙',['Delete','Z'],'> 甲\n> |\n\n> 乙'],
    ['> 甲\n> \n> 乙',['Delete'],'> 甲\n> |乙'],
    ['> 甲\n> \n> 乙',['Backspace'],'> 甲\n\n|\n\n> 乙'],
    ['> 甲\n> \n\n> 乙\n> 丙',['Delete'],'> 甲\n> |乙\n> 丙'],
    ['> 甲\n> \n\n> **乙**',['Delete'],'> 甲\n> |**乙**'],
    ['> 甲\n> \n\n> [乙](https://example.org)',['Delete'],'> 甲\n> |[乙](https://example.org)'],
    ['> 甲\n> \n\n> 乙\n>\n> 丙',['Delete','End','Delete'],'> 甲\n> 乙|丙']
  ]) {
    await openEmpty(source,1);
    for (const key of keys) await sendKey(key,key === 'Z' ? ['control'] : []);
    const before = await draft();
    await typeHere();
    const raw = await accept();
    rec('Empty continuation '+keys.join(' ')+' '+JSON.stringify(source),
      before.raw === expected.replace('\n\n|\n\n','\n\n\n').replace('|','') &&
      raw === expected.replace('|','中'), {before,raw,expected});
  }
  const distances = await call(async () => {
    const a = window.__app, gaps = [];
    for (const sep of ['','>\n']) {
      await a.openText('> 测试\n'+sep+'> \n\n> 测试','gaps.md',null);
      const [p,q] = a.dom.content.querySelectorAll('blockquote:first-child > p');
      gaps.push(q.getBoundingClientRect().top - p.getBoundingClientRect().bottom);
    }
    return gaps;
  });
  rec('A single quote newline has no paragraph margin, a separator has one',
    Math.abs(distances[0]) < 1 && distances[1] > 2,distances);
  await openEmpty('> 测试\n> \n\n> 测试',1);
  await sendKey('Delete');
  const position = await call(() => {
    const r = getSelection().getRangeAt(0), p = window.__app.editor.activeView().querySelector('p');
    // Chromium returns both visual sides of a newline for a collapsed
    // range. Use the following glyph to disambiguate its insertion edge.
    const box = p.getBoundingClientRect(), letter = r.cloneRange();
    letter.setEnd(r.startContainer,r.startOffset+1);
    const glyph = letter.getBoundingClientRect();
    return {delta:glyph.top-box.top,line:parseFloat(getComputedStyle(p).lineHeight),
      atStart:Math.abs(glyph.left-box.left) < 1 && [...r.getClientRects()].some(rect =>
        Math.abs(rect.top-glyph.top) < 1 && Math.abs(rect.left-glyph.left) < 1)};
  });
  await typeHere();
  const inserted = await accept();
  rec('Delete places the caret visibly on line two before the repeated word',
    position.atStart && position.delta >= position.line && position.delta < 2*position.line &&
    inserted === '> 测试\n> 中测试',{position,inserted});
  for (const sep of ['','>\n']) {
    const source = '> 甲\n'+sep+'> \n\n乙';
    await openAt(source,'乙',2);
    await sendKey('Home');
    await sendKey('Backspace');
    await typeHere();
    const raw = await accept();
    rec('Backspace from prose into an empty quote line '+JSON.stringify(source),
      raw === '> 甲\n'+sep+'> 中乙',raw);
  }
  for (const [source,index,expected] of [
    ['> 测试\n> \n\n> 测试',1,'> 测试\n> |测试'],
    ['> 测试\n>\n> \n\n> 测试',1,'> 测试\n>\n> |测试'],
    ['> 甲\r\n> \r\n\r\n乙\r\n',1,'> 甲\r\n> |乙\r\n'],
    ['> > 甲\n> > \n\n> 乙',1,'> > 甲\n> > |乙'],
    ['> **甲**\n> \n\n> 乙\n>\n> 丙',1,'> **甲**\n> |乙\n>\n> 丙'],
    ['> 甲\n> \n>\n> 乙',1,'> 甲\n> |乙'],
    ['> 甲\n> 乙\n> \n\n> 丙',1,'> 甲\n> 乙\n> |丙'],
    ['> 甲  \n> 乙\n> \n\n> 丙',1,'> 甲  \n> 乙\n> |丙'],
    ['> 甲\n> \n> \n\n> 乙',2,'> 甲\n> \n> |乙'],
    ['> 甲\n>\n\n> 乙',1,'> 甲\n>\n> |乙'],
    ['> 甲\n>\n>\n\n> 乙',2,'> 甲\n>\n>\n> |乙'],
    ['> 甲\n> \n\n> \n>\n> 乙',1,'> 甲\n> |\n>\n> 乙']
  ]) {
    await openEmpty(source,index);
    await sendKey('Delete');
    const joined = await draft();
    await sendKey('Z',['control']);
    const undo = await draft();
    await sendKey('Z',['control','shift']);
    await typeHere();
    const typed = await accept();
    rec('Delete on an empty quote line keeps the insertion point '+JSON.stringify(source),
      joined.raw === expected.replace('|','') && undo.raw === source &&
      typed === expected.replace('|','中'), {joined,undo,typed,expected});
  }
  for (const sep of ['','>\n']) {
    const source = '> 甲\n'+sep+'> \n\n> 乙';
    await openEmpty(source,1);
    await typeHere();
    const typed = await draft();
    await sendKey('Enter');
    await typeHere();
    const more = await accept();
    rec('Typing and splitting retains the original quote spacing '+JSON.stringify(source),
      typed.raw === '> 甲\n'+sep+'> 中\n\n> 乙' &&
      more === '> 甲\n'+sep+'> 中\n>\n> 中\n\n> 乙',{typed,more});
  }
  for (const nl of ['\n','\r\n']) {
    const source = ['> 前','> 甲','>','>','> 乙','> 后'].join(nl);
    const outside = ['> 前','> 甲','','','> 乙','> 后'].join(nl);
    const separate = ['> 前','> 甲','','> 乙','> 后'].join(nl);
    for (const key of ['Backspace','Delete']) {
      await openEmpty(source,1);
      await sendKey('Backspace');
      const lifted = await draft();
      const atEmpty = await run('window.__app.blocks[window.__app.editor.editing]?.empty');
      await sendKey(key);
      const removed = await draft();
      await sendKey('Z',['control']);
      const back = await draft();
      await sendKey('Z',['control']);
      const original = await draft();
      await sendKey('Z',['control','shift']);
      await sendKey('Z',['control','shift']);
      const again = await accept();
      rec('lift, ' + key + ', undo twice, redo twice ' + JSON.stringify(nl), lifted.raw === outside &&
        atEmpty && removed.raw === separate && back.raw === outside && original.raw === source &&
        again === separate, {lifted,atEmpty,removed,back,original,again});
    }
    await openEmpty(source,1);
    await sendKey('Backspace');
    await run('document.execCommand("insertText",false,"评论")');
    const comment = await accept();
    rec('type in lifted empty paragraph ' + JSON.stringify(nl),
      comment === ['> 前','> 甲','','评论','','> 乙','> 后'].join(nl),comment);
  }
  for (const [md, n, key, expected] of [
    ['> 甲\n>\n>\n> 乙',1,'Delete','> 甲\n>\n> 乙'],
    ['>\n> 乙',0,'Backspace','\n> 乙'],
    ['> 甲\n>',1,'Backspace','> 甲\n\n'],
    ['> 甲\n>',1,'Enter','> 甲\n>\n>\n> '],
    ['> 甲\n>',1,'Delete','> 甲\n>'],
    ['前\n\n>\n> 乙\n\n后',0,'Backspace','前\n\n\n> 乙\n\n后'],
    ['前\n\n> 甲\n>\n\n后',1,'Backspace','前\n\n> 甲\n\n\n后'],
    ['前\n\n>\n\n后',0,'Backspace','前\n\n\n后'],
    ['>',0,'Delete','>'],
    ['>',0,'Backspace',''],
    ['> 甲\n>\n>\n>\n> 乙',1,'Backspace','> 甲\n\n\n>\n> 乙'],
    ['> 甲\n>\n>\n>\n> 乙',2,'Backspace','> 甲\n>\n\n\n> 乙'],
    ['> > 甲\n> >\n> >\n> > 乙',1,'Backspace','> > 甲\n>\n> \n>\n> > 乙'],
    ['> ~~~js\n> abc\n> ~~~\n>',0,'Enter','> ~~~js\n> abc\n> ~~~\n>\n>\n> '],
    ['前\n\n> 甲\n>\n>\n> 乙\n\n后',1,'Backspace','前\n\n> 甲\n\n\n> 乙\n\n后']
  ]) {
    await openEmpty(md,n);
    await sendKey(key);
    const after = await draft();
    await sendKey('Z',['control']);
    const back = await draft();
    await sendKey('Z',['control','shift']);
    const redo = await accept();
    rec('empty quote ' + key + ' #' + n + ' ' + JSON.stringify(md),
      after.raw === expected && after.clean && back.raw === md && redo === expected,{after,back,redo});
  }

  await openAt('> 甲乙', '甲乙');
  const recovered = await call(() => {
    const a = window.__app, view = a.editor.activeView();
    const marker = view.querySelector('.mf-quote-marker');
    const body = [...marker.parentNode.childNodes].find(n => n.nodeType === 3 && n.textContent.includes('甲乙'));
    if (!body) throw new Error('Missing quote body before marker recovery test');
    marker.append(body);
    marker.append('1>2');
    const strong = document.createElement('strong');
    strong.textContent = '丙';
    const image = document.createElement('img');
    image.alt = '图';
    image.setAttribute('data-mf-ref', '原图');
    marker.append(strong, image);
    marker.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return a.readDraft();
  });
  rec('quote marker preserves absorbed text, formatting and images without changing depth',
    recovered === '> 甲乙1>2**丙**![图][原图]', recovered);

  await openAt('> 正文', '正文');
  await call(() => {
    const marker = window.__app.editor.activeView().querySelector('.mf-quote-marker');
    getSelection().collapse(marker.firstChild, 0);
  });
  await sendKey('Delete');
  const unquoted = await accept();
  rec('Delete inside the marker still edits the quote prefix', unquoted === '正文', unquoted);
};
