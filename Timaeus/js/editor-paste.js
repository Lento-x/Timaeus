/* Paste plain text, Markdown, HTML and images using the current selection. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {fragmentVisibleText,isEditorChromeElement} = MF.editContent;
  const {sanitizeFootnoteId,isContainedRawType} = MF.blockSyntax;
  const {TIMAEUS_MARKDOWN,TIMAEUS_INLINE_MARKDOWN} = MF.clipboardTypes;
  const {STRUCTURAL_HISTORY} = MF.editSession;

  var WESTERN_WORD_CHAR = /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u1E00-\u1EFF]/;
  var CJK_CHAR = /[\u1100-\u11FF\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
  var URL_OR_PATH_BEFORE_RE = /(?:https?:\/\/|www\.|mailto:|[A-Za-z]:\\|\.\.?\/|\/)[^\s]*$|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*$/i;
  var URL_OR_PATH_AFTER_RE = /^[^\s]*(?::\/\/|@|\\|\/)/;

  function isWesternWordChar(ch) { return !!ch && WESTERN_WORD_CHAR.test(ch); }
  function isCjkChar(ch) { return !!ch && CJK_CHAR.test(ch); }
  function isDigitChar(ch) { return !!ch && ch >= '0' && ch <= '9'; }

  function computePasteSpaces(prevChar, text, nextChar, opts) {
    if (opts && opts.enabled === false) return { before: '', after: '' };
    var cleanText = String(text || '').replace(/\u200b/g, '');
    if (!cleanText) return { before: '', after: '' };
    var first = cleanText.charAt(0);
    var last = cleanText.charAt(cleanText.length - 1);
    var beforeCtx = opts && opts.beforeText ? String(opts.beforeText) : '';
    var afterCtx = opts && opts.afterText ? String(opts.afterText) : '';
    var skipLead = (isDigitChar(prevChar) && isDigitChar(first)) ||
      (beforeCtx && URL_OR_PATH_BEFORE_RE.test(beforeCtx));
    var skipTrail = (isDigitChar(last) && isDigitChar(nextChar)) ||
      (afterCtx && URL_OR_PATH_AFTER_RE.test(afterCtx));
    var lead = (!skipLead && !/^\s/.test(cleanText) && !isCjkChar(prevChar) && !isCjkChar(first) &&
                isWesternWordChar(prevChar) && isWesternWordChar(first)) ? ' ' : '';
    var trail = (!skipTrail && !/\s$/.test(cleanText) && !isCjkChar(last) && !isCjkChar(nextChar) &&
                 isWesternWordChar(last) && isWesternWordChar(nextChar)) ? ' ' : '';
    return { before: lead, after: trail };
  }

  function pasteSpaces(editor,adj,text,block) {
    if (block || adj.inCode) return {before:'',after:''};
    return computePasteSpaces(adj.prev,text,adj.next,{enabled:editor.isSmartPasteSpacesEnabled(),
      beforeText:adj.beforeText,afterText:adj.afterText});
  }

  function extractHtmlFragment(html) {
    var src = String(html || '');
    var startTag = '<!--StartFragment-->';
    var endTag = '<!--EndFragment-->';
    var s = src.indexOf(startTag);
    var e = src.lastIndexOf(endTag);
    if (s >= 0 && e > s) return src.slice(s + startTag.length, e);
    return src;
  }

  Editor.prototype.isSmartPasteSpacesEnabled = function () {
    var s = this.ui && this.ui.getSettings ? this.ui.getSettings() : null;
    return !s || s.smartPasteSpaces !== false;
  };

  Editor.prototype.adjacentChars = function (view, range) {
    if (!view || !range) return { prev: '', next: '', beforeText: '', afterText: '', hasInlineText: false, inCode: false };
    var startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var inCode = !!(startEl && startEl.closest && startEl.closest('code,pre,a[data-mf-autolink]'));
    const host = node => {
      const el = node.nodeType === 1 ? node : node.parentElement;
      const line = el?.closest('p,h1,h2,h3,h4,h5,h6,li,td,th');
      return line && view.contains(line) ? line : view;
    };
    var beforeText = '', afterText = '';
    try {
      var rBefore = document.createRange();
      rBefore.selectNodeContents(host(range.startContainer));
      rBefore.setEnd(range.startContainer, range.startOffset);
      beforeText = fragmentVisibleText(rBefore.cloneContents());
    } catch (_) {}
    try {
      var rAfter = document.createRange();
      rAfter.selectNodeContents(host(range.endContainer));
      rAfter.setStart(range.endContainer, range.endOffset);
      afterText = fragmentVisibleText(rAfter.cloneContents());
    } catch (_) {}
    return {
      prev: beforeText ? beforeText.charAt(beforeText.length - 1) : '',
      next: afterText ? afterText.charAt(0) : '',
      beforeText: beforeText,
      afterText: afterText,
      hasInlineText: !!(beforeText.trim() || afterText.trim()),
      inCode: inCode
    };
  };

  Editor.prototype.insertSmartPlainText = function (view, text) {
    var normalized = String(text || '').replace(/\r\n?/g, '\n');
    if (!normalized) return;
    this.syncRichHistoryCaret(view);
    var sel = global.getSelection();
    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var startEl = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement);
    if (startEl && startEl.closest && startEl.closest('td,th')) {
      normalized = normalized.replace(/[ \t]*\n[ \t\n]*/g, ' ');
    }
    if (normalized.includes('\n') && !startEl?.closest('pre,code') &&
        this.pasteNestedBlocks(view,range,normalized,true)) return;
    var adj = this.adjacentChars(view, range);
    // insertText at the edge of a style can edit its live closing marker.
    // Insert an actual text node at the same DOM boundary as an HTML paste.
    if (!normalized.includes('\n') && range && !adj.inCode) {
      return insertInline(this,view,range,MF.inline.literalText(normalized),adj,false,true);
    }
    const pad = pasteSpaces(this,adj,normalized,normalized.includes('\n'));
    var inserted = pad.before + normalized + pad.after;
    this.exec('insertText', inserted);
    this.finishRichInput(view, STRUCTURAL_HISTORY, inserted);
  };

  Editor.prototype.tryPasteInGuardedSpan = function (view, range, plain, fallbackMd) {
    var sel = global.getSelection();
    if (!view || !range || !sel) return { handled: false, range: range };
    const info = this.inspectRange(range);
    if (info.partial || info.crossCell || info.crossOwner) {
      this.ui.toast('请在同一容器内选择完整内容后粘贴。');
      return {handled:true};
    }
    if (!plain && !fallbackMd && (info.protectedSource || info.inPre || info.literal)) {
      this.ui.toast('剪贴板里没有可粘贴的文字，原文已保留。');
      return {handled:true};
    }
    if (info.protectedSource?.matches('.mf-fn-label')) {
      const head = this.footnoteHeadRange(sel);
      if (head) this.replaceFootnoteHead(head,String(plain || fallbackMd || '').replace(/\r\n?/g,'\n'));
      return {handled:true};
    }
    if (info.protectedSource?.matches('.mf-quote-marker') || info.inPre) {
      // Native insertText may split a PRE into DIVs. Its serializer reads
      // textContent, so keep line endings in the text node itself.
      const value = String(plain || fallbackMd || '').replace(/\r\n?/g,'\n');
      const node = document.createTextNode(info.inPre ? value : value.replace(/\n+/g,' '));
      this.syncRichHistoryCaret(view);
      range.deleteContents();
      range.insertNode(node);
      sel.collapse(node,node.length);
      this.markChanged(STRUCTURAL_HISTORY);
      this.updateContext();
      return {handled:true};
    }
    if (info.literal && !info.protectedSource) {
      this.insertSmartPlainText(view,plain || fallbackMd);
      return {handled:true};
    }
    var pasteStartEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var pasteEndEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;

    // 1b. Pasting inside an in-place HTML comment (.mf-comment): step outside at edges, sanitize '-->' inside body
    var inPasteComment = pasteStartEl && pasteStartEl.closest ? pasteStartEl.closest('.mf-comment') : null;
    if (inPasteComment && inPasteComment === (pasteEndEl && pasteEndEl.closest ? pasteEndEl.closest('.mf-comment') : null)) {
      var steppedOutside = false;
      if (range.collapsed) {
        var cOpen = inPasteComment.querySelector(':scope > .mf-comment-open');
        var cClose = inPasteComment.querySelector(':scope > .mf-comment-close');
        if (cOpen && cOpen.contains(range.startContainer) && range.startOffset === 0) {
          var rOutL = document.createRange(); rOutL.setStartBefore(inPasteComment); rOutL.collapse(true);
          sel.removeAllRanges(); sel.addRange(rOutL);
          range = rOutL;
          steppedOutside = true;
        } else if (cClose && cClose.contains(range.startContainer) && range.startOffset >= (range.startContainer.nodeType === 3 ? range.startContainer.nodeValue.length : cClose.childNodes.length)) {
          var rOutR = document.createRange(); rOutR.setStartAfter(inPasteComment); rOutR.collapse(true);
          sel.removeAllRanges(); sel.addRange(rOutR);
          range = rOutR;
          steppedOutside = true;
        }
      }
      if (!steppedOutside) {
        var commentPasteText = plain || fallbackMd || '';
        var inBodyOnly = !!(pasteStartEl.closest('.mf-comment-body') && pasteEndEl.closest('.mf-comment-body'));
        if (inBodyOnly) {
          commentPasteText = commentPasteText.replace(/-->/g, '-- >');
          var hostP = inPasteComment.parentElement;
          var standaloneComment = !!(hostP && hostP.tagName === 'P' && hostP.parentElement === view && !inPasteComment.closest('blockquote,li') &&
            Array.prototype.every.call(hostP.childNodes, function (ch) {
              return ch === inPasteComment || (ch.nodeType === 3 && !ch.nodeValue.replace(/[\u200b \t]/g, ''));
            }));
          if (inPasteComment.closest('h1,h2,h3,h4,h5,h6,td,th')) {
            commentPasteText = commentPasteText.replace(/[ \t]*\n[ \t\n]*/g, ' ');
          } else if (!standaloneComment) {
            commentPasteText = commentPasteText.replace(/\n(?:[ \t]*\n)+/g, '\n');
          }
        }
        if (commentPasteText) {
          this.exec('insertText', commentPasteText);
          this.finishRichInput(view, STRUCTURAL_HISTORY, commentPasteText);
        }
        return { handled: true, range: range };
      }
    }

    // 1c. Pasting inside an inline raw HTML tag (.mf-inline-html-raw): step outside at edges, flatten to single line inside
    var inPasteRawHtml = pasteStartEl && pasteStartEl.closest ? pasteStartEl.closest('.mf-inline-html-raw') : null;
    if (inPasteRawHtml && inPasteRawHtml === (pasteEndEl && pasteEndEl.closest ? pasteEndEl.closest('.mf-inline-html-raw') : null)) {
      if (inPasteRawHtml.dataset.mfHtmlKind === 'comment') {
        const value = String(plain || fallbackMd || '').replace(/\r\n?/g,'\n');
        if (value) this.insertCommentSource(view,inPasteRawHtml,range,value);
        return {handled:true};
      }
      var steppedOutRaw = false;
      if (range.collapsed) {
        var rRawPre = document.createRange();
        rRawPre.selectNodeContents(inPasteRawHtml);
        rRawPre.setEnd(range.startContainer, range.startOffset);
        var rawOff = rRawPre.toString().replace(/\u200b/g, '').length;
        var rawLen = (inPasteRawHtml.textContent || '').replace(/\u200b/g, '').length;
        if (rawOff === 0) {
          var rRawL = document.createRange(); rRawL.setStartBefore(inPasteRawHtml); rRawL.collapse(true);
          sel.removeAllRanges(); sel.addRange(rRawL);
          range = rRawL;
          steppedOutRaw = true;
        } else if (rawOff >= rawLen) {
          var rRawR = document.createRange(); rRawR.setStartAfter(inPasteRawHtml); rRawR.collapse(true);
          sel.removeAllRanges(); sel.addRange(rRawR);
          range = rRawR;
          steppedOutRaw = true;
        }
      }
      if (!steppedOutRaw) {
        var rawHtmlPaste = (plain || fallbackMd || '').replace(/[ \t]*\n[ \t\n]*/g, ' ');
        if (rawHtmlPaste) {
          this.exec('insertText', rawHtmlPaste);
          this.finishRichInput(view, STRUCTURAL_HISTORY, rawHtmlPaste);
        }
        return { handled: true, range: range };
      }
    }

    // 1d. Pasting inside a Level-2 muted delimiter (.mf-delimiter / .mf-raw-delim): single-line text only, block cross-boundary
    var sDelim = pasteStartEl && pasteStartEl.closest ? pasteStartEl.closest('.mf-delimiter, .mf-raw-delim') : null;
    var eDelim = pasteEndEl && pasteEndEl.closest ? pasteEndEl.closest('.mf-delimiter, .mf-raw-delim') : null;
    if (sDelim || eDelim) {
      if (sDelim && sDelim === eDelim) {
        var isUrlDelim = sDelim.classList.contains('mf-delimiter-url');
        var delimPaste = plain || fallbackMd || '';
        delimPaste = isUrlDelim ? delimPaste.replace(/[\r\n]+/g, '') : delimPaste.replace(/[ \t]*\n[ \t\n]*/g, ' ');
        if (delimPaste) {
          if (this.prepareImageInput(sDelim,range)) this.explainImageFold();
          else if (this.exec('insertText', delimPaste)) this.finishRichInput(view, STRUCTURAL_HISTORY, delimPaste);
        }
      }
      return { handled: true, range: range };
    }

    return { handled: false, range: range };
  };

  Editor.prototype.insertInlineMarkdown = function (view, inlineMd) {
    var md = String(inlineMd || '').replace(/\r\n?/g, '\n');
    if (!md || !view) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var range = sel.getRangeAt(0);
    if (!view.contains(range.commonAncestorContainer)) return false;

    this.syncRichHistoryCaret(view);
    var startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var inTableCell = !!(startEl && startEl.closest && startEl.closest('td,th'));
    if (inTableCell) md = md.replace(/[ \t]*\n[ \t\n]*/g, ' ');

    var adj = this.adjacentChars(view, range);
    return insertInline(this,view,range,MF.inline.render(md,this.ui.getRenderOpts()),adj,md.includes('\n'));
  };

  // Sanitized HTML and Markdown both own their final inline delimiter.
  // Place the insertion point after the fragment, inside any original
  // parent style. Blink's insertHTML may leave it inside the pasted style.
  function insertInline(editor,view,range,rendered,adj,multiline,external = false) {
    const sel = global.getSelection();
    var tmp = document.createElement('div');
    tmp.innerHTML = rendered;
    if (!tmp.firstChild) return false;
    const pad = pasteSpaces(editor,adj,tmp.textContent,multiline);
    if (pad.before) tmp.insertBefore(document.createTextNode(pad.before), tmp.firstChild);
    if (pad.after) tmp.appendChild(document.createTextNode(pad.after));

    editor.updateInlineMarkers(null, []);
    range.deleteContents();
    var frag = document.createDocumentFragment();
    var lastInserted = null;
    while (tmp.firstChild) {
      lastInserted = tmp.firstChild;
      frag.appendChild(lastInserted);
    }
    if (!lastInserted) return false;
    range.insertNode(frag);

    var caretRange = document.createRange();
    if (lastInserted.nodeType === 3) {
      caretRange.setStart(lastInserted, lastInserted.nodeValue.length);
    } else {
      var nextSib = lastInserted.nextSibling;
      if (nextSib && nextSib.nodeType === 3) {
        caretRange.setStart(nextSib, nextSib.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
      } else {
        var zw = document.createTextNode('\u200b');
        lastInserted.parentNode.insertBefore(zw, nextSib);
        caretRange.setStart(zw, 1);
      }
    }
    caretRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(caretRange);

    editor.prepareFootnoteRefs(view);
    editor.normalizeRichView(view);
    if (external) editor.wrapLevel1EscapesInView(view);
    editor.syncEmptyBlockState(editor.editing, view);
    editor.markChanged(STRUCTURAL_HISTORY);
    editor.updateContext();
    return true;
  }

  function isBlockLevelMarkdown(md) {
    if (!md) return false;
    var trimmed = md.replace(/^\n+|\n+$/g, '');
    if (!trimmed) return false;
    if (trimmed.indexOf('\n') >= 0) return true;
    if (['atx','fence','mathFence','hr','quote','ul','ol','refdef','fndef'].some(k => MF.RE?.[k]?.test(trimmed))) return true;
    if (/^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-+*][ \t]|\d{1,9}[.)][ \t]|```|~~~|\$\$|---|\*\*\*|___|\|.+\|)/.test(trimmed)) return true;
    if (MF.startsHtmlBlock && MF.startsHtmlBlock(trimmed) && !/^ {0,3}<!--[\s\S]*?-->[ \t]*$/.test(trimmed)) return true;
    return false;
  }

  function pasteRaw(editor,text,force) {
    const el = editor.viewport.getMountedElement(editor.editing);
    const input = editor.rawHistoryInput(el);
    if (!input) return false;
    const contained = !input._mfBlockSource && input.classList.contains('mf-src') && editor.ui.getMode() !== 'source' &&
      isContainedRawType(editor.doc.getBlock(editor.editing)?.type);
    if (!contained && !force) return false;
    if (contained) text = editor.sanitizeRawSrcPaste(input,text);
    // A sanitized-away closing tag is a refused paste, never a deletion.
    if (text) editor.replaceRawSelection(input,text,input.selectionStart,input.selectionEnd);
    else editor.ui.toast('没有可粘贴到此处的文字，原文已保留。');
    return true;
  }

  function pasteText(editor,value,markdown) {
    if (editor.composing) return false;
    const text = String(value || '').replace(/\r\n?/g,'\n');
    if (!text) return false;
    const bounds = editor.editing < 0 && editor.activeDocSelectionBounds();
    if (bounds) return pasteRange(editor,{bounds},text,markdown ? text : '');
    if (editor.editing < 0) {
      if (editor.lastIndex >= 0) editor.enter(editor.lastIndex);
      else if (markdown && editor.doc.blockCount()) editor.enter(0,{atStart:true});
    }
    if (editor.editing < 0) return false;
    if (!editor.rich) return pasteRaw(editor,text,true);
    const view = editor.activeView();
    if (!view) return false;
    editor.syncRichHistoryCaret(view);
    editor.ensureViewSelection(view);
    const range = editor.currentRange();
    if (!range || !view.contains(range.commonAncestorContainer)) return false;
    if (pasteRange(editor,{view,range},text,markdown ? text : '')) return true;
    const guarded = editor.tryPasteInGuardedSpan(view,range,text,markdown ? text : '');
    if (guarded.handled) return true;
    const node = guarded.range.startContainer, el = node.nodeType === 1 ? node : node.parentElement;
    if (!markdown || el.closest('code,pre')) editor.insertSmartPlainText(view,text);
    else if (el.closest('td,th') || !isBlockLevelMarkdown(text)) return editor.insertInlineMarkdown(view,text);
    else editor.pasteMarkdownBlocks(text,false);
    return true;
  }

  Editor.prototype.pastePlainText = function (text) { return pasteText(this,text,false); };
  Editor.prototype.pasteMarkdownText = function (text) { return pasteText(this,text,true); };

  function pasteRange(editor,{view,range,bounds,keepEol},plain,markdown,html) {
    if (range?.collapsed) return false;
    const info = range && editor.inspectRange(range);
    if (info?.sameLine && !markdown && !html && plain.includes('\n')) return false;
    if (!markdown && html) {
      const fragment = document.createElement('div');
      fragment.innerHTML = editor.cleanPastedHtml(html,plain,!!info?.sameLine,false);
      markdown = MF.viewToMarkdown(fragment,{...editor.ui.getRenderOpts(),hadNewline:false});
      if (!markdown && !plain) return true;
    }
    if (!markdown && view) {
      const pad = pasteSpaces(editor,editor.adjacentChars(view,range),plain,plain.includes('\n'));
      plain = pad.before + plain + pad.after;
    }
    const action = markdown ? {markdown,blocks:isBlockLevelMarkdown(markdown),keepEol} : {text:plain,blocks:/\n\n/.test(plain)};
    return bounds ? editor.editDocumentRange(bounds,action) : editor.editSelectedRange(view,action,info);
  }

  // Both editing modes give the first supported file precedence over
  // the clipboard's HTML and text representations of the same picture.
  Editor.clipboardImage = function (cd) {
    for (const file of cd?.files || []) {
      if (MF.imageFormats.fileExtension(file)) return file;
    }
    for (const item of cd?.items || []) {
      const file = item.kind === 'file' && item.getAsFile();
      if (file && MF.imageFormats.fileExtension(file)) return file;
    }
  };

  function readPasteData(cd) {
    const file = Editor.clipboardImage(cd);
    if (file) return {file};
    const types = cd.types;
    const read = type => types?.length && !types.includes(type) ? '' : cd.getData(type) || '';
    const mfMd = read(TIMAEUS_MARKDOWN), mfInlineMd = read(TIMAEUS_INLINE_MARKDOWN);
    // Windows can advertise a format but return no data while another
    // reader has the clipboard open. Our own source entries are never empty.
    if (!mfMd && !mfInlineMd && (types?.includes(TIMAEUS_MARKDOWN) || types?.includes(TIMAEUS_INLINE_MARKDOWN))) {
      return {missingMarkdown:true};
    }
    const plain = read('text/plain').replace(/\r\n?/g,'\n');
    const html = read('text/html');
    return {mfMd,mfInlineMd,plain,html};
  }

  Editor.prototype.onPaste = function (e) {
    if (e.defaultPrevented) return;
    const replacingDocSelection = this.editing < 0 && this.activeDocSelectionBounds();
    if (this.editing < 0 && !replacingDocSelection) return;
    // A paste can arrive without an editor keydown. The IME owns the
    // candidate and its replacement range until compositionend.
    if (this.composing) { e.preventDefault(); return; }
    let data;
    try { data = e.clipboardData && readPasteData(e.clipboardData); } catch (_) {}
    if (!data || data.missingMarkdown) {
      e.preventDefault();
      this.ui.toast(data?.missingMarkdown ? '未读到剪贴板里的 Markdown，原文已保留。请再粘贴一次。' :
        '未能读取剪贴板，原文已保留。请再粘贴一次。','error');
      return;
    }
    const {file,mfMd,mfInlineMd,plain,html} = data;
    if (file) {
      e.preventDefault();
      const imageView = this.rich && this.activeView();
      if (imageView) this.syncRichHistoryCaret(imageView);
      this.pasteImageFile(file,replacingDocSelection);
      return;
    }
    if (!mfMd && !mfInlineMd && !plain && !html) { e.preventDefault(); return; }
    if (replacingDocSelection) {
      e.preventDefault();
      return pasteRange(this,{bounds:replacingDocSelection,keepEol:!!mfMd},plain,mfMd || mfInlineMd,html);
    }
    if (this.editing < 0) return;
    const view = this.rich && this.activeView();
    if (!this.rich) {
      if (!mfMd && !mfInlineMd && !plain) {
        e.preventDefault();
        this.ui.toast('剪贴板里没有可粘贴的文字，原文已保留。');
        return;
      }
      var rawEl = this.viewport.getMountedElement(this.editing);
      if (rawEl && rawEl.classList.contains('mf-refdef-widget-editing')) {
        var synEl = rawEl.querySelector('.mf-refdef-syntax[contenteditable="true"]');
        if (synEl && this.onRefDefSyntaxInput) {
          e.preventDefault();
          if (this.prepareRefDefInput(synEl)) {
            this.explainRefDefFold();
            return;
          }
          var synText = (mfMd || mfInlineMd || plain).replace(/\r?\n/g, ' ');
          const revision = this._draftRevision;
          try {
            if (document.execCommand('insertText', false, synText) && this._draftRevision === revision)
              this.onRefDefSyntaxInput(synEl);
          } finally {
            if (synEl._refdefState) synEl._refdefState.inputSide = null;
          }
          return;
        }
      }
      if (pasteRaw(this,(mfMd || mfInlineMd || plain).replace(/\r\n?/g,'\n'),replacingDocSelection)) e.preventDefault();
      return;
    }
    var sel = global.getSelection();
    var range = sel?.rangeCount && sel.getRangeAt(0);
    if (!range || !view?.contains(range.commonAncestorContainer)) {
      e.preventDefault();
      this.ui.toast('粘贴位置已改变，原文已保留。');
      return;
    }
    this.syncRichHistoryCaret(view);

    if (pasteRange(this,{view,range,keepEol:!!mfMd},plain,mfMd || mfInlineMd,html)) {
      e.preventDefault();
      return;
    }

    // 1b-1d. Guarded spans (.mf-comment, .mf-inline-html-raw, .mf-delimiter, .mf-raw-delim)
    var guarded = this.tryPasteInGuardedSpan(view, range, plain, mfMd || mfInlineMd);
    if (guarded.handled) {
      e.preventDefault();
      return;
    }
    range = guarded.range;
    var pasteStartEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var inTableCell = !!(pasteStartEl && pasteStartEl.closest && pasteStartEl.closest('td,th'));

    if (mfMd && !inTableCell) {
      e.preventDefault();
      this.pasteMarkdownBlocks(mfMd);
      return;
    }
    if (mfInlineMd && !(pasteStartEl && pasteStartEl.closest && pasteStartEl.closest('code,pre'))) {
      e.preventDefault();
      this.insertInlineMarkdown(view, mfInlineMd);
      return;
    }

    // 2. External plain-text paste strictly obeys Level-1 literal escaping (never covertly wraps URLs or parses Markdown blocks).
    var adj = this.adjacentChars(view, range);

    // 4. Sanitize rich HTML paste so external font/background styles and CF_HTML wrapper newlines never pollute prose
    if (html) {
      e.preventDefault();
      var cleanFrag = this.cleanPastedHtml(html, plain, adj.hasInlineText || inTableCell, inTableCell);
      const isBlockHtml = !inTableCell && /<(?:p|div|h[1-6]|ul|ol|li|blockquote|table|pre|hr)\b/i.test(cleanFrag);
      if (isBlockHtml && (html.length > 65536 || pasteStartEl?.closest('li,blockquote,.mf-fn-body'))) {
        var blocks = document.createElement('div');
        blocks.innerHTML = cleanFrag;
        this.pasteMarkdownBlocks(MF.viewToMarkdown(blocks, Object.assign(this.ui.getRenderOpts(), { hadNewline: false })) || plain,false);
        return;
      }
      if (cleanFrag) {
        if (!/<[a-z!/]/i.test(cleanFrag)) {
          // Pure text after stripping <span>/styles -> insert via insertText to avoid Blink HTML SmartReplace quirks
          var probePlain = document.createElement('div');
          probePlain.innerHTML = cleanFrag;
          this.insertSmartPlainText(view, probePlain.textContent || plain);
          return;
        }
        if (!isBlockHtml) return insertInline(this,view,range,cleanFrag,adj,false,true);
        this.exec('insertHTML',cleanFrag);
        this.normalizeRichView(view);
        if (this.wrapLevel1EscapesInView) this.wrapLevel1EscapesInView(view);
        this.prepareQuoteMarkers(view);
        this.markChanged(STRUCTURAL_HISTORY);
        this.updateContext();
      }
      return;
    }

    // 5. Plain-text paste: bypass Chromium SmartReplace so CJK never gets stray spaces while Western words keep clean spacing
    if (plain) {
      e.preventDefault();
      this.insertSmartPlainText(view, plain);
    }
  };

  // If both clipboard channels spell the same text, use the plain one
  // to locate invisible characters precisely, keeping HTML's formatting.
  function matchClipboardSpaces(body,plain) {
    if (!/[\u200b\u00a0]/.test(plain)) return;
    const visible = s => s.replace(/\u200b/g,'').replace(/\u00a0/g,' ');
    const rich = body.textContent;
    if (rich===plain || visible(rich)!==visible(plain)) return;
    const walker = document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    let pos = 0;
    for (let node; (node=walker.nextNode());) {
      const start = pos;
      for (const letter of node.data) {
        if (letter==='\u200b') continue;
        while (plain[pos]==='\u200b') pos++;
        pos += letter.length;
      }
      while (plain[pos]==='\u200b') pos++;
      node.data = plain.slice(start,pos);
    }
  }

  Editor.prototype.cleanPastedHtml = function (html, fallbackPlain, inlineContext, inTableCell) {
    try {
      var fragment = extractHtmlFragment(html);
      // A template is inert. No source element or attribute is adopted:
      // scrub builds only the editing vocabulary and checks each URL.
      const template = document.createElement('template');
      template.innerHTML = fragment;
      const blockTags = /^(P|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TR|TH|TD)$/;
      var plainStr = String(fallbackPlain || '');
      matchClipboardSpaces(template.content,plainStr);
      const keepZero = plainStr.includes('\u200b'), keepNbsp = plainStr.includes('\u00a0');
      function scrub(root, active) {
        var out = '';
        for (var i = 0; i < root.childNodes.length; i++) {
          var n = root.childNodes[i];
          if (n.nodeType === 3) {
            var tv = keepZero ? n.nodeValue : n.nodeValue.replace(/\u200b/g, '');
            if (inTableCell) tv = tv.replace(/[ \t]*\r?\n[ \t\r\n]*/g, ' ');
            if (!keepNbsp) tv = tv.replace(/\u00a0/g,' ');
            out += MF.inline.literalText(tv);
            continue;
          }
          if (n.nodeType !== 1) continue;
          var tag = n.tagName;
          if (n.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
              /^(SCRIPT|STYLE|META|LINK|HEAD|TITLE|IFRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT)$/.test(tag)) continue;
          if (isEditorChromeElement(n)) continue;
          if (tag === 'SUP' && n.classList && n.classList.contains('mf-fnref')) {
            var fnId = sanitizeFootnoteId(n.textContent || n.getAttribute('data-fn-id') || '');
            if (fnId) out += MF.inline.renderFootnoteRef(fnId);
            continue;
          }
          const style = MF.inline.byTag[tag], low = style?.tag || tag.toLowerCase();
          if (tag === 'BR') { out += inTableCell ? ' ' : '<br>'; continue; }
          if (tag === 'HR') { out += inTableCell ? ' ' : '<hr>'; continue; }
          if (tag === 'IMG') {
            var src = MF.inline.resolveUrl(n.getAttribute('src') || '',null,true);
            var alt = n.getAttribute('alt') || '';
            if (src && src !== '#') out += '<img class="mf-img" src="' + MF.escapeHtml(src) + '" alt="' + MF.escapeHtml(alt) + '">';
            continue;
          }
          const inner = scrub(n,style && !active[low] ? {...active,[low]:true} : active);
          const block = blockTags.test(tag);
          if (inTableCell && (block || tag === 'DIV')) {
            var trimmedInner = inner.trim();
            if (trimmedInner) out += (out && !/\s$/.test(out) ? ' ' : '') + trimmedInner;
            continue;
          }
          if (style ? active[low] : !block && !MF.inline.isWrapper(tag)) { out += inner; continue; }
          if (tag === 'A') {
            var href = MF.inline.safeUrl(n.getAttribute('href') || '');
            out += '<a class="mf-link" href="' + MF.escapeHtml(href) + '" data-mf-url="' + MF.escapeHtml(href) + '">' + inner + '</a>';
            continue;
          }
          out += '<' + low + '>' + inner + '</' + low + '>';
        }
        return out;
      }
      var res = scrub(template.content, {}).replace(/^[\r\n]+|[\r\n]+$/g, '');
      if (inTableCell) res = res.replace(/[ \t]*\r?\n[ \t\r\n]*/g, ' ').replace(/ {2,}/g, ' ');
      if (inlineContext) {
        var singleP = /^<p>([\s\S]*)<\/p>$/i.exec(res);
        if (singleP && !/<p\b|<\/p>/i.test(singleP[1])) res = singleP[1];
      }
      if (inTableCell) plainStr = plainStr.replace(/[ \t]*\r?\n[ \t\r\n]*/g, ' ');
      if (!/^[ \t\u00a0]/.test(plainStr)) res = res.replace(/^(?:[ \t\u00a0]|&nbsp;)+/, '');
      if (!/[ \t\u00a0]$/.test(plainStr)) res = res.replace(/(?:[ \t\u00a0]|&nbsp;)+$/, '');
      return res || MF.inline.literalText(plainStr);
    } catch (e) {
      return MF.inline.literalText(fallbackPlain || '');
    }
  };

  // Split only the paragraph under the caret. Serializing fragments of
  // the whole view would duplicate the enclosing list/quote/definition.
  Editor.prototype.pasteNestedBlocks = function (view,range,text,plain) {
    if (!range) return false;
    const start = range.startContainer;
    if (!(start.nodeType === 1 ? start : start.parentElement).closest('li,blockquote,.mf-fn-body')) return false;
    const line = this.inspectRange(range).sameLine;
    if (!line || !line.matches('p,h1,h2,h3,h4,h5,h6')) {
      this.ui.toast('请在一个段落内粘贴多段内容。');
      return true;
    }
    const fragment = document.createDocumentFragment();
    if (plain) {
      for (const str of text.split(/\n{2,}/)) {
        const p = document.createElement('p');
        p.className = 'mf-p';
        str.split('\n').forEach((s,i) => {
          if (i) p.append(document.createElement('br'));
          if (/[\u200b\u00a0\t]|  /.test(s)) p.insertAdjacentHTML('beforeend',MF.inline.literalText(s));
          else p.append(document.createTextNode(s));
        });
        fragment.append(p);
      }
    } else {
      const opts = {...this.ui.getRenderOpts(),frontmatter:false};
      const {li,blocks} = MF.lex(text,opts);
      const tmp = document.createElement('div');
      tmp.innerHTML = blocks.filter(b => b.type !== 'blank').map(b => MF.renderBlock(li,b,opts,1)).join('');
      fragment.append(...tmp.childNodes);
    }
    if (!fragment.lastElementChild) return true;
    this.syncRichHistoryCaret(view);
    range = this.stripDelimitersPreservingSelection(view);
    if (!range || !line.contains(range.commonAncestorContainer)) return true;
    const tail = document.createRange();
    tail.selectNodeContents(line);
    tail.setStart(range.endContainer,range.endOffset);
    const after = document.createElement('p');
    after.className = 'mf-p';
    after.append(tail.extractContents());
    range.deleteContents();
    if (plain && line.tagName === 'P') {
      const first = fragment.firstElementChild;
      if (!MF.editContent.hasContent(line)) line.querySelector(':scope > br:only-child')?.remove();
      line.append(...first.childNodes);
      first.remove();
    }
    const last = fragment.lastElementChild || line;
    line.after(fragment);
    if (last !== line && !MF.editContent.hasContent(line)) line.remove();
    this.placeCaret(last,false);
    if (MF.editContent.hasContent(after)) {
      if (plain && last.tagName === 'P') last.append(...after.childNodes);
      else last.after(after);
    }
    this.prepareQuoteMarkers(view);
    this.markChanged(STRUCTURAL_HISTORY);
    this.updateContext();
    return true;
  };

  Editor.prototype.pasteMarkdownBlocks = function (text,keepEol = true) {
    const first = this.editing, view = this.activeView();
    if (first < 0 || !view) return false;
    this.syncMarkerState();
    const range = this.currentRange();
    if (this.pasteNestedBlocks(view,range,text,false)) return true;
    const draft = this.snapshotEdit();
    if (!draft) return false;
    const opts = {...this.ui.getRenderOpts(),hadNewline:false};
    const nl = draft.text.match(/\r?\n/)?.[0] || this.doc.preferredEol(first);
    const terminal = MF.blockSyntax.terminal(draft.text) || (this.doc.getBlock(first+1) ? nl : '');
    let prefix = MF.blockSyntax.body(draft.text), suffix = '';
    if (range && view.contains(range.commonAncestorContainer)) {
      const slice = this.proseSlice(draft,range,opts);
      if (slice) ({prefix,suffix} = slice);
      else {
        const left = document.createRange(), right = document.createRange();
        left.selectNodeContents(view);
        right.selectNodeContents(view);
        left.setEnd(range.startContainer,range.startOffset);
        right.setStart(range.endContainer,range.endOffset);
        prefix = this.markdownFromSelectionRange(left,opts);
        suffix = this.markdownFromSelectionRange(right,opts);
      }
    }
    const value = keepEol ? text : text.replace(/\r\n?|\n/g,nl);
    if (!prefix && !suffix && !this.changed && value === draft.text) return true;
    return this.placeBlocks({first,draft},{prefix,suffix,value,nl,terminal});
  };

  Editor.prototype.dropImageFile = function (file,event) {
    if (this.composing || this.ui.isModalOpen()) return false;
    // Keep an existing insertion point. In reading view use a collapsed
    // range at the drop, never a stale selection from another paragraph.
    if (this.editing < 0) {
      const point = this.viewport.getScroller().contains(event.target) &&
        this.resolveSelectionPoint(event.clientX,event.clientY);
      const idx = point && this.docPointFromDom(point.node,point.offset)?.blockIdx;
      if (!point || idx == null || !this.isRichBlock(this.doc.getBlock(idx))) {
        this.ui.toast('请将图片拖到正文中，或先把光标放在要插入的位置。');
        return false;
      }
      const range = document.createRange();
      range.setStart(point.node,point.offset);
      range.collapse(true);
      this.enter(idx,{range});
      if (this.editing !== idx || !this.rich) return false;
    }
    return this.pasteImageFile(file);
  };

  function readImageBase64(file) {
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = reader.result || '', comma = url.indexOf(',');
        resolve(comma < 0 ? '' : url.slice(comma+1));
      };
      reader.onerror = () => reject(reader.error);
      reader.onabort = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  Editor.prototype.pasteImageFile = async function (file, bounds, sourceTarget) {
    if (!sourceTarget && !bounds && !this.doc.getBlock(this.editing)) return false;
    const isCurrent = this.insertionCheck(sourceTarget?.isCurrent,bounds);
    const filePath = this.window.getFilePath();
    if (!isCurrent()) return false;
    const ext = MF.imageFormats.fileExtension(file);
    if (!ext || file.size === 0) {
      this.ui.toast('不支持的图片格式或图片为空。','error');
      return false;
    }

    // A selection can change during either read or save. Never insert
    // into another draft or write a file after losing the original target.
    let saved;
    try {
      const base64 = await readImageBase64(file);
      if (!base64) return false;
      if (!isCurrent()) {
        if (this.window.isCurrentEditor(this)) this.ui.toast('插入位置已改变，未插入图片。');
        return false;
      }
      saved = await this.window.saveImage(filePath,base64,ext);
    } catch (err) {
      if (isCurrent()) this.ui.toast('保存图片失败：' + (err?.message || err), 'error');
      return false;
    }
    if (!isCurrent()) {
      if (saved?.src && !saved.error && this.window.isCurrentEditor(this)) this.toastUnusedPastedImage(saved);
      return false;
    }
    if (saved?.error || typeof saved?.src !== 'string' || !saved.src) {
      this.ui.toast('保存图片失败：' + (saved?.error || ''), 'error');
      return false;
    }

    const {src} = saved;
    if (sourceTarget) return sourceTarget.insert(src);
    if (bounds) return this.replaceDocSelectionWithImage(bounds,saved);
    if (this.rich) {
      if (!this.insertImage(src)) return false;
      this.toastInsertedImage(src);
      return true;
    }
    const ta = this.rawHistoryInput(this.viewport.getMountedElement(this.editing));
    if (!ta) return false;
    this.replaceRawSelection(ta,MF.newImageMarkdown(src),ta.selectionStart,ta.selectionEnd);
    return true;
  };

  Editor.prototype.toastInsertedImage = function (src) {
    this.ui.toast(/^data:/i.test(src) ? '已插入图片' : '已插入图片 ' + src);
  };

  Editor.prototype.toastUnusedPastedImage = function (saved) {
    var location = saved.path || (!/^data:/i.test(saved.src) && saved.src);
    if (location) this.ui.toast('图片已保存，未插入：' + location);
    else this.ui.toast('选区已变化，请重新粘贴图片。');
  };

  Editor.isWesternWordChar = isWesternWordChar;
  Editor.isCjkChar = isCjkChar;
  Editor.computePasteSpaces = computePasteSpaces;
  Editor.extractHtmlFragment = extractHtmlFragment;
})(typeof window !== 'undefined' ? window : globalThis);
