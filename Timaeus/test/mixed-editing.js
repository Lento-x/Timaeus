'use strict';
module.exports = async function ({run, sendKey, rec}) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  for (const [md, key, expected, type = '', mods = []] of [
    ['> - 甲│乙','Enter','> - 甲\n> - 乙'],
    ['- > 甲│乙','Enter','- > 甲\n  >\n  > 乙'],
    ['> - > 甲│乙','Enter','> - > 甲\n>   >\n>   > 乙'],
    ['> 甲│乙','Enter','> 甲  \n> 乙','',['shift']],
    ['> - 甲│乙','Enter','> - 甲  \n>   乙','',['shift']],
    ['3. 甲│乙\n4. 丙','Enter','3. 甲\n4. 乙\n5. 丙'],
    ['- [x] 甲│乙\n  - [x] 子项','Enter','- [x] 甲\n- [ ] 乙\n  - [x] 子项'],
    ['- [x] │甲','Backspace','- 甲'],
    ['- 甲│\n- 乙','Delete','- 甲乙'],
    ['> - 乙\n> - │甲','Backspace','> - 乙甲'],
    ['> - 甲│','Enter Enter','> - 甲\n>\n> 外层','外层'],
    ['> 前\n>\n> - 甲│\n>\n> 后','Enter Enter','> 前\n>\n> - 甲\n>\n> 外层\n>\n> 后','外层'],
    ['- 甲│','Enter Enter','- 甲\n\n正文','正文'],
    ['## 甲│','Enter','## 甲\n\n正文','正文'],
    ['## │甲','Backspace','甲'],
    ['> 甲│\n>\n> - [x] 乙','Delete','> 甲\n>\n> - [x] 乙'],
    ['|A|B|\n|---|---|\n|甲│|乙|','Delete','|A|B|\n|---|---|\n|甲|乙|'],
    ['> 甲│\n>\n> $$\n> x\n> $$','Delete','> 甲\n>\n> $$\n> x\n> $$']
  ]) {
    await call(async md => {
      const a = window.__app, e = a.editor;
      await a.openText(md.replace('│',''),'mixed.md',null);
      e.enter(0);
      const walker = document.createTreeWalker(e.activeView(), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, i = node.data.indexOf('甲');
        if (i !== -1) {
          getSelection().collapse(node, i + Number(md.includes('甲│')));
          return;
        }
      }
      throw Error('missing mixed case anchor ' + md);
    },md);
    for (const k of key.split(' ')) await sendKey(k,mods);
    if (type) await call(t => document.execCommand('insertText',false,t), type);
    const state = await call(async () => {
      const a = window.__app;
      const nestedP = !!a.dom.content.querySelector('p p');
      a.editor.commit(false);
      const raw = a.doc.serialize();
      await a.openText(raw,'mixed-reopen.md',null);
      return {raw,nestedP,reopen:a.readDraft()};
    });
    rec('mixed ' + key + ' ' + JSON.stringify(md), !state.nestedP && state.raw.trimEnd() === expected &&
      state.reopen === state.raw, {expected,state});
  }

  /* ---- List boundary, multi-level nesting, toolbar & extended syntax E2E ---- */
  const DEMO_LIST_MD = [
    '## 列表与任务',
    '',
    '- 第一项',
    '- 第二项',
    '  - 嵌套项',
    '- [ ] 待办事项（点击复选框可切换）',
    '- [x] 已完成事项',
    '',
    '1. 有序一',
    '2. 有序二',
    '3. 有序三',
    ''
  ].join('\n');

  // Issue 1: Backspace clearing first unordered item then backspacing empty line merges cleanly into heading without corrupting remaining list
  await call(async md => {
    const a = window.__app, e = a.editor;
    await a.openText(md, 'list-issue1.md', null);
    const listIdx = a.blocks.findIndex(b => b.type === 'list');
    e.enter(listIdx, { atStart: true });
    const li = e.activeView().querySelector('li');
    const p = li.querySelector('p') || li;
    const tn = Array.from(p.childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('第一项'));
    getSelection().collapse(tn, tn.nodeValue.length);
  }, DEMO_LIST_MD);
  // Delete 3 chars of "第一项", then 4th Backspace cancels bullet into standalone empty paragraph
  for (let k = 0; k < 4; k++) await sendKey('Backspace');
  const issue1AfterExit = await call(async () => {
    const a = window.__app, e = a.editor;
    const emptyIdx = e.editing;
    const isEmptyBlock = emptyIdx >= 0 && !!a.blocks[emptyIdx] && !!a.blocks[emptyIdx].empty;
    // Blur to heading and come back: the empty line must persist, never vanish silently
    e.enter(0, { atStart: false });
    const persisted = !!a.blocks[emptyIdx] && !!a.blocks[emptyIdx].empty;
    e.enter(emptyIdx, { atStart: true });
    return { emptyIdx, isEmptyBlock, persisted, raw: a.doc.serialize() };
  });
  // 5th Backspace deletes the empty paragraph and lands at end of "## 列表与任务"
  await sendKey('Backspace');
  const issue1Final = await call(async () => {
    const a = window.__app, e = a.editor;
    const editingIdx = e.editing;
    e.commit(false);
    const raw = a.doc.serialize();
    const h2 = a.dom.content.querySelector('h2');
    return { editingIdx, raw, h2Text: h2 ? h2.textContent : '' };
  });
  rec('issue 1: first bullet Backspace exit persists empty block and next Backspace leaves list intact',
    issue1AfterExit.isEmptyBlock && issue1AfterExit.persisted &&
    issue1Final.editingIdx === 0 &&
    issue1Final.h2Text === '列表与任务' &&
    issue1Final.raw.includes('## 列表与任务\n\n- 第二项\n  - 嵌套项\n- [ ] 待办事项（点击复选框可切换）\n- [x] 已完成事项'),
    { issue1AfterExit, issue1Final });

  // Issue 4: Ordered list after unordered list — clearing "有序一" persists empty line on blur and Backspace removes it cleanly
  await call(async md => {
    const a = window.__app, e = a.editor;
    await a.openText(md, 'list-issue4.md', null);
    const olIdx = a.blocks.findLastIndex(b => b.type === 'list');
    e.enter(olIdx, { atStart: true });
    const li = e.activeView().querySelector('ol > li');
    const p = li.querySelector('p') || li;
    const tn = Array.from(p.childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('有序一'));
    getSelection().collapse(tn, tn.nodeValue.length);
  }, DEMO_LIST_MD);
  for (let k = 0; k < 4; k++) await sendKey('Backspace');
  const issue4AfterExit = await call(async () => {
    const a = window.__app, e = a.editor;
    const emptyIdx = e.editing;
    const isEmptyBlock = emptyIdx >= 0 && !!a.blocks[emptyIdx] && !!a.blocks[emptyIdx].empty;
    // Blur to another block: empty line must NOT disappear on its own!
    e.enter(0, { atStart: false });
    const persisted = !!a.blocks[emptyIdx] && !!a.blocks[emptyIdx].empty;
    e.enter(emptyIdx, { atStart: true });
    return { emptyIdx, isEmptyBlock, persisted };
  });
  await sendKey('Backspace');
  const issue4Final = await call(async () => {
    const a = window.__app, e = a.editor;
    const landedBlockType = e.editing >= 0 && a.blocks[e.editing] ? a.blocks[e.editing].type : '';
    const sel = getSelection();
    const landedLi = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li') : null;
    const landedText = landedLi ? landedLi.textContent.trim() : '';
    e.commit(false);
    return { landedBlockType, landedText, raw: a.doc.serialize() };
  });
  rec('issue 4: ordered list first-item Backspace persists on blur and deletes cleanly into previous list',
    issue4AfterExit.isEmptyBlock && issue4AfterExit.persisted &&
    issue4Final.landedBlockType === 'list' &&
    issue4Final.landedText.includes('已完成事项') &&
    issue4Final.raw.includes('- [x] 已完成事项\n\n1. 有序二\n2. 有序三'),
    { issue4AfterExit, issue4Final });

  // Issue 3: 3rd-level empty unordered list item renders as level-3 UL (never Setext H2) and stays editable
  const LEVEL3_EMPTY_MD = [
    '## 列表与任务',
    '',
    '- 第一项',
    '- 第二项',
    '  - 嵌套项',
    '    - ',
    '- [ ] 待办事项（点击复选框可切换）',
    '- [x] 已完成事项',
    ''
  ].join('\n');
  const issue3Check = await call(async md => {
    const a = window.__app, e = a.editor;
    await a.openText(md, 'list-issue3.md', null);
    const listIdx = a.blocks.findIndex(b => b.type === 'list');
    const el = a.virt.nodes.get(listIdx);
    const view = el.querySelector('.mf-view');
    const h2InList = view.querySelectorAll('h2').length;
    const ulCount = view.querySelectorAll('ul').length;
    const level3Li = view.querySelector('ul ul ul > li');
    const hasCaretP = !!(level3Li && level3Li.querySelector('p'));
    e.enter(listIdx);
    const p3 = level3Li.querySelector('p') || level3Li;
    getSelection().collapse(p3, 0);
    e.updateContext();
    const label3 = document.getElementById('block-format-label').textContent;
    document.execCommand('insertText', false, '三级项');
    e.commit(false);
    const raw = a.doc.serialize();
    await a.openText(raw, 'list-issue3-reopen.md', null);
    return { h2InList, ulCount, hasCaretP, label3, raw, reopen: a.readDraft() };
  }, LEVEL3_EMPTY_MD);
  rec('issue 3: 3rd-level empty bullet never becomes Setext H2 and edits cleanly',
    issue3Check.h2InList === 0 && issue3Check.ulCount === 3 && issue3Check.hasCaretP &&
    issue3Check.label3 === '无序 · 3级' &&
    issue3Check.raw.includes('  - 嵌套项\n    - 三级项\n') &&
    issue3Check.reopen === issue3Check.raw,
    issue3Check);

  // Issue 2: Toolbar indent/outdent buttons, Ctrl+]/Ctrl+[ direction, context menu list section, and extended syntax actions
  await call(async md => {
    const a = window.__app, e = a.editor;
    await a.openText(md, 'list-issue2.md', null);
    const listIdx = a.blocks.findIndex(b => b.type === 'list');
    e.enter(listIdx);
    const firstLi = e.activeView().querySelector('ul > li');
    const secondLi = firstLi.nextElementSibling;
    const p1 = firstLi.querySelector('p');
    getSelection().collapse(p1.firstChild, 0);
    e.updateContext();
    window.__listAudit = {
      firstCanIndent: document.getElementById('btn-list-indent').getAttribute('aria-disabled'),
      firstCanOutdent: document.getElementById('btn-list-outdent').getAttribute('aria-disabled'),
      firstLabel: document.getElementById('block-format-label').textContent
    };
    const p2 = secondLi.querySelector('p');
    getSelection().collapse(p2.firstChild, 0);
    e.updateContext();
    window.__listAudit.secondCanIndent = document.getElementById('btn-list-indent').getAttribute('aria-disabled');
    // Test toolbar indent button on second item (becomes level 2 under 第一项)
    document.getElementById('btn-list-indent').click();
    window.__listAudit.afterToolbarIndentLabel = document.getElementById('block-format-label').textContent;
    // Outdent back with toolbar button
    document.getElementById('btn-list-outdent').click();
    window.__listAudit.afterToolbarOutdentLabel = document.getElementById('block-format-label').textContent;
  }, '- 第一项\n- 第二项\n- 第三项\n');
  // Verify Ctrl+] indents and Ctrl+[ outdents (not inverted!)
  await sendKey(']', ['control']);
  const afterCtrlBracket = await call(() => ({
    labelIn: document.getElementById('block-format-label').textContent
  }));
  await sendKey('[', ['control']);
  const issue2Toolbar = await call(() => {
    const a = window.__app, e = a.editor;
    const labelOut = document.getElementById('block-format-label').textContent;
    // Indent second item and test right-click context menu list section
    a.dispatch('indent');
    const nestedLi = e.activeView().querySelector('ul ul > li');
    nestedLi.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }));
    const ctxVisible = !a.dom.ctxListSection.classList.contains('hidden');
    const ctxDim = a.dom.ctxListDim.textContent;
    a.dom.ctxListSection.querySelector('[data-act="outdent"]').click();
    const afterCtxLabel = document.getElementById('block-format-label').textContent;
    const audit = window.__listAudit;
    delete window.__listAudit;
    return { audit, labelOut, ctxVisible, ctxDim, afterCtxLabel };
  });
  rec('issue 2: list toolbar buttons, Ctrl+]/Ctrl+[ direction, level label and context menu',
    issue2Toolbar.audit.firstCanIndent === 'true' &&
    issue2Toolbar.audit.firstCanOutdent === 'false' &&
    issue2Toolbar.audit.firstLabel === '无序列表' &&
    issue2Toolbar.audit.secondCanIndent === 'false' &&
    issue2Toolbar.audit.afterToolbarIndentLabel === '无序 · 2级' &&
    issue2Toolbar.audit.afterToolbarOutdentLabel === '无序列表' &&
    afterCtrlBracket.labelIn === '无序 · 2级' &&
    issue2Toolbar.labelOut === '无序列表' &&
    issue2Toolbar.ctxVisible &&
    issue2Toolbar.ctxDim === '2 级无序列表' &&
    issue2Toolbar.afterCtxLabel === '无序列表',
    { afterCtrlBracket, issue2Toolbar });

  // Issue 2 (part 2): Extended syntax actions (tasklist, mathinline, comment, mermaid, footnotedef, frontmatter, paragraph, hr)
  const extSyntaxCheck = await call(async () => {
    const a = window.__app, e = a.editor;
    const res = {};
    await a.openText('任务文本\n', 'ext-task.md', null);
    e.enter(0); a.dispatch('tasklist'); e.commit(false);
    res.tasklist = a.doc.serialize().trim();

    await a.openText('行内 E=mc^2 结束\n', 'ext-math.md', null);
    e.enter(0); e.selectText(e.activeView(), 'E=mc^2'); a.dispatch('mathinline'); e.commit(false);
    res.mathinline = a.doc.serialize().trim();

    await a.openText('隐藏备注\n', 'ext-comment.md', null);
    e.enter(0); e.selectText(e.activeView(), '隐藏备注'); a.dispatch('comment'); e.commit(false);
    res.comment = a.doc.serialize().trim();

    await a.openText('# 大标题\n', 'ext-para.md', null);
    e.enter(0); a.dispatch('paragraph'); e.commit(false);
    res.paragraph = a.doc.serialize().trim();

    await a.openText('正文\n', 'ext-mermaid.md', null);
    e.enter(0); a.dispatch('mermaid'); e.commit(false);
    res.mermaid = a.doc.serialize();

    await a.openText('正文\n', 'ext-fndef.md', null);
    e.enter(0); a.dispatch('footnotedef'); e.commit(false);
    res.footnotedef = a.doc.serialize();

    await a.openText('# 文档\n', 'ext-fm.md', null);
    e.enter(0); a.dispatch('frontmatter'); e.commit(false);
    res.frontmatter = a.doc.serialize();

    // Verify F1 help covers new shortcuts
    a.openHelp();
    const helpText = document.getElementById('help-body').textContent;
    a.closeHelp();
    res.helpHasNew = helpText.includes('Ctrl+Shift+X') && helpText.includes('Ctrl+Shift+E') &&
      helpText.includes('Ctrl+Alt+/') && helpText.includes('前置元数据') && helpText.includes('嵌套子列表');
    return res;
  });
  rec('issue 2: extended syntax actions (tasklist/mathinline/comment/paragraph/mermaid/footnotedef/frontmatter) and help guide',
    extSyntaxCheck.tasklist === '- [ ] 任务文本' &&
    extSyntaxCheck.mathinline === '行内 $E=mc^2$ 结束' &&
    extSyntaxCheck.comment === '<!-- 隐藏备注 -->' &&
    extSyntaxCheck.paragraph === '大标题' &&
    extSyntaxCheck.mermaid.includes('```mermaid') &&
    extSyntaxCheck.footnotedef.includes('[^1]: 脚注说明') &&
    extSyntaxCheck.frontmatter.startsWith('---\ntitle: \n---\n') &&
    extSyntaxCheck.helpHasNew,
    extSyntaxCheck);

  // Issue 5: Middle empty list exit rejoins cleanly on Backspace; ArrowUp / Backspace from below lands in trailing nested child; empty task Backspace strips checkbox first
  await call(async () => {
    const a = window.__app, e = a.editor;
    await a.openText('- 甲\n- \n- 乙\n', 'list-mid.md', null);
    e.enter(0);
    const midLi = e.activeView().querySelectorAll('li')[1];
    getSelection().collapse(midLi.querySelector('p') || midLi, 0);
  });
  await sendKey('Backspace'); // exits middle empty item -> <p><br></p> between two ULs
  await sendKey('Backspace'); // removes middle empty <p> and rejoins ULs into tight list
  const issue5Mid = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return a.doc.serialize().trim();
  });

  await call(async () => {
    const a = window.__app, e = a.editor;
    await a.openText('- [ ] \n- 下一项\n', 'list-empty-task.md', null);
    e.enter(0);
    const li = e.activeView().querySelector('li');
    const p = li.querySelector('p') || li;
    getSelection().collapse(p, 0);
  });
  await sendKey('Backspace'); // removes checkbox -> plain empty bullet
  const issue5TaskStep1 = await call(() => {
    const a = window.__app;
    const li = a.editor.activeView().querySelector('li');
    return { hasCb: !!li.querySelector('.mf-task'), liCount: a.editor.activeView().querySelectorAll('li').length };
  });
  await sendKey('Backspace'); // exits empty bullet into standalone empty paragraph above "- 下一项"
  const issue5TaskStep2 = await call(() => {
    const a = window.__app;
    const isEmpty = a.editor.editing >= 0 && !!a.blocks[a.editor.editing]?.empty;
    a.editor.commit(false);
    return { isEmpty, raw: a.doc.serialize() };
  });

  const issue5TrailingNested = await call(async () => {
    const a = window.__app, e = a.editor;
    await a.openText('- 外层\n  - 末梢子项\n\n下方正文\n', 'list-nested-end.md', null);
    e.enter(0, { atStart: false });
    const sel = getSelection();
    const li = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li') : null;
    return li ? li.textContent.replace(/\u200b/g, '').trim() : '';
  });

  rec('issue 5: middle empty list rejoin, empty task Backspace two-step, and trailing nested caret placement',
    issue5Mid === '- 甲\n- 乙' &&
    !issue5TaskStep1.hasCb && issue5TaskStep1.liCount === 2 &&
    issue5TaskStep2.isEmpty && issue5TaskStep2.raw.includes('- 下一项') &&
    issue5TrailingNested === '末梢子项',
    { issue5Mid, issue5TaskStep1, issue5TaskStep2, issue5TrailingNested });
};
