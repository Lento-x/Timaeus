'use strict';

module.exports = async function({run,rec,sendKey,sendChars,wait,win,shot}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const web=win.webContents, size=win.getContentSize(), zoom=web.getZoomFactor();
  const key=(k,...mods)=>sendKey(k,mods);
  const raw='江边的轻舟靠岸。\r\n\r\n尾声。  \n';
  try {
    await call(async raw=>{
      const a=__app;
      a.setMode('live');
      await a.openDoc({text:raw,name:'渡口.md'});
      a.editor.enter(0);
      const n=document.createTreeWalker(a.editor.activeView(),NodeFilter.SHOW_TEXT).nextNode();
      getSelection().setBaseAndExtent(n,5,n,3);
    },raw);
    await key('F1');
    await wait(210);
    const fieldTop=()=>call(()=>__app.dom.helpFilter.getBoundingClientRect().top);
    const top=await fieldTop();
    const results=[];
    for(const [purpose,needle] of [['回到刚才','Alt'],['只看源文','Ctrl'],['精简工具栏','更多'],
      ['Ctrl + Shift + Z','重做'],['表格','跨单元格'],['恢复稿件','副本']]){
      await key('A','control');
      await sendChars(purpose);
      const rows=await call(()=>Array.from(__app.dom.helpBody.querySelectorAll('.help-row'),e=>e.innerText));
      results.push({purpose,found:rows.some(t=>t.includes(needle)),rows});
    }
    rec('F1 finds a previous position, raw source and draft recovery by purpose',results.every(r=>r.found),results);
    rec('filtering many help entries down to one leaves the input still',Math.abs(top-await fieldTop())<1);
    await shot('help-recovery');
    const active=await call(()=>{
      const tabs=document.querySelector('.help-tabs'), count=()=>document.getElementById('help-count').textContent;
      const rows=()=>document.querySelectorAll('.help-row').length, filtered=rows(), exact=count()===filtered+' 项';
      return {filtered,exact,oneScroll:tabs.scrollHeight<=tabs.clientHeight};
    });
    await key('Tab');
    const clear=await call(()=>document.activeElement.id);
    await key('Space');
    const cleared=await call(()=>document.activeElement===__app.dom.helpFilter&&!__app.dom.helpFilter.value&&
      document.querySelectorAll('.help-row').length>40);
    rec('F1 reports the match count, has one scroll pane and clears without losing the search field',
      active.filtered>0&&active.exact&&active.oneScroll&&clear==='help-clear'&&cleared,{active,clear,cleared});
    await key('Escape');
    const selected=await call(()=>{const s=getSelection();return [s.toString(),s.anchorOffset>s.focusOffset]});
    await sendChars('中');
    const current=()=>call(()=>__app.readDraft());
    const typed=await current();await key('Z','control');
    rec('Escape after a help search restores reverse selection before 中 and undo',
      selected[0]==='轻舟'&&selected[1]&&typed===raw.replace('轻舟','中')&&await current()===raw,{selected,typed});
    await key(',','control');
    await wait(170);
    const info=await call(()=>{
      const a=__app,el=a.dom.settings;
      return {description:el.querySelector('#settings-description').textContent,
        tabs:[...el.querySelectorAll('[role="tab"]')].map(q=>q.textContent),
        scope:el.querySelector('#settings-reset-note')?.textContent,auto:el.querySelector('#set-autosave').parentElement.innerText};
    });
    rec('preferences separate immediate changes, original files and temporary recovery',
      /偏好更改即时生效/.test(info.description)&&info.tabs.includes('隐私与恢复')&&info.tabs.includes('快捷键与辅助')&&
      info.scope?.includes('文稿')&&info.auto.includes('原件'),info);
    await shot('preferences');
    const setting=()=>call(()=>{
      const a=__app,layer=a.dom.settings,active=layer.querySelector('.search-current');
      return {status:document.getElementById('settings-count').textContent,focus:document.activeElement.id,
        tab:layer.querySelector('[role=tab][aria-selected=true]').id,
        hit:active?.querySelector('input')?.id,shown:!!active?.offsetHeight,
        matches:layer.querySelectorAll('.search-hit').length,saved:JSON.stringify(a.settings)};
    });
    const prior=await setting();
    await key('/');
    await sendChars('工具栏');
    const search=await setting();
    await key('Down');
    const next=await setting();
    await key('Tab');
    const cycle=await call(()=>document.activeElement.id);
    await key('Space');
    const wrapped=await setting();
    rec('settings count is a next-result button and wraps without changing the option',
      cycle==='settings-next'&&wrapped.hit===search.hit&&wrapped.focus==='settings-filter'&&wrapped.saved===prior.saved,
      {cycle,wrapped:wrapped.hit,focus:wrapped.focus});
    await key('Down');
    await shot('preferences-toolbar');
    await key('Enter');
    const target=await setting();
    rec('settings search keeps both toolbar options in context and Enter locates without changing',
      search.matches===2&&search.hit==='set-toolbar'&&search.tab==='settings-tab-reading'&&search.shown&&
      next.hit==='set-compact-toolbar'&&next.focus==='settings-filter'&&target.focus===next.hit&&
      target.saved===prior.saved,{first:search.hit,next:next.hit,focus:target.focus,count:search.status});
    await key('/');
    await sendChars('没这个偏好');
    const empty=await setting();
    await key('A','control');
    await sendChars('脚注');
    const note=await setting();
    await key('Tab');
    await key('Space');
    const clearSettings=await setting();
    rec('a missing preference, syntax search and clear never toggle an option',
      empty.status==='无匹配'&&!empty.matches&&note.hit==='set-footnotes'&&note.shown&&
      clearSettings.focus==='settings-filter'&&!clearSettings.matches&&clearSettings.saved===prior.saved,
      {empty:empty.status,note:note.hit,focus:clearSettings.focus});
    await call(()=>document.querySelector('#settings [data-act=settingsReset]').focus());
    await key('Space');await wait(185);
    const confirm=await call(()=>({choice:document.activeElement.dataset.choice,
      detail:document.getElementById('modal-message').textContent,held:__app.dom.settings.inert}));
    await shot('preferences-reset');
    await key('Escape');
    const cancel=await setting();
    rec('reset disclosure names both save options, defaults to Cancel and stays on the original tab',
      confirm.choice==='cancel'&&confirm.held&&confirm.detail.includes('自动保存')&&confirm.detail.includes('崩溃恢复')&&
      cancel.tab===note.tab&&cancel.saved===prior.saved&&await call(()=>document.activeElement.dataset.act==='settingsReset'),
      {confirm,tab:cancel.tab});
    await key('F1');await sendChars('工具栏');await key('Escape');
    const back=await call(()=>{const s=getSelection();return [s.toString(),s.anchorOffset>s.focusOffset,!!__app._panel]});
    await sendChars('中');
    const after=await current();
    await key('Z','control');
    rec('a switch from preferences to the guide returns straight to the original reverse selection',
      back[0]==='轻舟'&&back[1]&&!back[2]&&after===raw.replace('轻舟','中')&&await current()===raw,{back,after});
    await key(',','control');
    await call(()=>document.getElementById('settings-tab-editing').click());
    const fail=await call(async()=>{
      const a=__app,orig=PF.patchSettings;
      await a.flushSettings();
      const old=a.settings.smartPasteSpaces;
      const visible=()=>!!document.querySelector('#settings-error:not([hidden])');
      try {
        PF.patchSettings=async()=>{throw Error('test error')};
        a.settings.smartPasteSpaces=!old;
        const ack=await a.saveSettings();
        const failed=visible();
        PF.patchSettings=orig;
        const retried=await a.flushSettings();
        return {ack,failed,retried,cleared:!visible()};
      } finally {
        PF.patchSettings=orig;
        a.settings.smartPasteSpaces=old;
        await a.saveSettings();
        a.syncSettingsUI();
      }
    });
    rec('a settings write failure remains in preferences until a confirmed retry',
      !fail.ack&&fail.failed&&fail.retried&&fail.cleared,fail);
    web.setZoomFactor(2);win.setContentSize(1400,510);
    await wait(180);
    await key('End');
    const last=await call(()=>{
      const tab=document.activeElement,r=tab.getBoundingClientRect(),p=tab.parentElement.getBoundingClientRect();
      return tab.id==='settings-tab-privacy'&&r.bottom<=p.bottom+1&&r.top>=p.top;
    });
    rec('End brings the whole last preferences tab into view in a short window',last);
    await key('Home');
    await key('Down');
    await key('Tab');
    const slider=()=>call(()=>{
      const slider=document.getElementById('set-font');
      const tabs=document.querySelector('.settings-tabs');
      return {focus:slider===document.activeElement,value:__app.settings.fontSize,
        viewport:[innerWidth,innerHeight],focused:document.hasFocus(),active:document.activeElement.id,
        orientation:tabs.getAttribute('aria-orientation'),tab:tabs.querySelector('[aria-selected=true]')?.id,
        label:document.getElementById('fs-val').textContent,height:slider.getBoundingClientRect().height};
    });
    const start=await slider();
    await key(start.value===32?'Left':'Right');
    const inc=await slider();
    await key(start.value===32?'Right':'Left');
    rec('a slider with a thin track keeps a full click target and exposes its live value',
      start.focus&&start.height>=24&&Math.abs(inc.value-start.value)===1&&inc.label===inc.value+'px'&&
      (await slider()).value===start.value,{start,inc});
    await key('Tab','shift');
    // A keyboard event can land before Chromium delivers the orientation
    // change. Keep that earlier timing deterministic without pausing a key.
    const firstArrow=await call(()=>{
      const list=document.querySelector('.settings-tabs'),tab=document.getElementById('settings-tab-editing');
      tab.focus();tab.click();
      list.setAttribute('aria-orientation','horizontal');
      tab.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
      return {axis:list.getAttribute('aria-orientation'),active:document.activeElement.id};
    });
    rec('an immediate arrow uses the displayed column even before the orientation event',
      firstArrow.axis==='vertical'&&firstArrow.active==='settings-tab-reading',firstArrow);
    web.setZoomFactor(1.5);win.setContentSize(740,650);
    await wait(200);
    await key('End');
    await wait(190);
    const privacy=await call(()=>{
      const a=__app,el=a.dom.settings;
      const list=el.querySelector('.settings-tabs'), body=el.querySelector('.settings-body');
      const tab=document.activeElement;
      const view=document.getElementById(tab.getAttribute('aria-controls'));
      const tabs=[...list.querySelectorAll('[role=tab]:not([hidden])')];
      return {tab:tab.id,singleRow:list.getAttribute('aria-orientation')==='horizontal'&&
        tabs.every(t=>Math.abs(t.getBoundingClientRect().top-tab.getBoundingClientRect().top)<1),
        fit:list.scrollWidth<=list.clientWidth+1&&body.scrollWidth<=body.clientWidth+1&&
        el.querySelector('.settings-done').getBoundingClientRect().bottom<=innerHeight+1,
        text:view?.innerText};
    });
    rec('narrow settings allow keyboard access to recovery limits and history controls',
      privacy.tab==='settings-tab-privacy'&&privacy.singleRow&&privacy.fit&&['明文','8 MiB','64 MiB','管理恢复草稿'].every(s=>privacy.text.includes(s)),privacy);
    await shot('privacy-small');
    win.setContentSize(560,470);web.setZoomFactor(2);
    await wait(190);
    const labels=await call(()=>{
      const list=document.querySelector('.settings-tabs'), r=document.createRange();
      const wrapped=[];
      for (const tab of list.querySelectorAll('[role=tab]:not([hidden])')) {
        // The longer descriptions are still available to a screen reader.
        // Only the direct text of each button is painted in a narrow row.
        for (const node of tab.childNodes) if (node.nodeType===3 && node.data.trim()) {
          r.selectNodeContents(node);
          if (r.getClientRects().length!==1) wrapped.push(tab.id);
        }
      }
      return {wrapped,width:list.clientWidth,scroll:list.scrollWidth};
    });
    rec('visible tab labels including keyboard shortcuts stay on one line at double zoom',
      labels.width>0&&labels.scroll<=labels.width+1&&!labels.wrapped.length,labels);
    web.setZoomFactor(1.5);win.setContentSize(740,650);
    await wait(190);
    await key('Left');
    await key('Tab');
    const trigger=await call(()=>document.activeElement.dataset.act);
    await key('Space');
    const helpOnly=await call(()=>!__app.isSettingsOpen()&&document.activeElement===__app.dom.helpFilter);
    rec('the auxiliary help action opens a single focused panel',trigger==='help'&&helpOnly,{trigger,helpOnly});
    await key('Escape');
    web.setZoomFactor(2);
    await key('F1');
    await key('A','control');
    await key('Backspace');
    await wait(240);
    const fit=await call(()=>{
      const b=__app.dom.helpBody,t=document.querySelector('.help-tabs');
      return [b.scrollWidth,b.clientWidth,b.clientHeight,t.scrollWidth,t.clientWidth];
    });
    rec('the entire guide fits narrow text width at 200% zoom',fit[0]<=fit[1]+1&&fit[2]>100&&fit[3]<=fit[4]+1,fit);
    await shot('help-zoom');
    await key('Escape');
    const damaged=await call(async()=>{
      const a=__app,read=PF.recovery;
      try {
        PF.recovery=async op=>{
          if(op!=='list')throw Error('No damaged draft should be opened or removed');
          return [{name:'无法读取的草稿',damaged:true,time:Date.now()}];
        };
        const pending=a.manageDrafts();
        await new Promise(resolve=>setTimeout(resolve,150));
        const modal=document.getElementById('modal');
        const result={count:document.getElementById('draft-count').textContent,
          restore:!!modal.querySelector('[data-choice="restore"]'),text:modal.innerText,
          cancel:document.activeElement.dataset.choice==='cancel'};
        a.closeDialog('cancel');
        await pending;
        return result;
      } finally {PF.recovery=read;await a.refreshDrafts()}
    });
    rec('a damaged draft remains available without an unusable restore action or a promise to recover',
      damaged.count.includes('0 份可恢复')&&damaged.cancel&&!damaged.restore&&damaged.text.includes('无法读取')&&
      !damaged.text.includes('恢复后'),damaged);
    rec('reading help and inspecting preferences preserve the source',await current()===raw);
  } finally {
    await call(()=>{__app.closeHelp();__app.closeSettings()});
    web.setZoomFactor(zoom);
    win.setContentSize(...size);
    await wait(200);
  }
};
