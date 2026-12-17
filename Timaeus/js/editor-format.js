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

  // The inline parser sees unescaped pipes, while the document retains
  // their backslashes. Replace only cell contents, never a delimiter or padding.
  function tableParts(parts, kind, opts, lines, lineStart, nextSpan, start, end) {
    const width = MF.splitTableRow(lines[0]).cells.length;
    for (let row = 0; row < lines.length; row++) {
      if (row === 1) continue; // column alignment
      const line = lines[row], cells = MF.tableCellSpans(line);
      for (let col = 0; col < width; col++) {
        const span = nextSpan?.();
        if (nextSpan && (!span || start >= span.end || end <= span.start)) continue;
        if (!cells[col]) continue; // missing trailing columns render empty
        const [from, to] = cells[col], padded = line.slice(from, to);
        const raw = padded.trim();
        if (!raw) continue;
        const src = raw.replace(/\\\|/g, '|');
        const left = span ? Math.max(0, start - span.start) : 0;
        const right = span ? end - span.start : Infinity;
        const plan = MF.inlineStylePlan(src, kind, opts, left, right);
        if (span && plan.length !== span.end - span.start) return false;
        if (plan.skip) continue;
        const value = plan.build(plan.active);
        if (value === null) return false;
        const changed = value.replace(/\|/g, '\\|');
        const at = from + padded.indexOf(raw);
        // Removing a closing style must not turn the next pipe into an escape.
        if (changed.endsWith('\\') && line[at + raw.length] === '|') return false;
        parts.push({ at: lineStart(row) + at, length: raw.length, active: plan.active, on: changed, off: changed });
      }
    }
    return true;
  }

  function inlineParts(parts, kind, block, body, start, end, opts, editor, idx) {
    let spans = null, k = 0;
    if ((start || end !== Infinity) && /^(list|quote|table)$/.test(block.type)) {
      const root = editor.docBlockRoot(idx, opts);
      const elements = [...root.querySelectorAll('p.mf-p,.mf-h,.mf-table th,.mf-table td')].filter(el =>
        el.matches('th,td') || (!el.closest('table,.mf-html,.mf-fn-body') && !el.matches('p:has(> br:only-child)')));
      spans = editor.selectionSpans(root, elements);
    }
    const nextSpan = spans && (() => spans[k++]);
    let offset = 0, safe = true;
    MF.visitTextParagraphs(block, body, opts, ranges => {
      if (!ranges.length) return;
      const src = ranges.map(r => body.slice(r.start, r.end)).join('\n');
      if (spans) {
        const span = nextSpan();
        if (!span) { safe = false; return; }
        if (start >= span.end || end <= span.start) return;
        offset = span.start;
      }
      const plan = MF.inlineStylePlan(src, kind, opts, Math.max(0, start - offset), end - offset);
      if (spans && (start > offset || end < spans[k - 1].end) && plan.length !== spans[k - 1].end - offset) {
        safe = false;
        return;
      }
      offset += plan.length;
      if (plan.skip) return;
      const at = ranges[0].start, length = ranges[ranges.length - 1].end - at;
      const value = plan.build(plan.active);
      if (value === null) { safe = false; return; }
      const lines = value.split('\n');
      if (lines.length !== ranges.length) { safe = false; return; }
      const changed = lines.map((line, i) => (i ? body.slice(ranges[i - 1].end, ranges[i].start) : '') + line).join('');
      parts.push({at, length, active: plan.active, on: changed, off: changed});
    }, (lines, lineStart) => {
      if (!tableParts(parts, kind, opts, lines, lineStart, nextSpan, start, end)) safe = false;
    });
    return safe && (!spans || k === spans.length);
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

  function lengthOf(editor, root) {
    return editor.charOffsetAtPoint(root, root, root.childNodes.length);
  }

  // Only the endpoints need DOM measurements. Map direct list items or
  // quote children to the parser's line ranges, never to apparent markers.
  function selectedContainer(editor, i, b, body, left, right, opts) {
    if (!left && right === Infinity) return { body, block: b };
    const root = editor.docBlockRoot(i, opts);
    if (left >= lengthOf(editor, root)) return { empty: true };
    if (b.type !== 'list' && b.type !== 'quote') return { body, block: b };
    const lines = body.split(/\r?\n/);
    const eol = body.includes('\r\n') ? '\r\n' : '\n';
    const list = b.type === 'list';
    const host = root.querySelector(list ? '.mf-list' : '.mf-quote');
    if (!host) return null;
    let units;
    if (list) units = b.items.map(item => ({start:item.start - b.start, end:item.end - b.start}));
    else {
      const li = new MF.LineIndex(lines.map(line => line.replace(/^ {0,3}>[ \t]?/, '')).join('\n'));
      units = MF.scan(li, 0, li.count, [], 1, opts).filter(child => child.type !== 'blank');
    }
    const elements = Array.from(host.children).filter(el => !el.matches('p:has(> br:only-child)') || el.textContent);
    if (elements.length !== units.length) return null;
    const spans = editor.selectionSpans(root, elements);
    let first = -1, last = -1;
    for (let k = 0; k < units.length; k++) {
      const span = spans[k];
      if (!span) continue;
      if (right <= span.start) break;
      if (left < span.end) {
        if (first < 0) first = k;
        last = k;
      }
    }
    if (first < 0) return { empty: true };
    const start = first === 0 ? 0 : units[first].start;
    let end = last === units.length - 1 ? lines.length : units[last].end;
    while (end < lines.length && end > start && !lines[end - 1].trim()) end--;
    const before = lines.slice(0, start), after = lines.slice(end);
    if (!list && before.length && /^ {0,3}>[ \t]*$/.test(before.at(-1))) before.pop();
    if (!list && after.length && /^ {0,3}>[ \t]*$/.test(after[0])) after.shift();
    const prefix = before.length ? before.join(eol) + eol + (before.at(-1).trim() ? eol : '') : '';
    const suffix = after.length ? (after[0].trim() ? eol : '') + eol + after.join(eol) : '';
    const block = list ? { type: 'list', ordered:b.ordered, start: b.start + start, items: b.items.slice(first, last + 1) } : b;
    return { block, body: lines.slice(start, end).join(eol), prefix, suffix };
  }

  // A replacement can join a list immediately outside either end. Find
  // the new container from its source line and exclude the neighbouring items.
  function locateEdge(editor, line, from, opts) {
    const doc = editor.doc;
    let lo = 0, hi = doc.blockCount();
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (doc.sourceLineOf(mid) <= line) lo = mid;
      else hi = mid;
    }
    const b = doc.getBlock(lo);
    const local = line - doc.sourceLineOf(lo);
    if (b.type !== 'list' || (from ? !local : local >= b.end - b.start - 1)) return { idx: lo, extra: 0 };
    const root = editor.docBlockRoot(lo, opts);
    const list = root.querySelector('.mf-list');
    if (!list) return null;
    const spans = editor.selectionSpans(root, [...list.children]);
    const item = b.items.findIndex(it => it.start <= b.start + local && it.end > b.start + local);
    if (!spans[item]) return null;
    return { idx: lo, extra: from ? spans[item].start : lengthOf(editor, root) - spans[item].end };
  }

  // Keep the distances from the outside edges, including when several
  // paragraphs become one list, or a quote splits into separate blocks.
  function restoreSelection(editor, bounds, first, last, tail, opts, range) {
    const doc = editor.doc;
    function edge(idx, distance, step) {
      while (idx >= first && idx <= last) {
        const b = doc.getBlock(idx);
        if (!b) return null;
        if (!b.empty && b.type !== 'blank') {
          if (!distance) return { blockIdx: idx, blockId: b.id, charOffset: step > 0 ? 0 : Infinity };
          const len = lengthOf(editor, editor.docBlockRoot(idx, opts));
          if (distance < len || (distance === len && (step > 0 ? idx === last : idx === first))) {
            return { blockIdx: idx, blockId: b.id, charOffset: step > 0 ? distance : len - distance };
          }
          distance -= len;
        }
        idx += step;
      }
      return null;
    }
    let head = bounds.start.charOffset;
    if (range) {
      const left = locateEdge(editor, range.start, true, opts);
      const right = locateEdge(editor, range.end, false, opts);
      if (!left || !right) return;
      first = left.idx;
      last = right.idx;
      head += left.extra;
      tail += right.extra;
    }
    const a = edge(first, head, 1);
    const z = edge(last, tail, -1);
    if (!a || !z || a.blockIdx > z.blockIdx) return;
    editor._selAnchor = bounds.reversed ? z : a;
    editor._docSel = { anchor: editor._selAnchor, focus: bounds.reversed ? a : z };
    editor.syncDocSelectionVisual();
  }

  // Quote only the separators between affected paragraphs. Leading and
  // trailing blank lines, and gaps next to skipped objects, stay outside.
  function joinQuotedParagraphs(records) {
    let previous = -1;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (!record.parts.length) {
        if (record.type !== 'blank' && record.raw) previous = -1;
        continue;
      }
      if (previous >= 0) {
        for (let j = previous + 1; j < i; j++) {
          const gap = records[j];
          gap.raw = gap.raw.replace(/([ \t]*)(\r?\n)/g, (_, spaces, nl) =>
            (spaces ? '> ' + spaces : '>') + nl);
        }
      }
      previous = i;
    }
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
    if (b.type === 'list' && /^(list|olist|tasklist)$/.test(kind)) {
      const lines = body.split(/\r?\n/), eol = body.includes('\r\n') ? '\r\n' : '\n';
      let active = true;
      for (const item of b.items) {
        const i = item.start - b.start;
        const original = lines[i].slice(item.prefix);
        const task = opts.tasks !== false && /^\[([ xX])\][ \t]+/.exec(original);
        const prefix = kind === 'olist' ? number++ + '. ' :
          kind === 'tasklist' ? '- [' + (task ? task[1] : ' ') + '] ' : '- ';
        if (kind === 'tasklist' ? !task : task || !!b.ordered !== (kind === 'olist')) active = false;
        lines[i] = prefix + original.slice(task && kind === 'tasklist' ? task[0].length : 0);
        const indent = kind === 'tasklist' ? 2 : prefix.length;
        for (let n = i + 1; n < item.end - b.start && n < lines.length; n++) {
          if (lines[n].trim()) lines[n] = ' '.repeat(indent) + MF.dedent(lines[n], item.indent);
        }
      }
      return {active, on:lines.join(eol), off:unwrapList(b, body, opts)};
    }
    if (b.type !== 'paragraph' && b.type !== 'heading') return null;
    const plain = stripHeading(b, body);
    if (/^h/.test(kind)) {
      const level = Number(kind[1]);
      const prefix = '#'.repeat(level) + ' ';
      // Soft breaks belong to one paragraph. Respect explicit hard breaks as
      // separate heading lines, and keep the source's line ending convention.
      const on = prefix + plain.replace(/( {2,}|\\)?(\r?\n)[ \t]*/g, (all, hard, nl, at) =>
        hard ? nl + prefix : /[\u3400-\u9fff]/.test(plain[at - 1]) &&
          /[\u3400-\u9fff]/.test(plain[at + all.length]) ? '' : ' ');
      return { active: b.level === level, off: plain, on };
    }
    const prefix = kind === 'olist' ? number + '. ' : kind === 'tasklist' ? '- [ ] ' : '- ';
    return { active: false, on: prefix + plain.replace(/\n/g, '\n' + ' '.repeat(prefix.length)) };
  }

  function stripHeading(b, body) {
    if (b.type !== 'heading') return body;
    return heading.test(body) ? body.replace(heading, '').replace(/[ \t]+#+[ \t]*$/, '') :
      body.replace(/\r?\n {0,3}[=-]+[ \t]*$/, '');
  }

  function codeSelection(editor, bounds, first, last, opts, message) {
    const doc = editor.doc;
    const rawAt = i => doc.getBlockText(doc.getBlock(i));
    const length = i => lengthOf(editor, editor.docBlockRoot(i, opts));
    const empty = i => doc.getBlock(i).empty || doc.getBlock(i).type === 'blank';
    let left = bounds.start.charOffset, right = bounds.end.charOffset;
    if (left && left >= length(first)) {
      do { first++; } while (first <= last && empty(first));
      left = 0;
    }
    if (!right) {
      do { last--; } while (last >= first && empty(last));
    }
    if (first > last) return message('请先选择要转换的内容。');
    if (!right || (right !== Infinity && right >= length(last))) right = Infinity;
    function cut(i, pos) {
      if (doc.getBlock(i).type !== 'paragraph') return -1;
      const raw = rawAt(i), normalized = raw.replace(/\r\n/g, '\n').replace(/\n$/, '');
      const lines = normalized.split('\n');
      const prose = lines.map(line => line.replace(/^ +/, ''));
      const point = MF.inlineSourcePoint(prose.join('\n'), pos, opts, length(i));
      if (point < 0) return -1;
      let rawOffset = point, before = 0;
      for (let n = 0; n < lines.length && before <= point; n++) {
        rawOffset += lines[n].length - prose[n].length;
        before += prose[n].length + 1;
      }
      return Editor.sourceSliceOffset(raw, rawOffset);
    }
    const endText = rawAt(last);
    const tail = endText.match(/\r?\n$/)?.[0] || '';
    const from = left ? cut(first, left) : 0;
    const to = right === Infinity ? endText.length - tail.length : cut(last, right);
    if (from < 0 || to < 0 || (first === last && from >= to)) {
      return message('请完整选择首尾的链接、格式或容器，再转为代码块。');
    }
    const chunks = [];
    for (let i = first; i <= last; i++) {
      const raw = rawAt(i);
      chunks.push(raw.slice(i === first ? from : 0, i === last ? to : raw.length));
    }
    const content = chunks.join('');
    const nl = content.match(/\r?\n/)?.[0] || tail || '\n';
    const fenced = Editor._internal.buildCodeRaw(null, content, '', nl);
    const prefix = rawAt(first).slice(0, from);
    const suffix = endText.slice(to, endText.length - tail.length);
    const result = (prefix ? prefix + nl + nl : '') + fenced + (suffix ? nl + nl + suffix : '') + tail;
    const parsed = MF.lex(result, opts);
    const fence = parsed.blocks.find(b => b.type === 'code' && b.closed && !b.indented);
    if (!fence || MF.blockText(parsed.li, fence).replace(/\r?\n$/, '') !== fenced ||
        (prefix && parsed.blocks[0].type !== 'paragraph') ||
        (suffix && parsed.blocks.filter(b => b.type !== 'blank').at(-1)?.type !== 'paragraph')) {
      return message('转换会影响选区外的段落，已保留原文。');
    }
    const idx = doc.mergeBlocks(first, last, result);
    if (idx < 0) return message('无法生成代码块，已保留原文。');
    const codeIdx = first + parsed.blocks.indexOf(fence);
    const b = doc.getBlock(codeIdx);
    if (b?.type === 'code') {
      editor.viewport.scrollToIndex(codeIdx, 'nearest');
      editor.enter(codeIdx);
    }
    return true;
  }

  Editor.prototype.formatSelection = function (kind) {
    const message = text => { this.ui.toast(text); return true; };
    if (this.ui.getMode() === 'source' || (kind !== 'codeblock' && !inline[kind] && !blockKinds.test(kind))) {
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
    if (first < 0 || last < first) return message('选区已变化，请重新选择。');
    if (kind === 'codeblock') return codeSelection(this, bounds, first, last, opts, message);
    const records = [];
    let hasEdits = false, remove = true;
    let number = 1;
    for (let i = first; i <= last; i++) {
      const b = this.doc.getBlock(i), raw = this.doc.getBlockText(b);
      const parts = [];
      records.push({ raw, parts, type: b.type });
      if (b.empty || (!/^(paragraph|heading|quote|list)$/.test(b.type) && !(b.type === 'table' && inline[kind]))) continue;
      const body = raw.replace(/\r?\n$/, '');
      const left = i === first ? start.charOffset : 0;
      const right = i === last ? end.charOffset : Infinity;
      if (right === 0 || left === Infinity) continue;
      if (inline[kind]) {
        let ok;
        try { ok = inlineParts(parts, kind, b, body, left, right, opts, this, i); }
        catch (err) {
          if (!(err instanceof RangeError)) throw err;
          return message('选区语法嵌套过深，已保留原文。');
        }
        if (!ok) {
          return message('该选区包含无法安全转换的语法，已保留原文。');
        }
      } else {
        const scope = selectedContainer(this, i, b, body, left, right, opts);
        if (!scope) return message('无法可靠定位所选段落，已保留原文。');
        if (scope.empty) continue;
        const { block, body: selected, prefix = '', suffix = '' } = scope;
        const edit = blockEdit(kind, block, selected, number, opts);
        if (edit) {
          number += block.type === 'list' ? block.items.length : 1;
          parts.push({ at: 0, length: body.length, active: edit.active,
            on: prefix + edit.on + suffix, off: prefix + edit.off + suffix });
        }
      }
      if (parts.length) hasEdits = true;
      if (remove && parts.some(part => !part.active)) remove = false;
    }
    if (!hasEdits) return message('选区中没有适用的文本段落。');
    let changed = false;
    let unsafe = false;
    if (kind === 'quote' && !remove) joinQuotedParagraphs(records);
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
    const tail = end.charOffset === Infinity ? 0 :
      Math.max(0, lengthOf(this, this.docBlockRoot(last, opts)) - end.charOffset);
    let range;
    if (!inline[kind] && this.doc.sourceLineOf) {
      const base = this.doc.sourceLineOf(first);
      range = { start: base, end: base + (result.match(/\n/g) || []).length - Number(result.endsWith('\n')) };
    }
    if (this.doc.mergeBlocks(first, last, result) < 0) return message('无法应用格式，原文已保留。');
    restoreSelection(this, bounds, first, last + this.doc.blockCount() - count, tail, opts, range);
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
