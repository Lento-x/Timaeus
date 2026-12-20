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
  const start = async (raw,offscreen=false,reverse=true) => {
    await call(async (raw,reverse) => {
      const a = window.__app, e = a.editor;
      a.setMode('live');
      await a.openText(raw,'跨章节.md',null);
      if (reverse == null) return;
      const idx = a.blocks.findLastIndex(b=>b.type==='paragraph');
      const root = e.docBlockRoot(0,a.renderOpts());
      const start = e.docPointFromDom(root.querySelector('strong').firstChild,1);
      const end = {blockIdx:idx,blockId:a.blocks[idx].id,charOffset:5};
      a.dom.scroller.focus({preventScroll:true});
      e.showSelection(start,end,reverse);
    },raw,reverse);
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
    } else await sendMouseDrag(...await point(true),...await point(false),true);
    const before=await state();
    await sendKey('Enter'); await sendChars('中');
    const typed=await state();
    await undo(); await undo();
    const back=await state();
    rec('cross real '+(far?'Shift-click across recycled blocks':'reverse drag')+' then Enter and 中',
      same(before.bounds,[0,5,far?486:6,5,true]) && typed.raw===split.replace('节','中节')+note &&
      back.raw===raw && same(before.bounds,back.bounds),brief(before,typed,back));
  }
};
