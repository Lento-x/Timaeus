/* Local structural changes share one model operation and one caret restore. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  Editor.prototype.replaceStructure = function (first, last, raw, focus) {
    const draft = this.snapshotEdit();
    if (!draft || draft.idx < first || draft.idx > last) return false;
    // Keep any pending typing independently undoable, and reject a stale
    // range if committing it changed the partition or adjacent block IDs.
    const before = this.doc.blockCount();
    const neighbor = draft.idx === first ? last : first;
    const id = this.doc.getBlock(neighbor).id;
    if (!this.commit(false) || before !== this.doc.blockCount() ||
        this.doc.getBlockText(draft.idx) !== draft.text ||
        (neighbor !== draft.idx && this.doc.getBlock(neighbor).id !== id)) return false;
    const idx = this.doc.mergeBlocks(first, last, raw);
    if (idx < 0) return false;
    const target = focus(idx, this.doc);
    if (target != null) {
      this.viewport.scrollToIndex(target, 'nearest');
      this.enter(target, {atStart: true});
      this.keepTypewriterScroll();
    }
    return true;
  };

  function blankItem(item) {
    return !item.querySelector('ul,ol,blockquote,pre,table,img,svg,.mf-math-block,.mf-math-inline,.mf-fnref') &&
      !item.textContent.replace(/[\s\u200b]/g, '');
  }

  Editor.prototype.exitListItem = function (view, li) {
    const list = li.parentElement;
    if (list.parentElement === view && view.children.length === 1 && !li.nextElementSibling) {
      const draft = this.snapshotEdit();
      if (!draft) return;
      const idx = this.editing;
      const nl = draft.text.match(/\r?\n/)?.[0] || '\n';
      const keep = draft.text.replace(/\r?\n$/, '').split(/\r?\n/).slice(0, -1);
      const raw = keep.length ? keep.join(nl) + nl + nl : '';
      this.replaceStructure(idx,idx,raw,() => idx + (keep.length ? 2 : 0));
      return;
    }
    if (list.parentElement.tagName === 'LI') {
      this.exec('outdent');
      this.normalizeRichView(view);
    } else {
      // Split at the current item. Appending after the document block can
      // escape an enclosing quote, or discard its non-list siblings.
      const rest = list.cloneNode(false);
      while (li.nextSibling) rest.append(li.nextSibling);
      li.remove();
      if (list.tagName === 'OL') rest.start = list.start + list.children.length;
      const p = document.createElement('p');
      p.className = 'mf-p';
      p.append(document.createElement('br'));
      list.after(p);
      if (rest.firstChild) p.after(rest);
      if (!list.firstChild) list.remove();
      this.prepareQuoteMarkers(view);
      this.placeCaretInQuoteParagraph(p, true);
    }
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
    const task = li.querySelector(':scope > .mf-task');
    if (backward && !li.previousElementSibling && li.parentElement.parentElement.tagName === 'BLOCKQUOTE' &&
        li.parentElement.previousElementSibling) return true;
    if (backward && task) {
      task.remove();
      li.classList.remove('mf-li-task');
      this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      return true;
    }
    const adjacent = backward ? li.previousElementSibling : li.nextElementSibling;
    if (!adjacent) {
      if (!backward) return true;
      if (li.parentElement.parentElement === view && view.children.length === 1 &&
          li.parentElement.children.length === 1 && li.children.length === 1 &&
          li.firstElementChild.tagName === 'P') return false;
      if (li.parentElement.parentElement.tagName === 'LI') {
        this.exec('outdent');
        this.normalizeRichView(view);
        this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
      }
      return true;
    }
    // Preserve independent checked states and nested objects.
    const left = backward ? adjacent : li, right = backward ? li : adjacent;
    if (![left,right].every(el => el.children.length === 1 && el.firstElementChild.tagName === 'P')) return true;
    this.updateInlineMarkers(null, []);
    const p = left.firstElementChild;
    const caret = document.createTextNode('\u200b');
    p.append(caret, ...right.firstElementChild.childNodes);
    right.remove();
    global.getSelection().collapse(caret, 1);
    this.markChanged(Editor._internal.STRUCTURAL_HISTORY);
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
