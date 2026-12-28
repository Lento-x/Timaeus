'use strict';
module.exports = async function ({ run, rec, sendKey, sendChars, sendMouseClick, clipboard, win, wait }) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');

  // 1. Core user scenario: typing *a* and other Markdown punctuation in Level-1 dark text
  //    stays literal with muted editable '\', NEVER pairs into formatting, and survives save/reopen.
  await call(async () => {
    const a = window.__app;
    await a.openText('', 'two-level-literal.md', null);
    a.editor.enter(0, { atStart: true });
  });
  await sendChars('前后*不斜体*与**不加粗**与~~不删除~~与==不高亮==与`不代码`与$x$与[说明]与[^6]与[链](./page.md)');
  const literalInline = await call(async () => {
    const a = window.__app, v = a.editor.activeView();
    const formattedCount = v.querySelectorAll('em,strong,del,mark,code,a,.katex,.mf-math-inline,.mf-fnref').length;
    const escapes = v.querySelectorAll('.mf-escape').length;
    const raw = a.readDraft().trim();
    await a.openText(raw + '\n', 'reopen-literal.md', null);
    const reopenFormatted = a.dom.content.querySelectorAll('em,strong,del,mark,code,a,.katex,.mf-math-inline,.mf-fnref').length;
    const reopenText = a.dom.content.querySelector('.mf-p')?.textContent.replace(/\u200b/g, '');
    return { formattedCount, escapes, raw, reopenFormatted, reopenText };
  });
  rec('Level-1 inline typing never covertly formats *, **, ~~, ==, `, $, [^6], [a](b) and survives reopen',
    literalInline.formattedCount === 0 && literalInline.escapes >= 10 &&
    literalInline.raw.includes('\\*不斜体\\*') &&
    literalInline.raw.includes('[说明]') && !literalInline.raw.includes('\\[说明]') &&
    literalInline.raw.includes('\\[^6]') && literalInline.raw.includes('\\[链](./page.md)') &&
    literalInline.reopenFormatted === 0 &&
    literalInline.reopenText === '前后*不斜体*与**不加粗**与~~不删除~~与==不高亮==与`不代码`与$x$与[说明]与[^6]与[链](./page.md)',
    literalInline);

  // 2. Level-1 line-start typing (# , > , - , 1. , ---, ```js, $$, |a|b|) never triggers block conversions
  const lineStartCases = [
    ['#标签', '#标签'], ['##图例', '##图例'],
    ['-5', '-5'], ['+7', '+7'],
    ['1.5', '1.5'], ['1)乙', '1)乙'],
    ['# 非标题', '\\# 非标题'],
    ['> 非引用', '\\> 非引用'],
    ['- 非列表', '\\- 非列表'],
    ['1. 非有序', '1\\. 非有序'],
    ['---', '\\---'],
    ['```js', '\\`\\`\\`js'],
    ['$$', '\\$\\$'],
    ['| a | b |', '| a | b |']
  ];
  const lineStartResults = [];
  for (const [typed, expectedMd] of lineStartCases) {
    await call(async () => {
      const a = window.__app;
      await a.openText('', 'line-start.md', null);
      a.editor.enter(0, { atStart: true });
    });
    await sendChars(typed);
    await sendKey('Enter');
    const st = await call(async () => {
      const a = window.__app;
      a.editor.commit(false);
      const raw = a.doc.serialize();
      const types = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
      await a.openText(raw, 'line-start-reopen.md', null);
      const reopenTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
      return { raw: raw.trim(), types, reopenTypes };
    });
    lineStartResults.push({ typed, expectedMd, st, ok: st.raw === expectedMd && st.types.every(t => t === 'paragraph') && st.reopenTypes.every(t => t === 'paragraph') });
  }
  rec('Level-1 line-start typing and Enter never silently trigger headings, quotes, lists, hr, fences, math or tables',
    lineStartResults.every(r => r.ok), lineStartResults);

  // 3. Selecting text and pressing backtick replaces literally (no covert <code> creation)
  await call(async () => {
    const a = window.__app;
    await a.openText('选中文本\n', 'backtick-sel.md', null);
    a.editor.enter(0);
    a.editor.selectText(a.editor.activeView(), '文本');
  });
  await sendChars('`');
  const backtickSel = await call(() => ({
    codes: window.__app.editor.activeView().querySelectorAll('code').length,
    raw: window.__app.readDraft().trim()
  }));
  rec('typing backtick over a selection stays literal instead of covertly applying inline code',
    backtickSel.codes === 0 && backtickSel.raw === '选中\\`', backtickSel);

  // 4. Escape '\' muted delimiter: reveal on touch, Level-1 Backspace deletes char+backslash,
  //    Level-2 Backspace inside muted '\' unescapes and only reconciles when BOTH are unescaped!
  await call(async () => {
    const a = window.__app;
    await a.openText('甲\\*斜体\\*乙\n', 'escape-delim.md', null);
    a.editor.enter(0, { atStart: true });
    const escs = a.editor.activeView().querySelectorAll('.mf-escape');
    const r = document.createRange();
    r.setStart(escs[0].firstChild, 1); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
  });
  const escReveal = await call(() => {
    const v = window.__app.editor.activeView();
    const d = v.querySelector('.mf-delimiter-escape');
    return { text: d?.textContent, editable: d?.contentEditable, visible: (d?.getBoundingClientRect().width || 0) > 0, ems: v.querySelectorAll('em').length };
  });
  // Step left into muted '\' and delete first '\' -> must NOT italicize yet (second \* is still escaped!)
  await sendKey('Left');
  await sendKey('Backspace');
  const afterUnescape1 = await call(() => {
    const v = window.__app.editor.activeView();
    return { ems: v.querySelectorAll('em').length, rawDelims: v.querySelectorAll('.mf-raw-delim').length, escapes: v.querySelectorAll('.mf-escape').length };
  });
  // Now touch second '\*' and delete its muted '\' -> reconciles into <em>斜体</em>!
  await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const esc = v.querySelector('.mf-escape');
    const r = document.createRange();
    r.setStart(esc.firstChild, 1); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
  });
  await sendKey('Left');
  await sendKey('Backspace');
  const afterUnescape2 = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    return { emText: v.querySelector('em')?.textContent, raw: a.readDraft().trim() };
  });
  // Undo restores escaped state; Level-1 Backspace AFTER dark '*' deletes '*' and its '\' cleanly in one press
  await call(async () => {
    const a = window.__app;
    await a.openText('前\\*后\n', 'escape-del-char.md', null);
    a.editor.enter(0, { atStart: true });
    const esc = a.editor.activeView().querySelector('.mf-escape');
    const r = document.createRange();
    r.setStart(esc.firstChild, 1); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
  });
  await sendKey('Backspace');
  const afterLevel1Del = await call(() => ({
    escapes: window.__app.editor.activeView().querySelectorAll('.mf-escape').length,
    raw: window.__app.readDraft().trim()
  }));
  // Unescaping line-start '\# 标题' turns paragraph into <h1>!
  await call(async () => {
    const a = window.__app;
    await a.openText('\\# 变标题\n', 'unescape-heading.md', null);
    a.editor.enter(0, { atStart: true });
    const esc = a.editor.activeView().querySelector('.mf-escape');
    const r = document.createRange();
    r.setStart(esc.firstChild, 0); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
  });
  await sendKey('Backspace');
  const afterUnescapeHeading = await call(() => ({
    h1: window.__app.editor.activeView().querySelector('h1')?.textContent.replace(/\u200b/g, '').replace(/^# /, ''),
    raw: window.__app.readDraft().trim()
  }));
  rec('escape delimiter \\ reveals on touch, unescapes via Level-2 delete, and deletes char cleanly via Level-1 Backspace',
    escReveal.text === '\\' && escReveal.editable === 'true' && escReveal.visible && escReveal.ems === 0 &&
    afterUnescape1.ems === 0 && afterUnescape1.rawDelims === 1 && afterUnescape1.escapes === 1 &&
    afterUnescape2.emText === '斜体' && afterUnescape2.raw === '甲*斜体*乙' &&
    afterLevel1Del.escapes === 0 && afterLevel1Del.raw === '前后' &&
    afterUnescapeHeading.h1 === '变标题' && afterUnescapeHeading.raw === '# 变标题',
    { escReveal, afterUnescape1, afterUnescape2, afterLevel1Del, afterUnescapeHeading });

  // 5. Heading '### ' muted editable delimiter: live H3 <-> H4 <-> H2 <-> <p> + Undo/Redo + space round-trip
  await call(async () => {
    const a = window.__app;
    await a.openText('### 三级标题\n', 'heading-delim.md', null);
    a.editor.enter(0, { atStart: true });
    const h = a.editor.activeView().querySelector('h3');
    const t = Array.from(h.childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('三级标题'));
    const r = document.createRange(); r.setStart(t, 0); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
  });
  const headInitial = await call(() => {
    const v = window.__app.editor.activeView();
    const m = v.querySelector('.mf-delimiter-heading');
    return { text: m?.textContent, editable: m?.contentEditable, visible: (m?.getBoundingClientRect().width || 0) > 0 };
  });
  // ArrowLeft from start of heading text steps INTO muted '### '
  await sendKey('Left');
  await sendChars('#');
  const headToH4 = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    marker: window.__app.editor.activeView().querySelector('.mf-delimiter-heading')?.textContent,
    raw: window.__app.editor.snapshotEdit().text.trim()
  }));
  // Backspace twice: H4 -> H3 -> H2
  await sendKey('Backspace');
  await sendKey('Backspace');
  const headToH2 = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    marker: window.__app.editor.activeView().querySelector('.mf-delimiter-heading')?.textContent,
    raw: window.__app.editor.snapshotEdit().text.trim()
  }));
  // Undo twice restores H4
  await sendKey('Z', ['control']);
  await sendKey('Z', ['control']);
  const headUndone = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    raw: window.__app.editor.snapshotEdit().text.trim()
  }));
  // Delete trailing space of '#### ' -> becomes <p> with muted '####', typing space restores H4!
  await call(() => {
    const e = window.__app.editor;
    const m = e.activeView().querySelector('.mf-delimiter-heading');
    e.placeCaretInSpan(m, m.textContent.length);
  });
  await sendKey('Backspace');
  const headNoSpace = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    rawDelim: window.__app.editor.activeView().querySelector('.mf-raw-delim')?.textContent
  }));
  await sendChars(' ');
  const headRestoredSpace = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    raw: window.__app.readDraft().trim()
  }));
  rec('heading ### delimiter edits level live (H3->H4->H2), converts to <p> without space, restores on space, and supports undo',
    headInitial.text === '### ' && headInitial.editable === 'true' && headInitial.visible &&
    headToH4.tag === 'H4' && headToH4.marker === '#### ' && headToH4.raw === '#### 三级标题' &&
    headToH2.tag === 'H2' && headToH2.marker === '## ' && headToH2.raw === '## 三级标题' &&
    headUndone.tag === 'H4' && headUndone.raw === '#### 三级标题' &&
    headNoSpace.tag === 'P' && headNoSpace.rawDelim === '####' &&
    headRestoredSpace.tag === 'H4' && headRestoredSpace.raw === '#### 三级标题',
    { headInitial, headToH4, headToH2, headUndone, headNoSpace, headRestoredSpace });

  // 6. Autolinks: <url> faithfully reveals < and >, while bare url reveals NO fake brackets!
  const autolinkCheck = await call(async () => {
    const a = window.__app;
    await a.openText('尖括号 <https://a.example.com> 与裸链 https://b.example.com 结尾\n', 'autolink-delim.md', null);
    a.editor.enter(0);
    const v = a.editor.activeView();
    const links = v.querySelectorAll('a.mf-link');
    const angle = links[0], bare = links[1];
    const r1 = document.createRange(); r1.setStart(angle.firstChild, 4); r1.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r1);
    a.editor.updateContext();
    const angleDelims = Array.from(v.querySelectorAll('.mf-delimiter')).map(d => d.textContent);
    // Edit angle autolink text -> stays <url>, NOT [url](old)!
    angle.firstChild.nodeValue = 'https://new.example.com';
    v.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const afterAngleEdit = a.editor.snapshotEdit().text.trim();

    // Move caret into bare autolink -> ZERO muted delimiters!
    const r2 = document.createRange(); r2.setStart(bare.firstChild, 4); r2.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r2);
    a.editor.updateContext();
    const bareDelims = Array.from(v.querySelectorAll('.mf-delimiter')).map(d => d.textContent);
    return { angleDelims, afterAngleEdit, bareDelims };
  });
  rec('angle autolink reveals editable < and > while bare URL reveals no fabricated brackets',
    autolinkCheck.angleDelims.join('|') === '<|>' &&
    autolinkCheck.afterAngleEdit === '尖括号 <https://new.example.com> 与裸链 https://b.example.com 结尾' &&
    autolinkCheck.bareDelims.length === 0,
    autolinkCheck);

  // 7. Reference links: [text][ref], [ref][], [ref] reveal editable delimiters and update targets live
  const refLinkCheck = await call(async () => {
    const a = window.__app;
    await a.openText('看 [指南][r1] 与 [r1][] 与 [r1]\n\n[r1]: https://one.example.com\n[r2]: https://two.example.com\n', 'reflink-delim.md', null);
    a.editor.enter(0);
    const v = a.editor.activeView();
    const links = v.querySelectorAll('a[data-mf-ref]');
    function touch(el) {
      const r = document.createRange(); r.setStart(el.firstChild, 1); r.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      a.editor.updateContext();
      return Array.from(v.querySelectorAll('.mf-delimiter')).map(d => d.dataset.mfRole + ':' + d.textContent);
    }
    const fullDelims = touch(links[0]);
    const refSpan = v.querySelector('.mf-delimiter-ref');
    refSpan.textContent = 'r2';
    refSpan.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const updatedHref = links[0].getAttribute('href');
    const collapsedDelims = touch(links[1]);
    const shortcutDelims = touch(links[2]);
    const raw = a.readDraft();
    return { fullDelims, updatedHref, collapsedDelims, shortcutDelims, raw };
  });
  rec('reference links reveal editable [, ][ref], ][] and ] delimiters and resolve edited ref labels live',
    refLinkCheck.fullDelims.join('|') === 'open:[|sep:][|ref:r1|close:]' &&
    refLinkCheck.updatedHref === 'https://two.example.com' &&
    refLinkCheck.collapsedDelims.join('|') === 'open:[|close:][]' &&
    refLinkCheck.shortcutDelims.join('|') === 'open:[|close:]' &&
    refLinkCheck.raw.startsWith('看 [指南][r2] 与 [r1][] 与 [r1]\n'),
    refLinkCheck);

  // 8. Images: ![alt](url), base64 abbreviation protection, ! deletion -> link, and reference images
  const tinyPng = 'data:image/png;base64,' + 'A'.repeat(160);
  const imageCheck = await call(async (dataUri) => {
    const a = window.__app;
    await a.openText('![旧图](https://example.com/old.png)\n\n![内嵌](' + dataUri + ')\n\n![引图][pic]\n\n[pic]: https://example.com/ref.png\n', 'img-delim.md', null);
    // Test 1: inline image alt & url editing
    a.editor.enter(0);
    let v = a.editor.activeView();
    let img = v.querySelector('img.mf-img');
    const r0 = document.createRange(); r0.setStartAfter(img); r0.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r0);
    a.editor.updateContext();
    const inlineParts = Array.from(v.querySelectorAll('.mf-delimiter[data-mf-role]')).map(d => d.dataset.mfRole + ':' + d.textContent);
    const altSp = v.querySelector('.mf-delimiter-alt');
    const urlSp = v.querySelector('.mf-delimiter-url');
    altSp.textContent = '新图';
    urlSp.textContent = 'https://example.com/new.png';
    urlSp.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const editedInline = a.editor.snapshotEdit().text.trim();

    // Test 2: deleting '!' from '![' turns image into a link
    const openSp = v.querySelector('.mf-delimiter-open');
    openSp.textContent = '[';
    openSp.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const becameLink = !!v.querySelector('a.mf-link') && a.readDraft().split('\n')[0] === '[新图](https://example.com/new.png)';

    // Test 3: long data:image base64 URI is abbreviated in UI and preserved losslessly when alt is edited
    a.editor.enter(2);
    v = a.editor.activeView();
    img = v.querySelector('img.mf-img');
    const r2 = document.createRange(); r2.setStartAfter(img); r2.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r2);
    a.editor.updateContext();
    const dataUrlText = v.querySelector('.mf-delimiter-url')?.textContent || '';
    const dataAltSp = v.querySelector('.mf-delimiter-alt');
    dataAltSp.textContent = '内嵌改名';
    dataAltSp.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const preservedDataLine = a.readDraft().split('\n')[2];

    // Test 4: reference image reveals ![alt][pic]
    a.editor.enter(4);
    v = a.editor.activeView();
    img = v.querySelector('img.mf-img');
    const r4 = document.createRange(); r4.setStartAfter(img); r4.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r4);
    a.editor.updateContext();
    const refImgParts = Array.from(v.querySelectorAll('.mf-delimiter[data-mf-role]')).map(d => d.dataset.mfRole + ':' + d.textContent);
    return { inlineParts, editedInline, becameLink, dataUrlLen: dataUrlText.length, dataAbbrev: dataUrlText.endsWith('…'), preservedData: preservedDataLine === '![内嵌改名](' + dataUri + ')', refImgParts };
  }, tinyPng);
  rec('images reveal editable ![alt](url) / ![alt][ref] bars, protect long base64 URIs, and convert to links when ! is deleted',
    imageCheck.inlineParts.join('|') === 'open:![|alt:旧图|sep:](|url:https://example.com/old.png|close:)' &&
    imageCheck.editedInline === '![新图](https://example.com/new.png)' &&
    imageCheck.becameLink &&
    imageCheck.dataAbbrev && imageCheck.dataUrlLen < 40 && imageCheck.preservedData &&
    imageCheck.refImgParts.join('|') === 'open:![|alt:引图|sep:][|ref:pic|close:]',
    imageCheck);

  // 9. Underscore & multi-backtick delimiter preservation on touch/edit
  const delimPreserve = await call(async () => {
    const a = window.__app;
    await a.openText('__下粗__ 与 _下斜_ 与 ``双`码``\n', 'delim-preserve.md', null);
    a.editor.enter(0);
    const v = a.editor.activeView();
    function pairOf(sel) {
      const el = v.querySelector(sel);
      const r = document.createRange(); r.setStart(el.firstChild, 1); r.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      a.editor.updateContext();
      return Array.from(v.querySelectorAll('.mf-delimiter')).map(d => d.textContent).join('|');
    }
    const uBold = pairOf('strong');
    const uEm = pairOf('em');
    const dCode = pairOf('code');
    const tail = v.querySelector('p').lastChild;
    const rt = document.createRange(); rt.setStart(tail, tail.nodeValue.length); rt.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(rt);
    document.execCommand('insertText', false, '续');
    return { uBold, uEm, dCode, raw: a.readDraft().trim() };
  });
  rec('touching and editing around __bold__, _em_, and multi-backtick code preserves original delimiters',
    delimPreserve.uBold === '__|__' && delimPreserve.uEm === '_|_' && delimPreserve.dCode === '``|``' &&
    delimPreserve.raw === '__下粗__ 与 _下斜_ 与 ``双`码``续',
    delimPreserve);

  // 10. Multi-cell table formatting with escaped \* and \| + clean copy with visible heading & escape delimiters
  const tableEsc = await call(async () => {
    const a = window.__app, e = a.editor;
    const raw = '| A | B |\n|---|---|\n| 前\\*甲 | 乙\\|丙后 |';
    await a.openText(raw, 'table-esc.md', null);
    e.enter(0);
    const tds = a.dom.content.querySelectorAll('td');
    const w0 = document.createTreeWalker(tds[0], NodeFilter.SHOW_TEXT);
    const t0 = w0.nextNode();
    const w1 = document.createTreeWalker(tds[1], NodeFilter.SHOW_TEXT);
    let t1 = null, n; while ((n = w1.nextNode())) if (n.nodeValue.replace(/\u200b/g, '')) t1 = n;
    getSelection().setBaseAndExtent(t0, 1, t1, t1.nodeValue.length - 1);
    a.action('bold');
    const bolded = a.readDraft();
    a.undo();
    const undone = a.readDraft();
    return { bolded, undone, raw };
  });
  rec('multi-cell table formatting preserves escaped * and | across cells and undoes cleanly',
    tableEsc.bolded === '| A | B |\n|---|---|\n| 前**\\*甲** | **乙\\|丙**后 |' &&
    tableEsc.undone === tableEsc.raw,
    tableEsc);

  const prevClip = clipboard.readText();
  const prevHtml = clipboard.readHTML();
  let copyClean = null;
  try {
    await call(async () => {
      const a = window.__app;
      await a.openText('## 标题\\*星\\*\n', 'copy-clean.md', null);
      a.editor.enter(0, { atStart: true });
      const v = a.editor.activeView();
      const esc = v.querySelector('.mf-escape');
      const r = document.createRange(); r.setStart(esc.firstChild, 0); r.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      a.editor.updateContext();
      // Select entire heading while both '## ' and '\' delimiters are visible!
      const selAll = document.createRange();
      selAll.selectNodeContents(v.querySelector('h2'));
      getSelection().removeAllRanges(); getSelection().addRange(selAll);
    });
    clipboard.clear();
    win.webContents.copy();
    await wait(80);
    copyClean = { text: clipboard.readText(), html: clipboard.readHTML() };
    const imgCopy = await call(async () => {
      const a = window.__app;
      await a.openText('图 ![画](https://example.com/p.png) 尾\n', 'copy-img.md', null);
      a.editor.enter(0, { atStart: true });
      const r = document.createRange(); r.selectNodeContents(a.editor.activeView().querySelector('p'));
      return a.editor.extractCleanSelection(r, true);
    });
    copyClean.imgHasPrivateUrl = imgCopy.html.includes('data-mf-url');
  } finally {
    if (prevHtml) clipboard.write({ text: prevClip, html: prevHtml });
    else if (prevClip) clipboard.writeText(prevClip);
    else clipboard.clear();
  }
  rec('copying with visible heading ## and escape \\ delimiters leaks neither delimiters nor mf-escape classes',
    copyClean.text === '标题*星*' && !copyClean.imgHasPrivateUrl &&
    !copyClean.html.includes('mf-delimiter') && !copyClean.html.includes('mf-escape') &&
    !copyClean.html.includes('## ') && !copyClean.html.includes('\\'),
    copyClean);

  const headBsClean = await call(async () => {
    const a = window.__app;
    await a.openText('## 退格变段\n', 'head-bs.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const ev = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    v.dispatchEvent(ev);
    return {
      tag: v.firstElementChild?.tagName,
      leakedDelims: v.querySelectorAll('.mf-delimiter').length,
      raw: a.readDraft().trim()
    };
  });
  rec('Backspace at start of heading converts to paragraph without leaking .mf-delimiter-heading',
    headBsClean.tag === 'P' && headBsClean.leakedDelims === 0 && headBsClean.raw === '退格变段',
    headBsClean);

  // 11. Real mouse clicks directly on revealed muted delimiters (### , \, and img -> alt bar)
  await call(async () => {
    const a = window.__app;
    await a.openText('### 鼠标标题\n\n\\*星号\\*\n\n![原图](https://example.com/a.png)\n', 'mouse-delims.md', null);
    a.editor.enter(0, { atStart: false });
  });
  const headClickPt = await call(() => {
    const m = window.__app.editor.activeView().querySelector('.mf-delimiter-heading');
    const r = m.getBoundingClientRect();
    return { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height / 2) };
  });
  await sendMouseClick(headClickPt.x, headClickPt.y);
  await sendChars('#');
  const mouseHeadingRes = await call(() => ({
    tag: window.__app.editor.activeView().firstElementChild?.tagName,
    raw: window.__app.editor.snapshotEdit().text.trim()
  }));

  await call(() => {
    const a = window.__app;
    a.editor.enter(2, { atStart: true });
    const esc = a.editor.activeView().querySelector('.mf-escape');
    const r = document.createRange(); r.setStart(esc.firstChild, 1); r.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    a.editor.updateContext();
  });
  const escClickPt = await call(() => {
    const m = window.__app.editor.activeView().querySelector('.mf-delimiter-escape');
    const r = m.getBoundingClientRect();
    return { x: Math.round(r.right - 1), y: Math.round(r.top + r.height / 2) };
  });
  await sendMouseClick(escClickPt.x, escClickPt.y);
  const escClickInDelim = await call(() => {
    const s = getSelection(), el = s.anchorNode?.nodeType === 1 ? s.anchorNode : s.anchorNode?.parentElement;
    return !!el?.closest('.mf-delimiter-escape');
  });
  await sendKey('Backspace');
  const escAfterMouseDel = await call(() => ({
    escapes: window.__app.editor.activeView().querySelectorAll('.mf-escape').length,
    rawDelims: window.__app.editor.activeView().querySelectorAll('.mf-raw-delim').length
  }));

  // Click directly on <img> to reveal muted bar, then click directly on .mf-delimiter-alt and type!
  const imgClickPt = await call(() => {
    const img = window.__app.dom.content.querySelector('img.mf-img');
    const r = img.getBoundingClientRect();
    return { x: Math.round(r.left + Math.max(4, r.width / 2)), y: Math.round(r.top + Math.max(4, r.height / 2)) };
  });
  await sendMouseClick(imgClickPt.x, imgClickPt.y);
  const altClickPt = await call(() => {
    const alt = window.__app.editor.activeView()?.querySelector('.mf-delimiter-alt');
    if (!alt) return null;
    const r = alt.getBoundingClientRect();
    return { x: Math.round(r.right - 1), y: Math.round(r.top + r.height / 2) };
  });
  let mouseImgAlt = null;
  if (altClickPt) {
    await sendMouseClick(altClickPt.x, altClickPt.y);
    await sendChars('改');
    mouseImgAlt = await call(() => window.__app.readDraft().split('\n')[4]);
  }
  rec('real mouse clicks land directly inside muted ### , \\, and image alt delimiters for live editing',
    mouseHeadingRes.tag === 'H4' && mouseHeadingRes.raw === '#### 鼠标标题' &&
    escClickInDelim && escAfterMouseDel.escapes === 1 && escAfterMouseDel.rawDelims === 1 &&
    !!altClickPt && mouseImgAlt === '![原图改](https://example.com/a.png)',
    { mouseHeadingRes, escClickInDelim, escAfterMouseDel, altClickPt, mouseImgAlt });

  // 12. No Invisible Source invariant: unclosed delimiters (<shifou sdf, *unclosed) stay persistently muted & distinct
  //     from dark escaped symbols (\<shifou sdf, \*escaped), preserve unescaped source on edit, and zero-visual HTML /
  //     inline comments / empty headings / empty links / empty images remain visibly anchored and editable.
  const unclosedSource = await call(async () => {
    const a = window.__app;
    await a.openText('<shifou sdf\n\n\\<shifou sdf\n\n*未闭合星号\n\n\\*已转义星号\n', 'no-invisible-unclosed.md', null);
    const b0 = a.virt.nodes.get(0);
    const b2 = a.virt.nodes.get(2);
    const b4 = a.virt.nodes.get(4);
    const b6 = a.virt.nodes.get(6);
    const initial = {
      b0Type: a.blocks[0].type,
      b0Height: Math.round(b0.getBoundingClientRect().height),
      b0RawDelim: b0.querySelector('.mf-raw-delim')?.textContent,
      b0Text: b0.textContent.replace(/\u200b/g, '').trim(),
      b2Escape: b2.querySelector('.mf-escape')?.textContent,
      b2RawDelims: b2.querySelectorAll('.mf-raw-delim').length,
      b4RawDelim: b4.querySelector('.mf-raw-delim')?.textContent,
      b6Escape: b6.querySelector('.mf-escape')?.textContent
    };
    // Edit prose after unclosed '<' -> unescaped '<' must stay verbatim without secretly gaining '\'
    a.editor.enter(0, { atStart: false });
    document.execCommand('insertText', false, ' 续');
    const afterEdit0 = a.readDraft().split('\n')[0];
    // Move away to block 6 -> block 4's unclosed '*' MUST stay persistently muted!
    a.editor.enter(6, { atStart: false });
    const b4StillMuted = !!a.virt.nodes.get(4).querySelector('.mf-raw-delim');
    // Type '*' in dark text at end of block 4 -> new '*' becomes escaped '\*' and does NOT covertly pair!
    a.editor.enter(4, { atStart: false });
    document.execCommand('insertText', false, '*');
    const b4AfterDarkStar = {
      ems: a.editor.activeView().querySelectorAll('em').length,
      raw: a.readDraft().split('\n')[4]
    };
    return { initial, afterEdit0, b4StillMuted, b4AfterDarkStar };
  });
  rec('unclosed <shifou sdf and * stay visible with persistent muted delimiters distinct from dark escaped symbols',
    unclosedSource.initial.b0Type === 'paragraph' && unclosedSource.initial.b0Height > 10 &&
    unclosedSource.initial.b0RawDelim === '<' && unclosedSource.initial.b0Text === '<shifou sdf' &&
    unclosedSource.initial.b2Escape === '<' && unclosedSource.initial.b2RawDelims === 0 &&
    unclosedSource.initial.b4RawDelim === '*' && unclosedSource.initial.b6Escape === '*' &&
    unclosedSource.afterEdit0 === '<shifou sdf 续' && unclosedSource.b4StillMuted &&
    unclosedSource.b4AfterDarkStar.ems === 0 && unclosedSource.b4AfterDarkStar.raw === '*未闭合星号\\*',
    unclosedSource);

  const invisibleHtml = await call(async () => {
    const a = window.__app;
    const doc = [
      '<!-- 块级注释 -->',
      '',
      '<div class="empty"></div>',
      '',
      '<div style="color:red">可见块</div>',
      '',
      '前文<!-- 行内注释 -->中<shifou>后<a id="k"></a>与<span style="color:red">红字</span>',
      '',
      '## ',
      '',
      '[](https://example.com)',
      '',
      '![]()',
      '',
      '<div>\n</div>',
      ''
    ].join('\n');
    await a.openText(doc, 'no-invisible-html.md', null);
    const h0 = a.virt.nodes.get(0);
    const h2 = a.virt.nodes.get(2);
    const h4 = a.virt.nodes.get(4);
    const p6 = a.virt.nodes.get(6);
    const hd8 = a.virt.nodes.get(8);
    const ln10 = a.virt.nodes.get(10);
    const im12 = a.virt.nodes.get(12);
    const ml14 = a.virt.nodes.get(14);
    const rects = {
      commentBlock: {
        boxless: !h0.querySelector('.mf-html-source') && !!h0.querySelector('.mf-comment'),
        hasDelim: h0.querySelectorAll('.mf-comment-delim').length === 2,
        hasBody: !!h0.querySelector('.mf-comment-body'),
        h: Math.round(h0.getBoundingClientRect().height),
        text: h0.textContent.trim(),
        bodyColor: h0.querySelector('.mf-comment-body') ? getComputedStyle(h0.querySelector('.mf-comment-body')).color : '',
        delimColor: h0.querySelector('.mf-comment-delim') ? getComputedStyle(h0.querySelector('.mf-comment-delim')).color : '',
        proseColor: getComputedStyle(p6).color
      },
      emptyDivBlock: { boxless: !h2.querySelector('.mf-html-source') && !!h2.querySelector('.mf-inline-html-raw'), h: Math.round(h2.getBoundingClientRect().height), text: h2.textContent.trim() },
      multiEmptyDivBlock: { fallback: !!ml14.querySelector('.mf-html-source'), h: Math.round(ml14.getBoundingClientRect().height) },
      visibleDivBlock: { fallback: !!h4.querySelector('.mf-html-source'), h: Math.round(h4.getBoundingClientRect().height), text: h4.textContent.trim() },
      inlineCommentPresent: !!p6.querySelector('.mf-comment .mf-comment-body'),
      inlineRawCount: p6.querySelectorAll('.mf-inline-html-raw').length,
      inlineRawWidths: Array.from(p6.querySelectorAll('.mf-inline-html-raw')).map(x => Math.round(x.getBoundingClientRect().width)),
      richSpanPresent: !!p6.querySelector('span[style*="color"]'),
      emptyHeadingH: Math.round(hd8.querySelector('h2').getBoundingClientRect().height),
      emptyLinkAttr: ln10.querySelector('a.mf-link')?.getAttribute('data-mf-empty-link'),
      emptyImgW: Math.round(im12.querySelector('img.mf-img-empty').getBoundingClientRect().width)
    };
    // Edit block 6 paragraph and confirm inline comments & unknown/empty tags survive losslessly!
    a.editor.enter(6, { atStart: false });
    document.execCommand('insertText', false, '尾');
    const editedP6 = a.readDraft().split('\n')[6];
    // Clean selection copy over block 6 must NOT leak inline comments into copied plain text!
    a.editor.enter(6, { atStart: true });
    const rCopy = document.createRange(); rCopy.selectNodeContents(a.editor.activeView().querySelector('p'));
    const cleanCopy = a.editor.extractCleanSelection(rCopy, true);
    // Entering standalone comment block edits in-place in rich mode (NO textarea code box)!
    a.editor.enter(0, { atStart: false });
    const richCommentEdit = a.editor.rich === true && !a.virt.nodes.get(0).querySelector('textarea.mf-src') &&
      !!a.editor.activeView()?.querySelector('.mf-comment-body');
    return { rects, editedP6, cleanCopyText: cleanCopy.text, richCommentEdit };
  });
  rec('HTML comments and single-line empty HTML render boxless while multi-line zero-visual HTML, inline tags, and empty elements stay visible and copy cleanly',
    invisibleHtml.rects.commentBlock.boxless && invisibleHtml.rects.commentBlock.hasDelim && invisibleHtml.rects.commentBlock.hasBody &&
    invisibleHtml.rects.commentBlock.h > 10 &&
    invisibleHtml.rects.commentBlock.bodyColor !== invisibleHtml.rects.commentBlock.delimColor &&
    invisibleHtml.rects.commentBlock.bodyColor !== invisibleHtml.rects.commentBlock.proseColor &&
    invisibleHtml.rects.emptyDivBlock.boxless && invisibleHtml.rects.emptyDivBlock.h > 10 &&
    invisibleHtml.rects.multiEmptyDivBlock.fallback && invisibleHtml.rects.multiEmptyDivBlock.h > 10 &&
    !invisibleHtml.rects.visibleDivBlock.fallback && invisibleHtml.rects.visibleDivBlock.text === '可见块' &&
    invisibleHtml.rects.inlineCommentPresent && invisibleHtml.rects.inlineRawCount === 2 &&
    invisibleHtml.rects.inlineRawWidths.every(w => w > 10) &&
    invisibleHtml.rects.richSpanPresent && invisibleHtml.rects.emptyHeadingH > 15 &&
    invisibleHtml.rects.emptyLinkAttr === '[](https://example.com)' && invisibleHtml.rects.emptyImgW > 20 &&
    invisibleHtml.editedP6 === '前文<!-- 行内注释 -->中<shifou>后<a id="k"></a>与<span style="color:red">红字</span>尾' &&
    invisibleHtml.cleanCopyText === '前文中后与红字尾' && invisibleHtml.richCommentEdit,
    invisibleHtml);

  // 16. Unified In-Place Rich HTML Comment Editing (boxless muted delims + soft-blue body)
  // 16a. `<!-- 注释 -->紧跟正文` renders BOTH visible comment AND rich trailing prose, and Enter at tail of `-->`
  //      creates a clean Level-1 paragraph below without mutating text below!
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 注释 -->\n\n下面的文本\n', 'comment-inline-edit.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendKey('Return');
  const afterFirstEnter = await call(() => ({
    editing: window.__app.editor.editing,
    rich: window.__app.editor.rich,
    commentVisible: !!window.__app.virt.nodes.get(0)?.querySelector('.mf-comment .mf-comment-body'),
    noCodeBox: !window.__app.virt.nodes.get(0)?.querySelector('.mf-html-source, textarea.mf-src')
  }));
  await sendKey('Return');
  await sendChars('*非斜体*');
  const afterTailEnter = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return {
      md: a.doc.serialize(),
      commentVisible: !!a.virt.nodes.get(0)?.querySelector('.mf-comment-body'),
      italicCount: a.dom.content.querySelectorAll('em').length,
      tailIntact: a.blocks.some(b => b.type === 'paragraph' && window.MF.blockText(a.li, b).trim() === '下面的文本')
    };
  });
  rec('Enter at tail of --> opens Level-1 paragraph below boxless comment without mutating text below',
    afterFirstEnter.editing === 2 && afterFirstEnter.rich === true && afterFirstEnter.commentVisible && afterFirstEnter.noCodeBox &&
    afterTailEnter.commentVisible && afterTailEnter.italicCount === 0 && afterTailEnter.tailIntact &&
    afterTailEnter.md === '<!-- 注释 -->\n\n\n\\*非斜体\\*\n\n下面的文本\n',
    { afterFirstEnter, afterTailEnter });

  // 16b. 4-way edge typing, comment-body raw typing, Enter inside standalone & mixed comments,
  //      delimiter break -> muted unclosed -> live re-close, and Level-1 literal `<!-- 注释 -->` protection
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 注释 -->紧跟**加粗**\n\n下面的文本\n', 'comment-mixed.md', null);
  });
  const mixedInitial = await call(() => {
    const a = window.__app;
    const p0 = a.virt.nodes.get(0);
    return {
      type: a.blocks[0].type,
      hasComment: !!p0.querySelector('.mf-comment .mf-comment-body'),
      commentText: p0.querySelector('.mf-comment')?.textContent,
      boldText: p0.querySelector('strong')?.textContent,
      fullText: p0.textContent.trim()
    };
  });

  // Type right after `-->` on standalone comment -> spills cleanly to dark Level-1 prose (and escapes `*`)!
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 注释 -->\n\n下面的文本\n', 'comment-spill.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendChars('紧跟*字面*');
  const spillRight = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const commentTxt = v.querySelector('.mf-comment')?.textContent;
    const ems = v.querySelectorAll('em').length;
    a.editor.commit(false);
    return { commentTxt, ems, md: a.doc.serialize() };
  });

  // Type `*raw*` INSIDE blue comment body (no backslash added!) and press Enter x2 inside standalone comment body
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 第一段第二段 -->\n\n下面的文本\n', 'comment-multiline.md', null);
    a.editor.enter(0, { atStart: true });
    a.editor.expandComment(a.editor.activeView().querySelector('.mf-comment'));
    const bodyNode = a.editor.activeView().querySelector('.mf-comment-body').firstChild;
    const r = document.createRange(); r.setStart(bodyNode, 4); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendChars('*原样*');
  await sendKey('Return');
  await sendKey('Return');
  const multiStandalone = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return {
      md: a.doc.serialize(),
      blocks: a.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : '')),
      stillComment: !!a.virt.nodes.get(0)?.querySelector('.mf-comment-body')
    };
  });

  // Inside mixed-prose comment: 1st Enter inserts single `\n`, 2nd Enter blocked so `\n\n` never tears paragraph!
  await call(async () => {
    const a = window.__app;
    await a.openText('前文<!-- 甲乙 -->后文\n', 'comment-mixed-enter.md', null);
    a.editor.enter(0, { atStart: true });
    a.editor.expandComment(a.editor.activeView().querySelector('.mf-comment'));
    const bodyNode = a.editor.activeView().querySelector('.mf-comment-body').firstChild;
    const r = document.createRange(); r.setStart(bodyNode, 2); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Return');
  await sendKey('Return');
  const multiMixed = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return {
      md: a.doc.serialize(),
      blockCount: a.blocks.filter(b => b.type !== 'blank').length,
      hasComment: !!a.virt.nodes.get(0)?.querySelector('.mf-comment-body')
    };
  });

  // Backspace at `-->|` breaks comment -> unwraps to muted `<!--` + dark text (no blue, no code box),
  // then typing `>` live re-promotes back to `.mf-comment`!
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 注释 -->\n\n下面的文本\n\n<!-- 注释2 -->\n', 'comment-toggle.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendKey('Backspace');
  const afterBreak = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    return {
      hasComment: !!v.querySelector('.mf-comment'),
      rawDelim: v.querySelector('.mf-raw-delim')?.textContent,
      text: v.textContent.replace(/\u200b/g, '')
    };
  });
  await sendChars('>');
  const afterReclose = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const promoted = !!v.querySelector('.mf-comment .mf-comment-body');
    a.editor.commit(false);
    return {
      promoted,
      md: a.doc.serialize(),
      blocks: a.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : ''))
    };
  });

  // Typing `<!-- 注释 -->` from scratch in Level-1 dark prose stays literal `\<!-- 注释 -->` (never covertly comments!)
  await call(async () => {
    const a = window.__app;
    await a.openText('', 'comment-level1.md', null);
    a.editor.enter(0, { atStart: true });
  });
  await sendChars('<!-- 字面 -->');
  const level1Comment = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const hasComment = !!v.querySelector('.mf-comment');
    a.editor.commit(false);
    return { hasComment, md: a.doc.serialize().trim() };
  });

  rec('in-place comments handle mixed prose, 4-way edge spill, body newlines, break/reclose lifecycle, and Level-1 protection',
    mixedInitial.type === 'paragraph' && mixedInitial.hasComment && mixedInitial.commentText === '<!-- 注释 -->' && mixedInitial.boldText === '加粗' &&
    spillRight.commentTxt === '<!-- 注释 -->' && spillRight.ems === 0 && spillRight.md === '<!-- 注释 -->紧跟\\*字面\\*\n\n下面的文本\n' &&
    multiStandalone.md === '<!-- 第一段*原样*\n\n第二段 -->\n\n下面的文本\n' &&
    multiStandalone.blocks.join(',') === 'html(c),paragraph' && multiStandalone.stillComment &&
    multiMixed.md === '前文<!-- 甲\n乙 -->后文\n' && multiMixed.blockCount === 1 && multiMixed.hasComment &&
    !afterBreak.hasComment && afterBreak.rawDelim === '<!--' && afterBreak.text === '<!-- 注释 --' &&
    afterReclose.promoted && afterReclose.md === '<!-- 注释 -->\n\n下面的文本\n\n<!-- 注释2 -->\n' &&
    afterReclose.blocks.join(',') === 'html(c),paragraph,html(c)' &&
    !level1Comment.hasComment && level1Comment.md === '\\<!-- 字面 -->',
    { mixedInitial, spillRight, multiStandalone, multiMixed, afterBreak, afterReclose, level1Comment });

  // 16c. Single-block containment for frontmatter, refdef, open HTML blocks, and tight-adjacent comments
  const otherRawContained = await call(async () => {
    const a = window.__app;

    // Frontmatter: Enter at closing --- exits to Level-1 paragraph below; paste past --- blocked
    await a.openText('---\ntitle: 测试\n---\n\n正文\n', 'fm-boundary.md', null);
    a.editor.enter(0, { atStart: false });
    const fmTa = a.virt.nodes.get(0).querySelector('textarea.mf-src');
    const dtFm = new DataTransfer();
    dtFm.setData('text/plain', '\n\n```\n破坏');
    fmTa.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dtFm, bubbles: true, cancelable: true }));
    const fmAfterPaste = fmTa.value;
    fmTa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const fmExitedRich = a.editor.rich && a.editor.editing === 2;
    document.execCommand('insertText', false, '新增段');
    a.editor.commit(false);
    const fmMd = a.doc.serialize();

    // Refdef: Enter at tail exits to Level-1 paragraph below
    await a.openText('[ref]: https://example.com\n\n正文\n', 'ref-boundary.md', null);
    a.editor.enter(0, { atStart: false });
    const refTa = a.virt.nodes.get(0).querySelector('textarea.mf-src');
    refTa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const refExitedRich = a.editor.rich && a.editor.editing === 2;
    document.execCommand('insertText', false, '新段');
    a.editor.commit(false);
    const refMd = a.doc.serialize();

    // Open HTML block (`<div align="center">居中</div>`): double Enter at end strips empty line and exits to Level-1 paragraph
    await a.openText('<div align="center">居中</div>\n\n正文\n', 'open-html-boundary.md', null);
    a.editor.enter(0, { atStart: false });
    const divTa = a.virt.nodes.get(0).querySelector('textarea.mf-src');
    divTa.setRangeText('\n', divTa.value.length, divTa.value.length, 'end');
    divTa.dispatchEvent(new Event('input', { bubbles: true }));
    divTa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const divExitedRich = a.editor.rich && a.editor.editing === 2;
    document.execCommand('insertText', false, '新段');
    a.editor.commit(false);
    const divMd = a.doc.serialize();

    // Tight comment with NO blank line before next paragraph: Enter at --> still isolates new paragraph
    await a.openText('<!-- 注释 -->\n紧跟正文\n', 'tight-comment.md', null);
    const tightBeforeBlocks = a.blocks.filter(b => b.type !== 'blank').length;
    a.editor.enter(0, { atStart: false });
    const tightView = a.editor.activeView();
    tightView.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    document.execCommand('insertText', false, '中间新段');
    a.editor.commit(false);
    const tightMd = a.doc.serialize();

    return { fmAfterPaste, fmExitedRich, fmMd, refExitedRich, refMd, divExitedRich, divMd, tightBeforeBlocks, tightMd };
  });
  rec('frontmatter, refdef, open HTML blocks, and tight-adjacent comments all preserve clean boundaries',
    otherRawContained.fmAfterPaste === '---\ntitle: 测试\n---' &&
    otherRawContained.fmExitedRich &&
    otherRawContained.fmMd === '---\ntitle: 测试\n---\n\n新增段\n\n正文\n' &&
    otherRawContained.refExitedRich &&
    otherRawContained.refMd === '[ref]: https://example.com\n\n新段\n\n正文\n' &&
    otherRawContained.divExitedRich &&
    otherRawContained.divMd === '<div align="center">居中</div>\n\n新段\n\n正文\n' &&
    otherRawContained.tightBeforeBlocks === 2 &&
    otherRawContained.tightMd === '<!-- 注释 -->\n\n中间新段\n\n紧跟正文\n',
    otherRawContained);

  // 17. Step 1: Boxless in-place editing for non-comment raw HTML tags (<shifou>, </div>, <div></div>紧跟正文, <br>, sanitized <script>)
  await call(async () => {
    const a = window.__app;
    await a.openText([
      '<shifou>',
      '',
      '</div>',
      '',
      '<div></div>紧跟**加粗**',
      '',
      '<br>',
      '',
      '甲<br>乙',
      '',
      '前<script>x</script>后',
      ''
    ].join('\n'), 'step1-boxless-html.md', null);
  });
  const step1Initial = await call(() => {
    const a = window.__app;
    const types = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const n0 = a.virt.nodes.get(0);
    const n2 = a.virt.nodes.get(2);
    const n4 = a.virt.nodes.get(4);
    const n6 = a.virt.nodes.get(6);
    const n8 = a.virt.nodes.get(8);
    const n10 = a.virt.nodes.get(10);
    // Edit sanitized paragraph to verify <script>x</script> round-trips losslessly without '\<'
    a.editor.enter(10, { atStart: false });
    document.execCommand('insertText', false, '续');
    a.editor.commit(false);
    // Edit mid-line <br> paragraph to verify <br> survives verbatim
    a.editor.enter(8, { atStart: false });
    document.execCommand('insertText', false, '丙');
    a.editor.commit(false);
    const md = a.doc.serialize();
    return {
      types: types.join(','),
      noCodeBoxes: ![n0, n2, n4, n6, n8, n10].some(n => n.querySelector('.mf-html-source, textarea.mf-src')),
      shifouRaw: n0.querySelector('.mf-inline-html-raw')?.textContent,
      orphanDivRaw: n2.querySelector('.mf-inline-html-raw')?.textContent,
      emptyPairBold: n4.querySelector('.mf-inline-html-raw')?.textContent + '|' + n4.querySelector('strong')?.textContent,
      standaloneBrRaw: n6.querySelector('.mf-inline-html-raw')?.textContent,
      midBrPresent: !!n8.querySelector('br[data-mf-raw-br]'),
      noScriptEl: !a.dom.content.querySelector('script'),
      sanitizedKind: n10.querySelector('.mf-inline-html-raw')?.getAttribute('data-mf-html-kind'),
      mdHasMidBr: md.includes('甲<br>乙丙'),
      mdHasScript: md.includes('前<script>x</script>后续')
    };
  });

  // 17b. Raw tag 4-way anti-trap (spill *字面* to Level-1 dark prose), break '>' -> muted '<' -> live re-promote on '>',
  //      typing inside empty <span style="color:red"></span> promotes live, and Enter at tail opens clean Level-1 paragraph below
  await call(async () => {
    const a = window.__app;
    await a.openText('<shifou>\n\n下面的文本\n', 'step1-antitrap.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendChars('紧跟*字面*');
  const rawSpill = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const rawTxt = v.querySelector('.mf-inline-html-raw')?.textContent;
    const ems = v.querySelectorAll('em').length;
    a.editor.commit(false);
    return { rawTxt, ems, md: a.doc.serialize() };
  });

  await call(async () => {
    const a = window.__app;
    await a.openText('<shifou>\n\n下面的文本\n', 'step1-break-reclose.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendKey('Backspace');
  const rawAfterBreak = await call(() => {
    const v = window.__app.editor.activeView();
    return {
      rawHtmlCount: v.querySelectorAll('.mf-inline-html-raw').length,
      rawDelim: v.querySelector('.mf-raw-delim')?.textContent,
      text: v.textContent.replace(/\u200b/g, '')
    };
  });
  await sendChars('>');
  const rawAfterReclose = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const promoted = v.querySelector('.mf-inline-html-raw')?.textContent;
    a.editor.commit(false);
    return { promoted, md: a.doc.serialize() };
  });

  // Enter at tail of standalone <div></div> creates clean paragraph below without mutating text below
  await call(async () => {
    const a = window.__app;
    await a.openText('<div></div>\n\n下面的文本\n', 'step1-enter.md', null);
    a.editor.enter(0, { atStart: false });
  });
  await sendKey('Return');
  await sendChars('*字面*');
  const rawAfterEnter = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return a.doc.serialize();
  });

  // Typing inside empty <span style="color:red"></span> live-promotes into red <span>!
  await call(async () => {
    const a = window.__app;
    await a.openText('<span style="color:red"></span>\n', 'step1-fill-empty.md', null);
    a.editor.enter(0, { atStart: true });
    const rawNode = a.editor.activeView().querySelector('.mf-inline-html-raw').firstChild;
    const idxGt = rawNode.nodeValue.indexOf('>') + 1;
    const r = document.createRange(); r.setStart(rawNode, idxGt); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendChars('红字');
  const filledPromote = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const span = v.querySelector('span[data-mf-raw-open]');
    const color = span ? getComputedStyle(span).color : '';
    a.editor.commit(false);
    return { promoted: !!span, text: span?.textContent, color, md: a.readDraft().trim() };
  });

  // Level-1 protection: typing <shifou> from scratch stays dark literal \<shifou>
  await call(async () => {
    const a = window.__app;
    await a.openText('', 'step1-level1.md', null);
    a.editor.enter(0, { atStart: true });
  });
  await sendChars('<shifou>');
  const level1Tag = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const rawCount = v.querySelectorAll('.mf-inline-html-raw').length;
    a.editor.commit(false);
    return { rawCount, md: a.doc.serialize().trim() };
  });

  rec('Step 1: non-comment raw HTML tags edit boxlessly with 4-way anti-trap, break/re-promote, Enter exit, <br>/sanitized round-trip, and Level-1 protection',
    step1Initial.types === 'paragraph,paragraph,paragraph,paragraph,paragraph,paragraph' &&
    step1Initial.noCodeBoxes && step1Initial.shifouRaw === '<shifou>' && step1Initial.orphanDivRaw === '</div>' &&
    step1Initial.emptyPairBold === '<div></div>|加粗' && step1Initial.standaloneBrRaw === '<br>' &&
    step1Initial.midBrPresent && step1Initial.noScriptEl && step1Initial.sanitizedKind === 'sanitized' &&
    step1Initial.mdHasMidBr && step1Initial.mdHasScript &&
    rawSpill.rawTxt === '<shifou>' && rawSpill.ems === 0 && rawSpill.md === '<shifou>紧跟\\*字面\\*\n\n下面的文本\n' &&
    rawAfterBreak.rawHtmlCount === 0 && rawAfterBreak.rawDelim === '<' && rawAfterBreak.text === '<shifou' &&
    rawAfterReclose.promoted === '<shifou>' && rawAfterReclose.md === '<shifou>\n\n下面的文本\n' &&
    rawAfterEnter === '<div></div>\n\n\\*字面\\*\n\n下面的文本\n' &&
    filledPromote.promoted && filledPromote.text === '红字' && filledPromote.md === '<span style="color:red">红字</span>' &&
    level1Tag.rawCount === 0 && level1Tag.md === '\\<shifou>',
    { step1Initial, rawSpill, rawAfterBreak, rawAfterReclose, rawAfterEnter, filledPromote, level1Tag });

  // 18. Step 2: Level-2 muted delimiters & live editing for paired inline HTML (<span style>, <kbd>, <sup>, <sub>, <b>, <a class>) and HTML <img>
  const pairedHtmlRes = await call(async () => {
    const a = window.__app;
    const src = '前<span style="color:rgb(220, 38, 38)">红字</span>与<kbd>Ctrl</kbd>和X<sup>2</sup>和H<sub>2</sub>O和<b>粗</b>与<a href="https://example.com" class="btn">链</a>后\n';
    await a.openText(src, 'step2-paired-html.md', null);
    a.editor.enter(0, { atStart: false });
    const v = a.editor.activeView();

    function inspectOwner(selQuery) {
      const el = v.querySelector(selQuery);
      const tn = el && el.firstChild;
      const r = document.createRange(); r.setStart(tn, 1); r.collapse(true);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      a.editor.updateContext();
      return {
        open: v.querySelector('.mf-delimiter-open')?.textContent,
        close: v.querySelector('.mf-delimiter-close')?.textContent
      };
    }

    const spanDelims = inspectOwner('span[data-mf-raw-open]');
    const kbdDelims = inspectOwner('kbd[data-mf-raw-open]');
    const supDelims = inspectOwner('sup[data-mf-raw-open]');
    const subDelims = inspectOwner('sub[data-mf-raw-open]');
    const boldDelims = inspectOwner('b[data-mf-raw-open]');
    const linkDelims = inspectOwner('a[data-mf-raw-open]');

    // Live attribute edit: change <span style="color:rgb(220, 38, 38)"> -> <span style="color:rgb(37, 99, 235)">
    const spanEl = v.querySelector('span[data-mf-raw-open]');
    const colorBefore = getComputedStyle(spanEl).color;
    const rS = document.createRange(); rS.setStart(spanEl.firstChild, 1); rS.collapse(true);
    const sS = window.getSelection(); sS.removeAllRanges(); sS.addRange(rS);
    a.editor.updateContext();
    const openSp = v.querySelector('.mf-delimiter-open');
    openSp.textContent = '<span style="color:rgb(37, 99, 235)">';
    openSp.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '>' }));
    const colorAfter = getComputedStyle(spanEl).color;
    a.editor.commit(false);
    const mdAfterEdit = a.doc.serialize().trim();

    return { spanDelims, kbdDelims, supDelims, subDelims, boldDelims, linkDelims, colorBefore, colorAfter, mdAfterEdit };
  });

  // 18b. Break </span> on paired <span style="color:red">红字</span> -> unwraps cleanly, then re-type '>' -> live-promotes back!
  await call(async () => {
    const a = window.__app;
    await a.openText('<span style="color:rgb(220, 38, 38)">红字</span>\n', 'step2-span-break.md', null);
    a.editor.enter(0, { atStart: true });
    const spanEl = a.editor.activeView().querySelector('span[data-mf-raw-open]');
    const r = document.createRange(); r.setStart(spanEl.firstChild, 1); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const closeSp = a.editor.activeView().querySelector('.mf-delimiter-close');
    const rc = document.createRange(); rc.setStart(closeSp.firstChild, closeSp.firstChild.nodeValue.length); rc.collapse(true);
    s.removeAllRanges(); s.addRange(rc);
  });
  await sendKey('Backspace');
  const spanAfterBreak = await call(() => {
    const v = window.__app.editor.activeView();
    return {
      hasPairedSpan: !!v.querySelector('span[data-mf-raw-open]'),
      openSurvivedRaw: v.querySelector('.mf-inline-html-raw')?.textContent,
      brokenDelim: v.querySelector('.mf-raw-delim')?.textContent,
      text: v.textContent.replace(/\u200b/g, '')
    };
  });
  await sendChars('>');
  const spanAfterReclose = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const sp = v.querySelector('span[data-mf-raw-open]');
    const color = sp ? getComputedStyle(sp).color : '';
    a.editor.commit(false);
    return { promoted: !!sp, color, md: a.readDraft().trim() };
  });

  // 18c. Standalone & inline HTML <img>: boxless rich image + muted <img ...> delimiter bar + live width edit + base64 preservation + break/re-close
  const rawImgDataUri = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' + 'A'.repeat(24);
  const rawImgRes = await call(async (dataUri) => {
    const a = window.__app;
    await a.openText('<img src="' + dataUri + '" width="120" alt="图">\n', 'step2-raw-img.md', null);
    const blockType = a.blocks[0].type;
    const img0 = a.virt.nodes.get(0).querySelector('img[data-mf-raw-html]');
    const noCodeBox = !a.virt.nodes.get(0).querySelector('.mf-html-source, textarea.mf-src');
    // Click the raw HTML <img> to enter rich mode and reveal muted <img ...> bar
    img0.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const v = a.editor.activeView();
    const barSpan = v && v.querySelector('.mf-delimiter-raw-img');
    const barInitial = barSpan ? barSpan.textContent : '';
    const isAbbreviated = barInitial.includes('…') && barInitial.length < dataUri.length;
    // Edit width="120" -> width="240" in the muted bar
    barSpan.textContent = barInitial.replace('width="120"', 'width="240"');
    barSpan.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '4' }));
    const liveImg = v.querySelector('img[data-mf-raw-html]');
    const liveWidth = liveImg ? liveImg.getAttribute('width') : '';
    a.editor.commit(false);
    const mdAfterWidth = a.doc.serialize().trim();
    return { blockType, noCodeBox, isAbbreviated, liveWidth, preservesDataUri: mdAfterWidth === '<img src="' + dataUri + '" width="240" alt="图">' };
  }, rawImgDataUri);

  // Break '>' on <img src="a.png" width="80"> and re-type '>' to live-promote back to <img>!
  await call(async () => {
    const a = window.__app;
    await a.openText('<img src="a.png" width="80">\n', 'step2-img-break.md', null);
    const img0 = a.virt.nodes.get(0).querySelector('img[data-mf-raw-html]');
    img0.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const barSpan = a.editor.activeView().querySelector('.mf-delimiter-raw-img');
    const r = document.createRange(); r.setStart(barSpan.firstChild, barSpan.firstChild.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const imgAfterBreak = await call(() => {
    const v = window.__app.editor.activeView();
    return {
      imgCount: v.querySelectorAll('img').length,
      rawDelim: v.querySelector('.mf-raw-delim')?.textContent,
      text: v.textContent.replace(/\u200b/g, '')
    };
  });
  await sendChars('>');
  const imgAfterReclose = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const img = v.querySelector('img[data-mf-raw-html]');
    const width = img ? img.getAttribute('width') : '';
    a.editor.commit(false);
    return { promoted: !!img, width, md: a.readDraft().trim() };
  });

  rec('Step 2: paired inline HTML and native <img> reveal editable muted delimiters with live attribute updates, lossless round-trip, and break/re-close',
    pairedHtmlRes.spanDelims.open === '<span style="color:rgb(220, 38, 38)">' && pairedHtmlRes.spanDelims.close === '</span>' &&
    pairedHtmlRes.kbdDelims.open === '<kbd>' && pairedHtmlRes.kbdDelims.close === '</kbd>' &&
    pairedHtmlRes.supDelims.open === '<sup>' && pairedHtmlRes.supDelims.close === '</sup>' &&
    pairedHtmlRes.subDelims.open === '<sub>' && pairedHtmlRes.subDelims.close === '</sub>' &&
    pairedHtmlRes.boldDelims.open === '<b>' && pairedHtmlRes.boldDelims.close === '</b>' &&
    pairedHtmlRes.linkDelims.open === '<a href="https://example.com" class="btn">' && pairedHtmlRes.linkDelims.close === '</a>' &&
    pairedHtmlRes.colorBefore === 'rgb(220, 38, 38)' && pairedHtmlRes.colorAfter === 'rgb(37, 99, 235)' &&
    pairedHtmlRes.mdAfterEdit === '前<span style="color:rgb(37, 99, 235)">红字</span>与<kbd>Ctrl</kbd>和X<sup>2</sup>和H<sub>2</sub>O和<b>粗</b>与<a href="https://example.com" class="btn">链</a>后' &&
    !spanAfterBreak.hasPairedSpan && spanAfterBreak.openSurvivedRaw === '<span style="color:rgb(220, 38, 38)">' &&
    spanAfterBreak.brokenDelim === '<' && spanAfterBreak.text === '<span style="color:rgb(220, 38, 38)">红字</span' &&
    spanAfterReclose.promoted && spanAfterReclose.color === 'rgb(220, 38, 38)' &&
    spanAfterReclose.md === '<span style="color:rgb(220, 38, 38)">红字</span>' &&
    rawImgRes.blockType === 'paragraph' && rawImgRes.noCodeBox && rawImgRes.isAbbreviated &&
    rawImgRes.liveWidth === '240' && rawImgRes.preservesDataUri &&
    imgAfterBreak.imgCount === 0 && imgAfterBreak.rawDelim === '<' && imgAfterBreak.text === '<img src="a.png" width="80"' &&
    imgAfterReclose.promoted && imgAfterReclose.width === '80' && imgAfterReclose.md === '<img src="a.png" width="80">',
    { pairedHtmlRes, spanAfterBreak, spanAfterReclose, rawImgRes, imgAfterBreak, imgAfterReclose });

  // ============================================================================
  // Suite 19: Audit #1–#12 comprehensive regression tests
  // ============================================================================

  // 19a (#1): Pasting HTML/URL/newlines inside muted .mf-delimiter stays plain, single-line, and blocks cross-boundary paste
  const delimPasteRes = await call(async () => {
    const a = window.__app;
    function firePaste(el, plain, html) {
      const dt = new DataTransfer();
      if (plain != null) dt.setData('text/plain', plain);
      if (html != null) dt.setData('text/html', html);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    // 1. Link URL delimiter: paste HTML + multi-line URL -> strips newlines, no nested HTML, no Western spaces
    await a.openText('[链接](https://old.test)\n', 'audit1-url.md', null);
    a.editor.enter(0, { atStart: true });
    let v = a.editor.activeView();
    const link = v.querySelector('a.mf-link');
    let r = document.createRange(); r.setStart(link.firstChild, 1); r.collapse(true);
    let s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const urlSp = v.querySelector('.mf-delimiter-url');
    r = document.createRange(); r.selectNodeContents(urlSp); s.removeAllRanges(); s.addRange(r);
    firePaste(urlSp, 'https://new.test/a\nb', '<a href="https://evil.test"><b>Evil</b></a>');
    const urlNestedHtml = urlSp.querySelectorAll('a,b,span').length;
    const urlText = urlSp.textContent.replace(/\u200b/g, '');
    a.editor.commit(false);
    const urlMd = a.doc.serialize().trim();

    // 2. Paired HTML open delimiter: paste text/html + newline into <span style="color:red">
    await a.openText('<span style="color:red">红字</span>\n', 'audit1-span.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const sp = v.querySelector('span[data-mf-raw-open]');
    r = document.createRange(); r.setStart(sp.firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const openSp = v.querySelector('.mf-delimiter-open');
    const idx = openSp.firstChild.nodeValue.indexOf('red') + 3;
    r = document.createRange(); r.setStart(openSp.firstChild, idx); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    firePaste(openSp, ';\nfont-weight:bold', '<em>Injected</em>');
    const openNestedHtml = openSp.querySelectorAll('em,b,span').length;
    a.editor.commit(false);
    const spanMd = a.doc.serialize().trim();

    // 3. Partial selection crossing from .mf-delimiter-open into dark <strong> body -> blocked cleanly
    await a.openText('**粗体**\n', 'audit1-cross.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const strong = v.querySelector('strong');
    r = document.createRange(); r.setStart(strong.firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const boldOpen = v.querySelector('.mf-delimiter-open');
    r = document.createRange(); r.setStart(boldOpen.firstChild, 1); r.setEnd(strong.firstChild, 1);
    s.removeAllRanges(); s.addRange(r);
    firePaste(v, 'X', null);
    a.editor.commit(false);
    const crossMd = a.doc.serialize().trim();

    return { urlNestedHtml, urlText, urlMd, openNestedHtml, spanMd, crossMd };
  });
  rec('Audit #1: pasting inside .mf-delimiter flattens newlines, strips HTML, avoids boundary spaces, and blocks cross-boundary paste',
    delimPasteRes.urlNestedHtml === 0 && delimPasteRes.urlText === 'https://new.test/ab' &&
    delimPasteRes.urlMd === '[链接](https://new.test/ab)' &&
    delimPasteRes.openNestedHtml === 0 && delimPasteRes.spanMd === '<span style="color:red; font-weight:bold">红字</span>' &&
    delimPasteRes.crossMd === '**粗体**',
    delimPasteRes);

  // 19b (#2): Pressing Enter inside muted delimiters (**, \, [, <, $) stays cleanly inside block without detaching or splitting
  const delimEnterCases = [
    { name: 'bold', md: '**粗体**', ownerSel: 'strong', delimSel: '.mf-delimiter-open' },
    { name: 'escape', md: '\\*字面\\*', ownerSel: '.mf-escape', delimSel: '.mf-delimiter-escape' },
    { name: 'link', md: '[链接](https://a.test)', ownerSel: 'a.mf-link', delimSel: '.mf-delimiter-open' },
    { name: 'autolink', md: '<https://a.test>', ownerSel: 'a.mf-link', delimSel: '.mf-delimiter-open' },
    { name: 'math', md: '$x+1$', ownerSel: '.katex, .mf-math-inline', delimSel: '.mf-delimiter-open' }
  ];
  const delimEnterResults = [];
  for (const tc of delimEnterCases) {
    await call(async (c) => {
      const a = window.__app;
      await a.openText(c.md + '\n', 'audit2-' + c.name + '.md', null);
      a.editor.enter(0, { atStart: true });
      const v = a.editor.activeView();
      const owner = v.querySelector(c.ownerSel);
      const r = document.createRange();
      if (c.name === 'math') { r.selectNodeContents(owner); }
      else { r.setStart(owner.firstChild, Math.min(1, owner.firstChild.nodeValue.length)); r.collapse(true); }
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      a.editor.updateContext();
      const delim = v.querySelector(c.delimSel);
      const rd = document.createRange();
      rd.setStart(delim.firstChild, Math.min(1, delim.firstChild.nodeValue.length)); rd.collapse(true);
      s.removeAllRanges(); s.addRange(rd);
    }, tc);
    await sendKey('Enter');
    const st = await call(() => {
      const a = window.__app;
      const s = window.getSelection();
      const view = a.editor.activeView();
      const selInView = !!(view && s && s.rangeCount && view.contains(s.anchorNode));
      a.editor.commit(false);
      return { blockCount: a.blocks.filter(b => b.type !== 'blank').length, selInView, md: a.readDraft().trim() };
    });
    delimEnterResults.push({ name: tc.name, ok: st.blockCount === 1 && st.selInView && st.md === tc.md, st });
  }
  rec('Audit #2: pressing Enter inside muted delimiters (**, \\, [, <, $) never splits block or detaches selection',
    delimEnterResults.every(r => r.ok), delimEnterResults);

  // 19c (#3): Strict Level-1 multi-line plain paste escapes Markdown syntax; table cell paste never shatters table
  const strictPasteRes = await call(async () => {
    const a = window.__app;
    function firePaste(el, plain, mfMd) {
      const dt = new DataTransfer();
      if (plain != null) dt.setData('text/plain', plain);
      if (mfMd != null) dt.setData('application/x-timaeus-markdown', mfMd);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    await a.openText('', 'audit3-plain.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    firePaste(v, '第一段 *非斜体*\n\n# 非标题\n- 非列表', null);
    const liveFormatted = v.querySelectorAll('em,h1,ul,li').length;
    a.editor.commit(false);
    const plainMd = a.doc.serialize().trim();
    await a.openText(plainMd + '\n', 'audit3-reopen.md', null);
    const reopenTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);

    // Table cell multi-line plain paste + internal multi-block markdown paste
    await a.openText('| 列1 | 列2 |\n| --- | --- |\n| 甲 | 乙 |\n', 'audit3-table.md', null);
    a.editor.enter(0, { atStart: true });
    const tv = a.editor.activeView();
    const td1 = tv.querySelector('tbody td');
    let r = document.createRange(); r.setStart(td1.firstChild, td1.firstChild.nodeValue.length); r.collapse(true);
    let s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    firePaste(tv, '行1\n\n行2', null);
    const td2 = tv.querySelectorAll('tbody td')[1];
    r = document.createRange(); r.setStart(td2.firstChild, td2.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    firePaste(tv, '普通粘贴', '## 标题\n\n段落');
    a.editor.commit(false);
    const tableTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const tableMd = a.readDraft().trim();

    return { liveFormatted, plainMd, reopenTypes, tableTypes, tableMd };
  });
  rec('Audit #3: multi-line plain paste strictly obeys Level-1 escaping and table cell paste never shatters tables',
    strictPasteRes.liveFormatted === 0 &&
    strictPasteRes.plainMd === '第一段 \\*非斜体\\*\n\n\\# 非标题\n\n\\- 非列表' &&
    strictPasteRes.reopenTypes.every(t => t === 'paragraph') &&
    strictPasteRes.tableTypes.length === 1 && strictPasteRes.tableTypes[0] === 'table' &&
    strictPasteRes.tableMd.includes('甲行1 行2') && strictPasteRes.tableMd.includes('乙普通粘贴'),
    strictPasteRes);

  // 19d (#4): Backspace at start of blank-containing multi-line comment refuses upward merge so comment stays intact
  await call(async () => {
    const a = window.__app;
    await a.openText('前文\n\n<!-- 第一段\n\n第二段 -->\n', 'audit4-comment-bs.md', null);
    const ci = a.blocks.findIndex(b => b.isComment);
    a.editor.enter(ci, { atStart: true });
    const v = a.editor.activeView();
    a.editor.expandComment(v.querySelector('.mf-comment'));
    const d = v.querySelector('.mf-comment-delim');
    const r = document.createRange(); r.setStart(d.firstChild, 0); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const commentMergeGuard = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return {
      nonBlank: a.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : '')),
      md: a.readDraft()
    };
  });
  rec('Audit #4: Backspace at offset 0 of blank-containing multi-line comment never merges upward or splits comment',
    commentMergeGuard.nonBlank.join(',') === 'paragraph,html(c)' &&
    commentMergeGuard.md === '前文\n\n<!-- 第一段\n\n第二段 -->\n',
    commentMergeGuard);

  // 19e (#5): Cross-cell table formatting succeeds when cells contain paired HTML (<span>, <kbd>) and preserves tags
  const tableHtmlFormat = await call(async () => {
    const a = window.__app;
    await a.openText('| <span style="color:red">红字</span> | 普通 |\n| --- | --- |\n| <kbd>Ctrl</kbd> | 尾 |\n', 'audit5-table-html.md', null);
    const v = a.virt.nodes.get(0).querySelector('.mf-view');
    const sp = v.querySelector('span[data-mf-raw-open]');
    const tds = v.querySelectorAll('tbody td');
    const r = document.createRange();
    r.setStart(sp.firstChild, 0);
    r.setEnd(tds[1].firstChild, tds[1].firstChild.nodeValue.length);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.action('bold');
    return { md: a.readDraft().trim() };
  });
  rec('Audit #5: cross-cell table formatting works with paired phrasing HTML and preserves attributes',
    tableHtmlFormat.md.includes('**<span style="color:red">红字</span>**') &&
    tableHtmlFormat.md.includes('**普通**') &&
    tableHtmlFormat.md.includes('**<kbd>Ctrl</kbd>**') &&
    tableHtmlFormat.md.includes('**尾**'),
    tableHtmlFormat);

  // 19f (#6): Normal link sep-break unwraps immediately + outer spillover; inline math outer spillover keeps formula rendered
  await call(async () => {
    const a = window.__app;
    await a.openText('[链接](https://a.test)\n', 'audit6-link-sep.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const link = v.querySelector('a.mf-link');
    let r = document.createRange(); r.setStart(link.firstChild, 1); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const sep = v.querySelector('.mf-delimiter-sep');
    r = document.createRange(); r.setStart(sep.firstChild, sep.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const linkAfterSepBreak = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const anchors = v.querySelectorAll('a').length;
    a.editor.commit(false);
    return { anchors, md: a.doc.serialize().trim() };
  });

  await call(async () => {
    const a = window.__app;
    await a.openText('[链接](https://a.test)\n', 'audit6-link-spill.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const link = v.querySelector('a.mf-link');
    let r = document.createRange(); r.setStart(link.firstChild, 1); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const closeSp = v.querySelector('.mf-delimiter-close');
    r = document.createRange(); r.setStart(closeSp.firstChild, closeSp.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  });
  await sendChars('后');
  const linkAfterSpill = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const linkCount = v.querySelectorAll('a.mf-link').length;
    a.editor.commit(false);
    return { linkCount, md: a.doc.serialize().trim() };
  });

  await call(async () => {
    const a = window.__app;
    await a.openText('$x+1$\n', 'audit6-math-spill.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const math = v.querySelector('.katex, .mf-math-inline');
    let r = document.createRange(); r.selectNodeContents(math);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const closeSp = v.querySelector('.mf-delimiter-close');
    r = document.createRange(); r.setStart(closeSp.firstChild, closeSp.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  });
  await sendChars('后');
  await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const math = v.querySelector('.katex, .mf-math-inline');
    let r = document.createRange(); r.selectNodeContents(math);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const openSp = v.querySelector('.mf-delimiter-open');
    r = document.createRange(); r.setStart(openSp.firstChild, 0); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  });
  await sendChars('前');
  const mathAfterSpill = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const hasMath = !!v.querySelector('.katex, .mf-math-inline');
    a.editor.commit(false);
    return { hasMath, md: a.doc.serialize().trim() };
  });
  rec('Audit #6: normal link sep-break unwraps immediately and link/math outer edges spill to dark prose without breaking formatting',
    linkAfterSepBreak.anchors === 0 && linkAfterSepBreak.md === '[链接]https://a.test)' &&
    linkAfterSpill.linkCount === 1 && linkAfterSpill.md === '[链接](https://a.test)后' &&
    mathAfterSpill.hasMath && mathAfterSpill.md === '前$x+1$后',
    { linkAfterSepBreak, linkAfterSpill, mathAfterSpill });

  // 19g (#7): applyFormat is blocked inside .mf-delimiter and across partial .mf-comment boundaries
  const fmtGuardRes = await call(async () => {
    const a = window.__app;
    await a.openText('前<!-- 注 -->后\n', 'audit7-comment.md', null);
    a.editor.enter(0, { atStart: true });
    let v = a.editor.activeView();
    a.editor.expandComment(v.querySelector('.mf-comment'));
    const p = v.querySelector('p');
    const body = v.querySelector('.mf-comment-body');
    let r = document.createRange(); r.setStart(p.firstChild, 0); r.setEnd(body.firstChild, 1);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const res1 = a.editor.applyFormat('bold');
    a.editor.commit(false);
    const md1 = a.doc.serialize().trim();

    await a.openText('**粗体**\n', 'audit7-delim.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const strong = v.querySelector('strong');
    r = document.createRange(); r.setStart(strong.firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const openSp = v.querySelector('.mf-delimiter-open');
    r = document.createRange(); r.selectNodeContents(openSp);
    s.removeAllRanges(); s.addRange(r);
    const res2 = a.editor.applyFormat('italic');
    a.editor.commit(false);
    const md2 = a.doc.serialize().trim();
    return { res1, md1, res2, md2 };
  });
  rec('Audit #7: applyFormat rejects selections inside muted delimiters or crossing comment boundaries',
    fmtGuardRes.res1 === false && fmtGuardRes.md1 === '前<!-- 注 -->后' &&
    fmtGuardRes.res2 === false && fmtGuardRes.md2 === '**粗体**',
    fmtGuardRes);

  // 19h (#8): Footnote [^1] unwraps to muted .mf-raw-delim '[^' + dark '1', and typing ']' live-promotes back
  await call(async () => {
    const a = window.__app;
    await a.openText('正文[^1]\n', 'audit8-fnref.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const fn = v.querySelector('.mf-fnref');
    let r = document.createRange(); r.setStart(fn.firstChild.firstChild || fn.firstChild, 0); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const closeSp = v.querySelector('.mf-delimiter-close');
    r = document.createRange(); r.setStart(closeSp.firstChild, closeSp.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const fnAfterBreak = await call(() => {
    const v = window.__app.editor.activeView();
    return {
      fnCount: v.querySelectorAll('.mf-fnref').length,
      rawDelim: v.querySelector('.mf-raw-delim')?.textContent,
      text: v.textContent.replace(/\u200b/g, '')
    };
  });
  await sendChars(']');
  const fnAfterReclose = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const fnCount = v.querySelectorAll('.mf-fnref').length;
    const rawDelims = v.querySelectorAll('.mf-raw-delim').length;
    a.editor.commit(false);
    return { fnCount, rawDelims, md: a.doc.serialize().trim() };
  });
  rec('Audit #8: footnote [^1] unwraps to muted .mf-raw-delim [^ and live-promotes back on re-typing ]',
    fnAfterBreak.fnCount === 0 && fnAfterBreak.rawDelim === '[^' && fnAfterBreak.text === '正文[^1' &&
    fnAfterReclose.fnCount === 1 && fnAfterReclose.rawDelims === 0 && fnAfterReclose.md === '正文[^1]',
    { fnAfterBreak, fnAfterReclose });

  // 19i (#9): Deleting text after mid-line <br> immediately surfaces it as visible muted .mf-inline-html-raw
  await call(async () => {
    const a = window.__app;
    await a.openText('甲<br>乙\n', 'audit9-br.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const p = v.querySelector('p');
    const last = Array.from(p.childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('乙'));
    const r = document.createRange(); r.setStart(last, last.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const brAfterDel = await call(() => {
    const a = window.__app, v = a.editor.activeView();
    const rawBrCount = v.querySelectorAll('br[data-mf-raw-br]').length;
    const rawHtmlText = v.querySelector('.mf-inline-html-raw')?.textContent;
    a.editor.commit(false);
    return { rawBrCount, rawHtmlText, md: a.readDraft().trim() };
  });
  rec('Audit #9: mid-line <br> immediately surfaces as visible muted .mf-inline-html-raw when trailing text is deleted',
    brAfterDel.rawBrCount === 0 && brAfterDel.rawHtmlText === '<br>' && brAfterDel.md === '甲<br>',
    brAfterDel);

  // 19j (#10): Pasting '-->' inside .mf-comment-body sanitizes to '-- >' so comment cannot prematurely split
  const commentPasteSan = await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 原注 -->\n', 'audit10-comment-paste.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    a.editor.expandComment(v.querySelector('.mf-comment'));
    const body = v.querySelector('.mf-comment-body');
    const r = document.createRange(); r.setStart(body.firstChild, body.firstChild.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const dt = new DataTransfer(); dt.setData('text/plain', '前-->后');
    body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const commCount = v.querySelectorAll('.mf-comment').length;
    a.editor.commit(false);
    return { commCount, md: a.doc.serialize().trim() };
  });
  rec('Audit #10: pasting --> inside .mf-comment-body sanitizes to -- > and keeps comment intact',
    commentPasteSan.commCount === 1 && commentPasteSan.md === '<!-- 原注 前-- >后-->',
    commentPasteSan);

  // 19k (#11): Quote paragraph merge preserves HTML attributes on <strong class="a"> when merging with **乙**
  await call(async () => {
    const a = window.__app;
    await a.openText('> <strong class="a">甲</strong>\n>\n> **乙**\n', 'audit11-quote-merge.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const ps = v.querySelectorAll('blockquote > p');
    const secondStrong = ps[1].querySelector('strong');
    const r = document.createRange(); r.setStart(secondStrong.firstChild, 0); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  const quoteLifted = await run('window.__app.readDraft().trim()');
  await run('window.__app.editor.enter(2,{atStart:true})');
  await sendKey('Backspace');
  const quoteMergeRes = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    return { md: a.doc.serialize().trim() };
  });
  rec('Audit #11: blockquote paragraph Backspace merge never conflates <strong class="a"> with Markdown **bold**',
    quoteLifted === '> <strong class="a">甲</strong>\n\n**乙**' &&
    quoteMergeRes.md === '> <strong class="a">甲</strong>**乙**',
    quoteMergeRes);

  // 19l (#12): Editing tight paragraph above '# 标题' into '<shifou>' isolates it with a blank separator so '# 标题' stays a heading
  await call(async () => {
    const a = window.__app;
    await a.openText('普通段\n# 标题\n', 'audit12-tight-html.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const p = v.querySelector('p');
    const r = document.createRange(); r.selectNodeContents(p);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await sendKey('Backspace');
  await sendChars('<');
  await sendKey('Left');
  await sendKey('Backspace');
  await sendKey('Right');
  await sendChars('shifou>');
  const tightHtmlRes = await call(() => {
    const a = window.__app;
    a.editor.commit(false);
    const nonBlank = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const md = a.readDraft();
    return { nonBlank, md };
  });
  rec('Audit #12: editing a tight paragraph into <shifou> isolates the adjacent non-blank # heading instead of swallowing it',
    tightHtmlRes.nonBlank.join(',') === 'paragraph,heading' &&
    tightHtmlRes.md === '<shifou>\n\n# 标题\n',
    tightHtmlRes);

  // 19m (#13): HTML entities (&nbsp;, &lt;, &amp;, &copy;, &#8203;) round-trip losslessly, reveal editable Level-2 source,
  //            survive standalone &nbsp; lines, clean copy, and cross-cell table formatting
  // Four named aliases decode to the same U+200B used for a caret pad.
  // A nearby edit must not erase any of the author's original spellings.
  const zeroWidth = await call(async () => {
    const a=__app,e=a.editor;
    const names=['&NegativeMediumSpace;','&NegativeThinSpace;','&NegativeThickSpace;','&NegativeVeryThinSpace;'];
    const raw='甲'+names.join('岸')+'江乙。\r\n', next=raw.replace('江乙','江中乙');
    await a.openText(raw,'空格的名字.md',null);
    e.enter(0,{placeCaret(view) {
      const n=view.querySelector('p').lastChild;
      getSelection().collapse(n,1);
    }});
    const source=Array.from(e.activeView().querySelectorAll('.mf-entity-zw'),n=>n.textContent);
    const shown=names.every((name,i)=>source[i]===name);
    const write=document.execCommand('insertText',false,'中')&&a.readDraft()===next;
    const back=a.undo()&&a.readDraft()===raw;
    const redo=a.redo()&&a.readDraft()===next;
    const stored=a.commitActiveEdit()&&a.doc.serialize()===next;
    return {shown,write,back,redo,stored};
  });
  rec('named zero-width spaces remain visible and editable after a nearby edit',
    Object.values(zeroWidth).every(Boolean),zeroWidth);

  const entityRes = await call(async () => {
    const a = window.__app;
    // 1. Standalone &nbsp; spacer paragraph survives enter/commit/reopen and is NOT marked empty
    await a.openText('前段\n\n&nbsp;\n\n后段\n', 'audit13-nbsp.md', null);
    a.editor.enter(2, { atStart: true });
    const nbspBlockEl = a.virt.nodes.get(2);
    const nbspNotEmpty = !nbspBlockEl.classList.contains('mf-empty-block') && !a.editor.isViewVisuallyEmpty(a.editor.activeView());
    a.editor.commit(false);
    const nbspMd = a.doc.serialize();

    // 2. Editing prose on the same line as &lt;div&gt; &amp; &copy; &#8203; preserves all entities losslessly
    await a.openText('展示 &lt;div&gt; &amp; &copy; &#8203; 标签\n', 'audit13-roundtrip.md', null);
    a.editor.enter(0, { atStart: true });
    let v = a.editor.activeView();
    const zwVisible = (v.querySelector('.mf-entity-zw')?.textContent || '') === '&#8203;';
    const firstTxt = Array.from(v.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('展示'));
    let r = document.createRange();
    r.setStart(firstTxt, firstTxt.nodeValue.indexOf('展示'));
    r.setEnd(firstTxt, firstTxt.nodeValue.indexOf('展示') + 2);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    document.execCommand('insertText', false, '说明');
    a.editor.commit(false);
    const roundTripMd = a.doc.serialize().trim();

    // 3. Level-2 delimiter reveal & live edit (&copy; -> &reg;) + Enter inside delimiter + breaking ';' -> literal &lt
    await a.openText('前&copy;中&lt;后\n', 'audit13-edit.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const ents = v.querySelectorAll('.mf-entity');
    r = document.createRange(); r.setStart(ents[0].firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const copyDelim = v.querySelector('.mf-delimiter-entity');
    const copyDelimText = copyDelim ? copyDelim.textContent : '';
    copyDelim.textContent = '&reg;';
    copyDelim.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ';' }));
    const liveGlyphAfter = ents[0].textContent;
    // Enter inside .mf-delimiter-entity exits cleanly without splitting
    const rEnt = document.createRange(); rEnt.setStart(copyDelim.firstChild, 2); rEnt.collapse(true);
    s.removeAllRanges(); s.addRange(rEnt);
    v.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const blocksAfterEnter = a.blocks.filter(b => b.type !== 'blank').length;
    // Break '&lt;' -> '&lt' unwraps to literal text
    r = document.createRange(); r.setStart(ents[1].firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const ltDelim = v.querySelector('.mf-delimiter-entity');
    ltDelim.textContent = '&lt';
    ltDelim.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
    a.editor.commit(false);
    const editedMd = a.doc.serialize().trim();

    // 4. Clean copy strips .mf-entity wrapper and .mf-delimiter-entity chrome
    await a.openText('前&copy;&nbsp;&lt;后\n', 'audit13-copy.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const e0 = v.querySelector('.mf-entity');
    r = document.createRange(); r.setStart(e0.firstChild, 1); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const copyRange = document.createRange(); copyRange.selectNodeContents(v.querySelector('p'));
    const cleanCopy = a.editor.extractCleanSelection(copyRange, true);

    // 5. Cross-cell table formatting preserves entities
    await a.openText('| &lt;div&gt; | &nbsp;甲 |\n| --- | --- |\n| &copy; | 乙 |\n', 'audit13-table.md', null);
    const tv = a.virt.nodes.get(0).querySelector('.mf-view');
    const ths = tv.querySelectorAll('thead th');
    const tds = tv.querySelectorAll('tbody td');
    r = document.createRange();
    r.setStart(ths[0].firstChild, 0);
    r.setEnd(tds[1].firstChild, tds[1].firstChild.nodeValue.length);
    s.removeAllRanges(); s.addRange(r);
    a.action('bold');
    const tableEntMd = a.readDraft().trim();

    return { nbspNotEmpty, nbspMd, zwVisible, roundTripMd, copyDelimText, liveGlyphAfter, blocksAfterEnter, editedMd, cleanCopy, tableEntMd };
  });
  rec('Audit #13: HTML entities (&nbsp;, &lt;, &amp;, &copy;, &#8203;) round-trip losslessly, support Level-2 editing, clean copy, and table formatting',
    entityRes.nbspNotEmpty && entityRes.nbspMd === '前段\n\n&nbsp;\n\n后段\n' &&
    entityRes.zwVisible && entityRes.roundTripMd === '说明 &lt;div&gt; &amp; &copy; &#8203; 标签' &&
    entityRes.copyDelimText === '&copy;' && entityRes.liveGlyphAfter === '®' &&
    entityRes.blocksAfterEnter === 1 && entityRes.editedMd === '前&reg;中&lt后' &&
    entityRes.cleanCopy.text === '前©\u00a0<后' &&
    !entityRes.cleanCopy.html.includes('mf-entity') && !entityRes.cleanCopy.html.includes('mf-delimiter') &&
    entityRes.tableEntMd.includes('&lt;**div**&gt;') && entityRes.tableEntMd.includes('&nbsp;**甲**') &&
    entityRes.tableEntMd.includes('&copy;') && entityRes.tableEntMd.includes('**乙**'),
    entityRes);

  // 19n (#14): Pasting web rich HTML immediately wraps Level-1 syntax chars (*, <, line-start #/-) in .mf-escape before commit
  const htmlPasteEscRes = await call(async () => {
    const a = window.__app;
    function fireHtmlPaste(el, plain, html) {
      const dt = new DataTransfer();
      if (plain != null) dt.setData('text/plain', plain);
      if (html != null) dt.setData('text/html', html);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    // 1. Inline rich HTML paste with *, <, and <code>*untouched*</code>
    await a.openText('前文\n', 'audit14-inline.md', null);
    a.editor.enter(0, { atStart: false });
    let v = a.editor.activeView();
    fireHtmlPaste(v, '粗体 与 *非斜体* 和 <div> 以及 *代码*',
      '<!--StartFragment--><strong>粗体</strong> 与 *非斜体* 和 &lt;div&gt; 以及 <code>*代码*</code><!--EndFragment-->');
    const escsBeforeCommit = Array.from(v.querySelectorAll('.mf-escape')).map(el => el.textContent);
    const codeEscapes = v.querySelectorAll('code .mf-escape').length;
    // Immediately touch the first pasted '*' BEFORE commit -> muted '\' must reveal right away!
    const firstStarEsc = v.querySelector('.mf-escape');
    const r = document.createRange(); r.setStart(firstStarEsc.firstChild, 1); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const revealedBackslash = v.querySelector('.mf-delimiter-escape')?.textContent || '';
    a.editor.commit(false);
    const inlineMd = a.doc.serialize().trim();

    // 2. Multi-block rich HTML paste with line-start # and -
    await a.openText('', 'audit14-block.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    fireHtmlPaste(v, '# 非标题 与 *星*\n- 非列表',
      '<!--StartFragment--><p># 非标题 与 <strong>粗</strong> *星*</p><p>- 非列表</p><!--EndFragment-->');
    const blockEscs = Array.from(v.querySelectorAll('.mf-escape')).map(el => el.textContent);
    a.editor.commit(false);
    const blockMd = a.doc.serialize().trim();
    await a.openText(blockMd + '\n', 'audit14-block-reopen.md', null);
    const reopenTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);

    return { escsBeforeCommit, codeEscapes, revealedBackslash, inlineMd, blockEscs, blockMd, reopenTypes };
  });
  rec('Audit #14: pasting web rich HTML immediately wraps syntax chars in .mf-escape and reveals muted \\ before commit',
    htmlPasteEscRes.escsBeforeCommit.join(',') === '*,*,<' &&
    htmlPasteEscRes.codeEscapes === 0 &&
    htmlPasteEscRes.revealedBackslash === '\\' &&
    htmlPasteEscRes.inlineMd === '前文**粗体** 与 \\*非斜体\\* 和 \\<div> 以及 `*代码*`' &&
    htmlPasteEscRes.blockEscs.join(',') === '#,*,*,-' &&
    htmlPasteEscRes.blockMd === '\\# 非标题 与 **粗** \\*星\\*\n\n\\- 非列表' &&
    htmlPasteEscRes.reopenTypes.every(t => t === 'paragraph'),
    htmlPasteEscRes);

  // ============================================================================
  // Suite 20: Copy-Paste Improvements (Points 1–5)
  // ============================================================================

  // 20a (Point 1): Single-block copy carries lossless inline Markdown channel while keeping external text/html clean
  const inlineCopyRes = await call(async () => {
    const a = window.__app;
    await a.openText('前<!-- 注 --><span style="color:rgb(220, 38, 38)">红字</span>&nbsp;__粗__ $x^2$ 后\n\n目标甲乙\n', 'cp1-inline.md', null);
    a.editor.enter(0, { atStart: true });
    const v0 = a.editor.activeView();
    const p0 = v0.querySelector('p');
    const comm = p0.querySelector('.mf-comment');
    const math = p0.querySelector('.katex, .mf-math-inline');
    const r = document.createRange();
    r.setStartBefore(comm);
    r.setEndAfter(math);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const captured = {};
    const copyEv = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(copyEv, 'clipboardData', {
      value: { setData: (k, val) => { captured[k] = val; } }
    });
    document.dispatchEvent(copyEv);

    // Paste into paragraph 2 between 甲 and 乙 using the captured clipboard channels
    a.editor.enter(2, { atStart: true });
    const v2 = a.editor.activeView();
    const t2 = Array.from(v2.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('目标甲乙'));
    const r2 = document.createRange(); r2.setStart(t2, t2.nodeValue.indexOf('乙')); r2.collapse(true);
    s.removeAllRanges(); s.addRange(r2);
    const dt = new DataTransfer();
    Object.keys(captured).forEach(k => dt.setData(k, captured[k]));
    v2.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const liveHasComment = !!v2.querySelector('.mf-comment');
    const liveHasSpanColor = v2.querySelector('span[data-mf-raw-open]') ? getComputedStyle(v2.querySelector('span[data-mf-raw-open]')).color : '';
    const liveHasEntity = !!v2.querySelector('.mf-entity-space');
    const liveHasMath = !!v2.querySelector('.katex, .mf-math-inline');
    a.editor.commit(false);
    const p2Blk = a.blocks.find(b => b.type === 'paragraph' && MF.blockText(a.li, b).includes('目标甲'));
    const p2Md = p2Blk ? MF.blockText(a.li, p2Blk).trim() : '';
    return {
      extPlain: captured['text/plain'] || '',
      extHtml: captured['text/html'] || '',
      inlineCh: captured['application/x-timaeus-inline-markdown'] || '',
      liveHasComment, liveHasSpanColor, liveHasEntity, liveHasMath, p2Md
    };
  });
  rec('Copy-Paste #1: single-block copy keeps external clipboard clean while lossless-restoring comments, HTML attrs, entities, __bold__, and math internally',
    !inlineCopyRes.extPlain.includes('<!--') && !inlineCopyRes.extHtml.includes('mf-entity') && !inlineCopyRes.extHtml.includes('mf-comment') &&
    inlineCopyRes.inlineCh === '<!-- 注 --><span style="color:rgb(220, 38, 38)">红字</span>&nbsp;__粗__ $x^2$' &&
    inlineCopyRes.liveHasComment && inlineCopyRes.liveHasSpanColor === 'rgb(220, 38, 38)' &&
    inlineCopyRes.liveHasEntity && inlineCopyRes.liveHasMath &&
    inlineCopyRes.p2Md === '目标甲<!-- 注 --><span style="color:rgb(220, 38, 38)">红字</span>&nbsp;__粗__ $x^2$乙',
    inlineCopyRes);

  // 20b (Point 2): pasteAsPlainText obeys all container guards (comment, delimiter, frontmatter) and ctxPaste uses native Electron paste
  const guardedPlainRes = await call(async () => {
    const a = window.__app;
    // 1. Comment body guard via pasteAsPlainText
    await a.openText('<!-- 原注 -->\n', 'cp2-comm.md', null);
    a.editor.enter(0, { atStart: true });
    let v = a.editor.activeView();
    a.editor.expandComment(v.querySelector('.mf-comment'));
    const body = v.querySelector('.mf-comment-body');
    let r = document.createRange(); r.setStart(body.firstChild, body.firstChild.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    await a.pasteAsPlainText('A-->B');
    a.editor.commit(false);
    const commMd = a.doc.serialize().trim();

    // 2. Link URL delimiter guard via pasteAsPlainText
    await a.openText('[链](https://old.test)\n', 'cp2-delim.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    const link = v.querySelector('a.mf-link');
    r = document.createRange(); r.setStart(link.firstChild, 0); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const urlSp = v.querySelector('.mf-delimiter-url');
    r = document.createRange(); r.selectNodeContents(urlSp); s.removeAllRanges(); s.addRange(r);
    await a.pasteAsPlainText('https://new.test/x\ny');
    a.editor.commit(false);
    const delimMd = a.doc.serialize().trim();

    // 3. Contained frontmatter guard via pasteAsPlainText
    await a.openText('---\ntitle: a\n---\n\n正文\n', 'cp2-fm.md', null);
    a.editor.enter(0, { atStart: true });
    const ta = a.virt.nodes.get(0).querySelector('textarea.mf-src');
    ta.setSelectionRange(12, 12);
    await a.pasteAsPlainText('\n---\nkey: 1');
    a.editor.commit(false);
    const fmMd = a.doc.serialize();
    const fmBlocks = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);

    // 4. ctxPaste invokes PF.paste in Electron
    let nativePasteCalled = false;
    const origPaste = PF.paste;
    PF.paste = async () => { nativePasteCalled = true; return true; };
    await a.action('ctxPaste');
    PF.paste = origPaste;

    return { commMd, delimMd, fmMd, fmBlocks, nativePasteCalled };
  });
  rec('Copy-Paste #2: pasteAsPlainText enforces comment/delimiter/frontmatter guards and ctxPaste uses unified native paste',
    guardedPlainRes.commMd === '<!-- 原注 A-- >B-->' &&
    guardedPlainRes.delimMd === '[链](https://new.test/xy)' &&
    guardedPlainRes.fmBlocks.join(',') === 'frontmatter,paragraph' &&
    guardedPlainRes.fmMd.includes('    ---\nkey: 1') &&
    guardedPlainRes.nativePasteCalled,
    guardedPlainRes);

  // 20c (Point 3): Explicit pasteAsMarkdown renders multi-block & inline Markdown, stays safe in table cells, and has menu entries
  const pasteMdRes = await call(async () => {
    const a = window.__app;
    // 1. Multi-block Markdown paste
    await a.openText('', 'cp3-blocks.md', null);
    a.editor.enter(0, { atStart: true });
    await a.pasteAsMarkdown('## 粘贴标题\n\n- 项一\n- 项二');
    const blockTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const blockMd = a.readDraft().trim();

    // 2. Single-line inline Markdown paste stays inline without splitting paragraph
    await a.openText('前文后文\n', 'cp3-inline.md', null);
    a.editor.enter(0, { atStart: true });
    const v = a.editor.activeView();
    const t = Array.from(v.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('前文后文'));
    let r = document.createRange(); r.setStart(t, t.nodeValue.indexOf('后')); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    await a.pasteAsMarkdown('**重点** 与 [链](https://a.test)');
    a.editor.commit(false);
    const inlineTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const inlineMd = a.readDraft().trim();

    // 3. Table cell Markdown paste keeps table intact
    await a.openText('| 列1 | 列2 |\n| --- | --- |\n| 甲 | 乙 |\n', 'cp3-table.md', null);
    a.editor.enter(0, { atStart: true });
    const tv = a.editor.activeView();
    const td = tv.querySelector('tbody td');
    r = document.createRange(); r.setStart(td.firstChild, td.firstChild.nodeValue.length); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
    await a.pasteAsMarkdown(' **粗**\n\n- 列表');
    a.editor.commit(false);
    const tableTypes = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const tableMd = a.readDraft().trim();

    const hasCtxBtn = !!document.querySelector('#ctx-menu [data-act="pasteMarkdown"]');
    return { blockTypes, blockMd, inlineTypes, inlineMd, tableTypes, tableMd, hasCtxBtn };
  });
  rec('Copy-Paste #3: explicit pasteAsMarkdown parses block & inline Markdown cleanly, stays safe in tables, and exposes menu entry',
    pasteMdRes.blockTypes.join(',') === 'heading,list' &&
    pasteMdRes.blockMd === '## 粘贴标题\n\n- 项一\n- 项二' &&
    pasteMdRes.inlineTypes.join(',') === 'paragraph' &&
    pasteMdRes.inlineMd === '前文**重点** 与 [链](https://a.test)后文' &&
    pasteMdRes.tableTypes.length === 1 && pasteMdRes.tableTypes[0] === 'table' &&
    pasteMdRes.tableMd.includes('**粗**') && pasteMdRes.hasCtxBtn,
    pasteMdRes);

  // 20d (Point 4): Pasting external block text/html inside a table cell flattens blocks and keeps table intact
  const tableHtmlPasteRes = await call(async () => {
    const a = window.__app;
    await a.openText('| 列1 | 列2 |\n| --- | --- |\n| 甲 | 乙 |\n', 'cp4-table-html.md', null);
    a.editor.enter(0, { atStart: true });
    const tv = a.editor.activeView();
    const td = tv.querySelector('tbody td');
    const r = document.createRange(); r.setStart(td.firstChild, td.firstChild.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const dt = new DataTransfer();
    dt.setData('text/plain', '大标题\n段1 粗\n列表项\n嵌套表');
    dt.setData('text/html', '<h2>大标题</h2><p>段1 <strong>粗</strong></p><ul><li>列表项</li></ul><table><tr><td>嵌套表</td></tr></table>');
    tv.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const nestedTables = tv.querySelectorAll('table table').length;
    const nestedBlocks = td.querySelectorAll('h2,p,ul,li,table').length;
    a.editor.commit(false);
    const types = a.blocks.filter(b => b.type !== 'blank').map(b => b.type);
    const md = a.readDraft().trim();
    return { nestedTables, nestedBlocks, types, md };
  });
  rec('Copy-Paste #4: external block text/html pasted into a table cell flattens safely without nesting blocks or shattering table',
    tableHtmlPasteRes.nestedTables === 0 && tableHtmlPasteRes.nestedBlocks === 0 &&
    tableHtmlPasteRes.types.length === 1 && tableHtmlPasteRes.types[0] === 'table' &&
    tableHtmlPasteRes.md.includes('**粗**') && tableHtmlPasteRes.md.includes('嵌套表'),
    tableHtmlPasteRes);

  // 20e (Point 5): Preferences toggle #set-smart-paste-spaces controls Western auto-spacing, while digits & URLs stay exempt
  const smartSpacePrefRes = await call(async () => {
    const a = window.__app;
    function firePaste(el, plain, html) {
      const dt = new DataTransfer();
      if (plain != null) dt.setData('text/plain', plain);
      if (html != null) dt.setData('text/html', html);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    const cb = document.getElementById('set-smart-paste-spaces');
    const defaultChecked = !!(cb && cb.checked && a.settings.smartPasteSpaces === true);

    // Enabled: words spaced, digits NOT spaced, URL path NOT spaced
    await a.openText('hellotest\n', 'cp5-on-word.md', null);
    a.editor.enter(0, { caretOffset: 5 });
    firePaste(a.editor.activeView(), 'world', null);
    const onWord = a.readDraft().trim();

    await a.openText('202\n', 'cp5-on-digit.md', null);
    a.editor.enter(0, { caretOffset: 3 });
    firePaste(a.editor.activeView(), '6', null);
    const onDigit = a.readDraft().trim();

    await a.openText('https://example.com/foo\n', 'cp5-on-url.md', null);
    a.editor.enter(0, { caretOffset: 23 });
    firePaste(a.editor.activeView(), 'bar', null);
    const onUrl = a.readDraft().trim();

    // Toggle OFF via Preferences checkbox
    cb.click();
    const offFlag = a.settings.smartPasteSpaces === false && !cb.checked;

    await a.openText('hellotest\n', 'cp5-off-plain.md', null);
    a.editor.enter(0, { caretOffset: 5 });
    firePaste(a.editor.activeView(), 'world', null);
    const offPlain = a.readDraft().trim();

    await a.openText('hellotest\n', 'cp5-off-html.md', null);
    a.editor.enter(0, { caretOffset: 5 });
    firePaste(a.editor.activeView(), 'world', '<!--StartFragment--><strong>world</strong><!--EndFragment-->');
    const offHtml = a.readDraft().trim();

    // Restore back to default ON
    cb.click();
    const restoredOn = a.settings.smartPasteSpaces === true && cb.checked;
    return { defaultChecked, onWord, onDigit, onUrl, offFlag, offPlain, offHtml, restoredOn };
  });
  rec('Copy-Paste #5: Preferences smartPasteSpaces toggle disables/enables Western auto-spacing while exempting digits and URLs',
    smartSpacePrefRes.defaultChecked &&
    smartSpacePrefRes.onWord === 'hello world test' &&
    smartSpacePrefRes.onDigit === '2026' &&
    smartSpacePrefRes.onUrl === 'https://example.com/foobar' &&
    smartSpacePrefRes.offFlag &&
    smartSpacePrefRes.offPlain === 'helloworldtest' &&
    smartSpacePrefRes.offHtml === 'hello**world**test' &&
    smartSpacePrefRes.restoredOn,
    smartSpacePrefRes);

  // 20f (Point 6 - Plan C): Pasting a URL over selected text replaces it literally instead of auto-wrapping into [text](url)
  const urlReplaceRes = await call(async () => {
    const a = window.__app;
    function firePlainPaste(el, plain) {
      const dt = new DataTransfer();
      dt.setData('text/plain', plain);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    await a.openText('请查阅官方文档\n', 'cp6-url-replace.md', null);
    a.editor.enter(0, { atStart: true });
    let v = a.editor.activeView();
    let tn = Array.from(v.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('官方文档'));
    let r = document.createRange();
    r.setStart(tn, tn.nodeValue.indexOf('官方文档'));
    r.setEnd(tn, tn.nodeValue.indexOf('官方文档') + 4);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    firePlainPaste(v, 'https://example.com/docs');
    const linksBeforeCommit = v.querySelectorAll('a.mf-link').length;
    a.editor.commit(false);
    const zhMd = a.doc.serialize().trim();

    await a.openText('see old here\n', 'cp6-url-en.md', null);
    a.editor.enter(0, { atStart: true });
    v = a.editor.activeView();
    tn = Array.from(v.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('old'));
    r = document.createRange();
    r.setStart(tn, tn.nodeValue.indexOf('old'));
    r.setEnd(tn, tn.nodeValue.indexOf('old') + 3);
    s.removeAllRanges(); s.addRange(r);
    firePlainPaste(v, 'https://example.com');
    a.editor.commit(false);
    const enMd = a.doc.serialize().trim();

    return { linksBeforeCommit, zhMd, enMd };
  });
  rec('Copy-Paste #6: pasting a URL over selected text replaces it literally instead of auto-wrapping into a Markdown link',
    urlReplaceRes.linksBeforeCommit === 0 &&
    urlReplaceRes.zhMd === '请查阅https://example.com/docs' &&
    urlReplaceRes.enMd === 'see https://example.com here',
    urlReplaceRes);

  // ============================================================================
  // 21. Collapsible HTML Comments (Standalone + Inline: collapsed by default,
  //     click to expand, toggle/caret-leave/commit to collapse, clean peek & Find)
  // ============================================================================

  // 21a. Standalone multi-line & inline comments start collapsed, keep compact height, and stay collapsed while editing nearby prose
  const collapsedInitRes = await call(async () => {
    const a = window.__app;
    await a.openText([
      '<!-- 第一行',
      '第二行',
      '第三行',
      '第四行 -->',
      '',
      '前文<!-- 行内注释 -->后文',
      '',
      '<!-- 行首注释 -->紧跟正文',
      '',
      '<!---->',
      ''
    ].join('\n'), 'collapsible-comments-init.md', null);
    const proseFontSize = parseFloat(getComputedStyle(a.dom.content.querySelector('.mf-block-paragraph p')).fontSize);
    const comments = Array.from(a.dom.content.querySelectorAll('.mf-comment'));
    const states = comments.map(c => {
      const o = c.querySelector('.mf-comment-open');
      const b = c.querySelector('.mf-comment-body');
      const cl = c.querySelector('.mf-comment-close');
      const cs = getComputedStyle(c);
      const rect = c.getBoundingClientRect();
      return {
        expanded: c.classList.contains('mf-comment-expanded'),
        ce: c.getAttribute('contenteditable'),
        hasSummary: cs.borderStyle === 'none' && cs.fontStyle === 'normal' &&
          getComputedStyle(c,'::before').maskImage.includes('#comment-mark') &&
          cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          parseFloat(cs.fontSize) < proseFontSize,
        delimsHidden: !!(o && cl && getComputedStyle(o).display === 'none' && getComputedStyle(cl).display === 'none'),
        preview: c.getAttribute('data-mf-preview') || '',
        bodyDisplay: b ? getComputedStyle(b).display : '',
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        emptyAttr: c.getAttribute('data-mf-comment-empty') || ''
      };
    });
    // Entering and typing in paragraph around inline comment must NOT expand it!
    const pIdx = a.blocks.findIndex(b => b.type === 'paragraph' && MF.blockText(a.li, b).includes('前文'));
    a.editor.enter(pIdx, { atStart: true });
    document.execCommand('insertText', false, '新增');
    const inlineStillCollapsed = !a.editor.activeView().querySelector('.mf-comment').classList.contains('mf-comment-expanded');
    a.editor.commit(false);
    const pMdAfterProseEdit = MF.blockText(a.li, a.blocks[pIdx]).trim();
    return { count: comments.length, states, inlineStillCollapsed, pMdAfterProseEdit };
  });
  rec('Collapsible Comments #1: collapsed comments hide delimiters, show an upright summary and a comment icon, and stay collapsed during adjacent prose edits',
    collapsedInitRes.count === 4 &&
    collapsedInitRes.states.every(st => !st.expanded && st.ce === 'false' && st.hasSummary && st.delimsHidden && st.bodyDisplay === 'none' && st.w >= 12 && st.h > 10 && st.h < 42) &&
    collapsedInitRes.states[0].preview === '第一行…' &&
    collapsedInitRes.states[1].preview === '行内注释' &&
    collapsedInitRes.states[3].emptyAttr === '1' && collapsedInitRes.states[3].preview === '' &&
    collapsedInitRes.inlineStillCollapsed &&
    collapsedInitRes.pMdAfterProseEdit === '新增前文<!-- 行内注释 -->后文',
    collapsedInitRes);

  // 21b. Real mouse click expands standalone multi-line comment (growing height), peek+collapse keeps doc clean, editing + toggle collapses back with edits preserved
  await call(async () => {
    const a = window.__app;
    await a.openText('<!-- 第一行\n第二行\n第三行\n第四行 -->\n\n下方正文\n', 'collapsible-standalone.md', null);
  });
  const standaloneBeforeClick = await call(() => {
    const a = window.__app;
    const c = a.virt.nodes.get(0).querySelector('.mf-comment');
    const p = a.virt.nodes.get(2).querySelector('p');
    const r = c.getBoundingClientRect();
    const cs = getComputedStyle(c);
    return {
      h: Math.round(r.height),
      fontSize: parseFloat(cs.fontSize),
      proseFontSize: p ? parseFloat(getComputedStyle(p).fontSize) : 16,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2)
    };
  });
  await sendMouseClick(standaloneBeforeClick.x, standaloneBeforeClick.y);
  const standaloneAfterClick = await call(() => {
    const a = window.__app;
    const c = a.editor.activeView().querySelector('.mf-comment');
    const o = c.querySelector('.mf-comment-open');
    const b = c.querySelector('.mf-comment-body');
    const cl = c.querySelector('.mf-comment-close');
    const tog = c.querySelector('.mf-comment-toggle');
    const r = c.getBoundingClientRect();
    const clr = cl ? cl.getBoundingClientRect() : null;
    const tr = tog ? tog.getBoundingClientRect() : null;
    const togStyle = tog ? getComputedStyle(tog) : null;
    const bodyStyle = b ? getComputedStyle(b) : null;
    const cStyle = getComputedStyle(c);
    const sel = window.getSelection();
    return {
      expanded: c.classList.contains('mf-comment-expanded'),
      ce: c.getAttribute('contenteditable'),
      delimsVisible: !!(o && cl && getComputedStyle(o).display !== 'none' && getComputedStyle(cl).display !== 'none'),
      bodyDisplay: bodyStyle ? bodyStyle.display : '',
      bodyFontSize: bodyStyle ? parseFloat(bodyStyle.fontSize) : 0,
      expandedPanel: cStyle.borderStyle === 'solid' && cStyle.backgroundColor !== 'rgba(0, 0, 0, 0)',
      toggleInsideBetweenBodyAndClose: !!(tog && b && cl && b.nextSibling === tog && tog.nextSibling === cl && tr && clr && tr.right <= clr.left + 2),
      toggleMinimalIcon: !!(tog && tog.textContent === '' && tr && tr.width > 8 && tr.width < 28 && togStyle && togStyle.borderTopWidth === '0px'),
      h: Math.round(r.height),
      caretInComment: !!(sel && sel.rangeCount && c.contains(sel.anchorNode)),
      dirtyOnPeek: a.editor.changed || a.dirty,
      tx: tr ? Math.round(tr.left + tr.width / 2) : -1,
      ty: tr ? Math.round(tr.top + tr.height / 2) : -1
    };
  });
  // Peek and collapse via toggle button without editing -> must stay clean!
  await sendMouseClick(standaloneAfterClick.tx, standaloneAfterClick.ty);
  const standaloneAfterPeekCollapse = await call(() => {
    const a = window.__app;
    const c = a.virt.nodes.get(0).querySelector('.mf-comment');
    const r = c.getBoundingClientRect();
    return {
      expanded: c.classList.contains('mf-comment-expanded'),
      ce: c.getAttribute('contenteditable'),
      h: Math.round(r.height),
      dirtyAfterPeekCollapse: a.editor.changed || a.dirty,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2)
    };
  });
  // Click to expand again, type inside body, undo/redo, then collapse via toggle!
  await sendMouseClick(standaloneAfterPeekCollapse.x, standaloneAfterPeekCollapse.y);
  await sendChars('已改');
  const standaloneEdited = await call(() => {
    const a = window.__app;
    const c = a.editor.activeView().querySelector('.mf-comment');
    const tog = c.querySelector('.mf-comment-toggle');
    const tr = tog.getBoundingClientRect();
    return {
      tx: Math.round(tr.left + tr.width / 2),
      ty: Math.round(tr.top + tr.height / 2)
    };
  });
  await sendMouseClick(standaloneEdited.tx, standaloneEdited.ty);
  const standaloneFinal = await call(() => {
    const a = window.__app;
    const collapsedBeforeCommit = !a.editor.activeView().querySelector('.mf-comment').classList.contains('mf-comment-expanded');
    a.editor.commit(false);
    const collapsedAfterCommit = !a.virt.nodes.get(0).querySelector('.mf-comment').classList.contains('mf-comment-expanded');
    return { collapsedBeforeCommit, collapsedAfterCommit, md: a.readDraft() };
  });
  rec('Collapsible Comments #2: real click expands comment into outlined annotation panel with muted editable delimiters, recessed body size, clean peek, and toggle collapse preserving edits',
    standaloneAfterClick.expanded && standaloneAfterClick.ce === null &&
    standaloneAfterClick.delimsVisible && standaloneAfterClick.bodyDisplay !== 'none' &&
    standaloneBeforeClick.fontSize < standaloneBeforeClick.proseFontSize &&
    standaloneAfterClick.bodyFontSize < standaloneBeforeClick.proseFontSize &&
    standaloneAfterClick.expandedPanel &&
    standaloneAfterClick.toggleInsideBetweenBodyAndClose &&
    standaloneAfterClick.toggleMinimalIcon &&
    standaloneAfterClick.h > standaloneBeforeClick.h * 2 &&
    standaloneAfterClick.caretInComment && !standaloneAfterClick.dirtyOnPeek &&
    !standaloneAfterPeekCollapse.expanded && standaloneAfterPeekCollapse.ce === 'false' &&
    standaloneAfterPeekCollapse.h < 42 && !standaloneAfterPeekCollapse.dirtyAfterPeekCollapse &&
    standaloneFinal.collapsedBeforeCommit && standaloneFinal.collapsedAfterCommit &&
    standaloneFinal.md === '<!-- 第一行\n第二行\n第三行\n第四行 已改-->\n\n下方正文\n',
    { standaloneBeforeClick, standaloneAfterClick, standaloneAfterPeekCollapse, standaloneFinal });

  // 21c. Inline comment click-to-expand, edit, and auto-collapse when clicking back into surrounding prose
  await call(async () => {
    const a = window.__app;
    await a.openText('前文<!-- 甲注 -->后文\n', 'collapsible-inline.md', null);
  });
  const inlineCoords = await call(() => {
    const c = window.__app.virt.nodes.get(0).querySelector('.mf-comment');
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await sendMouseClick(inlineCoords.x, inlineCoords.y);
  await sendChars('更新');
  const inlineAfterEdit = await call(() => {
    const a = window.__app;
    const v = a.editor.activeView();
    const c = v.querySelector('.mf-comment');
    const expanded = c.classList.contains('mf-comment-expanded');
    // Move caret back into trailing prose '后文' -> should auto-collapse the inline comment immediately!
    const tailText = Array.from(v.querySelector('p').childNodes).find(n => n.nodeType === 3 && n.nodeValue.includes('后文'));
    const r = document.createRange(); r.setStart(tailText, tailText.nodeValue.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    a.editor.updateContext();
    const autoCollapsed = !c.classList.contains('mf-comment-expanded') && c.getAttribute('contenteditable') === 'false';
    const noNativeTitle = !c.hasAttribute('title') && (c.getAttribute('aria-label') || '').includes('HTML 注释');
    // Undo inside block should restore previous comment text and expand comment since caret returns inside it
    a.editor.applyDraftHistory('undo');
    const expandedOnUndo = v.querySelector('.mf-comment').classList.contains('mf-comment-expanded');
    const mdAfterUndo = MF.viewToMarkdown(v, a.editor.ui.getRenderOpts()).trim();
    a.editor.applyDraftHistory('redo');
    a.editor.commit(false);
    const mdFinal = a.doc.serialize().trim();
    return { expanded, autoCollapsed, noNativeTitle, expandedOnUndo, mdAfterUndo, mdFinal };
  });
  rec('Collapsible Comments #3: inline comment expands on click, auto-collapses when caret moves to prose, and integrates cleanly with Undo/Redo',
    inlineAfterEdit.expanded && inlineAfterEdit.autoCollapsed &&
    inlineAfterEdit.noNativeTitle &&
    inlineAfterEdit.expandedOnUndo && inlineAfterEdit.mdAfterUndo === '前文<!-- 甲注 -->后文' &&
    inlineAfterEdit.mdFinal === '前文<!-- 甲注 更新-->后文',
    inlineAfterEdit);

  // 21d. Find jumping to a match inside a collapsed comment auto-expands it and collapses back when Find closes
  const findCommentRes = await call(async () => {
    const a = window.__app;
    await a.openText('正文段\n\n<!-- 秘密关键词 -->\n', 'collapsible-find.md', null);
    const c0 = () => a.virt.nodes.get(2)?.querySelector('.mf-comment');
    const beforeFind = c0() ? c0().classList.contains('mf-comment-expanded') : null;
    a.finder.open(false);
    a.dom.findInput.value = '秘密关键词';
    a.finder.runFind('秘密关键词', { jump: true, sync: true });
    const duringFind = c0() ? c0().classList.contains('mf-comment-expanded') : null;
    a.finder.close();
    const afterClose = c0() ? c0().classList.contains('mf-comment-expanded') : null;
    return { beforeFind, duringFind, afterClose };
  });
  rec('Collapsible Comments #4: Find auto-expands collapsed HTML comment for active match and collapses back on close',
    findCommentRes.beforeFind === false && findCommentRes.duringFind === true && findCommentRes.afterClose === false,
    findCommentRes);

  // 21e. Hovering collapsed/expanded comments displays a sleek single-line side floating hint identifying HTML comment & expand/collapse action
  const commentHoverTipRes = await call(async () => {
    const a = window.__app;
    await a.openText('前文<!-- 单行注 -->后文\n\n<!-- 第一行\n第二行\n第三行 -->\n\n<!---->\n', 'collapsible-hover-tip.md', null);
    const tip = document.getElementById('comment-hover-tip');
    const comments = Array.from(a.dom.content.querySelectorAll('.mf-comment'));
    function probeHover(el) {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const tr = tip.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const shown = tip.classList.contains('show');
      const text = tip.textContent.trim();
      const sideGap = Math.round(tr.left - er.right);
      const singleLine = tr.height > 12 && tr.height < 32;
      const verticallyAligned = Math.abs((tr.top + tr.height / 2) - (er.top + er.height / 2)) < 4;
      el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      const hiddenAfterOut = !tip.classList.contains('show');
      return { shown, text, sideGap, singleLine, verticallyAligned, hiddenAfterOut };
    }
    const inlineHover = probeHover(comments[0]);
    const multiHover = probeHover(comments[1]);
    const emptyHover = probeHover(comments[2]);

    // Expand comment 0 and hover its collapse toggle -> should show collapse hint
    a.editor.enter(0, { atStart: true });
    const liveC0 = a.editor.activeView().querySelector('.mf-comment');
    a.editor.expandComment(liveC0, { focus: true });
    const hiddenOnExpand = !tip.classList.contains('show');
    const toggleHover = probeHover(liveC0.querySelector('.mf-comment-toggle'));

    // Verify ArrowRight/ArrowLeft/Backspace glide cleanly over the internal collapse toggle without deleting it
    const b0 = liveC0.querySelector('.mf-comment-body');
    const cl0 = liveC0.querySelector('.mf-comment-close');
    const s = window.getSelection();
    const r0 = document.createRange(); r0.setStart(b0.firstChild, b0.firstChild.nodeValue.length); r0.collapse(true);
    s.removeAllRanges(); s.addRange(r0);
    a.editor.activeView().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const arrowRightIntoClose = s.anchorNode === cl0.firstChild && s.anchorOffset === 0;
    a.editor.activeView().dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    const toggleSurvivedBs = !!liveC0.querySelector('.mf-comment-toggle');
    const bodyAfterBs = b0.textContent;
    a.editor.commit(false);
    return { inlineHover, multiHover, emptyHover, hiddenOnExpand, toggleHover, arrowRightIntoClose, toggleSurvivedBs, bodyAfterBs };
  });
  rec('Collapsible Comments #5: hovering collapsed comment or internal collapse toggle floats single-line side hint and keys glide safely over internal toggle',
    commentHoverTipRes.inlineHover.shown && commentHoverTipRes.inlineHover.text === 'HTML 注释·点击展开' &&
    commentHoverTipRes.inlineHover.sideGap >= 4 && commentHoverTipRes.inlineHover.singleLine &&
    commentHoverTipRes.inlineHover.verticallyAligned && commentHoverTipRes.inlineHover.hiddenAfterOut &&
    commentHoverTipRes.multiHover.shown && commentHoverTipRes.multiHover.text === 'HTML 注释（3 行）·点击展开' &&
    commentHoverTipRes.emptyHover.shown && commentHoverTipRes.emptyHover.text === '空 HTML 注释·点击展开' &&
    commentHoverTipRes.hiddenOnExpand &&
    commentHoverTipRes.toggleHover.shown && commentHoverTipRes.toggleHover.text === 'HTML 注释·点击收起' &&
    commentHoverTipRes.toggleHover.hiddenAfterOut &&
    commentHoverTipRes.arrowRightIntoClose && commentHoverTipRes.toggleSurvivedBs &&
    commentHoverTipRes.bodyAfterBs === ' 单行注',
    commentHoverTipRes);

  // ============================================================================
  // 22. Regression suite: Scroll stability on Enter/Backspace, non-blue comment
  //     color across themes, and non-stacking heading shortcut delimiters
  // ============================================================================

  // 22a. Enter in tall paragraph & Backspace on empty line (including scrolled into 62vh bottom padding) never jump scrollTop
  await call(async () => {
    const a = window.__app;
    const paras = [];
    for (let i = 0; i < 36; i++) {
      if (i === 10) paras.push(('这是一个很长的多行段落用于验证回车与退格不产生视口跳动。').repeat(18));
      else paras.push('第 ' + i + ' 段正常正文。');
    }
    await a.openText(paras.join('\n\n') + '\n', 'scroll-stability.md', null);
    const sc = a.dom.scroller;
    const tallIdx = a.blocks.findIndex(b => b.type === 'paragraph' && MF.blockText(a.li, b).length > 300);
    a.virt.scrollToIndex(tallIdx, 'start');
    await new Promise(r => setTimeout(r, 40));
    sc.scrollTop = Math.max(0, a.virt.topOffset() + a.virt.topOf(tallIdx) - 320);
    a.virt.render(true, true);
    await new Promise(r => setTimeout(r, 40));
    a.editor.enter(tallIdx, { caretOffset: 15 });
    window.__scrollCheck = { beforeTallEnter: Math.round(sc.scrollTop) };
  });
  await sendKey('Return');
  const tallScrollRes = await call(() => {
    const sc = window.__app.dom.scroller;
    return { before: window.__scrollCheck.beforeTallEnter, afterEnter: Math.round(sc.scrollTop) };
  });
  await sendKey('Backspace');
  const tallScrollAfterBs = await call(async () => {
    const a = window.__app, sc = a.dom.scroller;
    const afterBs = Math.round(sc.scrollTop);
    // Now scroll all the way down into #write's 62vh bottom padding on a trailing empty line and press Backspace
    a.editor.commit(false);
    const paras = [];
    for (let i = 0; i < 28; i++) paras.push('第 ' + i + ' 段短正文。');
    await a.openText(paras.join('\n\n') + '\n\n\n', 'bottom-pad-bs.md', null);
    sc.scrollTop = sc.scrollHeight;
    a.virt.render(true, true);
    await new Promise(r => setTimeout(r, 40));
    let lastIdx = a.blocks.length - 1;
    while (lastIdx > 0 && a.blocks[lastIdx].type === 'blank') lastIdx--;
    a.editor.enter(lastIdx, { atStart: true });
    sc.scrollTop = sc.scrollHeight;
    await new Promise(r => setTimeout(r, 40));
    const sr = sc.getBoundingClientRect();
    const preRect = a.virt.getMountedElement(lastIdx).getBoundingClientRect();
    window.__bottomCheck = { stBefore: Math.round(sc.scrollTop), relTopBefore: Math.round(preRect.top - sr.top) };
    return { afterBs };
  });
  await sendKey('Backspace');
  const bottomBsRes = await call(() => {
    const a = window.__app, sc = a.dom.scroller, sr = sc.getBoundingClientRect();
    const curEl = a.virt.getMountedElement(a.editor.editing);
    const curRect = curEl ? curEl.getBoundingClientRect() : null;
    const stAfter = Math.round(sc.scrollTop);
    return {
      stBefore: window.__bottomCheck.stBefore,
      stAfter,
      deltaSt: stAfter - window.__bottomCheck.stBefore,
      relTopBefore: window.__bottomCheck.relTopBefore,
      relTopAfter: curRect ? Math.round(curRect.top - sr.top) : null
    };
  });
  rec('Scroll stability: Enter in tall paragraph and Backspace in 62vh bottom padding never jump the viewport',
    tallScrollRes.afterEnter === tallScrollRes.before &&
    tallScrollAfterBs.afterBs === tallScrollRes.before &&
    Math.abs(bottomBsRes.deltaSt) <= 60 &&
    Math.abs(bottomBsRes.relTopAfter - bottomBsRes.relTopBefore) <= 4,
    { tallScrollRes, tallScrollAfterBs, bottomBsRes });

  // 22b. HTML comment color is distinct from hyperlink color across built-in themes and no longer blue in light/dark
  const commentColorRes = await call(async () => {
    const a = window.__app;
    const prevTheme = a.settings.theme;
    await a.openText('<!-- 注释 --> [链接](https://example.com) 正文\n', 'comment-color.md', null);
    const parseRgb = c => {
      const ms = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(c || '');
      if (ms) return [parseFloat(ms[1]), parseFloat(ms[2]), parseFloat(ms[3])];
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
      return m ? [+m[1] / 255, +m[2] / 255, +m[3] / 255] : null;
    };
    const themes = [...document.querySelectorAll('#theme-grid button')].map(b => b.dataset.themeValue);
    const checks = {};
    for (const t of themes) {
      a.applyTheme(t);
      const body = a.dom.content.querySelector('.mf-comment-body');
      const link = a.dom.content.querySelector('a.mf-link');
      const delim = a.dom.content.querySelector('.mf-comment-delim');
      const bc = getComputedStyle(body).color;
      const lc = getComputedStyle(link).color;
      const dc = getComputedStyle(delim).color;
      const rgb = parseRgb(bc);
      checks[t] = { bc, lc, distinctFromLink: bc !== lc, distinctFromDelim: bc !== dc, notBlue: rgb ? rgb[2] <= Math.max(rgb[0], rgb[1]) : false };
    }
    a.applyTheme(prevTheme);
    return checks;
  });
  rec('HTML comment color avoids blue link collision across every built-in paper',
    Object.keys(commentColorRes).length === 14 && Object.values(commentColorRes).every(c => c.distinctFromLink && c.distinctFromDelim && c.notBlue),
    commentColorRes);

  // 22c. Heading level shortcuts (Ctrl+1..6 / Ctrl+0) transition delimiters cleanly (# -> ## -> ### -> none) with zero stacking + Undo/Redo
  const headingShortcutRes = await call(async () => {
    const a = window.__app;
    await a.openText('# 标题文字\n', 'heading-shortcuts.md', null);
    a.editor.enter(0, { caretOffset: 2 });
    const v = a.editor.activeView();
    const probe = () => {
      const h = v.firstElementChild;
      const delims = Array.from(v.querySelectorAll('.mf-delimiter'));
      const sel = window.getSelection();
      const caretInText = sel && sel.rangeCount && sel.anchorNode.nodeType === 3 ? sel.anchorOffset : -1;
      return {
        tag: h ? h.tagName : '',
        delimCount: delims.length,
        delimTexts: delims.map(d => d.textContent),
        fullText: v.textContent.replace(/\u200b/g, ''),
        caretInText,
        md: MF.viewToMarkdown(v, a.editor.ui.getRenderOpts()).trim()
      };
    };
    const s0 = probe();
    a.fmt('h2');
    const s1 = probe();
    a.fmt('h3');
    const s2 = probe();
    a.fmt('h3'); // toggle back to paragraph
    const s3 = probe();
    a.fmt('h1');
    const s4 = probe();

    // Undo / Redo across shortcut transitions
    a.editor.applyDraftHistory('undo');
    const u1 = probe();
    a.editor.applyDraftHistory('undo');
    const u2 = probe();
    a.editor.applyDraftHistory('undo');
    const u3 = probe();
    a.editor.applyDraftHistory('redo');
    const r1 = probe();

    // Shortcut while caret is directly inside the heading's muted delimiter ('# ')
    a.fmt('h1');
    const hDelim = v.querySelector('.mf-delimiter-heading');
    const rd = document.createRange(); rd.setStart(hDelim.firstChild, 1); rd.collapse(true);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rd);
    a.fmt('h4');
    const fromDelim = probe();

    // Heading with inline bold formatting + level shortcut: neither '#' nor '**' stacks!
    a.editor.commit(false);
    await a.openText('# 含**粗体**标题\n', 'heading-bold-shortcut.md', null);
    a.editor.enter(0, { atStart: false });
    const v2 = a.editor.activeView();
    const strong = v2.querySelector('strong');
    const rs = document.createRange(); rs.setStart(strong.firstChild, 1); rs.collapse(true);
    sel.removeAllRanges(); sel.addRange(rs);
    a.editor.updateContext();
    a.fmt('h2');
    a.fmt('h3');
    const nestedDelims = Array.from(v2.querySelectorAll('.mf-delimiter')).map(d => d.textContent);
    const nestedMd = MF.viewToMarkdown(v2, a.editor.ui.getRenderOpts()).trim();
    a.editor.commit(false);
    return { s0, s1, s2, s3, s4, u1, u2, u3, r1, fromDelim, nestedDelims, nestedMd };
  });
  rec('Heading shortcuts cleanly replace heading delimiters (# -> ## -> ### -> <p>) without stacking, preserve caret & Undo/Redo, and work with nested inline delimiters',
    headingShortcutRes.s0.tag === 'H1' && headingShortcutRes.s0.delimCount === 1 && headingShortcutRes.s0.delimTexts[0] === '# ' &&
    headingShortcutRes.s1.tag === 'H2' && headingShortcutRes.s1.delimCount === 1 && headingShortcutRes.s1.delimTexts[0] === '## ' && headingShortcutRes.s1.fullText === '## 标题文字' && headingShortcutRes.s1.caretInText === 2 &&
    headingShortcutRes.s2.tag === 'H3' && headingShortcutRes.s2.delimCount === 1 && headingShortcutRes.s2.delimTexts[0] === '### ' && headingShortcutRes.s2.fullText === '### 标题文字' && headingShortcutRes.s2.caretInText === 2 &&
    headingShortcutRes.s3.tag === 'P' && headingShortcutRes.s3.delimCount === 0 && headingShortcutRes.s3.fullText === '标题文字' && headingShortcutRes.s3.caretInText === 2 &&
    headingShortcutRes.s4.tag === 'H1' && headingShortcutRes.s4.delimCount === 1 && headingShortcutRes.s4.delimTexts[0] === '# ' &&
    headingShortcutRes.u1.tag === 'P' && headingShortcutRes.u1.delimCount === 0 &&
    headingShortcutRes.u2.tag === 'H3' && headingShortcutRes.u2.delimCount === 1 && headingShortcutRes.u2.delimTexts[0] === '### ' &&
    headingShortcutRes.u3.tag === 'H2' && headingShortcutRes.u3.delimCount === 1 && headingShortcutRes.u3.delimTexts[0] === '## ' &&
    headingShortcutRes.r1.tag === 'H3' && headingShortcutRes.r1.delimCount === 1 && headingShortcutRes.r1.delimTexts[0] === '### ' &&
    headingShortcutRes.fromDelim.tag === 'H4' && headingShortcutRes.fromDelim.delimCount === 1 && headingShortcutRes.fromDelim.delimTexts[0] === '#### ' &&
    headingShortcutRes.nestedDelims.join('|') === '### |**|**' && headingShortcutRes.nestedMd === '### 含**粗体**标题',
    headingShortcutRes);
};
