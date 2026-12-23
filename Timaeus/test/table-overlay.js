'use strict';

// Measure the same rendered cell, in window coordinates, throughout the
// gesture. Checking only scrollTop would miss an extra row inside the table.
module.exports=async function({run,rec,sendKey,sendChars,sendMouseClick,win,wait,shot}) {
  const web=win.webContents,size=win.getContentSize(),zoom=web.getZoomFactor();
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const resize=async(w,h,z=1)=>{
    web.setZoomFactor(z);win.setContentSize(w,h);await wait(140);
  };
  const open=async text=>{
    await call(async text=>{
      const a=__app;
      a.setMode('live');await a.openText(text,'渡口.md',null);
      if(!a.dom.outline.classList.contains('hidden'))a.toggleOutline();
    },text);
    await wait(120);
  };
  const box=(index=0)=>call(index=>{
    const a=__app,e=a.editor,t=a.dom.content.querySelectorAll('table')[index],cell=t.rows[1].cells[1];
    const b=document.getElementById('table-tools-float'),button=b.querySelector('.mf-tbl-toggle');
    const r=el=>el.getBoundingClientRect(),sel=getSelection();
    const center=el=>[r(el).x+r(el).width/2,r(el).y+r(el).height/2];
    const field=sel.focusNode?.closest?.('td,th')||sel.focusNode?.parentElement?.closest('td,th');
    const page=r(a.dom.scroller),bar=r(b),wrap=r(t);
    const visible=el=>!!el.offsetWidth&&getComputedStyle(el).visibility==='visible';
    const outside=[...a.dom.content.querySelectorAll('p')].find(p=>p.textContent.includes('倒影'));
    const above=[...a.dom.content.querySelectorAll('.mf-h,.mf-p')].filter(p=>p.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
    const text=document.createRange();
    if(above)text.selectNodeContents(above);
    const actions=[...b.querySelectorAll('[data-tbl-act]')];
    const hit=actions.every(el=>r(el).width>=24&&r(el).height>=24&&r(el).left>=bar.left&&r(el).right<=bar.right);
    return {cell:center(cell),toggle:center(button),rowBelow:center(b.querySelector('[data-tbl-act=rowBelow]')),
      outside:outside&&center(outside),top:wrap.top,
      hit:actions.length===9&&hit,barHeight:bar.height,previous:above ? text.getBoundingClientRect().bottom-bar.top : 0,
      height:wrap.height,scroll:a.dom.scroller.scrollTop,inBody:!!a.dom.content.querySelector('.mf-table-tools'),
      visible:visible(b),fold:visible(button)&&!visible(b),above:bar.bottom<=wrap.top+1,
      within:bar.top>=page.top-1&&bar.bottom<=page.bottom+1&&bar.left>=page.left-1&&bar.right<=page.right+1,
      clear:bar.bottom<=r(cell).top+1||bar.top>=r(cell).bottom-1,
      active:field===cell&&document.activeElement===e.activeView(),clean:!a.dirty&&!e.changed};
  },index);
  const followCell=(row=1)=>call(row=>{
    const track=()=>{
      const cell=__app.dom.content.querySelector('table')?.rows[row]?.cells[1];
      const r=cell?.getBoundingClientRect();
      if (r) {
        frames++;
        max=Math.max(max,Math.abs(r.x-x),Math.abs(r.y-y),Math.abs(r.width-width));
      }
      ticket=requestAnimationFrame(track);
    };
    const {x,y,width}=__app.dom.content.querySelector('table').rows[row].cells[1].getBoundingClientRect();
    let frames=0,max=0,ticket;
    window.stopCellCheck=()=>{
      cancelAnimationFrame(ticket);
      delete window.stopCellCheck;
      return {frames,max};
    };
    track();
  },row);
  const click=async point=>{
    const z=web.getZoomFactor();
    await sendMouseClick(...point.map(v=>Math.round(v*z)));
    await wait(80);
  };
  const table='| 地点 | 水位 | 记事 |\n| :---- | ----: | :---- |\n| 西桥 | 二尺 | 轻舟 |\n| 北岸 | 四尺 | 潮生 |';
  const body='轻舟随水而去。\n\n'+table+'\n\n倒影又落回水里。';
  const quote='> '+body.replaceAll('\n','\n> ').replaceAll('> \n','>\n');
  const saved=await call(()=>!__app.dom.outline.classList.contains('hidden'));
  const originalSize=await call(()=>__app.settings.fontSize);
  const setSize=font=>call(font=>{
    const a=__app;
    if(a.settings.fontSize===font)return;
    a.settings.fontSize=font;
    a.applySettings();
    a.virt.invalidateAll();
  },font);
  try {
    for (const [name,w,h,z,text,font=originalSize] of [
      ['paragraph',1170,738,1,'## 北岸\n\n'+body],
      ['heading',1024,665,1,'### 西桥\n'+table+'\n\n倒影。'],
      ['quotation',1010,668,1,quote],
      ['list inside quote',1050,700,1.25,'> - 随水\n>\n>   '+table.replaceAll('\n','\n>   ')+'\n>\n>   倒影。'],
      ['small print',1170,738,1,body,12],
      ['small nested',1040,670,1.25,quote,13],
      ['narrow',740,690,1.5,body],
      ['top',740,560,2,table]
    ]){
      await resize(w,h,z);
      await setSize(font);
      const raw=text.replaceAll('\n','\r\n')+'\r\n';
      await open(raw);
      const start=await box();
      await followCell();
      await click(start.cell);
      const active=await box();
      if(shot&&name==='paragraph')await shot('table-above');
      await click(active.toggle);
      const folded=await box();
      await click(folded.toggle);
      const again=await box();
      if(again.outside)await click(again.outside);
      else {await sendKey('Escape');await wait(100);}
      const end=await box(),frames=[active,folded,again,end];
      const motion=await call(()=>stopCellCheck());
      const stable=(a,b)=>Math.abs(a-b)<.6;
      const stays=frames.every(frame=>stable(frame.top,start.top)&&stable(frame.height,start.height)&&
        stable(frame.scroll,start.scroll)&&frame.cell.every((v,i)=>stable(v,start.cell[i]))&&!frame.inBody&&frame.clean);
      rec('table open, fold, reopen and exit keep the cell and manuscript still in '+name,
        stays&&motion.frames>1&&motion.max<.6&&!start.visible&&!end.visible&&!end.fold&&active.active&&folded.active&&again.active&&
        active.visible&&active.within&&active.clear&&active.hit&&active.above&&active.barHeight<30&&active.previous<1&&
        folded.fold&&folded.toggle.every((v,i)=>stable(v,active.toggle[i]))&&again.visible&&
        await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()))===raw,{motion,start,active,folded,again,end});
    }

    // A link's address can change the intrinsic column widths and wrap
    // every preceding row, even though the toolbar itself floats.
    await resize(742,573,1.25);
    const line='| 西桥 | 柳 | 黄昏里的桥影 |  \r\n';
    const href='https://example.invalid/abcdefghijklmnopqrst';
    const linked='| 地点 | 读数 | 堤上 |\r\n|:-------- | ----: | :--- |\r\n'+
      line.repeat(12)+line.replace('柳','[**渡口**]('+href+')')+line.repeat(16);
    await open(linked);
    await call(()=>__app.dom.content.querySelector('table strong').scrollIntoView({block:'center'}));
    await wait(120);
    const measure=()=>call(()=>{
      const a=__app,e=a.editor,t=a.dom.content.querySelector('table'),s=getSelection();
      const r=t.querySelector('strong').getBoundingClientRect(),row=t.rows[13].getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(t);
      const html=e.extractCleanSelection(range).html;
      return {point:[r.x+r.width/2,r.y+r.height/2],y:row.y,scroll:a.dom.scroller.scrollTop,
        widths:[...t.rows[0].cells].map(c=>c.getBoundingClientRect().width),
        url:t.querySelector('.mf-delimiter-url')?.textContent,text:s.toString(),reverse:s.anchorOffset>s.focusOffset,
        clean:!/<col|mf-marker-columns|mf-delimiter/i.test(html)&&!/colgroup|mf-marker-columns/i.test(JSON.stringify(e._draftHistory?.entries)),
        markers:t.querySelectorAll('colgroup').length,focus:document.activeElement===e.activeView(),
        raw:a.doc.serializeDraft(e.snapshotEdit())};
    });
    const initial=await measure();
    await click(initial.point);
    const entered=await measure();
    const stableRow=state=>Math.abs(state.y-initial.y)<.6&&state.scroll===initial.scroll&&
      state.widths.every((v,i)=>Math.abs(initial.widths[i]-v)<.6);
    rec('revealing a bold link keeps its row and the other columns in place',
      entered.focus&&entered.url===href&&entered.raw===linked&&stableRow(entered)&&entered.clean,
      {top:[initial.y,entered.y],widths:[initial.widths,entered.widths],url:entered.url,clean:entered.clean});
    await call(()=>{
      const url=__app.editor.activeView().querySelector('.mf-delimiter-url').firstChild;
      getSelection().setBaseAndExtent(url,url.length,url,url.length-3);
    });
    await wait(90);
    await sendChars('z');
    const changed=await measure();
    await sendKey('Z',['control']);await wait(115);
    const undone=await measure();
    rec('editing a wrapped destination and undoing it restores the reverse URL range without column data',
      changed.raw===linked.replace(href,href.slice(0,-3)+'z')&&changed.clean&&
      undone.raw===linked&&undone.reverse&&undone.text==='rst'&&undone.clean&&undone.focus,
      {href:changed.url,undo:undone.url,text:undone.text,reverse:undone.reverse,clean:undone.clean});
    const add=await call(()=>{
      const r=document.querySelector('#table-tools-float [data-tbl-act=colRight]').getBoundingClientRect();
      return [r.left+r.width/2,r.top+r.height/2];
    });
    await click(add);
    const newCell=await call(()=>{
      const a=__app,c=a.dom.content.querySelector('table').rows[13].cells[2],r=c.getBoundingClientRect();
      const page=a.dom.scroller.getBoundingClientRect();
      return {target:c.contains(getSelection().focusNode),visible:r.top>=page.top-1&&r.bottom<=page.bottom+1,y:r.y};
    });
    await sendChars('中');
    const withColumn=await measure();
    await sendKey('Z',['control']);
    await sendKey('Z',['control']);await wait(105);
    const original=await measure();
    rec('inserting a column beside an open destination keeps the new cell visible before 中 and undo restores the link',
      newCell.target&&newCell.visible&&!withColumn.markers&&withColumn.raw.includes(']('+href+') | 中 | 黄昏里的桥影 |')&&
      original.raw===linked&&original.text==='rst'&&original.reverse,{newCell,restored:original.text,reverse:original.reverse});
    await resize(750,510,2);
    await call(()=>__app.dom.content.querySelector('table').rows[14].cells[2].scrollIntoView({block:'center',inline:'nearest'}));
    await wait(125);
    const nextCell=()=>call(()=>{
      const c=__app.dom.content.querySelector('table').rows[14].cells[2],r=c.getBoundingClientRect();
      return {point:[r.left+26,r.top+18],active:c.contains(getSelection().focusNode)};
    });
    const next=await nextCell();
    await click(next.point);
    const landed=await nextCell(),left=await measure();
    await sendChars('中');
    const continued=await measure();
    await sendKey('Z',['control']);
    rec('closing a tall link keeps the next row under the pointer and 中 in the clicked cell',
      landed.active&&Math.abs(next.point[1]-landed.point[1])<.6&&!left.markers&&!left.url&&left.raw===linked&&left.clean&&
      continued.raw.split('\r\n')[15].includes('黄中昏')&&(await measure()).raw===linked,
      {next,landed,markers:left.markers,line:continued.raw.split('\r\n')[15]});

    await resize(1180,760);
    const sheet=['水位','---',...Array(18).fill('西桥')].map(t=>'| '+(t+' | ').repeat(13)).join('\n');
    await open(sheet);
    const widths=await call(()=>{
      const e=__app.editor;
      e.enter(0);
      const t=e.activeView().querySelector('table'),wrap=t.closest('.mf-table-wrap');
      const b=document.getElementById('table-tools-float'),s=getSelection();
      s.setBaseAndExtent(t.rows[12].cells[12].firstChild,1,t.rows[7].cells[10].firstChild,0);
      let height=Infinity;
      const steps=[],faults=[];
      for (let w=352;w<=740;w+=4) {
        wrap.style.width=w+'px';
        e.updateFloatingTableTools();
        if (b.offsetHeight!==height) steps.push([w,b.offsetHeight]);
        if (!b.offsetHeight||b.offsetHeight>height||b.scrollWidth>b.clientWidth+1||
            !b.innerText.includes('8–13')||!b.innerText.includes('11–13')) faults.push(w);
        height=b.offsetHeight;
      }
      wrap.style.removeProperty('width');
      return {faults,steps,reverse:s.anchorNode===t.rows[12].cells[12].firstChild};
    });
    rec('growing the overlay preserves multi-digit deletion ranges and never adds a row',
      widths.reverse&&!widths.faults.length&&widths.steps.length>1&&widths.steps.at(-1)[1]<30,widths);

    await open(table+'\n\n'+'沿岸记事。\n\n'.repeat(60));
    const start=await box();
    await click(start.cell);
    await click((await box()).toggle);
    const scroll=y=>call(y=>{__app.dom.scroller.scrollTop=y;},y);
    await scroll(400);await wait(120);const away=await box();
    await scroll(0);await wait(120);const back=await box();
    rec('scrolling away and back keeps the current table folded',
      !away.visible&&!away.fold&&back.fold&&back.active&&back.clean,{away,back});

    const selectDepth=async()=>{
      await open(table);
      await call(()=>{
        const e=__app.editor;e.enter(0);
        e.selectText(e.activeView(),'二尺');
        const s=getSelection();s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
      });
    };
    await selectDepth();
    await wait(120);
    const before=await box();
    await click(before.toggle);
    const selected=()=>call(()=>{
      const a=__app,s=getSelection();
      return {text:s.toString(),reverse:s.anchorOffset>s.focusOffset,
        raw:a.doc.serializeDraft(a.editor.snapshotEdit()),focus:document.activeElement===a.editor.activeView()};
    });
    const held=await selected();
    await sendChars('中');const typed=await selected();
    await sendKey('Z',['control']);const undo=await selected();
    rec('folding preserves a backward range, immediate 中 and undo inside the cell',
      held.reverse&&held.focus&&held.text==='二尺'&&typed.raw===table.replace('二尺','中')&&
      undo.raw===table&&undo.focus&&undo.reverse&&undo.text==='二尺',{held,typed,undo});

    // Two tables in the same list item share one editable block and one toolbar.
    const pair=['> - 去程','>',...table.split('\n').map(line=>'>   '+line),'>','>   回程。','>',
      '>   | 岸边 | 水尺 |','>   | :--- | ---: |','>   | 南岸 | 三尺 |',''].join('\r\n');
    await open(pair);
    const second=await box(1);
    await click((await box()).cell);
    await click((await box()).toggle);
    const firstFolded=(await box()).fold;
    await click(second.cell);
    const switched=await box(1);
    await click(switched.rowBelow);
    await sendChars('中');
    const added=(await selected()).raw;
    await sendKey('Z',['control']);
    const empty=(await selected()).raw;
    await sendKey('Z',['control']);
    rec('folding one nested table leaves the next table open for insertion, 中 and two undos',
      firstFolded&&switched.active&&switched.visible&&switched.above&&switched.top===second.top&&
      added===pair+'>   |  | 中 |\r\n'&&empty===pair+'>   |  |  |\r\n'&&(await selected()).raw===pair,
      {firstFolded,switched,added,empty});

    // A real pointer down on a disabled native button can blur the field
    // and commit "zhong". A synthetic .click() would miss that failure.
    const disconnect=require('./debug-session')(web.debugger);
    try {
      const compose=text=>web.debugger.sendCommand('Input.imeSetComposition',
        {text,selectionStart:text.length,selectionEnd:text.length});
      const inspect=act=>call(act=>{
        const e=__app.editor,b=document.getElementById('table-tools-float');
        const controls=[...b.querySelectorAll('[data-tbl-act]')];
        const r=b.querySelector('[data-tbl-act='+act+']').getBoundingClientRect();
        const t=e.activeView()?.querySelector('table');
        return {composing:e.composing,dim:[t?.rows.length,t?.rows[0].cells.length],
          point:[r.x+r.width/2,r.y+r.height/2],locked:controls.filter(el=>el.ariaDisabled==='true').length};
      },act);
      for(const act of ['colDel','rowBelow']){
        await selectDepth();
        await compose('zhong');await wait(80);
        const pending=await inspect(act);
        await click(pending.point);
        const during=await inspect(act);
        if(act==='colDel')await web.debugger.sendCommand('Input.insertText',{text:'中'});
        else await compose('');
        await wait(70);
        const confirmed=await selected(),released=await inspect(act);
        if(act==='colDel')await sendKey('Z',['control']);
        const restored=await selected();
        rec(act+' cannot end composition, alter the table or move the IME target',
          pending.locked===9&&during.composing&&during.dim.join()==='3,3'&&
          !released.composing&&!released.locked&&confirmed.focus&&
          confirmed.raw===(act==='colDel'?table.replace('二尺','中'):table)&&
          restored.focus&&restored.raw===table&&restored.text==='二尺'&&restored.reverse,
          {pending,during,confirmed,released,restored});
      }

      // A long, unbroken candidate can squeeze the neighbouring column.
      // Nothing is wrong after confirmation, but every preceding row has
      // briefly wrapped while the author was still reading the candidates.
      const line='| 西桥 | 柳 | 黄昏里的桥影留在渡口的簿子上 |  \r\n';
      const sample='| 地点 | 读数 | 堤上 |\r\n|:---- | ----: | :--- |\r\n'+
        line.repeat(12)+line.replace('柳','轻舟')+line.repeat(18);
      await resize(755,570,1.25);
      await open(sample);
      await call(()=>{
        const e=__app.editor;
        e.enter(0);
        const cell=e.activeView().querySelector('table').rows[13].cells[1];
        getSelection().setBaseAndExtent(cell.firstChild,2,cell.firstChild,0);
        cell.scrollIntoView({block:'center'});
      });
      await wait(130);
      await followCell(13);
      for (const text of ['q','qingzhouyiguowanzhongshan','zhong']) {
        await compose(text);await wait(80);
      }
      const motion=await call(()=>stopCellCheck());
      const pending=await inspect('colDel');
      const copyClean=await call(()=>{
        const e=__app.editor,r=document.createRange();
        r.selectNodeContents(e.activeView().querySelector('table'));
        return !/mf-preedit|mf-marker-columns|<col/i.test(e.extractCleanSelection(r).html);
      });
      await web.debugger.sendCommand('Input.insertText',{text:'中'});await wait(120);
      const confirmed=await selected();
      const clean=await call(()=>{
        const e=__app.editor;
        return !e.activeView().querySelector('.mf-preedit,colgroup')&&
          !/mf-preedit|mf-marker-columns/.test(JSON.stringify(e._draftHistory.entries));
      });
      await sendKey('Z',['control']);
      const restored=await selected();
      rec('a long IME candidate wraps in its own cell without reflowing earlier rows',
        motion.frames>2&&motion.max<.6&&pending.composing&&clean&&copyClean&&confirmed.focus&&confirmed.raw===sample.replace('轻舟','中')&&
        restored.focus&&restored.raw===sample&&restored.reverse&&restored.text==='轻舟',
        {motion,pending,clean,copyClean,undo:restored.text,reverse:restored.reverse});
      await resize(1180,760);
    } finally { disconnect(); }

    await open('| 姓名 | 分数 |\n| --- | --- |\n| 张三 | 95 |\n');
    const rows=await call(()=>{
      const a=__app;a.editor.enter(0,{atStart:true});
      const bar=document.getElementById('table-tools-float');
      const shown=bar.offsetWidth>0&&!a.dom.content.contains(bar);
      bar.querySelector('[data-tbl-act=alignCenter]').click();
      bar.querySelector('[data-tbl-act=rowBelow]').click();
      document.execCommand('insertText',false,'李四');
      return {shown,count:a.dom.content.querySelectorAll('table tr').length};
    });
    await wait(150);if(shot)await shot('21-table-tools');
    const result=await call(()=>__app.serialize());
    rec('table toolbar aligns and inserts a writable row',
      rows.shown&&rows.count===3&&result.includes(':---:')&&result.includes('李四'),{rows,result});

    await open('# 长表\n\n| 编号 | 项目 | 说明 |\n| --- | --- | --- |\n'+
      Array.from({length:45},(_,i)=>'| '+(i+1)+' | 条目 | 观测记录 |').join('\n')+'\n');
    const sticky=await call(async()=>{
      const a=__app,e=a.editor,idx=a.blocks.findIndex(b=>b.type==='table');
      const t=a.virt.nodes.get(idx).querySelector('table'),bar=document.getElementById('table-tools-float');
      const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const above=()=>bar.offsetWidth>0&&bar.getBoundingClientRect().bottom<=t.getBoundingClientRect().top+1;
      e.enter(idx,{atStart:true});await frame();
      const first=above(),target=t.rows[30].cells[1];
      target.scrollIntoView({block:'center'});await frame();
      e.focusCell(target,false);await frame();
      const edge=bar.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top;
      const width=bar.offsetWidth;
      bar.querySelector('[data-tbl-act=rowBelow]').click();
      await frame();
      const dim=bar.querySelector('.mf-tbl-dim').textContent;
      return {first,edge,width,dim,rows:t.rows.length,editing:e.editing===idx};
    });
    if(shot)await shot('26-table-sticky-tools');
    const after=await call(async()=>{
      const a=__app,bar=document.getElementById('table-tools-float');
      a.dom.scroller.scrollTop=0;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const above=bar.offsetWidth>0&&bar.getBoundingClientRect().bottom<=a.dom.content.querySelector('table').getBoundingClientRect().top;
      a.editor.commit(false);
      return {above,hidden:!bar.offsetWidth};
    });
    rec('long table pins the same controls, inserts a row, returns above the table and closes on commit',
      sticky.first&&sticky.edge>=0&&sticky.edge<=16&&sticky.width>=200&&sticky.editing&&
      sticky.rows===47&&sticky.dim==='47 × 3'&&after.above&&after.hidden,{sticky,after});
  } finally {
    await call(saved=>{
      window.stopCellCheck?.();
      const a=__app;a.editor.commit(false);
      if(saved===a.dom.outline.classList.contains('hidden'))a.toggleOutline();
    },saved);
    await setSize(originalSize);
    await resize(...size,zoom);
  }
};
