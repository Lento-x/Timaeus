'use strict';

module.exports=async function({run,rec}) {
  const results=await run('('+(async()=>{
    const a=__app;
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const settle=async()=>{
      const limit=performance.now()+2000;
      do{await frame();}while(a._olT && performance.now()<limit);
      if(a._olT)throw Error('Outline did not settle');
      await frame();
    };
    const chapter=i=>'## 同名\n\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
    const raw=Array.from({length:120},(_,i)=>chapter(i)).join('')+'# 尾声\n\n最后的灯火。\n';
    const extra=Array.from({length:18},(_,i)=>chapter('增'+i)).join('');
    const visible=i=>{
      const rect=a.virt.getMountedElement(i)?.getBoundingClientRect();
      const box=a.dom.scroller.getBoundingClientRect();
      return !!rect && rect.bottom>box.top && rect.top<box.bottom;
    };
    const open=async(mode)=>{
      await a.openText(raw,'重名章回访.md',null);
      await a.setMode(mode);
      a.showSidebarTab('outline');
      await settle();
    };
    const out=[];
    for(const mode of ['source','live']){
      await open('source');
      const cm=a.sourcePane.cm;
      const id=a.doc.getBlock(a.outline[96].idx+2).id;
      const line=a.doc.sourceLineOf(a.doc.indexOfId(id));
      cm.setSelection({line,ch:5},{line,ch:2});
      cm.scrollIntoView(cm.getCursor(),75);cm.focus();await frame();
      const selected=cm.getSelection();
      const jumped=a.focusOutlineHeading(a.outline[1].id);
      cm.replaceRange(extra,{line:0,ch:0});
      const committed=a.commitActiveEdit();
      if(mode==='live')await a.setMode('live');
      await settle();
      const revision=a.doc.revision, returned=a.returnToReading();
      await settle();
      const target=a.doc.indexOfId(id), expected=a.doc.sourceLineOf(target);
      const actual=mode==='source'?cm.getCursor('head'):null;
      const arrived=mode==='source'?actual.line===expected && actual.ch===2 &&
        cm.getLine(actual.line)==='行程第96里。' && !cm.somethingSelected() && cm.hasFocus() :
        visible(target) && !a.editor.isEditing() && document.activeElement===a.dom.scroller;
      const intact=a.readDraft()===extra+raw && a.readDraft()===extra+raw && a.doc.revision===revision;
      const undo=!!a.undo() && a.readDraft()===raw;
      out.push({name:'shifted reverse source selection returns for reading in '+mode,
        ok:!!selected && jumped && committed && returned && arrived && intact && undo,
        selected,jumped,committed,returned,arrived,intact,undo,actual,expected});
    }
    await open('source');
    const cm=a.sourcePane.cm;
    const line=a.doc.sourceLineOf(a.outline[96].idx+2)-1;
    // Let the source pane derive a reading mark from a scrolled-away caret.
    cm.setCursor(0,0);
    cm.scrollTo(0,cm.heightAtLine(line,'local'));
    await frame();
    const mark=a.sourcePane.livePosition();
    const jumped=a.focusOutlineHeading(a.outline[1].id);
    const returned=a.returnToReading();
    const reading=a.sourcePane.livePosition().reading;
    await a.setMode('live'); await settle();
    const idx=a.doc.sourceLines.indexAt(mark.source[mark.primary].head.line);
    const same=a.readDraft()===raw && !a.editor.isEditing() && visible(idx);
    out.push({name:'a source reading return remains a reading point on the next live switch',
      ok:!!mark.reading && jumped && returned && !!reading && same,mark,reading,jumped,returned,same});

    await open('live');
    for(let n=0;n<3;n++){
      a.virt.setScrollTop(a.virt.maxScrollTop());
      a.virt.render(true);
      await frame();
    }
    const edge=a.virt.getScrollTop()-a.virt.maxScrollTop();
    const tailId=a.doc.getBlock(a.outline.at(-1).idx+2).id;
    const before=visible(a.doc.indexOfId(tailId));
    const left=a.focusOutlineHeading(a.outline[0].id);
    a.commitActiveEdit();
    a.mergeBlocks(0,3,extra+chapter(0));
    await settle();
    const back=a.returnToReading();
    await settle();
    const after=visible(a.doc.indexOfId(tailId));
    const intact=a.readDraft()===extra+raw && !!a.undo() && a.readDraft()===raw;
    out.push({name:'the last visible passage survives a jump and insertions at the front',
      ok:Math.abs(edge)<2 && before && left && back && after && intact,edge,before,left,back,after,intact});
    return out;
  }).toString()+')()');
  for(const r of results)rec('return: '+r.name,!!r.ok,r);
};
