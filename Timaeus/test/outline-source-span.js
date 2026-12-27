'use strict';
module.exports=async function({run,rec}) {
  const rows=await run('('+(async()=>{
    const a=__app, results=[];
    const settle=async()=>{
      const until=performance.now()+2000;
      do{await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));}
      while(a._olT && performance.now()<until);
      if(a._olT) throw Error('Outline did not settle');
    };
    const section=i=>'## 同名\n\n共同引言。\n\n### 附录\n\n舟人编号'+i+'。\n行程第'+i+'里。\n\n';
    const prefix='# 卷首\n\n引言。\n\n',end='# 尾声\n\n终。\n';
    const book=ids=>ids.map(section).join('');
    const ids=Array.from({length:36},(_,i)=>i),before=book(ids);
    const changed=ids.slice();
    changed.splice(2,0,changed.splice(30,1)[0]);
    const moved=book(changed);
    const roots=()=>a.outline.filter(h=>h.level===2);
    for(const trim of [0,1,2]){
      await a.openText(prefix+before+end,'源码整章选区.md',null);
      await a.setMode('source');
      a.showSidebarTab('outline');
      await settle();
      const cm=a.sourcePane.cm;
      const first=roots()[2].id, prev=a._outlineView;
      prev.focusRow(roots()[2].row);
      prev.buttons.get(first).previousElementSibling.click();
      const collapsed=a._folded.has(first);
      const line=a.doc.sourceLineOf(roots()[30].idx+6);
      cm.setCursor(line,2);cm.scrollIntoView(cm.getCursor(),75);cm.focus();
      await settle();
      const jumped=a.focusOutlineHeading(roots()[1].id);
      const start=a.doc.sourceLineOf(roots()[0].idx)-1;
      const last=a.doc.sourceLineOf(a.outline.at(-1).idx)-1-trim;
      cm.replaceRange(trim?moved.slice(0,-trim):moved,{line:start,ch:0},
        {line:last,ch:trim===2?cm.getLine(last).length:0});
      const accepted=a.commitActiveEdit();
      await settle();
      const folded=a._folded.has(roots()[3].id) && !a._folded.has(roots()[2].id);
      const expected=a.doc.sourceLineOf(roots()[2].idx+6);
      const returned=a.returnToReading();
      await settle();
      const pos=cm.getCursor('head'),lineText=cm.getLine(pos.line);
      const arrived=pos.line===expected && pos.ch===2 && lineText==='行程第30里。' && cm.hasFocus();
      const intact=a.readDraft()===prefix+moved+end;
      const undo=!!a.undo() && a.readDraft()===prefix+before+end;
      await settle();
      const restored=a._folded.has(roots()[2].id) && !a._folded.has(roots()[3].id);
      results.push({trim,collapsed,jumped,accepted,folded,returned,arrived,intact,undo,restored,pos,expected,lineText,
        ok:collapsed && jumped && accepted && folded && returned && arrived && intact && undo && restored});
    }
    return results;
  }).toString()+')()');
  for(const r of rows)rec('source move to '+['next heading','separator','paragraph end'][r.trim],!!r.ok,r);
};
