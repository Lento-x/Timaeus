'use strict';

// The normal smoke shell intentionally omits native chrome. Run this on
// the exact BrowserWindow used to open a document, with an isolated profile.
module.exports = async function ({win,run,rec,wait,sendKey,sendChars,sendMouseClick,shot}) {
  const web = win.webContents;
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const key = async (code,...mod) => { await sendKey(code,mod); await wait(50); };
  async function click(selector) {
    const xy = await call(s => {
      const r=document.querySelector(s)?.getBoundingClientRect();
      if(r?.width)return [r.left+r.width/2,r.top+r.height/2];
    },selector);
    if(!xy)throw Error('Missing target '+selector);
    await sendMouseClick(...xy.map(v => Math.round(v*web.getZoomFactor())));
    await wait(80);
  }
  const text = '# 水边的刻度\r\n\r\n> - 一叶轻舟，借泊北岸。  \r\n\r\n水面平静。\n';
  const longName = '甲 & 乙 · '+ '北岸水尺读数及渡船往来情况'.repeat(6) + '.md';
  await call(async (s,n) => __app.openText(s,n,null),text,longName);
  await wait(200);
  const custom = await call(()=>!!PF.windowMenu);
  rec('native menu is visible only with the system frame',
    win.isMenuBarVisible()!==custom && custom===!process.argv.includes('--system-frame'),{custom,menu:win.isMenuBarVisible()});
  if(!custom) return;
  const resize = async (w,h,z) => {
    win.setContentSize(w,h);
    web.setZoomFactor(z);
    await wait(165);
  };
  for(const [w,h,z] of [[1350,800,1],[1278,800,1],[1110,700,1.15],[960,650,1],[800,600,1.25],[720,520,1],[720,520,1.5],[720,510,2]]){
    await resize(w,h,z);
    const layout=await call(()=>{
      const rect=q=>document.querySelector(q).getBoundingClientRect();
      const o=navigator.windowControlsOverlay.getTitlebarAreaRect();
      const n=rect('#window-name'),m=rect('#window-menus'),a=rect('#window-bar'),b=rect('#toolbar');
      const buttons=[...document.querySelectorAll('#window-menus button')].filter(b=>b.offsetWidth);
      return {size:[innerWidth,innerHeight],caption:[o.width,o.height],rows:[a.height,b.height],title:[n.x,n.right],
        nav:[m.left,m.right],clear:n.width>18&&m.right+4<=n.left&&n.right<=a.right+1&&a.right<=o.right+1&&
          a.height>=o.height-1&&b.top>=a.bottom-1&&b.height<=42&&document.documentElement.scrollWidth===innerWidth,
        controls:buttons.length,compact:buttons[0]?.dataset.key==='',filename:document.getElementById('window-name').textContent};
    });
    const exact=layout.filename===longName;
    delete layout.filename;
    rec('title, menu and buttons share one safe area at '+w+' / '+z,
      exact&&layout.clear&&layout.controls===(layout.compact?1:7),layout);
    if(z===2){
      await shot('frame-small');
      await click('#window-menus [data-key=""]');
      await key('Down');
      await key('Right');
      const next=await call(()=>document.getElementById('window-menu').ariaLabel);
      await key('Escape');
      const back=await call(()=>document.getElementById('window-menu').ariaLabel);
      await key('Escape');
      rec('compact menus drill down by keyboard and Escape returns one level at a time',
        next==='文件'&&back==='菜单'&&await call(()=>!__app.openMenu),{next,back});
      for(const [id,shortcut,mod] of [['#settings',',',['control']],['#help-modal','F1',[]]]){
        await key(shortcut,...mod);await wait(190);
        const box=await call(id=>{
          const target=document.querySelector(id+' .tb[data-act$=Close]'),c=target.getBoundingClientRect();
          const r=document.querySelector(id+' [role=dialog]').getBoundingClientRect();
          const hits=target.contains(document.elementFromPoint(c.left+c.width/2,c.top+c.height/2));
          return {top:r.top,bottom:r.bottom,hits,inside:r.top>=document.getElementById('window-bar').offsetHeight-1&&r.bottom<=innerHeight+1};
        },id);
        await shot('frame-'+id.slice(1));
        rec('the caption buttons leave the dialog close target free at 200% '+id,box.hits&&box.inside,box);
        await key('Escape');
      }
    }
  }
  await resize(1350,800,1);
  await call(()=>{
    const e=__app.editor;
    e.enter(2,{placeCaret(v){
      e.selectText(v,'轻舟');
      const s=getSelection();s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    }});
    e.updateContext();
  });
  const state=()=>call(()=>{
    const a=__app,s=getSelection(),el=document.activeElement;
    return {menu:a.openMenu,group:document.getElementById('window-menu').ariaLabel,focus:el===a.editor.activeView(),
      active:el.closest('#window-menu button')?.querySelector('span')?.textContent,reverse:s.anchorOffset>s.focusOffset,
      text:s.toString(),raw:a.doc.serializeDraft(a.editor.snapshotEdit()),dirty:document.getElementById('window-name').classList.contains('dirty')};
  });
  const original=s=>s.focus&&s.reverse&&s.text==='轻舟'&&s.raw===text&&!s.menu;
  await key('F10');
  const first=await state();
  await key('Down');await key('Down');await key('Down');await key('Down');await key('Down');
  await key('Right');
  const sub=await state();
  await key('Left');const recent=await state();
  await key('Escape');
  const dismissed=await state();
  rec('F10, arrows, recent files and dismissal give a reverse nested selection back',
    first.active==='新建'&&sub.group==='最近打开'&&recent.active==='最近打开'&&original(dismissed),{first,sub,recent,dismissed});
  for(const mouse of [false,true]){
    if(mouse) await click('#window-menus [data-key=O]');
    else {
      await key('O','alt');await key('Left');await key('Right');
    }
    const ready=await state();
    if(ready.group!=='格式'||!ready.menu) {rec('format menu opened',false,ready);return;}
    if(mouse)await click('#window-menu button:first-child');
    else {
      // Native HTML buttons activate on the keypress. Electron does not
      // synthesize its character event from a raw keyDown in this driver.
      web.sendInputEvent({type:'keyDown',keyCode:'Enter'});
      web.sendInputEvent({type:'char',keyCode:'\r'});
      web.sendInputEvent({type:'keyUp',keyCode:'Enter'});
      await wait(100);
    }
    const bold=await state();
    await sendChars('中');
    const typed=await state();
    await key('Z','control');await key('Z','control');
    const back=await state();
    rec((mouse?'mouse':'Alt+O')+' in window menu, bold, 中 and two undos',
      bold.focus&&bold.reverse&&bold.dirty&&bold.raw===text.replace('轻舟','**轻舟**')&&
      typed.raw===text.replace('轻舟','**中**')&&original(back)&&!back.dirty,{ready,bold,typed,back});
  }
  await key('F11');await wait(330);
  await key('V','alt');
  const inFull=win.isFullScreen()&&await call(()=>[...document.querySelectorAll('#window-menu button span')].some(n=>n.textContent==='退出全屏'));
  await key('Escape');await key('F11');await wait(350);
  rec('F11 exposes its own exit and the document stays selected on return',inFull&&!win.isFullScreen()&&original(await state()),{inFull,back:await state()});
};
