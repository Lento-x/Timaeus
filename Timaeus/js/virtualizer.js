/*!
 * MarkFlow - virtualizer
 * ---------------------------------------------------------------------------
 * Keep the viewport and a small margin mounted, retaining extra blocks
 * when an active draft or selection still needs them.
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
    // A read-only preview can start at any chapter, including the first.
    // Editing surfaces manage their own caret and leave this unset.
    this.readingStart = o.readingStart;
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

  Virtualizer.prototype.setDocument = function (li, blocks, resetHeights, prepared) {
    var savedSt = this.getScrollTop();
    this.li = li;
    this.blocks = this.blockView(blocks);
    this.releaseAll();
    if (prepared) this.heights = prepared;
    else this.heights.rebuild(blocks, this.estimate, !!resetHeights);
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
    if (this._point?.block === el) this._point = null;
    el.remove();
    el.innerHTML = '';
    el.removeAttribute('style');
    el._lastY = null;
    if (this.pool.length < 100) this.pool.push(el);
  };

  // A new scroll (even by one pixel), zoom or clamped jump takes priority.
  function retainedPassage(v,st) {
    const p = v._movedPassage;
    if (p && p.st === st && p.scale === global.devicePixelRatio &&
        Math.abs(v.heights.prefix(p.idx)+p.delta-st) <= SCROLL_TOLERANCE) return p;
    v._movedPassage = null;
  }

  Virtualizer.prototype.replaceRange = function (blocks, idx, removedCount, inserted, matchBlock, retained) {
    var delta = inserted.length - removedCount;
    if (blocks.length !== this.heights.size + delta) {
      this.setDocument(this.li, blocks);
      return;
    }
    // Capture scroll anchor BEFORE mutating heights so a stale estimate on an
    // edited block can never shift anchorIdx down the document and cause a jump.
    let view = this._viewport();
    const {off,st:savedSt} = view;
    var wasPaged = this._paged;
    var relSt = Math.max(0, savedSt - off);
    var prevAnchorIdx = this.heights.indexAt(relSt);
    var prevAnchorTop = this.heights.prefix(prevAnchorIdx);
    var prevAnchorOff = (savedSt - off) - prevAnchorTop;
    var editStrictlyAbove = prevAnchorIdx >= idx + removedCount;
    let moved;
    const last = retainedPassage(this,savedSt);
    this._movedPassage = null;
    if (matchBlock && !view.anchor && savedSt > 0 && savedSt < this.maxScrollTop(off,view.vh)) {
      const reading = this.heights.indexAt(relSt+START_INSET+SCROLL_TOLERANCE);
      const at = matchBlock(reading-idx);
      if (at >= 0) {
        // Chromium can truncate every scroll write to a physical pixel. A
        // sequence of moves and undos must not add up those fractions.
        moved = {idx:idx+at,delta:last?.idx === reading ? last.delta : savedSt-this.heights.prefix(reading)};
      }
    }

    this.blocks = this.blockView(blocks);
    for (var i = idx; i < idx + removedCount; i++) {
      var el = this.nodes.get(i);
      if (el && el !== retained) { this._recycle(el); this.nodes.delete(i); }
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
      view = this._viewport();
    }
    // A replacement does not resize its scroll container. Reading geometry
    // between recycling the old nodes and inserting the new ones forces the
    // browser to lay out a temporary hole. Only a page change needs a reset.
    // A retained paragraph stayed mounted. Include it in the measure pass.
    this.render(true,true,{...view,boundary:retained ? idx : idx+inserted.length});
    var before = this._pageOffset;
    var want = savedSt;
    if (moved) {
      want = this.heights.prefix(moved.idx)+moved.delta;
    } else if (editStrictlyAbove) {
      var nextAnchorIdx = Math.max(0, Math.min(this.blocks.length - 1, prevAnchorIdx + delta));
      want = Math.max(0, off + this.heights.prefix(nextAnchorIdx) + prevAnchorOff);
    } else if (prevAnchorIdx < idx) {
      var curAnchorTop = this.heights.prefix(prevAnchorIdx);
      if (Math.abs(curAnchorTop - prevAnchorTop) > 0.4) {
        want = Math.max(0, off + curAnchorTop + prevAnchorOff);
      }
    }
    if (wasPaged !== this._paged || Math.abs(want - this.getScrollTop()) > 0.5) this.setScrollTop(want);
    if (moved && !this.nodes.has(moved.idx)) {
      this.render(true,true);
      this.setScrollTop(this.heights.prefix(moved.idx)+moved.delta);
    }
    if (this._pageOffset !== before) this._positionNodes();
    if (moved) this._movedPassage = {...moved,st:this.getScrollTop(),scale:global.devicePixelRatio};
  };

  Virtualizer.prototype.count = function () { return this.blocks.length; };

  Virtualizer.prototype.applyTotal = function () {
    var logicalTotal = Math.ceil(this.heights.total);
    var paged = logicalTotal > MAX_PHYSICAL_HEIGHT;
    this._physicalTotal = Math.min(logicalTotal, MAX_PHYSICAL_HEIGHT);
    this.content.style.height = this._physicalTotal + 'px';
    if (this.readingStart) {
      this.content.style.minHeight = paged ? '' : readingHeight(this.topOf(this.readingStart));
    }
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

  Virtualizer.prototype.maxScrollTop = function (off = this.topOffset(), vh = this.scroller.clientHeight || 1) {
    // A paged preview must reserve the same room logically, without
    // extending the physical page past the browser's height limit.
    const start = this.readingStart ? off + this.topOf(this.readingStart) : 0;
    return Math.max(start, off + this.heights.total - vh);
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
    this._movedPassage = null;
    this._point = null;
    this.nodes.forEach(function (el) { self._recycle(el); });
    this.nodes.clear();
  };

  Virtualizer.prototype.requestRender = function () {
    if (this.scheduled) return;
    this.scheduled = requestAnimationFrame(() => { this.scheduled = false; this.render(false); });
  };

  /** Top breathing margin of content inside the scroll container (e.g. #write margin-top). */
  Virtualizer.prototype.topOffset = function () {
    return this.content?.offsetTop || 0;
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

  Virtualizer.prototype._viewport = function () {
    const view = {off:this.topOffset(),st:this.getScrollTop(),vh:this.scroller.clientHeight || 1};
    const sel = global.getSelection?.();
    if (sel?.rangeCount && !sel.isCollapsed && !this.hasDocSelection?.()) {
      // Native selection getters can flush layout too. Retain the elements
      // through a splice, then read their updated indices before recycling.
      const block = node => (node?.nodeType === 1 ? node : node?.parentElement)?.closest('.mf-block');
      view.anchor = block(sel.anchorNode);
      view.focus = block(sel.focusNode);
    }
    return view;
  };

  Virtualizer.prototype.render = function (force, skipReanchor, view) {
    this._rendering = true;
    try {
      this.renderWindow(force, skipReanchor, view);
    } finally {
      this._rendering = false;
    }
    if (this.onRender) this.onRender(this.first, this.last);
    this.rememberLine();
  };

  Virtualizer.prototype.renderWindow = function (force, skipReanchor, view = this._viewport()) {
    var n = this.blocks.length;
    if (!n) { this.releaseAll(); this.applyTotal(); this.first = 0; this.last = -1; return; }

    const {off,st,vh,boundary} = view;
    const anchor = this._measureAnchor(st,off,false,vh);
    const passage = !skipReanchor && !anchor.end && retainedPassage(this,st);
    var first = Math.max(0, anchor.idx - this.overscanTop);
    // A neighbouring reading surface may extend below its source block.
    // Retain that source while it is still visible, with a hard node bound.
    // During a directed jump, measure the same number of predecessors
    // every pass. The following scroll render fills the remaining pixels.
    if (this.overscanBefore>0 && !skipReanchor) first = Math.min(first,Math.max(anchor.idx-96,
      this.heights.indexAt(Math.max(0,st-off-this.overscanBefore))));
    var last = Math.min(n - 1, this.heights.indexAt(Math.max(0, st + vh - off)) + this.overscanBottom);

    // Preserve blocks spanned by an active non-collapsed selection so scrolling
    // during cross-paragraph drag never recycles the selection anchor.
    const indexOf = el => el && this.content.contains(el) ? Number(el.dataset.idx) : -1;
    const from = indexOf(view.anchor), to = indexOf(view.focus);
    const keepRange = from >= 0 && to >= 0 && Math.abs(from-to) <= 48;

    // 1. Drop everything outside the window.
    var self = this;
    this.nodes.forEach(function (el, idx) {
      const keepSel = idx === from || idx === to ||
        (keepRange && idx >= Math.min(from,to) && idx <= Math.max(from,to));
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
    const toMeasure = new Set(fresh);
    for (const i of fresh) {
      toMeasure.add(i+1);
      toMeasure.add(i+2);
    }
    if (boundary != null) {
      // A deletion can change sibling margins without inserting a node.
      toMeasure.add(0);
      toMeasure.add(1);
      toMeasure.add(boundary);
      toMeasure.add(boundary+1);
    }
    var changed = false;
    for (const idx of toMeasure) {
      const node = this.nodes.get(idx);
      if (!node) continue;
      var measured = this.measure(node, this.blocks[idx]);
      // offsetHeight is integral, estimates are not. Store the same value
      // ResizeObserver will compare, even for subpixel differences. Small
      // errors across several predecessors otherwise cause a second jump.
      if (measured !== this.heights.get(idx)) {
        this.heights.set(idx, measured);
        changed = true;
      }
    }

    // The first scroll after a move can mount more predecessors. Carry
    // the same passage through that measurement, never through user motion.
    if (changed && passage) {
      anchor.idx = passage.idx;
      anchor.delta = passage.delta;
    }
    this._layout(changed ? anchor : null,skipReanchor);
    if (changed && passage) passage.st = this.getScrollTop();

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

  // Zoom rounds the previous scroll offset to a new device pixel. This
  // affects the middle of a line just as much as the bottom of a page.
  function retainedPoint(point,st) {
    if (!point || !st || Math.abs(point.st-st) > SCROLL_TOLERANCE) return null;
    if (point.end) return point;
    return point.block.contains(point.node) && point.offset <= point.node.length ? point : null;
  }

  // Both CSSOM heights are rounded, scrollTop is fractional. At 175% DPI
  // an actual bottom can differ from their difference by more than 1 px.
  function atEnd(scroller,st) {
    return st > 0 && st >= scroller.scrollHeight-scroller.clientHeight-SCROLL_TOLERANCE;
  }

  // A resize is delivered after line breaks change. Keep the original
  // character and its height across the whole drag. Sampling a fresh word
  // (or even rounding the same y) on every frame can drift by many lines.
  function readingPoint(scroller,content,st,previous,paged) {
    if (!st) return null;
    const doc = content.ownerDocument, sel = doc.getSelection();
    const saved = retainedPoint(previous,st);
    const edge = sel?.rangeCount && focusEdge(sel);
    if (edge && saved?.edge === edge && sel.focusNode === saved.node && sel.focusOffset === saved.offset) return saved;
    const box = scroller.getBoundingClientRect();
    const sample = (node,offset,edge) => {
      if (node?.nodeType !== 3 || !content.contains(node)) return null;
      const rect = textRect(node,offset,edge);
      if (!rect.height || rect.top < box.top || rect.top >= box.bottom) return null;
      const block = node.parentElement.closest('.mf-block') || content;
      return {block,node,offset,edge,y:rect.top-box.top,st,
        width:box.width,height:box.height,scale:global.devicePixelRatio};
    };
    const focus = edge && sample(sel.focusNode,sel.focusOffset,edge);
    if (focus) return focus;
    // A second resize or a late image can change scrollHeight before
    // ResizeObserver runs. Keep the end until the reader actually moves.
    if (!paged) {
      if (saved?.end) return saved;
      if (atEnd(scroller,st)) return {end:true,st};
    }
    if (saved?.node && !saved.edge) {
      // Native page scrolling can finish with a move of only one or two
      // pixels. It is still the reader's position. Keep the zoom tolerance
      // for an actual reflow, without undoing the last step on the next resize.
      const reflow = saved.width !== box.width || saved.height !== box.height ||
        saved.scale !== global.devicePixelRatio;
      if (reflow) return {...saved,width:box.width,height:box.height,scale:global.devicePixelRatio,st};
      if (saved.st === st) return saved;
    }
    const hit = doc.caretRangeFromPoint?.(box.left + box.width/2, box.top + box.height/6);
    return hit ? sample(hit.startContainer,hit.startOffset) : null;
  }

  function focusEdge(sel) {
    if (sel.isCollapsed) return 'caret';
    const range = sel.getRangeAt(0);
    return range.startContainer === sel.focusNode && range.startOffset === sel.focusOffset ? 'start' : 'end';
  }

  // At a soft wrap a collapsed range can sit on the previous line.
  // Measure inside a selection, keeping its original endpoint for editing.
  function textRect(node,offset,edge) {
    const range = node.ownerDocument.createRange();
    range.setStart(node,offset);
    range.collapse(true);
    if (edge === 'end' && offset) range.setStart(node,offset-1);
    if ((!edge || edge === 'start') && offset < node.length) range.setEnd(node,offset+1);
    return range.getBoundingClientRect();
  }

  function lineTop(line,scroller) {
    const rect = textRect(line.node,line.offset,line.edge);
    return rect.height ? rect.top - Math.min(line.y,scroller.clientHeight-rect.height) : null;
  }

  // Leave one viewport from the requested heading. scrollHeight is at
  // least clientHeight even when the whole note fits in half a page.
  function readingHeight(top) {
    return 'calc(100% + '+top+'px)';
  }

  // A short note stays a single selectable DOM tree. Its origin is simply
  // the viewport edge, with no estimates or recycled blocks to account for.
  MF.watchReadingPosition = function (scroller,content,anchor) {
    let point, start;
    function reserve() {
      const top = anchor.getBoundingClientRect().top-content.getBoundingClientRect().top;
      if (start !== top) content.style.minHeight = readingHeight(top);
      start = top;
    }
    if (anchor) {
      reserve();
      scroller.scrollTop = start;
    }
    const remember = () => { point = readingPoint(scroller,content,scroller.scrollTop,point); };
    const resize = new ResizeObserver(() => {
      const saved = retainedPoint(point,scroller.scrollTop);
      if (anchor) {
        // Remember whether the reader is still at the heading before
        // reflow shortens the scroll range. A selection takes precedence.
        const atHeading = !saved?.edge && Math.abs(scroller.scrollTop-start)<=SCROLL_TOLERANCE;
        reserve();
        if (atHeading) {
          scroller.scrollTop = start;
          remember();
          return;
        }
      }
      if (saved?.end) {
        scroller.scrollTop = scroller.scrollHeight;
      } else if (saved) {
        const top = lineTop(saved,scroller);
        if (top != null) {
          scroller.scrollTop += top-scroller.getBoundingClientRect().top;
          saved.st = scroller.scrollTop;
        }
      }
      remember();
    });
    resize.observe(scroller);
    resize.observe(content);
    scroller.addEventListener('scroll',remember,{passive:true});
    content.ownerDocument.addEventListener('selectionchange',remember);
    return () => {
      resize.disconnect();
      scroller.removeEventListener('scroll',remember);
      content.ownerDocument.removeEventListener('selectionchange',remember);
    };
  };

  Virtualizer.prototype.rememberLine = function () {
    if (!this.content.ownerDocument || this._sampleFrame) return;
    this._sampleFrame = requestAnimationFrame(() => {
      this._sampleFrame = 0;
      this._point = this.nodes.size ?
        readingPoint(this.scroller,this.content,this.getScrollTop(),this._point,this._paged) : null;
    });
  };

  Virtualizer.prototype.currentLine = function (st = this.getScrollTop()) {
    const point = retainedPoint(this._point,st);
    return point?.node && point.block !== this.content ? point : null;
  };

  // Both a new window of blocks and a late resource can change heights in
  // one frame. Carry the same anchor across both measurement passes.
  Virtualizer.prototype._measureAnchor = function (st,off,followLine,vh) {
    const paged = this._paged;
    let idx = this.heights.indexAt(Math.max(0,st-off));
    let delta = st - this.heights.prefix(idx);
    const line = followLine && this.currentLine(st);
    // A resize can arrive before the next line sample. Retain the sampled
    // end across temporary image overflow, but never override a live caret.
    const followEnd = followLine || this.readingStart != null;
    const end = paged ? st === this.maxScrollTop(off,vh) :
      !line && (retainedPoint(this._point,st)?.end || (followEnd && atEnd(this.scroller,st)));
    const top = line ? lineTop(line,this.scroller) : null;
    if (top != null) {
      idx = Number(line.block.dataset.idx);
      // lineTop uses the outer viewport rectangle. The block offset
      // starts inside the border (the inset around linked notes).
      delta = off + (this.scroller.clientTop || 0) + top - line.block.getBoundingClientRect().top;
    }
    return {idx,delta,st,paged,end};
  };

  // An old transform can temporarily extend scrollHeight beyond the new
  // last line. Position measured blocks before sampling the native bottom.
  // Paged books first need the logical anchor to choose the physical page.
  Virtualizer.prototype._layout = function (anchor,skip) {
    this.applyTotal();
    if (this._paged && anchor) this._restoreAnchor(anchor,skip);
    this._positionNodes();
    if (!this._paged && anchor) this._restoreAnchor(anchor,skip);
  };

  Virtualizer.prototype._restoreAnchor = function ({idx,delta,st,paged,end},skip) {
    let target = this.heights.prefix(idx)+delta;
    // Both the viewport and the space after the last line can change.
    // Re-evaluate the bottom after reflow instead of adding a height delta.
    if (end && !skip) target = this._paged ? this.maxScrollTop() : this._maxPhysicalScrollTop(this.scroller.clientHeight);
    if (skip) target = st;
    if (paged === this._paged && Math.abs(target-st) <= .5 && (!paged || st <= this.maxScrollTop())) return;
    this.setScrollTop(target);
    if (!skip) {
      if (end && !this._paged) this._point = {end:true,st:this.getScrollTop()};
      else if (this.currentLine(st)) this._point.st = this.getScrollTop();
    }
  };

  Virtualizer.prototype._remeasure = function (idx,spacing) {
    if (!this.nodes.size || !this.scroller.clientHeight) return;
    const st = this.getScrollTop(), off = this.topOffset();
    const anchor = this._measureAnchor(st,off,idx == null);
    // When only the gaps between paragraphs change, anchor to the first
    // readable line. The normal resize sample is further down the page and
    // can push a just-requested paragraph above the viewport. A live caret
    // or a reader at the bottom still takes precedence.
    if (spacing && st>0 && !anchor.end && !this.currentLine(st)?.edge) {
      anchor.idx = this.heights.indexAt(Math.max(0,st-off+START_INSET+SCROLL_TOLERANCE));
      anchor.delta = st-this.heights.prefix(anchor.idx);
    }
    // An edit owns its own caret and should not force the reader to the end.
    if (idx != null && !anchor.paged) anchor.end = false;
    const measure = (el,i) => {
      if (el) this.heights.set(i,this.measure(el,this.blocks[i]));
    };
    if (idx == null) this.nodes.forEach(measure);
    else for (let i = idx; i <= idx+2; ++i) measure(this.nodes.get(i),i);
    this._layout(anchor);
    this.requestRender();
  };

  Virtualizer.prototype.invalidate = function (idx) {
    if (this.nodes.has(idx)) this._remeasure(idx);
  };

  Virtualizer.prototype.invalidateAll = function () {
    this._remeasure();
  };

  Virtualizer.prototype.invalidateSpacing = function () {
    this._remeasure(null,true);
  };

  Virtualizer.prototype.scrollToIndex = function (idx, align) {
    this._movedPassage = null;
    if (idx < 0) idx = 0;
    if (idx >= this.blocks.length) idx = this.blocks.length - 1;
    if (idx < 0) return null;
    var off = this.topOffset();
    var vh = this.scroller.clientHeight || 1;
    // Headings have a top margin of their own. Use the same rule for the
    // estimated and measured positions so the second pass cannot undo it.
    const inset = this.blocks[idx]?.type === 'heading' ? 0 : START_INSET;
    const target = () => {
      const top = off + this.heights.prefix(idx);
      const height = this.heights.get(idx) || 32;
      if (align === 'nearest') {
        const current = this.getScrollTop(), bottom = top + height;
        if ((top >= current && bottom <= current + vh) ||
            (top <= current && bottom >= current + vh)) return null;
        return top < current ? (idx === 0 ? 0 : Math.max(0,top - 12)) : bottom - vh + 12;
      }
      if (align === 'end') return Math.max(0,top + height - vh);
      if (align === 'center') return Math.max(0,top - Math.max(0,(vh - height) / 2));
      return idx === 0 ? 0 : Math.max(0,top - inset);
    };
    for (var pass = 0; pass < 4; pass++) {
      let targetY = target();
      if (targetY === null && !pass && this.nodes.has(idx)) {
        this.render(true,true);
        return this.nodes.get(idx) || null;
      }
      targetY ??= this.getScrollTop();
      if (!this._paged && targetY + vh > off + this.heights.total) {
        this.content.style.height = Math.ceil(Math.max(this.heights.total, targetY + vh - off)) + 'px';
      }
      if (this._paged) this.setScrollTop(targetY);
      else this.scroller.scrollTop = targetY;
      this.render(true, true);
      if (this.nodes.has(idx)) {
        let desiredY = target();
        if (desiredY === null) break;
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
    if (this.scheduled) cancelAnimationFrame(this.scheduled);
    if (this.scroller && this._onScroll) this.scroller.removeEventListener('scroll', this._onScroll);
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    this.releaseAll();
    this.pool.length = 0;
  };

  MF.Virtualizer = Virtualizer;

})(typeof window !== 'undefined' ? window : globalThis);
