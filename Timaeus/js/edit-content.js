/* Shared by the rich editor and Markdown serializer. Inspect the actual
 * siblings, not cloned ranges: a partial clone can look like an empty object
 * and can copy a large embedded image just to check a caret position. */
(function (global) {
  'use strict';
  const MF = global.MF || (global.MF = {});
  // Transient controls and layout hints belong to neither undo nor copy.
  const transient = ['mf-delimiter','mf-marker-columns','mf-table-tools','mf-comment-toggle'];
  const chromeClasses = [...transient,'mf-code-bar','mf-fn-label','mf-fn-back','mf-hash'];
  const selector = classes => '.' + classes.join(', .');
  const chrome = selector(chromeClasses);
  const RICH_HISTORY_SKIP = selector(transient);
  // A freshly typed character reference or URL is ordinary text until
  // the next render. Count the same spelling on both sides of that render.
  // All other inline elements keep one slot and their own nested paths.
  function typedSource(node) {
    if (node.tagName === 'SPAN' && node.classList.contains('mf-entity')) return node.getAttribute('data-mf-entity');
    if (node.tagName === 'A' && node.dataset.mfAutolink === 'bare') return node.textContent;
  }
  // Keep the element itself when these classes only change its presentation.
  function clearEditingClasses(el,...extra) {
    el.classList.remove('mf-has-markers','mf-inline-context','mf-preedit',...extra);
    if (!el.classList.length) el.removeAttribute('class');
  }
  const objects = 'img,input,svg,math,video,audio,canvas,a[href],a[data-mf-ref],[data-mf-empty-link],' +
    '[data-mf-raw-open],.mf-math,.mf-math-inline,.mf-math-block,.katex,.mf-fnref,' +
    '.mf-entity,.mf-comment,.mf-inline-html-raw,.mf-code-wrap,.mf-mermaid,.mf-html,.mf-frontmatter,.mf-refdef,.mf-footnote-def';
  const structures = /^(?:H[1-6]|UL|OL|LI|BLOCKQUOTE|TABLE|PRE|HR|DETAILS)$/;
  const contentText = /[^\u200b]/;

  function explicitBreak(node) {
    return node.hasAttribute?.('data-mf-raw-br') || node.hasAttribute?.('data-mf-break');
  }

  function meaningful(node, taskOwner) {
    if (node.nodeType === 3) return !!visibleTextLength(node.nodeValue,node);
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

  // :only-child ignores text siblings. Chromium keeps the terminal BR
  // after typing into a new paragraph until the next DOM normalization.
  function caretParagraph(el) {
    return el.matches('p:has(> br:only-child)') && !hasContent(el);
  }

  // Only a position for the next keystroke. Once it has content, the
  // paragraph participates in source mapping and serialization as usual.
  function emptyMathExit(el) {
    return el?.dataset?.mfMathExit != null && !hasContent(el);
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
      if (visibleTextLength(backward ? text.slice(0,offset) : text.slice(offset),node)) return true;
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

  function fragmentVisibleText(frag) {
    var ignore = frag.querySelectorAll('.mf-quote-marker, .mf-delimiter, .mf-table-tools, .mf-fn-label, .mf-fn-back');
    for (var i = 0; i < ignore.length; i++) ignore[i].remove();
    return (frag.textContent || '').replace(/\u200b/g, '');
  }

  var RICH_BLOCK_TAG_RE = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|PRE|TABLE|HR|DETAILS)$/;
  function isMeaningfulInlineNode(node) {
    return node.nodeType === 1 || (node.nodeType === 3 && node.nodeValue.replace(/\u200b/g, '').trim() !== '');
  }

  function selectionReversed(sel, range) {
    return !sel.isCollapsed && !range.collapsed && sel.anchorNode === range.endContainer && sel.anchorOffset === range.endOffset;
  }

  // Chromium types outside an anchor at its last DOM position. Keep
  // insertion inside the label for both restored and freshly clicked carets.
  function linkCaretOffset(node,offset) {
    if (node.nodeType === 3 && offset === node.length && !node.nextSibling &&
        node.parentElement?.closest('a.mf-link')?.isContentEditable) {
      if (node.parentElement.dataset?.mfSpacing?.startsWith('\u200b')) return offset;
      if (node.data === '\u200b') return 0;
      node.after(document.createTextNode('\u200b'));
    }
    return offset;
  }

  function restoreSelectionPoints(sel, aNode, aOff, fNode, fOff) {
    if (aNode === fNode && aOff === fOff) aOff = fOff = linkCaretOffset(aNode,aOff);
    if (sel.setBaseAndExtent) {
      sel.setBaseAndExtent(aNode, aOff, fNode, fOff);
      return;
    }
    var r = document.createRange();
    r.setStart(aNode, aOff);
    r.setEnd(fNode, fOff);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function wrapInlineRunsInParagraphs(container, preserveSpaces = false) {
    if (!container || !container.childNodes || !container.childNodes.length) return false;
    var nodes = Array.prototype.slice.call(container.childNodes);
    const useful = preserveSpaces ? n => n.nodeType === 1 || (n.nodeType === 3 && visibleTextLength(n.data)) : isMeaningfulInlineNode;
    var hasBlock = false, hasInline = false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 1 && RICH_BLOCK_TAG_RE.test(n.tagName)) hasBlock = true;
      else if (useful(n)) hasInline = true;
    }
    if (!hasInline) return false;

    var sel = global.getSelection ? global.getSelection() : null;
    var saved = (sel && sel.rangeCount && container.contains(sel.anchorNode) && container.contains(sel.focusNode))
      ? { aNode: sel.anchorNode, aOff: sel.anchorOffset, fNode: sel.focusNode, fOff: sel.focusOffset }
      : null;

    var run = [], runStart = 0;
    function flushRun() {
      if (!run.length) return;
      var meaningful = !hasBlock || run.some(useful);
      if (meaningful) {
        var p = document.createElement('p');
        p.className = 'mf-p';
        container.insertBefore(p, run[0]);
        if (saved) {
          if (saved.aNode === container && saved.aOff >= runStart && saved.aOff <= runStart + run.length) {
            saved.aNode = p; saved.aOff -= runStart;
          }
          if (saved.fNode === container && saved.fOff >= runStart && saved.fOff <= runStart + run.length) {
            saved.fNode = p; saved.fOff -= runStart;
          }
        }
        for (var k = 0; k < run.length; k++) p.appendChild(run[k]);
      }
      run = [];
    }

    for (var j = 0; j < nodes.length; j++) {
      var ch = nodes[j];
      if (ch.nodeType === 1 && RICH_BLOCK_TAG_RE.test(ch.tagName)) {
        flushRun();
      } else {
        if (!run.length) runStart = j;
        run.push(ch);
      }
    }
    flushRun();

    if (saved && sel && container.contains(saved.aNode) && container.contains(saved.fNode)) {
      try { restoreSelectionPoints(sel, saved.aNode, saved.aOff, saved.fNode, saved.fOff); } catch (_) {}
    }
    return true;
  }

  // Keep zero-width spaces with a source spelling. Unmarked ones are
  // editing pads, including those that Chromium merged into adjacent text.
  function sourceText(text,node) {
    if (!text.includes('\u200b')) return text;
    const el = node?.nodeType === 3 ? node.parentElement : node;
    if (el?.dataset?.mfSpacing?.startsWith('\u200b') || el?.dataset?.mfFnHead != null) return text;
    const ref = el?.tagName === 'A' ? el.parentElement : el;
    if (ref?.getAttribute?.('data-fn-id')?.includes('\u200b')) return text;
    return text.replace(/\u200b/g,'');
  }

  function visibleTextLength(text,node) {
    return sourceText(text,node).length;
  }

  const EDITOR_CHROME_CLASSES = [...chromeClasses,'mf-quote-marker','mf-src-gutter'];
  const EDITOR_CHROME_SELECTOR = selector(EDITOR_CHROME_CLASSES);
  var DOC_SELECTION_SKIP = EDITOR_CHROME_SELECTOR + ', .mf-frontmatter > summary, .mf-refdef > summary, .mf-refdef-edit, script, style';
  var SELECTION_ATOM = '.mf-math-block, .mf-math-inline, .katex, img, hr, br';

  function isEditorChromeElement(el) {
    if (!el || el.nodeType !== 1 || !el.classList) return false;
    for (var i = 0; i < EDITOR_CHROME_CLASSES.length; i++) {
      if (el.classList.contains(EDITOR_CHROME_CLASSES[i])) return true;
    }
    return false;
  }


  function extractMathTex(node) {
    var tex = node.getAttribute('data-mf-tex');
    if (tex !== null) return tex;
    var ann = node.querySelector && node.querySelector('annotation[encoding="application/x-tex"]');
    return ann ? (ann.textContent || '') : (node.textContent || '');
  }


  function inlineMathNode(tex,opts) {
    const box = document.createElement('span');
    box.innerHTML = MF.inline.renderMath(tex,opts);
    const node = box.firstElementChild;
    node.contentEditable = 'false';
    node.dataset.mfTex = tex;
    return node;
  }

  function markerOwner(view,span) {
    const id = span?.getAttribute('data-mf-for');
    return id ? view.querySelector('[data-mf-inline-id="' + CSS.escape(id) + '"]') : null;
  }

  function atomText(node) {
    if (node.tagName === 'IMG') return node.getAttribute('alt') || '';
    if (node.tagName === 'HR') return '---';
    if (node.tagName === 'BR') return '\n';
    return extractMathTex(node);
  }

  // A copied phrase and a note in the margin describe the same inline
  // content. Read a formula once, never its parallel typesetting trees.
  function inlinePlainText(node) {
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1 || isEditorChromeElement(node)) return '';
    const classes = node.classList;
    if (classes?.contains('mf-comment') || classes?.contains('mf-html-comment-source')) return '';
    if (classes?.contains('mf-inline-html-raw')) {
      if (node.dataset?.mfAnchor || node.dataset?.mfHtmlKind?.startsWith('comment')) return '';
      if (node.dataset?.mfHtmlKind==='break') return '\n';
    }
    if (node.tagName === 'BR' || node.tagName === 'IMG' ||
        classes && (classes.contains('katex') || classes.contains('mf-math-inline') || classes.contains('mf-math'))) return atomText(node);
    let out = '';
    for (const child of node.childNodes) out += inlinePlainText(child);
    return out;
  }

  // Chromium may leave the caret BR behind after filling an empty line.
  // It still locates the paragraph, but has no character in the source.
  function selectionLength(leaf,value,atom) {
    if (!atom) return visibleTextLength(value,leaf);
    if (leaf.tagName === 'IMG') return Math.max(1,value.length);
    if (leaf.tagName === 'BR' && !meaningful(leaf)) return hasContent(leaf.parentNode) ? 0 : 1;
    return Math.max(1,visibleTextLength(value));
  }

  // Walk both directions over the same units. Math and images have visible
  // text but can only be addressed before or after the element by a DOM Range.
  function walkSelectionText(parent, visit, stop, offset) {
    for (var node = parent.firstChild, i = 0; node; node = node.nextSibling, i++) {
      if (parent === stop && i === offset) return true;
      if (node.nodeType === 3) {
        if (visit(node, node.nodeValue, i, false)) return true;
      } else if (node.nodeType === 1 && !node.matches(DOC_SELECTION_SKIP)) {
        if (node.matches(SELECTION_ATOM)) {
          if (visit(node, atomText(node), i, true)) return true;
        } else if (walkSelectionText(node,visit,stop,offset)) return true;
      } else if (stop && node.contains(stop)) return true;
    }
    return parent === stop;
  }

  // The order must match containers.textMap, including empty cells. A
  // source object such as [](...) can be found even without a caret stop.
  function proseElements(root,includeHtml = false) {
    const prose = 'p.mf-p,.mf-h,.mf-table th,.mf-table td';
    const groups = '.mf-html :is(summary,dt,dd,figcaption)';
    return [...root.querySelectorAll(includeHtml ? prose+','+groups : prose)].filter(el =>
      !emptyMathExit(el) && (el.matches('th,td,[data-mf-quote-empty],li > p,.mf-fn-body > p') ||
        (!el.closest(includeHtml ? 'table' : 'table,.mf-html') && !caretParagraph(el))));
  }

  // Search needs many endpoints at once. Leave holes for objects and BRs
  // so the offsets agree with selection and source navigation.
  function selectionTextNodes(root) {
    const nodes = [];
    let end = 0;
    walkSelectionText(root,(node,value,index,atom) => {
      const start = end;
      end += selectionLength(node,value,atom);
      if (!atom && end > start) nodes.push({node,start,end});
    });
    return nodes;
  }

  // Measure several non-overlapping descendants in one walk, with the same
  // chrome filtering and atomic offsets used by pointAtCharOffset.
  function selectionSpans(root, elements) {
    const targets = new Map(elements.map(el => [el, null]));
    let offset = 0;
    walkSelectionText(root, (leaf, value, index, atom) => {
      const start = offset;
      offset += selectionLength(leaf,value,atom);
      for (let el = leaf; el && el !== root; el = el.parentNode) {
        if (!targets.has(el)) continue;
        const span = targets.get(el);
        if (span) span.end = offset;
        else targets.set(el, {start, end: offset});
        break;
      }
    });
    return Array.from(targets.values());
  }

  // A quote splice may turn a standalone blank into a continuation of the
  // preceding paragraph. Locate its line using rendered text, not Markdown
  // character counts (formatting markers and links have different widths).
  function pointAtLineStart(view, line) {
    let point;
    walkSelectionText(view,(leaf,value,index,atom) => {
      if (atom) {
        if (leaf.tagName !== 'BR' || !meaningful(leaf) || leaf.hasAttribute('data-mf-raw-br') || --line) return false;
        point = {node:leaf.parentNode,offset:index+1};
      } else {
        for (let at = value.indexOf('\n'); at >= 0; at = value.indexOf('\n',at+1)) {
          if (--line) continue;
          // The first position of a new line belongs to the following
          // text, outside the wrapper that preserves the soft break.
          const wrap = leaf.parentElement;
          if (wrap?.dataset?.mfSpacing && at+1 === value.length) {
            const next = wrap.nextSibling;
            point = next?.nodeType === 3 ? {node:next,offset:0} :
              {node:wrap.parentNode,offset:Array.prototype.indexOf.call(wrap.parentNode.childNodes,wrap)+1};
          } else point = {node:leaf,offset:at+1};
          break;
        }
      }
      return !!point;
    });
    return point;
  }

  // A displayed ellipsis stands for one exact interval of source. Whole
  // address replacement is literal, partial overlap must not erase the gap.
  function foldInput(field,range,start,gap,end) {
    if (!range) {
      const s = global.getSelection();
      range = s?.rangeCount && s.getRangeAt(0);
    }
    if (!range || !field.contains(range.startContainer) || !field.contains(range.endContainer)) return;
    const from = charOffsetAtPoint(field,range.startContainer,range.startOffset);
    const to = charOffsetAtPoint(field,range.endContainer,range.endOffset);
    if (from <= start && to >= end) return 'whole';
    if (to <= gap) return 'before';
    if (from <= gap) return 'cross';
  }

  function foldOffset(old,text,gap,side) {
    if (side === 'whole') return -1;
    const suffix = text.endsWith(old.slice(gap));
    if (text.startsWith(old.slice(0,gap+1)) && !(side === 'before' && suffix)) return gap;
    return suffix ? gap + text.length - old.length : -1;
  }

  function charOffsetAtPoint(view, node, offset) {
    if (!view || !node || !view.contains(node)) return 0;
    // Stop at the actual DOM boundary. Comparing a range to every
    // preceding leaf repeatedly scans siblings in a long formatted line.
    var length = 0;
    walkSelectionText(view, function (leaf, value, index, atom) {
      if (!atom && leaf === node) {
        length += visibleTextLength(value.slice(0, offset),leaf);
        return true;
      }
      if (atom && leaf.contains(node)) {
        if (offset > 0) length += selectionLength(leaf,value,atom);
        return true;
      }
      length += selectionLength(leaf,value,atom);
      return false;
    },node,offset);
    return length;
  }

  // A checkbox has no text width. The edge of a table and the edge of
  // its first/last cell also share a visible offset. Keep the side and
  // ordinal, never the DOM node, in a selection bookmark.
  const boundaries = {task:'input.mf-task',table:'.mf-table-wrap'};
  const cells = '.mf-table th,.mf-table td';
  function objectEdge(root,node,offset) {
    // Empty (including padded) cells must not resolve to the next paragraph.
    const cell = node.nodeType === 3 ? node.parentElement : node;
    if (cell?.matches?.('td,th') && !hasContent(cell)) {
      return {kind:'cell',index:Array.prototype.indexOf.call(root.querySelectorAll(cells),cell)};
    }
    if (node.nodeType !== 1) return;
    for (const after of [false,true]) {
      const el = node.childNodes[offset-Number(after)];
      if (el?.nodeType !== 1) continue;
      for (const [kind,selector] of Object.entries(boundaries)) {
        if (!el.matches(selector)) continue;
        const index = Array.prototype.indexOf.call(root.querySelectorAll(selector),el);
        if (index >= 0) return {kind,index,after};
      }
    }
  }

  function selectionPoint(root,{boundary,charOffset,bias,atStart}) {
    if (boundary) {
      const cell = boundary.kind === 'cell';
      const el = root.querySelectorAll(cell ? cells : boundaries[boundary.kind])[boundary.index];
      if (el && cell) return {node:el,offset:0};
      if (el) return {node:el.parentNode,offset:Array.prototype.indexOf.call(el.parentNode.childNodes,el)+Number(boundary.after)};
    }
    return pointAtCharOffset(root,charOffset,atStart ? 1 : bias);
  }

  function textAffinity(node, offset) {
    if (node.nodeType === 3 && visibleTextLength(node.data,node)) {
      return {bias:offset === 0 ? 1 : offset === node.length ? -1 : 0};
    }
    let host = node.nodeType === 3 ? node.parentElement : node, depth = 0;
    while (host && !RICH_BLOCK_TAG_RE.test(host.tagName) && !host.matches('td,th')) {
      host = host.parentElement;
      depth++;
    }
    return {depth,atStart:!!host && !hasSide(host,node,offset,true)};
  }

  // A browser caret between two inline elements can silently inherit
  // either neighbour's formatting. Give it its own text node if needed.
  function besidePoint(edge,back,skipPad = true) {
    let node = back ? edge.previousSibling : edge.nextSibling;
    if (node?.nodeType === 3) {
      return {node,offset:back ? node.length : Number(skipPad && node.data.startsWith('\u200b'))};
    }
    node = document.createTextNode('\u200b');
    edge.parentNode.insertBefore(node,back ? edge : edge.nextSibling);
    return {node,offset:back ? 0 : 1};
  }

  function pointAtCharOffset(view, targetOffset, bias = 0) {
    if (!view) return null;
    if (targetOffset === Infinity) return { node: view, offset: view.childNodes.length };
    var remaining = Math.max(0, targetOffset);
    var point = { node: view, offset: 0 };
    walkSelectionText(view, function (leaf, value, index, atom) {
      var length = selectionLength(leaf,value,atom);
      if (atom) {
        point = { node: leaf.parentNode, offset: index + (remaining > length / 2 ? 1 : 0) };
      } else {
        var offset = Math.min(remaining, length);
        if (value.length !== length) {
          offset = 0;
          var count = 0;
          while (offset < value.length && count < remaining) {
            if (value.charCodeAt(offset++) !== 0x200b) count++;
          }
        }
        point = { node: leaf, offset: offset };
      }
      if (remaining < length || (remaining === length && bias <= 0)) return true;
      remaining -= length;
      return false;
    });
    return point;
  }

  function cloneRangeWithInlineAncestors(range, stopContainer) {
    var frag = range.cloneContents();
    var cur = range.commonAncestorContainer;
    if (cur && cur.nodeType === 3) cur = cur.parentElement;
    var wrappers = [];
    while (cur && cur !== stopContainer && !RICH_BLOCK_TAG_RE.test(cur.tagName)) {
      if (cur.classList && (cur.classList.contains('mf-view') || cur.classList.contains('mf-block'))) break;
      if (isEditorChromeElement(cur)) break;
      var t = cur.tagName;
      if (MF.inline.isWrapper(t) || cur.hasAttribute('data-mf-raw-open') || cur.dataset?.mfSpacing?.startsWith('\u200b')) {
        if (!(t === 'CODE' && cur.parentElement && cur.parentElement.tagName === 'PRE')) wrappers.push(cur);
      }
      cur = cur.parentElement;
    }
    var out = frag;
    for (var w = 0; w < wrappers.length; w++) {
      var clone = wrappers[w].cloneNode(false);
      clone.appendChild(out);
      out = clone;
    }
    return out;
  }

  function makeTask(li,checked = false) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'mf-task';
    box.dataset.task = '1';
    box.checked = checked;
    const title = li.querySelector(':scope > p')?.textContent.replace(/\u200b/g,'').trim();
    box.setAttribute('aria-label',title || '任务');
    li.classList.add('mf-li-task');
    li.prepend(box);
  }

  MF.editContent = Object.freeze({makeTask,charOffsetAtPoint,pointAtCharOffset,pointAtLineStart,selectionSpans,selectionTextNodes,textAffinity,besidePoint,
    objectEdge,selectionPoint,proseElements,foldInput,foldOffset,inlinePlainText,
    cloneRangeWithInlineAncestors,inlineMathNode,markerOwner,hasContent,hasSide,caretParagraph,emptyMathExit,explicitBreak,terminalBreak,fragmentVisibleText,
    RICH_BLOCK_TAG_RE,isMeaningfulInlineNode,selectionReversed,linkCaretOffset,restoreSelectionPoints,wrapInlineRunsInParagraphs,
    sourceText,visibleTextLength,typedSource,clearEditingClasses,RICH_HISTORY_SKIP,DOC_SELECTION_SKIP,SELECTION_ATOM,isEditorChromeElement,extractMathTex});
})(typeof window !== 'undefined' ? window : globalThis);
