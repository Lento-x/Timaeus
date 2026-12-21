'use strict';

module.exports = async function({run,rec,sendKey,sendChars,sendMouseDrag,win,wait}) {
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
};
