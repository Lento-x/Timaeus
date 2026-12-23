'use strict';
module.exports = async function ({run,rec,sendKey,sendChars,win}) {
  const fs = require('node:fs'), path = require('node:path');
  const profile = require('electron').app.getPath('userData');
  const file = path.join(fs.mkdtempSync(path.join(profile,'positions-')),'位置.md');
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const toggle = () => sendKey('/',['control']);
  const selected = '甲**粗体**和脚注[^注]乙';
  const raw = '> 前序\r\n>\r\n> - 引子'+selected+'尾\r\n> - 相邻\r\n\r\n[^注]: 定义  \r\n';
  fs.writeFileSync(file,'\uFEFF'+raw);
  const start = await call(async file => {
    const a = window.__app;
    a.setMode('live');
    await a.openDoc(await PF.read(file));
    a.editor.enter(0,{placeCaret(view) {
      const walk = document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
      let l,r,n;
      while (n = walk.nextNode()) {
        if (n.data.includes('引子甲')) l = n;
        if (n.data.includes('乙尾')) r = n;
      }
      getSelection().setBaseAndExtent(r,1,l,2);
    }});
    document.addEventListener('focus',function observe(event){
      if(!event.target.closest('#source-pane'))return;
      document.removeEventListener('focus',observe,true);
      event.target.dataset.inputAtFocus=a.sourcePane.cm.getSelection();
    },true);
    return {text:getSelection().toString(),y:getSelection().getRangeAt(0).getBoundingClientRect().top};
  },file);
  const live = () => call(() => {
    const a = window.__app, s = getSelection(), r = s.rangeCount && s.getRangeAt(0);
    return {editing:a.editor.editing,focus:document.activeElement.className,reverse:r && !s.isCollapsed && s.focusNode === r.startContainer,
      text:s.toString(),y:r && r.getBoundingClientRect().top};
  });
  await toggle();
  const before = await call(() => {
    const cm = window.__app.sourcePane.cm;
    const input=cm.getInputField();
    const result = {anchor:cm.getCursor('anchor'),head:cm.getCursor('head'),text:cm.getSelection(),
      focused:cm.hasFocus(),atFocus:input.dataset.inputAtFocus,selected:input.value.slice(input.selectionStart,input.selectionEnd)};
    const i = cm.getLine(2).indexOf('**');
    cm.operation(() => {
      for (const ch of [i+4,i]) cm.replaceRange('~~',{line:2,ch},{line:2,ch:ch+2});
    });
    result.after = cm.getSelection();
    return result;
  });
  const changed = selected.replaceAll('**','~~');
  rec('Ctrl+/ focuses the source input before transferring the reverse selection to the IME',
    before.focused && before.atFocus==='' && before.selected===selected,before);
  rec('reverse quote list range enters source at both endpoints',before.text === selected &&
    before.anchor.line === 2 && before.anchor.ch === 6+selected.length &&
    before.head.line === 2 && before.head.ch === 6 && before.after === changed,{start,before});
  await toggle();
  const after = await live();
  rec('source marker change returns to a reverse selection in the same item',after.reverse &&
    after.text === start.text && after.editing === 0 && Math.abs(start.y-after.y)<2,after);
  await sendChars('中');
  const saved = await run('window.__app.save()');
  const expected = raw.replace(selected,'中');
  rec('immediate 中 replaces precisely the selected range and saves with BOM and CRLF',
    saved && fs.readFileSync(file).equals(Buffer.from('\uFEFF'+expected)),await run('window.__app.doc.serialize()'));
  await sendKey('Z',['control']);
  const undone = await live();
  const doc = () => run('window.__app.doc.serialize()');
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Z',['control','shift']);
  rec('undo restores reverse range after typing 中',undone.reverse && undone.text === start.text &&
    await doc() === raw.replace(selected,changed),undone);
  await undo();
  const original = await live();
  rec('live undo of the source edit restores original markers, text and direction',
    original.reverse && original.text === start.text && await doc() === raw,original);
  await redo();
  const restored = await live();
  rec('live redo of the source edit still selects the intended text',
    restored.reverse && restored.text === start.text && await doc() === raw.replace(selected,changed),restored);
  await redo();
  await toggle();
  const source = () => call(() => {
    const cm = window.__app.sourcePane.cm;
    return {text:cm.getSelection(),a:cm.getCursor('anchor').ch,h:cm.getCursor().ch,line:cm.getCursor().line};
  });
  const back = await source();
  await undo();
  const beforeTyping = await source();
  await redo();
  const afterTyping = await source();
  rec('source replay of live typing maps the original anchor, head and collapsed caret',
    back.h === 7 && back.line === 2 && beforeTyping.text === changed && beforeTyping.a > beforeTyping.h &&
    afterTyping.line === 2 && afterTyping.h === 7 && !afterTyping.text,{back,beforeTyping,afterTyping});
  rec('reopened reverse-selection edit retains list, sibling and untouched footnote',await call(async (file,text) => {
    const a = window.__app;
    return !a.dirty && await a.openDoc(await PF.read(file)) && a.serialize() === text &&
      a.dom.content.querySelectorAll('blockquote li').length === 2 && !!a.dom.content.querySelector('.mf-footnote-def');
  },file,expected));

  // Leave the live pane some scrollable bottom padding even on a short note.
  // The whole source fits here, so its tighter line spacing must not move us.
  const size = win.getContentSize();
  win.setContentSize(1100,480);
  await run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
  const short = await call(async raw => {
    const a = window.__app, scroller = a.dom.scroller;
    a.setMode('live');
    await a.openText(raw,'短注.md',null);
    a.editor.enter(0);
    const walk = document.createTreeWalker(a.editor.activeView(),NodeFilter.SHOW_TEXT);
    let text;
    while ((text = walk.nextNode()) && !text.data.includes('引子甲')) {}
    getSelection().setBaseAndExtent(text,2,text,1);
    const y = () => getSelection().getRangeAt(0).getBoundingClientRect().top;
    const before = y(), room = scroller.scrollHeight - scroller.clientHeight;
    a.setMode('source');
    const {height,clientHeight} = a.sourcePane.cm.getScrollInfo();
    a.setMode('live');
    const s = getSelection();
    return {before,after:y(),room,fits:height <= clientHeight,reverse:s.anchorOffset > s.focusOffset,
      text:s.toString(),clean:a.serialize() === raw && !a.dirty && !a.undoStack.length};
  },raw);
  rec('a short source pane cannot pull a visible reverse selection into the bottom padding',
    short.room > 20 && short.fits && short.reverse && short.text === '子' && short.clean &&
    Math.abs(short.after-short.before) < 2,short);
  win.setContentSize(...size);

  // A caret touching a delimiter can mean inside or outside the style.
  for (const sample of [
    '> - [X] 甲**乙¦丙**[^注]丁', '> - 甲**¦乙丙**[^注]丁', '> - 甲**乙丙¦**[^注]丁',
    '> - 甲**乙丙**¦[^注]丁', '> - 甲**乙丙**[^注]¦丁', '¦**甲**', '**甲**¦',
    '> 前\r\n>\r\n> - 甲\r\n>   乙¦丙\r\n> - 甲\r\n>   乙丙',
    '[^甲]: **重**复\r\n    重¦复', '## 标¦题 ###',
    '前[甲¦乙](a.md "题")后', '前\x60甲¦乙\x60后',
    '[¦**甲**](a.md)', '[**甲**¦](a.md)', '**甲[乙](a.md)¦丙**',
    '[甲¦](a.md)', '前[甲¦](a.md)后', '前[¦甲](a.md)后',
    '前[^注¦]乙','前[^¦注]乙','前**甲**¦*乙*后',
    '> - 甲e\u0301¦👩‍💻乙', '> - **甲**[^注¦1]乙',
    '| 表 | 格 |\n|---|---|\n| 甲\\|乙 | 甲\\|¦乙 |',
    '> 甲\n>\n> ¦\n>\n> 乙',
  ]) {
    const expected = sample.replace('¦','中');
    const at = sample.indexOf('¦'), prefix = sample.slice(0,at).split('\n');
    const ch = prefix.at(-1).length, line = prefix.length - 1;
    await call(async (raw,line,ch) => {
      const a = window.__app;
      await a.openText(raw,'边界.md',null);
      a.setMode('source');
      a.sourcePane.cm.setCursor(line,ch);
      a.setMode('live');
    },sample.replace('¦',''),line,ch);
    const where = await live();
    await toggle();
    const mapped = await source();
    await toggle();
    await sendChars('中');
    const actual = await run('window.__app.serialize()');
    rec('round trip and immediate 中 at '+sample.replaceAll('\n','↵').replaceAll('\r',''),
      where.editing >= 0 && mapped.h === ch && mapped.line === line && !mapped.text &&
      actual === expected,{where,mapped,actual});
  }

  const reversed = await call(async () => {
    const a = window.__app, raw = '序**甲**\r\n\r\n乙[^注]尾';
    await a.openText(raw,'跨段.md',null);
    a.setMode('source');
    const cm = a.sourcePane.cm;
    cm.setSelection({line:2,ch:5},{line:0,ch:1});
    a.setMode('live');
    const bounds = a.editor.getDocSelectionBounds();
    a.setMode('source');
    return {bounds,text:cm.getSelection(),line:cm.getCursor().line,unchanged:a.doc.serialize() === raw};
  });
  rec('reverse range crossing blocks retains both complete objects and CRLF',
    reversed.bounds?.reversed && reversed.text === '**甲**\n\n乙[^注]' && !reversed.line && reversed.unchanged,reversed);
  const fallback = await call(async () => {
    const a = window.__app, raw = '甲**乙**丙';
    await a.openText(raw,'定界符.md',null);
    a.sourcePane.cm.setSelection({line:0,ch:1},{line:0,ch:3});
    a.setMode('live');
    return !a.editor.isEditing() && !a.dirty && a.doc.serialize() === raw;
  });
  rec('a marker-only source selection never arms a replacement of adjacent prose',fallback);

  await call(async raw => {
    const a = window.__app;
    await a.openText(raw,'组字.md',null);
    a.setMode('source');
    a.sourcePane.cm.setSelection({line:2,ch:21},{line:2,ch:6});
    a.setMode('live');
  },raw);
  const debug = win.webContents.debugger;
  const disconnect = require('./debug-session')(debug);
  try {
    for (const text of ['zh','zhong']) {
      await debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    }
    rec('composition following reverse selection defers mode change and undo',await call(() => {
      const a = window.__app;
      a.setMode('source');
      return a.editor.composing && a.mode === 'live' && !a.undo();
    }));
    await debug.sendCommand('Input.insertText',{text:'中'});
  } finally { disconnect(); }
  const draft = await run('window.__app.editor.snapshotEdit()?.text');
  await undo();
  const afterIme = await live();
  rec('IME replaces the reverse range once and immediate local undo restores its direction',
    draft === raw.split('\r\n\r\n')[0].replace(selected,'中')+'\r\n' && afterIme.reverse &&
    afterIme.text === start.text && await doc() === raw,{draft,afterIme});
  await run('window.__app.commitActiveEdit()');

  const scrolled = await call(async () => {
    const a = window.__app;
    const raw = Array.from({length:360},(_,i) => '> - 第'+i+'段 **书中一页**').join('\n');
    await a.openText(raw,'长引文.md',null);
    a.setMode('source');
    const cm = a.sourcePane.cm;
    cm.setCursor(1,6);
    cm.scrollTo(null,cm.heightAtLine(220,'local'));
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await frame();
    const line = cm.lineAtHeight(cm.getScrollInfo().top+32,'local');
    a.setMode('live');
    await frame();
    const item = a.dom.content.querySelectorAll('li')[line];
    return {line,y:item?.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top,
      reader:document.activeElement === a.dom.scroller && !a.editor.isEditing(),same:a.serialize() === raw};
  });
  rec('scrolling past a stale cursor returns to the visible item inside one tall quoted list',
    scrolled.line >= 220 && scrolled.y >= -10 && scrolled.y < 80 && scrolled.reader && scrolled.same,scrolled);

  const opening = '# 水边的刻度\n\n码头上只拴着一叶轻舟，借泊北岸。' + '\n\n路旁的水尺。'.repeat(100);
  await call(async text => {
    const a = window.__app;
    await a.openText(text,'北岸.md',null);
    a.editor.enter(2,{placeCaret(view) {
      const node = view.querySelector('p').firstChild, i = node.data.indexOf('轻舟');
      getSelection().setBaseAndExtent(node,i+2,node,i);
    }});
  },opening);
  const above = await live();
  await toggle();
  const edge = await call(() => {
    const p = window.__app.sourcePane, cm = p.cm;
    return {top:cm.getScrollInfo().top,y:cm.cursorCoords().top,selected:cm.getSelection()};
  });
  await toggle();
  const sameLine = await live();
  rec('a shorter source heading cannot pull the selected opening sentence up on return',
    !edge.top && edge.selected === '轻舟' && sameLine.reverse && sameLine.text === '轻舟' &&
    Math.abs(above.y-sameLine.y)<2,{above,edge,sameLine});
  await sendChars('中');
  rec('return from the clamped first page replaces only the selected phrase',
    await call(raw => window.__app.doc.serializeDraft(window.__app.editor.snapshotEdit()) === raw,opening.replace('轻舟','中')));
  await undo();
  await toggle();
  const moved = await call(() => {
    const cm = window.__app.sourcePane.cm;
    cm.scrollTo(null,30);
    return cm.cursorCoords().top;
  });
  await toggle();
  const shifted = await live();
  rec('scrolling the source page explicitly takes precedence over the saved line height',
    shifted.reverse && Math.abs(moved-shifted.y)<4 && Math.abs(above.y-shifted.y)>10,{moved,shifted});
};
