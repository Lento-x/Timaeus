'use strict';

module.exports = async function({run,rec,sendKey,sendChars,sendMouseDrag}) {
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const first='> - 第一项有**粗体**和脚注[^一]';
  const task='> - [x] 第二项已经完成';
  const table='> | 名称 | 内容 |\n> | ---- | ---- |\n> | 甲   | 乙   |';
  const last='> 引用的最后一段。';
  const quote=[first+'\n'+task,table,last].join('\n>\n');
  const outside='这里是下一节的正文。', note='\n\n[^一]: 脚注内容';
  const raw=quote+'\n\n## 下一节\n\n'+outside+note;
  const start=(where,source=raw,reverse=true)=>call(async (where,source,reverse)=>{
    const a=window.__app,e=a.editor;
    a.setMode('live');
    await a.openText(source,'任务表格脚注.md',null);
    const root=e.docBlockRoot(0,a.renderOpts()), q=root.querySelector('blockquote');
    const edge=(el,after)=>[el.parentNode,[...el.parentNode.childNodes].indexOf(el)+Number(after)];
    const text=(selector,i)=>[q.querySelector(selector).firstChild,i];
    const pt={
      bold:text('strong',1), task:text('.mf-li-task p',3), taskStart:text('.mf-li-task p',0),
      boxBefore:edge(q.querySelector('input'),false), boxAfter:edge(q.querySelector('input'),true),
      tableBefore:edge(q.querySelector('.mf-table-wrap'),false),tableAfter:edge(q.querySelector('.mf-table-wrap'),true),
      cell:text('th',1),cellStart:text('th',0),cellEnd:text('td:last-child',1),
      last:text('blockquote > p:last-child',3),noteBefore:edge(q.querySelector('sup'),false),
      noteAfter:edge(q.querySelector('sup'),true)
    }[where];
    const idx=a.blocks.findLastIndex(b=>b.type==='paragraph');
    const from=e.docPointFromDom(...pt);
    const end={blockIdx:idx,blockId:a.blocks[idx].id,charOffset:5};
    a.dom.scroller.focus({preventScroll:true});
    e.showSelection(from,end,reverse);
    return from.charOffset;
  },where,source,reverse);
  const state=()=>call(()=>{
    const a=window.__app,e=a.editor,b=e.getDocSelectionBounds(),s=getSelection();
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),bounds:b&&[b.start.charOffset,b.end.blockIdx,b.end.charOffset,b.reversed,b.start.bias,b.start.boundary],
      tasks:[...a.dom.content.querySelectorAll('input.mf-task')].map(t=>t.checked),tables:a.dom.content.querySelectorAll('table.mf-table').length,
      undo:a.doc.undoStack.length,focus:document.activeElement===e.activeView(),
      at:s.focusNode?.nodeName,i:s.focusOffset,toast:a.dom.toast.textContent};
  });
  const action=op=>op==='中'?sendChars('中'):op==='paste'?call(()=>{
    const cd=new DataTransfer();
    cd.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,'新**内容**');
    cd.setData('text/plain','新**内容**');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cd,bubbles:true,cancelable:true}));
  }):op==='olist'||op==='italic'?call(kind=>window.__app.fmt(kind),op):sendKey(op);
  const undo=()=>sendKey('Z',['control']);
  const redo=()=>sendKey('Z',['control','shift']);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const following='节的正文。', beforeTable=first+'\n'+task+'\n>\n';
  const afterTable=beforeTable+table+'\n>\n';
  const inputs=[
    // Visible offset, retained source left of the caret, and Enter prefix.
    // The same visible offset can describe different source boundaries.
    ['bold',5,'> - 第一项有**粗¦**','\n> - '],
    ['noteBefore',9,first.replace('[^一]','¦'),'\n> - '],
    ['noteAfter',10,first+'¦','\n> - '],
    ['boxBefore',10,first+'\n> - ¦','\n> - '],
    ['boxAfter',10,first+'\n> - [x] ¦','\n> - [ ] '],
    ['taskStart',10,first+'\n> - [x] ¦','\n> - [ ] '],
    ['task',13,first+'\n> - [x] 第二项¦','\n> - [ ] '],
    ['tableBefore',17,beforeTable+'> ¦','\n>\n> '],
    ['cellStart',17],['cell',18],['cellEnd',23],
    ['tableAfter',23,afterTable+'> ¦','\n>\n> '],
    ['last',26,afterTable+'> 引用的¦','\n>\n> ']
  ];
  const ordered=(offset)=>{
    const left=offset<10?first.replace('- ','1. '):first;
    const next=offset<17?task.replace('- ',offset<10?'2. ':'1. '):task;
    const para='> '+(offset<10?3:offset<17?2:1)+'. 引用的最后一段。';
    return left+'\n'+next+'\n>\n'+table+'\n>\n'+para+'\n\n1. 下一节\n\n2. '+outside+note;
  };
  const italic=(offset)=>{
    const left=offset===5?'> - 第一项有**粗_体_**_和脚注_[^一]':first;
    const next=offset>=17?task:offset===13?'> - [x] 第二项*已经完成*':'> - [x] *第二项已经完成*';
    const cells=offset>=23?table:table.replace('名称',offset===18?'名*称*':'*名称*')
      .replace('内容','*内容*').replace('甲','*甲*').replace('乙','*乙*');
    const para=offset===26?'> 引用的*最后一段。*':'> *引用的最后一段。*';
    return left+'\n'+next+'\n>\n'+cells+'\n>\n'+para+'\n\n## *下一节*\n\n*这里是下一*节的正文。'+note;
  };
  function converted(where,left) {
    if(where==='bold'||where==='noteBefore') return left.replace('- ','1. ');
    if(where==='last') return afterTable+'> 1. 引用的¦';
    return left.replace('\n> - [x] 第二项¦','\n> 1. [x] 第二项¦')
      .replace(/\n> - (\[x\] )?¦$/,'\n> 1. $1¦');
  }
  const matches=(s,expected)=>s.raw===expected && s.tables===Number(expected.includes('| ---- |')) &&
    same(s.tasks,[...expected.matchAll(/\[([ xX])\]/g)].map(m=>m[1]!==' '));
  for(const [where,offset,left,sibling] of inputs) {
    for(const op of ['Delete','Enter','Backspace','中','paste','olist','italic']) {
      await start(where);
      const before=await state();
      await action(op);
      const after=await state();
      await sendChars('中');
      const typed=await state();
      const format=op==='olist'||op==='italic';
      const prefix=left?.replace('¦','');
      const inserted=op==='Enter'?prefix+sibling+'¦':op==='paste'?prefix+'新**内容**¦':
        op==='中'?left?.replace('¦','中¦'):op==='olist'&&left?converted(where,left):left;
      const result=op==='olist'?ordered(offset):op==='italic'?italic(offset):
        left?inserted.replace('¦','')+following+note:raw;
      const withChar=left?inserted.replace('¦','中')+following+note:result;
      const original=s=>matches(s,raw)&&same(s.bounds,before.bounds)&&!s.undo;
      const selected=before.bounds.slice();
      if(op==='olist') selected.splice(1,2,2,8);
      const edited=s=>matches(s,result)&&(format||!left?same(s.bounds,selected):!s.bounds&&s.focus);
      const written=s=>matches(s,withChar)&&(left?!s.bounds&&s.focus:same(s.bounds,selected));
      const history=[];
      if(left||format) {
        if(left) {await undo();history.push(await state());}
        await undo();history.push(await state());
        await redo();history.push(await state());
        if(left) {await redo();history.push(await state());}
      }
      const replay=left?edited(history[0])&&original(history[1])&&edited(history[2])&&written(history[3]):
        format?original(history[0])&&edited(history[1]):original(after)&&original(typed);
      const ok=before.bounds[0]===offset && before.bounds[3] && edited(after) && written(typed) && replay;
      rec('object range '+where+' '+op+' + 中 and replay',ok,
        ok?{offset,result:typed.raw}: {before,after,typed,history,result,withChar});
    }
  }

  // These pairs have identical visible offsets. Check the actual source
  // column and the next insertion after a round trip through CodeMirror.
  for(const [where,line,ch] of [
    ['boxBefore',1,4],['boxAfter',1,8],['taskStart',1,8],
    ['noteBefore',0,first.indexOf('[')],['noteAfter',0,first.length],
    ['tableBefore',3,2],['cellStart',3,4],['cell',3,5],
    ['tableAfter',5,table.split('\n')[2].length],['cellEnd',5,11]
  ]) {
    const crlf=raw.replaceAll('\n','\r\n');
    await start(where,crlf);
    const mapped=await call(()=>{
      const a=window.__app;
      a.setMode('source');
      const {anchor,head}=a.sourcePane.cm.listSelections()[0];
      a.setMode('live');
      return [anchor.line,anchor.ch,head.line,head.ch];
    });
    const before=await state();
    await sendChars('中');
    const typed=await state();
    const left=inputs.find(row=>row[0]===where)[2];
    const expected=left?(left.replace('¦','中')+following+note).replaceAll('\n','\r\n'):crlf;
    rec('object edge through source '+where,same(mapped,[11,5,line,ch]) && before.raw===crlf &&
      before.bounds?.[3] && matches(typed,expected) && (left?typed.focus:!typed.undo),{mapped,before,typed});
  }

  // Whole-block and insertion paths must not bypass partial-object checks.
  for(const [name,md,from,to] of [
    ['first block to task','甲乙\n\n'+quote,[0,0],[2,13]],
    ['first block to cell','甲乙\n\n'+quote,[0,0],[2,18]],
    ['cell to end of document',raw,[0,18],[4,null]],
    ['cell to untouched paragraph',raw,[0,18],[4,0]],
    ['two partial tasks','- [x] 甲乙\n- [ ] 丙丁',[0,1],[0,3]],
    ['partial note identifier',raw.replace('[^一]','[^一二]'),[0,10],[4,5]],
    ['partial grapheme',raw.replace('粗体','e\u0301体'),[0,5],[4,5]]
  ]) {
    await call(async (md,from,to)=>{
      const a=window.__app,e=a.editor;
      await a.openText(md,'部分对象.md',null);
      const point=([blockIdx,offset])=>({blockIdx,blockId:a.blocks[blockIdx].id,charOffset:offset??Infinity});
      a.dom.scroller.focus({preventScroll:true});
      e.showSelection(point(from),point(to),true);
    },md,from,to);
    const prev=await state();
    for(const op of ['Delete','Enter','Backspace','paste','中']) await action(op);
    const next=await state();
    rec('partial object protected '+name,prev.bounds?.[3] && same(prev.bounds,next.bounds) &&
      next.raw===md && !next.undo && !await run('window.__app.dirty'),{prev,next});
  }

  const points=await call(async md=>{
    const a=window.__app;
    await a.openText(md,'拖选.md',null);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    function xy(el,i) {
      const r=document.createRange();
      r.setStart(el.firstChild,i);
      r.collapse(true);
      const box=r.getBoundingClientRect();
      return [Math.round(box.left),Math.round(box.top+box.height/2)];
    }
    return [...xy(a.virt.getMountedElement(4).querySelector('p'),5),
      ...xy(a.virt.getMountedElement(0).querySelector('.mf-li-task p'),3)];
  },raw);
  await sendMouseDrag(...points,true);
  const selected=await state();
  await sendKey('Enter'); await sendChars('中');
  const continued=await state();
  await undo(); await undo();
  const restored=await state();
  rec('object range real drag into checked task, Enter, 中 and two undos',
    same(selected.bounds?.slice(0,4),[13,4,5,true]) &&
    matches(continued,first+'\n> - [x] 第二项\n> - [ ] 中'+following+note) &&
    matches(restored,raw) && same(selected.bounds,restored.bounds),{selected,continued,restored});

  for(const row of ['> | 甲   |      |','> | 甲 |','> |    | 乙 |','> | 甲\\|乙 |  丙   |']) {
    const source=raw.replace('> | 甲   | 乙   |',row);
    await start('last',source,false);
    const before=await state();
    await sendKey('Delete'); await sendChars('中');
    const typed=await state();
    await undo(); await undo();
    const back=await state();
    rec('keep untouched cells when editing after '+row,
      typed.raw===source.slice(0,source.indexOf('最后一段'))+'中'+following+note &&
      back.raw===source && same(before.bounds,back.bounds) && !back.bounds[3],{before,typed,back});
  }
  const emptyCell=raw.replace('甲   | 乙','甲   |  ');
  await start('last',emptyCell);
  await call(()=>{
    const a=window.__app,e=a.editor;
    const cell=a.virt.getMountedElement(0).querySelector('td:last-child');
    e.showSelection(e.docPointFromDom(cell,0),e.getDocSelectionBounds().end,true);
  });
  const empty=await state();
  await sendKey('Delete'); await sendChars('中');
  const protectedCell=await state();
  rec('empty final cell does not select the following paragraph',empty.bounds.at(-1)?.kind==='cell' &&
    same(protectedCell.bounds,empty.bounds)&&protectedCell.raw===emptyCell&&!protectedCell.undo,{empty,protectedCell});
};
