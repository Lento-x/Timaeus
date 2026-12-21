'use strict';

// A title can be offscreen, hidden by a fold, or enter/leave the filtered list.
module.exports = async function ({run,rec}) {
  const call = fn => run('(' + fn.toString() + ')()');
  const rename = await call(async () => {
    const a = window.__app;
    await a.openText('# 南岸\n\n## 桥下\n\n正文\n\n' + '## 读数\n\n'.repeat(800),'读数.md',null);
    a.showSidebarTab('outline');
    const view = a._outlineView, [parent,child] = a.outline, distant = a.outline.at(-1);
    const hidden = !view.buttons.has(distant.id);
    a.applyEdit(distant.idx,'## 北岸\n');
    const distantLabel = a.outline.at(-1).text;
    view.buttons.get(parent.id).previousElementSibling.click();
    const b = view.buttons.get(parent.id);
    a.applyEdit(parent.idx,'# 南桥\n');
    a.applyEdit(child.idx,'## 上游\n');
    const closed = view.rows.length === 1 && b.isConnected &&
      b.textContent === '南桥' && b.title === '南桥' &&
      b.previousElementSibling.getAttribute('aria-label') === '展开 南桥';
    b.previousElementSibling.click();
    const reopened = view.buttons.get(child.id)?.textContent;
    view.focusRow(view.rows.length-1);
    return {hidden,distantLabel,closed,reopened,mounted:view.buttons.get(distant.id)?.title};
  });
  rec('a renamed heading updates its label, collapsed branch and unmounted rows together',
    rename.hidden && rename.distantLabel === '北岸' && rename.closed &&
    rename.reopened === '上游' && rename.mounted === '北岸',rename);

  const tree = await call(async () => {
    const a = window.__app, f = a.dom.outlineFilter, view = a._outlineView;
    const settle = () => new Promise(resolve => {
      const end = performance.now() + 900;
      const poll = () => a._olT && performance.now() < end ? requestAnimationFrame(poll) : resolve();
      poll();
    });
    f.value = '上游';
    f.dispatchEvent(new Event('input'));
    const before = view.rows.map(o => o.text);
    a.applyEdit(a.outline[1].idx,'## 下游\n');
    a.applyEdit(a.outline[2].idx,'## 新上游\n');
    await settle();
    const after = view.rows.map(o => o.text);
    f.value = '';
    f.dispatchEvent(new Event('input'));
    const i = a.outline[2].idx;
    a.applyEdit(i,'# 第二章\n');
    a.undo();
    a.redo();
    await settle();
    const level = a.outline[2].level, parent = a.outline[3].parent?.text;
    a.applyEdit(i,'正文\n');
    await settle();
    const removed = a.outline.length === 801 && a.outline[2].parent?.text === '南桥';
    a.undo();
    await settle();
    return {before,after,level,parent,removed,restored:a.outline[2]?.text,count:a.outline.length};
  });
  rec('filtered membership, level, removal and history all follow the latest document',
    tree.before.join() === '上游' && tree.after.join() === '新上游' && tree.level === 1 &&
    tree.parent === '第二章' && tree.removed && tree.restored === '第二章' && tree.count === 802,tree);
};
