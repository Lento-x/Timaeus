/* Timaeus editor session and draft lifecycle. */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  var RAW_TYPES = { code: 1, math: 1, frontmatter: 1, html: 1, refdef: 1 };
  var FORMAT_ACTION = /^(paragraph|bold|italic|underline|strike|code|link|footnote|mark|mathinline|comment|indent|outdent|h[1-6]|list|olist|tasklist|quote|table|codeblock|image|hr|mathblock)$/;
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
  const {rawBody,restoreRawSeparators,isContainedRawType,analyzeRawBlockBoundary} = MF.blockSyntax;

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

  Editor.prototype.markChanged = function (historyOpts) {
    if (this.editing < 0) return;
    if (this._applyingRichHistory) return;
    this._draftRevision++;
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
    this._richHistory?.observer?.disconnect();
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

  Editor.prototype.readRichDraft = function (idx,b,view,oldRaw = this.doc.getBlockText(b)) {
    let emptyRich;
    var hadNl = !!b.hadNl || /\n$/.test(oldRaw) || (idx + 1 < this.doc.blockCount());
    const opts = {...this.ui.getRenderOpts(),hadNewline:hadNl};
    let newRaw = MF.viewToMarkdown(view, opts);
    if (b.type === 'heading' && view.children.length === 1 && /^H[1-6]$/.test(view.firstElementChild.tagName)) {
      newRaw = MF.blockSyntax.retainHeadingStyle(b, oldRaw, newRaw);
    }
    if (/\r\n/.test(oldRaw)) newRaw = restoreRawSeparators(oldRaw, rawBody(newRaw));
    else if (!oldRaw.includes('\n')) {
      var eol = this._editEol;
      if (!eol && b.empty) {
        var near = idx + 1 < this.doc.blockCount() ? idx + 1 : idx - 1;
        if (near >= 0) eol = this.doc.getBlockText(near).match(/\r?\n/)?.[0];
      }
      if (eol === '\r\n') newRaw = newRaw.replace(/\n/g, '\r\n');
    }
    if (newRaw !== oldRaw && (newRaw === '' || newRaw === '\n' || newRaw === '\r\n')) {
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
    return {newRaw,emptyRich};
  };

  Editor.prototype.readEdit = function (idx, b, view, ta, cancel, snapshot) {
    var wasRich = this.rich;
    var emptyRich, oldRaw = this.doc.getBlockText(b);
    var newRaw = oldRaw;
    if (!cancel && this.changed && (wasRich ? !view : !ta)) return false;
    if (!cancel && wasRich && this.changed) {
      if (!snapshot) this.syncMarkerState();
      ({newRaw,emptyRich} = this.readRichDraft(idx,b,view,oldRaw));
    } else if (!cancel && ta) {
      if ((!this.ui || !this.ui.getMode || this.ui.getMode() !== 'source') && this.containRawEdit &&
          isContainedRawType(b.type)) {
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

  // Snapshot, commit and structural writes must all point to the block
  // that is still mounted, even when the virtualizer recycles a view.
  Editor.prototype.editTarget = function () {
    const idx = this.editing;
    if (idx < 0) return null;
    const el = this.viewport.getMountedElement(idx), b = this.doc.getBlock(idx);
    if (!b || el?.getAttribute('data-id') !== String(b.id)) return null;
    return {idx,b,el,view:el.querySelector('.mf-view'),ta:this.rich ? null : el.querySelector('.mf-src')};
  };

  // The same token guards synchronous writes and deferred UI results.
  Editor.prototype.editVersion = function () {
    const doc = this.doc, idx = this.editing;
    return {idx,id:doc.getBlock(idx)?.id,session:this._editSession,draft:this._draftRevision,docId:doc.getDocId?.(),
      revision:doc.getRevision?.(),epoch:doc.getPartitionEpoch?.(),sequence:doc.getChangeSeq?.()};
  };

  Editor.prototype.isCurrentEdit = function (saved) {
    const live = this.editVersion();
    return Object.keys(live).every(key => live[key] === saved[key]);
  };

  Editor.prototype.snapshotEdit = function () {
    const target = !this.composing && this.editTarget();
    if (!target) return null;
    const {idx,b,view,ta} = target;
    const edit = this.readEdit(idx,b,view,ta,false,true);
    return edit ? {...this.editVersion(),text:edit.emptyRich ? edit.oldRaw : edit.newRaw} : null;
  };

  Editor.prototype.commit = function (cancel) {
    if (this.editing < 0) return true;
    const target = (cancel || !this.composing) && this.editTarget();
    if (!target) return false;
    const {idx,b,el,view,ta} = target, wasRich = this.rich;
    let oldRaw, applied, emptyRich;
    try {
      const edit = this.readEdit(idx,b,view,ta,cancel,false);
      if (!edit) return false;
      ({oldRaw,emptyRich} = edit);
      const {newRaw} = edit;
      if (!cancel && !this.changed && wasRich) this.retainDraftRedo();
      if (newRaw !== oldRaw && !emptyRich) {
        applied = this.writeEditPlan({first:idx,raw:newRaw,apply:true},this.historyBeforeWrite(false)) >= 0;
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
  MF.editSession = Object.freeze({STRUCTURAL_HISTORY,RICH_HISTORY_LIMIT,
    RICH_HISTORY_SKIP,RICH_FIXED_CONTENT});

  MF.Editor = Editor;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    require('./source-format.js');
    require('./inline.js');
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
