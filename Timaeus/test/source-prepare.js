'use strict';
module.exports = async function ({run,rec,sendKey,sendChars,win,wait,dir}) {
  const fs=require('node:fs'),path=require('node:path');
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const toggle=()=>sendKey('/',['control']);
  const undo=()=>sendKey('Z',['control']);
  const loaded=async()=>{
    for(let i=0;i<500;i++){
      if(await call(()=>__app.dom.loading.classList.contains('hidden')))return true;
      await wait(15);
    }
  };
  const pick=()=>call(async()=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    const selected='甲**轻舟**和脚注[^注]乙';
    const raw='> - 引子'+selected+'尾\r\n> - 第二项\r\n\r\n[^注]: 旧校记。  \r\n\r\n' +
      '江南渡口 🛶\r\n\r\n两岸青山。\n\n'.repeat(30000)+'末页';
    await a.openText(raw,'长篇.md');
    e.enter(0,{placeCaret(view){
      const walk=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
      let l,r,n;
      while(n=walk.nextNode()){
        if(n.data.includes('引子甲'))l=n;
        if(n.data.includes('乙尾'))r=n;
      }
      getSelection().setBaseAndExtent(r,1,l,2);
    }});
    const range=getSelection().getRangeAt(0);
    window.longSource={raw,selected,visible:getSelection().toString(),y:range.getBoundingClientRect().top};
  });
  const live=()=>call(()=>{
    const a=__app,s=getSelection(),r=s.rangeCount&&s.getRangeAt(0);
    return {mode:a.mode,clean:!a.dirty,same:a.doc.serialize()===longSource.raw,
      reverse:!!r&&!s.isCollapsed&&s.focusNode===r.startContainer&&s.toString()===longSource.visible,
      first:a.editor.editing===0,focus:a.editor.activeView()===document.activeElement,
      y:r&&Math.abs(r.getBoundingClientRect().top-longSource.y),idle:!a.sourcePane?.active};
  });
  await pick();
  for(const [keyCode,modifiers] of [['/',['control']],['Escape',[]]]) {
    for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers});
  }
  await wait(120);
  await loaded();
  const cancelled=await live();
  rec('Escape while entering a long source view preserves the visible reverse range and typing focus',
    cancelled.mode==='live'&&cancelled.clean&&cancelled.same&&cancelled.first&&cancelled.focus&&cancelled.reverse&&
    cancelled.y<2&&cancelled.idle,cancelled);
  if(cancelled.first&&cancelled.reverse) {
    await sendChars('中');
    const exact=await call(()=>__app.readDraft()===longSource.raw.replace(longSource.selected,'中'));
    await undo();
    const after=await live();
    rec('typing 中 immediately after cancellation and undo restore the first item and the remaining book',
      exact&&after.reverse&&after.same&&after.clean,{exact,after});
  }

  // Hold the last yield until mouseDown, independent of indexing speed.
  await pick();
  const button=await call(()=>{
    const a=__app,pane=a.sourcePane,prepare=pane.prepare;
    pane.prepare=function* (...args) {
      const data=yield* prepare.apply(this,args);
      const until=performance.now()+3000;
      while(!a.dom.loadCancel.matches(':active')&&performance.now()<until)yield 1;
      longSource.ready=true;
      return data;
    };
    longSource.task=a.setMode('source').finally(()=>{pane.prepare=prepare});
    const r=a.dom.loadCancel.getBoundingClientRect();
    return {x:Math.floor(r.left+r.width/2),y:Math.floor(r.top+r.height/2)};
  });
  const mouse=type=>win.webContents.sendInputEvent({type,...button,button:'left',clickCount:1});
  let held;
  mouse('mouseDown');
  try {
    for(let i=0;i<180&&!await call(()=>longSource.ready);i++)await wait(20);
    await wait(60);
    held=await call(()=>longSource.ready&&!__app.dom.loading.classList.contains('hidden'));
  } finally { mouse('mouseUp'); }
  await call(()=>longSource.task);
  const released=await live();
  rec('finishing the last source slice while pressing Cancel keeps the original reverse range on release',
    held&&released.clean&&released.same&&released.reverse&&released.focus&&released.idle&&released.y<2,{held,released});

  await pick();
  for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'/',modifiers:['control']});
  await sendChars('中');
  await loaded();
  const during=await call(()=>{
    const a=__app;
    const raw=a.readDraft();
    return {exact:raw===longSource.raw.replace(longSource.selected,'中'),mode:a.mode};
  });
  await undo();
  await call(()=>__app.setMode('live'));
  const resumed=await live();
  rec('a keystroke racing preparation wins and undo leaves no stale source over the edited book',
    during.exact&&resumed.same&&resumed.clean&&resumed.reverse,{during,resumed});

  await pick();
  await toggle();
  const done=await loaded();
  const fromSource=await call(()=>{
    const a=__app,cm=a.sourcePane.cm;
    return {active:a.mode==='source',focus:cm.hasFocus(),text:cm.getSelection(),head:cm.getCursor('head'),anchor:cm.getCursor('anchor'),
      same:cm.getValue('\n')===longSource.raw.replace(/\r\n/g,'\n'),empty:!cm.historySize().undo&&!a.doc.undoStack.length};
  });
  rec('prepared CodeMirror contains every line, no preparation undo and the original reverse selection',
    done&&fromSource.active&&fromSource.focus&&fromSource.same&&fromSource.empty&&fromSource.text==='甲**轻舟**和脚注[^注]乙'&&
      fromSource.head.line===0&&fromSource.head.ch===6&&fromSource.anchor.ch===6+fromSource.text.length,fromSource);
  await sendChars('中');
  const insert=await call(()=>__app.sourcePane.snapshot()===longSource.raw.replace(longSource.selected,'中'));
  await undo();
  await toggle();
  const restored=await live();
  rec('immediate source input replaces only the intended interval and undo returns to that live range',
    insert&&restored.reverse&&restored.same&&restored.clean&&restored.first&&restored.y<2,{insert,restored});

  await pick();
  const delayed=await call(async()=>{
    const a=__app,opening=a.setMode('source');
    const rect=a.dom.loadCancel.getBoundingClientRect();
    const point={x:rect.left+rect.width/2,y:rect.top+rect.height/2,timestamp:(performance.timeOrigin+performance.now())/1000};
    await opening;
    return point;
  });
  await require('./queued-click')(win,delayed);
  const kept=await call(()=>{
    const cm=__app.sourcePane.cm;
    return cm.hasFocus()&&cm.getSelection()===longSource.selected&&cm.getCursor('head').ch===6;
  });
  await sendChars('中');
  const exact=await call(()=>__app.sourcePane.snapshot()===longSource.raw.replace(longSource.selected,'中'));
  await undo();
  await toggle();
  const back=await live();
  rec('a queued Cancel press cannot move the prepared source range, its next 中 or undo',
    delayed.x>0&&kept&&exact&&back.reverse&&back.clean&&back.same,{kept,exact,back});

  await pick();
  await sendChars('中');
  await toggle();
  await loaded();
  const changed=await call(()=>{
    const a=__app,cm=a.sourcePane.cm,expected=longSource.raw.replace(longSource.selected,'中');
    return {dirty:a.dirty,source:a.mode==='source',whole:cm.getValue('\n')===expected.replace(/\r\n/g,'\n'),
      oldIndex:a.doc.li.text!==expected,head:cm.getCursor().ch,history:a.doc.undoStack.length};
  });
  await undo();
  await call(()=>__app.setMode('live'));
  const prior=await live();
  rec('a draft committed just before preparing source uses the edited text, including the first mapped caret',
    changed.dirty&&changed.source&&changed.whole&&changed.head===7&&changed.history===1&&prior.same&&prior.clean&&
    prior.reverse,{changed,prior});

  await pick();
  const interrupted=await call(async()=>{
    const a=__app,pane=a.sourcePane,prepare=pane.prepare;
    const bar=a.dom.floatBar;
    a.updateFloatingBar(getSelection(),a.editor.activeView());
    const visible=()=>!!bar.offsetHeight&&getComputedStyle(bar).visibility==='visible';
    const before=visible();
    let rows,during;
    pane.prepare=function* (...args) {
      for (const p of prepare.apply(this,args)) {
        if (this.cm.lineCount()>1) {
          rows=this.cm.lineCount();
          during=visible();
          throw Error('injected partial source build');
        }
        yield p;
      }
    };
    try { await a.setMode('source'); }
    finally { pane.prepare=prepare; }
    return {rows,before,during,after:visible(),partial:!!pane.cm.getValue(),
      hidden:!pane.cm.getWrapperElement().isConnected&&a.dom.loading.classList.contains('hidden')};
  });
  const intact=await live();
  rec('failure after appending a partial book releases only that new source document',
    interrupted.rows>1&&!interrupted.partial&&interrupted.hidden&&intact.reverse&&intact.focus&&intact.same&&intact.clean,
    {interrupted,intact});
  rec('the selection toolbar is unavailable over progress and returns with the selection',
    interrupted.before&&!interrupted.during&&interrupted.after,interrupted);

  await pick();
  const race=await call(async()=>{
    const a=__app,task=a.setMode('source');
    const pending=!a.dom.loading.classList.contains('hidden');
    await a.openText('后来打开的书。','后来.md');
    await task;
    return {pending,mode:a.mode,same:a.readDraft()==='后来打开的书。',name:a.fileName,clean:!a.dirty,
      closed:a.dom.loading.classList.contains('hidden')};
  });
  rec('a superseded source preparation can never change the new document or its mode',
    race.pending&&race.mode==='live'&&race.name==='后来.md'&&race.clean&&race.same&&race.closed,race);
  const batches=await call(()=>{
    const pane=__app.sourcePane;
    // Exercise the last CR separately: LineIndex.get() would strip it.
    const prefix='过桥\r\n'.repeat(16383);
    const inputs=[prefix+'末行\n',prefix+'无换行',prefix+'🚤\r',
      prefix+'旧式\r\r\n新行\r\n尾行',prefix+'舟'.repeat(16001)+'\r\n尾行'];
    return inputs.map((raw,i)=>{
      const index=new MF.LineIndex(i===1?'旧稿':raw);
      const {doc,bareCR,wrap}=MF.work.finish(pane.prepare(raw,index));
      const expected=CodeMirror.splitLines(raw);
      return {i,lines:doc.lineCount(),ok:doc.getValue('\n')===expected.join('\n')&&
        doc.lineCount()===expected.length&&wrap===expected.every(s=>s.length<=16000)&&
        bareCR===/\r(?!\n)/.test(raw)&&!doc.historySize().undo};
    });
  });
  rec('prepared source batches preserve trailing empty lines, isolated CR and the wrap limit',
    batches.every(item=>item.ok),batches);
  const work=fs.mkdtempSync(path.join(dir,'source-'));
  const text='开头\r\n\n'+'江上风来。\r\n\n'.repeat(20000)+'尾行'+'舟'.repeat(17000)+'\r旧式换行\r\n终章甲乙  ';
  const file=path.join(work,'轻舟 #混排.md');
  fs.writeFileSync(file,'\ufeff'+text);
  const book=await call(async file=>{
    const a=__app;
    await a.setMode('source');
    const cm=a.sourcePane.cm;
    const r=await PF.read(file);
    if(!await a.openDoc(r))return {};
    const end=cm.lastLine();
    cm.setCursor(end,3);
    cm.focus();
    return {bare:a.sourcePane.bareCR,wrapped:cm.getOption('lineWrapping'),clean:!a.dirty,
      exact:cm.getValue('\n')===r.text.replace(/\r\n?/g,'\n'),at:cm.getLine(end),empty:!cm.historySize().undo};
  },file);
  rec('opening a second book in source retains lone CR, the last line and the long-line policy',
    book.bare&&!book.wrapped&&book.clean&&book.empty&&book.exact&&book.at==='终章甲乙  ',book);
  await sendChars('中');
  await call(async()=>{await __app.save()});
  const expected=Buffer.from('\ufeff'+text.replace('终章甲乙','终章甲中乙'));
  const saved=fs.readFileSync(file).equals(expected);
  await undo();
  const again=await call(async file=>{
    const a=__app,r=await PF.read(file);
    const undone=a.sourcePane.snapshot()===r.text.replace('终章甲中乙','终章甲乙');
    const reopened=await a.openDoc(r);
    return {undone,reopened,clean:!a.dirty,exact:a.doc.serialize()===r.text&&
      a.sourcePane.cm.getValue('\n')===r.text.replace(/\r\n?/g,'\n')};
  },file);
  rec('first input after a source-to-source open, save, undo and reopen preserve the other bytes',
    saved&&again.undone&&again.reopened&&again.clean&&again.exact,{saved,again});
  const fallback=await call(async()=>{
    const a=__app,pane=a.sourcePane,load=pane.load;
    pane.load=()=>{throw Error('injected source installation fault')};
    let opened;
    try { opened=await a.openText('换卷。\n\n'+longSource.raw,'换卷.md'); }
    finally { pane.load=load; }
    const ok=a.mode==='live'&&a.fileName==='换卷.md'&&a.doc.serialize()==='换卷。\n\n'+longSource.raw;
    const shown=pane.active?pane.cm.getLine(0):a.dom.content.innerText.slice(0,3);
    if(ok)a.editor.enter(0,{atStart:true});
    return {opened,ok,mode:a.mode,clean:!a.dirty,blank:!pane.cm.getValue(),
      text:a.doc.serialize().slice(0,12),shown,message:a.dom.toast.textContent};
  });
  rec('an installation fault after publishing the new book never exposes the old source as that book',
    fallback.opened&&fallback.ok&&fallback.clean&&fallback.blank&&fallback.shown==='换卷。'&&
    fallback.message.includes('正文'),fallback);
  if(fallback.ok){
    await sendChars('中');
    const typed=await call(()=>__app.readDraft()==='中换卷。\n\n'+longSource.raw);
    await undo();
    rec('first input and undo after a failed installation both belong to the new book',
      typed&&await call(()=>!__app.dirty&&__app.doc.serialize()==='换卷。\n\n'+longSource.raw));
  }
  const retired=await call(async()=>{
    const a=__app;
    await a.setMode('source');
    const old=a.sourcePane,swap=old.cm.swapDoc;
    old.cm.swapDoc=()=>{throw Error('injected repeated swap failure')};
    let opened;
    try { opened=await a.openText('再启程。','新稿.md'); }
    finally { old.cm.swapDoc=swap; }
    const live=a.mode==='live'&&!old.cm.getWrapperElement().isConnected&&a.doc.serialize()==='再启程。';
    await a.setMode('source');
    const pane=a.sourcePane;
    return {opened,live,clean:!a.dirty,rebuilt:pane!==old&&pane.active&&pane.cm.getValue()==='再启程。'&&
      pane.root.querySelectorAll('.CodeMirror').length===1};
  });
  rec('a damaged source widget that cannot reset is discarded and can be reopened on the right file',
    retired.opened&&retired.live&&retired.clean&&retired.rebuilt,retired);
  await call(async()=>{delete window.longSource;await __app.setMode('live')});
};
