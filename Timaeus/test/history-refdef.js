'use strict';

module.exports = async function({run,rec}) {
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'history-image-'));
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const trial=async(file,first,second,method)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    const doc=await PF.read(file);
    if(!await a.openDoc(doc))throw Error('Cannot open image definition sample');
    const raw=doc.text,changed=raw.replace(first,second);
    e.enter(0,{refdefInline:true});
    const el=e.editTarget().el,syntax=el.querySelector('.mf-refdef-syntax'),st=syntax._refdefState;
    const write=text=>{syntax.textContent=text;e.onRefDefSyntaxInput(syntax);};
    const original=syntax.textContent;
    const body=syntax.querySelector('.mf-refdef-url-body').firstChild;
    const gap=body.data.indexOf('…'),sel=getSelection();
    const before=()=>syntax.dispatchEvent(new InputEvent('beforeinput',
      {inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
    sel.setBaseAndExtent(body,0,body,body.length);
    const whole=before();
    sel.setBaseAndExtent(body,gap+2,body,gap-1);
    const guarded=!before();
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain','替换');
    const paste=new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true});
    const held=!syntax.dispatchEvent(paste)&&syntax.textContent===original&&a.readDraft()===raw;
    e.startComposition(syntax);
    syntax.textContent=original.replace('A…A','字');
    e.finishComposition(syntax,'字');
    const composition=syntax.textContent===original&&st.pos===0&&a.readDraft()===raw;
    write(original.replace('…',''));
    let ends=a.readDraft()===raw&&st.pos===0&&syntax.textContent===original;
    for(const i of [original.indexOf('AAAA'),original.lastIndexOf('A')]){
      write(original.slice(0,i)+'X'+original.slice(i+1));
      const url=i===original.lastIndexOf('A')?first.slice(0,-1)+'X':first.replace('A','X');
      ends=ends&&a.readDraft()===raw.replace(first,url)&&a.undo()&&a.readDraft()===raw;
    }
    write(changed.split('\r\n')[0]);
    const variant=syntax.textContent;
    const source=a.readDraft()===changed&&st.entries.length===2;
    write(variant.replace('[图]','[舟]'));
    const label=a.readDraft()===changed.replace('[图]','[舟]')&&
      st.entries[1].image===st.entries[2].image&&a.undo()&&a.readDraft()===changed;
    const back=a.undo()&&a.readDraft()===raw&&!e.changed&&syntax.textContent===original;
    const owner=method==='focus'?syntax:method==='getRenderOpts'?e.ui:e;
    const fn=owner[method];
    let fired=false,ok;
    owner[method]=()=>{fired=true;throw Error('Injected '+method);};
    try { ok=a.redo(); } finally { owner[method]=fn; }
    const retry=method==='focus'?!ok&&st.pos===0&&a.readDraft()===raw&&a.redo():ok;
    const forward=st.pos===1&&e.changed&&a.readDraft()===changed&&syntax.textContent===variant;
    const continued=a.redo()&&a.readDraft()===changed.replace('[图]','[舟]')&&a.undo()&&a.readDraft()===changed;
    const saved=await a.save()&&!a.dirty&&a.doc.serialize()===changed;
    return {whole,guarded,held,composition,ends,source,label,back,fired,retry,forward,continued,saved};
  };
  try {
    const data='data:image/png;base64,',first=data+'A'.repeat(120);
    for(const [method,second,angle] of [
      ['placeCaretAtTextOffset',data+'A'.repeat(20)+'Z'.repeat(80)+'A'.repeat(20),true],
      ['getRenderOpts',data+'B'.repeat(120),false],
      ['focus',data+'C'.repeat(120),true]
    ]){
      const file=path.join(dir,method+'.md');
      const addr=angle?'<'+first+'>':first;
      const text='[图]:  '+addr+'  "雨…声"  \r\n\r\n![引用][图]  ![直接]('+first+')\r\n';
      fs.writeFileSync(file,text,{flag:'wx'});
      const result=await call(trial,file,first,second,method);
      result.bytes=fs.readFileSync(file).equals(Buffer.from(text.replace(first,second)));
      rec('image definition '+method+' restores full data, keeps direct images and exact CRLF bytes',
        Object.values(result).every(Boolean),result);
    }
    const fidelity=await call(async()=>{
      const a=__app,e=a.editor,sel=getSelection(),data='data:image/png;base64,';
      const url=data+'A'.repeat(12)+'C'.repeat(100)+'A'.repeat(8);
      const shown=data+'A'.repeat(12)+'…'+'A'.repeat(8);
      const tail='\r\n\r\n![图][图]  [图](./同.md)\n[图]: ./second.png\n';
      const open=async text=>{
        await a.openText(text,'折叠定义.md',null);
        e.enter(0,{refdefInline:true});
        return e.editTarget().el.querySelector('.mf-refdef-syntax');
      };
      const edit=(s,value)=>{s.textContent=value;e.onRefDefSyntaxInput(s);};
      const check=(before,after)=>a.readDraft()===after&&a.undo()&&a.readDraft()===before&&a.redo()&&a.readDraft()===after;
      const label='  [图\u200b🚣]: \t\r\n  <',title='>  "雨\u200b…声"  ',raw=label+url+title+tail;
      let s=await open(raw);
      edit(s,s.textContent.replace('图','舟'));
      const invisible=check(raw,label.replace('图','舟')+url+title+tail);
      const duplicate='['+shown+']: <'+url+'> "雨"'+tail;
      s=await open(duplicate);
      edit(s,s.textContent.slice(0,-1));
      const incomplete=check(duplicate,'['+shown+']: <'+url+'> "雨'+tail);
      const titleCopy='[图]: <'+url+'> "'+shown+'"'+tail;
      s=await open(titleCopy);
      edit(s,s.textContent.replace('A> ',' '));
      const untouched=check(titleCopy,'[图]: <'+url.slice(0,-1)+' "'+shown+'"'+tail);
      const result={invisible,incomplete,untouched};
      for(const [name,value] of [['paste',shown],['literal','./图…AAAAAAAA'],['input',data+'A'.repeat(12)+'…新']]) {
        s=await open(raw);
        const body=s.querySelector('.mf-refdef-url-body').firstChild;
        sel.setBaseAndExtent(body,body.length,body,0);
        let accepted;
        if(name==='input') {
          accepted=s.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:value,bubbles:true,cancelable:true}));
          if(accepted)edit(s,s.textContent.replace(shown,value));
        } else {
          const clipboardData=new DataTransfer();
          clipboardData.setData('text/plain',value);
          accepted=!s.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
        }
        const expected=label+value+title+tail;
        result[name]=accepted&&check(raw,expected)&&a.commitActiveEdit()&&a.doc.serialize()===expected;
      }
      return result;
    });
    rec('folded definitions preserve literal text in both fields and explicit replacements, including incomplete syntax',
      Object.values(fidelity).every(Boolean),fidelity);
    const crossing=await call(async()=>{
      const a=__app,e=a.editor;
      const url='data:image/png;base64,'+'A'.repeat(120);
      const raw='[图]: \t\r\n  <'+url+'>  "雨声…🌁"  \r\n\r\n![引用][图]\n[图]: ./备用.png\n';
      const first=raw.replace('[图]','[舟]'),second=first.replace('雨声','江水');
      const open=async()=>{
        await a.setMode('live');
        await a.openText(raw,'历史往返.md',null);
        e.enter(0,{refdefInline:true});
        return e.editTarget().el.querySelector('.mf-refdef-syntax');
      };
      const replace=(s,field,text)=>{
        const n=s.querySelector('.mf-refdef-'+field+'-body').firstChild;
        getSelection().setBaseAndExtent(n,text.length,n,0);
        const clipboardData=new DataTransfer();
        clipboardData.setData('text/plain',text);
        s.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
      };
      const source=title=>{
        const cm=a.sourcePane.cm,line=title?1:0,at=title?('  <'+url+'>  "').length:1;
        const anchor=cm.getCursor('anchor'),head=cm.getCursor('head');
        return anchor.line===line&&head.line===line&&anchor.ch===at+(title?2:1)&&head.ch===at;
      };
      try {
        let s=await open();
        const clean=!e.canUndo()&&!e.canRedo();
        replace(s,'label','舟');
        const local=a.readDraft()===first&&a.undo()&&a.readDraft()===raw&&
          getSelection().toString()==='图'&&e.canRedo()&&!e.canUndo();
        await a.setMode('source');
        const retained=a.mode==='source'&&source(false)&&a.doc.canRedo()&&a.redo()&&a.readDraft()===first;
        s=await open();
        replace(s,'label','舟');
        replace(s,'title','江水');
        await a.setMode('source');
        const steps=a.doc.undoStack.length===2&&a.readDraft()===second&&a.undo()&&a.readDraft()===first&&source(true)&&
          a.undo()&&a.readDraft()===raw&&source(false)&&a.redo()&&a.readDraft()===first&&a.redo()&&a.readDraft()===second;
        s=await open();
        replace(s,'label','舟');
        replace(s,'title','江水');
        const partial=a.undo()&&a.readDraft()===first&&e.canRedo();
        await a.setMode('source');
        const future=source(true)&&a.doc.canRedo()&&a.redo()&&a.readDraft()===second;
        const branch=a.undo()&&source(true);
        a.sourcePane.cm.replaceSelection('新','end','paste');
        const next=a.readDraft()===first.replace('雨声','新')&&!a.redo()&&a.commitActiveEdit()&&!a.doc.canRedo();
        return {clean,local,retained,steps,partial,future,branch,next};
      } finally {await a.setMode('live');}
    });
    rec('folded image undo survives a source switch with distinct label and title steps, reverse selection and new branch',
      Object.values(crossing).every(Boolean),crossing);
  } finally {
    await call(()=>__app.openText('收尾。','短札.md',null));
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
};
