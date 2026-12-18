/* A heading follows the document's ID index. A paragraph split need not
 * renumber every heading, or create buttons for the entire document. */
(function (global) {
  'use strict';
  const MF = global.MF;
  class Heading {
    constructor(lookup,block,idx,text) {
      this.lookup = lookup;
      this.id = block.id;
      this.level = block.level || 1;
      this.text = text;
      this.initial = idx;
    }
    get idx() {
      const index = this.lookup(this.id);
      return index < 0 ? this.initial : index;
    }
  }

  function headings(doc) {
    const out = [], stack = [], lookup = id => doc.indexOfId(id);
    for (let i = 0; i < doc.blockCount(); i++) {
      const b = doc.getBlock(i);
      if (b.type !== 'heading') continue;
      const item = new Heading(lookup,b,i,b.text || MF.stripInline(MF.blockText(doc.li,b)));
      while (stack.length && stack.at(-1).level >= item.level) stack.pop();
      item.parent = stack.at(-1);
      if (item.parent) item.parent.branch = true;
      item.depth = stack.length;
      stack.push(item);
      out.push(item);
    }
    return out;
  }

  // .ol-item and .ol-turn have the same fixed height in every theme.
  const ROW = 23, OVERSCAN = 12;
  class OutlineList {
    constructor(el) {
      this.el = el;
      this.buttons = new Map();
      el.addEventListener('scroll',() => this.paint());
      el.addEventListener('focusin',() => this.paint());
      new ResizeObserver(() => this.paint()).observe(el);
    }
    reset(out,query,folded) {
      this.active = null;
      this.buttons.clear();
      this.rows = [];
      this.query = query;
      this.folded = folded;
      for (const o of out) {
        o.hiddenBy = o.parent && (o.parent.hiddenBy || (folded.has(o.parent.id) ? o.parent : null));
        o.row = query ? (o.text.toLowerCase().includes(query) ? this.rows.length : -1) :
          o.hiddenBy ? -1 : this.rows.length;
        if (o.row >= 0) this.rows.push(o);
      }
      this.start = this.end = -1;
      const holder = this.holder = document.createElement('div');
      if (!this.rows.length) {
        holder.className = 'ol-empty';
        holder.textContent = query ? '无匹配标题' : '无标题';
      } else {
        holder.style.position = 'relative';
        holder.style.height = this.rows.length * ROW + 'px';
      }
      this.el.replaceChildren(holder);
      this.paint();
    }
    paint() {
      if (!this.rows?.length) return;
      const {el,holder,rows,buttons} = this;
      const first = rows.length > 512 ? Math.max(0,Math.floor(el.scrollTop / ROW)-OVERSCAN) : 0;
      const end = rows.length > 512 ? Math.min(rows.length,Math.ceil((el.scrollTop+el.clientHeight)/ROW)+OVERSCAN) : rows.length;
      if (first === this.start && end === this.end) return;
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
        row.style.cssText = 'position:absolute;left:0;right:0;top:'+i*ROW+'px;--indent:'+o.depth*13+'px';
        const title = o.text || '(空)', expandable = o.branch && !this.query;
        const turn = document.createElement(expandable ? 'button' : 'span');
        turn.className = 'ol-turn';
        if (expandable) {
          const open = !this.folded.has(o.id);
          turn.type = 'button';
          turn.dataset.id = o.id;
          turn.setAttribute('aria-expanded',open);
          turn.setAttribute('aria-label',(open ? '收起 ' : '展开 ')+title);
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ol-item ol-lvl-'+o.level;
        button.dataset.id = o.id;
        button.dataset.level = o.level;
        button.title = button.textContent = title;
        row.append(turn,button);
        holder.insertBefore(row,next);
        buttons.set(o.id,button);
        next = row;
        if (o === this.active) this.highlight(button);
      }
    }
    highlight(button) {
      button.classList.add('active');
      button.setAttribute('aria-current','location');
    }
    get current() { return this.buttons.get(this.active?.id) || null; }
    select(item,keepScroll) {
      if (!this.query && item?.hiddenBy) item = item.hiddenBy;
      if (item === this.active) return;
      const old = this.current;
      old?.classList.remove('active');
      old?.removeAttribute('aria-current');
      this.active = item;
      if (!(item?.row >= 0)) return;
      if (!keepScroll) {
        const top = item.row*ROW+4, el = this.el;
        if (top < el.scrollTop) el.scrollTop = top-4;
        else if (top+ROW > el.scrollTop+el.clientHeight) el.scrollTop = top+ROW-el.clientHeight;
        this.paint();
      }
      if (this.current) this.highlight(this.current);
    }
  }
  MF.outline = Object.freeze({headings,OutlineList});
})(globalThis);
