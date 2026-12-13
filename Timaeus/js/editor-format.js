/* Cross-block formatting uses logical selection endpoints, including unmounted
 * blocks. Build one Markdown replacement before touching the document. */
(function (global) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) require('./format-inline.js');
  const MF = global.MF, Editor = MF.Editor;
  const inline = { bold: '**', italic: '*', underline: '<u>', strike: '~~', mark: '==', code: '\x60' };
  const blockKinds = /^(quote|paragraph|h[1-6]|list|olist|tasklist)$/;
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

  function inlineParts(parts, kind, block, body, start, end, opts) {
    let offset = 0, safe = true;
    MF.visitTextParagraphs(block, body, opts, ranges => {
      if (!ranges.length) return;
      const src = ranges.map(r => body.slice(r.start, r.end)).join('\n');
      const plan = MF.inlineStylePlan(src, kind, opts, Math.max(0, start - offset), end - offset);
      offset += plan.length;
      if (plan.skip) return;
      const at = ranges[0].start, length = ranges[ranges.length - 1].end - at;
      const value = plan.build(plan.active);
      if (value === null) { safe = false; return; }
      const lines = value.split('\n');
      if (lines.length !== ranges.length) { safe = false; return; }
      const changed = lines.map((line, i) => (i ? body.slice(ranges[i - 1].end, ranges[i].start) : '') + line).join('');
      parts.push({at, length, active: plan.active, on: changed, off: changed});
    });
    return safe;
  }

  // Strip actual list prefixes only. Dedent continuation lines by the
  // container width, leaving code, quoted text and nested markers intact.
  function unwrapList(b, body, opts) {
    const lines = body.split(/\r?\n/);
    const eol = body.includes('\r\n') ? '\r\n' : '\n';
    const out = [];
    for (const item of b.items) {
      const group = lines.slice(item.start - b.start, item.end - b.start);
      group[0] = group[0].slice(item.prefix);
      if (opts.tasks !== false) group[0] = group[0].replace(/^ {0,3}\[[ xX]\][ \t]+/, '');
      for (let i = 1; i < group.length; i++) group[i] = MF.dedent(group[i], item.indent);
      if (out.length && out[out.length - 1].trim()) out.push('');
      for (const line of group) out.push(line);
    }
    return out.join(eol);
  }

  function blockEdit(kind, b, body, number, opts) {
    if (kind === 'quote') {
      const active = b.type === 'quote';
      return { active, on: '> ' + body.replace(/\n/g, '\n> '), off: body.replace(/^ {0,3}>[ \t]?/gm, '') };
    }
    if (kind === 'paragraph') {
      const off = b.type === 'quote' ? body.replace(/^ {0,3}>[ \t]?/gm, '') :
        b.type === 'list' ? unwrapList(b, body, opts) : stripHeading(b, body);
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
    const opts = { ...this.ui.getRenderOpts(), katex: false };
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
      records.push({ raw, parts, type: b.type });
      if (b.empty || !/^(paragraph|heading|quote|list)$/.test(b.type)) continue;
      const body = raw.replace(/\r?\n$/, '');
      const left = i === first ? start.charOffset : 0;
      const right = i === last ? end.charOffset : Infinity;
      if (right === 0 || left === Infinity) continue;
      if (inline[kind]) {
        let ok;
        try { ok = inlineParts(parts, kind, b, body, left, right, opts); }
        catch (err) {
          if (!(err instanceof RangeError)) throw err;
          return message('选区语法嵌套过深，已保留原文。');
        }
        if (!ok) {
          return message('该选区包含无法安全转换的语法，已保留原文。');
        }
      } else {
        if (left > 0) {
          const root = this.docBlockRoot(i, opts);
          if (left >= this.charOffsetAtPoint(root, root, root.childNodes.length)) continue;
        }
        const edit = blockEdit(kind, b, body, number, opts);
        if (edit) number++;
        if (edit) parts.push({ at: 0, length: body.length, ...edit });
      }
      if (parts.length) hasEdits = true;
      if (remove && parts.some(part => !part.active)) remove = false;
    }
    if (!hasEdits) return message('选区中没有适用的文本段落。');
    let changed = false;
    let unsafe = false;
    const result = records.map(({ raw, parts, type }) => {
      let out = '', pos = 0;
      for (const edit of parts) {
        out += raw.slice(pos, edit.at);
        out += remove ? edit.off : edit.active ? raw.slice(edit.at, edit.at + edit.length) : edit.on;
        pos = edit.at + edit.length;
      }
      out += raw.slice(pos);
      if (out !== raw) {
        changed = true;
        if (inline[kind]) {
          const li = new MF.LineIndex(out.replace(/\r?\n$/, ''));
          const parsed = MF.scan(li, 0, li.count, [], 1, opts);
          if (parsed.length !== 1 || parsed[0].type !== type) unsafe = true;
        }
      }
      return out;
    }).join('');
    if (unsafe) return message('此次格式可能改变段落结构，已保留原文。');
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
