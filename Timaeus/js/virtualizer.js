/*!
 * MarkFlow - virtualizer
 * ---------------------------------------------------------------------------
 * Only blocks intersecting the viewport (plus a small overscan) ever exist in
 * the DOM, so a 50 MB file and a 5 KB file carry the same ~40 live nodes.
 * This is the single change that removes Typora's size ceiling: Typora renders
 * the entire document into one tree, so both layout and memory grow with the
 * file, and it refuses to open past 2 MB at all.
 *
 * Heights live in a Fenwick tree, giving O(log n) height updates, O(log n)
 * prefix sums and O(log n) offset-to-index lookup. A flat prefix-sum array
 * would need an O(n) recompute for every measured block, which is exactly the
 * kind of per-frame cost that makes large documents stutter.
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});


  /* ====================================================================== *
   * Virtualizer
   * ====================================================================== */
  var MAX_PHYSICAL_HEIGHT = 8000000;
  const START_INSET = 24, SCROLL_TOLERANCE = 2;

  function Virtualizer(o) {
    this.scroller = o.scroller;
    this.content = o.content;
    // Estimate heights in bulk before reading individual blocks through the UI view.
    this.blockView = o.blockView || (blocks => blocks);
    this.blocks = [];
    this.li = null;
    this.opts = o.opts || {};
    this.estimate = o.estimate;
    this.create = o.create;
    this.overscanTop = o.overscanTop || 10;
    this.overscanBottom = o.overscanBottom || 14;
    this.heights = new MF.PagedMetrics();
    this.nodes = new Map();     // block index -> element
    this.pool = [];
    this.first = 0;
    this.last = -1;
    this.scheduled = false;
    this.onRange = o.onRange || null;
    this.onRender = o.onRender || null;
    this.hasDocSelection = o.hasDocSelection || null;
    this._rendering = false;
    this._physicalTotal = 0;
    this._paged = false;
    this._pageOffset = 0;
    this._lastPhysScrollTop = 0;
    this._onScroll = this.requestRender.bind(this);
    this.scroller.addEventListener('scroll', this._onScroll, { passive: true });
    this._ro = null;
    if (global.ResizeObserver) {
      var self = this;
      // Fonts, formulae and media can finish after their block was measured.
      // Ignore first deliveries that agree with the synchronous render pass.
      this._ro = new ResizeObserver(function (entries) {
        if (entries.some(({target}) => target === self.scroller ||
          target.offsetHeight !== self.heights.get(Number(target.dataset.idx)))) self.invalidateAll();
      });
      this._ro.observe(this.scroller);
    }
    this._sampleLine = () => this.rememberLine();
    this.content.ownerDocument?.addEventListener('selectionchange',this._sampleLine);
  }

  function applyNodeY(el, y) {
    var key = y.toFixed(1);
    if (el._lastY === key) return;
    el._lastY = key;
    el.style.transform = 'translateY(' + key + 'px)';
  }

  Virtualizer.prototype.setDocument = function (li, blocks, resetHeights) {
    var savedSt = this.getScrollTop();
    this.li = li;
    this.blocks = this.blockView(blocks);
    this.releaseAll();
    this.heights.rebuild(blocks, this.estimate, !!resetHeights);
    this._resetScrollPage(savedSt);
    this.first = 0; this.last = -1;
    this.render(true);
  };

  // Disjoint prose replacements preserve block IDs and their order.
  // Reuse the same height estimates, remeasure the visible text normally.
  Virtualizer.prototype.refreshText = function (blocks) {
    this.blocks = this.blockView(blocks);
    this.releaseAll();
    this.render(true);
  };

  /**
   * Swap in a new block array after an edit. Measured heights travel across by
   * block id, so untouched blocks keep their exact heights and the scrollbar
   * does not twitch while you type.
   */
  Virtualizer.prototype.setBlocks = function (blocks) {
    var savedSt = this.getScrollTop();
    this.blocks = this.blockView(blocks);
    this.releaseAll();
    this.heights.rebuild(blocks, this.estimate);
    this._resetScrollPage(savedSt);
    this.first = 0;
    this.last = -1;
    this.render(true);
  };

  Virtualizer.prototype._recycle = function (el) {
    this._ro?.unobserve(el);
    if (this._line?.block === el) this._line = null;
    el.remove();
    el.innerHTML = '';
    el.removeAttribute('style');
    el._lastY = null;
    if (this.pool.length < 100) this.pool.push(el);
  };

  Virtualizer.prototype.replaceRange = function (blocks, idx, removedCount, inserted) {
    var delta = inserted.length - removedCount;
    if (blocks.length !== this.heights.size + delta) {
      this.setDocument(this.li, blocks);
      return;
    }
    // Capture scroll anchor BEFORE mutating heights so a stale estimate on an
    // edited block can never shift anchorIdx down the document and cause a jump.
    var off = this.topOffset();
    var savedSt = this.getScrollTop();
    var wasPaged = this._paged;
    var relSt = Math.max(0, savedSt - off);
    var prevAnchorIdx = this.heights.indexAt(relSt);
    var prevAnchorTop = this.heights.prefix(prevAnchorIdx);
    var prevAnchorOff = (savedSt - off) - prevAnchorTop;
    var editStrictlyAbove = prevAnchorIdx >= idx + removedCount;

    this.blocks = this.blockView(blocks);
    for (var i = idx; i < idx + removedCount; i++) {
      var el = this.nodes.get(i);
      if (el) { this._recycle(el); this.nodes.delete(i); }
    }
    if (delta !== 0) {
      var shifted = [];
      var tail = idx + removedCount;
      this.nodes.forEach(function (nodeEl, oldIdx) {
        if (oldIdx >= tail) shifted.push([oldIdx, nodeEl]);
      });
      for (var s = 0; s < shifted.length; s++) this.nodes.delete(shifted[s][0]);
      for (var s2 = 0; s2 < shifted.length; s2++) {
        var nextIdx = shifted[s2][0] + delta;
        var movedEl = shifted[s2][1];
        movedEl.setAttribute('data-idx', String(nextIdx));
        this.nodes.set(nextIdx, movedEl);
      }
      this.heights.splice(idx, removedCount, inserted, this.estimate);
    } else {
      inserted.forEach((b,j) => this.heights.refresh(idx+j,b,this.estimate));
    }
    if (wasPaged !== (this.heights.total > MAX_PHYSICAL_HEIGHT)) {
      this.applyTotal();
      this.setScrollTop(savedSt);
    }
    this.render(true, true);
    // Re-measure boundary neighbors whose sibling-dependent top margins (e.g.
    // first-block or subordinate heading-after-heading) may have changed.
    var check = [0, 1, idx + inserted.length, idx + inserted.length + 1];
    var boundaryChanged = false;
    for (var c = 0; c < check.length; c++) {
      var ci = check[c];
      var cel = this.nodes.get(ci);
      if (!cel || !this.blocks[ci]) continue;
      var cm = this.measure(cel, this.blocks[ci]);
      if (Math.abs(cm - this.heights.get(ci)) > 0.4) {
        this.heights.set(ci, cm);
        boundaryChanged = true;
      }
    }
    var before = this._pageOffset;
    if (boundaryChanged) this.applyTotal();
    var want = savedSt;
    if (editStrictlyAbove) {
      var nextAnchorIdx = Math.max(0, Math.min(this.blocks.length - 1, prevAnchorIdx + delta));
      want = Math.max(0, off + this.heights.prefix(nextAnchorIdx) + prevAnchorOff);
    } else if (prevAnchorIdx < idx) {
      var curAnchorTop = this.heights.prefix(prevAnchorIdx);
      if (Math.abs(curAnchorTop - prevAnchorTop) > 0.4) {
        want = Math.max(0, off + curAnchorTop + prevAnchorOff);
      }
    }
    if (wasPaged !== this._paged || Math.abs(want - this.getScrollTop()) > 0.5) this.setScrollTop(want);
    if (boundaryChanged || this._pageOffset !== before) this._positionNodes();
  };

  Virtualizer.prototype.count = function () { return this.blocks.length; };

  Virtualizer.prototype.applyTotal = function () {
    var logicalTotal = Math.ceil(this.heights.total);
    var paged = logicalTotal > MAX_PHYSICAL_HEIGHT;
    this._physicalTotal = Math.min(logicalTotal, MAX_PHYSICAL_HEIGHT);
    this.content.style.height = this._physicalTotal + 'px';
    if (paged === this._paged) return;
    this._paged = paged;
    if (!paged) this._pageOffset = 0;
    // Retained editing/selection nodes can sit far outside the current page.
    // Clip their overflow so it cannot extend the browser's scroll range.
    this.content.style.overflow = paged ? 'clip' : '';
    if (this.scroller.style) this.scroller.style.overflowAnchor = 'none';
  };

  Virtualizer.prototype._resetScrollPage = function (savedSt) {
    var wasPaged = this._paged;
    this.applyTotal();
    this._pageOffset = 0;
    this._lastPhysScrollTop = this.scroller.scrollTop;
    if (this._paged || wasPaged) this.setScrollTop(savedSt);
  };

  Virtualizer.prototype.maxScrollTop = function () {
    return Math.max(0, this.topOffset() + this.heights.total - (this.scroller.clientHeight || 1));
  };

  Virtualizer.prototype._maxPhysicalScrollTop = function (vh) {
    return Math.max(0, (this.scroller.scrollHeight || this.topOffset() + this._physicalTotal) - vh);
  };

  Virtualizer.prototype._setPhysicalScrollTop = function (phys, logical) {
    var previousPhys = this.scroller.scrollTop;
    var previousOffset = this._pageOffset;
    this.scroller.scrollTop = phys;
    var actualPhys = this.scroller.scrollTop;
    this._pageOffset = logical - actualPhys;
    this._lastPhysScrollTop = actualPhys;
    // A rounded write can change logical position without a native scroll event.
    if (previousPhys === actualPhys && previousOffset !== this._pageOffset) this.requestRender();
  };

  Virtualizer.prototype.setScrollTop = function (logicalY) {
    if (!this._paged) {
      this._pageOffset = 0;
      this.scroller.scrollTop = Math.max(0, logicalY);
      return;
    }
    var maxLogical = this.maxScrollTop();
    var target = Math.max(0, Math.min(maxLogical, logicalY));
    var vh = this.scroller.clientHeight || 1;
    var maxPhysical = this._maxPhysicalScrollTop(vh);
    if (maxLogical <= maxPhysical) {
      this._pageOffset = 0;
      this.scroller.scrollTop = target;
      this._lastPhysScrollTop = this.scroller.scrollTop;
      return;
    }
    var candidate = target - this._pageOffset;
    var keepPage = target > 0 && target < maxLogical && candidate >= vh && candidate <= maxPhysical - vh;
    this._setPhysicalScrollTop(Math.round(keepPage ? candidate : target / maxLogical * maxPhysical), target);
  };

  Virtualizer.prototype._logicalScrollTop = function () {
    var phys = this.scroller.scrollTop;
    var vh = this.scroller.clientHeight || 1;
    var maxLogical = this.maxScrollTop();
    var maxPhysical = this._maxPhysicalScrollTop(vh);
    if (maxLogical <= maxPhysical) {
      this._pageOffset = 0;
      this._lastPhysScrollTop = phys;
      return phys;
    }
    if (phys === this._lastPhysScrollTop) return Math.min(maxLogical, phys + this._pageOffset);

    var logical;
    if (phys <= 0) logical = 0;
    else if (phys >= maxPhysical - 1) logical = maxLogical;
    else if (Math.abs(phys - this._lastPhysScrollTop) >= Math.max(vh * 2, 1600)) {
      logical = phys / maxPhysical * maxLogical;
    } else {
      logical = Math.max(0, Math.min(maxLogical, phys + this._pageOffset));
      if (logical === 0 || logical === maxLogical) {
        this._setPhysicalScrollTop(logical === 0 ? 0 : maxPhysical, logical);
        return logical;
      }
      if ((phys < vh && logical > vh * 2) ||
          (phys > maxPhysical - vh && logical < maxLogical - vh * 2)) {
        // Move the thumb away from the edge while keeping the same content in view.
        var center = Math.round(logical / maxLogical * maxPhysical);
        center = Math.max(vh, Math.min(maxPhysical - vh, center));
        this._setPhysicalScrollTop(center, logical);
        return logical;
      }
    }
    this._pageOffset = logical - phys;
    this._lastPhysScrollTop = phys;
    return logical;
  };

  Virtualizer.prototype.getScrollTop = function () {
    return this._paged ? this._logicalScrollTop() : this.scroller.scrollTop;
  };

  Virtualizer.prototype.scrollBy = function (deltaY) {
    var before = this.getScrollTop();
    if (!this._paged) this.scroller.scrollTop = before + deltaY;
    else this.setScrollTop(before + deltaY);
    return this.getScrollTop() !== before;
  };

  Virtualizer.prototype._positionNodes = function () {
    var heights = this.heights;
    var pageOffset = this._pageOffset;
    this.nodes.forEach(function (el, idx) {
      applyNodeY(el, heights.prefix(idx) - pageOffset);
    });
  };

  Virtualizer.prototype.releaseAll = function () {
    var self = this;
    this._endScroll = null;
    this.nodes.forEach(function (el) { self._recycle(el); });
    this.nodes.clear();
  };

  Virtualizer.prototype.requestRender = function () {
    if (this.scheduled) return;
    this.scheduled = true;
    var self = this;
    requestAnimationFrame(function () { self.scheduled = false; self.render(false); });
  };

  /** Top breathing margin of content inside the scroll container (e.g. #write margin-top). */
  Virtualizer.prototype.topOffset = function () {
    return (this.content && this.content.offsetTop) ? this.content.offsetTop : 0;
  };

  /** Absolute top offset of block i within content. */
  Virtualizer.prototype.topOf = function (i) { return this.heights.prefix(i); };

  Virtualizer.prototype.visibleRange = function () {
    var off = this.topOffset();
    var st = this.getScrollTop() - off;
    var vh = this.scroller.clientHeight || 1;
    var first = this.heights.indexAt(Math.max(0, st));
    var last = this.heights.indexAt(Math.max(0, st + vh));
    return { first: first, last: last };
  };

  // The leading edge of a chapter jump includes a little space above the
  // heading. Overscan and the tail of the previous paragraph do not count.
  Virtualizer.prototype.readingBlock = function () {
    const top = this.getScrollTop();
    if (!top) return 0;
    if (top >= this.maxScrollTop()) return this.blocks.length-1;
    return this.heights.indexAt(top-this.topOffset()+START_INSET+SCROLL_TOLERANCE);
  };

  Virtualizer.prototype.getMountedElement = function (idx) {
    return this.nodes.get(idx) || null;
  };

  Virtualizer.prototype.forEachMounted = function (fn) {
    this.nodes.forEach(function (el, idx) { fn(el, idx); });
  };

  Virtualizer.prototype.isRendering = function () { return !!this._rendering; };

  Virtualizer.prototype.render = function (force, skipReanchor) {
    this._rendering = true;
    try {
      this.renderWindow(force, skipReanchor);
    } finally {
      this._rendering = false;
    }
    if (this.onRender) this.onRender(this.first, this.last);
    this.rememberLine();
  };

  Virtualizer.prototype.renderWindow = function (force, skipReanchor) {
    var n = this.blocks.length;
    if (!n) { this.releaseAll(); this.applyTotal(); this.first = 0; this.last = -1; return; }

    var off = this.topOffset();
    var st = this.getScrollTop();
    var vh = this.scroller.clientHeight || 1;
    var anchor = this._measureAnchor(st,off);
    var first = Math.max(0, anchor.idx - this.overscanTop);
    var last = Math.min(n - 1, this.heights.indexAt(Math.max(0, st + vh - off)) + this.overscanBottom);

    // Preserve blocks spanned by an active non-collapsed selection so scrolling
    // during cross-paragraph drag never recycles the selection anchor.
    var selAnchorIdx = -1, selFocusIdx = -1, selKeepMin = -1, selKeepMax = -1;
    var sel = global.getSelection && global.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed && !(this.hasDocSelection && this.hasDocSelection())) {
      var aEl = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      var fEl = sel.focusNode && (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement);
      var aBlk = aEl && aEl.closest && this.content.contains(aEl) ? aEl.closest('.mf-block') : null;
      var fBlk = fEl && fEl.closest && this.content.contains(fEl) ? fEl.closest('.mf-block') : null;
      if (aBlk) selAnchorIdx = parseInt(aBlk.getAttribute('data-idx'), 10);
      if (fBlk) selFocusIdx = parseInt(fBlk.getAttribute('data-idx'), 10);
      if (isNaN(selAnchorIdx)) selAnchorIdx = -1;
      if (isNaN(selFocusIdx)) selFocusIdx = -1;
      if (selAnchorIdx >= 0 && selFocusIdx >= 0 && Math.abs(selFocusIdx - selAnchorIdx) <= 48) {
        selKeepMin = Math.min(selAnchorIdx, selFocusIdx);
        selKeepMax = Math.max(selAnchorIdx, selFocusIdx);
      }
    }

    // 1. Drop everything outside the window.
    var self = this;
    this.nodes.forEach(function (el, idx) {
      var keepSel = (idx === selAnchorIdx || idx === selFocusIdx) ||
                    (selKeepMin >= 0 && idx >= selKeepMin && idx <= selKeepMax);
      if ((idx < first || idx > last) && !el.classList.contains('mf-editing') && !keepSel) {
        self._recycle(el);
        self.nodes.delete(idx);
      }
    });

    // 2. Create the missing nodes first, so all writes happen before any reads.
    var fresh = [];
    for (var i = first; i <= last; i++) {
      if (this.nodes.has(i)) continue;
      var b = this.blocks[i];
      var el = this.pool.pop() || document.createElement('div');
      el.className = 'mf-block mf-block-' + b.type;
      el.setAttribute('data-idx', String(i));
      el.setAttribute('data-id', String(b.id));
      // Register before create() so a factory can look its own node up.
      this.nodes.set(i, el);
      this.create(b, i, el);
      // Insert in ascending index order so multi-block selection follows visual order.
      var refNode = null, bestIdx = Infinity;
      this.nodes.forEach(function (candEl, candIdx) {
        if (candIdx > i && candIdx < bestIdx && candEl.parentNode === self.content) {
          bestIdx = candIdx;
          refNode = candEl;
        }
      });
      if (refNode) this.content.insertBefore(el, refNode);
      else this.content.appendChild(el);
      this._ro?.observe(el);
      fresh.push(i);
    }

    // 3. One batched read pass: measure, then reposition. Interleaving reads and
    //    writes here is what normally causes forced synchronous layout.
    //    Include mounted siblings right after freshly inserted blocks so
    //    adjacent-block margin rules (e.g. H1 -> H2 when scrolling up) stay exact.
    var toMeasure = fresh.slice();
    if (fresh.length) {
      var seen = new Set(fresh);
      for (var f0 = 0; f0 < fresh.length; f0++) {
        var fi = fresh[f0];
        if (this.nodes.has(fi + 1) && !seen.has(fi + 1)) { seen.add(fi + 1); toMeasure.push(fi + 1); }
        if (this.nodes.has(fi + 2) && !seen.has(fi + 2)) { seen.add(fi + 2); toMeasure.push(fi + 2); }
      }
    }
    var changed = false;
    for (var f = 0; f < toMeasure.length; f++) {
      var idx = toMeasure[f];
      var node = this.nodes.get(idx);
      var measured = this.measure(node, this.blocks[idx]);
      if (Math.abs(measured - this.heights.get(idx)) > 0.4) {
        this.heights.set(idx, measured);
        changed = true;
      }
    }

    this.applyTotal();

    // 4. Re-anchor after measurements and position every node in the same page.
    if (changed) this._restoreAnchor(anchor,skipReanchor);
    this._positionNodes();

    if (this.first !== first || this.last !== last || force) {
      this.first = first; this.last = last;
      if (this.onRange) this.onRange(first, last, this.domNodes());
    }
  };

  /** Blank blocks carry no box in live view; in source mode they hold empty lines. */
  Virtualizer.prototype.measure = function (el, b) {
    if (!el.firstElementChild && (b.type === 'blank' || b.empty)) return 0;
    return el.offsetHeight;
  };

  Virtualizer.prototype.domNodes = function () { return this.nodes.size; };

  // A resize notification arrives *after* line breaks have changed. Keep one
  // visible text point from the previous frame, only while its block is live.
  // No selection changes, text walks or document serialization while scrolling.
  Virtualizer.prototype.rememberLine = function () {
    const doc = this.content.ownerDocument;
    if (!doc || this._sampleFrame) return;
    this._sampleFrame = requestAnimationFrame(() => {
      this._sampleFrame = 0;
      this._line = null;
      this._endScroll = null;
      const st = this.getScrollTop();
      if (!st || !this.nodes.size) return;
      const box = this.scroller.getBoundingClientRect(), sel = doc.getSelection();
      const sample = (node,offset) => {
        if (node?.nodeType !== 3 || !this.content.contains(node)) return false;
        const block = node.parentElement.closest('.mf-block');
        if (!block) return false;
        const rect = textRect(node,offset);
        if (!rect.height || rect.top < box.top || rect.top >= box.bottom) return false;
        this._line = {block,node,offset,y:rect.top-box.top,st};
        return true;
      };
      if (sel?.rangeCount && sample(sel.focusNode,sel.focusOffset)) return;
      // At the physical end, the space after the last sentence is padding.
      // Its position is more meaningful than a point above a loading image.
      if (!this._paged && this._atPhysicalEnd(st)) {
        this._endScroll = st;
        return;
      }
      const hit = doc.caretRangeFromPoint?.(box.left + box.width/2, box.top + box.height/6);
      if (hit) sample(hit.startContainer,hit.startOffset);
    });
  };

  function textRect(node,offset) {
    const range = node.ownerDocument.createRange();
    range.setStart(node,offset);
    range.collapse(true);
    return range.getBoundingClientRect();
  }

  Virtualizer.prototype.currentLine = function (st = this.getScrollTop()) {
    const line = this._line;
    return line?.st === st && line.block.contains(line.node) && line.offset <= line.node.length ? line : null;
  };

  // Both CSSOM heights are rounded, scrollTop is fractional. At 175% DPI
  // an actual bottom can differ from their difference by more than 1 px.
  Virtualizer.prototype._atPhysicalEnd = function (st) {
    return st > 0 && st >= this._maxPhysicalScrollTop(this.scroller.clientHeight) - SCROLL_TOLERANCE;
  };

  // Both a new window of blocks and a late resource can change heights in
  // one frame. Carry the same anchor across both measurement passes.
  Virtualizer.prototype._measureAnchor = function (st,off,followLine) {
    const paged = this._paged, total = this.heights.total;
    let idx = this.heights.indexAt(Math.max(0,st-off));
    let delta = st - this.heights.prefix(idx);
    const line = followLine && this.currentLine(st);
    // A resize can arrive before the next line sample. Retain the sampled
    // end across temporary image overflow, but never override a live caret.
    const end = paged ? st === this.maxScrollTop() :
      !line && (this._endScroll === st || (followLine && this._atPhysicalEnd(st)));
    if (line) {
      const rect = textRect(line.node,line.offset);
      if (rect.height) {
        idx = Number(line.block.dataset.idx);
        delta = off + rect.top - line.block.getBoundingClientRect().top - Math.min(line.y,this.scroller.clientHeight-rect.height);
      }
    }
    return {idx,delta,st,paged,end,total};
  };

  Virtualizer.prototype._restoreAnchor = function ({idx,delta,st,paged,end,total},skip) {
    let target = this.heights.prefix(idx)+delta;
    if (end) target = this._paged ? this.maxScrollTop() : st + this.heights.total - total;
    if (skip) target = st;
    if (paged === this._paged && Math.abs(target-st) <= .5 && (!paged || st <= this.maxScrollTop())) return false;
    this.setScrollTop(target);
    if (!skip) {
      if (end && !this._paged) this._endScroll = this.getScrollTop();
      if (this._line?.st === st) this._line.st = this.getScrollTop();
    }
    return true;
  };

  Virtualizer.prototype._remeasure = function (idx) {
    if (!this.nodes.size || !this.scroller.clientHeight) return;
    const anchor = this._measureAnchor(this.getScrollTop(),this.topOffset(),idx == null);
    // An edit owns its own caret and should not force the reader to the end.
    if (idx != null && !anchor.paged) anchor.end = false;
    const measure = (el,i) => {
      if (el) this.heights.set(i,this.measure(el,this.blocks[i]));
    };
    if (idx == null) this.nodes.forEach(measure);
    else for (let i = idx; i <= idx+2; ++i) measure(this.nodes.get(i),i);
    this.applyTotal();
    if (this._restoreAnchor(anchor)) this._positionNodes();
    this.requestRender();
  };

  Virtualizer.prototype.invalidate = function (idx) {
    if (this.nodes.has(idx)) this._remeasure(idx);
  };

  Virtualizer.prototype.invalidateAll = function () {
    this._remeasure();
  };

  Virtualizer.prototype.scrollToIndex = function (idx, align) {
    if (idx < 0) idx = 0;
    if (idx >= this.blocks.length) idx = this.blocks.length - 1;
    if (idx < 0) return null;
    var off = this.topOffset();
    var vh = this.scroller.clientHeight || 1;
    for (var pass = 0; pass < 4; pass++) {
      var top = off + this.heights.prefix(idx);
      var bh = this.heights.get(idx) || 32;
      var st = this.getScrollTop();
      var targetY;
      if (align === 'nearest') {
        var visibleEnough = (top >= st && top + bh <= st + vh) || (top <= st && top + bh >= st + vh);
        if (pass === 0 && visibleEnough && this.nodes.has(idx)) {
          this.render(true, true);
          return this.nodes.get(idx) || null;
        }
        if (top < st) targetY = idx === 0 ? 0 : (top - 12);
        else if (top + bh > st + vh) targetY = top + bh - vh + 12;
        else targetY = st;
      } else if (align === 'center') {
        targetY = top - Math.max(0, (vh - bh) / 2);
      } else {
        targetY = idx === 0 ? 0 : (top - START_INSET);
      }
      targetY = Math.max(0, targetY);
      if (!this._paged && targetY + vh > off + this.heights.total) {
        this.content.style.height = Math.ceil(Math.max(this.heights.total, targetY + vh - off)) + 'px';
      }
      if (this._paged) this.setScrollTop(targetY);
      else this.scroller.scrollTop = targetY;
      this.render(true, true);
      if (this.nodes.has(idx)) {
        var realTop = off + this.heights.prefix(idx);
        var realBh = this.heights.get(idx) || 32;
        var desiredY;
        if (align === 'nearest') {
          var curSt = this.getScrollTop();
          if ((realTop >= curSt && realTop + realBh <= curSt + vh) || (realTop <= curSt && realTop + realBh >= curSt + vh)) break;
          desiredY = Math.max(0, realTop < curSt ? (idx === 0 ? 0 : realTop - 12) : (realTop + realBh - vh + 12));
        } else if (align === 'center') {
          desiredY = Math.max(0, realTop - Math.max(0, (vh - realBh) / 2));
        } else {
          desiredY = Math.max(0, idx === 0 ? 0 : (realTop - START_INSET));
        }
        if (this._paged) desiredY = Math.min(desiredY, this.maxScrollTop());
        if (Math.abs(desiredY - this.getScrollTop()) <= SCROLL_TOLERANCE) break;
      }
    }
    return this.nodes.get(idx) || null;
  };

  /** Fraction 0..1 of the document scrolled - stable even with estimated heights. */
  Virtualizer.prototype.progress = function () {
    var max = this.maxScrollTop();
    return max ? Math.min(1, Math.max(0, this.getScrollTop() / max)) : 0;
  };

  Virtualizer.prototype.destroy = function () {
    this.content.ownerDocument?.removeEventListener('selectionchange',this._sampleLine);
    if (this._sampleFrame) cancelAnimationFrame(this._sampleFrame);
    if (this.scroller && this._onScroll) this.scroller.removeEventListener('scroll', this._onScroll);
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    this.releaseAll();
    this.pool.length = 0;
  };

  MF.Virtualizer = Virtualizer;

})(typeof window !== 'undefined' ? window : globalThis);
