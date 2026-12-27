'use strict';
module.exports=async function({run,rec,sendChars}){
 const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
 // Include both directions and an endpoint beside the token. The author
 // should be able to keep writing, then undo without rewriting the syntax.
 const forms=['甲%乙','前**甲%乙**后','> 甲%乙','> > - 甲%乙','|甲|乙|\r\n|---|---|\r\n|左|甲%乙|','[^x]: 甲%乙','### 甲%乙','[甲%乙](../乙.md)','左 &copy; 甲%乙'];
 const tokens=['&copy;','&amp;&lt;','&copy;Z&reg;','&NotEqualTilde;','&#128522;',' https://a.org ',' m@b.io '];
 for(const form of forms)for(const token of tokens) {
  // Bare addresses in the label of an existing link are ordinary text.
  if(form.includes('](../乙.md)')&&token.startsWith(' '))continue;
  const raw=form.replace('%',token),from=form.indexOf('%'),step=token.startsWith(' ')?2:1;
  const checks=[[step,token.length-step],[token.length-step,step],[step,step],[token.length-step,token.length+1]];
  if(token.includes(';&')||token.includes(';Z')) checks.push([token.length-step,0],[token.length,step]);
  const bad=[];
  for(const [i,j] of checks){
   const before=await call(async(raw,from,i,j)=>{
    const a=__app;
    await a.setMode('source');await a.openText(raw,'送稿.md',null);
    const c=a.sourcePane.cm,li=new MF.LineIndex(raw);
    c.setSelection(li.position(from+i),li.position(from+j));
    const expected=c.getSelection();
    if (from===1) {
     await a.setMode('live');await a.setMode('source');
     if(c.getCursor('anchor').ch!==from+i||c.getCursor('head').ch!==from+j)return {moved:true};
    }
    await a.setMode('live');
    const s=getSelection(),e=a.editor;
    return {expected,actual:s.toString(),original:a.readDraft(),focused:e.isEditing(),message:a.dom.toast.textContent};
   },raw,from,i,j);
   await sendChars('文');
   const result=await call(()=>{
    const a=__app,actual=a.readDraft(),undo=!!a.undo(),back=a.readDraft(),redo=!!a.redo(),again=a.readDraft();
    return {actual,undo,back,redo,again};
   });
   const want=raw.slice(0,from+Math.min(i,j))+'文'+raw.slice(from+Math.max(i,j));
   if(!before.focused||before.actual!==before.expected||before.original!==raw||result.actual!==want||!result.undo||result.back!==raw||!result.redo||result.again!==want)
      bad.push({i,j,before,result,want});
  }
  rec('edit '+form.replaceAll('\r\n','↵')+token,bad.length===0,{n:bad.length,total:checks.length,examples:bad.slice(0,2)});
 }

 // Do not turn a partial atom in a structural selection into a replacement
 // of its rendered neighbour. An unsupported range stays a reading point.
 for(const raw of ['前&copy;后\n\n另一段','- 甲&copy;乙\n- 另一段','甲**乙**丙']) {
  const result=await call(async raw=>{
   const a=__app;
   await a.setMode('source');
   await a.openText(raw,'界限.md',null);
   const c=a.sourcePane.cm;
   if(raw.includes('&'))c.setSelection({line:0,ch:raw.indexOf('&')+1},{line:c.lastLine(),ch:3});
   else c.setSelection({line:0,ch:1},{line:0,ch:3});
   await a.setMode('live');
   return {editing:a.editor.isEditing(),selected:a.editor.hasDocSelection(),raw:a.readDraft(),dirty:a.dirty};
  },raw);
  rec('partial token never arms a structural replacement '+raw.replaceAll('\n','↵'),
    !result.editing&&!result.selected&&!result.dirty&&result.raw===raw,result);
 }
};
