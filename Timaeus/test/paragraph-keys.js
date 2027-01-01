'use strict';

// Run identical keystrokes through both DOM draft and document-backed owners.
module.exports = async function ({run,sendKey,rec}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const open = (md,needle = '甲',after = true) => call(async (md,needle,after) => {
    const a = window.__app, e = a.editor;
    await a.openText(md,'paragraph-keys.md',null);
    e.enter(0);
    const w = document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode, i = n.data.indexOf(needle);
      if (i < 0 || n.parentElement.closest('.mf-delimiter,.mf-quote-marker')) continue;
      getSelection().collapse(n,i+(after ? needle.length : 0));
      e.updateContext();
      return;
    }
    throw Error('Missing '+needle+' in '+md);
  },md,needle,after);
  const text = () => call(() => {
    const a = window.__app, e = a.editor, d = e.isEditing() && e.snapshotEdit();
    return a.blocks.map((b,i) => d && d.idx === i ? d.text : e.doc.getBlockText(i)).join('');
  });
  const type = () => run('document.execCommand("insertText",false,"中")');
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Z',['control','shift']);
  for (const [md,key,expected = md.replace('甲','甲中')] of [
    ['  甲乙\r\n  续行   \n  末句  '],
    ['  #  甲乙  ##  '],
    ['>  ##  甲乙  ##  '],
    ['  甲乙   \n  第二行\n  ---  '],
    ['  **甲乙**\u00a0[岸](./图%20片%23一.png "图")  '],
    ['开头 \\  \n  甲乙\t\n   末行'],
    ['   甲乙\n   **后面\n  一段** \n   尾行','Enter','   甲\n\n中乙\n   **后面\n  一段** \n   尾行'],
    ['第一行  \n  甲乙\n  末行','Enter','第一行  \n  甲\n\n中乙\n  末行'],
    ['  甲乙\n   剩下\n===  \n','Enter','  甲\n===  \n\n中乙\n   剩下\n'],
    ['>   甲乙\n>    续行','Enter','>   甲\n>\n> 中乙\n>    续行'],
    ['-  甲乙\n     续行','Enter','-  甲\n-  中乙\n     续行'],
    ['[^一]: 甲乙\n      续行','Enter','[^一]: 甲\n\n    中乙\n      续行'],
    ['[^水]: 甲乙\r\n \t\r\n    丙','Enter','[^水]: 甲\r\n\r\n    中乙\r\n \t\r\n    丙'],
    ['[^水]: 甲\n\n    乙\n    \n\n    丙','Delete','[^水]: 甲中乙\n    \n\n    丙'],
    ['  甲乙\n  续行','Shift+Enter','  甲  \n中乙\n  续行'],
    ['第一行\n  甲乙','Backspace','第一行\n  中乙'],
    ['甲乙\n丙丁','Delete','甲中\n丙丁'],
    ['  甲乙 \n  续行','Delete','  甲中 \n  续行'],
    ['>   甲乙\n>   续行','source']
  ]) {
    await open(md);
    if (key === 'source') await call(() => { __app.setMode('source'); __app.setMode('live'); });
    else if (key === 'Shift+Enter') await sendKey('Enter',['shift']);
    else if (key) await sendKey(key);
    const intermediate = await text();
    await type();
    const typed = await text();
    const structural = key && key !== 'source';
    await undo();
    const firstUndo = await text();
    if (structural) await undo();
    const restored = await text();
    await redo();
    if (structural) await redo();
    const redone = await call(() => window.__app.readDraft());
    rec('preserve prose spacing '+(key || 'type')+' '+JSON.stringify(md),
      typed === expected && firstUndo === intermediate && restored === md && redone === expected,
      {intermediate,typed,firstUndo,restored,redone,expected});
  }
  for (const [source,end,expected] of [
    ['甲删\n\n> 乙',0,'甲\n\n> 乙'],
    ['> 甲删\r\n\r\n## 乙 ##',0,'> 甲\r\n\r\n## 乙 ##'],
    ['甲删\n\n乙\n===',0,'甲乙'],
    ['!删\n\n[乙](file.png)',0,'!\n\n[乙](file.png)'],
    ['甲删\r\n\r\n- [x] 乙',0,'甲\r\n\r\n- [x] 乙'],
    ['甲删\n\n[^n]: 乙',0,'甲\n\n[^n]: 乙'],
    ['**甲删**\n\n**删乙**',1,'**甲乙**'],
    ['[甲]删\n\n(url)',0,'[甲]\n\n(url)']
  ]) {
    const result = await call(async (source,end) => {
      const a = window.__app, e = a.editor;
      await a.openText(source,'selection-join.md',null);
      const point = (blockIdx,charOffset) => ({blockIdx,blockId:a.blocks[blockIdx].id,charOffset});
      e._docSel = {anchor:point(a.blocks.length-1,end),focus:point(0,source.startsWith('[') ? 3 : 1)};
      const ok = e.deleteContentSelection();
      return {ok,raw:a.readDraft()};
    },source,end);
    await undo();
    const restored = await text();
    const selection = await call(() => window.__app.editor.getDocSelectionBounds());
    await redo();
    const again = await text();
    rec('reverse selection preserves semantics '+JSON.stringify(source),
      result.ok && result.raw === expected && restored === source && selection?.reversed &&
      selection.end.charOffset === end && again === expected,{...result,restored,selection,again});
  }
  for (const md of ['**甲'+'乙'.repeat(12000)+'**','> **甲乙**','- [x] 甲乙','[^n]: 甲乙','## 甲乙','[甲乙](a.md)']) {
    await open(md);
    await call(() => { const e = window.__app.editor; e.syncRichHistoryCaret(e.activeView()); });
    await type();
    const edit = await call(() => {
      const h = window.__app.editor._draftHistory, last = h.entries[h.pos];
      return {layout:!!last.layout && last.layout === h.entries[0].layout,
        stored:'html' in last || 'text' in last,edits:last.edits};
    });
    await undo();
    const restored = (await text()) === md;
    await redo();
    const redone = (await text()) === md.replace('甲','甲中');
    rec('shared text history '+md.slice(0,16),edit.layout && !edit.stored &&
      edit.edits?.length === 1 && edit.edits[0].insert === '中' && restored && redone,{edit,restored,redone});
  }
  {
    const chunk = '记**南岸**第七日，桥下有*三层*石阶。';
    const md = chunk.repeat(350)+'甲乙'+chunk.repeat(350);
    await open(md);
    const result = await call(() => {
      const e=window.__app.editor, view=e.activeView(), h=e._draftHistory;
      e.syncRichHistoryCaret(view);
      let clones=0;
      const clone=view.cloneNode;
      view.cloneNode=function (...args) { clones++; return clone.apply(this,args); };
      try { document.execCommand('insertText',false,'中'); }
      finally { delete view.cloneNode; }
      const entry=h.entries[h.pos], full=e.captureRichSnapshot(view,entry.layout);
      return {clones,shared:entry.layout===full.layout,edits:entry.edits?.length,
        exact:entry.size===full.size && JSON.stringify(entry.edits)===JSON.stringify(full.edits)};
    });
    const typed = (await text())===md.replace('甲','甲中');
    await undo();
    const restored = (await text())===md;
    await redo();
    await type();
    const next = (await text())===md.replace('甲','甲中中');
    rec('one rich text change keeps exact history without cloning the whole view',
      !result.clones && result.shared && result.edits===1 && result.exact && typed && restored && next,
      {result,typed,restored,next});
  }
  {
    // Emptying a text node changes its normalized slot. A simultaneous
    // attribute change must also invalidate the previous layout.
    await open('甲**乙**丙');
    const result = await call(() => {
      const e=window.__app.editor,v=e.activeView(),h=e._draftHistory;
      e.syncRichHistoryCaret(v);
      const strong=v.querySelector('strong');
      const p=strong.parentNode;
      p.firstChild.data='';
      p.lastChild.data='丙中';
      e.recordDraftHistory({kind:'delete'});
      const smaller=h.entries[h.pos];
      p.lastChild.data='丙中文';
      strong.setAttribute('title','新属性');
      e.recordDraftHistory({kind:'insert'});
      const changed=h.entries[h.pos];
      return {empty:smaller.layout.base.length===2,updated:changed.layout!==smaller.layout &&
        changed.layout.children.some(n=>n.attrs?.includes('新属性'))};
    });
    rec('empty text and attribute changes both rebuild normalized history',result.empty && result.updated,result);
  }
  for (const depth of ['> ','> > ']) {
    const md = ['甲','','| 栏 |','| --- |','| 内容 |','','乙'].map(s => s ? depth+s : depth.trim()).join('\r\n');
    await open(md);
    const removed = await call(() => {
      const e = window.__app.editor, wrap = e.activeView().querySelector('.mf-table-wrap');
      if (!wrap) return false;
      e.focusCell(wrap.querySelector('td'),true);
      e.handleTableAction('colDel',wrap);
      return !wrap.isConnected;
    });
    const after = await text();
    await type();
    const typed = await text();
    await undo();
    await undo();
    const restored = await text();
    rec('deleting the last table column leaves surrounding quote intact '+depth,removed &&
      after.includes(depth+'甲') && after.includes(depth+'乙') && !after.includes('内容') &&
      typed.includes(depth+'中') && restored === md,{after,typed,restored});
  }
  for (const md of ['~~~js\nabc\n~~~','$$\nx+y\n$$']) {
    await call(async md => {
      const a = window.__app, e = a.editor;
      await a.openText(md,'widget-range.md',null);
      e.enter(0);
      const area = e.rawHistoryInput(e.viewport.getMountedElement(0));
      area.setSelectionRange(0,2,'backward');
    },md);
    await sendKey('Enter',['control']);
    await undo();
    const result = await call(() => {
      const a = window.__app, e = a.editor, area = document.activeElement;
      return {raw:a.doc.serialize(),idx:e.editing,start:area.selectionStart,end:area.selectionEnd,dir:area.selectionDirection};
    });
    await redo();
    const back = await run('window.__app.editor.editing');
    rec('leaving a widget restores its selection and redoes paragraph insertion '+md.slice(0,2),
      result.raw === md && result.idx === 0 && result.start === 0 && result.end === 2 &&
      result.dir === 'backward' && back === 2,{result,back});
  }
  const emptyPaste = await call(async () => {
    const a = window.__app, e = a.editor;
    await a.openText('甲\n\n乙','empty-paste.md',null);
    e.selectDocument();
    for (const html of ['','<!--empty-->']) {
      const cd = new DataTransfer();
      if (html) cd.setData('text/html',html);
      e.onPaste(new ClipboardEvent('paste',{clipboardData:cd,cancelable:true}));
    }
    return {selection:e.hasDocSelection(),source:a.readDraft()};
  });
  rec('empty paste leaves the entire document selected',emptyPaste.selection && emptyPaste.source === '甲\n\n乙',emptyPaste);
  const outline = await call(async () => {
    const a = window.__app, list = a.dom.outlineList, input = a.dom.outlineFilter;
    const hidden = a.dom.outline.classList.contains('hidden'), oldTab = a.sidebarTab;
    const md = Array.from({length:1250},(_,i) => (i%5 ? '## ' : '# ')+'节'+i+'\n\n甲乙').join('\n\n');
    await a.openText(md,'outline-window.md',null);
    a.showSidebarTab('outline');
    const h = a.outline[1100], before = h.idx;
    a.updateOutlineActive(before);
    const active = a._activeOutlineBtn?.textContent, mounted = list.querySelectorAll('.ol-item').length;
    const focused = a._activeOutlineBtn;
    focused?.focus({preventScroll:true});
    list.scrollTop = 0;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const kept = document.activeElement === focused && focused?.isConnected && !!list.querySelector('[data-row="0"]');
    list.querySelector('button.ol-turn')?.click();
    const folded = a._outlineView.rows.length;
    input.value = '节1103';
    input.dispatchEvent(new Event('input'));
    const hit = list.querySelector('.ol-item');
    hit?.click();
    const jumped = a.editor.editing === a.outline[1103].idx;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    a.commitActiveEdit();
    const p = a.blocks.findIndex(b => b.type === 'paragraph');
    a.splitBlockIntoTwo(p,'甲','乙',{preserveTerminal:true});
    const moved = h.idx > before && a.blocks[h.idx]?.id === h.id;
    a.undo();
    const recovered = h.idx === before && a.readDraft() === md;
    if (hidden && !a.dom.outline.classList.contains('hidden')) a.toggleOutline();
    else if (!hidden) a.showSidebarTab(oldTab);
    return {active,mounted,kept,folded,jumped,moved,recovered};
  });
  rec('virtual outline keeps keyboard focus, folds, filters, navigates and tracks split/undo',
    outline.active === '节1100' && outline.mounted < 120 && outline.kept &&
    outline.folded === 1246 && outline.jumped && outline.moved && outline.recovered,outline);
  const long = '甲'+'乙'.repeat(30000);
  await open(long);
  // execCommand does not dispatch the beforeinput event sent by a real key.
  await call(() => { const e = window.__app.editor; e.syncRichHistoryCaret(e.activeView()); });
  await type();
  const delta = await call(() => {
    const e = window.__app.editor, item = e._draftHistory.entries.at(-1);
    return {plain:item.plain,full:'text' in item || 'html' in item,
      from:item.change?.from,to:item.change?.to,length:item.change?.insert.length,
      dom:e.activeView().innerHTML.slice(0,48)};
  });
  await undo();
  const old = (await text()) === long;
  await redo();
  const changed = (await text()) === '甲中'+long.slice(1);
  await undo();
  await run('document.execCommand("insertText",false,"新")');
  const branch = await text(), canRedo = await run('window.__app.editor.canRedo()');
  const branched = branch === '甲新'+long.slice(1) && !canRedo;
  rec('large plain paragraph uses a replacement and supports branching',
    delta.plain && !delta.full && delta.from === 1 && delta.to === 1 && delta.length === 1 &&
    old && changed && branched,{delta,old,changed,branched,at:branch.indexOf('新'),canRedo});
  await open('甲$x$乙');
  const stale = await call(async () => {
    const a = window.__app, e = a.editor, original = e.ui.promptInput;
    let resolve;
    try {
      e.ui.promptInput = () => new Promise(r => { resolve = r; });
      const math = e.activeView().querySelector('.mf-math-inline,.katex,[data-mf-tex]');
      if (!math) return {missing:true};
      const pending = e.editInlineMath(math);
      await a.openText('另一篇文章','other.md',null);
      e.enter(0);
      resolve('y');
      await pending;
      return {dirty:e.changed,source:a.readDraft()};
    } finally { e.ui.promptInput = original; }
  });
  rec('a deferred equation cannot overwrite a new document',!stale.dirty && stale.source === '另一篇文章',stale);
  await open('甲乙');
  const paste = await call(async () => {
    const a = window.__app, e = a.editor, original = a.readClipboardPlainText;
    let resolve;
    try {
      a.readClipboardPlainText = () => new Promise(r => { resolve = r; });
      const pending = a.pasteAsMarkdown();
      document.execCommand('insertText',false,'先');
      resolve('**迟**');
      return {applied:await pending,raw:e.snapshotEdit()?.text};
    } finally { a.readClipboardPlainText = original; }
  });
  rec('clipboard read cannot replace subsequent typing',!paste.applied && paste.raw === '甲先乙',paste);
  await require('./insertion-target')({run,sendKey,rec});
  await open('甲乙');
  const insertedImage = await call(() => {
    const e = window.__app.editor;
    e.insertImage('a.png');
    const node = e.activeView().querySelector('img.mf-img');
    return {url:node?.dataset.mfUrl,alt:node?.alt,raw:e.snapshotEdit()?.text};
  });
  await type();
  const continuedImage = await text();
  rec('inline image preserves the surrounding paragraph and next keystroke',
    insertedImage.url === 'a.png' && insertedImage.alt === '图片' && insertedImage.raw === '甲![图片](a.png)乙' &&
    continuedImage === '甲![图片](a.png)中乙',{insertedImage,continuedImage});
  for (const [kind,value,expected] of [
    ['mathinline','x','甲$x$乙'],
    ['link','a.md','甲[a.md](a.md)乙'],
    ['image','a.png','甲![图片](a.png)乙']
  ]) {
    await open('甲乙');
    const accepted = await call(async (kind,value) => {
      const e = window.__app.editor, original = e.ui.promptInput;
      try {
        e.ui.promptInput = () => Promise.resolve(value);
        e.applyFormat(kind);
        await Promise.resolve();
        return e.snapshotEdit()?.text;
      } finally { e.ui.promptInput = original; }
    },kind,value);
    await undo();
    const restored = await text();
    rec(kind+' dialog uses the original selection and one undo',accepted === expected && restored === '甲乙',
      {accepted,restored});
    await open('甲乙');
    const after = await call(async (kind,value) => {
      const e = window.__app.editor, original = e.ui.promptInput;
      let resolve;
      try {
        e.ui.promptInput = () => new Promise(r => { resolve = r; });
        e.applyFormat(kind);
        document.execCommand('insertText',false,'新');
        resolve(value);
        await Promise.resolve();
        return e.snapshotEdit()?.text;
      } finally { e.ui.promptInput = original; }
    },kind,value);
    rec(kind+' dialog cannot overwrite a newer draft',after === '甲新乙',{after});
  }
  for (const [source,joined] of [
    ['- [x] 甲\n- 乙','- [x] 甲乙'],
    ['> - [ ] 甲\n> - 乙','> - [ ] 甲乙'],
    ['- 甲\n- 乙\n  - 丙','- 甲乙\n  - 丙'],
    ['- 甲\n- 乙\n\n  丙','- 甲乙\n\n  丙'],
    ['- [x] 甲\n- [ ] 乙','- [x] 甲\n- [ ] 乙']
  ]) {
    await open(source);
    await sendKey('Delete');
    const after = await text();
    if (source !== joined) await undo();
    const restored = await text();
    rec('list join preserves left state and right children '+JSON.stringify(source),
      after === joined && restored === source,{after,restored});
  }
  for (const [source,plain] of [
    ['- > ## 甲','- > 甲'],['[^n]: > ## 甲','[^n]: > 甲'],['[^n]: ## 甲','[^n]: 甲']
  ]) {
    await open(source,'甲',false);
    await sendKey('Backspace');
    const after = await text();
    await undo();
    const restored = await text();
    rec('nested heading exits once '+source,after === plain && restored === source,{after,restored});
  }
  for (const nl of ['\n','\r\n']) {
    const source = ['[^n]: 前甲','','    > - [x] 乙后'].join(nl);
    const expected = ['[^n]: 前**甲**','','    > - [x] **乙**后'].join(nl);
    await open(source);
    const after = await call(() => {
      const a = window.__app, e = a.editor, v = e.activeView();
      const walker = document.createTreeWalker(v,NodeFilter.SHOW_TEXT), points = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const ch of ['甲','乙']) {
          const i = node.data.indexOf(ch);
          if (i >= 0) points.push([node,i+Number(ch === '乙')]);
        }
      }
      getSelection().setBaseAndExtent(...points[1],...points[0]);
      e.applyFormat('bold');
      return a.readDraft();
    });
    await undo();
    const restored = await text();
    rec('partial reversed footnote selection uses body ranges '+nl.length,
      after === expected && restored === source,{after,restored});
  }
  for (const [body,expected] of [
    ['\x60甲','\x60\x60 \x60甲 \x60\x60'],['甲\x60\x60乙','\x60\x60\x60甲\x60\x60乙\x60\x60\x60'],
    [' 甲 ','\x60\x60  甲  \x60\x60']
  ]) {
    await open('前\x60\x60甲\x60\x60后');
    const result = await call(body => {
      const a = window.__app, e = a.editor;
      const n = e.activeView().querySelector('code.mf-code');
      n.textContent = body;
      e.markChanged();
      if (!a.commitActiveEdit()) throw Error('Inline code edit rejected');
      const raw = a.doc.serialize();
      return {raw,value:a.dom.content.querySelector('code.mf-code')?.textContent};
    },body);
    rec('preserve code span on reopen '+body,result.raw === '前'+expected+'后' && result.value === body,result);
  }
  const comment = await call(async () => {
    const a = window.__app, e = a.editor, body = '甲乙丙丁戊👩‍💻人';
    const source = '前<!--'+body+'-->后';
    await a.openText(source,'comment.md',null);
    const find = () => a.dom.content.querySelector('.mf-comment');
    const intact = () => find()?.querySelector('.mf-comment-body')?.textContent === body &&
      !find().hasAttribute('data-mf-preview') && !find().hasAttribute('title');
    const quiet = intact() && find().getAttribute('aria-label') === 'HTML 注释，点击展开';
    e.enter(0);
    const editing = intact();
    e.expandComment(find(),{focus:true,silent:true});
    const opened = intact() && find().classList.contains('mf-comment-expanded') &&
      getComputedStyle(find().querySelector('.mf-comment-body')).display !== 'none';
    e.commit(false);
    return {quiet,editing,opened,unchanged:a.readDraft()===source && !a.dirty};
  });
  rec('comment preserves complete graphemes without exposing a preview before, during or after editing',
    comment.quiet && comment.editing && comment.opened && comment.unchanged,comment);
  for (const [name,joined,split] of [
    ['prose','甲乙','甲\n\n乙'],
    ['quote','> 甲乙','> 甲\n>\n> 乙'],
    ['nested quote','> > 甲乙','> > 甲\n> >\n> > 乙'],
    ['list','- 甲乙','- 甲\n- 乙'],
    ['ordered','3. 甲乙','3. 甲\n4. 乙'],
    ['quote list','> - 甲乙','> - 甲\n> - 乙'],
    ['list quote','- > 甲乙','- > 甲\n  >\n  > 乙'],
    ['note','[^n]: 甲乙','[^n]: 甲\n\n    乙'],
    ['note quote','[^n]: > 甲乙','[^n]: > 甲\n    >\n    > 乙']
  ]) {
    await open(joined);
    await sendKey('Enter');
    const a = await text();
    await undo();
    const b = await text();
    await redo();
    await type();
    const c = await text();
    rec(name+' split, undo, redo, type',a === split && b === joined && c === split.replace('乙','中乙'),{a,b,c});
    const saved = await call(() => {
      const a = window.__app;
      if (!a.commitActiveEdit()) throw Error('Paragraph edit rejected');
      return a.doc.serialize();
    });
    await undo();
    const prior = await text();
    await type();
    const resumed = await text();
    rec(name+' commit, undo, type at restored caret',saved === c && prior === split && resumed === c,
      {saved,prior,resumed});
    await open(joined);
    await sendKey('Enter');
    await undo();
    await type();
    const d = await text();
    rec(name+' undo puts typing back at the split',d === joined.replace('乙','中乙'),d);
    await open(split);
    await sendKey('Delete');
    const e = await text();
    await type();
    const f = await text();
    rec(name+' Delete keeps typing at the join',e === joined && f === joined.replace('乙','中乙'),{e,f});
    await open(joined);
    const prevented = await call(() => !window.__app.editor.activeView().dispatchEvent(
      new InputEvent('beforeinput',{inputType:'insertParagraph',bubbles:true,cancelable:true})));
    const g = await text();
    rec(name+' beforeinput matches Enter',prevented && g === split,{prevented,g});
  }
  for (const source of ['[^n]: 甲\n\n    乙','- 甲\n\n  乙','> - 甲\n>\n>   乙']) {
    await open(source,'乙',false);
    await sendKey('Backspace');
    const a = await text();
    await undo();
    const b = await text();
    rec('Backspace inside one container '+JSON.stringify(source),a === source.split('甲')[0]+'甲乙' && b === source,{a,b});
  }
  for (const [source,joined] of [
    ['**甲**\n\n**乙**','**甲乙**'],
    ['> **甲**\n>\n> **乙**','> **甲乙**'],
    ['- **甲**\n- **乙**','- **甲乙**'],
    ['[^n]: **甲**\n\n    **乙**','[^n]: **甲乙**'],
    ['- > **甲**\n  >\n  > **乙**','- > **甲乙**']
  ]) {
    await open(source);
    await call(() => {
      const e = window.__app.editor, p = e.activeView().querySelector('p');
      e.updateInlineMarkers(null,[]);
      getSelection().collapse(p,p.childNodes.length);
    });
    await sendKey('Delete');
    const merged = await text();
    await undo();
    const restored = await text();
    rec('Same-style join and undo '+JSON.stringify(source),merged === joined && restored === source,{merged,restored});
  }
  for (const [prefix,mark] of [['> - ','\\*'],['[^n]: ','&amp;']]) {
    for (const back of [false,true]) {
      const src = prefix+'甲'+mark+'乙';
      await open(src);
      await call(back => {
        const e = window.__app.editor;
        const n = e.activeView().querySelector('.mf-escape,.mf-entity').firstChild;
        getSelection().collapse(n,back ? n.length : 0);
        e.updateContext();
      },back);
      await sendKey(back ? 'Backspace' : 'Delete');
      const joined = await text();
      await type();
      const inserted = await text();
      rec('remove visible character and continue at seam '+mark+' '+back,
        joined === prefix+'甲乙' && inserted === prefix+'甲中乙',{joined,inserted});
    }
  }
  for (const before of [true,false]) {
    const source = '甲[^n]乙';
    await open(source,'n');
    await call(before => {
      const e = window.__app.editor, ref = e.activeView().querySelector('.mf-fnref');
      e.focusFootnoteRef(ref,{atStart:before});
      const {open,close} = e.fnrefMarkerSpans(ref);
      e.placeCaretInSpan(before ? open : close,before ? 0 : close.textContent.length);
    },before);
    await type();
    const inserted = await text();
    const intact = await run('!!window.__app.editor.activeView().querySelector(".mf-fnref")');
    await undo();
    const restored = await text();
    rec('type outside footnote marker '+before,intact && restored === source &&
      inserted === (before ? '甲中[^n]乙' : '甲[^n]中乙'),{inserted,intact,restored});
  }
  for (const glyph of ['😀','👩‍💻','e\u0301','🇨🇳']) {
    for (const back of [false,true]) {
      const note = '甲[^'+(back ? 'n'+glyph : glyph+'n')+']乙';
      await open(note,'n');
      await call(back => {
        const e = window.__app.editor, ref = e.activeView().querySelector('.mf-fnref');
        e.focusFootnoteRef(ref,{atStart:!back});
        const {open,close} = e.fnrefMarkerSpans(ref);
        e.placeCaretInSpan(back ? close : open,back ? 0 : open.textContent.length);
      },back);
      await sendKey(back ? 'Backspace' : 'Delete');
      const label = await text();
      await undo();
      const restored = await text();
      rec('one grapheme inside footnote '+glyph+' '+back,label === '甲[^n]乙' && restored === note,{label,restored});
      const src = back ? '**甲'+glyph+'**' : '**'+glyph+'甲**';
      await open(src);
      await call(back => {
        const e = window.__app.editor, v = e.activeView();
        const span = v.querySelector(back ? '.mf-delimiter-close' : '.mf-delimiter-open');
        e.placeCaretInSpan(span,back ? 0 : span.textContent.length);
      },back);
      await sendKey(back ? 'Backspace' : 'Delete');
      const after = await text();
      await undo();
      const original = await text();
      rec('one grapheme at '+(back?'closing':'opening')+' delimiter '+glyph,
        after === '**甲**' && original === src,{after,original});
    }
  }
};
