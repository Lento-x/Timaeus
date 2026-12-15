/*!
 * MarkFlow - Typora-grade WYSIWYG & Interactive Block Editor
 * ---------------------------------------------------------------------------
 * - Seamless in-place prose editing with zero layout shift and no focus box.
 * - Live Markdown triggers (headings, lists, tasks, quotes, fences, math, hr,
 *   tables, and inline **bold**, *em*, `code`, ~~del~~, ==mark==, $math$, links).
 * - Natural Enter block splitting, Backspace/Delete cross-block merging,
 *   interactive Table toolbar & Tab navigation, live-highlighted Code editor
 *   with language selector, and live-preview Math / Mermaid editors.
 * - Only edited blocks materialize raw Markdown, keeping 10MB+ files instant.
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  var RAW_TYPES = { code: 1, math: 1, frontmatter: 1, html: 1, refdef: 1 };
  var FORMAT_ACTION = /^(paragraph|bold|italic|underline|strike|code|link|footnote|mark|h[1-6]|list|olist|tasklist|quote|table|codeblock|image|hr|mathblock)$/;
  var STRUCTURAL_HISTORY = { kind: 'structural', forceNew: true };
  var RICH_HISTORY_LIMIT = 200;
  var RICH_HISTORY_SKIP = '.mf-delimiter, .mf-table-tools, .mf-comment-toggle';
  var RICH_FIXED_CONTENT = '.mf-code-bar, .katex, .mf-math-inline, .mf-math-block, .mf-fn-label, .mf-fn-back';
  var CODE_LANGS = [
    'javascript', 'typescript', 'python', 'rust', 'go', 'c', 'cpp', 'csharp', 'java',
    'kotlin', 'swift', 'bash', 'shell', 'powershell', 'json', 'yaml', 'toml', 'html',
    'css', 'scss', 'sql', 'markdown', 'xml', 'dockerfile', 'diff', 'lua', 'ruby',
    'php', 'r', 'mermaid', 'plaintext'
  ];

  function Editor(host) {
    this.doc = host.doc;
    this.viewport = host.viewport;
    this.ui = host.ui;
    this.window = host.window;
    this.editing = -1;
    this.lastIndex = -1;
    this.rich = false;
    this.changed = false;
    this.composing = false;
    this._editEol = null;
    this._richHistory = null;
    this._applyingRichHistory = false;
    this._pendingInputType = null;
    this._pendingInputData = null;
    this._executingRichCommand = false;
    this._rawHistoryStart = null;
    this.downX = 0;
    this.downY = 0;
    this.dragged = false;
    this.mouseSelecting = false;
    this.suppressMarkers = false;
    this._activeCell = null;
    this._floatingTableBar = null;
    this._floatingTableWrap = null;
    this._mermaidTimer = null;
    this._mermaidRequest = 0;
    this._editSession = 0;
    this._selAnchor = null;
    this._docSel = null;
    this._syncingDocSel = false;
    this._shiftClicked = false;
    this._shiftSelecting = false;
    this._dragOrigin = null;
    this._dragLastPoint = null;
    this._dragScrollRaf = 0;
    this._deferFocusOutCommit = false;
    this.bind();
  }

  Editor.prototype.bind = function () {
    var self = this;
    var c = this.viewport.getContent();
    var scroller = this.viewport.getScroller();

    scroller.addEventListener('mousedown', function (e) {
      if (self.isScrollbarEvent(e) || e.button !== 0) return;
      self.downX = e.clientX; self.downY = e.clientY; self.dragged = false;
      self.suppressMarkers = false;
      self._dragOrigin = null;
      self._dragLastPoint = null;
      self._deferFocusOutCommit = false;
      self.stopDragScroll();
      self.hideCommentTip();
      var target = e.target;
      if (target.closest('.mf-table-tools, .mf-comment-toggle, .mf-refdef-toggle')) { e.preventDefault(); return; }
      if (target.closest('[data-copy], [data-refdef-edit], .mf-refdef-chip, .mf-refdef-syntax, .mf-refdef > summary, .mf-frontmatter > summary, .mf-task, .mf-fn-back, button, input, textarea, select')) return;
      self.ui.hideFloatingBar();

      self.mouseSelecting = true;
      self._dragScrollTop = self.viewport.getScrollTop();
      self._dragLastPoint = { x: e.clientX, y: e.clientY };
      if (isShiftSelection(e)) {
        self.startShiftSelection(e);
        return;
      }
      if (e.shiftKey) return;

      var anchor = e.detail === 1 ? self.resolveDocPoint(e.clientX, e.clientY) : null;
      var editView = self.rich && self.activeView();
      var fromEditing = !!(editView && editView.contains(target));
      if (self.editing >= 0 && !fromEditing && (editView || self.blockIndexFrom(target) !== self.editing) &&
          !self.closeSelectionEditor()) return;
      self.clearDocSelection(false);
      if (!anchor) return;

      var fromLink = !!target.closest('.mf-view a, .mf-fnref');
      if (fromLink && !fromEditing) e.preventDefault();
      self._selAnchor = anchor;
      self._dragOrigin = {
        anchorDocPoint: anchor,
        idx: self.resolveBlockIdx(anchor),
        blockId: anchor.blockId,
        x: e.clientX,
        y: e.clientY,
        fromEditing: fromEditing,
        fromLink: fromLink && !fromEditing,
        crossed: false
      };
    });
    c.addEventListener('dragstart', function (e) {
      var el = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement);
      if (self._shiftSelecting || (self._dragOrigin && self._dragOrigin.crossed) ||
          (el && el.closest && el.closest('.mf-view a, .mf-fnref, .mf-comment:not(.mf-comment-expanded)'))) {
        e.preventDefault();
      }
    });
    document.addEventListener('mousemove', function (e) {
      if (!self.mouseSelecting) return;
      if (!(e.buttons & 1)) { self.finishMouseSelection(); return; }
      if (Math.abs(e.clientX - self.downX) > 4 || Math.abs(e.clientY - self.downY) > 4) self.dragged = true;
      self._dragLastPoint = { x: e.clientX, y: e.clientY };
      if (self.updateDragSelection(e.clientX, e.clientY)) {
        e.preventDefault();
        self.updateDragScroll();
      }
    });
    c.addEventListener('click', function (e) { self.onClick(e); });
    c.addEventListener('dblclick', function (e) {
      if (isShiftSelection(e) || self._shiftClicked) return;
      if (e.target.closest('.mf-frontmatter > summary, .mf-refdef-data, .mf-refdef-url')) return;
      var mathInline = e.target && e.target.closest ? e.target.closest('.mf-view .katex, .mf-view .mf-math-inline') : null;
      if (mathInline && !e.target.closest('.mf-math-block')) {
        e.preventDefault();
        self.editInlineMath(mathInline);
        return;
      }
      if (self.ui.getSettings().clickMode === 'double') {
        var i = self.blockIndexFrom(e.target);
        if (i >= 0) { e.preventDefault(); self.enter(i, { range: self.currentRange() }); }
      }
    });

    // Clicking empty area below the last block in #scroller / #write
    scroller.addEventListener('click', function (e) {
      if (self.dragged || isShiftSelection(e) || self._shiftClicked || self.isScrollbarEvent(e)) return;
      if (e.target === scroller || e.target === c) {
        self.clickPaperBottom(e);
      }
    });

    c.addEventListener('compositionstart', function () {
      if (self.editing >= 0 && self.rich) {
        self.syncRichHistoryCaret(self.activeView());
        var compEl = self.viewport.getMountedElement(self.editing);
        if (compEl) compEl.classList.remove('mf-empty-block');
      }
      self.composing = true;
    });
    c.addEventListener('compositionend', function (e) {
      self.composing = false;
      self._pendingInputType = null;
      self._pendingInputData = null;
      var compData = typeof e.data === 'string' ? e.data : null;
      var view = self.rich && self.activeView();
      if (view && view.contains(e.target)) self.finishRichInput(view, STRUCTURAL_HISTORY, true, compData);
      else if (!self.rich && e.target && e.target.closest && e.target.closest('.mf-refdef-syntax[contenteditable="true"]')) self.onRefDefSyntaxInput(e.target.closest('.mf-refdef-syntax[contenteditable="true"]'));
      else if (!self.rich && e.target && e.target.classList && e.target.classList.contains('mf-src')) self.onRawSrcInput(e.target);
      else if (self.changed) self.window.scheduleAutoSave();
    });

    c.addEventListener('beforeinput', function (e) {
      if (self.editing >= 0 && !self.rich && e.target && e.target.classList && e.target.classList.contains('mf-src')) {
        if (self.guardRawSrcBeforeInput && self.guardRawSrcBeforeInput(e, e.target)) return;
      }
      if (self.editing < 0 || !self.rich || self._executingRichCommand) return;
      var view = self.activeView();
      if (!view || !view.contains(e.target)) return;
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
        if (e.inputType === 'historyUndo') self.doc.undo();
        else self.doc.redo();
        return;
      }
      self._pendingInputType = e.inputType;
      self._pendingInputData = typeof e.data === 'string' ? e.data : null;
      if (!self.composing) self.syncRichHistoryCaret(view);
    });

    c.addEventListener('input', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.classList.contains('mf-src')) {
        self.onRawSrcInput(t);
      } else if (t.classList.contains('mf-code-area') || t.classList.contains('mf-lang-input')) {
        self.onCodeWidgetInput(t);
      } else if (t.classList.contains('mf-math-area')) {
        self.onMathWidgetInput(t);
      } else if (!self.rich && t.closest && t.closest('.mf-refdef-syntax[contenteditable="true"]')) {
        if (!self.composing) self.onRefDefSyntaxInput(t.closest('.mf-refdef-syntax[contenteditable="true"]'));
      } else if (self.rich && !self._executingRichCommand && !t.classList.contains('mf-task')) {
        var view = self.activeView();
        if (!view || !view.contains(t)) return;
        var inputType = e.inputType || self._pendingInputType;
        var inputData = typeof e.data === 'string' ? e.data : self._pendingInputData;
        self._pendingInputType = null;
        self._pendingInputData = null;
        if (self.composing) self.markChanged();
        else self.finishRichInput(view, richInputHistory(inputType), true, inputData);
      }
    });

    c.addEventListener('keydown', function (e) { self.hideCommentTip(); self.onKey(e); });
    document.addEventListener('paste', function (e) {
      if (c.contains(e.target) || self.activeDocSelectionBounds()) self.onPaste(e);
    });

    c.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && (t.classList.contains('mf-src') || t.classList.contains('mf-code-area') || t.classList.contains('mf-math-area'))) {
        var i = self.blockIndexFrom(t);
        if (i >= 0 && i !== self.editing) self.enter(i);
      }
      if (t && t.closest) {
        var cell = t.closest('td,th');
        if (cell) self._activeCell = cell;
      }
    });

    this._floatingTableBar = document.getElementById('table-tools-float');
    this._commentTip = document.getElementById('comment-hover-tip');
    this._commentTipTarget = null;
    var hoverTipSelector = '.mf-comment:not(.mf-comment-expanded), .mf-comment-toggle, .mf-refdef-chip, .mf-refdef-toggle';
    if (this._commentTip) {
      c.addEventListener('mouseover', function (e) {
        if (self.mouseSelecting) { self.hideCommentTip(); return; }
        var ht = e.target && e.target.closest ? e.target.closest(hoverTipSelector) : null;
        if (!ht) { self.hideCommentTip(); return; }
        if (ht !== self._commentTipTarget) self.showCommentTip(ht);
      });
      c.addEventListener('mouseout', function (e) {
        if (!self._commentTipTarget) return;
        var next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest(hoverTipSelector) : null;
        if (next !== self._commentTipTarget) self.hideCommentTip();
      });
      c.addEventListener('mouseleave', function () { self.hideCommentTip(); });
      scroller.addEventListener('scroll', function () { self.hideCommentTip(); }, { passive: true });
    }
    c.addEventListener('toggle', function (e) {
      var details = e.target;
      if (!details || details.tagName !== 'DETAILS') return;
      if (details.classList.contains('mf-frontmatter')) {
        var dIdx = self.blockIndexFrom(details);
        if (dIdx >= 0) self.viewport.invalidate(dIdx);
      }
    }, true);
    if (this._floatingTableBar) {
      this._floatingTableBar.addEventListener('mousedown', function (e) { e.preventDefault(); });
      this._floatingTableBar.addEventListener('click', function (e) {
        var tblBtn = e.target.closest('[data-tbl-act]');
        if (!tblBtn) return;
        e.preventDefault(); e.stopPropagation();
        self.handleTableAction(tblBtn.getAttribute('data-tbl-act'), self._floatingTableWrap);
      });
    }
    var editorWrap = document.getElementById('editor-wrap');
    if (editorWrap && global.ResizeObserver) {
      this._tblRo = new ResizeObserver(function () { self.updateFloatingTableTools(); });
      this._tblRo.observe(editorWrap);
    }

    c.addEventListener('focusout', function (e) {
      var closedIdx = self.editing;
      var closedTarget = e.target;
      var blockEl = closedIdx >= 0 ? self.viewport.getMountedElement(closedIdx) : null;
      if (!blockEl || !closedTarget || !blockEl.contains(closedTarget)) return;
      setTimeout(function () {
        if (self.editing < 0 || self.editing !== closedIdx) return;
        if (!closedTarget.isConnected) return;
        var currentBlockEl = self.viewport.getMountedElement(self.editing);
        var active = document.activeElement;
        if (!currentBlockEl) return;
        if (active && (currentBlockEl.contains(active) || (active.closest && active.closest('#toolbar,.dropdown,#ctx-menu,#findbar,#modal,#table-tools-float')))) return;
        if (self.mouseSelecting) { self._deferFocusOutCommit = true; return; }
        self.commit(false);
      }, 0);
    });

    document.addEventListener('selectionchange', function () {
      self.scheduleContext();
      if (self._syncingDocSel || self.viewport.isRendering()) return;
      var sel = global.getSelection();
      if (!self._docSel && sel && sel.anchorNode && c.contains(sel.anchorNode)) {
        var anchor = self.docPointFromDom(sel.anchorNode, sel.anchorOffset);
        if (anchor) self._selAnchor = anchor;
      }
      if (sel && sel.anchorNode) {
        var el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
        var cell = el && el.closest ? el.closest('td,th') : null;
        if (cell && c.contains(cell)) {
          self._activeCell = cell;
          var wrap = cell.closest('.mf-table-wrap');
          if (wrap) self.syncTableToolState(wrap);
        }
      }
      self.updateFloatingTableTools();
    });
    document.addEventListener('mouseup', function (e) {
      if (e.button !== 0 || !self.mouseSelecting) return;
      self.finishMouseSelection(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Control' || e.key === 'Meta') document.body.classList.add('mf-mod-key');
      if (e.defaultPrevented || e.isComposing || self.composing) return;
      if (self.editing >= 0 || !self.canUseDocSelection()) return;
      var active = document.activeElement;
      if (active && active.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        var key = (e.key || '').toLowerCase();
        if (key === 'a' && self.selectDocument()) e.preventDefault();
        if ((key === 'c' || key === 'x') && self.hasDocSelection() && global.getSelection().isCollapsed) {
          e.preventDefault();
          self.copyDocSelectionDirect(key === 'x');
        }
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'Backspace' || e.key === 'Delete') {
          if ((self.ui.getMode() !== 'source' || self.hasDocSelection()) && self.deleteContentSelection()) e.preventDefault();
        } else if (self.ui.getMode() !== 'source' && e.key && e.key.length === 1) {
          if (self.deleteContentSelection()) {
            e.preventDefault();
            self.exec('insertText', e.key);
            var activeView = self.activeView();
            if (activeView && self.rich) self.finishRichInput(activeView, { kind: 'insert' }, true, e.key);
          }
        }
      }
    });
    document.addEventListener('copy', function (e) {
      self.onCopy(e);
    });
    document.addEventListener('cut', function (e) {
      self.onCut(e);
    });
    document.addEventListener('keyup', function (e) {
      if (!e.ctrlKey && !e.metaKey) document.body.classList.remove('mf-mod-key');
    });
    global.addEventListener('blur', function () {
      document.body.classList.remove('mf-mod-key');
      self.finishMouseSelection(true);
    });
    this._marked = [];
    this._inlineMarkerGroups = [];
    this._inlineMarkerId = 1;
    this._contextScheduled = false;

    document.addEventListener('load', function (e) {
      var t = e.target;
      if (t && t.tagName === 'IMG') {
        var i = self.blockIndexFrom(t);
        if (i >= 0) self.viewport.invalidate(i);
      }
    }, true);

    global.addEventListener('resize', function () { self.viewport.invalidateAll(); self.updateFloatingTableTools(); });
    this.ensureLangDatalist();
  };

  Editor.prototype.ensureLangDatalist = function () {
    if (document.getElementById('mf-lang-datalist')) return;
    var dl = document.createElement('datalist');
    dl.id = 'mf-lang-datalist';
    for (var i = 0; i < CODE_LANGS.length; i++) {
      var opt = document.createElement('option');
      opt.value = CODE_LANGS[i];
      dl.appendChild(opt);
    }
    document.body.appendChild(dl);
  };

  Editor.prototype.clickPaperBottom = function (e) {
    if (!this.doc.blockCount() || !this.ui.isDocumentOpen()) return;
    var firstIdx = 0;
    while (firstIdx < this.doc.blockCount() - 1 && this.doc.getBlock(firstIdx).type === 'blank') firstIdx++;
    var firstEl = this.viewport.getMountedElement(firstIdx);
    if (firstEl) {
      var firstRect = firstEl.getBoundingClientRect();
      if (e.clientY < firstRect.top) {
        this.enter(firstIdx, { atStart: true });
        return;
      }
    }
    var lastIdx = this.doc.blockCount() - 1;
    while (lastIdx > 0 && this.doc.getBlock(lastIdx).type === 'blank') lastIdx--;
    var b = this.doc.getBlock(lastIdx);
    if (!b) return;
    if (firstIdx === lastIdx && b.empty) {
      this.enter(firstIdx, { atStart: true });
      return;
    }
    var lastEl = this.viewport.getMountedElement(lastIdx);
    if (lastEl) {
      var rect = lastEl.getBoundingClientRect();
      if (e.clientY < rect.bottom + 8) return;
    }
    if (this.ui.getMode() === 'source' || b.type === 'paragraph') {
      this.enter(lastIdx, { atStart: false });
      return;
    }
    // Last block is heading, code, table, math, hr, list, or quote -> append an empty paragraph below!
    if (this.isEditing() && !this.commit(false)) return;
    var newIdx = this.doc.appendEmptyParagraphAfter(lastIdx, true);
    if (newIdx >= 0) {
      this.enterKeepingScroll(newIdx, { atStart: true });
    }
  };

  Editor.prototype.ensureCaretVisible = function () {
    var scroller = this.viewport && this.viewport.getScroller ? this.viewport.getScroller() : null;
    if (!scroller || !scroller.getBoundingClientRect) return;
    var sRect = scroller.getBoundingClientRect();
    if (!sRect.height) return;
    var rect = null;
    var fromLine = false;
    var sel = global.getSelection();
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      var rects = r.getClientRects();
      if (rects.length) {
        rect = rects[0];
        fromLine = true;
      } else {
        var br = r.getBoundingClientRect();
        if (br && (br.height || br.top || br.bottom)) { rect = br; fromLine = true; }
      }
      if (!rect || (!rect.height && !rect.top && !rect.bottom)) {
        var node = r.startContainer;
        var host = node && (node.nodeType === 1 ? node : node.parentElement);
        var lineEl = host && host.closest ? host.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre,.mf-view') : null;
        if (lineEl) rect = lineEl.getBoundingClientRect();
      }
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom)) {
      var active = document.activeElement;
      if (active && this.viewport.getContent().contains(active)) rect = active.getBoundingClientRect();
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom)) return;
    if (!fromLine && rect.height > 64) {
      // Fallback element (e.g. multi-line paragraph or textarea): only scroll if completely outside viewport.
      if (rect.bottom >= sRect.top + 24 && rect.top <= sRect.bottom - 24) return;
    }
    if (rect.top >= sRect.top + 4 && rect.bottom <= sRect.bottom - 4) return;
    if (rect.height <= sRect.height - 24) {
      if (rect.bottom > sRect.bottom - 4) {
        this.viewport.scrollBy(rect.bottom - (sRect.bottom - 12));
      } else if (rect.top < sRect.top + 4) {
        this.viewport.scrollBy(rect.top - (sRect.top + 12));
      }
    } else if (rect.bottom < sRect.top + 24) {
      this.viewport.scrollBy(rect.bottom - (sRect.top + 24));
    } else if (rect.top > sRect.bottom - 24) {
      this.viewport.scrollBy(rect.top - (sRect.bottom - 24));
    }
  };

  Editor.prototype.enterKeepingScroll = function (idx, opts) {
    if (!this.viewport.getMountedElement || !this.viewport.getMountedElement(idx)) {
      if (this.viewport.scrollToIndex) this.viewport.scrollToIndex(idx, 'nearest');
    }
    this.enter(idx, opts);
    if (this.ui && this.ui.getSettings && this.ui.getSettings().typewriter) {
      this.keepTypewriterScroll();
    } else {
      this.ensureCaretVisible();
    }
  };

  Editor.prototype.keepTypewriterScroll = function () {
    if (!this.ui.getSettings().typewriter) return;
    var sel = global.getSelection();
    var rect = null;
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      var rects = r.getClientRects();
      rect = rects.length ? rects[0] : r.getBoundingClientRect();
    }
    if (!rect || (!rect.top && !rect.bottom)) {
      var active = document.activeElement;
      if (active && this.viewport.getContent().contains(active)) rect = active.getBoundingClientRect();
    }
    if (!rect || (!rect.top && !rect.bottom)) return;
    var scroller = this.viewport.getScroller();
    var sRect = scroller.getBoundingClientRect();
    var targetCenter = sRect.top + sRect.height * 0.45;
    var delta = (rect.top + rect.height / 2) - targetCenter;
    if (Math.abs(delta) > 18) {
      this.viewport.scrollBy(delta);
    }
  };

  Editor.prototype.blockIndexFrom = function (node) {
    var el = node && node.closest ? node.closest('.mf-block') : null;
    if (!el) return -1;
    var i = parseInt(el.getAttribute('data-idx'), 10);
    return isNaN(i) ? -1 : i;
  };

  Editor.prototype.currentRange = function () {
    var sel = global.getSelection();
    return sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  };

  Editor.prototype.scheduleContext = function () {
    if (this._contextScheduled) return;
    this._contextScheduled = true;
    var self = this;
    requestAnimationFrame(function () { self._contextScheduled = false; self.updateContext(); });
  };

  Editor.prototype.linkUrl = function (anchor) {
    var custom = anchor.getAttribute('data-mf-url');
    if (custom !== null) return custom;
    var href = anchor.getAttribute('href') || '';
    var base = this.ui.getBaseUrl() || '';
    return base && href.indexOf(base) === 0 ? href.slice(base.length) : href;
  };

  function cleanDelimiterVal(str) {
    return String(str == null ? '' : str).replace(/[\u200b\r\n]/g, '');
  }

  function isPairedInlineOwner(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute('data-mf-raw-open')) return false;
    if (el.classList && el.classList.contains('mf-fnref')) return false;
    var tag = el.tagName;
    if (tag === 'CODE' && el.parentElement && el.parentElement.tagName === 'PRE') return false;
    return /^(STRONG|B|EM|I|U|DEL|S|STRIKE|MARK|CODE)$/.test(tag);
  }

  function inlineDefaultDelimiters(owner) {
    var tag = owner.tagName;
    if (owner.classList && owner.classList.contains('mf-fnref')) return { open: '[^', close: ']' };
    if (tag === 'STRONG' || tag === 'B') return { open: '**', close: '**' };
    if (tag === 'EM' || tag === 'I') return { open: '*', close: '*' };
    if (tag === 'U') return { open: '<u>', close: '</u>' };
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return { open: '~~', close: '~~' };
    if (tag === 'MARK') return { open: '==', close: '==' };
    if (tag === 'CODE') return { open: '`', close: '`' };
    return { open: '$', close: '$' };
  }

  function classifyPairedDelimiters(owner, openTxt, closeTxt) {
    var tag = owner.tagName;
    if (tag === 'STRONG' || tag === 'B') {
      if ((openTxt === '**' && closeTxt === '**') || (openTxt === '__' && closeTxt === '__')) return { valid: true };
      if ((openTxt === '*' && closeTxt === '*') || (openTxt === '_' && closeTxt === '_')) return { convert: 'EM' };
      return { unwrap: true };
    }
    if (tag === 'EM' || tag === 'I') {
      if ((openTxt === '*' && closeTxt === '*') || (openTxt === '_' && closeTxt === '_')) return { valid: true };
      if ((openTxt === '**' && closeTxt === '**') || (openTxt === '__' && closeTxt === '__')) return { convert: 'STRONG' };
      return { unwrap: true };
    }
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
      return (openTxt === closeTxt && /^~{1,2}$/.test(openTxt)) ? { valid: true } : { unwrap: true };
    }
    if (tag === 'MARK') {
      return (openTxt === '==' && closeTxt === '==') ? { valid: true } : { unwrap: true };
    }
    if (tag === 'U') {
      return (openTxt === '<u>' && closeTxt === '</u>') ? { valid: true } : { unwrap: true };
    }
    if (tag === 'CODE') {
      return (openTxt.length >= 1 && openTxt === closeTxt && /^`+$/.test(openTxt)) ? { valid: true } : { unwrap: true };
    }
    return { valid: true };
  }

  Editor.prototype.inlineMarkerGroupFor = function (owner) {
    if (!owner) return null;
    var groups = this._inlineMarkerGroups || [];
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].owner === owner) return groups[i];
    }
    return null;
  };

  Editor.prototype.syncMarkerState = function () {
    var groups = this._inlineMarkerGroups || [];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i], owner = group.owner;
      if (!owner.isConnected) continue;
      if (group.kind && this.syncExtendedMarkerState && this.syncExtendedMarkerState(group)) continue;
      var roles = ['open', 'sep', 'url', 'close'];
      for (var j = 0; j < roles.length; j++) {
        var role = roles[j], span = group.spans[role];
        if (!span) continue;
        var attr = 'data-mf-' + role;
        var value = span.isConnected ? cleanDelimiterVal(span.textContent) : '';
        if (owner.hasAttribute(attr) || value !== group.defaults[role]) owner.setAttribute(attr, value);
      }
    }
  };

  Editor.prototype.unwrapInlineOwner = function (owner, caretSpec, opts) {
    if (!owner || !owner.parentNode) return false;
    opts = opts || {};
    var view = owner.closest ? owner.closest('.mf-view') : null;
    if (!opts.quiet) this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(owner);
    var defaults = inlineDefaultDelimiters(owner);
    var openTxt = opts.openTxt !== undefined
      ? cleanDelimiterVal(opts.openTxt)
      : (group && group.spans.open
        ? (group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '')
        : (owner.getAttribute('data-mf-open') !== null ? cleanDelimiterVal(owner.getAttribute('data-mf-open')) : defaults.open));
    var closeTxt = opts.closeTxt !== undefined
      ? cleanDelimiterVal(opts.closeTxt)
      : (group && group.spans.close
        ? (group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '')
        : (owner.getAttribute('data-mf-close') !== null ? cleanDelimiterVal(owner.getAttribute('data-mf-close')) : defaults.close));

    var sel = global.getSelection();
    if (!caretSpec && !opts.noCaret && sel && sel.rangeCount) {
      var anc = sel.anchorNode, aOff = sel.anchorOffset;
      if (group && group.spans.open && group.spans.open.isConnected && group.spans.open.contains(anc)) {
        var rO = document.createRange();
        rO.selectNodeContents(group.spans.open);
        rO.setEnd(anc, aOff);
        caretSpec = { region: 'open', offset: cleanDelimiterVal(rO.toString()).length };
      } else if (group && group.spans.close && group.spans.close.isConnected && group.spans.close.contains(anc)) {
        var rC = document.createRange();
        rC.selectNodeContents(group.spans.close);
        rC.setEnd(anc, aOff);
        caretSpec = { region: 'close', offset: cleanDelimiterVal(rC.toString()).length };
      } else {
        caretSpec = { region: 'preserve', node: anc, offset: aOff };
      }
    }

    // Remove this group's marker spans and any descendant marker spans inside owner
    var remainingGroups = [];
    var allGroups = this._inlineMarkerGroups || [];
    for (var g = 0; g < allGroups.length; g++) {
      var grp = allGroups[g];
      if (grp.owner === owner || owner.contains(grp.owner)) {
        if (this.removeMarkerGroup) this.removeMarkerGroup(grp);
        else {
          var gRoles = Object.keys(grp.spans);
          for (var r = 0; r < gRoles.length; r++) grp.spans[gRoles[r]].remove();
          grp.owner.classList.remove('mf-has-markers', 'mf-inline-context');
        }
      } else {
        remainingGroups.push(grp);
      }
    }
    this._inlineMarkerGroups = remainingGroups;
    owner.classList.remove('mf-has-markers', 'mf-inline-context');

    var parent = owner.parentNode;
    var makeRaw = Editor._internal.makeRawDelim || function (t) { return document.createTextNode(t); };
    var openSpan = openTxt ? makeRaw(openTxt) : null;
    if (openSpan) parent.insertBefore(openSpan, owner);

    var firstMoved = owner.firstChild;
    var lastMoved = owner.lastChild;
    while (owner.firstChild) parent.insertBefore(owner.firstChild, owner);

    var closeSpan = closeTxt ? makeRaw(closeTxt) : null;
    if (closeSpan) parent.insertBefore(closeSpan, owner);

    var prevSib = openSpan ? openSpan.previousSibling : (firstMoved ? firstMoved.previousSibling : owner.previousSibling);
    var nextSib = owner.nextSibling;
    owner.remove();

    var targetNode = null, targetOffset = 0;
    if (caretSpec) {
      if (caretSpec.region === 'open') {
        if (openSpan && openSpan.firstChild) {
          targetNode = openSpan.firstChild;
          targetOffset = Math.max(0, Math.min(caretSpec.offset, openTxt.length));
        } else if (firstMoved && firstMoved.nodeType === 3) {
          targetNode = firstMoved; targetOffset = 0;
        } else if (prevSib && prevSib.nodeType === 3) {
          targetNode = prevSib; targetOffset = prevSib.nodeValue.length;
        } else {
          targetNode = parent; targetOffset = firstMoved ? Array.prototype.indexOf.call(parent.childNodes, firstMoved) : 0;
        }
      } else if (caretSpec.region === 'close') {
        if (closeSpan && closeSpan.firstChild) {
          targetNode = closeSpan.firstChild;
          targetOffset = Math.max(0, Math.min(caretSpec.offset, closeTxt.length));
        } else if (lastMoved && lastMoved.nodeType === 3) {
          targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length;
        } else if (nextSib && nextSib.nodeType === 3) {
          targetNode = nextSib; targetOffset = 0;
        } else {
          targetNode = parent; targetOffset = lastMoved ? Array.prototype.indexOf.call(parent.childNodes, lastMoved) + 1 : parent.childNodes.length;
        }
      } else if (caretSpec.region === 'contentStart') {
        if (firstMoved && firstMoved.nodeType === 3) { targetNode = firstMoved; targetOffset = 0; }
        else if (openSpan && openSpan.firstChild) { targetNode = openSpan.firstChild; targetOffset = openTxt.length; }
        else { targetNode = parent; targetOffset = firstMoved ? Array.prototype.indexOf.call(parent.childNodes, firstMoved) : 0; }
      } else if (caretSpec.region === 'contentEnd') {
        if (lastMoved && lastMoved.nodeType === 3) { targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length; }
        else if (closeSpan && closeSpan.firstChild) { targetNode = closeSpan.firstChild; targetOffset = 0; }
        else { targetNode = parent; targetOffset = lastMoved ? Array.prototype.indexOf.call(parent.childNodes, lastMoved) + 1 : parent.childNodes.length; }
      } else if (caretSpec.region === 'preserve') {
        if (caretSpec.node === owner) {
          if (caretSpec.offset === 0) {
            if (firstMoved && firstMoved.nodeType === 3) { targetNode = firstMoved; targetOffset = 0; }
            else if (openSpan && openSpan.firstChild) { targetNode = openSpan.firstChild; targetOffset = openTxt.length; }
          } else {
            if (lastMoved && lastMoved.nodeType === 3) { targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length; }
            else if (closeSpan && closeSpan.firstChild) { targetNode = closeSpan.firstChild; targetOffset = 0; }
          }
        } else if (caretSpec.node && caretSpec.node.isConnected) {
          targetNode = caretSpec.node;
          targetOffset = caretSpec.offset;
        }
      }
    }

    if (!parent.textContent && !parent.querySelector('img,input,svg,math,br')) {
      var emptyZw = document.createTextNode('\u200b');
      parent.appendChild(emptyZw);
      targetNode = emptyZw;
      targetOffset = 0;
    }

    if (!opts.noCaret && targetNode && sel) {
      if (Editor._internal.restoreViewFocus) Editor._internal.restoreViewFocus(view);
      else if (view && (!document.activeElement || document.activeElement === document.body || view.contains(document.activeElement))) {
        try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
      }
      try {
        var rFin = document.createRange();
        var maxOff = targetNode.nodeType === 3 ? targetNode.nodeValue.length : targetNode.childNodes.length;
        rFin.setStart(targetNode, Math.max(0, Math.min(targetOffset, maxOff)));
        rFin.collapse(true);
        sel.removeAllRanges();
        sel.addRange(rFin);
      } catch (_) {}
    }
    if (Editor._internal.mergeAdjacentRawDelims) Editor._internal.mergeAdjacentRawDelims(parent);
    if (!opts.quiet) {
      this.markChanged();
      if (view && !opts.skipContext) this.updateContext();
    }
    return true;
  };

  Editor.prototype.convertInlineOwner = function (owner, newTag, openTxt, closeTxt) {
    if (!owner || !owner.parentNode) return false;
    this.syncRichHistoryCaret(owner.closest('.mf-view'));
    var group = this.inlineMarkerGroupFor(owner);
    var sel = global.getSelection();
    var savedNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var savedOff = sel && sel.rangeCount ? sel.anchorOffset : 0;
    var newEl = document.createElement(newTag.toLowerCase());
    var inlineId = owner.getAttribute('data-mf-inline-id');
    if (inlineId) newEl.setAttribute('data-mf-inline-id', inlineId);
    newEl.setAttribute('data-mf-open', openTxt);
    newEl.setAttribute('data-mf-close', closeTxt);
    if (owner.classList.contains('mf-has-markers')) newEl.classList.add('mf-has-markers');
    if (owner.classList.contains('mf-inline-context')) newEl.classList.add('mf-inline-context');
    while (owner.firstChild) newEl.appendChild(owner.firstChild);
    owner.parentNode.replaceChild(newEl, owner);
    if (group) group.owner = newEl;
    if (this._marked) {
      var mIdx = this._marked.indexOf(owner);
      if (mIdx >= 0) this._marked[mIdx] = newEl;
    }
    if (sel && savedNode) {
      var restoreNode = savedNode === owner ? newEl : savedNode;
      if (restoreNode.isConnected) {
        try {
          var rr = document.createRange();
          rr.setStart(restoreNode, savedOff);
          rr.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rr);
        } catch (_) {}
      }
    }
    this.markChanged();
    this.updateContext();
    return newEl;
  };

  Editor.prototype.unwrapRawInlineOwner = function (owner, text, caretOffset) {
    if (!owner || !owner.parentNode) return false;
    var view = owner.closest ? owner.closest('.mf-view') : null;
    this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(owner);
    if (group) {
      var roles = Object.keys(group.spans);
      for (var r = 0; r < roles.length; r++) group.spans[roles[r]].remove();
      this._inlineMarkerGroups = this._inlineMarkerGroups.filter(function (g) { return g !== group; });
    }
    var txtNode = document.createTextNode(text);
    owner.parentNode.replaceChild(txtNode, owner);
    var sel = global.getSelection();
    if (sel) {
      try {
        var r1 = document.createRange();
        var off = caretOffset == null ? text.length : Math.max(0, Math.min(caretOffset, text.length));
        r1.setStart(txtNode, off);
        r1.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r1);
      } catch (_) {}
    }
    this.markChanged();
    if (view) this.updateContext();
    return true;
  };

  function pairedSyntaxCharRe(delim) {
    if (!delim) return null;
    if (delim.indexOf('*') >= 0) return /\*/;
    if (delim.indexOf('_') >= 0) return /_/;
    if (delim.indexOf('~') >= 0) return /~/;
    if (delim.indexOf('=') >= 0) return /=/;
    if (delim.indexOf('`') >= 0) return /`/;
    if (delim.indexOf('<') >= 0 || delim.indexOf('>') >= 0) return /[<>\/]/;
    return null;
  }

  Editor.prototype.trySpillPairedDelimiter = function (owner, group, openTxt, closeTxt) {
    if (!owner || !group) return false;
    var defaults = inlineDefaultDelimiters(owner);
    var expOpen = owner.tagName === 'STRONG' || owner.tagName === 'B'
      ? (closeTxt === '__' ? '__' : '**')
      : (owner.tagName === 'EM' || owner.tagName === 'I'
        ? (closeTxt === '_' ? '_' : '*')
        : defaults.open);
    var expClose = owner.tagName === 'STRONG' || owner.tagName === 'B'
      ? (openTxt === '__' ? '__' : '**')
      : (owner.tagName === 'EM' || owner.tagName === 'I'
        ? (openTxt === '_' ? '_' : '*')
        : defaults.close);
    var sel = global.getSelection();
    var parent = owner.parentNode;
    if (!parent) return false;

    function placeTextCaret(node, offset) {
      if (!sel) return;
      try {
        var r = document.createRange();
        r.setStart(node, Math.max(0, Math.min(offset, node.nodeValue.length)));
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      } catch (_) {}
    }

    // Spillover on open delimiter while close delimiter is intact
    if (closeTxt === expClose && openTxt.length > expOpen.length && group.spans.open && group.spans.open.isConnected) {
      var reO = pairedSyntaxCharRe(expOpen);
      if (openTxt.indexOf(expOpen) === 0) {
        var intoStart = openTxt.slice(expOpen.length);
        if (intoStart && (!reO || !reO.test(intoStart))) {
          group.spans.open.textContent = expOpen;
          owner.setAttribute('data-mf-open', expOpen);
          var firstCh = owner.firstChild;
          if (firstCh && firstCh.nodeType === 3) {
            firstCh.nodeValue = intoStart + firstCh.nodeValue.replace(/^\u200b+/, '');
            placeTextCaret(firstCh, intoStart.length);
          } else {
            var tnIn = document.createTextNode(intoStart);
            owner.insertBefore(tnIn, firstCh);
            placeTextCaret(tnIn, intoStart.length);
          }
          this.markChanged();
          this.updateContext();
          return true;
        }
      } else if (openTxt.lastIndexOf(expOpen) === openTxt.length - expOpen.length) {
        var beforeOpen = openTxt.slice(0, openTxt.length - expOpen.length);
        if (beforeOpen && (!reO || !reO.test(beforeOpen))) {
          group.spans.open.textContent = expOpen;
          owner.setAttribute('data-mf-open', expOpen);
          var prevT = group.spans.open.previousSibling;
          if (prevT && prevT.nodeType === 3) {
            prevT.nodeValue = prevT.nodeValue.replace(/\u200b+$/, '') + beforeOpen;
            placeTextCaret(prevT, prevT.nodeValue.length);
          } else {
            var tnBefore = document.createTextNode(beforeOpen);
            parent.insertBefore(tnBefore, group.spans.open);
            placeTextCaret(tnBefore, beforeOpen.length);
          }
          this.markChanged();
          this.updateContext();
          return true;
        }
      }
    }

    // Spillover on close delimiter while open delimiter is intact
    if (openTxt === expOpen && closeTxt.length > expClose.length && group.spans.close && group.spans.close.isConnected) {
      var reC = pairedSyntaxCharRe(expClose);
      if (closeTxt.indexOf(expClose) === 0) {
        var afterClose = closeTxt.slice(expClose.length);
        if (afterClose && (!reC || !reC.test(afterClose))) {
          group.spans.close.textContent = expClose;
          owner.setAttribute('data-mf-close', expClose);
          var nextT = group.spans.close.nextSibling;
          if (nextT && nextT.nodeType === 3) {
            nextT.nodeValue = afterClose + nextT.nodeValue.replace(/^\u200b+/, '');
            placeTextCaret(nextT, afterClose.length);
          } else {
            var tnAfter = document.createTextNode(afterClose);
            parent.insertBefore(tnAfter, group.spans.close.nextSibling);
            placeTextCaret(tnAfter, afterClose.length);
          }
          this.markChanged();
          this.updateContext();
          return true;
        }
      } else if (closeTxt.lastIndexOf(expClose) === closeTxt.length - expClose.length) {
        var intoEnd = closeTxt.slice(0, closeTxt.length - expClose.length);
        if (intoEnd && (!reC || !reC.test(intoEnd))) {
          group.spans.close.textContent = expClose;
          owner.setAttribute('data-mf-close', expClose);
          var lastCh = owner.lastChild;
          if (lastCh && lastCh.nodeType === 3) {
            lastCh.nodeValue = lastCh.nodeValue.replace(/\u200b+$/, '') + intoEnd;
            placeTextCaret(lastCh, lastCh.nodeValue.length);
          } else {
            var tnEnd = document.createTextNode(intoEnd);
            owner.appendChild(tnEnd);
            placeTextCaret(tnEnd, intoEnd.length);
          }
          this.markChanged();
          this.updateContext();
          return true;
        }
      }
    }

    return false;
  };

  Editor.prototype.reconcileInlineMarkers = function (view) {
    if (!view || view.contentEditable !== 'true') return false;
    var groups = (this._inlineMarkerGroups || []).slice();
    var mutated = false;
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i], owner = group.owner;
      if (!owner.isConnected || !view.contains(owner)) {
        if (this.removeMarkerGroup) this.removeMarkerGroup(group);
        else {
          var dRoles = Object.keys(group.spans);
          for (var d = 0; d < dRoles.length; d++) group.spans[dRoles[d]].remove();
        }
        this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
        mutated = true;
        continue;
      }
      if (group.kind && this.reconcileExtendedMarkers) {
        if (this.reconcileExtendedMarkers(view, group)) mutated = true;
        continue;
      }
      if (owner.classList.contains('mf-fnref')) {
        var fnOpen = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
        var fnClose = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
        if (fnOpen === '[^' && fnClose === ']') continue;
        // Spillover: typing before '[^' or after ']' keeps the footnote intact and pushes prose outside
        if (fnClose === ']' && fnOpen.length > 2 && fnOpen.slice(-2) === '[^') {
          var fnLead = fnOpen.slice(0, -2);
          group.spans.open.textContent = '[^';
          var fnLeadNode = document.createTextNode(fnLead);
          group.spans.open.parentNode.insertBefore(fnLeadNode, group.spans.open);
          var selFnL = global.getSelection();
          if (selFnL) { var rFnL = document.createRange(); rFnL.setStart(fnLeadNode, fnLead.length); rFnL.collapse(true); selFnL.removeAllRanges(); selFnL.addRange(rFnL); }
          mutated = true;
          continue;
        }
        if (fnOpen === '[^' && fnClose.length > 1 && fnClose.charAt(0) === ']') {
          var fnTrail = fnClose.slice(1);
          group.spans.close.textContent = ']';
          var fnTrailNode = document.createTextNode(fnTrail);
          group.spans.close.parentNode.insertBefore(fnTrailNode, group.spans.close.nextSibling);
          var selFnR = global.getSelection();
          if (selFnR) { var rFnR = document.createRange(); rFnR.setStart(fnTrailNode, fnTrail.length); rFnR.collapse(true); selFnR.removeAllRanges(); selFnR.addRange(rFnR); }
          mutated = true;
          continue;
        }
        var fnBody = (owner.textContent || '').replace(/\u200b/g, '');
        var fnOff = fnOpen.length + fnBody.length;
        var selFn = global.getSelection();
        if (selFn && selFn.rangeCount && selFn.isCollapsed) {
          var aNodeFn = selFn.anchorNode;
          if (group.spans.open && group.spans.open.contains(aNodeFn)) {
            var rfO = document.createRange(); rfO.selectNodeContents(group.spans.open); rfO.setEnd(aNodeFn, selFn.anchorOffset);
            fnOff = cleanDelimiterVal(rfO.toString()).length;
          } else if (group.spans.close && group.spans.close.contains(aNodeFn)) {
            var rfC = document.createRange(); rfC.selectNodeContents(group.spans.close); rfC.setEnd(aNodeFn, selFn.anchorOffset);
            fnOff = fnOpen.length + fnBody.length + cleanDelimiterVal(rfC.toString()).length;
          }
        }
        this.unwrapFootnoteRef(owner, fnOff);
        mutated = true;
        continue;
      }
      if (isPairedInlineOwner(owner)) {
        var openTxt = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
        var closeTxt = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
        var decision = classifyPairedDelimiters(owner, openTxt, closeTxt);
        if (decision.unwrap) {
          if (this.trySpillPairedDelimiter(owner, group, openTxt, closeTxt)) {
            mutated = true;
            continue;
          }
          this.unwrapInlineOwner(owner, null);
          mutated = true;
        } else if (decision.convert) {
          this.convertInlineOwner(owner, decision.convert, openTxt, closeTxt);
          mutated = true;
        }
      } else if (owner.tagName === 'A') {
        var aOpenSp = group.spans.open && group.spans.open.isConnected ? group.spans.open : null;
        var aSepSp = group.spans.sep && group.spans.sep.isConnected ? group.spans.sep : null;
        var aUrlSp = group.spans.url && group.spans.url.isConnected ? group.spans.url : null;
        var aCloseSp = group.spans.close && group.spans.close.isConnected ? group.spans.close : null;
        var aOpen = aOpenSp ? cleanDelimiterVal(aOpenSp.textContent) : '';
        var aSep = aSepSp ? cleanDelimiterVal(aSepSp.textContent) : '';
        var aClose = aCloseSp ? cleanDelimiterVal(aCloseSp.textContent) : '';
        var aUrl = aUrlSp ? cleanDelimiterVal(aUrlSp.textContent) : '';
        if (aUrl !== this.linkUrl(owner)) {
          owner.setAttribute('data-mf-url', aUrl);
          owner.setAttribute('href', MF.inline.resolveUrl(aUrl, this.ui.getRenderOpts()));
        }
        // 4-way edge spillover for [text](url) delimiters
        var selL = global.getSelection();
        function setLinkCaret(n, off) {
          if (!selL || !n) return;
          try {
            var rl = document.createRange();
            rl.setStart(n, Math.max(0, Math.min(off, n.nodeType === 3 ? n.nodeValue.length : n.childNodes.length)));
            rl.collapse(true);
            selL.removeAllRanges(); selL.addRange(rl);
          } catch (_) {}
        }
        if (aSep === '](' && aClose === ')' && aOpenSp && aOpen.length > 1) {
          if (aOpen.charAt(aOpen.length - 1) === '[' && aOpen.slice(0, -1).indexOf('[') < 0) {
            var preL = aOpen.slice(0, -1);
            aOpenSp.textContent = '['; owner.setAttribute('data-mf-open', '[');
            var preLTn = document.createTextNode(preL);
            aOpenSp.parentNode.insertBefore(preLTn, aOpenSp);
            setLinkCaret(preLTn, preL.length);
            if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, preL);
            mutated = true; continue;
          }
          if (aOpen.charAt(0) === '[' && aOpen.slice(1).indexOf('[') < 0) {
            var inL = aOpen.slice(1);
            aOpenSp.textContent = '['; owner.setAttribute('data-mf-open', '[');
            var firstLCh = owner.firstChild;
            if (firstLCh && firstLCh.nodeType === 3) {
              firstLCh.nodeValue = inL + firstLCh.nodeValue.replace(/^\u200b+/, '');
              setLinkCaret(firstLCh, inL.length);
            } else {
              var inLTn = document.createTextNode(inL);
              owner.insertBefore(inLTn, firstLCh);
              setLinkCaret(inLTn, inL.length);
            }
            if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, inL);
            mutated = true; continue;
          }
        }
        if (aOpen === '[' && aSep === '](' && aCloseSp && aClose.length > 1) {
          if (aClose.charAt(0) === ')' && aClose.slice(1).indexOf(')') < 0) {
            var postL = aClose.slice(1);
            aCloseSp.textContent = ')'; owner.setAttribute('data-mf-close', ')');
            var postLTn = document.createTextNode(postL);
            aCloseSp.parentNode.insertBefore(postLTn, aCloseSp.nextSibling);
            setLinkCaret(postLTn, postL.length);
            if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, postL);
            mutated = true; continue;
          }
          if (aClose.charAt(aClose.length - 1) === ')' && aClose.slice(0, -1).indexOf(')') < 0 && aUrlSp) {
            var intoUrl = aClose.slice(0, -1);
            aCloseSp.textContent = ')'; owner.setAttribute('data-mf-close', ')');
            aUrl = aUrl + intoUrl;
            aUrlSp.textContent = aUrl;
            owner.setAttribute('data-mf-url', aUrl);
            owner.setAttribute('href', MF.inline.resolveUrl(aUrl, this.ui.getRenderOpts()));
            this.placeCaretInSpan(aUrlSp, aUrl.length);
            mutated = true; continue;
          }
        }
        if (aOpen !== '[' || aSep !== '](' || aClose !== ')') {
          var lIdx = 1, lOff = null;
          function spanOff(sp) {
            if (!sp || !selL || !selL.rangeCount || !sp.contains(selL.anchorNode)) return -1;
            var rr = document.createRange(); rr.selectNodeContents(sp); rr.setEnd(selL.anchorNode, selL.anchorOffset);
            return cleanDelimiterVal(rr.toString()).length;
          }
          var oOffL = spanOff(aOpenSp), sOffL = spanOff(aSepSp), uOffL = spanOff(aUrlSp), cOffL = spanOff(aCloseSp);
          if (oOffL >= 0) { lIdx = 0; lOff = oOffL; }
          else if (sOffL >= 0) { lIdx = 2; lOff = sOffL; }
          else if (uOffL >= 0) { lIdx = 3; lOff = uOffL; }
          else if (cOffL >= 0) { lIdx = 4; lOff = cOffL; }
          var aChildren = Array.prototype.slice.call(owner.childNodes);
          this.unwrapOwnerToRawTokens(owner, [
            { text: aOpen, raw: true },
            { nodes: aChildren },
            { text: aSep, raw: true },
            { text: aUrl, raw: false },
            { text: aClose, raw: true }
          ], lIdx, lOff);
          mutated = true;
        }
      } else if (owner.classList.contains('katex') || owner.classList.contains('mf-math') || owner.classList.contains('mf-math-inline')) {
        var mOpenSp = group.spans.open && group.spans.open.isConnected ? group.spans.open : null;
        var mCloseSp = group.spans.close && group.spans.close.isConnected ? group.spans.close : null;
        var mOpen = mOpenSp ? cleanDelimiterVal(mOpenSp.textContent) : '';
        var mClose = mCloseSp ? cleanDelimiterVal(mCloseSp.textContent) : '';
        var selM = global.getSelection();
        function setMathCaret(n, off) {
          if (!selM || !n) return;
          try {
            var rm = document.createRange();
            rm.setStart(n, Math.max(0, Math.min(off, n.nodeValue.length)));
            rm.collapse(true);
            selM.removeAllRanges(); selM.addRange(rm);
          } catch (_) {}
        }
        // Outer-edge spillover: typing before opening '$' or after closing '$' stays Level-1 prose instead of breaking math!
        if (mClose === '$' && mOpenSp && mOpen.length > 1 && mOpen.charAt(mOpen.length - 1) === '$' && mOpen.slice(0, -1).indexOf('$') < 0) {
          var preM = mOpen.slice(0, -1);
          mOpenSp.textContent = '$'; owner.removeAttribute('data-mf-open');
          var preMTn = document.createTextNode(preM);
          mOpenSp.parentNode.insertBefore(preMTn, mOpenSp);
          setMathCaret(preMTn, preM.length);
          if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, preM);
          mutated = true; continue;
        }
        if (mOpen === '$' && mCloseSp && mClose.length > 1 && mClose.charAt(0) === '$' && mClose.slice(1).indexOf('$') < 0) {
          var postM = mClose.slice(1);
          mCloseSp.textContent = '$'; owner.removeAttribute('data-mf-close');
          var postMTn = document.createTextNode(postM);
          mCloseSp.parentNode.insertBefore(postMTn, mCloseSp.nextSibling);
          setMathCaret(postMTn, postM.length);
          if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, postM);
          mutated = true; continue;
        }
        if (mOpen !== '$' || mClose !== '$') {
          var ann = owner.querySelector && owner.querySelector('annotation[encoding="application/x-tex"]');
          var tex = owner.getAttribute('data-mf-tex') || (ann ? ann.textContent : owner.textContent) || '';
          var mIdx = 2, mOff = mClose.length;
          if (mOpenSp && selM && selM.rangeCount && mOpenSp.contains(selM.anchorNode)) {
            var rMO = document.createRange(); rMO.selectNodeContents(mOpenSp); rMO.setEnd(selM.anchorNode, selM.anchorOffset);
            mIdx = 0; mOff = cleanDelimiterVal(rMO.toString()).length;
          } else if (mCloseSp && selM && selM.rangeCount && mCloseSp.contains(selM.anchorNode)) {
            var rMC = document.createRange(); rMC.selectNodeContents(mCloseSp); rMC.setEnd(selM.anchorNode, selM.anchorOffset);
            mIdx = 2; mOff = cleanDelimiterVal(rMC.toString()).length;
          }
          this.unwrapOwnerToRawTokens(owner, [
            { text: mOpen, raw: true },
            { text: tex, raw: false },
            { text: mClose, raw: true }
          ], mIdx, mOff);
          mutated = true;
        }
      }
    }
    return mutated;
  };

  Editor.prototype.makeDelimiter = function (owner, role, text) {
    var span = document.createElement('span');
    span.className = 'mf-delimiter mf-delimiter-' + role;
    span.contentEditable = 'true';
    span.spellcheck = false;
    span.setAttribute('data-mf-for', owner.getAttribute('data-mf-inline-id'));
    span.setAttribute('data-mf-role', role);
    span.textContent = text;
    return span;
  };

  Editor.prototype.createInlineMarkers = function (owner) {
    if (this.createExtendedMarkers && this.createExtendedMarkers(owner)) return;
    if (!owner.getAttribute('data-mf-inline-id')) owner.setAttribute('data-mf-inline-id', String(this._inlineMarkerId++));
    var tag = owner.tagName;
    var defaults = { open: '**', close: '**' };
    if (owner.classList && owner.classList.contains('mf-fnref')) defaults = { open: '[^', close: ']' };
    else if (tag === 'STRONG' || tag === 'B') defaults = { open: '**', close: '**' };
    else if (tag === 'EM' || tag === 'I') defaults = { open: '*', close: '*' };
    else if (tag === 'U') defaults = { open: '<u>', close: '</u>' };
    else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') defaults = { open: '~~', close: '~~' };
    else if (tag === 'MARK') defaults = { open: '==', close: '==' };
    else if (tag === 'CODE') defaults = { open: '`', close: '`' };
    else if (tag === 'A') defaults = { open: '[', sep: '](', url: this.linkUrl(owner), close: ')' };
    else defaults = { open: '$', close: '$' };
    function value(name) { var current = owner.getAttribute('data-mf-' + name); return current === null ? defaults[name] : current; }
    var group = { owner: owner, spans: {}, defaults: defaults };
    var parent = owner.parentNode;
    group.spans.open = this.makeDelimiter(owner, 'open', value('open'));
    parent.insertBefore(group.spans.open, owner);
    if (tag === 'A') {
      group.spans.sep = this.makeDelimiter(owner, 'sep', value('sep'));
      group.spans.url = this.makeDelimiter(owner, 'url', value('url'));
      group.spans.close = this.makeDelimiter(owner, 'close', value('close'));
      parent.insertBefore(group.spans.sep, owner.nextSibling);
      parent.insertBefore(group.spans.url, group.spans.sep.nextSibling);
      parent.insertBefore(group.spans.close, group.spans.url.nextSibling);
    } else {
      group.spans.close = this.makeDelimiter(owner, 'close', value('close'));
      parent.insertBefore(group.spans.close, owner.nextSibling);
    }
    owner.classList.add('mf-has-markers');
    this._inlineMarkerGroups.push(group);
    this.syncMarkerState();
  };

  Editor.prototype.updateInlineMarkers = function (view, marked) {
    var groups = this._inlineMarkerGroups || [];
    this.syncMarkerState();
    var keep = [];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      var retain = view && view.contentEditable === 'true' && marked.indexOf(group.owner) >= 0;
      if (retain) { keep.push(group); continue; }
      if (this.removeMarkerGroup) this.removeMarkerGroup(group);
      else {
        var roles = Object.keys(group.spans);
        for (var j = 0; j < roles.length; j++) group.spans[roles[j]].remove();
        group.owner.classList.remove('mf-has-markers');
      }
      if (!this.mouseSelecting && group.owner.isConnected && group.owner.classList.contains('mf-fnref')) {
        var curOpen = group.owner.getAttribute('data-mf-open');
        var curClose = group.owner.getAttribute('data-mf-close');
        var openVal = curOpen === null ? '[^' : curOpen;
        var closeVal = curClose === null ? ']' : curClose;
        var curBody = (group.owner.textContent || '').replace(/\u200b/g, '');
        if (openVal !== '[^' || closeVal !== ']' || !curBody || /[\s\]]/.test(curBody)) {
          var fnParent = group.owner.parentNode;
          if (Editor._internal && Editor._internal.buildUnwrappedFootnoteNodes) {
            var fnNodes = Editor._internal.buildUnwrappedFootnoteNodes(openVal, curBody, closeVal);
            var fnFrag = document.createDocumentFragment();
            for (var fi = 0; fi < fnNodes.length; fi++) fnFrag.appendChild(fnNodes[fi]);
            fnParent.replaceChild(fnFrag, group.owner);
            if (Editor._internal.mergeAdjacentRawDelims) Editor._internal.mergeAdjacentRawDelims(fnParent);
          } else {
            group.owner.replaceWith(document.createTextNode(openVal + curBody + closeVal));
          }
        } else {
          this.syncFootnoteRef(group.owner);
          group.owner.removeAttribute('data-mf-open');
          group.owner.removeAttribute('data-mf-close');
        }
      } else if (!this.mouseSelecting && group.owner.isConnected && group.kind === 'rawHtml') {
        if (group.owner.getAttribute('data-mf-raw-close') === '</' + group.owner.tagName.toLowerCase() + '>') {
          group.owner.removeAttribute('data-mf-raw-close');
        }
      } else if (!this.mouseSelecting && group.owner.isConnected && group.kind === 'angle') {
        if (group.owner.getAttribute('data-mf-open') === '<') group.owner.removeAttribute('data-mf-open');
        if (group.owner.getAttribute('data-mf-close') === '>') group.owner.removeAttribute('data-mf-close');
      } else if (!this.mouseSelecting && group.owner.isConnected && group.kind === 'refLink') {
        if (group.owner.getAttribute('data-mf-open') === group.defaults.open) group.owner.removeAttribute('data-mf-open');
        if (group.owner.getAttribute('data-mf-sep') === group.defaults.sep) group.owner.removeAttribute('data-mf-sep');
        if (group.owner.getAttribute('data-mf-close') === group.defaults.close) group.owner.removeAttribute('data-mf-close');
      } else if (!this.mouseSelecting && group.owner.isConnected && isPairedInlineOwner(group.owner)) {
        var pDef = inlineDefaultDelimiters(group.owner);
        var pOpenAttr = group.owner.getAttribute('data-mf-open');
        var pCloseAttr = group.owner.getAttribute('data-mf-close');
        var pOpen = pOpenAttr === null ? pDef.open : cleanDelimiterVal(pOpenAttr);
        var pClose = pCloseAttr === null ? pDef.close : cleanDelimiterVal(pCloseAttr);
        var pDecision = classifyPairedDelimiters(group.owner, pOpen, pClose);
        if (pDecision.unwrap) {
          this.unwrapInlineOwner(group.owner, null, { noCaret: true, quiet: true, openTxt: pOpen, closeTxt: pClose });
        } else if (pDecision.convert) {
          this.convertInlineOwner(group.owner, pDecision.convert, pOpen, pClose);
        } else if (pOpen === pDef.open && pClose === pDef.close) {
          group.owner.removeAttribute('data-mf-open');
          group.owner.removeAttribute('data-mf-close');
        }
      }
    }
    this._inlineMarkerGroups = keep;
    var sweepRoot = view || this.activeView();
    if (sweepRoot && sweepRoot.isConnected) {
      var liveSpans = new Set();
      for (var ls = 0; ls < keep.length; ls++) {
        var kg = keep[ls];
        if (kg.bar) liveSpans.add(kg.bar);
        var kRoles = Object.keys(kg.spans);
        for (var kr = 0; kr < kRoles.length; kr++) liveSpans.add(kg.spans[kRoles[kr]]);
      }
      var allDelims = sweepRoot.querySelectorAll('.mf-delimiter');
      for (var ad = 0; ad < allDelims.length; ad++) {
        if (!liveSpans.has(allDelims[ad])) allDelims[ad].remove();
      }
    }
    if (!view || view.contentEditable !== 'true') return;
    for (var k = 0; k < marked.length; k++) {
      var owner = marked[k];
      var exists = keep.some(function (group) { return group.owner === owner; });
      if (!exists) this.createInlineMarkers(owner);
    }
  };

  function tableSelection(editor, sel, idx) {
    if (idx < 0 || !sel?.rangeCount) return false;
    if (editor.doc.getBlock(idx)?.type === 'table') return true;
    // A quote or list may itself contain a table.
    const node = sel.getRangeAt(0).commonAncestorContainer;
    return !!(node.nodeType === 1 ? node : node.parentElement)?.closest('table.mf-table');
  }

  Editor.prototype.updateContext = function () {
    var formats = {};
    var previousIdx = this._marked && this._marked.length ? this.blockIndexFrom(this._marked[0]) : -1;
    if (this._marked) {
      for (var m = 0; m < this._marked.length; m++) this._marked[m].classList.remove('mf-inline-context');
    }
    if (previousIdx >= 0) this.viewport.invalidate(previousIdx);
    this._marked = [];
    if (this.editing >= 0 && !this.rich) {
      var rawBlock = this.doc.getBlock(this.editing);
      if (rawBlock && rawBlock.type === 'code') formats.codeblock = true;
      if (rawBlock && rawBlock.type === 'math') formats.mathblock = true;
      this.updateInlineMarkers(null, []);
      this.ui.updateFormatButtons(formats);
      return;
    }
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) { this.updateInlineMarkers(null, []); this.ui.updateFormatButtons(formats); return; }
    var node = sel.anchorNode;
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    var view = el && el.closest ? el.closest('.mf-view') : null;
    if (!view || !this.viewport.getContent().contains(view)) { this.updateInlineMarkers(null, []); this.ui.updateFormatButtons(formats); return; }

    var marked = this._marked;
    function walk(start) {
      var current = start;
      while (current && current !== view) {
        var tag = current.tagName;
        if (!tag) break;
        var inline = false;
        if (current.classList.contains('mf-escape')) { inline = true; }
        else if (current.classList.contains('mf-entity') && !current.classList.contains('mf-entity-zw')) { inline = true; }
        else if (current.classList.contains('mf-fnref')) { formats.footnote = true; inline = true; }
        else if (tag === 'STRONG' || tag === 'B') { formats.bold = true; inline = true; }
        else if (tag === 'EM' || tag === 'I') { formats.italic = true; inline = true; }
        else if (tag === 'U') { formats.underline = true; inline = true; }
        else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') { formats.strike = true; inline = true; }
        else if (tag === 'MARK') { formats.mark = true; inline = true; }
        else if (tag === 'CODE' && !(current.parentElement && current.parentElement.tagName === 'PRE')) { formats.code = true; inline = true; }
        else if (tag === 'A' && !current.closest('.mf-fnref')) {
          formats.link = true;
          inline = current.getAttribute('data-mf-autolink') !== 'bare';
        }
        else if (current.classList.contains('katex') || current.classList.contains('mf-math') || current.classList.contains('mf-math-inline')) { formats.mathblock = true; inline = true; }
        else if (current.hasAttribute && current.hasAttribute('data-mf-raw-open') && !current.closest('.mf-html, .mf-refdef')) { inline = true; }
        if (/^H[1-6]$/.test(tag)) {
          formats[tag.toLowerCase()] = true;
          inline = true;
          if (current.classList.contains('mf-h-empty')) {
            var hBodyCheck = current.cloneNode(true);
            hBodyCheck.querySelectorAll('.mf-delimiter').forEach(function (d) { d.remove(); });
            if (cleanBoundary(hBodyCheck.textContent).length > 0) current.classList.remove('mf-h-empty');
          }
        }
        else if (tag === 'P') formats.paragraph = true;
        else if (tag === 'LI' && current.classList.contains('mf-li-task')) formats.tasklist = true;
        else if (tag === 'UL') formats.list = true;
        else if (tag === 'OL') formats.olist = true;
        else if (tag === 'BLOCKQUOTE') formats.quote = true;
        else if (tag === 'PRE') formats.codeblock = true;
        else if (tag === 'TABLE') formats.table = true;
        else if (tag === 'IMG' && (current.classList.contains('mf-img') || current.hasAttribute('data-mf-raw-html')) && !current.closest('.mf-refdef, .mf-html')) { formats.image = true; inline = true; }
        if (inline && marked.indexOf(current) < 0) marked.push(current);
        current = current.parentElement;
      }
    }
    walk(el);
    var delimiter = el && el.closest ? el.closest('.mf-delimiter') : null;
    if (delimiter) {
      var owner = view.querySelector('[data-mf-inline-id="' + delimiter.getAttribute('data-mf-for') + '"]');
      if (owner) walk(owner);
    }
    function walkBoundarySibling(sibling) {
      if (!sibling || sibling.nodeType !== 1) return;
      if (sibling.classList.contains('mf-delimiter')) {
        var owner2 = view.querySelector('[data-mf-inline-id="' + sibling.getAttribute('data-mf-for') + '"]');
        if (owner2) walk(owner2);
      } else if (sibling.hasAttribute('data-mf-raw-open') || sibling.hasAttribute('data-mf-raw-html') ||
          /^(STRONG|B|EM|I|U|DEL|S|STRIKE|MARK|CODE|A|SPAN|IMG|SUP)$/.test(sibling.tagName)) walk(sibling);
    }
    if (node && node.nodeType === 1 && (el === view || /^(P|DIV|H[1-6]|LI|TD|TH|BLOCKQUOTE)$/.test(el.tagName))) {
      var children = el.childNodes;
      walkBoundarySibling(children[sel.anchorOffset - 1]);
      walkBoundarySibling(children[sel.anchorOffset]);
    }
    if (node && node.nodeType === 3) {
      if (node.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '') === '') walkBoundarySibling(node.previousSibling);
      if (node.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '') === '') walkBoundarySibling(node.nextSibling);
    }
    if (this.mouseSelecting && !sel.isCollapsed) this.suppressMarkers = true;
    this.updateInlineMarkers(this.suppressMarkers ? null : view, marked);
    for (var i = 0; i < marked.length; i++) {
      if (!/^H[1-6]$/.test(marked[i].tagName)) marked[i].classList.add('mf-inline-context');
    }
    if (this.syncExpandedComments) this.syncExpandedComments(view, sel);
    var contextIdx = this.blockIndexFrom(view);
    if (contextIdx >= 0) this.viewport.invalidate(contextIdx);
    formats.inTable = tableSelection(this, sel, contextIdx) && !this.hasMultiBlockDocSelection() &&
      view.contains(sel.focusNode);
    this.ui.updateFormatButtons(formats);
    this.ui.updateFloatingBar(sel, view, formats);
  };

  /* ====================================================================== *
   * Clicks, Footnote jumps, Task checkboxes, Table toolbar actions
   * ====================================================================== */
  Editor.prototype.onClick = function (e) {
    var refEdit = e.target.closest('[data-refdef-edit]');
    if (refEdit) {
      var refIdx = this.blockIndexFrom(refEdit);
      if (refIdx >= 0) {
        if (this.editing === refIdx) this.commit(false);
        this.enter(refIdx, { atStart: true });
      }
      return;
    }

    var refToggle = e.target.closest('.mf-refdef-toggle');
    if (refToggle) {
      var toggleCard = refToggle.closest('.mf-refdef-data');
      if (toggleCard && this.collapseRefDef) {
        e.preventDefault(); e.stopPropagation();
        this.collapseRefDef(toggleCard);
      }
      return;
    }

    var refChip = e.target.closest('.mf-refdef-chip');
    if (refChip) {
      var chipCard = refChip.closest('.mf-refdef-data');
      if (chipCard && this.expandRefDef) {
        e.preventDefault(); e.stopPropagation();
        var chipIdx = this.blockIndexFrom(chipCard);
        if (this.editing >= 0 && this.editing !== chipIdx) this.commit(false);
        this.expandRefDef(chipCard);
      }
      return;
    }

    var refSyntax = e.target.closest('.mf-refdef-syntax');
    if (refSyntax) {
      var synIdx = this.blockIndexFrom(refSyntax);
      if (synIdx >= 0 && synIdx !== this.editing) {
        var synRange = null;
        if (document.caretRangeFromPoint) synRange = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (!synRange) synRange = this.currentRange();
        this.enter(synIdx, { refdefInline: true, range: synRange });
      }
      return;
    }

    var summary = e.target.closest('.mf-frontmatter > summary');
    if (summary) {
      this.hideCommentTip();
      var fIdx = this.blockIndexFrom(summary);
      if (fIdx >= 0) {
        var self = this;
        setTimeout(function () {
          if (summary.isConnected) self.viewport.invalidate(self.blockIndexFrom(summary));
        }, 20);
      }
      return;
    }
    if (e.target.closest('.mf-refdef-data')) return;
    if (e.target.closest('.mf-refdef-url')) { e.preventDefault(); return; }

    var copy = e.target.closest('[data-copy]');
    if (copy) {
      var wrap = copy.closest('.mf-code-wrap,.mf-code-editor');
      var code = wrap && (wrap.querySelector('.mf-code-area') || wrap.querySelector('pre code'));
      if (code) {
        var txt = code.value !== undefined ? code.value : code.textContent;
        var done = function () { copy.textContent = '已复制'; setTimeout(function () { copy.textContent = '复制'; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, done);
        else {
          var ta = document.createElement('textarea');
          ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch (err) {}
          ta.remove(); done();
        }
      }
      e.preventDefault(); e.stopPropagation();
      return;
    }

    var tblBtn = e.target.closest('[data-tbl-act]');
    if (tblBtn) {
      e.preventDefault(); e.stopPropagation();
      this.handleTableAction(tblBtn.getAttribute('data-tbl-act'), tblBtn.closest('.mf-table-wrap'));
      return;
    }

    if (isShiftSelection(e) || this._shiftClicked) {
      if (e.target.closest('a')) e.preventDefault();
      return;
    }

    var fnBack = e.target.closest('a.mf-fn-back');
    if (fnBack) {
      var backHash = fnBack.getAttribute('href') || '';
      if (backHash.charAt(0) === '#') {
        e.preventDefault(); e.stopPropagation();
        this.viewport.scrollToAnchor(backHash.slice(1));
        return;
      }
    }

    var fnRef = e.target.closest('.mf-fnref');
    if (fnRef) {
      e.preventDefault(); e.stopPropagation();
      if (this.dragged) return;
      if (e.ctrlKey || e.metaKey) {
        var targetFnId = this.getFootnoteId(fnRef);
        if (!targetFnId) return;
        if (this.isEditing() && !this.commit(false)) return;
        if (!this.viewport.scrollToAnchor('fn-' + targetFnId)) {
          this.ui.toast('未找到对应的脚注定义 [^' + targetFnId + ']');
        }
        return;
      }
      var fnBlockIdx = this.blockIndexFrom(fnRef);
      if (fnBlockIdx < 0) return;
      this.lastIndex = fnBlockIdx;
      var fnBlockEl = this.viewport.getMountedElement(fnBlockIdx);
      var fnOrdinal = fnBlockEl ? Array.prototype.indexOf.call(fnBlockEl.querySelectorAll('.mf-fnref'), fnRef) : -1;
      var alreadyEditing = fnBlockIdx === this.editing;
      if (!alreadyEditing) {
        this.enter(fnBlockIdx, { focus: false });
      }
      if (this.editing < 0 || !this.rich) return;
      var activeFnView = this.activeView();
      if (!activeFnView) return;
      var liveFnRef = fnRef.isConnected && activeFnView.contains(fnRef)
        ? fnRef
        : (fnOrdinal >= 0 ? activeFnView.querySelectorAll('.mf-fnref')[fnOrdinal] : null);
      if (!liveFnRef) return;
      var curSel = global.getSelection();
      var alreadyInside = !!(alreadyEditing && curSel && curSel.rangeCount && curSel.isCollapsed &&
        liveFnRef.contains(curSel.anchorNode) && liveFnRef.classList.contains('mf-has-markers'));
      if (alreadyInside) {
        try { activeFnView.focus({ preventScroll: true }); } catch (_) { activeFnView.focus(); }
        this.updateContext();
      } else {
        this.focusFootnoteRef(liveFnRef, { x: e.clientX, y: e.clientY });
      }
      return;
    }

    var task = e.target.closest('.mf-task');
    if (task) {
      var ti = this.blockIndexFrom(task);
      if (ti >= 0) this.toggleTask(ti, task);
      e.preventDefault();
      return;
    }

    var commentToggle = e.target.closest('.mf-comment-toggle');
    if (commentToggle) {
      var toggleComment = commentToggle.closest('.mf-comment');
      if (toggleComment && this.collapseComment) {
        e.preventDefault(); e.stopPropagation();
        this.collapseComment(toggleComment, { placeCaretAfter: true });
      }
      return;
    }

    var collapsedComment = e.target.closest('.mf-comment:not(.mf-comment-expanded)');
    if (collapsedComment && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (this.dragged || this.hasDocSelection()) return;
      var commBlockIdx = this.blockIndexFrom(collapsedComment);
      if (commBlockIdx >= 0 && this.expandComment) {
        e.preventDefault(); e.stopPropagation();
        this.lastIndex = commBlockIdx;
        var origCommEl = this.viewport.getMountedElement(commBlockIdx);
        var commOrdinal = origCommEl ? Array.prototype.indexOf.call(origCommEl.querySelectorAll('.mf-comment'), collapsedComment) : -1;
        if (commBlockIdx !== this.editing) this.enter(commBlockIdx, { focus: false });
        if (this.editing === commBlockIdx && this.rich) {
          var activeCommView = this.activeView();
          var liveComm = collapsedComment.isConnected && activeCommView && activeCommView.contains(collapsedComment)
            ? collapsedComment
            : (activeCommView && commOrdinal >= 0 ? activeCommView.querySelectorAll('.mf-comment')[commOrdinal] : null);
          if (liveComm) this.expandComment(liveComm, { focus: true });
        }
        return;
      }
    }

    var idx = this.blockIndexFrom(e.target);
    if (idx < 0) return;
    this.lastIndex = idx;
    if (this.dragged || this.hasDocSelection()) return;

    var specialRange = null;
    var clickedImg = e.target.closest('.mf-view img.mf-img, .mf-view img[data-mf-raw-html]');
    if (clickedImg && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.target.closest('.mf-refdef, .mf-html')) {
      if (idx === this.editing || this.ui.getSettings().clickMode === 'single') {
        e.preventDefault();
        var origImgView = clickedImg.closest('.mf-view');
        var imgSelQuery = 'img.mf-img, img[data-mf-raw-html]';
        var imgOrdinal = origImgView ? Array.prototype.indexOf.call(origImgView.querySelectorAll(imgSelQuery), clickedImg) : -1;
        if (idx !== this.editing) this.enter(idx, { focus: false });
        var imgView = this.activeView();
        if (imgView && this.rich) {
          var liveImg = clickedImg.isConnected && imgView.contains(clickedImg)
            ? clickedImg : (imgOrdinal >= 0 ? imgView.querySelectorAll(imgSelQuery)[imgOrdinal] : imgView.querySelector(imgSelQuery));
          if (liveImg && liveImg.parentNode) {
            try { imgView.focus({ preventScroll: true }); } catch (_) { imgView.focus(); }
            var imgIdx = Array.prototype.indexOf.call(liveImg.parentNode.childNodes, liveImg);
            var imgR = document.createRange();
            imgR.setStart(liveImg.parentNode, imgIdx + 1);
            imgR.collapse(true);
            var imgSel = global.getSelection();
            imgSel.removeAllRanges(); imgSel.addRange(imgR);
            this.updateContext();
          }
        }
        return;
      }
    }
    var math = e.target.closest('.mf-view .katex, .mf-view .mf-math');
    if (math && !e.target.closest('.mf-math-block')) {
      e.preventDefault();
      specialRange = document.createRange();
      specialRange.selectNodeContents(math);
      var mathSel = global.getSelection(); mathSel.removeAllRanges(); mathSel.addRange(specialRange);
    }
    var link = e.target.closest('a');
    if (link && (e.ctrlKey || e.metaKey)) { e.preventDefault(); return; }
    if (link) e.preventDefault();

    if (this.ui.getSettings().clickMode === 'single') {
      if (idx === this.editing) return;
      var range = specialRange;
      if (!range && document.caretRangeFromPoint) range = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (!range) range = this.currentRange();
      this.enter(idx, { range: range });
    }
    var sel = global.getSelection();
    if (sel && sel.anchorNode) {
      var anchor = this.docPointFromDom(sel.anchorNode, sel.anchorOffset);
      if (anchor && anchor.blockIdx === idx) this._selAnchor = anchor;
    }
  };

  Editor.prototype.showCommentTip = function (target) {
    var tip = this._commentTip;
    if (!tip || !target || !target.isConnected) return;
    var idText = 'HTML 注释';
    var actText = '点击展开';
    var isRefdef = false;
    var anchorTarget = target;
    if (target.classList.contains('mf-refdef-chip')) {
      isRefdef = true;
      idText = 'Base64 图片';
      actText = '点击展开';
    } else if (target.classList.contains('mf-refdef-toggle')) {
      isRefdef = true;
      idText = 'Base64 图片';
      actText = '点击收起';
    } else if (target.classList.contains('mf-comment-toggle')) {
      actText = '点击收起';
    } else {
      var isEmpty = target.getAttribute('data-mf-comment-empty') === '1';
      var lines = parseInt(target.getAttribute('data-mf-comment-lines') || '1', 10);
      if (isEmpty) idText = '空 HTML 注释';
      else if (lines > 1) idText = 'HTML 注释（' + lines + ' 行）';
    }
    tip.classList.toggle('mf-comment-tip-refdef', isRefdef);
    tip.textContent = '';
    var idSp = document.createElement('span');
    idSp.className = 'mf-comment-tip-id';
    idSp.textContent = idText;
    var sepSp = document.createElement('span');
    sepSp.className = 'mf-comment-tip-sep';
    sepSp.textContent = '·';
    var actSp = document.createElement('span');
    actSp.className = 'mf-comment-tip-act';
    actSp.textContent = actText;
    tip.appendChild(idSp);
    tip.appendChild(sepSp);
    tip.appendChild(actSp);

    var rect = anchorTarget.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { this.hideCommentTip(); return; }
    var gap = 8;
    var vw = global.innerWidth || document.documentElement.clientWidth || 1000;
    var vh = global.innerHeight || document.documentElement.clientHeight || 700;
    var tipW = tip.offsetWidth || 120;
    var tipH = tip.offsetHeight || 24;
    var flipLeft = false;
    var left = rect.right + gap;
    var top = rect.top + rect.height / 2;
    if (left + tipW > vw - 12) {
      left = rect.left - gap - tipW;
      flipLeft = true;
    }
    if (left < 12) {
      flipLeft = false;
      left = Math.max(12, Math.min(vw - tipW - 12, rect.left));
      top = Math.max(12 + tipH / 2, rect.top - gap - tipH / 2);
    } else {
      top = Math.max(12 + tipH / 2, Math.min(vh - 12 - tipH / 2, top));
    }
    tip.classList.toggle('flip-left', flipLeft);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    tip.setAttribute('aria-hidden', 'false');
    tip.classList.add('show');
    this._commentTipTarget = target;
  };

  Editor.prototype.hideCommentTip = function () {
    var tip = this._commentTip;
    this._commentTipTarget = null;
    if (!tip) return;
    tip.classList.remove('show', 'flip-left', 'mf-comment-tip-refdef');
    tip.setAttribute('aria-hidden', 'true');
  };

  Editor.prototype.editInlineMath = async function (mathEl) {
    var idx = this.blockIndexFrom(mathEl);
    if (idx < 0) return;
    if (idx !== this.editing) this.enter(idx);
    var ann = mathEl.querySelector && mathEl.querySelector('annotation[encoding="application/x-tex"]');
    var currentTex = mathEl.getAttribute('data-mf-tex') || (ann ? ann.textContent : mathEl.textContent) || '';
    var nextTex = await this.ui.promptInput({
      title: '编辑行内公式',
      message: '输入 LaTeX 公式（无需输入外侧 $）：',
      value: currentTex.trim(),
      placeholder: '例如 E = mc^2'
    });
    if (nextTex === null) return;
    var trimmed = nextTex.trim();
    var view = this.activeView();
    this.syncRichHistoryCaret(view);
    if (!trimmed) {
      mathEl.remove();
    } else if (global.katex && this.ui.getSettings().math !== false) {
      var temp = document.createElement('span');
      temp.innerHTML = global.katex.renderToString(trimmed, { throwOnError: false, displayMode: false });
      var rendered = temp.firstElementChild || temp;
      rendered.contentEditable = 'false';
      rendered.setAttribute('data-mf-tex', trimmed);
      mathEl.replaceWith(rendered);
    } else {
      mathEl.textContent = trimmed;
      mathEl.setAttribute('data-mf-tex', trimmed);
    }
    if (view) { this.markChanged(); view.focus({ preventScroll: true }); }
  };

  Editor.prototype.toggleTask = function (idx, checkbox) {
    var block = this.doc.getBlock(idx);
    if (!block) return;
    var checked = checkbox.checked;
    if (idx === this.editing && this.rich && (this.changed || !checkbox.hasAttribute('data-task-at'))) {
      // Serialize the checkbox in the draft DOM, where its item may have moved
      // or may have been inserted since the source offsets were assigned.
      this.markChanged();
      this.commit(false);
      return;
    }
    var marker = checkbox.getAttribute('data-task-at');
    if (marker === null) return;
    var at = Number(marker);
    var raw = this.doc.getBlockText(block);
    if (this.editing >= 0) {
      if (!this.commit(false)) return;
      idx = this.doc.indexOfId(block.id);
      var target = this.doc.getBlock(idx);
      if (!target || this.doc.getBlockText(target) !== raw) return;
    }
    if (!/^\[[ xX]\][ \t]/.test(raw.slice(at - 1, at + 3))) return;
    this.doc.applyEdit(idx, raw.slice(0, at) + (checked ? 'x' : ' ') + raw.slice(at + 1));
  };

  Editor.prototype.isRichBlock = function (b) {
    return this.ui.getMode() !== 'source' && b && (!RAW_TYPES[b.type] || (b.type === 'html' && !!b.isComment)) && b.type !== 'blank';
  };

  Editor.prototype.restoreRange = function (view, range) {
    if (!range || !view.contains(range.commonAncestorContainer)) return false;
    if (range.collapsed && range.startContainer.nodeType === 1 && range.startOffset === 0) {
      if (range.startContainer.tagName === 'P') {
        var qMarker = range.startContainer.querySelector(':scope > .mf-quote-marker');
        if (qMarker && range.startContainer.firstChild === qMarker) {
          this.placeCaretInQuoteParagraph(range.startContainer, true);
          return true;
        }
      } else if (/^H[1-6]$/.test(range.startContainer.tagName)) {
        var hMarker = range.startContainer.querySelector(':scope > .mf-delimiter-heading');
        if (hMarker && range.startContainer.firstChild === hMarker) {
          var nextBody = hMarker.nextSibling;
          var hr = document.createRange();
          if (nextBody && nextBody.nodeType === 3) hr.setStart(nextBody, 0);
          else hr.setStart(range.startContainer, 1);
          hr.collapse(true);
          var hSel = global.getSelection();
          hSel.removeAllRanges(); hSel.addRange(hr);
          return true;
        }
      }
    }
    var sel = global.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    return true;
  };

  Editor.prototype.placeCaret = function (view, atStart) {
    var target = view;
    if (view.children.length) {
      target = atStart ? view.firstElementChild : view.lastElementChild;
      if (target.classList.contains('mf-footnote-def')) {
        var noteBody = target.querySelector(':scope > .mf-fn-body');
        if (noteBody && noteBody.children.length) target = atStart ? noteBody.firstElementChild : noteBody.lastElementChild;
      }
      if (target.classList.contains('mf-table-wrap')) {
        var cells = target.querySelectorAll('th,td');
        if (cells.length) target = atStart ? cells[0] : cells[cells.length - 1];
      } else if (target.tagName === 'UL' || target.tagName === 'OL') {
        var items = target.querySelectorAll(':scope > li');
        if (items.length) {
          target = atStart ? items[0] : items[items.length - 1];
          var innerP = target.querySelector(':scope > p');
          if (innerP) target = innerP;
        }
      } else if (target.tagName === 'BLOCKQUOTE' && target.children.length) {
        while (target.tagName === 'BLOCKQUOTE' && target.children.length) {
          target = atStart ? target.firstElementChild : target.lastElementChild;
        }
      }
    }
    if (target.tagName === 'HR') {
      var afterP = document.createElement('p');
      afterP.className = 'mf-p';
      view.appendChild(afterP);
      target = afterP;
    }
    // For empty targets (e.g. <p class="mf-p"><br></p>), always place the caret BEFORE
    // the placeholder <br> so navigating via ArrowUp never turns a single empty line
    // into a two-line <p><br>\u200b</p> trap.
    var probeTarget = target.cloneNode(true);
    var probeIgnore = probeTarget.querySelectorAll('.mf-quote-marker, .mf-delimiter, .mf-table-tools, .mf-fn-label, .mf-fn-back');
    for (var pi = 0; pi < probeIgnore.length; pi++) probeIgnore[pi].remove();
    var isEmptyTarget = !probeTarget.querySelector('img,input,svg,math,.katex,.mf-fnref,.mf-entity,.mf-comment') &&
      cleanBoundary(probeTarget.textContent).length === 0;
    if (isEmptyTarget) {
      var trailingBr = null;
      var child = target.firstChild;
      while (child) {
        var nextChild = child.nextSibling;
        if (child.nodeType === 3 && child.nodeValue.replace(/\u200b/g, '') === '') {
          child.remove();
        } else if (child.nodeType === 1 && child.tagName === 'BR') {
          if (!trailingBr) trailingBr = child;
          else child.remove();
        }
        child = nextChild;
      }
      if (!trailingBr) {
        trailingBr = document.createElement('br');
        target.appendChild(trailingBr);
      }
      var emptyMarker = document.createTextNode('\u200b');
      target.insertBefore(emptyMarker, trailingBr);
      var emptyRange = document.createRange();
      emptyRange.setStart(emptyMarker, 0);
      emptyRange.collapse(true);
      var emptySel = global.getSelection();
      emptySel.removeAllRanges(); emptySel.addRange(emptyRange);
      return;
    }
    var insertBeforeNode = atStart ? target.firstChild : null;
    while (atStart && insertBeforeNode && insertBeforeNode.nodeType === 1 &&
        (insertBeforeNode.classList.contains('mf-quote-marker') || insertBeforeNode.classList.contains('mf-task') ||
         insertBeforeNode.classList.contains('mf-fn-label') || insertBeforeNode.classList.contains('mf-delimiter'))) {
      insertBeforeNode = insertBeforeNode.nextSibling;
    }
    if (!atStart && target.lastChild && target.lastChild.nodeType === 1 && target.lastChild.tagName === 'BR') {
      insertBeforeNode = target.lastChild;
    }
    var marker = document.createTextNode('\u200b');
    target.insertBefore(marker, insertBeforeNode);
    var range = document.createRange();
    range.setStart(marker, atStart ? 0 : 1);
    range.collapse(true);
    var sel = global.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
  };

  var EMBEDDED_CONTENT_SELECTOR = 'img,input,svg,math,.katex,.mf-fnref,.mf-comment';

  function isQuoteParagraphEmpty(p) {
    var probe = p.cloneNode(true);
    var mNodes = probe.querySelectorAll('.mf-quote-marker, .mf-delimiter');
    for (var i = 0; i < mNodes.length; i++) {
      if (mNodes[i].classList.contains('mf-quote-marker')) MF.removeQuoteMarker(mNodes[i]);
      else mNodes[i].remove();
    }
    return cleanBoundary(probe.textContent).length === 0 && !probe.querySelector(EMBEDDED_CONTENT_SELECTOR);
  }

  function createQuoteMarker(text) {
    var marker = document.createElement('span');
    marker.className = 'mf-quote-marker';
    marker.contentEditable = 'true';
    marker.spellcheck = false;
    marker.textContent = text;
    return marker;
  }

  Editor.prototype.placeCaretInQuoteParagraph = function (p, atStart) {
    if (!p) return;
    var marker = p.querySelector(':scope > .mf-quote-marker');
    var sel = global.getSelection();
    if (isQuoteParagraphEmpty(p)) {
      var br = null;
      var cur = p.firstChild;
      while (cur) {
        var next = cur.nextSibling;
        if (cur !== marker) {
          if (cur.nodeType === 3 && cur.nodeValue.replace(/\u200b/g, '') === '') cur.remove();
          else if (cur.nodeType === 1 && cur.tagName === 'BR') { if (!br) br = cur; else cur.remove(); }
        }
        cur = next;
      }
      if (!br) { br = document.createElement('br'); p.appendChild(br); }
      var zw = document.createTextNode('\u200b');
      p.insertBefore(zw, br);
      var r0 = document.createRange();
      r0.setStart(zw, 1);
      r0.collapse(true);
      if (sel) { sel.removeAllRanges(); sel.addRange(r0); }
      return;
    }
    var ref = marker ? marker.nextSibling : p.firstChild;
    var r = document.createRange();
    if (atStart) {
      if (ref && ref.nodeType === 3) {
        r.setStart(ref, 0);
      } else {
        var leadZw = document.createTextNode('\u200b');
        p.insertBefore(leadZw, ref);
        r.setStart(leadZw, 1);
      }
    } else {
      var tail = p.lastChild;
      if (tail && tail.nodeType === 3) {
        r.setStart(tail, tail.nodeValue.length);
      } else {
        var endZw = document.createTextNode('\u200b');
        p.insertBefore(endZw, (tail && tail.nodeType === 1 && tail.tagName === 'BR') ? tail : null);
        r.setStart(endZw, 1);
      }
    }
    r.collapse(true);
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
  };

  Editor.prototype.prepareQuoteMarkers = function (view) {
    var paragraphs = view.querySelectorAll('blockquote > p');
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i];
      var marker = p.querySelector(':scope > .mf-quote-marker');
      if (marker) { marker.contentEditable = 'true'; continue; }
      var depth = 0, parent = p.parentElement;
      while (parent && parent.tagName === 'BLOCKQUOTE') { depth++; parent = parent.parentElement; }
      p.insertBefore(createQuoteMarker(new Array(depth + 1).join('> ')), p.firstChild);
    }
  };


  /* ====================================================================== *
   * Shared Internal Helpers (exposed to editor-* submodules via _internal)
   * ====================================================================== */
  function sanitizeFootnoteId(text) {
    return String(text || '').replace(/[\u200b\u00a0\s\]]+/g, '');
  }

  function rawBody(raw) {
    return raw.replace(/(?:\r\n|\r|\n)$/, '').replace(/\r\n?/g, '\n');
  }

  function restoreRawSeparators(raw, value) {
    var originalBody = rawBody(raw);
    if (value === originalBody) return raw;
    var terminal = (raw.match(/(?:\r\n|\r|\n)$/) || [''])[0];
    var separators = raw.slice(0, raw.length - terminal.length).match(/\r\n|\r|\n/g) || [];
    var fallback = separators[0] || terminal || '\n';
    if (separators.every(function (s) { return s === fallback; })) {
      return value.replace(/\n/g, fallback) + terminal;
    }

    // Keep separators with matching lines even when a draft inserts or removes lines.
    var before = originalBody.split('\n'), after = value.split('\n');
    var endings = new Array(after.length - 1).fill(fallback);
    var first = 0, oldEnd = before.length, newEnd = after.length;
    function keepEnding(oldLine, newLine) {
      if (newLine < endings.length && oldLine < separators.length) endings[newLine] = separators[oldLine];
    }
    while (first < oldEnd && first < newEnd && before[first] === after[first]) {
      keepEnding(first, first);
      first++;
    }
    while (oldEnd > first && newEnd > first && before[oldEnd - 1] === after[newEnd - 1]) {
      keepEnding(--oldEnd, --newEnd);
    }
    var positions = new Map();
    for (var i = oldEnd - 1; i >= first; i--) {
      var lines = positions.get(before[i]);
      if (!lines) positions.set(before[i], lines = []);
      lines.push(i);
    }
    var oldStart = first, newStart = first;
    function keepChangedEndings(nextOld, nextNew) {
      // Align changed runs at their end so a split keeps the old line's following separator.
      while (nextOld > oldStart && nextNew > newStart) keepEnding(--nextOld, --nextNew);
    }
    for (var j = first; j < newEnd; j++) {
      var matches = positions.get(after[j]);
      if (!matches) continue;
      while (matches.length && matches[matches.length - 1] < oldStart) matches.pop();
      if (!matches.length) continue;
      var oldLine = matches.pop();
      keepChangedEndings(oldLine, j);
      keepEnding(oldLine, j);
      oldStart = oldLine + 1;
      newStart = j + 1;
    }
    keepChangedEndings(oldEnd, newEnd);
    return after.map(function (line, idx) { return line + (endings[idx] || ''); }).join('') + terminal;
  }

  function richInputHistory(type) {
    if (type === 'insertText') return { kind: 'insert' };
    if (type === 'deleteContentBackward' || type === 'deleteContentForward') return { kind: 'delete' };
    return STRUCTURAL_HISTORY;
  }

  function fragmentVisibleText(frag) {
    var ignore = frag.querySelectorAll('.mf-quote-marker, .mf-delimiter, .mf-table-tools, .mf-fn-label, .mf-fn-back');
    for (var i = 0; i < ignore.length; i++) ignore[i].remove();
    return (frag.textContent || '').replace(/\u200b/g, '');
  }

  var RICH_BLOCK_TAG_RE = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|PRE|TABLE|HR|DETAILS)$/;
  function isMeaningfulInlineNode(node) {
    return node.nodeType === 1 || (node.nodeType === 3 && node.nodeValue.replace(/\u200b/g, '').trim() !== '');
  }

  function restoreSelectionPoints(sel, aNode, aOff, fNode, fOff) {
    if (sel.setBaseAndExtent) {
      sel.setBaseAndExtent(aNode, aOff, fNode, fOff);
      return;
    }
    var r = document.createRange();
    r.setStart(aNode, aOff);
    r.setEnd(fNode, fOff);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function wrapInlineRunsInParagraphs(container) {
    if (!container || !container.childNodes || !container.childNodes.length) return false;
    var nodes = Array.prototype.slice.call(container.childNodes);
    var hasBlock = false, hasInline = false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 1 && RICH_BLOCK_TAG_RE.test(n.tagName)) hasBlock = true;
      else if (isMeaningfulInlineNode(n)) hasInline = true;
    }
    if (!hasInline) return false;

    var sel = global.getSelection ? global.getSelection() : null;
    var saved = (sel && sel.rangeCount && container.contains(sel.anchorNode) && container.contains(sel.focusNode))
      ? { aNode: sel.anchorNode, aOff: sel.anchorOffset, fNode: sel.focusNode, fOff: sel.focusOffset }
      : null;

    var run = [], runStart = 0;
    function flushRun() {
      if (!run.length) return;
      var meaningful = !hasBlock || run.some(isMeaningfulInlineNode);
      if (meaningful) {
        var p = document.createElement('p');
        p.className = 'mf-p';
        container.insertBefore(p, run[0]);
        if (saved) {
          if (saved.aNode === container && saved.aOff >= runStart && saved.aOff <= runStart + run.length) {
            saved.aNode = p; saved.aOff -= runStart;
          }
          if (saved.fNode === container && saved.fOff >= runStart && saved.fOff <= runStart + run.length) {
            saved.fNode = p; saved.fOff -= runStart;
          }
        }
        for (var k = 0; k < run.length; k++) p.appendChild(run[k]);
      }
      run = [];
    }

    for (var j = 0; j < nodes.length; j++) {
      var ch = nodes[j];
      if (ch.nodeType === 1 && RICH_BLOCK_TAG_RE.test(ch.tagName)) {
        flushRun();
      } else {
        if (!run.length) runStart = j;
        run.push(ch);
      }
    }
    flushRun();

    if (saved && sel && container.contains(saved.aNode) && container.contains(saved.fNode)) {
      try { restoreSelectionPoints(sel, saved.aNode, saved.aOff, saved.fNode, saved.fOff); } catch (_) {}
    }
    return true;
  }

  var LIST_MARKER = /^([ \t]*)([-*+]|(\d{1,9})([.)]))([ \t]+|$)/;
  function cleanBoundary(text) { return String(text || '').replace(/[\s\u200b]/g, ''); }
  function isShiftSelection(e) {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
  }
  function visibleTextLength(text) {
    return text.indexOf('\u200b') < 0 ? text.length : text.replace(/\u200b/g, '').length;
  }

  /* ====================================================================== *
   * Enter & Commit Block Lifecycle
   * ====================================================================== */
  Editor.prototype.enter = function (idx, opts) {
    if (this.ui.getMode() === 'source') return;
    opts = opts || {};
    if (idx === this.editing) {
      this.clearDocSelection(false);
      if (opts.range && this.rich) {
        var current = this.viewport.getMountedElement(idx);
        var currentView = current && current.querySelector('.mf-view');
        if (currentView) this.restoreRange(currentView, opts.range);
      }
      return;
    }
    var range = opts.range || (!this._docSel && this.currentRange());
    var targetId = this.doc.getBlock(idx) ? this.doc.getBlock(idx).id : null;
    var currentEl = this.viewport.getMountedElement(this.editing);
    var focused = document.activeElement;
    if (!this.commit(false)) {
      var draft = currentEl && (currentEl.contains(focused) ? focused :
        (this.rich ? currentEl.querySelector('.mf-view') : this.rawHistoryInput(currentEl)));
      if (draft) draft.focus({ preventScroll: true });
      return;
    }
    this.clearDocSelection(false);
    if (targetId !== null) idx = this.doc.indexOfId(targetId);
    var el = this.viewport.getMountedElement(idx);
    var b = this.doc.getBlock(idx);
    if (!el || !b) return;

    this.editing = idx;
    this._editSession++;
    this.lastIndex = idx;
    this.rich = this.isRichBlock(b);

    if (this.rich) {
      var view = el.querySelector('.mf-view');
      if (!view) { this.endEditSession(); return; }
      el.classList.add('mf-editing', 'mf-rich-editing');
      view.contentEditable = 'true';
      view.spellcheck = false;
      var fixed = view.querySelectorAll(RICH_FIXED_CONTENT);
      for (var i = 0; i < fixed.length; i++) fixed[i].contentEditable = 'false';
      this.prepareFootnoteRefs(view);
      if (this.prepareComments) this.prepareComments(view);
      this.prepareQuoteMarkers(view);
      if (view.querySelector('table')) this.prepareTableTools(view);
      MF.snapshotReferences(view, this.ui.getRenderOpts());
      if (b.type === 'table') MF.snapshotTable(view.querySelector('table'), MF.blockLinesT(this.doc.getLi(), b), this.ui.getRenderOpts());
      if (b.type === 'quote' && view.firstElementChild && view.querySelector('.mf-code-wrap, .mf-mermaid, .mf-table-wrap')) {
        MF.snapshotQuoteObjects(view.firstElementChild, MF.blockLinesT(this.doc.getLi(), b), this.ui.getRenderOpts());
      }
      MF.snapshotFootnotes(view, this.ui.getRenderOpts());
      if (opts.focus !== false) {
        try { view.focus({ preventScroll: true }); } catch (e) { view.focus(); }
        if (opts.caretOffset != null) {
          this.placeCaretAtTextOffset(view, opts.caretOffset);
        } else if (!this.restoreRange(view, range)) {
          this.placeCaret(view, !!opts.atStart);
        }
      }
      this.syncEmptyBlockState(idx, view);
      this._richHistory = { idx: idx, entries: [this.captureRichSnapshot(view)], pos: 0, lastAt: 0, lastKind: null, syncedLiveHtml: view.innerHTML };
    } else {
      var raw = this.doc.getBlockText(b);
      var ta = el.querySelector('.mf-src');
      if (!ta) {
        ta = document.createElement('textarea');
        ta.className = 'mf-src';
        ta.setAttribute('spellcheck', 'false');
        ta.setAttribute('wrap', 'soft');
        el.appendChild(ta);
      }
      ta.value = rawBody(raw);
      if (Editor._internal && Editor._internal.isContainedRawType && Editor._internal.isContainedRawType(b.type)) {
        var initBoundary = Editor._internal.analyzeRawBlockBoundary(b.type, ta.value, true);
        ta._mfHadTrailingSameLine = initBoundary.closed && initBoundary.trailingOnCloseLine.length > 0;
      } else {
        ta._mfHadTrailingSameLine = false;
      }
      el.classList.add('mf-editing', 'mf-raw-editing');

      if (this.ui.getMode() !== 'source' && b.type === 'code') {
        this.mountCodeWidget(el, b, raw, opts);
      } else if (this.ui.getMode() !== 'source' && b.type === 'math') {
        this.mountMathWidget(el, b, raw, opts);
      } else if (this.ui.getMode() !== 'source' && b.type === 'refdef' && b.isDataImg && opts.refdefInline && this.mountRefDefWidget) {
        this.mountRefDefWidget(el, b, raw, opts);
      } else {
        this.autoGrow(ta);
        try {
          if (opts.focus !== false) ta.focus({ preventScroll: true });
          var caret = opts.caretOffset != null ? opts.caretOffset : (opts.atStart ? 0 : ta.value.length);
          if (opts.caretOffset == null && !opts.atStart && range && b.type === 'html') {
            var htmlPre = el.querySelector('.mf-html-source-code');
            if (htmlPre && htmlPre.contains(range.startContainer)) {
              var preR = document.createRange();
              preR.selectNodeContents(htmlPre);
              preR.setEnd(range.startContainer, range.startOffset);
              caret = Math.max(0, Math.min(ta.value.length, preR.toString().length));
            }
          }
          ta.setSelectionRange(caret, caret);
        } catch (e2) { if (opts.focus !== false) ta.focus(); }
      }
      var input = this.rawHistoryInput(el);
      var language = el.querySelector('.mf-lang-input');
      this._rawHistoryStart = { value: input.value, source: ta.value, language: language && language.value };
    }
    this.viewport.invalidate(idx);
    this.ui.updateChrome();
    this.updateContext();
    this.updateFloatingTableTools();
  };

  Editor.prototype.autoGrow = function (ta) {
    var bounded = ta.value.length > 4000 || !!ta.closest('.mf-block-refdef');
    ta.style.height = 'auto';
    var height = Math.max(36, ta.scrollHeight + 2);
    ta.style.height = (bounded ? Math.min(260, height) : height) + 'px';
    ta.style.overflowY = bounded && height > 260 ? 'auto' : '';
  };

  // HTML serialization joins adjacent text nodes and drops empty ones. Use the
  // same logical children for caret paths, even when a live marker splits text.

  Editor.prototype.markChanged = function (historyOpts) {
    if (this.editing < 0) return;
    if (this._applyingRichHistory) return;
    var view = this.rich && this.activeView();
    var hist = this._richHistory;
    if (view && !this.composing) this.recordRichHistory(historyOpts);
    var changed = view && hist && !this.composing ? hist.pos !== 0 : true;
    if (changed !== this.changed) {
      this.changed = changed;
      this.window.onDirtyChange();
    } else {
      this.ui.updateChrome();
    }
    if (view) this.syncEmptyBlockState(this.editing, view);
    this.window.scheduleAutoSave();
    this.viewport.invalidate(this.editing);
    this.scheduleContext();
  };

  Editor.prototype.endEditSession = function (deferNotification) {
    var wasChanged = this.changed;
    this.editing = -1;
    this.rich = false;
    this.changed = false;
    this.composing = false;
    this._editEol = null;
    this._richHistory = null;
    this._pendingInputType = null;
    this._pendingInputData = null;
    this._rawHistoryStart = null;
    clearTimeout(this._mermaidTimer);
    if (!deferNotification) {
      if (wasChanged) this.window.onDirtyChange();
      this.window.resumeAutoSave();
    }
  };

  Editor.prototype.cleanupWidgets = function (el) {
    if (!el) return;
    el.classList.remove('mf-editing', 'mf-rich-editing', 'mf-raw-editing', 'mf-code-widget-editing', 'mf-math-widget-editing', 'mf-refdef-widget-editing', 'mf-mermaid-editing');
    var codeEd = el.querySelector('.mf-code-editor');
    if (codeEd) codeEd.remove();
    var mathEd = el.querySelector('.mf-math-editor');
    if (mathEd) mathEd.remove();
    var refSyn = el.querySelector('.mf-refdef-syntax');
    if (refSyn) {
      refSyn.removeAttribute('contenteditable');
      delete refSyn._refdefState;
    }
  };

  Editor.prototype.readEdit = function (idx, b, view, ta, cancel, snapshot) {
    var wasRich = this.rich;
    var emptyRich, oldRaw = this.doc.getBlockText(b);
    var newRaw = oldRaw;
    if (!cancel && this.changed && (wasRich ? !view : !ta)) return false;
    if (!cancel && wasRich && this.changed) {
      if (!snapshot) this.syncMarkerState();
      var hadNl = !!b.hadNl || /\n$/.test(oldRaw) || (idx + 1 < this.doc.blockCount());
      var opts = Object.assign(this.ui.getRenderOpts(), { hadNewline: hadNl });
      newRaw = MF.viewToMarkdown(view, opts);
      if (/\r\n/.test(oldRaw)) newRaw = restoreRawSeparators(oldRaw, rawBody(newRaw));
      else if (!oldRaw.includes('\n')) {
        var eol = this._editEol;
        if (!eol && b.empty) {
          var near = idx + 1 < this.doc.blockCount() ? idx + 1 : idx - 1;
          if (near >= 0) eol = this.doc.getBlockText(near).match(/\r?\n/)?.[0];
        }
        if (eol === '\r\n') newRaw = newRaw.replace(/\n/g, '\r\n');
      }
      if (newRaw !== oldRaw && (newRaw === '' || newRaw === '\n')) {
        emptyRich = b.empty;
        newRaw = '';
      }
      if (newRaw && idx + 1 < this.doc.blockCount()) {
        var nextAfterEdit = this.doc.getBlock(idx + 1);
        if (nextAfterEdit && nextAfterEdit.type !== 'blank') {
          var bodyCheck = newRaw.replace(/\r?\n$/, '');
          var needTightSep = false;
          if (b.type === 'html' && b.isComment) {
            var stillClosedComment = /^ {0,3}<!--[\s\S]*?-->[ \t]*$/.test(bodyCheck) &&
              bodyCheck.indexOf('-->', bodyCheck.indexOf('<!--') + 2) === bodyCheck.lastIndexOf('-->');
            if (!stillClosedComment) needTightSep = true;
          } else if (b.type === 'paragraph') {
            var firstLineCheck = bodyCheck.split(/\r?\n/)[0] || '';
            if ((MF.startsHtmlBlock && MF.startsHtmlBlock(firstLineCheck)) ||
                (MF.RE && (MF.RE.fence.test(firstLineCheck) || MF.RE.mathFence.test(firstLineCheck)))) {
              needTightSep = true;
            }
          }
          if (needTightSep) {
            var sepEol = /\r\n/.test(newRaw) ? '\r\n' : '\n';
            newRaw += sepEol;
          }
        }
      }
    } else if (!cancel && ta) {
      if ((!this.ui || !this.ui.getMode || this.ui.getMode() !== 'source') && this.containRawEdit &&
          Editor._internal && Editor._internal.isContainedRawType && Editor._internal.isContainedRawType(b.type)) {
        newRaw = this.containRawEdit(idx, b, oldRaw, ta.value, !!ta._mfHadTrailingSameLine);
      } else {
        newRaw = restoreRawSeparators(oldRaw, ta.value);
      }
      if (!oldRaw && newRaw && b.empty && b.hadNl && idx + 1 < this.doc.blockCount()) {
        // An empty paragraph between blocks still occupies a source line.
        var nextRaw = this.doc.getBlockText(idx + 1);
        newRaw += (nextRaw.match(/\r\n|\r|\n/) || ['\n'])[0];
      }
    }
    return { oldRaw: oldRaw, newRaw: newRaw, emptyRich: emptyRich };
  };

  Editor.prototype.snapshotEdit = function () {
    var idx = this.editing;
    if (this.composing) return null;
    var el = this.viewport.getMountedElement(idx), b = this.doc.getBlock(idx);
    if (!el || !b || el.getAttribute('data-id') !== String(b.id)) return null;
    var edit = this.readEdit(idx, b, el.querySelector('.mf-view'), this.rich ? null : el.querySelector('.mf-src'), false, true);
    return edit ? { idx: idx, text: edit.emptyRich ? edit.oldRaw : edit.newRaw } : null;
  };

  Editor.prototype.commit = function (cancel) {
    var idx = this.editing;
    if (idx < 0) return true;
    if (!cancel && this.composing) return false;
    var el = this.viewport.getMountedElement(idx);
    var b = this.doc.getBlock(idx);
    if (!el || !b || el.getAttribute('data-id') !== String(b.id)) return false;

    var wasRich = this.rich;
    var view = el.querySelector('.mf-view');
    var ta = wasRich ? null : el.querySelector('.mf-src');
    var oldRaw, applied, emptyRich;
    try {
      var edit = this.readEdit(idx, b, view, ta, cancel, false);
      if (!edit) return false;
      oldRaw = edit.oldRaw;
      var newRaw = edit.newRaw;
      emptyRich = edit.emptyRich;
      if (newRaw !== oldRaw && !emptyRich) {
        var docSel = this._docSel, selAnchor = this._selAnchor;
        try {
          applied = this.doc.applyEdit(idx, newRaw);
        } finally {
          // A host can clear the document selection before attempting a model write.
          if (!applied && docSel && !this._docSel) {
            this._docSel = docSel;
            this._selAnchor = selAnchor;
            this.syncDocSelectionVisual();
          }
        }
        if (!applied) return false;
      }
    } catch (e) {
      this.ui.toast('暂时无法回写此区块，请继续编辑或使用源码模式。');
      return false;
    }

    // The model may refresh and recycle the mounted node before returning.
    this.hideCommentTip();
    this.endEditSession(true);
    try {
      this.clearDocSelection(true);
      this.scheduleContext();
      if (applied && (this.viewport.getMountedElement(idx) !== el || !el.classList.contains('mf-editing'))) return true;
      this.cleanupWidgets(el);
      if (wasRich) {
        if (!view) return true;
        this.removeTableTools(view);
        if (this.collapseAllComments) this.collapseAllComments(view);
        view.removeAttribute('contenteditable');
        if (!applied) {
          view.innerHTML = b.empty ? '<p class="mf-p"><br></p>' : MF.renderBlock(this.doc.getLi(), b, this.ui.getRenderOpts(), 0);
          if (emptyRich) el.classList.add('mf-empty-block');
        }
      } else if (ta && !applied) {
        if (cancel) ta.value = rawBody(oldRaw);
        if (view) {
          view.innerHTML = MF.renderBlock(this.doc.getLi(), b, this.ui.getRenderOpts(), 0);
          if (b.type === 'code' && b.lang === 'mermaid') this.viewport.renderMermaid(el, b, idx);
        }
      }
      if (!applied) this.viewport.invalidate(idx);
      return true;
    } finally {
      this.window.onDirtyChange();
      this.window.resumeAutoSave();
    }
  };

  /* ====================================================================== *
   * Two-Level Rich Input Dispatch
   * ====================================================================== */
  Editor.prototype.finishRichInput = function (view, historyOpts, recordLiteral, insertedData) {
    var commentRes = this.reconcileComments ? this.reconcileComments(view) : { mutated: false, spilled: false, unwrapped: false };
    var rawHtmlRes = this.reconcileInlineHtmlRaw ? this.reconcileInlineHtmlRaw(view) : { mutated: false, spilled: false, unwrapped: false };
    var brRes = this.reconcileTrailingRawBr ? this.reconcileTrailingRawBr(view) : false;

    var sel = global.getSelection();
    var node = sel && sel.anchorNode;
    var anchor = node && (node.nodeType === 1 ? node : node.parentElement);
    var inDelim = !!(anchor && anchor.closest && anchor.closest('.mf-delimiter'));
    var inRawDelim = !!(anchor && anchor.closest && anchor.closest('.mf-raw-delim'));
    var inComment = !!(anchor && anchor.closest && anchor.closest('.mf-comment'));
    var inInlineHtmlRaw = !!(anchor && anchor.closest && anchor.closest('.mf-inline-html-raw'));
    var inQuoteMarker = !!(anchor && anchor.closest && anchor.closest('.mf-quote-marker'));

    this.syncMarkerState();
    var reconciled = this.reconcileInlineMarkers(view) || commentRes.mutated || rawHtmlRes.mutated || brRes;
    var level2Triggered = false;

    if (inDelim || inRawDelim) {
      if (this.repairRawDelimSpans) this.repairRawDelimSpans(view);
      if (inRawDelim && this.reconcileLevel2Source) level2Triggered = this.reconcileLevel2Source(view);
    } else if (!inQuoteMarker && !inInlineHtmlRaw && !inComment) {
      if (!commentRes.unwrapped && !rawHtmlRes.unwrapped) {
        if (this.normalizeLevel1Input) this.normalizeLevel1Input(view, insertedData);
        if (this.syncBareAutolinks && this.syncBareAutolinks(view)) reconciled = true;
      }
      // Completing `-->`, `>`, or `]` after an already-muted unclosed `<!--`, `<`, or `[^` promotes live!
      if (!commentRes.unwrapped && !rawHtmlRes.unwrapped && (!insertedData || /[->\]]/.test(insertedData)) &&
          this.reconcileLevel2Source && view.querySelector('.mf-raw-delim')) {
        var hasOpenRecloseDelim = false;
        var rds = view.querySelectorAll('.mf-raw-delim');
        for (var rd = 0; rd < rds.length; rd++) {
          var rdTxt = rds[rd].textContent;
          if (rdTxt.indexOf('<') >= 0 || rdTxt.indexOf('[^') >= 0) { hasOpenRecloseDelim = true; break; }
        }
        if (hasOpenRecloseDelim && this.reconcileLevel2Source(view)) level2Triggered = true;
      }
    }

    sel = global.getSelection();
    node = sel && sel.anchorNode;
    anchor = node && (node.nodeType === 1 ? node : node.parentElement);
    var fnref = anchor && anchor.closest ? anchor.closest('.mf-fnref') : null;
    if (fnref) this.syncFootnoteRef(fnref, true);
    this.ensureRichViewContainer(view);
    if (reconciled || level2Triggered || historyOpts === STRUCTURAL_HISTORY) {
      this.normalizeRichView(view);
      this.prepareQuoteMarkers(view);
      historyOpts = STRUCTURAL_HISTORY;
    }
    this.markChanged(historyOpts);
    this.keepTypewriterScroll();
  };


  /* ====================================================================== *
   * Selection & Formatting Toolbar Actions
   * ====================================================================== */
  Editor.prototype.selectionIndex = function () {
    if (this.hasMultiBlockDocSelection()) return -2;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return -1;
    var anchor = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    var focus = sel.focusNode && (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement);
    var a = anchor && anchor.closest('.mf-view');
    var f = focus && focus.closest('.mf-view');
    if (!a || !f) return -1;
    if (a !== f) return -2;
    return this.blockIndexFrom(a);
  };

  Editor.prototype.activeView = function () {
    var el = this.viewport.getMountedElement(this.editing);
    return el && el.querySelector('.mf-view');
  };

  Editor.prototype.ensureViewSelection = function (view) {
    var idx = this.selectionIndex();
    if (idx !== this.editing) this.placeCaret(view, false);
    var sel = global.getSelection();
    return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  };

  Editor.prototype.exec = function (command, value) {
    // Structural callers record the finished operation after any synchronous
    // input event from execCommand and the caller's follow-up DOM changes.
    var wasExecuting = this._executingRichCommand;
    this._executingRichCommand = this.rich;
    try {
      document.execCommand('styleWithCSS', false, false);
      return document.execCommand(command, false, value);
    } finally {
      this._executingRichCommand = wasExecuting;
    }
  };

  Editor.prototype.insertInline = function (range, tag, className, plainText) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    var collapsed = range.collapsed;
    if (collapsed) {
      el.textContent = '\u200b';
      range.insertNode(el);
      range = document.createRange();
      range.setStart(el.firstChild, 1); range.collapse(true);
    } else {
      var text = range.toString();
      var contents = range.extractContents();
      if (plainText) el.textContent = text;
      else el.appendChild(contents);
      range.insertNode(el);
      range = document.createRange();
      range.selectNodeContents(el);
    }
    var sel = global.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    return el;
  };

  Editor.prototype.tableHtml = function (text) {
    var lines = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    var rows = [];
    if (lines.length > 1 && /[|\t,]/.test(text)) {
      for (var i = 0; i < lines.length; i++) rows.push(lines[i].split(/\||\t|,/).map(function (c) { return c.trim(); }));
    } else {
      rows = [[text.trim() || '列 1', '列 2'], ['', '']];
    }
    var cols = 1;
    for (var r = 0; r < rows.length; r++) cols = Math.max(cols, rows[r].length);
    var html = '<div class="mf-table-wrap"><table class="mf-table"><thead><tr>';
    for (var c = 0; c < cols; c++) html += '<th>' + MF.escapeHtml(rows[0][c] || '') + '</th>';
    html += '</tr></thead><tbody>';
    if (rows.length === 1) rows.push(new Array(cols + 1).join(',').split(',').map(function () { return ''; }));
    for (var r2 = 1; r2 < rows.length; r2++) {
      html += '<tr>';
      for (var c2 = 0; c2 < cols; c2++) html += '<td>' + MF.escapeHtml(rows[r2][c2] || '') + '</td>';
      html += '</tr>';
    }
    return html + '</tbody></table></div><p><br></p>';
  };

  Editor.prototype.listSelection = function (view, range, ordered, asTask) {
    var anchor = range.commonAncestorContainer;
    var anchorEl = anchor.nodeType === 1 ? anchor : anchor.parentElement;
    var existingLi = anchorEl && anchorEl.closest('li');
    if (existingLi && asTask) {
      var existCb = existingLi.querySelector(':scope > .mf-task');
      if (existCb) { existCb.remove(); existingLi.classList.remove('mf-li-task'); }
      else {
        existingLi.classList.add('mf-li-task');
        var ncb = document.createElement('input');
        ncb.type = 'checkbox'; ncb.className = 'mf-task'; ncb.setAttribute('data-task', '1');
        existingLi.insertBefore(ncb, existingLi.firstChild);
      }
      return;
    }
    if (existingLi) {
      this.exec(ordered ? 'insertOrderedList' : 'insertUnorderedList');
      return;
    }
    var blocks = Array.prototype.filter.call(view.children, function (el) {
      return /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(el.tagName) && range.intersectsNode(el);
    });
    if (!blocks.length) {
      var block = anchorEl && anchorEl.closest('p,h1,h2,h3,h4,h5,h6,div,blockquote,pre');
      if (block && block !== view) blocks = [block];
    }
    if (!blocks.length) return;
    var list = document.createElement(ordered ? 'ol' : 'ul');
    blocks[0].parentNode.insertBefore(list, blocks[0]);
    for (var i = 0; i < blocks.length; i++) {
      var item = document.createElement('li');
      if (asTask) {
        item.className = 'mf-li mf-li-task';
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'mf-task'; cb.setAttribute('data-task', '1');
        item.appendChild(cb);
      }
      while (blocks[i].firstChild) item.appendChild(blocks[i].firstChild);
      list.appendChild(item);
      blocks[i].remove();
    }
    this.placeCaret(view, false);
  };

  Editor.prototype.normalizeRichView = function (view) {
    var i;
    var headings = view.querySelectorAll('h1,h2,h3,h4,h5,h6');
    for (i = 0; i < headings.length; i++) {
      var hEl = headings[i];
      hEl.className = 'mf-h mf-h' + hEl.tagName.slice(1) +
        (hEl.classList.contains('mf-has-markers') ? ' mf-has-markers' : '') +
        (hEl.classList.contains('mf-inline-context') ? ' mf-inline-context' : '') +
        (hEl.classList.contains('mf-h-empty') ? ' mf-h-empty' : '');
    }
    var paragraphs = view.querySelectorAll('p');
    for (i = 0; i < paragraphs.length; i++) paragraphs[i].classList.add('mf-p');
    var lists = view.querySelectorAll('ul,ol');
    for (i = 0; i < lists.length; i++) lists[i].classList.add('mf-list');
    var items = view.querySelectorAll('li');
    for (i = 0; i < items.length; i++) {
      items[i].classList.add('mf-li');
      if (items[i].querySelector(':scope > .mf-task')) items[i].classList.add('mf-li-task');
    }
    var quotes = view.querySelectorAll('blockquote');
    for (i = 0; i < quotes.length; i++) {
      quotes[i].classList.add('mf-quote');
      wrapInlineRunsInParagraphs(quotes[i]);
    }
    var pres = view.querySelectorAll('pre');
    for (i = 0; i < pres.length; i++) pres[i].classList.add('mf-pre');
    var links = view.querySelectorAll('a[href]');
    for (i = 0; i < links.length; i++) if (!links[i].classList.contains('mf-fn-back') && !links[i].closest('.mf-fnref')) links[i].classList.add('mf-link');
    if (view.contentEditable === 'true') {
      this.prepareFootnoteRefs(view);
      if (this.prepareComments) this.prepareComments(view);
    }
    var tables = view.querySelectorAll('table');
    for (i = 0; i < tables.length; i++) {
      tables[i].classList.add('mf-table');
      if (!tables[i].parentElement.classList.contains('mf-table-wrap')) {
        var wrap = document.createElement('div');
        wrap.className = 'mf-table-wrap';
        tables[i].parentElement.replaceChild(wrap, tables[i]);
        wrap.appendChild(tables[i]);
      }
    }
    if (tables.length) this.prepareTableTools(view);
  };

  Editor.prototype.setLinkUrl = function (anchor, url) {
    if (anchor.hasAttribute('data-mf-ref') && url === this.linkUrl(anchor)) return;
    anchor.removeAttribute('data-mf-ref');
    anchor.removeAttribute('data-mf-ref-style');
    anchor.removeAttribute('data-mf-ref-original');
    anchor.href = url;
    anchor.setAttribute('data-mf-url', url);
    var id = anchor.getAttribute('data-mf-inline-id');
    if (id) {
      var view = anchor.closest('.mf-view');
      var target = view && view.querySelector('.mf-delimiter-url[data-mf-for="' + id + '"]');
      if (target) target.textContent = url;
    }
  };

  Editor.prototype.stripDelimitersPreservingSelection = function (view) {
    if (!view) return null;
    var hasLive = (this._inlineMarkerGroups && this._inlineMarkerGroups.length > 0) ||
      !!view.querySelector('.mf-delimiter');
    var sel = global.getSelection();
    if (!hasLive) return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var savedCaret = this.captureRichCaret ? this.captureRichCaret(view) : null;
    if (savedCaret && savedCaret.kind === 'delimiter') {
      savedCaret = { kind: 'range', anchor: savedCaret.anchor, focus: savedCaret.focus };
    }
    this.updateInlineMarkers(null, []);
    var stray = view.querySelectorAll('.mf-delimiter');
    for (var s = 0; s < stray.length; s++) stray[s].remove();
    var markedEls = view.querySelectorAll('.mf-has-markers, .mf-inline-context');
    for (var m = 0; m < markedEls.length; m++) {
      markedEls[m].classList.remove('mf-has-markers', 'mf-inline-context');
    }
    if (savedCaret && this.restoreRichCaret) {
      this.restoreRichCaret(view, savedCaret);
    }
    sel = global.getSelection();
    return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  };

  Editor.prototype.applyHeadingFormat = function (view, range, kind) {
    var desiredTag = kind === 'paragraph' ? 'P' : kind.toUpperCase();
    var startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var endEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var startBlock = startEl && startEl.closest ? startEl.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre') : null;
    var endBlock = endEl && endEl.closest ? endEl.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre') : null;
    if (!startBlock || !view.contains(startBlock) || !/^(P|H[1-6])$/.test(startBlock.tagName) ||
        (endBlock && endBlock !== startBlock && !/^(P|H[1-6])$/.test(endBlock.tagName))) {
      var hCur = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
      var sameH = kind !== 'paragraph' && hCur && hCur.closest ? hCur.closest(kind) : null;
      this.exec('formatBlock', sameH ? '<p>' : (kind === 'paragraph' ? '<p>' : '<' + kind + '>'));
      return;
    }
    var targets = [];
    if (startBlock === endBlock || !endBlock) {
      targets.push(startBlock);
    } else {
      var parent = startBlock.parentNode;
      if (parent && endBlock.parentNode === parent) {
        var cur = startBlock;
        while (cur) {
          if (cur.nodeType === 1 && /^(P|H[1-6])$/.test(cur.tagName)) targets.push(cur);
          if (cur === endBlock) break;
          cur = cur.nextSibling;
        }
      } else {
        targets.push(startBlock);
      }
    }
    if (!targets.length) return;
    if (desiredTag !== 'P' && targets.every(function (el) { return el.tagName === desiredTag; })) {
      desiredTag = 'P';
    }
    var savedCaret = this.captureRichCaret ? this.captureRichCaret(view) : null;
    for (var i = 0; i < targets.length; i++) {
      var blk = targets[i];
      if (blk.tagName === desiredTag) continue;
      var nextEl = document.createElement(desiredTag.toLowerCase());
      nextEl.className = desiredTag === 'P' ? 'mf-p' : ('mf-h mf-' + desiredTag.toLowerCase());
      while (blk.firstChild) nextEl.appendChild(blk.firstChild);
      if (desiredTag !== 'P') {
        var emptyBody = !nextEl.querySelector('img,input,svg,math,.katex,.mf-fnref,.mf-entity,.mf-comment') &&
          cleanBoundary(nextEl.textContent).length === 0;
        if (emptyBody) {
          nextEl.classList.add('mf-h-empty');
          nextEl.setAttribute('data-mf-empty-hashes', new Array(+desiredTag.slice(1) + 1).join('#'));
        }
      }
      blk.parentNode.replaceChild(nextEl, blk);
    }
    if (savedCaret && this.restoreRichCaret) {
      this.restoreRichCaret(view, savedCaret);
    }
  };

  Editor.prototype.applyFormat = function (kind) {
    if (!FORMAT_ACTION.test(kind)) return false;
    var selectionIdx = this.selectionIndex();
    if (selectionIdx === -2) return this.formatSelection(kind);
    if (kind === 'codeblock' && tableSelection(this, global.getSelection(), selectionIdx)) {
      this.ui.toast('表格内请使用行内代码（</> 按钮或 Ctrl+Shift+反引号）');
      return true;
    }
    if (selectionIdx >= 0 && !global.getSelection().isCollapsed) {
      const range = this.currentRange();
      const node = range?.commonAncestorContainer;
      const host = node?.nodeType === 1 ? node : node?.parentElement;
      // Extracting one DOM Range across cells also extracts rows and cells.
      if (host && !host.closest('td,th') && (host.closest('table.mf-table') ||
          Array.from(host.querySelectorAll('table.mf-table')).some(t => range.intersectsNode(t)))) {
        return this.formatSelection(kind);
      }
    }
    if (selectionIdx >= 0 && this.ui.getMode() !== 'source' &&
        /^(quote|list)$/.test(this.doc.getBlock(selectionIdx).type) && !global.getSelection().isCollapsed &&
        /^(quote|paragraph|list|olist|tasklist|bold|italic|strike|mark|underline|code|codeblock)$/.test(kind)) {
      return this.formatSelection(kind);
    }
    var range = selectionIdx >= 0 ? this.currentRange() : null;
    var idx = selectionIdx >= 0 ? selectionIdx : this.editing;
    if (idx < 0 && this.lastIndex >= 0 && this.doc.getBlock(this.lastIndex)) idx = this.lastIndex;
    if (idx < 0) return false;
    if (idx !== this.editing) this.enter(idx, { range: range });
    if (this.editing < 0) return false;
    if (!this.rich) return this.applyRawFormat(kind);

    var view = this.activeView();
    if (!view) return false;
    range = this.ensureViewSelection(view);
    if (!range) return false;
    var sElC = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var eElC = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var sProtected = sElC && sElC.closest ? sElC.closest('.mf-comment, .mf-inline-html-raw, .mf-delimiter, .mf-raw-delim') : null;
    var eProtected = eElC && eElC.closest ? eElC.closest('.mf-comment, .mf-inline-html-raw, .mf-delimiter, .mf-raw-delim') : null;
    var isHeadingCmd = kind === 'paragraph' || /^h[1-6]$/.test(kind);
    var sHeadingDelim = sElC && sElC.closest ? sElC.closest('.mf-delimiter-heading') : null;
    var eHeadingDelim = eElC && eElC.closest ? eElC.closest('.mf-delimiter-heading') : null;
    if (isHeadingCmd && (sHeadingDelim || eHeadingDelim) &&
        (!sProtected || sProtected === sHeadingDelim) && (!eProtected || eProtected === eHeadingDelim)) {
      var delimHeading = (sHeadingDelim || eHeadingDelim).closest('h1,h2,h3,h4,h5,h6');
      if (delimHeading && view.contains(delimHeading)) {
        this.placeCaret(delimHeading, true);
        range = this.ensureViewSelection(view);
        if (!range) return false;
        sProtected = null;
        eProtected = null;
      }
    }
    if (sProtected || eProtected) return false;
    this.syncRichHistoryCaret(view);
    if (kind !== 'link' && kind !== 'image') {
      range = this.stripDelimitersPreservingSelection(view) || range;
    }
    var selected = range.toString();
    var collapsed = range.collapsed;
    var blockChange = true;
    var structuralChange = false;

    switch (kind) {
      case 'bold': this.exec('bold'); blockChange = !collapsed; break;
      case 'italic': this.exec('italic'); blockChange = !collapsed; break;
      case 'underline': if (collapsed) { this.exec('underline'); blockChange = false; } else this.insertInline(range, 'u', '', false); break;
      case 'strike': this.exec('strikeThrough'); blockChange = !collapsed; break;
      case 'code': {
        var codeHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingCode = codeHost && codeHost.closest ? codeHost.closest('code.mf-code') : null;
        if (existingCode) {
          var txtNode = document.createTextNode(existingCode.textContent);
          existingCode.replaceWith(txtNode);
          var cr = document.createRange(); cr.selectNodeContents(txtNode);
          var cs = global.getSelection(); cs.removeAllRanges(); cs.addRange(cr);
        } else {
          this.insertInline(range, 'code', 'mf-code', true);
        }
        break;
      }
      case 'mark': {
        var markHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingMark = markHost && markHost.closest ? markHost.closest('mark') : null;
        if (existingMark) {
          var frag = document.createDocumentFragment();
          while (existingMark.firstChild) frag.appendChild(existingMark.firstChild);
          existingMark.replaceWith(frag);
        } else {
          this.insertInline(range, 'mark', '', false);
        }
        break;
      }
      case 'link': {
        var anchorNode = range.commonAncestorContainer;
        var anchorEl = anchorNode.nodeType === 1 ? anchorNode : anchorNode.parentElement;
        var existing = anchorEl && anchorEl.closest ? anchorEl.closest('a') : null;
        var savedRange = range.cloneRange();
        var self = this;
        var applyLinkUrl = function (url) {
          if (url === null || !view.isConnected) return;
          if (self.editing < 0) self.enter(idx);
          view.focus({ preventScroll: true });
          self.restoreRange(view, savedRange);
          self.syncRichHistoryCaret(view);
          var cleanLinkRange = self.stripDelimitersPreservingSelection(view) || savedRange;
          if (existing && existing.isConnected) {
            self.setLinkUrl(existing, url);
            var linkRange = document.createRange(); linkRange.selectNodeContents(existing);
            var linkSel = global.getSelection(); linkSel.removeAllRanges(); linkSel.addRange(linkRange);
          } else if (collapsed) {
            var a = self.insertInline(cleanLinkRange, 'a', 'mf-link', true);
            self.setLinkUrl(a, url); a.textContent = url;
            var afterLink = document.createRange(); afterLink.setStartAfter(a); afterLink.collapse(true);
            var linkSelection = global.getSelection(); linkSelection.removeAllRanges(); linkSelection.addRange(afterLink);
          } else {
            self.exec('createLink', url);
          }
          self.normalizeRichView(view);
          self.markChanged();
          self.updateContext();
        };
        var linkRes = this.ui.promptInput({
          title: existing ? '编辑超链接' : '插入超链接',
          message: '请输入链接地址（支持 https://、mailto: 或本地相对路径）：',
          value: existing ? this.linkUrl(existing) : 'https://',
          placeholder: 'https://example.com'
        });
        if (linkRes && typeof linkRes.then === 'function') linkRes.then(applyLinkUrl);
        else applyLinkUrl(linkRes);
        return true;
      }
      case 'footnote': {
        var fnHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingFn = fnHost && fnHost.closest ? fnHost.closest('.mf-fnref') : null;
        if (existingFn && view.contains(existingFn)) {
          this.focusFootnoteRef(existingFn, { selectAll: true });
          return true;
        }
        var initialFnId = '';
        if (!collapsed) {
          initialFnId = selected.trim().replace(/^\[\^?/, '').replace(/\]$/, '').replace(/[\s\]]+/g, '');
          range.deleteContents();
        }
        var newFn = this.createFootnoteRefEl(initialFnId);
        range.insertNode(newFn);
        if (!newFn.nextSibling || newFn.nextSibling.nodeType !== 3 || !newFn.nextSibling.nodeValue) {
          newFn.parentNode.insertBefore(document.createTextNode('\u200b'), newFn.nextSibling);
        }
        this.normalizeRichView(view);
        this.markChanged();
        this.focusFootnoteRef(newFn, { atEnd: true });
        return true;
      }
      case 'paragraph':
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
        this.applyHeadingFormat(view, range, kind);
        structuralChange = true;
        break;
      case 'list': this.listSelection(view, range, false, false); structuralChange = true; break;
      case 'olist': this.listSelection(view, range, true, false); structuralChange = true; break;
      case 'tasklist': this.listSelection(view, range, false, true); structuralChange = true; break;
      case 'quote': {
        var qHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var inQuote = qHost && qHost.closest ? qHost.closest('blockquote') : null;
        var qSel = global.getSelection();
        var qAnc = qSel && qSel.rangeCount ? qSel.anchorNode : null;
        var qAncOff = qSel && qSel.rangeCount ? qSel.anchorOffset : 0;
        var qFoc = qSel && qSel.rangeCount ? qSel.focusNode : null;
        var qFocOff = qSel && qSel.rangeCount ? qSel.focusOffset : 0;
        var hadMarkerAnc = !!(qAnc && qAnc.nodeType === 1 && qAnc.tagName === 'P' && qAnc.querySelector(':scope > .mf-quote-marker'));
        var hadMarkerFoc = !!(qFoc && qFoc.nodeType === 1 && qFoc.tagName === 'P' && qFoc.querySelector(':scope > .mf-quote-marker'));
        if (inQuote && view.contains(inQuote)) {
          var qMarkers = inQuote.querySelectorAll('.mf-quote-marker');
          for (var qm = 0; qm < qMarkers.length; qm++) {
            if (qAnc && qMarkers[qm].contains(qAnc)) qAnc = null;
            if (qFoc && qMarkers[qm].contains(qFoc)) qFoc = null;
            qMarkers[qm].remove();
          }
          wrapInlineRunsInParagraphs(inQuote);
          var qFrag = document.createDocumentFragment();
          while (inQuote.firstChild) qFrag.appendChild(inQuote.firstChild);
          inQuote.replaceWith(qFrag);
        } else {
          var qBlocks = Array.prototype.filter.call(view.children, function (el) {
            return RICH_BLOCK_TAG_RE.test(el.tagName) && range.intersectsNode(el);
          });
          if (!qBlocks.length) {
            var qBlock = qHost && qHost.closest ? qHost.closest('p,h1,h2,h3,h4,h5,h6,div,ul,ol,pre,table') : null;
            if (qBlock && qBlock !== view && view.contains(qBlock)) qBlocks = [qBlock];
          }
          var bq = document.createElement('blockquote');
          bq.className = 'mf-quote';
          if (qBlocks.length) {
            qBlocks[0].parentNode.insertBefore(bq, qBlocks[0]);
            for (var qb = 0; qb < qBlocks.length; qb++) bq.appendChild(qBlocks[qb]);
          } else {
            var qWrapP = document.createElement('p');
            qWrapP.className = 'mf-p';
            while (view.firstChild) qWrapP.appendChild(view.firstChild);
            bq.appendChild(qWrapP);
            view.appendChild(bq);
          }
          wrapInlineRunsInParagraphs(bq);
        }
        this.normalizeRichView(view);
        this.prepareQuoteMarkers(view);
        if (qSel && qAnc && qFoc && view.contains(qAnc) && view.contains(qFoc)) {
          var hasMarkerAnc = !!(qAnc.nodeType === 1 && qAnc.tagName === 'P' && qAnc.querySelector(':scope > .mf-quote-marker'));
          var hasMarkerFoc = !!(qFoc.nodeType === 1 && qFoc.tagName === 'P' && qFoc.querySelector(':scope > .mf-quote-marker'));
          if (hasMarkerAnc !== hadMarkerAnc) qAncOff = Math.max(0, Math.min(qAnc.childNodes.length, qAncOff + (hasMarkerAnc ? 1 : -1)));
          if (hasMarkerFoc !== hadMarkerFoc) qFocOff = Math.max(0, Math.min(qFoc.childNodes.length, qFocOff + (hasMarkerFoc ? 1 : -1)));
          try { restoreSelectionPoints(qSel, qAnc, qAncOff, qFoc, qFocOff); }
          catch (_) { this.placeCaret(view, false); }
        } else if (view.querySelector('blockquote p')) {
          this.placeCaretInQuoteParagraph(view.querySelector('blockquote p'), true);
        } else {
          this.placeCaret(view, false);
        }
        break;
      }
      case 'codeblock': this.exec('formatBlock', '<pre>'); break;
      case 'table': this.exec('insertHTML', this.tableHtml(selected)); break;
      case 'mathblock': this.exec('insertHTML', '<div class="mf-math-block mf-math-raw" data-mf-math="1" data-mf-tex="' + MF.escapeHtml(selected || '公式') + '">' + MF.escapeHtml(selected || '公式') + '</div><p><br></p>'); break;
      case 'image': {
        var savedImgRange = range.cloneRange();
        var selfImg = this;
        var applyImgSrc = function (src) {
          if (src === null || !view.isConnected) return;
          if (selfImg.editing < 0) selfImg.enter(idx);
          view.focus({ preventScroll: true });
          selfImg.restoreRange(view, savedImgRange);
          selfImg.syncRichHistoryCaret(view);
          selfImg.stripDelimitersPreservingSelection(view);
          var resolvedImg = MF.inline.resolveUrl(src, selfImg.ui.getRenderOpts());
          selfImg.exec('insertHTML', '<img class="mf-img" src="' + MF.escapeHtml(resolvedImg) + '" alt="' + MF.escapeHtml(selected || '图片') + '" data-mf-url="' + MF.escapeHtml(src) + '">');
          selfImg.normalizeRichView(view);
          selfImg.markChanged();
          selfImg.updateContext();
        };
        var imgRes = this.ui.promptInput({
          title: '插入图片',
          message: '图片地址（支持本地相对路径或 https://；也可使用右键菜单选择本地图片）：',
          value: 'https://',
          placeholder: 'https://example.com/image.png'
        });
        if (imgRes && typeof imgRes.then === 'function') imgRes.then(applyImgSrc);
        else applyImgSrc(imgRes);
        return true;
      }
      case 'hr': {
        range.collapse(false);
        var sel = global.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        this.exec('insertHTML', '<hr>');
        break;
      }
      default: return false;
    }
    this.normalizeRichView(view);
    this.prepareQuoteMarkers(view);
    if (blockChange) this.markChanged(structuralChange ? STRUCTURAL_HISTORY : undefined);
    if (kind === 'codeblock' && view.children.length === 1 && view.firstElementChild.tagName === 'PRE') {
      if (this.commit(false)) this.enter(idx);
      return true;
    }
    try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    this.updateContext();
    return true;
  };

  Editor.prototype.replaceRawSelection = function (ta, text, start, end) {
    ta.setRangeText(text, start, end, 'end');
    try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
    this.autoGrow(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  Editor.prototype.applyRawFormat = function (kind, input) {
    var el = !input && this.viewport.getMountedElement(this.editing);
    var ta = input || (el && (el.querySelector('.mf-code-area') || el.querySelector('.mf-math-area') || el.querySelector('.mf-src')));
    if (!ta) return false;
    if (ta.classList.contains('mf-code-area') || ta.classList.contains('mf-math-area')) return false;
    var s = ta.selectionStart, e = ta.selectionEnd;
    var selected = ta.value.slice(s, e);
    if (kind === 'bold') return this.wrapSelection(ta, '**');
    if (kind === 'italic') return this.wrapSelection(ta, '*');
    if (kind === 'underline') return this.wrapSelection(ta, '<u>', '</u>');
    if (kind === 'strike') return this.wrapSelection(ta, '~~');
    if (kind === 'mark') return this.wrapSelection(ta, '==');
    if (kind === 'code') return this.wrapSelection(ta, '`');
    if (kind === 'link') return this.wrapSelection(ta, '[', '](https://)');
    if (kind === 'footnote') {
      var cleanSel = selected.trim().replace(/^\[\^?/, '').replace(/\]$/, '').replace(/[\s\]]+/g, '');
      var token = '[^' + cleanSel + ']';
      ta.setRangeText(token, s, e, 'end');
      try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
      ta.setSelectionRange(s + 2, s + 2 + cleanSel.length);
      this.autoGrow(ta);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (kind === 'paragraph' || /^h[1-6]$/.test(kind) || kind === 'list' || kind === 'olist' || kind === 'tasklist' || kind === 'quote') {
      var ls = ta.value.lastIndexOf('\n', s - 1) + 1;
      var le = ta.value.indexOf('\n', e); if (le < 0) le = ta.value.length;
      var lines = ta.value.slice(ls, le).split('\n');
      for (var i = 0; i < lines.length; i++) {
        if (kind === 'paragraph') lines[i] = lines[i].replace(/^ {0,3}(?:#{1,6}|>|[-*+]|\d{1,9}[.)])[ \t]*/, '');
        else if (/^h[1-6]$/.test(kind)) lines[i] = new Array(+kind.slice(1) + 1).join('#') + ' ' + lines[i].replace(/^ {0,3}#{1,6}[ \t]*/, '');
        else if (kind === 'list') lines[i] = '- ' + lines[i].replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/, '');
        else if (kind === 'tasklist') lines[i] = '- [ ] ' + lines[i].replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/, '');
        else if (kind === 'olist') lines[i] = (i + 1) + '. ' + lines[i].replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/, '');
        else lines[i] = '> ' + lines[i].replace(/^ {0,3}>[ \t]?/, '');
      }
      this.replaceRawSelection(ta, lines.join('\n'), ls, le);
      return true;
    }
    if (kind === 'codeblock') this.replaceRawSelection(ta, '```\n' + selected + '\n```', s, e);
    else if (kind === 'mathblock') this.replaceRawSelection(ta, '$$\n' + selected + '\n$$', s, e);
    else if (kind === 'table') this.replaceRawSelection(ta, selected.indexOf('\n') >= 0 && selected.indexOf('|') >= 0 ? selected : '| ' + (selected || '列 1') + ' | 列 2 |\n|---|---|\n|  |  |', s, e);
    else if (kind === 'image') this.replaceRawSelection(ta, '![' + (selected || '描述') + '](https://)', s, e);
    else if (kind === 'hr') this.replaceRawSelection(ta, '\n\n---\n\n', e, e);
    else return false;
    return true;
  };


  Editor.prototype.onKey = function (e) {
    if (this.composing || e.isComposing) return;
    var t = e.target;
    var refChip = t && t.closest ? t.closest('.mf-refdef-chip') : null;
    if (refChip && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      var chipCard = refChip.closest('.mf-refdef-data');
      if (chipCard && this.expandRefDef) this.expandRefDef(chipCard);
      return;
    }
    var refSyntax = t && t.closest ? t.closest('.mf-refdef-syntax[contenteditable="true"]') : null;
    if (refSyntax && this.onRefDefSyntaxKey) {
      this.onRefDefSyntaxKey(e, refSyntax);
      return;
    }
    var richView = t && t.closest ? t.closest('.mf-view[contenteditable="true"]') : null;
    var rawSrc = t && t.classList && t.classList.contains('mf-src');
    var codeArea = t && t.classList && t.classList.contains('mf-code-area');
    var langInput = t && t.classList && t.classList.contains('mf-lang-input');
    var mathArea = t && t.classList && t.classList.contains('mf-math-area');

    if (!richView && !rawSrc && !codeArea && !langInput && !mathArea) return;
    if (e.key === 'Escape' && this.ui.isMenuOpen()) return;

    if (!langInput && (e.ctrlKey || e.metaKey) && !e.altKey) {
      var low = e.key.toLowerCase();
      if (!e.shiftKey && low === 'z') {
        e.preventDefault();
        this.doc.undo();
        return;
      }
      if ((e.shiftKey && low === 'z') || (!e.shiftKey && low === 'y')) {
        e.preventDefault();
        this.doc.redo();
        return;
      }
    }

    if (richView) {
      var selection = global.getSelection();
      var context = this.editContext(richView, selection);
      if (context.pre && /^(Enter|Tab|Delete|Backspace)$/.test(e.key)) {
        this.nestedCodeKey(e, richView, context.pre, selection);
        return;
      }
    }

    // Ctrl+Enter: inside a table inserts row below; otherwise commits block or inserts paragraph below code/math
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      if (richView) {
        var sel0 = global.getSelection();
        var cell0 = sel0 && sel0.anchorNode && (sel0.anchorNode.nodeType === 1 ? sel0.anchorNode : sel0.anchorNode.parentElement);
        var inCell0 = cell0 && cell0.closest ? cell0.closest('td,th') : null;
        if (inCell0) {
          e.preventDefault();
          this._activeCell = inCell0;
          this.handleTableAction('rowBelow', inCell0.closest('.mf-table-wrap'));
          return;
        }
      }
      if (codeArea || mathArea) {
        e.preventDefault();
        var curIdx = this.editing;
        if (!this.commit(false)) return;
        var nextP = this.doc.appendEmptyParagraphAfter(curIdx);
        if (nextP >= 0) this.enterKeepingScroll(nextP, { atStart: true });
        return;
      }
      e.preventDefault();
      if (!this.commit(false)) return;
      if (rawSrc) t.blur(); else if (richView) richView.blur();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      this.commit(true);
      if (t && t.blur) t.blur();
      return;
    }

    if (langInput) {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        var cArea = langInput.closest('.mf-code-editor').querySelector('.mf-code-area');
        if (cArea) cArea.focus();
      }
      return;
    }

    if (codeArea || mathArea) {
      this.onWidgetKey(e, t, codeArea);
      return;
    }

    if (richView) {
      this.onRichKey(e, richView);
      return;
    }

    // Raw .mf-src handling
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && (e.key === '[' || e.key === ']'))) {
      e.preventDefault();
      this.indentOutdent(t, e.key === 'Tab' ? e.shiftKey : e.key === ']');
      return;
    }

    if (this.handleRawSrcKey && this.handleRawSrcKey(e, t)) return;

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var curRawBlock = this.doc && this.doc.getBlock ? this.doc.getBlock(this.editing) : null;
      if (curRawBlock && curRawBlock.type === 'html') return;
      var pos = t.selectionStart;
      if (pos !== t.selectionEnd) return;
      var start = t.value.lastIndexOf('\n', pos - 1) + 1;
      var line = t.value.slice(start, pos);
      var m = LIST_MARKER.exec(line);
      if (!m) return;
      e.preventDefault();
      var rest = line.slice(m[0].length);
      if (rest.trim() === '') {
        t.setRangeText('', start, pos, 'end');
        this.autoGrow(t);
        t.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      var nextMarker = m[3] ? (String(parseInt(m[3], 10) + 1) + m[4]) : m[2];
      var prefix = m[1] + nextMarker + (m[5] || ' ');
      var tm = /^(\[[ xX]\])([ \t]+|$)/.exec(rest);
      if (tm) prefix += '[ ] ';
      t.setRangeText('\n' + prefix, pos, pos, 'end');
      this.autoGrow(t);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var up = e.key === 'ArrowUp';
      var p = t.selectionStart;
      if (p !== t.selectionEnd) return;
      var lineStart = t.value.lastIndexOf('\n', p - 1) + 1;
      var lineEnd = t.value.indexOf('\n', p); if (lineEnd === -1) lineEnd = t.value.length;
      var atFirst = lineStart === 0 && p <= lineEnd;
      var atLast = lineEnd === t.value.length && p >= lineStart;
      if (up && !atFirst) return;
      if (!up && !atLast) return;
      e.preventDefault();
      this.moveVertical(up);
    }
  };


  Editor.prototype.placeCaretInInlineOwner = function (owner, atStart) {
    if (!owner || !owner.isConnected) return false;
    var walker = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT, null);
    var first = null, last = null, n;
    while ((n = walker.nextNode())) {
      if (n.parentElement && n.parentElement.closest && n.parentElement.closest('.mf-delimiter')) continue;
      if (!first) first = n;
      last = n;
    }
    var r = document.createRange();
    if (atStart) {
      if (first) r.setStart(first, 0);
      else r.setStart(owner, 0);
    } else {
      if (last) r.setStart(last, last.nodeValue.length);
      else r.setStart(owner, owner.childNodes.length);
    }
    r.collapse(true);
    var sel = global.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    this.updateContext();
    return true;
  };

  Editor.prototype.applyPairedDelimiterMutation = function (owner, role, newRoleText, caretOffset) {
    var group = this.inlineMarkerGroupFor(owner);
    var defaults = inlineDefaultDelimiters(owner);
    var openSpan = group && group.spans.open && group.spans.open.isConnected ? group.spans.open : null;
    var closeSpan = group && group.spans.close && group.spans.close.isConnected ? group.spans.close : null;
    if (role === 'open' && openSpan) openSpan.textContent = newRoleText;
    if (role === 'close' && closeSpan) closeSpan.textContent = newRoleText;
    var openTxt = role === 'open'
      ? newRoleText
      : (openSpan ? cleanDelimiterVal(openSpan.textContent) : (owner.getAttribute('data-mf-open') !== null ? cleanDelimiterVal(owner.getAttribute('data-mf-open')) : defaults.open));
    var closeTxt = role === 'close'
      ? newRoleText
      : (closeSpan ? cleanDelimiterVal(closeSpan.textContent) : (owner.getAttribute('data-mf-close') !== null ? cleanDelimiterVal(owner.getAttribute('data-mf-close')) : defaults.close));
    owner.setAttribute('data-mf-open', openTxt);
    owner.setAttribute('data-mf-close', closeTxt);
    var decision = classifyPairedDelimiters(owner, openTxt, closeTxt);
    if (decision.unwrap) {
      this.unwrapInlineOwner(owner, { region: role, offset: caretOffset }, { openTxt: openTxt, closeTxt: closeTxt });
      return true;
    }
    if (decision.convert) {
      var converted = this.convertInlineOwner(owner, decision.convert, openTxt, closeTxt);
      var newGrp = this.inlineMarkerGroupFor(converted);
      if (newGrp && newGrp.spans[role]) this.placeCaretInSpan(newGrp.spans[role], caretOffset);
      return true;
    }
    if (role === 'open' && openSpan) this.placeCaretInSpan(openSpan, caretOffset);
    else if (role === 'close' && closeSpan) this.placeCaretInSpan(closeSpan, caretOffset);
    this.markChanged();
    return true;
  };

  Editor.prototype.handlePairedDelimiterKey = function (e, view, delimiter, owner) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var role = delimiter.getAttribute('data-mf-role');
    if (role !== 'open' && role !== 'close') return false;
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Enter') {
      e.preventDefault();
      this.placeCaretInInlineOwner(owner, role === 'open');
      return true;
    }

    // Handle Backspace / Delete on a non-collapsed selection within the delimiter
    if (!sel.isCollapsed && (e.key === 'Backspace' || e.key === 'Delete')) {
      var rng = sel.getRangeAt(0);
      if (delimiter.contains(rng.startContainer) && delimiter.contains(rng.endContainer)) {
        e.preventDefault();
        var rS = document.createRange();
        rS.selectNodeContents(delimiter); rS.setEnd(rng.startContainer, rng.startOffset);
        var sPos = cleanDelimiterVal(rS.toString()).length;
        var rE = document.createRange();
        rE.selectNodeContents(delimiter); rE.setEnd(rng.endContainer, rng.endOffset);
        var ePos = cleanDelimiterVal(rE.toString()).length;
        var nextTxt = txt.slice(0, sPos) + txt.slice(ePos);
        this.applyPairedDelimiterMutation(owner, role, nextTxt, sPos);
        return true;
      }
      return false;
    }
    if (!sel.isCollapsed) return false;

    var rPos = document.createRange();
    rPos.selectNodeContents(delimiter);
    rPos.setEnd(sel.anchorNode, sel.anchorOffset);
    var pos = cleanDelimiterVal(rPos.toString()).length;

    if (e.key === 'Backspace') {
      if (pos > 0) {
        e.preventDefault();
        var bsTxt = txt.slice(0, pos - 1) + txt.slice(pos);
        this.applyPairedDelimiterMutation(owner, role, bsTxt, pos - 1);
        return true;
      }
      if (role === 'open') {
        var prevTxt = delimiter.previousSibling;
        if (prevTxt && prevTxt.nodeType === 3) {
          var cleanPrev = prevTxt.nodeValue.replace(/\u200b/g, '');
          if (cleanPrev.length > 0) {
            e.preventDefault();
            prevTxt.nodeValue = cleanPrev.slice(0, -1);
            this.placeCaretInSpan(delimiter, 0);
            this.markChanged();
            return true;
          }
        }
        return false;
      }
      if (role === 'close') {
        e.preventDefault();
        var wLast = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT, null);
        var lastT = null, tn;
        while ((tn = wLast.nextNode())) {
          if (tn.parentElement && tn.parentElement.closest && tn.parentElement.closest('.mf-delimiter')) continue;
          if (tn.nodeValue.replace(/\u200b/g, '').length > 0) lastT = tn;
        }
        if (lastT) {
          var cleanVal = lastT.nodeValue.replace(/\u200b/g, '');
          lastT.nodeValue = cleanVal.slice(0, -1);
          var rl = document.createRange();
          rl.setStart(lastT, lastT.nodeValue.length);
          rl.collapse(true);
          sel.removeAllRanges(); sel.addRange(rl);
          this.markChanged();
          this.updateContext();
        } else {
          this.placeCaretInInlineOwner(owner, false);
        }
        return true;
      }
    }

    if (e.key === 'Delete') {
      if (pos < txt.length) {
        e.preventDefault();
        var delTxt = txt.slice(0, pos) + txt.slice(pos + 1);
        this.applyPairedDelimiterMutation(owner, role, delTxt, pos);
        return true;
      }
      if (role === 'open') {
        e.preventDefault();
        var wFirst = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT, null);
        var firstT = null, fn;
        while ((fn = wFirst.nextNode())) {
          if (fn.parentElement && fn.parentElement.closest && fn.parentElement.closest('.mf-delimiter')) continue;
          if (fn.nodeValue.replace(/\u200b/g, '').length > 0) { firstT = fn; break; }
        }
        if (firstT) {
          var cleanF = firstT.nodeValue.replace(/\u200b/g, '');
          firstT.nodeValue = cleanF.slice(1);
          var rf = document.createRange();
          rf.setStart(firstT, 0);
          rf.collapse(true);
          sel.removeAllRanges(); sel.addRange(rf);
          this.markChanged();
          this.updateContext();
        } else {
          this.placeCaretInInlineOwner(owner, true);
        }
        return true;
      }
      if (role === 'close') {
        var nextTxtNode = delimiter.nextSibling;
        if (nextTxtNode && nextTxtNode.nodeType === 3) {
          var cleanNext = nextTxtNode.nodeValue.replace(/\u200b/g, '');
          if (cleanNext.length > 0) {
            e.preventDefault();
            nextTxtNode.nodeValue = cleanNext.slice(1);
            this.placeCaretInSpan(delimiter, txt.length);
            this.markChanged();
            return true;
          }
        }
        return false;
      }
    }

    if (!e.shiftKey && e.key === 'ArrowLeft') {
      if (role === 'open' && pos === 0) {
        var pSib = delimiter.previousSibling;
        if (pSib && pSib.nodeType === 3) {
          e.preventDefault();
          var rPL = document.createRange();
          rPL.setStart(pSib, Math.max(0, pSib.nodeValue.length - 1));
          rPL.collapse(true);
          sel.removeAllRanges(); sel.addRange(rPL);
          this.updateContext();
          return true;
        }
      } else if (role === 'close' && pos === 0) {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, false);
        return true;
      }
    }

    if (!e.shiftKey && e.key === 'ArrowRight') {
      if (role === 'open' && pos >= txt.length) {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, true);
        return true;
      } else if (role === 'close' && pos >= txt.length) {
        var nSib = delimiter.nextSibling;
        if (nSib && nSib.nodeType === 3) {
          e.preventDefault();
          var stepOff = nSib.nodeValue.charAt(0) === '\u200b'
            ? Math.min(nSib.nodeValue.length, 2)
            : Math.min(1, nSib.nodeValue.length);
          var rNR = document.createRange();
          rNR.setStart(nSib, stepOff);
          rNR.collapse(true);
          sel.removeAllRanges(); sel.addRange(rNR);
          this.updateContext();
          return true;
        }
      }
    }

    return false;
  };

  Editor.prototype.handlePairedOwnerBoundaryKey = function (e, view, sel, anchor, anchorEl) {
    if (!sel || !sel.isCollapsed || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.shiftKey) return false;

    // 1. Caret is inside a paired inline element (e.g. <strong>|XXX</strong> or <strong>XXX|</strong>)
    var cur = anchorEl;
    var insideOwner = null;
    while (cur && cur !== view) {
      if (isPairedInlineOwner(cur)) { insideOwner = cur; break; }
      cur = cur.parentElement;
    }
    if (insideOwner) {
      var rBefore = document.createRange();
      rBefore.selectNodeContents(insideOwner);
      rBefore.setEnd(anchor, sel.anchorOffset);
      var beforeLen = fragmentVisibleText(rBefore.cloneContents()).length;

      var rAfter = document.createRange();
      rAfter.selectNodeContents(insideOwner);
      rAfter.setStart(anchor, sel.anchorOffset);
      var afterLen = fragmentVisibleText(rAfter.cloneContents()).length;

      if (beforeLen === 0 && (e.key === 'Backspace' || e.key === 'ArrowLeft')) {
        var grpL = this.inlineMarkerGroupFor(insideOwner);
        if (!grpL) { this.updateContext(); grpL = this.inlineMarkerGroupFor(insideOwner); }
        var openSp = grpL && grpL.spans.open && grpL.spans.open.isConnected ? grpL.spans.open : null;
        var openVal = openSp ? cleanDelimiterVal(openSp.textContent) : inlineDefaultDelimiters(insideOwner).open;
        if (e.key === 'Backspace' && openVal.length > 0) {
          e.preventDefault();
          this.applyPairedDelimiterMutation(insideOwner, 'open', openVal.slice(0, -1), openVal.length - 1);
          return true;
        }
        if (e.key === 'ArrowLeft' && openSp && openVal.length > 0) {
          e.preventDefault();
          this.placeCaretInSpan(openSp, Math.max(0, openVal.length - 1));
          return true;
        }
      }
      if (afterLen === 0 && (e.key === 'Delete' || e.key === 'ArrowRight')) {
        var grpR = this.inlineMarkerGroupFor(insideOwner);
        if (!grpR) { this.updateContext(); grpR = this.inlineMarkerGroupFor(insideOwner); }
        var closeSp = grpR && grpR.spans.close && grpR.spans.close.isConnected ? grpR.spans.close : null;
        var closeVal = closeSp ? cleanDelimiterVal(closeSp.textContent) : inlineDefaultDelimiters(insideOwner).close;
        if (e.key === 'Delete' && closeVal.length > 0) {
          e.preventDefault();
          this.applyPairedDelimiterMutation(insideOwner, 'close', closeVal.slice(1), 0);
          return true;
        }
        if (e.key === 'ArrowRight' && closeSp && closeVal.length > 0) {
          e.preventDefault();
          this.placeCaretInSpan(closeSp, Math.min(1, closeVal.length));
          return true;
        }
      }
    }

    // 2. Caret is right outside a paired inline element (or its delimiter)
    var prevAdj = null, nextAdj = null;
    if (anchor && anchor.nodeType === 3) {
      var bTxt = anchor.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '');
      var aTxt = anchor.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '');
      if (bTxt === '') {
        prevAdj = anchor.previousSibling;
        while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      }
      if (aTxt === '') {
        nextAdj = anchor.nextSibling;
        while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
      }
    } else if (anchor && anchor.nodeType === 1 && !anchor.classList.contains('mf-delimiter')) {
      prevAdj = anchor.childNodes[sel.anchorOffset - 1] || null;
      while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      nextAdj = anchor.childNodes[sel.anchorOffset] || null;
      while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
    }

    if (prevAdj && prevAdj.nodeType === 1 && (e.key === 'Backspace' || e.key === 'ArrowLeft')) {
      var prevOwner = null, prevCloseSp = null;
      if (prevAdj.classList.contains('mf-delimiter-close')) {
        var pid = prevAdj.getAttribute('data-mf-for');
        var candP = pid ? view.querySelector('[data-mf-inline-id="' + pid + '"]') : null;
        if (isPairedInlineOwner(candP)) { prevOwner = candP; prevCloseSp = prevAdj; }
      } else if (isPairedInlineOwner(prevAdj)) {
        prevOwner = prevAdj;
        var pg = this.inlineMarkerGroupFor(prevOwner);
        prevCloseSp = pg && pg.spans.close && pg.spans.close.isConnected ? pg.spans.close : null;
      }
      if (prevOwner) {
        if (e.key === 'Backspace') {
          var cVal = prevCloseSp
            ? cleanDelimiterVal(prevCloseSp.textContent)
            : (prevOwner.getAttribute('data-mf-close') !== null ? cleanDelimiterVal(prevOwner.getAttribute('data-mf-close')) : inlineDefaultDelimiters(prevOwner).close);
          if (cVal.length > 0) {
            e.preventDefault();
            this.applyPairedDelimiterMutation(prevOwner, 'close', cVal.slice(0, -1), cVal.length - 1);
            return true;
          }
        } else if (e.key === 'ArrowLeft' && prevCloseSp) {
          var cLen = cleanDelimiterVal(prevCloseSp.textContent).length;
          e.preventDefault();
          if (cLen > 0) this.placeCaretInSpan(prevCloseSp, Math.max(0, cLen - 1));
          else this.placeCaretInInlineOwner(prevOwner, false);
          return true;
        }
      }
    }

    if (nextAdj && nextAdj.nodeType === 1 && (e.key === 'Delete' || e.key === 'ArrowRight')) {
      var nextOwner = null, nextOpenSp = null;
      if (nextAdj.classList.contains('mf-delimiter-open')) {
        var nid = nextAdj.getAttribute('data-mf-for');
        var candN = nid ? view.querySelector('[data-mf-inline-id="' + nid + '"]') : null;
        if (isPairedInlineOwner(candN)) { nextOwner = candN; nextOpenSp = nextAdj; }
      } else if (isPairedInlineOwner(nextAdj)) {
        nextOwner = nextAdj;
        var ng = this.inlineMarkerGroupFor(nextOwner);
        nextOpenSp = ng && ng.spans.open && ng.spans.open.isConnected ? ng.spans.open : null;
      }
      if (nextOwner) {
        if (e.key === 'Delete') {
          var oVal = nextOpenSp
            ? cleanDelimiterVal(nextOpenSp.textContent)
            : (nextOwner.getAttribute('data-mf-open') !== null ? cleanDelimiterVal(nextOwner.getAttribute('data-mf-open')) : inlineDefaultDelimiters(nextOwner).open);
          if (oVal.length > 0) {
            e.preventDefault();
            this.applyPairedDelimiterMutation(nextOwner, 'open', oVal.slice(1), 0);
            return true;
          }
        } else if (e.key === 'ArrowRight' && nextOpenSp) {
          var oLen = cleanDelimiterVal(nextOpenSp.textContent).length;
          e.preventDefault();
          if (oLen > 0) this.placeCaretInSpan(nextOpenSp, Math.min(1, oLen));
          else this.placeCaretInInlineOwner(nextOwner, true);
          return true;
        }
      }
    }

    return false;
  };

  Editor.prototype.onRichKey = function (e, richView) {
    var sel = global.getSelection();
    var anchor = sel && sel.anchorNode;
    var context = this.editContext(richView, sel);
    var anchorEl = context.anchor;

    // The key handlers below can edit delimiters, selections and block
    // structure without dispatching beforeinput.
    if (/^(Backspace|Delete|Enter|Tab|\[|\])$/.test(e.key)) this.syncRichHistoryCaret(richView);

    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && sel.isCollapsed &&
        !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !this.composing) {
      var owner = context.owner;
      var backward = e.key === 'Backspace';
      if (owner && owner.matches('td,th') && this.richBoundary(owner, backward)) {
        e.preventDefault();
        return;
      }
      if (owner && owner.tagName === 'LI' && this.listBoundary(richView, owner, backward)) {
        e.preventDefault();
        return;
      }
      if (owner && owner.tagName === 'BLOCKQUOTE' && this.deleteQuoteBoundary(richView, sel, anchorEl, backward)) {
        e.preventDefault();
        return;
      }
      if (anchorEl && anchorEl.closest('.mf-quote-marker')) return;
    }

    // Inline editing inside muted source delimiters (footnote [^id], escape \, heading ### , links, images, paired formats)
    var activeFnDelim = anchorEl && anchorEl.closest ? (anchorEl.closest('.mf-delimiter[data-mf-role]') || anchorEl.closest('.mf-delimiter')) : null;
    if (activeFnDelim && richView.contains(activeFnDelim) &&
        (!sel || sel.isCollapsed || (sel.focusNode && activeFnDelim.contains(sel.focusNode)))) {
      var delimOwnerId = activeFnDelim.getAttribute('data-mf-for');
      var delimFnRef = delimOwnerId ? richView.querySelector('.mf-fnref[data-mf-inline-id="' + delimOwnerId + '"]') : null;
      if (delimFnRef && this.handleFootnoteDelimiterKey(e, richView, activeFnDelim, delimFnRef)) return;
      var delimOwner = delimOwnerId ? richView.querySelector('[data-mf-inline-id="' + delimOwnerId + '"]') : null;
      if (delimOwner && this.handleExtendedDelimiterKey && this.handleExtendedDelimiterKey(e, richView, activeFnDelim, delimOwner)) return;
      if (isPairedInlineOwner(delimOwner) && this.handlePairedDelimiterKey(e, richView, activeFnDelim, delimOwner)) return;
    }
    var activeFnRef = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-fnref') : null;
    if (activeFnRef && richView.contains(activeFnRef) &&
        (!sel || sel.isCollapsed || (sel.focusNode && activeFnRef.contains(sel.focusNode)))) {
      if (this.handleFootnoteKey(e, richView, activeFnRef)) return;
    }
    // Seamless Backspace / Delete / Arrow navigation right at the boundary of a footnote reference
    if (sel && sel.isCollapsed && anchor && anchor.nodeType === 3 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var beforeNodeTxt = anchor.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '');
      var afterNodeTxt = anchor.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '');
      if (beforeNodeTxt === '' && (e.key === 'Backspace' || (!e.shiftKey && e.key === 'ArrowLeft'))) {
        var prevAdj = anchor.previousSibling;
        var prevFn = null;
        if (prevAdj && prevAdj.nodeType === 1) {
          if (prevAdj.classList.contains('mf-fnref')) prevFn = prevAdj;
          else if (prevAdj.classList.contains('mf-delimiter-close')) {
            var prevOwnerId = prevAdj.getAttribute('data-mf-for');
            prevFn = prevOwnerId ? richView.querySelector('.mf-fnref[data-mf-inline-id="' + prevOwnerId + '"]') : null;
          }
        }
        if (prevFn) {
          e.preventDefault();
          var prevSpans = this.fnrefMarkerSpans(prevFn);
          if (e.key === 'Backspace') {
            if (!prevSpans.close) {
              this.focusFootnoteRef(prevFn, { atEnd: true });
              prevSpans = this.fnrefMarkerSpans(prevFn);
            }
            if (prevSpans.close && prevSpans.close.textContent.length > 0) {
              prevSpans.close.textContent = prevSpans.close.textContent.slice(0, -1);
              if (prevSpans.close.textContent !== ']') {
                var pOpenLen = prevSpans.open ? prevSpans.open.textContent.length : 0;
                var pBodyLen = (prevFn.textContent || '').replace(/\u200b/g, '').length;
                this.unwrapFootnoteRef(prevFn, pOpenLen + pBodyLen);
              } else {
                this.syncMarkerState();
                this.markChanged();
                this.placeCaretInSpan(prevSpans.close, prevSpans.close.textContent.length);
              }
            } else {
              var pAnchor = this.ensureFootnoteAnchor(prevFn);
              var pBody = (pAnchor.textContent || '').replace(/\u200b/g, '');
              if (pBody.length > 0) {
                pAnchor.textContent = pBody.slice(0, -1) || '\u200b';
                this.syncFootnoteRef(prevFn);
                this.focusFootnoteRef(prevFn, { atEnd: true });
                this.markChanged();
              } else if (prevSpans.open && prevSpans.open.textContent.length > 0) {
                prevSpans.open.textContent = prevSpans.open.textContent.slice(0, -1);
                this.syncMarkerState();
                this.markChanged();
                if (prevSpans.open.textContent.length > 0) this.placeCaretInSpan(prevSpans.open, prevSpans.open.textContent.length);
                else this.unwrapFootnoteRef(prevFn, 0);
              } else {
                this.unwrapFootnoteRef(prevFn, 0);
              }
            }
          } else {
            // ArrowLeft right after [6] or [^6]
            if (!prevSpans.close) {
              this.focusFootnoteRef(prevFn, { atEnd: true });
              prevSpans = this.fnrefMarkerSpans(prevFn);
              if (prevSpans.close && prevSpans.close.textContent.length > 0) {
                this.placeCaretInSpan(prevSpans.close, prevSpans.close.textContent.length);
              }
            } else if (prevSpans.close.textContent.length > 1) {
              this.placeCaretInSpan(prevSpans.close, prevSpans.close.textContent.length - 1);
            } else {
              this.focusFootnoteRef(prevFn, { atEnd: true });
            }
          }
          return;
        }
      }
      if (afterNodeTxt === '' && (e.key === 'Delete' || (!e.shiftKey && e.key === 'ArrowRight'))) {
        var nextAdj = anchor.nextSibling;
        var nextFn = null;
        if (nextAdj && nextAdj.nodeType === 1) {
          if (nextAdj.classList.contains('mf-fnref')) nextFn = nextAdj;
          else if (nextAdj.classList.contains('mf-delimiter-open')) {
            var nextOwnerId = nextAdj.getAttribute('data-mf-for');
            nextFn = nextOwnerId ? richView.querySelector('.mf-fnref[data-mf-inline-id="' + nextOwnerId + '"]') : null;
          }
        }
        if (nextFn) {
          e.preventDefault();
          var nextSpans = this.fnrefMarkerSpans(nextFn);
          if (e.key === 'Delete') {
            if (!nextSpans.open) {
              this.focusFootnoteRef(nextFn, { atStart: true });
              nextSpans = this.fnrefMarkerSpans(nextFn);
            }
            if (nextSpans.open && nextSpans.open.textContent.length > 0) {
              nextSpans.open.textContent = nextSpans.open.textContent.slice(1);
              if (nextSpans.open.textContent !== '[^') {
                this.unwrapFootnoteRef(nextFn, 0);
              } else {
                this.syncMarkerState();
                this.markChanged();
                this.placeCaretInSpan(nextSpans.open, 0);
              }
            } else {
              var nAnchor = this.ensureFootnoteAnchor(nextFn);
              var nBody = (nAnchor.textContent || '').replace(/\u200b/g, '');
              if (nBody.length > 0) {
                nAnchor.textContent = nBody.slice(1) || '\u200b';
                this.syncFootnoteRef(nextFn);
                this.focusFootnoteRef(nextFn, { atStart: true });
                this.markChanged();
              } else {
                this.unwrapFootnoteRef(nextFn, 0);
              }
            }
          } else {
            // ArrowRight right before [6] or [^6]
            if (!nextSpans.open) {
              this.focusFootnoteRef(nextFn, { atStart: true });
              nextSpans = this.fnrefMarkerSpans(nextFn);
              if (nextSpans.open && nextSpans.open.textContent.length > 0) {
                this.placeCaretInSpan(nextSpans.open, 0);
              }
            } else if (nextSpans.open.textContent.length > 1) {
              this.placeCaretInSpan(nextSpans.open, 1);
            } else {
              this.focusFootnoteRef(nextFn, { atStart: true });
            }
          }
          return;
        }
      }
    }

    // Seamless Backspace / Delete / Arrow editing across extended, comment, raw HTML & paired inline delimiters
    if (this.handleCommentBoundaryKey && this.handleCommentBoundaryKey(e, richView, sel, anchor, anchorEl)) return;
    if (this.handleInlineHtmlRawBoundaryKey && this.handleInlineHtmlRawBoundaryKey(e, richView, sel, anchor, anchorEl)) return;
    if (this.handleExtendedOwnerBoundaryKey && this.handleExtendedOwnerBoundaryKey(e, richView, sel, anchor, anchorEl)) return;
    if (this.handlePairedOwnerBoundaryKey(e, richView, sel, anchor, anchorEl)) return;

    // Literal bracket selection wrap (non-Markdown punctuation pairing only; never covertly applies Markdown formatting)
    if (sel && !sel.isCollapsed && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      if (!(anchorEl && anchorEl.closest('code, .mf-delimiter, .mf-raw-delim, .mf-inline-html-raw, .mf-comment-delim'))) {
        var rWrap = sel.getRangeAt(0);
        var bracketPairs = { '(': ')', '[': ']', '{': '}', '"': '"', '（': '）', '【': '】', '《': '》', '「': '」', '『': '』', '“': '”' };
        if (bracketPairs[e.key]) {
          e.preventDefault();
          this.syncRichHistoryCaret(richView);
          var wrappedText = e.key + rWrap.toString() + bracketPairs[e.key];
          this.exec('insertText', wrappedText);
          this.finishRichInput(richView, STRUCTURAL_HISTORY, false, wrappedText);
          return;
        }
      }
    }

    // Table keyboard navigation (Tab / Shift+Tab / Enter)
    var inCell = anchorEl && anchorEl.closest ? anchorEl.closest('td,th') : null;
    if (inCell) {
      this._activeCell = inCell;
      var tbl = inCell.closest('table');
      if (e.key === 'Tab') {
        e.preventDefault();
        var allCells = Array.from(tbl.querySelectorAll('th,td'));
        var ci = allCells.indexOf(inCell);
        if (!e.shiftKey) {
          if (ci + 1 < allCells.length) this.focusCell(allCells[ci + 1], false);
          else {
            this.handleTableAction('rowBelow', inCell.closest('.mf-table-wrap'));
            var updatedCells = tbl.rows[tbl.rows.length - 1].cells;
            if (updatedCells[0]) this.focusCell(updatedCells[0], true);
          }
        } else if (ci > 0) {
          this.focusCell(allCells[ci - 1], false);
        }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        var curRow = inCell.parentElement;
        var nextRowIdx = curRow.rowIndex + 1;
        if (nextRowIdx < tbl.rows.length) {
          this.focusCell(tbl.rows[nextRowIdx].cells[inCell.cellIndex], false);
        } else {
          this.handleTableAction('rowBelow', inCell.closest('.mf-table-wrap'));
        }
        return;
      }
    }

    // Tab / Shift+Tab / Ctrl+[ / Ctrl+]
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && (e.key === '[' || e.key === ']'))) {
      e.preventDefault();
      var out = e.key === 'Tab' ? e.shiftKey : e.key === ']';
      if (anchorEl && anchorEl.closest('li')) this.exec(out ? 'outdent' : 'indent');
      else this.exec('insertText', out ? '' : '  ');
      this.normalizeRichView(richView);
      this.markChanged();
      return;
    }

    // Enter handling in Rich Mode
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (this.handleRichEnter(e, richView, sel, anchorEl, context.owner)) return;
    }

    // Full-block selection deletion (e.g. Ctrl+A or drag-select all + Backspace/Delete)
    if ((e.key === 'Backspace' || e.key === 'Delete') && sel && sel.rangeCount && !sel.isCollapsed && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!inCell && this.isFullViewSelection(richView, sel.getRangeAt(0))) {
        e.preventDefault();
        this.clearRichView(richView);
        return;
      }
    }

    // Backspace / Delete at block boundaries
    var insideNote = anchorEl && anchorEl.closest('.mf-fn-body');
    if (e.key === 'Backspace' && sel && sel.isCollapsed && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (insideNote && this.richBoundary(richView, true)) { e.preventDefault(); return; }
      if (!insideNote && this.handleRichBackspace(e, richView, sel, anchorEl)) return;
    }
    if (e.key === 'Delete' && sel && sel.isCollapsed && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (this.richBoundary(richView, false)) {
        if (insideNote) { e.preventDefault(); return; }
        if (this.mergeWithNextBlock(richView)) { e.preventDefault(); return; }
        if (anchorEl && anchorEl.closest && anchorEl.closest('.mf-comment')) { e.preventDefault(); return; }
      }
    }

    // ArrowUp / ArrowDown across blocks
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var up = e.key === 'ArrowUp';
      if (inCell) {
        var rIdx = inCell.parentElement.rowIndex;
        var totR = inCell.closest('table').rows.length;
        if ((up && rIdx === 0) || (!up && rIdx === totR - 1)) {
          e.preventDefault();
          this.moveVertical(up, !up);
        }
        return;
      }
      if (this.richBoundary(richView, up)) {
        e.preventDefault();
        this.moveVertical(up);
      } else {
        var self = this;
        requestAnimationFrame(function () { self.keepTypewriterScroll(); });
      }
    }
  };

  Editor.prototype.handleRichEnter = function (e, view, sel, anchorEl, owner) {
    if (!sel || !sel.rangeCount) return false;
    if (this.handleCommentEnter && this.handleCommentEnter(e, view, sel, anchorEl)) return true;
    if (this.handleInlineHtmlRawEnter && this.handleInlineHtmlRawEnter(e, view, sel, anchorEl)) return true;
    var range = sel.getRangeAt(0);

    var noteBody = anchorEl && anchorEl.closest('.mf-fn-body');
    var noteParagraph = noteBody && anchorEl.closest('p');
    if (noteParagraph && noteParagraph.parentElement === noteBody && !e.shiftKey) {
      e.preventDefault();
      range.deleteContents();
      var tail = document.createRange();
      tail.selectNodeContents(noteParagraph);
      tail.setStart(range.endContainer, range.endOffset);
      var nextNoteParagraph = document.createElement('p');
      nextNoteParagraph.className = 'mf-p';
      nextNoteParagraph.appendChild(tail.extractContents());
      if (!nextNoteParagraph.firstChild) nextNoteParagraph.appendChild(document.createElement('br'));
      if (!noteParagraph.firstChild) noteParagraph.appendChild(document.createElement('br'));
      noteParagraph.after(nextNoteParagraph);
      this.placeCaret(nextNoteParagraph, true);
      this.markChanged();
      return true;
    }

    if (e.shiftKey && anchorEl && anchorEl.closest('p,li,h1,h2,h3,h4,h5,h6')) {
      // Shift+Enter inserts a hard break <br> inside the same paragraph/heading
      e.preventDefault();
      range.deleteContents();
      var br = document.createElement('br');
      range.insertNode(br);
      var zw = document.createTextNode('\u200b');
      br.parentNode.insertBefore(zw, br.nextSibling);
      var brRange = document.createRange();
      brRange.setStart(zw, 1); brRange.collapse(true);
      sel.removeAllRanges(); sel.addRange(brRange);
      this.markChanged();
      return true;
    }

    if (owner && owner.tagName === 'LI') return this.enterListItem(e, view, owner, sel);

    // 2. Inside Blockquote
    var bq = owner && owner.tagName === 'BLOCKQUOTE' ? owner : null;
    if (bq && view.contains(bq)) {
      if (e.shiftKey) return false;
      var qP = anchorEl.closest('p');
      if (qP && qP.parentElement === bq && qP.contains(range.endContainer) && qP.contains(range.startContainer)) {
        if (isQuoteParagraphEmpty(qP) && !qP.nextElementSibling) {
          e.preventDefault();
          this.liftQuoteLine(view, bq, qP);
          return true;
        }

        // Split paragraph inside the same blockquote so paragraphs stay connected (> abc\n>\n> d)
        e.preventDefault();
        this.updateInlineMarkers(null, []);
        range = sel.getRangeAt(0);
        var curMarker = qP.querySelector(':scope > .mf-quote-marker');
        if (curMarker && (curMarker.contains(range.startContainer) || curMarker.contains(range.endContainer))) {
          range = document.createRange();
          range.setStartAfter(curMarker);
          range.collapse(true);
        } else {
          range.deleteContents();
        }
        var tailRange = document.createRange();
        tailRange.selectNodeContents(qP);
        tailRange.setStart(range.endContainer, range.endOffset);
        var tailFrag = tailRange.extractContents();
        var strayQm = tailFrag.querySelectorAll('.mf-quote-marker');
        for (var sq = 0; sq < strayQm.length; sq++) strayQm[sq].remove();

        if (isQuoteParagraphEmpty(qP) && !qP.querySelector('br')) {
          qP.appendChild(document.createElement('br'));
        }

        var newQP = document.createElement('p');
        newQP.className = 'mf-p';
        if (curMarker) newQP.appendChild(createQuoteMarker(curMarker.textContent));
        newQP.appendChild(tailFrag);
        qP.parentNode.insertBefore(newQP, qP.nextSibling);
        this.normalizeRichView(view);
        this.prepareQuoteMarkers(view);
        this.placeCaretInQuoteParagraph(newQP, true);
        this.markChanged(STRUCTURAL_HISTORY);
        this.keepTypewriterScroll();
        return true;
      }
      var self = this;
      requestAnimationFrame(function () {
        if (self.editing >= 0 && self.rich) {
          self.normalizeRichView(view);
          self.prepareQuoteMarkers(view);
          self.markChanged();
        }
      });
      return false;
    }

    // 3. Top-level Heading or Paragraph
    var host = anchorEl && anchorEl.closest ? anchorEl.closest('h1,h2,h3,h4,h5,h6,p') : null;
    if (!host || host.parentElement !== view) return false;

    // Standard Typora block split on Enter (Heading -> Heading + Paragraph; Paragraph -> Paragraph + Paragraph)
    e.preventDefault();
    this.updateInlineMarkers(null, []);
    range = sel.getRangeAt(0);
    range.deleteContents();

    var rightRange = document.createRange();
    rightRange.selectNodeContents(host);
    rightRange.setStart(range.endContainer, range.endOffset);
    var rightFrag = rightRange.extractContents();

    // The live view may hold several top-level blocks (e.g. multi-line plain paste makes sibling <p>s
    // before commit). Keep every sibling: all content before the caret goes left, all content after goes right.
    var hasSiblings = view.children.length > 1;
    var leftDiv = document.createElement('div');
    for (var ls = view.firstChild; ls && ls !== host; ls = ls.nextSibling) leftDiv.appendChild(ls.cloneNode(true));
    leftDiv.appendChild(host.cloneNode(true));
    var rightP = document.createElement('p');
    rightP.className = 'mf-p';
    rightP.appendChild(rightFrag);
    var rightDiv = document.createElement('div');
    rightDiv.appendChild(rightP);
    for (var rs = host.nextSibling; rs; rs = rs.nextSibling) rightDiv.appendChild(rs.cloneNode(true));

    var opts = Object.assign(this.ui.getRenderOpts(), { hadNewline: true });
    var leftMd = MF.viewToMarkdown(leftDiv, opts).trim();
    var rightMd = MF.viewToMarkdown(rightDiv, opts).trim();
    // Caret at the end of a host that still has following siblings: the new empty line must sit between them.
    var rightHostDiv = document.createElement('div');
    rightHostDiv.appendChild(rightP.cloneNode(true));
    var needEmptyBeforeRight = !!host.nextSibling && !MF.viewToMarkdown(rightHostDiv, opts).trim();

    var splitIdx = this.editing;
    var el = this.viewport.getMountedElement(splitIdx);
    this.endEditSession();
    this.cleanupWidgets(el);

    // Heading with empty left side -> user pressed Enter at start of Heading: insert empty paragraph BEFORE heading!
    if (!hasSiblings && /^H[1-6]$/.test(host.tagName) && (/^#{1,6}$/.test(leftMd) || !cleanBoundary(host.textContent))) {
      var fullHeadingMd = new Array(+host.tagName.slice(1) + 1).join('#') + ' ' + rightMd + '\n';
      this.doc.applyEdit(splitIdx, fullHeadingMd);
      var insertedBefore = this.doc.insertEmptyParagraphBefore(splitIdx);
      if (insertedBefore >= 0) this.enterKeepingScroll(insertedBefore + 2, { atStart: true });
      return true;
    }

    var focusBlockIdx = this.doc.splitBlockIntoTwo(splitIdx, leftMd, rightMd, needEmptyBeforeRight ? { emptyBeforeRight: true } : undefined);
    if (focusBlockIdx >= 0) {
      this.enterKeepingScroll(focusBlockIdx, { atStart: true });
    }
    return true;
  };

  Editor.prototype.handleRichBackspace = function (e, view, _sel, anchorEl) {
    if (!this.richBoundary(view, true)) {
      // Also check if at start of a task item right after checkbox -> remove checkbox!
      var liTask = anchorEl && anchorEl.closest ? anchorEl.closest('li.mf-li-task') : null;
      if (liTask && view.contains(liTask)) {
        var rTest = document.createRange();
        rTest.selectNodeContents(liTask);
        var selNow = global.getSelection();
        rTest.setEnd(selNow.anchorNode, selNow.anchorOffset);
        var f = rTest.cloneContents();
        var ig = f.querySelectorAll('.mf-task,.mf-delimiter');
        for (var i = 0; i < ig.length; i++) ig[i].remove();
        if (cleanBoundary(f.textContent).length === 0) {
          e.preventDefault();
          var cb = liTask.querySelector(':scope > .mf-task');
          if (cb) cb.remove();
          liTask.classList.remove('mf-li-task');
          this.markChanged();
          return true;
        }
      }
      return false;
    }

    var firstChild = view.firstElementChild;
    if (!firstChild) return false;

    // 1. At start of Heading -> convert Heading back to Paragraph (Typora behavior)
    if (/^H[1-6]$/.test(firstChild.tagName)) {
      e.preventDefault();
      this.syncRichHistoryCaret(view);
      this.updateInlineMarkers(null, []);
      var p = document.createElement('p');
      p.className = 'mf-p';
      while (firstChild.firstChild) p.appendChild(firstChild.firstChild);
      firstChild.replaceWith(p);
      this.placeCaret(view, true);
      this.markChanged(STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }

    // 2. At start of List -> unwrap task checkbox first, or unwrap single-item list to paragraph
    if (firstChild.tagName === 'UL' || firstChild.tagName === 'OL') {
      var firstLi = firstChild.querySelector(':scope > li');
      if (firstLi) {
        e.preventDefault();
        var taskCb = firstLi.querySelector(':scope > .mf-task');
        if (taskCb) {
          taskCb.remove();
          firstLi.classList.remove('mf-li-task');
          this.placeCaret(view, true);
          this.markChanged();
          return true;
        }
        if (firstChild.querySelectorAll(':scope > li').length === 1) {
          var pFromLi = firstLi.querySelector(':scope > p');
          if (!pFromLi) {
            pFromLi = document.createElement('p');
            pFromLi.className = 'mf-p';
            while (firstLi.firstChild) pFromLi.appendChild(firstLi.firstChild);
          }
          firstChild.replaceWith(pFromLi);
          this.normalizeRichView(view);
          this.placeCaret(view, true);
          this.markChanged();
          return true;
        }
      }
      return false;
    }

    // At start of Paragraph -> merge into previous block.
    if (firstChild.tagName === 'P') {
      if (this.mergeWithPrevBlock(view)) {
        e.preventDefault();
        return true;
      }
      if ((this.editing === 0 && this.isViewVisuallyEmpty(view)) ||
          (anchorEl && anchorEl.closest && anchorEl.closest('.mf-comment'))) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  };

  Editor.prototype.mergeWithPrevBlock = function (view) {
    var curIdx = this.editing;
    if (curIdx <= 0) return false;
    var prevIdx = curIdx - 1;
    while (prevIdx >= 0 && this.doc.getBlock(prevIdx).type === 'blank') prevIdx--;
    if (prevIdx < 0) return false;

    var prevBlock = this.doc.getBlock(prevIdx);
    this.updateInlineMarkers(null, []);
    var curMd = MF.viewToMarkdown(view, Object.assign(this.ui.getRenderOpts(), { hadNewline: false })).trim();

    // If previous block is HR, Backspace deletes the HR!
    if (prevBlock.type === 'hr') {
      this.endEditSession();
      this.cleanupWidgets(this.viewport.getMountedElement(curIdx));
      var newCurIdx = this.doc.mergeBlocks(prevIdx, curIdx, curMd ? curMd + '\n' : '');
      if (newCurIdx >= 0) this.enterKeepingScroll(newCurIdx, { atStart: true });
      return true;
    }

    var curBlockObj = this.doc.getBlock(curIdx);
    var curHasBlankComment = !!(curBlockObj && curBlockObj.type === 'html' && curBlockObj.isComment &&
      (curBlockObj.hasBlank || /\n[ \t]*\n/.test(curMd)));
    var prevMergeable = prevBlock.type === 'paragraph' || prevBlock.type === 'heading' ||
      (prevBlock.type === 'html' && prevBlock.isComment && !prevBlock.hasBlank);
    if (!prevMergeable || (curHasBlankComment && curMd)) {
      if (!curMd) {
        this.endEditSession();
        this.cleanupWidgets(this.viewport.getMountedElement(curIdx));
        this.doc.removeEmptyBlockAt(curIdx);
        this.enterKeepingScroll(prevIdx, { atStart: false });
        return true;
      }
      return false;
    }

    // Measure plain-text length of prevBlock so we place the caret right at the join seam!
    var prevHtml = prevBlock.empty ? '<p class="mf-p"></p>' : MF.renderBlock(this.doc.getLi(), prevBlock, this.ui.getRenderOpts(), 0);
    var probe = document.createElement('div');
    probe.innerHTML = prevHtml;
    var seamOffset = probe.textContent.replace(/\u200b/g, '').length;

    var prevRaw = prevBlock.empty ? '' : this.doc.getBlockText(prevBlock).replace(/\n+$/, '');
    var mergedRaw = (prevRaw || curMd) ? (prevRaw + curMd) + '\n' : '';

    this.endEditSession();
    this.cleanupWidgets(this.viewport.getMountedElement(curIdx));
    var targetIdx = this.doc.mergeBlocks(prevIdx, curIdx, mergedRaw);
    if (targetIdx >= 0) {
      this.enterKeepingScroll(targetIdx, mergedRaw ? { caretOffset: seamOffset } : { atStart: true });
    }
    return true;
  };

  Editor.prototype.mergeWithNextBlock = function (view) {
    var curIdx = this.editing;
    var nextIdx = curIdx + 1;
    while (nextIdx < this.doc.blockCount() && this.doc.getBlock(nextIdx).type === 'blank') nextIdx++;
    if (nextIdx >= this.doc.blockCount()) return false;
    var nextBlock = this.doc.getBlock(nextIdx);

    this.updateInlineMarkers(null, []);
    var seamOffset = this.textOffsetInView(view);
    var curMd = MF.viewToMarkdown(view, Object.assign(this.ui.getRenderOpts(), { hadNewline: false })).trim();
    var curBlockObj = this.doc.getBlock(curIdx);
    var curHasBlankComment = !!(curBlockObj && curBlockObj.type === 'html' && curBlockObj.isComment &&
      (curBlockObj.hasBlank || /\n[ \t]*\n/.test(curMd)));
    var nextMergeable = nextBlock.type === 'paragraph' || nextBlock.type === 'hr' ||
      (nextBlock.type === 'html' && nextBlock.isComment && !nextBlock.hasBlank);
    if (!curMd && !nextMergeable) {
      var keepNextRaw = this.doc.getBlockText(nextBlock);
      this.endEditSession();
      this.cleanupWidgets(this.viewport.getMountedElement(curIdx));
      var pulledIdx = this.doc.mergeBlocks(curIdx, nextIdx, keepNextRaw);
      if (pulledIdx >= 0) {
        this.enterKeepingScroll(pulledIdx, { atStart: true });
      }
      return true;
    }
    if (!nextMergeable || (curHasBlankComment && nextBlock.type !== 'hr' && !nextBlock.empty)) return false;

    var nextMd = (nextBlock.type === 'hr' || nextBlock.empty) ? '' : this.doc.getBlockText(nextBlock).trim();
    var mergedRaw = (curMd || nextMd) ? (curMd + nextMd) + '\n' : '';

    this.endEditSession();
    this.cleanupWidgets(this.viewport.getMountedElement(curIdx));
    var targetIdx = this.doc.mergeBlocks(curIdx, nextIdx, mergedRaw);
    if (targetIdx >= 0) {
      this.enterKeepingScroll(targetIdx, mergedRaw ? { caretOffset: seamOffset } : { atStart: true });
    }
    return true;
  };

  Editor.prototype.indentOutdent = function (ta, out) {
    var s = ta.selectionStart, en = ta.selectionEnd;
    if (s !== en && ta.value.slice(s, en).indexOf('\n') !== -1) {
      var ls = ta.value.lastIndexOf('\n', s - 1) + 1;
      var le = ta.value.indexOf('\n', en); if (le === -1) le = ta.value.length;
      var seg = ta.value.slice(ls, le);
      var mod = out ? seg.replace(/^([ \t]{1,2}| {1,2})/gm, '') : seg.replace(/^/gm, '  ');
      ta.setRangeText(mod, ls, le, 'select');
    } else if (out) {
      var a = ta.value.lastIndexOf('\n', s - 1) + 1;
      if (ta.value.slice(a, s) === '  ') ta.setRangeText('', a, s, 'end');
    } else {
      ta.setRangeText('  ', s, en, 'end');
    }
    if (ta.classList.contains('mf-src')) this.autoGrow(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  Editor.prototype.moveVertical = function (up, appendAtEnd) {
    var from = this.editing;
    var idx = from;
    for (var guard = 0; guard < this.doc.blockCount(); guard++) {
      idx += up ? -1 : 1;
      if (idx < 0 || idx >= this.doc.blockCount()) {
        if (!appendAtEnd || !this.commit(false)) return false;
        var next = this.doc.appendEmptyParagraphAfter(from);
        if (next < 0) return false;
        this.enterKeepingScroll(next, { atStart: true });
        return true;
      }
      if (this.ui.getMode() === 'source' ? !(this.doc.getBlock(idx).empty && !this.doc.getBlock(idx).raw && this.doc.blockCount() > 1) : this.doc.getBlock(idx).type !== 'blank') break;
    }
    var targetBlock = this.doc.getBlock(idx);
    var targetId = targetBlock ? targetBlock.id : null;
    if (!this.commit(false)) return false;
    var target = (targetId !== null && this.doc.indexOfId) ? this.doc.indexOfId(targetId) : idx;
    if (target < 0) return false;
    this.enterKeepingScroll(target, { atStart: !up });
    return true;
  };

  Editor.prototype.wrapSelection = function (ta, before, after) {
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e), close = after === undefined ? before : after;
    var toggle = before !== '[' && close.indexOf('](') < 0;
    if (toggle && sel.length >= before.length + close.length && sel.indexOf(before) === 0 && sel.slice(-close.length) === close) {
      ta.setRangeText(sel.slice(before.length, sel.length - close.length), s, e, 'select');
    } else if (toggle && s >= before.length && e + close.length <= ta.value.length &&
               ta.value.slice(s - before.length, s) === before && ta.value.slice(e, e + close.length) === close) {
      ta.setRangeText(sel, s - before.length, e + close.length, 'select');
    } else {
      ta.setRangeText(before + sel + close, s, e, 'select');
    }
    try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
    this.autoGrow(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };


  Editor.prototype.selectText = function (view, query, occurrence, focus, caseSensitive) {
    if (!view || !query) return false;
    var walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    var nodes = [], text = '', node;
    while ((node = walker.nextNode())) {
      var parent = node.parentElement;
      if (parent && parent.closest('.katex, .mf-code-bar, .mf-table-tools, script, style, .mf-delimiter, .mf-quote-marker, .mf-fn-label, .mf-fn-back')) continue;
      nodes.push({ node: node, start: text.length });
      text += node.nodeValue;
    }
    var at = -1, from = 0, remaining = occurrence || 0;
    var hay = caseSensitive ? text : text.toLowerCase();
    var needle = caseSensitive ? query : query.toLowerCase();
    do { at = hay.indexOf(needle, from); if (at >= 0) from = at + Math.max(1, needle.length); } while (at >= 0 && remaining-- > 0);
    if (at < 0) return false;
    var end = at + query.length;
    var range = document.createRange(), started = false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], len = n.node.nodeValue.length;
      if (!started && at >= n.start && at < n.start + len) { range.setStart(n.node, at - n.start); started = true; }
      if (started && end >= n.start && end <= n.start + len) { range.setEnd(n.node, end - n.start); break; }
    }
    if (!started) return false;
    var sel = global.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    if (focus !== false) view.focus({ preventScroll: true });
    return true;
  };

  Editor.prototype.hasUncommittedChanges = function () { return !!this.changed; };

  Editor.prototype.isEditing = function () { return this.editing >= 0; };
  Editor.prototype.FORMAT_ACTION = FORMAT_ACTION;
  Editor._internal = {
    STRUCTURAL_HISTORY: STRUCTURAL_HISTORY,
    isQuoteParagraphEmpty: isQuoteParagraphEmpty,
    createQuoteMarker: createQuoteMarker,
    EMBEDDED_CONTENT_SELECTOR: EMBEDDED_CONTENT_SELECTOR,
    RICH_HISTORY_LIMIT: RICH_HISTORY_LIMIT,
    RICH_HISTORY_SKIP: RICH_HISTORY_SKIP,
    RICH_FIXED_CONTENT: RICH_FIXED_CONTENT,
    cleanDelimiterVal: cleanDelimiterVal,
    isPairedInlineOwner: isPairedInlineOwner,
    inlineDefaultDelimiters: inlineDefaultDelimiters,
    sanitizeFootnoteId: sanitizeFootnoteId,
    rawBody: rawBody,
    restoreRawSeparators: restoreRawSeparators,
    richInputHistory: richInputHistory,
    fragmentVisibleText: fragmentVisibleText,
    RICH_BLOCK_TAG_RE: RICH_BLOCK_TAG_RE,
    isMeaningfulInlineNode: isMeaningfulInlineNode,
    restoreSelectionPoints: restoreSelectionPoints,
    wrapInlineRunsInParagraphs: wrapInlineRunsInParagraphs,
    LIST_MARKER: LIST_MARKER,
    cleanBoundary: cleanBoundary,
    isShiftSelection: isShiftSelection,
    visibleTextLength: visibleTextLength
  };

  MF.Editor = Editor;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    require('./editor-delimiters.js');
    require('./editor-context.js');
    require('./editor-structure.js');
    require('./editor-quote.js');
    require('./editor-widgets.js');
    require('./editor-history.js');
    require('./editor-selection.js');
    require('./editor-format.js');
  }
})(typeof window !== 'undefined' ? window : globalThis);
