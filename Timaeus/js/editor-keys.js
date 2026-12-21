/* Keydown and beforeinput are two entry points for the same editing commands. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {visibleTextLength} = MF.editContent;
  var LIST_MARKER = /^([ \t]*)([-*+]|(\d{1,9})([.)]))([ \t]+|$)/;

  Editor.prototype.routeBeforeInput = function (e,view) {
    const sel = global.getSelection();
    if (!sel?.rangeCount || !view.contains(sel.getRangeAt(0).commonAncestorContainer)) return false;
    if (!sel.isCollapsed && /^(insert(Text|ReplacementText|Paragraph|LineBreak)|deleteContent(Backward|Forward))$/.test(e.inputType)) {
      const info = this.inspectRange(sel.getRangeAt(0));
      if (info.crossCell || info.partial) {
        e.preventDefault();
        this.ui.toast('请在同一单元格或完整的行内对象内编辑。');
        return true;
      }
      if (e.inputType === 'insertText' && this.isPairKey(e.data) && this.wrapPunctuation(view,sel,e.data)) {
        e.preventDefault();
        return true;
      }
      if (/^insert(Text|ReplacementText)$/.test(e.inputType) && e.data &&
          this.editSelectedRange(view,{text:e.data},info)) {
        e.preventDefault();
        return true;
      }
    }
    const key = {insertParagraph:'Enter',insertLineBreak:'Enter',deleteContentBackward:'Backspace',
      deleteContentForward:'Delete'}[e.inputType];
    if (!key) return false;
    if (this._inputKey?.key === key) {
      if (this._inputKey.defaultPrevented) e.preventDefault();
      this._inputKey = null;
      return e.defaultPrevented;
    }
    const event = new KeyboardEvent('keydown',{key,cancelable:true,shiftKey:e.inputType==='insertLineBreak'});
    this.onKey(event,view);
    if (event.defaultPrevented) e.preventDefault();
    return event.defaultPrevented;
  };

  Editor.prototype.onKey = function (e,t = e.target) {
    if (this.composing || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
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

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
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

    if (!richView) this.syncFieldCaret(t);
    if (richView) {
      var selection = global.getSelection();
      var context = this.editContext(richView, selection);
      if (e.target && /^(Enter|Backspace|Delete)$/.test(e.key)) {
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

    var deletion = (e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey;
    var inCell = context.cell;
    if (deletion && context.selected && !inCell && this.isFullViewSelection(richView,sel.getRangeAt(0))) {
      e.preventDefault();
      this.clearRichView(richView);
      return;
    }
    const split = e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (context.selected && (deletion || split) && this.editSelectedRange(richView,{enter:split})) {
      e.preventDefault();
      return;
    }

    // The key handlers below can edit delimiters and block structure
    // without dispatching beforeinput.
    if (/^(Backspace|Delete|Enter|Tab|\[|\])$/.test(e.key)) this.syncRichHistoryCaret(richView);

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
})(typeof window !== 'undefined' ? window : globalThis);
