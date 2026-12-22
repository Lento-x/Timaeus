'use strict';

module.exports = async function({run,rec,sendKey,sendChars,sendMouseDrag,sendMouseClick,win}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const quote = '> - 第一项有**粗体**和脚注[^一]\n> - 第二项有[链接](a.md)';
  const note = '\n\n[^一]: 脚注内容';
  const outside = '这是引用外的普通段落。';
  const last = '这里是下一节的正文。';
  const gap = Array.from({length:240},(_,i) => '中间第'+(i+1)+'段。');
  const sample = (extra=[]) => [quote,outside,...extra,'## 下一节',last].join('\n\n')+note;
  const scroll = where => call(async where => {
    const a = window.__app, end = a.blocks.findLastIndex(b=>b.type==='paragraph');
    a.virt.scrollToIndex(where === 'end' ? end : where === 'middle' ? Math.floor(end/2) : 0,'center');
    a.virt.render(true);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },where);
  const start = async (raw,offscreen=false,reverse=true,offset=5) => {
    await call(async (raw,reverse,offset) => {
      const a = window.__app, e = a.editor;
      a.setMode('live');
      await a.openText(raw,'跨章节.md',null);
      if (reverse == null) return;
      const idx = a.blocks.findLastIndex(b=>b.type==='paragraph');
      const root = e.docBlockRoot(0,a.renderOpts());
      const start = e.docPointFromDom(root.querySelector('strong').firstChild,1);
      const end = {blockIdx:idx,blockId:a.blocks[idx].id,charOffset:offset};
      a.dom.scroller.focus({preventScroll:true});
      e.showSelection(start,end,reverse);
    },raw,reverse,offset);
    if (offscreen) await scroll('middle');
  };
  const state = () => call(() => {
    const a=window.__app,e=a.editor,b=e.getDocSelectionBounds(),v=a.virt,s=getSelection();
    const raw=a.doc.serializeDraft(e.snapshotEdit());
    return {raw,undo:a.doc.undoStack.length,nodes:v.nodes.size,focus:document.activeElement===e.activeView(),
      bounds:b&&[b.start.blockIdx,b.start.charOffset,b.end.blockIdx,b.end.charOffset,b.reversed],
      visible:b&&[!!v.getMountedElement(b.start.blockIdx),!!v.getMountedElement(b.end.blockIdx)],
      items:e.activeView()?.querySelectorAll('blockquote li').length,
      at:s.focusNode?.nodeType===3?s.focusNode.data:s.focusNode?.nodeName,i:s.focusOffset,
      toast:a.dom.toast.textContent};
  });
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Z',['control','shift']);
  const paste = (text,kind='markdown') => call((text,kind) => {
    const cd = new DataTransfer();
    if (kind==='markdown') cd.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,text);
    cd.setData(kind==='html'?'text/html':'text/plain',text);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cd,bubbles:true,cancelable:true}));
  },text,kind);
  const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  const brief = (...states) => states.map(({raw,...s})=>({...s,raw:raw.length>160?raw.slice(0,67)+'…'+raw.slice(-66):raw}));
  const joined = '> - 第一项有**粗**节的正文。';
  const replaced = joined.replace('粗','粗中');
  const split = '> - 第一项有**粗**\n> - 节的正文。';
  const pasted = '> - 第一项有**粗**新**内容**节的正文。';
  for (const [name,extra,reverse,eol] of [
    ['near',[],true,'\n'],['recycled',gap,true,'\r\n'],['forward',[],false,'\r\n']
  ]) {
    const encode = raw => raw.replaceAll('\n',eol);
    const raw = encode(sample(extra));
    const ordered = [quote.replace('- ','1. ').replace('- ','2. '),
      ...[outside,...extra,'下一节',last].map((s,i)=>i+1+'. '+s)].join('\n\n');
    const italic = ['> - 第一项有**粗_体_**_和脚注_[^一]\n> - *第二项有[链接](a.md)*',
      ...[outside,...extra].map(s=>'*'+s+'*'),'## *下一节*','*这里是下一*节的正文。'].join('\n\n');
    const initial = [0,5,6+extra.length*2,5,reverse];
    const numbered = [0,5,2,[outside,...extra,'下一节'].join('').length+5,reverse];
    for (const [op,result,withChar,keep] of [
      ['中',replaced,replaced.replace('粗','粗中')],
      ['Backspace',joined,replaced],['Delete',joined,replaced],
      ['Enter',split,split.replace('节','中节')],
      ['paste',pasted,pasted.replace('节','中节')],
      ['olist',ordered,replaced.replace('-','1.'),numbered],
      ['italic',italic,replaced,initial],
      ['X',joined.replace('粗','粗x'),replaced.replace('粗','粗x')]
    ]) {
      await start(raw,!!extra.length,reverse);
      const before=await state();
      if (op==='中') await sendChars('中');
      else if (op==='paste') await paste('新**内容**');
      else if (keep) await call(kind=>window.__app.fmt(kind),op);
      else await sendKey(op);
      const after=await state();
      await sendChars('中');
      const typed=await state();
      await undo();
      const once=await state();
      await undo();
      const twice=await state();
      await redo();
      const firstRedo=await state();
      await redo();
      const again=await state();
      const original = s => s.raw===raw && same(s.bounds,initial);
      const edited = s => s.raw===encode(result+note) && (keep ? same(s.bounds,keep) :
        s.focus && !s.bounds && s.items===(op==='Enter'?2:1));
      const written = s => s.focus && !s.bounds && s.raw===encode(withChar+note);
      const ok = original(before) && (!extra.length || (same(before.visible,[false,false]) && before.nodes<80)) &&
        edited(after) && written(typed) && edited(once) && original(twice) && edited(firstRedo) && written(again);
      rec('cross '+name+' '+op+' + 中, undo twice and redo twice',ok,
        ok?{bounds:before.bounds,mounted:before.visible,items:typed.items,typed:typed.raw}:brief(before,after,typed,once,twice,firstRedo,again));
    }
  }

  // Exercise native pointer hit testing and a recycled shift-click anchor.
  const point = end => call(end => {
    const a=window.__app;
    const el=a.virt.getMountedElement(end?a.blocks.findLastIndex(b=>b.type==='paragraph'):0);
    const node=el.querySelector(end?'p':'strong').firstChild;
    const r=document.createRange();
    r.setStart(node,end?5:1);
    r.collapse(true);
    const rect=r.getBoundingClientRect();
    return [Math.round(rect.left),Math.round(rect.top+rect.height/2)];
  },end);
  for (const far of [false,true]) {
    const raw=sample(far?gap:[]);
    await start(raw,false,null);
    if (far) {
      await scroll('end');
      await sendMouseClick(...await point(true));
      await scroll('start');
      await sendMouseClick(...await point(false),['shift']);
      await scroll('middle');
    } else {
      await scroll('start');
      await sendMouseDrag(...await point(true),...await point(false),true);
    }
    const before=await state();
    await sendKey('Enter'); await sendChars('中');
    const typed=await state();
    await undo(); await undo();
    const back=await state();
    rec('cross real '+(far?'Shift-click across recycled blocks':'reverse drag')+' then Enter and 中',
      same(before.bounds,[0,5,far?486:6,5,true]) && typed.raw===split.replace('节','中节')+note &&
      back.raw===raw && same(before.bounds,back.bounds),brief(before,typed,back));
  }

  const ime = win.webContents.debugger;
  const disconnect = require('./debug-session')(ime);
  try {
    const compose = text => ime.sendCommand('Input.imeSetComposition',
      {text,selectionStart:text.length,selectionEnd:text.length});
    const raw = sample(gap);
    await start(raw,true);
    const before=await state();
    await compose('zh');
    await compose('zhong');
    const pending=await state();
    const locked=await call(() => {
      const a=window.__app;
      a.setMode('source');
      return a.mode==='live' && a.editor.composing && !a.undo();
    });
    await compose('');
    const cancelled=await state();
    await compose('zhong');
    await ime.sendCommand('Input.insertText',{text:'中'});
    const committed=await state();
    await sendChars('中');
    const typed=await state();
    await undo(); await undo();
    const back=await state();
    const original=s=>s.raw===raw && same(s.bounds,before.bounds) && s.undo===0;
    rec('cross IME preedit, cancellation, confirmation and undo',locked && original(pending) &&
      original(cancelled) && committed.raw===replaced+note && typed.raw===replaced.replace('粗','粗中')+note &&
      original(back),{locked,states:brief(pending,cancelled,committed,typed,back)});
  } finally { disconnect(); }

  await start(sample(gap),true);
  const mapped=await call(async () => {
    const a=window.__app;
    a.setMode('source');
    const cm=a.sourcePane.cm;
    const {anchor,head}=cm.listSelections()[0];
    cm.scrollTo(null,cm.heightAtLine(200,'local'));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    a.setMode('live');
    return {anchor,head};
  });
  const restored=await state();
  await sendChars('中');
  const continued=await state();
  rec('cross clipped selection survives scrolling in both modes, then 中 replaces it once',
    mapped.anchor.line===487 && mapped.anchor.ch===5 && mapped.head.line===0 && mapped.head.ch===11 &&
    same(restored.bounds,[0,5,486,5,true]) && restored.raw===sample(gap) && continued.raw===replaced+note,
    {mapped,states:brief(restored,continued)});

  const raw=sample(gap);
  await start(raw,true);
  const before=await state();
  const rejected=await call(() => {
    const e=window.__app.editor, merge=e.doc.mergeBlocks, root=e.docBlockRoot;
    const reads=[], writes=[];
    e.docBlockRoot=function(i,...args) { reads.push(i); return root.call(this,i,...args); };
    e.doc.mergeBlocks=(first,last,raw) => {
      writes.push({first,last,raw});
      e.clearDocSelection(false);
      return -1;
    };
    try { e.pasteMarkdownText('新**内容**'); }
    finally { e.doc.mergeBlocks=merge; e.docBlockRoot=root; }
    return {reads,writes};
  });
  const failed=await state();
  await sendChars('中');
  const retry=await state();
  rec('cross paste reads only endpoints, attempts one write, restores selection on rejection and retries',
    same(rejected.reads,[0,486]) && same(rejected.writes,[{first:0,last:486,raw:pasted+'\n'}]) &&
    failed.raw===raw && !failed.undo && same(before.bounds,failed.bounds) && retry.raw===replaced+note,
    {rejected,states:brief(failed,retry)});

  for (const [label,middle] of [
    ['task','> - [x] 任务'],['table','>\n> | 表 |\n> | --- |\n> | 格 |'],['code','>\n> ~~~\n> x\n> ~~~']
  ]) {
    const original=raw.replace('> - 第二项有[链接](a.md)',middle);
    await start(original,true);
    const prev=await state();
    await sendKey('Delete'); await sendChars('中');
    const next=await state();
    await undo(); await undo();
    const back=await state();
    rec('cross removes fully selected '+label+' inside an offscreen quote and restores its exact source',
      same(prev.visible,[false,false]) && next.raw===replaced+note && same(back.bounds,prev.bounds) &&
      back.raw===original && !back.undo && !await run('window.__app.dirty'),brief(prev,next,back));
  }

  // Keep the unselected bytes on either side, including non-default source
  // spelling. The vertical bar is the expected insertion point after replay.
  const variant=async (label,source,action,expected,offset=5) => {
    await start(source,true,true,offset);
    const old=await state();
    await action();
    const result=await state();
    await undo();
    const back=await state();
    await redo();
    await sendChars('中');
    const next=await state();
    rec('cross '+label+' then undo, redo and 中',
      result.raw===expected.replace('¦','') && result.focus && back.raw===source && same(old.bounds,back.bounds) &&
      next.raw===expected.replace('¦','中') && next.focus,brief(result,back,next));
  };
  const mixed=raw.replace('> - 第一项有**粗体**和脚注[^一]\n','> + [序](./a%20b.md "题")__粗体__和脚注[^一]\r\n')
    .replace('> - 第二项','> + 第二项').replace('正文。'+note,'正文。  \r\n\n[^一]: 脚注内容');
  const left='> + [序](./a%20b.md "题")__粗';
  const right='节的正文。  \r\n\n[^一]: 脚注内容';
  await variant('mixed endings and alternate markers',mixed,()=>sendKey('Enter'),left+'__\r\n> + ¦'+right);
  await variant('plain paste',raw,()=>paste('新*文字*','plain'),'> - 第一项有**粗新\\*文字\\*¦**节的正文。'+note);
  await variant('HTML paste',raw,()=>paste('<b>新</b>文','html'),'> - 第一项有**粗新**文¦节的正文。'+note);
  await variant('paste menu paragraphs',raw,()=>run('window.__app.editor.pasteMarkdownText("首段\\n\\n次段")'),
    '> - 第一项有**粗**首段\n>\n>   次段¦节的正文。'+note);
  const plain=raw.replace(quote,'开头**粗体**');
  await variant('ordinary paragraphs',plain,()=>sendKey('Enter'),'开头**粗**\n\n¦节的正文。'+note);
  await variant('heading keeps its closing hashes',raw.replace(quote,'## 开头**粗体** ##'),
    ()=>sendKey('Delete'),'## 开头**粗¦**节的正文。 ##'+note);
  await variant('untouched right paragraph at offset zero',mixed,()=>sendKey('Delete'),
    left+'¦__\r\n\r\n这里是下一'+right,0);

  const untouched='> - 保留[原址](./a%20b.md "题")  \r\n';
  const later=untouched+sample();
  await start(later);
  const selected=await state();
  await run('window.__app.fmt("olist")');
  const converted=await state();
  await sendChars('中');
  const written=await state();
  await undo(); await undo();
  const original=await state();
  rec('cross ordered list conversion leaves earlier quoted items and mixed line endings intact',
    converted.raw.startsWith(untouched+'> 1. 第一项有**粗体**') && converted.bounds?.[4] &&
    written.raw===untouched+replaced.replace('-','1.')+note && original.raw===later &&
    same(selected.bounds,original.bounds),brief(converted,written,original));

  if (process.env.TIMAEUS_SMOKE_BOOK) {
    // Span the middle third of a real book. Only the temporary copy is writable.
    const fs=require('node:fs'), path=require('node:path');
    const dir=fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'cross-'));
    const file=path.join(dir,'书中跨章节.md');
    const book=fs.readFileSync(process.env.TIMAEUS_SMOKE_BOOK,'utf8').replace(/^\uFEFF/,'');
    const cut=n=>book.indexOf('\n',Math.floor(book.length*n/3))+1;
    const crlf=s=>s.replaceAll('\n','\r\n');
    const lead=book.slice(0,cut(1))+'\r\n', tail='\r\n\r\n'+book.slice(cut(2));
    const middle=book.slice(cut(1),cut(2));
    const prefix=lead+crlf(quote+'\n\n')+middle+crlf('\n\n## 下一节\n\n');
    const initial=prefix+crlf(last+note)+tail;
    const expected=lead+crlf(split.replace('节','中节')+note)+tail;
    fs.writeFileSync(file,'\uFEFF'+initial);
    await call(async (file,firstLine,lastLine) => {
      const a=window.__app, e=a.editor;
      await a.openDoc(await PF.read(file));
      const point=line=>{
        const idx=a.doc.sourceLines.indexAt(line);
        return {blockIdx:idx,blockId:a.blocks[idx].id,charOffset:5};
      };
      const start=point(firstLine),end=point(lastLine);
      a.virt.scrollToIndex(Math.floor((start.blockIdx+end.blockIdx)/2),'center');
      a.virt.render(true);
      a.dom.scroller.focus({preventScroll:true});
      e.showSelection(start,end,true);
    },file,lead.split('\n').length-1,prefix.split('\n').length-1);
    const at=await state();
    await sendKey('Enter'); await sendChars('中');
    const typed=await state();
    await undo(); await undo();
    const restored=await state();
    await redo(); await redo();
    const saved=await run('window.__app.save()');
    const equal=fs.readFileSync(file).equals(Buffer.from('\uFEFF'+expected));
    const reopened=await call(async file=>{
      const a=window.__app;
      await a.openDoc(await PF.read(file));
      return !a.dirty && a.serialize();
    },file);
    rec('cross real book, reverse selection over recycled chapters, undo, redo and BOM save/reopen',
      at.raw===initial && same(at.visible,[false,false]) && at.nodes<80 && at.bounds[4] &&
      typed.raw===expected && typed.focus && typed.items===2 && restored.raw===initial &&
      same(at.bounds,restored.bounds) && restored.visible[0] && saved && equal && reopened===expected,
      {bytes:Buffer.byteLength(initial),saved,equal,states:brief(at,typed,restored)});
  }

  const margins = await call(async () => {
    const a=window.__app,e=a.editor,rows=[];
    for (const raw of ['\n\n甲  \r\n \n乙\t\n\n','\r\n\r\n甲\r\n\r\n','甲\n','\n\n','  \n\n甲\n\n  ',
      '甲','  ','\n\n> - 甲**乙**\n\n\n[^a]: 值 \r\n\r\n']) {
      await a.openText(raw,'文首与文末.md',null);
      a.dom.scroller.focus();
      const selected=e.selectDocument();
      const copied=selected && e.extractDocSelectionPayload(null,'markdown').markdown;
      const data=new DataTransfer();
      if (selected) e.onCut(new ClipboardEvent('cut',{clipboardData:data,cancelable:true}));
      const cut=data.getData(MF.clipboardTypes.TIMAEUS_MARKDOWN) || data.getData(MF.clipboardTypes.TIMAEUS_INLINE_MARKDOWN);
      const empty=a.serialize()==='';
      const restored=a.undo() && a.serialize()===raw && e.extractDocSelectionPayload()?.markdown===raw;
      rows.push({raw,exact:copied===raw && cut===raw,empty,restored});
    }
    return rows;
  });
  rec('Select All preserves edge blanks in Markdown, cut and undo',
    margins.every(x=>x.exact && x.empty && x.restored),margins);
  await sendChars('中');
  const typed=await state();
  rec('writing over the restored selection replaces all edge blanks too',
    /^中(?:\r?\n)?$/.test(typed.raw) && typed.focus,typed);
};
