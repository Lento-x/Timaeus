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
    const source=a.readDraft()===changed&&st.history.length===2;
    write(variant.replace('[图]','[舟]'));
    const label=a.readDraft()===changed.replace('[图]','[舟]')&&
      st.history[1].image===st.history[2].image&&a.undo()&&a.readDraft()===changed;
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
  } finally {
    await call(()=>__app.openText('收尾。','短札.md',null));
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
};
