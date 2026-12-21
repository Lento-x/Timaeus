'use strict';

module.exports = async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const read=()=>call(()=>{
    const a=window.__app,e=a.editor,cm=a.sourcePane.active && a.sourcePane.cm;
    return {md:cm?a.sourcePane.snapshot():a.doc.serializeDraft(e.snapshotEdit()),
      selection:cm?cm.getSelection():getSelection().toString(),
      reverse:!!cm && CodeMirror.cmpPos(cm.getCursor('anchor'),cm.getCursor())>0,
      pos:cm && cm.getCursor(),dirty:a.dirty,toast:a.dom.toast.textContent};
  });
  const ctrl=k=>sendKey(k,['control']),undo=()=>ctrl('Z'),redo=()=>ctrl('Y'),toggle=()=>ctrl('/');
  const apply=(md,word,kind,start=false)=>call(async (md,word,kind,start)=>{
    const a=window.__app;
    a.setMode('live');await a.openText(md,'溪边.md',null);a.setMode('source');
    const cm=a.sourcePane.cm,at=start?0:cm.getValue().indexOf(word);
    cm.setSelection(cm.posFromIndex(at+word.length),cm.posFromIndex(at));
    cm.focus();
    a.dispatch(kind);
  },md,word,kind,start);

  const tail='\r\n\r\n<!-- 旧    &amp;   稿 -->  \n\n  [表]: <资料/原表 录.md> "参照"  \r\n';
  const nl=s=>s.replace(/\n/g,'\r\n');
  const fence=String.fromCharCode(96).repeat(3);
  for (const [kind,object] of [
    ['mathblock','$$\n水位¦\n$$'],
    ['codeblock',fence+'\n水位¦\n'+fence],
    ['table','| 水位 | 列 2 |\n| --- | --- |\n| ¦ |  |']
  ]) {
    const original='甲水位乙'+tail, tagged=nl('甲\n\n'+object+'\n\n乙')+tail;
    const expected=tagged.replace('¦',''),typed=tagged.replace('¦','中');
    await apply(original,'水位',kind);
    const made=await read();
    await sendChars('中');const first=await read();
    await undo(); const back=await read();
    await undo(); const restored=await read();
    await redo(); const again=await read();
    await toggle(); const live=await read();
    await sendChars('中'); const branch=await read();
    await undo(); await undo(); const initial=await read();
    rec('source '+kind+' splits the paragraph once, Ctrl+Z restores direction, 中 survives the return',
      made.md===expected && first.md===typed && back.md===expected && restored.md===original &&
      restored.reverse && restored.selection==='水位' && !restored.dirty && again.md===expected &&
      live.md===expected && branch.md===typed && initial.md===original && initial.selection==='水位',
      {made,first,back,restored,again,live,branch,initial});
    const linked='甲[水位](./原%20稿.md "标题")乙'+tail;
    await apply(linked,'水位',kind); const refused=await read();
    rec('source '+kind+' does not split an address or add a history entry',
      refused.md===linked && !refused.dirty && refused.reverse && refused.selection==='水位' && !!refused.toast,refused);
  }
  // Adjacent empty cells have the same visible character offset. Each one
  // must point at its own padding in source, with the same ordinal on return.
  for (const [marker,prefix,col,padding] of [
    ['','',0,'  '],['> ','> ',1,'    '],['> ','> ',2,' '],['> - ','>   ',1,'  '],['[^甲]: ','    ',2,'    ']
  ]) {
    const cells=['  ','  ','  '];
    cells[col]=padding;
    const row=prefix+'|'+cells.join('|')+'|';
    const table=nl(marker+'| 日 | 月 | 年 |\n'+prefix+'|---|---|---|\n'+row)+tail;
    const ch=prefix.length+1+col*3+Math.ceil(padding.length/2);
    await call(async (md,col)=>{
      const a=window.__app,e=a.editor;
      a.setMode('live');await a.openText(md,'表.md',null);e.enter(0);
      e.focusCell(e.activeView().querySelector('table').rows[1].cells[col],true);
    },table,col);
    await toggle();const src=await read();
    await toggle();await sendChars('中');const typed=await read();
    await undo();const original=await read();
    rec('empty cell '+marker+col+' maps to its padding and back through source',
      src.md===table && src.pos.line===2 && src.pos.ch===ch &&
      typed.md===table.replace(row,row.slice(0,ch)+'中'+row.slice(ch)) && original.md===table,
      {src,typed,original});
  }

  const example='甲\n\n'+fence+'js\nx\n'+fence+'\n\n乙';
  await apply(nl(example)+tail,example,'codeblock');
  const wrapped=await read(); await sendChars('中'); const edited=await read();
  const outer=fence+fence[0];
  rec('source outer fence is longer than embedded closing fences',
    wrapped.md===nl(outer+'\n'+example+'\n'+outer)+tail &&
    edited.md===nl(outer+'\n'+example+'中\n'+outer)+tail,{wrapped,edited});
  const formula='$$\nx\n$$';
  await apply(formula+tail,formula,'mathblock');
  const no=await read();
  rec('source refuses an ambiguous nested formula without losing direction',
    no.md===formula+tail && no.reverse && no.selection===formula && !no.dirty,no);
  await call(()=>window.__app.setMode('live'));
};
