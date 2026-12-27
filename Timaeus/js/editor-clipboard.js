/* Copy and cut use the same payload for mounted and virtual selections. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {DOC_SELECTION_SKIP,isEditorChromeElement,extractMathTex} = MF.editContent;
  const {sourceSliceOffset} = MF.blockSyntax;

  var TIMAEUS_MARKDOWN = 'application/x-timaeus-markdown';
  var TIMAEUS_INLINE_MARKDOWN = 'application/x-timaeus-inline-markdown';

  MF.clipboardTypes = Object.freeze({TIMAEUS_MARKDOWN,TIMAEUS_INLINE_MARKDOWN});

  function fragmentToPlainText(root) {
    const inlineOnly = tag => MF.inline.isWrapper(tag) || /^(SPAN|FONT|SMALL|ABBR|CITE|Q|IMG|BR)$/.test(tag);
    function walkInline(node) {
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1 || isEditorChromeElement(node) || (node.classList && (node.classList.contains('mf-inline-html-raw') || node.classList.contains('mf-html-source') || node.classList.contains('mf-comment')))) return '';
      var tag = node.tagName;
      if (tag === 'BR') return '\n';
      if (tag === 'IMG') return node.getAttribute('alt') || '';
      if (node.classList && (node.classList.contains('katex') || node.classList.contains('mf-math-inline') || node.classList.contains('mf-math'))) {
        return extractMathTex(node);
      }
      var out = '';
      for (var i = 0; i < node.childNodes.length; i++) out += walkInline(node.childNodes[i]);
      return out;
    }
    function walkBlock(node) {
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1 || isEditorChromeElement(node) || (node.classList && (node.classList.contains('mf-inline-html-raw') || node.classList.contains('mf-html-source') || node.classList.contains('mf-comment')))) return '';
      var tag = node.tagName;
      if (tag === 'BR') return '\n';
      if (tag === 'HR') return '---';
      if (tag === 'PRE') return node.textContent || '';
      if (node.classList && node.classList.contains('mf-math-block')) return extractMathTex(node);
      if (tag === 'TABLE') {
        var rows = [];
        for (var r = 0; r < node.rows.length; r++) {
          var cells = [];
          for (var c = 0; c < node.rows[r].cells.length; c++) cells.push(walkInline(node.rows[r].cells[c]).trim());
          rows.push(cells.join('\t'));
        }
        return rows.join('\n');
      }
      if (tag === 'UL' || tag === 'OL') {
        var items = [];
        for (var li = 0; li < node.children.length; li++) {
          if (node.children[li].tagName === 'LI') items.push(walkBlock(node.children[li]));
        }
        return items.join('\n');
      }
      if (inlineOnly(tag)) return walkInline(node);
      var parts = [], inlineBuf = '', hasBlock = false;
      for (var k = 0; k < node.childNodes.length; k++) {
        var ch = node.childNodes[k];
        if (ch.nodeType === 3 || (ch.nodeType === 1 && inlineOnly(ch.tagName))) {
          inlineBuf += walkInline(ch);
        } else if (ch.nodeType === 1 && !isEditorChromeElement(ch)) {
          hasBlock = true;
          if (inlineBuf.trim()) parts.push(inlineBuf);
          inlineBuf = '';
          var sub = walkBlock(ch);
          if (sub) parts.push(sub);
        }
      }
      if (inlineBuf && (!hasBlock || inlineBuf.trim())) parts.push(inlineBuf);
      return parts.join(tag === 'LI' ? '\n' : '\n\n');
    }
    return walkBlock(root);
  }

  Editor.prototype.isSelectionInsideSingleMarker = function (range) {
    if (!range) return false;
    var sEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var eEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var sMarker = sEl && sEl.closest ? sEl.closest('.mf-delimiter, .mf-quote-marker, .mf-inline-html-raw, .mf-comment') : null;
    var eMarker = eEl && eEl.closest ? eEl.closest('.mf-delimiter, .mf-quote-marker, .mf-inline-html-raw, .mf-comment') : null;
    return !!(sMarker && sMarker === eMarker);
  };

  Editor.prototype.extractCleanSelection = function (range, withHtml) {
    var div = document.createElement('div');
    var stop = this.viewport.getContent();
    div.appendChild(MF.editContent.cloneRangeWithInlineAncestors(range, stop));

    var drop = div.querySelectorAll(DOC_SELECTION_SKIP + ', .mf-block-blank, .mf-refdef, .mf-inline-html-raw, .mf-html-source, .mf-comment');
    for (var i = 0; i < drop.length; i++) drop[i].remove();

    // Discard editing pads before decoding an authored zero-width entity.
    var walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT, null);
    var tNode;
    while ((tNode = walker.nextNode())) {
      if (!/[\u200b\u00a0]/.test(tNode.data)) continue;
      const field = tNode.parentElement;
      let value = MF.editContent.sourceText(tNode.data,tNode);
      if (value.includes('\u00a0') && field.dataset.mfSpacing !== '\u00a0' &&
          !field.closest('pre,code,.mf-entity,.mf-fnref,.mf-math,.mf-math-inline,.katex')) {
        value = value.replace(/\u00a0/g,' ');
      }
      tNode.data = value;
    }

    var zwEntities = div.querySelectorAll('.mf-entity-zw');
    for (var ze = zwEntities.length - 1; ze >= 0; ze--) {
      var zEl = zwEntities[ze];
      var zRaw = zEl.getAttribute('data-mf-entity');
      var zDec = (zRaw && MF.inline && MF.inline.decodeEntity) ? MF.inline.decodeEntity(zRaw) : '';
      if (zEl.parentNode) {
        if (zDec) zEl.parentNode.replaceChild(document.createTextNode(zDec), zEl);
        else zEl.remove();
      }
    }

    var wrappers = div.querySelectorAll('.mf-block, .mf-view, .mf-escape, .mf-entity, .mf-raw-delim, [data-mf-word-run]');
    for (var w = wrappers.length - 1; w >= 0; w--) {
      var wrap = wrappers[w], parent = wrap.parentNode;
      if (!parent) continue;
      while (wrap.firstChild) parent.insertBefore(wrap.firstChild, wrap);
      wrap.remove();
    }

    for (const space of div.querySelectorAll('span[data-mf-spacing]')) {
      if (!space.dataset.mfSpacing.includes('\n')) space.replaceWith(...space.childNodes);
    }

    var stripAttrs = ['data-mf-prefix','data-mf-indents','data-mf-box','data-mf-number','data-mf-gap','data-mf-list-gap','data-mf-before',
      'data-mf-quote-empty','data-mf-quote-tight','data-mf-quote-source','data-mf-quote-baseline',
      'data-mf-quote-before','data-mf-quote-after','data-mf-math-exit','data-mf-error','data-mf-fence',
      'data-mf-quote-prefixes','data-mf-heading','data-mf-indent','data-mf-spacing','data-mf-relative','data-mf-srcset','data-mf-tex',
      'data-mf-style-parent', 'data-mf-break', 'data-mf-inline-id', 'data-mf-open', 'data-mf-close', 'data-mf-sep', 'data-mf-ref', 'data-mf-ref-style', 'data-mf-ref-literal', 'data-mf-ref-original', 'data-mf-link-source', 'data-mf-code-before', 'data-mf-code-after',
      'data-mf-row', 'data-mf-delimiter', 'data-mf-fn-source', 'data-mf-fn-part', 'data-mf-fn-initial', 'data-task-at', 'data-mf-autolink', 'data-mf-url-text', 'data-mf-url-abbreviated', 'data-mf-html-source', 'data-mf-html-fallback', 'data-mf-html-kind', 'data-mf-raw-open', 'data-mf-raw-close', 'data-mf-raw-html', 'data-mf-raw-br', 'data-mf-entity', 'data-mf-empty-link', 'data-mf-empty-hashes', 'contenteditable', 'spellcheck'];
    var els = div.querySelectorAll('*');
    for (var e = 0; e < els.length; e++) {
      var el = els[e];
      for (var a = 0; a < stripAttrs.length; a++) el.removeAttribute(stripAttrs[a]);
      // The live href/src already points to the actual resource. A relative
      // spelling belongs in the Markdown payload only.
      el.removeAttribute('data-mf-url');
      el.removeAttribute('data-mf-alt-source');
      MF.editContent.clearEditingClasses(el,'mf-h-empty','mf-img-empty');
      var cellAlign = (el.tagName === 'TH' || el.tagName === 'TD') && el.style ? el.style.textAlign : '';
      el.removeAttribute('style');
      if (cellAlign) el.style.textAlign = cellAlign;
    }

    return { html: withHtml === false ? '' : div.innerHTML, text: fragmentToPlainText(div) };
  };

  Editor.prototype.activeClipboardRange = function () {
    if (this.ui.getMode() === 'source' || this.ui.isModalOpen()) return null;
    var active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return null;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    var range = sel.getRangeAt(0);
    if (!this.viewport.getContent() || !this.viewport.getContent().contains(range.commonAncestorContainer)) return null;
    if (this.isSelectionInsideSingleMarker(range)) return null;
    return range;
  };

  function writePayload(event,{text,html,markdown},block,cut) {
    const data = event.clipboardData;
    if (!data) return false;
    // Some stores silently ignore a format, others throw. Keep all accepted
    // formats on Copy. Cut requires a lossless representation of the source.
    const put = (type,value) => {
      try {
        data.setData(type,value);
        if (data.types && !data.types.includes(type)) return false;
        // Read back the exact source of a cut if the event exposes it.
        // Presence in types alone also covers a rejected, empty entry.
        return !cut || type === 'text/html' || !data.getData || data.getData(type) === value;
      } catch (_) { return false; }
    };
    const plain = put('text/plain',text);
    if (!html && !markdown) return plain;
    const rich = html && put('text/html',html);
    const source = markdown && put(block || /\n[ \t]*\n/.test(markdown) ?
      TIMAEUS_MARKDOWN : TIMAEUS_INLINE_MARKDOWN,markdown);
    if (cut && !source) return plain && !!text && (!markdown || text === markdown);
    return !!(source || rich || plain && text);
  }

  // Once the editor owns the range, never let a failed write fall through
  // to a native cut of just the mounted part. A synchronous clipboard hook
  // can also have moved the selection before we get to the deletion.
  function copySelection(editor,event,write,cut,bounds) {
    event?.preventDefault();
    const current = cut && editor.insertionCheck(null,bounds);
    let copied = false;
    try { copied = write(); } catch (_) {}
    if (!copied) {
      editor.ui.toast(cut ? '未能完整复制，已取消剪切。' : '未能复制，请检查剪贴板后重试。','error');
      return false;
    }
    if (cut && !current()) {
      editor.ui.toast('选区已改变，已复制但未删除原文。');
      return false;
    }
    return true;
  }

  Editor.prototype.writeCleanClipboard = function (e, range, cut) {
    if (!e.clipboardData) return false;
    var payload = this.extractCleanSelection(range);
    var anc = range.commonAncestorContainer;
    var ancEl = anc && (anc.nodeType === 1 ? anc : anc.parentElement);
    var inPre = !!(ancEl && ancEl.closest && ancEl.closest('pre'));
    var mdSlice = '';
    var hasBlockMarkup = false;
    if (!inPre) {
      var opts = Object.assign(this.ui.getRenderOpts(), { hadNewline: false });
      mdSlice = this.markdownFromSelectionRange(range, opts);
      var fragCheck = range.cloneContents();
      hasBlockMarkup = !!(fragCheck && fragCheck.querySelector && fragCheck.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,pre,table,tr,hr'));
    }
    if (!payload.text && !payload.html && !mdSlice) return false;
    return writePayload(e,{text:payload.text || (payload.html ? '' : mdSlice),html:payload.html,markdown:mdSlice},hasBlockMarkup,cut);
  };

  Editor.prototype.extractDocSelectionPayload = function (bounds, format) {
    return MF.work.finish(selectionPayload.call(this,bounds,format));
  };

  function* selectionPayload(bounds, format) {
    bounds = bounds || this.getDocSelectionBounds();
    if (!bounds) return null;
    const first = bounds.start.blockIdx, last = bounds.end.blockIdx;
    const left = bounds.start.charOffset > 0;
    const right = bounds.end.charOffset !== Infinity && (!left || first !== last);
    const from = left ? first+1 : first;
    const to = right ? last : last+1;
    const source = this.ui.getMode() === 'source';
    const wantText = !source && format !== 'markdown';
    const opts = this.ui.getRenderOpts(), li = this.doc.getLi();
    const clip = wantText && {...opts,forClipboard:true,forPlainText:format==='text',katex:last-first < 100 && opts.katex};
    const md = [], text = [], html = [];

    // Only the two cut edges need visible character offsets. A range
    // contained in one block has at most one such fragment.
    const size = i => MF.blockCharLen(li,this.doc.getBlock(i));
    const edges = (left ? size(first) : 0) + (right ? size(last) : 0);
    const full = yield* this.doc.clipboardSteps(from,to,clip,edges);
    const edge = idx => {
      const b = this.doc.getBlock(idx), raw = MF.blockText(li,b);
      let start = idx === first ? bounds.start.charOffset : 0;
      let end = idx === last ? bounds.end.charOffset : Infinity;
      if (source) {
        md.push(raw.slice(sourceSliceOffset(raw,start),sourceSliceOffset(raw,end)));
        return;
      }
      if (b.type === 'refdef') {
        // The definition preview is indivisible.
        if (end > start) md.push(raw);
        return;
      }
      if (b.type !== 'blank' && end > 0) {
        const root = this.docBlockRoot(idx,opts);
        const length = this.charOffsetAtPoint(root,root,root.childNodes.length);
        if (end >= length) end = Infinity;
        if (!start && end === Infinity) {
          md.push(raw);
          if (wantText && !b.empty) {
            text.push(MF.blockToPlainText(li,b,opts));
            if (full.withHtml) html.push(MF.renderBlock(li,b,clip,0));
          }
          return;
        }
        if (start < length) {
          const range = this.docBlockRange(root,start,end,
            idx === first ? bounds.start : null,idx === last ? bounds.end : null);
          md.push(this.markdownFromSelectionRange(range,{...opts,hadNewline:false}));
          if (wantText && !range.collapsed) {
            const payload = this.extractCleanSelection(range,full.withHtml);
            if (payload.text || payload.html) text.push(payload.text);
            if (payload.html) html.push(payload.html);
          }
        }
      }
      if (idx < last && raw.endsWith('\n')) md.push(raw.endsWith('\r\n') ? '\r\n' : '\n');
    };
    if (left) edge(first);
    md.push(full.markdown);
    if (full.text != null) text.push(full.text);
    if (full.html) html.push(full.html);
    if (right) edge(last);
    const markdown = md.join('');
    const whitespace = wantText && !text.length && !markdown.trim();
    return {text:source || whitespace ? markdown : text.join('\n\n'),html:html.join('\n'),markdown};
  }

  Editor.prototype.writeDocClipboard = function (e, bounds, {format,prepared,cut} = {}) {
    if (!e.clipboardData || !bounds) return false;
    const payload = prepared || this.extractDocSelectionPayload(bounds,format);
    if (format) return writePayload(e,{text:payload[format]});
    const {start,end} = bounds;
    const block = start.blockIdx !== end.blockIdx || (start.charOffset === 0 && end.charOffset === Infinity &&
      /^(heading|quote|list|footnote|table|code|math|hr|frontmatter|refdef|html)$/.test(this.doc.getBlock(start.blockIdx)?.type));
    return writePayload(e,payload,block,cut);
  };

  function copyDirect(write) {
    const sel = global.getSelection();
    const caret = sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    var probe = null;
    // Chromium may skip native Copy when the visible part of the range is
    // empty. Dispatch a real clipboard event with a temporary selection.
    if (sel.isCollapsed) {
      probe = document.createElement('span');
      probe.textContent = ' ';
      probe.style.cssText = 'position:fixed;left:-10000px;white-space:pre;user-select:text';
      document.body.appendChild(probe);
      sel.selectAllChildren(probe);
    }
    var copied = false;
    function copy(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      try { copied = write(e); } catch (_) { copied = false; }
    }
    document.addEventListener('copy', copy, true);
    try {
      copied = document.execCommand('copy') && copied;
    } finally {
      document.removeEventListener('copy', copy, true);
      if (probe) {
        probe.remove();
        sel.removeAllRanges();
        if (caret) sel.addRange(caret);
      }
    }
    return copied;
  }

  function largeCopy(bounds,format) {
    return format !== 'markdown' && bounds && bounds.end.blockIdx-bounds.start.blockIdx >= 8192;
  }

  // The clipboard event itself is synchronous. Prepare large copies without
  // touching it, then write every format together in one native copy. A cut
  // always writes and deletes in the original event, never in a continuation.
  async function prepareCopy(editor,bounds,format,send) {
    const {ui} = editor, valid = editor.insertionCheck(null,bounds);
    editor._copyJob?.abort();
    const controller = editor._copyJob = new AbortController(), {signal} = controller;
    const cancel = () => controller.abort();
    const current = () => !signal.aborted && valid();
    const steps = selectionPayload.call(editor,bounds,format);
    let copied = false;
    const fail = () => {
      cancel();
      ui.toast('未能复制，请检查剪贴板后重试。','error');
    };
    const publish = payload => {
      if (!current()) return;
      cancel();
      copied = send(payload);
      if (!copied) fail();
      else if (!format) ui.toast('已复制');
    };
    // Only a paste shortcut needs the data before Chromium's default action.
    // Let all other input run first, then recheck focus and the selection in
    // the next slice instead of blocking a click or keystroke on a whole book.
    function shortcut(e) {
      if (e.isComposing || e.keyCode === 229 || !current()) return;
      if (e.key === 'Escape') {
        cancel();
        ui.toast('复制已取消');
      } else {
        const command = e.ctrlKey || e.metaKey;
        if (command && /^[cx]$/i.test(e.key)) return cancel();
        if (!(command && e.key?.toLowerCase() === 'v') && !(e.shiftKey && e.key === 'Insert')) return;
        try { publish(MF.work.finish(steps)); }
        catch (_) { fail(); }
        if (copied) return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
    }
    try {
      const capture = {signal,capture:true};
      window.addEventListener('keydown',shortcut,capture);
      window.addEventListener('blur',cancel,capture);
      window.addEventListener('copy',cancel,capture);
      window.addEventListener('cut',cancel,capture);
      window.addEventListener('paste',e => {
        // A native paste without a preceding key already has the old data.
        if (!current()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        ui.toast('复制尚未完成，请稍后粘贴。');
      },capture);
      ui.toast('正在复制所选文字，按 Esc 取消。');
      await MF.work.inSlices(steps,current,null,publish);
    } catch (_) {
      fail();
    } finally {
      cancel();
      if (editor._copyJob === controller) editor._copyJob = null;
    }
    return copied;
  }

  Editor.prototype.copyDocSelectionDirect = function (cut, format) {
    if (cut && this.composing) return false;
    const bounds = this.activeDocSelectionBounds();
    if (!bounds) return false;
    const send = payload => {
      const hidden = global.getSelection().isCollapsed;
      const copied = copyDirect(e => this.writeDocClipboard(e,bounds,{format,prepared:payload,cut}));
      if (hidden) this.syncDocSelectionVisual();
      return copied;
    };
    if (!cut && largeCopy(bounds,format)) return prepareCopy(this,bounds,format,send);
    return copySelection(this,null,send,cut,bounds) && (!cut || this.deleteContentSelection());
  };

  // Explicit text copies must not expose HTML or our internal paste formats.
  Editor.prototype.copyText = async function (text) {
    if (text == null) return false;
    this._copyJob?.abort();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      if (copyDirect(e => writePayload(e,{text}))) return true;
    } catch (_) {}
    this.ui.toast('未能复制，请检查剪贴板后重试。','error');
    return false;
  };

  Editor.prototype.textForCopy = function (format) {
    const bounds = this.activeDocSelectionBounds();
    if (bounds) return this.extractDocSelectionPayload(bounds,format)[format];
    const markdown = format === 'markdown';
    const field = document.activeElement;
    if (field?.matches('textarea,input') && this.viewport.getContent().contains(field)) {
      if (field.selectionStart !== field.selectionEnd) return field.value.slice(field.selectionStart,field.selectionEnd);
    } else {
      const range = this.activeClipboardRange();
      if (range) return markdown
        ? this.markdownFromSelectionRange(range,{...this.ui.getRenderOpts(),hadNewline:false})
        : this.extractCleanSelection(range,false).text;
      const sel = global.getSelection();
      if (sel.rangeCount && !sel.isCollapsed && this.viewport.getContent().contains(sel.getRangeAt(0).commonAncestorContainer)) {
        return sel.toString(); // A selection entirely inside a visible marker.
      }
    }
    if (!markdown || this.lastIndex < 0 || !this.doc.getBlock(this.lastIndex)) return null;
    // A collapsed Ctrl+Shift+C takes the current block, including its live draft.
    return this.editing === this.lastIndex ? this.snapshotEdit()?.text : this.doc.getBlockText(this.lastIndex);
  };

  function copyHead(editor,e,cut) {
    const head = editor.footnoteHeadRange();
    if (!head || head.from === head.to) return false;
    const write = () => writePayload(e,{text:head.label.textContent.slice(head.from,head.to)},false,cut);
    if (copySelection(editor,e,write,cut) && cut) editor.replaceFootnoteHead(head,'');
    return true;
  }

  Editor.prototype.onCopy = function (e) {
    if (e.defaultPrevented) return;
    if (copyHead(this,e,false)) return;
    const bounds = this.activeDocSelectionBounds();
    if (largeCopy(bounds)) {
      e.preventDefault();
      return this.copyDocSelectionDirect(false);
    }
    if (bounds) return copySelection(this,e,() => this.writeDocClipboard(e,bounds));
    var range = this.activeClipboardRange();
    if (range) return copySelection(this,e,() => this.writeCleanClipboard(e,range));
  };

  Editor.prototype.onCut = function (e) {
    if (e.defaultPrevented) return;
    // The document listener also sees cuts in Find and other non-editor fields.
    if (this.composing && (!e.target || this.viewport.getContent().contains(e.target) || this.activeDocSelectionBounds())) {
      e.preventDefault();
      return;
    }
    if (copyHead(this,e,true)) return;
    const current = this.rich && this.currentRange();
    if (current && !current.collapsed && this.activeView()?.contains(current.commonAncestorContainer)) {
      const info = this.inspectRange(current);
      if (info.crossCell || (info.partial &&
          !info.protectedSource?.matches('.mf-delimiter'))) {
        e.preventDefault();
        this.ui.toast('请在同一单元格或源码对象内剪切。');
        return;
      }
    }
    const bounds = this.activeDocSelectionBounds();
    if (bounds) {
      if (copySelection(this,e,() => this.writeDocClipboard(e,bounds,{cut:true}),true,bounds)) this.deleteContentSelection();
      return;
    }
    var range = this.activeClipboardRange();
    if (!range) return;
    if (!copySelection(this,e,() => this.writeCleanClipboard(e,range,true),true)) return;

    if (this.editing < 0) {
      if (this.contentSelectionBlocks(range).length) this.deleteContentSelection();
      return;
    }

    if (this.rich) {
      var view = this.activeView();
      if (!view || !view.contains(range.commonAncestorContainer)) return;
      var delRange = range.cloneRange();
      function expandBoundary(isStart) {
        var c = isStart ? delRange.startContainer : delRange.endContainer;
        var el = c.nodeType === 1 ? c : c.parentElement;
        var delim = el && el.closest ? el.closest('.mf-delimiter') : null;
        if (!delim || !view.contains(delim)) return;
        const owner = MF.editContent.markerOwner(view,delim);
        if (!owner) return;
        var role = delim.getAttribute('data-mf-role');
        if (role === 'heading') {
          if (isStart) delRange.setStartAfter(delim); else delRange.setEndAfter(delim);
          return;
        }
        var inImgBar = !!(delim.closest && delim.closest('.mf-delimiter-img-bar'));
        var isOpen = inImgBar || role === 'open' || role === 'escape';
        if (isStart) { if (isOpen) delRange.setStartBefore(owner); else delRange.setStartAfter(owner); }
        else { if (isOpen) delRange.setEndBefore(owner); else delRange.setEndAfter(owner); }
      }
      expandBoundary(true);
      expandBoundary(false);
      this.deleteRangeInRichView(view, delRange);
      this.reconcileInlineMarkers(view);
      this.updateContext();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
