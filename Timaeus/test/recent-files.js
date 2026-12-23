'use strict';

const fs=require('node:fs'),path=require('node:path');
const {app,dialog}=require('electron');

module.exports=async function({run,rec,wait,sendKey,win,shot}){
  const profile=app.getPath('userData');
  if(!path.basename(profile).startsWith('timaeus-smoke-'))throw Error('Expected a smoke profile');
  const folder=fs.mkdtempSync(path.join(profile,'同名稿-'));
  const paths=['初稿','校订','付印'].map(k=>path.join(folder,k,'沿江笔记','轻舟 & 月.md'));
  const list=path.join(profile,'recent.json');
  const raw='一叶轻舟。\r\n\r\n江面起风了。  \r\n';
  for (let i=1;i<paths.length;i++) {
    fs.mkdirSync(path.dirname(paths[i]),{recursive:true});fs.writeFileSync(paths[i],i===1?'另一篇':raw);
  }
  const entries=paths.slice(0,2).map(p=>({path:p,name:path.basename(p)}));
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const poll=async query=>{
    for(let i=0;i<40;i++) {if(await call(query))return true;await wait(35);}
    return false;
  };
  // Keep the row scrollable to exercise Windows middle-click auto-scroll.
  // Observe the real buttons but do not create a second app window.
  const checkRows=async id=>{
    const expected=await call(id=>{
      const a=__app, el=document.getElementById(id), {maxHeight}=el.style;
      const calls=[];
      el.style.maxHeight='58px';
      a.openPath=p=>calls.push(['same',p]);
      a.newWindow=p=>calls.push(['new',p]);
      window.finishRowTest=()=>{
        el.style.maxHeight=maxHeight;
        delete a.openPath;delete a.newWindow;
        delete window.finishRowTest;
        return calls;
      };
      const rows=[...el.querySelectorAll('[data-path]')];
      rows[0].firstElementChild.focus();
      return {names:rows.map(row=>row.dataset.path),scroll:el.scrollHeight>el.clientHeight};
    },id);
    let calls;
    try {
      await sendKey('Down');await sendKey('Right');await sendKey('Space');
      await sendKey('Left');await sendKey('Home');await sendKey('Space');
      const point=await call(()=>{
        const r=document.activeElement.getBoundingClientRect();
        return {x:Math.round(r.x+r.width*.4),y:Math.round(r.y+r.height/2)};
      });
      for (const button of ['middle','left']) for (const type of ['mouseDown','mouseUp']) {
        win.webContents.sendInputEvent({type,button,...point,clickCount:1,modifiers:button==='left'?['control']:[]});
        await wait(35);
      }
    } finally { calls=await call(()=>finishRowTest()); }
    const [first,second]=expected.names;
    rec(id+' arrows, Space, middle click and the next Ctrl+click route the correct file exactly once',
      expected.scroll&&JSON.stringify(calls)===JSON.stringify([['new',second],['same',first],['new',first],['new',first]]),
      {expected,calls});
  };
  const pick=dialog.showOpenDialog;
  const saved=fs.existsSync(list)&&fs.readFileSync(list);
  const sidebar=await call(()=>({tab:__app.sidebarTab,hidden:__app.dom.outline.classList.contains('hidden')}));
  const size=win.getContentSize(),zoom=win.webContents.getZoomFactor();
  try {
    win.webContents.setZoomFactor(1);win.setContentSize(960,665);await wait(150);
    await call(async()=>{__app.setMode('live');await __app.openText('','未命名.md',null)});
    await wait(115);
    fs.writeFileSync(list,JSON.stringify(entries));
    await call(async()=>{
      const a=__app;a.focusReader();
      a.dom.welcome.classList.remove('hidden');
      a.syncWindowMeta();
      a.dom.toast.classList.add('hidden');
      if(!a.dom.outline.classList.contains('hidden'))a.toggleOutline();
      await a.refreshRecent();
    });
    const labels=()=>call(()=>[...document.querySelectorAll('#recent-list .rpath')].map(n=>n.textContent));
    const names=await labels();
    await wait(170);
    await shot('recent-same');
    rec('two matching names show only the distinguishing folders',
      names.length===2&&names[0]==='初稿'+path.sep+'沿江笔记'&&names[1]==='校订'+path.sep+'沿江笔记',names);
    await checkRows('recent-list');
    win.webContents.setZoomFactor(2);win.setContentSize(740,583);await wait(235);
    const fit=await call(()=>{
      const w=__app.dom.welcome,card=w.querySelector('.welcome-card');
      w.scrollTop=0;
      const buttons=[...card.querySelectorAll('.welcome-actions-main button')];
      const visible=el=>el.getBoundingClientRect().bottom<=w.getBoundingClientRect().bottom+1;
      return {top:card.getBoundingClientRect().top-w.getBoundingClientRect().top,overflow:w.scrollWidth-w.clientWidth,
        start:!!document.getElementById('st-start').offsetWidth&&!__app.dom.stFile.offsetWidth,
        first:visible(card.querySelector('.recent-item')),main:buttons.filter(visible).length};
    });
    rec('200% welcome screen can scroll back to its first row without sideways overflow',fit.top>=-1&&fit.overflow<=1,fit);
    rec('at 200% welcome shows all launch actions and a recent file without the unsaved status',
      fit.start&&fit.first&&fit.main===3,fit);
    win.webContents.setZoomFactor(1);win.setContentSize(960,665);await wait(150);
    if(!await call(()=>!!document.querySelector('#set-hide-recent')))return rec('privacy preference is available',false);
    const toggle=async()=>{
      await call(async()=>{
        const a=__app;a.action('settings');document.getElementById('settings-tab-privacy').click();
        document.querySelector('#set-hide-recent').click();await a.flushSettings();
      });
      await sendKey('Escape');await wait(140);
    };
    await toggle();
    const hidden=await call(async()=>({list:(await PF.recent()).length,dom:__app.dom.recentList.childElementCount,
      hidden:__app.dom.recentWrap.classList.contains('hidden'),saved:PF.loadSettingsSync().hideRecent}));
    rec('privacy removes recent names and paths from both the UI and subsequent requests',
      hidden.list===0&&!hidden.dom&&hidden.hidden&&hidden.saved&&fs.readFileSync(list,'utf8')===JSON.stringify(entries),hidden);
    await toggle();
    rec('unhide restores the earlier entries',String(names)===String(await labels()));
    const miss=async()=>{
      await call(()=>{const b=document.querySelector('.recent-item');b.focus();b.click()});
      return poll(()=>!!__app._modalResolve);
    };
    if(!await miss())return rec('missing recent document gives a choice',false);
    const choice=await call(()=>({focused:document.activeElement.dataset.choice,
      labels:document.querySelector('#modal-actions').innerText,path:document.getElementById('modal-detail').textContent}));
    rec('missing file offers a safe default, locate and removal only from the list',
      choice.focused==='cancel'&&choice.labels.includes('定位文件')&&choice.labels.includes('移出列表')&&choice.path.includes(paths[0]),choice);
    await wait(170);await shot('recent-missing');
    await sendKey('Escape');await wait(100);
    rec('cancelling returns to the same recent entry',await call(()=>document.activeElement===document.querySelector('.recent-item'))&&
      fs.readFileSync(list,'utf8')===JSON.stringify(entries));
    let located;
    dialog.showOpenDialog=async (_owner,options)=>{located=options.defaultPath;return {canceled:true}};
    await miss();
    const choose=async choice=>{
      await call(c=>document.querySelector('#modal-actions [data-choice="'+c+'"]').click(),choice);
      await poll(()=>!__app._transitioning);await wait(115);
    };
    await choose('locate');
    rec('cancelling the file chooser leaves the old path available',located===paths[0]&&
      String(names)===String(await labels())&&await call(()=>document.activeElement===document.querySelector('.recent-item')));
    await miss();await choose('remove');
    rec('removing a stale path only changes that record, keeping keyboard focus',
      JSON.stringify(JSON.parse(fs.readFileSync(list,'utf8')))===JSON.stringify(entries.slice(1))&&
      await call(()=>document.activeElement===document.querySelector('.recent-item'))&&fs.readFileSync(paths[1],'utf8')==='另一篇');
    fs.writeFileSync(list,JSON.stringify(entries));await call(()=>__app.refreshRecent());
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[paths[2]]});
    await miss();await choose('locate');
    const opened=await call(()=>({file:__app.filePath,raw:__app.doc.serialize(),dirty:__app.dirty}));
    rec('locate reads the selected file including CRLF without changing its namesake',
      opened.file===paths[2]&&opened.raw===raw&&!opened.dirty&&fs.readFileSync(paths[1],'utf8')==='另一篇',opened);
    const tree=await call(async folder=>{
      const a=__app;
      a.folderData=await PF.listFolder(folder);a.showSidebarTab('files');a.renderFilesList();
      return [...a.dom.filesList.querySelectorAll('.file-label')].map(label=>[label.firstChild.textContent,label.lastChild.textContent]);
    },folder);
    await checkRows('files-list');
    rec('opening the document replaces the start hints with real file status',
      await call(()=>!document.getElementById('st-start').offsetWidth&&!!__app.dom.stFile.offsetWidth));
    rec('file tree shows the whole name and distinguishes both subdirectories',
      tree.length===2&&tree.every(r=>r[0]==='轻舟 & 月.md')&&tree[0][1]!==tree[1][1],tree);
  } finally {
    dialog.showOpenDialog=pick;
    if(saved)fs.writeFileSync(list,saved);else if(fs.existsSync(list))fs.unlinkSync(list);
    await call(async sidebar=>{
      const a=__app;
      if(a._modalResolve)a.closeDialog('cancel');
      a.dom.welcome.classList.add('hidden');
      if(a.settings.hideRecent){a.settings.hideRecent=false;await a.saveSettings()}
      a.showSidebarTab(sidebar.tab);
      if(sidebar.hidden)a.toggleOutline();
      await a.refreshRecent();
    },sidebar);
    win.webContents.setZoomFactor(zoom);win.setContentSize(...size);await wait(160);
  }
};
