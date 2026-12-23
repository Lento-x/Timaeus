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
