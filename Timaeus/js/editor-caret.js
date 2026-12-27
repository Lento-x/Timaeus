/* Caret placement, edge navigation and scrolling within the virtual viewport. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {visibleTextLength} = MF.editContent;

  Editor.prototype.charOffsetAtPoint = MF.editContent.charOffsetAtPoint;
  Editor.prototype.pointAtCharOffset = MF.editContent.pointAtCharOffset;
  Editor.prototype.pointAtLineStart = MF.editContent.pointAtLineStart;
  Editor.prototype.selectionSpans = MF.editContent.selectionSpans;

  Editor.prototype.textOffsetInView = function (view) {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return 0;
    return this.charOffsetAtPoint(view, sel.anchorNode, sel.anchorOffset);
  };

  Editor.prototype.placeCaretAtTextOffset = function (view,targetOffset,allowRoot = false) {
    const point = this.pointAtCharOffset(view,targetOffset);
    if (!point || (!allowRoot && point.node === view)) this.placeCaret(view,targetOffset <= 0);
    else global.getSelection().collapse(point.node,point.offset);
    return true;
  };

  Editor.prototype.clickPaperBottom = function (e) {
    if (!this.doc.blockCount() || !this.ui.isDocumentOpen()) return;
    var firstIdx = 0;
    while (firstIdx < this.doc.blockCount() - 1 && this.doc.getBlock(firstIdx).type === 'blank') firstIdx++;
    var firstEl = this.viewport.getMountedElement(firstIdx);
    if (firstEl) {
      var firstRect = firstEl.getBoundingClientRect();
      if (e.clientY < firstRect.top) {
        this.enter(firstIdx, { atStart: true });
        return;
      }
    }
    var lastIdx = this.doc.blockCount() - 1;
    while (lastIdx > 0 && this.doc.getBlock(lastIdx).type === 'blank') lastIdx--;
    var b = this.doc.getBlock(lastIdx);
    if (!b) return;
    if (firstIdx === lastIdx && b.empty) {
      this.enter(firstIdx, { atStart: true });
      return;
    }
    var lastEl = this.viewport.getMountedElement(lastIdx);
    if (lastEl) {
      var rect = lastEl.getBoundingClientRect();
      if (e.clientY < rect.bottom + 8) return;
    }
    if (this.ui.getMode() === 'source' || b.type === 'paragraph') {
      this.enter(lastIdx, { atStart: false });
      return;
    }
    // Last block is heading, code, table, math, hr, list, or quote -> append an empty paragraph below!
    if (this.isEditing() && !this.commit(false)) return;
    const receipt = this.doc.appendEmptyParagraphAfter(lastIdx,true);
    if (receipt) this.restoreAfterWrite(mountAttempt => this.enterKeepingScroll(receipt.focusIndex,{atStart:true,mountAttempt}));
  };

  Editor.prototype.ensureCaretVisible = function () {
    var scroller = this.viewport && this.viewport.getScroller ? this.viewport.getScroller() : null;
    if (!scroller || !scroller.getBoundingClientRect) return;
    var sRect = scroller.getBoundingClientRect();
    if (!sRect.height) return;
    var rect = null;
    var fromLine = false;
    var sel = global.getSelection();
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      var rects = r.getClientRects();
      if (rects.length) {
        rect = rects[0];
        fromLine = true;
      } else {
        var br = r.getBoundingClientRect();
        if (br && (br.height || br.top || br.bottom)) { rect = br; fromLine = true; }
      }
      if (!rect || (!rect.height && !rect.top && !rect.bottom)) {
        var node = r.startContainer;
        var host = node && (node.nodeType === 1 ? node : node.parentElement);
        var lineEl = host && host.closest ? host.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre,.mf-view') : null;
        if (lineEl) rect = lineEl.getBoundingClientRect();
      }
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom)) {
      var active = document.activeElement;
      if (active && this.viewport.getContent().contains(active)) rect = active.getBoundingClientRect();
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom)) return;
    if (!fromLine && rect.height > 64) {
      // Fallback element (e.g. multi-line paragraph or textarea): only scroll if completely outside viewport.
      if (rect.bottom >= sRect.top + 24 && rect.top <= sRect.bottom - 24) return;
    }
    if (rect.top >= sRect.top + 4 && rect.bottom <= sRect.bottom - 4) return;
    if (rect.height <= sRect.height - 24) {
      if (rect.bottom > sRect.bottom - 4) {
        this.viewport.scrollBy(rect.bottom - (sRect.bottom - 12));
      } else if (rect.top < sRect.top + 4) {
        this.viewport.scrollBy(rect.top - (sRect.top + 12));
      }
    } else if (rect.bottom < sRect.top + 24) {
      this.viewport.scrollBy(rect.bottom - (sRect.top + 24));
    } else if (rect.top > sRect.bottom - 24) {
      this.viewport.scrollBy(rect.top - (sRect.bottom - 24));
    }
  };

  // Set the initial selection before enter captures the first history
  // entry. Top-level code and math fields already choose their own caret.
  Editor.prototype.enterObject = function (target,type,index = 0) {
    this.enterKeepingScroll(target,{placeCaret:view => {
      if (type === 'table') {
        const table = view.querySelectorAll('table.mf-table')[index];
        this.focusCell(table.rows[1]?.cells[0] || table.rows[0].cells[0],true);
      } else {
        const math = view.querySelectorAll('.mf-math-block')[index];
        this.placeCaret(math.nextElementSibling,true);
      }
    }});
  };

  Editor.prototype.enterKeepingScroll = function (idx, opts) {
    if (!this.viewport.getMountedElement || !this.viewport.getMountedElement(idx)) {
      if (this.viewport.scrollToIndex) this.viewport.scrollToIndex(idx, 'nearest');
    }
    this.enter(idx, opts);
    this.revealEditingCaret();
  };

  Editor.prototype.revealEditingCaret = function () {
    if (this.ui && this.ui.getSettings && this.ui.getSettings().typewriter) {
      this.keepTypewriterScroll();
    } else {
      this.ensureCaretVisible();
    }
  };

  Editor.prototype.keepTypewriterScroll = function () {
    if (!this.ui.getSettings().typewriter) return;
    var sel = global.getSelection();
    var rect = null;
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      var rects = r.getClientRects();
      rect = rects.length ? rects[0] : r.getBoundingClientRect();
    }
    if (!rect || (!rect.top && !rect.bottom)) {
      var active = document.activeElement;
      if (active && this.viewport.getContent().contains(active)) rect = active.getBoundingClientRect();
    }
    if (!rect || (!rect.top && !rect.bottom)) return;
    var scroller = this.viewport.getScroller();
    var sRect = scroller.getBoundingClientRect();
    var targetCenter = sRect.top + sRect.height * 0.45;
    var delta = (rect.top + rect.height / 2) - targetCenter;
    if (Math.abs(delta) > 18) {
      this.viewport.scrollBy(delta);
    }
  };

  // Place the reading selection while the view cannot take focus. A
  // programmatic selection inside an editable host would focus it early.
  Editor.prototype.placeInitialSelection = function (view, range, opts) {
    if (opts.placeCaret) opts.placeCaret(view);
    else if (opts.caretOffset != null) this.placeCaretAtTextOffset(view,opts.caretOffset);
    else if (!this.restoreRange(view,range)) this.placeCaret(view,!!opts.atStart);
  };

  // Windows IME reads the surrounding text on focus. Reveal markers first,
  // then hand it a clean host and restore the exact endpoints and direction.
  Editor.prototype.focusRichView = function (view) {
    const sel = global.getSelection();
    const {anchorNode,anchorOffset,focusNode,focusOffset} = sel;
    const inside = view.contains(anchorNode) && view.contains(focusNode);
    const caret = inside && sel.isCollapsed ? MF.editContent.linkCaretOffset(anchorNode,anchorOffset) : null;
    if (inside) sel.removeAllRanges();
    try { view.focus({preventScroll:true}); } catch (_) { view.focus(); }
    if (caret != null) sel.collapse(anchorNode,caret);
    else if (inside) MF.editContent.restoreSelectionPoints(sel,anchorNode,anchorOffset,focusNode,focusOffset);
  };

  Editor.prototype.restoreRange = function (view, range) {
    if (!range || !view.contains(range.commonAncestorContainer)) return false;
    if (range.collapsed && range.startContainer.nodeType === 1 && range.startOffset === 0) {
      if (range.startContainer.tagName === 'P') {
        var qMarker = range.startContainer.querySelector(':scope > .mf-quote-marker');
        if (qMarker && range.startContainer.firstChild === qMarker) {
          this.placeCaretInQuoteParagraph(range.startContainer, true);
          return true;
        }
      } else if (/^H[1-6]$/.test(range.startContainer.tagName)) {
        var hMarker = range.startContainer.querySelector(':scope > .mf-delimiter-heading');
        if (hMarker && range.startContainer.firstChild === hMarker) {
          var nextBody = hMarker.nextSibling;
          var hr = document.createRange();
          if (nextBody && nextBody.nodeType === 3) hr.setStart(nextBody, 0);
          else hr.setStart(range.startContainer, 1);
          hr.collapse(true);
          var hSel = global.getSelection();
          hSel.removeAllRanges(); hSel.addRange(hr);
          return true;
        }
      }
    }
    var sel = global.getSelection();
    if (MF.editContent.selectionReversed(sel,range) && sel.setBaseAndExtent) {
      sel.setBaseAndExtent(range.endContainer,range.endOffset,range.startContainer,range.startOffset);
    } else {
      sel.removeAllRanges(); sel.addRange(range);
    }
    return true;
  };

  Editor.prototype.placeCaret = function (view,atStart) {
    // Descend through every wrapper. A caret directly in a UL or OL would
    // insert a zero-width sibling of LI and leave a phantom list on exit.
    const edge = root => atStart ? root.firstElementChild : root.lastElementChild;
    let target = view.matches('li,p,h1,h2,h3,h4,h5,h6,td,th') ? view : edge(view) || view;
    while (target.firstElementChild) {
      if (target.matches('.mf-footnote-def')) {
        const note = target.querySelector(':scope > .mf-fn-body');
        if (!note?.firstElementChild) break;
        target = edge(note);
      } else if (target.matches('blockquote,ul,ol')) target = edge(target);
      else if (target.matches('li')) {
        let child = edge(target);
        if (child.matches('.mf-task')) child = child.nextElementSibling;
        if (!child) break;
        target = child;
      } else if (target.matches('.mf-table-wrap')) {
        const cells = target.querySelectorAll('th,td');
        if (!cells.length) break;
        target = cells[atStart ? 0 : cells.length-1];
      } else break;
    }
    if (target.tagName === 'HR') {
      var afterP = document.createElement('p');
      afterP.className = 'mf-p';
      view.appendChild(afterP);
      target = afterP;
    }
    placeAtEdge(target,atStart,false);
  };

  // The caret belongs after editor chrome and before any placeholder BR.
  // A real text edge needs no extra node. A temporary pad next to it
  // can leave the IME on the wrong text when the selection moves.
  // Empty blocks and styled edges still need a neutral insertion point.
  function placeAtEdge(target,atStart,afterPad) {
    const sel = global.getSelection();
    if (!sel || !target) return;
    let ref = null;
    const empty = !MF.editContent.hasContent(target);
    if (empty) {
      for (const child of Array.from(target.childNodes)) {
        if (child.nodeType === 3 && !visibleTextLength(child.nodeValue)) child.remove();
        if (child.tagName === 'BR') {
          if (ref) child.remove();
          else ref = child;
        }
      }
      if (!ref) ref = target.appendChild(document.createElement('br'));
    } else {
      if (atStart) {
        ref = target.firstChild;
        while (ref?.matches?.('.mf-quote-marker,.mf-task,.mf-fn-label,.mf-delimiter')) ref = ref.nextSibling;
      } else if (target.lastChild?.tagName === 'BR' && !MF.editContent.explicitBreak(target.lastChild)) {
        ref = target.lastChild;
      }
      const text = atStart ? ref : target.lastChild;
      if (text?.nodeType === 3) {
        sel.collapse(text,atStart ? 0 : text.length);
        return;
      }
    }
    const caret = target.insertBefore(document.createTextNode('\u200b'),ref);
    sel.collapse(caret,afterPad || !empty && !atStart ? 1 : 0);
  }

  function createQuoteMarker(text) {
    var marker = document.createElement('span');
    marker.className = 'mf-quote-marker';
    marker.contentEditable = 'true';
    marker.spellcheck = false;
    marker.textContent = text;
    return marker;
  }

  Editor.prototype.placeCaretInQuoteParagraph = function (p, atStart) {
    placeAtEdge(p,atStart,true);
  };
  Editor.prototype.prepareQuoteMarkers = function (view) {
    var paragraphs = view.querySelectorAll('blockquote > p');
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i];
      var marker = p.querySelector(':scope > .mf-quote-marker');
      if (marker) { marker.contentEditable = 'true'; continue; }
      var depth = 0, parent = p.parentElement;
      while (parent && parent.tagName === 'BLOCKQUOTE') { depth++; parent = parent.parentElement; }
      p.insertBefore(createQuoteMarker(new Array(depth + 1).join('> ')), p.firstChild);
    }
  };

  Editor.prototype.moveVertical = function (up, appendAtEnd) {
    var from = this.editing;
    var idx = from;
    for (var guard = 0; guard < this.doc.blockCount(); guard++) {
      idx += up ? -1 : 1;
      if (idx < 0 || idx >= this.doc.blockCount()) {
        if (!appendAtEnd || !this.commit(false)) return false;
        const receipt = this.doc.appendEmptyParagraphAfter(from);
        if (!receipt) return false;
        this.restoreAfterWrite(mountAttempt => this.enterKeepingScroll(receipt.focusIndex,{atStart:true,mountAttempt}));
        return true;
      }
      if (this.ui.getMode() === 'source' ? !(this.doc.getBlock(idx).empty && !this.doc.getBlock(idx).raw && this.doc.blockCount() > 1) : this.doc.getBlock(idx).type !== 'blank') break;
    }
    var targetBlock = this.doc.getBlock(idx);
    var targetId = targetBlock ? targetBlock.id : null;
    if (!this.commit(false)) return false;
    var target = (targetId !== null && this.doc.indexOfId) ? this.doc.indexOfId(targetId) : idx;
    if (target < 0) return false;
    this.enterKeepingScroll(target, { atStart: !up });
    return true;
  };

  Editor.prototype.selectText = function (view, query, occurrence, focus, caseSensitive) {
    if (!view || !query) return false;
    var walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    var nodes = [], text = '', node;
    while ((node = walker.nextNode())) {
      var parent = node.parentElement;
      if (parent && parent.closest('.katex, .mf-code-bar, .mf-table-tools, script, style, .mf-delimiter, .mf-quote-marker, .mf-fn-label, .mf-fn-back')) continue;
      nodes.push({ node: node, start: text.length });
      text += node.nodeValue;
    }
    var at = -1, from = 0, remaining = occurrence || 0;
    var hay = caseSensitive ? text : text.toLowerCase();
    var needle = caseSensitive ? query : query.toLowerCase();
    do { at = hay.indexOf(needle, from); if (at >= 0) from = at + Math.max(1, needle.length); } while (at >= 0 && remaining-- > 0);
    if (at < 0) return false;
    var end = at + query.length;
    var range = document.createRange(), started = false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], len = n.node.nodeValue.length;
      if (!started && at >= n.start && at < n.start + len) { range.setStart(n.node, at - n.start); started = true; }
      if (started && end >= n.start && end <= n.start + len) { range.setEnd(n.node, end - n.start); break; }
    }
    if (!started) return false;
    var sel = global.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    if (focus !== false) view.focus({ preventScroll: true });
    return true;
  };

})(typeof window !== 'undefined' ? window : globalThis);
