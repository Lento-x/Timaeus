/* Logical points, range navigation and editing across virtualized blocks. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {DOC_SELECTION_SKIP,SELECTION_ATOM,selectionReversed,restoreSelectionPoints,objectEdge,selectionPoint} = MF.editContent;
  const {RICH_FIXED_CONTENT} = MF.editSession;
  const {sourceSliceOffset} = MF.blockSyntax;

  const prose = block => block.type === 'paragraph' || block.type === 'heading';

  Editor.prototype.richBoundary = function (view, up) {
    var sel = global.getSelection();
    if (!sel || !sel.isCollapsed || !view.contains(sel.anchorNode)) return false;
    return !MF.editContent.hasSide(view, sel.anchorNode, sel.anchorOffset, up, view.tagName === 'LI' ? view : null);
  };

  Editor.prototype.caretRangeAtPoint = function (x, y) {
    if (document.caretRangeFromPoint) {
      try { return document.caretRangeFromPoint(x, y); } catch (_) { return null; }
    }
    if (document.caretPositionFromPoint) {
      try {
        var pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode) {
          var r = document.createRange();
          r.setStart(pos.offsetNode, pos.offset);
          r.collapse(true);
          return r;
        }
      } catch (_) {}
    }
    return null;
  };

  Editor.prototype.isScrollbarEvent = function (e) {
    var scroller = this.viewport.getScroller();
    if (e.target !== scroller) return false;
    var rect = scroller.getBoundingClientRect();
    return e.clientX >= rect.left + scroller.clientWidth || e.clientY >= rect.top + scroller.clientHeight;
  };

  Editor.prototype.blockSelectionRoot = function (el) {
    return el.querySelector('.mf-view') || el;
  };

  Editor.prototype.docBlockRoot = function (idx, opts) {
    var el = this.viewport.getMountedElement(idx);
    if (el) return this.blockSelectionRoot(el);
    var root = document.createElement('div');
    root.innerHTML = MF.renderBlock(this.doc.getLi(), this.doc.getBlock(idx), opts, 0);
    return root;
  };

  Editor.prototype.docBlockRange = function (root, start, end, left, right) {
    var range = document.createRange();
    range.selectNodeContents(root);
    if (start > 0 || left?.boundary) {
      var a = selectionPoint(root,left || {charOffset:start});
      range.setStart(a.node, a.offset);
    }
    if (end !== Infinity) {
      var f = selectionPoint(root,right || {charOffset:end});
      range.setEnd(f.node, f.offset);
    }
    return range;
  };

  Editor.prototype.markdownFromSelectionRange = function (range, opts) {
    if (range.collapsed) return '';
    var root = document.createElement('div');
    root.appendChild(MF.editContent.cloneRangeWithInlineAncestors(range, this.viewport.getContent()));
    root.querySelectorAll(DOC_SELECTION_SKIP).forEach(function (el) { el.remove(); });
    if (!root.textContent.replace(/\u200b/g, '') && !root.querySelector('img,hr,.mf-math-block')) return '';
    // A partial range contains only the selected fragment of a note.
    root.querySelectorAll('[data-mf-fn-source]').forEach(function (el) { el.removeAttribute('data-mf-fn-source'); });
    return MF.viewToMarkdown(root, opts);
  };

  Editor.prototype.edgeTextPoint = function (view, atStart) {
    return this.pointAtCharOffset(view, atStart ? 0 : Infinity);
  };

  Editor.prototype.docPointFromDom = function (node, offset) {
    var idx = this.blockIndexFrom(node && (node.nodeType === 1 ? node : node.parentElement));
    var el = this.viewport.getMountedElement(idx);
    var b = this.doc.getBlock(idx);
    if (!el || !b) return null;
    var root = this.blockSelectionRoot(el);
    if (!root.contains(node)) return null;
    return {blockIdx:idx,blockId:b.id,charOffset:this.charOffsetAtPoint(root,node,offset),boundary:objectEdge(root,node,offset),
      ...MF.editContent.textAffinity(node,offset)};
  };

  Editor.prototype.selectionBounds = function (includeCaret = false) {
    const logical = this.getDocSelectionBounds();
    if (logical) return logical;
    const sel = global.getSelection();
    if (!sel.rangeCount || (sel.isCollapsed && !includeCaret)) return null;
    const r = sel.getRangeAt(0);
    const start = this.docPointFromDom(r.startContainer, r.startOffset);
    const end = r.collapsed ? start : this.docPointFromDom(r.endContainer, r.endOffset);
    if (!start || !end) return null;
    return {start,end,reversed:selectionReversed(sel,r)};
  };

  Editor.prototype.resolveDocPoint = function (x, y) {
    var pt = this.resolveSelectionPoint(x, y);
    return pt && this.docPointFromDom(pt.node, pt.offset);
  };

  Editor.prototype.resolveBlockIdx = function (pt) {
    var idx = pt.blockId == null ? -1 : this.doc.indexOfId(pt.blockId);
    return idx >= 0 ? idx : Math.min(this.doc.blockCount() - 1, Math.max(0, pt.blockIdx));
  };

  Editor.prototype.getDocSelectionBounds = function () {
    if (!this._docSel || !this.doc.blockCount()) return null;
    var anchor = Object.assign({}, this._docSel.anchor, { blockIdx: this.resolveBlockIdx(this._docSel.anchor) });
    var focus = Object.assign({}, this._docSel.focus, { blockIdx: this.resolveBlockIdx(this._docSel.focus) });
    if (anchor.blockIdx === focus.blockIdx && anchor.charOffset === focus.charOffset) return null;
    var reversed = anchor.blockIdx > focus.blockIdx ||
      (anchor.blockIdx === focus.blockIdx && anchor.charOffset > focus.charOffset);
    return { start: reversed ? focus : anchor, end: reversed ? anchor : focus, reversed: reversed };
  };

  Editor.prototype.showSelection = function (start,end,reversed) {
    this._selAnchor = reversed ? end : start;
    this._docSel = {anchor:this._selAnchor,focus:reversed ? start : end};
    this.syncDocSelectionVisual();
  };

  Editor.prototype.rememberNativeAnchor = function (sel,idx) {
    if (this._docSel || !sel?.anchorNode) return;
    const point = this.docPointFromDom(sel.anchorNode,sel.anchorOffset);
    if (point && (idx == null || point.blockIdx === idx)) this._selAnchor = point;
  };

  Editor.prototype.startDragSelection = function (anchor,x,y,fromEditing,manual) {
    this._selAnchor = anchor;
    this._dragOrigin = {anchorDocPoint:anchor,idx:this.resolveBlockIdx(anchor),
      blockId:anchor.blockId,x,y,fromEditing,manual,crossed:false};
  };

  // Captured before preparing history. An intentional move before the
  // write invalidates it. A host that clears a rejected range owes it back.
  Editor.prototype.guardDocSelection = function (bounds,version) {
    const selection = this._docSel;
    if (!selection && !bounds) return null;
    const anchor = this._selAnchor, original = version || this.editVersion();
    return {
      current:() => selection === this._docSel && (!selection || !bounds || this.sameDocSelection(bounds)),
      restore:() => {
        if (!selection || this._docSel || !this.isCurrentEdit(original)) return;
        this._docSel = selection;
        this._selAnchor = anchor;
        this.syncDocSelectionVisual();
      }
    };
  };

  // Block indices are transient. History never retains a DOM range or an
  // index that could refer to a different paragraph after replay.
  Editor.prototype.selectionBookmark = function (bounds) {
    if (!bounds) return;
    const point = ({blockId,charOffset,bias,depth,atStart,boundary}) => ({blockId,charOffset,bias,depth,atStart,boundary});
    return {selection:{start:point(bounds.start),end:point(bounds.end),
      reversed:!!bounds.reversed,source:this.ui.getMode() === 'source'}};
  };

  Editor.prototype.restoreSelectionBookmark = function ({start,end,reversed,source}) {
    if (source !== (this.ui.getMode() === 'source')) return;
    const resolve = p => ({...p,blockIdx:this.doc.indexOfId(p.blockId)});
    const a = resolve(start), b = resolve(end);
    if (a.blockIdx < 0 || b.blockIdx < a.blockIdx) return;
    const focus = reversed ? a : b;
    if (!this.viewport.getMountedElement(focus.blockIdx)) this.viewport.scrollToIndex(focus.blockIdx,'nearest');
    this.showSelection(a,b,reversed);
  };

  function sameBounds(live,saved) {
    if (!live || !saved) return live === saved;
    const same = (a,b) => a.blockId === b.blockId && a.blockIdx === b.blockIdx && a.charOffset === b.charOffset &&
      a.bias === b.bias && a.depth === b.depth && a.atStart === b.atStart && a.boundary?.kind === b.boundary?.kind &&
      a.boundary?.index === b.boundary?.index && a.boundary?.after === b.boundary?.after;
    return live.reversed === saved.reversed && same(live.start,saved.start) && same(live.end,saved.end);
  }

  Editor.prototype.sameDocSelection = function (saved) {
    return sameBounds(this.getDocSelectionBounds(),saved);
  };

  // A delayed insert has no right to follow the cursor. Neither a native
  // selection change nor a move between fields has to change the draft.
  function liveSelectionCheck(editor,bounds,active) {
    if (bounds) {
      const selection = editor._docSel, lines = editor.doc.getLi();
      return () => editor.editing < 0 && editor._docSel === selection && editor.doc.getLi() === lines &&
        editor.canUseDocSelection() && editor.sameDocSelection(bounds);
    }
    if (editor.editing >= 0 && !editor.rich) {
      const field = () => editor.rawHistoryInput(editor.viewport.getMountedElement(editor.editing));
      const input = field();
      if (!input || (active && active !== input)) return () => false;
      const {selectionStart,selectionEnd,selectionDirection} = input;
      return () => input === field() &&
        input.selectionStart === selectionStart && input.selectionEnd === selectionEnd &&
        input.selectionDirection === selectionDirection;
    }
    const saved = editor.selectionBounds(true), index = editor.lastIndex;
    if (editor.rich && !saved) return () => false;
    return () => editor.lastIndex === index && !editor._docSel &&
      sameBounds(editor.selectionBounds(true),saved);
  }

  Editor.prototype.insertionCheck = function (sourceCheck,bounds = this.getDocSelectionBounds()) {
    if (this.composing) return () => false;
    const version = this.editVersion(), file = this.window.getFilePath(), mode = this.ui.getMode(), rich = this.rich;
    const active = document.activeElement;
    const matches = sourceCheck || liveSelectionCheck(this,bounds,active);
    return () => this.window.isCurrentEditor(this) && this.window.getFilePath() === file &&
      mode === this.ui.getMode() && rich === this.rich && !this.composing && !this.ui.isModalOpen() &&
      document.activeElement === active && this.isCurrentEdit(version) && matches();
  };

  Editor.prototype.hasDocSelection = function () {
    return !!this.getDocSelectionBounds();
  };

  Editor.prototype.hasMultiBlockDocSelection = function () {
    var bounds = this.getDocSelectionBounds();
    return !!(bounds && bounds.start.blockIdx !== bounds.end.blockIdx);
  };

  Editor.prototype.clearDocSelection = function (keepAnchor) {
    if (this._docSel) {
      this._docSel = null;
      this.syncSelectionInput();
      global.getSelection?.()?.removeAllRanges();
    }
    if (!keepAnchor) this._selAnchor = null;
  };

  Editor.prototype.canUseDocSelection = function () {
    var active = document.activeElement;
    return !!(this.ui.getMode() && !this.ui.isModalOpen() && this.ui.isDocumentOpen() &&
      !(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)));
  };

  Editor.prototype.activeDocSelectionBounds = function () {
    return this._docSel && this.canUseDocSelection() ? this.getDocSelectionBounds() : null;
  };

  Editor.prototype.selectDocument = function () {
    let last = this.doc.blockCount() - 1;
    if (last < 0 || (!last && this.doc.getBlock(0).empty)) return false;
    const eof = this.doc.getBlock(last);
    if (last && (eof.empty || eof.type === 'blank') && !this.doc.getBlockText(eof)) last--;
    // Blank lines belong to the manuscript. Only the visible highlight
    // may skip them, never the range used for copy, cut or undo.
    this.showSelection({blockIdx:0,blockId:this.doc.getBlock(0).id,charOffset:0},
      {blockIdx:last,blockId:this.doc.getBlock(last).id,charOffset:Infinity});
    return true;
  };

  Editor.prototype.closeSelectionEditor = function (pointedIndex) {
    // A clean draft may still own unconfirmed IME text. Let the platform
    // finish the composition before blur or a click switches paragraphs.
    if (this.composing) return false;
    var el = this.viewport.getMountedElement(this.editing);
    var view = this.rich && el && el.querySelector('.mf-view');
    if (!view || this.changed) return this.commit(false,pointedIndex);
    this.exitRichInPlace(el, view);
    return true;
  };

  Editor.prototype.startShiftSelection = function (e) {
    var sel = global.getSelection();
    var view = this.rich && this.activeView();
    var nativeAnchor = sel && this.docPointFromDom(sel.anchorNode, sel.anchorOffset);
    var anchor = (view && view.contains(sel.anchorNode) && nativeAnchor) ||
      (this._docSel && this._docSel.anchor) || nativeAnchor || this._selAnchor;
    var focus = this.resolveDocPoint(e.clientX, e.clientY);
    if (!anchor || !focus) return;

    var sameEditingBlock = view && this.editing === this.resolveBlockIdx(anchor) &&
      this.editing === this.resolveBlockIdx(focus);
    e.preventDefault();
    if (!sameEditingBlock && this.editing >= 0 && !this.closeSelectionEditor()) return;
    this._shiftClicked = true;
    var idx = this.resolveBlockIdx(anchor);
    if (idx === this.resolveBlockIdx(focus)) {
      this._selAnchor = anchor;
      this.clearDocSelection(true);
      var el = this.viewport.getMountedElement(idx);
      if (el) {
        var root = this.blockSelectionRoot(el);
        var a = selectionPoint(root,anchor);
        var f = selectionPoint(root,focus);
        restoreSelectionPoints(sel, a.node, a.offset, f.node, f.offset);
      }
      this.scheduleContext();
      return;
    }

    this._shiftSelecting = true;
    this.showSelection(anchor,focus);
  };

  Editor.prototype.syncDocSelectionVisual = function () {
    if (!this._docSel || this._syncingDocSel) return;
    var bounds = this.getDocSelectionBounds();
    this.syncSelectionInput(bounds);
    var first = null, last = null, firstIdx = Infinity, lastIdx = -1;
    if (bounds) {
      this.viewport.forEachMounted(function (el, idx) {
        if (idx < bounds.start.blockIdx || idx > bounds.end.blockIdx || el.classList.contains('mf-block-blank')) return;
        if (idx < firstIdx) { first = el; firstIdx = idx; }
        if (idx > lastIdx) { last = el; lastIdx = idx; }
      });
    }
    var sel = global.getSelection();
    this._syncingDocSel = true;
    try {
      if (!first || !last) {
        if (sel.rangeCount) sel.removeAllRanges();
      } else {
        var firstRoot = this.blockSelectionRoot(first);
        var lastRoot = this.blockSelectionRoot(last);
        var start = selectionPoint(firstRoot,firstIdx === bounds.start.blockIdx ? bounds.start : {charOffset:0});
        var end = selectionPoint(lastRoot,lastIdx === bounds.end.blockIdx ? bounds.end : {charOffset:Infinity});
        var a = bounds.reversed ? end : start;
        var f = bounds.reversed ? start : end;
        if (sel.anchorNode !== a.node || sel.anchorOffset !== a.offset || sel.focusNode !== f.node || sel.focusOffset !== f.offset) {
          restoreSelectionPoints(sel, a.node, a.offset, f.node, f.offset);
        }
      }
    } finally {
      this._syncingDocSel = false;
    }
    if (this.composing) this.paintSelectionInput();
    this.scheduleContext();
  };

  Editor.prototype.exitRichInPlace = function (el, view) {
    if (!el || !view) return;
    this.retainDraftRedo();
    this.updateInlineMarkers(null, []);
    var qMarkers = view.querySelectorAll('.mf-quote-marker');
    for (var q = 0; q < qMarkers.length; q++) qMarkers[q].remove();
    view.removeAttribute('contenteditable');
    var editableChildren = view.querySelectorAll(RICH_FIXED_CONTENT + ', .mf-fnref');
    for (var i = 0; i < editableChildren.length; i++) editableChildren[i].removeAttribute('contenteditable');
    this.endEditSession();
    this.cleanupWidgets(el);
    if (document.activeElement && el.contains(document.activeElement) && document.activeElement.blur) {
      document.activeElement.blur();
    }
    this.ui.updateChrome();
    this.scheduleContext();
  };

  Editor.prototype.beginCrossBlockDrag = function (origin) {
    if (!this.closeSelectionEditor(origin.idx)) return false;
    origin.idx = this.resolveBlockIdx(origin.anchorDocPoint);
    return true;
  };

  Editor.prototype.resolveSelectionPoint = function (clientX, clientY) {
    var content = this.viewport.getContent();
    var scroller = this.viewport.getScroller();
    if (!content || !scroller) return null;
    var sRect = scroller.getBoundingClientRect();
    var cx = Math.max(sRect.left + 2, Math.min(sRect.left + scroller.clientWidth - 2, clientX));
    var cy = Math.max(sRect.top + 2, Math.min(sRect.top + scroller.clientHeight - 2, clientY));

    var hit = document.elementFromPoint(cx, cy);
    var hitBlock = hit && hit.closest('.mf-block:not(.mf-block-blank)');
    var atom = hitBlock && hit.closest(SELECTION_ATOM+',input.mf-task');
    if (atom && content.contains(atom)) {
      atom = atom.closest('.mf-math-block') || atom;
      var rect = atom.getBoundingClientRect();
      var index = Array.prototype.indexOf.call(atom.parentNode.childNodes, atom);
      return { node: atom.parentNode, offset: index + (cx >= rect.left + rect.width / 2 ? 1 : 0) };
    }

    var r = this.caretRangeAtPoint(cx, cy);
    if (r && r.startContainer && content.contains(r.startContainer) && r.startContainer !== content) {
      var el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      var blk = el && el.closest ? el.closest('.mf-block') : null;
      if (blk && (!hitBlock || blk === hitBlock) && !blk.classList.contains('mf-block-blank') &&
          this.blockSelectionRoot(blk).contains(r.startContainer)) {
        return { node: r.startContainer, offset: r.startOffset };
      }
    }

    var nodes = content.querySelectorAll('.mf-block:not(.mf-block-blank)');
    if (!nodes.length) return null;
    var targetBlock = null, position = 'inside', bestDist = Infinity;
    for (var i = 0; i < nodes.length; i++) {
      var br = nodes[i].getBoundingClientRect();
      if (br.height <= 0) continue;
      if (cy >= br.top && cy <= br.bottom) {
        targetBlock = nodes[i];
        position = 'inside';
        break;
      }
      var d = cy < br.top ? (br.top - cy) : (cy - br.bottom);
      if (d < bestDist) {
        bestDist = d;
        targetBlock = nodes[i];
        position = cy < br.top ? 'above' : 'below';
      }
    }
    if (!targetBlock) return null;
    var view = this.blockSelectionRoot(targetBlock);
    var vr = view.getBoundingClientRect();
    if (position === 'inside' && vr.width > 0) {
      var clampedX = Math.max(vr.left + 2, Math.min(vr.right - 2, cx));
      var r2 = this.caretRangeAtPoint(clampedX, cy);
      if (r2 && view.contains(r2.startContainer)) {
        return { node: r2.startContainer, offset: r2.startOffset };
      }
      return this.edgeTextPoint(view, cx <= vr.left);
    }
    return this.edgeTextPoint(view, position === 'above');
  };

  Editor.prototype.updateDragSelection = function (x, y) {
    var origin = this._dragOrigin;
    if (!this._shiftSelecting && !origin) return false;
    if (origin?.manual && this.dragged && this.editing >= 0 && !this.beginCrossBlockDrag(origin)) return false;
    var focus = this.resolveDocPoint(x, y);
    if (!focus) return false;
    if (this._shiftSelecting && this._docSel) {
      this.showSelection(this._docSel.anchor,focus);
    } else if (origin) {
      if (!origin.crossed && origin.idx !== focus.blockIdx) {
        if (origin.fromEditing && this.editing >= 0 && !this.beginCrossBlockDrag(origin)) return false;
        origin.crossed = true;
        this.dragged = true;
      }
      if (!origin.crossed && !(origin.manual && this.dragged)) return false;
      this.showSelection(origin.anchorDocPoint,focus);
    } else return false;
    return true;
  };

  Editor.prototype.syncSelectionAfterRender = function (first, last) {
    var scrollTop = this.viewport.getScrollTop();
    if (this.mouseSelecting && this._dragLastPoint && scrollTop !== this._dragScrollTop) {
      this._dragScrollTop = scrollTop;
      if (this.updateDragSelection(this._dragLastPoint.x, this._dragLastPoint.y)) return;
    }
    // A clean caret can be remembered after its editing block leaves the
    // overscan window. Keep nearby edits and unsaved changes mounted.
    if (!this.mouseSelecting && this.rich && !this.changed && !this.composing && this._selAnchor &&
        (this.editing < first - 80 || this.editing > last + 80)) {
      var idx = this.editing;
      var el = this.viewport.getMountedElement(idx);
      var view = el && el.querySelector('.mf-view');
      if (view && global.getSelection().isCollapsed) {
        this.exitRichInPlace(el, view);
        this.viewport.invalidate(idx);
      }
    }
    this.syncDocSelectionVisual();
  };

  Editor.prototype.stopDragScroll = function () {
    if (this._dragScrollRaf) {
      cancelAnimationFrame(this._dragScrollRaf);
      this._dragScrollRaf = 0;
    }
  };

  Editor.prototype.updateDragScroll = function () {
    var self = this;
    var scroller = this.viewport.getScroller();
    if (!scroller || !(this._shiftSelecting || (this._dragOrigin && this._dragOrigin.crossed)) || !this._dragLastPoint) {
      this.stopDragScroll();
      return;
    }
    var sRect = scroller.getBoundingClientRect();
    var y = this._dragLastPoint.y;
    var edge = 36;
    var delta = 0;
    if (y < sRect.top + edge) delta = -Math.max(4, Math.round((sRect.top + edge - y) * 0.45));
    else if (y > sRect.bottom - edge) delta = Math.max(4, Math.round((y - (sRect.bottom - edge)) * 0.45));
    if (!delta) { this.stopDragScroll(); return; }
    if (this._dragScrollRaf) return;
    this._dragScrollRaf = requestAnimationFrame(function () {
      self._dragScrollRaf = 0;
      if (!self.mouseSelecting || !(self._shiftSelecting || (self._dragOrigin && self._dragOrigin.crossed)) || !self._dragLastPoint) return;
      if (self.viewport.scrollBy(delta)) {
        self.viewport.render(false);
      }
      self.updateDragScroll();
    });
  };

  Editor.prototype.isViewVisuallyEmpty = function (view) {
    if (!view) return true;
    return !MF.editContent.hasContent(view);
  };

  Editor.prototype.syncEmptyBlockState = function (idx, view) {
    if (idx == null || idx < 0) return;
    var el = this.viewport.getMountedElement(idx);
    if (!el) return;
    var v = view || el.querySelector('.mf-view');
    if (!v) return;
    var emptyNow = !this.composing && this.isViewVisuallyEmpty(v);
    el.classList.toggle('mf-empty-block', emptyNow);
  };

  Editor.prototype.ensureRichViewContainer = function (view) {
    if (!view) return;
    var hasBlockChild = false;
    for (var i = 0; i < view.children.length; i++) {
      if (view.children[i].tagName !== 'BR') { hasBlockChild = true; break; }
    }
    if (!hasBlockChild && !MF.editContent.hasContent(view)) {
      view.innerHTML = '<p class="mf-p"><br></p>';
      this.placeCaret(view, true);
    }
  };

  Editor.prototype.isFullViewSelection = function (view, range) {
    if (!view || !range || range.collapsed) return false;
    if (!view.contains(range.startContainer) || !view.contains(range.endContainer)) return false;
    // Selecting the text of a container does not select the container.
    // Explicit whole-view ranges still clear the block.
    for (const node of [range.startContainer,range.endContainer]) {
      const el = node.nodeType === 1 ? node : node.parentElement;
      const owner = el?.closest('li,blockquote,td,th,pre,.mf-fn-body,.mf-comment,.mf-inline-html-raw,.mf-delimiter');
      if (owner && view.contains(owner)) return false;
    }
    return !MF.editContent.hasSide(view,range.startContainer,range.startOffset,true) &&
      !MF.editContent.hasSide(view,range.endContainer,range.endOffset,false);
  };

  Editor.prototype.clearRichView = function (view, range) {
    if (!view) return;
    this.syncRichHistoryCaret(view);
    var sel = global.getSelection();
    if (range && sel) { sel.removeAllRanges(); sel.addRange(range); }
    var first = view.children.length === 1 ? view.firstElementChild : null;
    var keepHeadingTag = first && /^H[1-6]$/.test(first.tagName) ? first.tagName.toLowerCase() : null;
    this.updateInlineMarkers(null, []);
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      this.exec('delete');
    }
    if (keepHeadingTag) {
      var curH = view.querySelector(keepHeadingTag);
      var curText = (view.textContent || '').replace(/\u200b/g, '');
      if (!curH || curText.length > 0 || view.querySelector('img,.katex,.mf-fnref')) {
        view.innerHTML = '<' + keepHeadingTag + ' class="mf-h mf-' + keepHeadingTag + '"><br></' + keepHeadingTag + '>';
      } else {
        curH.innerHTML = '<br>';
      }
      this.placeCaret(view, true);
    } else {
      if (!this.isViewVisuallyEmpty(view) || !view.querySelector('p')) {
        view.innerHTML = '<p class="mf-p"><br></p>';
      }
      this.ensureRichViewContainer(view);
      this.placeCaret(view, true);
    }
    this.syncEmptyBlockState(this.editing, view);
    this.markChanged();
  };

  Editor.prototype.deleteRangeInRichView = function (view, range) {
    if (!view || !range || range.collapsed) return false;
    if (this.isFullViewSelection(view, range)) {
      this.clearRichView(view, range);
      return true;
    }
    if (this.editSelectedRange(view,{})) return true;
    var sel = global.getSelection();
    this.syncRichHistoryCaret(view);
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    this.updateInlineMarkers(null, []);
    this.exec('delete');
    this.ensureRichViewContainer(view);
    this.normalizeRichView(view);
    this.syncEmptyBlockState(this.editing, view);
    this.markChanged();
    return true;
  };

  Editor.prototype.contentSelectionBlocks = function (range) {
    if (!range || range.collapsed || !this.viewport.getContent()) return [];
    var all = this.viewport.getContent().querySelectorAll('.mf-block:not(.mf-block-blank)');
    var hits = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!range.intersectsNode(el)) continue;
      var view = el.querySelector('.mf-view') || el;
      var sub = document.createRange();
      sub.selectNodeContents(view);
      try {
        if (range.compareBoundaryPoints(Range.START_TO_START, sub) > 0) {
          sub.setStart(range.startContainer, range.startOffset);
        }
        if (range.compareBoundaryPoints(Range.END_TO_END, sub) < 0) {
          sub.setEnd(range.endContainer, range.endOffset);
        }
      } catch (_) { continue; }
      if (sub.collapsed) continue;
      var idx = parseInt(el.getAttribute('data-idx'), 10);
      if (!isNaN(idx) && idx >= 0) hits.push({ idx: idx, el: el, view: view, range: sub });
    }
    return hits;
  };

  Editor.prototype.deleteContentSelection = function () {
    var bounds = this.getDocSelectionBounds();
    if (bounds) return this.editDocumentRange(bounds,{});
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return false;
    var range = sel.getRangeAt(0);
    var hits = this.contentSelectionBlocks(range);
    if (!hits.length) return false;

    if (hits.length === 1) {
      var h = hits[0];
      var b = this.doc.getBlock(h.idx);
      if (!b) return false;
      if (this.isRichBlock(b)) {
        var subRange = h.range.cloneRange();
        this.enter(h.idx, { range: subRange });
        var view = this.activeView();
        if (!view) return false;
        return this.deleteRangeInRichView(view, subRange);
      }
      const point = charOffset => ({blockId:b.id,blockIdx:h.idx,charOffset});
      const whole = {start:point(0),end:point(Infinity),
        reversed:selectionReversed(sel,range)};
      return this.transact({first:h.idx,bounds:whole,
        write:history => this.doc.convertBlockToEmptyParagraph(h.idx,history)},
        idx => this.enter(idx,{atStart:true}));
    }

    // Translate native endpoints once. Never serialize an unselected
    // middle block or discard a failed partial range as an empty string.
    const point = (hit,start) => {
      const block = this.doc.getBlock(hit.idx);
      if (!block || hit.el.getAttribute('data-id') !== String(block.id)) return null;
      const {view,range} = hit;
      const node = start ? range.startContainer : range.endContainer;
      const offset = start ? range.startOffset : range.endOffset;
      if (!view.contains(node)) return null;
      if (this.isRichBlock(block)) return this.docPointFromDom(node,offset);
      return {blockIdx:hit.idx,blockId:block.id,charOffset:start ? 0 : Infinity};
    };
    const start = point(hits[0],true), end = point(hits.at(-1),false);
    const reversed = selectionReversed(sel,range);
    return !!(start && end && this.editDocumentRange({start,end,reversed},{}));
  };

  Editor.prototype.planDocSelectionReplacement = function ({start,end}) {
    const i = start.blockIdx, j = end.blockIdx;
    const left = this.doc.getBlockText(this.doc.getBlock(i));
    const right = i === j ? left : this.doc.getBlockText(this.doc.getBlock(j));
    const nl = left.match(/\r?\n/)?.[0] || right.match(/\r?\n/)?.[0] || this.doc.preferredEol(i);
    const tail = MF.blockSyntax.terminal(right) || (j+1 < this.doc.blockCount() ? nl : '');
    if (this.ui.getMode() === 'source') {
      const prefix = left.slice(0,sourceSliceOffset(left,start.charOffset));
      const suffix = right.slice(sourceSliceOffset(right,end.charOffset));
      return {prefix,suffix,seamOffset:prefix.replace(/\r\n/g,'\n').length,source:true,nl,tail};
    }
    const opts = {...this.ui.getRenderOpts(),hadNewline:false};
    const container = idx => /^(quote|list|footnote|table)$/.test(this.doc.getBlock(idx).type);
    const length = root => this.charOffsetAtPoint(root,root,root.childNodes.length);
    const part = (root,from,to) => this.markdownFromSelectionRange(this.docBlockRange(root,from,to),opts);
    let prefix = '', suffix = '', seamOffset = 0, root;
    if (container(i) && (start.charOffset || start.boundary || start.bias > 0 || start.atStart)) {
      prefix = this.containerFragment(start,true,opts);
      seamOffset = start.charOffset;
    } else if (start.charOffset > 0) {
      root = this.docBlockRoot(i,opts);
      const size = length(root);
      seamOffset = Math.min(start.charOffset,size);
      prefix = seamOffset === size ? MF.blockSyntax.body(left) : part(root,0,seamOffset);
    }
    if (!end.charOffset) suffix = MF.blockSyntax.body(right);
    else if (end.charOffset !== Infinity && container(j)) suffix = this.containerFragment(end,false,opts);
    else if (end.charOffset !== Infinity) {
      const last = i === j && root || this.docBlockRoot(j,opts);
      if (end.charOffset < length(last)) suffix = part(last,end.charOffset,Infinity);
    }
    if (prefix == null || suffix == null) {
      this.ui.toast('无法保留选区外的任务或单元格，请选择完整对象或在对象内编辑。');
      return null;
    }
    return {prefix,suffix,seamOffset,source:false,nl,tail};
  };

  Editor.prototype.replaceBlockSelection = function (bounds,action) {
    const start = bounds.start.blockIdx, end = bounds.end.blockIdx;
    const plan = this.planDocSelectionReplacement(bounds);
    if (!plan) return false;
    const {source,prefix,suffix,seamOffset,nl,tail} = plan;
    if (action.text || action.markdown || action.enter) {
      const gap = nl+nl;
      const value = action.markdown ?? MF.escapeMarkdownText(action.text || '',this.ui.getRenderOpts());
      const insert = action.keepEol && action.blocks ? value : value.replace(/\r\n?|\n/g,nl);
      if (action.blocks && !source) return this.placeBlocks({first:start,last:end,bounds},
        {prefix,suffix,nl,terminal:tail,value:insert});
      const before = prefix + insert + (action.enter ? gap : '');
      const raw = before + suffix + tail;
      const pos = new MF.LineIndex(before).position(before.length,this.doc.sourceLineOf(start)-1);
      return this.transact({first:start,last:end,raw,bounds},
        () => this.restoreSourcePosition({source:[{anchor:pos,head:pos}]}));
    }
    let raw = prefix + suffix;
    if (!source && raw) {
      const first = this.doc.getBlock(start), last = this.doc.getBlock(end);
      // Preserve a surviving container and keep unrelated inline markers
      // apart when their concatenation would change the meaning.
      if (prefix && suffix) {
        const content = last.type === 'heading' ? MF.blockSyntax.headingParts(suffix)?.text ?? suffix : suffix;
        const joined = prose(first) && prose(last)
          ? MF.blockSyntax.joinProse(prefix,content,first.type === 'heading',this.ui.getRenderOpts()) : null;
        raw = joined ?? prefix + nl + nl + suffix;
      }
      raw += tail;
    }
    return this.transact({first:start,last:end,raw,bounds}, idx =>
      this.enterKeepingScroll(idx,raw ? {caretOffset:seamOffset} : {atStart:true}));
  };

  Editor.prototype.replaceDocSelectionWithImage = function (bounds, saved) {
    var start = bounds.start.blockIdx, end = bounds.end.blockIdx;
    var plan = this.planDocSelectionReplacement(bounds);
    if (!plan) { this.toastUnusedPastedImage(saved); return false; }
    var first = this.doc.getBlock(start), last = this.doc.getBlock(end);
    var prefix = plan.prefix, suffix = plan.suffix;
    var alt = plan.source ? '' : '图片';
    // The Markdown image parser treats whitespace and parentheses as delimiters.
    var src = saved.src.replace(/[\s<>]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29');
    var marker = '![' + alt + '](' + src + ')';
    var separatePrefix = !plan.source && prefix &&
      (!this.isRichBlock(first) || first.type === 'table' || first.type === 'hr');
    const gap = plan.nl + plan.nl;
    if (separatePrefix) prefix = prefix.replace(/(?:\r?\n)+$/, '') + gap;
    if (!plan.source && suffix) {
      const heading = last.type === 'heading' && MF.blockSyntax.headingParts(suffix);
      if (!prefix && heading) {
        prefix = heading.prefix;
        suffix = heading.text + heading.suffix;
      } else if (!prose(last) || (prefix && (!prose(first) || prefix.includes('\n')))) {
        suffix = gap + suffix;
      } else if (heading) suffix = heading.text;
    }
    let raw = prefix + marker + suffix;
    if (!raw.endsWith('\n')) raw += plan.tail;
    const ok = this.transact({first:start,last:end,raw,bounds}, target => {
      if (separatePrefix) {
        // The inserted paragraph starts after the retained structural prefix.
        for (let left = prefix.length; left > 0 && target + 1 < this.doc.blockCount(); target++) {
          left -= this.doc.getBlockText(target).length;
        }
      }
      this.enterKeepingScroll(target,plan.source ? {caretOffset:plan.seamOffset + marker.length} : {
        placeCaret:view => {
          const point = this.pointAtCharOffset(view,(separatePrefix ? 0 : plan.seamOffset) + alt.length);
          global.getSelection().collapse(point.node,point.offset);
        }
      });
    });
    if (!ok) this.toastUnusedPastedImage(saved);
    else if (!plan.source) this.ui.toast('已插入图片 ' + saved.src);
    return ok;
  };

  Editor.prototype.finishMouseSelection = function (fromBlur) {
    var wasDragged = this.dragged;
    this.mouseSelecting = false;
    if (this._docSel && !fromBlur) this.syncSelectionInput(this.getDocSelectionBounds());
    this._shiftSelecting = false;
    if (this._shiftClicked) {
      var self = this;
      setTimeout(function () { self._shiftClicked = false; }, 0);
    }
    this._dragOrigin = null;
    this._dragLastPoint = null;
    this.stopDragScroll();
    if (this._deferFocusOutCommit) {
      this._deferFocusOutCommit = false;
      if (this.editing >= 0) {
        var curEl = this.viewport.getMountedElement(this.editing);
        var actEl = document.activeElement;
        if (curEl && !(actEl && (curEl.contains(actEl) || (actEl.closest && actEl.closest('#toolbar,.dropdown,#ctx-menu,#findbar,#modal,#table-tools-float'))))) {
          if (this.rich && !this.changed) {
            var curView = curEl.querySelector('.mf-view');
            if (curView) this.exitRichInPlace(curEl, curView);
            else this.commit(false);
          } else {
            this.commit(false);
          }
        }
      }
    }
    if (!fromBlur && wasDragged && !this.hasDocSelection() && this.editing < 0 && this.ui.getMode() !== 'source' && this.ui.getSettings().clickMode === 'single') {
      var sel = global.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed) {
        var hits = this.contentSelectionBlocks(sel.getRangeAt(0));
        if (hits.length === 1 && this.isRichBlock(this.doc.getBlock(hits[0].idx))) {
          this.enter(hits[0].idx, {range:hits[0].range});
        }
      }
    }
    this.scheduleContext();
  };

  Editor.sourceSliceOffset = sourceSliceOffset;
})(typeof window !== 'undefined' ? window : globalThis);
