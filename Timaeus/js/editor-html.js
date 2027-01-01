/* Interactive comments and editable raw HTML use the renderer’s metadata and tag rules. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {STRUCTURAL_HISTORY} = MF.editSession;
  const {makeRawDelim,makeInlineHtmlRaw,buildUnwrappedTagNodes,setCollapsedCaret,
    mergeAdjacentRawDelims,cleanTextOnly,placeCaretAtLinearOffset} = MF.markers;

  function makeCommentToggle() {
    var tog = document.createElement('span');
    tog.className = 'mf-comment-toggle';
    tog.contentEditable = 'false';
    tog.setAttribute('role', 'button');
    tog.setAttribute('aria-label', '收起 HTML 注释');
    return tog;
  }

  function syncCommentMeta(c,body) {
    if (c.classList.contains('mf-comment-expanded')) {
      c.removeAttribute('aria-label');
      return;
    }
    const label = MF.inline.commentLabel(body);
    if (c.getAttribute('aria-label') !== label) c.setAttribute('aria-label',label);
  }

  function syncToggle(c) {
    const toggle = c.querySelector(':scope > .mf-comment-toggle');
    if (c.classList.contains('mf-comment-expanded')) {
      c.removeAttribute('contenteditable');
      if (!toggle || toggle !== c.lastChild) c.append(toggle || makeCommentToggle());
    } else {
      toggle?.remove();
      c.contentEditable = 'false';
    }
  }

  function commentFullText(node,field) {
    if (!node) return '';
    if (node.nodeType === 3) return MF.editContent.sourceText(node.nodeValue || '',field || node);
    if (node.nodeType !== 1 && node.nodeType !== 11) return '';
    if (node.nodeType === 1 && node.classList && node.classList.contains('mf-comment-toggle')) return '';
    if (node.nodeType === 1 && node.tagName === 'BR') return '\n';
    var out = '';
    for (var i = 0; i < node.childNodes.length; i++) out += commentFullText(node.childNodes[i],field);
    return out;
  }

  function commentCaretOffset(root, point) {
    if (!root || !point || !point.anchorNode || !root.contains(point.anchorNode)) return -1;
    var r = document.createRange();
    r.selectNodeContents(root);
    try { r.setEnd(point.anchorNode, point.anchorOffset); } catch (_) { return -1; }
    return commentFullText(r.cloneContents(),root.dataset?.mfSpacing ? root : null).length;
  }

  function isOnlyMeaningfulChild(container, target) {
    if (!container) return false;
    for (var ch = container.firstChild; ch; ch = ch.nextSibling) {
      if (ch === target) continue;
      if (ch.nodeType === 3) {
        if (ch.nodeValue.replace(/[\u200b \t]/g, '') !== '') return false;
      } else if (ch.nodeType === 1) {
        if (ch.tagName === 'BR' && !ch.nextSibling) continue;
        if (ch.classList && (ch.classList.contains('mf-quote-marker') || ch.classList.contains('mf-delimiter'))) continue;
        return false;
      }
    }
    return true;
  }

  function makeCommentPart(cls, text) {
    var sp = document.createElement('span');
    sp.className = cls;
    if (text?.includes('\u200b')) sp.dataset.mfSpacing = '\u200b';
    if (text) sp.textContent = text;
    return sp;
  }

  function isCanonicalCommentEl(c, openTxt, bodyTxt, closeTxt) {
    var expanded = c.classList.contains('mf-comment-expanded');
    var expectedLen = expanded ? 4 : 3;
    if (c.childNodes.length !== expectedLen) return false;
    var o = c.childNodes[0], b = c.childNodes[1];
    var cl = c.childNodes[2];
    if (expanded) {
      var tog = c.childNodes[3];
      if (!tog || tog.nodeType !== 1 || !tog.classList.contains('mf-comment-toggle')) return false;
    }
    if (o.nodeType !== 1 || !o.classList.contains('mf-comment-open') || o.childNodes.length !== 1 || o.firstChild.nodeType !== 3 || o.firstChild.nodeValue !== openTxt) return false;
    if (cl.nodeType !== 1 || !cl.classList.contains('mf-comment-close') || cl.childNodes.length !== 1 || cl.firstChild.nodeType !== 3 || cl.firstChild.nodeValue !== closeTxt) return false;
    if (b.nodeType !== 1 || !b.classList.contains('mf-comment-body')) return false;
    if (bodyTxt === '') return b.childNodes.length === 0;
    return b.childNodes.length === 1 && b.firstChild.nodeType === 3 && b.firstChild.nodeValue === bodyTxt;
  }

  function buildUnwrappedCommentNodes(full) {
    var nodes = [];
    var cAt = full.indexOf('<!--');
    if (cAt >= 0) {
      if (cAt > 0) nodes.push(document.createTextNode(full.slice(0, cAt)));
      nodes.push(makeRawDelim('<!--'));
      if (cAt + 4 < full.length) nodes.push(document.createTextNode(full.slice(cAt + 4)));
      return nodes;
    }
    var ltAt = full.indexOf('<');
    if (ltAt >= 0) {
      if (ltAt > 0) nodes.push(document.createTextNode(full.slice(0, ltAt)));
      nodes.push(makeRawDelim('<'));
      if (ltAt + 1 < full.length) nodes.push(document.createTextNode(full.slice(ltAt + 1)));
      return nodes;
    }
    if (full) nodes.push(document.createTextNode(full));
    return nodes;
  }

  Editor.prototype.reconcileComments = function (root) {
    var result = { mutated: false, spilled: false, unwrapped: false };
    if (!root) return result;
    var sel = global.getSelection();
    var comments = root.querySelectorAll('.mf-comment,.mf-inline-html-raw[data-mf-html-kind="comment"]');

    for (var i = 0; i < comments.length; i++) {
      var c = comments[i];
      if (!c.isConnected) continue;
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && c.contains(sel.anchorNode));
      var absOff = caretInside ? commentCaretOffset(c, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var full = commentFullText(c);

      if (!full) {
        var prevS = c.previousSibling, nextS = c.nextSibling;
        c.remove();
        if (caretInside) {
          if (prevS && prevS.nodeType === 3) setCollapsedCaret(prevS, prevS.nodeValue.length);
          else if (nextS && nextS.nodeType === 3) setCollapsedCaret(nextS, 0);
        }
        result.mutated = true;
        continue;
      }

      var m = /^([\s\S]*?)(<!--)([\s\S]*?)(-->)([\s\S]*)$/.exec(full);
      var degenerate = null;
      if (!m) degenerate = /^([\s\S]*?)(<!-?)(-->)([\s\S]*)$/.exec(full);

      // An unfinished second comment is already Markdown source. Do not
      // escape its opener, or turn its private contents into live links.
      if (c.dataset.mfHtmlKind === 'comment') {
        if (!m && !degenerate && full.startsWith('<!--')) continue;
        c.className = 'mf-comment mf-comment-expanded';
        c.removeAttribute('data-mf-error');
        delete c.dataset.mfHtmlKind;
        delete c.dataset.mfSpacing;
      }
      if (m || degenerate) {
        var prefix = m ? m[1] : degenerate[1];
        var openTxt = m ? m[2] : degenerate[2];
        var bodyTxt = m ? m[3] : '';
        var closeTxt = m ? m[4] : degenerate[3];
        var suffix = m ? m[5] : degenerate[4];

        if (!prefix && !suffix && isCanonicalCommentEl(c, openTxt, bodyTxt, closeTxt)) {
          syncCommentMeta(c, bodyTxt);
          continue;
        }

        var parent = c.parentNode;
        var pNode = null, sNode = null;
        if (prefix) {
          pNode = document.createTextNode(prefix);
          parent.insertBefore(pNode, c);
          result.spilled = true;
        }
        var wasExpanded = c.classList.contains('mf-comment-expanded');
        c.textContent = '';
        var openEl = makeCommentPart('mf-comment-delim mf-comment-open', openTxt);
        var bodyEl = makeCommentPart('mf-comment-body', bodyTxt);
        var closeEl = makeCommentPart('mf-comment-delim mf-comment-close', closeTxt);
        c.appendChild(openEl);
        c.appendChild(bodyEl);
        c.appendChild(closeEl);
        if (wasExpanded) c.appendChild(makeCommentToggle());
        syncCommentMeta(c, bodyTxt);
        if (wasExpanded) c.removeAttribute('contenteditable');
        else c.contentEditable = 'false';
        if (suffix) {
          sNode = document.createTextNode(suffix);
          parent.insertBefore(sNode, c.nextSibling);
          result.spilled = true;
        }
        if (caretInside && absOff >= 0) {
          var pLen = prefix.length;
          var oEnd = pLen + openTxt.length;
          var bEnd = oEnd + bodyTxt.length;
          var clEnd = bEnd + closeTxt.length;
          if (pNode && absOff <= pLen) {
            setCollapsedCaret(pNode, absOff);
          } else if (sNode && absOff > clEnd) {
            setCollapsedCaret(sNode, Math.min(sNode.nodeValue.length, absOff - clEnd));
          } else if (absOff <= oEnd) {
            setCollapsedCaret(openEl.firstChild, Math.max(0, absOff - pLen));
          } else if (absOff <= bEnd) {
            if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, Math.max(0, absOff - oEnd));
            else setCollapsedCaret(bodyEl, 0);
          } else {
            setCollapsedCaret(closeEl.firstChild, Math.min(closeTxt.length, Math.max(0, absOff - bEnd)));
          }
        }
        result.mutated = true;
      } else {
        // Broken delimiter (`<!--` or `-->` edited/deleted): unwrap immediately to muted .mf-raw-delim + dark text.
        var unwrappedNodes = buildUnwrappedCommentNodes(full);
        var frag = document.createDocumentFragment();
        for (var u = 0; u < unwrappedNodes.length; u++) frag.appendChild(unwrappedNodes[u]);
        c.parentNode.replaceChild(frag, c);
        if (caretInside && absOff >= 0) placeCaretAtLinearOffset(unwrappedNodes, absOff);
        result.mutated = true;
        result.unwrapped = true;
      }
    }

    // Clean up any orphaned .mf-comment-delim / .mf-comment-body left after partial range deletion.
    var orphans = root.querySelectorAll('.mf-comment-delim, .mf-comment-body');
    for (var k = 0; k < orphans.length; k++) {
      var orph = orphans[k];
      if (!orph.isConnected || orph.closest('.mf-comment')) continue;
      var oCaret = !!(sel && sel.rangeCount && sel.isCollapsed && orph.contains(sel.anchorNode));
      var oOff = oCaret ? commentCaretOffset(orph, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var oFull = commentFullText(orph);
      var oNodes = buildUnwrappedCommentNodes(oFull);
      var oFrag = document.createDocumentFragment();
      for (var oj = 0; oj < oNodes.length; oj++) oFrag.appendChild(oNodes[oj]);
      orph.parentNode.replaceChild(oFrag, orph);
      if (oCaret && oOff >= 0) placeCaretAtLinearOffset(oNodes, oOff);
      result.mutated = true;
      result.unwrapped = true;
    }

    return result;
  };

  Editor.prototype.handleCommentEnter = function (e, view, sel, anchorEl) {
    if (!sel || !sel.rangeCount) return false;
    var comment = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-comment') : null;
    if (!comment || !view.contains(comment)) return false;
    var range = sel.getRangeAt(0);
    if (!comment.contains(range.startContainer) || !comment.contains(range.endContainer)) return false;

    var openEl = comment.querySelector(':scope > .mf-comment-open');
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    var closeEl = comment.querySelector(':scope > .mf-comment-close');
    var full = commentFullText(comment);
    var absStart = commentCaretOffset(comment, { anchorNode: range.startContainer, anchorOffset: range.startOffset });
    var absEnd = range.collapsed ? absStart : commentCaretOffset(comment, { anchorNode: range.endContainer, anchorOffset: range.endOffset });
    if (absStart < 0 || absEnd < 0) return false;
    var openLen = openEl ? cleanTextOnly(openEl.textContent).length : 4;
    var closeLen = closeEl ? cleanTextOnly(closeEl.textContent).length : 3;
    var bodyEnd = Math.max(openLen, full.length - closeLen);

    // Offset 0 before `<!--`: move range before .mf-comment so normal Enter inserts a Level-1 paragraph above.
    if (range.collapsed && absStart === 0) {
      var rBefore = document.createRange();
      rBefore.setStartBefore(comment);
      rBefore.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rBefore);
      return false;
    }
    // Tail after `-->`: move range after .mf-comment so normal Enter opens/splits into a Level-1 paragraph below.
    if (range.collapsed && absStart >= full.length) {
      var rAfter = document.createRange();
      rAfter.setStartAfter(comment);
      rAfter.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rAfter);
      return false;
    }
    // Strictly inside `<!--` or `-->` delimiter token: do not tear delimiter with Enter.
    if (range.collapsed && ((absStart > 0 && absStart < openLen) || (absStart > bodyEnd && absStart < full.length))) {
      e.preventDefault();
      return true;
    }

    // Inside `.mf-comment-body` (or at `<!--|` / `|-->`): insert literal `\n` inside the comment.
    e.preventDefault();
    if (comment.closest('h1,h2,h3,h4,h5,h6,td,th')) return true;
    if (!bodyEl) return true;

    var bStart = Math.max(0, absStart - openLen);
    var bEnd = Math.max(bStart, Math.min(bodyEnd - openLen, absEnd - openLen));
    var bodyText = commentFullText(bodyEl);
    var hostP = comment.parentElement;
    var isStandalone = !!(hostP && hostP.tagName === 'P' && hostP.parentElement === view &&
      !comment.closest('blockquote,li') && isOnlyMeaningfulChild(hostP, comment));

    var nextBody = bodyText.slice(0, bStart) + '\n' + bodyText.slice(bEnd);
    if (!isStandalone && /\n[ \t]*\n/.test(nextBody)) {
      return true;
    }

    bodyEl.textContent = nextBody;
    syncCommentMeta(comment, nextBody);
    if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, bStart + 1);
    else setCollapsedCaret(bodyEl, 0);
    this.markChanged(STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
    return true;
  };

  Editor.prototype.prepareComments = function (root) {
    if (!root || !root.querySelectorAll) return;
    var comments = root.querySelectorAll('.mf-comment');
    for (var i = 0; i < comments.length; i++) {
      var c = comments[i];
      var bodyEl = c.querySelector(':scope > .mf-comment-body');
      syncCommentMeta(c, bodyEl ? commentFullText(bodyEl) : '');
      syncToggle(c);
    }
  };

  Editor.prototype.expandComment = function (comment, opts) {
    if (!comment || !comment.isConnected || !comment.classList.contains('mf-comment')) return false;
    opts = opts || {};
    this.ui.hideTip?.();
    var view = comment.closest('.mf-view');
    comment.classList.add('mf-comment-expanded');
    comment.removeAttribute('data-mf-find-expanded');
    this._closedComment = null;
    syncToggle(comment);
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    syncCommentMeta(comment, bodyEl ? commentFullText(bodyEl) : '');
    if (opts.focus !== false && view) {
      try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
      if (!opts.preserveSelection) {
        if (bodyEl) {
          if (bodyEl.firstChild && bodyEl.firstChild.nodeType === 3) {
            setCollapsedCaret(bodyEl.firstChild, opts.atStart ? 0 : bodyEl.firstChild.nodeValue.length);
          } else {
            setCollapsedCaret(bodyEl, 0);
          }
        } else {
          setCollapsedCaret(comment, comment.childNodes.length);
        }
      }
    }
    if (!opts.silent) {
      var idx = view ? this.blockIndexFrom(view) : -1;
      if (idx >= 0) this.viewport.invalidate(idx);
      if (opts.focus !== false) this.updateContext();
    }
    return true;
  };

  Editor.prototype.collapseComment = function (comment, opts) {
    if (!comment || !comment.isConnected || !comment.classList.contains('mf-comment')) return false;
    opts = opts || {};
    this.ui.hideTip?.();
    var view = comment.closest('.mf-view');
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    comment.classList.remove('mf-comment-expanded');
    comment.removeAttribute('data-mf-find-expanded');
    syncToggle(comment);
    syncCommentMeta(comment, bodyEl ? commentFullText(bodyEl) : '');
    if (opts.placeCaretAfter) this._closedComment = comment;
    if (opts.placeCaretAfter && comment.parentNode) {
      if (view) {
        try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
      }
      var nextSib = comment.nextSibling;
      if (nextSib && nextSib.nodeType === 3) {
        setCollapsedCaret(nextSib, nextSib.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
      } else {
        var zw = document.createTextNode('\u200b');
        comment.parentNode.insertBefore(zw, nextSib);
        setCollapsedCaret(zw, 1);
      }
    }
    if (!opts.silent) {
      var idx = view ? this.blockIndexFrom(view) : -1;
      if (idx >= 0) this.viewport.invalidate(idx);
      if (opts.placeCaretAfter) this.updateContext();
    }
    return true;
  };

  function restoreBreaks(root,except) {
    for (const item of root.querySelectorAll('[data-mf-html-kind="break"]')) {
      if (except?.has(item)) continue;
      const br = document.createElement('br');
      br.dataset.mfRawBr = item.textContent;
      item.replaceWith(br);
    }
  }

  Editor.prototype.closeHtmlFields = function (root) {
    if (!root || !root.querySelectorAll) return false;
    this._closedComment = null;
    restoreBreaks(root);
    var expanded = root.querySelectorAll('.mf-comment.mf-comment-expanded');
    if (!expanded.length) return false;
    for (var i = 0; i < expanded.length; i++) {
      this.collapseComment(expanded[i], { preserveSelection: true, silent: true });
    }
    return true;
  };

  // Tags already have a source text node. Only <br> needs a temporary
  // field: replace the native break while the caret touches either side.
  Editor.prototype.syncHtmlContact = function (view,sel,contact,marked) {
    if (this._closedComment && !contact.has(this._closedComment)) this._closedComment = null;
    restoreBreaks(view,contact);
    for (const el of contact) {
      if (el.closest('.mf-html,.mf-refdef')) continue;
      if (el.matches('.mf-comment')) {
        if (sel.isCollapsed && this._closedComment!==el && !el.classList.contains('mf-comment-expanded')) {
          this.expandComment(el,{focus:false,preserveSelection:true,silent:true});
        }
      } else if (el.tagName==='BR') {
        if (!sel.isCollapsed) continue;
        const source = makeInlineHtmlRaw(el.dataset.mfRawBr,'break');
        const parent = el.parentNode, offset = sel.anchorNode===parent ? sel.anchorOffset : null;
        el.replaceWith(source);
        if (offset != null) setCollapsedCaret(parent,offset);
        marked.push(source);
      } else marked.push(el);
    }
    var expanded = view.querySelectorAll('.mf-comment.mf-comment-expanded');
    if (!expanded.length) return false;
    if (this.mouseSelecting && sel && !sel.isCollapsed) return false;
    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var changed = false;
    for (var i = 0; i < expanded.length; i++) {
      var c = expanded[i];
      if (!c.isConnected || contact.has(c) && sel.isCollapsed) continue;
      var keep = false;
      if (range) {
        if (c.contains(range.startContainer) || c.contains(range.endContainer)) {
          keep = true;
        } else if (!range.collapsed) {
          try { if (range.intersectsNode(c)) keep = true; } catch (_) {}
        }
      }
      if (!keep) {
        this.collapseComment(c, { preserveSelection: true, silent: true });
        changed = true;
      }
    }
    return changed;
  };

  Editor.prototype.handleCommentBoundaryKey = function (e, view, sel, anchor, anchorEl, edge) {
    // Delimiters and body are separate caret positions. The collapse
    // control lives after the closing delimiter, outside the source.
    var inComment = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-comment') : null;
    if (inComment && view.contains(inComment)) {
      var openEl = inComment.querySelector(':scope > .mf-comment-open');
      var bodyEl = inComment.querySelector(':scope > .mf-comment-body');
      var closeEl = inComment.querySelector(':scope > .mf-comment-close');
      var abs = commentCaretOffset(inComment, { anchorNode: anchor, anchorOffset: sel.anchorOffset });
      var full = commentFullText(inComment);
      var openLen = openEl ? cleanTextOnly(openEl.textContent).length : 4;
      var closeLen = closeEl ? cleanTextOnly(closeEl.textContent).length : 3;
      var bodyEnd = Math.max(openLen, full.length - closeLen);

      if (e.key === 'ArrowRight') {
        if (bodyEl && bodyEl.contains(anchor) && abs === bodyEnd && closeEl && closeEl.firstChild) {
          e.preventDefault();
          setCollapsedCaret(closeEl.firstChild, 0);
          return true;
        }
        if (abs >= full.length && inComment.parentNode) {
          e.preventDefault();
          var nextSib = inComment.nextSibling;
          if (nextSib && nextSib.nodeType === 3) {
            setCollapsedCaret(nextSib, nextSib.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
          } else {
            var zwR = document.createTextNode('\u200b');
            inComment.parentNode.insertBefore(zwR, nextSib);
            setCollapsedCaret(zwR, 1);
          }
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'ArrowLeft') {
        if (closeEl && closeEl.contains(anchor) && abs === bodyEnd) {
          e.preventDefault();
          if (bodyEl && bodyEl.firstChild && bodyEl.firstChild.nodeType === 3) {
            setCollapsedCaret(bodyEl.firstChild, bodyEl.firstChild.nodeValue.length);
          } else if (bodyEl) {
            setCollapsedCaret(bodyEl, 0);
          } else if (openEl && openEl.firstChild) {
            setCollapsedCaret(openEl.firstChild, openEl.firstChild.nodeValue.length);
          }
          return true;
        }
        return false;
      }
      if (e.key === 'Delete' && abs >= full.length) {
        if (!this.richBoundary || !this.richBoundary(view, false)) {
          e.preventDefault();
          var rPost = document.createRange();
          rPost.setStartAfter(inComment);
          rPost.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rPost);
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'Backspace' && closeEl && closeEl.contains(anchor) && abs === bodyEnd && bodyEnd > openLen && bodyEl) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var bTxt = commentFullText(bodyEl);
        var nextBTxt = MF.inline.cutEdge(bTxt,true);
        bodyEl.textContent = nextBTxt;
        syncCommentMeta(inComment, nextBTxt);
        if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, bodyEl.firstChild.nodeValue.length);
        else setCollapsedCaret(bodyEl, 0);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      if (e.key === 'Backspace' && abs === 0) {
        if (!this.richBoundary || !this.richBoundary(view, true)) {
          e.preventDefault();
          var rPre = document.createRange();
          rPre.setStartBefore(inComment);
          rPre.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rPre);
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'Backspace' && abs === openLen && openEl && openEl.firstChild) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var oTxt = cleanTextOnly(openEl.textContent);
        openEl.textContent = oTxt.slice(0, -1);
        if (openEl.firstChild) setCollapsedCaret(openEl.firstChild, openEl.firstChild.nodeValue.length);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      if (e.key === 'Delete' && abs === bodyEnd && closeEl && closeEl.firstChild) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var cTxt = cleanTextOnly(closeEl.textContent);
        closeEl.textContent = cTxt.slice(1);
        if (closeEl.firstChild) setCollapsedCaret(closeEl.firstChild, 0);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      return false;
    }

    return !edge.arrow && this.deleteAdjacentSource(e,view,edge,anchorEl);
  };

  // Comments and literal tags expose the same outside deletion boundary.
  Editor.prototype.deleteAdjacentSource = function (e,view,{backward,near},anchorEl) {
    const comment = near?.matches?.('.mf-comment');
    if (!comment && (!near?.matches?.('.mf-inline-html-raw') || anchorEl.closest('.mf-inline-html-raw'))) return false;
    const edge = comment ? near.querySelector(backward ? ':scope > .mf-comment-close' : ':scope > .mf-comment-open') : near;
    if (!edge) return false;
    e.preventDefault();
    this.syncRichHistoryCaret(view);
    const text = MF.editContent.sourceText(edge.textContent,edge);
    edge.textContent = backward ? text.slice(0,-1) : text.slice(1);
    setCollapsedCaret(edge.firstChild || edge,backward ? edge.textContent.length : 0);
    if (comment) this.reconcileComments(view);
    else this.reconcileInlineHtmlRaw(view);
    this.markChanged(STRUCTURAL_HISTORY);
    return true;
  };
  /* ====================================================================== *
   * In-Place Rich Raw Inline HTML Tag Editing (.mf-inline-html-raw)
   * ====================================================================== */
  var RAW_HTML_EMPTY_PAIR_WRAP = /^([\s\S]*?)(<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>[ \t]*<\/\3[ \t]*>)([\s\S]*)$/;
  var RAW_HTML_FILLED_PAIR_WRAP = /^([\s\S]*?)(<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]+?)(<\/\3[ \t]*>)([\s\S]*)$/;
  var RAW_HTML_SINGLE_WRAP = /^([\s\S]*?)(<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s>]|\/>)(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]*)$/;

  Editor.prototype.reconcileInlineHtmlRaw = function (root) {
    var result = { mutated: false, spilled: false, unwrapped: false };
    if (!root) return result;
    var spans = root.querySelectorAll('.mf-inline-html-raw:not([data-mf-html-kind^="comment"])');
    if (!spans.length) return result;
    var sel = global.getSelection();
    var opts = Object.assign({}, this.ui.getRenderOpts(), { live: true, autolink: false });

    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (!sp.isConnected) continue;
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && sp.contains(sel.anchorNode));
      var absOff = caretInside ? commentCaretOffset(sp, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var full = commentFullText(sp);

      if (!full) {
        var prevS = sp.previousSibling, nextS = sp.nextSibling;
        sp.remove();
        if (caretInside) {
          if (prevS && prevS.nodeType === 3) setCollapsedCaret(prevS, prevS.nodeValue.length);
          else if (nextS && nextS.nodeType === 3) setCollapsedCaret(nextS, 0);
        }
        result.mutated = true;
        continue;
      }

      if (sp.dataset.mfHtmlKind === 'token') continue;
      if (sp.dataset.mfHtmlKind === 'break' && MF.htmlSyntax.tag(full)?.name === 'br') continue;

      // 1. Empty paired tag (e.g. <div></div>, <a id="k"></a>) with optional edge spill
      var mEmpty = RAW_HTML_EMPTY_PAIR_WRAP.exec(full);
      if (mEmpty && !/\/\s*>$/.test(mEmpty[2])) {
        var epPre = mEmpty[1], epPair = mEmpty[2], epSuf = mEmpty[4];
        const anchor = opts.html !== false && MF.htmlSyntax.anchor(epPair);
        if (anchor) {
          sp.dataset.mfAnchor = anchor;
          sp.dataset.mfHtmlKind = 'anchor';
        } else {
          delete sp.dataset.mfAnchor;
          delete sp.dataset.mfHtmlKind;
        }
        if (!epPre && !epSuf && sp.childNodes.length === 1 && sp.firstChild.nodeType === 3 && sp.firstChild.nodeValue === epPair) {
          continue;
        }
        var epParent = sp.parentNode;
        var epNodes = [];
        if (epPre) {
          var epPreNode = document.createTextNode(epPre);
          epParent.insertBefore(epPreNode, sp);
          epNodes.push(epPreNode);
          result.spilled = true;
        }
        sp.textContent = epPair;
        epNodes.push(sp);
        if (epSuf) {
          var epSufNode = document.createTextNode(epSuf);
          epParent.insertBefore(epSufNode, sp.nextSibling);
          epNodes.push(epSufNode);
          result.spilled = true;
        }
        if (caretInside && absOff >= 0) placeCaretAtLinearOffset(epNodes, absOff);
        result.mutated = true;
        continue;
      }

      delete sp.dataset.mfAnchor;
      delete sp.dataset.mfHtmlKind;

      // 2. Non-whitespace text typed inside an empty pair (e.g. <span style="...">红</span> or <div>文</div>)
      var mFilled = RAW_HTML_FILLED_PAIR_WRAP.exec(full);
      if (mFilled && !/\/\s*>$/.test(mFilled[2])) {
        var fpPre = mFilled[1], fpOpen = mFilled[2], fpTag = mFilled[3], fpBody = mFilled[4], fpClose = mFilled[5], fpSuf = mFilled[6];
        var fpParent = sp.parentNode;
        if (opts.html !== false && MF.htmlSyntax.wrapper(fpOpen,sp.parentElement?.localName==='ruby')) {
          var holder = document.createElement('div');
          holder.innerHTML = MF.inline.render(fpOpen + fpBody + fpClose, opts);
          var promoted = holder.firstElementChild;
          if (promoted) {
            var preNodeP = fpPre ? document.createTextNode(fpPre) : null;
            var sufNodeP = fpSuf ? document.createTextNode(fpSuf) : null;
            if (preNodeP) fpParent.insertBefore(preNodeP, sp);
            while (holder.firstChild) fpParent.insertBefore(holder.firstChild, sp);
            if (sufNodeP) fpParent.insertBefore(sufNodeP, sp);
            sp.remove();
            if (caretInside && absOff >= 0) {
              var bodyStart = fpPre.length + fpOpen.length;
              var bodyEnd = bodyStart + fpBody.length;
              if (preNodeP && absOff <= fpPre.length) setCollapsedCaret(preNodeP, absOff);
              else if (sufNodeP && absOff >= bodyEnd + fpClose.length) setCollapsedCaret(sufNodeP, absOff - (bodyEnd + fpClose.length));
              else {
                var innerOff = Math.max(0, Math.min(fpBody.length, absOff - bodyStart));
                placeCaretAtLinearOffset([promoted], innerOff);
              }
            }
            if (fpPre || fpSuf) result.spilled = true;
            result.mutated = true;
            continue;
          }
        }
        // Non-phrasing / dangerous pair -> split into muted open + dark body + muted close
        var splitNodes = [];
        if (fpPre) { splitNodes.push(document.createTextNode(fpPre)); result.spilled = true; }
        splitNodes.push(makeInlineHtmlRaw(fpOpen));
        splitNodes.push(document.createTextNode(fpBody));
        splitNodes.push(makeInlineHtmlRaw(fpClose));
        if (fpSuf) { splitNodes.push(document.createTextNode(fpSuf)); result.spilled = true; }
        var fpFrag = document.createDocumentFragment();
        for (var fi = 0; fi < splitNodes.length; fi++) fpFrag.appendChild(splitNodes[fi]);
        fpParent.replaceChild(fpFrag, sp);
        if (caretInside && absOff >= 0) placeCaretAtLinearOffset(splitNodes, absOff);
        result.mutated = true;
        continue;
      }

      // 3. Single complete HTML tag (e.g. <shifou>, </div>, <script>, <img ...>, or broken empty pair <div></div)
      var mSingle = RAW_HTML_SINGLE_WRAP.exec(full);
      if (mSingle) {
        var sgPre = mSingle[1], sgTag = mSingle[2], sgSuf = mSingle[3];
        var tmSg = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)/.exec(sgTag);
        var sgTagLow = tmSg ? tmSg[2].toLowerCase() : '';
        var sgIsClose = !!(tmSg && tmSg[1]);

        // Live promote if edited into an HTML <img> tag
        if (opts.html !== false && !sgIsClose && sgTagLow === 'img' && MF.inline.renderRawHtmlImg) {
          var imgHolder = document.createElement('div');
          imgHolder.innerHTML = MF.inline.renderRawHtmlImg(sgTag, opts);
          var imgEl = imgHolder.firstElementChild;
          if (imgEl && imgEl.tagName === 'IMG') {
            var sgParentI = sp.parentNode;
            if (sgPre) { sgParentI.insertBefore(document.createTextNode(sgPre), sp); result.spilled = true; }
            sgParentI.insertBefore(imgEl, sp);
            var afterImgNode = sgSuf ? document.createTextNode(sgSuf) : document.createTextNode('\u200b');
            sgParentI.insertBefore(afterImgNode, sp);
            if (sgSuf) result.spilled = true;
            sp.remove();
            if (caretInside) setCollapsedCaret(afterImgNode, sgSuf ? sgSuf.length : 1);
            result.mutated = true;
            continue;
          }
        }

        if (!sgPre && !sgSuf && sp.childNodes.length === 1 && sp.firstChild.nodeType === 3 && sp.firstChild.nodeValue === sgTag) continue;

        var sgParent = sp.parentNode;
        var sgNodes = [];
        if (sgPre) {
          var preNodeS = document.createTextNode(sgPre);
          sgParent.insertBefore(preNodeS, sp);
          sgNodes.push(preNodeS);
          if (sgPre.indexOf('>') >= 0) result.unwrapped = true;
          else result.spilled = true;
        }
        sp.textContent = sgTag;
        sgNodes.push(sp);
        if (sgSuf) {
          if (/^<\/[a-zA-Z]/.test(sgSuf) && sgSuf.indexOf('>') < 0 && caretInside && absOff > sgPre.length + sgTag.length) {
            // Broken closing tag from an empty pair (e.g. '<div></div') -> muted '<' + dark '/div'
            var brokenTail = buildUnwrappedTagNodes(sgSuf);
            var insertRef = sp.nextSibling;
            for (var bt = 0; bt < brokenTail.length; bt++) {
              sgParent.insertBefore(brokenTail[bt], insertRef);
              sgNodes.push(brokenTail[bt]);
            }
            result.unwrapped = true;
          } else {
            var sufNodeS = document.createTextNode(sgSuf);
            sgParent.insertBefore(sufNodeS, sp.nextSibling);
            sgNodes.push(sufNodeS);
            result.spilled = true;
          }
        }
        if (caretInside && absOff >= 0) placeCaretAtLinearOffset(sgNodes, absOff);
        result.mutated = true;
        continue;
      }

      // 4. Broken tag (no valid <tag> remains, e.g. '<shifou' or 'shifou>') -> unwrap to muted '<' + dark text!
      var uParent = sp.parentNode;
      var uNodes = buildUnwrappedTagNodes(full);
      var uFrag = document.createDocumentFragment();
      for (var ui = 0; ui < uNodes.length; ui++) uFrag.appendChild(uNodes[ui]);
      uParent.replaceChild(uFrag, sp);
      if (caretInside && absOff >= 0) placeCaretAtLinearOffset(uNodes, absOff);
      mergeAdjacentRawDelims(uParent);
      result.mutated = true;
      result.unwrapped = true;
    }

    return result;
  };

  Editor.prototype.insertCommentSource = function (view,field,range,value) {
    this.syncRichHistoryCaret(view);
    const text = document.createTextNode(value);
    range.deleteContents();
    range.insertNode(text);
    setCollapsedCaret(text,text.length);
    if (value.includes('\u200b')) field.dataset.mfSpacing = '\u200b';
    this.finishRichInput(view,STRUCTURAL_HISTORY);
  };

  Editor.prototype.handleInlineHtmlRawEnter = function (e, view, sel, anchorEl) {
    if (!sel || !sel.rangeCount) return false;
    var rawEl = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-inline-html-raw') : null;
    if (!rawEl || !view.contains(rawEl)) return false;
    var range = sel.getRangeAt(0);
    if (!rawEl.contains(range.startContainer) || !rawEl.contains(range.endContainer)) return false;
    var full = commentFullText(rawEl);
    var absStart = commentCaretOffset(rawEl, { anchorNode: range.startContainer, anchorOffset: range.startOffset });
    if (absStart < 0) return false;

    if (range.collapsed && absStart === 0) {
      var rBefore = document.createRange();
      rBefore.setStartBefore(rawEl);
      rBefore.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rBefore);
      return false;
    }
    if (rawEl.dataset.mfHtmlKind === 'comment') {
      e.preventDefault();
      this.insertCommentSource(view,rawEl,range,'\n');
      return true;
    }
    if (range.collapsed && absStart >= full.length) {
      var rAfter = document.createRange();
      rAfter.setStartAfter(rawEl);
      rAfter.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rAfter);
      return false;
    }
    e.preventDefault();
    return true;
  };

  Editor.prototype.reconcileTrailingRawBr = function (root) {
    if (!root) return false;
    var brs = root.querySelectorAll('br[data-mf-raw-br]');
    if (!brs.length) return false;
    var sel = global.getSelection();
    var mutated = false;
    for (var i = brs.length - 1; i >= 0; i--) {
      var br = brs[i];
      if (!br.isConnected || !MF.editContent.terminalBreak(br)) continue;
      var rawTag = br.getAttribute('data-mf-raw-br') || '<br>';
      var parent = br.parentNode;
      var caretAfterBr = false;
      if (sel && sel.rangeCount && sel.isCollapsed && sel.anchorNode === parent) {
        var brIdx = Array.prototype.indexOf.call(parent.childNodes, br);
        if (sel.anchorOffset > brIdx) caretAfterBr = true;
      }
      var sp = makeInlineHtmlRaw(rawTag);
      parent.replaceChild(sp, br);
      if (caretAfterBr) {
        var nx = sp.nextSibling;
        if (nx && nx.nodeType === 3) {
          setCollapsedCaret(nx, nx.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        } else {
          var zw = document.createTextNode('\u200b');
          parent.insertBefore(zw, nx);
          setCollapsedCaret(zw, 1);
        }
      }
      mutated = true;
    }
    return mutated;
  };

  Editor.prototype.cleanupInlineHtmlRaw = function (root) {
    return this.reconcileInlineHtmlRaw(root).mutated;
  };
})(typeof window !== 'undefined' ? window : globalThis);
