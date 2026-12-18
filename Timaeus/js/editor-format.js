/* Formatting commands for one active view, cross-block selections and raw fields. */
(function (global) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) require('./format-inline.js');
  const MF = global.MF, Editor = MF.Editor;
  const inline = MF.inline.formats;
  const {STRUCTURAL_HISTORY,tableSelection} = MF.editSession;
  const {RICH_BLOCK_TAG_RE,restoreSelectionPoints,wrapInlineRunsInParagraphs} = MF.editContent;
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
    if ((start || end !== Infinity) && /^(list|quote|footnote|table)$/.test(block.type)) {
      const root = editor.docBlockRoot(idx, opts);
      const elements = [...root.querySelectorAll('p.mf-p,.mf-h,.mf-table th,.mf-table td')].filter(el =>
        el.matches('th,td') || (!el.closest('table,.mf-html') && !el.matches('p:has(> br:only-child)')));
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
      const {lines:group,task} = MF.containers.parse(b,lines,opts,item);
      if (task) group[task.line] = group[task.line].slice(task.marker.length);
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
      units = MF.parseQuote(lines, opts).blocks.filter(child => child.type !== 'blank');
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
    editor.showSelection(a,z,bounds.reversed);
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
      return MF.blockSyntax.sourceSliceOffset(raw, rawOffset);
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
    const fenced = MF.blockSyntax.buildCodeRaw(null, content, '', nl);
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
    editor.transact({first,last,raw:result,bounds}, () => {
      const codeIdx = first + parsed.blocks.indexOf(fence);
      if (doc.getBlock(codeIdx)?.type === 'code') {
        editor.viewport.scrollToIndex(codeIdx, 'nearest');
        editor.enter(codeIdx);
      }
    });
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
      if (b.empty || (!/^(paragraph|heading|quote|list)$/.test(b.type) && !(inline[kind] && /^(footnote|table)$/.test(b.type)))) continue;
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
    this.transact({first,last,raw:result,bounds}, () =>
      restoreSelection(this,bounds,first,last + this.doc.blockCount() - count,tail,opts,range));
    return true;
  };

  Editor.prototype.exec = function (command, value) {
    // Structural callers record the finished operation after any synchronous
    // input event from execCommand and the caller's follow-up DOM changes.
    var wasExecuting = this._executingRichCommand;
    this._executingRichCommand = this.rich;
    try {
      document.execCommand('styleWithCSS', false, false);
      return document.execCommand(command, false, value);
    } finally {
      this._executingRichCommand = wasExecuting;
    }
  };

  Editor.prototype.insertInline = function (range, tag, className, plainText) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    var collapsed = range.collapsed;
    if (collapsed) {
      el.textContent = '\u200b';
      range.insertNode(el);
      range = document.createRange();
      range.setStart(el.firstChild, 1); range.collapse(true);
    } else {
      var text = range.toString();
      var contents = range.extractContents();
      if (plainText) el.textContent = text;
      else el.appendChild(contents);
      range.insertNode(el);
      range = document.createRange();
      range.selectNodeContents(el);
    }
    var sel = global.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    return el;
  };

  Editor.prototype.tableHtml = function (text) {
    var lines = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    var rows = [];
    if (lines.length > 1 && /[|\t,]/.test(text)) {
      for (var i = 0; i < lines.length; i++) rows.push(lines[i].split(/\||\t|,/).map(function (c) { return c.trim(); }));
    } else {
      rows = [[text.trim() || '列 1', '列 2'], ['', '']];
    }
    var cols = 1;
    for (var r = 0; r < rows.length; r++) cols = Math.max(cols, rows[r].length);
    var html = '<div class="mf-table-wrap"><table class="mf-table"><thead><tr>';
    for (var c = 0; c < cols; c++) html += '<th>' + MF.escapeHtml(rows[0][c] || '') + '</th>';
    html += '</tr></thead><tbody>';
    if (rows.length === 1) rows.push(new Array(cols + 1).join(',').split(',').map(function () { return ''; }));
    for (var r2 = 1; r2 < rows.length; r2++) {
      html += '<tr>';
      for (var c2 = 0; c2 < cols; c2++) html += '<td>' + MF.escapeHtml(rows[r2][c2] || '') + '</td>';
      html += '</tr>';
    }
    return html + '</tbody></table></div><p><br></p>';
  };

  Editor.prototype.listSelection = function (view, range, ordered, asTask) {
    var anchor = range.commonAncestorContainer;
    var anchorEl = anchor.nodeType === 1 ? anchor : anchor.parentElement;
    var existingLi = anchorEl && anchorEl.closest('li');
    var sel = global.getSelection();
    var savedSel = sel && sel.rangeCount && view.contains(sel.anchorNode) && view.contains(sel.focusNode)
      ? { aNode: sel.anchorNode, aOff: sel.anchorOffset, fNode: sel.focusNode, fOff: sel.focusOffset } : null;
    if (existingLi || anchorEl?.matches('ul,ol')) {
      return this.convertListItems(view,asTask ? 'tasklist' : ordered ? 'olist' : 'list');
    }
    var blocks = Array.prototype.filter.call(view.children, function (el) {
      return /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(el.tagName) && range.intersectsNode(el);
    });
    if (!blocks.length) {
      var block = anchorEl && anchorEl.closest('p,h1,h2,h3,h4,h5,h6,div,blockquote,pre');
      if (block && block !== view) blocks = [block];
    }
    if (!blocks.length) return;
    var list = document.createElement(ordered ? 'ol' : 'ul');
    list.className = 'mf-list mf-tight';
    blocks[0].parentNode.insertBefore(list, blocks[0]);
    for (var i = 0; i < blocks.length; i++) {
      var item = document.createElement('li');
      item.className = asTask ? 'mf-li mf-li-task' : 'mf-li';
      if (asTask) {
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'mf-task'; cb.setAttribute('data-task', '1');
        item.appendChild(cb);
      }
      var pWrap = document.createElement('p');
      pWrap.className = 'mf-p';
      while (blocks[i].firstChild) pWrap.appendChild(blocks[i].firstChild);
      if (!pWrap.firstChild) pWrap.appendChild(document.createElement('br'));
      item.appendChild(pWrap);
      list.appendChild(item);
      blocks[i].remove();
    }
    if (!savedSel || !sel || !view.contains(savedSel.aNode) || !view.contains(savedSel.fNode)) {
      this.placeCaret(view, false);
    } else {
      try { restoreSelectionPoints(sel, savedSel.aNode, savedSel.aOff, savedSel.fNode, savedSel.fOff); }
      catch (_) { this.placeCaret(view, false); }
    }
  };

  Editor.prototype.normalizeRichView = function (view) {
    var i;
    var headings = view.querySelectorAll('h1,h2,h3,h4,h5,h6');
    for (i = 0; i < headings.length; i++) {
      var hEl = headings[i];
      hEl.className = 'mf-h mf-h' + hEl.tagName.slice(1) +
        (hEl.classList.contains('mf-has-markers') ? ' mf-has-markers' : '') +
        (hEl.classList.contains('mf-inline-context') ? ' mf-inline-context' : '') +
        (hEl.classList.contains('mf-h-empty') ? ' mf-h-empty' : '');
    }
    var paragraphs = view.querySelectorAll('p');
    for (i = 0; i < paragraphs.length; i++) paragraphs[i].classList.add('mf-p');
    var lists = view.querySelectorAll('ul,ol');
    for (i = 0; i < lists.length; i++) lists[i].classList.add('mf-list');
    var items = view.querySelectorAll('li');
    for (i = 0; i < items.length; i++) {
      items[i].classList.add('mf-li');
      if (items[i].querySelector(':scope > .mf-task')) items[i].classList.add('mf-li-task');
    }
    var quotes = view.querySelectorAll('blockquote');
    for (i = 0; i < quotes.length; i++) {
      quotes[i].classList.add('mf-quote');
      wrapInlineRunsInParagraphs(quotes[i]);
    }
    var pres = view.querySelectorAll('pre');
    for (i = 0; i < pres.length; i++) pres[i].classList.add('mf-pre');
    var links = view.querySelectorAll('a[href]');
    for (i = 0; i < links.length; i++) if (!links[i].classList.contains('mf-fn-back') && !links[i].closest('.mf-fnref')) links[i].classList.add('mf-link');
    if (view.contentEditable === 'true') {
      this.prepareFootnoteRefs(view);
      if (this.prepareComments) this.prepareComments(view);
    }
    var tables = view.querySelectorAll('table');
    for (i = 0; i < tables.length; i++) {
      tables[i].classList.add('mf-table');
      if (!tables[i].parentElement.classList.contains('mf-table-wrap')) {
        var wrap = document.createElement('div');
        wrap.className = 'mf-table-wrap';
        tables[i].parentElement.replaceChild(wrap, tables[i]);
        wrap.appendChild(tables[i]);
      }
    }
    if (tables.length) this.prepareTableTools(view);
  };

  Editor.prototype.setLinkUrl = function (anchor, url) {
    if (anchor.hasAttribute('data-mf-ref') && url === this.linkUrl(anchor)) return;
    anchor.removeAttribute('data-mf-ref');
    anchor.removeAttribute('data-mf-ref-style');
    anchor.removeAttribute('data-mf-ref-original');
    anchor.href = url;
    anchor.setAttribute('data-mf-url', url);
    var id = anchor.getAttribute('data-mf-inline-id');
    if (id) {
      var view = anchor.closest('.mf-view');
      var target = view && view.querySelector('.mf-delimiter-url[data-mf-for="' + id + '"]');
      if (target) target.textContent = url;
    }
  };

  Editor.prototype.stripDelimitersPreservingSelection = function (view) {
    if (!view) return null;
    var hasLive = (this._inlineMarkerGroups && this._inlineMarkerGroups.length > 0) ||
      !!view.querySelector('.mf-delimiter');
    var sel = global.getSelection();
    if (!hasLive) return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var savedCaret = this.captureRichCaret ? this.captureRichCaret(view) : null;
    if (savedCaret && savedCaret.kind === 'delimiter') {
      savedCaret = { kind: 'range', anchor: savedCaret.anchor, focus: savedCaret.focus };
    }
    this.updateInlineMarkers(null, []);
    var stray = view.querySelectorAll('.mf-delimiter');
    for (var s = 0; s < stray.length; s++) stray[s].remove();
    var markedEls = view.querySelectorAll('.mf-has-markers, .mf-inline-context');
    for (var m = 0; m < markedEls.length; m++) {
      markedEls[m].classList.remove('mf-has-markers', 'mf-inline-context');
    }
    if (savedCaret && this.restoreRichCaret) {
      this.restoreRichCaret(view, savedCaret);
    }
    sel = global.getSelection();
    return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  };

  Editor.prototype.applyHeadingFormat = function (view, range, kind) {
    var desiredTag = kind === 'paragraph' ? 'P' : kind.toUpperCase();
    var startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var endEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var startBlock = startEl && startEl.closest ? startEl.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre') : null;
    var endBlock = endEl && endEl.closest ? endEl.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre') : null;
    if (!startBlock || !view.contains(startBlock) || !/^(P|H[1-6])$/.test(startBlock.tagName) ||
        (endBlock && endBlock !== startBlock && !/^(P|H[1-6])$/.test(endBlock.tagName))) {
      var hCur = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
      var sameH = kind !== 'paragraph' && hCur && hCur.closest ? hCur.closest(kind) : null;
      this.exec('formatBlock', sameH ? '<p>' : (kind === 'paragraph' ? '<p>' : '<' + kind + '>'));
      return;
    }
    var targets = [];
    if (startBlock === endBlock || !endBlock) {
      targets.push(startBlock);
    } else {
      var parent = startBlock.parentNode;
      if (parent && endBlock.parentNode === parent) {
        var cur = startBlock;
        while (cur) {
          if (cur.nodeType === 1 && /^(P|H[1-6])$/.test(cur.tagName)) targets.push(cur);
          if (cur === endBlock) break;
          cur = cur.nextSibling;
        }
      } else {
        targets.push(startBlock);
      }
    }
    if (!targets.length) return;
    if (desiredTag !== 'P' && targets.every(function (el) { return el.tagName === desiredTag; })) {
      desiredTag = 'P';
    }
    var savedCaret = this.captureRichCaret ? this.captureRichCaret(view) : null;
    for (var i = 0; i < targets.length; i++) {
      var blk = targets[i];
      if (blk.tagName === desiredTag) continue;
      var nextEl = document.createElement(desiredTag.toLowerCase());
      nextEl.className = desiredTag === 'P' ? 'mf-p' : ('mf-h mf-' + desiredTag.toLowerCase());
      while (blk.firstChild) nextEl.appendChild(blk.firstChild);
      if (desiredTag !== 'P') {
        var emptyBody = !MF.editContent.hasContent(nextEl);
        if (emptyBody) {
          nextEl.classList.add('mf-h-empty');
          nextEl.setAttribute('data-mf-empty-hashes', new Array(+desiredTag.slice(1) + 1).join('#'));
        }
      }
      blk.parentNode.replaceChild(nextEl, blk);
    }
    if (savedCaret && this.restoreRichCaret) {
      this.restoreRichCaret(view, savedCaret);
    }
  };

  // Chromium's insertHTML splits a paragraph around an image styled as
  // display:block. Insert the inline Markdown object at the actual range.
  function insertObject(range,node) {
    range.deleteContents();
    range.insertNode(node);
    const after = document.createTextNode('\u200b');
    node.after(after);
    global.getSelection().collapse(after,1);
  }

  Editor.prototype.insertImage = function (request,alt = '图片',range) {
    const view = this.rich && this.activeView();
    if (!view) return false;
    if (!range) {
      view.focus({preventScroll:true});
      range = this.ensureViewSelection(view);
    }
    if (!range || !view.contains(range.commonAncestorContainer)) return false;
    return formatObject(this,view,range,request,(src,clean) => {
      const box = document.createElement('span');
      box.innerHTML = MF.inline.renderImage(alt,src,null,this.ui.getRenderOpts());
      insertObject(clean,box.firstElementChild);
    });
  };

  const mathPrompt = (title,value) => ({title,value,
    message:'输入 LaTeX 公式（无需输入外侧 $）',placeholder:'例如 E = mc^2'});

  Editor.prototype.editInlineMath = async function (node) {
    const idx = this.blockIndexFrom(node);
    if (idx < 0) return;
    if (idx !== this.editing) this.enter(idx);
    const view = this.activeView(), version = this.editVersion();
    if (!view?.contains(node)) return;
    const current = MF.editContent.extractMathTex(node);
    const answer = await this.ui.promptInput(mathPrompt('编辑行内公式',current.trim()));
    if (answer == null || !this.isCurrentEdit(version) || !view.contains(node) || this.activeView() !== view) return;
    this.syncRichHistoryCaret(view);
    const tex = answer.trim();
    if (tex) node.replaceWith(MF.editContent.inlineMathNode(tex,this.ui.getRenderOpts()));
    else node.remove();
    this.markChanged(STRUCTURAL_HISTORY);
    view.focus({preventScroll:true});
  };

  // Both synchronous commands and dialogs target the original view and
  // draft. Never restore a range into a different document or later edit.
  function formatObject(editor,view,range,request,apply) {
    const version = editor.editVersion(), saved = range.cloneRange();
    const finish = value => {
      if (value == null || !editor.isCurrentEdit(version) || !view.isConnected ||
          editor.activeView() !== view || !view.contains(saved.commonAncestorContainer)) return;
      view.focus({preventScroll:true});
      if (!editor.restoreRange(view,saved)) return;
      editor.syncRichHistoryCaret(view);
      const clean = editor.stripDelimitersPreservingSelection(view);
      if (!clean || !view.contains(clean.commonAncestorContainer) || apply(value,clean) === false) return;
      editor.normalizeRichView(view);
      editor.markChanged(STRUCTURAL_HISTORY);
      editor.updateContext();
    };
    const result = typeof request === 'string' ? request : editor.ui.promptInput(request);
    if (result?.then) result.then(finish);
    else finish(result);
    return true;
  }

  Editor.prototype.applyFormat = function (kind) {
    if (!this.FORMAT_ACTION.test(kind) || this.composing) return false;
    var selectionIdx = this.selectionIndex();
    const selectedRange = selectionIdx >= 0 && this.currentRange();
    const info = selectedRange && this.inspectRange(selectedRange,true);
    const state = {inTable: selectionIdx >= 0 && !!(info?.cell || info?.crossCell ||
        tableSelection(this,global.getSelection(),selectionIdx)), crossCell: info?.crossCell,
      sourceLocked: info?.sourceLocked, inPre: info?.inPre,
      rawWidget: this.editing >= 0 && !this.rich && selectionIdx === -1 &&
        /^(code|math)$/.test(this.doc.getBlock(this.editing)?.type)};
    const reason = this.formatReason(kind,state,this.ui.getRenderOpts());
    if (reason) { this.ui.toast(reason); return false; }
    if (selectionIdx === -2) return this.formatSelection(kind);
    if (info?.objects && inline[kind]) return this.formatSelection(kind);
    if (info?.objects && /^(comment|link|image|mathinline|footnote)$/.test(kind)) {
      this.ui.toast('请先选择不包含其他对象的正文。');
      return false;
    }
    if (selectedRange && !selectedRange.collapsed) {
      const range = selectedRange;
      const node = range?.commonAncestorContainer;
      const host = node?.nodeType === 1 ? node : node?.parentElement;
      // Extracting one DOM Range across cells also extracts rows and cells.
      if (host && !host.closest('td,th') && (host.closest('table.mf-table') ||
          Array.from(host.querySelectorAll('table.mf-table')).some(t => range.intersectsNode(t)))) {
        return this.formatSelection(kind);
      }
    }
    const rangeHost = selectedRange?.commonAncestorContainer;
    const listScope = /^(list|olist|tasklist)$/.test(kind) && rangeHost &&
      (rangeHost.nodeType === 1 ? rangeHost : rangeHost.parentElement)?.closest('ul,ol');
    if (!listScope && selectedRange && !selectedRange.collapsed && this.ui.getMode() !== 'source') {
      const type = this.doc.getBlock(selectionIdx).type;
      if ((inline[kind] && type === 'footnote') || (/^(quote|list)$/.test(type) &&
          (inline[kind] || /^(quote|paragraph|list|olist|tasklist|codeblock)$/.test(kind)))) return this.formatSelection(kind);
    }
    var range = selectedRange || null;
    var idx = selectionIdx >= 0 ? selectionIdx : this.editing;
    if (idx < 0 && this.lastIndex >= 0 && this.doc.getBlock(this.lastIndex)) idx = this.lastIndex;
    if (idx < 0) return false;
    if (idx !== this.editing) {
      const target = this.doc.getBlock(idx);
      if (!target) return false;
      this.enter(idx, { range: range });
      if (this.editing < 0 || this.doc.getBlock(this.editing)?.id !== target.id) return false;
      idx = this.editing;
    }
    if (!this.rich) return this.applyRawFormat(kind);

    var view = this.activeView();
    if (!view) return false;
    range = this.ensureViewSelection(view);
    if (!range) return false;
    var sElC = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    var eElC = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    var sProtected = sElC && sElC.closest ? sElC.closest('.mf-comment, .mf-inline-html-raw, .mf-delimiter, .mf-raw-delim') : null;
    var eProtected = eElC && eElC.closest ? eElC.closest('.mf-comment, .mf-inline-html-raw, .mf-delimiter, .mf-raw-delim') : null;
    var isHeadingCmd = kind === 'paragraph' || /^h[1-6]$/.test(kind);
    var sHeadingDelim = sElC && sElC.closest ? sElC.closest('.mf-delimiter-heading') : null;
    var eHeadingDelim = eElC && eElC.closest ? eElC.closest('.mf-delimiter-heading') : null;
    if (isHeadingCmd && (sHeadingDelim || eHeadingDelim) &&
        (!sProtected || sProtected === sHeadingDelim) && (!eProtected || eProtected === eHeadingDelim)) {
      var delimHeading = (sHeadingDelim || eHeadingDelim).closest('h1,h2,h3,h4,h5,h6');
      if (delimHeading && view.contains(delimHeading)) {
        this.placeCaret(delimHeading, true);
        range = this.ensureViewSelection(view);
        if (!range) return false;
        sProtected = null;
        eProtected = null;
      }
    }
    if (sProtected || eProtected) return false;
    this.syncRichHistoryCaret(view);
    if (kind !== 'link' && kind !== 'image') {
      range = this.stripDelimitersPreservingSelection(view) || range;
    }
    var selected = range.toString();
    var collapsed = range.collapsed;
    var blockChange = true;
    var structuralChange = false;

    switch (kind) {
      case 'bold': this.exec('bold'); blockChange = !collapsed; break;
      case 'italic': this.exec('italic'); blockChange = !collapsed; break;
      case 'underline': if (collapsed) { this.exec('underline'); blockChange = false; } else this.insertInline(range, 'u', '', false); break;
      case 'strike': this.exec('strikeThrough'); blockChange = !collapsed; break;
      case 'code': {
        var codeHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingCode = codeHost && codeHost.closest ? codeHost.closest('code.mf-code') : null;
        if (existingCode) {
          var txtNode = document.createTextNode(existingCode.textContent);
          existingCode.replaceWith(txtNode);
          var cr = document.createRange(); cr.selectNodeContents(txtNode);
          var cs = global.getSelection(); cs.removeAllRanges(); cs.addRange(cr);
        } else {
          this.insertInline(range, 'code', 'mf-code', true);
        }
        break;
      }
      case 'mark': {
        var markHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingMark = markHost && markHost.closest ? markHost.closest('mark') : null;
        if (existingMark) {
          var frag = document.createDocumentFragment();
          while (existingMark.firstChild) frag.appendChild(existingMark.firstChild);
          existingMark.replaceWith(frag);
        } else {
          this.insertInline(range, 'mark', '', false);
        }
        break;
      }
      case 'link': {
        var anchorNode = range.commonAncestorContainer;
        var anchorEl = anchorNode.nodeType === 1 ? anchorNode : anchorNode.parentElement;
        var existing = anchorEl && anchorEl.closest ? anchorEl.closest('a') : null;
        return formatObject(this,view,range,{
          title:existing ? '编辑超链接' : '插入超链接',
          message:'请输入链接地址（支持 https://、mailto: 或本地相对路径）',
          value:existing ? this.linkUrl(existing) : 'https://',placeholder:'https://example.com'
        },(url,clean) => {
          if (existing && view.contains(existing)) {
            this.setLinkUrl(existing,url);
            global.getSelection().selectAllChildren(existing);
          } else if (collapsed) {
            const a = this.insertInline(clean,'a','mf-link',true);
            this.setLinkUrl(a,url);
            a.textContent = url;
            clean.setStartAfter(a);
            global.getSelection().collapse(clean.startContainer,clean.startOffset);
          } else this.exec('createLink',url);
        });
      }
      case 'footnote': {
        var fnHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingFn = fnHost && fnHost.closest ? fnHost.closest('.mf-fnref') : null;
        if (existingFn && view.contains(existingFn)) {
          this.focusFootnoteRef(existingFn, { selectAll: true });
          return true;
        }
        var initialFnId = '';
        if (!collapsed) {
          initialFnId = selected.trim().replace(/^\[\^?/, '').replace(/\]$/, '').replace(/[\s\]]+/g, '');
          range.deleteContents();
        }
        var newFn = this.createFootnoteRefEl(initialFnId);
        range.insertNode(newFn);
        if (!newFn.nextSibling || newFn.nextSibling.nodeType !== 3 || !newFn.nextSibling.nodeValue) {
          newFn.parentNode.insertBefore(document.createTextNode('\u200b'), newFn.nextSibling);
        }
        this.normalizeRichView(view);
        this.markChanged();
        this.focusFootnoteRef(newFn, { atEnd: true });
        return true;
      }
      case 'paragraph':
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
        this.applyHeadingFormat(view, range, kind);
        structuralChange = true;
        break;
      case 'list': this.listSelection(view, range, false, false); structuralChange = true; break;
      case 'olist': this.listSelection(view, range, true, false); structuralChange = true; break;
      case 'tasklist': {
        if (this.ui.getSettings().tasks === false) {
          this.ui.toast('请先在 Markdown 设置中启用任务列表语法。');
          return true;
        }
        this.listSelection(view, range, false, true);
        structuralChange = true;
        break;
      }
      case 'indent':
      case 'outdent': {
        var isOutdent = kind === 'outdent';
        var indRes = this.indentListSelection ? this.indentListSelection(view, isOutdent) : { ok: false, reason: 'not-in-list' };
        if (!indRes.ok) {
          if (indRes.reason === 'no-parent') {
            this.ui.toast('当前列表项上方没有父级项，无法缩进为子列表');
          } else if (indRes.reason === 'not-in-list') {
            this.ui.toast('请先将光标移至列表项内（无序、有序或任务列表）再调整层级');
          } else if (indRes.reason === 'mixed-levels') {
            this.ui.toast('请选择同一级的连续列表项。');
          }
        }
        try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
        return true;
      }
      case 'mathinline': {
        if (this.ui.getSettings().math === false) {
          this.ui.toast('请先在 Markdown 设置中启用数学公式语法。');
          return true;
        }
        var mHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var existingMath = mHost && mHost.closest ? mHost.closest('.katex, .mf-math, .mf-math-inline') : null;
        if (existingMath && view.contains(existingMath) && !existingMath.closest('.mf-math-block')) {
          this.editInlineMath(existingMath);
          return true;
        }
        const request = selected.trim() ? selected : mathPrompt('插入行内公式','');
        return formatObject(this,view,range,request,(value,clean) => {
          const tex = value.trim().replace(/^\$+|\$+$/g,'').trim();
          if (!tex) return false;
          insertObject(clean,MF.editContent.inlineMathNode(tex,this.ui.getRenderOpts()));
        });
      }
      case 'comment': {
        if (this.ui.getSettings().html === false) {
          this.ui.toast('请先在 Markdown 设置中启用原始 HTML 语法。');
          return true;
        }
        var commBody = (!collapsed && selected) ? selected : '注释';
        range.deleteContents();
        var commTmp = document.createElement('span');
        commTmp.innerHTML = MF.inline.renderCommentSpan('<!-- ' + commBody.replace(/-->/g, '-- >') + ' -->');
        var commEl = commTmp.firstElementChild;
        if (commEl) {
          range.insertNode(commEl);
          if (!commEl.nextSibling || commEl.nextSibling.nodeType !== 3) {
            commEl.parentNode.insertBefore(document.createTextNode('\u200b'), commEl.nextSibling);
          }
          this.normalizeRichView(view);
          if (this.prepareComments) this.prepareComments(view);
          this.markChanged(STRUCTURAL_HISTORY);
          if (this.expandComment) this.expandComment(commEl, { focus: true });
          this.updateContext();
        }
        return true;
      }
      case 'quote': {
        var qHost = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
        var inQuote = qHost && qHost.closest ? qHost.closest('blockquote') : null;
        var qSel = global.getSelection();
        var qAnc = qSel && qSel.rangeCount ? qSel.anchorNode : null;
        var qAncOff = qSel && qSel.rangeCount ? qSel.anchorOffset : 0;
        var qFoc = qSel && qSel.rangeCount ? qSel.focusNode : null;
        var qFocOff = qSel && qSel.rangeCount ? qSel.focusOffset : 0;
        var hadMarkerAnc = !!(qAnc && qAnc.nodeType === 1 && qAnc.tagName === 'P' && qAnc.querySelector(':scope > .mf-quote-marker'));
        var hadMarkerFoc = !!(qFoc && qFoc.nodeType === 1 && qFoc.tagName === 'P' && qFoc.querySelector(':scope > .mf-quote-marker'));
        if (inQuote && view.contains(inQuote)) {
          var qMarkers = inQuote.querySelectorAll('.mf-quote-marker');
          for (var qm = 0; qm < qMarkers.length; qm++) {
            if (qAnc && qMarkers[qm].contains(qAnc)) qAnc = null;
            if (qFoc && qMarkers[qm].contains(qFoc)) qFoc = null;
            qMarkers[qm].remove();
          }
          wrapInlineRunsInParagraphs(inQuote);
          var qFrag = document.createDocumentFragment();
          while (inQuote.firstChild) qFrag.appendChild(inQuote.firstChild);
          inQuote.replaceWith(qFrag);
        } else {
          var qBlocks = Array.prototype.filter.call(view.children, function (el) {
            return RICH_BLOCK_TAG_RE.test(el.tagName) && range.intersectsNode(el);
          });
          if (!qBlocks.length) {
            var qBlock = qHost && qHost.closest ? qHost.closest('p,h1,h2,h3,h4,h5,h6,div,ul,ol,pre,table') : null;
            if (qBlock && qBlock !== view && view.contains(qBlock)) qBlocks = [qBlock];
          }
          var bq = document.createElement('blockquote');
          bq.className = 'mf-quote';
          if (qBlocks.length) {
            qBlocks[0].parentNode.insertBefore(bq, qBlocks[0]);
            for (var qb = 0; qb < qBlocks.length; qb++) bq.appendChild(qBlocks[qb]);
          } else {
            var qWrapP = document.createElement('p');
            qWrapP.className = 'mf-p';
            while (view.firstChild) qWrapP.appendChild(view.firstChild);
            bq.appendChild(qWrapP);
            view.appendChild(bq);
          }
          wrapInlineRunsInParagraphs(bq);
        }
        this.normalizeRichView(view);
        this.prepareQuoteMarkers(view);
        if (qSel && qAnc && qFoc && view.contains(qAnc) && view.contains(qFoc)) {
          var hasMarkerAnc = !!(qAnc.nodeType === 1 && qAnc.tagName === 'P' && qAnc.querySelector(':scope > .mf-quote-marker'));
          var hasMarkerFoc = !!(qFoc.nodeType === 1 && qFoc.tagName === 'P' && qFoc.querySelector(':scope > .mf-quote-marker'));
          if (hasMarkerAnc !== hadMarkerAnc) qAncOff = Math.max(0, Math.min(qAnc.childNodes.length, qAncOff + (hasMarkerAnc ? 1 : -1)));
          if (hasMarkerFoc !== hadMarkerFoc) qFocOff = Math.max(0, Math.min(qFoc.childNodes.length, qFocOff + (hasMarkerFoc ? 1 : -1)));
          try { restoreSelectionPoints(qSel, qAnc, qAncOff, qFoc, qFocOff); }
          catch (_) { this.placeCaret(view, false); }
        } else if (view.querySelector('blockquote p')) {
          this.placeCaretInQuoteParagraph(view.querySelector('blockquote p'), true);
        } else {
          this.placeCaret(view, false);
        }
        break;
      }
      case 'codeblock': this.exec('formatBlock', '<pre>'); break;
      case 'table': this.exec('insertHTML', this.tableHtml(selected)); break;
      case 'mathblock': this.exec('insertHTML', '<div class="mf-math-block mf-math-raw" data-mf-math="1" data-mf-tex="' + MF.escapeHtml(selected || '公式') + '">' + MF.escapeHtml(selected || '公式') + '</div><p><br></p>'); break;
      case 'image': {
        return this.insertImage({
          title:'插入图片',message:'请输入本地相对路径或 https:// 图片地址。也可通过右键菜单选择本地图片。',
          value:'https://',placeholder:'https://example.com/image.png'
        },selected || '图片',range);
      }
      case 'hr': {
        range.collapse(false);
        var sel = global.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        this.exec('insertHTML', '<hr>');
        break;
      }
      default: return false;
    }
    this.normalizeRichView(view);
    this.prepareQuoteMarkers(view);
    if (blockChange) this.markChanged(structuralChange ? STRUCTURAL_HISTORY : undefined);
    if (kind === 'codeblock' && view.children.length === 1 && view.firstElementChild.tagName === 'PRE') {
      if (this.commit(false)) this.enter(idx);
      return true;
    }
    try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    this.updateContext();
    return true;
  };

  Editor.prototype.replaceRawSelection = function (ta, text, start, end) {
    ta.setRangeText(text, start, end, 'end');
    try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
    this.autoGrow(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  Editor.prototype.applyRawFormat = function (kind, input) {
    var el = !input && this.viewport.getMountedElement(this.editing);
    var ta = input || (el && (el.querySelector('.mf-code-area') || el.querySelector('.mf-math-area') || el.querySelector('.mf-src')));
    if (!ta) return false;
    if (kind === 'indent' || kind === 'outdent') {
      this.indentOutdent(ta, kind === 'outdent');
      return true;
    }
    if (ta.classList.contains('mf-code-area') || ta.classList.contains('mf-math-area')) return false;
    var s = ta.selectionStart, e = ta.selectionEnd;
    var selected = ta.value.slice(s, e);
    if (inline[kind]) {
      const {open,close} = kind === 'code' && !/^`[\s\S]*`$/.test(selected)
        ? MF.inline.codeMarkers(selected) : inline[kind];
      return this.wrapSelection(ta,open,close);
    }
    if (kind === 'mathinline') return this.wrapSelection(ta, '$', '$');
    if (kind === 'comment') return this.wrapSelection(ta, '<!-- ', ' -->');
    if (kind === 'link') return this.wrapSelection(ta, '[', '](https://)');
    if (kind === 'footnote') {
      var cleanSel = selected.trim().replace(/^\[\^?/, '').replace(/\]$/, '').replace(/[\s\]]+/g, '');
      var token = '[^' + cleanSel + ']';
      ta.setRangeText(token, s, e, 'end');
      try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
      ta.setSelectionRange(s + 2, s + 2 + cleanSel.length);
      this.autoGrow(ta);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (MF.sourceFormat.kinds.test(kind)) {
      const change = MF.sourceFormat.plan(ta.value, s, e, kind, this.ui.getRenderOpts(), this.editing);
      if (change) this.applySourceChange(ta, change);
      return true;
    }
    if (kind === 'codeblock') this.replaceRawSelection(ta, '```\n' + selected + '\n```', s, e);
    else if (kind === 'mathblock') this.replaceRawSelection(ta, '$$\n' + selected + '\n$$', s, e);
    else if (kind === 'table') this.replaceRawSelection(ta, selected.indexOf('\n') >= 0 && selected.indexOf('|') >= 0 ? selected : '| ' + (selected || '列 1') + ' | 列 2 |\n|---|---|\n|  |  |', s, e);
    else if (kind === 'image') this.replaceRawSelection(ta, '![' + (selected || '描述') + '](https://)', s, e);
    else if (kind === 'hr') this.replaceRawSelection(ta, '\n\n---\n\n', e, e);
    else return false;
    return true;
  };


  Editor.prototype.applySourceChange = function (ta, change) {
    const { from, to, value, start, end } = change;
    const direction = ta.selectionDirection;
    // Keep the native undo stack of an active code/source field.
    if (ta === document.activeElement) {
      ta.setSelectionRange(from, to);
      if (document.execCommand('insertText', false, value)) {
        ta.setSelectionRange(start, end, direction);
        return;
      }
    }
    ta.setRangeText(value, from, to, 'end');
    ta.setSelectionRange(start, end, direction);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  Editor.prototype.indentOutdent = function (ta, out) {
    const s = ta.selectionStart, end = ta.selectionEnd;
    const change = !out && s === end
      ? { from: s, to: s, value: '  ', start: s + 2, end: s + 2 }
      : MF.sourceFormat.plan(ta.value, s, end, out ? 'outdent' : 'indent');
    if (change) this.applySourceChange(ta, change);
  };

  Editor.prototype.wrapSelection = function (ta, before, after) {
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e), close = after === undefined ? before : after;
    var toggle = before !== '[' && close.indexOf('](') < 0;
    if (toggle && sel.length >= before.length + close.length && sel.indexOf(before) === 0 && sel.slice(-close.length) === close) {
      ta.setRangeText(sel.slice(before.length, sel.length - close.length), s, e, 'select');
    } else if (toggle && s >= before.length && e + close.length <= ta.value.length &&
               ta.value.slice(s - before.length, s) === before && ta.value.slice(e, e + close.length) === close) {
      ta.setRangeText(sel, s - before.length, e + close.length, 'select');
    } else {
      ta.setRangeText(before + sel + close, s, e, 'select');
    }
    try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
    this.autoGrow(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };


})(typeof window !== 'undefined' ? window : globalThis);
