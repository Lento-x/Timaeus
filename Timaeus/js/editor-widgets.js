/*!
 * Timaeus - editor widgets (footnotes, tables, live code/mermaid/math blocks)
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var Editor = MF && MF.Editor;
  if (!Editor) return;
  var H = Editor._internal;
  var sanitizeFootnoteId = H.sanitizeFootnoteId;
  var rawBody = H.rawBody;
  var restoreRawSeparators = H.restoreRawSeparators;

  /* ====================================================================== *
   * Interactive Footnote Reference Editing ([^id] with Typora delimiters)
   * ====================================================================== */

  Editor.prototype.ensureFootnoteAnchor = function (fnref) {
    if (!fnref) return null;
    var anchor = fnref.querySelector('a');
    if (!anchor) {
      var txt = (fnref.textContent || '').replace(/^\[|\]$/g, '');
      anchor = document.createElement('a');
      anchor.textContent = txt;
      fnref.innerHTML = '';
      fnref.appendChild(anchor);
    } else {
      var legacyId = anchor.querySelector('.mf-fnref-id');
      if (legacyId) anchor.textContent = legacyId.textContent;
    }
    anchor.setAttribute('draggable', 'false');
    if (!anchor.getAttribute('title')) anchor.setAttribute('title', '单击编辑脚注引用 · Ctrl+点击跳转到脚注');
    return anchor;
  };

  Editor.prototype.getFootnoteId = function (fnref) {
    if (!fnref) return '';
    var raw = sanitizeFootnoteId((fnref.textContent || '').replace(/^\[|\]$/g, ''));
    if (raw) return raw;
    return sanitizeFootnoteId(fnref.getAttribute('data-fn-id') || (fnref.id && fnref.id.indexOf('fnref-') === 0 ? fnref.id.slice(6) : ''));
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
      var hasZwsp = stripZwsp && rawAll.indexOf('\u200b') >= 0 && rawAll.replace(/\u200b/g, '').length > 0;
      if (hasExtra || hasZwsp) {
        var sel = global.getSelection();
        var keepOff = null;
        if (sel && sel.rangeCount && sel.isCollapsed && fnref.contains(sel.anchorNode)) {
          try {
            var rKeep = document.createRange();
            rKeep.selectNodeContents(fnref);
            rKeep.setEnd(sel.anchorNode, sel.anchorOffset);
            keepOff = rKeep.toString().replace(/\u200b/g, '').length;
          } catch (_) {}
        }
        var cleanAll = rawAll.replace(/\u200b/g, '');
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
    var id = sanitizeFootnoteId(anchor ? anchor.textContent : fnref.textContent);
    fnref.setAttribute('data-fn-id', id);
    if (id) fnref.id = 'fnref-' + id;
    else fnref.removeAttribute('id');
    if (anchor) anchor.setAttribute('href', id ? ('#fn-' + id) : '#');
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
    a.setAttribute('draggable', 'false');
    a.setAttribute('title', '单击编辑脚注引用 · Ctrl+点击跳转到脚注');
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
    var rawText = (anchor.textContent || '').replace(/\u200b/g, '');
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

  Editor.prototype.exitFootnoteRef = function (fnref, after, stepPast) {
    if (!fnref || !fnref.parentNode) return false;
    var view = fnref.closest('.mf-view');
    var spans = this.fnrefMarkerSpans(fnref);
    var edgeNode = after !== false ? (spans.close || fnref) : (spans.open || fnref);
    var parent = edgeNode.parentNode;
    if (!parent) return false;
    this.syncRichHistoryCaret(view);
    var targetNode, offset;
    if (after !== false) {
      var next = edgeNode.nextSibling;
      while (next && next.nodeType === 3 && next.nodeValue === '') {
        var emptyNext = next;
        next = next.nextSibling;
        emptyNext.remove();
      }
      if (stepPast && next && next.nodeType === 3) {
        targetNode = next;
        offset = targetNode.nodeValue.charAt(0) === '\u200b'
          ? Math.min(targetNode.nodeValue.length, 2)
          : Math.min(1, targetNode.nodeValue.length);
      } else if (next && next.nodeType === 3 && next.nodeValue.charAt(0) === '\u200b') {
        targetNode = next;
        offset = 1;
      } else {
        targetNode = document.createTextNode('\u200b');
        parent.insertBefore(targetNode, next);
        offset = 1;
      }
    } else {
      var prev = edgeNode.previousSibling;
      while (prev && prev.nodeType === 3 && prev.nodeValue === '') {
        var emptyPrev = prev;
        prev = prev.previousSibling;
        emptyPrev.remove();
      }
      if (prev && prev.nodeType === 3) {
        targetNode = prev;
        var prevLen = targetNode.nodeValue.length;
        offset = stepPast ? Math.max(0, prevLen - 1) : prevLen;
      } else {
        targetNode = document.createTextNode('\u200b');
        parent.insertBefore(targetNode, edgeNode);
        offset = 0;
      }
    }
    if (view) {
      try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    }
    var range = document.createRange();
    range.setStart(targetNode, offset);
    range.collapse(true);
    var sel = global.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    this.updateContext();
    this.markChanged();
    return true;
  };

  Editor.prototype.placeCaretInSpan = function (span, offset) {
    if (!span) return false;
    var r = document.createRange();
    if (span.firstChild && span.firstChild.nodeType === 3) {
      r.setStart(span.firstChild, Math.max(0, Math.min(offset, span.firstChild.nodeValue.length)));
    } else {
      r.setStart(span, 0);
    }
    r.collapse(true);
    var sel = global.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    this.updateContext();
    return true;
  };

  Editor.prototype.unwrapFootnoteRef = function (fnref, caretOffset) {
    if (!fnref || !fnref.parentNode) return false;
    var view = fnref.closest('.mf-view');
    var spans = this.fnrefMarkerSpans(fnref);
    var openTxt = spans.open ? spans.open.textContent : (fnref.getAttribute('data-mf-open') || '');
    var closeTxt = spans.close ? spans.close.textContent : (fnref.getAttribute('data-mf-close') || '');
    var bodyTxt = (fnref.textContent || '').replace(/\u200b/g, '');
    if (spans.open) spans.open.remove();
    if (spans.close) spans.close.remove();
    var groups = this._inlineMarkerGroups || [];
    this._inlineMarkerGroups = groups.filter(function (g) { return g.owner !== fnref; });
    var combined = openTxt + bodyTxt + closeTxt;
    var sel = global.getSelection();
    if (!combined) {
      var prev = fnref.previousSibling;
      var next = fnref.nextSibling;
      fnref.remove();
      var r0 = document.createRange();
      if (prev && prev.nodeType === 3) {
        r0.setStart(prev, prev.nodeValue.length);
      } else if (next && next.nodeType === 3) {
        r0.setStart(next, 0);
      } else {
        var zw = document.createTextNode('\u200b');
        if (view && view.firstElementChild) view.firstElementChild.appendChild(zw);
        r0.setStart(zw, 0);
      }
      r0.collapse(true);
      if (sel) { sel.removeAllRanges(); sel.addRange(r0); }
    } else {
      var parent = fnref.parentNode;
      if (Editor._internal && Editor._internal.buildUnwrappedFootnoteNodes) {
        var fnNodes = Editor._internal.buildUnwrappedFootnoteNodes(openTxt, bodyTxt, closeTxt);
        var fnFrag = document.createDocumentFragment();
        for (var fi = 0; fi < fnNodes.length; fi++) fnFrag.appendChild(fnNodes[fi]);
        parent.replaceChild(fnFrag, fnref);
        var off = caretOffset == null ? combined.length : Math.max(0, Math.min(caretOffset, combined.length));
        if (Editor._internal.placeCaretAtLinearOffset) Editor._internal.placeCaretAtLinearOffset(fnNodes, off);
        if (Editor._internal.mergeAdjacentRawDelims) Editor._internal.mergeAdjacentRawDelims(parent);
      } else {
        var txtNode = document.createTextNode(combined);
        fnref.replaceWith(txtNode);
        var off2 = caretOffset == null ? combined.length : Math.max(0, Math.min(caretOffset, combined.length));
        var r1 = document.createRange();
        r1.setStart(txtNode, off2);
        r1.collapse(true);
        if (sel) { sel.removeAllRanges(); sel.addRange(r1); }
      }
    }
    this.markChanged();
    this.updateContext();
    return true;
  };

  Editor.prototype.handleFootnoteDelimiterKey = function (e, view, delimiter, fnref) {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var role = delimiter.getAttribute('data-mf-role');
    var anchor = this.ensureFootnoteAnchor(fnref);
    var spans = this.fnrefMarkerSpans(fnref);
    var txt = (delimiter.textContent || '').replace(/\u200b/g, '');
    var rPos = document.createRange();
    rPos.selectNodeContents(delimiter);
    rPos.setEnd(sel.anchorNode, sel.anchorOffset);
    var pos = rPos.toString().replace(/\u200b/g, '').length;

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.syncMarkerState();
      this.syncFootnoteRef(fnref, true);
      this.exitFootnoteRef(fnref, true);
      return true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      this.syncMarkerState();
      this.syncFootnoteRef(fnref, true);
      this.exitFootnoteRef(fnref, !e.shiftKey);
      return true;
    }
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && sel.isCollapsed) {
      if (role === 'open') {
        if (e.key === 'ArrowRight') {
          if (pos + 1 >= txt.length) {
            e.preventDefault();
            this.focusFootnoteRef(fnref, { atStart: true });
            return true;
          }
          return false;
        }
        if (e.key === 'ArrowLeft') {
          if (pos === 0) {
            e.preventDefault();
            this.exitFootnoteRef(fnref, false, true);
            return true;
          }
          if (pos === 1 && delimiter.previousSibling && delimiter.previousSibling.nodeType === 3) {
            e.preventDefault();
            this.exitFootnoteRef(fnref, false, false);
            return true;
          }
          return false;
        }
        if (e.key === 'Backspace') {
          if (pos === 0) {
            e.preventDefault();
            var prevTxt = delimiter.previousSibling;
            if (prevTxt && prevTxt.nodeType === 3 && prevTxt.nodeValue.replace(/\u200b/g, '').length > 0) {
              prevTxt.nodeValue = prevTxt.nodeValue.slice(0, -1);
              var rp = document.createRange();
              rp.setStart(prevTxt, prevTxt.nodeValue.length);
              rp.collapse(true);
              sel.removeAllRanges(); sel.addRange(rp);
              this.markChanged();
              this.updateContext();
            } else {
              this.exitFootnoteRef(fnref, false, false);
            }
            return true;
          }
          if (txt.length <= 1) {
            e.preventDefault();
            delimiter.textContent = '';
            this.unwrapFootnoteRef(fnref, 0);
            return true;
          }
          return false;
        }
        if (e.key === 'Delete' && pos >= txt.length) {
          e.preventDefault();
          var bodyDel = (anchor.textContent || '').replace(/\u200b/g, '');
          if (bodyDel.length > 0) {
            anchor.textContent = bodyDel.slice(1) || '\u200b';
            this.syncFootnoteRef(fnref);
            this.focusFootnoteRef(fnref, { atStart: true });
            this.markChanged();
          } else if (spans.close && spans.close.textContent.length > 0) {
            spans.close.textContent = spans.close.textContent.slice(1);
            this.syncMarkerState();
            this.markChanged();
          }
          return true;
        }
      } else if (role === 'close') {
        if (e.key === 'ArrowLeft') {
          if (pos <= 1) {
            e.preventDefault();
            this.focusFootnoteRef(fnref, { atEnd: true });
            return true;
          }
          return false;
        }
        if (e.key === 'ArrowRight') {
          if (pos >= txt.length) {
            e.preventDefault();
            this.exitFootnoteRef(fnref, true, true);
            return true;
          }
          return false;
        }
        if (e.key === 'Backspace') {
          if (pos === 0) {
            e.preventDefault();
            var bodyBs = (anchor.textContent || '').replace(/\u200b/g, '');
            if (bodyBs.length > 0) {
              anchor.textContent = bodyBs.slice(0, -1) || '\u200b';
              this.syncFootnoteRef(fnref);
              this.focusFootnoteRef(fnref, { atEnd: true });
              this.markChanged();
            } else if (spans.open && spans.open.textContent.length > 0) {
              spans.open.textContent = spans.open.textContent.slice(0, -1);
              this.syncMarkerState();
              this.placeCaretInSpan(spans.open, spans.open.textContent.length);
              this.markChanged();
            } else {
              this.unwrapFootnoteRef(fnref, 0);
            }
            return true;
          }
          if (txt.length <= 1) {
            e.preventDefault();
            delimiter.textContent = '';
            var openLenBs = spans.open ? spans.open.textContent.length : 0;
            var bodyLenBs = (anchor.textContent || '').replace(/\u200b/g, '').length;
            this.unwrapFootnoteRef(fnref, openLenBs + bodyLenBs);
            return true;
          }
          return false;
        }
        if (e.key === 'Delete' && pos === 0 && txt.length <= 1) {
          e.preventDefault();
          delimiter.textContent = '';
          var openLenDel = spans.open ? spans.open.textContent.length : 0;
          var bodyLenDel = (anchor.textContent || '').replace(/\u200b/g, '').length;
          this.unwrapFootnoteRef(fnref, openLenDel + bodyLenDel);
          return true;
        }
      }
    }
    return false;
  };

  Editor.prototype.handleFootnoteKey = function (e, view, fnref) {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var anchor = this.ensureFootnoteAnchor(fnref);
    var spans = this.fnrefMarkerSpans(fnref);
    var rawText = (anchor.textContent || '').replace(/\u200b/g, '');

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.syncMarkerState();
      this.syncFootnoteRef(fnref, true);
      this.exitFootnoteRef(fnref, true);
      return true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      this.syncMarkerState();
      this.syncFootnoteRef(fnref, true);
      this.exitFootnoteRef(fnref, !e.shiftKey);
      return true;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === ']') {
      var closeTxt = spans.close ? spans.close.textContent : '';
      if ((closeTxt === ']' || closeTxt === '') && sel.isCollapsed) {
        var rAfter = document.createRange();
        rAfter.selectNodeContents(anchor);
        rAfter.setStart(sel.anchorNode, sel.anchorOffset);
        if (!rAfter.toString().replace(/\u200b/g, '')) {
          e.preventDefault();
          if (closeTxt === '' && spans.close) spans.close.textContent = ']';
          this.syncMarkerState();
          this.syncFootnoteRef(fnref, true);
          this.exitFootnoteRef(fnref, true);
          return true;
        }
      }
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Backspace') {
      var rBefore = document.createRange();
      rBefore.selectNodeContents(anchor);
      rBefore.setEnd(sel.anchorNode, sel.anchorOffset);
      var beforeLen = rBefore.toString().replace(/\u200b/g, '').length;
      if (sel.isCollapsed && beforeLen === 0) {
        // Caret is at start of fnref body (right after open delimiter "[^") -> backspace into open delimiter
        e.preventDefault();
        if (spans.open && spans.open.textContent.length > 0) {
          spans.open.textContent = spans.open.textContent.slice(0, -1);
          this.unwrapFootnoteRef(fnref, spans.open.textContent.length);
          return true;
        }
        // Open delimiter is already empty -> unwrap and backspace into preceding text if any
        var prevSib = (spans.open || fnref).previousSibling;
        if (prevSib && prevSib.nodeType === 3 && prevSib.nodeValue.replace(/\u200b/g, '').length > 0) {
          prevSib.nodeValue = prevSib.nodeValue.slice(0, -1);
        }
        this.unwrapFootnoteRef(fnref, 0);
        return true;
      }
      // Prevent Blink from destroying <sup><a> when deleting the final character of the footnote id
      var delLen = sel.isCollapsed ? 1 : sel.toString().replace(/\u200b/g, '').length;
      if (rawText.length > 0 && rawText.length <= delLen) {
        e.preventDefault();
        anchor.textContent = '\u200b';
        var re = document.createRange();
        re.setStart(anchor.firstChild, 1); re.collapse(true);
        sel.removeAllRanges(); sel.addRange(re);
        this.syncFootnoteRef(fnref);
        this.markChanged();
        return true;
      }
      return false;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Delete') {
      var rTail = document.createRange();
      rTail.selectNodeContents(anchor);
      rTail.setStart(sel.anchorNode, sel.anchorOffset);
      var tailLen = rTail.toString().replace(/\u200b/g, '').length;
      if (sel.isCollapsed && tailLen === 0) {
        if (spans.close && spans.close.textContent.length > 0) {
          e.preventDefault();
          spans.close.textContent = spans.close.textContent.slice(1);
          var openLenFnDel = spans.open ? spans.open.textContent.length : 0;
          this.unwrapFootnoteRef(fnref, openLenFnDel + rawText.length);
          return true;
        }
        return false;
      }
      var delLen2 = sel.isCollapsed ? 1 : sel.toString().replace(/\u200b/g, '').length;
      if (rawText.length > 0 && rawText.length <= delLen2) {
        e.preventDefault();
        anchor.textContent = '\u200b';
        var rd = document.createRange();
        rd.setStart(anchor.firstChild, 1); rd.collapse(true);
        sel.removeAllRanges(); sel.addRange(rd);
        this.syncFootnoteRef(fnref);
        this.markChanged();
        return true;
      }
      return false;
    }
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'ArrowLeft' && sel.isCollapsed) {
      var rL = document.createRange();
      rL.selectNodeContents(anchor);
      rL.setEnd(sel.anchorNode, sel.anchorOffset);
      if (rL.toString().replace(/\u200b/g, '').length === 0) {
        e.preventDefault();
        if (spans.open && spans.open.textContent.length > 1) {
          this.placeCaretInSpan(spans.open, spans.open.textContent.length - 1);
        } else if (spans.open && spans.open.textContent.length === 1) {
          if (spans.open.previousSibling && spans.open.previousSibling.nodeType === 3) {
            this.exitFootnoteRef(fnref, false, false);
          } else {
            this.placeCaretInSpan(spans.open, 0);
          }
        } else {
          this.exitFootnoteRef(fnref, false, true);
        }
        return true;
      }
    }
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'ArrowRight' && sel.isCollapsed) {
      var rR = document.createRange();
      rR.selectNodeContents(anchor);
      rR.setStart(sel.anchorNode, sel.anchorOffset);
      if (rR.toString().replace(/\u200b/g, '').length === 0) {
        e.preventDefault();
        if (spans.close && spans.close.textContent.length > 0) {
          this.placeCaretInSpan(spans.close, spans.close.textContent.length);
        } else {
          this.syncMarkerState();
          this.syncFootnoteRef(fnref, true);
          this.exitFootnoteRef(fnref, true, true);
        }
        return true;
      }
    }
    return false;
  };

  /* ====================================================================== *
   * Interactive Table Toolbar & Cell Operations
   * ====================================================================== */
  function tableToolsMarkup(dims) {
    return (
      '<span class="mf-tbl-dim">' + dims + '</span>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignLeft" title="左对齐">居左</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignCenter" title="居中对齐">居中</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignRight" title="右对齐">居右</button>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="rowAbove" title="在上方插入行">+上行</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="rowBelow" title="在下方插入行 (Ctrl+Enter)">+下行</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="colLeft" title="在左侧插入列">+左列</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="colRight" title="在右侧插入列">+右列</button>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn danger" data-tbl-act="rowDel" title="删除行">删行</button>' +
      '<button type="button" class="mf-tbl-btn danger" data-tbl-act="colDel" title="删除列">删列</button>'
    );
  }

  Editor.prototype.prepareTableTools = function (view) {
    var wraps = view.querySelectorAll('.mf-table-wrap');
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      if (!wrap.querySelector(':scope > .mf-table-tools')) {
        var bar = document.createElement('div');
        bar.className = 'mf-table-tools';
        bar.contentEditable = 'false';
        var tbl = wrap.querySelector('table');
        var dims = tbl ? (tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0)) : '';
        bar.innerHTML = tableToolsMarkup(dims);
        wrap.insertBefore(bar, wrap.firstChild);
      }
      this.syncTableToolState(wrap);
    }
    this.updateFloatingTableTools();
  };

  Editor.prototype.syncTableToolState = function (wrap) {
    if (!wrap) return;
    var tbl = wrap.querySelector('table');
    if (!tbl || !tbl.rows.length) return;
    var dims = tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0);
    var cell = this._activeCell && tbl.contains(this._activeCell) ? this._activeCell : tbl.rows[0].cells[0];
    var align = '';
    if (cell) {
      align = cell.style.textAlign || (tbl.rows[0].cells[cell.cellIndex] && tbl.rows[0].cells[cell.cellIndex].style.textAlign) || '';
    }
    var bars = [];
    var inlineBar = wrap.querySelector(':scope > .mf-table-tools');
    if (inlineBar) bars.push(inlineBar);
    if (this._floatingTableBar && this._floatingTableWrap === wrap) bars.push(this._floatingTableBar);
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      var dimEl = b.querySelector('.mf-tbl-dim');
      if (dimEl) dimEl.textContent = dims;
      var btns = b.querySelectorAll('[data-tbl-act^="align"]');
      for (var j = 0; j < btns.length; j++) {
        var act = btns[j].getAttribute('data-tbl-act');
        var match = (act === 'alignLeft' && align === 'left') || (act === 'alignCenter' && align === 'center') || (act === 'alignRight' && align === 'right');
        btns[j].classList.toggle('active', match);
        btns[j].setAttribute('aria-pressed', match ? 'true' : 'false');
      }
    }
  };

  Editor.prototype.hideFloatingTableTools = function () {
    if (this._tableToolsRaf) { cancelAnimationFrame(this._tableToolsRaf); this._tableToolsRaf = 0; }
    if (this._floatingTableWrap) {
      var prevInline = this._floatingTableWrap.querySelector(':scope > .mf-table-tools');
      if (prevInline) prevInline.classList.remove('mf-table-tools-ghost');
      this._floatingTableWrap = null;
    }
    if (this._floatingTableBar) {
      this._floatingTableBar.classList.add('hidden');
    }
  };

  Editor.prototype.scheduleFloatingTableTools = function () {
    if (this._tableToolsRaf) return;
    var self = this;
    this._tableToolsRaf = requestAnimationFrame(function () {
      self._tableToolsRaf = 0;
      self.updateFloatingTableTools();
    });
  };

  Editor.prototype.updateFloatingTableTools = function () {
    if (this._tableToolsRaf) { cancelAnimationFrame(this._tableToolsRaf); this._tableToolsRaf = 0; }
    if (!this._floatingTableBar) this._floatingTableBar = document.getElementById('table-tools-float');
    var floatBar = this._floatingTableBar;
    if (!floatBar) return;
    if (this.editing < 0 || !this.rich || this.ui.getMode() === 'source') {
      this.hideFloatingTableTools();
      return;
    }
    var view = this.activeView();
    if (!view) { this.hideFloatingTableTools(); return; }
    var wrap = (this._activeCell && view.contains(this._activeCell)) ? this._activeCell.closest('.mf-table-wrap') : null;
    if (!wrap) wrap = view.querySelector('.mf-table-wrap');
    var inlineBar = wrap && wrap.querySelector(':scope > .mf-table-tools');
    if (!wrap || !inlineBar) { this.hideFloatingTableTools(); return; }

    var editorWrap = document.getElementById('editor-wrap');
    var scroller = this.viewport.getScroller();
    if (!editorWrap || !scroller) { this.hideFloatingTableTools(); return; }

    var edRect = editorWrap.getBoundingClientRect();
    var scRect = scroller.getBoundingClientRect();
    var wrapRect = wrap.getBoundingClientRect();
    var barRect = inlineBar.getBoundingClientRect();

    // Float inside the top inner edge of the visible editor viewport only when
    // the table's top toolbar has actually scrolled above the viewport while the table remains visible.
    var shouldFloat = barRect.top < scRect.top - 1 && wrapRect.bottom > scRect.top + 36 && wrapRect.top < scRect.bottom;
    if (!shouldFloat) {
      this.hideFloatingTableTools();
      return;
    }

    if (this._floatingTableWrap && this._floatingTableWrap !== wrap) {
      var oldInline = this._floatingTableWrap.querySelector(':scope > .mf-table-tools');
      if (oldInline) oldInline.classList.remove('mf-table-tools-ghost');
    }
    if (this._floatingTableWrap !== wrap || !floatBar.firstElementChild) {
      var tbl = wrap.querySelector('table');
      var dims = tbl ? (tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0)) : '';
      floatBar.innerHTML = tableToolsMarkup(dims);
    }
    this._floatingTableWrap = wrap;
    inlineBar.classList.add('mf-table-tools-ghost');
    floatBar.classList.remove('hidden');
    this.syncTableToolState(wrap);

    var left = Math.max(8, Math.round(wrapRect.left - edRect.left));
    var rightLimit = Math.max(208, Math.round(edRect.width - 18));
    var right = Math.min(Math.round(wrapRect.right - edRect.left), rightLimit);
    var width = Math.max(200, right - left);
    if (left + width > rightLimit) left = Math.max(8, rightLimit - width);
    var barH = floatBar.offsetHeight || barRect.height || 31;
    var top = Math.min(6, Math.round(wrapRect.bottom - edRect.top - barH - 4));
    floatBar.style.left = left + 'px';
    floatBar.style.width = width + 'px';
    floatBar.style.top = top + 'px';
  };

  Editor.prototype.removeTableTools = function (view) {
    this.hideFloatingTableTools();
    if (!view) return;
    var bars = view.querySelectorAll('.mf-table-tools');
    for (var i = 0; i < bars.length; i++) bars[i].remove();
  };

  Editor.prototype.focusCell = function (cell, atStart) {
    if (!cell) return;
    this._activeCell = cell;
    var r = document.createRange();
    if (!cell.childNodes.length) cell.appendChild(document.createTextNode('\u200b'));
    r.selectNodeContents(cell);
    r.collapse(!!atStart);
    var s = global.getSelection();
    s.removeAllRanges(); s.addRange(r);
    var wrap = cell.closest && cell.closest('.mf-table-wrap');
    if (wrap) this.syncTableToolState(wrap);
  };

  function selectedTableCell(node, table) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    var cell = el && el.closest('td,th');
    return cell && cell.closest('table') === table ? cell : null;
  }

  Editor.prototype.handleTableAction = function (act, wrap) {
    if (!wrap) return;
    var tbl = wrap.querySelector('table');
    if (!tbl || !tbl.rows.length) return;
    var header = tbl.rows[0];
    var cell = selectedTableCell(this._activeCell, tbl) || header.cells[0];
    if (!cell) return;
    var rIdx = cell.parentElement.rowIndex;
    var cIdx = cell.cellIndex;
    var firstRow = rIdx, lastRow = rIdx, firstCol = cIdx, lastCol = cIdx;
    var sel = global.getSelection();
    var selecting = sel && !sel.isCollapsed;
    var anchorCell = selecting && selectedTableCell(sel.anchorNode, tbl);
    var focusCell = selecting && selectedTableCell(sel.focusNode, tbl);
    if (anchorCell && focusCell) {
      firstRow = Math.min(anchorCell.parentElement.rowIndex, focusCell.parentElement.rowIndex);
      lastRow = Math.max(anchorCell.parentElement.rowIndex, focusCell.parentElement.rowIndex);
      firstCol = Math.min(anchorCell.cellIndex, focusCell.cellIndex);
      lastCol = Math.max(anchorCell.cellIndex, focusCell.cellIndex);
    }
    this.syncRichHistoryCaret(wrap.closest('.mf-view'));
    var colCount = header.cells.length;
    var tbody = tbl.tBodies[0] || tbl.appendChild(document.createElement('tbody'));

    function makeCell(tag, align) {
      var td = document.createElement(tag);
      if (align) td.style.textAlign = align;
      td.innerHTML = '';
      return td;
    }

    function makeBodyRow() {
      var tr = document.createElement('tr');
      for (var c = 0; c < colCount; c++) tr.appendChild(makeCell('td', header.cells[c].style.textAlign));
      return tr;
    }

    if (act === 'alignLeft' || act === 'alignCenter' || act === 'alignRight') {
      var align = act === 'alignLeft' ? 'left' : act === 'alignCenter' ? 'center' : 'right';
      for (var r = 0; r < tbl.rows.length; r++) {
        if (tbl.rows[r].cells[cIdx]) tbl.rows[r].cells[cIdx].style.textAlign = align;
      }
      this.focusCell(cell, false);
    } else if (act === 'rowBelow' || act === 'rowAbove') {
      var above = act === 'rowAbove';
      var edgeRow = tbl.rows[above ? firstRow : lastRow];
      var newTr = makeBodyRow();
      if (edgeRow === header) {
        tbody.insertBefore(newTr, tbody.firstChild);
      } else {
        edgeRow.parentNode.insertBefore(newTr, above ? edgeRow : edgeRow.nextSibling);
      }
      this.focusCell(newTr.cells[Math.min(cIdx, newTr.cells.length - 1)], true);
    } else if (act === 'rowDel') {
      if (firstRow === 0 && !tbody.rows.length && !(anchorCell && focusCell)) return;
      var promoted = tbl.rows[lastRow + 1];
      if (firstRow === 0 && promoted && promoted.dataset.mfRow &&
          MF.splitTableRow(JSON.parse(promoted.dataset.mfRow)[0]).cells.length > colCount) {
        this.ui.toast('下一行含隐藏列，请在源码模式下调整表头，以免丢失数据。');
        return;
      }
      var nextFocusRow = tbl.rows[lastRow + 1] || tbl.rows[firstRow - 1];
      for (var d = lastRow; d >= Math.max(1, firstRow); d--) tbl.rows[d].remove();
      if (firstRow === 0) {
        var promote = tbody.rows[0];
        for (var p = 0; p < colCount; p++) {
          header.cells[p].innerHTML = promote && promote.cells[p] ? promote.cells[p].innerHTML : '';
        }
        if (promote) promote.remove();
        nextFocusRow = header;
      }
      if (!tbody.rows.length) {
        var blankTr = tbody.appendChild(makeBodyRow());
        if (firstRow > 0) nextFocusRow = blankTr;
      }
      this.focusCell(nextFocusRow.cells[Math.min(cIdx, nextFocusRow.cells.length - 1)], false);
    } else if (act === 'colLeft' || act === 'colRight') {
      var insertPos = act === 'colLeft' ? firstCol : lastCol + 1;
      var insertedCell;
      for (var rr = 0; rr < tbl.rows.length; rr++) {
        var tr = tbl.rows[rr];
        var tag = rr === 0 ? 'th' : 'td';
        var nc = makeCell(tag, '');
        if (rr === 0) nc.textContent = '新列';
        tr.insertBefore(nc, tr.cells[insertPos] || null);
        if (rr === rIdx) insertedCell = nc;
      }
      this.focusCell(insertedCell, false);
    } else if (act === 'colDel') {
      if (colCount <= 1 || (firstCol === 0 && lastCol >= colCount - 1)) {
        var bIdx = this.editing;
        if (!this.commit(false)) return;
        this.doc.applyEdit(bIdx, '');
        return;
      }
      for (var rd = 0; rd < tbl.rows.length; rd++) {
        var cells = tbl.rows[rd].cells;
        for (var cd = Math.min(lastCol, cells.length - 1); cd >= firstCol; cd--) cells[cd].remove();
      }
      var targetCol = Math.min(firstCol, tbl.rows[rIdx].cells.length - 1);
      this.focusCell(tbl.rows[rIdx].cells[targetCol], false);
    }

    this.syncTableToolState(wrap);
    this.markChanged();
    this.updateFloatingTableTools();
    var selfTbl = this;
    requestAnimationFrame(function () { selfTbl.updateFloatingTableTools(); });
  };

  /* ====================================================================== *
   * Code Block & Math / Mermaid Interactive Widgets (Typora-style)
   * ====================================================================== */

  function parseCodeRaw(raw) {
    var cleanRaw = rawBody(raw);
    var lines = cleanRaw.split('\n');
    var first = lines[0] || '';
    var m = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/.exec(first);
    if (!m) {
      return { fenced: false, indent: '', fence: '```', info: '', body: lines.map(function (l) { return MF.dedent(l, 4); }).join('\n') };
    }
    var fence = m[2];
    var closeRe = new RegExp('^ {0,3}' + (fence.charAt(0) === '~' ? '~' : '`') + '{' + fence.length + ',}[ \\t]*$');
    var end = lines.length;
    if (end > 1 && closeRe.test(lines[end - 1])) end--;
    return {
      fenced: true,
      indent: m[1],
      fence: fence,
      info: m[3].trim(),
      infoSource: first.slice(m[1].length + fence.length),
      closing: lines[end],
      body: lines.slice(1, end).join('\n')
    };
  }

  function buildCodeRaw(parsed, body, info, newline) {
    var lang = (info || '').trim();
    var content = String(body || '');
    var original = parsed && parsed.fence || '```';
    var marker = original.charAt(0) === '~' ? '~' : '`';
    var runs = content.match(marker === '~' ? /~+/g : /`+/g) || [];
    var length = Math.max(3, original.length);
    for (var run of runs) length = Math.max(length, run.length + 1);
    var fence = marker.repeat(length);
    var nl = newline || '\n';
    var indent = parsed && parsed.indent || '';
    var infoText = parsed && parsed.fenced && lang === parsed.info ? parsed.infoSource : lang;
    var closing = parsed && parsed.closing && parsed.closing.trim().length >= length ?
      parsed.closing : indent + fence;
    return indent + fence + infoText + nl + content + nl + closing;
  }

  H.buildCodeRaw = buildCodeRaw;

  Editor.prototype.mountCodeWidget = function (el, b, raw, opts) {
    var parsed = parseCodeRaw(raw);
    var isMermaid = (parsed.info.split(/\s+/)[0] || '').toLowerCase() === 'mermaid' || b.lang === 'mermaid';
    el.classList.toggle('mf-mermaid-editing', isMermaid);
    el.classList.add('mf-code-widget-editing');

    var box = el.querySelector('.mf-code-editor');
    if (!box) {
      box = document.createElement('div');
      box.className = 'mf-code-editor';
      box.innerHTML =
        '<div class="mf-code-ed-bar">' +
          '<span class="mf-code-ed-badge">代码块</span>' +
          '<div class="mf-code-ed-actions">' +
            '<input type="text" class="mf-lang-input" list="mf-lang-datalist" placeholder="选择语言…" spellcheck="false" aria-label="代码语言">' +
            '<button type="button" class="mf-copy" data-copy="1">复制</button>' +
          '</div>' +
        '</div>' +
        '<div class="mf-code-ed-stage">' +
          '<div class="mf-code-gutter" aria-hidden="true"></div>' +
          '<div class="mf-code-canvas">' +
            '<pre class="mf-code-mirror cm-s-inner" aria-hidden="true"><code></code></pre>' +
            '<textarea class="mf-code-area" spellcheck="false" wrap="soft" aria-label="代码内容"></textarea>' +
          '</div>' +
        '</div>';
      el.appendChild(box);
    }
    box._parsed = parsed;
    var langInput = box.querySelector('.mf-lang-input');
    var area = box.querySelector('.mf-code-area');
    langInput.value = parsed.info;
    area.value = parsed.body;
    this.refreshCodeMirror(box);
    if (opts && opts.focus !== false) {
      try { area.focus({ preventScroll: true }); } catch (e) { area.focus(); }
      var c = opts && opts.atStart ? 0 : area.value.length;
      try { area.setSelectionRange(c, c); } catch (e2) {}
    }
  };

  Editor.prototype.refreshCodeMirror = function (box) {
    var area = box.querySelector('.mf-code-area');
    var lang = (box.querySelector('.mf-lang-input').value || '').trim().split(/\s+/)[0].toLowerCase();
    var mirror = box.querySelector('.mf-code-mirror code');
    var gutter = box.querySelector('.mf-code-gutter');
    var val = area.value;
    // Trailing newline ensures mirror matches textarea height when ending with \n
    mirror.innerHTML = MF.highlight(val, lang) + (/\n$/.test(val) || !val ? '\n' : '');
    var lineCount = Math.max(1, val.split('\n').length);
    var nums = [];
    for (var i = 1; i <= Math.min(lineCount, 5000); i++) nums.push(i);
    gutter.textContent = nums.join('\n');
    area.style.height = 'auto';
    var h = Math.max(44, area.scrollHeight);
    area.style.height = h + 'px';
  };

  Editor.prototype.onCodeWidgetInput = function (target) {
    var el = target.closest('.mf-block');
    var idx = this.editing;
    var block = this.doc.getBlock(idx);
    if (!el || !block || this.viewport.getMountedElement(idx) !== el) return;
    var box = el.querySelector('.mf-code-editor');
    var ta = el.querySelector('.mf-src');
    if (!box || !ta) return;
    var area = box.querySelector('.mf-code-area');
    var langInput = box.querySelector('.mf-lang-input');
    this.refreshCodeMirror(box);
    var initial = this._rawHistoryStart;
    ta.value = initial && area.value === initial.value && langInput.value === initial.language
      ? initial.source : buildCodeRaw(box._parsed, area.value, langInput.value);
    var lang = (langInput.value || '').trim().split(/\s+/)[0].toLowerCase();
    var isMermaid = lang === 'mermaid';
    el.classList.toggle('mf-mermaid-editing', isMermaid);
    clearTimeout(this._mermaidTimer);
    var request = ++this._mermaidRequest;
    if (isMermaid) {
      var self = this;
      var docId = self.doc.getDocId(), epoch = self.doc.getPartitionEpoch(), revision = self.doc.getRevision(), blockId = block.id;
      var session = this._editSession, body = area.value;
      function isCurrent() {
        return self.doc.getDocId() === docId && self.doc.getPartitionEpoch() === epoch && self.doc.getRevision() === revision && self.editing === idx &&
          self._editSession === session && self._mermaidRequest === request &&
          self.doc.getBlock(idx) && self.doc.getBlock(idx).id === blockId && self.viewport.getMountedElement(idx) === el;
      }
      this._mermaidTimer = setTimeout(function () {
        if (!isCurrent()) return;
        var view = el.querySelector('.mf-view');
        if (view && global.mermaid) {
          if (!view.querySelector('.mf-mermaid')) view.innerHTML = '<div class="mf-mermaid" lang="mermaid"></div>';
          var mBox = view.querySelector('.mf-mermaid');
          var rid = 'mmd-live-' + self.viewport.nextMermaidId();
          Promise.resolve().then(function () { return global.mermaid.render(rid, body); }).then(function (r) {
            if (!isCurrent() || !el.contains(mBox)) return;
            mBox.innerHTML = r.svg;
            self.viewport.invalidate(idx);
          }).catch(function () {});
        }
      }, 220);
    }
    this.markChanged();
  };

  Editor.prototype.mountMathWidget = function (el, _b, raw, opts) {
    el.classList.add('mf-math-widget-editing');
    var body = rawBody(raw).replace(/^\s*\$\$\n?/, '').replace(/\n?\$\$\s*$/, '');
    var box = el.querySelector('.mf-math-editor');
    if (!box) {
      box = document.createElement('div');
      box.className = 'mf-math-editor';
      box.innerHTML =
        '<div class="mf-math-ed-head"><span>$$ 数学公式块 (LaTeX)</span><span class="mf-math-ed-hint">Ctrl+Enter 完成 · Esc 取消</span></div>' +
        '<textarea class="mf-math-area" spellcheck="false" wrap="soft" placeholder="输入 LaTeX 公式，如 \\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}"></textarea>';
      el.insertBefore(box, el.firstChild);
    }
    var area = box.querySelector('.mf-math-area');
    area.value = body;
    this.autoGrow(area);
    this.refreshMathPreview(el, body);
    if (opts && opts.focus !== false) {
      try { area.focus({ preventScroll: true }); } catch (e) { area.focus(); }
      var c = opts && opts.atStart ? 0 : area.value.length;
      try { area.setSelectionRange(c, c); } catch (e2) {}
    }
  };

  Editor.prototype.refreshMathPreview = function (el, tex) {
    var view = el.querySelector('.mf-view');
    if (!view) return;
    var trimmed = String(tex || '').trim();
    if (global.katex && this.ui.getSettings().math !== false) {
      try {
        view.innerHTML = '<div class="mf-math-block" data-mf-tex="' + MF.escapeHtml(trimmed) + '">' +
          global.katex.renderToString(trimmed || '\\;', { throwOnError: false, displayMode: true }) + '</div>';
        return;
      } catch (e) {}
    }
    view.innerHTML = '<div class="mf-math-block mf-math-raw">' + MF.escapeHtml(trimmed) + '</div>';
  };

  Editor.prototype.onMathWidgetInput = function (area) {
    var el = area.closest('.mf-block');
    if (!el) return;
    this.autoGrow(area);
    var ta = el.querySelector('.mf-src');
    var initial = this._rawHistoryStart;
    if (ta) ta.value = initial && area.value === initial.value ? initial.source : '$$\n' + area.value + '\n$$';
    this.refreshMathPreview(el, area.value);
    this.markChanged();
  };

  /* ====================================================================== *
   * Live In-Place Base64 Reference Definition Delimiter Editor
   * ====================================================================== */

  var REFDEF_DATA_IMG_RE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|tiff?);base64,/i;

  function syntaxTextOffset(root, node, offset) {
    if (!root || !node || !root.contains(node)) return -1;
    try {
      var r = document.createRange();
      r.selectNodeContents(root);
      r.setEnd(node, offset);
      return r.toString().replace(/[\u200b\r]/g, '').length;
    } catch (_) {
      return -1;
    }
  }

  function setSyntaxCaretOffset(root, targetOffset) {
    if (!root) return false;
    var sel = global.getSelection();
    if (!sel) return false;
    var want = Math.max(0, targetOffset || 0);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node, acc = 0, lastNode = null;
    while ((node = walker.nextNode())) {
      lastNode = node;
      var val = node.nodeValue || '';
      var visLen = val.replace(/\u200b/g, '').length;
      if (want <= acc + visLen) {
        var rem = want - acc, pos = 0;
        while (rem > 0 && pos < val.length) {
          if (val.charAt(pos++) !== '\u200b') rem--;
        }
        try {
          var r = document.createRange();
          r.setStart(node, pos);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
          return true;
        } catch (_) { return false; }
      }
      acc += visLen;
    }
    try {
      var rEnd = document.createRange();
      if (lastNode) rEnd.setStart(lastNode, lastNode.nodeValue.length);
      else rEnd.setStart(root, root.childNodes.length);
      rEnd.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rEnd);
      return true;
    } catch (_) { return false; }
  }

  function updateRefDefCardPreview(card, fullSource, parts, opts) {
    if (!card) return;
    var codeEl = card.querySelector('.mf-refdef-code');
    if (codeEl) codeEl.textContent = fullSource.slice(0, 600);
    var preview = card.querySelector('.mf-refdef-preview');
    var metaFull = card.querySelector('.mf-refdef-meta-full');
    var truncEl = card.querySelector('.mf-refdef-truncated');
    if (parts) {
      var resolved = MF.inline && MF.inline.resolveUrl ? MF.inline.resolveUrl(parts.url, opts) : parts.url;
      if (preview && resolved && resolved !== '#') {
        if (preview.getAttribute('src') !== resolved) preview.setAttribute('src', resolved);
        preview.setAttribute('alt', parts.label);
      }
      var m = REFDEF_DATA_IMG_RE.exec(parts.url);
      if (m && metaFull) {
        var mime = m[1].toUpperCase();
        if (mime === 'JPG') mime = 'JPEG';
        if (mime === 'TIF') mime = 'TIFF';
        if (mime === 'X-ICON' || mime === 'VND.MICROSOFT.ICON') mime = 'ICO';
        var bytes = Math.round((parts.url.length - m[0].length) * 3 / 4);
        var sizeStr = MF.formatDataSize ? MF.formatDataSize(bytes) : (bytes + ' B');
        metaFull.textContent = 'Base64 内嵌图片 · ' + mime + ' · ' + sizeStr;
        if (truncEl) {
          if (fullSource.length > 600) {
            truncEl.textContent = '仅显示源码前 600 字符 · 共 ' + sizeStr;
            truncEl.style.display = '';
          } else {
            truncEl.style.display = 'none';
          }
        }
      }
    }
  }

  Editor.prototype.expandRefDef = function (card) {
    if (!card || !card.classList.contains('mf-refdef-data')) return false;
    if (this.hideCommentTip) this.hideCommentTip();
    card.classList.add('mf-refdef-expanded');
    var chip = card.querySelector(':scope > .mf-refdef-chip');
    if (chip) chip.setAttribute('aria-expanded', 'true');
    var idx = this.blockIndexFrom(card);
    if (idx >= 0) this.viewport.invalidate(idx);
    return true;
  };

  Editor.prototype.collapseRefDef = function (card) {
    if (!card || !card.classList.contains('mf-refdef-data')) return false;
    if (this.hideCommentTip) this.hideCommentTip();
    var idx = this.blockIndexFrom(card);
    if (idx >= 0 && this.editing === idx) {
      if (!this.commit(false)) return false;
      var freshEl = this.viewport.getMountedElement(idx);
      var freshCard = freshEl && freshEl.querySelector('.mf-refdef-data');
      if (freshCard) {
        freshCard.classList.remove('mf-refdef-expanded');
        var freshChip = freshCard.querySelector(':scope > .mf-refdef-chip');
        if (freshChip) freshChip.setAttribute('aria-expanded', 'false');
      }
      this.viewport.invalidate(idx);
      return true;
    }
    card.classList.remove('mf-refdef-expanded');
    var chip = card.querySelector(':scope > .mf-refdef-chip');
    if (chip) chip.setAttribute('aria-expanded', 'false');
    if (idx >= 0) this.viewport.invalidate(idx);
    return true;
  };

  Editor.prototype.mountRefDefWidget = function (el, _b, raw, opts) {
    var card = el.querySelector('.mf-refdef-data');
    var syntaxEl = card && card.querySelector('.mf-refdef-syntax');
    if (!card || !syntaxEl) return false;
    el.classList.remove('mf-raw-editing');
    el.classList.add('mf-refdef-widget-editing');
    card.classList.add('mf-refdef-expanded');
    var chip = card.querySelector(':scope > .mf-refdef-chip');
    if (chip) chip.setAttribute('aria-expanded', 'true');

    var body = rawBody(raw);
    var parts = MF.parseRefDefParts ? MF.parseRefDefParts(body) : null;
    var savedUrl = null, abbrUrl = null;
    if (parts && /^data:image\//i.test(parts.url) && parts.url.length > 96) {
      savedUrl = parts.url;
      abbrUrl = MF.abbreviateRefDefUrl ? MF.abbreviateRefDefUrl(parts.url) : parts.url;
    }

    var clickedOffset = -1;
    if (opts && opts.range && syntaxEl.contains(opts.range.startContainer)) {
      clickedOffset = syntaxTextOffset(syntaxEl, opts.range.startContainer, opts.range.startOffset);
    }
    syntaxEl.innerHTML = MF.renderRefDefSyntaxHtml
      ? MF.renderRefDefSyntaxHtml(parts, abbrUrl || (parts ? parts.url : null), body)
      : MF.escapeHtml(body);
    syntaxEl.contentEditable = 'true';

    var initOffset = clickedOffset >= 0
      ? clickedOffset
      : (opts && opts.caretOffset != null
          ? opts.caretOffset
          : (parts ? (parts.open.length + parts.label.length) : syntaxEl.textContent.length));
    initOffset = Math.max(0, Math.min(initOffset, syntaxEl.textContent.length));
    syntaxEl._refdefState = {
      savedUrl: savedUrl,
      abbrUrl: abbrUrl,
      initialSource: body,
      history: [{ display: syntaxEl.textContent, offset: initOffset }],
      pos: 0
    };

    if (!opts || opts.focus !== false) {
      try { syntaxEl.focus({ preventScroll: true }); } catch (_) { syntaxEl.focus(); }
      setSyntaxCaretOffset(syntaxEl, initOffset);
    }
    return true;
  };

  Editor.prototype._applyRefDefSyntaxDisplay = function (el, syntaxEl, displayText, caretOffset, recordHistory) {
    var st = syntaxEl._refdefState;
    var ta = el && el.querySelector('.mf-src');
    if (!st || !ta) return;
    var cleanDisplay = String(displayText || '').replace(/[\u200b\r]/g, '');
    var full = cleanDisplay;
    if (st.savedUrl && st.abbrUrl && cleanDisplay.indexOf(st.abbrUrl) >= 0) {
      full = cleanDisplay.replace(st.abbrUrl, st.savedUrl);
    }
    var parts = MF.parseRefDefParts ? MF.parseRefDefParts(full) : null;
    var nextDisplayUrl = null;
    if (parts) {
      if (/^data:image\//i.test(parts.url) && parts.url.length > 96) {
        st.savedUrl = parts.url;
        st.abbrUrl = MF.abbreviateRefDefUrl ? MF.abbreviateRefDefUrl(parts.url) : parts.url;
        nextDisplayUrl = st.abbrUrl;
      } else {
        nextDisplayUrl = parts.url;
      }
    }
    syntaxEl.innerHTML = MF.renderRefDefSyntaxHtml
      ? MF.renderRefDefSyntaxHtml(parts, parts ? nextDisplayUrl : null, cleanDisplay)
      : MF.escapeHtml(cleanDisplay);
    var finalDisplay = syntaxEl.textContent;
    var clampedCaret = Math.max(0, Math.min(caretOffset == null ? finalDisplay.length : caretOffset, finalDisplay.length));
    setSyntaxCaretOffset(syntaxEl, clampedCaret);

    ta.value = full;
    updateRefDefCardPreview(el.querySelector('.mf-refdef-data'), full, parts, this.ui.getRenderOpts());

    if (recordHistory) {
      var cur = st.history[st.pos];
      if (!cur || cur.display !== finalDisplay) {
        st.history = st.history.slice(0, st.pos + 1);
        st.history.push({ display: finalDisplay, offset: clampedCaret });
        if (st.history.length > 120) st.history.shift();
        st.pos = st.history.length - 1;
      }
    }

    var changed = ta.value !== st.initialSource;
    if (changed !== this.changed) {
      this.changed = changed;
      this.window.onDirtyChange();
    } else {
      this.ui.updateChrome();
    }
    this.window.scheduleAutoSave();
    this.viewport.invalidate(this.editing);
  };

  Editor.prototype.onRefDefSyntaxInput = function (syntaxEl) {
    var el = syntaxEl && syntaxEl.closest('.mf-block');
    if (!el || this.editing < 0 || this.viewport.getMountedElement(this.editing) !== el) return;
    var sel = global.getSelection();
    var off = sel && sel.rangeCount && syntaxEl.contains(sel.anchorNode)
      ? syntaxTextOffset(syntaxEl, sel.anchorNode, sel.anchorOffset)
      : syntaxEl.textContent.length;
    this._applyRefDefSyntaxDisplay(el, syntaxEl, syntaxEl.textContent, off, true);
  };

  Editor.prototype.applyRefDefHistory = function (el, command) {
    var syntaxEl = el && el.querySelector('.mf-refdef-syntax');
    var st = syntaxEl && syntaxEl._refdefState;
    if (!st) return false;
    var next = command === 'undo' ? st.pos - 1 : st.pos + 1;
    if (next < 0 || next >= st.history.length) {
      if (this.changed || !(command === 'undo' ? this.doc.canUndo() : this.doc.canRedo()) || !this.commit(false)) return false;
      return this.doc[command]();
    }
    st.pos = next;
    var entry = st.history[next];
    try { syntaxEl.focus({ preventScroll: true }); } catch (_) { syntaxEl.focus(); }
    this._applyRefDefSyntaxDisplay(el, syntaxEl, entry.display, entry.offset, false);
    return true;
  };

  Editor.prototype.onRefDefSyntaxKey = function (e, syntaxEl) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      var low = e.key.toLowerCase();
      if (!e.shiftKey && low === 'z') { e.preventDefault(); this.doc.undo(); return; }
      if ((e.shiftKey && low === 'z') || (!e.shiftKey && low === 'y')) { e.preventDefault(); this.doc.redo(); return; }
      if (e.key === 'Enter') { e.preventDefault(); this.commit(false); return; }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      this.commit(true);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.commit(false);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
    }
  };

  /* ====================================================================== *
   * Single-Block Containment for Raw .mf-src Boxes (html / frontmatter / refdef)
   * ====================================================================== */

  var CONTAINED_RAW_TYPES = { html: 1, frontmatter: 1, refdef: 1 };
  var RAW_HTML_TYPE1_START = /^ {0,3}<(?:pre|script|style|textarea)(?:[\s>]|$)/i;
  var RAW_HTML_TYPE1_CLOSE = /<\/(?:pre|script|style|textarea)>/i;
  var RAW_FM_OPEN = /^ {0,3}---[ \t]*$/;
  var RAW_FM_CLOSE = /^ {0,3}(?:---|\.\.\.)[ \t]*$/;

  function isContainedRawType(type) {
    return !!(type && CONTAINED_RAW_TYPES[type]);
  }

  function currentLineSlice(value, pos) {
    var ls = value.lastIndexOf('\n', pos - 1) + 1;
    var le = value.indexOf('\n', pos);
    if (le < 0) le = value.length;
    return { start: ls, end: le, text: value.slice(ls, le) };
  }

  function analyzeRawBlockBoundary(blockType, value, hadTrailingSameLine) {
    var text = String(value || '').replace(/\r\n?/g, '\n');
    if (blockType === 'html') {
      var mComment = /^ {0,3}<!--/.exec(text);
      if (mComment) {
        var cAt = text.indexOf('-->', Math.max(0, mComment[0].length - 2));
        if (cAt >= 0) {
          var cEnd = cAt + 3;
          var cNl = text.indexOf('\n', cEnd);
          var cLineEnd = cNl >= 0 ? cNl : text.length;
          var cTail = text.slice(cEnd, cLineEnd).trim();
          var allowSameLine = !!hadTrailingSameLine && cTail.length > 0;
          return {
            kind: 'html-comment',
            closed: true,
            openEnd: mComment[0].length,
            closeStart: cAt,
            closeEnd: cEnd,
            closeLineEnd: cLineEnd,
            trailingOnCloseLine: cTail,
            hardTextBoundary: allowSameLine ? cLineEnd : cEnd,
            enterExitFrom: allowSameLine ? cLineEnd : cEnd,
            allowBeforeEnter: true,
            closeRe: /-->/
          };
        }
        return {
          kind: 'html-open',
          closed: false,
          openEnd: mComment[0].length,
          closeStart: -1,
          closeEnd: -1,
          closeLineEnd: text.length,
          trailingOnCloseLine: '',
          hardTextBoundary: text.length,
          enterExitFrom: -1,
          allowBeforeEnter: true,
          closeRe: /-->/
        };
      }
      var spec = null;
      var m15 = RAW_HTML_TYPE1_START.exec(text);
      if (m15) spec = { m: m15, closeRe: RAW_HTML_TYPE1_CLOSE };
      else if ((m15 = /^ {0,3}<\?/.exec(text))) spec = { m: m15, closeRe: /\?>/ };
      else if ((m15 = /^ {0,3}<!\[CDATA\[/.exec(text))) spec = { m: m15, closeRe: /\]\]>/ };
      else if ((m15 = /^ {0,3}<![A-Za-z]/.exec(text))) spec = { m: m15, closeRe: />/ };
      if (spec) {
        var rest = text.slice(spec.m[0].length);
        var cm = spec.closeRe.exec(rest);
        if (cm) {
          var tStart = spec.m[0].length + cm.index;
          var tEnd = tStart + cm[0].length;
          var tNl = text.indexOf('\n', tEnd);
          var tLineEnd = tNl >= 0 ? tNl : text.length;
          var tTail = text.slice(tEnd, tLineEnd).trim();
          var tSameLine = !!hadTrailingSameLine && tTail.length > 0;
          return {
            kind: 'html-type15',
            closed: true,
            openEnd: spec.m[0].length,
            closeStart: tStart,
            closeEnd: tEnd,
            closeLineEnd: tLineEnd,
            trailingOnCloseLine: tTail,
            hardTextBoundary: tSameLine ? tLineEnd : tEnd,
            enterExitFrom: tSameLine ? tLineEnd : tEnd,
            allowBeforeEnter: true,
            closeRe: spec.closeRe
          };
        }
      }
      return {
        kind: 'html-open',
        closed: false,
        openEnd: 0,
        closeStart: -1,
        closeEnd: -1,
        closeLineEnd: text.length,
        trailingOnCloseLine: '',
        hardTextBoundary: text.length,
        enterExitFrom: -1,
        allowBeforeEnter: true,
        closeRe: null
      };
    }
    if (blockType === 'frontmatter') {
      var nl0 = text.indexOf('\n');
      if (nl0 >= 0 && RAW_FM_OPEN.test(text.slice(0, nl0))) {
        var pos = nl0 + 1;
        while (pos <= text.length) {
          var nextNl = text.indexOf('\n', pos);
          var lineEnd = nextNl >= 0 ? nextNl : text.length;
          var line = text.slice(pos, lineEnd);
          if (RAW_FM_CLOSE.test(line)) {
            var trimEnd = pos + line.replace(/[ \t]+$/, '').length;
            return {
              kind: 'frontmatter',
              closed: true,
              openEnd: nl0 + 1,
              closeStart: pos,
              closeEnd: trimEnd,
              closeLineEnd: lineEnd,
              trailingOnCloseLine: '',
              hardTextBoundary: trimEnd,
              enterExitFrom: trimEnd,
              allowBeforeEnter: false,
              closeRe: null
            };
          }
          if (nextNl < 0) break;
          pos = nextNl + 1;
        }
      }
      return {
        kind: 'frontmatter',
        closed: false,
        openEnd: 0,
        closeStart: -1,
        closeEnd: -1,
        closeLineEnd: text.length,
        trailingOnCloseLine: '',
        hardTextBoundary: text.length,
        enterExitFrom: -1,
        allowBeforeEnter: false,
        closeRe: null
      };
    }
    return {
      kind: blockType === 'refdef' ? 'refdef' : 'other',
      closed: false,
      openEnd: 0,
      closeStart: -1,
      closeEnd: -1,
      closeLineEnd: text.length,
      trailingOnCloseLine: '',
      hardTextBoundary: text.length,
      enterExitFrom: -1,
      allowBeforeEnter: blockType === 'refdef',
      closeRe: null
    };
  }

  function sanitizeRawSrcInsertion(blockType, value, start, end, insertText, hadTrailingSameLine) {
    var text = String(value || '').replace(/\r\n?/g, '\n');
    var ins = String(insertText || '').replace(/\r\n?/g, '\n');
    var info = analyzeRawBlockBoundary(blockType, text, hadTrailingSameLine);
    if (info.closed) {
      if (start >= info.hardTextBoundary) return null;
      if (end <= info.closeStart) {
        if (info.kind === 'html-comment') {
          ins = ins.replace(/-->/g, '-- >');
        } else if (info.kind === 'frontmatter') {
          ins = ins.replace(/^ {0,3}(?:---|\.\.\.)[ \t]*$/gm, function (m) { return '    ' + m.trim(); });
        } else if (info.kind === 'html-type15' && info.closeRe) {
          var closeGlobal = new RegExp(info.closeRe.source, 'gi');
          ins = ins.replace(closeGlobal, '');
        }
        return ins;
      }
      // Selection overlaps or replaces the closing delimiter itself.
      var candidate = text.slice(0, start) + ins + text.slice(end);
      var afterInfo = analyzeRawBlockBoundary(blockType, candidate, hadTrailingSameLine);
      if (afterInfo.closed && candidate.length > afterInfo.hardTextBoundary) {
        if (afterInfo.hardTextBoundary <= start + ins.length) {
          return ins.slice(0, Math.max(0, afterInfo.hardTextBoundary - start));
        }
        var keep = Math.max(0, afterInfo.hardTextBoundary - start - (text.length - end));
        return ins.slice(0, keep);
      }
      if (!afterInfo.closed) {
        ins = ins.replace(/\n(?:[ \t]*\n)+/g, '\n');
      }
      return ins;
    }
    if (blockType === 'refdef') {
      return ins.replace(/[ \t]*\n[ \t\n]*/g, ' ');
    }
    // Open HTML block or unclosed frontmatter: never allow blank-line splits.
    ins = ins.replace(/\n(?:[ \t]*\n)+/g, '\n');
    if (start > 0 && text.charAt(start - 1) === '\n') ins = ins.replace(/^\n+/, '');
    if (end < text.length && text.charAt(end) === '\n') ins = ins.replace(/\n+$/, '');
    return ins;
  }

  H.isContainedRawType = isContainedRawType;
  H.analyzeRawBlockBoundary = analyzeRawBlockBoundary;
  H.sanitizeRawSrcInsertion = sanitizeRawSrcInsertion;

  Editor.prototype.exitRawBlockBelow = function () {
    var curIdx = this.editing;
    var curBlock = this.doc.getBlock(curIdx);
    var curId = curBlock ? curBlock.id : null;
    if (!this.commit(false)) return false;
    if (curId !== null && this.doc.indexOfId) curIdx = this.doc.indexOfId(curId);
    if (curIdx < 0) return false;
    var nextP = this.doc.appendEmptyParagraphAfter(curIdx);
    if (nextP >= 0) {
      this.enterKeepingScroll(nextP, { atStart: true });
      return true;
    }
    return false;
  };

  Editor.prototype.exitRawBlockAbove = function () {
    var curIdx = this.editing;
    var curBlock = this.doc.getBlock(curIdx);
    var curId = curBlock ? curBlock.id : null;
    if (!this.commit(false)) return false;
    if (curId !== null && this.doc.indexOfId) curIdx = this.doc.indexOfId(curId);
    if (curIdx < 0) return false;
    var prevP = this.doc.insertEmptyParagraphBefore(curIdx);
    if (prevP >= 0) {
      this.enterKeepingScroll(prevP, { atStart: true });
      return true;
    }
    return false;
  };

  Editor.prototype.guardRawSrcBeforeInput = function (e, ta) {
    if (!ta || (this.ui && this.ui.getMode && this.ui.getMode() === 'source')) return false;
    var block = this.doc && this.doc.getBlock ? this.doc.getBlock(this.editing) : null;
    if (!block || !isContainedRawType(block.type)) return false;
    var it = e.inputType || '';
    if (it.indexOf('insert') !== 0) return false;
    var val = ta.value;
    var s = ta.selectionStart, end = ta.selectionEnd;
    var info = analyzeRawBlockBoundary(block.type, val, !!ta._mfHadTrailingSameLine);
    if (info.closed) {
      if (s >= info.hardTextBoundary) {
        e.preventDefault();
        return true;
      }
      if (it !== 'insertFromPaste' && end <= info.closeStart && typeof e.data === 'string' && e.data) {
        var next = val.slice(0, s) + e.data + val.slice(end);
        var nextInfo = analyzeRawBlockBoundary(block.type, next, !!ta._mfHadTrailingSameLine);
        if (nextInfo.closed && nextInfo.closeEnd < next.length &&
            next.slice(nextInfo.closeEnd).trim() !== '' &&
            nextInfo.closeStart < info.closeStart + e.data.length) {
          e.preventDefault();
          return true;
        }
      }
    } else if (it === 'insertLineBreak' || it === 'insertParagraph') {
      if (block.type === 'refdef') {
        if (val.slice(end).trim() === '' && !/\]:[ \t]*$/.test(val.slice(0, s))) {
          e.preventDefault();
          return true;
        }
      }
      var line = currentLineSlice(val, s);
      if (s === end && /^[ \t]*$/.test(line.text)) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  };

  Editor.prototype.enforceRawSrcBoundary = function (ta) {
    if (!ta || this.composing || (this.ui && this.ui.getMode && this.ui.getMode() === 'source')) return false;
    var idx = this.blockIndexFrom(ta);
    if (idx < 0 || idx !== this.editing) return false;
    var block = this.doc && this.doc.getBlock ? this.doc.getBlock(idx) : null;
    if (!block || !isContainedRawType(block.type)) return false;
    var val = ta.value;
    var info = analyzeRawBlockBoundary(block.type, val, !!ta._mfHadTrailingSameLine);
    if (info.closed) {
      if (ta._mfHadTrailingSameLine && info.trailingOnCloseLine.length === 0) {
        ta._mfHadTrailingSameLine = false;
        info = analyzeRawBlockBoundary(block.type, val, false);
      }
      if (val.length > info.hardTextBoundary) {
        var clamped = val.slice(0, info.hardTextBoundary);
        var caret = Math.min(ta.selectionStart, clamped.length);
        ta.value = clamped;
        try { ta.setSelectionRange(caret, caret); } catch (_) {}
        return true;
      }
    }
    return false;
  };

  Editor.prototype.sanitizeRawSrcPaste = function (ta, text) {
    var block = this.doc && this.doc.getBlock ? this.doc.getBlock(this.editing) : null;
    if (!block || !isContainedRawType(block.type)) return text;
    return sanitizeRawSrcInsertion(block.type, ta.value, ta.selectionStart, ta.selectionEnd, text, !!ta._mfHadTrailingSameLine);
  };

  Editor.prototype.containRawEdit = function (idx, b, oldRaw, rawVal, hadTrailingSameLine) {
    var originalBody = rawBody(oldRaw);
    if (rawVal === originalBody) return oldRaw;
    var val = String(rawVal || '').replace(/\r\n?/g, '\n');
    val = val.replace(/(?:\n[ \t]*)+$/, '');
    if (val.trim() === '') return restoreRawSeparators(oldRaw, '');

    var info = analyzeRawBlockBoundary(b.type, val, !!hadTrailingSameLine);
    if (info.closed) {
      var limit = hadTrailingSameLine ? info.closeLineEnd : info.hardTextBoundary;
      if (val.length > limit) val = val.slice(0, limit);
    } else if (b.type === 'refdef') {
      val = val.replace(/\n(?:[ \t]*\n)+/g, '\n').replace(/^(?:[ \t]*\n)+/, '');
    } else if (b.type === 'html') {
      val = val.replace(/\n(?:[ \t]*\n)+/g, '\n').replace(/^(?:[ \t]*\n)+/, '');
    }

    var hasNext = !!(this.doc && this.doc.blockCount && idx + 1 < this.doc.blockCount());
    var local = null;
    if (hasNext && MF.relex) {
      var syntax = this.ui && this.ui.getRenderOpts ? this.ui.getRenderOpts() : {};
      local = MF.relex(val + '\n', idx === 0 ? 0 : 1, true, syntax);
      var lastLocal = local.length ? local[local.length - 1] : null;
      if (lastLocal && ((lastLocal.type === 'code' && !lastLocal.indented && !lastLocal.closed) ||
          (lastLocal.type === 'math' && !lastLocal.oneLine && !lastLocal.closed))) {
        // Prevent an unclosed fence/math opener from swallowing blocks below.
        var lines = val.split('\n');
        var openLine = Math.max(0, Math.min(lines.length - 1, lastLocal.start));
        lines[openLine] = lines[openLine].replace(/^( {0,3})((?:\x60{3,}|~{3,}|\$\$))/, '$1\\$2');
        val = lines.join('\n');
      } else if (idx === 0 && b.type !== 'frontmatter' && /^ {0,3}---[ \t]*$/.test(val)) {
        val = val.replace(/^( {0,3})---/, '$1\\---');
      }
    }

    var newRaw = restoreRawSeparators(oldRaw, val);
    if (hasNext) {
      var nextBlock = this.doc.getBlock(idx + 1);
      if (nextBlock && nextBlock.type !== 'blank' && !info.closed) {
        var nonBlankLocal = local ? local.filter(function (lb) { return lb.type !== 'blank'; }) : null;
        var selfTerminatedRefDef = b.type === 'refdef' && nonBlankLocal &&
          nonBlankLocal.length === 1 && nonBlankLocal[0].type === 'refdef';
        if (!selfTerminatedRefDef) {
          var eol = (oldRaw.match(/\r\n|\r|\n/) || ['\n'])[0];
          if (!newRaw.endsWith(eol)) newRaw += eol;
          newRaw += eol;
        }
      }
    }
    return newRaw;
  };

  Editor.prototype.handleRawSrcKey = function (e, ta) {
    if (!ta || (this.ui && this.ui.getMode && this.ui.getMode() === 'source')) return false;
    var block = this.doc && this.doc.getBlock ? this.doc.getBlock(this.editing) : null;
    if (!block || !isContainedRawType(block.type)) return false;

    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey &&
        ta.value === '' && ta.selectionStart === 0 && ta.selectionEnd === 0) {
      e.preventDefault();
      var bIdx = this.editing;
      this.endEditSession();
      this.cleanupWidgets(this.viewport.getMountedElement(bIdx));
      this.doc.convertBlockToEmptyParagraph(bIdx);
      this.enter(bIdx, { atStart: true });
      return true;
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var val = ta.value;
      var s = ta.selectionStart, end = ta.selectionEnd;
      if (val === '') {
        e.preventDefault();
        var emptyIdx = this.editing;
        this.endEditSession();
        this.cleanupWidgets(this.viewport.getMountedElement(emptyIdx));
        this.doc.convertBlockToEmptyParagraph(emptyIdx);
        this.enter(emptyIdx, { atStart: true });
        return true;
      }
      var info = analyzeRawBlockBoundary(block.type, val, !!ta._mfHadTrailingSameLine);
      if (s === 0 && end === 0 && info.allowBeforeEnter) {
        e.preventDefault();
        this.exitRawBlockAbove();
        return true;
      }
      if (info.closed) {
        if (s >= info.enterExitFrom) {
          e.preventDefault();
          if (!ta._mfHadTrailingSameLine && val.length > info.closeEnd) {
            ta.value = val.slice(0, info.closeEnd);
            this.onRawSrcInput(ta);
          }
          this.exitRawBlockBelow();
          return true;
        }
        if (s === end && s > info.closeStart && s < info.closeEnd) {
          e.preventDefault();
          return true;
        }
        // Inside closed body (e.g. multi-line comment or YAML frontmatter):
        // return false for frontmatter so YAML list continuation still works,
        // and return true only after letting native textarea insert newline for HTML.
        return false;
      }
      if (block.type === 'refdef') {
        if (val.slice(end).trim() === '' && !/\]:[ \t]*$/.test(val.slice(0, s))) {
          e.preventDefault();
          this.exitRawBlockBelow();
          return true;
        }
        var refLine = currentLineSlice(val, s);
        if (s === end && /^[ \t]*$/.test(refLine.text)) {
          e.preventDefault();
          if (val.slice(end).trim() === '') {
            ta.value = val.replace(/(?:\n[ \t]*)+$/, '');
            this.onRawSrcInput(ta);
            this.exitRawBlockBelow();
          }
          return true;
        }
        return false;
      }
      // Open HTML block (Types 6-7 or unclosed Types 1-5):
      var curLine = currentLineSlice(val, s);
      if (s === end && /^[ \t]*$/.test(curLine.text)) {
        e.preventDefault();
        if (val.slice(end).trim() === '') {
          ta.value = val.replace(/(?:\n[ \t]*)+$/, '');
          this.onRawSrcInput(ta);
          this.exitRawBlockBelow();
        }
        return true;
      }
      return false;
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var up = e.key === 'ArrowUp';
      var p = ta.selectionStart;
      if (p !== ta.selectionEnd) return false;
      var ls = ta.value.lastIndexOf('\n', p - 1) + 1;
      var le = ta.value.indexOf('\n', p); if (le === -1) le = ta.value.length;
      if (up && ls === 0 && p <= le) {
        e.preventDefault();
        this.moveVertical(true, false);
        return true;
      }
      if (!up && le === ta.value.length && p >= ls) {
        e.preventDefault();
        this.moveVertical(false, true);
        return true;
      }
    }
    return false;
  };

  Editor.prototype.onRawSrcInput = function (ta) {
    var clamped = this.enforceRawSrcBoundary(ta);
    this.autoGrow(ta);
    var el = ta.closest('.mf-block');
    if (el) {
      var codeBox = el.querySelector('.mf-code-editor');
      if (codeBox) {
        clearTimeout(this._mermaidTimer);
        this._mermaidRequest++;
        var parsed = parseCodeRaw(ta.value);
        codeBox._parsed = parsed;
        codeBox.querySelector('.mf-lang-input').value = parsed.info;
        codeBox.querySelector('.mf-code-area').value = parsed.body;
        this.refreshCodeMirror(codeBox);
      }
      var mathBox = el.querySelector('.mf-math-editor');
      if (mathBox) {
        var mBody = ta.value.replace(/^\s*\$\$\n?/, '').replace(/\n?\$\$\s*$/, '');
        mathBox.querySelector('.mf-math-area').value = mBody;
        this.refreshMathPreview(el, mBody);
      }
    }
    var i = this.blockIndexFrom(ta);
    if (i >= 0) {
      if (i !== this.editing) this.viewport.invalidate(i);
      if (clamped && this._rawHistoryStart && ta.value === this._rawHistoryStart.source) {
        if (this.changed) {
          this.changed = false;
          if (this.window && this.window.onDirtyChange) this.window.onDirtyChange();
        }
        this.viewport.invalidate(i);
        return;
      }
      this.markChanged();
    }
  };


  Editor.prototype.onWidgetKey = function (e, ta, isCode) {
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && (e.key === '[' || e.key === ']'))) {
      e.preventDefault();
      this.indentOutdent(ta, e.key === 'Tab' ? e.shiftKey : e.key === ']');
      return;
    }
    if (isCode && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var pos = ta.selectionStart;
      var line = ta.value.slice(pos ? ta.value.lastIndexOf('\n', pos - 1) + 1 : 0, pos);
      var indent = e.shiftKey ? '' : /^[ \t]*/.exec(line)[0];
      if (!e.shiftKey && /[{[(:]$/.test(line.trim())) indent += '  ';
      e.preventDefault();
      // Native textarea insertion participates in Chromium's undo stack.
      if (ta === document.activeElement && document.execCommand('insertText', false, '\n' + indent)) return;
      ta.setRangeText('\n' + indent, pos, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (e.key === 'Backspace' && ta.value === '' && ta.selectionStart === 0 && ta.selectionEnd === 0) {
      e.preventDefault();
      var bIdx = this.editing;
      this.endEditSession();
      this.cleanupWidgets(this.viewport.getMountedElement(bIdx));
      this.doc.convertBlockToEmptyParagraph(bIdx);
      this.enter(bIdx, { atStart: true });
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var up = e.key === 'ArrowUp';
      var p = ta.selectionStart;
      if (p !== ta.selectionEnd) return;
      var lineStart = ta.value.lastIndexOf('\n', p - 1) + 1;
      var lineEnd = ta.value.indexOf('\n', p); if (lineEnd === -1) lineEnd = ta.value.length;
      if (up && lineStart === 0 && p <= lineEnd) { e.preventDefault(); this.moveVertical(true); }
      else if (!up && lineEnd === ta.value.length && p >= lineStart) {
        e.preventDefault();
        this.moveVertical(false, true);
      }
    }
  };

})(typeof window !== 'undefined' ? window : globalThis);
