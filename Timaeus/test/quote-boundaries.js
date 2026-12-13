'use strict';

module.exports = async function ({ run, sendKey, rec }) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');

  async function openAt(source, needle, idx = 0) {
    await call(async (md, text, index) => {
      const a = window.__app;
      await a.openText(md, 'quote-boundaries.md', null);
      a.editor.enter(index, { atStart: true });
      const view = a.editor.activeView();
      const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const at = node.nodeValue.indexOf(text);
        if (at < 0 || node.parentElement.closest('.mf-quote-marker')) continue;
        getSelection().collapse(node, at + 1);
        return;
      }
      throw new Error('Missing quote text ' + text);
    }, source, needle, idx);
  }

  const draft = () => call(() => {
    const a = window.__app, e = a.editor, view = e.activeView();
    const edit = e.isEditing() && e.snapshotEdit();
    const raw = a.blocks.map((b, i) => edit && i === edit.idx ? edit.text : e.doc.getBlockText(i)).join('');
    const clean = !view || [...view.querySelectorAll('.mf-quote-marker')].every(marker =>
      !marker.firstElementChild && /^[>\s\u200b]*$/.test(marker.textContent));
    return { raw, clean, dirty: a.dirty };
  });
  const save = () => run('window.__app.serialize()');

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
    const redo = await save();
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
      const raw = await save();
      if (key === 'Backspace' && sibling === '> 乙丙') {
        rec('Backspace lifts only the first inner paragraph by one level',
          state.clean && raw === '> 甲\n>\n> 乙丙',state);
        continue;
      }
      rec(key + ' preserves a complex quote boundary before ' + sibling.split('\n')[0],
        state.clean && !state.dirty && raw === source, { state, raw });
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
      const one = await draft();
      await sendKey('Enter');
      const two = await draft();
      await sendKey('Z', ['control']);
      const undoTwo = await draft();
      await sendKey('Z', ['control']);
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
      const after = await draft();
      await sendKey('Enter');
      const split = await draft();
      await sendKey('Z',['control']);
      const undone = await draft();
      await sendKey('Z',['control']);
      const original = await draft();
      rec(key + ' joins multi-line quote seam ' + a + ' / ' + b,
        after.raw === join && split.raw === a + '\n>\n' + b && undone.raw === join &&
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
      const again = await save();
      rec('lift, ' + key + ', undo twice, redo twice ' + JSON.stringify(nl), lifted.raw === outside &&
        atEmpty && removed.raw === separate && back.raw === outside && original.raw === source &&
        again === separate, {lifted,atEmpty,removed,back,original,again});
    }
    await openEmpty(source,1);
    await sendKey('Backspace');
    await run('document.execCommand("insertText",false,"评论")');
    const comment = await save();
    rec('type in lifted empty paragraph ' + JSON.stringify(nl),
      comment === ['> 前','> 甲','','评论','','> 乙','> 后'].join(nl),comment);
  }
  for (const [md, n, key, expected] of [
    ['> 甲\n>\n>\n> 乙',1,'Delete','> 甲\n>\n> 乙'],
    ['>\n> 乙',0,'Backspace','\n> 乙'],
    ['> 甲\n>',1,'Backspace','> 甲\n\n'],
    ['> 甲\n>',1,'Enter','> 甲\n\n'],
    ['> 甲\n>',1,'Delete','> 甲'],
    ['前\n\n>\n> 乙\n\n后',0,'Backspace','前\n\n\n> 乙\n\n后'],
    ['前\n\n> 甲\n>\n\n后',1,'Backspace','前\n\n> 甲\n\n\n后'],
    ['前\n\n>\n\n后',0,'Backspace','前\n\n\n后'],
    ['>',0,'Delete',''],
    ['>',0,'Backspace',''],
    ['> 甲\n>\n>\n>\n> 乙',1,'Backspace','> 甲\n\n\n>\n> 乙'],
    ['> 甲\n>\n>\n>\n> 乙',2,'Backspace','> 甲\n>\n\n\n> 乙'],
    ['> > 甲\n> >\n> >\n> > 乙',1,'Backspace','> > 甲\n>\n>\n> > 乙'],
    ['> ~~~js\n> abc\n> ~~~\n>',0,'Enter','> ~~~js\n> abc\n> ~~~\n\n'],
    ['前\n\n> 甲\n>\n>\n> 乙\n\n后',1,'Backspace','前\n\n> 甲\n\n\n> 乙\n\n后']
  ]) {
    await openEmpty(md,n);
    await sendKey(key);
    const after = await draft();
    await sendKey('Z',['control']);
    const back = await draft();
    await sendKey('Z',['control','shift']);
    const redo = await save();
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
    return a.serialize();
  });
  rec('quote marker preserves absorbed text, formatting and images without changing depth',
    recovered === '> 甲乙1>2**丙**![图][原图]', recovered);

  await openAt('> 正文', '正文');
  await call(() => {
    const marker = window.__app.editor.activeView().querySelector('.mf-quote-marker');
    getSelection().collapse(marker.firstChild, 0);
  });
  await sendKey('Delete');
  const unquoted = await save();
  rec('Delete inside the marker still edits the quote prefix', unquoted === '正文', unquoted);
};
