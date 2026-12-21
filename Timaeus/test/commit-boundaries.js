'use strict';
const fs = require('node:fs');
const path = require('node:path');

// The model is authoritative after its receipt. Failing an observer must
// never leave a stale source view or a second copy of the original draft.
module.exports = async function ({run,rec,sendKey,sendChars,dir}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const work = fs.mkdtempSync(path.join(dir,'落笔位置 '));
  const raw = '甲乙丙丁\r\n\r\n尾声。\n', typed = raw.replace('乙丙','中');
  const split = raw.replace('甲乙丙丁','甲\r\n\r\n丁');
  async function select(name,reverse = true) {
    const file = path.join(work,name+'.md');
    fs.writeFileSync(file,raw);
    await call(async (file,reverse) => {
      const a = window.__app;
      a.setMode('live');
      await a.openDoc(await PF.read(file));
      a.dom.toast.textContent = '';
      a.editor.enter(0);
      const n = a.editor.activeView().querySelector('p').firstChild;
      getSelection().setBaseAndExtent(n,reverse ? 3 : 1,n,1);
    },file,reverse);
    return file;
  }
  const fail = (...faults) => call(faults => {
    const a = window.__app;
    window.observedFaults = [];
    for (const [obj,key] of faults) {
      const target = {model:a.doc,app:a,view:a.virt,editor:a.editor,source:a.sourcePane}[obj];
      const original = target[key];
      target[key] = function () {
        target[key] = original;
        window.observedFaults.push(key);
        throw Error('Injected '+key);
      };
    }
  },faults);
  const read = () => call(() => {
    const a = window.__app, cm = a.sourcePane?.active && a.sourcePane.cm, sel = getSelection();
    return {
      model:a.doc.serialize(),mode:a.mode,dirty:a.dirty,undo:a.doc.undoStack.length,redo:a.doc.redoStack.length,
      shown:cm ? cm.getValue() : a.editor.activeView()?.innerText, message:a.dom.toast.textContent,
      selected:cm ? cm.getSelection() : sel.toString(),
      from:cm ? cm.getCursor('anchor').ch : sel.anchorOffset, to:cm ? cm.getCursor('head').ch : sel.focusOffset,
      faults:window.observedFaults
    };
  });
  async function typeAndSave(file,expected) {
    await sendChars('中');
    const outcome = await call(async () => {
      const a = window.__app, ok = await a.save();
      return {ok,dirty:a.dirty,raw:a.doc.serialize(),redo:a.doc.canRedo()};
    });
    return outcome.ok && !outcome.dirty && !outcome.redo && outcome.raw === expected &&
      fs.readFileSync(file,'utf8') === expected;
  }

  for (const [name,mode,faults] of [
    ['live-rebuild','live',[['view','replaceRange']]],
    ['live-position','live',[['editor','restoreStructuralCaret']]],
    ['source-hidden','source',[['view','replaceRange']]],
    ['source-reload','source',[['source','refresh']]],
    ['source-return','source',[['source','refresh'],['source','load']]]
  ]) {
    const file = await select(name);
    await sendKey('Enter');
    const start = await read();
    await call(mode => window.__app.setMode(mode),mode);
    await fail(...faults);
    const moved = await call(() => window.__app.undo());
    const edit = await read();
    const live = mode === 'live' || name === 'source-return';
    const saved = await typeAndSave(file,typed);
    rec(name+' undo recovers the reverse range and the next 中 on disk',
      start.model === split && start.undo === 1 && moved && edit.model === raw && !edit.dirty &&
      edit.faults.length === faults.length && edit.undo === 0 && edit.redo === 1 &&
      edit.mode === (live ? 'live':'source') && edit.selected === '乙丙' && edit.from === 3 && edit.to === 1 &&
      (live ? edit.shown.includes('甲乙丙丁') : edit.shown === raw.replaceAll('\r\n','\n')) &&
      (name !== 'source-return' || edit.message.includes('已返回正文')) && saved,{start,edit,saved});
  }

  const file = await select('before-commit');
  await fail(['model','splitBlockIntoTwo']);
  await sendKey('Enter');
  const rejected = await read();
  const saved = await typeAndSave(file,typed);
  rec('a rejected write retains both ends and direction without adding history',
    rejected.faults.length === 1 && !rejected.dirty && rejected.model === raw && !rejected.undo &&
    rejected.selected === '乙丙' && rejected.from === 3 && rejected.to === 1 &&
    rejected.message.includes('保留原文') && saved,{rejected,saved});

  for (const key of ['scheduleRecovery','updateTitle']) {
    const file = await select('after-'+key,false);
    await fail(['app',key]);
    await sendKey('Enter');
    const accepted = await read();
    const saved = await typeAndSave(file,raw.replace('甲','甲\r\n\r\n中'));
    rec('committed Enter survives a failing '+key+' observer exactly once',
      accepted.faults.length === 1 && accepted.dirty && accepted.undo === 1 &&
      accepted.model === raw.replace('甲','甲\r\n\r\n') && !accepted.message.includes('保留原文') && saved,
      {accepted,saved});
  }

  const output = await select('saved-once');
  await sendChars('中');
  const receipt = await call(async () => {
    const a = window.__app, save = PF.save, title = a.updateTitle;
    let writes = 0, shown = 0;
    PF.save = async (...args) => {
      writes++;
      const result = await save(...args);
      if (writes === 1) a.updateTitle = function () {
        a.updateTitle = title;
        shown++;
        throw Error('Injected title failure after disk write');
      };
      return result;
    };
    try {
      const first = await a.save();
      const accepted = first && !a.dirty && !a._savePromise && a._savedRevision === a.doc.revision;
      const message = a.dom.toast.textContent;
      const version = a.fileVersion;
      const changed = a.applyEdit(0,'甲中丁。\r\n');
      const next = await a.save();
      return {writes,shown,accepted,changed,next,message,clean:!a.dirty && a.fileVersion.digest !== version.digest};
    } finally { PF.save = save; a.updateTitle = title; }
  });
  rec('a failed title update cannot reject a completed write or break the next save',
    receipt.writes === 2 && receipt.shown === 1 && receipt.accepted && receipt.message.includes('已保存') &&
    receipt.changed && receipt.next && receipt.clean && fs.readFileSync(output,'utf8') === typed.replace('丁','丁。'),receipt);
};
