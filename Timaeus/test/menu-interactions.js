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
  const selected=s=>!s.menu&&s.focus&&s.raw===raw&&s.reverse&&s.text==='轻舟';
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
        await call(async(raw,mode)=>{
          const a=__app;
          a.setMode('live');
          await a.openText(raw,'江岸.md',null);
          a.setTheme('light');
          if(mode==='source'){
            a.setMode('source');
            const cm=a.sourcePane.cm;
            cm.setSelection({line:0,ch:5},{line:0,ch:3});
            cm.focus();
          }else a.editor.enter(0,{placeCaret(v){
            a.editor.selectText(v,'轻舟');
            const s=getSelection();
            s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
          }});
        },raw,mode);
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
