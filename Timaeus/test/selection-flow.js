'use strict';

module.exports = async function({run,rec,sendKey,sendChars,sendMouseDrag,win,wait}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const raw = '> - 第一项有**粗体**和脚注[^一]\n> - 第二项有[链接](a.md)\n>\n> 第三段是普通引文。\n\n[^一]: 脚注内容';
  const start = (sample = raw,reverse = true,file,line = 0) => call(async (raw,reverse,file,line) => {
    const a = window.__app;
    a.setMode('live');
    if (file) await a.openDoc(await PF.read(file));
    else await a.openText(raw,'跨容器.md',null);
    const idx = a.doc.sourceLines.indexAt(line);
    if (line) a.virt.scrollToIndex(idx,'center');
    a.editor.enter(idx,{placeCaret(view) {
      const first = view.querySelector('strong').firstChild;
      const last = Array.from(view.querySelectorAll('p')).find(p=>p.textContent.includes('第三段是')).lastChild;
      if (reverse) getSelection().setBaseAndExtent(last,4,first,1);
      else getSelection().setBaseAndExtent(first,1,last,4);
    }});
  },sample,reverse,file,line);
  const state = () => call(() => {
    const a=window.__app,e=a.editor,s=getSelection(),r=s.rangeCount && s.getRangeAt(0);
    const n=s.focusNode;
    return {md:a.doc.serializeDraft(e.snapshotEdit()),editing:e.editing,focus:document.activeElement===e.activeView(),
      reverse:!!r && !s.isCollapsed &&
      s.focusNode===r.startContainer && s.focusOffset===r.startOffset,selection:r && !s.isCollapsed ?
      MF.editContent.fragmentVisibleText(r.cloneContents()) : '',at:n?.nodeType===3 ? n.data : n?.nodeName,i:s.focusOffset};
  });
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Z',['control','shift']);
  const paste = (text,kind='markdown') => call((text,kind) => {
    const cd = new DataTransfer();
    if (kind === 'markdown') cd.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,text);
    cd.setData(kind === 'html' ? 'text/html' : 'text/plain',text);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cd,bubbles:true,cancelable:true}));
  },text,kind);
  const note = '\n\n[^一]: 脚注内容';
  const joined = '> - 第一项有**粗**普通引文。';
  const replaced = joined.replace('粗','粗中');
  const split = '> - 第一项有**粗**\n> - 普通引文。';
  const pasted = '> - 第一项有**粗**新**内容**普通引文。';
  const ordered = '> 1. 第一项有**粗体**和脚注[^一]\n> 2. 第二项有[链接](a.md)\n>\n> 3. 第三段是普通引文。';
  const italic = '> - 第一项有**粗_体_**_和脚注_[^一]\n> - *第二项有[链接](a.md)*\n>\n> *第三段是*普通引文。';
  const cases = [
    ['中',replaced,replaced.replace('粗','粗中')],
    ['Backspace',joined,replaced],
    ['Delete',joined,replaced],
    ['Enter',split,split.replace('普通','中普通')],
    ['paste',pasted,pasted.replace('普通','中普通')],
    ['olist',ordered,replaced.replace('-','1.'),true],
    ['italic',italic,replaced,true]
  ];
  for (const reverse of [true,false]) for (const [op,result,withChar,keep] of cases) {
    const encode = s => reverse ? s : s.replaceAll('\n','\r\n');
    await start(encode(raw),reverse);
    const before = await state();
    if (op === '中') await sendChars('中');
    else if (op === 'paste') await paste('新**内容**');
    else if (op === 'olist' || op === 'italic') await call(op => window.__app.fmt(op),op);
    else await sendKey(op);
    const after = await state();
    await sendChars('中');
    const typed = await state();
    await undo();
    const once = await state();
    await undo();
    const twice = await state();
    await redo();
    const firstRedo = await state();
    await redo();
    const redone = await state();
    const selected = s => s.reverse === reverse && s.selection === '体和脚注一第二项有链接第三段是';
    const edited = s => s.focus && s.md === encode(result+note) && (keep ? selected(s) : !s.selection);
    const written = s => s.focus && s.md === encode(withChar+note) && !s.selection;
    rec('range '+(reverse ? 'reverse LF ' : 'forward CRLF ')+op+' + 中, two undos and two redos',
      selected(before) && edited(after) && written(typed) && edited(once) && twice.md === encode(raw) &&
      selected(twice) && twice.focus && edited(firstRedo) && written(redone),
      {before,after,typed,once,twice,firstRedo,redone});
  }

  // These variants enter through beforeinput, the paste menu, the clipboard
  // and actual key events. The surrounding markers must round-trip verbatim.
  const input = (inputType,data) => call((inputType,data) => {
    document.activeElement.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType,data}));
  },inputType,data);
  const variant = async (name,sample,act,result) => {
    await start(sample);
    const original = await state();
    await act();
    const after = await state();
    await sendChars('中');
    const typed = await state();
    await undo(); await undo();
    const back = await state();
    rec('range '+name,after.md === result.replace('¦','') && typed.md === result.replace('¦','中') &&
      back.md === sample && back.reverse && back.selection === original.selection,{original,after,typed,back});
  };
  await variant('replacement beforeinput',raw,()=>input('insertReplacementText','新'),
    joined.replace('粗','粗新¦')+note);
  await variant('ordered Enter beforeinput',raw.replace('- ','7) ').replace('- 第二','8) 第二'),
    ()=>input('insertParagraph'),'> 7) 第一项有**粗**\n> 8) ¦普通引文。'+note);
  await variant('menu plain paste',raw,()=>run("window.__app.editor.pastePlainText('原*文')"),
    joined.replace('粗','粗原\\*文¦')+note);
  await variant('cut via clipboard event',raw,()=>call(() => {
    const clipboardData = new DataTransfer();
    document.activeElement.dispatchEvent(new ClipboardEvent('cut',{clipboardData,bubbles:true,cancelable:true}));
  }),joined.replace('粗','粗¦')+note);
  await variant('HTML clipboard',raw,()=>paste('<p>新<strong>内容</strong></p>','html'),
    pasted.replace('普通','¦普通')+note);
  await variant('two pasted paragraphs stay in the first quoted item',raw,()=>paste('首段\n\n次段'),
    '> - 第一项有**粗**首段\n>\n>   次段¦普通引文。'+note);
  await variant('nested quote paragraphs','> > 开头**粗体**\n> >\n> > 第三段是尾声',
    ()=>sendKey('Enter'),'> > 开头**粗**\n> >\n> > ¦尾声');
  await variant('sibling items in one sublist','- 主项\n  - 开头**粗体**\n  - 第三段是尾声\n- 下项',
    ()=>sendKey('Enter'),'- 主项\n  - 开头**粗**\n  - ¦尾声\n- 下项');
  await variant('footnote paragraphs','[^一]: 开头**粗体**\r\n\r\n    第三段是尾声',
    ()=>sendKey('Enter'),'[^一]: 开头**粗**\r\n\r\n    ¦尾声');
  await variant('mixed endings and sibling list item',
    '+ 开头**粗体**\r\n+ 第二项\n+ 第三段是尾声\r\n+ 保留[原址](./a.md "标题")',
    ()=>sendKey('Delete'),'+ 开头**粗¦**尾声\r\n+ 保留[原址](./a.md "标题")');

  await start('> - [标签]**粗体**\n>\n> 第三段是(a.md)');
  await call(() => {
    const view = window.__app.editor.activeView();
    getSelection().setBaseAndExtent(view.querySelector('blockquote > p').lastChild,4,view.querySelector('strong').firstChild,0);
  });
  const label = await state();
  await sendKey('Delete');
  const refused = await state();
  await sendChars('中');
  const safe = await state();
  rec('range refuses link creation but accepts a literal replacement of the same selection',
    refused.md === label.md && refused.reverse && safe.md === '> - [标签]中(a.md)',{label,refused,safe});

  const compose = async () => {
    const debug = win.webContents.debugger;
    const disconnect = require('./debug-session')(debug);
    try {
      for (const text of ['zh','zhong']) {
        await debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
      }
      rec('range defers undo during composition',await run('window.__app.editor.composing && !window.__app.undo()'));
      await debug.sendCommand('Input.insertText',{text:'中'});
    } finally { disconnect(); }
  };
  await variant('IME directly over reverse selection',raw,compose,replaced.replace('粗中','粗中¦')+note);

  // A native IME reads the selection at focus, before the first keydown.
  // CDP composition alone cannot reproduce the loss of "z" in "zhong".
  for (const reverse of [false,true]) {
    const line = '一叶轻舟过江南。';
    const [left,right,y] = await call(async line => {
      const a = __app;
      await a.openText(line,'江面.md',null);
      await new Promise(requestAnimationFrame);
      const view = a.virt.getMountedElement(0).querySelector('.mf-view');
      view.addEventListener('focus',()=>{view.dataset.focusRange = getSelection().toString()},{once:true});
      const r = new Range(), n = view.querySelector('p').firstChild;
      r.setStart(n,2);r.setEnd(n,4);
      const rect = r.getBoundingClientRect();
      return [rect.left,rect.right,rect.top+rect.height/2].map(Math.round);
    },line);
    await sendMouseDrag(reverse?right:left,y,reverse?left:right,y,true);
    const before = await state();
    const atFocus = await call(()=>__app.editor.activeView()?.dataset.focusRange);
    await compose();
    const after = await state();
    await sendChars('文');
    const next = await state();
    await undo();await undo();
    const back = await state();
    await redo();
    const again = await state();
    const original = x => x.focus && x.reverse === reverse && x.selection === '轻舟' && x.md === line;
    rec('reading drag hands a fresh selection to IME and undo, reverse='+reverse,
      atFocus === '' && original(before) && after.md === '一叶中过江南。' && after.i === 3 &&
      next.md === '一叶中文过江南。' && original(back) && again.md === after.md,
      {atFocus,before,after,next,back,again});
  }

  for (const [name,middle] of [
    ['checked task','> - [X] 第二项'],['table','>\n> | 列 |\n> | --- |\n> | 值 |'],
    ['fence','>\n> ~~~js\n> let a = 1\n> ~~~']
  ]) {
    const sample = raw.replace('> - 第二项有[链接](a.md)',middle);
    for (const [op,act,result] of [
      ['delete',()=>sendKey('Delete'),joined.replace('粗','粗¦')],
      ['paste',()=>paste('新'),joined.replace('普通','新¦普通')],
      ['enter',()=>sendKey('Enter'),split.replace('普通','¦普通')]
    ]) await variant(op+' with fully selected '+name,sample,act,result+note);
  }
  const sublist = '> - 主项\n>   - 开头**粗体**\n>\n> 第三段是尾声';
  await start(sublist);
  await sendKey('Delete');
  const guarded = await state();
  rec('range keeps a nested item separate from the outer quote',guarded.md === sublist &&
    guarded.reverse && guarded.selection === '体第三段是',guarded);

  const points = await call(async raw => {
    const a = window.__app;
    await a.openText(raw,'拖选.md',null);
    await new Promise(requestAnimationFrame);
    function xy(selector,i) {
      const r = document.createRange();
      r.setStart(a.dom.content.querySelector(selector).firstChild,i);
      r.collapse(true);
      const rect = r.getBoundingClientRect();
      return [Math.round(rect.left),Math.round(rect.top+rect.height/2)];
    }
    return [...xy('blockquote > p',4),...xy('strong',1)];
  },raw);
  await sendMouseDrag(...points,true);
  const dragged = await state();
  await sendKey('Enter');
  await sendChars('中');
  const continued = await state();
  await undo(); await undo();
  const restored = await state();
  rec('mouse drag from quote paragraph into bold item, Enter, 中 and undo',
    dragged.reverse && dragged.selection === '体和脚注一第二项有链接第三段是' &&
    continued.md === split.replace('普通','中普通')+note && restored.md === raw &&
    restored.reverse && restored.selection === dragged.selection,{points,dragged,continued,restored});

  await start();
  await call(() => getSelection().collapse(window.__app.editor.activeView().querySelector('li p').firstChild,0));
  await sendChars('稿');
  await call(() => {
    const view = window.__app.editor.activeView();
    getSelection().setBaseAndExtent(view.querySelector('blockquote > p').lastChild,4,view.querySelector('strong').firstChild,1);
  });
  await wait(20);
  const dirty = await state();
  const didReject = await call(() => {
    const e = window.__app.editor, merge = e.doc.mergeBlocks;
    let called = false;
    try {
      e.doc.mergeBlocks = () => {called = true; return -1;};
      e.activeView().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      return called;
    } finally { e.doc.mergeBlocks = merge; }
  });
  const rejected = await state();
  await sendKey('Enter');
  const committed = await state();
  await undo();
  const back = await state();
  await undo();
  const clean = await state();
  rec('rejected plan retains draft and direction, successful retry keeps earlier typing separately undoable',
    didReject && dirty.md === raw.replace('第一','稿第一') && dirty.reverse && rejected.md === dirty.md && rejected.reverse &&
    committed.md === split.replace('第一','稿第一')+note && back.md === dirty.md && back.reverse && clean.md === raw,
    {didReject,dirty,rejected,committed,back,clean});

  const fs = require('node:fs'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'range-'));
  const file = path.join(dir,'反向选择.md');
  const crlf = s => s.replaceAll('\n','\r\n');
  fs.writeFileSync(file,'\uFEFF'+crlf(raw));
  await start(null,true,file);
  await sendKey('Enter');
  await compose();
  const written = await state();
  const expected = crlf(split.replace('普通','中普通')+note);
  await undo();
  await sendKey('/',['control']);
  await undo();
  const source = await call(() => {
    const cm = window.__app.sourcePane.cm;
    return {anchor:cm.getCursor('anchor'),head:cm.getCursor('head'),text:cm.getSelection()};
  });
  await redo(); await redo();
  await sendKey('/',['control']);
  const replay = await state();
  await sendChars('文');
  const saved = await run('window.__app.save()');
  const final = expected.replace('中普通','中文普通');
  const opened = await call(async file => {
    const a = window.__app;
    await a.openDoc(await PF.read(file));
    return {md:a.serialize(),items:a.dom.content.querySelectorAll('blockquote li').length,dirty:a.dirty};
  },file);
  rec('range Enter, IME, source undo/redo, live continuation and BOM save/reopen',
    written.md === expected && source.anchor.line === 3 && source.anchor.ch === 6 &&
    source.head.line === 0 && source.head.ch === raw.indexOf('体') && replay.md === expected && replay.focus &&
    saved && fs.readFileSync(file).equals(Buffer.from('\uFEFF'+final)) && opened.md === final &&
    opened.items === 2 && !opened.dirty,{written,source,replay,opened});

  // Check the same edit away from line zero and from the mounted first page.
  if (process.env.TIMAEUS_SMOKE_BOOK) {
    const book = fs.readFileSync(process.env.TIMAEUS_SMOKE_BOOK,'utf8').replace(/^\uFEFF/,'');
    const pivot = book.indexOf('\n',Math.floor(book.length/2))+1;
    const lead = book.slice(0,pivot)+'\n', tail = '\r\n\r\n'+book.slice(pivot);
    const longFile = path.join(dir,'书中引用.md');
    fs.writeFileSync(longFile,'\uFEFF'+lead+crlf(raw)+tail);
    const line = lead.split('\n').length-1;
    await start(null,true,longFile,line);
    const inspect = () => call(() => {
      const a = window.__app, e = a.editor, sel = getSelection();
      const box = a.dom.scroller.getBoundingClientRect(), r = sel.getRangeAt(0);
      const y = r.getBoundingClientRect().top-box.top;
      return {idx:e.editing,reverse:!sel.isCollapsed && sel.focusNode === r.startContainer,
        visible:y>=0 && y<box.height,focused:document.activeElement === e.activeView(),
        mounted:a.virt.nodes.size,y};
    });
    const at = await inspect();
    await sendKey('Enter'); await sendChars('中');
    const local = await inspect();
    await undo(); await undo();
    const undoAt = await inspect();
    const original = await call(() => window.__app.serialize());
    await redo(); await redo();
    const save = await run('window.__app.save()');
    rec('range in mid-book restores reverse selection, visible caret and untouched bytes',
      at.idx > 0 && at.reverse && at.visible && local.idx === at.idx && local.focused && local.visible &&
      undoAt.reverse && undoAt.visible && undoAt.idx === at.idx && original === lead+crlf(raw)+tail && save &&
      fs.readFileSync(longFile).equals(Buffer.from('\uFEFF'+lead+expected+tail)),{line,at,local,undoAt});
  }
};
