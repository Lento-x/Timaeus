'use strict';

// A title can be offscreen, hidden by a fold, or enter/leave the filtered list.
module.exports = async function ({run,rec}) {
  const call = fn => run('(' + fn.toString() + ')()');
  const rename = await call(async () => {
    const a = window.__app;
    await a.openText('# 南岸\n\n## 桥下\n\n正文\n\n' + '## 读数\n\n'.repeat(800),'读数.md',null);
    a.showSidebarTab('outline');
    const view = a._outlineView, [parent,child] = a.outline, distant = a.outline.at(-1);
    const hidden = !view.buttons.has(distant.id);
    a.applyEdit(distant.idx,'## 北岸\n');
    const distantLabel = a.outline.at(-1).text;
    view.buttons.get(parent.id).previousElementSibling.click();
    const b = view.buttons.get(parent.id);
    a.applyEdit(parent.idx,'# 南桥\n');
    a.applyEdit(child.idx,'## 上游\n');
    const closed = view.rows.length === 1 && b.isConnected &&
      b.textContent === '南桥' && b.title === '南桥' &&
      b.previousElementSibling.getAttribute('aria-label') === '展开 南桥';
    b.previousElementSibling.click();
    const reopened = view.buttons.get(child.id)?.textContent;
    view.focusRow(view.rows.length-1);
    return {hidden,distantLabel,closed,reopened,mounted:view.buttons.get(distant.id)?.title};
  });
  rec('a renamed heading updates its label, collapsed branch and unmounted rows together',
    rename.hidden && rename.distantLabel === '北岸' && rename.closed &&
    rename.reopened === '上游' && rename.mounted === '北岸',rename);

  const tree = await call(async () => {
    const a = window.__app, f = a.dom.outlineFilter, view = a._outlineView;
    const settle = () => new Promise(resolve => {
      const end = performance.now() + 900;
      const poll = () => a._olT && performance.now() < end ? requestAnimationFrame(poll) : resolve();
      poll();
    });
    f.value = '上游';
    f.dispatchEvent(new Event('input'));
    const before = view.rows.map(o => o.text);
    a.applyEdit(a.outline[1].idx,'## 下游\n');
    a.applyEdit(a.outline[2].idx,'## 新上游\n');
    await settle();
    const after = view.rows.map(o => o.text);
    f.value = '';
    f.dispatchEvent(new Event('input'));
    const i = a.outline[2].idx;
    a.applyEdit(i,'# 第二章\n');
    a.undo();
    a.redo();
    await settle();
    const level = a.outline[2].level, parent = a.outline[3].parent?.text;
    a.applyEdit(i,'正文\n');
    await settle();
    const removed = a.outline.length === 801 && a.outline[2].parent?.text === '南桥';
    a.undo();
    await settle();
    return {before,after,level,parent,removed,restored:a.outline[2]?.text,count:a.outline.length};
  });
  rec('filtered membership, level, removal and history all follow the latest document',
    tree.before.join() === '上游' && tree.after.join() === '新上游' && tree.level === 1 &&
    tree.parent === '第二章' && tree.removed && tree.restored === '第二章' && tree.count === 802,tree);

  const keyboard=await call(async()=>{
    const a=__app,v=a._outlineView,filter=a.dom.outlineFilter;
    const original=Array.from({length:120},(_,i)=>'## 第'+i+'章\n\n舟人答曰，风正好。').join('\n\n');
    await a.openText(original,'键盘读目录.md',null);
    a.showSidebarTab('outline');
    const settle=async()=>{
      const until=performance.now()+1500;
      do {await new Promise(r=>requestAnimationFrame(r));} while(a._olT&&performance.now()<until);
    };
    const focused=()=>+document.activeElement.dataset.id;
    const query=value=>{filter.value=value;filter.dispatchEvent(new Event('input'));};
    v.focusRow(93);
    const id=focused(),body=a.virt.readingBlock();
    a.applyEdit(a.outline[5].idx,'# 章首\n');
    await settle();
    const retained=focused()===id && a.virt.readingBlock()===body;
    const stops=v.el.querySelectorAll('.ol-item[tabindex="0"]').length;
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'ArrowDown'}));
    const down=focused()===a.outline[94].id;
    a.undo();
    await settle();
    const back=focused()===a.outline[94].id;
    v.focusRow(93);
    const following=a.outline[94].id;
    a.applyEdit(a.outline[93].idx,'这一章暂时放入正文。\n');
    await settle();
    const nearby=focused()===following;
    a.undo();
    await settle();
    query('第93章');
    v.focusRow(0);
    a.applyEdit(a.outline[93].idx,'## 新标题\n');
    await settle();
    const empty=!v.rows.length && document.activeElement===filter && filter.value==='第93章';
    a.undo();
    await settle();
    const restored=v.rows.length===1&&document.activeElement===filter;
    query('');
    v.focusRow(93);
    a.applyEdit(a.outline[1].idx,'# 上卷\n');
    a.dom.scroller.focus({preventScroll:true});
    await settle();
    const left=document.activeElement===a.dom.scroller;
    a.undo();
    await settle();
    return {retained,down,back,stops,nearby,empty,restored,left,original:a.doc.serialize()===original};
  });
  rec('outline follows its focused heading, then a neighbour or the empty filter, without reclaiming focus',
    keyboard.stops===1 && Object.values(keyboard).every(Boolean),keyboard);

  const folds = await call(async () => {
    const a=__app,v=a._outlineView;
    const text='# 在读\n\n## 水位\n\n### 早潮\n\n## 回程\n\n# 此后\n\n'+'## 支流\n\n'.repeat(14);
    await a.openText(text,'折叠和撤销.md',null);
    a.showSidebarTab('outline');
    const settle=async()=>{
      const deadline=performance.now()+1200;
      while(a._olT && performance.now()<deadline) await new Promise(r=>requestAnimationFrame(r));
    };
    const [first,parent,child,,later]=a.outline;
    const turn=o=>v.buttons.get(o.id)?.previousElementSibling;
    turn(parent).click();
    v.focusRow(later.row);
    const button=document.activeElement;
    const valid=()=>[...v.holder.children].every((row,j,list)=>{
      const i=+row.dataset.row,item=v.rows[i],b=v.buttons.get(item.id);
      return (j===0 || +list[j-1].dataset.row<i) && b===row.lastElementChild &&
        b.title===item.text && +b.dataset.level===item.level &&
        row.style.top===i*26+'px' && row.style.getPropertyValue('--indent')===item.depth*13+'px' &&
        +row.getAttribute('aria-posinset')===i+1 && +row.getAttribute('aria-setsize')===v.rows.length;
    });
    a.applyEdit(first.idx,'# 新卷\n\n## 次章\n');
    await settle();
    const shifted=valid() && document.activeElement===button && later.row===4 &&
      !v.buttons.has(child.id) && turn(parent)?.ariaExpanded==='false';
    a.undo();
    await settle();
    const returned=valid() && document.activeElement===button && later.row===3;
    a.applyEdit(parent.idx,'删去标题。\n');
    await settle();
    const removed=valid() && !v.buttons.has(parent.id) && !!v.buttons.get(child.id);
    a.undo();
    await settle();
    const folded=valid() && turn(parent)?.ariaExpanded==='false' && !v.buttons.has(child.id);
    turn(parent).click();
    const expanded=valid()&&turn(parent)?.ariaExpanded==='true'&&!!v.buttons.get(child.id);
    return {shifted,returned,removed,folded,expanded,same:a.doc.serialize()===text};
  });
  rec('unchanged outline rows keep focus and accurate order while undo restores a folded parent',
    Object.values(folds).every(Boolean),folds);

  const reading = await call(async () => {
    const a = window.__app, v = a.virt;
    const text = Array.from({length:100},(_,i) => '## 第 '+i+' 回\n\n'+'南岸的水位。'.repeat(75)).join('\n\n');
    await a.openText(text,'从第三十七回起读.md',null);
    a.showSidebarTab('outline');
    const page = document.activeElement === a.dom.scroller;
    const target = a.outline[37], active = () => a._activeOutlineBtn?.textContent;
    const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    v.scrollToIndex(target.idx,'start');
    await frames();
    const start = active(), before = v.first;
    a.renderOutline();
    const rebuilt = active();
    v.scrollBy(-44);
    await frames();
    const previous = active();
    v.scrollBy(44);
    await frames();
    const returned = active(), after = v.first;
    a.focusOutlineHeading(a.outline[81].id);
    await frames();
    const distant = active();
    a.returnToReading();
    await frames();
    return {page,start,rebuilt,previous,returned,distant,back:active(),before,after,
      unchanged:a.doc.serialize() === text && !a.dirty && !a.doc.undoStack.length};
  });
  rec('outline follows the reading position, independent of the extra mounted blocks above it',
    reading.page && [reading.start,reading.rebuilt,reading.returned,reading.back].every(s => s === '第 37 回') &&
    reading.previous === '第 36 回' && reading.distant === '第 81 回' && reading.before === reading.after &&
    reading.unchanged,reading);

  const move = await call(async () => {
    const a=__app,v=a.virt;
    const section=i=>'#'.repeat(1+i%6)+' 同名章\n\n潮水第'+i+'尺，江上薄雾。\n\n';
    const rows=Array.from({length:240},(_,i)=>section(i));
    const raw=rows.join('')+'# 尾声\n';
    await a.openText(raw,'移章.md',null);
    a.showSidebarTab('outline');
    const settle=async()=>{
      const until=performance.now()+1500;
      do {await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}
      while(a._olT&&performance.now()<until);
    };
    v.scrollToIndex(a.outline[205].idx,'start');
    await settle();
    const current=()=>{
      const i=v.readingBlock(),el=v.getMountedElement(i);
      return {i,y:el.getBoundingClientRect().top,
        same:MF.blockText(a.doc.li,a.doc.getBlock(i+2)).includes('潮水第205尺'),
        chapter:a._outlineView.active?.idx===i};
    };
    const record=[current()];
    const end=a.outline.at(-1).idx;
    const cycleThrough=async (counts,record)=>{
      for(const count of counts){
        const cycle=rows.slice(-count).concat(rows.slice(0,-count)).join('');
        a.mergeBlocks(0,end-1,cycle);
        await settle();
        record.push(current());
        a.undo();
        await settle();
        record.push(current());
      }
    };
    await cycleThrough([1,120,1,120,1,120],record);
    v.scroller.scrollTop+=6;
    await settle();
    const scrolled=[current()];
    await cycleThrough([120,1],scrolled);
    return {record,scrolled,shift:record.at(-1).y-scrolled[0].y,intact:a.doc.serialize()===raw};
  });
  rec('moving a chapter by one row or many screens keeps the same passage at the same reading height through undo',
    move.intact && move.record.every(x=>x.same&&x.chapter&&Math.abs(x.y-move.record[0].y)<2),move);
  rec('manual scrolling inside that passage takes priority on subsequent chapter moves',
    move.shift>4 && move.scrolled.every(x=>x.same&&x.chapter&&Math.abs(x.y-move.scrolled[0].y)<2),move.scrolled);

  const single = await call(async () => {
    const a=__app,v=a.virt, runs=[];
    const settle=async()=>{
      const until=performance.now()+1500;
      do {await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}
      while(a._olT&&performance.now()<until);
    };
    for(const offset of [0,2]){
      const rows=Array.from({length:90},(_,i)=>
        '## '+(offset&&(i===15||i===65)?'同名':'第'+i+'章')+'\n\n潮水第'+i+'尺，江上薄雾。\n\n');
      const tail='# 尾声\n',raw=rows.join('')+tail;
      await a.openText(raw,'单章移位.md',null);
      a.showSidebarTab('outline');
      const end=a.outline.at(-1).idx;
      v.scrollToIndex(a.outline[65].idx+offset,'start');
      await settle();
      const current=()=>{
        const i=v.readingBlock(),body=a.doc.getBlock(i-offset+2);
        return {i,y:v.getMountedElement(i)?.getBoundingClientRect().top,
          same:body && MF.blockText(a.doc.li,body)==='潮水第65尺，江上薄雾。\n',
          chapter:a._outlineView.active?.idx===i-offset};
      };
      const record=[current()];
      rows.splice(28,0,rows.splice(65,1)[0]);
      a.mergeBlocks(0,end-1,rows.join(''));
      await settle();
      record.push(current());
      const moved=a.doc.serialize()===rows.join('')+tail;
      a.undo();
      await settle();
      record.push(current());
      runs.push({offset,record,moved,intact:a.doc.serialize()===raw});
    }
    return runs;
  });
  for(const run of single) rec('moving a single section keeps the reader at its '+
    (run.offset?'last paragraph among repeated headings':'heading')+' through undo',
    run.intact && run.moved && run.record[1].i!==run.record[0].i &&
    run.record.every(x=>x.same&&x.chapter&&Math.abs(x.y-run.record[0].y)<2),run);
  await require('./outline-moves')({run,rec});
  await require('./reading-return')({run,rec});
  await require('./outline-pending-jump')({run,rec});
  await require('./reading-return-moves')({run,rec});
  await require('./outline-source-span')({run,rec});
  await require('./return-source-reader')({run,rec});
};
