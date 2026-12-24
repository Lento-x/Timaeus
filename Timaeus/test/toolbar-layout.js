'use strict';

module.exports = async function ({run,rec,sendKey,sendChars,sendMouseClick,wait,win,shot}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const web = win.webContents, size = win.getContentSize(), zoom = web.getZoomFactor();
  const raw = '江边的轻舟靠岸。\r\n';
  const resize = async (w,h,z=1) => {
    web.setZoomFactor(z);
    win.setContentSize(w,h);
    await wait(115);
  };
  const click = async selector => {
    const [x,y]=await call(sel=>{
      const r=document.querySelector(sel).getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2];
    },selector);
    const scale=web.getZoomFactor();
    await sendMouseClick(Math.round(x*scale),Math.round(y*scale));
  };
  const snapshot=()=>call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
  async function checkContextIndent() {
    // Capture the instant the menu opens, before a deferred selection
    // update could mask the previous paragraph's disabled descriptions.
    const list='日渐向晚。\r\n\r\n> 1. 轻舟\r\n> 2. 夜泊\r\n>    - [x] 点灯\r\n>    - [ ] 登岸\r\n';
    const moved='日渐向晚。\r\n\r\n> 1. 轻舟\r\n>    1. 夜泊\r\n>       - [x] 点灯\r\n>       - [ ] 登岸\r\n';
    const point=await call(async raw=>{
      const a=__app;
      await a.openText(raw,'江畔.md',null);
      a.editor.enter(0,{placeCaret:v=>a.editor.selectText(v,'向晚')});
      a.editor.updateContext();
      document.addEventListener('contextmenu',()=>{
        window.__openedList=[...a.dom.ctxListSection.querySelectorAll('button')].map(
          b=>[b.dataset.act,b.ariaDisabled,b.ariaDescription]);
      },{once:true});
      const item=document.querySelector('.mf-view ol > li:nth-child(2)');
      const r=(item.querySelector('p')||item).getBoundingClientRect();
      return [r.x+5,r.y+12];
    },list);
    const [x,y]=point.map(p=>Math.round(p*web.getZoomFactor()));
    for(const type of ['mouseDown','mouseUp']) web.sendInputEvent({type,x,y,button:'right',clickCount:1});
    await wait(110);
    const opened=await call(()=>{
      const result=window.__openedList;
      delete window.__openedList;
      return result;
    });
    await click('#ctx-list-section [data-act=indent]');
    const indented=await snapshot();
    await sendChars('中');
    const typed=await snapshot();
    await sendKey('Z',['control']);
    const restored=await snapshot();
    await sendKey('Z',['control']);
    rec('right-clicking the second list item uses its own availability immediately and keeps both children',
      opened?.length===2&&opened.every(([,disabled,hint])=>disabled!=='true'&&!hint)&&
      indented===moved&&typed===moved.replace('夜泊','中夜泊')&&restored===moved&&await snapshot()===list,
      {opened,indented,typed,restored});
  }
  const measure = () => call(() => {
    const tb=__app.dom.toolbar, more=document.getElementById('btn-tools');
    const buttons=Array.from(tb.querySelectorAll('button')).filter(b=>!b.closest('.dropdown')&&b!==more);
    const visible=buttons.filter(b=>b.getClientRects().length);
    const wide=innerWidth>=1280&&!tb.classList.contains('compact');
    // Wide layouts repeat four commands already available in the block menu.
    const shortcuts=buttons.filter(b=>b.closest('.tb-structure'));
    const problems=[],positions={};
    const settings=document.getElementById('btn-settings').getBoundingClientRect();
    const toggle=more.getBoundingClientRect(),divider=tb.querySelector('.tb-more-sep')?.getBoundingClientRect();
    const adjacent=settings.width && toggle.width && settings.top===toggle.top;
    if (adjacent ? !(divider?.width===1 && divider.height===16 &&
        settings.right<divider.left && divider.right<toggle.left &&
        Math.abs(divider.top+divider.height/2-toggle.top-toggle.height/2)<1) : divider?.width)
      problems.push('settings / more divider');
    if(shortcuts.length!==4)problems.push('missing structure commands');
    for(const b of shortcuts) {
      const menu=tb.querySelector('#block-menu [data-act="'+b.dataset.act+'"]');
      if(!menu||menu.ariaLabel!==b.ariaLabel||visible.includes(b)!==wide)problems.push('shortcut '+b.dataset.act);
    }
    for (const el of [...visible,...(more?.getClientRects().length?[more]:[])]) {
      const r=el.getBoundingClientRect(), top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      const label=el.querySelector('.tb-label');
      positions[el.id||el.dataset.act]=[r.x,r.y,r.width,r.height].join();
      if ((label?.offsetWidth&&label.scrollWidth>label.clientWidth)||!el.contains(top)||r.width<31.9||r.height<31.9||r.right>innerWidth+1||r.left<0||r.bottom>innerHeight)
        problems.push(el.id||el.dataset.act);
    }
    const pinned=['outline','save','find','source'].every(name=>visible.some(b=>b.dataset.act===name))
      && ['btn-block-format','btn-insert'].every(id=>visible.includes(document.getElementById(id)));
    return {width:innerWidth,height:tb.offsetHeight,total:buttons.length-(wide?0:shortcuts.length),visible:visible.length,pinned,problems,
      toggle:!!more?.getClientRects().length,expanded:more?.ariaExpanded,positions};
  });
  try {
    await call(async raw=>{
      const a=__app;
      a.setMode('live');
      await a.openText(raw,'江畔.md',null);
      if(!a.settings.showToolbar)a.toggleToolbar();
      if(!a.dom.outline.classList.contains('hidden'))a.toggleOutline();
    },raw);
    const symbols=await call(()=>{
      const uses=[...document.querySelectorAll('svg use[href^="#i-"]')];
      const missing=uses.map(u=>u.getAttribute('href')).filter(ref=>!document.querySelector(ref));
      const shared={};
      for(const use of document.querySelectorAll(':is(#toolbar,#float-bar,#ctx-menu) [data-act] .ic:not(.caret) use')){
        const action=use.closest('button').dataset.act;
        (shared[action]??=new Set()).add(use.getAttribute('href'));
      }
      const conflicts=Object.keys(shared).filter(k=>shared[k].size>1);
      return {missing,conflicts,total:uses.length,actions:Object.keys(shared).length};
    });
    rec('menus and selection tools share their command pictograms',
      symbols.actions>=25&&!symbols.missing.length&&!symbols.conflicts.length,symbols);

    const prompts=await call(()=>{
      const missing=[],wrong=[];
      for(const [id,cmd] of Object.entries(MF.commands.format)){
        const controls=[...document.querySelectorAll('button[data-act="'+id+'"]')];
        if(!controls.length)missing.push(id);
        for(const b of controls){
          const menu=b.classList.contains('menu-item');
          if(!b.title.includes(cmd.shortcut)||b.getAttribute('aria-keyshortcuts')!==cmd.aria||
              b.ariaLabel!==(b.dataset.label||cmd.label)||
              (menu&&(!b.querySelector('kbd')||b.querySelector('span:not(.menu-h)')?.textContent!==b.ariaLabel)))
            wrong.push([id,b.title,b.ariaLabel]);
        }
      }
      return {missing,wrong};
    });
    rec('format actions share their menu labels, keyboard hints and accessibility shortcuts',
      !prompts.missing.length&&!prompts.wrong.length,prompts);

    const changes=await call(()=>{
      const a=__app, editor=a.editor, reason=editor.formatReason;
      const calls=new Map(), observer=new MutationObserver(()=>{});
      try {
        editor.formatReason=function (act,...args) {
          calls.set(act,(calls.get(act)||0)+1);
          return reason.call(this,act,...args);
        };
        a.updateFormatButtons({bold:true,inTable:true});
        editor.formatReason=reason;
        const bold=[...document.querySelectorAll('[data-act=bold]')];
        const active=bold.every(b=>b.classList.contains('active')&&(b.ariaPressed||b.ariaChecked)==='true');
        const blocked=[...document.querySelectorAll('[data-act=codeblock]')];
        const message=blocked[0].ariaDescription;
        const consistent=blocked.every(b=>b.ariaDisabled==='true'&&b.ariaDescription===message&&!b.title);
        a.updateChrome();
        observer.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
        a.updateFormatButtons();
        a.updateChrome();
        const writes=observer.takeRecords().length;
        a.updateFormatButtons({});
        const restored=blocked.every(b=>!b.ariaDescription&&b.title.includes(MF.commands.format.codeblock.shortcut));
        return {unique:Object.keys(MF.commands.format).every(k=>calls.get(k)===1),writes,
          active:active&&bold.length>=3,message,consistent,restored};
      } finally {
        editor.formatReason=reason;
        observer.disconnect();
      }
    });
    rec('each format is checked once across surfaces and unchanged controls are left alone',
      changes.unique&&changes.writes===0&&changes.active&&!!changes.message&&changes.consistent&&changes.restored,changes);

    await checkContextIndent();

    const indicator=await call(async()=>{
      const a=__app,block=document.getElementById('btn-block-format'),fold=document.getElementById('outline-fold');
      const icon=b=>b.querySelector('use').getAttribute('href');
      const cases=[[{},'正文','paragraph'],[{h2:true},'H2','heading'],[{quote:true},'引用','quote'],
        [{list:true,innerListKind:'tasklist',listDepth:2},'任务 · 2级','task'],[{codeblock:true},'代码块','codeblock']];
      const labels=cases.every(([context,label,name])=>{
        a.updateFormatButtons(context);
        return document.getElementById('block-format-label').textContent===label &&
          icon(block)==='#i-'+name && block.ariaLabel.includes(label);
      });
      a.updateFormatButtons({});
      const text='# 江岸\n\n## 渡口\n\n舟。\n';
      await a.openText(text,'江岸.md',null);
      const initial=icon(fold);
      fold.click();
      const closed=icon(fold);
      fold.click();
      return {labels,initial,closed,reopened:icon(fold),same:a.doc.serialize()===text&&!a.dirty};
    });
    rec('block labels follow context and both outline fold states keep the manuscript intact',
      indicator.labels&&indicator.same&&indicator.initial==='#i-fold'&&indicator.closed==='#i-unfold'&&
      indicator.reopened===indicator.initial,indicator);
    await call(raw=>__app.openText(raw,'江畔.md',null),raw);
    await resize(1240,800);
    await click('#btn-settings');
    await click('#settings-tab-reading');
    await click('#set-compact-toolbar');
    await sendKey('Escape');
    const saved=await call(async()=>await __app.flushSettings()&&PF.loadSettingsSync().compactToolbar);
    await click('#st-btn-tb');
    await click('#st-btn-tb');
    const compact=await measure();
    const labels=await call(()=>{
      const a=__app,theme=document.getElementById('theme-current'),name=theme.textContent;
      try {
        a.updateFormatButtons({list:true,innerListKind:'tasklist',listDepth:100});
        theme.textContent='Newsprint';
        return [...a.dom.toolbar.querySelectorAll('.tb-label')].map(label=>{
          const icon=label.parentElement.querySelector('.ic').getBoundingClientRect();
          const r=label.getBoundingClientRect();
          return {text:label.textContent,fit:r.width>0&&label.scrollWidth<=label.clientWidth,
            offset:Math.abs(r.y+r.height/2-icon.y-icon.height/2)};
        });
      } finally {
        a.updateFormatButtons({});
        theme.textContent=name;
      }
    });
    rec('long list levels, insert, theme and disclosure labels fit beside their icons',
      labels.length===4&&labels[0].text==='任务 · 100级'&&labels.every(l=>l.fit&&l.offset<.6),labels);
    if(compact.toggle)await click('#btn-tools');
    const all=await measure();
    if(compact.toggle)await click('#btn-tools');
    rec('compact preference persists with history, writing and view shortcuts on the first row',
      saved&&compact.toggle&&compact.pinned&&compact.visible<compact.total&&all.visible===all.total&&
      !compact.problems.length&&!all.problems.length&&
      ['btn-undo','btn-redo','bold','italic','link','footnote','btn-theme'].every(id=>compact.positions[id])&&
      await call(raw=>!__app.dirty&&__app.doc.serialize()===raw,raw),{saved,visible:compact.visible,total:all.total});
    await call(()=>document.getElementById('set-compact-toolbar').click());
    for(const dims of [[1380,800],[1360,800],[1350,800],[1280,800],[1278,800],[1240,800],[1100,720],
      [1099,720],[970,650],[960,650],[901,600],[900,600],[760,580],[740,480],
      [800,600,1.25],[885,630,1.5],[882,630,1.5],[740,630,1.5]]) {
      await resize(...dims);
      const {positions,...initial}=await measure();
      let full=initial,moved=[];
      if(initial.toggle) {
        await click('#btn-tools');
        const {positions:after,...expanded}=await measure();
        full=expanded;
        moved=Object.keys(positions).filter(id=>after[id]!==positions[id]);
        if(dims[2]===1.5)await shot('toolbar-more');
        await click('#btn-tools');
      }
      rec('one row and every command reachable at '+dims,initial.height<=45 && initial.pinned &&
        !initial.problems.length && full.visible===full.total && !full.problems.length &&
        (!initial.toggle || (full.expanded==='true'&&!moved.length)),{initial,full,moved});
    }
    if(!await call(()=>!!document.getElementById('btn-tools'))) return;
    await call(()=>document.getElementById('btn-insert').focus());
    await sendKey('Down');
    await sendKey('End');
    const menu=await call(()=>{
      const el=document.activeElement,r=el.getBoundingClientRect(),box=el.closest('.dropdown')?.getBoundingClientRect();
      return {id:el.dataset.act,visible:!!box&&box.left>=0&&box.right<=innerWidth+1&&box.bottom<=innerHeight+1&&
        r.bottom<=box.bottom+1&&r.top>=box.top-1};
    });
    await sendKey('Escape');
    rec('a narrow insert menu exposes its last action and Escape restores its button',menu.id==='frontmatter'&&
      menu.visible&&await call(()=>document.activeElement.id==='btn-insert'),menu);
    await call(()=>document.getElementById('btn-tools').focus());
    await sendKey('Space');
    const {visible,total}=await measure();
    await sendKey('Escape');
    rec('the complete toolbar opens and closes with the keyboard',visible===total&&
      await call(()=>document.activeElement.id==='btn-tools'&&document.activeElement.ariaExpanded==='false'),{visible,total});
    await call(()=>__app.toggleToolbar());
    const restore=await call(()=>!!document.getElementById('st-btn-tb').getClientRects().length);
    if(restore)await click('#st-btn-tb');
    rec('a hidden toolbar can be brought back in a narrow window',restore&&(await measure()).height===44);
    if(!restore)await call(()=>__app.toggleToolbar());
    await resize(740,530);
    const route=[];
    await call(()=>document.getElementById('btn-tools').focus());
    for(const key of ['Down','Home','Right','End','Escape']){
      await sendKey(key);
      route.push(await call(()=>document.activeElement.id||document.activeElement.dataset.act));
    }
    rec('More and arrow keys follow visible toolbar rows and Escape returns to More',
      route.join()==='new,btn-outline,open,btn-export,btn-tools'&&(await measure()).expanded==='false',route);

    await call(()=>__app.editor.enter(0,{placeCaret(view){
      __app.editor.selectText(view,'轻舟');
      const s=getSelection();
      s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    }}));
    await click('#btn-tools');
    const reverse=await call(()=>{
      const s=getSelection();
      return s.toString()==='轻舟'&&s.anchorOffset>s.focusOffset;
    });
    await click('.tb-inline [data-act="bold"]');
    const bold=await snapshot();
    await sendChars('中');
    const typed=await snapshot();
    await sendKey('Z',['control']); await sendKey('Z',['control']);
    const undo=await snapshot();
    rec('show all tools preserves reverse selection, bold, immediate 中 and two undos',
      reverse&&bold===raw.replace('轻舟','**轻舟**')&&typed===raw.replace('轻舟','**中**')&&undo===raw,
      {reverse,bold,typed,undo});

    const focus=()=>call(()=>{
      const a=__app,buttons=Array.from(a.dom.toolbar.querySelectorAll('button:enabled'));
      return {target:document.activeElement.id,field:document.activeElement===a.editor.activeView(),
        reachable:buttons.some(b=>b.tabIndex===0&&b.getClientRects().length)};
    });
    for(const width of [1180,740]){
      await resize(width,630);
      await call(async raw=>{
        const a=__app;
        await a.openText(raw,'江畔.md',null);
        if(!a.dom.btnUndo.getClientRects().length)document.getElementById('btn-tools').click();
        a.applyEdit(0,raw.replace('轻舟','小舟'));
        a.updateChrome();
        a.dom.btnUndo.focus();
      },raw);
      await sendKey('Space');const back=await focus();
      const restored=await snapshot();
      await call(()=>__app.dom.btnRedo.focus());
      await sendKey('Space');const again=await focus();
      rec('disabling the last history command keeps a keyboard path at '+width,
        back.target==='scroller'&&again.target==='scroller'&&back.reachable&&again.reachable&&
        restored===raw&&(await snapshot())===raw.replace('轻舟','小舟'),{back,again,restored});
    }
    await call(async raw=>{
      const a=__app;await a.openText(raw,'江畔.md',null);
      a.editor.enter(0,{placeCaret(v){getSelection().collapse(v.querySelector('p').firstChild,2)}});
    },raw);
    await sendChars('文');await call(()=>__app.dom.btnUndo.focus());
    await sendKey('Space');const after=await focus();
    await sendChars('中');
    rec('a restored draft caret takes priority over toolbar fallback',
      after.field&&after.reachable&&(await snapshot())===raw.replace('江边','江边中'),after);
    await require('./menu-interactions')({call,click,sendKey,sendChars,resize,rec});
  } finally {
    await call(async()=>{
      const a=__app,more=document.getElementById('btn-tools');
      a.closeMenus();
      if(a.settings.compactToolbar)document.getElementById('set-compact-toolbar').click();
      if(more?.ariaExpanded==='true')more.click();
      if(!a.settings.showToolbar)a.toggleToolbar();
      await a.openText('','未命名.md',null);
    });
    await resize(...size,zoom);
  }
};
