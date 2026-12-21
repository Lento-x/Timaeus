'use strict';

// Exercise the live reader in an actual window. Compare the sentence on screen,
// not scrollTop (the estimates of off-screen blocks can legitimately change).
module.exports = async function ({run,rec,sendKey,wait,win}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const size = win.getContentSize();
  win.setContentSize(1152,760);
  await wait(120);
  const sidebar = await call(async () => {
    const a = window.__app, hidden = () => a.dom.outline.classList.contains('hidden');
    await a.openText('# 短札\n\n天与云与山与水，上下一白。','短札.md',null);
    const quiet = hidden() && !a.dom.toast.textContent.startsWith('已打开') && a.dom.stFile.textContent === '短札.md';
    a.toggleOutline();
    const title = !hidden() && a.dom.outlineList.querySelector('.ol-item')?.textContent === '短札';
    a.showSidebarTab('files');
    await a.openText('下一篇','新篇.md',null);
    const files = !hidden() && a.sidebarTab === 'files';
    a.toggleOutline();
    await a.openText('# 卷首\n\n## 一\n\n正文','章回.md',null);
    return {quiet,title,files,chapters:!hidden() && a.sidebarTab === 'outline' && a.outline.length === 2};
  });
  rec('short notes open unobstructed, with manual outline, files and chapter navigation available',
    Object.values(sidebar).every(Boolean),sidebar);

  const text = Array.from({length:320},(_,i) => '第'+i+'段　'+'別駕有何高見，可解張魯之危？'.repeat(12)).join('\r\n\r\n');
  const index = await call(async text => {
    const a = window.__app;
    await a.openText(text,'长书.md',null);
    const idx = a.blocks.findIndex(b => MF.blockText(a.li,b).startsWith('第160段'));
    a.virt.scrollToIndex(idx,'start');
    return idx;
  },text);
  async function position() {
    await wait(350);
    return call(idx => {
      const a = window.__app, p = a.virt.getMountedElement(idx)?.querySelector('p');
      if (!p) return null;
      const r = document.createRange();
      r.setStart(p.firstChild,6);
      r.setEnd(p.firstChild,12);
      return r.getBoundingClientRect().top - a.dom.scroller.getBoundingClientRect().top;
    },index);
  }
  const start = await position();
  await sendKey('PageDown');
  const down = await position();
  await sendKey('PageUp');
  const back = await position();
  await call(() => window.__app.setTheme('dark'));
  const dark = await position();
  await call(() => window.__app.setTheme('light'));
  const light = await position();
  const clean = await call(text => {
    const a = window.__app;
    return document.activeElement === a.dom.scroller && a.dom.outline.classList.contains('hidden') &&
      a.serialize() === text && !a.dirty && !a.editor.isEditing() && !a.undoStack.length && !a.redoStack.length;
  },text);
  rec('paging and light/dark redraw preserve a Chinese sentence, reader focus and the original CRLF manuscript',
    clean && start > 0 && (down === null || down < 0) && [back,dark,light].every(y => y != null && Math.abs(y-start) <= 2),
    {start,down,back,dark,light,clean});

  win.setContentSize(880,760);
  await wait(120);
  const column = await call(async () => {
    const a = window.__app;
    await a.openText('正文。'.repeat(80),'行宽.md',null);
    const width = () => a.dom.content.querySelector('.mf-view').clientWidth;
    const initial = a.settings.lineWidth, normal = width();
    a.settings.lineWidth = 600;
    a.applySettings();
    const custom = width();
    a.settings.lineWidth = initial;
    a.applySettings();
    return {initial,normal,custom};
  });
  rec('compact gutters respect both the default and a custom maximum line width',
    column.normal === column.initial && column.custom === 600,column);

  win.setContentSize(550,760);
  await wait(120);
  const notes = await call(async () => {
    const a = window.__app, id = 'long-manuscript-reference-2026-12-first-edition';
    const raw = '前文。[^张岱] 后文。[^'+id+']\r\n\r\n[^张岱]: 一则短注。\r\n\r\n[^'+id+']: '+ '注释内容。'.repeat(12);
    const initial = a.settings.fontSize;
    a.zoomText(20-initial);
    await a.openText(raw,'脚注.md',null);
    const note = document.getElementById('fn-'+id), body = note.querySelector('.mf-fn-body');
    const link = note.querySelector('.mf-fn-back'), rect = link.getBoundingClientRect();
    const geometry = {note:note.clientWidth,body:body.clientWidth,target:[rect.width,rect.height]};
    const bounded = body.clientWidth > .6*note.clientWidth && note.scrollWidth <= note.clientWidth+1 &&
      rect.width >= 24 && rect.height >= 24 && rect.height <= parseFloat(getComputedStyle(body).lineHeight)+1;
    const labels = note.querySelector('.mf-fn-label').textContent === '['+id+']' &&
      link.getAttribute('aria-label').includes(id) && link.hash === '#fnref-'+id;
    const clean = !a.dirty && !a.undoStack.length && a.serialize() === raw;
    a.editor.enter(a.blocks.findIndex(b => b.footnoteId === id));
    getSelection().collapse(a.editor.activeView().querySelector('.mf-fn-body p').firstChild,2);
    document.execCommand('insertText',false,'中');
    const typed = a.serialize() === raw.replace('注释内容','注释中内容');
    a.undo();
    const restored = a.serialize() === raw;
    a.zoomText(initial-a.settings.fontSize);
    return {bounded,labels,clean,typed,restored,geometry};
  });
  rec('long note IDs leave room for prose, limit the backlink to one line and survive typing and undo',
    notes.bounded && notes.labels && notes.clean && notes.typed && notes.restored,notes);
  win.setContentSize(...size);
  await wait(120);
  await require('./reading-reflow')({run,rec,wait,win});
  await require('./reading-jumps')({run,rec,wait,win,sendKey});
  await require('./reading-keyboard')({run,rec,wait,win,sendKey,dir:process.env.TIMAEUS_SMOKE_SHOTS});
  await require('./live-outline')({run,rec});
};
