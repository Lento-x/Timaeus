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
  const box=()=>call(()=>{
    const a=__app,e=a.editor,t=a.dom.content.querySelector('table'),cell=t.rows[1].cells[1];
    const b=document.getElementById('table-tools-float'),button=b.querySelector('.mf-tbl-toggle');
    const r=el=>el.getBoundingClientRect(),sel=getSelection();
    const center=el=>[r(el).x+r(el).width/2,r(el).y+r(el).height/2];
    const field=sel.focusNode?.closest?.('td,th')||sel.focusNode?.parentElement?.closest('td,th');
    const page=r(a.dom.scroller),bar=r(b),wrap=r(t);
    const visible=el=>!!el.offsetWidth&&getComputedStyle(el).visibility==='visible';
    const outside=[...a.dom.content.querySelectorAll('p')].find(p=>p.textContent.includes('倒影'));
    return {cell:center(cell),toggle:center(button),outside:outside&&center(outside),top:wrap.top,
      height:wrap.height,scroll:a.dom.scroller.scrollTop,inBody:!!a.dom.content.querySelector('.mf-table-tools'),
      visible:visible(b),fold:visible(button)&&!visible(b),above:bar.bottom<=wrap.top+1,
      within:bar.top>=page.top-1&&bar.bottom<=page.bottom+1&&bar.left>=page.left-1&&bar.right<=page.right+1,
      clear:bar.bottom<=r(cell).top+1||bar.top>=r(cell).bottom-1,
      active:field===cell&&document.activeElement===e.activeView(),clean:!a.dirty&&!e.changed};
  });
  const followCell=()=>call(()=>{
    const track=()=>{
      const cell=__app.dom.content.querySelector('table')?.rows[1]?.cells[1];
      const r=cell?.getBoundingClientRect();
      if (r) {
        frames++;
        max=Math.max(max,Math.abs(r.x-x),Math.abs(r.y-y));
      }
      ticket=requestAnimationFrame(track);
    };
    const {x,y}=__app.dom.content.querySelector('table').rows[1].cells[1].getBoundingClientRect();
    let frames=0,max=0,ticket;
    window.stopCellCheck=()=>{
      cancelAnimationFrame(ticket);
      delete window.stopCellCheck;
      return {frames,max};
    };
    track();
  });
  const click=async point=>{
    const z=web.getZoomFactor();
    await sendMouseClick(...point.map(v=>Math.round(v*z)));
    await wait(80);
  };
  const table='| 地点 | 水位 | 记事 |\n| :---- | ----: | :---- |\n| 西桥 | 二尺 | 轻舟 |\n| 北岸 | 四尺 | 潮生 |';
  const body='轻舟随水而去。\n\n'+table+'\n\n倒影又落回水里。';
  const quote='> '+body.replaceAll('\n','\n> ').replaceAll('> \n','>\n');
  const saved=await call(()=>!__app.dom.outline.classList.contains('hidden'));
  try {
    for (const [name,w,h,z,text] of [
      ['paragraph',1170,738,1,'## 北岸\n\n'+body],
      ['quotation',1010,668,1,quote],
      ['list inside quote',1050,700,1.25,'> - 随水\n>\n>   '+table.replaceAll('\n','\n>   ')+'\n>\n>   倒影。'],
      ['narrow',740,690,1.5,body],
      ['top',740,560,2,table]
    ]){
      await resize(w,h,z);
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
        active.visible&&active.within&&active.clear&&(name==='top'||active.above)&&
        folded.fold&&folded.toggle.every((v,i)=>stable(v,active.toggle[i]))&&again.visible&&
        await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()))===raw,{motion,start,active,folded,again,end});
    }

    await resize(1180,760);
    await open(table);
    await call(()=>{
      const e=__app.editor;e.enter(0);
      e.selectText(e.activeView(),'二尺');
      const s=getSelection();s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    });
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
    await resize(...size,zoom);
  }
};
