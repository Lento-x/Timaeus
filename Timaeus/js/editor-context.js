/* Resolve the innermost owner before an outer list/quote can split it. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  Editor.prototype.editContext = function (view, sel) {
    const node = sel && sel.anchorNode;
    const anchor = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!anchor || !view.contains(anchor)) return {};
    const owner = anchor.closest('pre.mf-pre,td,th,li,blockquote,.mf-fn-body');
    return { anchor, owner, pre: owner?.tagName === 'PRE' ? owner : null };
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
