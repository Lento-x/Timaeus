'use strict';

// A highlighted selection can outlive its keyboard focus. Type and undo as
// well as checking the endpoints, including the independent source editor.
module.exports = async function ({call,click,sendKey,sendChars,resize,rec}) {
  const raw='江畔的轻舟又出发了。  \r\n\r\n<!-- 保留  原样 -->\n';
  const state=()=>call(()=>{
    const a=__app, menu=a.openMenu, theme=a.settings.theme;
    if(a.mode==='source'){
      const cm=a.sourcePane.cm;
      return {menu,theme,focus:cm.hasFocus(),raw:a.sourcePane.snapshot(),text:cm.getSelection(),
        reverse:CodeMirror.cmpPos(cm.getCursor('anchor'),cm.getCursor('head'))>0};
    }
    const s=getSelection();
    return {menu,theme,focus:document.activeElement===a.editor.activeView(),
      raw:a.doc.serializeDraft(a.editor.snapshotEdit()),text:s.toString(),reverse:s.anchorOffset>s.focusOffset};
  });
  const selected=(s,expected=raw)=>!s.menu&&s.focus&&s.raw===expected&&s.reverse&&s.text==='轻舟';
  const select=(raw,mode)=>call(async(raw,mode)=>{
    const a=__app;
    a.setMode('live');
    await a.openText(raw,'江岸.md',null);
    a.setTheme('light');
    if(mode==='source'){
      a.setMode('source');
      const cm=a.sourcePane.cm;
      const p=raw.indexOf('轻舟');
      cm.setSelection({line:0,ch:p+2},{line:0,ch:p});
      cm.focus();
    }else a.editor.enter(0,{placeCaret(v){
      a.editor.selectText(v,'轻舟');
      const s=getSelection();
      s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    }});
  },raw,mode);
  await resize(1240,760);
  const initial=await call(()=>__app.settings.theme);
  try {
    await call(()=>__app.dom.btnTheme.focus());
    await sendKey('Down');
    for(const dims of [[1240,760],[740,640,2]]){
      await resize(...dims);
      const at=()=>call(()=>{
        const el=document.activeElement,r=el.getBoundingClientRect();
        const m=document.getElementById('theme-menu').getBoundingClientRect();
        return {id:el.dataset.themeValue,x:el.offsetLeft,y:el.offsetTop,
          visible:r.top>=m.top&&r.bottom<=m.bottom+1&&r.left>=m.left&&r.right<=m.right+1&&m.bottom<=innerHeight+1};
      });
      const resized=await at();
      await sendKey('Home');
      const first=await at();
      await sendKey('Right');
      const right=await at();
      await sendKey('Down');
      const below=await at();
      await sendKey('Up');
      const back=await at();
      await sendKey('Left');
      const home=await at();
      await sendKey('End');
      const end=await at();
      rec('theme arrows follow the visible grid, keeping focus on resize at '+dims,
        [resized,first,right,below,back,home,end].every(p=>p.id&&p.visible)&&
        first.id==='light'&&right.id==='dark'&&below.y>right.y&&below.x===right.x&&
        back.id===right.id&&home.id===first.id,{resized,first,right,below,back,home,end});
    }
    await sendKey('Escape');
    rec('keyboard theme picker returns to the toolbar after resize',
      await call(()=>!__app.openMenu&&document.activeElement===__app.dom.btnTheme));
    await resize(1240,760);
    for(const mode of ['live','source']){
      for(const button of ['block-format','insert','export','theme','theme-change']){
        await select(raw,mode);
        const change=button==='theme-change';
        await click('#btn-'+(change?'theme':button));
        const opened=await call(()=>__app.openMenu);
        if(change)await click('#theme-grid [data-theme-value="dark"]');
        else await sendKey('Escape');
        const back=await state();
        await sendChars('中');
        const typed=await state();
        await sendKey('Z',['control']);
        const undo=await state();
        rec(mode+' '+button+' returns typing and undo to the original reverse selection',
          !!opened&&selected(back)&&back.theme===(change?'dark':'light')&&
          typed.raw===raw.replace('轻舟','中')&&selected(undo),{opened,back,typed,undo});
      }
      await sendKey('F10',['shift']);
      const ctx=await call(()=>{
        const m=__app.dom.ctxMenu;
        return {act:document.activeElement.dataset.act,scroll:m.scrollHeight-m.clientHeight};
      });
      await sendKey('Right');
      const right=await call(()=>document.activeElement.dataset.act);
      await sendKey('Escape');
      const back=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      rec(mode+' Shift+F10 navigates commands without moving the draft selection',
        ctx.act==='bold'&&!ctx.scroll&&right==='italic'&&selected(back)&&
        typed.raw===raw.replace('轻舟','中')&&selected(await state()),{ctx,right,back,typed});
    }

    // Even with the right text highlighted, typing is lost if Escape
    // leaves focus in the toolbar. Exercise the whole route by key.
    for(const [kind,text] of [
      ['live',raw],['source',raw],['nested','> - [x] 夜色中轻舟渐远。  \r\n'],
      ['table','| 船 | 方位 |\r\n| --- | --- |\r\n| 轻舟 | 南 |\r\n']
    ]){
      await select(text,kind);
      await sendKey('F6');
      const atStart=await call(()=>document.activeElement===__app.dom.btnOutline);
      await sendKey('F6');
      const returned=await state();
      for (const key of ['F6','End','Left','Down']) await sendKey(key);
      const menu=await call(()=>document.activeElement.closest('.dropdown')?.id);
      await sendKey('Escape');
      const trigger=await call(()=>document.activeElement.id);
      await sendKey('Escape');
      const back=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      const undo=await state();
      rec(kind+' F6, toolbar navigation, Escape, immediate 中 and undo return to the reversed range',
        atStart&&selected(returned,text)&&menu==='export-menu'&&trigger==='btn-export'&&
        selected(back,text)&&typed.raw===text.replace('轻舟','中')&&selected(undo,text),
        {atStart,returned,menu,trigger,back,typed,undo});
    }

    // Settings may reparse the document more than once behind the dialog.
    // Its focus stays on the control until Escape, including in source mode.
    for(const mode of ['live','source']){
      const input='> - [x] 夜色中**轻舟**渐远。  \r\n\r\n<!-- 保留  原样 -->\n';
      await select(input,mode);
      await sendKey(',',['control']);
      await click('#settings-tab-markdown');
      const toggle='#set-tasks';
      const initial=await call(()=>__app.settings.tasks);
      await click(toggle);
      const changed=await call(()=>__app.settings.tasks);
      await click(toggle);
      const ready=await call(()=>document.activeElement.id==='set-tasks'&&__app.isSettingsOpen());
      await sendKey('Escape');
      const back=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      const undo=await state();
      rec(mode+' preferences keep control focus, then return the reverse selection after two grammar changes',
        initial!==changed&&ready&&selected(back,input)&&typed.raw===input.replace('轻舟','中')&&selected(undo,input),
        {changed,ready,back,typed,undo});
    }

    for (const [label,after] of [['[轻舟][x]','[中][x]'],['[轻舟][]','[中][轻舟]'],['[轻舟]','[中][轻舟]']]) {
      const defs='\r\n\r\n[x]: ./船.md "行记"\r\n[轻舟]: ./船.md\n[中]: ./另一艘.md\n';
      await select(label+defs,'live');
      await sendKey(',',['control']);
      await click('#settings-tab-markdown');
      await click('#set-tables');
      await click('#set-tables');
      await sendKey('Escape');
      const back=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      const undo=await state();
      rec('changing preferences keeps the original reference target and reverse selection in '+label,
        selected(back,label+defs)&&typed.raw===after+defs&&selected(undo,label+defs),{back,typed,undo});
    }

    // The visible text stays selected inside its new markers. Check focus
    // by actually typing, then undo each edit and toggle the style back off.
    const brief='# 渡口\n\n风平浪静，轻舟靠近了北岸。\n\n';
    await call(async brief=>{
      const a=__app;
      const more=document.getElementById('btn-tools');
      if (more.ariaExpanded==='true') more.click();
      a.setMode('live');await a.openText(brief,'渡口.md',null);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      a.editor.enter(2,{placeCaret(v){
        a.editor.selectText(v,'轻舟');
        const s=getSelection();s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
      }});
      a.editor.updateContext();
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    },brief);
    for(const [width,height,zoom] of [[740,520,2],[1240,760,1]]){
      await resize(width,height,zoom);
      const pos=await call(()=>{
        const a=__app,bar=a.dom.floatBar.getBoundingClientRect(),box=getSelection().getRangeAt(0).getBoundingClientRect();
        const text=document.createRange(),paper=a.dom.scroller.getBoundingClientRect();
        text.selectNodeContents(a.dom.content.querySelector('.mf-h'));
        const title=text.getBoundingClientRect(),gap=Math.max(box.top-bar.bottom,bar.top-box.bottom);
        return {bar:[bar.x,bar.y,bar.width,bar.height],text:getSelection().toString(),heading:[title.right,title.bottom],gap,
          paper:[paper.top,paper.bottom],sel:[box.top,box.bottom],size:__app.settings.fontSize,
          visible:!!bar.width&&bar.left>=paper.left&&bar.right<=paper.right&&bar.top>=paper.top&&bar.bottom<=paper.bottom,
          clear:bar.top>=title.bottom||bar.left>=title.right,below:bar.top>box.bottom,
          near:gap>=4&&gap<=10&&bar.left<box.right&&bar.right>box.left};
      });
      rec('selection tools stay next to 轻舟 and clear of heading text through resize at '+width+' / '+zoom,
        pos.visible&&pos.clear&&pos.near&&pos.below===(zoom===2)&&selected(await state(),brief),pos);
    }
    const phrase='> 1. 北岸\r\n> 2. [x] 夜色中轻舟渐远。';
    const tail='  \r\n\r\n<!-- 保留  原样 -->\n';
    for(const [via,kind,body,replaced] of [
      ['toolbar','bold',phrase,'**轻舟**'],
      ['keys','bold',phrase,'**轻舟**'],
      ['menu','bold',phrase,'**轻舟**'],
      ['float','bold',phrase,'**轻舟**'],
      ['float','underline',phrase,'<u>轻舟</u>'],
      ['source','bold','> - 一叶轻舟归来。','**轻舟**'],
      ['toolbar','italic','## 一叶轻舟归来。 ##','*轻舟*'],
      ['toolbar','mark','江边一叶轻舟。','==轻舟=='],
      ['toolbar','underline','[^江]: 一叶轻舟。','<u>轻舟</u>'],
      ['toolbar','strike','甲==轻舟==乙','~~轻舟~~'],
      ['toolbar','code','- [轻舟](<a%20b.md> "行记")归来。','`轻舟`'],
      ['toolbar','bold','- [轻舟][ 原 名 ]归来。\r\n\r\n[原 名]: ./渡口.md','**轻舟**'],
      ['toolbar','mark','| 名 | 录 |\r\n| --- | ---: |\r\n| 甲 | 一叶轻舟过江 |','==轻舟==']
    ]){
      const input=body+tail, expected=input.replace('轻舟',replaced);
      await select(input,via==='source'?'source':'live');
      const button='.tb-inline [data-act='+kind+']';
      if(via==='keys')await sendKey('B',['control']);
      else if(via==='menu'){await sendKey('F10',['shift']);await sendKey('Space')}
      else await click(via==='float'?'#float-bar [data-act='+kind+']':button);
      const applied=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      const back=await state();
      await sendKey('Z',['control']);
      const original=await state();
      await sendKey('Z',['control','shift']);
      const redone=await state();
      await click(button);
      const cleared=await state();
      rec(via+' '+kind+' selects the label, accepts 中, replays and toggles in '+body.replace(/\s+/g,' ').slice(0,8),
        [applied,back,redone].every(s=>selected(s,expected))&&typed.raw===expected.replace('轻舟','中')&&
        [original,cleared].every(s=>selected(s,input)),{applied,typed,back,original,redone,cleared});
    }
    const tableInItem='> - 北岸\r\n> - 南岸\r\n>\r\n>   | 地点 | 水位 |\r\n>   |:---|---:|\r\n>   | 一叶轻舟过江。 | 二尺 |'+tail;
    await select(tableInItem,'live');
    const tool=await call(()=>document.getElementById('btn-list-indent').ariaDisabled);
    for(const k of [']','[']){
      await sendKey(k,['control']);
      const untouched=await state();
      await sendChars('中');
      const typed=await state();
      await sendKey('Z',['control']);
      const back=await state();
      rec('Ctrl+'+k+' in a cell cannot change its enclosing list',
        tool==='true'&&selected(untouched,tableInItem)&&typed.raw===tableInItem.replace('轻舟','中')&&
        selected(back,tableInItem),{tool,untouched,typed,back});
    }

    const cells='| 地点 | 水位 |\r\n| --- | --- |\r\n| 轻舟 | 二尺 |'+tail;
    await select(cells,'live');
    await click('.tb-inline [data-act=bold]');
    await sendKey('Tab');
    await sendChars('中');
    const second=await state();
    await sendKey('Z',['control']);
    const formatted=await state();
    await sendKey('Z',['control']);
    const original=await state();
    rec('Tab after formatting a table moves typing into the next cell and both undo steps remain separate',
      second.raw===cells.replace('轻舟 | 二尺','**轻舟** | 二尺中')&&
      formatted.raw===cells.replace('轻舟','**轻舟**')&&selected(original,cells),{second,formatted,original});
    await select('**一叶**轻舟~~归来~~。'+tail,'live');
    await click('.tb-inline [data-act=strike]');
    const joined=await state();
    await sendKey('Z',['control']);
    rec('extending a neighbouring strike keeps the selection inside one pair of delimiters',
      selected(joined,'**一叶**~~轻舟归来~~。'+tail)&&selected(await state(),'**一叶**轻舟~~归来~~。'+tail),joined);
    await select('是 `轻舟` 一词。'+tail,'live');
    const disabled=await call(()=>document.querySelector('.tb-inline [data-act=mark]').ariaDisabled);
    const before=await state();
    await click('.tb-inline [data-act=mark]');
    const literal=await state();
    rec('inline code refuses a highlight command without writing literal markers',
      disabled==='true'&&selected(literal,before.raw),{disabled,before,literal});

    const nested='- 北岸\r\n- 轻舟\r\n\r\n| 地点 | 水位 |\r\n| --- | ---: |\r\n| 渡口 | 二尺 |\r\n';
    for(const [type,text] of [['list','轻舟'],['table','二尺']]){
      await call(async(raw,type,text)=>{
        const a=__app;
        a.setMode('live');
        await a.openText(raw,'江岸.md',null);
        a.editor.enter(a.blocks.findIndex(b=>b.type===type),{placeCaret(v){a.editor.selectText(v,text)}});
      },nested,type,text);
      await sendKey('F10',['shift']);
      const target=await call(()=>{
        const d=__app.dom,m=d.ctxMenu;
        const actions=[...m.querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.dataset.act);
        return {list:!!d.ctxListSection.offsetWidth,cell:d.ctxTableSection.offsetWidth&&m.querySelector('.mf-tbl-pos').textContent,
          align:[...m.querySelectorAll('[data-ctx-tbl][role=menuitemradio]')].map(b=>b.ariaChecked),
          indent:m.querySelector('[data-act=indent]').ariaDisabled,unique:new Set(actions).size===actions.length};
      });
      if(type==='list'){
        await click('#ctx-list-section [data-act=indent]');
        const indented=await state();
        await sendKey('Z',['control']);
        rec('context list commands occur once and indent only the second item',
          target.list&&target.unique&&target.indent!=='true'&&indented.raw===nested.replace('- 轻舟','  - 轻舟')&&
          (await state()).raw===nested,{target,indented});
      }else{
        await sendKey('Escape');
        rec('keyboard context menu locates the active table cell',
          !target.list&&target.unique&&target.align.join()==='false,false,true'&&
          /2.*2/.test(target.cell)&&(await state()).raw===nested,target);
      }
    }
  } finally {
    await call(theme=>{
      const a=__app;
      a.closeMenus();
      a.setMode('live');
      a.setTheme(theme);
    },initial);
  }
};
