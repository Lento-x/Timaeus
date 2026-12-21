'use strict';

module.exports = async function({run,rec,sendKey,sendChars}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const open = (raw,mode='live') => call(async (raw,mode) => {
    const a=window.__app;
    if (a.mode !== 'live') a.setMode('live');
    await a.openText(raw,'水位校记.md',null);
    if (mode === 'source') {
      a.setMode('source');
      const cm = a.sourcePane.cm;
      cm.setCursor({line:0,ch:cm.getLine(0).length});
      cm.focus();
    } else {
      a.editor.enter(0);
      const node = a.editor.activeView().querySelector('p')?.firstChild;
      if (node?.nodeType === 3 && node.length > 1) getSelection().setBaseAndExtent(node,2,node,0);
    }
  },raw,mode);
  const state = () => call(() => {
    const a=window.__app, e=a.editor, s=getSelection(), pane=a.sourcePane;
    return {raw:pane?.active ? pane.snapshot() : a.doc.serializeDraft(e.snapshotEdit()),
      selected:pane?.active ? pane.cm.getSelection() : s.toString(),reverse:s.anchorOffset>s.focusOffset,
      focus:document.activeElement.className,dirty:a.dirty};
  });
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Y',['control']);
  const cmd = k => call(k => window.__app.dispatch(k),k);
  const note = '[^1]: 脚注说明';
  for (const [label,raw,expected] of [
    ['unterminated','江南','江南\n\n'+note],
    ['LF','江南\n','江南\n\n'+note+'\n'],
    ['CRLF','江南\r\n','江南\r\n\r\n'+note+'\r\n'],
    ['blank','江南\r\n\r\n','江南\r\n\r\n'+note+'\r\n'],
    ['mixed','江南\n\n文末\r\n','江南\n\n文末\r\n\r\n'+note+'\r\n'],
    ['borrow','江南\r\n\r\n文末','江南\r\n\r\n文末\r\n\r\n'+note],
    ['refdef','江南\r\n\r\n  [表]: <录/页 一.md> "参照"  \r\n',
      '江南\r\n\r\n  [表]: <录/页 一.md> "参照"  \r\n\r\n'+note+'\r\n']
  ]) {
    await open(raw);
    await cmd('footnotedef');
    const added = await state();
    await sendChars('中');
    const typed = await state();
    await undo();
    const placeholder = await state();
    await undo();
    const before = await state();
    await redo();
    const after = await state();
    await redo();
    const again = await state();
    rec('note '+label+' inherits local line endings, selects the body and returns to the author',
      added.raw===expected && added.selected==='脚注说明' && typed.raw===expected.replace('脚注说明','中') &&
      placeholder.raw===expected && placeholder.selected==='脚注说明' && before.raw===raw && before.selected==='江南' &&
      before.reverse && !before.dirty && after.selected==='脚注说明' && again.raw===typed.raw,
      {expected,added,typed,placeholder,before,after,again});
  }
  for (const raw of ['~~~js\n轻舟','~~~mermaid\ngraph TD\r\n轻舟\r\n','$$\n轻舟']) {
    for (const kind of ['footnotedef','mermaid']) {
      await open(raw);
      await call(() => {
        const t = document.activeElement, at = t.value.indexOf('轻舟');
        t.setSelectionRange(at,at+2,'backward');
      });
      await cmd(kind);
      const refused = await call(() => {
        const a=window.__app, e=a.editor, t=document.activeElement;
        return {raw:a.doc.serializeDraft(e.snapshotEdit()),dirty:a.dirty,toast:a.dom.toast.textContent,
          selection:t.value?.slice(t.selectionStart,t.selectionEnd),dir:t.selectionDirection};
      });
      await sendChars('中');
      const continued = await state();
      await undo();
      const undone = await state();
      rec(kind+' leaves the selection in an unfinished '+raw.split('\n')[0]+' fence',
        refused.raw===raw && !refused.dirty && refused.toast.includes('闭合') &&
        refused.selection==='轻舟' && refused.dir==='backward' &&
        continued.raw===raw.replace('轻舟','中') && undone.raw===raw,{refused,continued,undone});
    }
  }
  await open('江南\r\n\r\n未动','source');
  await cmd('footnotedef');
  const source = await state();
  await sendChars('中');
  const written = await state();
  await undo();
  const restored = await state();
  rec('source note selects and restores its placeholder without joining the next paragraph',
    source.selected==='脚注说明' && written.raw==='江南\r\n\r\n[^1]: 中\r\n\r\n未动' &&
    source.raw===restored.raw && restored.selected===source.selected,{source,written,restored});
  for(const kind of ['mermaid','frontmatter']){
    const raw='水尺\r\n\r\n下一段\r\n';
    await open(raw);
    await cmd(kind);
    const inserted = await state();
    await sendChars('中');
    const edited = await state();
    await undo();
    const untouched = await state();
    await undo();
    const original = await state();
    rec(kind+' inserts locally with CRLF and keeps the first character in the field',
      inserted.raw.includes(kind==='mermaid'?'mermaid\r\ngraph TD':'title: \r\n---') &&
      !/(^|[^\r])\n/.test(inserted.raw) && edited.raw.includes(kind==='mermaid'?'[结束]中':'title: 中') &&
      untouched.raw===inserted.raw && original.raw===raw,{inserted,edited,untouched,original});
  }
};
