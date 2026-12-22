'use strict';

module.exports=async function({run,rec,sendKey,sendChars,wait,win}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const cases=[
    ['mark','mark','高亮'],['strike','strike','删除线'],['underline','html','HTML'],['tasklist','tasks','任务列表'],
    ['table','tables','表格'],['mathinline','math','公式'],['mathblock','math','公式'],
    ['footnote','footnotes','脚注'],['comment','html','HTML']
  ];
  const raw='一叶轻舟过江南。\r\n\r\n脚步停了。  \r\n';
  const flags=Object.fromEntries(cases.map(([,key])=>[key,false]));
  const initial=await call(keys=>{
    const a=__app;a.setMode('live');
    return Object.fromEntries(keys.map(k=>[k,a.settings[k]]));
  },Object.keys(flags));
  const start=async (mode,raw)=>{
    await call(async (mode,raw)=>{
      const a=__app;
      a.setMode('live');await a.openText(raw,'轻舟.md',null);
      if(mode==='source'){
        a.setMode('source');
        const cm=a.sourcePane.cm;cm.focus();
        cm.setSelection({line:0,ch:4},{line:0,ch:2});return;
      }
      a.editor.enter(0,{placeCaret(view){
        const t=view.querySelector('p').firstChild;
        getSelection().setBaseAndExtent(t,4,t,2);
      }});
    },mode,raw);
    await wait(90);
  };
  const state=()=>call(()=>{
    const a=__app,cm=a.sourcePane?.active&&a.sourcePane.cm,s=getSelection();
    return {selected:cm?cm.getSelection():s.toString(),reverse:cm?cm.getCursor('anchor').ch>cm.getCursor('head').ch:
      !!s.rangeCount&&!s.isCollapsed&&s.getRangeAt(0).startContainer===s.focusNode&&s.getRangeAt(0).startOffset===s.focusOffset,
      dirty:a.dirty,history:a.doc.undoStack.length,
      raw:cm?a.sourcePane.snapshot():a.doc.serializeDraft(a.editor.snapshotEdit())};
  });
  try{
    await call(flags=>{__app.setExtensions(flags)},flags);
    for(const mode of ['live','source']){
      await start(mode,raw);
      const labels=await call(()=>[...document.querySelectorAll('[data-act="find"],[data-act="replace"],[data-act="back"],[data-act="source"]')].map(b=>
        [b.dataset.act,b.title,b.getAttribute('aria-keyshortcuts'),b.getAttribute('aria-label')]));
      rec(mode+' explains the same shortcut in the toolbar and status bar',labels.length===5&&
        labels.every(([name,title,key,label])=>key===({find:'Control+F',replace:'Control+H',back:'Alt+ArrowLeft',source:'Control+/'})[name]&&
          title.includes(label)&&title.includes(key.replace('Control','Ctrl').replace('ArrowLeft','←'))&&
          (name!=='source'||label===(mode==='live'?'查看源码':'返回实时模式'))),labels);
      const availability=await call(cases=>{
        const a=__app;
        return cases.map(([kind,flag,why])=>{
          const reason=a.editor.formatReason(kind,{},a.renderOpts());
          const buttons=[...document.querySelectorAll('button[data-act="'+kind+'"]')];
          return {kind,reason,aria:buttons.length&&buttons.every(b=>b.getAttribute('aria-disabled')==='true'&&
            b.getAttribute('aria-description')===reason),why};
        });
      },cases);
      rec(mode+' commands and controls share an explanation for every disabled syntax',
        availability.every(e=>e.reason.includes(e.why)&&e.aria),availability);
      const results=[];
      for(const [kind,,why] of cases) {
        const item=await call(async kind=>{
          const a=__app;
          if(!a.editor.formatReason(kind,{},a.renderOpts()))return {kind,guard:false};
          const done=await a.dispatch(kind);
          return {kind,guard:true,done,reason:a.dom.toast.textContent};
        },kind);
        results.push(item.guard&&!item.done&&item.reason.includes(why)?kind:item);
      }
      const before=await state();
      rec(mode+' rejects disabled commands before editing or opening a format dialog',
        results.every(r=>typeof r==='string')&&before.raw===raw&&!before.history&&!before.dirty&&before.selected==='轻舟'&&before.reverse,
        {results,before});
      await start(mode,raw);
      await sendKey('U',['control']);await wait(50);
      const blocked=await state();
      await sendChars('中');await wait(80);
      const typed=await state();
      rec(mode+' Ctrl+U with HTML disabled preserves the selection for the next character',
        blocked.raw===raw&&blocked.reverse&&blocked.selected==='轻舟'&&!blocked.history&&typed.raw===raw.replace('轻舟','中'),
        {blocked,typed});
      await sendKey('Z',['control']);await wait(85);
      const undo=await state();
      rec(mode+' one undo returns to the same selection',undo.raw===raw&&undo.selected==='轻舟'&&undo.reverse,undo);
    }
    const cross=await call(async raw=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(raw,'跨段.md',null);
      const end=a.blocks.findLastIndex(b=>b.type==='paragraph');
      const point=(i,charOffset)=>({blockId:a.blocks[i].id,blockIdx:i,charOffset});
      e.showSelection(point(0,2),point(end,2),true);
      const saved=e.getDocSelectionBounds();
      for (const kind of ['mark','strike','underline','tasklist']) {
        document.querySelector('#ctx-menu [data-act="'+kind+'"]')?.click();
        if(await a.dispatch(kind))return {changed:kind};
        if(!e.sameDocSelection(saved))return {moved:kind};
      }
      return {reversed:saved.reversed,same:a.doc.serialize()===raw,undo:a.doc.undoStack.length};
    },raw);
    rec('context menu and application commands leave a disabled cross-paragraph action untouched',
      cross.reversed&&cross.same&&cross.undo===0,cross);
    await start('source',raw);
    await win.webContents.insertText('==中==');await wait(100);
    const literal=await state();
    rec('typing raw Markdown stays possible when the corresponding command is disabled',
      literal.raw===raw.replace('轻舟','==中=='),literal);
    await call(initial=>{__app.setMode('live');__app.setExtensions(initial)},initial);
    await start('live',raw);
    await sendKey('U',['control']);await wait(70);
    const enabled=await state();
    rec('restoring HTML allows underlining through the same shortcut',enabled.raw===raw.replace('轻舟','<u>轻舟</u>'),enabled);
  } finally {
    await call(initial=>{const a=__app;a.setMode('live');a.setExtensions(initial)},initial);
  }
};
