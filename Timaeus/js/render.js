/*!
 * MarkFlow - block renderer
 * ---------------------------------------------------------------------------
 * Turns ONE block into HTML, never the whole document: the virtualizer only
 * asks for blocks inside the viewport, so render cost is bounded by what is on
 * screen rather than by how large the file is.
 *
 * All reads go through the non-caching accessors (blockText / blockLinesT) so
 * scrolling a 50 MB file allocates transient strings that are collected again
 * instead of retaining a second copy of the document.
 *
 * Container blocks (quotes, list items) are rendered by re-lexing their inner
 * text, which yields correct nesting at any depth without a second parser.
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  var esc = MF.escapeHtml;
  var inline = MF.inline;
  var MAX_DEPTH = 16;

  /* ---------------------------------------------------------------------- */

  function dedent(line, n) {
    var i = 0, w = 0;
    while (i < line.length && w < n) {
      var c = line.charCodeAt(i);
      if (c === 32) { w++; i++; }
      else if (c === 9) { w += 4 - (w % 4); i++; }
      else break;
    }
    return line.slice(i);
  }

  function parseLines(lines, opts) {
    var sub = new MF.LineIndex(lines.join('\n'));
    return { li: sub, blocks: MF.scan(sub, 0, sub.count, [], 1, opts) };
  }

  // One unoccupied source line between two children belongs to Markdown
  // paragraph separation. Only the remaining lines have editable caret boxes.
  function editableBlankCount(blocks, i) {
    var b = blocks[i];
    var internal = i > 0 && blocks[i - 1].type !== 'blank' &&
      i + 1 < blocks.length && blocks[i + 1].type !== 'blank';
    return Math.max(0, b.end - b.start - (internal ? 1 : 0));
  }
  MF.editableBlankCount = editableBlankCount;

  /** Lex and render a fragment of already-extracted lines. */
  function renderLines(lines, opts, depth, preserveBlanks, offsets, markParts, fragment) {
    if (depth > MAX_DEPTH) return '<pre class="mf-pre">' + esc(lines.join('\n')) + '</pre>';
    fragment = fragment || parseLines(lines, opts);
    var sub = fragment.li, bs = fragment.blocks;
    var out = [];
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.raw == null) b.raw = sub.sliceLines(b.start, b.end);
      if (b.type === 'blank') {
        if (preserveBlanks) {
          var emitCount = editableBlankCount(bs, i);
          for (var k = 0; k < emitCount; k++) out.push('<p class="mf-p"><br></p>');
        }
        continue;
      }
      var html = renderBlock(sub, b, opts, depth + 1, offsets && offsets.slice(b.start, b.end));
      if (!preserveBlanks && !markParts && opts?.live && !opts.forExport && !opts.forClipboard &&
          !opts.forPlainText && b.type === 'list' && i >= 2 && bs[i-1].type === 'blank') {
        html = html.replace(/^<[uo]l/, '$& data-mf-before="' + (bs[i-1].end - bs[i-1].start) + '"');
      }
      if (markParts && html) html = html.replace(/^<[a-z][a-z0-9-]*/, '$& data-mf-fn-part="' + b.start + ':' + b.end + '"');
      out.push(html);
    }
    return out.join('');
  }

  /* ------------------------------- tables ------------------------------- */

  function splitRow(line) {
    return MF.splitTableRow(line).cells;
  }

  function alignments(delimRow) {
    return splitRow(delimRow).map(function (c) {
      var l = c.charAt(0) === ':', r = c.charAt(c.length - 1) === ':';
      return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
    });
  }

  function renderTable(li, b, opts) {
    var lines = MF.blockLinesT(li, b);
    if (lines.length < 2) return '<p class="mf-p">' + inline.render(lines[0] || '', opts) + '</p>';
    var aligns = alignments(lines[1]);
    var head = splitRow(lines[0]);
    var h = ['<div class="mf-table-wrap"><table class="mf-table"><thead><tr>'];
    for (var i = 0; i < head.length; i++) {
      var a = aligns[i] ? ' style="text-align:' + aligns[i] + '"' : '';
      h.push('<th' + a + '>' + inline.render(head[i], opts) + '</th>');
    }
    h.push('</tr></thead><tbody>');
    for (var r = 2; r < lines.length; r++) {
      var cells = splitRow(lines[r]);
      h.push('<tr>');
      for (var c = 0; c < head.length; c++) {
        var al = aligns[c] ? ' style="text-align:' + aligns[c] + '"' : '';
        h.push('<td' + al + '>' + inline.render(cells[c] || '', opts) + '</td>');
      }
      h.push('</tr>');
    }
    h.push('</tbody></table></div>');
    return h.join('');
  }

  /* ------------------------------- quotes ------------------------------- */

  function sourceOffsets(li, b, offsets) {
    return offsets || new MF.LineIndex(MF.blockText(li, b)).starts;
  }

  function renderQuote(li, b, opts, depth, offsets) {
    var source = MF.blockLinesT(li, b);
    var lines = quoteLines(source);
    var starts = sourceOffsets(li, b, offsets);
    var mapped = lines.map(function (line, i) { return starts[i] + source[i].length - line.length; });
    return '<blockquote class="mf-quote">' + renderLines(lines, opts, depth, true, mapped) + '</blockquote>';
  }

  function quoteLines(lines) {
    return lines.map(function (l) { return l.replace(/^ {0,3}>[ \t]?/, ''); });
  }

  /* -------------------------------- lists ------------------------------- */

  function listItemLines(sourceLines, b, item) {
    var lines = sourceLines.slice(item.start - b.start, item.end - b.start);
    if (!lines.length) return lines;
    lines[0] = lines[0].slice(item.prefix);
    for (var k = 1; k < lines.length; k++) lines[k] = dedent(lines[k], item.indent);
    return lines;
  }

  var TASK_MARKER = /^ {0,3}\[([ xX])\][ \t]+/;

  function listFragment(lines, opts) {
    var innerOpts = opts && opts.inListItem ? opts : Object.assign({}, opts, { inListItem: true });
    var fragment = parseLines(lines, innerOpts);
    if (opts && opts.tasks === false) return fragment;
    var first = fragment.blocks.find(function (b) { return b.type !== 'blank'; });
    var marker = first && first.type === 'paragraph' && TASK_MARKER.exec(lines[first.start]);
    if (marker) {
      fragment.task = { line: first.start, column: marker[0].indexOf('[') + 1, checked: marker[1].toLowerCase() === 'x' };
      first.raw = fragment.li.sliceLines(first.start, first.end).slice(marker[0].length);
      first.empty = !first.raw.trim();
    }
    return fragment;
  }

  // Map editable lines to source offsets using exactly the container parsing
  // used by renderQuote/renderList. Never treat nested code or tables as prose.
  function visitTextParagraphs(block, raw, opts, visit, visitTable) {
    var index = new MF.LineIndex(raw);
    function walk(b, lines, base, depth) {
      if (depth > MAX_DEPTH) return;
      function descend(inner, offset, fragment) {
        fragment.blocks.forEach(function (child) {
          var body = inner.slice(child.start, child.end);
          if (fragment.task && fragment.task.line === child.start) body[0] = body[0].replace(TASK_MARKER, '');
          walk(child, body, offset + child.start, depth + 1);
        });
      }
      if (b.type === 'quote') {
        var inner = quoteLines(lines);
        descend(inner, base, parseLines(inner, opts));
      } else if (b.type === 'list') {
        for (var i = 0; i < b.items.length; i++) {
          var item = b.items[i], content = listItemLines(lines, b, item);
          descend(content, base + item.start - b.start, listFragment(content, opts));
        }
      } else if (b.type === 'table' && visitTable) {
        visitTable(lines, row => index.lineEnd(base + row) - lines[row].length);
      } else if (b.type === 'paragraph' || b.type === 'heading') {
        if (b.setext) lines.pop();
        var ranges = lines.map(function (line, n) {
          var end = index.lineEnd(base + n);
          var text = b.type === 'heading' && !b.setext ? line.replace(/^ {0,3}#{1,6}[ \t]*/, '') : line;
          var start = end - text.length;
          if (b.type === 'heading' && !b.setext) text = text.replace(/[ \t]+#+[ \t]*$/, '');
          return { start: start, end: start + text.length };
        });
        visit(ranges, base, b);
      }
    }
    walk(block, raw.split(/\r?\n/), 0, 0);
  }

  function renderList(li, b, opts, depth, offsets) {
    var tag = b.ordered ? 'ol' : 'ul';
    const live = opts?.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText;
    var out = ['<' + tag + ' class="mf-list' + (b.tight ? ' mf-tight' : '') + '"' +
               (b.ordered && b.startNum !== 1 ? ' start="' + b.startNum + '"' : '') + '>'];
    var sourceLines = MF.blockLinesT(li, b);
    var starts = sourceOffsets(li, b, offsets);

    for (var n = 0; n < b.items.length; n++) {
      var item = b.items[n];
      var lines = listItemLines(sourceLines, b, item);
      if (!lines.length) continue;

      var first = item.start - b.start;
      var mapped = lines.map(function (line, k) {
        return starts[first + k] + sourceLines[first + k].length - line.length;
      });
      var fragment = listFragment(lines, opts);
      var task = '';
      if (fragment.task) {
        var done = fragment.task.checked;
        var pos = mapped[fragment.task.line] + fragment.task.column;
        task = opts && (opts.forClipboard || opts.forExport)
          ? '<input type="checkbox" disabled' + (done ? ' checked' : '') + '>'
          : '<input type="checkbox" class="mf-task" data-task="1" data-task-at="' + pos + '"' + (done ? ' checked' : '') + '>';
      }
      var bodyHtml = renderLines(lines, opts, depth, false, mapped, false, fragment);
      if (opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText) {
        // A parent with no text still needs its own caret before its children.
        if (!bodyHtml || (fragment.blocks[0]?.type === 'blank' && fragment.blocks[1]?.type === 'list')) {
          bodyHtml = '<p class="mf-p"><br></p>' + bodyHtml;
        }
      }
      let syntax = '';
      if (live) {
        const prefix = sourceLines[first].slice(0,item.prefix);
        const expected = b.ordered ? (b.startNum + n) + '.' : '-';
        if (prefix !== expected+' ') syntax += ' data-mf-prefix="'+esc(prefix)+'"';
        if (b.ordered && !prefix.trim().startsWith(String(b.startNum+n))) syntax += ' data-mf-number="'+(b.startNum+n)+'"';
        if (fragment.task) {
          const box = TASK_MARKER.exec(lines[fragment.task.line])[0];
          if (box !== (fragment.task.checked ? '[x] ' : '[ ] ')) syntax += ' data-mf-box="'+esc(box)+'"';
        }
        let gap = 0;
        while (first > gap && !sourceLines[first-gap-1].trim()) gap++;
        if (gap) syntax += ' data-mf-gap="'+gap+'"';
      }
      out.push('<li class="mf-li' + (task ? ' mf-li-task' : '') + '"' + syntax + '>' + task +
               bodyHtml + '</li>');
    }
    out.push('</' + tag + '>');
    return out.join('');
  }

  /* -------------------------------- code -------------------------------- */

  var FENCE_HEAD = /^ {0,3}(?:\x60{3,}|~{3,})/;

  function codeBody(li, b) {
    var lines = MF.blockLinesT(li, b);
    if (b.indented) {
      return lines.map(function (l) { return dedent(l, 4); }).join('\n');
    }
    var end = lines.length;
    if (b.closed && end > 1 && FENCE_HEAD.test(lines[end - 1])) end--;
    var fenceIndent = MF.indentOf(lines[0] || '');
    var bodyLines = lines.slice(1, end);
    if (fenceIndent > 0) bodyLines = bodyLines.map(function (l) { return dedent(l, fenceIndent); });
    return bodyLines.join('\n');
  }

  function renderCode(li, b, opts, depth) {
    var body = codeBody(li, b);
    if (opts && opts.forClipboard) return '<pre><code>' + esc(body) + '</code></pre>';
    var lang = b.lang || '';
    if (lang === 'mermaid') {
      return '<div class="mf-mermaid" lang="mermaid"><pre class="mf-pre cm-s-inner">' + esc(body) + '</pre></div>';
    }
    var bar = '<div class="mf-code-bar"><span class="mf-code-lang">' + (lang ? esc(lang) : 'text') + '</span>' +
              '<button type="button" class="mf-copy" data-copy="1">复制</button></div>';
    var head = depth && !b.indented && MF.blockLinesT(li, b)[0];
    var attr = head ? ' data-mf-fence="' + esc(head) + '"' : '';
    return '<div class="mf-code-wrap"' + attr + ' data-lang="' + esc(lang) + '">' + bar +
           '<pre class="mf-pre cm-s-inner md-fences"><code>' + MF.highlight(body, lang) + '</code></pre></div>';
  }

  /* -------------------------------- math -------------------------------- */

  function renderMath(li, b, opts) {
    var raw = mathBody(li, b);
    if (opts && opts.katex && global.katex) {
      try {
        return '<div class="mf-math-block" data-mf-tex="' + esc(raw) + '">' +
               global.katex.renderToString(raw, { throwOnError: false, displayMode: true }) + '</div>';
      } catch (e) { /* fall through to literal */ }
    }
    return '<div class="mf-math-block mf-math-raw" data-mf-tex="' + esc(raw) + '" title="LaTeX source (KaTeX not loaded)">' + esc(raw) + '</div>';
  }

  /* --------------------------- raw html block --------------------------- */

  var HTML_VISUAL_TAG = /<(?:img|svg|canvas|video|audio|iframe|hr|input|button|select|textarea|table|details|object|embed|progress|meter)(?:[\s/>]|$)/i;
  var HTML_NONVISUAL_BLOCK = /<(style|script|template|head|noscript)(?:[\s>][^>]*)?>[\s\S]*?<\/\1\s*>/gi;
  var HTML_COMPLETE_TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![A-Za-z][^>]*>|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/g;

  function isZeroVisualHtml(rendered) {
    var withoutComplete = rendered.replace(HTML_COMPLETE_TOKEN, '');
    // Unclosed comment/tag/PI/declaration token would be silently swallowed by the browser HTML parser.
    if (/<(?:[a-zA-Z/!?])/.test(withoutComplete)) return true;
    if (HTML_VISUAL_TAG.test(rendered)) return false;
    var visibleText = rendered
      .replace(HTML_NONVISUAL_BLOCK, '')
      .replace(HTML_COMPLETE_TOKEN, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();
    return visibleText.length === 0;
  }

  function renderHtml(li, b, opts) {
    var raw = MF.blockText(li, b);
    if (opts && opts.html === false) return '<pre class="mf-html-raw">' + esc(raw) + '</pre>';
    if (b.isComment) {
      if (opts && opts.forClipboard) return '';
      var liveComment = !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText);
      if (liveComment) {
        var trimmedRaw = raw.replace(/\r?\n$/, '').replace(/\r\n?/g, '\n');
        var cm = /^( {0,3})(<!--[\s\S]*?-->)([\s\S]*)$/.exec(trimmedRaw);
        if (cm) {
          var tail = cm[3] ? inline.render(cm[3], opts) : '';
          return '<p class="mf-p mf-comment-block">' + esc(cm[1]) + inline.renderCommentSpan(cm[2]) + tail + '</p>';
        }
      }
      return opts && opts.sanitize === false ? raw : MF.sanitizeFragment(raw);
    }
    var rendered = opts && opts.sanitize === false ? raw : MF.sanitizeFragment(raw);
    var liveRich = !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText);
    var sanitizedOnly = (!opts || opts.sanitize !== false) &&
      /^ {0,3}<(?:script|style|textarea)(?:[\s>]|$)/i.test(raw) && !/<[a-zA-Z]/.test(rendered);
    if (liveRich && (sanitizedOnly || isZeroVisualHtml(rendered))) {
      return '<div class="mf-html mf-html-source" data-mf-html-fallback="1"><pre class="mf-html-source-code">' +
             esc(raw.replace(/\r?\n$/, '')) + '</pre></div>';
    }
    return '<div class="mf-html">' + rendered + '</div>';
  }

  /* ----------------------------- frontmatter ---------------------------- */

  function frontmatterBody(li, b) {
    return MF.blockText(li, b).replace(/^---[ \t]*\r?\n?/, '').replace(/\r?\n?---[ \t]*(?:\r?\n)?$/, '');
  }

  function mathBody(li, b) {
    return MF.blockText(li, b).replace(/^\s*\$\$|\$\$\s*$/g, '').trim();
  }

  function renderFrontmatter(li, b, opts) {
    if (opts && opts.forClipboard) return '<pre>' + esc(frontmatterBody(li, b)) + '</pre>';
    var raw = MF.blockText(li, b);
    return '<details class="mf-frontmatter"><summary>前置元数据</summary><pre>' +
           esc(raw.replace(/^---\s*\n?/, '').replace(/\n?---\s*$/, '')) + '</pre></details>';
  }

  function dataSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  var REFDEF_HEAD_RE = /^( {0,3}\[)((?:\\[^\r\n]|[^\[\]\\\r\n])+)(\]:[ \t]*(?:\r?\n[ \t]*)?)(<)?/;

  function parseRefDefTail(rest, hasAngle) {
    var pos = 0;
    var close = '';
    if (hasAngle) {
      if (rest.charAt(0) !== '>') return null;
      close = '>';
      pos = 1;
    }
    var spStart = pos;
    while (pos < rest.length && (rest.charAt(pos) === ' ' || rest.charAt(pos) === '\t')) pos++;
    if (pos === rest.length) {
      return { close: close, titleSep: '', titleOpen: '', title: '', titleClose: '', trail: rest.slice(spStart) };
    }
    if (pos === spStart) return null;
    var titleSep = rest.slice(spStart, pos);
    var opening = rest.charAt(pos);
    if (opening !== '"' && opening !== "'" && opening !== '(') return null;
    var closing = opening === '(' ? ')' : opening;
    var tPos = pos + 1;
    while (tPos < rest.length && rest.charAt(tPos) !== closing) {
      var ch = rest.charAt(tPos);
      if (ch === '\r' || ch === '\n' || (opening === '(' && ch === '(')) return null;
      tPos += ch === '\\' ? 2 : 1;
    }
    if (rest.charAt(tPos) !== closing) return null;
    var trail = rest.slice(tPos + 1);
    if (/[^ \t]/.test(trail)) return null;
    return {
      close: close,
      titleSep: titleSep,
      titleOpen: opening,
      title: rest.slice(pos + 1, tPos),
      titleClose: closing,
      trail: trail
    };
  }

  function parseRefDefParts(rawBody) {
    var s = String(rawBody || '');
    var m = REFDEF_HEAD_RE.exec(s.slice(0, 600));
    if (!m) return null;
    var open = m[1], label = m[2], hasAngle = !!m[4];
    var sep = m[3] + (m[4] || '');
    var urlStart = m[0].length;
    var urlEnd = -1;
    if (hasAngle) {
      urlEnd = s.indexOf('>', urlStart);
      if (urlEnd < 0) return null;
      var candidate = s.slice(urlStart, urlEnd);
      if (/[<\r\n]/.test(candidate)) return null;
    } else {
      urlEnd = urlStart;
      while (urlEnd < s.length && !/[\s<>]/.test(s.charAt(urlEnd))) urlEnd++;
      var bare = s.slice(urlStart, urlEnd);
      if (!bare || !/[:/#.\\]/.test(bare)) return null;
    }
    var url = s.slice(urlStart, urlEnd);
    var tail = parseRefDefTail(s.slice(urlEnd), hasAngle);
    if (!tail) return null;
    return {
      open: open,
      label: label,
      sep: sep,
      hasAngle: hasAngle,
      url: url,
      close: tail.close,
      titleSep: tail.titleSep,
      titleOpen: tail.titleOpen,
      title: tail.title,
      titleClose: tail.titleClose,
      trail: tail.trail
    };
  }

  function abbreviateRefDefUrl(url) {
    var u = String(url || '');
    if (/^data:image\//i.test(u) && u.length > 96) {
      return u.slice(0, 34) + '…' + u.slice(-8);
    }
    return u;
  }

  function renderRefDefSyntaxHtml(parts, displayUrl, fallbackText) {
    if (!parts) {
      return '<span class="mf-refdef-syntax-raw">' + esc(fallbackText || '') + '</span>';
    }
    var urlText = displayUrl != null ? displayUrl : abbreviateRefDefUrl(parts.url);
    var html = '<span class="mf-refdef-delim mf-refdef-delim-open">' + esc(parts.open) + '</span>' +
      '<span class="mf-refdef-label-body">' + esc(parts.label) + '</span>' +
      '<span class="mf-refdef-delim mf-refdef-delim-sep">' + esc(parts.sep) + '</span>' +
      '<span class="mf-refdef-url-body">' + esc(urlText) + '</span>';
    if (parts.close) {
      html += '<span class="mf-refdef-delim mf-refdef-delim-close">' + esc(parts.close) + '</span>';
    }
    if (parts.titleOpen) {
      html += '<span class="mf-refdef-delim mf-refdef-delim-title">' + esc(parts.titleSep + parts.titleOpen) + '</span>' +
        '<span class="mf-refdef-title-body">' + esc(parts.title) + '</span>' +
        '<span class="mf-refdef-delim mf-refdef-delim-title">' + esc(parts.titleClose) + '</span>';
    }
    if (parts.trail) {
      html += '<span class="mf-refdef-delim">' + esc(parts.trail) + '</span>';
    }
    return html;
  }

  function refDefPartsFromBlock(li, b) {
    if (b.raw != null) {
      return parseRefDefParts(b.raw.replace(/\r?\n$/, ''));
    }
    var sourceLength = MF.blockCharLen(li, b);
    var start = li.lineStart(b.start);
    var end = start + sourceLength;
    if (end > start && li.text.charCodeAt(end - 1) === 10) end--;
    if (end > start && li.text.charCodeAt(end - 1) === 13) end--;
    if (end - start <= 1024) {
      return parseRefDefParts(li.text.slice(start, end));
    }
    var head = li.text.slice(start, start + Math.min(end - start, 600));
    var m = REFDEF_HEAD_RE.exec(head);
    if (!m) return null;
    var hasAngle = !!m[4];
    var urlEnd = start + m[0].length + b.url.length;
    if (urlEnd > end) return null;
    var tail = parseRefDefTail(li.text.slice(urlEnd, end), hasAngle);
    if (!tail) return null;
    return {
      open: m[1],
      label: m[2],
      sep: m[3] + (m[4] || ''),
      hasAngle: hasAngle,
      url: b.url,
      close: tail.close,
      titleSep: tail.titleSep,
      titleOpen: tail.titleOpen,
      title: tail.title,
      titleClose: tail.titleClose,
      trail: tail.trail
    };
  }

  function renderRefDef(li, b, opts) {
    if (opts && (opts.forExport || opts.forClipboard)) return '';

    var label = '<span class="mf-refdef-label"><span class="mf-refdef-bracket">[</span>' + esc(b.label) + '<span class="mf-refdef-bracket">]</span></span>';
    var url = esc(inline.resolveUrl(b.url, opts));
    if (!b.isDataImg) {
      var title = b.title == null ? '' : '<span class="mf-refdef-title">' + esc(b.title) + '</span>';
      return '<div class="mf-refdef mf-refdef-link" contenteditable="false">' + label +
             '<a class="mf-link mf-refdef-url" href="' + url + '" target="_blank" rel="noopener noreferrer">' +
             esc(b.url) + '</a>' + title + '</div>';
    }

    var codeLimit = 600;
    var sourceLength = MF.blockCharLen(li, b);
    var start = li.lineStart(b.start);
    var prefix = b.raw == null
      ? li.text.slice(start, start + Math.min(sourceLength, codeLimit))
      : b.raw.slice(0, codeLimit);
    var sizeText = dataSize(b.dataBytes);
    var metaText = esc(b.mime) + ' · ' + sizeText;
    var parts = refDefPartsFromBlock(li, b);
    var syntaxHtml = renderRefDefSyntaxHtml(parts, parts ? abbreviateRefDefUrl(parts.url) : null, prefix);
    var notice = sourceLength > codeLimit
      ? '<span class="mf-refdef-truncated">仅显示源码前 600 字符 · 共 ' + sizeText + '</span>' : '';
    var ariaLabel = 'Base64 图片引用 [' + esc(b.label) + ']（' + metaText + '），点击展开';
    return '<div class="mf-refdef mf-refdef-data" contenteditable="false" data-mf-refdef-mime="' + esc(b.mime) + '" data-mf-refdef-size="' + esc(sizeText) + '">' +
           '<div class="mf-refdef-chip" role="button" tabindex="0" aria-expanded="false" aria-label="' + ariaLabel + '">' +
           '<img class="mf-refdef-thumb" src="' + url + '" alt="">' + label +
           '<span class="mf-refdef-meta">' + metaText + '</span>' +
           '<span class="mf-refdef-chevron" aria-hidden="true"></span>' +
           '</div>' +
           '<div class="mf-refdef-panel">' +
           '<div class="mf-refdef-head">' +
           '<div class="mf-refdef-syntax" spellcheck="false" data-mf-refdef-syntax="1">' + syntaxHtml + '</div>' +
           '<button type="button" class="mf-refdef-toggle" aria-label="收起 Base64 图片引用"></button>' +
           '</div>' +
           '<div class="mf-refdef-body" contenteditable="false">' +
           '<img class="mf-refdef-preview" src="' + url + '" alt="' + esc(b.label) + '">' +
           '<pre class="mf-refdef-code">' + esc(prefix) + '</pre>' +
           '<div class="mf-refdef-foot">' +
           '<span class="mf-refdef-meta-full">Base64 内嵌图片 · ' + metaText + '</span>' + notice +
           '<button type="button" class="mf-refdef-edit" data-refdef-edit="1">编辑完整源码</button>' +
           '</div></div></div></div>';
  }

  /* ------------------------------- headings ----------------------------- */

  function headingText(li, b) {
    if (b.setext) {
      var lines = MF.blockLinesT(li, b);
      lines.pop();                                    // drop the === / --- underline
      return lines.map(function (l) { return l.replace(/^ +/, ''); }).join('\n');
    }
    var l = MF.blockLinesT(li, b)[0] || '';
    return l.replace(/^ {0,3}#{1,6}[ \t]*/, '').replace(/[ \t]+#+[ \t]*$/, '');
  }

  function paragraphText(li, b) {
    return MF.blockLinesT(li, b).map(function (l) { return l.replace(/^ +/, ''); }).join('\n');
  }

  function footnoteSource(raw) {
    var lines = raw.replace(/\r?\n$/, '').split(/\r?\n/);
    var prefixes = lines.map(function (line, i) {
      var m = (i === 0 ? MF.footnoteDefinition : MF.footnoteIndent).exec(line);
      return m ? m[0] : '';
    });
    return { lines: lines, prefixes: prefixes, body: lines.map(function (line, i) {
      return line.slice(prefixes[i].length);
    }) };
  }

  function renderFootnote(li, b, opts, depth, offsets) {
    var raw = MF.blockText(li, b);
    var source = footnoteSource(raw);
    var id = esc(b.footnoteId);
    var starts = sourceOffsets(li, b, offsets);
    var mapped = source.prefixes.map(function (prefix, i) { return starts[i] + prefix.length; });
    var exportOnly = opts && (opts.forClipboard || opts.forExport);
    var body = renderLines(source.body, opts, depth, false, mapped, !exportOnly);
    var open = '<div class="mf-footnote-def" id="fn-' + id + '" data-fn-id="' + id + '"';
    if (exportOnly) return open + '>' + body + '</div>';
    return open + ' data-mf-fn-source="' + esc(JSON.stringify(raw)) + '">' +
      '<span class="mf-fn-label" contenteditable="false">[^' + id + ']:</span>' +
      '<div class="mf-fn-body">' + (body || '<p class="mf-p"><br></p>') + '</div>' +
      '<a class="mf-fn-back" href="#fnref-' + id + '" contenteditable="false" title="返回引用处">↩</a></div>';
  }

  /* ---------------------------------------------------------------------- */

  function renderBlock(li, b, opts, depth, offsets) {
    depth = depth || 0;
    if (opts && ((b.type === 'table' && opts.tables === false) || (b.type === 'footnote' && opts.footnotes === false))) {
      return renderLines(MF.blockLinesT(li, b), opts, depth, false, sourceOffsets(li, b, offsets));
    }
    switch (b.type) {
      case 'heading': {
        var lvl = Math.min(6, Math.max(1, b.level || 1));
        var hText = headingText(li, b);
        var hLiveEmpty = !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText && !hText.trim());
        var hAttrs = hLiveEmpty ? ' data-mf-empty-hashes="' + new Array(lvl + 1).join('#') + ' "' : '';
        return '<h' + lvl + ' class="mf-h mf-h' + lvl + (hLiveEmpty ? ' mf-h-empty' : '') + '" id="h-' + b.id + '"' + hAttrs + '>' +
               (hLiveEmpty ? '<br>' : inline.render(hText, opts)) + '</h' + lvl + '>';
      }
      case 'paragraph': {
        if (b.empty) return '<p class="mf-p"><br></p>';
        return '<p class="mf-p">' + inline.render(paragraphText(li, b), opts) + '</p>';
      }
      case 'code':        return renderCode(li, b, opts, depth);
      case 'refdef':      return renderRefDef(li, b, opts);
      case 'footnote':    return renderFootnote(li, b, opts, depth, offsets);
      case 'quote':       return renderQuote(li, b, opts, depth, offsets);
      case 'list':        return renderList(li, b, opts, depth, offsets);
      case 'table':       return renderTable(li, b, opts);
      case 'math':        return (opts && opts.math === false) ? '<p class="mf-p">' + inline.render(MF.blockText(li, b), opts) + '</p>' : renderMath(li, b, opts);
      case 'html':        return renderHtml(li, b, opts);
      case 'frontmatter': return (opts && opts.frontmatter === false) ? '<pre class="mf-frontmatter-raw">' + MF.escapeHtml(MF.blockText(li, b)) + '</pre>' : renderFrontmatter(li, b, opts);
      case 'hr':          return '<hr class="mf-hr">';
      default:            return '';
    }
  }

  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  var HTML_TAG = /<!--[\s\S]*?-->|<\/?[a-z][\w-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;

  function decodeEntities(text) {
    return text.replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, function (whole, value) {
      value = value.toLowerCase();
      if (value.charAt(0) !== '#') return ENTITIES[value];
      var cp = value.charAt(1) === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1));
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\ufffd';
    });
  }

  function htmlToText(html) {
    return decodeEntities(html.replace(HTML_TAG, function (tag) {
      if (/^<br[\s/>]/i.test(tag)) return '\n';
      if (/^<img[\s/>]/i.test(tag)) {
        var alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
        return alt ? (alt[1] || alt[2] || alt[3] || '') : '';
      }
      return '';
    })).replace(/\u200b/g, '');
  }

  function inlineText(src, opts) {
    if (!/[\x60\\!\[<~*_=$&\n\u200b]/.test(src)) return src;
    // Use the rendering grammar with literal math, then decode the output once.
    return htmlToText(inline.render(src, opts));
  }

  function plainLines(lines, opts, depth, separator, fragment) {
    if (depth > MAX_DEPTH) return lines.join('\n');
    fragment = fragment || parseLines(lines, opts);
    return fragment.blocks.filter(function (b) { return b.type !== 'blank' && b.type !== 'refdef'; })
      .map(function (b) { return plainBlock(fragment.li, b, opts, depth); }).join(separator);
  }

  function plainBlock(li, b, opts, depth) {
    switch (b.type) {
      case 'blank': return '';
      case 'refdef': return '';
      case 'hr': return '---';
      case 'code': return codeBody(li, b);
      case 'math': return mathBody(li, b);
      case 'frontmatter': return frontmatterBody(li, b);
      case 'heading': return inlineText(headingText(li, b), opts);
      case 'paragraph': {
        if (b.empty) return '';
        return inlineText(paragraphText(li, b), opts);
      }
      case 'footnote':
        return plainLines(opts.footnotes === false ? MF.blockLinesT(li, b) : footnoteSource(MF.blockText(li, b)).body,
          opts, depth + 1, '\n\n');
      case 'quote': return plainLines(quoteLines(MF.blockLinesT(li, b)), opts, depth + 1, '\n\n');
      case 'list': {
        var source = MF.blockLinesT(li, b);
        return b.items.filter(function (item) { return item.end > item.start; }).map(function (item) {
          var lines = listItemLines(source, b, item);
          return plainLines(lines, opts, depth + 1, '\n', listFragment(lines, opts));
        }).join('\n');
      }
      case 'table': {
        var lines = MF.blockLinesT(li, b);
        if (opts.tables === false) return inlineText(lines.join('\n'), opts);
        var cols = splitRow(lines[0]).length;
        return lines.filter(function (_, i) { return i !== 1; }).map(function (row) {
          var cells = splitRow(row).slice(0, cols);
          while (cells.length < cols) cells.push('');
          return cells.map(function (cell) { return inlineText(cell, opts).trim(); }).join('\t');
        }).join('\n');
      }
      case 'html': {
        var raw = MF.blockText(li, b);
        if (opts.html === false) return raw;
        var html = raw.replace(/\r?\n$/, '');
        return htmlToText(opts.sanitize === false ? html : MF.sanitizeFragment(html));
      }
      default: return '';
    }
  }

  function blockToPlainText(li, b, opts) {
    return plainBlock(li, b, Object.assign({}, opts, { katex: false, forPlainText: true }), 0);
  }

  /** Render a whole document - used only for export/print, never for the live view. */
  function renderDocument(li, blocks, opts) {
    opts = Object.assign({}, opts);
    if (opts.forExport === undefined) opts.forExport = true;
    if (opts.refs === undefined) opts.refs = MF.collectRefDefs(li, blocks);
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].type === 'blank') continue;
      var html = renderBlock(li, blocks[i], opts, 0);
      if (html) out.push(html);
    }
    return out.join('\n');
  }

  MF.renderBlock = renderBlock;
  MF.blockToPlainText = blockToPlainText;
  MF.renderDocument = renderDocument;
  MF.renderLines = renderLines;
  MF.visitTextParagraphs = visitTextParagraphs;
  MF.footnoteSource = footnoteSource;
  MF.dedent = dedent;
  MF.formatDataSize = dataSize;
  MF.parseRefDefParts = parseRefDefParts;
  MF.abbreviateRefDefUrl = abbreviateRefDefUrl;
  MF.renderRefDefSyntaxHtml = renderRefDefSyntaxHtml;

})(typeof window !== 'undefined' ? window : globalThis);
