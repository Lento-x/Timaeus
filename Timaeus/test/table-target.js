'use strict';

// The floating toolbar and context menu show the row and column interval
// that will actually be modified. No controls belong to the editable DOM.
module.exports=async function({run,rec,sendChars,sendKey,sendMouseClick,win,shot,wait}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=async(raw,r,c)=>{
    await call(async(raw,r,c)=>{
      const a=__app,e=a.editor;
      a.setMode('live');
      await a.openText(raw,'桥上水位.md',null);
      const i=a.blocks.findIndex(b=>b.type==='table');
      a.virt.scrollToIndex(i,'start');
      e.enter(i);
      e.focusCell(e.activeView().querySelector('table').rows[r].cells[c],false);
    },raw,r,c);
    await wait(120);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,v=e.activeView(),s=getSelection();
    const p=s.focusNode,cell=(p?.parentElement?.closest('td,th')||p?.closest?.('td,th'));
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),active:!!v&&document.activeElement===v,
      pos:cell?[cell.parentElement.rowIndex,cell.cellIndex]:null,
      reversed:!!(s.rangeCount&&!s.isCollapsed&&s.anchorNode===s.getRangeAt(0).endContainer),
      hist:[a.doc.undoStack.length,e._draftHistory?.pos]};
  });
  const read=()=>call(()=>{
    const a=__app,f=document.getElementById('table-tools-float');
    function labels(el,attr){
      const select=name=>el.querySelector('['+attr+'="'+name+'"]')?.textContent.trim();
      return {row:select('rowDel'),col:select('colDel'),place:el.querySelector('.mf-tbl-pos')?.textContent};
    }
    const r=f.getBoundingClientRect(),cell=a.editor._activeCell.getBoundingClientRect();
    return {tools:labels(f,'data-tbl-act'),
      menu:labels(a.dom.ctxTableSection,'data-ctx-tbl'),float:!f.classList.contains('hidden'),
      overlap:Math.max(0,Math.min(r.bottom,cell.bottom)-Math.max(r.top,cell.top)),
      toastBottom:Math.round(a.dom.toast.getBoundingClientRect().bottom),
      box:[r.top,r.bottom,cell.top,cell.bottom].map(Math.round)};
  });
  const menu=()=>call(()=>{
    const e=__app.editor,cell=e._activeCell,r=cell.getBoundingClientRect();
    cell.dispatchEvent(new MouseEvent('contextmenu',{clientX:r.left+8,clientY:r.top+6,bubbles:true,cancelable:true}));
  });
  const del=async(menu=false)=>{
    await call(menu=>{
      const a=__app;
      const b=menu?a.dom.ctxTableSection.querySelector('[data-ctx-tbl="colDel"]'):
        document.querySelector('#table-tools-float [data-tbl-act="colDel"]');
      b.click();
    },menu);await wait(65);
  };
  const undo=()=>sendKey('Z',['control']);
  await open('| 地点 | 尺读数 |\n| --- | ---: |\n| 西桥 | 二尺 |',0,1);
  const position=await call(()=>{
    const e=__app.editor,view=e.activeView(),cell=view.querySelector('td'),bar=document.getElementById('table-tools-float');
    const prefix=()=>{
      const r=new Range();
      r.selectNodeContents(view);
      r.setEndBefore(cell);
      return r.toString();
    };
    const before=prefix();
    e.focusCell(cell,true);
    return {before,after:prefix(),where:bar.querySelector('.mf-tbl-pos').textContent,
      above:bar.offsetWidth>0&&!view.querySelector('.mf-table-tools')&&
        bar.getBoundingClientRect().bottom<=view.querySelector('table').getBoundingClientRect().top+1};
  });
  rec('changing the table tool labels leaves the IME text before the cell stable',
    position.before===position.after&&position.where==='第 2 行 · 第 1 列'&&position.above,position);
  const layout=await call(()=>{
    const a=__app,e=a.editor,root=e.activeView(),menu=a.dom.ctxTableSection;
    const bar=document.getElementById('table-tools-float').cloneNode(true);
    bar.removeAttribute('id');
    e.syncTableMenu(menu,root.querySelector('table'),e._activeCell);
    const actions=[...bar.querySelectorAll('[data-tbl-act]')], pairs=actions.every(b=>{
      const twin=menu.querySelector('[data-ctx-tbl="'+b.dataset.tblAct+'"]');
      const svg=el=>el.querySelector('use')?.getAttribute('href');
      return twin && (b.classList.contains('danger') ||
        (b.ariaLabel && b.title && svg(b) && document.querySelector(svg(b)) && svg(b)===svg(twin)));
    });
    bar.style.cssText='position:fixed;top:0;left:0';
    document.body.append(bar);
    const heights=[];
    try {
      let clipped=false,labels=[];
      for(const width of [230,303,364,420,510,630,660,738]){
        bar.style.width=width+'px';
        const box=bar.getBoundingClientRect();
        heights.push(bar.offsetHeight);
        if(width===660)labels=[...bar.querySelectorAll('.mf-tbl-add span')].filter(el=>el.offsetWidth).map(el=>el.textContent);
        clipped ||= bar.scrollWidth>bar.clientWidth+1||actions.some(b=>{
          const r=b.getBoundingClientRect();
          return r.width<24||r.height<24||r.left<box.left-1||r.right>box.right+1;
        });
      }
      return {count:actions.length,pairs,heights,clipped,labels};
    } finally { bar.remove(); }
  });
  rec('nine readable table actions share their icons with the menu and lose rows as space grows',
    layout.count===9&&layout.pairs&&!layout.clipped&&layout.labels.join()==='上行,下行,左列,右列'&&
    layout.heights[1]<=70&&layout.heights.at(-1)<=40&&
    layout.heights.every((h,i,a)=>!i||h<=a[i-1]),layout);
  const water='| 地点 | 读数 | 记事 |\r\n|:----|----|:----|\r\n| 西桥 | 二尺 | 轻舟 |\r\n| 北岸 | 四尺 | 潮生 |\r\n';
  for(const [action,row,col,text,marker] of [
    ['alignLeft',1,1,'二尺中',':----'],['alignCenter',1,1,'二尺中',':----:'],['alignRight',1,1,'二尺中','----:'],
    ['rowAbove',1,1,'中'],['rowBelow',2,1,'中'],['colLeft',1,1,'中'],['colRight',1,2,'中'],
    ['rowDel',1,1,'四尺中'],['colDel',1,1,'轻舟中']
  ]){
    await open(water,1,1);
    const [x,y]=await call(action=>{
      const b=document.querySelector('#table-tools-float [data-tbl-act="'+action+'"]'),r=b.getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2];
    },action);
    const z=win.webContents.getZoomFactor();
    await sendMouseClick(Math.round(x*z),Math.round(y*z));
    const after=await state();
    await sendChars('中');const typed=await state();
    await undo();const step=await state();
    await undo();const back=await state();
    rec('table '+action+' click, immediate 中 and two undos target the right cell',
      after.active&&after.raw!==water&&String(after.pos)===String([row,col])&&
      (!marker||after.raw===water.replace('|----|','|'+marker+'|'))&&
      typed.raw.split('\n')[row+1].split('|')[col+1].trim()===text&&typed.raw.replace('中','')===after.raw&&
      step.raw===after.raw&&back.active&&back.raw===water&&String(back.pos)==='1,1',
      {pos:after.pos,typed:typed.raw,step:step.raw===after.raw,back:back.pos});
  }
  const one=['| 渡口 |','| --- |','| 石桥 |'];
  for(const [name,nl,first,last] of [['only','\n','',''],['between','\r\n','上文。\r\n\r\n','\r\n\r\n下文。  \n'],['last','\n','上文。\n\n','']]){
    const raw=first+one.join(nl)+last;
    await open(raw,1,0);await menu();await wait(65);
    const labels=await read();
    if(name==='between'&&shot)await shot('table-delete');
    rec('table single column is explicitly labelled before removal '+name,
      labels.tools.col==='删整表'&&labels.menu.col?.includes('整表')&&labels.tools.place?.includes('第 2 行'),labels);
    await del(true);const empty=await state();
    await sendChars('中');const more=await state();
    await undo();const oneStep=await state();
    await undo();const back=await state();
    rec('table removal leaves a writable paragraph at the former table '+name,
      empty.active&&!empty.raw.includes('石桥')&&more.raw===first+'中'+last&&
      oneStep.raw===empty.raw&&back.raw===raw&&String(back.pos)==='1,0',{empty,more,oneStep,back});
  }

  await open('| 名称 | 水位 |\n| --- | --- |',0,1);
  const instant=await call(()=>{
    const t=__app.editor.activeView().querySelector('table'),cells=t.rows[0].cells;
    const remove=document.querySelector('#table-tools-float [data-tbl-act="rowDel"]');
    remove.click();
    const untouched=t.rows.length===1&&cells[0].textContent==='名称';
    getSelection().setBaseAndExtent(cells[1],0,cells[0],0);
    remove.click(); // no selectionchange has fired yet
    return {untouched,empty:t.rows.length===2&&![...t.rows].some(r=>r.textContent.replace(/\u200b/g,'').trim())};
  });
  rec('header click uses the current selection even before selectionchange',instant.untouched&&instant.empty,instant);

  const wide=['江面','---','西桥'].map(text=>'| '+(text+' | ').repeat(32)).join('\n');
  await open(wide,1,30);
  const horizontal=await call(()=>{
    const wrap=__app.editor.activeView().querySelector('.mf-table-wrap');
    wrap.scrollLeft=wrap.scrollWidth;
    const rect=wrap.getBoundingClientRect(),buttons=document.querySelectorAll('#table-tools-float [data-tbl-act]');
    const shown=[...buttons].filter(b=>{
      const r=b.getBoundingClientRect();
      return r.left>=rect.left-1&&r.right<=rect.right+1;
    });
    return {scroll:wrap.scrollLeft,shown:shown.length};
  });
  rec('wide table keeps all nine actions visible at the far edge',horizontal.scroll>0&&horizontal.shown===9,horizontal);

  const sheet=['水位变化','---','第一次观测','第二次观测'].map(t=>'| '+(t+' | ').repeat(14)).join('\n');
  await open(sheet,1,13);
  await call(()=>{
    const wrap=__app.editor.activeView().querySelector('.mf-table-wrap');
    wrap.scrollLeft=wrap.scrollWidth;
  });
  const location=()=>call(()=>{
    const cell=__app.editor._activeCell,wrap=cell.closest('.mf-table-wrap');
    const r=cell.getBoundingClientRect(),box=wrap.getBoundingClientRect();
    const t=document.createRange();t.selectNodeContents(cell.closest('table').rows[0].cells[0]);
    const lines=new Set([...t.getClientRects()].filter(q=>q.width).map(q=>Math.round(q.top))).size;
    return {visible:r.left>=box.left-1&&r.right<=box.right+1,line:cell.parentElement.rowIndex,
      col:cell.cellIndex,headerLines:lines,scroll:Math.round(wrap.scrollLeft)};
  });
  const first=await location();
  await sendKey('Tab');await wait(66);const next=await location();
  await sendKey('Tab',['shift']);await wait(66);const prev=await location();
  rec('wide table Tab and Shift+Tab follow the cell across row boundaries without stacking a short header',
    first.headerLines===1&&first.visible&&next.visible&&next.line===2&&next.col===0&&prev.visible&&prev.col===13&&prev.line===1,
    {first,next,prev});

  const line='| 江面 | 水深 | 天气 | 潮汐 |';
  const raw=[line,'| --- | ---: | --- | --- |',...Array.from({length:46},(_,i)=>'| 西桥'+i+' | 两尺 | 阴 | 涨 |')].join('\n')+'\n';
  await open(raw,3,2);
  await call(()=>{
    const v=__app.editor.activeView(),t=v.querySelector('table');
    getSelection().setBaseAndExtent(t.rows[3].cells[2].firstChild,1,t.rows[1].cells[1].firstChild,0);
  });
  await wait(96);await menu();await wait(65);
  const selected=await read();
  rec('table reverse selection exposes the full row and column interval in both menus',
    [selected.tools.row,selected.menu.row].every(v=>v?.includes('2–4'))&&
    [selected.tools.col,selected.menu.col].every(v=>v?.includes('2–3')),selected);
  await del(true);const cut=await state();
  await sendChars('中');const updated=await state();
  await undo();await undo();const restored=await state();
  rec('table deletion matches the column interval, then inserts 中 and restores the reverse range',
    cut.raw.includes('潮汐')&&!cut.raw.includes('天气')&&!cut.raw.includes('两尺')&&
    updated.raw===cut.raw.replace('西桥2 | 涨','西桥2 | 涨中')&&restored.raw===raw&&restored.reversed,
    {cut:cut.raw.slice(0,110),more:updated.raw.slice(0,110),back:restored.pos,rev:restored.reversed});
  await open(raw,18,1);
  await call(()=>{
    const a=__app,e=a.editor,s=a.dom.scroller,t=e._activeCell;
    s.scrollTop+=t.getBoundingClientRect().top-s.getBoundingClientRect().top-8;
    a.toast('还在校对第 19 行。');
  });
  await wait(230);
  const sticky=await read();
  if(shot)await shot('table-sticky');
  rec('table pinned tools leave the active cell unobstructed and identify its coordinates',
    sticky.float&&!sticky.overlap&&sticky.toastBottom<sticky.box[0]&&sticky.tools.place?.includes('第 19 行')&&
      sticky.tools.place.includes('第 2 列'),sticky);
};
