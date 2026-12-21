'use strict';

module.exports = async function({run,rec,sendKey,sendChars,wait}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const toggle = () => sendKey('/',['control']);
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Y',['control']);
  const state = () => call(() => {
    const a=window.__app, e=a.editor, t=document.activeElement;
    if (a.mode==='source') {
      const cm=a.sourcePane.cm;
      return {source:true,raw:a.sourcePane.snapshot(),selection:cm.getSelection(),
        reverse:CodeMirror.cmpPos(cm.getCursor('anchor'),cm.getCursor())>0,y:cm.cursorCoords().top};
    }
    return {source:false,raw:a.doc.serializeDraft(e.snapshotEdit()),selection:t.value?.slice(t.selectionStart,t.selectionEnd),
      reverse:t.selectionDirection==='backward',field:t.className,idx:e.editing};
  });

  const end = '\r\n\r\n<!-- 旧    &amp;   稿 -->  \n\n  [表]: <资料/原表 录.md> "参照"  \r\n';
  for (const [name,raw] of [
    ['code','~~~~  js  \r\nalpha\r\n轻舟 + 2\n~~~~~'],
    ['language','~~~  轻舟   \nx\n~~~'],
    ['math','  $$x+轻舟$$  '],
    ['math block','  $$  \r\n x + 轻舟\r\n  $$\t'],
    ['front matter','---\r\ntitle: 轻舟\r\n---'],
    ['HTML','<div>轻舟</div>'],
    ['reference','[轻舟]: ./a.md'],
    ['indented','    第一行\r\n\t轻舟']
  ]) {
    const original = (name==='front matter'?'':'前文\r\n\r\n') + raw + end;
    const start = await call(async (original,name) => {
      const a=window.__app;
      a.setMode('live');
      await a.openText(original,'小舟.md',null);
      a.editor.enter(name==='front matter'?0:2);
      if (name==='language') document.querySelector('.mf-lang-input').focus();
      const t=document.activeElement, at=t.value.indexOf('轻舟');
      t.setSelectionRange(at,at+2,'backward');
      return t.className;
    },original,name);
    await toggle(); const source = await state();
    await toggle(); const live = await state();
    await sendChars('中'); const typed = await state();
    await toggle(); const changed = await state();
    await undo(); const restored = await state();
    await toggle(); const back = await state();
    await redo(); const again = await state();
    await undo(); await toggle();
    await sendChars('江'); await toggle(); const branch = await state();
    await sendChars('南'); const next = await state();
    const reverse = s => s.raw===original && s.selection==='轻舟' && s.reverse;
    rec(name+' maps both endpoints, replays in the other mode and branches at the same character',
      source.source && !live.source && [source,live,restored,back].every(reverse) && back.field===start &&
      typed.raw===original.replace('轻舟','中') && changed.raw===typed.raw && again.raw===typed.raw &&
      branch.field===start && branch.raw===original.replace('轻舟','江') && next.raw===original.replace('轻舟','江南'),
      {source,live,typed,changed,restored,back,again,branch,next});
  }

  const multi = '    甲首\r\n\t轻舟\n    乙尾';
  await call(async raw => {
    const a=window.__app;
    await a.openText(raw,'多行.md',null);
    a.editor.enter(0);
    const t=document.activeElement;
    t.setSelectionRange(1,t.value.length-1,'backward');
  },multi+end);
  await toggle(); const across = await state();
  await toggle(); const multiline = await state();
  await sendChars('中'); const joined = await state();
  await undo(); const lookedBack = await state();
  rec('source includes intervening indentation and live selection excludes it',
    across.selection==='首\n\t轻舟\n    乙' && multiline.selection==='首\n轻舟\n乙' &&
    lookedBack.selection===multiline.selection && lookedBack.reverse && lookedBack.raw===multi+end &&
    joined.raw==='    甲中尾'+end,{across,multiline,joined,lookedBack});

  // Check the actual character under the eye, independent of line-height
  // arithmetic. CSS wrapping and the internal scroll of bounded fields matter.
  for (const [name,head,tail] of [['code','~~~js','~~~'],['formula','$$','$$'],['HTML','<pre>','</pre>']]) {
    const wrapped = name==='code';
    const lines = Array.from({length:190},(_,i) => (wrapped && i%8===0 ? '望尽天涯路。'.repeat(42) : '')+
      '第 '+i+' 行。'+(name==='HTML'?'流水无声。'.repeat(5):''));
    lines[135]='轻舟东去。';
    const raw = ['# 题','',head,...lines,tail,'','下一节'].join('\r\n');
    await call(async raw => {
      const a=window.__app;
      await a.openText(raw,'行号.md',null);
      a.setMode('source');
      const cm=a.sourcePane.cm;
      cm.setSelection({line:138,ch:2},{line:138,ch:0});
      cm.scrollTo(null,cm.cursorCoords(null,'local').top-164);
      cm.focus();
    },raw);
    await wait(80);
    const before = await state();
    const positions = [before.y];
    if (wrapped) {
      for (const width of ['64%','']) {
        await call(width => {
          const a = window.__app;
          a.sourcePane.root.style.width = width;
          a.toggleTheme();
        },width);
        await wait(120);
        positions.push((await state()).y);
      }
    }
    await toggle(); await wait(80);
    const visible = await call(() => {
      const t=document.activeElement, rect=t.getBoundingClientRect(), css=getComputedStyle(t);
      const box=window.__app.dom.scroller.getBoundingClientRect();
      const x=rect.left+parseFloat(css.paddingLeft)+2;
      const start=Math.max(box.top,rect.top), finish=Math.min(box.bottom,rect.bottom);
      for (let y=start;y<finish;y+=2) {
        const p=document.caretPositionFromPoint(x,y);
        if (p?.offsetNode===t && t.value.slice(p.offset,p.offset+2)==='轻舟') return y;
      }
      return null;
    });
    await toggle(); await wait(60); const again = await state();
    await toggle(); await sendChars('中'); const typed = await state();
    rec('source and long '+name+' field keep the actual selected line visible on return',
      visible!=null && positions.every(y => y>0 && Math.abs(y-before.y)<16) &&
      Math.abs(before.y-visible)<32 && Math.abs(before.y-again.y)<16 &&
      again.selection==='轻舟' && again.reverse && typed.raw===raw.replace('轻舟','中'),
      {positions,visible,after:again.y,selection:again.selection,typed:typed.raw.includes('中东去')});
  }
};
