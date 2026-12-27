/* A heading follows the document's ID index. A paragraph split need not
 * renumber every heading, or create buttons for the entire document. */
(function (global) {
  'use strict';
  const MF = global.MF;
  class Heading {
    constructor(lookup,block,idx,label) {
      this.lookup = lookup;
      this.id = block.id;
      this.level = block.level || 1;
      this.text = label.text;
      if (label.anchorText!=null) this.anchorText = label.anchorText;
      this.usesRefs = !!block.refHeading;
      this.initial = idx;
      this.branch = false;
      this.parent = undefined;
      this.depth = 0;
    }
    get idx() {
      const index = this.lookup(this.id);
      return index < 0 ? this.initial : index;
    }
  }

  function headingLabel(doc,block) {
    return block.text==null ? {text:MF.stripInline(MF.blockText(doc.li,block))}
      : MF.headingLabel(block,doc.refs,doc.syntax);
  }

  function at(out,index) {
    let lo = 0, hi = out.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (out[mid].idx <= index) lo = mid + 1;
      else hi = mid;
    }
    return out[lo-1] || null;
  }

  // A branch starts exactly when the next heading is deeper. The parent
  // chain of the previous heading is the complete stack at this boundary.
  function link(previous,item) {
    if (previous) previous.branch = !!item && item.level > previous.level;
    if (!item) return;
    let parent = previous;
    while (parent && parent.level >= item.level) parent = parent.parent;
    item.parent = parent;
    item.depth = parent ? parent.depth+1 : 0;
  }

  function headings(doc) {
    const out = [], lookup = id => doc.indexOfId(id);
    for (let i = 0; i < doc.blockCount(); i++) {
      const b = doc.getBlock(i);
      if (b.type !== 'heading') continue;
      const item = new Heading(lookup,b,i,headingLabel(doc,b));
      link(out[out.length-1],item);
      out.push(item);
    }
    return out;
  }

  // Only for one accepted, contiguous change since the last complete tree.
  // Removed IDs have no current index. Their initial positions may already
  // be out of date after earlier paragraph edits.
  function update(out,doc,change) {
    const {idx,removedCount,insertedCount,inserted} = change;
    if (change.fullRefresh || change.touchesRefs || removedCount > 8192 || insertedCount > 8192 ||
        !inserted || inserted.length !== insertedCount) return false;
    const lookup = id => doc.indexOfId(id);
    let lo = 0, hi = out.length;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1, at = lookup(out[mid].id);
      if (at >= 0 && at < idx) lo = mid+1;
      else hi = mid;
    }
    let end = lo, shallowest = Infinity;
    while (end < out.length && lookup(out[end].id) < idx+insertedCount) {
      shallowest = Math.min(shallowest,out[end++].level);
    }
    const added = [];
    for (let i = 0; i < inserted.length; i++) {
      const b = inserted[i];
      if (b.type !== 'heading') continue;
      const heading = new Heading(lookup,b,idx+i,headingLabel(doc,b));
      shallowest = Math.min(shallowest,heading.level);
      added.push(heading);
    }
    if (lo === end && !added.length) return true;
    out.splice(lo,end-lo,...added);
    // A matching name, depth or immediate parent does not settle the rest
    // of a subtree. Stop only after both old and new ancestors have closed.
    for (let i = lo; i <= out.length; i++) {
      link(out[i-1],out[i]);
      if (i >= lo+added.length && out[i]?.level <= shallowest) break;
    }
    return true;
  }

  // The virtual offsets and the actual buttons share one height.
  const ROW = 26, OVERSCAN = 6;
  class OutlineList {
    constructor(el,labelEnds,caption,filter) {
      this.el = el;
      el.style.setProperty('--outline-row',ROW+'px');
      this.labelEnds = labelEnds;
      this.caption = caption;
      this.filter = filter;
      this.buttons = new Map();
      el.addEventListener('scroll',() => this.paint());
      el.addEventListener('focusin',event => {
        const button = event.target.closest('.ol-item');
        this.caption.textContent = button?.childElementCount ? button.title : '';
        this.paint();
        // A longer keyboard caption can shrink the visible list after the
        // virtual row has already been mounted and focused.
        button?.scrollIntoView({block:'nearest',inline:'nearest'});
      });
      el.addEventListener('keydown',event => this.onKey(event));
      new ResizeObserver(() => this.paint()).observe(el);
    }
    // The first transaction ID can be both a destination and a source.
    // Remove old choices before installing any of the new ones. For identical
    // copies only unanimous folds travel. Restore a mixed choice only when
    // undo brings the exact original IDs back in this same manuscript.
    followMoves(moves,folded,focus) {
      for (const match of moves) {
        const saved = this.duplicates?.get(match.key);
        if (!focus && !folded.size && !saved) continue;
        const current = focus, incoming = [], hidden = new Set();
        const groups = match(id => saved || id === current || folded.has(id));
        if (!groups) continue;
        for (const [from,to] of groups) {
          if (from.includes(current)) focus = from.length === 1 ? to[0] : null;
          const closed = from.every(id => folded.has(id));
          for (const id of from) if (folded.delete(id) && !closed) hidden.add(id);
          for (const id of to) if (closed || to.length > 1 && saved?.has(id)) incoming.push(id);
        }
        for (const id of incoming) folded.add(id);
        if (hidden.size && match.key) (this.duplicates ??= new WeakMap()).set(match.key,hidden);
        else if (saved) this.duplicates.delete(match.key);
      }
      return focus;
    }
    reset(out,query,folded,heading,keepScroll,moves) {
      // The keyboard can be browsing a different chapter from the one on
      // the page. Read focus now, not when the pending edit was scheduled.
      const focus = this.el.contains(document.activeElement) ? document.activeElement.closest('button[data-id]') : null;
      if (folded !== this.folded) this.duplicates = null;
      let focusId = focus && +focus.dataset.id;
      if (moves) focusId = this.followMoves(moves,folded,focusId);
      const oldRow = focus && +focus.parentElement.dataset.row;
      let target;
      const previous = this.rows;
      this.rows = [];
      this.query = query;
      this.folded = folded;
      for (const o of out) {
        o.hiddenBy = o.parent && (o.parent.hiddenBy || (folded.has(o.parent.id) ? o.parent : null));
        o.row = query ? (o.text.toLowerCase().includes(query) ? this.rows.length : -1) :
          o.hiddenBy ? -1 : this.rows.length;
        if (o.row >= 0) this.rows.push(o);
        if (o.id === focusId) target = o;
      }
      this.start = this.end = -1;
      if (previous?.length && this.rows.length) {
        this.retainRows(previous);
      } else {
        this.buttons.clear();
        const holder = this.holder = document.createElement('div');
        if (!this.rows.length) {
          holder.className = 'ol-empty';
          holder.textContent = query ? '无匹配标题' : '无标题';
        } else {
          holder.setAttribute('role','list');
          holder.style.position = 'relative';
        }
        this.el.replaceChildren(holder);
      }
      if (this.rows.length) this.holder.style.height = this.rows.length * ROW + 'px';
      // Choose the destination before laying out any labels. Opening in
      // the middle of a book should not first paint chapter one.
      this.select(heading,keepScroll || !!focus);
      if (focus) {
        if (!this.rows.length || focusId == null) return this.filter.focus({preventScroll:true});
        if (!query && target?.hiddenBy) target = target.hiddenBy;
        this.focusRow(target?.row >= 0 ? target.row : oldRow,focus.classList.contains('ol-turn'));
      }
    }
    // Only the mounted buttons need attention. Unchanged headings keep
    // their order, focus, label and measured layout even if their row moved.
    retainRows(previous) {
      for (const [id,button] of this.buttons) {
        const row = button.parentNode, old = +row.dataset.row;
        const item = previous[old], i = item.row, turn = button.previousElementSibling;
        const branch = !!item.branch && !this.query;
        if (this.rows[i] !== item || branch !== turn.hasAttribute('aria-expanded') ||
            (branch && turn.ariaExpanded !== String(!this.folded.has(id)))) {
          row.remove();
          this.buttons.delete(id);
          continue;
        }
        if (old !== i) {
          row.dataset.row = i;
          row.setAttribute('aria-posinset',i+1);
          row.style.top = i*ROW+'px';
        }
        if (previous.length !== this.rows.length) row.setAttribute('aria-setsize',this.rows.length);
        row.style.setProperty('--indent',item.depth*13+'px');
      }
    }
    rename(out,doc,change) {
      if (change.fullRefresh || change.touchesRefs || change.removedCount !== 1 || change.insertedCount !== 1) return false;
      const block = change.inserted[0], item = at(out,change.idx);
      if (block.type !== 'heading' || item?.id !== block.id || item.level !== block.level) return false;
      const {text,anchorText} = headingLabel(doc,block);
      if (this.query && text.toLowerCase().includes(this.query) !== (item.row >= 0)) return false;
      item.text = text;
      item.anchorText = anchorText;
      item.usesRefs = !!block.refHeading;
      const button = this.buttons.get(item.id);
      if (button) this.label(button,item);
      return true;
    }
    label(button,item) {
      const title = item.text || '(空)', turn = button.previousElementSibling;
      button.title = title;
      this.labelEnds(button,title,6);
      if (document.activeElement === button) this.caption.textContent = button.childElementCount ? title : '';
      if (turn.hasAttribute('aria-expanded')) {
        turn.setAttribute('aria-label',(this.folded.has(item.id) ? '展开 ' : '收起 ')+title);
      }
    }
    paint() {
      if (!this.rows?.length) return;
      const {el,holder,rows,buttons} = this;
      const top = el.scrollTop;
      this.visible = Math.floor(top/ROW);
      const first = Math.max(0,this.visible-OVERSCAN);
      const end = Math.min(rows.length,Math.ceil((top+el.clientHeight)/ROW)+OVERSCAN);
      if (first === this.start && end === this.end) return this.tabStop();
      this.start = first;
      this.end = end;
      for (const [id,button] of buttons) {
        const row = button.parentNode, i = +row.dataset.row;
        if ((i < first || i >= end) && !row.contains(document.activeElement)) {
          row.remove();
          buttons.delete(id);
        }
      }
      // Keep overlapping nodes and tab order as the window moves.
      let next = holder.lastElementChild;
      if (next && +next.dataset.row < end) next = null;
      for (let i = end-1; i >= first; i--) {
        const o = rows[i], existing = buttons.get(o.id);
        if (existing) { next = existing.parentNode; continue; }
        const row = document.createElement('div');
        row.className = 'ol-row';
        row.dataset.row = i;
        row.setAttribute('role','listitem');
        row.setAttribute('aria-posinset',i+1);
        row.setAttribute('aria-setsize',rows.length);
        row.style.cssText = 'position:absolute;left:0;right:0;top:'+i*ROW+'px;--indent:'+o.depth*13+'px';
        const expandable = o.branch && !this.query;
        const turn = document.createElement(expandable ? 'button' : 'span');
        turn.className = 'ol-turn';
        if (expandable) {
          const open = !this.folded.has(o.id);
          turn.type = 'button';
          turn.tabIndex = -1;
          turn.dataset.id = o.id;
          turn.setAttribute('aria-expanded',open);
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.className = 'ol-item ol-lvl-'+o.level;
        button.dataset.id = o.id;
        button.dataset.level = o.level;
        row.append(turn,button);
        this.label(button,o);
        holder.insertBefore(row,next);
        buttons.set(o.id,button);
        next = row;
        if (o === this.active) this.highlight(button);
      }
      this.tabStop();
    }
    // One tab stop for the whole outline. Arrow keys follow logical rows
    // even when the next destination hasn't been mounted yet.
    tabStop() {
      const active = this.el.contains(document.activeElement) && document.activeElement.closest('.ol-item');
      const visible = this.rows?.[this.visible];
      const next = active || this.current || this.buttons.get(visible?.id) || this.buttons.values().next().value;
      if (next !== this.stop) {
        if (this.stop) this.stop.tabIndex = -1;
        this.stop = next;
      }
      if (next && next.tabIndex !== 0) next.tabIndex = 0;
    }
    focusRow(i,disclosure = false) {
      if (!this.rows?.length) return;
      i = Math.max(0,Math.min(this.rows.length-1,i));
      const y = i*ROW, el = this.el;
      if (y < el.scrollTop) el.scrollTop = y;
      else if (y+ROW > el.scrollTop+el.clientHeight) el.scrollTop = y+ROW-el.clientHeight;
      this.paint();
      const button = this.buttons.get(this.rows[i].id), turn = button?.previousElementSibling;
      (disclosure && turn?.matches('button') ? turn : button)?.focus({preventScroll:true});
    }
    onKey(e) {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const row = e.target.closest('.ol-row');
      if (!row) return;
      const i = +row.dataset.row;
      if (e.key === 'ArrowDown') this.focusRow(i+1);
      else if (e.key === 'ArrowUp') this.focusRow(i-1);
      else if (e.key === 'Home') this.focusRow(0);
      else if (e.key === 'End') this.focusRow(this.rows.length-1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const turn = row.querySelector('button.ol-turn'), left = e.key === 'ArrowLeft';
        if (turn && (turn.getAttribute('aria-expanded') === 'true') === left) {
          turn.click();
          this.focusRow(i);
        } else if (!this.query && left && this.rows[i].parent) this.focusRow(this.rows[i].parent.row);
        else if (turn && !left) this.focusRow(i+1);
      } else return;
      e.preventDefault();
    }
    highlight(button) {
      button.classList.add('active');
      button.setAttribute('aria-current','location');
    }
    get current() { return this.buttons.get(this.active?.id) || null; }
    select(item,keepScroll) {
      if (!this.query && item?.hiddenBy) item = item.hiddenBy;
      if (item === this.active && this.start >= 0) return;
      const old = this.current;
      old?.classList.remove('active');
      old?.removeAttribute('aria-current');
      this.active = item;
      if (!keepScroll && item?.row >= 0) {
        const top = item.row*ROW+4, el = this.el;
        if (top < el.scrollTop) el.scrollTop = top-4;
        else if (top+ROW > el.scrollTop+el.clientHeight) el.scrollTop = top+ROW-el.clientHeight;
      }
      this.paint();
      if (this.current) this.highlight(this.current);
    }
  }
  MF.outline = Object.freeze({headings,update,at,OutlineList});
})(globalThis);
