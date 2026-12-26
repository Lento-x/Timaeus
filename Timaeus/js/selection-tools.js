/* Position selection shortcuts in viewport coordinates. Only the final
   write is relative to the editor, never to a DOM node inside the draft. */
(function (global) {
  'use strict';

  const {App} = global.MF;
  const {byId} = App._internal;
  const gap = 6, highlightGap = 4;
  const clamp = (x,min,max) => Math.max(min,Math.min(x,max));
  const owner = n => n.nodeType === 1 ? n : n.parentElement;

  // Keep the header, pinned controls and a neighbouring row on each
  // side of a table selection clear. A row can contain several lines.
  function tableSpace(first, last) {
    const table = first.closest('table');
    if (!table.contains(last)) return null;
    const above = first.previousElementSibling || first;
    const below = last.nextElementSibling || (table.tHead?.contains(last) && table.tBodies[0]?.firstElementChild) || last;
    const tools = byId('table-tools-float'), bar = tools.getBoundingClientRect();
    const bottom = bar.height && tools.classList.contains('at-bottom');
    return {
      before:above.getBoundingClientRect().top, after:below.getBoundingClientRect().bottom,
      ceiling:Math.max(table.tHead?.getBoundingClientRect().bottom || 0,bottom ? 0 : bar.bottom),
      floor:bottom ? bar.top : Infinity
    };
  }

  function neighbour(block,side) {
    const el = block?.[side];
    return el?.matches('.mf-block-blank') ? el[side] : el;
  }

  // The highlight fills the line box. A range measures glyphs and, when
  // wrapped, also the space between them. Measure each end independently.
  function selectionEdge(range,rect,first) {
    const caret = range.cloneRange();
    caret.collapse(first);
    const el = owner(caret.startContainer);
    const style = getComputedStyle(el.closest('p,.mf-h') || el);
    const line = parseFloat(style.lineHeight) || 0;
    const box = caret.getBoundingClientRect();
    const leading = Math.max(0,line-(box.height || rect.height))/2;
    // A selection can start with just one character at the end of a line.
    let {left,right} = rect;
    if (rect.height > line && box.bottom > rect.top && box.top < rect.bottom && box.left >= left && box.right <= right) {
      if (first) left = box.left;
      else right = box.right;
    }
    return {left,right,em:parseFloat(style.fontSize),y:first ? rect.top-leading : rect.bottom+leading};
  }

  // A wrapped paragraph is often full except for its last line. Measure
  // actual fragments only for nearby, reasonably sized prose. Treat very
  // long paragraphs and compound blocks as solid instead of walking them.
  function occupied(block,top,bottom,limit) {
    if (!block) return [];
    const view = block.querySelector('.mf-view') || block;
    const box = view.getBoundingClientRect(), first = view.firstElementChild;
    if (box.bottom < top || box.top > bottom) return [];
    if (box.height > limit || !first?.matches('p,.mf-h') || first.nextElementSibling) return [box];
    const text = document.createRange();
    text.selectNodeContents(first);
    return Array.from(text.getClientRects()).filter(r => r.width && r.height && r.bottom >= top && r.top <= bottom);
  }

  // Leave at least part of the strip over the selected words, even when
  // moving sideways to clear a short line. Never slide across the page.
  function openSlot(rows,edge,left,w,min,max) {
    const overlap = Math.min(8,(edge.right-edge.left)/2);
    let lo = Math.max(min,edge.left+overlap-w), hi = Math.min(max,edge.right-overlap);
    for (const r of rows) {
      if (r.right+gap <= hi && r.left < left+w+gap) lo = Math.max(lo,r.right+gap);
      else hi = Math.min(hi,r.left-gap-w);
    }
    if (lo <= hi) return clamp(left,lo,hi);
  }

  function place(range,rect,paper,w,h,crossBlock,previous) {
    const min = paper.left+10, max = paper.right-w-10;
    const ceiling = paper.top+gap, floor = paper.bottom-gap;
    const fits = top => top >= ceiling && top+h <= floor;
    if (!w || max < min) return;
    if (crossBlock) {
      // Across blocks, don't obstruct Shift+click in neighbouring prose.
      const left = rect.right+12, top = Math.max(ceiling,rect.top);
      if (left >= min && left <= max && fits(top)) return {left,top};
      return;
    }
    // Keep a second click on the same button when delimiters appear.
    const center = rect.left+rect.width/2;
    const sameRow = top => Math.abs(previous.top-top) < 2;
    const centered = (x,top) => {
      const left = clamp(x-w/2,min,max);
      return sameRow(top) && Math.abs(previous.left-left) < h ? clamp(previous.left,min,max) : left;
    };
    const start = owner(range.startContainer), row = start.closest('.mf-table tr');
    if (row) {
      const room = tableSpace(row,owner(range.endContainer).closest('tr'));
      if (!room) return;
      for (const top of [room.before-h-gap,room.after+gap]) {
        if (fits(top) && top >= room.ceiling+gap && top+h <= room.floor-gap)
          return {left:centered(center,top),top};
      }
      return;
    }

    const block = start.closest('.mf-block');
    if (!block) return;
    const prev = neighbour(block,'previousElementSibling'), next = neighbour(block,'nextElementSibling');
    const first = selectionEdge(range,rect,true), last = selectionEdge(range,rect,false);
    const above = first.y-h-highlightGap, below = last.y+highlightGap;
    const ink = [prev,block,next].flatMap(b => occupied(b,above-1,below+h+1,2*paper.height));
    const band = top => ink.filter(r => r.bottom > top-1 && r.top < top+h+1);

    // Use a generous line ending, within two characters of the selection.
    // Leave room for ** on both sides, then let revealed markers use it.
    const middle = (rect.top+rect.bottom-h)/2;
    if (rect.right+gap <= max && fits(middle)) {
      const left = band(middle).reduce((x,r) => Math.max(x,r.right),rect.right)+gap;
      const room = 2*last.em;
      const staying = sameRow(middle) && Math.abs(previous.left-left) <= room+1;
      if (left-rect.right <= room+gap && left+(staying ? 0 : room) <= max) return {left,top:middle};
    }

    // Look for whitespace along the two edges, never a line farther away.
    // In dense text the nearest unselected line may be covered temporarily.
    let fallback;
    for (const [top,edge,other] of [[above,first,prev],[below,last,next]]) {
      if (!fits(top)) continue;
      const left = centered(clamp(center,edge.left,edge.right),top);
      const slot = openSlot(band(top),edge,left,w,min,max);
      if (slot !== undefined) return {left:slot,top};
      const guard = other?.matches('.mf-block-heading,.mf-block-table,.mf-block-code') && other.getBoundingClientRect();
      if (!guard || guard.bottom <= top || guard.top >= top+h) fallback ??= {left,top};
    }
    return fallback;
  }

  App.prototype.updateFloatingBar = function (sel = global.getSelection()) {
    const bar = this.dom.floatBar;
    if (!bar) return;
    if (this.mode === 'source' || this.editor?.mouseSelecting || this.editor?.composing) return this.hideFloatingBar();
    // A delayed selectionchange after undo must not reopen what the
    // keyboard just dismissed. A changed selection has its own toolbar.
    const last = this._dismissedFloat;
    if (last && sel?.anchorNode === last.anchorNode && sel.anchorOffset === last.anchorOffset &&
        sel.focusNode === last.focusNode && sel.focusOffset === last.focusOffset) return;
    this._dismissedFloat = null;
    // A format can briefly collapse the selection while re-rendering it.
    // Keep the previous target through that transition only.
    if (!sel?.rangeCount || sel.isCollapsed) return bar.classList.add('hidden');
    const range = sel.getRangeAt(0), anchor = owner(sel.anchorNode);
    if (!this.dom.content.contains(anchor) || anchor.closest('.mf-fnref') || !range.toString().trim()) return this.hideFloatingBar();
    const rect = range.getBoundingClientRect(), paper = this.dom.scroller.getBoundingClientRect();
    if (rect.bottom <= paper.top || rect.top >= paper.bottom || !rect.height) return this.hideFloatingBar();
    const frame = byId('editor-wrap').getBoundingClientRect();
    const previous = {left:parseFloat(bar.style.left)+frame.left,top:parseFloat(bar.style.top)+frame.top};
    bar.classList.remove('hidden');
    const point = place(range,rect,paper,bar.offsetWidth,bar.offsetHeight,this.editor?.selectionIndex() === -2,previous);
    if (!point) return this.hideFloatingBar();
    bar.style.left = Math.round(point.left-frame.left)+'px';
    bar.style.top = Math.round(point.top-frame.top)+'px';
  };

  App.prototype.hideFloatingBar = function (dismiss = false) {
    const bar = this.dom.floatBar;
    if (!bar) return;
    this._dismissedFloat = null;
    if (dismiss) {
      const sel = global.getSelection();
      if (sel?.rangeCount && !sel.isCollapsed && this.dom.content.contains(sel.anchorNode)) {
        const {anchorNode,anchorOffset,focusNode,focusOffset} = sel;
        this._dismissedFloat = {anchorNode,anchorOffset,focusNode,focusOffset};
      }
    }
    bar.classList.add('hidden');
    // A new document, drag or scroll has no previous click to preserve.
    bar.style.removeProperty('left');
    bar.style.removeProperty('top');
  };
})(typeof window !== 'undefined' ? window : globalThis);
