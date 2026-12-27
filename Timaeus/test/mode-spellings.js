'use strict';
const fs=require('node:fs'),path=require('node:path');
// Exercise the actual mode shortcut, including the next write and undo.
// A fresh edit and a committed edit may expose exactly the same spelling.
module.exports=async({run,rec,dir,sendChars,sendKey})=>{
 const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
 const root=fs.mkdtempSync(path.join(dir,'切换源码 '));
 for(const style of ['甲乙渡口丙丁原文落款未央','左 &copy; 甲乙渡口丙丁原文落款未央','前**甲乙渡口丙丁原文落款未央**后','> 甲乙渡口丙丁原文落款未央','上段\r\n\r\n> > - 甲乙渡口丙丁原文落款未央','[甲乙渡口丙丁原文落款未央](./乙.md)']){
  for(const [before,reverse] of [[true,false],[true,true],[false,false],[false,true]]){
   const name=path.join(root,'写作.md');
   fs.writeFileSync(name,'\ufeff'+style);
   const ch=style.includes('左')?'&reg;':'&copy;';
   const initial=style.replace('甲乙','甲'+ch+'乙');
   const replacement=initial.replace('渡口','中');
   await call(async name=>{
    const a=__app;await a.setMode('live');await a.openDoc(await PF.read(name));
    const e=a.editor,idx=a.blocks.findIndex((b,i)=>a.doc.searchTextAt(i)?.includes('甲乙渡口'));
    e.enter(idx,{placeCaret(view){
      const walker=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);let t;
      while((t=walker.nextNode())&&!t.data.includes('甲乙渡口')){}
      getSelection().collapse(t,t.data.indexOf('甲乙')+1);
    }});
   },name);
   await sendChars(ch);
   const start=await call(async(reverse,before)=>{
    const a=__app,e=a.editor,s=getSelection(),walk=document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);let t;
    while((t=walk.nextNode())&&!t.data.includes('渡口')){}
    const i=t.data.indexOf('渡口');s.setBaseAndExtent(t,reverse?i+2:i,t,reverse?i:i+2);
    const ok=!before||await a.save();
    return {ok,typed:a.readDraft(),selected:s.toString()};
   },reverse,before);
   await sendKey('/',['control']);
   const source=await call(()=>{
    const c=__app.sourcePane.cm;
    return {mode:__app.mode,selected:c.getSelection(),reverse:c.getCursor('anchor').ch>c.getCursor().ch};
   });
   await sendKey('/',['control']);
   const rich=await call(()=>{
    const a=__app,s=getSelection();
    return {mode:a.mode,selected:s.toString(),reverse:s.anchorOffset>s.focusOffset};
   });
   await sendChars('中');
   const wrote=await call(async()=>!!(await __app.save()));
   const file=fs.readFileSync(name,'utf8');
   await sendKey('Z',['control']);
   const undo=await call(()=>__app.readDraft());
   await sendKey('Z',['control','shift']);
   const redo=await call(()=>__app.readDraft());
   rec('typed entity with Ctrl+/ '+(before?'after save':'draft')+' reverse='+reverse+' '+style.replaceAll('\r\n','↵'),
     start.ok&&start.typed===initial&&start.selected==='渡口'&&source.mode==='source'&&source.selected==='渡口'&&
     source.reverse===reverse&&rich.mode==='live'&&rich.selected==='渡口'&&rich.reverse===reverse&&
     wrote&&file==='\ufeff'+replacement&&undo===initial&&redo===replacement,{start,source,rich,wrote,file,undo,redo});
  }
 }

 // Also check endpoints within a source spelling and both outside edges.
 for(const token of ['&copy;','&amp;&lt;','x&amp;y','&copy;Z&reg;',' m@b.io ','&NotEqualTilde;','&#128522;',' https://a.org ']){
  for(const checkpoint of [true,false]){
   const x=await call(async(token,checkpoint)=>{
    const a=__app,raw='甲乙北岸的渡口到了吗？',e=a.editor,sel=getSelection();
    const bad=[];let count=0,n=0;
    const steps=[[0,0],[token.length,token.length],[1,token.length-1],[0,token.length],[1,1],[token.length-1,0],[token.length-2,token.length+2],[token.length+1,token.length+3]];
    for(const [start,end] of steps){
      await a.setMode('live');await a.openText(raw,'稿.md',null);
      e.enter(0,{placeCaret:v=>sel.collapse(v.querySelector('p').firstChild,1)});
      const inserted=document.execCommand('insertText',false,token);
      const node=e.activeView().querySelector('p').firstChild;
      if(!inserted||node.data!=='甲'+token+raw.slice(1))throw Error('test setup '+node.data);
      sel.setBaseAndExtent(node,1+start,node,1+end);
      if(checkpoint&&!a.commitActiveEdit({keepEditing:true}))throw Error('checkpoint');
      const at=sel.toString();
      await a.setMode('source');
      const cm=a.sourcePane.cm;
      const ch=[cm.getCursor('anchor').ch,cm.getCursor().ch];
      count++;
      if(ch[0]!==1+start||ch[1]!==1+end||cm.getValue()!=='甲'+token+raw.slice(1)){
        n++;if(bad.length<3)bad.push({start,end,ch,selected:cm.getSelection(),at});
      }
    }
    return {bad,count,n};
   },token,checkpoint);
   rec('commit '+checkpoint+' '+token,!x.n,x);
  }
 }
};
