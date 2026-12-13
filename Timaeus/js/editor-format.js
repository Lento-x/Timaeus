/* Cross-block formatting uses logical selection endpoints, including unmounted
 * blocks. Build one Markdown replacement before touching the document. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  const inline = { bold: '**', italic: '*', underline: '<u>', strike: '~~', mark: '==', code: '\x60' };
  const blockKinds = /^(quote|paragraph|h[1-6]|list|olist|tasklist)$/;
  const marker = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/;
  const heading = /^ {0,3}#{1,6}(?:[ \t]+|$)/;

  function selection(editor) {
    const logical = editor.getDocSelectionBounds();
    if (logical) return logical;
    const sel = global.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    const start = editor.docPointFromDom(r.startContainer, r.startOffset);
    const end = editor.docPointFromDom(r.endContainer, r.endOffset);
    if (!start || !end) return null;
    return { start, end, reversed: sel.anchorNode === r.endContainer && sel.anchorOffset === r.endOffset };
  }

  // A visible offset can include links, escaped characters and other hidden
  // syntax. Only cut at a boundary we can match to the original bytes.
  function boundary(editor, idx, offset, from, body, opts, wholeBlock) {
    if (offset === 0) return 0;
    if (offset === Infinity) return body.length;
    const root = editor.docBlockRoot(idx, opts);
    const length = editor.charOffsetAtPoint(root, root, root.childNodes.length);
    if (offset >= length) return body.length;
    if (wholeBlock) return from ? 0 : body.length;
    const normalized = body.replace(/\r\n/g, '\n');
    const fragment = (a, b) => editor.markdownFromSelectionRange(editor.docBlockRange(root, a, b),
      Object.assign({}, opts, { hadNewline: false })).replace(/\r\n/g, '\n');
    let at;
    if (normalized === root.textContent) at = offset;
    else {
      const prefix = fragment(0, offset), suffix = fragment(offset, Infinity);
      if (prefix && normalized.startsWith(prefix)) at = prefix.length;
      else if (suffix && normalized.endsWith(suffix)) at = normalized.length - suffix.length;
      else return -1;
    }
    return Editor.sourceSliceOffset(body, at);
  }

  // Remove only a wrapper covering the full selection. If several styles
  // are stacked, retain the others when an inner style is switched off.
  const wrappers = [
    ['bold','**'], ['bold','__'], ['italic','*'], ['italic','_'],
    ['mark','=='], ['strike','~~'], ['strike','~'], ['underline','<u>','</u>']
  ];
  function withoutStyle(text, kind, depth = 0) {
    if (depth > 12) return null;
    const both = /^(\*{3}|_{3})(.+)\1$/.exec(text);
    if (both && !both[2].includes(both[1]) && (kind === 'bold' || kind === 'italic')) {
      const keep = both[1].slice(kind === 'bold' ? 2 : 1);
      return keep + both[2] + keep;
    }
    for (const [style, open, close = open] of wrappers) {
      if (!text.startsWith(open) || !text.endsWith(close)) continue;
      const inner = text.slice(open.length, -close.length);
      if (!inner.trim() || inner.includes(close)) continue;
      if (style === kind) return inner;
      const off = withoutStyle(inner, kind, depth + 1);
      return off === null ? null : open + off + close;
    }
    return null;
  }

  function inlineEdit(kind, text) {
    let open = inline[kind], close = kind === 'underline' ? '</u>' : open;
    if (kind === 'code') {
      const existing = /^(\x60+)(?!\x60)([\s\S]+?)\1$/.exec(text);
      if (existing && !existing[2].includes(existing[1])) {
        return { active: true, off: existing[2].replace(/^ (.*) $/, '$1') };
      }
      const width = (text.match(/\x60+/g) || []).reduce((n, run) => Math.max(n, run.length + 1), 1);
      open = close = '\x60'.repeat(width);
      if (/^\x60|\x60$/.test(text)) { open += ' '; close = ' ' + close; }
    } else {
      const off = withoutStyle(text, kind);
      if (off !== null) return { active: true, off };
      // A new asterisk pair would close on the first existing span.
      if ((kind === 'bold' || kind === 'italic') && text.includes(open) &&
          !/^\*{1,2}[^*]+\*{1,2}$/.test(text) && !text.includes('_')) {
        open = close = '_'.repeat(open.length);
      }
    }
    return { active: false, on: open + text + close };
  }

  function inlineParts(parts, kind, block, body, start, end, opts) {
    global.MF.visitTextLines(block, body, opts, (from, to) => {
      const left = Math.max(start, from), right = Math.min(end, to);
      if (left >= right) return;
      const selected = body.slice(left, right);
      const text = selected.trim();
      if (!text) return;
      const at = left + selected.indexOf(text);
      parts.push({ at, length: text.length, ...inlineEdit(kind, text) });
    });
  }

  function blockEdit(kind, b, body, number) {
    if (kind === 'quote') {
      const active = b.type === 'quote';
      return { active, on: '> ' + body.replace(/\n/g, '\n> '), off: body.replace(/^ {0,3}>[ \t]?/gm, '') };
    }
    if (kind === 'paragraph') {
      const off = b.type === 'quote' ? body.replace(/^ {0,3}>[ \t]?/gm, '') :
        b.type === 'list' ? body.split(/(\r?\n)/).map(s => s.replace(marker, '')).join('') : stripHeading(b, body);
      return { active: false, on: off };
    }
    if (b.type !== 'paragraph' && b.type !== 'heading') return null;
    const plain = stripHeading(b, body);
    if (/^h/.test(kind)) {
      const level = Number(kind[1]);
      return { active: b.level === level, off: plain, on: '#'.repeat(level) + ' ' + plain };
    }
    const prefix = kind === 'olist' ? number + '. ' : kind === 'tasklist' ? '- [ ] ' : '- ';
    return { active: false, on: prefix + plain.replace(/\n/g, '\n' + ' '.repeat(prefix.length)) };
  }

  function stripHeading(b, body) {
    if (b.type !== 'heading') return body;
    return heading.test(body) ? body.replace(heading, '').replace(/[ \t]+#+[ \t]*$/, '') :
      body.replace(/\r?\n {0,3}[=-]+[ \t]*$/, '');
  }

  Editor.prototype.formatSelection = function (kind) {
    const message = text => { this.ui.toast(text); return true; };
    if (this.ui.getMode() === 'source' || (!inline[kind] && !blockKinds.test(kind))) {
      return message('请在单个区块中使用此操作。');
    }
    const opts = this.ui.getRenderOpts();
    if ((kind === 'mark' && !opts.mark) || (kind === 'strike' && !opts.strike) ||
        (kind === 'underline' && !opts.html) || (kind === 'tasklist' && !opts.tasks)) {
      return message('请先在 Markdown 设置中启用对应语法。');
    }
    const bounds = selection(this);
    if (!bounds) return message('无法定位选区，请重新选择。');
    if (this.composing || (this.editing >= 0 && !this.closeSelectionEditor())) return true;
    const { start, end } = bounds;
    const first = this.doc.indexOfId(start.blockId), last = this.doc.indexOfId(end.blockId);
    if (first < 0 || last <= first) return message('选区已变化，请重新选择。');
    const records = [];
    let hasEdits = false, remove = true;
    let number = 1;
    for (let i = first; i <= last; i++) {
      const b = this.doc.getBlock(i), raw = this.doc.getBlockText(b);
      const parts = [];
      records.push({ raw, parts });
      if (b.empty || !/^(paragraph|heading|quote|list)$/.test(b.type)) continue;
      const body = raw.replace(/\r?\n$/, '');
      const left = i === first ? boundary(this, i, start.charOffset, true, body, opts, !inline[kind]) : 0;
      const right = i === last ? boundary(this, i, end.charOffset, false, body, opts, !inline[kind]) : body.length;
      if (left < 0 || right < 0) return message('选区边界位于复杂语法中，请调整选区。');
      if (left >= right) continue;
      if (inline[kind]) inlineParts(parts, kind, b, body, left, right, opts);
      else {
        const edit = blockEdit(kind, b, body, number);
        if (edit) number++;
        if (edit) parts.push({ at: 0, length: body.length, ...edit });
      }
      if (parts.length) hasEdits = true;
      if (remove && parts.some(part => !part.active)) remove = false;
    }
    if (!hasEdits) return message('选区中没有适用的文本段落。');
    let changed = false;
    const result = records.map(({ raw, parts }) => {
      let out = '', pos = 0;
      for (const edit of parts) {
        out += raw.slice(pos, edit.at);
        out += remove ? edit.off : edit.active ? raw.slice(edit.at, edit.at + edit.length) : edit.on;
        pos = edit.at + edit.length;
      }
      out += raw.slice(pos);
      if (out !== raw) changed = true;
      return out;
    }).join('');
    if (!changed) return true;
    const count = this.doc.blockCount();
    if (this.doc.mergeBlocks(first, last, result) < 0) return message('无法应用格式，原文已保留。');
    if (count === this.doc.blockCount()) {
      const a = { ...start, blockIdx: first, blockId: this.doc.getBlock(first).id };
      const z = { ...end, blockIdx: last, blockId: this.doc.getBlock(last).id };
      this._selAnchor = bounds.reversed ? z : a;
      this._docSel = { anchor: this._selAnchor, focus: bounds.reversed ? a : z };
      this.syncDocSelectionVisual();
    }
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
