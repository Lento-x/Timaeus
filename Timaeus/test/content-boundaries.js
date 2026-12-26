'use strict';

module.exports = async function ({run,sendKey,rec}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  // Force the serializer path, even for a node that has no visible glyphs.
  for (const raw of ['&nbsp;', '&#8203;', '[](https://example.com)', '<!-- -->', '<span id="k"></span>',
    '![]()', '$x$', '甲  \n&nbsp;', '甲\\\n乙', '- &nbsp;', '> [](https://example.com)',
    '- \n  - [ ] 子','- [x] \n  - [ ] 子']) {
    const state = await call(async text => {
      const a = window.__app, e = a.editor;
      await a.openText(text,'objects.md',null);
      e.enter(0);
      const view = e.activeView(), p = view.querySelector('p');
      const empty = e.isViewVisuallyEmpty(view) || (p && !p.parentElement.querySelector(':scope > ul') &&
        MF.structure.isEmptyDirectParagraph(p));
      const rendered = MF.viewToMarkdown(view,{...a.renderOpts(),hadNewline:false});
      e.markChanged();
      const parent = view.querySelector('li:has(> ul)');
      const editable = !parent || !!parent.querySelector(':scope > p');
      const draft = e.snapshotEdit()?.text;
      if (!a.commitActiveEdit()) throw Error('Object edit rejected');
      const saved = a.doc.serialize();
      await a.openText(saved,'objects.md',null);
      return {empty,editable,rendered,draft,saved,reopen:a.readDraft()};
    },raw);
    rec('object survives a rich rewrite '+JSON.stringify(raw),
      !state.empty && state.editable && [state.rendered,state.draft,state.saved,state.reopen].every(s => s === raw),state);
  }
  const edges = await call(async () => {
    const a = window.__app, e = a.editor;
    const errors = [];
    for (const token of ['&nbsp;','&#8203;','[](https://example.com)','<!-- -->','<span></span>',
      '![]()', '$x$', '[^1]', '<br>', '  \n', ' ']) {
      for (const left of [true,false]) {
        const raw = left ? token+'甲' : '甲'+token;
        // Leading source indentation and blank lines can be consumed by
        // the block parser. Model an actual space / Shift+Enter in the draft.
        const live = !token.trim();
        await a.openText(live ? '甲' : raw,'edge.md',null);
        e.enter(0);
        const v = e.activeView(), s = getSelection();
        if (live) {
          const n = token === ' ' ? document.createTextNode(' ') : document.createElement('br');
          if (n.nodeType === 1) n.dataset.mfBreak = 'space';
          v.querySelector('p')[left ? 'prepend' : 'append'](n);
        }
        e.selectText(v,'甲');
        if (!s.rangeCount || s.toString() !== '甲') { errors.push(['selection',raw]); continue; }
        if (e.isFullViewSelection(v,s.getRangeAt(0))) errors.push(['full',raw]);
        if (left) s.collapseToStart(); else s.collapseToEnd();
        if (e.richBoundary(v,left)) errors.push(['edge',raw]);
      }
    }
    return errors;
  });
  rec('unselected source objects and spaces count on both sides of a selection',
    edges.length === 0,edges);

  for (const [raw,expected] of [
    ['- [x] 甲','- [x] '], ['- 甲\n  - [ ] 子','- \n  - [ ] 子'],
    ['> - [x] 甲','> - [x] '], ['[](https://example.com)甲','[](https://example.com)'],
    ['甲&nbsp;','&nbsp;'], ['甲<!-- -->','<!-- -->']
  ]) {
    const selected = await call(async raw => {
      const a = window.__app, e = a.editor;
      await a.openText(raw,'range.md',null);
      e.enter(0);
      const v = e.activeView();
      e.selectText(v,'甲');
      return {text:getSelection().toString(),full:e.isFullViewSelection(v,getSelection().getRangeAt(0))};
    },raw);
    await sendKey('Backspace');
    const state = await call(async () => {
      const a = window.__app, e = a.editor;
      const draft = e.snapshotEdit()?.text, focus = e.activeView()?.contains(getSelection().anchorNode);
      a.undo(); const undo = a.readDraft();
      a.redo();
      if (!a.commitActiveEdit()) throw Error('Object redo rejected');
      const redo = a.doc.serialize();
      await a.openText(redo,'range.md',null);
      return {draft,focus,undo,redo,reopen:a.readDraft()};
    });
    rec('Backspace removes only selected text in '+JSON.stringify(raw),
      selected.text === '甲' && !selected.full && state.focus && state.draft === expected &&
      state.undo === raw && state.redo === expected && state.reopen === expected,{selected,state});
  }
  for (const raw of ['> - [x] **甲**','- **甲**\n- 乙','> **甲**','> 先\n>\n> **甲**','|A|B|\n|---|---|\n|**甲**|乙|']) {
    for (const key of ['Backspace','Delete','Enter']) {
      const found = await call(async (text,key) => {
        const a = window.__app,e = a.editor;
        await a.openText(text,'owner.md',null);
        e.enter(0);
        const v = e.activeView(), strong = v.querySelector('strong');
        e.placeCaretInInlineOwner(strong,true);
        e.updateContext();
        const delimiter = v.querySelector('.mf-delimiter-'+(key === 'Delete' ? 'close' : 'open'));
        if (!delimiter) return false;
        e.placeCaretInSpan(delimiter,1);
        return true;
      },raw,key);
      if (found) await sendKey(key);
      const state = await call(() => {
        const a = window.__app, e = a.editor, v = e.activeView();
        return {draft:e.snapshotEdit()?.text, strong:!!v?.querySelector('strong'),
          inStrong:!!v?.querySelector('strong')?.contains(getSelection().anchorNode),
          checked:!!v?.querySelector('.mf-task')?.checked, items:v?.querySelectorAll('li').length,
          quote:!!v?.querySelector('blockquote'), cells:v?.querySelectorAll('td').length};
      });
      rec(key+' inside a delimiter precedes the enclosing '+raw.split('\n')[0],
        found && state.checked === raw.includes('[x]') && state.quote === raw.startsWith('>') &&
        state.items === (raw.match(/- /g)||[]).length && state.cells === (raw.startsWith('|') ? 2 : 0) &&
        (key === 'Enter' ? state.inStrong && state.draft === raw :
          !state.strong && state.draft === raw.replace('**甲**',key === 'Delete' ? '**甲*' : '*甲**')),
        {found,state});
    }
  }
  const layers = ['> - [x] 甲','> - 甲','> 甲','甲'];
  await call(async raw => {
    const a = window.__app;
    await a.openText(raw,'layers.md',null);
    a.editor.enter(0,{atStart:true});
    const p = a.editor.activeView().querySelector('p');
    getSelection().collapse(p.lastChild,0);
  },layers[0]);
  const snapshot = () => call(() => window.__app.editor.snapshotEdit()?.text);
  const transitions = [], strayLists = [];
  for (let i = 1; i < layers.length; i++) {
    await sendKey('Backspace');
    strayLists.push(await call(() => !!window.__app.editor.activeView().querySelector('ul:not(:has(li)),ol:not(:has(li))')));
    transitions.push(await snapshot());
  }
  for (let i = 1; i < layers.length; i++) {
    await sendKey('Z',['control']);
    transitions.push(await snapshot());
  }
  const expected = layers.slice(1).concat(layers.slice(0,-1).reverse());
  rec('consecutive Backspace and undo visit task, list and quote one layer at a time',
    !strayLists.some(Boolean) && transitions.every((raw,i) => raw === expected[i]),{transitions,expected,strayLists});

  for (const raw of ['- &nbsp;', '> [](https://example.com)']) {
    await call(async text => {
      const a = window.__app, e = a.editor;
      await a.openText(text,'object-enter.md',null);
      e.enter(0);
      const p = e.activeView().querySelector('p');
      getSelection().collapse(p,p.childNodes.length);
    },raw);
    await sendKey('Enter');
    const result = await snapshot();
    const counts = await call(() => {
      const v = window.__app.editor.activeView();
      return [v.querySelectorAll('p').length,v.querySelectorAll('a,.mf-entity').length,
        v.querySelector('p:last-of-type') !== null && v.contains(getSelection().anchorNode)];
    });
    await sendKey('Z',['control']);
    const undo = await snapshot();
    rec('Enter keeps textless content in its container '+raw, result?.startsWith(raw) &&
      counts.join(',') === '2,1,true' && undo === raw,{result,counts,undo});
  }
};
