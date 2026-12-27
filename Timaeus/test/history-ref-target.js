'use strict';
// What can be edited in the margin of an inline object must match the
// next save. Exercise Chromium's removal of the last editable text span.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,rows=[],sel=getSelection();
    const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    try {
      await a.setMode('live');
      for(const img of [false,true])for(const style of ['full','shortcut','collapsed']){
        const row={name:(img?'image ':'link ')+style};rows.push(row);
        const one=img?gif:'./一.md',two=img?gif.replace('AAAC','AAAD'):'./二.md';
        const token=(body,label)=>'前'+(img?'!':'')+'['+body+']'+(label==null?'':'['+label+']')+'后';
        const start=token('甲',style==='full'?'甲':style==='shortcut'?null:'');
        const defs='\r\n\r\n[甲]: '+one+' "第一"\r\n[乙]: '+two+' "第二"\r\n';
        try{
          await a.openText(start+defs,'引用式标签.md',null);e.enter(0);
          const v=e.activeView();v.focus({preventScroll:true});
          const owner=()=>v.querySelector(img?'img.mf-img':'a.mf-link');
          const mark=()=>{
            const o=owner();e.updateInlineMarkers(v,[o]);return e.inlineMarkerGroupFor(o).spans;
          };
          const check=(expected,to)=>{
            const o=owner(),title=to===one?'第一':to===two?'第二':null;
            return a.readDraft()===expected+defs && v.textContent===expected &&
              e.linkUrl(o)===(to||'') && o.getAttribute(img?'src':'href')===to &&
              o.getAttribute('title')===title && o.getAttribute('data-mf-relative')===(img?null:to);
          };
          const edit=(caption,value)=>{
            const fields=mark(),field=caption?(img?fields.alt:owner()):fields.ref;
            if(img)field.focus({preventScroll:true});
            const n=field.firstChild;
            sel.setBaseAndExtent(n,n.length,n,value?0:n.length);
            e.endTypingGroup();e.syncRichHistoryCaret(v);
            return value?document.execCommand('insertText',false,value):document.execCommand('delete');
          };
          const body=style==='full'?'甲':'舟',first=token(body,'甲');
          mark();row.original=check(start,one);
          if(style!=='full'){
            row.caption=edit(true,'舟')&&check(first,one);
            e.updateInlineMarkers(v,[]);mark();
            row.reveal=check(first,one);
            row.restore=edit(true,'甲')&&check(start,one)&&a.undo()&&check(first,one);
          }
          const missing=token(body,'未定'),other=token(body,'乙');
          row.missing=edit(false,'未定')&&check(missing,null);
          row.other=edit(false,'乙')&&check(other,two);
          row.undo=a.undo()&&check(missing,null)&&a.undo()&&check(first,one);
          row.redo=a.redo()&&check(missing,null)&&a.redo()&&check(other,two);
          row.empty=edit(false,'')&&check(token(body,''),body==='甲'?one:null);
          e.endTypingGroup();
          row.next=document.execCommand('insertText',false,'甲')&&check(first,one);
          await a.setMode('source');row.source=a.readDraft()===first+defs;
          await a.setMode('live');
        }catch(error){row.error=String(error);}
      }
      return rows;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags} of await run('('+trial+')()')){
    rec('live reference fields '+name,Object.values(flags).every(x=>x===true),flags);
  }
};
