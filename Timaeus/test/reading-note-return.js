'use strict';

const fs = require('node:fs'), path = require('node:path');

// Real named documents reach the same reading history as Ctrl+click.
// Text changes and keyboard input below never touch the source files.
module.exports = async function({run,rec,dir,sendKey,sendChars}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const root = fs.mkdtempSync(path.join(dir,'笔记往返 '));
  const options = await call(()=>{
    const a=__app,{mode,settings:{noteLinks,autoSave}}=a;
    a.settings.noteLinks=true;
    a.settings.autoSave=false;
    a.syncAssociations();
    return {noteLinks,autoSave,mode};
  });
  async function open(name,raw,mode) {
    const file=path.join(root,name+'.md');
    fs.writeFileSync(file,raw);
    await call(async(file,mode)=>{
      const a=__app;
      await a.setMode(mode);
      if (!await a.openDoc(await PF.read(file))) throw Error('test note unavailable');
    },file,mode);
    return file;
  }
  const short='春风里渡口在北岸。\n\n[去](#末)\n\n# 末';
  try {
    const lines='甲\n乙\n丙\n\n[去](#末)\n\n# 末';
    await open('刚换行',lines,'source');
    const mark=await call(async()=>{
      const a=__app,p=a.sourcePane,c=p.cm,n=a.notes.navigation;
      c.focus();
      c.replaceRange('\n',{line:0,ch:0});
      c.setCursor(1,1);
      const pending=p.pending,go=await n.go({fragment:'末'}),there=c.getCursor().line,back=await n.travel(-1);
      return {pending,go,there,back,here:c.getCursor()};
    });
    await sendChars('中');
    rec('a note jump accepts one new source line, returns to 甲 and types there',
      mark.pending&&mark.go&&mark.there===7&&mark.back&&mark.here.line===1&&mark.here.ch===1&&
      await call(()=>__app.sourcePane.cm.getValue())==='\n'+lines.replace('甲','甲中'),mark);

    for (const reverse of [true,false]) for (const change of ['same','inside','above']) {
      await open('三行',lines,'source');
      const result=await call(async(reverse,change)=>{
        const a=__app,c=a.sourcePane.cm,n=a.notes.navigation;
        const ends=[{line:0,ch:0},{line:2,ch:1}];
        c.focus();
        c.setSelection(...(reverse?ends.reverse():ends));
        const go=await n.go({fragment:'末'});
        if (change==='inside') c.replaceRange('水山',{line:1,ch:0},{line:1,ch:1});
        if (change==='above') c.replaceRange('新加\n\n',{line:0,ch:0});
        const back=await n.travel(-1);
        return {go,back,head:c.getCursor(),selected:c.getSelection(),raw:c.getValue()};
      },reverse,change);
      const first=change==='above'?2:0, head=reverse?first:first+2;
      const selected=change==='same'?'甲\n乙\n丙':'';
      rec('return to the active end '+change+' reverse='+reverse,
        result.go&&result.back&&result.head.line===head&&result.head.ch===(reverse?0:1)&&result.selected===selected,result);
      if (change==='inside') {
        await sendChars('中');
        const after=await call(()=>__app.sourcePane.cm.getValue());
        rec('typing after a changed selection never replaces the new lines '+reverse,
          after===(reverse?'中'+result.raw:result.raw.replace('丙','丙中')),{result,after});
      }
    }

    for (const kind of ['changed','same','empty','moved','multi','switch']) {
      await open('源码',short,'source');
      const result=await call(async kind=>{
        const a=__app,n=a.notes.navigation,p=a.sourcePane,c=p.cm;
        c.focus();
        c.replaceRange('\n',{line:0,ch:0});
        c.setSelection({line:1,ch:5},{line:1,ch:3});
        if (kind==='multi') c.addSelection({line:1,ch:8},{line:1,ch:6});
        if (kind==='empty') c.setCursor(0,0);
        const go=await n.go({fragment:'末'});
        if (kind==='switch') await a.setMode('live');
        if (kind==='changed') c.replaceRange('夏',{line:1,ch:3},{line:1,ch:4});
        if (kind==='moved') c.replaceRange('入夜。',{line:1,ch:0});
        const back=await n.travel(-1);
        return {go,back,mode:a.mode,raw:p.cm.getValue(),cursor:p.cm.getCursor(),focus:p.cm.hasFocus()};
      },kind);
      const {raw}=result;
      await sendChars('中');
      const after=await call(()=>__app.sourcePane.cm.getValue());
      await sendKey('z',['control']);
      const undo=await call(()=>__app.sourcePane.cm.getValue());
      const want=kind==='changed'?raw.replace('夏口','中夏口'):kind==='empty'?'中'+raw:
        kind==='multi'?raw.replace('渡口在北岸','中在中'):kind==='moved'?raw.replace('渡口','中渡口'):raw.replace('渡口','中');
      rec('note history with pending source changes, next character and undo '+kind,
        result.go&&result.back&&result.mode==='source'&&result.focus&&after===want&&undo===raw,{result,after,undo});
    }

    for (const exists of [true,false]) for (const insert of ['','初','&copy;','  ',' https://a.org ']) {
      for (const reverse of [false,true]) {
        const file=await open('富文本',short,'live');
        await call(()=>{
          const e=__app.editor;
          e.enter(0);
          getSelection().collapse(e.activeView().querySelector('p').firstChild,1);
        });
        if (insert) await sendChars(insert);
        const result=await call(async(reverse,exists)=>{
          const a=__app,n=a.notes.navigation,s=getSelection();
          const walker=document.createTreeWalker(a.editor.activeView(),NodeFilter.SHOW_TEXT);
          let t;
          while ((t=walker.nextNode())&&!t.data.includes('渡口')) {}
          const i=t.data.indexOf('渡口');
          s.setBaseAndExtent(t,reverse?i+2:i,t,reverse?i:i+2);
          const raw=a.readDraft(),go=await n.go({fragment:exists?'末':'找不到'}),back=await n.travel(-1);
          return {raw,go,back,after:a.readDraft(),selected:s.toString(),reverse:s.anchorOffset>s.focusOffset};
        },reverse,exists);
        await sendChars('中');
        const next=await call(()=>__app.readDraft());
        await sendKey('z',['control']);
        const undo=await call(()=>__app.readDraft());
        rec('note '+(exists?'return':'missing section')+' after '+insert+' reverse='+reverse,
          result.go===exists&&!!result.back===exists&&result.selected==='渡口'&&result.reverse===reverse&&
          result.raw===result.after&&next===result.raw.replace('渡口','中')&&undo===result.raw&&
          fs.readFileSync(file,'utf8')===short,{result,next,undo});
      }
    }

    const long=Array.from({length:148},(_,i)=>'水上往来第'+(i+1)+'船。岸边的一艘小船经过了好多个栈桥和渡口。').join('\n\n')+'\n\n# 末';
    await open('阅读页',long,'live');
    const page=await call(async()=>{
      const a=__app,v=a.virt,n=a.notes.navigation;
      const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const read=()=>{
        const {line,y}=a.pageLocation();
        return {line,y,raw:a.doc.searchTextAt(a.doc.sourceLines.indexAt(line-1))};
      };
      v.scrollToIndex(100,'start');
      await frames();
      const before=read(),go=await n.go({fragment:'末'});
      await frames();
      a.applyEdit(0,'新增的引言。\n\n特别说明。\n\n'+MF.blockText(a.li,a.blocks[0]));
      const back=await n.travel(-1);
      await frames();
      return {before,go,back,here:read()};
    });
    rec('reading page follows the same sentence after an insertion above it',
      page.go&&page.back&&!!page.before.raw&&page.here.raw===page.before.raw&&
      page.here.line===page.before.line+4&&Math.abs(page.here.y-page.before.y)<=1,page);
  } finally {
    await call(async({noteLinks,autoSave,mode})=>{
      const a=__app;
      await a.openText('','未命名.md',null);
      Object.assign(a.settings,{noteLinks,autoSave});
      a.syncAssociations();
      await a.setMode(mode);
    },options);
  }
};
