/* Position selection shortcuts in viewport coordinates. Only the final
   write is relative to the editor, never to a DOM node inside the draft. */
(function (global) {
  'use strict';

  const {App} = global.MF;
  const {byId} = App._internal;
  const gap = 6;
  const clamp = (x,min,max) => Math.max(min,Math.min(x,max));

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

  // A short heading often leaves the ideal slot just to its right. Use
  // the text bounds, not the full-width heading rule. Bound the work on
  // long blocks and keep figures, code and other compound objects intact.
  function occupied(block) {
    if (!block) return null;
    const view = block.querySelector('.mf-view');
    if (!view) return block.getBoundingClientRect();
    const first = view.firstElementChild;
    if (first && !first.nextElementSibling && first.matches('p,.mf-h') &&
        first.offsetHeight <= 1.5 * parseFloat(getComputedStyle(first).lineHeight)) {
      const content = document.createRange();
      content.selectNodeContents(first);
      return content.getBoundingClientRect();
    }
    return view.getBoundingClientRect();
  }

  function proseSpace(start,end,rect) {
    const block = start.closest('.mf-block');
    if (!block) return null;
    const line = el => parseFloat(getComputedStyle(el).lineHeight) || rect.height;
    const leading = line(start);
    let prev = block.previousElementSibling, next = block.nextElementSibling;
    if (prev?.matches('.mf-block-blank')) prev = prev.previousElementSibling;
    if (next?.matches('.mf-block-blank')) next = next.nextElementSibling;
    const current = occupied(block);
    const objects = '.mf-block-heading,.mf-block-table,.mf-block-code';
    const above = occupied(prev), below = occupied(next);
    return {
      // Try an adjacent space first. In dense text, leave one line
      // available on either side for extending the selection.
      ink:[above,current,below].filter(Boolean),
      right:current.right + 12,
      before:rect.top - leading, after:rect.bottom + (start === end ? leading : line(end)),
      ceiling:prev?.matches(objects) ? above.bottom : 0,
      floor:next?.matches(objects) ? below.top : Infinity
    };
  }

  // Keep the strip within a button's reach of the midpoint. Slide only
  // as far as necessary to clear the neighbouring text.
  function openSlot(ink,top,height,width,center,left,min,max) {
    let lo = Math.max(min,center - width - 16), hi = Math.min(max,center + 16);
    for (const r of ink) {
      if (r.bottom <= top-1 || r.top >= top+height+1 || !r.width) continue;
      if (r.right <= center + 8) lo = Math.max(lo,r.right+8);
      else hi = Math.min(hi,r.left-width-8);
    }
    if (lo <= hi) return {left:clamp(left,lo,hi),top};
  }

  function place(rect,paper,w,h,room,previous) {
    const min = paper.left+10, max = paper.right-w-10;
    const ceiling = paper.top+gap, floor = paper.bottom-gap;
    const fits = top => top >= ceiling && top+h <= floor;
    if (!w || max < min) return;
    if (!room) {
      // Across blocks, don't obstruct Shift+click in neighbouring prose.
      const left = rect.right+12, top = Math.max(ceiling,rect.top);
      if (left >= min && left <= max && fits(top)) return {left,top};
      return;
    }
    const center = rect.left + rect.width/2;
    let left = clamp(center-w/2,min,max);
    // Revealing delimiters can nudge the words, but the next button
    // should stay under the pointer as long as the space is still free.
    if (Math.abs(previous-left) < 24) left = clamp(previous,min,max);
    if (room.ink) {
      const top = rect.top+(rect.height-h)/2;
      if (room.right >= rect.right && room.right <= max &&
          room.right-rect.right < w/2 && fits(top) &&
          room.ink.every(r => r.right <= room.right || r.bottom < top || r.top > top+h))
        return {left:room.right,top};
      for (const y of [rect.top-h-gap,rect.bottom+gap]) {
        if (!fits(y)) continue;
        const slot = openSlot(room.ink,y,h,w,center,left,min,max);
        if (slot) return slot;
      }
    }
    for (const top of [room.before-h-gap,room.after+gap]) {
      if (fits(top) && top >= room.ceiling+gap && top+h <= room.floor-gap) return {left,top};
    }
  }

  App.prototype.updateFloatingBar = function (sel = global.getSelection()) {
    const bar = this.dom.floatBar;
    if (!bar) return;
    if (!sel?.rangeCount || sel.isCollapsed || this.mode === 'source' ||
        this.editor?.mouseSelecting || this.editor?.composing) return this.hideFloatingBar();
    const owner = n => n.nodeType === 1 ? n : n.parentElement;
    const range = sel.getRangeAt(0), anchor = owner(sel.anchorNode);
    if (!this.dom.content.contains(anchor) || anchor.closest('.mf-fnref') || !range.toString().trim()) return this.hideFloatingBar();
    const rect = range.getBoundingClientRect(), paper = this.dom.scroller.getBoundingClientRect();
    if (rect.bottom <= paper.top || rect.top >= paper.bottom || !rect.height) return this.hideFloatingBar();
    let room = null;
    if (this.editor?.selectionIndex() !== -2) {
      const start = owner(range.startContainer), end = owner(range.endContainer);
      const row = start.closest('.mf-table tr');
      room = row ? tableSpace(row,end.closest('tr')) : proseSpace(start,end,rect);
      if (!room) return this.hideFloatingBar();
    }
    // Committing a format can briefly collapse the DOM selection during
    // a render. Keep using the last CSS position across that transient hide.
    const frame = byId('editor-wrap').getBoundingClientRect();
    const previous = parseFloat(bar.style.left) + frame.left;
    bar.classList.remove('hidden');
    const point = place(rect,paper,bar.offsetWidth,bar.offsetHeight,room,previous);
    if (!point) return this.hideFloatingBar();
    bar.style.left = Math.round(point.left-frame.left)+'px';
    bar.style.top = Math.round(point.top-frame.top)+'px';
  };

  App.prototype.hideFloatingBar = function () {
    this.dom.floatBar?.classList.add('hidden');
  };
})(typeof window !== 'undefined' ? window : globalThis);
