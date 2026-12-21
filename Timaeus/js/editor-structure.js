/* Local structural changes share one model operation and one caret restore. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  const MF = global.MF;
  const {STRUCTURAL_HISTORY} = MF.editSession;
  const {terminal,body,headingParts,writeHeading,joinText} = MF.blockSyntax;

  Editor.prototype.joinProse = function (left,right,heading,opts) {
    const text = MF.blockSyntax.joinProse(left,right,heading,opts);
    if (text !== null) return text;
    this.ui.toast('合并会改变段落或行内格式，已保留原文。');
    return null;
  };

  // Only the host writes to the model. Restore a selection cleared by a
  // rejecting host, including a failed commit from an active draft.
  Editor.prototype.writeEditPlan = function (plan,history) {
    const {first,last = first,raw,joinTypes,focusEmpty,write} = plan;
    const selection = this._docSel, anchor = this._selAnchor;
    let target;
    try {
      if (write) target = write(history);
      else if (plan.apply) target = this.doc.applyEdit(first,raw,history) ? first : -1;
      else target = this.doc.mergeBlocks(first,last,raw,joinTypes,{history,focusEmpty});
    } catch (error) {
      console.error('Edit rejected',error);
    }
    if (Number.isInteger(target) && target >= 0) return target;
    if (selection && !this._docSel) {
      this._docSel = selection;
      this._selAnchor = anchor;
      this.syncDocSelectionVisual();
    }
    return -1;
  };

  // A plan either replaces a Markdown range or supplies a specialized model
  // write (e.g. two paragraphs with an empty half). No DOM is extracted
  // and no draft or selection is released before the write succeeds.
  Editor.prototype.transact = function (plan, focus) {
    const {first,last = first,draft,bounds} = plan;
    if (this.composing) return false;
    const active = this.editTarget();
    if (bounds) {
      if (this.changed || bounds.start.blockId !== this.doc.getBlock(first)?.id ||
          bounds.end.blockId !== this.doc.getBlock(last)?.id) {
        this.ui.toast('选区已变化，请重新选择。');
        return false;
      }
    } else if (!active || (draft && !this.isCurrentEdit(draft))) return false;
    const carets = {before:bounds ? this.selectionBookmark(bounds) : this.structuralCaret()};
    let target;
    try {
      target = this.writeEditPlan(plan,{...this.historyBeforeWrite(true,draft),carets});
    } catch (error) {
      console.error('History preparation failed',error);
    }
    if (!(target >= 0)) {
      this.ui.toast('无法安全完成这次编辑，已保留原文和选区。');
      return false;
    }
    if (bounds) this.clearDocSelection(false);
    if (active) this.endEditSession();
    const el = active?.el;
    if (el?.isConnected && el.classList.contains('mf-editing')) this.cleanupWidgets(el);
    try {
      focus?.(target);
      carets.after = this.selectionBookmark(this.getDocSelectionBounds()) || this.structuralCaret();
    } catch (error) {
      console.error('Caret restoration failed',error);
      this.ui.toast('修改已保留，无法恢复光标位置。');
    }
    return true;
  };

  Editor.prototype.structureDraft = function () {
    this.syncMarkerState();
    return this.snapshotEdit();
  };

  Editor.prototype.clearEmptyWidget = function () {
    const idx = this.editing;
    return this.transact({write:history => this.doc.convertBlockToEmptyParagraph(idx,history) ? idx : -1},
      target => this.enterKeepingScroll(target, {atStart:true}));
  };

  function side(host, point, left) {
    const range = document.createRange();
    range.selectNodeContents(host);
    if (left) range.setEnd(point.startContainer,point.startOffset);
    else range.setStart(point.endContainer,point.endOffset);
    return range;
  }

  // Both sides are read before we touch the live DOM. The right side starts
  // as prose even when the left side retains a heading or a note prefix.
  function splitParts(host, range, endHost = host) {
    const left = host.cloneNode(false), right = document.createElement('p');
    right.className = 'mf-p';
    left.append(side(host,range,true).cloneContents());
    right.append(side(endHost,range,false).cloneContents());
    for (const part of [left,right]) part.querySelectorAll('.mf-delimiter').forEach(n => n.remove());
    return {left,right};
  }

  // Keydown and beforeinput arrive here with the same nearest container.
  // Preserve the enclosing structure and only cross a real document edge.
  Editor.prototype.paragraphKey = function (e,view,sel,ctx) {
    if (!sel?.rangeCount || !ctx.anchor) return false;
    const {anchor,host,owner,cell,note,source} = ctx;
    const list = owner?.tagName === 'LI', quote = owner?.tagName === 'BLOCKQUOTE';
    if (e.key === 'Enter') {
      const range = sel.getRangeAt(0);
      if (e.shiftKey && (host || list)) {
        if (ctx.selected && this.inspectRange(range).crossOwner) return true;
        const br = document.createElement('br'), caret = document.createTextNode('\u200b');
        br.dataset.mfBreak = 'space';
        range.deleteContents();
        range.insertNode(br);
        br.after(caret);
        sel.collapse(caret,1);
        this.markChanged();
      } else if (list) this.enterListItem(view,owner,sel);
      else if (quote) return this.quoteKey(view,sel,anchor,'Enter');
      else if (host && host.parentElement === note) this.splitContainerParagraph(view,host,range);
      else if (host?.parentElement === view) this.splitRichBlock(view,host,range);
      else return false;
      return true;
    }
    const backward = e.key === 'Backspace';
    if (!e.shiftKey) {
      if (source && owner) return this.richBoundary(source,backward);
      if (cell) return this.richBoundary(cell,backward);
      // Quote edges run before inline markers. A declined edit belongs
      // to the native text or the editable prefix, never an outer list.
      if (quote) return false;
      if (host?.parentElement === owner && this.richBoundary(host,backward)) {
        const other = backward ? host.previousElementSibling : host.nextElementSibling;
        if (backward && /^H[1-6]$/.test(host.tagName)) return this.demoteHeading(view,host);
        if (other?.tagName === 'P' && host.tagName === 'P') {
          return this.joinParagraphNodes(backward ? other : host,backward ? host : other);
        }
        if (other && !other.matches('.mf-task')) return true;
      }
      if (list) return this.listBoundary(view,owner,backward);
      if (!owner && this.deleteEmptySiblingParagraph(view,anchor,backward)) return true;
    }
    if (note) return this.richBoundary(note,backward);
    if (!this.richBoundary(view,backward)) return false;
    const first = view.firstElementChild;
    if (backward && first?.matches('h1,h2,h3,h4,h5,h6')) {
      return this.demoteHeading(view,first);
    }
    if (backward && first?.matches('ul,ol')) {
      const p = first.querySelector(':scope > li:first-child > p:first-of-type');
      if (p) {
        this.placeCaretInQuoteParagraph(p,true);
        this.listBoundary(view,p.parentElement,true);
      }
      return true;
    }
    return (!backward || first?.tagName === 'P') && (this.joinBoundary(view,backward) ||
      (backward && !this.editing && this.isViewVisuallyEmpty(view)) || !!anchor.closest('.mf-comment'));
  };

  Editor.prototype.demoteHeading = function (view,heading) {
    this.updateInlineMarkers(null,[]);
    const p = document.createElement('p');
    p.className = 'mf-p';
    p.append(...heading.childNodes);
    heading.replaceWith(p);
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(p,true);
    this.markChanged(STRUCTURAL_HISTORY);
    this.updateContext();
    return true;
  };

  // Footnotes and quotes nested in list items stay in their owner's draft.
  Editor.prototype.splitContainerParagraph = function (view, host, range) {
    if (!host.contains(range.commonAncestorContainer)) return;
    const {left,right} = splitParts(host,range);
    for (const p of [left,right]) {
      if (!MF.editContent.hasContent(p)) {
        p.replaceChildren(document.createElement('br'));
        if (host.parentElement.tagName === 'BLOCKQUOTE') p.dataset.mfQuoteEmpty = '1';
      }
    }
    host.replaceWith(left,right);
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(right,true);
    this.markChanged(STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
  };

  Editor.prototype.splitRichBlock = function (view, host, range) {
    const idx = this.editing, block = this.doc.getBlock(idx);
    const hostOf = node => host.contains(node) ? host :
      (node.nodeType === 1 ? node : node.parentElement)?.closest('p,h1,h2,h3,h4,h5,h6');
    const startHost = hostOf(range.startContainer), endHost = hostOf(range.endContainer);
    if (startHost?.parentElement !== view || endHost?.parentElement !== view) return false;
    const {left,right} = splitParts(startHost,range,endHost);
    const before = document.createElement('div'), after = document.createElement('div');
    const opts = {...this.ui.getRenderOpts(), hadNewline:false};
    const original = this.doc.getBlockText(idx);
    const heading = /^H[1-6]$/.test(left.tagName);
    const single = view.children.length === 1;
    const originalHeading = single && heading && block.type === 'heading' && +left.tagName[1] === block.level
      ? headingParts(body(original)) : null;
    // Work on detached ranges, so rejection leaves even a noncollapsed
    // selection, its inline owners and the uncommitted draft untouched.
    for (let n = view.firstChild; n && n !== startHost; n = n.nextSibling) before.append(n.cloneNode(true));
    before.append(left);
    after.append(right);
    const rightContent = MF.viewToMarkdown(after, opts);
    for (let n = endHost.nextSibling; n; n = n.nextSibling) after.append(n.cloneNode(true));
    let a = MF.viewToMarkdown(before, opts), b = MF.viewToMarkdown(after, opts);
    const atStart = single && (heading ? /^#{1,6}[ \t]*$/.test(a) : !a);
    const unchanged = !this.changed && range.collapsed && single;
    const focus = target => this.enterKeepingScroll(target, {atStart:true});
    if (heading && atStart) {
      const raw = unchanged && originalHeading ? original :
        (originalHeading && b ? writeHeading(originalHeading, b) : '#'.repeat(+left.tagName[1]) + ' ' + b) + terminal(original);
      return this.transact({write:history => this.doc.insertEmptyParagraphBefore(idx,raw,history)},focus);
    }
    if (unchanged && !b && !block.empty) a = body(original);
    else if (unchanged && atStart && !block.empty) b = body(original);
    else {
      if (originalHeading) a = writeHeading(originalHeading, a.replace(/^#{1,6}[ \t]*/, ''));
      if (original.includes('\r\n')) {
        // Keep internal separators on their original lines. The separator
        // between halves is supplied separately by the document model.
        const joined = a.replace(/\r\n/g, '\n') + '\n' + b;
        const restored = body(MF.blockSyntax.restoreRawSeparators(original, joined));
        const cut = new MF.LineIndex(restored), row = (a.match(/\n/g) || []).length;
        a = restored.slice(0, cut.lineEnd(row));
        b = restored.slice(cut.lineStart(row + 1));
      }
    }
    return this.transact({write:history => this.doc.splitBlockIntoTwo(idx, a, b, {
      emptyBeforeRight: !!endHost.nextSibling && !rightContent, preserveTerminal:true,history
    })}, focus);
  };

  Editor.prototype.joinBoundary = function (view, backward) {
    const idx = this.editing, doc = this.doc, step = backward ? -1 : 1;
    let neighbor = idx + step;
    while (doc.getBlock(neighbor)?.type === 'blank') neighbor += step;
    const other = doc.getBlock(neighbor);
    if (!other) return false;
    const edge = backward ? view.firstElementChild : view.lastElementChild;
    if (view.children.length > 1 && isEmptyDirectParagraph(edge)) {
      const clone = view.cloneNode(true);
      (backward ? clone.firstElementChild : clone.lastElementChild).remove();
      const old = doc.getBlockText(idx);
      const raw = MF.blockSyntax.restoreRawSeparators(old,
        MF.viewToMarkdown(clone, {...this.ui.getRenderOpts(), hadNewline:false}));
      this.transact({first:idx,raw}, () => {
        const target = doc.indexOfId(other.id);
        if (target >= 0) this.enterKeepingScroll(target, {atStart:!backward});
      });
      return true;
    }
    if (!edge || !/^(P|H[1-6])$/.test(edge.tagName)) return false;
    const draft = this.structureDraft();
    if (!draft) return true;
    const current = doc.getBlock(idx);
    const here = draft.text, there = other.empty ? '' : doc.getBlockText(other);
    if (backward && other.type === 'quote' && current.type === 'paragraph' && here) {
      return this.joinPreviousQuote(neighbor,there,draft);
    }
    const left = backward ? other : current, right = backward ? current : other;
    const first = Math.min(idx,neighbor), last = Math.max(idx,neighbor);
    const paragraph = b => b.type === 'paragraph' || (b.isComment && !b.hasBlank);
    const removeRule = other.type === 'hr' && !!here;
    if (here && there && !removeRule && (!(paragraph(left) || left.type === 'heading') ||
        !paragraph(right) || (current.isComment && /\n[ \t]*\r?\n/.test(here)))) return true;
    const leftRaw = backward ? there : here, rightRaw = backward ? here : there;
    const merged = removeRule ? here : joinText(leftRaw, rightRaw, left.type === 'heading', this.ui.getRenderOpts());
    if (merged === null) {
      this.ui.toast('合并会改变行内格式，已保留原文。');
      return true;
    }
    const types = !leftRaw || !rightRaw || removeRule || view.children.length > 1 ? undefined :
      left.type === 'heading' ? ['heading'] : left.isComment ? ['paragraph','html'] : ['paragraph'];
    let seam = 0;
    if (leftRaw && !(removeRule && backward)) {
      if (backward) {
        const root = this.docBlockRoot(first, this.ui.getRenderOpts());
        seam = this.charOffsetAtPoint(root, root, root.childNodes.length);
      } else seam = this.textOffsetInView(view);
    }
    this.transact({first,last,raw:merged,joinTypes:types,draft}, target => {
      this.enterKeepingScroll(target, {atStart:!seam,placeCaret: rightRaw && seam ?
        root => this.placeCaretAtTextOffset(root,seam,true) : undefined});
    });
    return true;
  };

  function blankItem(item) {
    return !MF.editContent.hasContent(item, item);
  }

  function isEmptyDirectParagraph(el) {
    return el?.tagName === 'P' && !MF.editContent.hasContent(el);
  }

  function captureDomSel(view) {
    const sel = global.getSelection();
    if (!sel || !sel.rangeCount || !view.contains(sel.anchorNode) || !view.contains(sel.focusNode)) return null;
    return { aNode: sel.anchorNode, aOff: sel.anchorOffset, fNode: sel.focusNode, fOff: sel.focusOffset };
  }

  function restoreDomSel(view, saved) {
    const sel = global.getSelection();
    if (!sel || !saved || !view.contains(saved.aNode) || !view.contains(saved.fNode)) return false;
    try {
      MF.editContent.restoreSelectionPoints(sel, saved.aNode, saved.aOff, saved.fNode, saved.fOff);
      return true;
    } catch (_) {
      return false;
    }
  }

  function serializeListWithout(list, excludedLi, opts, nl) {
    const wrap = document.createElement('div');
    const clone = list.cloneNode(false);
    for (let child = list.firstElementChild; child; child = child.nextElementSibling) {
      if (child === excludedLi) continue;
      clone.appendChild(child.cloneNode(true));
    }
    if (!clone.firstElementChild) return '';
    if (clone.tagName === 'OL') {
      const base = Number(list.getAttribute('start') ?? 1);
      if (base !== 1) clone.setAttribute('start', String(base));
      else clone.removeAttribute('start');
    }
    wrap.appendChild(clone);
    const md = global.MF.viewToMarkdown(wrap, Object.assign({}, opts, { hadNewline: false })).replace(/^\n+|\n+$/g, '');
    return nl === '\n' ? md : md.replace(/\r?\n/g, nl);
  }

  function selectedListItems(view, sel) {
    if (!view || !sel || !sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    if (range.collapsed) {
      const node = range.startContainer;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      const li = el && el.closest ? el.closest('li') : null;
      return li && view.contains(li) ? [li] : [];
    }
    const all = Array.from(view.querySelectorAll('li')).filter(li => {
      if (!range.intersectsNode(li)) return false;
      if (li.contains(range.endContainer) && !li.contains(range.startContainer) &&
          !MF.editContent.hasSide(li,range.endContainer,range.endOffset,true,li)) return false;
      const directOwn = Array.from(li.childNodes).filter(ch =>
        !(ch.nodeType === 1 && (ch.tagName === 'UL' || ch.tagName === 'OL'))
      );
      if (!directOwn.length) return true;
      return directOwn.some(ch => range.intersectsNode(ch));
    });
    const picked = new Set(all);
    return all.filter(li => {
      let p = li.parentElement;
      while (p && p !== view) {
        if (p.tagName === 'LI' && picked.has(p)) return false;
        p = p.parentElement;
      }
      return true;
    });
  }

  function group(items) {
    return items.length && items.every((li,i) => !i || items[i-1].nextElementSibling === li);
  }

  function inheritMarker(item, near) {
    const prefix = near?.getAttribute('data-mf-prefix');
    item.removeAttribute('data-mf-number');
    if (prefix) item.setAttribute('data-mf-prefix',prefix);
    else item.removeAttribute('data-mf-prefix');
  }

  // Two or more blank lines can carry an editable gap between siblings.
  // Materialise only while editing; normal loose lists stay intact on export.
  Editor.prototype.prepareListGaps = function (view) {
    for (const li of Array.from(view.querySelectorAll(':scope > .mf-list > [data-mf-gap]')).reverse()) {
      const gap = Number(li.dataset.mfGap);
      if (gap < 2 || !li.previousElementSibling) continue;
      const list = li.parentElement, rest = list.cloneNode(false);
      const p = document.createElement('p');
      p.className = 'mf-p';
      p.dataset.mfListGap = gap;
      p.append(document.createElement('br'));
      while (list.lastElementChild !== li) rest.prepend(list.lastElementChild);
      rest.prepend(li);
      li.removeAttribute('data-mf-gap');
      if (list.tagName === 'OL') rest.start = list.start + list.children.length;
      list.after(p,rest);
    }
  };

  Editor.prototype.listCommandState = function (view,sel) {
    const items = selectedListItems(view,sel);
    const valid = !!group(items);
    return {canIndent:valid && !!items[0].previousElementSibling,canOutdent:valid};
  };

  Editor.prototype.formatList = function(view,range,kind) {
    const node = range.commonAncestorContainer;
    const host = node.nodeType === 1 ? node : node.parentElement;
    const saved = captureDomSel(view);
    if (host.closest('li,ul,ol')) {
      if (!this.convertListItems(view,kind)) return false;
    } else {
      // Nested text uses the source range path. Never flatten a table,
      // footnote or a whole quote when there is no addressable paragraph.
      const blocks = [...view.children].filter(el => range.intersectsNode(el));
      if (!blocks.length || !blocks.every(el => el.matches('p,h1,h2,h3,h4,h5,h6'))) {
        this.ui.toast('请将光标放在要转换的段落内。');
        return false;
      }
      const list = document.createElement(kind === 'olist' ? 'ol' : 'ul');
      list.className = 'mf-list mf-tight';
      blocks[0].before(list);
      for (const block of blocks) {
        const item = list.appendChild(document.createElement('li'));
        item.className = 'mf-li';
        if (block.tagName === 'P') item.append(block);
        else {
          const p = item.appendChild(document.createElement('p'));
          p.className = 'mf-p';
          p.append(...block.childNodes);
          block.remove();
        }
        if (kind === 'tasklist') MF.editContent.makeTask(item);
      }
    }
    if (!restoreDomSel(view,saved)) this.placeCaret(view,false);
    return true;
  };

  Editor.prototype.convertListItems = function(view,kind) {
    const items = selectedListItems(view,global.getSelection());
    if (!group(items)) { this.ui.toast('请选择同一级的连续列表项。'); return; }
    const first = items[0], last = items.at(-1), list = first.parentElement;
    const boxes = items.map(li => li.querySelector(':scope > .mf-task'));
    const ordered = kind === 'olist';
    if (kind === 'tasklist' || (!ordered && list.tagName === 'UL' && boxes.some(Boolean))) {
      const remove = kind !== 'tasklist' || boxes.every(Boolean);
      items.forEach((li,i) => {
        if (remove) {
          boxes[i]?.remove();
          li.classList.remove('mf-li-task');
        } else if (!boxes[i]) MF.editContent.makeTask(li);
      });
    } else if ((list.tagName === 'OL') === ordered) {
      for (const li of items.slice().reverse()) this.moveListItem(view,li,true,true);
    } else {
      const converted = document.createElement(ordered ? 'ol' : 'ul');
      converted.className = list.className;
      const rest = list.cloneNode(false);
      if (!ordered) rest.start = list.start + Array.prototype.indexOf.call(list.children,last) + 1;
      while (last.nextElementSibling) rest.append(last.nextElementSibling);
      for (const item of items) {
        inheritMarker(item,null);
        converted.append(item);
      }
      list.after(converted);
      if (rest.children.length) converted.after(rest);
      if (!list.children.length) list.remove();
    }
    return true;
  };

  // Lift a child without losing the siblings on either side. Shared by
  // nested quotes, unwrapped items and a new paragraph between two lists.
  function liftChild(container,child,replacements) {
    const rest = container.cloneNode(false);
    while (child.nextSibling) rest.append(child.nextSibling);
    child.remove();
    if (container.tagName === 'OL') rest.start = container.start + container.children.length;
    container.after(...replacements,rest);
    for (const half of [container,rest]) {
      if (half.matches('ul,ol') ? !half.firstElementChild : !half.firstChild) half.remove();
    }
  }

  function unwrap(li) {
    li.querySelector(':scope > .mf-task')?.remove();
    MF.editContent.wrapInlineRunsInParagraphs(li,true);
    const blocks = Array.from(li.children);
    if (!blocks.length) blocks.push(emptyParagraph());
    liftChild(li.parentElement,li,blocks);
    return blocks[0];
  }

  function sublist(item,list) {
    const sub = item.lastElementChild;
    if (sub?.tagName === list.tagName) return sub;
    const child = document.createElement(list.localName);
    child.className = list.className;
    item.append(child);
    return child;
  }

  function finishList(editor,view,saved,focus) {
    editor.normalizeRichView(view);
    editor.prepareQuoteMarkers(view);
    if (!restoreDomSel(view,saved) && focus) {
      if (focus.tagName === 'P') editor.placeCaretInQuoteParagraph(focus,true);
      else editor.placeCaret(focus,true);
    }
    editor.markChanged(STRUCTURAL_HISTORY);
    editor.updateContext();
    editor.keepTypewriterScroll();
  }

  Editor.prototype.moveListItem = function (view,li,outdent,batch = false) {
    const list = li?.parentElement;
    if (!list?.matches('ol,ul') || !view.contains(list)) return {ok:false,reason:'not-in-list'};
    const parent = list.parentElement, prev = li.previousElementSibling;
    if (!outdent && !prev) return {ok:false,reason:'no-parent'};
    const saved = !batch && captureDomSel(view);
    let focus;
    if (!outdent) {
      const sub = sublist(prev,list);
      if (sub.lastElementChild) inheritMarker(li,sub.lastElementChild);
      sub.append(li);
    } else if (parent.tagName === 'LI') {
      if (li.nextElementSibling) {
        const sub = sublist(li,list);
        while (li.nextElementSibling) sub.append(li.nextElementSibling);
      }
      inheritMarker(li,parent);
      parent.after(li);
      if (!list.firstElementChild) list.remove();
    } else if (!batch && blankItem(li)) {
      this.exitListItem(view,li);
      return {ok:true};
    } else focus = unwrap(li);
    if (!batch) finishList(this,view,saved,focus);
    return {ok:true};
  };
  Editor.prototype.indentListSelection = function (view, outdent) {
    const sel = global.getSelection();
    const items = selectedListItems(view, sel);
    if (!items.length) return { ok: false, reason: 'not-in-list' };
    if (!group(items)) return {ok:false,reason:'mixed-levels'};
    if (!outdent && !items[0].previousElementSibling) return {ok:false,reason:'no-parent'};
    if (items.length === 1) return this.moveListItem(view,items[0],outdent);
    const saved = captureDomSel(view);
    for (const li of outdent ? items.reverse() : items) this.moveListItem(view,li,outdent,true);
    finishList(this,view,saved);
    return {ok:true};
  };

  function emptyParagraph() {
    const p = document.createElement('p');
    p.className = 'mf-p';
    p.append(document.createElement('br'));
    return p;
  }
  Editor.prototype.removeTable = function (wrap) {
    const view = this.activeView();
    if (!view?.contains(wrap) || this.composing) return;
    if (wrap.parentNode === view && view.children.length === 1 &&
        this.doc.getBlock(this.editing)?.type === 'table') {
      return this.transact({first:this.editing,raw:'',apply:true});
    }
    // One quote, list or footnote can own a table and other paragraphs.
    // Leave a real insertion point at the table's former nesting depth.
    const p = emptyParagraph();
    if (wrap.parentElement.tagName === 'BLOCKQUOTE') p.dataset.mfQuoteEmpty = '1';
    this.hideFloatingTableTools();
    this._activeCell = null;
    wrap.replaceWith(p);
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(p,true);
    this.markChanged(STRUCTURAL_HISTORY);
  };

  Editor.prototype.exitListItem = function (view, li) {
    const list = li.parentElement;
    if (list.parentElement === view && view.children.length === 1 && (!li.nextElementSibling || !li.previousElementSibling)) {
      const draft = this.structureDraft();
      if (!draft) return;
      const {idx,text} = draft, nl = text.match(/\r?\n/)?.[0] || '\n';
      const prev = this.doc.getBlock(idx-1), next = this.doc.getBlock(idx+1);
      const before = prev && prev.type !== 'blank' ? nl : '';
      const after = next && next.type !== 'blank' ? nl : '';
      const rest = serializeListWithout(list,li,this.ui.getRenderOpts(),nl);
      const raw = !li.previousElementSibling && !li.nextElementSibling ? before + after :
        li.previousElementSibling ? (rest ? rest + nl + nl + after : '') :
        before + nl + rest + (terminal(text) || (next ? nl : ''));
      this.transact({first:idx,raw,focusEmpty:true,draft},
        target => this.enterKeepingScroll(target,{atStart:true}));
      return;
    }
    if (list.parentElement.tagName === 'LI') {
      this.moveListItem(view,li,true);
      return;
    }
    const p = emptyParagraph();
    if (list.parentElement === view && li.previousElementSibling && li.nextElementSibling) p.dataset.mfListGap = '2';
    if (list.parentElement.tagName === 'BLOCKQUOTE') p.dataset.mfQuoteEmpty = '1';
    liftChild(list,li,[p]);
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(p, true);
    this.markChanged(STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
  };

  Editor.prototype.enterListItem = function (view,li,sel) {
    const range = sel.getRangeAt(0);
    if (!li.contains(range.commonAncestorContainer)) return false;
    if (blankItem(li)) {
      this.exitListItem(view, li);
      return true;
    }
    this.updateInlineMarkers(null, []);
    const r = sel.getRangeAt(0);
    r.deleteContents();
    const content = side(li,r,false).extractContents();
    const next = document.createElement('li');
    next.className = 'mf-li';
    inheritMarker(next,li);
    if (li.dataset.mfGap || li.nextElementSibling?.dataset.mfGap) next.dataset.mfGap = '1';
    if (li.dataset.mfBox) next.dataset.mfBox = li.dataset.mfBox;
    // The extracted range can already contain a paragraph (and a sublist
    // with its own checked tasks). Never wrap that subtree in a second P.
    let p = content.firstChild;
    if (!p || p.nodeName !== 'P') {
      p = document.createElement('p');
      p.className = 'mf-p';
      while (content.firstChild && !content.firstChild.matches?.('ul,ol,blockquote,div,pre,p')) {
        p.append(content.firstChild);
      }
      content.prepend(p);
    }
    next.append(content);
    if (li.querySelector(':scope > .mf-task')) MF.editContent.makeTask(next);
    li.after(next);
    this.placeCaretInQuoteParagraph(p, true);
    this.markChanged(STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
    return true;
  };

  Editor.prototype.listBoundary = function (view, li, backward) {
    if (!this.richBoundary(li, backward)) return false;
    const task = li.querySelector(':scope > .mf-task');
    if (backward && task) {
      task.remove();
      li.classList.remove('mf-li-task');
      this.markChanged(STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }
    if (blankItem(li)) {
      const target = li.nextElementSibling || li.previousElementSibling;
      if (backward || !target) this.exitListItem(view, li);
      else {
        const atStart = target === li.nextElementSibling;
        li.remove();
        this.placeCaret(target, atStart);
        this.markChanged(STRUCTURAL_HISTORY);
      }
      return true;
    }
    const adjacent = backward ? li.previousElementSibling : li.nextElementSibling;
    if (!adjacent) {
      if (!backward) return true;
      if (li.parentElement.parentElement === view || li.parentElement.parentElement.matches('li,blockquote,.mf-fn-body')) {
        this.moveListItem(view,li,true);
      }
      return true;
    }
    // Join only the two paragraphs that meet. The left checkbox still
    // belongs to the result. A second task must keep its own list item.
    const left = backward ? adjacent : li, right = backward ? li : adjacent;
    const a = left.lastElementChild, b = right.firstElementChild;
    if (a?.tagName !== 'P' || b?.tagName !== 'P') {
      this.ui.toast('合并会改变任务状态或子项结构，已保留两个列表项。');
      return true;
    }
    return this.joinParagraphNodes(a,b,right);
  };

  Editor.prototype.joinParagraphNodes = function (p,rightP,right = rightP) {
    const opts = this.ui.getRenderOpts();
    const a = MF.inlineMarkdown(p,opts), b = MF.inlineMarkdown(rightP,opts);
    const merged = this.joinProse(a,b,false,opts);
    if (merged === null) return true;
    const fuse = merged !== a+b;
    const left = fuse && Array.from(p.querySelectorAll(':scope > :not(.mf-delimiter,.mf-quote-marker)')).at(-1);
    const next = fuse && rightP.querySelector(':scope > :not(.mf-delimiter,.mf-quote-marker)');
    if (fuse && (!left || !next || left.tagName !== next.tagName)) return true;
    this.updateInlineMarkers(null, []);
    const marker = rightP.querySelector(':scope > .mf-quote-marker');
    if (marker) MF.removeQuoteMarker(marker);
    if (isEmptyDirectParagraph(p) && p.lastElementChild?.tagName === 'BR') p.lastElementChild.remove();
    const caret = document.createTextNode('\u200b');
    if (fuse) {
      // Matching inline styles meet at the seam. Keep the left node and
      // insert at its end, just as the Markdown splice removes both markers.
      left.append(caret,...next.childNodes);
      next.remove();
    } else p.append(caret);
    if (!isEmptyDirectParagraph(rightP)) {
      p.append(...rightP.childNodes);
    }
    if (right !== rightP) {
      // Preserve any continuation paragraphs, sublists and opaque objects
      // of the second item. Move them only after the syntax check succeeds.
      rightP.remove();
      p.parentElement.append(...right.childNodes);
    }
    right.remove();
    global.getSelection().collapse(caret, 1);
    this.markChanged(STRUCTURAL_HISTORY);
    return true;
  };

  Editor.prototype.deleteEmptySiblingParagraph = function (view, anchorEl, backward) {
    if (!view || !anchorEl || view.children.length <= 1) return false;
    const p = anchorEl.closest ? anchorEl.closest('p') : null;
    if (!p || p.parentElement !== view || !isEmptyDirectParagraph(p)) return false;
    const prev = p.previousElementSibling;
    const next = p.nextElementSibling;
    let target = backward ? prev : next;
    if (!target) return false;
    if (prev?.matches('ul,ol') && next?.tagName === prev.tagName) {
      target = (backward ? prev.lastElementChild : next.firstElementChild) || prev;
      while (next.firstChild) prev.appendChild(next.firstChild);
      next.remove();
    }
    p.remove();
    this.placeCaret(target,!backward);
    this.markChanged(STRUCTURAL_HISTORY);
    this.updateContext();
    return true;
  };
  MF.structure = Object.freeze({splitParts,liftChild,isEmptyDirectParagraph});
})(typeof window !== 'undefined' ? window : globalThis);
