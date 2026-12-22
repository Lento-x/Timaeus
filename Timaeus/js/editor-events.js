/* Surface events, composition and pointer actions. See editor-keys for commands. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {STRUCTURAL_HISTORY} = MF.editSession;

  function inputHistory(type) {
    if (type === 'insertText') return { kind: 'insert' };
    if (type === 'deleteContentBackward' || type === 'deleteContentForward') return { kind: 'delete' };
    return STRUCTURAL_HISTORY;
  }

  function isShiftSelection(e) {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
  }

  // At the start of a style Blink inserts into the preceding text node.
  // The first keystroke can precede the selectionchange animation frame.
  // Expose the same opening marker the editor would have shown on that frame.
  function prepareRichInput(editor,view,type) {
    const sel = global.getSelection(), node = sel?.focusNode;
    if (sel?.isCollapsed && view.contains(node) && (!type || type.startsWith('insert'))) {
      if (!sel.focusOffset) {
        const owner = node.nodeType === 1 ? node : node.parentElement;
        if (MF.inline.isWrapper(owner.tagName) && !owner.classList.contains('mf-has-markers')) editor.updateContext();
      } else {
        const offset = MF.editContent.linkCaretOffset(node,sel.focusOffset);
        if (offset !== sel.focusOffset) sel.collapse(node,offset);
      }
    }
    editor.syncRichHistoryCaret(view);
  }

  // Keep the document stable while either a DOM field or EditContext owns
  // a candidate. Only the controls need to react to the temporary lock.
  function setComposing(editor,active) {
    if (editor.composing === active) return;
    editor.composing = active;
    // The highlighter still shows the last confirmed text. Let the native field paint preedit.
    editor._preedit?.target.closest('.mf-code-canvas')?.classList.toggle('mf-preedit',active);
    if (active) {
      editor.ui.hideFloatingBar();
      editor.ui.updateFormatButtons();
    } else editor.scheduleContext();
  }

  Editor.prototype.startComposition = function (target) {
    const active = this.editTarget();
    if (this.composing || !active?.el.contains(target)) return;
    const state = {target};
    if (this.rich) {
      const {view} = active, hist = this._draftHistory;
      prepareRichInput(this,view);
      // Reuse what is already in history. Only an unrecorded DOM change
      // requires a private snapshot, never a second history entry.
      state.entry = hist && !hist.dirty ? hist.entries[hist.pos] : this.captureRichSnapshot(view);
      active.el.classList.remove('mf-empty-block');
    } else if (target.matches('input,textarea')) {
      this.syncFieldCaret(target);
      state.value = target.value;
      state.selection = [target.selectionStart,target.selectionEnd,target.selectionDirection];
    } else if (target.matches('.mf-refdef-syntax')) {
      state.html = target.innerHTML;
      state.caret = this.captureRichCaret(target);
    } else return;
    this._draftRevision++;
    if (state.entry && !global.getSelection()?.isCollapsed) state.range = this.selectedRangeInput(active.view);
    this._preedit = state;
    setComposing(this,true);
  };

  Editor.prototype.finishComposition = function (target,data) {
    const state = this._preedit;
    if (!state || state.target !== target) return;
    setComposing(this,false);
    this._preedit = this._pendingInputType = this._pendingInputData = null;
    const active = this.editTarget();
    if (!active?.el.contains(target)) return;
    if (state.range && data && this.commitRange(state.range,{text:data})) return;
    // A refused replacement has the same rollback as cancelling a candidate.
    if (data === '' || state.range) {
      const focused = target === document.activeElement;
      if (state.entry) this.restoreRichEntry(active.view,state.entry,focused);
      else if (state.selection) {
        if (target.value !== state.value) target.value = state.value;
        target.setSelectionRange(...state.selection);
      } else {
        target.innerHTML = state.html;
        if (focused) this.restoreRichCaret(target,state.caret);
      }
      this.viewport.invalidate(active.idx);
      // A recovery snapshot may have been deferred while this draft was
      // composing. Cancel has no final input event to schedule it again.
      if (this.changed) this.window.scheduleAutoSave();
      else this.window.resumeAutoSave();
      return;
    }
    if (state.entry) this.finishRichInput(active.view,STRUCTURAL_HISTORY,data);
    else if (!state.selection) this.onRefDefSyntaxInput(target);
    else if (target.classList.contains('mf-src')) this.onRawSrcInput(target);
    else this.onWidgetInput(target);
  };

  // A virtual selection has no editable DOM host. Give the IME an empty
  // buffer, never the clipped browser selection or the whole selected book.
  Editor.prototype.syncSelectionInput = function (bounds) {
    if (!global.EditContext) return;
    const host = this.viewport.getScroller();
    if (!bounds || this.editing >= 0 || this.ui.getMode() !== 'live') {
      if (host.editContext) {
        setComposing(this,false);
        host.editContext = null;
      }
      return;
    }
    if (host.editContext || this.mouseSelecting) return;
    const context = new global.EditContext();
    let pending;
    const commit = () => {
      if (host.editContext !== context || !context.text) return;
      const text = context.text, target = pending || this.activeDocSelectionBounds();
      context.updateText(0,text.length,'');
      context.updateSelection(0,0);
      if (target && this.sameDocSelection(target)) this.editDocumentRange(target,{text});
    };
    context.addEventListener('compositionstart',() => {
      if (host.editContext !== context) return;
      pending = this.activeDocSelectionBounds();
      setComposing(this,true);
      const selection = global.getSelection();
      if (selection.rangeCount) {
        const caret = selection.getRangeAt(0).cloneRange();
        caret.collapse(!!pending?.reversed);
        context.updateSelectionBounds(caret.getBoundingClientRect());
      }
    });
    context.addEventListener('textupdate',() => { if (!this.composing) commit(); });
    context.addEventListener('compositionend',() => {
      if (host.editContext !== context) return;
      setComposing(this,false);
      commit();
      pending = null;
    });
    host.editContext = context;
    if (document.activeElement === document.body) host.focus({preventScroll:true});
  };

  Editor.prototype.bind = function () {
    var self = this;
    var c = this.viewport.getContent();
    var scroller = this.viewport.getScroller();

    scroller.addEventListener('mousedown', function (e) {
      if (self.isScrollbarEvent(e) || e.button !== 0) return;
      self.downX = e.clientX; self.downY = e.clientY; self.dragged = false;
      self._dragOrigin = null;
      self._dragLastPoint = null;
      self._deferFocusOutCommit = false;
      self.stopDragScroll();
      self.hideCommentTip();
      var target = e.target;
      if (target.closest('.mf-fn-back') ||
          ((e.ctrlKey || e.metaKey) && target.closest('.mf-fnref, a.mf-link[href^="#"]'))) {
        e.preventDefault();
        return;
      }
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

    c.addEventListener('compositionstart', e => self.startComposition(e.target));
    c.addEventListener('compositionend', e => self.finishComposition(e.target,e.data));

    c.addEventListener('beforeinput', function (e) {
      if (self.composing || e.isComposing || e.defaultPrevented) return;
      if (self.editing < 0 || self._executingRichCommand) return;
      if (self._draftHistory && (e.inputType === 'historyUndo' || e.inputType === 'historyRedo')) {
        e.preventDefault();
        if (e.inputType === 'historyUndo') self.doc.undo();
        else self.doc.redo();
        return;
      }
      if (!self.rich) self.syncFieldCaret(e.target);
      if (self.editing >= 0 && !self.rich && e.target && e.target.classList && e.target.classList.contains('mf-src')) {
        if (self.guardRawSrcBeforeInput && self.guardRawSrcBeforeInput(e, e.target)) return;
      }
      if (!self.rich) return;
      var view = self.activeView();
      if (!view || !view.contains(e.target)) return;
      if (e.cancelable && self.routeBeforeInput(e,view)) return;
      self._pendingInputType = e.inputType;
      self._pendingInputData = typeof e.data === 'string' ? e.data : null;
      prepareRichInput(self,view,e.inputType);
    });

    c.addEventListener('input', function (e) {
      var t = e.target;
      if (!t) return;
      if (self.composing) {
        // The last input before a cancelled composition removes the
        // original selection as well. Never commit that intermediate DOM.
        self.viewport.invalidate(self.editing);
        return;
      }
      if (t.classList.contains('mf-src')) {
        self.onRawSrcInput(t,inputHistory(e.inputType));
      } else if (t.matches('.mf-code-area,.mf-lang-input,.mf-math-area')) {
        self.onWidgetInput(t,inputHistory(e.inputType));
      } else if (!self.rich && t.closest && t.closest('.mf-refdef-syntax[contenteditable="true"]')) {
        self.onRefDefSyntaxInput(t.closest('.mf-refdef-syntax[contenteditable="true"]'));
      } else if (self.rich && !self._executingRichCommand && !t.classList.contains('mf-task')) {
        var view = self.activeView();
        if (!view || !view.contains(t)) return;
        var inputType = e.inputType || self._pendingInputType;
        var inputData = typeof e.data === 'string' ? e.data : self._pendingInputData;
        self._pendingInputType = null;
        self._pendingInputData = null;
        self.finishRichInput(view, inputHistory(inputType), inputData);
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
        if (active && (currentBlockEl.contains(active) || active.closest?.('#toolbar,.dropdown,#ctx-menu,#findbar,.modal-layer,#settings,#outline,#table-tools-float'))) return;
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
      if (e.defaultPrevented || e.isComposing || self.composing || e.keyCode === 229) return;
      if (e.target.closest?.('button,a,#outline')) return;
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
        } else if (self.ui.getMode() !== 'source' && (e.key === 'Enter' || e.key?.length === 1)) {
          if (self.isPairKey(e.key) && (self.hasDocSelection() || self.selectionIndex() === -2)) {
            e.preventDefault();
            self.ui.toast('请在同一段内选择需要包裹的内容。');
            return;
          }
          const bounds = self.selectionBounds();
          if (!bounds) return;
          e.preventDefault();
          self.editDocumentRange(bounds,e.key === 'Enter' ? {enter:true} : {text:e.key});
        }
      }
    });
    // Electron can deliver committed text without a printable keydown.
    document.addEventListener('keypress', function (e) {
      if (self.editing >= 0 || scroller.editContext || e.defaultPrevented || e.isComposing || self.composing ||
          e.target.closest?.('button,a,#outline') ||
          e.ctrlKey || e.metaKey || e.altKey || e.charCode < 32 || self.ui.getMode() === 'source') return;
      const bounds = self.activeDocSelectionBounds();
      if (!bounds) return;
      e.preventDefault();
      self.editDocumentRange(bounds,{text:String.fromCodePoint(e.charCode)});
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

    // The virtualizer observes intrinsic size changes, including late images.
    global.addEventListener('resize', function () { self.updateFloatingTableTools(); });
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
        this.copyText(txt).then(ok => {
          if (!ok || !copy.isConnected) return;
          copy.textContent = '已复制';
          setTimeout(() => { copy.textContent = '复制'; },1200);
        });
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
      if (e.ctrlKey || e.metaKey || (e.detail === 0 && fnRef.contains(document.activeElement))) {
        var targetFnId = this.getFootnoteId(fnRef);
        if (!targetFnId) return;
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
      if (ti >= 0) this.toggleTask(ti,task,e.detail === 0 && task === document.activeElement);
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
    if (link && (e.ctrlKey || e.metaKey || (e.detail === 0 && link === document.activeElement))) { e.preventDefault(); return; }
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

  Editor.prototype.toggleTask = function (idx, checkbox, keyboard) {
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
    const next = raw.slice(0, at) + (checked ? 'x' : ' ') + raw.slice(at + 1);
    const history = keyboard ? {carets:{before:{id:block.id,taskAt:at}}} : undefined;
    if (this.writeEditPlan({first:idx,raw:next,apply:true},history) < 0) {
      checkbox.checked = !checked;
      this.ui.toast('无法修改任务状态，已保留原文。');
    } else if (keyboard) {
      history.carets.after = {id:this.doc.getBlock(idx).id,taskAt:at};
      this.restoreStructuralCaret(history.carets.after);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
