'use strict';

// Adversarial clipboard events are local DataTransfer objects. Never read or
// write the OS clipboard, even when testing a failed write followed by paste.
module.exports = async function ({run,rec}) {
  const rows=await run('('+exercise+')()');
  for (const {name,ok,...details} of rows) rec(name,ok,details);
};

async function exercise() {
  const a=__app,e=a.editor,rows=[],md=MF.clipboardTypes.TIMAEUS_MARKDOWN;
  const raw='书首。\r\n\r\n第二段**手稿**。\r\n\r\n书尾。';
  const clean=source=>a.readDraft()===source&&!a.dirty&&!a.doc.undoStack.length;
  const reverse=async (source=raw)=>{
    await a.openText(source,'临时抄本.md');
    a.focusReader();
    e.selectDocument();
    const {start,end}=e.getDocSelectionBounds();
    e.showSelection(start,end,true);
  };
  await a.setMode('live');
  // A cut must fail closed on an absent store, an exception, a silent drop
  // of the Markdown entry, or a different live target after a write.
  for (const kind of ['unavailable','throws','drops-markdown','truncates-markdown','moved']) {
    await reverse();
    const store=new DataTransfer(),before=e.getDocSelectionBounds();
    const moved={...before.start,charOffset:1};
    const cd={
      get types(){return store.types;},
      getData(type){return store.getData(type);},
      setData(type,value){
        if (kind==='truncates-markdown' && type===md) value=value.slice(0,1);
        if (kind==='throws') throw Error('unavailable');
        if (kind==='drops-markdown' && type===md) return;
        store.setData(type,value);
        if (kind==='moved' && type===md) e.showSelection(moved,before.end,true);
      }
    };
    let prevented=false,threw=false;
    try {
      e.onCut({clipboardData:kind==='unavailable'?null:cd,preventDefault(){prevented=true;}});
    } catch (_) {threw=true;}
    const same=clean(raw),selected=e.sameDocSelection(kind==='moved'?{...before,start:moved}:before);
    rows.push({name:'cut keeps the manuscript and the live selection on '+kind,
      ok:prevented&&!threw&&same&&selected,prevented,threw,same,selected,types:[...store.types]});
  }
  for (const [format,source] of [['text/plain','小舟'],['text/html','**小舟**'],
    [MF.clipboardTypes.TIMAEUS_INLINE_MARKDOWN,'**小舟**']]) {
    await reverse(source);
    const store=new DataTransfer(),cd={
      get types(){return store.types;},
      setData(type,value){
        if (type!==format) throw Error('unsupported');
        store.setData(type,value);
      }
    };
    const event={clipboardData:cd,preventDefault(){}};
    const copied=e.onCopy(event)&&store.getData(format).includes('小舟')&&clean(source);
    store.clearData();
    e.onCut(event);
    const removed=a.readDraft()==='',recoverable=format!=='text/html';
    const kept=removed ? a.undo()&&clean(source) : clean(source);
    rows.push({name:'only '+format+' available: copy works, cut requires recoverable Markdown',
      ok:!!copied&&removed===recoverable&&kept&&store.getData(format).includes('小舟'),copied,removed,kept});
  }
  for (const kind of ['html-only','sanitized-empty']) {
    const source=kind==='html-only'?'[小舟]: ./boat.md':'<script>abc</script>';
    await a.openText(source,'临时字段.md');
    e.enter(0);
    const input=e.rawHistoryInput(a.virt.getMountedElement(0));
    const start=source.indexOf(kind==='html-only'?'boat':'abc'),end=start+3;
    input?.setSelectionRange(start,end,'backward');
    const data=new DataTransfer();
    if (kind==='html-only') data.setData('text/html','<b>乙</b>');
    else data.setData('text/plain','</script>');
    const ev=new ClipboardEvent('paste',{clipboardData:data,cancelable:true});
    e.onPaste(ev);
    const same=clean(source),selected=input?.selectionStart===start&&input.selectionEnd===end&&
      input.selectionDirection==='backward';
    rows.push({name:'raw paste with no usable text preserves the selected source on '+kind,
      ok:ev.defaultPrevented&&same&&selected,prevented:ev.defaultPrevented,same,selected,
      field:input?.className,block:a.blocks[0].type});
  }
  await reverse();
  const before=e.getDocSelectionBounds();
  let prevented=false,threw=false;
  try {
    e.onPaste({clipboardData:{types:[md],getData(){throw Error('busy');}},preventDefault(){prevented=true;}});
  } catch (_) {threw=true;}
  const same=clean(raw),selected=e.sameDocSelection(before);
  rows.push({name:'unreadable Markdown never falls through to a native paste',
    ok:prevented&&!threw&&same&&selected,prevented,threw,same,selected});

  await reverse();
  const requested=[];
  const restricted={types:['text/plain'],getData(type){
    requested.push(type);
    if (type!=='text/plain') throw Error('unsupported');
    return '小舟';
  }};
  e.onPaste({clipboardData:restricted,preventDefault(){}});
  const inserted=a.readDraft()==='小舟',restored=!!a.undo()&&clean(raw);
  rows.push({name:'plain paste does not require a reader for unadvertised formats',
    ok:requested.join()==='text/plain'&&inserted&&restored,requested,inserted,restored});

  for (const kind of ['rich','raw','virtual']) {
    const source=kind==='virtual'?raw:kind==='raw'?'[舟]: ./boat.md':'一叶轻舟过江南。';
    if (kind==='virtual') await reverse();
    else {
      await a.openText(source,'临时输入.md');
      e.enter(0);
      if (kind==='raw') document.activeElement.setSelectionRange(7,10,'backward');
      else {
        const node=e.activeView().querySelector('p').firstChild;
        getSelection().setBaseAndExtent(node,4,node,2);
      }
    }
    const target=document.activeElement,host=kind==='virtual'?target.editContext:target;
    if (!host) continue; // EditContext is optional on older browser engines.
    const start=new CompositionEvent('compositionstart',{bubbles:true});
    host.dispatchEvent(start);
    const mark=()=>[e.composing,e.editing,target===document.activeElement,target.value,
      target.selectionStart,target.selectionEnd,target.selectionDirection,e.activeView()?.innerHTML,
      getSelection().anchorOffset,getSelection().focusOffset,a.dirty,a.doc.undoStack.length];
    const initial=mark(),fire=type=>{
      const store=new DataTransfer();
      if (type==='paste') store.setData('text/plain','新');
      const ev=new ClipboardEvent(type,{clipboardData:store,cancelable:true,bubbles:true});
      target.dispatchEvent(ev);
      return ev.defaultPrevented&&(type!=='cut'||!store.types.length);
    };
    const cut=fire('cut'),paste=fire('paste'),same=mark().every((v,i)=>v===initial[i]);
    host.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
    const cancelled=!e.composing&&clean(source);
    rows.push({name:kind+' composition owns its range until the candidate is cancelled',
      ok:initial[0]&&cut&&paste&&same&&cancelled,cut,paste,same,cancelled});
  }

  const field='[^a]:甲乙\n';
  await a.openText(field,'临时注释.md');
  e.enter(0);
  const label=e.activeView().querySelector('.mf-fn-label'),s=getSelection();
  s.setBaseAndExtent(label.firstChild,5,label.firstChild,0);
  const html=new DataTransfer();
  html.setData('text/html','<b>甲</b>');
  e.onPaste(new ClipboardEvent('paste',{clipboardData:html,cancelable:true}));
  const intact=clean(field)&&s.anchorOffset===5&&s.focusOffset===0;
  const data=new DataTransfer();
  e.onCut(new ClipboardEvent('cut',{clipboardData:data,cancelable:true}));
  const exact=data.getData('text/plain')==='[^a]:'&&a.readDraft()==='甲乙\n';
  rows.push({name:'footnote heading refuses an empty paste and still supports a literal cut',
    ok:intact&&exact,intact,exact});

  const prose='风吹过书页。';
  await a.openText(prose,'临时正文.md');
  e.enter(0);
  const outside=document.createElement('div');
  outside.textContent='另一个区域';
  document.body.append(outside);
  try {
    s.selectAllChildren(outside);
    const ev=new ClipboardEvent('paste',{clipboardData:data,cancelable:true});
    e.onPaste(ev);
    const intact=clean(prose)&&outside.textContent==='另一个区域';
    rows.push({name:'a stale paste cannot edit a range outside the active view',
      ok:ev.defaultPrevented&&intact,intact,prevented:ev.defaultPrevented});
  } finally {outside.remove();}

  // Use the original DataTransfer on the first attempt. Failure details are
  // structural only, including for the Markdown payload and the paste target.
  for (const nl of ['\n','\r\n']) {
    const gap=nl+nl,book=Array.from({length:120},(_,i)=>'第'+i+'段**小舟**。').join(gap)+gap;
    const left='序言。'+gap,right='余稿。'+nl,source=book+left+right;
    await a.openText(source,'临时移段.md');
    const at=i=>({blockIdx:i,blockId:a.blocks[i].id,charOffset:0});
    const find=t=>a.blocks.findIndex(b=>MF.blockText(a.li,b).startsWith(t));
    a.dom.scroller.focus({preventScroll:true});
    e.showSelection(at(0),at(find('序言')),true);
    const store=new DataTransfer(),fire=type=>{
      const ev=new ClipboardEvent(type,{clipboardData:store,bubbles:true,cancelable:true});
      document.activeElement.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    const cut=fire('cut')&&store.getData(md)===book&&a.readDraft()===left+right;
    e.enter(find('余稿'),{atStart:true});
    const focus=document.activeElement===e.activeView()?'view':'outside';
    const formats=Object.fromEntries([...store.types].map(type=>[type,store.getData(type).length]));
    const branch=e.activeDocSelectionBounds()?'selection':e.rich?'rich':'raw';
    const handled=fire('paste'),moved=a.readDraft()===left+book+right;
    const undoPaste=!!a.undo()&&a.readDraft()===left+right;
    const undoCut=!!a.undo()&&clean(source)&&!!e.getDocSelectionBounds()?.reversed;
    const reason=!cut?'cut':focus!=='view'?'focus':!handled?'native':!moved?'mismatch':
      !undoPaste?'paste-undo':!undoCut?'cut-undo':null;
    rows.push({name:'first '+(nl==='\n'?'LF':'CRLF')+' cross-block paste preserves formats and both undo boundaries',
      ok:!reason,step:1,formats,focus,branch,reason,cut,handled,moved,undoPaste,undoCut});
  }

  const book='河畔。\r\n\r\n'.repeat(4100)+'书尾。';
  await reverse(book);
  for (const kind of ['Control','Shift','ArrowRight','pointer','focus']) {
    const original=e.doc.clipboardSteps,command=document.execCommand;
    let resumed=false,wrote=false;
    e.doc.clipboardSteps=function*(){yield;resumed=true;return {markdown:'甲',text:'甲'};};
    document.execCommand=function(cmd,...args){
      if (/^(copy|paste|cut)$/i.test(cmd)) {wrote=true;return false;}
      return command.call(this,cmd,...args);
    };
    let copied;
    try {
      const task=e.copyDocSelectionDirect(false);
      if (kind==='focus') {
        const field=document.createElement('input'),old=document.activeElement;
        document.body.append(field);
        field.focus({preventScroll:true});
        old.focus({preventScroll:true});
        field.remove();
      } else {
        if (kind==='pointer') a.dom.scroller.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
        else window.dispatchEvent(new KeyboardEvent('keydown',{key:kind,ctrlKey:kind==='Control',shiftKey:kind==='Shift'}));
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));
      }
      copied=await task;
    } finally {
      e.doc.clipboardSteps=original;
      document.execCommand=command;
    }
    const same=clean(book),reversed=!!e.getDocSelectionBounds()?.reversed;
    rows.push({name:'pending large copy stays cancellable across '+kind,
      ok:!copied&&!resumed&&!wrote&&same&&reversed,resumed,wrote,same,reversed});
  }
  await a.openText('临时抄本','抄本.md');
  return rows;
}
