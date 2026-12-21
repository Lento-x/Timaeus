/* Copy and cut use the same payload for mounted and virtual selections. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {DOC_SELECTION_SKIP,isEditorChromeElement,extractMathTex} = MF.editContent;
  const {sourceSliceOffset} = MF.blockSyntax;

  var TIMAEUS_MARKDOWN = 'application/x-timaeus-markdown';
  var TIMAEUS_INLINE_MARKDOWN = 'application/x-timaeus-inline-markdown';

  MF.clipboardTypes = Object.freeze({TIMAEUS_MARKDOWN,TIMAEUS_INLINE_MARKDOWN});

  function fragmentToPlainText(root) {
    const inlineOnly = tag => MF.inline.isWrapper(tag) || /^(SPAN|FONT|SMALL|ABBR|CITE|Q|IMG|BR)$/.test(tag);
    function walkInline(node) {
      if (node.nodeType === 3) return (node.nodeValue || '').replace(/\u200b/g, '');
      if (node.nodeType !== 1 || isEditorChromeElement(node) || (node.classList && (node.classList.contains('mf-inline-html-raw') || node.classList.contains('mf-html-source') || node.classList.contains('mf-comment')))) return '';
      var tag = node.tagName;
      if (tag === 'BR') return '\n';
      if (tag === 'IMG') return node.getAttribute('alt') || '';
      if (node.classList && (node.classList.contains('katex') || node.classList.contains('mf-math-inline') || node.classList.contains('mf-math'))) {
        return extractMathTex(node);
      }
      var out = '';
      for (var i = 0; i < node.childNodes.length; i++) out += walkInline(node.childNodes[i]);
      return out;
    }
    function walkBlock(node) {
      if (node.nodeType === 3) return (node.nodeValue || '').replace(/\u200b/g, '');
      if (node.nodeType !== 1 || isEditorChromeElement(node) || (node.classList && (node.classList.contains('mf-inline-html-raw') || node.classList.contains('mf-html-source') || node.classList.contains('mf-comment')))) return '';
      var tag = node.tagName;
      if (tag === 'BR') return '\n';
      if (tag === 'HR') return '---';
      if (tag === 'PRE') return (node.textContent || '').replace(/\u200b/g, '');
      if (node.classList && node.classList.contains('mf-math-block')) return extractMathTex(node);
      if (tag === 'TABLE') {
        var rows = [];
        for (var r = 0; r < node.rows.length; r++) {
          var cells = [];
          for (var c = 0; c < node.rows[r].cells.length; c++) cells.push(walkInline(node.rows[r].cells[c]).trim());
          rows.push(cells.join('\t'));
        }
        return rows.join('\n');
      }
      if (tag === 'UL' || tag === 'OL') {
        var items = [];
        for (var li = 0; li < node.children.length; li++) {
          if (node.children[li].tagName === 'LI') items.push(walkBlock(node.children[li]));
        }
        return items.join('\n');
      }
      if (inlineOnly(tag)) return walkInline(node);
      var parts = [], inlineBuf = '', hasBlock = false;
      for (var k = 0; k < node.childNodes.length; k++) {
        var ch = node.childNodes[k];
        if (ch.nodeType === 3 || (ch.nodeType === 1 && inlineOnly(ch.tagName))) {
          inlineBuf += walkInline(ch);
        } else if (ch.nodeType === 1 && !isEditorChromeElement(ch)) {
          hasBlock = true;
          if (inlineBuf.trim()) parts.push(inlineBuf);
          inlineBuf = '';
          var sub = walkBlock(ch);
          if (sub) parts.push(sub);
        }
      }
      if (inlineBuf && (!hasBlock || inlineBuf.trim())) parts.push(inlineBuf);
      return parts.join(tag === 'LI' ? '\n' : '\n\n');
    }
    return walkBlock(root);
  }

  Editor.prototype.isSelectionInsideSingleMarker = function (range) {
    if (!range) return false;
    var sEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var eEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var sMarker = sEl && sEl.closest ? sEl.closest('.mf-delimiter, .mf-quote-marker, .mf-inline-html-raw, .mf-comment') : null;
    var eMarker = eEl && eEl.closest ? eEl.closest('.mf-delimiter, .mf-quote-marker, .mf-inline-html-raw, .mf-comment') : null;
    return !!(sMarker && sMarker === eMarker);
  };

  Editor.prototype.extractCleanSelection = function (range, withHtml) {
    var div = document.createElement('div');
    var stop = this.viewport.getContent();
    div.appendChild(MF.editContent.cloneRangeWithInlineAncestors(range, stop));

    var drop = div.querySelectorAll(DOC_SELECTION_SKIP + ', .mf-block-blank, .mf-refdef, .mf-inline-html-raw, .mf-html-source, .mf-comment');
    for (var i = 0; i < drop.length; i++) drop[i].remove();

    var zwEntities = div.querySelectorAll('.mf-entity-zw');
    for (var ze = zwEntities.length - 1; ze >= 0; ze--) {
      var zEl = zwEntities[ze];
      var zRaw = zEl.getAttribute('data-mf-entity');
      var zDec = (zRaw && MF.inline && MF.inline.decodeEntity) ? MF.inline.decodeEntity(zRaw) : '';
      if (zEl.parentNode) {
        if (zDec) zEl.parentNode.replaceChild(document.createTextNode(zDec), zEl);
        else zEl.remove();
      }
    }

    var wrappers = div.querySelectorAll('.mf-block, .mf-view, .mf-escape, .mf-entity, .mf-raw-delim');
    for (var w = wrappers.length - 1; w >= 0; w--) {
      var wrap = wrappers[w], parent = wrap.parentNode;
      if (!parent) continue;
      while (wrap.firstChild) parent.insertBefore(wrap.firstChild, wrap);
      wrap.remove();
    }

    var walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT, null);
    var tNode;
    while ((tNode = walker.nextNode())) {
      if (tNode.nodeValue && tNode.nodeValue.indexOf('\u200b') >= 0) {
        tNode.nodeValue = tNode.nodeValue.replace(/\u200b/g, '');
      }
    }

    var stripAttrs = ['data-mf-prefix','data-mf-box','data-mf-number','data-mf-gap','data-mf-list-gap','data-mf-before',
      'data-mf-quote-empty','data-mf-quote-tight','data-mf-quote-source','data-mf-quote-baseline',
      'data-mf-break', 'data-mf-inline-id', 'data-mf-open', 'data-mf-close', 'data-mf-sep', 'data-mf-ref', 'data-mf-ref-style', 'data-mf-ref-original', 'data-mf-link-source',
      'data-mf-row', 'data-mf-delimiter', 'data-mf-fn-source', 'data-mf-fn-part', 'data-mf-fn-initial', 'data-task-at', 'data-mf-autolink', 'data-mf-url-text', 'data-mf-url-abbreviated', 'data-mf-html-source', 'data-mf-html-fallback', 'data-mf-html-kind', 'data-mf-raw-open', 'data-mf-raw-close', 'data-mf-raw-html', 'data-mf-raw-br', 'data-mf-entity', 'data-mf-empty-link', 'data-mf-empty-hashes', 'contenteditable', 'spellcheck'];
    var els = div.querySelectorAll('*');
    for (var e = 0; e < els.length; e++) {
      var el = els[e];
      for (var a = 0; a < stripAttrs.length; a++) el.removeAttribute(stripAttrs[a]);
      if (el.tagName === 'A' && el.hasAttribute('data-mf-url')) {
        var customHref = el.getAttribute('data-mf-url');
        if (customHref !== null) el.setAttribute('href', customHref);
      }
      el.removeAttribute('data-mf-url');
      if (el.classList) {
        el.classList.remove('mf-has-markers', 'mf-inline-context', 'mf-h-empty', 'mf-img-empty');
        if (el.hasAttribute('class') && !el.getAttribute('class').trim()) el.removeAttribute('class');
      }
      var cellAlign = (el.tagName === 'TH' || el.tagName === 'TD') && el.style ? el.style.textAlign : '';
      el.removeAttribute('style');
      if (cellAlign) el.style.textAlign = cellAlign;
    }

    return { html: withHtml === false ? '' : div.innerHTML, text: fragmentToPlainText(div) };
  };

  Editor.prototype.activeClipboardRange = function () {
    if (this.ui.getMode() === 'source' || this.ui.isModalOpen()) return null;
    var active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return null;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    var range = sel.getRangeAt(0);
    if (!this.viewport.getContent() || !this.viewport.getContent().contains(range.commonAncestorContainer)) return null;
    if (this.isSelectionInsideSingleMarker(range)) return null;
    return range;
  };

  function writePayload(event,{text,html,markdown},block,markdownOnly = false) {
    const data = event.clipboardData;
    if (!data) return false;
    data.setData('text/plain',markdownOnly ? markdown : text);
    if (!markdownOnly && html) data.setData('text/html',html);
    if (!markdownOnly && markdown) {
      const type = block || /\n[ \t]*\n/.test(markdown) ? TIMAEUS_MARKDOWN : TIMAEUS_INLINE_MARKDOWN;
      data.setData(type,markdown);
    }
    event.preventDefault();
    return true;
  }

  Editor.prototype.writeCleanClipboard = function (e, range) {
    if (!e.clipboardData) return false;
    var payload = this.extractCleanSelection(range);
    var anc = range.commonAncestorContainer;
    var ancEl = anc && (anc.nodeType === 1 ? anc : anc.parentElement);
    var inPre = !!(ancEl && ancEl.closest && ancEl.closest('pre'));
    var mdSlice = '';
    var hasBlockMarkup = false;
    if (!inPre) {
      var opts = Object.assign(this.ui.getRenderOpts(), { hadNewline: false });
      mdSlice = this.markdownFromSelectionRange(range, opts);
      var fragCheck = range.cloneContents();
      hasBlockMarkup = !!(fragCheck && fragCheck.querySelector && fragCheck.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,pre,table,tr,hr'));
    }
    if (!payload.text && !payload.html && !mdSlice) return false;
    return writePayload(e,{text:payload.text || (payload.html ? '' : mdSlice),html:payload.html,markdown:mdSlice},hasBlockMarkup);
  };

  Editor.prototype.extractDocSelectionPayload = function (bounds, markdownOnly) {
    bounds = bounds || this.getDocSelectionBounds();
    if (!bounds) return null;
    var li = this.doc.getLi();
    var first = bounds.start.blockIdx, last = bounds.end.blockIdx;
    var md = [], text = [], html = [];
    if (this.ui.getMode() === 'source') {
      for (var i = first; i <= last; i++) {
        var raw = MF.blockText(li, this.doc.getBlock(i));
        md.push(raw.slice(i === first ? sourceSliceOffset(raw, bounds.start.charOffset) : 0,
          i === last ? sourceSliceOffset(raw, bounds.end.charOffset) : raw.length));
      }
      var source = md.join('');
      return { text: source, html: '', markdown: source };
    }

    var total = 0;
    for (var j = first; !markdownOnly && j <= last && total <= 4 * 1024 * 1024; j++) total += MF.blockCharLen(li, this.doc.getBlock(j));
    var withHtml = !markdownOnly && total <= 4 * 1024 * 1024;
    var opts = this.ui.getRenderOpts();
    var textOpts = Object.assign({}, opts, { katex: false });
    var clipOpts = Object.assign({}, opts, { forClipboard: true, katex: last - first < 100 && opts.katex });
    var sliceOpts = Object.assign({}, opts, { hadNewline: false });
    for (var idx = first; idx <= last; idx++) {
      var b = this.doc.getBlock(idx);
      var bRaw = MF.blockText(li, b);
      var start = idx === first ? bounds.start.charOffset : 0;
      var end = idx === last ? bounds.end.charOffset : Infinity;
      // A rendered definition is a single source block. Its preview has no
      // character offsets that can be mapped back to the original Markdown.
      if (b.type === 'refdef') {
        if (end > start) md.push(bRaw);
        continue;
      }
      var root = null;
      if ((start > 0 || (end !== Infinity && end > 0)) && b.type !== 'blank') {
        root = this.docBlockRoot(idx, opts);
        var length = this.charOffsetAtPoint(root, root, root.childNodes.length);
        if (end >= length) end = Infinity;
        if (start > 0 && start >= length) start = Infinity;
      }
      if (start === 0 && end === Infinity) {
        md.push(bRaw);
        if (!markdownOnly && b.type !== 'blank' && !b.empty) {
          text.push(MF.blockToPlainText(li, b, textOpts));
          if (withHtml) html.push(MF.renderBlock(li, b, clipOpts, 0));
        }
      } else if (b.type !== 'blank' && end > 0 && start !== Infinity) {
        root = root || this.docBlockRoot(idx, opts);
        var range = this.docBlockRange(root,start,end,
          idx === first ? bounds.start : null,idx === last ? bounds.end : null);
        md.push(this.markdownFromSelectionRange(range, sliceOpts));
        if (!markdownOnly && !range.collapsed) {
          var payload = this.extractCleanSelection(range, withHtml);
          if (payload.text || payload.html) text.push(payload.text);
          if (withHtml && payload.html) html.push(payload.html);
        }
        if (idx < last && /\n$/.test(bRaw)) md.push(/\r\n$/.test(bRaw) ? '\r\n' : '\n');
      } else if (idx < last && /\n$/.test(bRaw)) {
        md.push(/\r\n$/.test(bRaw) ? '\r\n' : '\n');
      }
    }
    return { text: text.join('\n\n'), html: html.join('\n'), markdown: md.join('') };
  };

  Editor.prototype.writeDocClipboard = function (e, bounds, markdownOnly) {
    if (!e.clipboardData || !bounds) return false;
    var payload = this.extractDocSelectionPayload(bounds, markdownOnly);
    const {start,end} = bounds;
    const block = start.blockIdx !== end.blockIdx || (start.charOffset === 0 && end.charOffset === Infinity &&
      /^(heading|quote|list|footnote|table|code|math|hr|frontmatter|refdef|html)$/.test(this.doc.getBlock(start.blockIdx)?.type));
    return writePayload(e,payload,block,markdownOnly);
  };

  Editor.prototype.copyDocSelectionDirect = function (cut, markdownOnly) {
    var bounds = this.activeDocSelectionBounds();
    if (!bounds) return false;
    var self = this;
    var sel = global.getSelection();
    var probe = null;
    // Chromium may skip native Copy when the visible part of the range is
    // empty. Dispatch a real clipboard event with a temporary selection.
    if (sel.isCollapsed) {
      probe = document.createElement('span');
      probe.textContent = ' ';
      probe.style.cssText = 'position:fixed;left:-10000px;white-space:pre;user-select:text';
      document.body.appendChild(probe);
      sel.selectAllChildren(probe);
    }
    var copied = false;
    function copy(e) {
      copied = self.writeDocClipboard(e, bounds, markdownOnly);
      if (copied) e.stopImmediatePropagation();
    }
    document.addEventListener('copy', copy, true);
    try {
      document.execCommand('copy');
    } finally {
      document.removeEventListener('copy', copy, true);
      if (probe) {
        probe.remove();
        this.syncDocSelectionVisual();
      }
    }
    return copied && (!cut || this.deleteContentSelection());
  };

  Editor.prototype.onCopy = function (e) {
    if (this.writeDocClipboard(e, this.activeDocSelectionBounds())) return;
    var range = this.activeClipboardRange();
    if (range) this.writeCleanClipboard(e, range);
  };

  Editor.prototype.onCut = function (e) {
    const current = this.rich && this.currentRange();
    if (current && !current.collapsed && this.activeView()?.contains(current.commonAncestorContainer)) {
      const info = this.inspectRange(current);
      if (info.crossCell || (info.partial &&
          !info.protectedSource?.matches('.mf-delimiter'))) {
        e.preventDefault();
        this.ui.toast('请在同一单元格或源码对象内剪切。');
        return;
      }
    }
    if (this.writeDocClipboard(e, this.activeDocSelectionBounds())) {
      this.deleteContentSelection();
      return;
    }
    var range = this.activeClipboardRange();
    if (!range) return;
    if (!this.writeCleanClipboard(e,range)) { e.preventDefault(); return; }

    if (this.editing < 0) {
      if (this.contentSelectionBlocks(range).length) this.deleteContentSelection();
      return;
    }

    if (this.rich) {
      var view = this.activeView();
      if (!view || !view.contains(range.commonAncestorContainer)) return;
      var delRange = range.cloneRange();
      function expandBoundary(isStart) {
        var c = isStart ? delRange.startContainer : delRange.endContainer;
        var el = c.nodeType === 1 ? c : c.parentElement;
        var delim = el && el.closest ? el.closest('.mf-delimiter') : null;
        if (!delim || !view.contains(delim)) return;
        const owner = MF.editContent.markerOwner(view,delim);
        if (!owner) return;
        var role = delim.getAttribute('data-mf-role');
        if (role === 'heading') {
          if (isStart) delRange.setStartAfter(delim); else delRange.setEndAfter(delim);
          return;
        }
        var inImgBar = !!(delim.closest && delim.closest('.mf-delimiter-img-bar'));
        var isOpen = inImgBar || role === 'open' || role === 'escape';
        if (isStart) { if (isOpen) delRange.setStartBefore(owner); else delRange.setStartAfter(owner); }
        else { if (isOpen) delRange.setEndBefore(owner); else delRange.setEndAfter(owner); }
      }
      expandBoundary(true);
      expandBoundary(false);
      this.deleteRangeInRichView(view, delRange);
      this.reconcileInlineMarkers(view);
      this.updateContext();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
