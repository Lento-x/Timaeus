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

  // Without an authored summary Chromium retargets the built-in title's
  // pointer events to the details element itself.
  function isDisclosureTitle(target) {
    return target.closest('.mf-html details > summary') ||
      target.matches('.mf-html details:not(:has(> summary))');
  }

  function isShiftSelection(e) {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
  }

  // At the start of a style Blink inserts into the preceding text node.
  // The first keystroke can precede the selectionchange animation frame.
  // Expose the same opening marker the editor would have shown on that frame.
  function prepareRichInput(editor,view,type,data) {
    const sel = global.getSelection(), node = sel?.focusNode;
    if (sel?.isCollapsed && view.contains(node) && (!type || type.startsWith('insert'))) {
      if (!sel.focusOffset) {
        // After a block image Chromium discards collapsed leading spaces
        // when it inserts at the start of the next text node. A temporary
        // caret pad protects those source characters, also after undo.
        if (node.nodeType === 3 && node.previousSibling?.matches?.('img.mf-img') && /^[ \t]/.test(node.data)) {
          node.insertData(0,'\u200b');
          sel.collapse(node,1);
        }
        const owner = node.nodeType === 1 ? node : node.parentElement;
        if (MF.inline.isWrapper(owner.tagName) && !owner.classList.contains('mf-has-markers')) editor.updateContext();
        // At the first letter of a caption, Blink can put '[' into the
        // opening marker instead. Anchor this keystroke on the text side.
        if (node.nodeType === 3 && !node.previousSibling && data?.startsWith('[') &&
            owner.matches(MF.inline.captionLink)) {
          node.insertData(0,'\u200b');
          sel.collapse(node,1);
        }
        // The same caret can be reported before the separator or at the
        // end of the label. Native insertion must stay inside in both cases.
        if (owner.matches('.mf-delimiter-sep,.mf-delimiter-close')) {
          const link = owner.previousSibling;
          if (link?.matches?.('a.mf-link') && link.dataset.mfInlineId === owner.dataset.mfFor) {
            const last = editor.inlineEdge(link,false);
            if (last) sel.collapse(last,MF.editContent.linkCaretOffset(last,last.length));
          }
        }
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
    // Replacing a row or column would detach the IME's range. The
    // disclosure stays usable so the reader can uncover the line above.
    if (editor._activeCell) editor.updateFloatingTableTools();
    editor._preedit?.surface?.classList.toggle('mf-preedit',active);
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
      state.crossesFold = this.prepareImageInput(target);
      prepareRichInput(this,view);
      // Reuse what is already in history. Only an unrecorded DOM change
      // requires a private snapshot, never a second history entry.
      state.entry = hist && !hist.dirty ? hist.entries[hist.pos] : this.captureRichSnapshot(view);
      active.el.classList.remove('mf-empty-block');
    } else if (target.matches('input,textarea')) {
      this.syncFieldCaret(target);
      // The highlighter still shows the last confirmed text. Let the field paint preedit.
      state.surface = target.closest('.mf-code-canvas');
      state.value = target.value;
      state.selection = [target.selectionStart,target.selectionEnd,target.selectionDirection];
    } else if (target.matches('.mf-refdef-syntax')) {
      state.crossesFold = this.prepareRefDefInput(target);
      state.html = target.innerHTML;
      state.caret = this.captureRichCaret(target);
    } else return;
    this._draftRevision++;
    if (state.entry) {
      const sel = global.getSelection();
      if (!sel?.isCollapsed) state.range = this.selectedRangeInput(active.view);
      const {cell} = this.editContext(active.view,sel);
      if (cell?.contains(sel.focusNode) && MF.markers.holdColumnWidths(cell)) state.surface = cell;
    }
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
    if (data === '' || state.range || state.crossesFold) {
      if (state.crossesFold && data) {
        if (state.entry) this.explainImageFold();
        else this.explainRefDefFold();
      }
      const focused = target === document.activeElement;
      if (state.entry) this.restoreRichEntry(active.view,state.entry,focused);
      else if (state.selection) {
        if (target.value !== state.value) target.value = state.value;
        target.setSelectionRange(...state.selection);
      } else {
        if (target._refdefState) target._refdefState.inputSide = null;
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

  // EditContext keeps preedit in a buffer, unlike a contenteditable
  // field. Show it beside the caret, outside #write and its undo history.
  Editor.prototype.paintSelectionInput = function () {
    const host = this.viewport.getScroller(), context = host.editContext;
    const state = this._preedit;
    if (!context || state?.target !== context) return;
    const selection = global.getSelection(), area = host.getBoundingClientRect();
    const caret = selection.rangeCount && selection.getRangeAt(0).cloneRange();
    if (caret) caret.collapse(state.bounds.reversed);
    const rect = caret && caret.getBoundingClientRect();
    const x = rect?.height ? rect.left - area.left : 8;
    const y = rect?.height ? rect.top - area.top : 8;
    let hint = state.hint;
    if (!context.text) {
      hint?.remove();
      state.hint = null;
      if (rect) context.updateSelectionBounds(rect);
      return;
    }
    if (!hint) {
      hint = state.hint = document.createElement('span');
      hint.className = 'mf-selection-preedit';
      hint.setAttribute('aria-hidden','true');
      host.parentElement.append(hint);
    }
    if (hint.textContent !== context.text) hint.textContent = context.text;
    const {width,height} = hint.getBoundingClientRect();
    // Never cover the selected phrase or its next character. A clipped
    // endpoint can be several screens away from the visible selection.
    const onScreen = rect && rect.height && y>=0 && y+rect.height<=host.clientHeight;
    let left = Math.max(6,Math.min(x-5,host.clientWidth-width-6));
    if (!onScreen) {
      const block = host.querySelector('.mf-block:not(.mf-block-blank)');
      const margin = block && block.getBoundingClientRect().left-area.left+parseFloat(getComputedStyle(block).paddingLeft);
      if (margin>=width+16) left=margin-width-10;
    }
    const above = y-height-7;
    const below = y+(rect?.height || 0)+7;
    const top = Math.max(4,Math.min(above>=4 ? above : below,host.clientHeight-height-4));
    hint.style.left = left+'px';
    hint.style.top = top+'px';
    context.updateSelectionBounds(onScreen ? rect :
      new DOMRect(area.left+left+width,area.top+top,1,height));
  };

  function endSelectionInput(editor,context) {
    const state = editor._preedit;
    if (state?.target !== context) return;
    editor._preedit = null;
    state.hint?.remove();
    setComposing(editor,false);
    return state.bounds;
  }

  // A virtual selection has no editable DOM host. Give the IME an empty
  // buffer, never the clipped browser selection or the whole selected book.
  Editor.prototype.syncSelectionInput = function (bounds) {
    if (!global.EditContext) return;
    const host = this.viewport.getScroller();
    if (!bounds || this.editing >= 0 || this.ui.getMode() !== 'live') {
      if (host.editContext) {
        endSelectionInput(this,host.editContext);
        host.editContext = null;
      }
      return;
    }
    if (host.editContext || this.mouseSelecting) return;
    const context = new global.EditContext();
    const commit = target => {
      if (host.editContext !== context || !context.text) return;
      const text = context.text;
      context.updateText(0,text.length,'');
      context.updateSelection(0,0);
      if (target && this.sameDocSelection(target)) this.editDocumentRange(target,{text});
    };
    context.addEventListener('compositionstart',() => {
      if (host.editContext !== context || this.composing) return;
      const bounds = this.activeDocSelectionBounds();
      if (!bounds) return;
      this._preedit = {target:context,bounds};
      this._draftRevision++;
      setComposing(this,true);
      this.paintSelectionInput();
    });
    context.addEventListener('textupdate',() => {
      if (host.editContext !== context) return;
      if (this.composing) this.paintSelectionInput();
      else commit(this.activeDocSelectionBounds());
    });
    context.addEventListener('compositionend',() => {
      if (host.editContext !== context) return;
      // Detaching the context can synchronously emit another, empty end.
      // Release the candidate before entering the replacement path.
      const target = endSelectionInput(this,context);
      if (target) commit(target);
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
      var target = e.target;
      if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && target.closest('.mf-view') &&
          !target.closest('button,input,textarea,select')) {
        e.preventDefault();
        return;
      }
      if (target.closest('.mf-fn-back') ||
          ((e.ctrlKey || e.metaKey) && target.closest('.mf-fnref, a.mf-link[href^="#"]'))) {
        e.preventDefault();
        return;
      }
      if (target.closest('.mf-comment-toggle, .mf-refdef-toggle')) { e.preventDefault(); return; }
      if (isDisclosureTitle(target) || target.closest('[data-copy], [data-refdef-edit], .mf-refdef-chip, .mf-refdef-syntax, .mf-refdef > summary, .mf-frontmatter > summary, .mf-task, .mf-fn-back, button, input, textarea, select')) return;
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
      // Closing a formula or code editor can move the next block out from
      // under the pointer between down and up. Like a link, keep the field
      // focused until click transfers it or a drag really starts.
      const leaving = self.editing >= 0 && !fromEditing && (editView || self.blockIndexFrom(target) !== self.editing);
      const holdField = leaving && !self.rich && anchor && target.closest('.mf-view') &&
        self.ui.getSettings().clickMode === 'single' && !self.composing;
      if (leaving && !holdField && !self.closeSelectionEditor()) return;
      self.clearDocSelection(false);
      if (!anchor) return;

      const manual = holdField || (!fromEditing && !!target.closest('.mf-view a, .mf-fnref, .mf-fn-label'));
      if (manual) e.preventDefault();
      self.startDragSelection(anchor,e.clientX,e.clientY,fromEditing,manual);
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
      if (isDisclosureTitle(e.target) || e.target.closest('.mf-frontmatter > summary, .mf-refdef-data, .mf-refdef-url')) return;
      var mathInline = e.target && e.target.closest ? e.target.closest('.mf-view .katex, .mf-view .mf-math-inline') : null;
      if (mathInline && !e.target.closest('.mf-math-block')) {
        e.preventDefault();
        self.editInlineMath(mathInline);
        return;
      }
      if (self.ui.getSettings().clickMode === 'double') {
        if (e.target.closest('.mf-html:not(.mf-html-source)')) return editHtmlBlock(self,e);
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
      if (!self.rich && e.cancelable && /^(insert|delete)/.test(e.inputType) &&
          e.target?._refdefState && self.prepareRefDefInput(e.target,e.getTargetRanges?.()[0])) {
        e.preventDefault();
        self.explainRefDefFold();
        return;
      }
      if (!self.rich) self.syncFieldCaret(e.target);
      if (self.editing >= 0 && !self.rich && e.target && e.target.classList && e.target.classList.contains('mf-src')) {
        if (self.guardRawSrcBeforeInput && self.guardRawSrcBeforeInput(e, e.target)) return;
      }
      if (!self.rich) return;
      var view = self.activeView();
      if (!view || !view.contains(e.target)) return;
      if (e.cancelable && e.target._imageFold && /^(insert|delete)/.test(e.inputType) &&
          self.prepareImageInput(e.target,e.getTargetRanges?.()[0])) {
        e.preventDefault();
        self.explainImageFold();
        return;
      }
      if (e.cancelable && self.routeBeforeInput(e,view)) return;
      self._pendingInputType = e.inputType;
      self._pendingInputData = typeof e.data === 'string' ? e.data : null;
      prepareRichInput(self,view,e.inputType,self._pendingInputData);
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

    c.addEventListener('keydown', e => self.onKey(e));
    document.addEventListener('paste', function (e) {
      if (c.contains(e.target) || self.activeDocSelectionBounds()) self.onPaste(e);
    });

    c.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && (t.classList.contains('mf-src') || t.classList.contains('mf-code-area') || t.classList.contains('mf-math-area'))) {
        var i = self.blockIndexFrom(t);
        if (i >= 0 && i !== self.editing) self.enter(i);
      }
    });

    this.bindTableTools();
    c.addEventListener('toggle', function (e) {
      var details = e.target;
      if (!details || details.tagName !== 'DETAILS') return;
      if (details.closest('.mf-html')) {
        const idx = self.blockIndexFrom(details);
        if (idx >= 0) {
          MF.htmlSyntax.rememberFold(self.doc.getBlock(idx),details);
          self.viewport.invalidate(idx);
        }
      } else if (details.classList.contains('mf-frontmatter')) {
        var dIdx = self.blockIndexFrom(details);
        if (dIdx >= 0) self.viewport.invalidate(dIdx);
      }
    }, true);
    var editorWrap = document.getElementById('editor-wrap');
    if (editorWrap && global.ResizeObserver) {
      this._tblRo = new ResizeObserver(function () { self.updateFloatingTableTools(); });
      this._tblRo.observe(editorWrap);
    }

    c.addEventListener('focusout', function (e) {
      const session = self._editSession;
      var closedIdx = self.editing;
      var closedTarget = e.target;
      var blockEl = closedIdx >= 0 ? self.viewport.getMountedElement(closedIdx) : null;
      if (!blockEl || !closedTarget || !blockEl.contains(closedTarget)) return;
      setTimeout(function () {
        if (self._editSession !== session || self.editing !== closedIdx) return;
        // Closing can temporarily make the whole page inert. That blur
        // must not retire the draft before a cancelled close returns it.
        if (!closedTarget.isConnected || document.body.inert) return;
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
      if (sel?.anchorNode && c.contains(sel.anchorNode)) self.rememberNativeAnchor(sel);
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
  function editHtmlBlock(editor,e) {
    const idx = editor.blockIndexFrom(e.target);
    if (idx < 0 || editor.hasDocSelection()) return;
    const field = e.target.closest('.mf-comment,[data-mf-anchor]');
    let hit;
    if (field) {
      hit = document.createRange();
      hit.selectNodeContents(field.querySelector('.mf-comment-body') || field);
      hit.collapse(true);
    } else hit = editor.caretRangeAtPoint(e.clientX,e.clientY);
    e.preventDefault();
    editor.toggleBlockSource(idx,hit);
  }

  Editor.prototype.onClick = function (e) {
    const rawBlock = e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && e.target.closest('.mf-view');
    const rule = !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey &&
      e.target.matches('.mf-view > hr.mf-hr') && this.ui.getSettings().clickMode === 'single';
    if ((rawBlock || rule) && !this.dragged && !e.target.closest('button,input,textarea,select')) {
      e.preventDefault();
      this.toggleBlockSource(this.blockIndexFrom(e.target),rawBlock && this.caretRangeAtPoint(e.clientX,e.clientY));
      return;
    }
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

    if (isDisclosureTitle(e.target) && !e.target.closest('a.mf-link')) return;
    const nestedHtml = e.target.closest('.mf-html');
    if (nestedHtml && !e.ctrlKey && !e.metaKey && !e.shiftKey && !this.dragged &&
        !e.target.closest('button,.mf-fnref,.mf-fn-back,[data-copy]') &&
        (this.ui.getSettings().clickMode==='single' || e.target.closest('.mf-comment,[data-mf-anchor]')) &&
        (!nestedHtml.classList.contains('mf-html-source') || !nestedHtml.matches('.mf-block-html > .mf-view > *'))) {
      return editHtmlBlock(this,e);
    }
    var summary = e.target.closest('.mf-frontmatter > summary');
    if (summary) {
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

    if (isShiftSelection(e) || this._shiftClicked) {
      if (e.target.closest('a')) e.preventDefault();
      return;
    }

    const fnHead = e.target.closest('.mf-footnote-def > .mf-fn-label');
    if (fnHead) {
      e.preventDefault();
      if (!this.dragged && !this.hasDocSelection()) this.focusFootnoteHead(fnHead,e);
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
            // A parent offset after a block image can still insert before
            // it in Chromium. Use the same text edge as paste and replay.
            const after = MF.editContent.besidePoint(liveImg,false);
            global.getSelection().collapse(after.node,after.offset);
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
      range ||= this.caretRangeAtPoint(e.clientX,e.clientY) || this.currentRange();
      this.enter(idx, { range: range });
    }
    this.rememberNativeAnchor(global.getSelection(),idx);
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
    const receipt = this.writeEditPlan({first:idx,raw:next,apply:true},history);
    if (!receipt) {
      checkbox.checked = !checked;
      this.ui.toast('无法修改任务状态，已保留原文。');
    } else if (keyboard) {
      history.carets.after = {id:this.doc.getBlock(receipt.focusIndex).id,taskAt:at};
      this.restoreStructuralCaret(history.carets.after);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
