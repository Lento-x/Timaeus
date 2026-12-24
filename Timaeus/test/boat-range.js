'use strict';

// One manuscript, several placements of the same reverse selection. Assertions
// are written in Markdown; neither rendering nor serialization builds the oracle.
module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const left='> - 江边的**小船',rest='慢慢**靠岸[^潮]，船篷还湿。';
  const task='> - [ ] 收好缆绳',right='桥上的人停住了',tail='脚步，又回头看了一眼。';
  const note='[^潮]: 今晨水涨三寸。';
  const jump=()=>sendKey('/',['control']);
  const undo=()=>sendKey('Z',['control']),redo=()=>sendKey('Z',['control','shift']);
  const clipboard=await call(async()=>{
    const a=__app;
    a.setMode('live');await a.openText('江泊**岸**边','片段.md',null);
    a.editor.enter(0,{placeCaret(view){
      const p=view.querySelector('p');getSelection().setBaseAndExtent(p.firstChild,1,p.lastChild,0);
    }});
    const data=new DataTransfer();
    document.activeElement.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
    return Object.fromEntries(data.types.map(k=>[k,data.getData(k)]));
  });
  rec('boat copied inline payload',clipboard['application/x-timaeus-inline-markdown']==='泊**岸**',clipboard);
  const paste=block=>call((clipboard,block)=>{
    const data=new DataTransfer();
    if(block) data.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,'泊**岸**');
    else for(const [type,value] of Object.entries(clipboard)) data.setData(type,value);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },clipboard,block);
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
  const open=async ({raw,local,far})=>{
    await call(async (raw,local,far)=>{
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
        const start=e.docPointFromDom(root.querySelector('strong').firstChild,2);
        a.dom.scroller.focus({preventScroll:true});
        e.showSelection(start,{blockIdx:i,blockId:a.blocks[i].id,charOffset:'桥上的人停住了'.length},true);
        if(far){
          a.virt.scrollToIndex(i>>1,'center');a.virt.render(true);
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        }
      }
    },raw,local,far);
    await wait(40);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,cm=a.sourcePane?.active&&a.sourcePane.cm;
    const bounds=cm?null:e.selectionBounds();
    const r=cm?cm.listSelections()[0]:bounds&&e.sourcePosition({selection:bounds})?.source[0];
    const view=e.activeView(),s=getSelection(),v=a.virt;
    return {raw:cm?a.sourcePane.snapshot():a.doc.serializeDraft(e.snapshotEdit()),
      range:r?[r.anchor.line,r.anchor.ch,r.head.line,r.head.ch]:null,focus:cm?cm.hasFocus():!!view&&view===document.activeElement,
      ends:bounds&&[bounds.start,bounds.end].map(p=>!!v.getMountedElement(p.blockIdx)),mounted:v.nodes.size,
      tag:s.focusNode?.parentElement?.tagName,offset:s.focusOffset,undo:a.doc.undoStack.length,history:e._draftHistory?.pos,
      toast:a.dom.toast.classList.contains('hidden')?'':a.dom.toast.textContent};
  });
  const span=raw=>{
    const before=raw.slice(0,raw.indexOf(tail)).split('\n');
    return [before.length-1,before.at(-1).length,0,raw.indexOf('慢慢')];
  };
  const matches=(s,raw)=>!!s&&s.raw===raw&&String(s.range)===String(span(raw));
  const brief=s=>s&&{...s,raw:s.raw.length>180?s.raw.slice(0,90)+'…'+s.raw.slice(-80):s.raw};
  async function act(op){
    if(op==='type')return sendChars('新');
    if(op==='paste'||op==='block')return paste(op==='block');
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
  for(const [kind,eol,after=eol] of [['line','\n'],['quote','\r\n'],['chapter','\n','\r\n'],['far','\r\n','\n'],['continuation','\r\n']]){
    const sampleCase=sample(kind,eol,after),{raw,far}=sampleCase;
    for(const [op,expected,typed] of sampleCase.cases){
      await open(sampleCase);
      const before=await state(),inSource=await act(op),afterOp=await state();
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
        source:op!=='source'||(inSource.focus&&matches(inSource,raw)),
        edit:edit(afterOp),next:written(continued),firstUndo:grouped||edit(first),reverse:matches(back,raw),
        forward:grouped||edit(again),redo:written(result)
      };
      const failed=Object.keys(checks).filter(k=>!checks[k]);
      rec('boat '+kind+' '+op+' + 中, reverse undo and redo',!failed.length,failed.length?
        {failed,states:[before,inSource,afterOp,continued,first,back,again,result].map(brief),expected:brief({raw:expected}),typed:brief({raw:typed})}:
        {range:before.range,mounted:before.ends,focus:result.tag,grouped});

      // A separate run never appends 中. One undo must already restore both
      // endpoints. Replacing that selection starts a new branch.
      await open(sampleCase);
      await act(op);
      const only=await state();
      await undo();const restored=await state();
      await sendChars('另');const branch=await state();
      const redoable=await call(()=>__app.editor.canRedo()||__app.doc.canRedo()&&!__app.editor.changed);
      const alternative=sampleCase.cases[0][1].replace('新','另');
      const valid=edit(only)&&matches(restored,raw)&&branch.raw===alternative&&branch.focus&&!redoable;
      rec('boat '+kind+' '+op+' single undo and new branch',valid,valid?{range:restored.range}:
        {only:brief(only),restored:brief(restored),branch:brief(branch),redoable});
    }
  }
};
