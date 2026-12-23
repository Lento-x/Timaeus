'use strict';

// Resolve CSS variables, color-mix() and layered opacity through Chromium.
module.exports = async function({run,rec,sendKey,wait,win,shot}) {
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const web=win.webContents, size=win.getContentSize(),zoom=web.getZoomFactor();
  const name='那天在桥边等船的人与迟来的春天　第三次校订（上篇）.md';
  const raw='# 江岸\r\n\r\n江边的[渡口](#江岸)有一叶轻舟。[^舟]\r\n\r\n[^舟]: 月下独行。  \r\n';
  const setup=async(w,h,z=1)=>{
    web.setZoomFactor(z);win.setContentSize(w,h);await wait(145);
  };
  const layout=()=>call(()=>{
    const tb=document.querySelector('#statusbar');
    const box=el=>el?.getBoundingClientRect();
    const file=document.querySelector('#st-file'), warn=document.getElementById('save-warning')||__app._saveWarning;
    const controls=[...tb.querySelectorAll('button,#st-file,#st-mode,#st-position')].filter(el=>el.getClientRects().length);
    const inside=el=>{
      const r=box(el);
      return r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;
    };
    const end=file.lastElementChild;
    return {width:innerWidth,footer:tb.offsetHeight,visible:file.clientWidth,full:file.textContent,
      tail:end?.textContent,tailWidth:end?.clientWidth,
      warning:warn&&!warn.hidden&&inside(warn)&&warn.scrollWidth<=warn.clientWidth+1&&warn.scrollHeight<=warn.clientHeight+1,
      overflow:controls.filter(el=>!inside(el)).map(el=>el.id),overlap:warn&&!warn.hidden&&box(warn).bottom>box(tb).top+1,
      position:document.getElementById('st-position')?.innerText,source:__app.mode==='source'};
  });
  const colors=()=>call(()=>{
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    function paint(color,opacity=1) {
      ctx.globalAlpha=opacity;ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      const [r,g,b]=ctx.getImageData(0,0,1,1).data.slice(0,3);
      const v=x=>(x/=255)<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4);
      return .2126*v(r)+.7152*v(g)+.0722*v(b)+.05;
    }
    const read=selector=>{
      const el=document.querySelector(selector);
      if(!el?.getClientRects().length)return null;
      const chain=[];for(let x=el;x;x=x.parentElement)chain.unshift(getComputedStyle(x));
      let bg=paint('#fff'),alpha=1;
      for(const item of chain){alpha*=Number(item.opacity);bg=paint(item.backgroundColor,alpha)}
      const style=chain.at(-1),fg=paint(style.color,alpha);
      return +Math.max(bg/fg,fg/bg).toFixed(2);
    };
    const selectors=['#st-file','#st-chars','#st-save','#st-mode','#st-scroll','#st-btn-tb','#st-words',
      '#btn-save','#btn-block-format','#btn-find.active','#write p','#write .mf-link','#write .mf-fnref a','#find-count'];
    return Object.fromEntries(selectors.map(s=>[s,read(s)]).filter(([,value])=>value!==null));
  });
  const original=await call(()=>__app.settings.theme);
  try {
    await setup(1210,800);
    await call(async (raw,name)=>{
      const a=__app;a.setMode('live');await a.openText(raw,name,null);
      if(!a.dom.outline.classList.contains('hidden'))a.toggleOutline();
      a.openFind(false);
    },raw,name);
    const readings={};
    for(const theme of ['light','dark','sepia','paper','terminal','newsprint','pastel','nord','ink']) {
      await call(t=>__app.setTheme(t),theme);await wait(160);
      readings[theme]=await colors();
    }
    rec('nine themes keep status, controls and prose links legible',
      Object.values(readings).every(row=>Object.keys(row).length>=9&&Object.values(row).every(n=>n>=4.5)),readings);
    // Imported hover colours can be fine for pointing but too close to
    // the ink of a selected command. Simulate such a theme on any machine.
    await call(()=>{
      const a=__app;
      a.typoraThemes['test-contrast']=MF.Typora.compile(
        ':root{--bg-color:#363b40;--text-color:#e8f2fb;--primary-color:#6ebfdc;--item-hover-bg-color:#70717d;}');
      a.applyTheme('typora:test-contrast');
    });
    await wait(220);
    const imported=await colors();
    rec('imported hover colours and missing secondary ink keep toolbar and status legible',
      imported['#btn-find.active']>=4.5&&imported['#st-btn-tb']>=4.5&&imported['#st-save']>=4.5&&
      imported['#find-count']>=4.5,imported);
    await call(()=>{delete __app.typoraThemes['test-contrast'];__app.closeFind();__app.setTheme('light')});
    await setup(740,630,1.5);
    const warning='磁盘上的原件已被修改，自动保存暂停。请比较两份稿件或另存副本。';
    await call(warning=>{
      __app._setSavePause(warning);
      __app.dom.back.classList.remove('hidden');
      __app.toast('核对文件位置');
    },warning);
    await wait(210);
    const narrow=await layout();
    rec('a long file name retains both ends beside Return and a whole warning',
      narrow.visible>=88 && narrow.full===name && narrow.tail?.endsWith('上篇）.md') && narrow.tailWidth>=42 &&
      narrow.warning&&!narrow.overflow.length&&!narrow.overlap,narrow);
    const clear=await call(()=>__app.dom.toast.getBoundingClientRect().bottom<=__app._saveWarning.getBoundingClientRect().top);
    rec('a temporary toast cannot cover a persistent save warning',clear);
    await shot('status-warning');
    await call(()=>__app.setMode('source'));
    await setup(740,630,2);
    const source=await layout();
    rec('source line and column do not displace the filename or warning at high zoom',
      source.source && source.position?.includes('行') && source.position.includes('列') &&
      source.visible>=56&&source.warning&&!source.overflow.length&&!source.overlap,source);
    await call(()=>{const a=__app;a._setSavePause('');a.dom.back.classList.add('hidden');a.setMode('live')});
    await setup(960,650);
    if(!await call(()=>!!document.getElementById('st-info')))return;
    await call(()=>document.getElementById('st-info').focus());
    await sendKey('Space');
    const open=await call(()=>{
      const p=__app.dom.statsPopover,r=p.getBoundingClientRect();
      return {open:p.matches(':popover-open'),text:p.innerText,bounds:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth};
    });
    await sendKey('Escape');
    const back=await call(()=>({focus:document.activeElement.id,visible:__app.dom.statsPopover.matches(':popover-open')}));
    rec('Space opens file details, Escape returns to the same button',
      open.open&&open.bounds&&open.text.includes(name)&&!back.visible&&back.focus==='st-info',{open,back});
    await sendKey('Space');await sendKey('Space');
    rec('a second activation closes details without another dismissal',
      await call(()=>!__app.dom.statsPopover.matches(':popover-open')));
    // A path is an interactive control in the details panel. Show a
    // temporary label here without granting a document any disk access.
    await call(()=>__app.dom.stScroll.focus());
    await sendKey('Space');
    const x=await call(()=>{
      const {statsPopover,stPath}=__app.dom;
      stPath.textContent='试读集 / 轻舟.md';
      stPath.hidden=false;
      return statsPopover.getBoundingClientRect().left;
    });
    await sendKey('Tab');
    const path=await call(()=>({focus:document.activeElement.id,x:__app.dom.statsPopover.getBoundingClientRect().left}));
    await sendKey('Escape');
    rec('the right-hand panel stays put on Tab to the path and Escape returns to reading progress',
      x>480&&path.focus==='st-path'&&path.x===x&&await call(()=>document.activeElement===__app.dom.stScroll),{x,path});
    await call(()=>__app.syncStatsPopover());
    const debug=web.debugger,disconnect=require('./debug-session')(debug);
    const emulate=features=>debug.sendCommand('Emulation.setEmulatedMedia',{features});
    try {
      await emulate([{name:'forced-colors',value:'active'},{name:'prefers-reduced-motion',value:'reduce'}]);
      await call(()=>document.getElementById('btn-block-format').focus());
      await sendKey('Down');await wait(120);
      const supported=await call(()=>{
        const el=document.activeElement,c=getComputedStyle(el);
        const button=document.getElementById('btn-block-format'),selected=getComputedStyle(button);
        const marked=selected.backgroundColor!==getComputedStyle(document.getElementById('btn-insert')).backgroundColor&&
          selected.color===getComputedStyle(button.querySelector('.caret')).color;
        return {forced:matchMedia('(forced-colors:active)').matches,marked,outline:c.outlineStyle,focus:el.closest('.dropdown')?.id,
          duration:c.transitionDuration,visible:el.getBoundingClientRect().bottom<=innerHeight};
      });
      await shot('status-contrast');await sendKey('Escape');
      rec('forced colours and reduced motion preserve visible menu focus and Escape',
        supported.forced&&supported.marked&&supported.visible&&supported.outline!=='none'&&supported.focus==='block-menu'&&supported.duration==='0s'&&
        await call(()=>document.activeElement.id==='btn-block-format'),supported);
    } finally {await emulate([]);disconnect()}
    rec('inspecting status, changing theme and high zoom never alter source bytes',
      await call(raw=>!__app.dirty&&__app.doc.serialize()===raw,raw));
  } finally {
    await setup(...size,zoom);
    await call(async t=>{
      const a=__app;a.closeMenus();a._setSavePause('');a.setTheme(t);a.setMode('live');
      if(a.dom.statsPopover?.matches(':popover-open'))a.dom.statsPopover.hidePopover();
      await a.openText('','未命名.md',null);
    },original);
  }
};
