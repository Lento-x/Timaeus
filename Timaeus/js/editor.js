/* Timaeus editor session and draft lifecycle. */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  var RAW_TYPES = { code: 1, math: 1, frontmatter: 1, html: 1, refdef: 1 };
  var FORMAT_ACTION = /^(paragraph|bold|italic|underline|strike|code|link|footnote|mark|mathinline|comment|indent|outdent|h[1-6]|list|olist|tasklist|quote|table|codeblock|image|hr|mathblock)$/;
  var STRUCTURAL_HISTORY = { kind: 'structural', forceNew: true };
  var DRAFT_HISTORY_LIMIT = 200;
  var RICH_HISTORY_SKIP = '.mf-delimiter, .mf-table-tools, .mf-comment-toggle';
  var RICH_FIXED_CONTENT = '.mf-code-bar, .katex, .mf-math-inline, .mf-math-block, .mf-fn-label, .mf-fn-back';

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
    this._preedit = null;
    this._draftHistory = null;
    this._applyingHistory = false;
    this._pendingInputType = null;
    this._pendingInputData = null;
    this._executingRichCommand = false;
    this.downX = 0;
    this.downY = 0;
    this.dragged = false;
    this.mouseSelecting = false;
    this.suppressMarkers = false;
    this._activeCell = null;
    this._floatingTableBar = null;
    this._floatingTableWrap = null;
    this._mermaidTimer = null;
    this._editSession = 0;
    this._draftRevision = 0;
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

  Editor.prototype.isRichBlock = function (b) {
    return this.ui.getMode() !== 'source' && b && (!RAW_TYPES[b.type] || (b.type === 'html' && !!b.isComment)) && b.type !== 'blank';
  };

  if (typeof module !== 'undefined' && module.exports) {
    require('./block-syntax.js');
    require('./edit-content.js');
  }
  const {rawBody,isContainedRawType,analyzeRawBlockBoundary} = MF.blockSyntax;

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
      if (b.type === 'list') this.prepareListGaps(view);
      var fixed = view.querySelectorAll(RICH_FIXED_CONTENT);
      for (var i = 0; i < fixed.length; i++) fixed[i].contentEditable = 'false';
      // A nested formula is a fixed block. Give the first following
      // keystroke a paragraph, also when restoring an edit after redo.
      for (const math of view.querySelectorAll('.mf-math-block')) {
        if (math.nextElementSibling?.matches('p')) continue;
        const p = document.createElement('p');
        p.className = 'mf-p';
        p.dataset.mfMathExit = '';
        p.append(document.createElement('br'));
        math.after(p);
      }
      this.prepareFootnoteRefs(view);
      if (this.prepareComments) this.prepareComments(view);
      this.prepareQuoteMarkers(view);
      if (view.querySelector('table')) this.prepareTableTools(view);
      MF.snapshotRichSource(view,b,this.doc.getLi(),this.ui.getRenderOpts());
      if (opts.focus !== false) {
        try { view.focus({ preventScroll: true }); } catch (e) { view.focus(); }
        if (opts.placeCaret) {
          opts.placeCaret(view);
        } else if (opts.caretOffset != null) {
          this.placeCaretAtTextOffset(view, opts.caretOffset);
        } else if (!this.restoreRange(view, range)) {
          this.placeCaret(view, !!opts.atStart);
        }
      }
      this.syncEmptyBlockState(idx, view);
      this.startRichHistory(idx,view);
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
      if (isContainedRawType(b.type)) {
        var initBoundary = analyzeRawBlockBoundary(b.type, ta.value, true);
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
      if (!el.classList.contains('mf-refdef-widget-editing')) this.startFieldHistory(idx,el,ta);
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

  Editor.prototype.markChanged = function (historyOpts,field) {
    if (this.editing < 0) return;
    if (this._applyingHistory) return;
    this._draftRevision++;
    var view = this.rich && this.activeView();
    var hist = this._draftHistory;
    if (hist && !this.composing) this.recordDraftHistory(historyOpts,field);
    var changed = hist && !this.composing ? hist.pos !== 0 : true;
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

  Editor.prototype.endEditSession = function (release) {
    var wasChanged = this.changed;
    this.editing = -1;
    this.rich = false;
    this.changed = false;
    this.composing = false;
    this._editEol = null;
    this._preedit = null;
    this._draftHistory?.observer?.disconnect();
    this._draftHistory = null;
    this._pendingInputType = null;
    this._pendingInputData = null;
    clearTimeout(this._mermaidTimer);
    try { release?.(); }
    catch (error) {
      console.error('Draft cleanup failed',error);
      try { this.viewport.rebuild(); }
      catch (rebuildError) { this.ui.toast('视图刷新失败，请另存副本后重新打开。','error'); }
    }
    try { if (wasChanged) this.window.onDirtyChange(); }
    catch (error) { console.error('Draft notification failed',error); }
    try { this.window.resumeAutoSave(); }
    catch (error) {
      console.error('Auto-save resume failed',error);
      this.ui.toast('自动保存未能恢复，请手动保存。','error');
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

  /* ====================================================================== *
   * Two-Level Rich Input Dispatch
   * ====================================================================== */
  Editor.prototype.finishRichInput = function (view,historyOpts,insertedData) {
    const comment = this.reconcileComments(view), html = this.reconcileInlineHtmlRaw(view);
    const br = this.reconcileTrailingRawBr(view);
    const anchor = () => {
      const node = global.getSelection()?.anchorNode;
      return node?.nodeType === 1 ? node : node?.parentElement;
    };
    const source = anchor()?.closest('.mf-delimiter,.mf-raw-delim,.mf-quote-marker,.mf-comment,.mf-inline-html-raw');
    this.syncMarkerState();
    let reconciled = this.reconcileInlineMarkers(view) || comment.mutated || html.mutated || br;
    if (source?.matches('.mf-delimiter,.mf-raw-delim')) {
      this.repairRawDelimSpans(view);
      if (source.matches('.mf-raw-delim')) reconciled = this.reconcileLevel2Source(view) || reconciled;
    } else if (!source && !comment.unwrapped && !html.unwrapped) {
      this.normalizeLevel1Input(view,insertedData);
      reconciled = this.syncBareAutolinks(view) || reconciled;
      // A typed closing token can complete a raw comment, HTML tag or note.
      if ((!insertedData || /[->\]]/.test(insertedData)) &&
          [...view.querySelectorAll('.mf-raw-delim')].some(n => /<|\[\^/.test(n.textContent))) {
        reconciled = this.reconcileLevel2Source(view) || reconciled;
      }
    }
    const fnref = anchor()?.closest('.mf-fnref');
    if (fnref) this.syncFootnoteRef(fnref, true);
    this.ensureRichViewContainer(view);
    if (reconciled || historyOpts === STRUCTURAL_HISTORY) {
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

  Editor.prototype.hasUncommittedChanges = function () { return !!this.changed; };

  Editor.prototype.isEditing = function () { return this.editing >= 0; };
  Editor.prototype.FORMAT_ACTION = FORMAT_ACTION;
  MF.editSession = Object.freeze({STRUCTURAL_HISTORY,DRAFT_HISTORY_LIMIT,
    RICH_HISTORY_SKIP,RICH_FIXED_CONTENT});

  MF.Editor = Editor;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    require('./source-format.js');
    require('./inline.js');
    require('./editor-transaction.js');
    require('./editor-caret.js');
    require('./editor-events.js');
    require('./editor-markers.js');
    require('./editor-delimiters.js');
    require('./editor-input.js');
    require('./editor-html.js');
    require('./editor-context.js');
    require('./editor-keys.js');
    require('./editor-range.js');
    require('./editor-structure.js');
    require('./editor-quote.js');
    require('./editor-footnotes.js');
    require('./editor-source.js');
    require('./editor-widgets.js');
    require('./editor-history.js');
    require('./editor-selection.js');
    require('./editor-positions.js');
    require('./editor-clipboard.js');
    require('./editor-paste.js');
    require('./editor-format.js');
  }
})(typeof window !== 'undefined' ? window : globalThis);
