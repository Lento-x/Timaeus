'use strict';

module.exports=async function({win,run,rec,sendChars,sendKey,wait}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const debug=win.webContents.debugger;
  const disconnect=require('./debug-session')(debug);
  const compose=text=>debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  const cases=[
    ['quote','> - 江边的**小船慢慢**靠岸[^潮]，船篷还湿。\r\n> - [ ] 收好缆绳\r\n>\r\n> 桥上的人停住了脚步。',
      '> - 江边的**小船中**脚步。'],
    ['checked','> - [X]  小船慢慢靠岸。\r\n> - [ ] 收好缆绳再迈脚步。'],
    ['two cells','| 甲 | 乙 |\n| --- | ---: |\n| 小船慢慢 | 停下脚步 |'],
    ['link','江边的[小船慢慢](./%E6%B1%9F.md "泊舟")靠岸。桥上的人停住了脚步。','江边的[小船中](./%E6%B1%9F.md "泊舟")脚步。'],
    ['code','> - 小船 ' + '\x60\x60甲\x60慢慢\x60\x60 靠岸了。停下脚步。','> - 小船 \x60\x60甲\x60中\x60\x60脚步。'],
    ['whole bold','江边的**慢慢**靠岸[^潮]，$x^2$ 与 $\\frac{a$。停下脚步。','江边的中脚步。'],
    ['two styles','江边**小船慢慢**靠岸了。老翁*停下脚步*。','江边**小船中***脚步*。'],
    ['nested lists','> - 小船慢慢靠岸。\r\n>   - 放轻脚步。']
  ];
  const start=async raw=>{
    await call(async raw=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(raw,'小船.md',null);a.dom.toast.textContent='';
      e.enter(0,{placeCaret(v){
        function point(word){
          const it=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
          while(it.nextNode()){
            const t=it.currentNode,i=t.data.indexOf(word);
            if(i>=0)return [t,i];
          }
          throw Error('Missing '+word);
        }
        getSelection().setBaseAndExtent(...point('脚步'),...point('慢慢'));
      }});
    },raw);
    await wait(65);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),r=s.rangeCount&&s.getRangeAt(0);
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),composing:e.composing,dirty:a.dirty,
      rev:!!r&&!s.isCollapsed&&s.focusNode===r.startContainer&&s.focusOffset===r.startOffset,
      pos:[s.anchorOffset,s.focusOffset],tag:s.focusNode?.parentElement?.tagName,history:[a.doc.undoStack.length,e._draftHistory?.pos],
      toast:a.dom.toast.textContent,focus:!!e.activeView()&&document.activeElement===e.activeView()};
  });
  const suffix='\r\n\r\n[^潮]: 今晨水涨三寸。  \n';
  try{
    for(const atStart of [true,false]){
      const line='一叶轻舟过江南。';
      const edge=await call(async (line,atStart)=>{
        const a=__app,e=a.editor;
        await a.setMode('live');await a.openText(line,'落笔.md');
        e.enter(0,{atStart});
        const n=e.activeView().querySelector('p').firstChild,s=getSelection();
        const onText=s.isCollapsed&&s.focusNode===n&&s.focusOffset===(atStart?0:n.length);
        s.setBaseAndExtent(n,4,n,2);
        return onText&&n.data===line;
      },line,atStart);
      const toolbar=()=>call(()=>{
        const button=document.querySelector('button.tb[data-act="bold"]');
        return {floating:!__app.dom.floatBar.classList.contains('hidden'),
          disabled:button.getAttribute('aria-disabled')==='true',reason:button.getAttribute('aria-description')};
      });
      await wait(50);const active=await toolbar();
      await compose('zhong');await wait(42);const locked=await toolbar();
      await compose('');await wait(42);const cancel=await state(),restored=await toolbar();
      rec('IME suspends formatting without moving the selection, start='+atStart,
        active.floating&&!active.disabled&&!locked.floating&&locked.disabled&&locked.reason?.includes('组字')&&
        restored.floating&&!restored.disabled,{active,locked,restored});
      await compose('zhong');await debug.sendCommand('Input.insertText',{text:'中'});
      const confirmed=await state();
      await sendKey('Z',['control']);const undo=await state();
      const original=x=>x.raw===line&&!x.dirty&&x.rev&&String(x.pos)==='4,2';
      rec('changing a plain text edge to an IME selection, start='+atStart,
        edge&&original(cancel)&&confirmed.raw==='一叶中过江南。'&&original(undo),{edge,cancel,confirmed,undo});
    }
    // The native text service sees the text around the caret at focus.
    // Shifting it afterwards can drop the first syllable before any CDP
    // composition event. Check the handoff as well as a multi-key candidate.
    for(const [markup,tag,offset] of [
      ['**轻舟**','strong',0],['**轻舟**','strong',1],['[轻舟](./江.md "记")','a',2],
      ['[**轻舟**](./江.md)','strong',0],['**[轻舟](./江.md)**','a',2],['***轻舟***','em',0]
    ]){
      const raw='> - 江心的'+markup+'靠岸。'+suffix;
      const expected=raw.replace('轻舟',['中轻舟','轻中舟','轻舟中'][offset]);
      const entry=await call(async (raw,tag,offset)=>{
        const a=__app;
        await a.openText(raw,'首笔.md',null);
        const v=a.virt.getMountedElement(0).querySelector('.mf-view');
        const n=v.querySelector(tag).firstChild,range=new Range();
        range.setStart(n,offset);range.collapse(true);
        let initial;
        v.addEventListener('focus',()=>{initial=v.textContent},{once:true});
        a.editor.enter(0,{range});
        return {initial,after:v.textContent,marker:!!v.querySelector('.mf-delimiter')};
      },raw,tag,offset);
      await compose('z');await wait(32);await compose('zhong');await wait(36);
      const pending=await state();
      await debug.sendCommand('Input.insertText',{text:'中'});const typed=await state();
      await sendChars('文');const next=await state();
      await sendKey('Z',['control']);const once=await state();
      await sendKey('Z',['control']);const undo=await state();
      await sendKey('Y',['control']);const redo=await state();
      rec('IME starts on stable inline text '+markup+' @'+offset,
        entry.marker&&entry.initial===entry.after&&pending.composing&&pending.raw===raw&&!pending.dirty&&
        typed.raw===expected&&typed.tag===tag.toUpperCase()&&next.raw===expected.replace('中','中文')&&
        once.raw===expected&&undo.raw===raw&&!undo.dirty&&undo.tag===typed.tag&&undo.pos[1]===offset&&
        redo.raw===expected&&redo.focus,{entry,pending,typed,next,once,undo,redo});
    }
    for(const [kind,body,changed] of cases){
      const raw=body+suffix,expect=changed?changed+suffix:raw;
      await start(raw);await sendChars('中');const direct=await state();
      rec(kind+' selected direct input respects source limits',direct.raw===expect&&
        (changed?direct.focus&&direct.dirty:!direct.dirty&&direct.rev&&!!direct.toast),direct);
      await start(raw);const before=await state();
      await compose('zhong');await wait(48);const pending=await state();
      await compose('');await wait(65);const cancel=await state();
      const back=x=>x.raw===raw&&x.rev&&String(x.pos)===String(before.pos)&&!x.dirty&&!x.composing&&x.focus;
      rec(kind+' composition cancellation preserves direction and untouched model',
        pending.composing&&!pending.dirty&&pending.raw===raw&&back(cancel),{pending,cancel,before});
      await compose('zhong');await wait(44);await debug.sendCommand('Input.insertText',{text:'中'});
      await wait(84);const yes=await state();
      if(changed){
        await sendChars('文');const next=await state();
        await sendKey('Z',['control']);const once=await state();
        await sendKey('Z',['control']);const undo=await state();
        await sendKey('Y',['control']);const redo=await state();
        rec(kind+' IME and next character use the same cut, then undo and redo',
          yes.raw===expect&&yes.focus&&next.raw===expect.replace('中','中文')&&once.raw===expect&&back(undo)&&redo.raw===expect,
          {yes,next,once,undo,redo});
      }else{
        rec(kind+' rejected IME leaves no partial DOM or new history',back(yes)&&!!yes.toast&&
          String(yes.history)===String(before.history),yes);
      }
    }

    const original='> - 江心的**小船慢慢**靠岸，停下脚步。'+suffix;
    const pending=original.replace('小船','半夜小船');
    await start(original);
    await call(()=>{
      const n=__app.editor.activeView().querySelector('strong').firstChild;
      getSelection().collapse(n,0);
    });
    await debug.sendCommand('Input.insertText',{text:'半夜'});
    await call(()=>{
      const p=__app.editor.activeView().querySelector('li p'),t=p.lastChild;
      const it=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      while(it.nextNode()){
        const n=it.currentNode,i=n.data.indexOf('慢慢');
        if(i>=0){getSelection().setBaseAndExtent(t,t.data.indexOf('脚步'),n,i);return}
      }
      throw Error('No active range in the modified draft');
    });
    await wait(94);
    const before=await state();
    await compose('zhong');await compose('');await wait(76);const cancel=await state();
    await compose('zhong');await debug.sendCommand('Input.insertText',{text:'中'});await wait(67);
    const typed=await state();
    await sendKey('Z',['control']);const prior=await state();
    await sendKey('Z',['control']);const initial=await state();
    rec('IME preserves an earlier draft, cancel, confirmation and both undo steps',
      before.raw===pending&&before.rev&&cancel.raw===pending&&cancel.rev&&cancel.dirty&&
      typed.raw==='> - 江心的**半夜小船中**脚步。'+suffix&&prior.raw===pending&&prior.rev&&initial.raw===original,
      {before,cancel,typed,prior,initial});
  }finally{disconnect()}
};
