'use strict';

// Real key events across idle, save, navigation and history boundaries.
module.exports = async function ({run,rec,sendKey,sendChars,win,wait}) {
  const fs = require('node:fs'), path = require('node:path');
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Z',['control','shift']);
  const state = () => call(() => {
    const a = window.__app, s = a.sourcePane, cm = s.cm;
    const pos = end => [cm.getCursor(end).line,cm.getCursor(end).ch];
    const cursor = cm.cursorCoords(null,'local'), view = cm.getScrollInfo();
    return {anchor:pos('anchor'),head:pos('head'),selected:cm.getSelection(),y:cursor.top-view.top,
      visible:cursor.top >= view.top-1 && cursor.bottom <= view.top + view.clientHeight+1,
      focused:cm.hasFocus(),pending:s.pending,dirty:a.dirty};
  });
  const open = text => call(async text => {
    const a = window.__app;
    await a.openText(text,'history.md',null);
    a.setMode('source');
    a.sourcePane.cm.focus();
  },text);

  // Optional UTF-8 reading sample. Write only into a fresh test directory.
  const profile = require('electron').app.getPath('userData');
  const file = path.join(fs.mkdtempSync(path.join(profile,'history-')),'source.md');
  const book = process.env.TIMAEUS_SMOKE_BOOK;
  const sample = book ? fs.readFileSync(book,'utf8').replace(/^\uFEFF/,'') : '书中一段。  \n\n'.repeat(1200);
  const mid = sample.indexOf('\n',Math.floor(sample.length/2));
  const prefix = '# 序\r\n\r\n' + sample.slice(0,mid+1) + '\n';
  const tail = '\n\n[^注]: __原样__\r\n\r\n' + sample.slice(mid+1);
  const raw = prefix + '> 甲乙\r\n> 丙丁' + tail;
  const saved = prefix + '> 甲中丁' + tail;
  const line = prefix.split(/\r\n?|\n/).length-1;
  fs.writeFileSync(file,'\uFEFF' + raw);
  await call(async (file,line) => {
    const a = window.__app;
    a.setMode('live');
    await a.openDoc(await PF.read(file));
    a.setMode('source');
    const cm = a.sourcePane.cm;
    a.sourcePane.goto(line);
    cm.setSelection({line:line+1,ch:3},{line,ch:3});
  },file,line);
  await sendKey('Backspace');
  const debug = win.webContents.debugger;
  const disconnect = require('./debug-session')(debug);
  try {
    for (const text of ['zh','zhong']) {
      await debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    }
    rec('source composition blocks commit and undo',await call(() => {
      const a = window.__app;
      return a.sourcePane.composing && !a.commitActiveEdit() && !a.undo() && !a.doc.canUndo();
    }));
    await debug.sendCommand('Input.insertText',{text:'中'});
  } finally { disconnect(); }
  await wait(1050);
  const idle = await state();
  const ok = await run('window.__app.save()');
  rec('idle source checkpoint saves exactly the requested bytes with BOM and mixed endings',
    ok && !idle.pending && fs.readFileSync(file).equals(Buffer.from('\uFEFF'+saved)),
    {idle,characters:raw.length,bytes:Buffer.byteLength(saved)+3});

  await call(() => window.__app.sourcePane.goto(0));
  await undo();
  const deleted = await state();
  await undo();
  const back = await state();
  rec('source undo restores reverse selection after navigation, deletion and IME',
    deleted.head.join() === [line,3].join() && !deleted.selected && deleted.dirty &&
    back.anchor.join() === [line+1,3].join() && back.head.join() === [line,3].join() &&
    back.selected === '乙\n> 丙' && back.focused && back.visible &&
    await call(raw => window.__app.readDraft() === raw,raw),{deleted,back});
  await redo();
  await redo();
  const again = await state();
  await sendChars('文');
  rec('source redo returns to the saved revision and accepts immediate input',
    !again.dirty && again.focused && again.visible && again.head.join() === [line,4].join() &&
    await call(text => window.__app.sourcePane.snapshot() === text,saved.replace('甲中丁','甲中文丁')),again);
  const atSwitch = await state();
  await sendKey('/',['control']);
  await wait(100);
  const returned = await call(() => {
    const a = window.__app;
    const {first,last} = a.virt.visibleRange();
    const s = getSelection(), box = a.dom.scroller.getBoundingClientRect();
    const y = s.rangeCount && s.getRangeAt(0).getBoundingClientRect().top - box.top;
    return {active:a.mode === 'live' && a.editor.activeView() === document.activeElement,
      text:s.focusNode?.textContent?.slice(0,12),offset:s.focusOffset,y,
      visible:a.doc.serialize(first,last-first+1).includes('甲中文丁')};
  });
  rec('returning from source focuses the edited sentence at the same height and saved text reopens intact',
    returned.active && returned.visible && returned.text === '甲中文丁' && returned.offset === 3 &&
    Math.abs(atSwitch.y-returned.y)<8 && await call(async (file,saved) => {
      const a = window.__app;
      return await a.openDoc(await PF.read(file)) && a.doc.serialize() === saved;
    },file,saved),{sourceY:atSwitch.y,returned});

  const reader = await call(async line => {
    const a = window.__app, v = a.virt, scroller = a.dom.scroller;
    v.scrollToIndex(a.doc.sourceLines.indexAt(line),'center');
    v.scrollBy(35);
    v.render(true);
    const first = v.visibleRange().first;
    const el = v.getMountedElement(first), y = el.getBoundingClientRect().top;
    a.setMode('source');
    const cm = a.sourcePane.cm, where = cm.getCursor();
    a.setMode('live');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const trial = window.pageDownTrial = {before:scroller.scrollTop,height:scroller.clientHeight};
    trial.observe = ev => {
      if (ev.key!=='PageDown') return;
      trial.key = {target:ev.target.id,focused:document.hasFocus(),time:ev.timeStamp};
      queueMicrotask(()=>{trial.key.prevented=ev.defaultPrevented;});
    };
    window.addEventListener('keydown',trial.observe,true);
    return {reading:document.activeElement === scroller && !a.editor.isEditing(),
      same:el === v.getMountedElement(first),delta:el.getBoundingClientRect().top-y,
      line:where.line,firstLine:a.doc.sourceLineOf(first)-1,dirty:a.dirty};
  },line);
  rec('round trip as a reader keeps the visible lines, mounted page and keyboard focus',
    reader.reading && reader.same && !reader.dirty && Math.abs(reader.delta)<3 &&
    reader.line >= reader.firstLine && reader.line < reader.firstLine+10,reader);
  await sendKey('PageDown');
  await wait(350);
  const advance = await call(() => {
    const a=window.__app, trial=window.pageDownTrial;
    window.removeEventListener('keydown',trial.observe,true);
    delete window.pageDownTrial;
    return {before:trial.before,height:trial.height,key:trial.key,after:a.dom.scroller.scrollTop,
      focused:document.hasFocus(),active:document.activeElement.id,line:a.doc.sourceLineOf(a.virt.visibleRange().first)};
  });
  rec('PageDown continues reading after a source round trip',advance.line>reader.firstLine+1,{reader,advance});

  for (const failure of ['reject','rollback','notification']) {
    await open('岸');
    const result = await call(failure => {
      const a = window.__app, s = a.sourcePane, cm = s.cm, d = a.doc;
      for (const [i,c] of [...'甲乙丙丁'].entries()) {
        cm.replaceRange(c,{line:0,ch:i},undefined,'step'+i);
        s.endTypingGroup();
      }
      const model=d.mergeBlocks, record=d._record, notify=a.reportDraft, attempts=[], accepted=[];
      const capture=() => ({model:d.serialize(),draft:a.readDraft(),pending:s.steps.length,undo:d.undoStack.length});
      d.mergeBlocks=function(...args) {
        attempts.push(args[2]);
        if (attempts.length===3 && failure==='reject') return null;
        const result=model.apply(this,args);
        if (result?.changed) accepted.push(result.revision);
        return result;
      };
      d._record=function(...args) {
        record.apply(this,args);
        if (attempts.length===3 && failure==='rollback') throw Error('Injected after third history entry');
      };
      a.reportDraft=function() {
        if (failure==='notification') throw Error('Injected after accepting source');
        return notify.apply(this,arguments);
      };
      const before=capture();
      let first,partial,second,done;
      try {
        first=s.commit(); partial=capture();
        second=s.commit(); done=capture();
      } finally {d.mergeBlocks=model; d._record=record; a.reportDraft=notify;}
      const undone=[],redone=[];
      for(let i=0;i<4;i++){a.undo();undone.push(a.readDraft());}
      for(let i=0;i<4;i++){a.redo();redone.push(a.readDraft());}
      return {before,first,partial,second,done,attempts,accepted,undone,redone};
    },failure);
    const {before,first,partial,second,done,attempts,accepted,undone,redone}=result;
    const all='甲乙丙丁岸', early=failure!=='notification';
    rec('source step 3 '+failure+' preserves accepted steps and retries only the remainder',
      before.pending===4 && before.model==='岸' && before.draft===all && first===!early &&
      partial.model===(early?'甲乙岸':all) && partial.draft===all && partial.pending===(early?2:0) &&
      partial.undo===(early?2:4) && second && done.model===all && done.pending===0 && done.undo===4 &&
      accepted.join()==='1,2,3,4' && attempts.join()===(early?'甲岸,甲乙岸,甲乙丙岸,甲乙丙岸,甲乙丙丁岸':'甲岸,甲乙岸,甲乙丙岸,甲乙丙丁岸') &&
      undone.join()==='甲乙丙岸,甲乙岸,甲岸,岸' && redone.join()==='甲岸,甲乙岸,甲乙丙岸,甲乙丙丁岸',result);
  }

  await open('甲');
  await run('window.__app.sourcePane.cm.setCursor(0,1)');
  await sendChars('乙');
  if (!await run('window.__app.sourcePane.commit()')) throw Error('Source checkpoint rejected');
  await sendChars('丙');
  const sequence = [];
  for (const act of [undo,undo,redo,redo,undo]) {
    await act();
    sequence.push(await run('window.__app.sourcePane.cm.getValue()'));
  }
  await sendChars('新');
  await redo();
  rec('source redo crosses the checkpoint and new typing closes the old branch',
    sequence.join('|') === '甲乙|甲|甲乙|甲乙丙|甲乙' && await call(() => {
      const a = window.__app;
      // The model may still hold its old redo while the pane owns the new step.
      return a.dom.btnRedo.disabled && a.readDraft() === '甲乙新' &&
        a.commitActiveEdit() && a.doc.serialize() === '甲乙新' && !a.doc.canRedo();
    }),sequence);

  await open('> 甲乙\r\n\r\n- [x] **丙丁**');
  await run('window.__app.sourcePane.cm.setCursor(0,3)');
  await sendKey('Enter');
  await sendChars('中');
  await undo();
  const split = await run('window.__app.readDraft()');
  await undo();
  const joined = await run('window.__app.readDraft()');
  rec('Enter and immediate typing undo independently in source',
    split === '> 甲\r\n乙\r\n\r\n- [x] **丙丁**' && joined === '> 甲乙\r\n\r\n- [x] **丙丁**',{split,joined});

  const checks = await call(async () => {
    const a = window.__app, s = a.sourcePane, cm = s.cm;
    const original = '甲\r\n同\n同\r\n尾';
    await a.openText(original,'mixed.md',null);
    const doc = cm.getDoc();
    cm.replaceRange('',{line:1,ch:0},{line:2,ch:0});
    const draft = s.snapshot();
    const exact = draft === '甲\r\n同\r\n尾' && a.commitActiveEdit() && a.doc.serialize() === draft;
    a.undo();
    const restored = a.doc.serialize() === original;
    a.redo();
    const local = doc === cm.getDoc() && a.doc.serialize() === draft && cm.getValue() === '甲\n同\n尾';
    cm.setSelection({line:1,ch:1},{line:1,ch:0});
    a.fmt('bold');
    if (!a.commitActiveEdit()) throw Error('Source format rejected');
    const formatted = a.doc.serialize();
    a.undo();
    const anchor = () => cm.getCursor('anchor').ch;
    const reversed = anchor() === 1 && cm.getCursor().ch === 0;
    a.redo();
    return {exact,restored,local,reversed,format:formatted === '甲\r\n**同**\r\n尾' &&
      a.doc.serialize() === formatted && doc === cm.getDoc() &&
      cm.getSelection() === '同' && anchor() === 3 && cm.getCursor().ch === 2};
  });
  rec('identical lines keep their own endings and reverse formatting keeps direction without swapping the source document',
    Object.values(checks).every(Boolean),checks);
  const multi = await call(async () => {
    const a = window.__app, s = a.sourcePane, cm = s.cm;
    const original = '> - 甲乙\r\n\r\n[^n]: 丙丁\n';
    await a.openText(original,'two-ranges.md',null);
    const selection = () => cm.listSelections().map(r => [r.anchor.line,r.anchor.ch,r.head.line,r.head.ch]);
    cm.setSelections([
      {anchor:{line:0,ch:6},head:{line:0,ch:5}},
      {anchor:{line:2,ch:6},head:{line:2,ch:7}}
    ],0);
    cm.replaceSelections(['中','文'],'end','paste');
    const expected = '> - 甲中\r\n\r\n[^n]: 文丁\n';
    const edited = s.snapshot() === expected && a.commitActiveEdit() && a.doc.serialize() === expected;
    cm.setCursor(1,0);
    a.undo();
    const ranges = selection(), primary = cm.getCursor().line;
    const restored = a.doc.serialize() === original;
    a.redo();
    return {edited,ranges,primary,restored,redone:a.doc.serialize() === expected && cm.listSelections().length === 2};
  });
  rec('a single source operation restores both selections and their primary cursor in a quote and footnote',
    multi.edited && multi.restored && multi.redone && multi.primary === 0 &&
    JSON.stringify(multi.ranges) === '[[0,6,0,5],[2,6,2,7]]',multi);
  const wrapping = await call(async () => {
    const a = window.__app, cm = a.sourcePane.cm;
    const results = [];
    for (const raw of ['甲\r\n'+'x'.repeat(16001)+'\n','乙'.repeat(8100)+'\r'+'丙'.repeat(8100)+'\r\n\n']) {
      await a.openText(raw,'mixed.md',null);
      results.push({wrap:cm.getOption('lineWrapping'),lines:cm.lineCount(),
        same:cm.getValue() === raw.replace(/\r\n?/g,'\n') && a.readDraft() === raw});
    }
    return results;
  });
  rec('source wrapping follows the displayed lines and retains mixed endings and trailing empty lines',
    wrapping.every(r => r.same) && !wrapping[0].wrap && wrapping[1].wrap &&
    wrapping[0].lines === 3 && wrapping[1].lines === 4,wrapping);

  // A one-line placeholder alone does not prove that the previous line tree
  // has gone. Exercise visible, offscreen and extra-long lines without
  // relying on CodeMirror's private cache names or a heap-size threshold.
  for (const action of ['live','shorter','wrap']) {
    const raw = '江岸。\n\n'.repeat(4) + '小舟。\n\n' + '湖面。\n\n'.repeat(195) +
      (action === 'wrap' ? 'x'.repeat(16001) : '尾声。');
    await open(raw);
    await call(() => {
      const cm = window.__app.sourcePane.cm;
      cm.setCursor(8,1);
      cm.cursorCoords({line:350,ch:1},'local');
      window.previousSource = new WeakRef(cm.getDoc());
    });
    const live = action === 'live';
    if (live) await sendKey('/',['control']);
    else await open('甲乙');
    await wait(250);
    const stopSession = require('./debug-session')(debug);
    try {
      await debug.sendCommand('HeapProfiler.collectGarbage');
    } finally { stopSession(); }
    const release = await call(() => {
      const a = window.__app;
      const retained = window.previousSource.deref()?.lineCount() || 0;
      delete window.previousSource;
      return {retained,mode:a.mode,dirty:a.dirty,history:a.doc.undoStack.length};
    });
    await sendChars('中');
    const expected = live ? raw.replace('小舟','小中舟') : '中甲乙';
    const typed = await run('window.__app.readDraft()') === expected;
    await undo();
    const restored = await run('window.__app.readDraft()') === (live ? raw : '甲乙');
    rec('source '+action+' releases the previous document, then types and undoes at the new cursor',
      !release.retained && !release.dirty && !release.history && release.mode === (live?'live':'source') &&
      typed && restored,{release,typed,restored});
  }
  await run('window.__app.setMode("live")');
};
