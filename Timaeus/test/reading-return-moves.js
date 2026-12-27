'use strict';

module.exports=async function({run,rec}) {
  const rows=await run('('+(async()=>{
    const a=__app;
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const settle=async()=>{
      const limit=performance.now()+2000;
      do{await frame();}while(a._olT && performance.now()<limit);
      if(a._olT)throw Error('Outline did not settle');
      await frame();
    };
    const chapter=i=>'## 同名\n\n共同引言。\n\n### 附录\n\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
    const book=order=>order.map(chapter).join('');
    const prefix='# 卷首\n\n引言。\n\n',end='# 尾声\n\n终。\n';
    const normal=Array.from({length:120},(_,i)=>i);
    const raw=prefix+book(normal)+end;
    const roots=()=>a.outline.filter(h=>h.level===2);
    const visible=i=>{
      const rect=a.virt.getMountedElement(i)?.getBoundingClientRect(),box=a.dom.scroller.getBoundingClientRect();
      return !!rect && rect.bottom>box.top && rect.top<box.bottom;
    };
    const out=[];
    for(const from of ['source','live'])for(const to of ['source','live']){
      await a.openText(raw,'同名整章移位.md',null);
      await a.setMode(from);
      a.showSidebarTab('outline');
      await settle();
      const target=roots()[96].idx+6;
      if(from==='source'){
        const cm=a.sourcePane.cm,line=a.doc.sourceLineOf(target);
        cm.setSelection({line,ch:5},{line,ch:2});
        cm.scrollIntoView(cm.getCursor(),75);cm.focus();
      }else{
        a.virt.scrollToIndex(target,'start');
        a.dom.scroller.focus({preventScroll:true});
      }
      await frame();
      const old=roots().map(h=>h.idx);
      const jumped=a.focusOutlineHeading(roots()[1].id);
      const place=a._trail.at(-1)?.page;
      const index=from==='live'?a.doc.indexOfId(place?.id):target;
      const owner=old.findLastIndex(i=>i<=index), offset=index-old[owner];
      if(owner<80 || owner>=110)throw Error('Unexpected reading line '+owner);
      const order=normal.slice();
      order.splice(5,0,order.splice(owner,1)[0]);
      const moved=book(order);
      if(from==='live')await a.setMode('source');
      const cm=a.sourcePane.cm;
      // Select through the blank line before the next heading.
      const start=a.doc.sourceLineOf(old[0])-1, stop=a.doc.sourceLineOf(a.outline.at(-1).idx)-2;
      cm.replaceRange(moved.slice(0,-1),{line:start,ch:0},{line:stop,ch:0});
      const committed=a.commitActiveEdit();
      if(to==='live')await a.setMode(to);
      await settle();
      const rev=a.doc.revision, next=roots()[5].idx+offset;
      const expected=a.doc.sourceLineOf(next)-1+(from==='source'?1:0);
      const returned=a.returnToReading();
      await settle();
      const cursor=to==='source'?cm.getCursor('head'):null;
      const arrived=to==='live'?visible(next) && !a.editor.isEditing() && document.activeElement===a.dom.scroller :
        cursor.line===expected && (from!=='source' || cursor.ch===2 && cm.getLine(expected)==='行程第96里。') &&
        !cm.somethingSelected() && cm.hasFocus();
      const intact=a.readDraft()===prefix+moved+end && a.readDraft()===prefix+moved+end && a.doc.revision===rev;
      const undo=!!a.undo() && a.readDraft()===raw;
      out.push({name:'whole chapter from '+from+' to '+to,
        ok:jumped && committed && returned && arrived && intact && undo,
        jumped,committed,returned,arrived,intact,undo,owner,offset,next,expected,cursor});
    }
    return out;
  }).toString()+')()');
  for(const r of rows)rec('return: '+r.name,!!r.ok,r);
};
