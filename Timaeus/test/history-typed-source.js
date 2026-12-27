'use strict';
// On first render, a newly typed entity or address may change both the
// number of children and visible length. Try every boundary in each
// direction. An insertText command alone does not exercise beforeinput.
module.exports=async({run,rec,sendChars})=>{
 const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
 async function prepare(token,i,j,backwards){
   const a=__app,e=a.editor,original='甲乙**尾**',sel=getSelection();
   await a.setMode('live');await a.openText(original,'字里行间.md',null);
   e.enter(0,{placeCaret:v=>sel.collapse(v.querySelector('p').firstChild,1)});
   const applied=document.execCommand('insertText',false,token),first=a.readDraft(),node=e.activeView().querySelector('p').firstChild;
   if(!applied||node.data!=='甲'+token+'乙'||first!=='甲'+token+'乙**尾**')throw Error('setup '+token+' '+node.data+' '+first);
   sel.setBaseAndExtent(node,1+(backwards?j:i),node,1+(backwards?i:j));
   e.syncRichHistoryCaret(e.activeView());
   const saved=a.commitActiveEdit({keepEditing:true});
   const selected=sel.toString(),focus=sel.focusNode;
   const want='甲'+token.slice(0,i)+'文'+token.slice(j)+'乙**尾**';
   return {i,j,backwards,selected,saved,first,want,node:focus?.data,at:sel.focusOffset};
 }
 const verify=()=>{
   const a=__app,actual=a.readDraft(),notice=a.dom.toast.textContent;
   const undo=!!a.undo(),back=a.readDraft();
   const redo=!!a.redo(),after=a.readDraft();
   return {actual,undo,back,redo,after,notice};
 };
 for(const token of ['&copy;','&amp;&lt;','x&amp;y','&copy;Z&reg;',' m@b.io ']){
    const r={count:0,n:0,failures:[]};
    for(let i=0;i<=token.length;i++)for(let j=i;j<=token.length;j++)for(const reverse of i===j?[false]:[false,true]){
       const before=await call(prepare,token,i,j,reverse);
       await sendChars('文');
       const after=await call(verify);
       r.count++;
       if(before.saved&&before.selected===token.slice(i,j)&&after.actual===before.want&&after.undo&&after.back===before.first&&after.redo&&after.after===before.want)continue;
       r.n++;
       if(r.failures.length<4)r.failures.push({...before,...after});
    }
    rec('restored caret within typed '+token,r.n===0,r);
 }
};
