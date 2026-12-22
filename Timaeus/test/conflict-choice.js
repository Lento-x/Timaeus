'use strict';
const fs = require('node:fs'),path = require('node:path');
const {dialog} = require('electron');

module.exports = async function({run,rec,sendKey,sendChars,win,dir,wait,shot}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const root=fs.mkdtempSync(path.join(dir,'春船 #20% + '));
  const file=path.join(root,'渡口.md'),copy=path.join(root,'另一个文件夹','渡口.md');
  fs.mkdirSync(path.dirname(copy));
  const text='\ufeff桥边的轻舟 🐟 还在。\r\n\r\n尾声。  \n';
  const draft=text.replace('🐟','🐠'), disk=text.replace('🐟','🐡');
  const dialogBefore=dialog.showSaveDialog, size=win.getContentSize(),web=win.webContents,zoom=web.getZoomFactor();
  const info=()=>call(()=>{
    const m=document.querySelector('#modal'),card=m.querySelector('.modal-card'),r=card.getBoundingClientRect();
    const actions=Array.from(m.querySelectorAll('button'),b=>b.getBoundingClientRect());
    return {visible:!!__app._modalResolve,default:document.activeElement.dataset.choice,
      inside:r.top>=0&&r.bottom<=innerHeight&&actions.every(b=>b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&b.top>=0),
      heading:m.querySelector('h2').textContent,body:m.innerText,highlights:Array.from(m.querySelectorAll('mark'),n=>n.textContent),
      warning:__app._saveWarning.textContent,paused:__app._savePause};
  });
  async function shown(heading) {
    for(let i=0;i<80;i++){
      const m=await info();
      if(m.visible&&m.heading.includes(heading)){await wait(205);return await info()}
      await wait(35);
    }
    throw Error('Expected a dialog containing '+heading+', got '+JSON.stringify(await info()));
  }
  const select=choice=>call(choice=>document.querySelector('#modal [data-choice="'+choice+'"]').click(),choice);
  const save=async()=>{await sendKey('S',['control']);return shown('其他程序')};
  const done=()=>call(async()=>{
    if(__app._modalResolve)throw Error('Save dialog still open');
    await __app._savePromise;
    return {path:__app.filePath,name:__app.fileName,
    paused:!!__app._savePause,dirty:__app.dirty,raw:__app.doc.serialize(),selected:getSelection().toString(),
    reverse:getSelection().anchorOffset>getSelection().focusOffset}});
  const bytes=(name,s)=>fs.readFileSync(name,'utf8')===s;
  let previous;
  try {
    fs.writeFileSync(file,text);
    web.setZoomFactor(1.5);
    win.setContentSize(745,588);
    await wait(180);
    previous=await call(async(file,head)=>{
      const a=__app,auto=a.settings.autoSave;
      a.settings.autoSave=false;
      a.setMode('live');
      await a.openDoc(await PF.read(file));
      a.applyEdit(0,head);
      a.editor.enter(0);
      const walk=document.createTreeWalker(a.editor.activeView(),NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){
        const node=walk.currentNode,start=node.data.indexOf('轻舟');
        if(start>=0){getSelection().setBaseAndExtent(node,start+2,node,start);return auto}
      }
      throw Error('selection');
    },file,draft.slice(1,draft.indexOf('\r')+2));
    fs.writeFileSync(file,disk);
    const question=await save();
    rec('the conflict identifies the target and explains the copy destination, defaulting to cancel',
      question.inside&&question.default==='cancel'&&question.body.includes(file)&&/本窗口.*(改用|切换)/.test(question.body)&&
      !question.warning.includes('自动保存')&&question.warning.includes('磁盘'),question);
    await shot('conflict-choice');
    await select('compare');
    const diff=await shown('比较');
    rec('comparison labels the first difference and highlights whole characters in each named version',
      diff.inside&&diff.body.includes('渡口.md')&&diff.body.includes('首处差异')&&diff.body.includes('窗口快照')&&
      diff.body.includes('磁盘')&&['🐠','🐡'].every(s=>diff.highlights.includes(s))&&!diff.body.includes('\ufffd'),diff);
    await shot('conflict-preview');
    await sendKey('Escape');
    await shown('其他程序');
    // Chromium activates the default button on the Enter keypress.
    web.sendInputEvent({type:'keyDown',keyCode:'Enter'});
    web.sendInputEvent({type:'char',keyCode:'\r'});
    web.sendInputEvent({type:'keyUp',keyCode:'Enter'});
    await wait(80);
    const cancelled=await done();
    rec('cancel preserves the reversed phrase and both byte streams',
      bytes(file,disk)&&cancelled.raw===draft.slice(1)&&cancelled.selected==='轻舟'&&cancelled.reverse&&cancelled.dirty,cancelled);
    await sendChars('中');
    const typed=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
    await sendKey('Z',['control']);
    const undone=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
    rec('中 immediately replaces 轻舟 after cancel and one undo restores the whole draft',
      typed===draft.slice(1).replace('轻舟','中')&&undone===draft.slice(1)&&bytes(file,disk),{typed,undone});
    await save();
    await select('compare');await shown('比较');
    const late=disk.replace('🐡','第三稿');
    fs.writeFileSync(file,late);
    await sendKey('Escape');await shown('其他程序');
    await select('overwrite');
    const again=await shown('其他程序');
    rec('reviewing one version cannot authorise a later replacement',
      again.default==='cancel'&&bytes(file,late),again);
    let suggested;
    dialog.showSaveDialog=async(_win,opts)=>{suggested=opts.defaultPath;return {canceled:false,filePath:copy}};
    await select('copy');
    const next=await done();
    rec('a same-name copy gets its own path, content and receipt without changing the newer original',
      suggested===file.replace('.md','-副本.md')&&next.path===copy&&!next.dirty&&!next.paused&&
      bytes(file,late)&&fs.existsSync(copy)&&bytes(copy,draft),{next,suggested});

    // Check the same preview without attempting to save these examples.
    web.setZoomFactor(2);
    win.setContentSize(740,508);
    await wait(180);
    const previews=await call(async copy=>{
      const a=__app,raw=PF.read,result=[];
      try {
        for (const [left,right] of [['\r\n','\n'],[' ','\t'],['e\u0301','e\u0300'],['','x'],['','']]) {
          const prefix='👩🏽‍🔬'.repeat(20)+'<img id="fake-image">';
          PF.read=async()=>({text:prefix+right,format:{encoding:'utf16le',bom:true}});
          const promise=a._compareSaveConflict(copy,{name:'渡口.md',text:prefix+left,format:{encoding:'utf8'}},()=>true);
          await new Promise(r=>setTimeout(r,210));
          const m=document.getElementById('modal'), b=m.querySelector('button').getBoundingClientRect();
          result.push({text:m.innerText,marks:[...m.querySelectorAll('mark')].map(n=>n.textContent),
            safe:!m.querySelector('#fake-image') && b.top>=0 && b.bottom<=innerHeight &&
            b.left>=0 && b.right<=innerWidth && document.activeElement.dataset.choice==='cancel'});
          a.closeDialog('cancel');await promise;
        }
      } finally {PF.read=raw}
      return result;
    },copy);
    rec('comparison spells out line endings, empty suffixes and spaces without parsing source as HTML',
      previews.every(r=>r.safe&&!r.text.includes('\ufffd'))&&
      JSON.stringify(previews.slice(0,4).map(r=>r.marks))===JSON.stringify([['CRLF','LF'],['␠','Tab'],['e\u0301','e\u0300'],['文末','x']]),previews);
    rec('equal decoded content shows both encodings and never authorises overwrite',
      ['文字相同','UTF-16 LE BOM','UTF-8'].every(s=>previews.at(-1).text.includes(s))&&bytes(file,late)&&bytes(copy,draft),previews.at(-1));
  } finally {
    dialog.showSaveDialog=dialogBefore;
    await call(async auto=>{
      const a=__app;
      a.closeDialog('cancel');
      if(typeof auto==='boolean')a.settings.autoSave=auto;
      await Promise.race([a._savePromise,new Promise(r=>setTimeout(r,900))]);
    },previous);
    web.setZoomFactor(zoom);
    win.setContentSize(...size);
    await wait(165);
  }
};
