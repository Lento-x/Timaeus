'use strict';
module.exports = async function ({run, sendKey, rec}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const guarded = await call(async () => {
    const a = window.__app, e = a.editor;
    await a.openText('前<!-- 注 -->后\n\n末段','guard.md',null);
    e.enter(0);
    const view = e.activeView();
    e.expandComment(view.querySelector('.mf-comment'));
    const body = view.querySelector('.mf-comment-body');
    getSelection().collapse(body.firstChild,1);
    await a.dispatch('bold');
    const comment = a.serialize();
    await a.openText('~~~js\nlet a = 1;\n~~~\n\n末段','code.md',null);
    e.enter(0);
    await a.dispatch('h2');
    const code = a.doc.serializeDraft(e.snapshotEdit());
    const ta = a.virt.nodes.get(0).querySelector('.mf-code-area');
    ta.focus(); ta.setSelectionRange(4,5,'backward');
    e.indentOutdent(ta,false);
    const indented = [ta.value,ta.value.slice(ta.selectionStart,ta.selectionEnd),ta.selectionDirection];
    e.indentOutdent(ta,true);
    return {comment,code,indented,restored:ta.value};
  });
  rec('rejected toolbar commands never append templates and code indentation keeps the selection',
    guarded.comment === '前<!-- 注 -->后\n\n末段' && guarded.code === '~~~js\nlet a = 1;\n~~~\n\n末段' &&
    guarded.indented.join('|') === '  let a = 1;|a|backward' && guarded.restored === 'let a = 1;',guarded);
  const source = await call(async () => {
    const a = window.__app;
    await a.openText('---\n正文\n\n~~~\n- 代码\n~~~\n\n- [x] 甲\n  - 乙\n- 丙','source.md',null);
    a.setMode('source');
    const s = a.sourcePane, cm = s.cm;
    cm.setCursor(4,3); a.fmt('paragraph');
    const code = cm.getLine(4);
    cm.setSelection({line:9,ch:0},{line:7,ch:0});
    a.fmt('tasklist');
    const tasks = cm.getValue(), reversed = cm.getCursor('anchor').line > cm.getCursor('head').line;
    a.undo(); const undo = cm.getLine(8); a.redo();
    a.insertFrontmatter(); const yaml = cm.getValue();
    a.insertFrontmatter(); const duplicate = cm.getValue() !== yaml;
    a.setMode('live');
    return {code,tasks,reversed,undo,yaml,duplicate};
  });
  rec('source uses enclosing fences, reversed half-open selection, undo and live YAML delimiters',
    source.code === '- 代码' && source.tasks.endsWith('- [x] 甲\n  - [ ] 乙\n- 丙') && source.reversed &&
    source.undo === '  - 乙' && source.yaml.startsWith('---\ntitle: \n---\n\n---\n正文') && !source.duplicate,source);
  for (const [raw,key,expected,offset] of [
    ['甲\r\n\r\n乙','Backspace','甲乙'],
    ['甲\r\n\r\n乙\r\n','Delete','甲乙\r\n'],
    ['甲\r\n\r\n乙\n\n丙','Backspace','甲乙\n\n丙'],
    ['`甲`\n\n`乙`','Delete','`甲乙`'],
    ['__甲__\n\n__乙__','Backspace','__甲乙__'],
    ['标题\r\n---\r\n\r\n正文','Backspace','标题正文\r\n---'],
    ['标题\n===\n\n正文\n','Delete','标题正文\n===\n'],
    ['## 标题 ##\n\n正文','Backspace','## 标题正文 ##'],
    ['## 标题 ##\r\n\r\n正文\r\n','Delete','## 标题正文 ##\r\n'],
    ['甲\n\n  乙','Backspace','甲  乙'],
    ['甲乙','Enter','甲\n\n乙',1],
    ['## 甲乙 ##\r\n','Enter','## 甲 ##\r\n\r\n乙\r\n',1],
    ['甲乙\r\n---\r\n','Enter','甲\r\n---\r\n\r\n乙\r\n',1],
    ['甲乙\r\n---','Enter','\r\n甲乙\r\n---',0],
    ['## 甲乙 ##','Enter','\n## 甲乙 ##',0],
    ['## 甲乙 ##\n','Enter','## 甲乙 ##\n\n',2]
  ]) {
    await call(async (raw,key,offset) => {
      const a = window.__app, e = a.editor;
      await a.openText(raw,'seams.md',null);
      e.enter(key === 'Backspace' ? 2 : 0,{atStart:key !== 'Delete'});
      // Backspace inside <strong> edits its delimiter. Request a paragraph
      // join from outside the opening marker, at the paragraph boundary.
      if (key === 'Backspace' && raw.startsWith('__')) {
        getSelection().collapse(e.activeView().querySelector('p'),0);
      }
      if (key === 'Enter') {
        e.selectText(e.activeView(),'甲乙');
        const s = getSelection();
        s.collapse(s.anchorNode,s.anchorOffset + offset);
      }
    },raw,key,offset);
    await sendKey(key);
    const check = await call(async () => {
      const a = window.__app, e = a.editor;
      const focus = a.blocks[e.editing]?.type, caret = e.textOffsetInView(e.activeView());
      const result = a.serialize();
      a.undo(); const undo = a.serialize();
      a.redo(); const redo = a.serialize();
      await a.openText(result,'reopen.md',null);
      return {result,undo,redo,focus,caret,reopened:a.serialize()};
    });
    rec('boundary '+key+' '+JSON.stringify(raw)+(offset === undefined ? '' : ' at '+offset),
      check.result === expected && check.undo === raw && check.redo === expected &&
      check.reopened === expected && (key === 'Enter' ? check.focus === 'paragraph' && check.caret === 0 :
        check.caret === (raw.includes('标题') ? 2 : 1)),check);
  }
  for (const key of ['Enter','Backspace','Delete']) {
    const state = await call(async key => {
      const a = window.__app, e = a.editor;
      await a.openText('前段\n\n甲乙\n\n后段','reject.md',null);
      e.enter(2,{atStart:false});
      document.execCommand('insertText',false,'丙');
      const view = e.activeView();
      if (key === 'Enter') e.selectText(view,'乙');
      else e.placeCaret(view,key === 'Backspace');
      const s = getSelection(), before = e.snapshotEdit().text, selected = s.toString();
      const fn = key === 'Enter' ? 'splitBlockIntoTwo' : 'mergeBlocks';
      const original = a.doc[fn];
      let called = false;
      a.doc[fn] = () => { called = true; if (key === 'Delete') throw Error('fixture'); return null; };
      try { view.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})); }
      finally { a.doc[fn] = original; }
      const intact = e.editing === 2 && e.activeView() === view && e.snapshotEdit()?.text === before &&
        s.toString() === selected && a.doc.serialize() === '前段\n\n甲乙\n\n后段' && e.changed;
      a.undo();
      return {called,intact,before,undo:e.snapshotEdit()?.text};
    },key);
    rec('rejected '+key+' keeps the live draft, selection and local undo',state.called && state.intact &&
      state.before === '甲乙丙\n' && state.undo === '甲乙\n',state);
  }
};
