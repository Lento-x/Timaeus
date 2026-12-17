/* Shared by the rich editor and Markdown serializer. Inspect the actual
 * siblings, not cloned ranges: a partial clone can look like an empty object
 * and can copy a large embedded image just to check a caret position. */
(function (global) {
  'use strict';
  const MF = global.MF || (global.MF = {});
  const chrome = '.mf-delimiter,.mf-code-bar,.mf-table-tools,.mf-fn-label,.mf-fn-back,.mf-comment-toggle,.mf-hash';
  const objects = 'img,input,svg,math,video,audio,canvas,a[href],a[data-mf-ref],[data-mf-empty-link],' +
    '[data-mf-raw-open],[data-mf-html-source],.mf-math,.mf-math-inline,.mf-math-block,.katex,.mf-fnref,' +
    '.mf-entity,.mf-comment,.mf-inline-html-raw,.mf-code-wrap,.mf-mermaid,.mf-html,.mf-frontmatter,.mf-refdef,.mf-footnote-def';
  const structures = /^(?:H[1-6]|UL|OL|LI|BLOCKQUOTE|TABLE|PRE|HR|DETAILS)$/;
  const contentText = /[^\u200b]/;

  function explicitBreak(node) {
    return node.hasAttribute?.('data-mf-raw-br') || node.hasAttribute?.('data-mf-break');
  }

  function meaningful(node, taskOwner) {
    if (node.nodeType === 3) return contentText.test(node.nodeValue);
    if (node.nodeType !== 1 || node.matches?.(chrome)) return false;
    if (node.tagName === 'BR') return explicitBreak(node) || !terminalBreak(node);
    // A task owns its checkbox. Only that item's body check may skip it.
    if (taskOwner && node.parentNode === taskOwner && node.matches?.('input.mf-task')) return false;
    if (structures.test(node.tagName) || node.matches?.(objects)) return true;
    if (node.classList?.contains('mf-quote-marker')) {
      // During editing a quote prefix can temporarily also contain user text.
      return !!node.firstElementChild || contentText.test(node.textContent.slice(MF.quoteMarkerPrefix(node).length));
    }
    return hasContent(node, taskOwner);
  }

  function hasContent(root, taskOwner) {
    if (!root) return false;
    for (const child of root.childNodes) if (meaningful(child, taskOwner)) return true;
    return false;
  }

  // A plain final BR supplied by contenteditable only holds the caret.
  function terminalBreak(br) {
    for (let n = br; n && n.parentElement; n = n.parentElement) {
      for (let s = n.nextSibling; s; s = s.nextSibling) {
        // Deleting the final glyph after a raw HTML break leaves a browser
        // caret BR. It must not keep the raw tag hidden.
        if (s.nodeName === 'BR') {
          if (explicitBreak(s) || !explicitBreak(br)) return false;
        } else if (meaningful(s)) return false;
      }
      if (/^(P|DIV|H[1-6]|PRE|LI|TD|TH|BLOCKQUOTE)$/.test(n.parentElement.tagName)) return true;
    }
    return false;
  }

  function hasSide(root, node, offset, backward, taskOwner) {
    if (!node || !root.contains(node)) return true;
    const next = backward ? 'previousSibling' : 'nextSibling';
    if (node.nodeType === 3) {
      const text = node.nodeValue;
      if (contentText.test(backward ? text.slice(0,offset) : text.slice(offset))) return true;
    } else {
      for (let s = node.childNodes[backward ? offset-1 : offset]; s; s = s[next]) {
        if (meaningful(s,taskOwner)) return true;
      }
    }
    for (let n = node; n !== root; n = n.parentNode) {
      for (let s = n[next]; s; s = s[next]) if (meaningful(s,taskOwner)) return true;
    }
    return false;
  }

  MF.editContent = {hasContent, hasSide, explicitBreak, terminalBreak};
})(typeof window !== 'undefined' ? window : globalThis);
