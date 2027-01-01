/* Reading points belong to one document and never store its text.
 * On return, a recorded move can relocate a section. An editing selection
 * is valid only while the same revision is still on screen. */
(function (global) {
  'use strict';
  const MF = global.MF, {App,editContent} = MF;

  App.prototype.pageLocation = function () {
    const v = this.virt, scroll = v.getScrollTop();
    // Even at the bottom, an earlier insertion can move the visible passage.
    if (!scroll || !v.count()) return {scroll};
    const line = v.currentLine(scroll);
    const point = line && this.editor.docPointFromDom(line.node,line.offset);
    const idx = point?.blockIdx ?? v.visibleRange().first;
    const y = point ? line.y : v.topOffset()+v.topOf(idx)-scroll;
    return {scroll,id:this.doc.getBlock(idx).id,line:this.doc.sourceLineOf(idx),y,
      charOffset:point?.charOffset,bias:point?.bias,atStart:point?.atStart};
  };

  function pageIndex(app,place) {
    if (!place.line) return place.scroll ? app.blocks.length-1 : 0;
    const idx = place.id == null ? -1 : app.indexOfId(place.id);
    return idx >= 0 ? idx : app.doc.sourceLines.indexAt(place.line-1);
  }

  // Store no manuscript fragments or in-memory block IDs. Older installations
  // recorded a number, still sufficient at the document start.
  App.prototype.saveScrollPosition = function () {
    if (!this.filePath || this.sourcePane?.active) return;
    clearTimeout(this._scrollSaveT);
    this._scrollSaveT = setTimeout(() => this.flushScrollPosition(),300);
  };

  App.prototype.flushScrollPosition = function () {
    if (!this._scrollSaveT) return;
    clearTimeout(this._scrollSaveT);
    this._scrollSaveT = null;
    if (!this.filePath) return;
    try {
      const map = JSON.parse(localStorage.getItem('markflow.scroll') || '{}') || {};
      const {id,...place} = this.pageLocation();
      delete map[this.filePath];
      map[this.filePath] = place.line ? place : place.scroll;
      const keys = Object.keys(map);
      if (keys.length > 40) delete map[keys[0]];
      localStorage.setItem('markflow.scroll',JSON.stringify(map));
    } catch (_) {}
  };

  App.prototype.reopenPage = function () {
    if (!this.filePath) return;
    try {
      const saved = JSON.parse(localStorage.getItem('markflow.scroll') || '{}')?.[this.filePath];
      if (Number.isFinite(saved) && saved > 0) this.restorePage({scroll:saved});
      else if (Number.isInteger(saved?.line) && saved.line > 0 && Number.isFinite(saved.y) &&
          (saved.charOffset == null || Number.isInteger(saved.charOffset))) this.restorePage(saved);
    } catch (_) {}
  };

  App.prototype.restorePage = function (place,context) {
    const v = this.virt;
    if (!place.line) {
      v.setScrollTop(place.scroll);
      v.render(true);
      if (context) this.editor.restoreStructuralCaret(context);
      return;
    }
    const idx = pageIndex(this,place);
    if (!v.getMountedElement(idx)) v.scrollToIndex(idx,'start');
    if (context) this.editor.restoreStructuralCaret(context);
    const el = v.getMountedElement(idx);
    if (!el) return;
    const p = place.charOffset == null ? {node:el,offset:0} :
      editContent.selectionPoint(this.editor.blockSelectionRoot(el),place);
    this.editor.alignPoint(p,place.y);
  };

  App.prototype.beginNavigation = function (target) {
    if (!this.blocks.length) return null;
    const place = this.sourcePane?.active ? {source:this.sourcePane.livePosition()} :
      {page:this.pageLocation(),context:this.editor.navigationCaret()};
    if (!this.commitActiveEdit()) return false;
    // The source cursor includes the draft. Resolve its owner only after
    // those lines have been accepted by the model.
    if (place.source && !this.sourcePane.bareCR) {
      const line = place.source.source[place.source.primary || 0].head.line;
      const i = this.doc.sourceLines.indexAt(line);
      place.mark = {id:this.doc.getBlock(i).id,offset:line+1-this.doc.sourceLineOf(i)};
    }
    return {...place,target,docId:this._docId,revision:this.doc.revision,epoch:this.doc.partitionEpoch};
  };

  App.prototype.rememberOrigin = function (origin) {
    if (!origin || origin.docId !== this._docId) return;
    const trail = this._trail;
    trail.push(origin);
    if (trail.length > 32) trail.shift();
    this.dom.back.classList.remove('hidden');
    this.editor.clearDocSelection(false);
    const sel = global.getSelection();
    if (this.dom.content.contains(sel.anchorNode)) sel.removeAllRanges();
  };

  App.prototype.returnToReading = function (at = this._trail.length-1) {
    const origin = this._trail[at];
    if (origin?.association) return this.notes?.navigation?.travel(-1);
    if (!origin || !this.commitActiveEdit()) return false;
    if (this.finder?.isOpen()) this.finder.close(false);
    this._trail.length = at;
    this.dom.back.classList.toggle('hidden',!at);
    return this.resumeReading(origin);
  };

  function readingAt(head,y) {
    return {source:[{anchor:head,head}],primary:0,reading:true,y};
  }

  App.prototype.resumeReading = function (origin) {
    if (origin.docId !== this._docId) return false;
    const unchanged = origin.revision === this.doc.revision && origin.epoch === this.doc.partitionEpoch;
    const {context,source} = origin;
    let {page,mark} = origin;
    const place = mark || page;
    if (!unchanged && origin.epoch === this.doc.partitionEpoch && place?.id != null) {
      const id = this.doc.readingId(place.id,origin.revision);
      if (id == null) {
        this.toast('有多个完全相同的章节，无法确定返回位置。');
        return false;
      }
      if (mark) mark = {...mark,id};
      else page = {...page,id};
    }
    this.editor.clearDocSelection(false);
    let moved;
    const i = !unchanged && mark ? this.indexOfId(mark.id) : -1;
    if (i >= 0) {
      // Never revive a stale selection. Keep its active end on the same
      // source line within the surviving block, clamped if it got shorter.
      const old = source.source[source.primary || 0].head;
      const first = this.doc.sourceLineOf(i)-1;
      const last = this.doc.sourceLines.get(i) - (i+1 < this.doc.blockCount() ? 1 : 0);
      const head = {line:first+Math.max(0,Math.min(mark.offset,last)),ch:old.ch};
      moved = readingAt(head,source.y);
    }
    if (this.sourcePane?.active) {
      const pane = this.sourcePane;
      let position = unchanged ? source || this.editor.sourcePosition(context) : moved;
      if (!position) {
        const line = page ? this.doc.sourceLineOf(pageIndex(this,page))-1 : source.source[source.primary || 0].head.line;
        const last = pane.bareCR ? pane.cm.lastLine() : this.doc.totalSourceLines()-1;
        position = readingAt({line:Math.min(line,last),ch:0},0);
      }
      pane.restorePosition(position);
      pane.cm.focus();
    } else {
      this.dom.scroller.focus({preventScroll:true});
      if (source) this.editor.restoreSourcePosition(moved || {...source,reading:!unchanged || source.reading});
      else this.restorePage(page,unchanged && context);
    }
    return true;
  };

  MF.headingSlug = text => text.toLowerCase().replace(/\s+/g,'-');

  // Resolve real footnotes through the same container parser as the page.
  // Do not render a whole quote or create active DOM just to find a note.
  function nestedNote(li,block,id,opts,depth) {
    if (block.type === 'footnote' && block.footnoteId === id) return {li,block};
    if (depth > MF.containers.MAX_DEPTH || !/^(footnote|quote|list)$/.test(block.type)) return;
    const source = MF.blockLinesT(li,block);
    for (const item of block.items || [null]) {
      const part = MF.containers.parse(block,source,opts,item);
      for (const child of part.blocks) {
        const hit = nestedNote(part.li,child,id,opts,depth+1);
        if (hit) return hit;
      }
    }
  }

  // A preview, an expanded reading and a jump often visit the same distant
  // definition. Remember only confirmed positions in this partition, never
  // the text or parsed container. A draft can introduce an earlier match.
  const notePositions = new WeakMap(), noteBatch = 512;
  function visitedNotes(app) {
    const {doc} = app, session = MF.DocumentSession;
    if (doc.blockCount()<=noteBatch || session.hasDraft(app)) return;
    let index = notePositions.get(doc.li);
    if (!index || index.epoch!==doc.partitionEpoch || !session.isSourceCurrent(app,index)) {
      index = {...session.sourceVersion(app),epoch:doc.partitionEpoch,positions:new Map()};
      notePositions.set(doc.li,index);
    }
    return index.positions;
  }

  // Hover can yield or defer an expensive container to an explicit read.
  // Navigation commits first. A preview must leave the writer's draft intact.
  function* noteSteps(app,id,peek = false) {
    const needle = '[^'+id+']:', opts = app.renderOpts();
    const {doc,li,editor} = app, editing = editor.changed ? editor.editing : -1;
    const {revision,changeSeq} = doc;
    const positions = visitedNotes(app), known = positions?.get(id);
    const start = known ?? 0, pristine = positions && known == null && changeSeq===0;
    for (let i = start; i < doc.blockCount(); i++) {
      if (!(i%noteBatch)) {
        if (i !== start) {
          yield;
          if (app.li!==li || doc.revision!==revision || doc.changeSeq!==changeSeq) return;
        }
        // Only before the first edit do source offsets describe every block.
        // Skip whole batches with no marker. A hit still needs the real parser.
        if (pristine) {
          const end = Math.min(i+noteBatch,doc.blockCount());
          const span = {start:doc.getBlock(i).start,end:doc.getBlock(end-1).end};
          if (MF.blockCharLen(li,span)<=128*1024 && !MF.blockText(li,span).includes(needle)) {
            i = end-1;
            continue;
          }
        }
      }
      const block = doc.getBlock(i), draft = editing === i;
      if (!draft && !/^(footnote|quote|list)$/.test(block.type)) continue;
      const direct = block.footnoteId === id;
      const possible = direct || MF.blockText(li,block).includes(needle);
      if (!possible && !draft) continue;
      // A large unsaved block can already own a new label. Its old spelling
      // cannot rule it out and thereby give a later duplicate precedence.
      if (peek && (draft || !direct) && MF.blockCharLen(li,block)>16384)
        return {index:i,deferred:true};
      let part = {li,blocks:[block]};
      if (draft) {
        const snapshot = editor.snapshotEdit();
        if (!snapshot) return;
        if (!snapshot.text.includes(needle)) continue;
        part = MF.containers.parseLines(MF.blockLinesT(null,{raw:snapshot.text}),opts);
      }
      for (const child of part.blocks) {
        const hit = nestedNote(part.li,child,id,opts,0);
        if (hit) {
          positions?.set(id,i);
          return {index:i,...hit};
        }
      }
    }
  }

  App.prototype.locateNote = function (id,current,peek) {
    if (id && this.settings.footnotes !== false) return MF.work.inSlices(noteSteps(this,id,peek),current);
  };

  // Only a real definition/reference is a target. A matching string in a
  // code example or in a disabled extension must never steal a jump.
  MF.elementAnchorIndex = function (app,anchor) {
    if (/^h-\d+$/.test(anchor)) {
      const idx = app.indexOfId(Number(anchor.slice(2)));
      if (idx >= 0 && app.doc.getBlock(idx).type==='heading' && 'h-'+app.doc.getBlock(idx).id===anchor) return idx;
    }
    const note = /^(fn|fnref)-(.+)$/.exec(anchor);
    if (note && app.settings.footnotes !== false) {
      if (note[1] === 'fn') {
        const found = MF.work.finish(noteSteps(app,note[2]));
        if (found) return found.index;
      } else {
        const needle = '[^'+note[2]+']';
        const opts = app.renderOpts();
        for (let i = 0; i < app.doc.blockCount(); ++i) {
          const b = app.doc.getBlock(i);
          if (!MF.blockText(app.li,b).includes(needle)) continue;
          let found = false;
          MF.containers.visitFootnotes(app.li,b,opts,null,id=>{ if (id===note[2]) found = true; });
          if (found) return i;
        }
      }
    }
    return -1;
  };

  MF.footnoteElement = function (block,anchor) {
    if (!block || !/^fn(?:ref)?-/.test(anchor)) return;
    const tag = anchor.startsWith('fn-') ? '.mf-footnote-def' : '.mf-fnref';
    return block.querySelector(tag+'[data-fn-id]#'+CSS.escape(anchor));
  };

  // A written fragment can address an exact, case-sensitive ID. Synthetic
  // footnote and outline controls use their own IDs, even on a collision.
  MF.authoredAnchor = function (app,name) {
    const point = MF.noteLinks?.documentAnchors?.(app.doc,app.settings)?.get(name);
    if (point?.duplicate) app.toast('锚点“'+name+'”重名，已定位到第一处。');
    return point;
  };

  MF.anchorElement = function (block,name) {
    return block?.querySelector('[data-mf-anchor="'+CSS.escape(name)+'"]');
  };

  MF.revealTarget = function (node) {
    if (!node) return;
    for (let p=node.parentElement; p; p=p.parentElement) {
      if (p.localName==='details') p.open = true;
    }
    node.scrollIntoView({block:'nearest'});
  };

  function headingIndex(app,anchor) {
    let name;
    try { name = MF.headingSlug(decodeURIComponent(anchor)); } catch (_) { return -1; }
    const matches = text => MF.headingSlug(text || '') === name;
    // A commit can leave the sidebar pointing at a reused ID. Use current
    // labels until the queued refresh, stopping at the first matching name.
    if (app._olT) {
      for (let i = 0; i < app.doc.blockCount(); i++) {
        const block = app.doc.getBlock(i);
        if (block.type === 'heading' && matches(MF.headingText(block,app.doc.refs))) return i;
      }
      return -1;
    }
    return app.outline.find(h=>matches(h.anchorText ?? h.text))?.idx ?? -1;
  }

  App.prototype.scrollToAnchor = function (anchor,fromLink=false) {
    if (!anchor) return false;
    if (!fromLink && anchor.startsWith('fnref-')) {
      const at = this._trail.findLastIndex(p => p.target === 'fn-'+anchor.slice(6));
      if (at >= 0) return this.returnToReading(at);
    }
    const origin = this.beginNavigation(anchor);
    if (!origin) return false;
    let name;
    try { name = decodeURIComponent(anchor); } catch (_) { /* ignore malformed fragments */ }
    const point = fromLink && name && MF.authoredAnchor(this,name);
    let idx = point ? point.idx : fromLink ? headingIndex(this,anchor) : -1;
    const named = idx >= 0;
    if (!named) idx = MF.elementAnchorIndex(this,anchor);
    const note = !named && /^fn(ref)?-/.test(anchor);
    if (idx < 0 && !fromLink && !note) idx = headingIndex(this,anchor);
    if (idx < 0) {
      if (origin?.context) this.editor.restoreStructuralCaret(origin.context);
      return false;
    }
    if (named) origin.target = null;
    this.rememberOrigin(origin);
    const block = this.virt.scrollToIndex(idx,note ? 'center' : 'start');
    if (point) MF.revealTarget(MF.anchorElement(block,name));
    if (note) MF.revealTarget(MF.footnoteElement(block,anchor));
    this.dom.scroller.focus({preventScroll:true});
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
