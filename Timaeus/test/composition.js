'use strict';

// Chromium composition events are trusted in this suite. The real Windows
// candidate UI and TSF focus handoff are checked separately on the host.
module.exports = async function({run,rec,wait,sendKey,sendChars,win}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const debug = win.webContents.debugger;
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Y',['control']);
  const compose = text => debug.sendCommand('Input.imeSetComposition',{text,
    selectionStart:text.length,selectionEnd:text.length});
  const start = (raw,kind) => call(async (raw,kind) => {
    const a = window.__app;
    a.setMode('live');
    await a.openText(raw,'一叶轻舟.md',null);
    if (kind === 'source') {
      a.setMode('source');
      a.sourcePane.cm.focus();
    } else a.editor.enter(0);
  },raw,kind);
  const reverse = kind => call(kind => {
    const a = window.__app, e = a.editor;
    if (kind === 'source') {
      const cm = a.sourcePane.cm, i = cm.getLine(0).indexOf('轻舟');
      cm.setSelection({line:0,ch:i+2},{line:0,ch:i});
    } else if (!e.rich) {
      const input = document.activeElement, i = input.value.indexOf('轻舟');
      input.setSelectionRange(i,i+2,'backward');
    } else {
      const node = e.activeView().querySelector(kind).firstChild;
      const i = node.data.indexOf('轻舟');
      getSelection().setBaseAndExtent(node,i+2,node,i);
      e.updateContext();
    }
  },kind);
  const codeLayers = () => call(() => {
    const field = document.activeElement;
    const mirror = field.closest('.mf-code-canvas').querySelector('.mf-code-mirror');
    const style = getComputedStyle(field);
    return {value:field.value,syntax:mirror.textContent,visible:mirror.checkVisibility({visibilityProperty:true}),
      native:style.color === style.caretColor && style.color !== 'rgba(0, 0, 0, 0)'};
  });
  const state = () => call(() => {
    const a = window.__app, e = a.editor, t = document.activeElement, s = getSelection();
    const cm = a.mode === 'source' && a.sourcePane.cm;
    const field = !cm && typeof t.selectionStart === 'number';
    const selected = cm ? cm.getSelection() : field ? t.value.slice(t.selectionStart,t.selectionEnd) : s.toString();
    const reverse = cm ? CodeMirror.cmpPos(cm.getCursor('anchor'),cm.getCursor()) > 0 : field ?
      t.selectionDirection === 'backward' : s.anchorNode === s.focusNode && s.anchorOffset > s.focusOffset;
    return {raw:a.readDraft(),
      shown:cm ? cm.getValue() : null, selected,reverse,dirty:a.dirty,field:t.className,
      pos:e._draftHistory?.pos,model:a.doc.undoStack.length};
  });
  const tail = '\r\n\r\n<!-- 保留 &amp; -->  \n';
  const cases = [
    ['p','一叶轻舟过江南。'],
    ['strong','> - 远处**轻舟**。[原址](a%20b.md)'],
    ['td','| 船 | 方向 |\r\n| --- | ---: |\r\n| 轻舟 | 东 |'],
    ['code','~~~~  js example\r\n轻舟 + 2\r\n~~~~~  '],
    ['math','$$\r\n轻舟 + x\r\n$$'],
    ['html','<div>轻舟</div>'],
    ['source','一叶轻舟过江南。']
  ];
  const recovery = await run('window.__app.settings.recovery');
  const enable = flag => call(async flag => {
    const a = window.__app;
    a.settings.recovery = flag;
    await a.saveSettings();
    a.scheduleRecovery();
  },flag);
  const backup = () => call(async () => {
    const session = window.__app._draft;
    await session?.tail;
    return session?.id ? (await PF.recovery('read',{id:session.id})).text : null;
  });
  const disconnect = require('./debug-session')(debug);
  try {
    for (const kind of ['p','strong','code-inline']) {
      const token = kind==='p' ? '甲乙' : kind==='strong' ? '**甲乙**' : '\x60甲乙\x60';
      const raw = token+tail, text = '中\u200b文\u00a0';
      await start(raw,'p');
      await call(kind=>{
        const e=window.__app.editor,v=e.activeView();
        v.focus({preventScroll:true});
        const n=v.querySelector(kind==='code-inline'?'code':kind).firstChild;
        getSelection().collapse(n,1);e.syncRichHistoryCaret(v);
      },kind);
      await compose('zhong');
      const pre=await state();
      await compose('');
      const cancelled=await state();
      await compose('zhong');
      await debug.sendCommand('Input.insertText',{text});
      const accepted=await state();
      await sendChars('舟');
      const after=await state();
      await undo();const prior=await state();
      await undo();const original=await state();
      await redo();await redo();const redone=await state();
      rec('IME spaces are literal after confirmation and cancel restores the prior spelling '+kind,
        pre.raw===raw&&!pre.dirty&&cancelled.raw===raw&&!cancelled.dirty&&accepted.raw===raw.replace('乙',text+'乙')&&
        after.raw===raw.replace('乙',text+'舟乙')&&prior.raw===accepted.raw&&original.raw===raw&&redone.raw===after.raw,
        {pre,cancelled,accepted,after,prior,original,redone});
    }
    for (const [kind,body] of cases) {
      const raw = body + tail, result = raw.replace('轻舟','中');
      await start(raw,kind);
      await reverse(kind);
      await compose('zh');
      await compose('zhong');
      const preedit = kind === 'code' && await codeLayers();
      const guarded = await call(() => {
        const a = window.__app;
        return !!(a.sourcePane?.composing || a.editor.composing) && !a.dirty &&
          !a.undo() && !a.commitActiveEdit() && !a.doc.undoStack.length;
      });
      await compose('');
      await wait(40);
      const restored = await state();
      const cancelled = kind === 'code' && await codeLayers();
      const intact = x => x.raw === raw && !x.dirty && x.selected === '轻舟' && x.reverse &&
        (!x.shown || x.shown === raw.replace(/\r\n/g,'\n'));
      rec(kind+' IME escape restores untouched source and backward selection',guarded && intact(restored),
        {guarded,restored});
      await compose('zhong');
      await debug.sendCommand('Input.insertText',{text:'中'});
      await wait(40);
      const written = await state();
      if (kind === 'code') {
        const confirmed = await codeLayers();
        rec('only the native code field paints the candidate, cancel and commit restore syntax',
          preedit.native && !preedit.visible && preedit.value === 'zhong + 2' && preedit.syntax === '轻舟 + 2' &&
          cancelled.visible && cancelled.syntax === cancelled.value && confirmed.visible &&
          confirmed.syntax === confirmed.value && confirmed.value === '中 + 2',{preedit,cancelled,confirmed});
      }
      await undo();
      const back = await state();
      await compose('x');
      await compose('');
      await wait(30);
      await redo();
      const after = await state();
      await sendChars('续');
      const next = await state();
      rec(kind+' IME commits once, escape preserves redo and next input follows the confirmed character',
        written.raw === result && written.dirty && intact(back) && after.raw === result &&
        next.raw === result.replace('中','中续'), {written,back,after,next});
      if (!['code','source','p'].includes(kind)) continue;
      await start(raw,kind);
      await enable(true);
      await reverse(kind);
      await sendKey('Right');
      await sendChars('前');
      await reverse(kind);
      await compose('zhong');
      await wait(1410);
      const during = await backup();
      await compose('');
      await wait(1440);
      const afterCancel = await backup();
      const pending = await state();
      rec(kind+' recovery ignores the candidate and catches the last confirmed edit after cancel',
        (!during || during === pending.raw) && afterCancel === raw.replace('轻舟','轻舟前'),
        {during,afterCancel});
      await enable(recovery);
      await undo();
      const undone = await state();
      await redo();
      const redone = await state();
      rec(kind+' cancelling preedit preserves earlier uncommitted typing and its undo',
        pending.raw === raw.replace('轻舟','轻舟前') && pending.reverse && pending.selected === '轻舟' &&
        pending.dirty && undone.raw === raw && redone.raw === pending.raw,{pending,undone,redone});
    }

    const raw = cases.find(([key]) => key === 'code')[1]+tail;
    await start(raw,'code');
    await reverse('code');
    await compose('zhong');
    await debug.sendCommand('Input.insertText',{text:'中'});
    await call(() => {
      const lang=document.querySelector('.mf-lang-input');
      lang.focus();
      lang.setSelectionRange(0,2,'backward');
    });
    await sendChars('ts');
    const typed = await state();
    await undo();
    const previous = await state();
    await undo();
    const original = await state();
    await redo();
    await redo();
    const redone = await state();
    rec('language and code share one history and return to the right field',
      typed.raw === raw.replace('轻舟','中').replace('js','ts') && previous.raw === raw.replace('轻舟','中') &&
      previous.selected === 'js' && previous.reverse && original.raw === raw && original.selected === '轻舟' &&
      original.reverse && redone.raw === typed.raw && redone.field === 'mf-lang-input',
      {typed,previous,original,redone});
    await call(() => window.__app.editor.commit(false));
    await call(() => window.__app.undo());
    const committed = await state();
    await call(() => window.__app.undo());
    const undone = await state();
    await sendChars('另');
    const branch = await state();
    rec('committed code restores both reverse endpoints and allows a new branch',
      committed.raw === previous.raw && committed.selected === 'js' && committed.reverse &&
      undone.raw === raw && undone.selected === '轻舟' && undone.reverse &&
      branch.raw === raw.replace('轻舟','另') && !await run('window.__app.redo()'),
      {committed,undone,branch});
  } finally {
    disconnect();
    await enable(recovery);
    await call(() => window.__app.setMode('live'));
  }
};
