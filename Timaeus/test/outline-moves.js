'use strict';

// Repeated labels make a text-only focus assertion pass on the wrong chapter.
module.exports = async function ({run,rec}) {
  const cases = await run('('+ (async () => {
    const a=__app, v=a._outlineView, filter=a.dom.outlineFilter;
    const frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const settle=async()=>{
      const end=performance.now()+2500;
      do { await frames(); } while(a._olT && performance.now()<end);
      if (a._olT) throw new Error('Outline refresh did not finish');
      await frames();
    };
    const part=id=>'# 同名\r\n\r\n'+'共用开头。'.repeat(18)+'序'+id+'。\n\n## 附录\n\n### 索引\n\n第'+id+'页。\n\n';
    const text=keys=>Array.from(keys,part).join(''), tail='# 终章\n';
    const open=async keys=>{
      await a.openText(text(keys)+tail,'同名章节.md',null);
      a.showSidebarTab('outline');
      await settle();
      return a.outline.at(-1).idx;
    };
    const item=(slot,sub=0)=>a.outline[slot*3+sub];
    const focus=(slot,sub=0,turn=false)=>v.focusRow(item(slot,sub).row,turn);
    const fold=(slot,sub=0)=>{
      focus(slot,sub,true);
      v.buttons.get(item(slot,sub).id).previousElementSibling.click();
    };
    const at=(slot,sub=0,turn=false)=>+document.activeElement.dataset.id===item(slot,sub).id &&
      document.activeElement.classList.contains(turn?'ol-turn':'ol-item');
    const same=keys=>a.doc.serialize()===text(keys)+tail;
    const stops=()=>v.el.querySelectorAll('.ol-item[tabindex="0"]').length;
    const out=[];
    let end=await open('甲乙丙');
    const move=keys=>a.mergeBlocks(0,end-1,text(keys));
    fold(0); fold(1,1); focus(0);
    move('丙甲乙');
    await settle();
    const alias=at(1) && item(0,1).row>=0 && item(1,1).row<0 && item(2,2).row<0 &&
      same('丙甲乙') && stops()===1;
    focus(2,1,true);
    a.undo(); await settle();
    const back=at(1,1,true) && item(0,1).row<0 && item(1,2).row<0 && same('甲乙丙');
    a.redo();
    a.dom.scroller.focus({preventScroll:true});
    await settle();
    const left=document.activeElement===a.dom.scroller && item(1,1).row<0 && same('丙甲乙');
    a.undo(); await settle();
    out.push({name:'reused ID, child disclosure, undo and focus leaving for the page',alias,back,left});

    focus(0);
    move('丙甲乙'); move('乙丙甲');
    filter.value='附录';
    filter.dispatchEvent(new Event('input'));
    focus(2,1);
    await settle();
    const latest=at(1,1) && v.rows.length===3 && filter.value==='附录' && same('乙丙甲');
    filter.value='';
    filter.dispatchEvent(new Event('input'));
    const collapsed=item(0,2).row<0 && item(2,1).row<0 && item(1,1).row>=0;
    a.undo(); a.undo(); await settle();
    const reversed=same('甲乙丙') && at(2,1) && item(0,1).row<0 && item(1,2).row<0;
    out.push({name:'two pending moves, the latest focused search result and two immediate undos',latest,collapsed,reversed});

    end=await open('甲甲乙');
    fold(0); focus(0);
    move('乙甲甲'); await settle();
    const neutral=document.activeElement===filter && v.rows.length===a.outline.length && same('乙甲甲');
    a.undo(); await settle();
    const restored=item(0,1).row<0 && item(1,1).row>=0 && item(2,1).row>=0 && same('甲甲乙');
    const all=document.getElementById('outline-fold');
    all.click(); focus(2);
    move('乙甲甲'); a.buildOutline(); await settle();
    const grouped=at(0) && all.title==='全部展开' && v.rows.every(h=>!h.parent);
    all.click(); a.undo(); await settle();
    const expanded=v.rows.length===a.outline.length && all.title==='全部收起' && same('甲甲乙');
    out.push({name:'ambiguous twins, exact restoration and explicit expand-all',neutral,restored,grouped,expanded});

    const keys=Array.from({length:120},(_,i)=>i);
    end=await open(keys);
    a.virt.scrollToIndex(item(88).idx,'start'); await settle();
    focus(4);
    const rotated=keys.slice(20).concat(keys.slice(0,20));
    move(rotated);
    // A later manual jump takes priority over any former reading position.
    const target=a.doc.blocks.findIndex(b=>b.type==='paragraph' && MF.blockText(a.doc.li,b).endsWith('序63。\n'))-2;
    a.virt.scrollToIndex(target,'start');
    await settle();
    const line=a.virt.readingBlock();
    const page=line===target && v.active===item(43) && same(rotated);
    const keyboard=at(104) && stops()===1;
    a.undo(); await settle();
    const retained=a.virt.readingBlock()===item(63).idx && at(4) && same(keys);
    out.push({name:'a later manual page jump and a separately focused offscreen heading',page,keyboard,retained});
    return out;
  }).toString()+')()');
  for(const {name,...checks} of cases) rec('outline move: '+name,Object.values(checks).every(Boolean),checks);
};
