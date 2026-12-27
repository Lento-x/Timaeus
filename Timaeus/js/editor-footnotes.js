/* Footnote definitions and references own separate, literal Markdown source. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {sanitizeFootnoteId} = MF.blockSyntax;
  const {graphemeStep,cutEdge} = MF.inline;
  const {sourceText,visibleTextLength,markerOwner} = MF.editContent;
  const {restoreViewFocus,buildUnwrappedFootnoteNodes,cleanDelimiterVal,placeCaretAtLinearOffset,
    mergeAdjacentRawDelims,caretOffsetInElement} = MF.markers;

  // The gutter is part of the rich editing host. Read the prefix verbatim:
  // indentation, tabs and a missing space after the colon all belong to it.
  const headSelector = '.mf-fn-label[data-mf-fn-head]';
  Editor.prototype.prepareFootnoteHeads = function (view) {
    for (const label of view.querySelectorAll('[data-mf-fn-source] > .mf-fn-label:not([data-mf-fn-head])')) {
      const raw = JSON.parse(label.parentElement.dataset.mfFnSource);
      label.textContent = MF.footnoteSource(raw).prefixes[0];
      label.dataset.mfFnHead = '';
      label.removeAttribute('contenteditable');
      label.removeAttribute('title');
    }
  };

  function offsetIn(label,node,offset) {
    if (label.firstChild === node && node.nodeType === 3) return offset;
    const r = document.createRange();
    r.selectNodeContents(label);
    r.setEnd(node,offset);
    return r.toString().length;
  }

  Editor.prototype.footnoteHeadRange = function (sel = global.getSelection()) {
    if (!this.rich || !sel?.rangeCount) return;
    const node = sel.anchorNode;
    const label = (node.nodeType === 1 ? node : node.parentElement)?.closest(headSelector);
    if (!label?.contains(sel.focusNode) || !this.activeView()?.contains(label)) return;
    const a = offsetIn(label,node,sel.anchorOffset), b = offsetIn(label,sel.focusNode,sel.focusOffset);
    return {label,from:Math.min(a,b),to:Math.max(a,b),anchor:a,head:b};
  };

  Editor.prototype.focusFootnoteHead = function (label,e) {
    const idx = this.blockIndexFrom(label), view = label.closest('.mf-view');
    if (idx < 0 || !view) return;
    const ordinal = Array.prototype.indexOf.call(view.querySelectorAll('.mf-fn-label'),label);
    const wasSource = label.matches(headSelector);
    if (wasSource && this.footnoteHeadRange()?.label === label && e.detail > 1) return;
    const hit = this.caretRangeAtPoint(e.clientX,e.clientY);
    const pos = hit && label.contains(hit.startContainer) ? offsetIn(label,hit.startContainer,hit.startOffset) : 1;
    if (this.editing !== idx) this.enter(idx,{focus:false});
    const active = this.rich && this.activeView(), live = active && active.querySelectorAll(headSelector)[ordinal];
    if (!live) return;
    restoreViewFocus(active);
    // Map the rendered [id] to [^id]:, keeping the character under the pointer.
    const start = live.textContent.indexOf('[^');
    this.placeCaretInSpan(live,wasSource ? pos : start + pos + Number(pos > 0));
  };

  // A deletion must never let Blink merge the two grid cells. Keep even an
  // empty or temporarily invalid head editable until the normal block commit.
  Editor.prototype.replaceFootnoteHead = function ({label,from,to},text,kind) {
    this.syncRichHistoryCaret(this.activeView());
    const old = label.textContent;
    label.textContent = old.slice(0,from) + text + old.slice(to);
    this.placeCaretInSpan(label,from + text.length);
    if (old !== label.textContent) this.markChanged(kind ? {kind} : MF.editSession.STRUCTURAL_HISTORY);
  };

  Editor.prototype.footnoteHeadKey = function (e,ctx,sel) {
    const {key} = e, field = this.footnoteHeadRange(sel);
    if (!field) {
      // A heading, quote, list or inline style has its own left edge.
      // Backspace must edit that inner syntax before it can reach the label.
      if (!ctx.note || !sel?.isCollapsed || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey ||
          (key !== 'ArrowLeft' && key !== 'Backspace') || ctx.delimiter || ctx.cell ||
          !ctx.anchor?.matches('.mf-fn-body > p') ||
          MF.editContent.hasSide(ctx.note,sel.anchorNode,sel.anchorOffset,true)) return false;
      const label = ctx.note.previousElementSibling;
      if (!label?.matches(headSelector)) return false;
      e.preventDefault();
      this.placeCaretInSpan(label,label.textContent.length);
      return true;
    }
    const {label,from,to} = field, text = label.textContent;
    const right = from === to && to === text.length;
    if (key === 'Enter' || key === 'Tab' || (key === 'ArrowRight' && right && !e.shiftKey)) {
      e.preventDefault();
      this.placeCaret(label.nextElementSibling,true);
      this.updateContext();
    } else if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      if (from === to) {
        const back = key === 'Backspace';
        if (back && !from) return true;
        if (!back && right) {
          this.placeCaret(label.nextElementSibling,true);
          this.updateContext();
          return true;
        }
        field[back ? 'from' : 'to'] = graphemeStep(text,from,back);
      }
      this.replaceFootnoteHead(field,'','delete');
    }
    return true;
  };

  Editor.prototype.ensureFootnoteAnchor = function (fnref) {
    if (!fnref) return null;
    var anchor = fnref.querySelector('a');
    if (!anchor) {
      var txt = (fnref.textContent || '').replace(/^\[([^\]]*)\]$/, '$1');
      anchor = document.createElement('a');
      anchor.textContent = txt;
      fnref.innerHTML = '';
      fnref.appendChild(anchor);
    } else {
      var legacyId = anchor.querySelector('.mf-fnref-id');
      if (legacyId) anchor.textContent = legacyId.textContent;
    }
    anchor.setAttribute('draggable', 'false');
    return anchor;
  };

  Editor.prototype.getFootnoteId = function (fnref) {
    if (!fnref) return '';
    var raw = sanitizeFootnoteId(sourceText(fnref.textContent || '',fnref),true);
    if (raw) return raw;
    return sanitizeFootnoteId(fnref.getAttribute('data-fn-id') || (fnref.id && fnref.id.indexOf('fnref-') === 0 ? fnref.id.slice(6) : ''),true);
  };

  Editor.prototype.syncFootnoteRef = function (fnref, stripZwsp) {
    if (!fnref) return '';
    var anchor = this.ensureFootnoteAnchor(fnref);
    if (anchor) {
      var hasExtra = false;
      for (var c = fnref.firstChild; c; c = c.nextSibling) {
        if (c !== anchor) { hasExtra = true; break; }
      }
      var rawAll = fnref.textContent || '';
      var cleanAll = sourceText(rawAll,fnref);
      var hasZwsp = stripZwsp && cleanAll && cleanAll !== rawAll;
      if (hasExtra || hasZwsp) {
        var sel = global.getSelection();
        var keepOff = null;
        if (sel && sel.rangeCount && sel.isCollapsed && fnref.contains(sel.anchorNode)) {
          try {
            var rKeep = document.createRange();
            rKeep.selectNodeContents(fnref);
            rKeep.setEnd(sel.anchorNode, sel.anchorOffset);
            keepOff = visibleTextLength(rKeep.toString(),fnref);
          } catch (_) {}
        }
        while (fnref.firstChild) fnref.firstChild.remove();
        anchor.textContent = cleanAll || '\u200b';
        fnref.appendChild(anchor);
        if (keepOff !== null && anchor.firstChild && anchor.firstChild.nodeType === 3) {
          var rRest = document.createRange();
          rRest.setStart(anchor.firstChild, Math.min(keepOff, anchor.firstChild.nodeValue.length));
          rRest.collapse(true);
          sel.removeAllRanges(); sel.addRange(rRest);
        }
      }
    }
    var id = sanitizeFootnoteId(sourceText((anchor || fnref).textContent,fnref),true);
    fnref.setAttribute('data-fn-id', id);
    if (id) fnref.id = 'fnref-' + id;
    else fnref.removeAttribute('id');
    if (anchor) {
      anchor.setAttribute('href', id ? ('#fn-' + id) : '#');
      anchor.setAttribute('aria-label',id ? '查看脚注 '+id : '脚注编号');
    }
    return id;
  };

  Editor.prototype.prepareFootnoteRefs = function (view) {
    if (!view) return;
    var refs = view.querySelectorAll('.mf-fnref');
    for (var i = 0; i < refs.length; i++) {
      refs[i].removeAttribute('contenteditable');
      this.ensureFootnoteAnchor(refs[i]);
    }
  };

  Editor.prototype.createFootnoteRefEl = function (initialId) {
    var cleanId = sanitizeFootnoteId(initialId);
    var sup = document.createElement('sup');
    sup.className = 'mf-fnref';
    sup.setAttribute('data-fn-id', cleanId);
    if (cleanId) sup.id = 'fnref-' + cleanId;
    var a = document.createElement('a');
    a.setAttribute('href', cleanId ? ('#fn-' + cleanId) : '#');
    a.setAttribute('aria-label',cleanId ? '查看脚注 '+cleanId : '脚注编号');
    a.setAttribute('draggable', 'false');
    a.textContent = cleanId || '\u200b';
    sup.appendChild(a);
    return sup;
  };

  Editor.prototype.fnrefMarkerSpans = function (fnref) {
    if (!fnref) return { open: null, close: null };
    var view = fnref.closest('.mf-view');
    var mid = fnref.getAttribute('data-mf-inline-id');
    if (!view || !mid) return { open: null, close: null };
    return {
      open: view.querySelector('.mf-delimiter-open[data-mf-for="' + mid + '"]'),
      close: view.querySelector('.mf-delimiter-close[data-mf-for="' + mid + '"]')
    };
  };

  Editor.prototype.focusFootnoteRef = function (fnref, opts) {
    if (!fnref) return false;
    opts = opts || {};
    var view = fnref.closest('.mf-view');
    var anchor = this.ensureFootnoteAnchor(fnref);
    if (!anchor) return false;
    if (view) {
      try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    }
    var rawText = sourceText(anchor.textContent || '',fnref);
    if (!anchor.firstChild || anchor.firstChild.nodeType !== 3) {
      anchor.textContent = rawText || '\u200b';
    }
    var txtNode = anchor.firstChild;
    var range = document.createRange();
    if (opts.selectAll && rawText) {
      range.selectNodeContents(anchor);
    } else if (!rawText) {
      range.setStart(txtNode, txtNode.nodeValue.length);
      range.collapse(true);
    } else if (opts.x != null && opts.y != null) {
      var aRect = anchor.getBoundingClientRect();
      if (opts.x <= aRect.left + 2) {
        range.setStart(txtNode, 0);
        range.collapse(true);
      } else if (opts.x >= aRect.right - 2) {
        range.setStart(txtNode, txtNode.nodeValue.length);
        range.collapse(true);
      } else {
        var hit = this.caretRangeAtPoint(opts.x, opts.y);
        if (hit && anchor.contains(hit.startContainer)) range = hit;
        else { range.setStart(txtNode, txtNode.nodeValue.length); range.collapse(true); }
      }
    } else if (opts.atStart) {
      range.setStart(txtNode, 0);
      range.collapse(true);
    } else {
      range.setStart(txtNode, txtNode.nodeValue.length);
      range.collapse(true);
    }
    var sel = global.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    this.updateContext();
    return true;
  };

  Editor.prototype.exitFootnoteRef = function (ref,after,stepPast) {
    if (!ref?.parentNode) return false;
    const view = ref.closest('.mf-view'), back = after === false;
    const edge = this.fnrefMarkerSpans(ref)[back ? 'open' : 'close'] || ref;
    const sibling = back ? 'previousSibling' : 'nextSibling';
    this.syncRichHistoryCaret(view);
    let text = edge[sibling];
    while (text?.nodeType === 3 && !text.length) {
      text.remove();
      text = edge[sibling];
    }
    let pos;
    if (text?.nodeType === 3 && (back || stepPast || text.data.startsWith('\u200b'))) {
      pos = back ? text.length : Number(text.data.startsWith('\u200b'));
      if (stepPast) pos = graphemeStep(text.data,pos,back);
    } else {
      text = document.createTextNode('\u200b');
      edge.parentNode.insertBefore(text,back ? edge : edge.nextSibling);
      pos = back ? 0 : 1;
    }
    restoreViewFocus(view);
    global.getSelection()?.collapse(text,pos);
    this.updateContext();
    this.markChanged();
    return true;
  };

  Editor.prototype.placeCaretInSpan = function (span,offset) {
    if (!span) return false;
    const node = span.firstChild?.nodeType === 3 ? span.firstChild : span;
    global.getSelection()?.collapse(node,node === span ? 0 : Math.max(0,Math.min(offset,node.length)));
    this.updateContext();
    return true;
  };

  Editor.prototype.unwrapFootnoteRef = function (ref,offset) {
    if (!ref?.parentNode) return false;
    const parent = ref.parentNode, {open,close} = this.fnrefMarkerSpans(ref);
    const nodes = buildUnwrappedFootnoteNodes(open?.textContent ?? ref.dataset.mfOpen ?? '',
      cleanDelimiterVal(ref.textContent),close?.textContent ?? ref.dataset.mfClose ?? '');
    if (!nodes.length) return this.deleteInlineCharacter(ref);
    this.removeMarkersWithin(ref);
    ref.replaceWith(...nodes);
    const length = nodes.reduce((len,n) => len + n.textContent.length,0);
    placeCaretAtLinearOffset(nodes,Math.max(0,Math.min(offset ?? length,length)));
    mergeAdjacentRawDelims(parent);
    this.markChanged();
    this.updateContext();
    return true;
  };

  // Deleting towards the label from either bracket and deleting through
  // an already absent bracket use the same grapheme and focus rules.
  function deleteLabelEdge(editor,ref,spans,back,fromOutside) {
    const label = editor.ensureFootnoteAnchor(ref), text = cleanDelimiterVal(label.textContent,ref);
    if (text) {
      const value = cutEdge(text,back);
      if (!value) ref.dataset.fnId = '';
      label.textContent = value || '\u200b';
      editor.syncFootnoteRef(ref);
      editor.focusFootnoteRef(ref,{atStart:!back});
    } else {
      const opposite = back ? spans.open : spans.close;
      if (!opposite?.textContent || (fromOutside && !back)) {
        return back || fromOutside ? editor.unwrapFootnoteRef(ref,0) : true;
      }
      opposite.textContent = cutEdge(opposite.textContent,back);
      editor.syncMarkerState();
      if (back) {
        if (fromOutside && !opposite.textContent) return editor.unwrapFootnoteRef(ref,0);
        editor.placeCaretInSpan(opposite,opposite.textContent.length);
      }
    }
    editor.markChanged();
    return true;
  }

  Editor.prototype.adjacentFootnoteKey = function (e,view,{backward:back,arrow,near}) {
    const role = back ? 'close' : 'open';
    const ref = near?.matches?.('.mf-delimiter-'+role) ? markerOwner(view,near) : near;
    if (!ref?.matches?.('.mf-fnref')) return false;
    e.preventDefault();
    const focus = () => this.focusFootnoteRef(ref,{atStart:!back});
    let spans = this.fnrefMarkerSpans(ref);
    const hidden = !spans[role];
    if (hidden) { focus(); spans = this.fnrefMarkerSpans(ref); }
    const span = spans[role], text = span?.textContent || '';
    if (arrow) {
      const start = back ? text.length : 0;
      const pos = hidden ? start : graphemeStep(text,start,back);
      if (text && pos !== (back ? 0 : text.length)) this.placeCaretInSpan(span,pos);
      else if (!hidden) focus();
    } else if (text) {
      span.textContent = cutEdge(text,back);
      if (span.textContent !== (back ? ']' : '[^')) {
        this.unwrapFootnoteRef(ref,back ? (spans.open?.textContent.length || 0)+visibleTextLength(ref.textContent,ref) : 0);
      } else {
        this.syncMarkerState();
        this.markChanged();
        this.placeCaretInSpan(span,back ? span.textContent.length : 0);
      }
    } else return deleteLabelEdge(this,ref,spans,back,true);
    return true;
  };

  // A reference has three editable regions. Interior text stays native.
  // At a boundary we move, edit the next region or unwrap the reference.
  Editor.prototype.handleFootnoteKey = function (e,ref,delimiter) {
    const sel = global.getSelection(), key = e.key;
    if (!sel?.rangeCount) return false;
    const finish = after => {
      e.preventDefault();
      this.syncMarkerState();
      this.syncFootnoteRef(ref,true);
      return this.exitFootnoteRef(ref,after);
    };
    if (key === 'Tab' || (key === 'Enter' && !e.ctrlKey && !e.metaKey)) return finish(key !== 'Tab' || !e.shiftKey);
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const arrow = key === 'ArrowLeft' || key === 'ArrowRight';
    const back = key === 'ArrowLeft' || key === 'Backspace';
    if (!arrow && key !== 'Backspace' && key !== 'Delete' && key !== ']') return false;
    if ((arrow || delimiter) && (e.shiftKey || !sel.isCollapsed)) return false;
    const anchor = this.ensureFootnoteAnchor(ref), spans = this.fnrefMarkerSpans(ref);
    const body = cleanDelimiterVal(anchor.textContent,ref);
    const pos = caretOffsetInElement(delimiter || ref,sel);
    if (pos < 0) return false;
    if (key === ']') {
      if (delimiter || !sel.isCollapsed || pos !== body.length || (spans.close?.textContent && spans.close.textContent !== ']')) return false;
      if (spans.close) spans.close.textContent = ']';
      return finish(true);
    }
    const left = spans.open?.textContent.length || 0;
    const before = (spans.open || ref).previousSibling;
    const removeBefore = () => {
      if (before?.nodeType !== 3) return false;
      const text = cleanDelimiterVal(before.data);
      if (!text) return false;
      before.data = cutEdge(text,true);
      return true;
    };
    if (delimiter) {
      const open = delimiter === spans.open, length = cleanDelimiterVal(delimiter.textContent).length;
      if (arrow) {
        if (open !== back) {
          if (back ? pos > 1 : pos+1 < length) return false;
          e.preventDefault();
          return this.focusFootnoteRef(ref,{atStart:open});
        }
        if (back ? pos > 0 && !(pos === 1 && before?.nodeType === 3) : pos < length) return false;
        e.preventDefault();
        return this.exitFootnoteRef(ref,!back,!back || !pos);
      }
      if (back && !pos && open) {
        e.preventDefault();
        if (!removeBefore()) return this.exitFootnoteRef(ref,false);
        sel.collapse(before,before.length);
        this.markChanged();
        this.updateContext();
        return true;
      }
      if (back ? !pos && !open : pos >= length && open) {
        e.preventDefault();
        return deleteLabelEdge(this,ref,spans,back,false);
      }
      if (length > 1 || (!back && (open || pos))) return false;
      e.preventDefault();
      delimiter.textContent = '';
      return this.unwrapFootnoteRef(ref,open ? 0 : left+body.length);
    }
    if (sel.isCollapsed && pos === (back ? 0 : body.length)) {
      const span = back ? spans.open : spans.close, value = span?.textContent || '';
      if (!arrow && !back && !value) return false;
      e.preventDefault();
      if (arrow) {
        if (!value) {
          if (!back) { this.syncMarkerState(); this.syncFootnoteRef(ref,true); }
          return this.exitFootnoteRef(ref,!back,true);
        }
        if (back && left === 1 && before?.nodeType === 3) return this.exitFootnoteRef(ref,false);
        return this.placeCaretInSpan(span,back ? left-1 : value.length);
      }
      if (value) span.textContent = cutEdge(value,back);
      else removeBefore();
      return this.unwrapFootnoteRef(ref,back ? span?.textContent.length || 0 : left+body.length);
    }
    // Keep the editable <sup><a> when deleting its last visible character.
    if (arrow || !body) return false;
    const clearsLabel = sel.isCollapsed ? !cutEdge(body,back) : cleanDelimiterVal(sel.toString(),ref).length >= body.length;
    if (!clearsLabel) return false;
    e.preventDefault();
    ref.dataset.fnId = '';
    anchor.textContent = '\u200b';
    sel.collapse(anchor.firstChild,1);
    this.syncFootnoteRef(ref);
    this.markChanged();
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
