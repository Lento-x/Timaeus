/* Timaeus editor session, draft lifecycle and command routing. */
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

  Editor.prototype.scheduleContext = function () {
    if (this._contextScheduled) return;
    this._contextScheduled = true;
    var self = this;
    requestAnimationFrame(function () { self._contextScheduled = false; self.updateContext(); });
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
      formats.rawWidget = !!(formats.codeblock || formats.mathblock);
      formats.canIndent = true;
      formats.canOutdent = true;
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
        else if (MF.inline.byTag[tag] && !(tag === 'CODE' && current.parentElement?.tagName === 'PRE')) {
          formats[MF.inline.byTag[tag].kind] = true;
          inline = true;
        }
        else if (tag === 'A' && !current.closest('.mf-fnref')) {
          formats.link = true;
          inline = current.getAttribute('data-mf-autolink') !== 'bare';
        }
        else if (current.classList.contains('katex') || current.classList.contains('mf-math') || current.classList.contains('mf-math-inline')) { formats.mathblock = true; formats.mathinline = true; inline = true; }
        else if (current.hasAttribute && current.hasAttribute('data-mf-raw-open') && !current.closest('.mf-html, .mf-refdef')) { inline = true; }
        if (/^H[1-6]$/.test(tag)) {
          formats[tag.toLowerCase()] = true;
          inline = true;
          if (current.classList.contains('mf-h-empty')) {
            if (MF.editContent.hasContent(current)) current.classList.remove('mf-h-empty');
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
      const owner = MF.editContent.markerOwner(view,delimiter);
      if (owner) walk(owner);
    }
    function walkBoundarySibling(sibling) {
      if (!sibling || sibling.nodeType !== 1) return;
      if (sibling.classList.contains('mf-delimiter')) {
        const owner2 = MF.editContent.markerOwner(view,sibling);
        if (owner2) walk(owner2);
      } else if (sibling.hasAttribute('data-mf-raw-open') || sibling.hasAttribute('data-mf-raw-html') ||
          MF.inline.byTag[sibling.tagName] || /^(A|SPAN|IMG|SUP)$/.test(sibling.tagName)) walk(sibling);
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
    var innerLi = el && el.closest ? el.closest('li') : null;
    if (innerLi && view.contains(innerLi)) {
      var listDepth = 0;
      var walkLi = innerLi;
      while (walkLi && walkLi !== view) {
        if (walkLi.tagName === 'UL' || walkLi.tagName === 'OL') listDepth++;
        walkLi = walkLi.parentElement;
      }
      formats.listDepth = listDepth;
      var innerList = innerLi.parentElement;
      if (innerLi.classList.contains('mf-li-task')) formats.innerListKind = 'tasklist';
      else if (innerList && innerList.tagName === 'OL') formats.innerListKind = 'olist';
      else if (innerList && innerList.tagName === 'UL') formats.innerListKind = 'list';
      Object.assign(formats,this.listCommandState(view,sel));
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
    if (sel.rangeCount && view.contains(sel.focusNode)) {
      const info = this.inspectRange(sel.getRangeAt(0));
      formats.crossCell = info.crossCell;
      formats.inPre = info.inPre;
      formats.sourceLocked = info.sourceLocked;
    }
    this.ui.updateFormatButtons(formats);
    this.ui.updateFloatingBar(sel, view, formats);
  };

  Editor.prototype.isRichBlock = function (b) {
    return this.ui.getMode() !== 'source' && b && (!RAW_TYPES[b.type] || (b.type === 'html' && !!b.isComment)) && b.type !== 'blank';
  };

  if (typeof module !== 'undefined' && module.exports) {
    require('./block-syntax.js');
    require('./edit-content.js');
  }
  const {rawBody,restoreRawSeparators,isContainedRawType,analyzeRawBlockBoundary} = MF.blockSyntax;
  const {visibleTextLength,wrapInlineRunsInParagraphs} = MF.editContent;

  function richInputHistory(type) {
    if (type === 'insertText') return { kind: 'insert' };
    if (type === 'deleteContentBackward' || type === 'deleteContentForward') return { kind: 'delete' };
    return STRUCTURAL_HISTORY;
  }



  var LIST_MARKER = /^([ \t]*)([-*+]|(\d{1,9})([.)]))([ \t]+|$)/;
  function isShiftSelection(e) {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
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

  Editor.prototype.readEdit = function (idx, b, view, ta, cancel, snapshot) {
    var wasRich = this.rich;
    var emptyRich, oldRaw = this.doc.getBlockText(b);
    var newRaw = oldRaw;
    if (!cancel && this.changed && (wasRich ? !view : !ta)) return false;
    if (!cancel && wasRich && this.changed) {
      if (!snapshot) this.syncMarkerState();
      var hadNl = !!b.hadNl || /\n$/.test(oldRaw) || (idx + 1 < this.doc.blockCount());
      const opts = {...this.ui.getRenderOpts(),hadNewline:hadNl};
      newRaw = MF.viewToMarkdown(view, opts);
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

  Editor.prototype.onKey = function (e) {
    if (this.composing || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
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
      if (/^(Enter|Backspace|Delete)$/.test(e.key)) {
        this._inputKey = e;
        setTimeout(() => { if (this._inputKey === e) this._inputKey = null; },0);
      }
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
        this.exitRawBlock(false);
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
      this.onRichKey(e, richView, context);
      return;
    }

    // Raw .mf-src handling
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
        (e.key === '[' || e.key === ']' || e.code === 'BracketLeft' || e.code === 'BracketRight'))) {
      e.preventDefault();
      this.indentOutdent(t, e.key === 'Tab' ? e.shiftKey : (e.key === '[' || e.code === 'BracketLeft'));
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

  // Resolve just the side touched by the key. Invisible caret text is
  // transparent, but a real glyph always belongs to native editing.
  function adjacentNode(sel, backward) {
    const {anchorNode:node,anchorOffset:offset} = sel;
    const step = backward ? 'previousSibling' : 'nextSibling';
    let near;
    if (node?.nodeType === 3) {
      if (visibleTextLength(backward ? node.data.slice(0,offset) : node.data.slice(offset))) return null;
      near = node[step];
    } else if (node?.nodeType === 1 && !node.matches('.mf-delimiter')) {
      near = node.childNodes[backward ? offset-1 : offset];
    }
    while (near?.nodeType === 3 && !visibleTextLength(near.data)) near = near[step];
    return near;
  }

  Editor.prototype.onRichKey = function (e, richView, context) {
    var sel = global.getSelection();
    var anchor = sel && sel.anchorNode;
    context = context || this.editContext(richView, sel);
    var anchorEl = context.anchor;

    // The key handlers below can edit delimiters, selections and block
    // structure without dispatching beforeinput.
    if (/^(Backspace|Delete|Enter|Tab|\[|\])$/.test(e.key)) this.syncRichHistoryCaret(richView);

    var deletion = (e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey;
    var inCell = context.cell;
    if (deletion && context.selected && !inCell && this.isFullViewSelection(richView,sel.getRangeAt(0))) {
      e.preventDefault();
      this.clearRichView(richView);
      return;
    }

    // Inline editing inside muted source delimiters (footnote [^id], escape \, heading ### , links, images, paired formats)
    var activeFnDelim = context.delimiter;
    if (activeFnDelim && richView.contains(activeFnDelim) &&
        (!sel || sel.isCollapsed || (sel.focusNode && activeFnDelim.contains(sel.focusNode)))) {
      const delimOwner = MF.editContent.markerOwner(richView,activeFnDelim);
      if (delimOwner?.matches('.mf-fnref') && this.handleFootnoteKey(e,delimOwner,activeFnDelim)) return;
      if (delimOwner && this.handleDelimiterKey(e,richView,activeFnDelim,delimOwner)) return;
      if (deletion || e.key === 'Enter') {
        // At an unhandled outer edge, don't let the list or browser consume
        // the adjacent structure. Internal edits still use native input.
        if (e.key === 'Enter' || this.richBoundary(activeFnDelim,e.key === 'Backspace')) e.preventDefault();
        return;
      }
    }
    var activeFnRef = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-fnref') : null;
    if (activeFnRef && richView.contains(activeFnRef) &&
        (!sel || sel.isCollapsed || (sel.focusNode && activeFnRef.contains(sel.focusNode)))) {
      if (this.handleFootnoteKey(e,activeFnRef)) return;
    }
    // Compute the direction and neighbour once. The nearest explicit
    // source wins, then paragraph edges, then inline formatting.
    const arrow = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
    if (sel?.isCollapsed && anchorEl && (deletion || arrow)) {
      const backward = e.key === 'Backspace' || e.key === 'ArrowLeft';
      const edge = {backward,arrow,near:adjacentNode(sel,backward)};
      if (anchor.nodeType === 3 && this.adjacentFootnoteKey(e,richView,edge)) return;
      if (this.handleCommentBoundaryKey(e,richView,sel,anchor,anchorEl,edge)) return;
      if (deletion && !e.shiftKey && !context.source && context.owner?.tagName === 'BLOCKQUOTE' &&
          this.quoteKey(richView,sel,anchorEl,e.key)) {
        e.preventDefault();
        return;
      }
      if (this.handleExtendedOwnerBoundaryKey(e,richView,sel,edge,anchorEl)) return;
      if (this.handlePairedOwnerBoundaryKey(e,richView,edge,anchorEl)) return;
    }
    if (deletion && sel?.isCollapsed) {
      if (this.paragraphKey(e,richView,sel,context)) e.preventDefault();
      return;
    }
    if (context.selected && !e.ctrlKey && !e.metaKey && !e.altKey && this.isPairKey(e.key) &&
        this.wrapPunctuation(richView,sel,e.key)) {
      e.preventDefault();
      return;
    }

    if (e.key === 'Enter' && context.source) {
      if (this.handleCommentEnter(e,richView,sel,anchorEl) ||
          this.handleInlineHtmlRawEnter(e,richView,sel,anchorEl)) return;
    }
    // Table keyboard navigation (Tab / Shift+Tab / Enter)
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
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
        (e.key === '[' || e.key === ']' || e.code === 'BracketLeft' || e.code === 'BracketRight'))) {
      e.preventDefault();
      var isTab = e.key === 'Tab';
      var out = isTab ? e.shiftKey : (e.key === '[' || e.code === 'BracketLeft');
      if (anchorEl && anchorEl.closest('li')) {
        var indResult = this.indentListSelection(richView, out);
        if (!indResult.ok && !isTab && indResult.reason === 'no-parent') {
          this.ui.toast('当前列表项上方没有父级项，无法缩进为子列表');
        }
      } else if (isTab) {
        // A text insertion would replace the selection, including inline objects.
        if (!sel || !sel.isCollapsed || activeFnDelim || anchorEl?.closest('.mf-comment,.mf-raw-delim,.mf-inline-html-raw')) return;
        if (out) {
          if (anchor.nodeType !== 3 || !/^ {1,2}$/.test(anchor.data.slice(0, sel.anchorOffset)) ||
              anchor !== anchorEl.closest('p')?.firstChild) return;
          sel.setBaseAndExtent(anchor, 0, anchor, sel.anchorOffset);
          this.exec('delete');
        } else {
          this.exec('insertText', '  ');
        }
        this.normalizeRichView(richView);
        this.markChanged();
      } else {
        this.ui.toast('请先将光标移至列表项内（无序、有序或任务列表）再调整层级');
      }
      return;
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (this.paragraphKey(e,richView,sel,context)) e.preventDefault();
      return;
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


  Editor.prototype.hasUncommittedChanges = function () { return !!this.changed; };

  Editor.prototype.isEditing = function () { return this.editing >= 0; };
  Editor.prototype.FORMAT_ACTION = FORMAT_ACTION;
  MF.editSession = Object.freeze({tableSelection,STRUCTURAL_HISTORY,RICH_HISTORY_LIMIT,
    RICH_HISTORY_SKIP,RICH_FIXED_CONTENT,richInputHistory,isShiftSelection});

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
    require('./editor-structure.js');
    require('./editor-quote.js');
    require('./editor-footnotes.js');
    require('./editor-source.js');
    require('./editor-widgets.js');
    require('./editor-history.js');
    require('./editor-selection.js');
    require('./editor-clipboard.js');
    require('./editor-paste.js');
    require('./editor-format.js');
  }
})(typeof window !== 'undefined' ? window : globalThis);
