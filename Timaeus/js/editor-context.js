/* Resolve the innermost owner before an outer list/quote can split it. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const pairs = {'(':')','[':']','{':'}','"':'"','（':'）','【':'】','《':'》','「':'」','『':'』','“':'”','‘':'’'};
  const source = '.mf-comment,.mf-inline-html-raw,.mf-raw-delim,.mf-delimiter,.mf-quote-marker';
  const atoms = '.katex,.mf-math-inline,.mf-math,.mf-fnref,.mf-entity,.mf-escape';
  const element = node => node.nodeType === 1 ? node : node.parentElement;
  Editor.prototype.isPairKey = key => Object.hasOwn(pairs,key);

  // Do not walk the view on caret moves. Only formatting needs to look
  // inside a selection, and then only below its common ancestor.
  Editor.prototype.inspectRange = function (range, inspectInside = false) {
    const a = element(range.startContainer), b = element(range.endContainer);
    const crosses = selector => a.closest(selector) !== b.closest(selector);
    const cell = a.closest('td,th');
    const crossCell = cell !== b.closest('td,th');
    const leftAtom = a.closest(atoms), rightAtom = b.closest(atoms);
    const partial = crosses(source) || crosses('pre') || (leftAtom !== rightAtom && !!(
      (leftAtom && global.MF.editContent.hasSide(leftAtom,range.startContainer,range.startOffset,true)) ||
      (rightAtom && global.MF.editContent.hasSide(rightAtom,range.endContainer,range.endOffset,false))));
    const protectedSource = a.closest(source);
    const prose = 'p,h1,h2,h3,h4,h5,h6,td,th';
    const startLine = a.closest(prose), endLine = b.closest(prose);
    const sameLine = startLine === endLine ? startLine : null;
    const code = a.closest('pre,code');
    const literal = code && code.contains(b);
    let objects = !range.collapsed && !!(leftAtom || rightAtom);
    if (inspectInside && !range.collapsed && range.commonAncestorContainer.nodeType === 1) {
      const root = range.commonAncestorContainer;
      for (const obj of root.querySelectorAll(atoms+',img,.mf-comment,.mf-inline-html-raw,code,[data-mf-raw-open]')) {
        if (range.intersectsNode(obj)) { objects = true; break; }
      }
    }
    const sourceLocked = partial || !!protectedSource?.matches(
      '.mf-comment,.mf-inline-html-raw,.mf-raw-delim,.mf-delimiter:not(.mf-delimiter-heading)');
    return {partial, protectedSource, sourceLocked, inPre:!!a.closest('pre'), cell, crossCell, startLine, endLine, sameLine, literal, objects, leftAtom, rightAtom,
      crossOwner: crosses('li,blockquote,.mf-fn-body,td,th,pre')};
  };

  // Commands that generate syntax follow the same switches in every view.
  // Literal typing and pasting source do not pass through this check.
  const optionFor = {
    mark:'mark', strike:'strike', underline:'html', comment:'html', tasklist:'tasks',
    table:'tables', mathinline:'math', mathblock:'math', footnote:'footnotes'
  };
  const optionName = {
    mark:'高亮', strike:'删除线', html:'渲染原始 HTML', tasks:'任务列表',
    tables:'表格', math:'数学公式', footnotes:'脚注'
  };
  Editor.prototype.formatReason = function (kind, state, opts) {
    if (this.composing) return '请先完成输入法组字。';
    const option = optionFor[kind];
    if (option && opts[option] === false) return '请先在 Markdown 语法中启用“'+optionName[option]+'”。';
    if (this.ui.getMode() === 'source') return '';
    if (state.rawWidget && !/^(indent|outdent)$/.test(kind)) return '代码或公式编辑框内请直接编辑源码。';
    if (state.inTable) {
      if (kind === 'codeblock') return '表格内请使用行内代码（</> 按钮或 Ctrl+Shift+反引号）';
      if (/^(paragraph|h[1-6]|indent|outdent|list|olist|tasklist|quote|hr|table|mathblock)$/.test(kind))
        return '表格单元格内请使用行内格式。';
      if (state.crossCell && !/^(bold|italic|underline|strike|code|mark)$/.test(kind))
        return '请在单个单元格中使用此操作。';
    }
    if (state.sourceLocked || state.inPre) return '请先将光标移到正文中。';
    if (state.literal && kind !== 'code' && MF.inline.formats[kind]) return '行内代码中的标记会按原文显示，请先取消行内代码。';
    if (kind === 'indent' && state.canIndent === false) return '请选中有同级前项的连续列表项。';
    if (kind === 'outdent' && state.canOutdent === false) return '请先选中同级的连续列表项。';
    return '';
  };

  Editor.prototype.wrapPunctuation = function (view, sel, key) {
    let range = sel.getRangeAt(0);
    const info = this.inspectRange(range);
    if (info.partial || !info.sameLine || info.crossCell) {
      this.ui.toast('请在同一段或同一单元格内选择完整内容。');
      return true;
    }
    if (info.literal || info.protectedSource) return false;
    if (info.leftAtom && info.leftAtom===info.rightAtom) {
      if (global.MF.editContent.hasSide(info.leftAtom,range.startContainer,range.startOffset,true) ||
          global.MF.editContent.hasSide(info.rightAtom,range.endContainer,range.endOffset,false)) return false;
    }
    const reversed = MF.editContent.selectionReversed(sel,range);
    this.syncRichHistoryCaret(view);
    range = this.stripDelimitersPreservingSelection(view);
    if (!range || range.collapsed || !view.contains(range.commonAncestorContainer)) return true;
    if (info.leftAtom && view.contains(info.leftAtom)) range.setStartBefore(info.leftAtom);
    if (info.rightAtom && view.contains(info.rightAtom)) range.setEndAfter(info.rightAtom);
    function edge(start) {
      const r = range.cloneRange();
      r.collapse(start);
      let el = element(r.startContainer);
      while (el && el !== info.sameLine && el.matches('strong,b,em,i,del,s,u,mark,a,code,[data-mf-raw-open]') &&
          !global.MF.editContent.hasSide(el,r.startContainer,r.startOffset,start)) {
        if (start) r.setStartBefore(el);
        else r.setStartAfter(el);
        r.collapse(true);
        el = el.parentElement;
      }
      return r;
    }
    const left = edge(true), right = edge(false);
    const open = key === '[' ? document.createElement('span') : document.createTextNode(key);
    if (key === '[') { open.className = 'mf-escape'; open.textContent = key; }
    const close = document.createTextNode(pairs[key]);
    right.insertNode(close);
    left.insertNode(open);
    range.setStartAfter(open);
    range.setEndBefore(close);
    const start = [range.startContainer,range.startOffset], end = [range.endContainer,range.endOffset];
    sel.setBaseAndExtent(...(reversed ? end : start),...(reversed ? start : end));
    this.markChanged(global.MF.editSession.STRUCTURAL_HISTORY);
    this.updateContext();
    return true;
  };

  Editor.prototype.scheduleContext = function () {
    if (this._contextScheduled) return;
    this._contextScheduled = true;
    var self = this;
    requestAnimationFrame(function () { self._contextScheduled = false; self.updateContext(); });
  };

  Editor.prototype.tableSelection = function (sel, idx) {
    if (idx < 0 || !sel?.rangeCount) return false;
    if (this.doc.getBlock(idx)?.type === 'table') return true;
    // A quote or list may itself contain a table.
    const node = sel.getRangeAt(0).commonAncestorContainer;
    return !!(node.nodeType === 1 ? node : node.parentElement)?.closest('table.mf-table');
  };

  Editor.prototype.updateContext = function ({preserveRow = true} = {}) {
    // A live IME range can point into an opening marker. Moving that
    // marker between candidate updates would leave preedit text behind.
    if (this.composing) return;
    var formats = {};
    const previous = this._marked?.[0];
    const previousIdx = previous ? this.blockIndexFrom(previous) : -1;
    if (this._marked) {
      for (var m = 0; m < this._marked.length; m++) this._marked[m].classList.remove('mf-inline-context');
    }
    if (previousIdx >= 0) this.viewport.invalidate(previousIdx);
    this._marked = [];
    if (this.editing >= 0 && !this.rich) {
      var rawBlock = this.doc.getBlock(this.editing);
      if (rawBlock && rawBlock.type === 'code') formats.codeblock = true;
      if (rawBlock && rawBlock.type === 'math') formats.mathblock = true;
      formats.rawWidget = !!(formats.codeblock || formats.mathblock);
      formats.canIndent = true;
      formats.canOutdent = true;
      this.updateInlineMarkers(null, []);
      this.ui.updateFormatButtons(formats);
      return;
    }
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) { this.updateInlineMarkers(null, []); this.ui.updateFormatButtons(formats); return; }
    var node = sel.anchorNode;
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    var view = el && el.closest ? el.closest('.mf-view') : null;
    if (!view || !this.viewport.getContent().contains(view)) { this.updateInlineMarkers(null, []); this.ui.updateFormatButtons(formats); return; }

    var marked = this._marked;
    function walk(start) {
      var current = start;
      while (current && current !== view) {
        var tag = current.tagName;
        if (!tag) break;
        var inline = false;
        if (current.classList.contains('mf-escape')) { inline = true; }
        else if (current.classList.contains('mf-entity') && !current.classList.contains('mf-entity-zw')) { inline = true; }
        else if (current.classList.contains('mf-fnref')) { formats.footnote = true; inline = true; }
        else if (MF.inline.byTag[tag] && !(tag === 'CODE' && current.parentElement?.tagName === 'PRE')) {
          formats[MF.inline.byTag[tag].kind] = true;
          inline = true;
        }
        else if (tag === 'A' && !current.closest('.mf-fnref')) {
          formats.link = true;
          inline = current.getAttribute('data-mf-autolink') !== 'bare';
        }
        else if (current.classList.contains('katex') || current.classList.contains('mf-math') || current.classList.contains('mf-math-inline')) { formats.mathblock = true; formats.mathinline = true; inline = true; }
        else if (current.hasAttribute && current.hasAttribute('data-mf-raw-open') && !current.closest('.mf-html, .mf-refdef')) { inline = true; }
        if (/^H[1-6]$/.test(tag)) {
          formats[tag.toLowerCase()] = true;
          inline = true;
          if (current.classList.contains('mf-h-empty')) {
            if (MF.editContent.hasContent(current)) current.classList.remove('mf-h-empty');
          }
        }
        else if (tag === 'P') formats.paragraph = true;
        else if (tag === 'LI' && current.classList.contains('mf-li-task')) formats.tasklist = true;
        else if (tag === 'UL') formats.list = true;
        else if (tag === 'OL') formats.olist = true;
        else if (tag === 'BLOCKQUOTE') formats.quote = true;
        else if (tag === 'PRE') formats.codeblock = true;
        else if (tag === 'TABLE') formats.table = true;
        else if (tag === 'IMG' && (current.classList.contains('mf-img') || current.hasAttribute('data-mf-raw-html')) && !current.closest('.mf-refdef, .mf-html')) { formats.image = true; inline = true; }
        if (inline && marked.indexOf(current) < 0) marked.push(current);
        current = current.parentElement;
      }
    }
    walk(el);
    var delimiter = el && el.closest ? el.closest('.mf-delimiter') : null;
    if (delimiter) {
      const owner = MF.editContent.markerOwner(view,delimiter);
      if (owner) walk(owner);
    }
    function walkBoundarySibling(sibling) {
      if (!sibling || sibling.nodeType !== 1) return;
      if (sibling.classList.contains('mf-delimiter')) {
        const owner2 = MF.editContent.markerOwner(view,sibling);
        if (owner2) walk(owner2);
      } else if (sibling.hasAttribute('data-mf-raw-open') || sibling.hasAttribute('data-mf-raw-html') ||
          MF.inline.byTag[sibling.tagName] || /^(A|SPAN|IMG|SUP)$/.test(sibling.tagName)) walk(sibling);
    }
    if (node && node.nodeType === 1 && (el === view || /^(P|DIV|H[1-6]|LI|TD|TH|BLOCKQUOTE)$/.test(el.tagName))) {
      var children = el.childNodes;
      walkBoundarySibling(children[sel.anchorOffset - 1]);
      walkBoundarySibling(children[sel.anchorOffset]);
    }
    if (node && node.nodeType === 3) {
      if (node.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '') === '') walkBoundarySibling(node.previousSibling);
      if (node.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '') === '') walkBoundarySibling(node.nextSibling);
    }
    var innerLi = el && el.closest ? el.closest('li') : null;
    if (innerLi && view.contains(innerLi)) {
      var listDepth = 0;
      var walkLi = innerLi;
      while (walkLi && walkLi !== view) {
        if (walkLi.tagName === 'UL' || walkLi.tagName === 'OL') listDepth++;
        walkLi = walkLi.parentElement;
      }
      formats.listDepth = listDepth;
      var innerList = innerLi.parentElement;
      if (innerLi.classList.contains('mf-li-task')) formats.innerListKind = 'tasklist';
      else if (innerList && innerList.tagName === 'OL') formats.innerListKind = 'olist';
      else if (innerList && innerList.tagName === 'UL') formats.innerListKind = 'list';
      Object.assign(formats,this.listCommandState(view,sel));
    }
    const dragging = this.mouseSelecting && (this.dragged || !sel.isCollapsed);
    // Folding a long destination above the new caret can lift the entire
    // target row out of the viewport. Keep the row under the pointer.
    const row = preserveRow && previous && sel.isCollapsed && !dragging && el.closest('tr');
    const top = row && !row.contains(previous) ? row.getBoundingClientRect().top : null;
    this.updateInlineMarkers(dragging ? null : view, marked);
    if (top != null && row.isConnected) {
      const delta = row.getBoundingClientRect().top - top;
      if (delta) this.viewport.scrollBy(delta);
    }
    for (var i = 0; i < marked.length; i++) {
      if (!/^H[1-6]$/.test(marked[i].tagName)) marked[i].classList.add('mf-inline-context');
    }
    if (this.syncExpandedComments) this.syncExpandedComments(view, sel);
    var contextIdx = this.blockIndexFrom(view);
    if (contextIdx >= 0) this.viewport.invalidate(contextIdx);
    formats.inTable = this.tableSelection(sel, contextIdx) && !this.hasMultiBlockDocSelection() &&
      view.contains(sel.focusNode);
    if (sel.rangeCount && view.contains(sel.focusNode)) {
      const info = this.inspectRange(sel.getRangeAt(0));
      formats.crossCell = info.crossCell;
      formats.inPre = info.inPre;
      formats.literal = !!info.literal;
      formats.sourceLocked = info.sourceLocked;
    }
    this.ui.updateFormatButtons(formats);
    this.ui.updateFloatingBar(sel);
  };

  Editor.prototype.editContext = function (view, sel) {
    const node = sel && sel.anchorNode;
    const anchor = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!anchor || !view.contains(anchor)) return {};
    const owner = anchor.closest('pre.mf-pre,td,th,li,blockquote,.mf-fn-body');
    return {
      anchor, owner, host:anchor.closest('p,h1,h2,h3,h4,h5,h6'),
      selected: !!sel.rangeCount && !sel.isCollapsed,
      pre: owner?.tagName === 'PRE' ? owner : null,
      cell: owner?.matches('td,th') ? owner : null,
      delimiter: anchor.closest('.mf-delimiter'),
      source: anchor.closest('.mf-comment,.mf-inline-html-raw,.mf-raw-delim'),
      note: anchor.closest('.mf-fn-body')
    };
  };

  function offset(root, node, pos) {
    const r = document.createRange();
    r.selectNodeContents(root);
    r.setEnd(node, pos);
    return r.toString().replace(/\u200b/g, '').length;
  }

  // Rich nested fences share the widget's text operations but stay inside
  // their enclosing container and its local undo history.
  Editor.prototype.nestedCodeKey = function (e, view, pre, sel) {
    if (!/^(Enter|Tab|Delete|Backspace)$/.test(e.key) || e.altKey) return;
    const r = sel.getRangeAt(0);
    if (!pre.contains(r.startContainer) || !pre.contains(r.endContainer)) return;
    const value = pre.textContent.replace(/\u200b/g, '');
    const start = offset(pre, r.startContainer, r.startOffset);
    const end = offset(pre, r.endContainer, r.endOffset);
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (sel.isCollapsed && (e.key === 'Backspace' ? start === 0 : end === value.length)) e.preventDefault();
      return;
    }
    e.preventDefault();
    this.syncRichHistoryCaret(view);
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      const wrap = pre.closest('.mf-code-wrap,.mf-mermaid') || pre;
      const p = document.createElement('p');
      p.className = 'mf-p';
      p.append(document.createElement('br'));
      wrap.after(p);
      this.prepareQuoteMarkers(view);
      this.placeCaretInQuoteParagraph(p, true);
    } else {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setSelectionRange(start, end);
      this.onWidgetKey(e, ta, true);
      const code = pre.querySelector('code') || pre;
      // A final editing anchor gives a trailing newline a real caret box.
      code.textContent = ta.value + '\u200b';
      sel.setBaseAndExtent(code.firstChild, ta.selectionStart, code.firstChild, ta.selectionEnd);
    }
    this.markChanged(global.MF.editSession.STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
  };
})(typeof window !== 'undefined' ? window : globalThis);
