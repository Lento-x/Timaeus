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
      receipt:__app.dom.toast.classList.contains('show')&&__app.dom.toast.textContent.startsWith('已保存'),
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
    const typed=await call(()=>__app.readDraft());
    await sendKey('Z',['control']);
    const undone=await call(()=>__app.readDraft());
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

    dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
    const startCopy=()=>call(()=>{void __app.saveAs()});
    await call(()=>{
      const view=__app.editor.activeView();
      if(!view?.isContentEditable||document.activeElement!==view)throw Error('Copy lost the active editor');
      const node=view.querySelector('p').firstChild;
      getSelection().setBaseAndExtent(node,0,node,1);
    });
    await sendChars('江');
    await call(()=>{
      const node=__app.editor.activeView().querySelector('p').firstChild;
      const i=node.data.indexOf('轻舟');
      getSelection().setBaseAndExtent(node,i+2,node,i);
    });
    const changed=draft.replace('桥边','江边');
    await startCopy();
    const existing=await shown('同名文件');
    rec('an occupied copy names the destination without pausing the original',
      existing.default==='cancel'&&existing.inside&&!existing.receipt&&existing.body.includes(file)&&
      existing.body.includes('本窗口改用新文件')&&!existing.paused&&bytes(file,late),existing);
    await shot('save-as-existing');
    await select('compare');await shown('比较');
    fs.writeFileSync(file,'后到的第四稿');
    await sendKey('Escape');await shown('同名文件');
    await select('overwrite');
    const repeated=await shown('再次修改');
    await sendKey('Escape');
    const back=await done();
    rec('one approval cannot cover a later copy and cancel restores the reverse selection',
      repeated.default==='cancel'&&bytes(file,'后到的第四稿')&&bytes(copy,draft)&&back.path===copy&&
      !back.paused&&back.dirty&&back.selected==='轻舟'&&back.reverse,{repeated,back});
    await sendChars('中');
    const replaced=await call(()=>__app.readDraft());
    await sendKey('Z',['control']);
    await sendKey('S',['control']);
    const written=await done();
    rec('after cancelled Save As, typing, undo and Ctrl+S still belong to the original',
      replaced===changed.slice(1).replace('轻舟','中')&&!written.dirty&&written.path===copy&&
      bytes(copy,changed)&&bytes(file,'后到的第四稿'),{replaced,written});
    await startCopy();await shown('同名文件');await select('overwrite');
    const approved=await done();
    rec('explicitly confirming this copy changes the window path and preserves the source',
      approved.path===file&&!approved.paused&&!approved.dirty&&bytes(copy,changed)&&bytes(file,changed),approved);

    // Another window can open the target while the author considers the first
    // dialog. Seeing C on disk does not imply having seen the second author.
    const otherTarget=path.join(root,'另一扇窗口.md');
    const previousPicker=dialog.showSaveDialog;
    const manager=global.__markflowWindows;
    let peer;
    try {
      fs.writeFileSync(otherTarget,'校本 C');
      dialog.showSaveDialog=async()=>({canceled:false,filePath:otherTarget});
      await startCopy();
      await shown('同名文件');
      peer=manager.createWindow({initialPath:otherTarget,parentWindow:win});
      for (let i=0;i<130&&manager.noteDocument(peer).filePath!==otherTarget;i++) await wait(50);
      if (manager.noteDocument(peer).filePath!==otherTarget) throw Error('Second author did not open C');
      await select('overwrite');
      const alert=await shown('另一窗口');
      rec('an occupied target that appeared during the first dialog requires a separate decision',
        alert.default==='cancel'&&alert.body.includes(otherTarget)&&bytes(otherTarget,'校本 C')&&
        bytes(file,changed)&&bytes(copy,changed),alert);
      await select('overwrite');
      const saved=await done();
      const held=await peer.webContents.executeJavaScript('__app.readDraft()');
      rec('confirming that same occupant once publishes the copy and leaves the other draft intact',
        saved.path===otherTarget&&!saved.dirty&&bytes(otherTarget,changed)&&bytes(file,changed)&&held==='校本 C',
        {saved,held});
    } finally {
      dialog.showSaveDialog=previousPicker;
      if (peer&&!peer.isDestroyed()) peer.destroy();
    }

    // The first plate is already at the destination when the second
    // one goes missing. Check what the author actually sees on screen.
    const plates=path.join(root,'原图版.md'), out=path.join(root,'随稿 #20%');
    fs.mkdirSync(out);
    const target=path.join(out,'两张图.md');
    const {createManagedImages}=require('../electron/managed-images');
    const images=createManagedImages(path.join(root,'cache'));
    const icon=require('electron').nativeImage.createFromPath(path.join(__dirname,'..','assets','icon.png'));
    const firstImage=await images.paste(plates,icon.resize({width:32}).toPNG(),'png');
    const secondImage=await images.paste(plates,icon.resize({width:64}).toPNG(),'png');
    const body='![甲]('+firstImage.src+') ![乙]('+secondImage.src+')';
    fs.writeFileSync(plates,body);
    await call(async p=>{await __app.openDoc(await PF.read(p));},plates);
    const heldImage=secondImage.path+'.away',firstCopy=path.join(out,firstImage.src);
    dialog.showSaveDialog=async()=>({canceled:false,filePath:target});
    fs.renameSync(secondImage.path,heldImage);
    try {
      await startCopy();
      const warning=await shown('未能确认保存');
      rec('a partial image copy names the exact folder, explains reuse and does not report success',
        warning.inside&&!warning.receipt&&warning.body.includes(path.dirname(firstCopy))&&
        warning.body.includes('复用')&&warning.body.includes('随稿图片')&&
        !fs.existsSync(target)&&fs.readFileSync(firstCopy).equals(fs.readFileSync(firstImage.path)),warning);
      await shot('save-as-partial-images');
      await sendKey('Escape');
      const kept=await done();
      rec('closing the warning leaves the original draft and copied plate in place',
        kept.path===plates&&kept.raw===body&&!kept.paused&&bytes(plates,body)&&fs.existsSync(firstCopy),kept);
    } finally {fs.renameSync(heldImage,secondImage.path);}
    const oldTime=new Date(1688888888000);
    fs.utimesSync(firstCopy,oldTime,oldTime);
    const beforeRetry=fs.statSync(firstCopy).mtimeMs;
    const retried=await call(()=>__app.saveAs());
    rec('retry completes both plates without rewriting the first one or changing the original',
      retried&&bytes(target,body)&&bytes(plates,body)&&fs.statSync(firstCopy).mtimeMs===beforeRetry&&
      [firstImage,secondImage].every(img=>fs.readFileSync(path.join(out,img.src)).equals(fs.readFileSync(img.path)))&&
      fs.readdirSync(path.dirname(firstCopy)).length===2,await done());

    // The picker first observes C. Compare must bind its approval to the
    // actual version read for display (D), even if C returns in the meantime.
    const compareFile=path.join(root,'同名校对.md');
    const middle='一叶轻舟过江南。\r\n\r\n'.repeat(3600);
    const left='轻舟  \r\n\r\n'+middle+'## 末章\r\n\r\n春水还在。<img id="fake-picture">';
    const right='轻舟 \r\n\r\n'+middle+'## 末章\r\n\r\n船已离岸。<script>未执行</script>';
    fs.writeFileSync(compareFile,'纸本初稿。');
    await call(async (file,raw)=>{
      const a=__app;
      await a.openDoc(await PF.read(file));
      a.applyEdit(0,raw);
    },compareFile,left);
    const c='早到的校对稿。';
    fs.writeFileSync(compareFile,c);
    const stamp=new Date(1688888888000);
    fs.utimesSync(compareFile,stamp,stamp);
    const beforeCompare=fs.statSync(compareFile).mtimeMs;
    await save();
    fs.writeFileSync(compareFile,right);
    await select('compare');
    const first=await shown('比较');
    const review=await call(()=>!!document.querySelector('#modal [data-choice="review"]'));
    rec('a first space is labelled as one difference with full texts available',
      first.highlights.includes('␠')&&first.body.includes('首处')&&review,first);
    if (review) {
      fs.writeFileSync(compareFile,c);
      fs.utimesSync(compareFile,stamp,stamp);
      web.setZoomFactor(1);
      win.setContentSize(1190,808);
      await wait(180);
      await select('review');await shown('全文');
      const full=await call(()=>{
        const area=document.querySelector('#modal-versions');
        const panes=[...area.querySelectorAll('pre')];
        const text=()=>panes.map(p=>p.textContent);
        const start=text(),end=area.querySelector('[data-page="last"]');
        end?.click();
        const done=text();
        const rects=panes.map(p=>p.getBoundingClientRect());
        const raw=start.map((s,i)=>s+done[i]);
        return {raw,visible:rects.every(r=>r.top>0&&r.bottom<innerHeight&&r.width>area.clientWidth*.46) &&
          panes.every(p=>Math.abs(p.scrollHeight-p.scrollTop-p.clientHeight)<2),
          safe:!area.querySelector('img,script,iframe')&&panes.every(p=>!p.isContentEditable&&p.tabIndex===0),
          focus:document.activeElement.dataset.choice,choice:!!end,ends:done.map(s=>s.slice(-50))};
      });
      const {raw,...details}=full;
      rec('both complete snapshots stay fixed after the disk is changed and the last chapter remains selectable',
        raw[0]===left&&raw[1]===right&&full.focus==='cancel'&&full.safe&&full.visible&&full.choice,details);
      await wait(185);
      await shot('conflict-full');
      web.setZoomFactor(2);
      win.setContentSize(720,540);
      await wait(200);
      const narrow=await call(()=>{
        const area=document.querySelector('#modal-versions');
        const [a,b]=[...area.querySelectorAll('pre')].map(p=>p.getBoundingClientRect());
        const btn=document.querySelector('#modal [data-choice=cancel]').getBoundingClientRect();
        return {stacked:a.bottom<=b.top,overflow:area.scrollWidth-area.clientWidth,
          visible:btn.top>=0&&btn.right<=innerWidth&&btn.bottom<=innerHeight};
      });
      rec('at 200 percent the two sources stack, with a reachable way back',
        narrow.stacked&&narrow.overflow<=1&&narrow.visible,narrow);
      await sendKey('Escape');await shown('其他程序');
      await select('overwrite');
      const changedAgain=await shown('再次修改');
      rec('a version which returned after comparison still requires its own decision',
        changedAgain.default==='cancel'&&bytes(compareFile,c)&&fs.statSync(compareFile).mtimeMs===beforeCompare&&
        await call(()=>!document.querySelector('#modal-versions pre')),changedAgain);
    }
    await sendKey('Escape');
    if (!review) {await shown('其他程序');await sendKey('Escape');}
    await done();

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
      ['文字相同','UTF-16 LE BOM','UTF-8'].every(s=>previews.at(-1).text.includes(s))&&bytes(file,changed)&&bytes(copy,changed),previews.at(-1));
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
