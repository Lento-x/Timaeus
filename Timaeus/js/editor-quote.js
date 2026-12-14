/* Blockquote edits operate only on the affected siblings, never on the
 * entire document. Keep positive and negative boundary cases symmetric. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {STRUCTURAL_HISTORY, isQuoteParagraphEmpty, EMBEDDED_CONTENT_SELECTOR} = Editor._internal;

  function quoteFragment(raw, opts) {
    const lines = raw.replace(/\r?\n$/, '').split(/\r?\n/).map(s => s.replace(/^ {0,3}>[ \t]?/, ''));
    const li = new MF.LineIndex(lines.join('\n'));
    const blocks = MF.scan(li, 0, li.count, [], 1, opts);
    return {lines, blocks};
  }

  function prose(fragment, block) {
    return fragment.lines.slice(block.start, block.end).map(s => s.replace(/^ +/, '')).join('\n');
  }

  // Compare the rendered inline meaning before accepting a source splice.
  // Adjacent equivalent emphasis/code may need one shared pair of markers.
  function joinSource(a, b, opts) {
    const left = quoteFragment(a, opts), right = quoteFragment(b, opts);
    const last = left.blocks.at(-1), first = right.blocks[0];
    if (last?.type !== 'paragraph' || first?.type !== 'paragraph' ||
        last.end !== left.lines.length || first.start !== 0) return null;
    const x = prose(left, last), y = prose(right, first);
    const lhs = MF.renderInline(x, opts), rhs = MF.renderInline(y, opts);
    const expected = lhs + rhs;
    const close = /<\/(strong|em|del|mark|code)>$/.exec(lhs);
    const open = /^<(strong|em|del|mark|code)(?: class="mf-code")?>/.exec(rhs);
    const combined = close && open && close[1] === open[1] ?
      lhs.slice(0, -close[0].length) + rhs.slice(open[0].length) : expected;
    const prefix = a.replace(/\r?\n$/, ''), suffix = b.replace(/^ {0,3}>[ \t]?/, '');
    const candidates = [];
    for (const token of ['**','__','==','~~','*','_','\x60\x60','\x60']) {
      if (prefix.endsWith(token) && suffix.startsWith(token)) candidates.push(token);
    }
    candidates.push('');
    for (const token of candidates) {
      const raw = prefix.slice(0, prefix.length - token.length) + suffix.slice(token.length);
      const result = quoteFragment(raw, opts);
      const index = left.blocks.length - 1, seam = result.blocks[index];
      if (result.blocks.length !== left.blocks.length + right.blocks.length - 1 ||
          seam?.type !== 'paragraph' || seam.start !== last.start ||
          seam.end !== last.end + first.end - 1) continue;
      const actual = MF.renderInline(prose(result, seam), opts);
      if (actual !== expected && actual !== combined) continue;
      const t = document.createElement('template');
      t.innerHTML = lhs;
      t.content.querySelectorAll('.katex').forEach(el => el.remove());
      return {raw, offset:t.content.textContent.replace(/\u200b/g, '').length,
        paragraph:left.blocks.slice(0,-1).reduce((count, b, i) => count +
          (b.type === 'paragraph' ? 1 : b.type === 'blank' ? MF.editableBlankCount(left.blocks,i) : 0),0)};
    }
    return null;
  }

  Editor.prototype.joinSeparateQuotes = function (backward) {
    const left = this.editing - (backward ? 2 : 0), right = left + 2, doc = this.doc;
    if (left < 0 || right >= doc.blockCount() || doc.getBlock(left).type !== 'quote' ||
        doc.getBlock(left + 1).type !== 'blank' || doc.getBlock(right).type !== 'quote' ||
        !/^[ \t]*\r?\n$/.test(doc.getBlockText(left + 1))) return false;
    const draft = this.snapshotEdit();
    if (!draft) return true;
    const a = backward ? doc.getBlockText(left) : draft.text;
    const b = backward ? draft.text : doc.getBlockText(right);
    const joined = joinSource(a, b, this.ui.getRenderOpts());
    if (!joined) return true;
    if (this.replaceStructure(left, right, joined.raw, idx => idx)) {
      const p = this.activeView()?.querySelectorAll(':scope > blockquote > p')[joined.paragraph];
      this._editEol = a.match(/\r?\n/)?.[0];
      if (p) {
        this.placeCaretAtTextOffset(p, joined.offset);
        // A position at the start of a link must remain outside its label,
        // otherwise Enter leaves an empty link on the preceding line.
        const sel = global.getSelection();
        let node = sel.anchorNode;
        if (sel.anchorOffset === 0 && node && p.contains(node)) {
          while (node.parentNode !== p && !node.previousSibling) node = node.parentNode;
          if (node.parentNode === p && node.nodeType === 1) {
            const caret = document.createTextNode('\u200b');
            node.before(caret);
            sel.collapse(caret, 1);
          }
        }
      }
    }
    return true;
  };

  function splitEmpty(raw, ordinal, opts) {
    const {blocks} = quoteFragment(raw, opts);
    // Count direct children exactly as renderLines does. A blank inside
    // fenced code, a list or a deeper quote is never a candidate here.
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (block.type !== 'blank') { ordinal--; continue; }
      const count = MF.editableBlankCount(blocks, i);
      if (ordinal >= count) { ordinal -= count; continue; }
      if (ordinal < 0) break;
      const lines = raw.replace(/\r?\n$/, '').split(/\r?\n/);
      const nl = raw.match(/\r?\n/)?.[0] || '\n';
      const tail = raw.match(/\r?\n$/)?.[0] || '';
      const left = lines.slice(0, block.start + ordinal).join(nl);
      const right = lines.slice(block.end - (count - ordinal - 1)).join(nl);
      // The editable paragraph needs one separator on each occupied side.
      const result = (left ? left + nl + nl : '') + (right ? nl + right + tail : '');
      return {raw: result, afterLeft: !!left};
    }
    return null;
  }

  Editor.prototype.liftQuoteLine = function (view, quote, p) {
    const empty = isQuoteParagraphEmpty(p);
    const idx = this.editing;
    if (empty && quote.parentElement === view && view.children.length === 1) {
      const draft = this.snapshotEdit();
      const at = Array.prototype.indexOf.call(quote.children, p);
      const split = draft && splitEmpty(draft.text, at, this.ui.getRenderOpts());
      if (!split) return;
      this.replaceStructure(idx, idx, split.raw, (base, doc) => {
        const pos = idx + (split.afterLeft ? 2 : 0);
        if (doc.getBlock(pos)?.empty) return pos;
        for (let i = base; i < Math.min(doc.blockCount(), pos + 3); i++) {
          if (doc.getBlock(i).empty) return i;
        }
        return null;
      });
      return;
    }

    // Lift exactly one level. Move, rather than clone, any trailing rich
    // objects so table state, nested lists and code snapshots survive.
    const suffix = quote.cloneNode(false);
    while (p.nextSibling) suffix.append(p.nextSibling);
    const prefix = p.querySelector(':scope > .mf-quote-marker');
    if (prefix) MF.removeQuoteMarker(prefix);
    quote.after(p);
    if (suffix.firstChild) p.after(suffix);
    if (!quote.firstChild) quote.remove();
    this.prepareQuoteMarkers(view);
    this.placeCaretInQuoteParagraph(p, true);
    this.markChanged(STRUCTURAL_HISTORY);
  };

  function atQuoteEdge(line, sel, backward) {
    var range = document.createRange();
    range.selectNodeContents(line);
    if (backward) range.setEnd(sel.anchorNode, sel.anchorOffset);
    else range.setStart(sel.anchorNode, sel.anchorOffset);
    var rest = range.cloneContents();
    rest.querySelectorAll('.mf-quote-marker').forEach(MF.removeQuoteMarker);
    rest.querySelectorAll('.mf-delimiter, .mf-task, .mf-table-tools, .mf-code-bar').forEach(function (el) { el.remove(); });
    return !rest.textContent.replace(/\u200b/g, '') && !rest.querySelector(EMBEDDED_CONTENT_SELECTOR + ',br');
  }

  // Native editing can absorb a neighbouring paragraph into the editable
  // marker or flatten a list, table or code object. Own both sides of the seam.
  Editor.prototype.deleteQuoteBoundary = function (view, sel, anchor, backward) {
    var quote = anchor && anchor.closest('blockquote');
    if (!quote || !view.contains(quote)) return false;
    var line = anchor.closest('p,li,th,td,pre,h1,h2,h3,h4,h5,h6');
    if (!line || !quote.contains(line)) return true;
    var marker = anchor.closest('.mf-quote-marker');
    if (marker) {
      var inside = document.createRange();
      inside.selectNodeContents(marker);
      if (backward) inside.setEnd(sel.anchorNode, sel.anchorOffset);
      else inside.setStart(sel.anchorNode, sel.anchorOffset);
      if (inside.toString().length) return false; // Direct editing of the prefix.
      if (!backward) return true;
    }
    var paragraph = line.tagName === 'P' && line.parentElement === quote;
    var empty = paragraph && isQuoteParagraphEmpty(line);
    if (!empty && !atQuoteEdge(line, sel, backward)) return false;
    if (!paragraph) return true;

    var adjacent = backward ? line.previousElementSibling : line.nextElementSibling;
    var root = quote.parentElement === view;
    if (!empty && !adjacent && root && view.children.length === 1 &&
        this.joinSeparateQuotes(backward)) return true;

    if (empty && (backward || !line.previousElementSibling && !line.nextElementSibling)) {
      this.liftQuoteLine(view, quote, line);
      return true;
    }
    if (!backward && empty && (adjacent || line.previousElementSibling)) {
      var target = adjacent || line.previousElementSibling;
      line.remove();
      if (target.tagName === 'P') this.placeCaretInQuoteParagraph(target, !!adjacent);
      else sel.collapse(quote, Array.prototype.indexOf.call(quote.childNodes, target) + (adjacent ? 0 : 1));
    } else if (adjacent && adjacent.tagName === 'P') {
      var left = backward ? adjacent : line, right = backward ? line : adjacent;
      var leftMarker = left.querySelector(':scope > .mf-quote-marker');
      var rightMarker = right.querySelector(':scope > .mf-quote-marker');
      if (!leftMarker || !rightMarker || leftMarker.textContent !== rightMarker.textContent) return true;
      if (isQuoteParagraphEmpty(left) && left.lastElementChild && left.lastElementChild.tagName === 'BR') left.lastElementChild.remove();
      if (isQuoteParagraphEmpty(right) && right.lastElementChild && right.lastElementChild.tagName === 'BR') right.lastElementChild.remove();
      this.updateInlineMarkers(null, []);
      MF.removeQuoteMarker(rightMarker);
      var caret = document.createTextNode('\u200b');
      var end = left.lastChild, start = right.firstChild;
      while (end && end.nodeType === 3 && !end.textContent.replace(/\u200b/g, '')) end = end.previousSibling;
      while (start && start.nodeType === 3 && !start.textContent.replace(/\u200b/g, '')) start = start.nextSibling;
      if (end && start && end.nodeType === 1 && end.tagName === start.tagName &&
          /^(STRONG|EM|MARK|DEL|CODE)$/.test(end.tagName) &&
          end.dataset.mfClose === start.dataset.mfClose && end.dataset.mfOpen === start.dataset.mfOpen &&
          end.dataset.mfRawOpen === start.dataset.mfRawOpen && end.dataset.mfRawClose === start.dataset.mfRawClose) {
        end.append(caret, ...start.childNodes);
        start.remove();
      } else left.appendChild(caret);
      while (right.firstChild) left.appendChild(right.firstChild);
      right.remove();
      if (isQuoteParagraphEmpty(left)) this.placeCaretInQuoteParagraph(left, true);
      else sel.collapse(caret, 1);
    } else if (backward && !adjacent) {
      this.liftQuoteLine(view, quote, line);
      return true;
    } else {
      // Lists, nested containers, and other non-paragraph neighbours keep
      // ownership of their children. A boundary key leaves the draft intact.
      return true;
    }
    this.markChanged(STRUCTURAL_HISTORY);
    return true;
  };

})(typeof window !== 'undefined' ? window : globalThis);
