'use strict';
const fs = require('node:fs'), path = require('node:path');

module.exports = async function ({run,rec,sendKey,sendChars,dir}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const folder = fs.mkdtempSync(path.join(dir,'继续写 '));
  const key = k => sendKey(k,['control']);
  const read = () => call(() => {
    const a = __app, e = a.editor, target = document.activeElement;
    const pane = a.sourcePane?.active && a.sourcePane;
    const s = getSelection(), field = target.matches('textarea,.mf-lang-input');
    return {
      active:target.className, editing:e.editing, dirty:a.dirty, mode:a.mode,
      raw:a.readDraft(),
      selected:field ? target.value.slice(target.selectionStart,target.selectionEnd) : s.toString(),
      reversed:field ? target.selectionDirection === 'backward' : s.rangeCount > 0 &&
        !s.isCollapsed && s.getRangeAt(0).startContainer === s.focusNode && s.getRangeAt(0).startOffset === s.focusOffset,
      source:pane ? pane.cm.getCursor() : null, undo:a.doc.undoStack.length, redo:a.doc.redoStack.length
    };
  });
  async function start(name,text,reverse = false) {
    const file = path.join(folder,name+'.md');
    fs.writeFileSync(file,'\ufeff'+text);
    await call(async (file,name,reverse) => {
      const a = __app, e = a.editor;
      a.setMode('live');
      await a.openDoc(await PF.read(file));
      const idx = a.blocks.findIndex(b => MF.blockText(a.li,b).includes('轻舟'));
      a.virt.scrollToIndex(idx,'center');
      e.enter(idx);
      if (e.rich) {
        const w = document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
        while (w.nextNode()) {
          const n = w.currentNode, i = n.data.indexOf('轻舟');
          if (i < 0) continue;
          if (reverse) getSelection().setBaseAndExtent(n,i+2,n,i);
          else getSelection().collapse(n,i+1);
          return;
        }
        throw Error('No insertion point');
      }
      if (name === 'language') document.querySelector('.mf-lang-input').focus();
      const t = document.activeElement, i = t.value.indexOf('轻舟');
      if (reverse) t.setSelectionRange(i,i+2,'backward');
      else t.setSelectionRange(i+1,i+1);
    },file,name,reverse);
    return file;
  }
  const save = async () => {
    await key('S');
    await run('Promise.resolve(__app._savePromise).then(()=>true)');
  };
  const matches = (file,expected) => fs.readFileSync(file).equals(Buffer.from('\ufeff'+expected));
  const tail = '\r\n\r\n尾声。  \n\n[^岸]: 江南。\n';
  for (const [name,body] of [
    ['plain','江上轻舟。'], ['list','> - **轻舟**[^岸]。'], ['cell','| 船 | 岸 |\r\n| --- | --- |\r\n| 轻舟 | 南 |'],
    ['code','~~~js\r\n轻舟 + 1\r\n~~~'], ['language','~~~轻舟\r\nx\r\n~~~'],
    ['math','$$\r\n轻舟+x\r\n$$'], ['HTML','<div>轻舟</div>']
  ]) {
    const raw = body+tail, file = await start(name,raw);
    await sendChars('一');
    const first = raw.replace('轻舟','轻一舟'), next = raw.replace('轻舟','轻一中舟');
    await save();
    const saved = await read(), disk = matches(file,first);
    await sendChars('中');
    const typed = await read();
    await key('Z'); const undo = await read();
    await key('Y'); const redo = await read();
    await save();
    rec(name+' keeps the insertion point through Ctrl+S, 中, undo, redo and the next save',
      disk && !saved.dirty && saved.raw === first && saved.editing >= 0 &&
      typed.raw === next && typed.dirty && undo.raw === first && !undo.dirty &&
      redo.raw === next && matches(file,next),{saved,disk,typed,undo,redo});

    const clean = await start(name,raw,true);
    await save();
    const selected = await read();
    await sendChars('中');
    const replaced = await read();
    await key('Z');
    const restored = await read();
    rec(name+' keeps a clean reverse selection on save without creating history',
      matches(clean,raw) && !selected.undo && !selected.dirty && selected.selected === '轻舟' && selected.reversed &&
      replaced.raw === raw.replace('轻舟','中') && restored.raw === raw && restored.reversed && restored.selected === '轻舟',
      {selected,replaced,restored});
  }

  const raw = '![图片](./图.png)\r\n\r\n## 下篇\r\n\r\n江上轻舟。'+tail;
  const file = await start('source',raw);
  await sendKey('Enter');
  await sendChars('中');
  await save();
  const original = raw.replace('轻舟','轻\r\n\r\n中舟');
  const before = await read();
  await key('/');
  const source = await read();
  await sendChars('游');
  const plus = await read();
  await key('Z');await key('/');
  const live = await read();
  await sendChars('游');
  const again = await read();
  const next = original.replace('中舟','中游舟');
  rec('save then switch modes writes at the split, away from the preceding image',
    matches(file,original) && !before.dirty && source.source?.ch === 1 && source.raw === original &&
    plus.raw === next && live.raw === original && !live.dirty && again.raw === next,{before,source,plus,live,again});

  for (const prefix of ['> ','> > ']) {
    const text = prefix+'前文\r\n'+prefix.trim()+'\r\n'+prefix+'轻舟\r\n'+prefix.trim()+'\r\n'+prefix+'后文'+tail;
    const path = await start('quote-'+prefix.length,text,true);
    await sendKey('Backspace');
    await save();
    const empty = await read();
    await sendChars('中');
    const resumed = await read();
    rec('clearing a quote paragraph keeps its own line after save at depth '+prefix.length/2,
      matches(path,text.replace('轻舟','')) && empty.editing === 0 &&
      resumed.raw === text.replace('轻舟','中'),{empty,resumed});
  }

  const text = '轻舟过江。'+tail;
  const pending = await start('delayed',text);
  await sendChars('甲');
  await call(() => {
    const save = PF.save;
    PF.save = (...args) => new Promise(resolve => {
      PF.save = save;
      window.continueSave = () => resolve(save(...args));
    });
    window.firstWrite = __app.save();
  });
  await sendChars('乙');
  await call(() => { window.continueSave();return window.firstWrite; });
  const later = await read();
  const oldDisk = matches(pending,text.replace('轻舟','轻甲舟'));
  await sendChars('中');
  await save();
  rec('the disk receipt for an earlier draft leaves later typing and its dirty flag alone',
    oldDisk && later.dirty && later.raw === text.replace('轻舟','轻甲乙舟') &&
    matches(pending,text.replace('轻舟','轻甲乙中舟')),{oldDisk,later});

  // Do not deliver the success receipt to the renderer until after a real
  // edit or undo. In the meantime the disk already contains snapshot A.
  const holdReceipt = operation => call(async operation=>{
    const actual=PF[operation];
    let ready;
    const sent=new Promise(resolve=>{ready=resolve;});
    PF[operation]=async(...args)=>{
      PF[operation]=actual;
      const result=await actual(...args);
      return new Promise(resolve=>{
        window.deliverReceipt=()=>resolve(result);
        ready();
      });
    };
    window.writingA=__app[operation]();
    try { await Promise.race([sent,writingA.then(()=>{throw Error('save was not sent');})]); }
    finally { PF[operation]=actual; }
  },operation);

  // The disk already contains A, but the renderer has not received its
  // receipt. Undo now returns to the *previous* saved revision B.
  for(const [name,B,queue] of [['正文',text,false],['围栏','~~~js\r\n轻舟\r\n~~~'+tail,true],['源码',text,true]]) {
    const target=await start('撤销待确认'+name,B);
    if(name==='源码') await key('/');
    const A=B.replace('轻舟','轻春舟');
    await sendChars('春');
    await holdReceipt('save');
    await key('Z');
    const reverted=await read(), diskA=matches(target,A);
    const guarded=await call(async queue=>{
      const a=__app,dialog=a.showDialog,revisions=[a.doc.revision,a._savedRevision];
      const prompts=[];
      let enter=false;
      a.showDialog=async o=>{prompts.push(o.title);return 'cancel';};
      try {
        const close=await a.confirmWindowClose();
        const change=await a.replaceDocument(()=>{enter=true;return true;});
        const next=queue && a.save();
        deliverReceipt();
        const accepted=await writingA, saved=queue && await next;
        return {revisions,close,change,enter,prompts,accepted,saved};
      } finally {
        a.showDialog=dialog;
        deliverReceipt();
        delete window.deliverReceipt;
        delete window.writingA;
      }
    },queue);
    const result=await read(), disk=matches(target,queue?B:A);
    rec('undo while a verified save awaits its receipt protects '+name,
      diskA&&reverted.raw===B&&reverted.dirty&&guarded.revisions[0]===guarded.revisions[1]&&
      guarded.close==='cancel'&&!guarded.change&&!guarded.enter&&guarded.prompts.length===2&&guarded.accepted&&
      guarded.saved===queue&&disk&&result.dirty===!queue&&result.raw===B,
      {diskA,reverted,guarded,result,disk});
    if(!queue)await call(()=>__app.save());
  }

  // Hold a real, already-verified Save As receipt across another edit.
  // No synthetic document mutations: type in the same focused control.
  const {dialog} = require('electron'), picker = dialog.showSaveDialog;
  try {
    for (const [name,body] of [
      ['正文','轻舟靠岸。'], ['表格','| 岸 | 船 |\r\n|---|---|\r\n| 北 | 轻舟 |'],
      ['围栏','~~~js\r\n轻舟\r\n~~~'],['公式','$$\r\n轻舟+x\r\n$$'],['源码','轻舟靠岸。']
    ]) {
      const raw=body+tail, from=await start('暂缓'+name,raw), to=path.join(folder,name+'副本.md');
      dialog.showSaveDialog=async()=>({filePath:to,canceled:false});
      if(name==='源码') await key('/');
      await sendChars('春');
      const A=raw.replace('轻舟','轻春舟'), B=raw.replace('轻舟','轻春中舟');
      await holdReceipt('saveAs');
      await sendChars('中');
      const ok=await call(async()=>{deliverReceipt();return writingA;});
      const second=await read(), verified=matches(to,A);
      const pathAfter=await call(()=>__app.filePath);
      await sendChars('文');
      const continued=await read();
      await key('Z');
      const restored=await read();
      await save();
      const done=await read();
      rec(name+' keeps B when A is acknowledged, then handles 文, undo and the next save',
        ok&&verified&&second.dirty&&second.raw===B&&pathAfter===to&&continued.raw===B.replace('中舟','中文舟')&&
        restored.raw===B&&done.raw===B&&!done.dirty&&matches(to,B)&&matches(from,raw),
        {ok,verified,second,continued,restored,done});
    }
    const automatic=await start('静默写入',text);
    await sendChars('春');
    await call(()=>{
      const save=PF.save;
      PF.save=(...args)=>{
        PF.save=save;
        return new Promise(resolve=>{window.finishSilent=()=>resolve(save(...args));});
      };
      window.silentSave=__app.save({silent:true});
    });
    await sendChars('中');
    await call(()=>{finishSilent();return silentSave;});
    await sendChars('文');
    await key('Z');
    const silent=await read(), A=text.replace('轻舟','轻春舟');
    rec('a silent receipt does not break an uninterrupted word into two undo steps',
      silent.raw===A && matches(automatic,A) && !silent.dirty,silent);

    const to=path.join(folder,'另存后','图片刷新.md');
    fs.mkdirSync(path.dirname(to));
    dialog.showSaveDialog=async()=>({filePath:to,canceled:false});
    const refresh=await call(async()=>{
      const urls=MF.inline.refreshUrls, a=__app;
      let faults=0;
      MF.inline.refreshUrls=()=>{faults++;throw Error('injected image refresh failure')};
      try {
        const ok=await a.saveAs();
        return {faults,ok,path:a.filePath,dirty:a.dirty,version:!!a.fileVersion,warning:a.dom.toast.textContent};
      } finally {MF.inline.refreshUrls=urls;}
    });
    await sendChars('江');
    await save();
    rec('an image refresh observer cannot revoke the disk receipt, title or next write',
      refresh.ok&&refresh.faults===1&&refresh.version&&!refresh.dirty&&refresh.path===to&&
      refresh.warning.includes('图片')&&matches(automatic,A)&&matches(to,A.replace('春','春江')),refresh);
  } finally {dialog.showSaveDialog=picker;}

  for (const action of ['cancel','error','export','toolbar']) {
    const output = await start(action,text);
    await sendChars('江');
    const ok = await call(async action => {
      const a = __app, {save,saveAs} = PF;
      try {
        if (action === 'cancel') {
          PF.saveAs = async () => null;
          return !await a.saveAs();
        }
        if (action === 'error') {
          PF.save = async () => ({error:'test'});
          return !await a.save();
        }
        if (action === 'export') return a.buildExportHtml().includes('轻江舟');
        a.dom.btnSource.focus();
        return await a.save() && document.activeElement === a.dom.btnSource;
      } finally { Object.assign(PF,{save,saveAs}); }
    },action);
    if (action === 'toolbar') {
      rec('saving from a focused toolbar leaves keyboard focus there',ok,await read());
      continue;
    }
    const state = await read();
    await sendChars('中');
    const continued = await read();
    rec(action+' keeps the draft and next character even without a successful write',
      ok && matches(output,text) && state.dirty && continued.raw === text.replace('轻舟','轻江中舟'),{state,continued});
  }
};
