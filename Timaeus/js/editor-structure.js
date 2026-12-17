/* Local structural changes share one model operation and one caret restore. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  const MF = global.MF;
  const terminal = raw => raw.match(/\r?\n$/)?.[0] || '';
  const body = raw => raw.replace(/\r?\n$/, '');

  // A heading's suffix belongs after the text being joined. A Setext
  // underline owns its preceding newline, including a possible CR.
  function headingParts(raw) {
    const setext = /\r?\n {0,3}[=-]+[ \t]*$/.exec(raw);
    if (setext) return { prefix: '', text: raw.slice(0, setext.index), suffix: setext[0] };
    const marker = /^ {0,3}#{1,6}(?:[ \t]+|$)/.exec(raw);
    if (!marker) return null;
    const prefix = marker[0];
    const rest = raw.slice(prefix.length);
    const suffix = rest.match(/[ \t]+#+[ \t]*$/)?.[0] || '';
    return { prefix, text: rest.slice(0, rest.length - suffix.length), suffix };
  }

  function writeHeading(parts, text) {
    const gap = parts.prefix && text && !/[ \t]$/.test(parts.prefix) ? ' ' : '';
    return parts.prefix + gap + text + parts.suffix;
  }

  function retainHeadingStyle(block, raw, draft) {
    const original = headingParts(body(raw));
    const generated = MF.RE.atx.exec(body(draft));
    if (!original || !generated || generated[2].length !== block.level || !generated[3]) return draft;
    const candidate = writeHeading(original, generated[3]) + terminal(draft);
    // A Setext body can become a list or a fence when edited. Keep the
    // serializer's ATX form in that case.
    if (block.setext && MF.scan(new MF.LineIndex(candidate), 0, 1, [], 1)[0]?.type !== 'heading') return draft;
    return candidate;
  }
  Editor._internal.retainHeadingStyle = retainHeadingStyle;

  function joinText(left, right, isHeading, opts) {
    if (!left || !right) return left || right;
    const a = body(left), b = body(right);
    const parts = isHeading && headingParts(a);
    const x = parts ? parts.text : a;
    let combined = x + b;
    // Closing and opening delimiter runs can turn into literal text or
    // change the code span. Only coalesce pairs with equivalent rendering.
    if (/[*_\x60~=]$/.test(x) && /^[*_\x60~=]/.test(b)) {
      const lhs = MF.renderInline(x, opts), rhs = MF.renderInline(b, opts);
      if (MF.renderInline(combined, opts) !== lhs + rhs) {
        const close = /<\/(strong|em|del|mark|code)>$/.exec(lhs);
        // Live rendering annotates non-default Markdown markers. Accept only
        // those paired attributes, never arbitrary HTML styling or metadata.
        const open = /^<(strong|em|del|mark|code)(?: class="mf-code")?(?: data-mf-open="(_{1,2}|~|\x60+)" data-mf-close="\2")?>/.exec(rhs);
        if (!close || close[1] !== open?.[1]) return null;
        const expected = lhs.slice(0, close.index) + rhs.slice(open[0].length);
        const tokens = open[2] ? [open[2]] : ['**','__','~~','==','*','_','\x60'];
        const token = tokens.find(t =>
          x.endsWith(t) && b.startsWith(t) && MF.renderInline(x.slice(0,-t.length) + b.slice(t.length), opts) === expected);
        if (!token) return null;
        combined = x.slice(0,-token.length) + b.slice(token.length);
      }
    }
    return (parts ? writeHeading(parts, combined) : combined) + terminal(right);
  }
  Editor._internal.joinText = joinText;

  // Callers prepare the change without extracting nodes from the live view.
  // The model rolls back rejected writes. Keep the live draft and its local
  // history until a receipt confirms that the document actually changed.
  Editor.prototype.writeStructure = function (write, focus) {
    const idx = this.editing, el = this.viewport.getMountedElement(idx);
    if (this.composing || !el || String(this.doc.getBlock(idx)?.id) !== el.getAttribute('data-id')) return false;
    let target;
    try {
      target = write();
    } catch (_) {
      target = -1;
    }
    if (!Number.isInteger(target) || target < 0) {
      this.ui.toast('无法安全完成这次编辑，已保留原文和选区。');
      return false;
    }
    this.endEditSession();
    if (el.isConnected && el.classList.contains('mf-editing')) this.cleanupWidgets(el);
    if (focus) focus(target);
    return true;
  };

  Editor.prototype.clearEmptyWidget = function () {
    const idx = this.editing;
    return this.writeStructure(() => this.doc.convertBlockToEmptyParagraph(idx) ? idx : -1,
      target => this.enterKeepingScroll(target, {atStart:true}));
  };

  function piece(host, node, offset, left) {
    const range = document.createRange();
    range.selectNodeContents(host);
    if (left) range.setEnd(node, offset);
    else range.setStart(node, offset);
    const part = left ? host.cloneNode(false) : document.createElement('p');
    part.append(range.cloneContents());
    part.querySelectorAll('.mf-delimiter').forEach(n => n.remove());
    return part;
  }

  Editor.prototype.splitRichBlock = function (view, host, range) {
    const idx = this.editing, block = this.doc.getBlock(idx);
    const hostOf = node => host.contains(node) ? host :
      (node.nodeType === 1 ? node : node.parentElement)?.closest('p,h1,h2,h3,h4,h5,h6');
    const startHost = hostOf(range.startContainer), endHost = hostOf(range.endContainer);
    if (startHost?.parentElement !== view || endHost?.parentElement !== view) return false;
    const left = piece(startHost, range.startContainer, range.startOffset, true);
    const right = piece(endHost, range.endContainer, range.endOffset, false);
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
      return this.writeStructure(() => this.doc.insertEmptyParagraphBefore(idx, raw,this.historyBeforeWrite(true)), focus);
    }
    if (unchanged && !b && !block.empty) a = body(original);
    else if (unchanged && atStart && !block.empty) b = body(original);
    else {
      if (originalHeading) a = writeHeading(originalHeading, a.replace(/^#{1,6}[ \t]*/, ''));
      if (original.includes('\r\n')) {
        // Keep internal separators on their original lines. The separator
        // between halves is supplied separately by the document model.
        const joined = a.replace(/\r\n/g, '\n') + '\n' + b;
        const restored = body(Editor._internal.restoreRawSeparators(original, joined));
        const cut = new MF.LineIndex(restored), row = (a.match(/\n/g) || []).length;
        a = restored.slice(0, cut.lineEnd(row));
        b = restored.slice(cut.lineStart(row + 1));
      }
    }
    return this.writeStructure(() => this.doc.splitBlockIntoTwo(idx, a, b, {
      emptyBeforeRight: !!endHost.nextSibling && !rightContent, preserveTerminal:true,history:this.historyBeforeWrite(true)
    }), focus);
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
      const raw = MF.Editor._internal.restoreRawSeparators(old,
        MF.viewToMarkdown(clone, {...this.ui.getRenderOpts(), hadNewline:false}));
      this.writeStructure(() => doc.mergeBlocks(idx, idx, raw,undefined,{history:this.historyBeforeWrite(true)}), () => {
        const target = doc.indexOfId(other.id);
        if (target >= 0) this.enterKeepingScroll(target, {atStart:!backward});
      });
      return true;
    }
    if (!edge || !/^(P|H[1-6])$/.test(edge.tagName)) return false;
    this.syncMarkerState();
    const draft = this.snapshotEdit();
    if (!draft) return true;
    const current = doc.getBlock(idx);
    const here = draft.text, there = other.empty ? '' : doc.getBlockText(other);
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
    this.writeStructure(() => doc.mergeBlocks(first, last, merged, types,{history:this.historyBeforeWrite(true)}), target => {
      this.enterKeepingScroll(target, {atStart:!seam});
      if (!rightRaw) return;
      if (this.rich && seam) {
        const root = this.activeView(), point = this.pointAtCharOffset(root, seam);
        if (point) global.getSelection().collapse(point.node, point.offset);
        this.syncRichHistoryCaret(root);
        this.ensureCaretVisible();
      }
    });
    return true;
  };

  Editor.prototype.replaceStructure = function (first, last, raw, focusEmpty = true) {
    if (this.editing < first || this.editing > last) return false;
    return this.writeStructure(() => this.doc.mergeBlocks(first,last,raw,undefined,{
      focusEmpty,history:this.historyBeforeWrite(true)
    }),target => this.enterKeepingScroll(target,{atStart:true}));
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
      Editor._internal.restoreSelectionPoints(sel, saved.aNode, saved.aOff, saved.fNode, saved.fOff);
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

  Editor.prototype.convertListItems = function(view,kind) {
    const items = selectedListItems(view,global.getSelection());
    if (!group(items)) { this.ui.toast('请选择同一级的连续列表项。'); return; }
    const first = items[0], last = items.at(-1), list = first.parentElement;
    const saved = captureDomSel(view);
    const boxes = items.map(li => li.querySelector(':scope > .mf-task'));
    const ordered = kind === 'olist';
    if (kind === 'tasklist' || (!ordered && list.tagName === 'UL' && boxes.some(Boolean))) {
      const remove = kind !== 'tasklist' || boxes.every(Boolean);
      items.forEach((li,i) => {
        if (remove) {
          boxes[i]?.remove();
          li.classList.remove('mf-li-task');
        } else if (!boxes[i]) {
          const cb = document.createElement('input');
          cb.type = 'checkbox'; cb.className = 'mf-task'; cb.dataset.task = '1';
          li.prepend(cb); li.classList.add('mf-li-task');
        }
      });
    } else if ((list.tagName === 'OL') === ordered) {
      for (const li of items.slice().reverse()) this.outdentListItem(view,li,{batch:true,preserveSelection:false});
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
    restoreDomSel(view,saved);
  };

  Editor.prototype.indentListItem = function (view, li, opts) {
    if (!view || !li || !view.contains(li)) return { ok: false, reason: 'not-in-list' };
    const list = li.parentElement;
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return { ok: false, reason: 'not-in-list' };
    const prevLi = li.previousElementSibling;
    if (!prevLi || prevLi.tagName !== 'LI') return { ok: false, reason: 'no-parent' };
    const saved = opts && opts.preserveSelection === false ? null : captureDomSel(view);
    let sub = prevLi.lastElementChild;
    if (!sub || sub.tagName !== list.tagName) {
      sub = document.createElement(list.tagName.toLowerCase());
      sub.className = list.classList.contains('mf-tight') ? 'mf-list mf-tight' : 'mf-list';
      prevLi.appendChild(sub);
    }
    if (sub.lastElementChild) inheritMarker(li,sub.lastElementChild);
    sub.appendChild(li);
    if (!opts || !opts.batch) {
      this.normalizeRichView(view);
      if (saved) restoreDomSel(view, saved);
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      this.updateContext();
      this.keepTypewriterScroll();
    }
    return { ok: true };
  };

  Editor.prototype.unwrapListItem = function (view, li, opts) {
    if (!view || !li || !view.contains(li)) return { ok: false, reason: 'not-in-list' };
    const list = li.parentElement;
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return { ok: false, reason: 'not-in-list' };
    const saved = opts && opts.preserveSelection === false ? null : captureDomSel(view);
    const task = li.querySelector(':scope > .mf-task');
    if (task) task.remove();
    li.classList.remove('mf-li-task');

    const rest = list.cloneNode(false);
    while (li.nextSibling) rest.appendChild(li.nextSibling);
    li.remove();

    const contentNodes = [];
    while (li.firstChild) {
      const ch = li.firstChild;
      contentNodes.push(ch);
      ch.remove();
    }

    const blocks = [];
    let inlineRun = [];
    function flushInline() {
      if (!inlineRun.length) return;
      const hasUseful = inlineRun.some(n => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.replace(/\u200b/g, '')));
      if (hasUseful) {
        const p = document.createElement('p');
        p.className = 'mf-p';
        inlineRun.forEach(n => p.appendChild(n));
        blocks.push(p);
      }
      inlineRun = [];
    }
    for (const node of contentNodes) {
      if (node.nodeType === 1 && Editor._internal.RICH_BLOCK_TAG_RE.test(node.tagName)) {
        flushInline();
        blocks.push(node);
      } else {
        inlineRun.push(node);
      }
    }
    flushInline();
    if (!blocks.length) {
      const emptyP = document.createElement('p');
      emptyP.className = 'mf-p';
      emptyP.appendChild(document.createElement('br'));
      blocks.push(emptyP);
    }

    if (list.tagName === 'OL') {
      const base = Number(list.getAttribute('start') ?? 1);
      const nextStart = list.children.length ? base + list.children.length : base;
      if (nextStart !== 1) rest.setAttribute('start', String(nextStart));
      else rest.removeAttribute('start');
    }

    let anchor = list;
    for (const blk of blocks) {
      anchor.after(blk);
      anchor = blk;
    }
    if (rest.firstElementChild) anchor.after(rest);
    if (!list.firstElementChild) list.remove();

    if (opts?.batch) return {ok:true};
    this.normalizeRichView(view);
    this.prepareQuoteMarkers(view);
    if (!saved || !restoreDomSel(view, saved)) {
      const firstP = blocks[0];
      if (firstP && firstP.tagName === 'P') this.placeCaretInQuoteParagraph(firstP, true);
      else if (firstP) this.placeCaret(firstP, true);
    }
    if (!opts || !opts.batch) {
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      this.updateContext();
      this.keepTypewriterScroll();
    }
    return { ok: true };
  };

  Editor.prototype.outdentListItem = function (view, li, opts) {
    if (!view || !li || !view.contains(li)) return { ok: false, reason: 'not-in-list' };
    const list = li.parentElement;
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return { ok: false, reason: 'not-in-list' };
    if (list.parentElement && list.parentElement.tagName === 'LI') {
      const parentLi = list.parentElement;
      const saved = opts && opts.preserveSelection === false ? null : captureDomSel(view);
      const trailing = [];
      for (let sib = li.nextElementSibling; sib; sib = sib.nextElementSibling) trailing.push(sib);
      if (trailing.length) {
        let sub = li.lastElementChild;
        if (!sub || sub.tagName !== list.tagName) {
          sub = list.cloneNode(false);
          sub.removeAttribute('start');
          li.appendChild(sub);
        }
        for (const t of trailing) sub.appendChild(t);
      }
      inheritMarker(li,parentLi);
      parentLi.after(li);
      if (!list.firstElementChild) list.remove();
      if (!opts || !opts.batch) {
        this.normalizeRichView(view);
        if (saved) restoreDomSel(view, saved);
        this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
        this.updateContext();
        this.keepTypewriterScroll();
      }
      return { ok: true };
    }
    if (blankItem(li) && (!opts || !opts.batch)) {
      this.exitListItem(view, li);
      return { ok: true };
    }
    return this.unwrapListItem(view, li, opts);
  };

  Editor.prototype.indentListSelection = function (view, outdent) {
    const sel = global.getSelection();
    const items = selectedListItems(view, sel);
    if (!items.length) return { ok: false, reason: 'not-in-list' };
    if (!group(items)) return {ok:false,reason:'mixed-levels'};
    if (!outdent && !items[0].previousElementSibling) return {ok:false,reason:'no-parent'};
    if (items.length === 1) {
      return outdent ? this.outdentListItem(view, items[0]) : this.indentListItem(view, items[0]);
    }
    const saved = captureDomSel(view);
    const ordered = outdent ? items.slice().reverse() : items;
    let moved = false;
    let lastReason = null;
    for (const li of ordered) {
      const res = outdent
        ? this.outdentListItem(view, li, { batch: true, preserveSelection: false })
        : this.indentListItem(view, li, { batch: true, preserveSelection: false });
      if (res.ok) moved = true;
      else lastReason = res.reason;
    }
    if (!moved) return { ok: false, reason: lastReason || 'no-op' };
    this.normalizeRichView(view);
    this.prepareQuoteMarkers(view);
    if (saved) restoreDomSel(view, saved);
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    this.updateContext();
    this.keepTypewriterScroll();
    return { ok: true };
  };

  Editor.prototype.exitListItem = function (view, li) {
    const list = li.parentElement;
    if (list.parentElement === view && view.children.length === 1 && (!li.nextElementSibling || !li.previousElementSibling)) {
      this.syncMarkerState();
      const draft = this.snapshotEdit();
      if (!draft) return;
      const idx = this.editing;
      const nl = draft.text.match(/\r?\n/)?.[0] || '\n';
      const hasPrev = idx > 0;
      const hasNext = idx + 1 < this.doc.blockCount();
      const prevBlank = hasPrev && this.doc.getBlock(idx - 1).type === 'blank';
      const nextBlank = hasNext && this.doc.getBlock(idx + 1).type === 'blank';

      if (!li.previousElementSibling && !li.nextElementSibling) {
        let raw = '';
        if (hasPrev && hasNext) raw = nl.repeat(Math.max(0, 2 - (prevBlank ? 1 : 0) - (nextBlank ? 1 : 0)));
        else if (hasPrev && !prevBlank) raw = nl;
        else if (hasNext && !nextBlank) raw = nl;
        this.replaceStructure(idx, idx, raw);
        return;
      }

      if (!li.nextElementSibling) {
        const beforeMd = serializeListWithout(list, li, this.ui.getRenderOpts(), nl);
        const raw = beforeMd
          ? beforeMd + nl + nl + (hasNext && !nextBlank ? nl : '')
          : '';
        this.replaceStructure(idx, idx, raw);
        return;
      }

      // First item of a multi-item top-level list: split into an editable empty
      // paragraph block above the remaining list so Backspace deletes it cleanly
      // and blur never silently swallows the line.
      const afterMd = serializeListWithout(list, li, this.ui.getRenderOpts(), nl);
      const tail = draft.text.match(/\r?\n$/)?.[0] || (hasNext ? nl : '');
      const raw = (hasPrev && !prevBlank ? nl + nl : nl) + afterMd + tail;
      this.replaceStructure(idx, idx, raw);
      return;
    }
    if (list.parentElement.tagName === 'LI') {
      this.outdentListItem(view, li);
      return;
    }
    // Split at the current item. Appending after the document block can
    // escape an enclosing quote, or discard its non-list siblings.
    const rest = list.cloneNode(false);
    while (li.nextSibling) rest.append(li.nextSibling);
    li.remove();
    if (list.tagName === 'OL') {
      const base = Number(list.getAttribute('start') ?? 1);
      const nextStart = list.children.length ? base + list.children.length : base;
      if (nextStart !== 1) rest.setAttribute('start', String(nextStart));
      else rest.removeAttribute('start');
    }
    const p = document.createElement('p');
    p.className = 'mf-p';
    p.append(document.createElement('br'));
    if (list.parentElement === view && list.children.length && rest.children.length) p.dataset.mfListGap = '2';
    list.after(p);
    if (rest.firstChild) p.after(rest);
    if (!list.firstChild) list.remove();
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(p, true);
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
  };

  Editor.prototype.enterListItem = function (e, view, li, sel) {
    const range = sel.getRangeAt(0);
    if (!li.contains(range.startContainer) || !li.contains(range.endContainer)) return false;
    e.preventDefault();
    if (blankItem(li)) {
      this.exitListItem(view, li);
      return true;
    }
    this.updateInlineMarkers(null, []);
    const r = sel.getRangeAt(0);
    r.deleteContents();
    const tail = document.createRange();
    tail.selectNodeContents(li);
    tail.setStart(r.endContainer, r.endOffset);
    const content = tail.extractContents();
    const next = document.createElement('li');
    next.className = 'mf-li';
    inheritMarker(next,li);
    if (li.dataset.mfGap || li.nextElementSibling?.dataset.mfGap) next.dataset.mfGap = '1';
    if (li.dataset.mfBox) next.dataset.mfBox = li.dataset.mfBox;
    if (li.querySelector(':scope > .mf-task')) {
      const task = document.createElement('input');
      task.type = 'checkbox';
      task.className = 'mf-task';
      task.dataset.task = '1';
      next.classList.add('mf-li-task');
      next.append(task);
    }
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
    li.after(next);
    this.placeCaretInQuoteParagraph(p, true);
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
    return true;
  };

  Editor.prototype.listBoundary = function (view, li, backward) {
    if (!this.richBoundary(li, backward)) return false;
    const task = li.querySelector(':scope > .mf-task');
    if (backward && !li.previousElementSibling && li.parentElement.parentElement.tagName === 'BLOCKQUOTE' &&
        li.parentElement.previousElementSibling) return true;
    if (backward && task) {
      task.remove();
      li.classList.remove('mf-li-task');
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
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
        this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      }
      return true;
    }
    const adjacent = backward ? li.previousElementSibling : li.nextElementSibling;
    if (!adjacent) {
      if (!backward) return true;
      if (li.parentElement.parentElement.tagName === 'LI') {
        this.outdentListItem(view, li);
      } else if (li.parentElement.parentElement === view || li.parentElement.parentElement.tagName === 'BLOCKQUOTE') {
        this.unwrapListItem(view, li);
      }
      return true;
    }
    // Preserve independent checked states and nested objects.
    const left = backward ? adjacent : li, right = backward ? li : adjacent;
    if (![left,right].every(el => el.children.length === 1 && el.firstElementChild.tagName === 'P')) {
      this.ui.toast('合并会改变任务状态或子项结构，已保留两个列表项。');
      return true;
    }
    this.updateInlineMarkers(null, []);
    const p = left.firstElementChild;
    const rightP = right.firstElementChild;
    if (isEmptyDirectParagraph(p) && p.lastElementChild && p.lastElementChild.tagName === 'BR') p.lastElementChild.remove();
    const caret = document.createTextNode('\u200b');
    if (isEmptyDirectParagraph(rightP)) {
      p.append(caret);
    } else {
      p.append(caret, ...rightP.childNodes);
    }
    right.remove();
    global.getSelection().collapse(caret, 1);
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    return true;
  };

  Editor.prototype.deleteEmptySiblingParagraph = function (view, anchorEl, backward) {
    if (!view || !anchorEl || view.children.length <= 1) return false;
    const p = anchorEl.closest ? anchorEl.closest('p') : null;
    if (!p || p.parentElement !== view || !isEmptyDirectParagraph(p)) return false;
    const prev = p.previousElementSibling;
    const next = p.nextElementSibling;
    if (backward && prev) {
      if (next && (prev.tagName === 'UL' || prev.tagName === 'OL') && prev.tagName === next.tagName) {
        const lastPrevLi = prev.lastElementChild;
        while (next.firstChild) prev.appendChild(next.firstChild);
        p.remove();
        next.remove();
        this.placeCaret(lastPrevLi || prev, false);
      } else {
        p.remove();
        this.placeCaret(prev, false);
      }
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }
    if (!backward && next) {
      if (prev && (prev.tagName === 'UL' || prev.tagName === 'OL') && prev.tagName === next.tagName) {
        const firstNextLi = next.firstElementChild;
        while (next.firstChild) prev.appendChild(next.firstChild);
        p.remove();
        next.remove();
        this.placeCaret(firstNextLi || prev, true);
      } else {
        p.remove();
        this.placeCaret(next, true);
      }
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }
    return false;
  };

  Editor._internal.isEmptyDirectParagraph = isEmptyDirectParagraph;
})(typeof window !== 'undefined' ? window : globalThis);
