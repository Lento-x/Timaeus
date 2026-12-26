'use strict';

// One manuscript, several placements of the same reverse selection. Assertions
// are written in Markdown; neither rendering nor serialization builds the oracle.
module.exports=async function({run,rec,sendKey,sendChars,wait,win,plansOnly=false}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const left='> - 江边的**小船',rest='慢慢**靠岸[^潮]，船篷还湿。';
  const task='> - [ ] 收好缆绳',right='桥上的人停住了',tail='脚步，又回头看了一眼。';
  const note='[^潮]: 今晨水涨三寸。';
  const jump=()=>sendKey('/',['control']);
  const undo=()=>sendKey('Z',['control']),redo=()=>sendKey('Z',['control','shift']);
  const viaClipboard=process.env.TIMAEUS_SMOKE_BOAT_PASTE==='1';
  async function copy(fragment,command) {
    const clipboard=await call(async(fragment)=>{
      const a=__app;
      a.setMode('live');await a.openText('江'+fragment+'边','片段.md',null);
      a.editor.enter(0,{placeCaret(view){
        const p=view.querySelector('p');getSelection().setBaseAndExtent(p.firstChild,1,p.lastChild,0);
      }});
      const data=new DataTransfer();
      document.activeElement.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
      return Object.fromEntries(data.types.map(k=>[k,data.getData(k)]));
    },fragment);
    rec('boat copied inline payload '+fragment,clipboard['application/x-timaeus-inline-markdown']===fragment,clipboard);
    if (command) { await win.webContents.copy();await wait(90); }
    return clipboard;
  }
  const paste=(payload,block)=>call((clipboard,block)=>{
    const data=new DataTransfer();
    if(block) data.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,clipboard[MF.clipboardTypes.TIMAEUS_INLINE_MARKDOWN]);
    else for(const [type,value] of Object.entries(clipboard)) data.setData(type,value);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },payload,block);
  // Report the first dispatch as-is. A retry could hide a missing clipboard
  // payload or a lost focus transition. Never log the clipboard contents.
  async function pasteCommand() {
    await call(()=>{
      window.boatDispatch=null;
      const report=ev=>{
        const data=ev.clipboardData;
        window.boatDispatch={formats:data.types.map(k=>[k,data.getData(k).length]),
          focus:document.activeElement.tagName,dirty:__app.dirty};
        queueMicrotask(()=>{window.boatDispatch.handled=ev.defaultPrevented;});
      };
      window.addEventListener('paste',report,{capture:true,once:true});
    });
    await win.webContents.paste();
    await wait(90);
    return call(()=>window.boatDispatch);
  }
  // The same short passage as the planning manuscript. There is deliberately
  // no newline after the definition. Keep the expected list independent of
  // the app's list converter and the edit results independent of serialization.
  function canoe(length,nl,after=nl,reversed=true) {
    const gap=Array.from({length},(_,i)=>'江岸第'+i+'段。');
    const stanza='北岸。  ',line='潮水刚落。',definition='[^水尺]: 木尺固定在北岸。';
    const last='我们回到'+stanza,ending=after+after+definition;
    const start='江上有**轻舟**，随水向东。[^水尺]',second='另一班船要等到天亮。';
    const raw=['> - '+start,'> - '+second,'',...gap.flatMap(t=>[t,'']),'## 下一节','',last,line].join(nl)+ending;
    const item=(length+2)+'. ',indent=' '.repeat(item.length);
    const numbered=['> 1. '+start,'> 2. '+second,'',...gap.flatMap((t,i)=>[(i+1)+'. '+t,'']),
      (length+1)+'. 下一节','',item+last,indent+line].join(nl)+ending;
    const suffix=(prefix='',spaces='')=>prefix+stanza+nl+spaces+line+ending;
    const text=(middle,mark='**')=>suffix('> - 江上有'+mark+'轻'+middle+mark);
    const split=s=>suffix('> - 江上有**轻**'+nl+'> - '+s);
    const inserted=s=>suffix('> - 江上有**轻**新**内容**'+s);
    const cases=[
      ['type',text('新'),text('新中')],['Delete',text(''),text('中')],['Backspace',text(''),text('中')],
      ['Enter',split(''),split('中')],['paste',inserted(''),inserted('中')],['block',inserted(''),inserted('中')],
      ['olist',numbered,suffix('> 1. 江上有**轻中**',indent)],
      ['source',raw.replaceAll('**','__'),text('中','__')]
    ];
    if (viaClipboard) cases.push(['command',inserted(''),inserted('中')]);
    return {raw,far:length>0,local:false,reversed,canoe:true,cases};
  }
  function sample(kind,nl,after) {
    const same=kind==='line',quote=kind==='quote',lazy=kind==='continuation',far=kind==='far'||lazy;
    const gap=far?Array.from({length:lazy?5000:166},(_,i)=>'堤岸第'+i+'处，雨声不断。'):[];
    const restOfLine=tail+(lazy?'  '+nl+'潮水刚落。':'');
    const end=right+restOfLine;
    const base=same ? [left+rest+end,task] :
      quote ? [left+rest,task,'>','> '+end] : [left+rest,task,'',...gap.flatMap(s=>[s,'']),'## 下一节','',end];
    const suffix=(same?nl+task:'')+after+after+note+after;
    const raw=base.join(nl)+after+after+note+after;
    const cut=(s)=>s+restOfLine+suffix;
    const insert=(text,delim='**')=>cut(left.replace('**',delim)+text+delim);
    const ordered=[base[0].replace('- ','1. '),same?task:task.replace('- ','2. ')];
    if(quote)ordered.push('>','> 3. '+end);
    if(!same&&!quote)ordered.push('',...gap.flatMap((s,i)=>[(i+1)+'. '+s,'']),(gap.length+1)+'. 下一节','',(gap.length+2)+'. '+end);
    // An explicit conversion to item 5002 adds its six-column indent.
    // Typing a character afterwards must not add any further prefixes.
    const indent=s=>lazy?s.replace(nl+'潮水刚落。',nl+'      潮水刚落。'):s;
    const numbered=indent(ordered.join(nl))+after+after+note+after;
    return {raw,far,local:same||quote,
      cases:[
        ['type',insert('新'),insert('新中')],['Delete',insert(''),insert('中')],['Backspace',insert(''),insert('中')],
        ['Enter',cut(left+'**'+nl+'> - '),cut(left+'**'+nl+'> - 中')],
        ['paste',cut(left+'**泊**岸**'),cut(left+'**泊**岸**中')],
        ['block',cut(left+'**泊**岸**'),cut(left+'**泊**岸**中')],
        ['olist',numbered,indent(insert('中').replace('- ','1. '))],
        ['source',raw.replaceAll('**','__'),insert('中','__')]
      ]};
  }
  const open=async ({raw,local,far,canoe=false,reversed=true})=>{
    await call(async (raw,local,far,canoe,reversed)=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(raw,'江边.md',null);
      if(local){
        e.enter(0,{placeCaret(view){
          const walker=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
          while(walker.nextNode()){
            const n=walker.currentNode,at=n.data.indexOf('脚步');
            if(at!==-1){
              getSelection().setBaseAndExtent(n,at,view.querySelector('strong').firstChild,2);
              return;
            }
          }
          throw Error('Missing boat selection');
        }});
      }else{
        const i=a.blocks.findLastIndex(b=>b.type==='paragraph');
        const root=e.docBlockRoot(0,a.renderOpts());
        const start=e.docPointFromDom(root.querySelector('strong').firstChild,canoe?1:2);
        a.dom.scroller.focus({preventScroll:true});
        e.showSelection(start,{blockIdx:i,blockId:a.blocks[i].id,charOffset:canoe?4:'桥上的人停住了'.length},reversed);
        if(far){
          a.virt.scrollToIndex(i>>1,'center');a.virt.render(true);
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        }
      }
    },raw,local,far,canoe,reversed);
    await wait(40);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,cm=a.sourcePane?.active&&a.sourcePane.cm;
    const bounds=cm?null:e.selectionBounds();
    const r=cm?cm.listSelections()[0]:bounds&&e.sourcePosition({selection:bounds})?.source[0];
    const view=e.activeView(),s=getSelection(),v=a.virt;
    return {raw:a.readDraft(),
      range:r?[r.anchor.line,r.anchor.ch,r.head.line,r.head.ch]:null,focus:cm?cm.hasFocus():!!view&&view===document.activeElement,
      ends:bounds&&[bounds.start,bounds.end].map(p=>!!v.getMountedElement(p.blockIdx)),mounted:v.nodes.size,
      tag:s.focusNode?.parentElement?.tagName,offset:s.focusOffset,undo:a.doc.undoStack.length,history:e._draftHistory?.pos,
      toast:a.dom.toast.classList.contains('hidden')?'':a.dom.toast.textContent};
  });
  const span=(raw,spec)=>{
    const before=raw.slice(0,raw.indexOf(spec.canoe?'北岸。  ':tail)).split('\n');
    const a=[0,raw.indexOf(spec.canoe?'舟':'慢慢')],b=[before.length-1,before.at(-1).length];
    return spec.reversed===false?a.concat(b):b.concat(a);
  };
  const brief=s=>s&&{...s,raw:s.raw.length>180?s.raw.slice(0,90)+'…'+s.raw.slice(-80):s.raw};
  async function act(op,clipboard){
    if(op==='type')return sendChars('新');
    if(op==='paste'||op==='block')return paste(clipboard,op==='block');
    if(op==='command')return pasteCommand();
    if(op==='olist')return sendKey('[', ['control','shift']);
    if(op!=='source')return sendKey(op);
    await jump();
    const original=await state();
    await call(()=>{
      // Change only the paired markers, leaving the live CodeMirror selection
      // to track both edits. Setting a new selection here would mask a bug.
      const cm=__app.sourcePane.cm,first=cm.getLine(0);
      cm.operation(()=>{
        for(const ch of [first.lastIndexOf('**'),first.indexOf('**')])
          cm.replaceRange('__',{line:0,ch},{line:0,ch:ch+2},'format');
      });
    });
    await jump();return original;
  }
  const trials=plansOnly?[]:[['line','\n'],['quote','\r\n'],['chapter','\n','\r\n'],['far','\r\n','\n'],['continuation','\r\n']]
    .map(([kind,eol,after=eol])=>[kind,sample(kind,eol,after)]);
  trials.push(['canoe-lf',canoe(5000,'\n')],['canoe-crlf',canoe(5000,'\r\n')],
    ['canoe-short',canoe(0,'\n')],['canoe-forward-mixed',canoe(0,'\r\n','\n',false)]);
  let clipboard,prior;
  for(const [kind,sampleCase] of trials){
    const {raw,far}=sampleCase;
    const fragment=sampleCase.canoe?'新**内容**':'泊**岸**';
    if(prior!==fragment) clipboard=await copy(prior=fragment,viaClipboard && !!sampleCase.canoe);
    const matches=(s,raw)=>!!s&&s.raw===raw&&String(s.range)===String(span(raw,sampleCase));
    for(const [op,expected,typed] of sampleCase.cases){
      await open(sampleCase);
      const before=await state(),inSource=await act(op,clipboard),afterOp=await state();
      await sendChars('中');
      const continued=await state();
      const keep=op==='source'||op==='olist';
      const edit=s=>s.raw===expected&&(keep?matches(s,expected):s.focus&&!s.range);
      const written=s=>s.raw===typed&&s.focus&&!s.range;
      await undo();const first=await state();
      const grouped=op==='type'&&matches(first,raw);
      if(!grouped)await undo();
      const back=await state();
      await redo();const again=await state();
      if(!grouped)await redo();
      const result=await state();
      const checks={
        start:matches(before,raw)&&(!far||(before.ends?.every(v=>!v)&&before.mounted<80)),
        command:op!=='command'||inSource?.handled===true,
        viewport:!far||[afterOp,continued,back,result].every(s=>s.mounted>0&&s.mounted<100),
        source:op!=='source'||(inSource.focus&&matches(inSource,raw)),
        edit:edit(afterOp),next:written(continued),firstUndo:grouped||edit(first),reverse:matches(back,raw),
        forward:grouped||edit(again),redo:written(result)
      };
      const failed=Object.keys(checks).filter(k=>!checks[k]);
      rec('boat '+kind+' '+op+' + 中, undo and redo',!failed.length,failed.length?
        {failed,inSource:op==='command'?inSource:brief(inSource),states:[before,afterOp,continued,first,back,again,result].map(brief),expected:brief({raw:expected}),typed:brief({raw:typed})}:
        {range:before.range,ends:before.ends,mounted:[before,afterOp,continued,back,result].map(s=>s.mounted),
          focus:result.tag,grouped,dispatch:op==='command'?inSource:undefined});

      // A separate run never appends 中. One undo must already restore both
      // endpoints. Replacing that selection starts a new branch.
      await open(sampleCase);
      const dispatch=await act(op,clipboard);
      const only=await state();
      await undo();const restored=await state();
      await sendChars('另');const branch=await state();
      const redoable=await call(()=>__app.editor.canRedo()||__app.doc.canRedo()&&!__app.editor.changed);
      const alternative=sampleCase.cases[0][1].replace('新','另');
      const valid=(op!=='command'||dispatch?.handled)&&edit(only)&&matches(restored,raw)&&branch.raw===alternative&&branch.focus&&!redoable;
      rec('boat '+kind+' '+op+' single undo and new branch',valid,valid?{range:restored.range}:
        {dispatch:op==='command'?dispatch:undefined,only:brief(only),restored:brief(restored),branch:brief(branch),redoable});
    }
  }
};
