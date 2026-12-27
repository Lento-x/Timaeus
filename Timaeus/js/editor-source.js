/* HTML, front matter and reference definitions stay within their own source block. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {rawBody,parseCodeRaw,restoreRawSeparators,isContainedRawType,currentLineSlice,
    analyzeRawBlockBoundary,sanitizeRawSrcInsertion} = MF.blockSyntax;

  var REFDEF_DATA_IMG_RE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|tiff?);base64,/i;

  // Use the normal draft, save and history paths. Only this block changes
  // surface, so tables, fences and nonprinting delimiters have a local editor.
  Editor.prototype.toggleBlockSource = function (idx,hit) {
    if (this.composing || this.ui.getMode() !== 'live') return false;
    if (idx == null) idx = this.editing >= 0 ? this.editing : this.lastIndex;
    const b = this.doc.getBlock(idx);
    if (!b || b.type === 'blank') return false;
    const current = this.editing === idx;
    if (current && this.editTarget()?.ta?._mfBlockSource) {
      if (!this.commit(false)) return false;
      this.viewport.getScroller().focus({preventScroll:true});
      return true;
    }
    const first = this.doc.sourceLineOf(idx);
    const chosen = hit && this.docPointFromDom(hit.startContainer,hit.startOffset);
    const bookmark = chosen?.blockIdx === idx ? {selection:{start:chosen,end:chosen}} :
      current ? this.livePosition() : null;
    if (!this.commit(false,idx)) return false;
    idx = current ? this.doc.indexAtLine(first) : this.doc.indexOfId(b.id);
    const target = this.doc.getBlock(idx);
    if (!target || target.type === 'blank') return false;
    const point = bookmark && this.sourcePosition(bookmark);
    const base = this.doc.sourceLineOf(idx)-1;
    this.enterKeepingScroll(idx,{blockSource:true,atStart:true});
    const ta = this.editing === idx && this.editTarget()?.ta;
    if (!ta?._mfBlockSource) return false;
    if (point?.source?.length === 1 && !point.reading) {
      const {anchor,head} = point.source[0], lines = new MF.LineIndex(ta.value);
      if ([anchor,head].every(p=>p.line>=base && p.line<base+lines.count)) {
        const at = p=>Math.min(lines.lineEnd(p.line-base),lines.lineStart(p.line-base)+p.ch);
        const a = at(anchor), h = at(head);
        ta.setSelectionRange(Math.min(a,h),Math.max(a,h),a>h?'backward':'forward');
      }
    }
    this.syncFieldCaret(ta);
    this.alignField(ta,point?.y);
    return true;
  };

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
    this.ui.hideTip?.();
    card.classList.add('mf-refdef-expanded');
    var chip = card.querySelector(':scope > .mf-refdef-chip');
    if (chip) chip.setAttribute('aria-expanded', 'true');
    var idx = this.blockIndexFrom(card);
    if (idx >= 0) this.viewport.invalidate(idx);
    return true;
  };

  Editor.prototype.collapseRefDef = function (card) {
    if (!card || !card.classList.contains('mf-refdef-data')) return false;
    this.ui.hideTip?.();
    var idx = this.blockIndexFrom(card);
    if (idx >= 0 && this.editing === idx) {
      // Undo edits the definition. It needn't reopen a card the author
      // deliberately folded. A refused commit must leave it editable.
      const hist = this._draftHistory;
      if (hist?.raw?.refdef) hist.closing = true;
      try { if (!this.commit(false)) return false; }
      finally { if (hist?.closing) delete hist.closing; }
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

  // A short address is only a projection. Each history entry owns its
  // projection, sharing the original image when just the label changes.
  function refDefImage(parts, previous) {
    if (!parts || !MF.abbreviateRefDefUrl) return null;
    if (previous && parts.url === previous.url) return previous;
    if (parts.url.includes('…')) return null;
    const short = MF.abbreviateRefDefUrl(parts.url);
    return short === parts.url ? null : {url:parts.url, short};
  }

  // Keep the exact position of the projection, even while a delimiter is
  // missing. A label or title can contain the very same shortened URL.
  function refDefImageStart(parts) {
    return parts.open.length + parts.label.length + parts.sep.length;
  }

  function refDefEntry(display,offset,image,start) {
    return {display,offset,image,start,structural:true,
      size:display.length + (image ? image.url.length-image.short.length : 0)};
  }

  function selection(editor,syntax) {
    const s = global.getSelection();
    if (!s?.rangeCount || !syntax.contains(s.anchorNode) || !syntax.contains(s.focusNode)) return;
    const offset = editor.charOffsetAtPoint(syntax,s.anchorNode,s.anchorOffset);
    return {offset,focusOffset:s.isCollapsed ? offset : editor.charOffsetAtPoint(syntax,s.focusNode,s.focusOffset)};
  }

  function restoreSelection(editor,syntax,{offset,focusOffset = offset}) {
    if (offset === focusOffset) return editor.placeCaretAtTextOffset(syntax,offset,true);
    const a = editor.pointAtCharOffset(syntax,offset), f = editor.pointAtCharOffset(syntax,focusOffset);
    MF.editContent.restoreSelectionPoints(global.getSelection(),a.node,a.offset,f.node,f.offset);
  }

  // Only translate to full source positions for a view change or a model
  // history entry. No DOM nodes, image data or shortened text escape here.
  Editor.prototype.refDefFieldCaret = function (syntax,pos) {
    const hist = this._draftHistory, entry = hist.entries[pos ?? hist.pos];
    const {offset,focusOffset = offset} = (pos == null && selection(this,syntax)) || entry;
    const raw = n => {
      let at = n;
      for (let i = 0; i < at && i < entry.display.length; i++) {
        if (entry.display[i] === '\u200b') at++;
      }
      if (entry.image && at > entry.start+entry.image.short.indexOf('…')) at += entry.size-entry.display.length;
      return at;
    };
    return {refdefInline:true,closed:hist.closing,offset,focusOffset,start:raw(Math.min(offset,focusOffset)),
      end:raw(Math.max(offset,focusOffset)),direction:offset > focusOffset ? 'backward' : 'forward'};
  };

  Editor.prototype.prepareRefDefInput = function (syntax, range) {
    const st = syntax?._refdefState;
    const entry = st?.entries[st.pos];
    if (entry) Object.assign(entry,selection(this,syntax));
    if (!entry?.image) return false;
    st.inputSide = null;
    const sel = global.getSelection();
    range = range || (sel?.rangeCount && sel.getRangeAt(0));
    if (!range || !syntax.contains(range.startContainer) ||
        !syntax.contains(range.endContainer)) return false;
    const start = MF.editContent.visibleTextLength(entry.display.slice(0,entry.start));
    const from = this.charOffsetAtPoint(syntax,range.startContainer,range.startOffset);
    const to = this.charOffsetAtPoint(syntax,range.endContainer,range.endOffset);
    const gap = start + entry.image.short.indexOf('…');
    // A pasted URL can contain a literal ellipsis or even equal the projection.
    if (from <= start && to >= start+entry.image.short.length) st.inputSide = 'whole';
    else if (to <= gap) st.inputSide = 'before';
    else if (from <= gap) return true;
    return false;
  };

  Editor.prototype.explainRefDefFold = function () {
    this.ui.toast('这段图片地址已折叠，原文已保留。请点「编辑完整源码」修改中间内容。');
  };

  function refDefSource(display, entry, side) {
    const {image,display:old,start} = entry;
    if (!image || side === 'whole') return {full:display};
    // A change to one visible end of the address can leave the other
    // end and the folded middle intact. Expand only that original marker.
    const gap = image.short.indexOf('…');
    const pos = start + gap;
    // Backspace on the synthetic marker must not delete all hidden bytes.
    if (display === old.slice(0,pos)+old.slice(pos+1)) display = old;
    const suffix = display.endsWith(old.slice(pos));
    let i = display.startsWith(old.slice(0,pos+1)) && !(side === 'before' && suffix) ? pos :
      suffix ? pos+display.length-old.length : -1;
    if (i < 0) {
      // Both delimiters can change at once. Only the parsed destination
      // can still identify the projection. Never search label or title.
      const parts = MF.parseRefDefParts?.(display);
      if (parts?.url !== image.short) return {full:display};
      i = refDefImageStart(parts) + gap;
    }
    const full = display.slice(0,i) + image.url.slice(gap,gap+image.url.length-image.short.length+1) + display.slice(i+1);
    return {full,display,start:i >= gap && display.startsWith(image.short,i-gap) ? i-gap : undefined};
  }

  Editor.prototype.refDefHistorySource = function (entry) {
    return refDefSource(entry.display,entry).full;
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
    var image = refDefImage(parts);

    var clickedOffset = -1;
    if (opts && opts.range && syntaxEl.contains(opts.range.startContainer)) {
      clickedOffset = this.charOffsetAtPoint(syntaxEl, opts.range.startContainer, opts.range.startOffset);
    }
    syntaxEl.innerHTML = MF.renderRefDefSyntaxHtml
      ? MF.renderRefDefSyntaxHtml(parts, image?.short || parts?.url, body)
      : MF.escapeHtml(body);
    syntaxEl.contentEditable = 'true';

    var initOffset = clickedOffset >= 0
      ? clickedOffset
      : (opts && opts.caretOffset != null
          ? opts.caretOffset
          : (parts ? MF.editContent.visibleTextLength(parts.open+parts.label) : syntaxEl.textContent.length));
    initOffset = Math.max(0, Math.min(initOffset, syntaxEl.textContent.length));
    const first = refDefEntry(syntaxEl.textContent,initOffset,image,image ? refDefImageStart(parts) : undefined);
    first.focusOffset = opts?.focusOffset;
    this._draftHistory = syntaxEl._refdefState = {
      idx:this.editing, initialSource:body, entries:[first], raw:{refdef:true}, pos:0
    };

    if (!opts || opts.focus !== false) {
      try { syntaxEl.focus({ preventScroll: true }); } catch (_) { syntaxEl.focus(); }
      restoreSelection(this,syntaxEl,first);
    }
    return true;
  };

  Editor.prototype._applyRefDefSyntaxDisplay = function (el, syntaxEl, displayText, caretOffset, replayPos) {
    var st = syntaxEl._refdefState;
    var ta = el && el.querySelector('.mf-src');
    if (!st || !ta) return false;
    const replay = replayPos != null;
    const current = st.entries[st.pos], origin = replay ? st.entries[replayPos] : current;
    const cleanDisplay = replay ? origin.display : String(displayText || '').replace(/\r/g, '');
    const {full,start,display} = refDefSource(cleanDisplay,origin,!replay && st.inputSide);
    st.inputSide = null;
    var parts = MF.parseRefDefParts ? MF.parseRefDefParts(full) : null;
    const image = parts ? refDefImage(parts,origin.image) :
      start != null ? origin.image : null;
    syntaxEl.innerHTML = MF.renderRefDefSyntaxHtml
      ? MF.renderRefDefSyntaxHtml(parts, image?.short || parts?.url, image ? display : full)
      : MF.escapeHtml(full);
    var finalDisplay = syntaxEl.textContent;
    if (!replay && image && parts && cleanDisplay === full && caretOffset != null) {
      const gap = MF.editContent.visibleTextLength(full.slice(0,refDefImageStart(parts)))+image.short.indexOf('…');
      if (caretOffset > gap) caretOffset = Math.max(gap+1,caretOffset-image.url.length+image.short.length);
    }
    const length = MF.editContent.visibleTextLength(finalDisplay);
    var clampedCaret = Math.max(0, Math.min(caretOffset ?? length,length));
    ta.value = full;
    if (replay) st.pos = replayPos;
    else if (current.display !== finalDisplay || current.image !== image) {
      st.entries.length = st.pos + 1;
      st.entries.push(refDefEntry(finalDisplay,clampedCaret,image,image && parts ? refDefImageStart(parts) : start));
      if (st.entries.length > 120) st.entries.splice(1,1);
      st.pos = st.entries.length - 1;
    }
    this._draftRevision++;
    try {
      this.reportDraftChange(ta.value !== st.initialSource);
      restoreSelection(this,syntaxEl,replay ? origin : {offset:clampedCaret});
      updateRefDefCardPreview(el.querySelector('.mf-refdef-data'), full, parts, this.ui.getRenderOpts());
      this.viewport.invalidate(this.editing);
    } catch (error) {
      console.error('Reference field refresh failed',error);
      this.ui.toast('图片定义已更新，预览或光标未能刷新。请核对后保存。','error');
    }
    return true;
  };

  Editor.prototype.onRefDefSyntaxInput = function (syntaxEl) {
    var el = syntaxEl && syntaxEl.closest('.mf-block');
    if (!el || this.editing < 0 || this.viewport.getMountedElement(this.editing) !== el) return;
    var sel = global.getSelection();
    var off = sel && sel.rangeCount && syntaxEl.contains(sel.anchorNode)
      ? this.charOffsetAtPoint(syntaxEl, sel.anchorNode, sel.anchorOffset)
      : syntaxEl.textContent.length;
    this._applyRefDefSyntaxDisplay(el, syntaxEl, syntaxEl.textContent, off);
  };

  Editor.prototype.applyRefDefHistory = function (el, command) {
    var syntaxEl = el && el.querySelector('.mf-refdef-syntax');
    var st = syntaxEl && syntaxEl._refdefState;
    if (!st) return false;
    var next = command === 'undo' ? st.pos - 1 : st.pos + 1;
    if (next < 0 || next >= st.entries.length) {
      if (this.changed || !(command === 'undo' ? this.doc.canUndo() : this.doc.canRedo()) || !this.commit(false)) return false;
      return this.doc[command]();
    }
    var entry = st.entries[next];
    try {
      try { syntaxEl.focus({ preventScroll: true }); } catch (_) { syntaxEl.focus(); }
      return this._applyRefDefSyntaxDisplay(el,syntaxEl,entry.display,entry.offset,next);
    } catch (error) {
      console.error('Reference field history failed',error);
      this.ui.toast('未能恢复图片定义，原有编辑仍保留。','error');
      return false;
    }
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

  Editor.prototype.exitRawBlock = function (above) {
    const id = this.doc.getBlock(this.editing)?.id;
    const carets = {before:this.structuralCaret()};
    if (id == null || !this.commit(false)) return false;
    const idx = this.doc.indexOfId(id);
    if (idx < 0) return false;
    const receipt = this.writeEditPlan({write:history => above ?
      this.doc.insertEmptyParagraphBefore(idx,undefined,history) :
      this.doc.appendEmptyParagraphAfter(idx,false,history)}, {carets});
    if (!receipt) return false;
    this.restoreAfterWrite(() => this.enterKeepingScroll(receipt.focusIndex,{atStart:true}));
    carets.after = this.structuralCaret();
    return true;
  };

  Editor.prototype.guardRawSrcBeforeInput = function (e, ta) {
    if (ta?._mfBlockSource) return false;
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
    if (ta?._mfBlockSource) return false;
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
      this.clearEmptyWidget();
      return true;
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var val = ta.value;
      var s = ta.selectionStart, end = ta.selectionEnd;
      if (val === '') {
        e.preventDefault();
        this.clearEmptyWidget();
        return true;
      }
      var info = analyzeRawBlockBoundary(block.type, val, !!ta._mfHadTrailingSameLine);
      if (s === 0 && end === 0 && info.allowBeforeEnter) {
        e.preventDefault();
        this.exitRawBlock(true);
        return true;
      }
      if (info.closed) {
        if (s >= info.enterExitFrom) {
          e.preventDefault();
          if (!ta._mfHadTrailingSameLine && val.length > info.closeEnd) {
            ta.value = val.slice(0, info.closeEnd);
            this.onRawSrcInput(ta);
          }
          this.exitRawBlock(false);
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
          this.exitRawBlock(false);
          return true;
        }
        var refLine = currentLineSlice(val, s);
        if (s === end && /^[ \t]*$/.test(refLine.text)) {
          e.preventDefault();
          if (val.slice(end).trim() === '') {
            ta.value = val.replace(/(?:\n[ \t]*)+$/, '');
            this.onRawSrcInput(ta);
            this.exitRawBlock(false);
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
          this.exitRawBlock(false);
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

  Editor.prototype.onRawSrcInput = function (ta,opts) {
    const active = this.editTarget();
    if (active?.ta !== ta) return;
    this.enforceRawSrcBoundary(ta);
    this.autoGrow(ta);
    const {el} = active, codeBox = el.querySelector('.mf-code-editor');
    if (codeBox) {
      const parsed = codeBox._parsed = parseCodeRaw(ta.value);
      codeBox.querySelector('.mf-lang-input').value = parsed.info;
      codeBox.querySelector('.mf-code-area').value = parsed.body;
      this.refreshCodeMirror(codeBox);
    }
    const mathBox = el.querySelector('.mf-math-editor');
    if (mathBox) {
      const mBody = MF.blockSyntax.parseMathRaw(ta.value).body;
      mathBox.querySelector('.mf-math-area').value = mBody;
      this.refreshMathPreview(el, mBody);
    }
    this.markChanged(opts,ta);
    if (codeBox) this.scheduleDiagram(active,codeBox._parsed.body,codeBox._parsed.info);
  };
})(typeof window !== 'undefined' ? window : globalThis);
