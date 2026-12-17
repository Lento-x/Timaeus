/* Resolve the innermost owner before an outer list/quote can split it. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  const pairs = {'(':')','[':']','{':'}','"':'"','（':'）','【':'】','《':'》','「':'」','『':'』','“':'”','‘':'’'};
  const source = '.mf-comment,.mf-inline-html-raw,.mf-raw-delim,.mf-delimiter,.mf-quote-marker';
  const atoms = '.mf-math-inline,.mf-math,.mf-fnref,.mf-entity,.mf-escape';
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
    const line = a.closest('p,h1,h2,h3,h4,h5,h6,td,th');
    const sameLine = line && line.contains(b) ? line : null;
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
    return {partial, protectedSource, sourceLocked, inPre:!!a.closest('pre'), cell, crossCell, sameLine, literal, objects, leftAtom, rightAtom,
      crossOwner: crosses('li,blockquote,.mf-fn-body,td,th,pre')};
  };

  Editor.prototype.formatReason = function (kind, state, opts) {
    if (this.composing) return '请先完成输入法组字。';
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
    if (kind === 'tasklist' && opts.tasks === false) return '请先在 Markdown 设置中启用任务列表。';
    if (/^math(inline|block)$/.test(kind) && opts.math === false) return '请先在 Markdown 设置中启用数学公式。';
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
    const reversed = sel.anchorNode === range.endContainer && sel.anchorOffset === range.endOffset;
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
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    this.updateContext();
    return true;
  };
  Editor.prototype.routeBeforeInput = function (e,view) {
    const sel = global.getSelection();
    if (!sel?.rangeCount || !view.contains(sel.getRangeAt(0).commonAncestorContainer)) return false;
    if (!sel.isCollapsed && /^(insert(Text|ReplacementText|Paragraph|LineBreak)|deleteContent(Backward|Forward))$/.test(e.inputType)) {
      const info = this.inspectRange(sel.getRangeAt(0));
      if (info.crossCell || info.partial) { e.preventDefault(); return true; }
      if (e.inputType === 'insertText' && this.isPairKey(e.data) && this.wrapPunctuation(view,sel,e.data)) {
        e.preventDefault();
        return true;
      }
    }
    const key = {insertParagraph:'Enter',insertLineBreak:'Enter',deleteContentBackward:'Backspace',
      deleteContentForward:'Delete'}[e.inputType];
    if (!key) return false;
    if (this._inputKey?.key === key) {
      if (this._inputKey.defaultPrevented) e.preventDefault();
      this._inputKey = null;
      return e.defaultPrevented;
    }
    const event = new KeyboardEvent('keydown',{key,cancelable:true,shiftKey:e.inputType==='insertLineBreak'});
    const ctx = this.editContext(view,sel);
    if (ctx.pre) this.nestedCodeKey(event,view,ctx.pre,sel);
    else this.onRichKey(event,view,ctx);
    if (event.defaultPrevented) e.preventDefault();
    return event.defaultPrevented;
  };

  Editor.prototype.editContext = function (view, sel) {
    const node = sel && sel.anchorNode;
    const anchor = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!anchor || !view.contains(anchor)) return {};
    const owner = anchor.closest('pre.mf-pre,td,th,li,blockquote,.mf-fn-body');
    return {
      anchor, owner, selected: !!sel.rangeCount && !sel.isCollapsed,
      pre: owner?.tagName === 'PRE' ? owner : null,
      cell: owner?.matches('td,th') ? owner : null,
      delimiter: anchor.closest('.mf-delimiter'),
      source: anchor.closest('.mf-comment,.mf-inline-html-raw,.mf-raw-delim'),
      note: anchor.closest('.mf-fn-body')
    };
  };

  // Only reached after the inline owner declined a collapsed deletion.
  // Ask the nearest container once, never a list above a table or quote.
  Editor.prototype.containerDeletion = function (view, sel, context, backward) {
    const {anchor,owner,cell} = context;
    if (cell) return this.richBoundary(cell, backward);
    if (owner?.tagName === 'LI') return this.listBoundary(view,owner,backward);
    if (owner?.tagName === 'BLOCKQUOTE') return this.deleteQuoteBoundary(view,sel,anchor,backward);
    if (!owner) return this.deleteEmptySiblingParagraph(view,anchor,backward);
    return false;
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
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
  };
})(typeof window !== 'undefined' ? window : globalThis);
