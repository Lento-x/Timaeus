'use strict';

module.exports = async function ({run,rec,sendKey,sendChars}) {
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const undo=()=>sendKey('Z',['control']),redo=()=>sendKey('Y',['control']);
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),range=s.rangeCount&&s.getRangeAt(0);
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),undo:a.doc.undoStack.length,
      reverse:e.getDocSelectionBounds()?.reversed??(!!range&&!s.isCollapsed&&s.focusNode===range.startContainer),
      clean:!a.dirty,focus:document.activeElement===e.activeView(),text:s.toString().slice(0,18),
      toast:a.dom.toast.classList.contains('show')?a.dom.toast.textContent:''};
  });
  const paste=(md,menu=false)=>call((md,menu)=>{
    const a=__app;
    if(menu)return a.editor.pasteMarkdownText(md);
    const data=new DataTransfer();
    data.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,md);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },md,menu);
  const check=async(name,expected,initial,selected=false)=>{
    const after=await state();
    await sendChars('中');const typed=await state();
    await undo();const first=await state();
    await undo();const back=await state();
    await redo();const again=await state();
    const ok=after.raw===expected&&after.focus&&typed.raw===expected.replace('薄暮归舟。','薄暮归舟。中')&&
      first.raw===expected&&back.raw===initial&&(!selected||back.reverse)&&again.raw===expected&&again.focus;
    const diff=x=>{let i=0;while(i<x.raw.length&&x.raw[i]===expected[i])i++;
      return {focus:x.focus,at:i,sample:x.raw.slice(Math.max(i-14,0),i+28),reverse:x.reverse,toast:x.toast}};
    rec('block transfer '+name+' preserves its neighbours, next 中 and two undo boundaries',ok,
      {after:diff(after),typed:diff(typed),first:first.raw===expected,restored:back.raw===initial,
        reverse:back.reverse,redo:again.raw===expected,redoFocus:again.focus});
  };

  for(const nl of ['\n','\r\n']){
    const body=Array.from({length:110},(_,i)=>'第'+i+'段。').join(nl+nl);
    const chapter=['江边的第一句。','> - [x] 已经**誊清**。[^注]'+nl+'> - [ ] 还要校对。',body,'薄暮归舟。',''].join(nl+nl);
    const left='书首原文。'+nl+nl,right='下卷起首。'+nl+nl+'[^注]: 清稿。  '+nl;
    const from=chapter+left+right;
    const cut=await call(async raw=>{
      const a=__app,e=a.editor;
      await a.setMode('live');await a.openText(raw,'江边抄本.md');
      const end=a.blocks.findIndex(b=>MF.blockText(a.li,b).startsWith('书首原文。'));
      const at=blockIdx=>({blockIdx,blockId:a.blocks[blockIdx].id,charOffset:0});
      const far=!a.virt.getMountedElement(end);
      a.dom.scroller.focus({preventScroll:true});e.showSelection(at(0),at(end),true);
      const data=new DataTransfer();
      document.activeElement.dispatchEvent(new ClipboardEvent('cut',{clipboardData:data,bubbles:true,cancelable:true}));
      const source=data.getData(MF.clipboardTypes.TIMAEUS_MARKDOWN);
      const rest=a.serialize();
      const idx=a.blocks.findIndex(b=>MF.blockText(a.li,b).startsWith('下卷起首。'));
      e.enter(idx,{atStart:true});
      return {far,source,rest};
    },from);
    const label=nl==='\n'?'LF':'CRLF';
    rec('block transfer '+label+' reverse cut to an unmounted line starts with exact Markdown',
      cut.far&&cut.source===chapter&&cut.rest===left+right,{far:cut.far,exact:cut.source===chapter,rest:cut.rest});
    await paste(cut.source);
    await check(label,left+chapter+right,left+right);
    await undo();await undo();
    const original=await state();
    rec('block transfer '+label+' undo cut brings back the entire reverse selection',
      original.clean&&original.raw===from&&original.reverse,{clean:original.clean,reverse:original.reverse,exact:original.raw===from});
  }

  const nl='\r\n',gap=nl+nl;
  const clip='新段  \r\n续行\n\n薄暮归舟。\r\n\r\n';
  const cases=[
    ['start','__旧字__  \r\n参见[校记](<笔记 甲.md> "原注")  '+nl,0,0,'','__旧字__  \r\n参见[校记](<笔记 甲.md> "原注")  '+nl],
    ['caret','甲乙'+nl,1,1,'甲','乙'+nl],
    ['reverse','甲旧字乙'+nl,1,3,'甲','乙'+nl],
    ['far','甲被选'+gap+'中间。'+gap+'旧字乙'+nl,1,2,'甲','乙'+nl],
    ['farStyles','前__甲被选__'+gap+'中间。'+gap+'[旧字乙](<校对 甲.md> "注")  '+nl,
      2,2,'前__甲__','[乙](<校对 甲.md> "注")  '+nl],
    ['bold','前__甲乙__后'+nl,1,1,'前__甲__','__乙__后'+nl],
    ['link','前[甲乙](<笔记 甲.md> "注")后'+nl,1,1,'前[甲](<笔记 甲.md> "注")','[乙](<笔记 甲.md> "注")后'+nl],
    ['menu','甲旧字乙'+nl,1,3,'甲','乙'+nl],
    ['last','上段。'+gap+'甲',1,1,'上段。'+gap+'甲',''],
  ];
  for(const [name,raw,start,end,before,after] of cases) {
    await call(async (name,raw,start,end)=>{
      const a=__app,e=a.editor;await a.openText(raw,'移段.md');
      if(name.startsWith('far')){
        const at=(blockIdx,charOffset)=>({blockIdx,blockId:a.blocks[blockIdx].id,charOffset});
        a.dom.scroller.focus({preventScroll:true});
        e.showSelection(at(0,start),at(a.blocks.findLastIndex(b=>b.type==='paragraph'),end),true);
      }else e.enter(name==='last'?2:0,{placeCaret(view){
        if(name==='start')return e.placeCaret(view,true);
        const walk=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
        while(walk.nextNode()){
          const node=walk.currentNode;
          if(!node.data.includes('甲')||node.parentElement.closest('.mf-delimiter'))continue;
          const i=node.data.indexOf('甲');
          getSelection().setBaseAndExtent(node,i+end,node,i+start);return;
        }
        throw Error('no anchor '+name);
      }});
    },name,raw,start,end);
    const data=name==='menu'?clip.trimEnd():name==='last'?'新段\r\n\r\n薄暮归舟。':clip;
    await paste(data,name==='menu');
    const insert=name==='menu'?data.replace(/\r?\n/g,nl)+gap:data;
    await check(name,(before?before+gap:'')+insert+after,raw,start!==end);
  }
  for(const [name,raw,value] of [
    ['suffix','甲删乙','~~~js\n尚未写完'],
    ['next','甲删\r\n\r\n## 下一章\r\n\r\n乙','~~~js\n尚未写完'],
    ['heading','甲删# 行内的文字','第一段\n\n第二段'],
    ['task','甲删- [x] 原句','第一段\n\n第二段']
  ]){
    await call(async raw=>{
      const a=__app,e=a.editor;await a.openText(raw,'留住后文.md');
      e.enter(0,{placeCaret(view){
        const node=view.querySelector('p').firstChild;
        getSelection().setBaseAndExtent(node,2,node,1);
      }});
    },raw);
    await paste(value,true);
    const after=await state();
    await sendChars('中');const typed=await state();
    rec('block transfer refuses swallowing or reinterpreting '+name+' without losing selection',
      after.raw===raw&&after.clean&&after.reverse&&after.text==='删'&&after.toast.includes('段落边界')&&
      typed.raw===raw.replace('删','中'),{after,typed});
  }
};
