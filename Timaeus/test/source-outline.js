'use strict';
module.exports = async function ({run,rec,sendKey,sendChars,shot,sendMouseDrag,sendMouseClick,win}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const md = '# 庄子\n\n## 内篇\n\n### 逍遥游\n\n北冥有鱼，其名为鲲。\n\n### 齐物论\n\n## 外篇\n\n#### 秋水\n\n# 附录\n\n正文';
  const [width,height] = win.getContentSize();
  win.setContentSize(840,height);
  await new Promise(resolve => setTimeout(resolve,100));
  const narrow = await call(async md => {
    const a = window.__app;
    await a.openText(md,'narrow.md',null);
    return {width:innerWidth,hidden:a.dom.outline.classList.contains('hidden')};
  },md);
  rec('narrow document opens without an overlay',narrow.width<=900 && narrow.hidden,narrow);
  const revealed = await call(() => {
    const a = window.__app;
    a.showSidebarTab('outline');
    a.dom.outlineList.querySelectorAll('.ol-item')[2].click();
    return a.dom.outline.classList.contains('hidden') && document.activeElement === a.editor.activeView();
  });
  rec('narrow outline reveals and focuses the heading after navigation',revealed);
  win.setContentSize(width,height);
  await new Promise(resolve => setTimeout(resolve,100));
  const tree = await call(async md => {
    const a = window.__app;
    await a.openText(md,'大纲与源码.md',null);
    const list = a.dom.outlineList, all = document.getElementById('outline-fold');
    const rows = () => list.querySelectorAll('.ol-item').length;
    const initial = rows(), h = list.querySelector('.ol-item').offsetHeight;
    const step = parseFloat(getComputedStyle(list).getPropertyValue('--outline-row'));
    const aligned = [...list.querySelectorAll('.ol-row')].every((row,i) =>
      row.offsetTop === i*step && row.offsetHeight === h);
    list.querySelectorAll('button.ol-turn')[1].click();
    const one = rows();
    all.click();
    const none = rows();
    const filter = a.dom.outlineFilter;
    filter.value = '秋水';
    filter.dispatchEvent(new Event('input'));
    const found = list.querySelector('.ol-item')?.textContent;
    filter.value = '';
    filter.dispatchEvent(new Event('input'));
    const restored = rows();
    all.click();
    const rect = a.dom.outline.getBoundingClientRect();
    return {initial,h,step,aligned,one,none,found,restored,all:rows(),right:rect.right,top:rect.top,wide:innerWidth>900};
  },md);
  rec('dense collapsible outline and search through collapsed branches',
    tree.initial===7 && tree.aligned && tree.h===tree.step && tree.h>=24 && tree.h<=28 &&
    tree.one===5 && tree.none===2 && tree.found==='秋水' &&
    tree.restored===2 && tree.all===7 && !!tree.right===tree.wide,tree);
  if (tree.wide) {
    const x = Math.floor(tree.right)-3, y = Math.ceil(tree.top)+100;
    await sendMouseDrag(x,y,x+70,y,false);
    const width = await run('window.__app.dom.outline.offsetWidth');
    rec('drag the outline divider',Math.abs(width-tree.right-70)<3 && !await run('document.body.classList.contains("resizing-sidebar")'),{width});
    await run('document.getElementById("sidebar-grip").dispatchEvent(new MouseEvent("dblclick"))');
  }
  await sendKey('/',['control']);
  const switched = await run('window.__app.mode === "source" && window.__app.sourcePane.cm.hasFocus()');
  rec('switch to focused continuous source with Ctrl+/',switched);
  if (!switched) await run('window.__app.setMode("source")');
  await new Promise(resolve => setTimeout(resolve,180));
  await shot('outline-source');
  await sendKey('A',['control']);
  const selected = await run('window.__app.sourcePane.cm.getSelection()');
  await sendChars('ABC');
  const typed = await run('window.__app.sourcePane.cm.getValue()');
  rec('type immediately and replace a selection across the whole document', selected===md && typed==='ABC',{selected,typed});
  await sendKey('Z',['control']);
  await sendKey('Z',['control','shift']);
  rec('Ctrl+Shift+Z redoes source typing',await run('window.__app.sourcePane.cm.getValue() === "ABC"'));
  await sendKey('Z',['control']);
  await run('window.__app.sourcePane.cm.setCursor(2,0)');
  await sendKey('Backspace');
  await sendKey('Backspace');
  const joined = await run('window.__app.sourcePane.cm.getLine(0)');
  await sendKey('Enter');
  await sendKey('Enter');
  const split = await run('window.__app.sourcePane.cm.getValue()');
  rec('Backspace and Enter cross a Markdown paragraph boundary without leaving source',
    joined==='# 庄子## 内篇' && split===md,{joined,split});
  const checks = await call(async md => {
    const a = window.__app, s = a.sourcePane, cm = s.cm;
    const cases = [];
    for (const [raw,from,to,insert] of [
      [md,2,35,'新段\n\n> 引文'],['甲\n\n乙\n\n丙',1,5,''],['a\n\nb\n',0,5,''],
      ['a\n',2,2,'b'],['a\n',1,2,''],['a',1,1,'\n\n'],['\n\n乙',0,1,'甲\n'],
      ['\n\n',1,1,'c'],['',0,0,'新建'],['a\n\nb\n\nc',3,4,'更换\n\n# 标题']
    ]) {
      await a.openText(raw,'continue.md',null);
      cm.replaceRange(insert,cm.posFromIndex(from),cm.posFromIndex(to));
      const expected = raw.slice(0,from)+insert+raw.slice(to);
      const snapshot = s.snapshot();
      if (!a.commitActiveEdit()) throw Error('Source edit rejected');
      const saved = a.doc.serialize();
      a.undo();
      const back = a.doc.serialize();
      a.redo();
      const redo = a.doc.serialize();
      if (expected!==snapshot || saved!==expected || back!==raw || redo!==expected) cases.push({raw,expected,snapshot,saved,back,redo});
    }
    await a.openText(md,'continue.md',null);
    a.dom.outlineList.querySelectorAll('.ol-item')[5].click();
    const jump = cm.getCursor();
    cm.setSelection({line:6,ch:0},{line:6,ch:4});
    a.action('bold');
    const formatted = cm.getLine(6);
    a.setMode('live');
    return {cases,jump,formatted,live:a.readDraft()===md.replace('北冥有鱼','**北冥有鱼**')};
  },md);
  rec('continuous source patches, terminal lines, undo/redo, outline jump and toolbar',
    !checks.cases.length && checks.jump.line===12 && checks.jump.ch===5 && checks.live,checks);

  const clickTitle = async index => {
    const point = await call(index => {
      const item = window.__app.dom.outlineList.querySelectorAll('.ol-item')[index];
      const box = item.getBoundingClientRect();
      return [Math.round(box.left + 12),Math.round(box.top + box.height/2)];
    },index);
    await sendMouseClick(...point);
  };
  await call(async () => {
    const a = window.__app;
    await a.openText('# 起点\n\n' + '段落\n\n'.repeat(1500) + '## 秋水\n\n末章\n====\n\n正文','jump.md',null);
    a.editor.enter(0,{caretOffset:2});
  });
  await sendChars('X');
  await clickTitle(1);
  const inView = await call(() => {
    const a = window.__app, view = a.editor.activeView(), sel = getSelection();
    const y = view?.getBoundingClientRect().top;
    return !!view && document.activeElement === view && view.contains(sel.anchorNode) &&
      sel.isCollapsed && sel.anchorOffset === 0 && y >= a.dom.scroller.getBoundingClientRect().top && y < innerHeight;
  });
  await sendChars('A');
  await clickTitle(1);
  await sendChars('B');
  await clickTitle(2);
  const live = await call(() => {
    const a = window.__app, view = a.editor.activeView(), sel = getSelection();
    const clean = view && view.cloneNode(true);
    if (clean) clean.querySelectorAll('.mf-delimiter').forEach(el => el.remove());
    const atStart = document.activeElement === view && clean?.textContent.replace(/\u200b/g, '') === '末章' &&
      view.contains(sel.anchorNode) && sel.isCollapsed && sel.anchorOffset === 0 &&
      !(sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest('.mf-delimiter'));
    const raw = a.readDraft();
    return {atStart,start:raw.slice(0,8),end:raw.slice(-35)};
  });
  rec('real outline clicks focus distant, repeated and Setext headings and preserve the previous draft',
    inView && live.atStart && live.start.startsWith('# 起点X') && live.end.includes('## BA秋水\n\n末章\n===='),{inView,live});
  await call(() => {
    const a = window.__app;
    a.setMode('source');
    a.sourcePane.cm.replaceRange('前言\n\n',{line:0,ch:0});
  });
  await clickTitle(1);
  await sendChars('D');
  await clickTitle(2);
  await sendChars('E');
  const raw = await call(() => {
    const a = window.__app, raw = a.readDraft();
    a.setMode('live');
    return {start:raw.slice(0,8),end:raw.slice(-35)};
  });
  rec('source outline clicks move past heading markers after inserting lines above',
    raw.start.startsWith('前言\n\n') && raw.end.includes('## DBA秋水\n\nE末章\n===='),raw);
};
