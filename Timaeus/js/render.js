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
  if (typeof module !== 'undefined' && module.exports) require('./containers.js');
  const {parse:parseContainer,parseLines,offsets:childOffsets,MAX_DEPTH} = MF.containers;

  /** Lex and render a fragment of already-extracted lines. */
  function renderLines(lines, opts, depth, preserveBlanks, offsets, markParts, fragment) {
    if (depth > MAX_DEPTH) return '<pre class="mf-pre">' + esc(lines.join('\n')) + '</pre>';
    fragment = fragment || parseLines(lines, opts);
    var sub = fragment.li, bs = fragment.blocks;
    var out = [];
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.raw == null) b.raw = sub.sliceLines(b.start, b.end);
      const tight = b.quoteTight && inline.isLiveRich(opts) ? ' data-mf-quote-tight="1"' : '';
      if (b.type === 'blank') {
        if (preserveBlanks || (b.placeholder && opts?.live && !opts.forExport && !opts.forClipboard && !opts.forPlainText)) {
          const attr = b.explicit && inline.isLiveRich(opts) ? ' data-mf-quote-empty="1"' : '';
          out.push('<p class="mf-p"' + attr + tight + '><br></p>');
        }
        continue;
      }
      var html = renderBlock(sub, b, opts, depth + 1, offsets && offsets.slice(b.start, b.end));
      if (tight) html = html.replace(/^<p/, '<p' + tight);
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
    const cols = opts?.forExport ? ' style="--columns:'+head.length+'"' : '';
    var h = ['<div class="mf-table-wrap"><table class="mf-table"'+cols+'><thead><tr>'];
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
    const fragment = parseContainer(b,source,opts);
    const mapped = childOffsets(sourceOffsets(li,b,offsets),source,fragment);
    return '<blockquote class="mf-quote">' + renderLines(fragment.lines, opts, depth, true, mapped, false, fragment) + '</blockquote>';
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
      const fragment = parseContainer(b,sourceLines,opts,item);
      const {lines} = fragment, first = item.start-b.start;
      if (!lines.length) continue;
      const mapped = childOffsets(starts,sourceLines,fragment,first);
      var task = '';
      if (fragment.task) {
        var done = fragment.task.checked;
        var pos = mapped[fragment.task.line] + fragment.task.column;
        const title = lines[fragment.task.line].slice(fragment.task.marker.length);
        const name = inlineText(title,{...opts,katex:false,onFootnoteRef:null,forPlainText:true}).trim() || '任务';
        const label = ' aria-label="' + esc(name) + '"';
        task = opts && (opts.forClipboard || opts.forExport)
          ? '<input type="checkbox" disabled' + label + (done ? ' checked' : '') + '>'
          : '<input type="checkbox" class="mf-task" data-task="1" data-task-at="' + pos + '"' + label + (done ? ' checked' : '') + '>';
      }
      var bodyHtml = renderLines(lines, opts, depth, false, mapped, false, fragment);
      let syntax = '';
      if (live) {
        const prefix = sourceLines[first].slice(0,item.prefix);
        // The first entry identifies the marker that owned the indentation.
        if (lines.length > 1) {
          const saved = MF.containers.prefixes(sourceLines,first,lines,' '.repeat(item.indent),true);
          if (saved) syntax += ' data-mf-indents="'+esc(saved)+'"';
        }
        const expected = b.ordered ? (b.startNum + n) + '.' : '-';
        if (prefix !== expected+' ') syntax += ' data-mf-prefix="'+esc(prefix)+'"';
        if (b.ordered && !prefix.trim().startsWith(String(b.startNum+n))) syntax += ' data-mf-number="'+(b.startNum+n)+'"';
        if (fragment.task) {
          const box = fragment.task.marker;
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
      return lines.map(line => MF.dedent(line,4)).join('\n');
    }
    var end = lines.length;
    if (b.closed && end > 1 && FENCE_HEAD.test(lines[end - 1])) end--;
    var fenceIndent = MF.indentOf(lines[0] || '');
    var bodyLines = lines.slice(1, end);
    if (fenceIndent > 0) bodyLines = bodyLines.map(line => MF.dedent(line,fenceIndent));
    return bodyLines.join('\n');
  }

  function renderCode(li, b, opts, depth) {
    var body = codeBody(li, b);
    if (opts && opts.forClipboard) return '<pre><code>' + esc(body) + '</code></pre>';
    var lang = b.lang || '';
    if (lang === 'mermaid') {
      const source = '<pre class="mf-pre cm-s-inner">' + esc(body) + '</pre>';
      return '<div class="mf-mermaid" lang="mermaid">' + (opts?.diagram ? opts.diagram(body,source) : source) + '</div>';
    }
    var bar = opts?.forExport ? '' : '<div class="mf-code-bar"><span class="mf-code-lang">' + (lang ? esc(lang) : 'text') + '</span>' +
              '<button type="button" class="mf-copy" data-copy="1">复制</button></div>';
    var head = !opts?.forExport && depth && !b.indented && MF.blockLinesT(li, b)[0];
    var attr = head ? ' data-mf-fence="' + esc(head) + '"' : '';
    return '<div class="mf-code-wrap"' + attr + ' data-lang="' + esc(lang) + '">' + bar +
           '<pre class="mf-pre cm-s-inner md-fences"><code>' + MF.highlight(body, lang) + '</code></pre></div>';
  }

  /* -------------------------------- math -------------------------------- */

  function renderMath(li,b,opts) {
    const parts = MF.blockSyntax.parseMathRaw(MF.blockSyntax.rawBody(MF.blockText(li,b)));
    return renderMathBody(parts.body,opts,parts);
  }

  function renderMathBody(raw,opts,parts) {
    let attr = '';
    if (!opts?.forExport && !opts?.forClipboard) {
      attr = ' data-mf-tex="'+esc(raw)+'"';
      if (parts && parts.open !== '$$\n') attr += ' data-mf-open="'+esc(parts.open)+'"';
      if (parts && parts.close !== '\n$$') attr += ' data-mf-close="'+esc(parts.close)+'"';
    }
    const {html,error} = inline.typeset(raw,opts,true);
    if (html) return '<div class="mf-math-block"' + attr + '>' + html + '</div>';
    if (error) return '<div class="mf-math-block mf-math-raw mf-math-error"' + attr +
      ' data-mf-error="'+esc(error)+'" title="'+esc(error)+'">'+esc(raw)+'</div>';
    return '<div class="mf-math-block mf-math-raw"' + attr + ' title="LaTeX source (KaTeX not loaded)">' + esc(raw) + '</div>';
  }

  /* --------------------------- raw html block --------------------------- */

  var HTML_VISUAL_TAG = /<(?:img|svg|canvas|video|audio|iframe|hr|input|button|select|textarea|table|details|object|embed|progress|meter)(?:[\s/>]|$)/i;
  var HTML_NONVISUAL_BLOCK = /<(style|script|template|head|noscript)(?:[\s>][^>]*)?>[\s\S]*?<\/\1\s*>/gi;
  var HTML_COMPLETE_TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![A-Za-z][^>]*>|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/g;

  // Preserve offsets while skipping complete tokens, including quoted '>'.
  // An open comment or attribute can absorb later blocks in a single HTML page.
  function unfinishedHtml(raw) {
    const at = raw.replace(HTML_COMPLETE_TOKEN,t=>' '.repeat(t.length)).search(/<[a-zA-Z/!?]/);
    if (at < 0) return null;
    const line = raw.slice(0,at).split('\n').length;
    const last = raw.trimEnd().split('\n').length;
    return {at,where:'第 '+line+' 行'+(last>line?'至第 '+last+' 行':'')};
  }

  function isZeroVisualHtml(rendered) {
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
      if (b.commentTrailing && (opts?.forClipboard || opts?.forExport)) {
        const body = raw.replace(/\r?\n$/,'');
        const parts = MF.containers.commentParts(body,b);
        if (parts) {
          const tail = inline.render(parts[3],opts);
          const html = opts.forClipboard ? tail : parts[1]+parts[2]+tail+raw.slice(body.length);
          return parts.unclosed && opts.isolateHtml ? opts.isolateHtml(html) : html;
        }
      }
      if (opts && opts.forClipboard) return '';
      var liveComment = !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText);
      if (liveComment) {
        var trimmedRaw = raw.replace(/\r?\n$/, '').replace(/\r\n?/g, '\n');
        var cm = MF.containers.commentParts(trimmedRaw,b);
        if (cm) {
          var tail = cm[3] ? inline.render(cm[3], opts) : '';
          if (cm.unclosed) {
            const spacing = cm.unclosed.includes('\u200b') ? ' data-mf-spacing="\u200b"' : '';
            tail += '<span class="mf-inline-html-raw mf-html-source" data-mf-html-kind="comment"'+spacing+
              ' data-mf-error="注释缺少 --&gt;，下方文字将从导出和复制的正文中省略。">'+esc(cm.unclosed)+'</span>';
          }
          return '<p class="mf-p mf-comment-block">' + esc(cm[1]) + inline.renderCommentSpan(cm[2]) + tail + '</p>';
        }
      }
      return opts && opts.sanitize === false ? raw : MF.sanitizeFragment(raw);
    }
    const issue = unfinishedHtml(raw);
    if (issue && (opts?.forExport || opts?.forClipboard)) {
      // Never turn a private comment into visible prose. Omit just the
      // unfinished tail of this block, and keep the Markdown intact.
      raw = raw.slice(0,issue.at);
    }
    var rendered = MF.sanitizeFragment(raw,opts);
    if (issue && opts?.isolateHtml) rendered = opts.isolateHtml(rendered);
    var liveRich = !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText);
    var sanitizedOnly = (!opts || opts.sanitize !== false) &&
      /^ {0,3}<(?:script|style|textarea)(?:[\s>]|$)/i.test(raw) && !/<[a-zA-Z]/.test(rendered);
    if (liveRich && (issue || sanitizedOnly || isZeroVisualHtml(rendered))) {
      const warning = issue ? ' data-mf-error="HTML 区块'+issue.where+'有未闭合的标签或注释"' : '';
      return '<div class="mf-html mf-html-source" data-mf-html-fallback="1"'+warning+'><pre class="mf-html-source-code">' +
             esc(raw.replace(/\r?\n$/, '')) + '</pre></div>';
    }
    return '<div class="mf-html">' + rendered + '</div>';
  }

  /* ----------------------------- frontmatter ---------------------------- */

  function frontmatterBody(li, b) {
    return MF.blockText(li, b).replace(/^---[ \t]*\r?\n?/, '').replace(/\r?\n?---[ \t]*(?:\r?\n)?$/, '');
  }

  function mathBody(li, b) {
    return MF.blockSyntax.parseMathRaw(MF.blockText(li,b)).body.trim();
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

  // Only a generated ellipsis can stand for hidden source. Reference
  // definitions also show a suffix so similar images can be told apart.
  function foldImageUrl(url, keepTail = false) {
    if (!url || url.length <= 96 || !/^data:image\//i.test(url) || url.includes('…')) return url;
    return keepTail ? url.slice(0,34)+'…'+url.slice(-8) : url.slice(0,32)+'…';
  }

  // An edit to the label or title can reuse the previous projection.
  function refDefImage(parts, previous) {
    if (!parts) return null;
    if (previous && parts.url === previous.url) return previous;
    const short = foldImageUrl(parts.url,true);
    return short === parts.url ? null : {url:parts.url, short};
  }

  function renderRefDefSyntaxHtml(parts, fallbackText, image = refDefImage(parts)) {
    if (!parts) {
      return '<span class="mf-refdef-syntax-raw">' + esc(fallbackText || '') + '</span>';
    }
    const urlText = image?.short ?? parts.url;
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

  function imagePreviewInfo(image,length) {
    const limit = 600;
    const size = image && dataSize(image.dataBytes);
    const meta = image && image.mime+' · '+size;
    const summary = image ? 'Base64 内嵌图片 · '+meta : '图片地址尚不完整';
    const notice = length > limit ? '仅显示源码前 '+limit+' 字符'+(size ? ' · 共 '+size : '') : '';
    return {limit,size,meta,summary,notice};
  }

  function renderRefDef(li, b, opts) {
    if (opts && (opts.forExport || opts.forClipboard)) return '';

    var label = '<span class="mf-refdef-label"><span class="mf-refdef-bracket">[</span>' + esc(b.label) + '<span class="mf-refdef-bracket">]</span></span>';
    if (!b.isDataImg) {
      var title = b.title == null ? '' : '<span class="mf-refdef-title">' + esc(b.title) + '</span>';
      return '<div class="mf-refdef mf-refdef-link" contenteditable="false">' + label +
             '<a class="mf-link mf-refdef-url" ' + inline.urlAttribute('href',b.url,opts) + ' target="_blank" rel="noopener noreferrer">' +
             esc(b.url) + '</a>' + title + '</div>';
    }

    var url = esc(inline.resolveUrl(b.url, opts, true));
    var sourceLength = MF.blockCharLen(li, b);
    const {limit,size,meta,summary,notice} = imagePreviewInfo(b,sourceLength);
    var start = li.lineStart(b.start);
    var prefix = b.raw == null
      ? li.text.slice(start, start + Math.min(sourceLength, limit))
      : b.raw.slice(0, limit);
    var parts = refDefPartsFromBlock(li, b);
    var syntaxHtml = renderRefDefSyntaxHtml(parts,prefix);
    var ariaLabel = 'Base64 图片引用 [' + esc(b.label) + ']（' + esc(meta) + '），点击展开';
    return '<div class="mf-refdef mf-refdef-data" contenteditable="false" data-mf-refdef-mime="' + esc(b.mime) + '" data-mf-refdef-size="' + esc(size) + '">' +
           '<div class="mf-refdef-chip" role="button" tabindex="0" aria-expanded="false" aria-label="' + ariaLabel + '">' +
           '<img class="mf-refdef-thumb" src="' + url + '" alt="">' + label +
           '<span class="mf-refdef-meta">' + esc(meta) + '</span>' +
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
           '<span class="mf-refdef-meta-full">' + esc(summary) + '</span>' +
           (notice ? '<span class="mf-refdef-truncated">' + esc(notice) + '</span>' : '') +
           '<button type="button" class="mf-refdef-edit" data-refdef-edit="1">编辑完整源码</button>' +
           '</div></div></div></div>';
  }

  /* ------------------------------- headings ----------------------------- */

  // Record only syntax that isn't represented by the live text. Paragraphs
  // in quotes, lists and footnotes arrive here after their outer prefixes
  // have been removed, so each level only owns its own whitespace.
  function prose(li, b, opts) {
    const lines = MF.blockLinesT(li,b);
    const live = inline.isLiveRich(opts);
    const underline = b.setext ? lines.pop() : null;
    let attrs = '', indents;
    const text = lines.map((line,i) => {
      const {start,end} = MF.containers.proseLine(b,line);
      if (live && b.type === 'heading' && !b.setext) {
        const prefix = line.slice(0,start), suffix = line.slice(end);
        if (prefix !== '#'.repeat(b.level)+' ' || suffix) {
          attrs += ' data-mf-heading="'+esc(JSON.stringify({prefix,suffix}))+'"';
        }
      } else if (live && start) {
        if (i === 0) attrs += ' data-mf-indent="'+line.slice(0,start)+'"';
        else (indents ??= [])[i] = line.slice(0,start);
      }
      return line.slice(start,end);
    }).join('\n');
    if (live && underline) attrs += ' data-mf-heading="'+esc(JSON.stringify({prefix:'',suffix:'\n'+underline}))+'"';
    return {text,attrs,options:indents ? {...opts,indents} : opts};
  }

  function renderFootnote(li, b, opts, depth, offsets) {
    var raw = MF.blockText(li, b);
    const source = MF.blockLinesT(li,b), fragment = parseContainer(b,source,opts);
    const id = esc(b.footnoteId);
    const mapped = childOffsets(sourceOffsets(li,b,offsets),source,fragment);
    var exportOnly = opts && (opts.forClipboard || opts.forExport);
    const target = opts?.exportAnchors?.id('fn-'+b.footnoteId) ?? 'fn-'+id;
    var body = renderLines(fragment.lines,opts,depth,false,mapped,!exportOnly,fragment);
    var open = '<div class="mf-footnote-def" id="' + target + '"';
    if (exportOnly) {
      const back = opts.footnoteReturns?.(b.footnoteId) || '';
      return open + '><span>[' + id + ']</span><div>' + body + '</div>' + back + '</div>';
    }
    return open + ' data-fn-id="' + id + '" data-mf-fn-source="' + esc(JSON.stringify(raw)) + '">' +
      '<span class="mf-fn-label" contenteditable="false" title="[^' + id + ']:">[' + id + ']</span>' +
      '<div class="mf-fn-body">' + (body || '<p class="mf-p"><br></p>') + '</div>' +
      '<a class="mf-fn-back" href="#fnref-' + id + '" contenteditable="false" aria-label="返回脚注 ' + id + ' 的引用处" title="返回引用处">↩</a></div>';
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
        const {text:hText,attrs,options} = prose(li,b,opts);
        const hLiveEmpty = inline.isLiveRich(opts) && !hText.trim();
        const hAttrs = hLiveEmpty ? ' data-mf-empty-hashes="' + new Array(lvl + 1).join('#') + ' "' : attrs;
        const target = opts?.exportAnchors?.id('h-'+b.id) ?? 'h-'+b.id;
        return '<h' + lvl + ' class="mf-h mf-h' + lvl + (hLiveEmpty ? ' mf-h-empty' : '') + '" id="' + target + '"' + hAttrs + '>' +
               (hLiveEmpty ? '<br>' : inline.render(hText, options)) + '</h' + lvl + '>';
      }
      case 'paragraph': {
        if (b.empty) return '<p class="mf-p"><br></p>';
        const {text,attrs,options} = prose(li,b,opts);
        return '<p class="mf-p"'+attrs+'>' + inline.render(text, options) + '</p>';
      }
      case 'code':        return renderCode(li, b, opts, depth);
      case 'refdef':      return renderRefDef(li, b, opts);
      case 'footnote':    return renderFootnote(li, b, opts, depth, offsets);
      case 'quote':       return renderQuote(li, b, opts, depth, offsets);
      case 'list':        return renderList(li, b, opts, depth, offsets);
      case 'table':       return renderTable(li, b, opts);
      case 'math': return opts?.math === false ?
        '<p class="mf-p">'+inline.render(MF.blockSyntax.rawBody(MF.blockText(li,b)),opts)+'</p>' : renderMath(li,b,opts);
      case 'html':        return renderHtml(li, b, opts);
      case 'frontmatter': return (opts && opts.frontmatter === false) ? '<pre class="mf-frontmatter-raw">' + MF.escapeHtml(MF.blockText(li, b)) + '</pre>' : renderFrontmatter(li, b, opts);
      case 'hr':          return '<hr class="mf-hr">';
      default:            return '';
    }
  }

  const {plainText:inlineText,htmlToText} = inline;

  function plainLines(fragment, opts, depth, separator) {
    if (depth > MAX_DEPTH) return fragment.lines.join('\n');
    return fragment.blocks.filter(function (b) { return b.type !== 'blank' && b.type !== 'refdef'; })
      .map(function (b) { return plainBlock(fragment.li, b, opts, depth + 1); }).join(separator);
  }

  function plainBlock(li, b, opts, depth) {
    switch (b.type) {
      case 'blank': return '';
      case 'refdef': return '';
      case 'hr': return '---';
      case 'code': return codeBody(li, b);
      case 'math': return opts?.math === false ?
        inlineText(MF.blockSyntax.rawBody(MF.blockText(li,b)),opts) : mathBody(li,b);
      case 'frontmatter': return frontmatterBody(li, b);
      case 'heading': return inlineText(prose(li,b).text, opts);
      case 'paragraph': {
        if (b.empty) return '';
        return inlineText(prose(li,b).text, opts);
      }
      case 'footnote':
      case 'quote':
        return plainLines(parseContainer(b,MF.blockLinesT(li,b),opts),opts,depth,'\n\n');
      case 'list': {
        const source = MF.blockLinesT(li,b);
        return b.items.filter(item => item.end > item.start)
          .map(item => plainLines(parseContainer(b,source,opts,item),opts,depth,'\n')).join('\n');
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
        if (b.commentTrailing) {
          const parts = MF.containers.commentParts(html,b);
          if (parts) return inlineText(parts[3],opts);
        }
        // The same unfinished tail is omitted by renderHtml for rich copies.
        const issue = unfinishedHtml(html);
        if (issue) html = html.slice(0,issue.at);
        return htmlToText(opts.sanitize === false ? html : MF.sanitizeFragment(html));
      }
      default: return '';
    }
  }

  function blockToPlainText(li, b, opts) {
    return plainBlock(li, b, Object.assign({}, opts, { katex: false, forPlainText: true }), 0);
  }

  // Whole blocks already have exact source ranges. Keep the walk inside
  // the renderer so a single copy doesn't create a proxy for every object.
  function* clipboardSteps(doc, from, to, opts, edges) {
    const markdown = doc.serialize(from,Math.max(0,to-from));
    if (!opts) return {markdown};
    const withHtml = !opts.forPlainText && markdown.length + edges <= 4 * 1024 * 1024;
    const plain = {...opts,katex:false,forClipboard:false,forPlainText:true};
    const text = [], html = [];
    // Reports often repeat a header, row or boilerplate between changing
    // sections. Keep only the last example per kind during this one copy.
    const recent = withHtml ? null : Object.create(null);
    for (let idx = from; idx < to; idx++) {
      if (idx > from && (idx-from)%256 === 0) yield (idx-from)/(to-from);
      const b = doc.getBlock(idx);
      if (b.empty || b.type === 'blank' || b.type === 'refdef') continue;
      const raw = recent && MF.blockText(doc.li,b);
      const prev = recent?.[b.type];
      if (prev && prev.raw === raw) text.push(prev.value);
      else {
        const value = plainBlock(doc.li,b,plain,0);
        if (recent) recent[b.type] = {raw,value};
        text.push(value);
      }
      if (withHtml) html.push(renderBlock(doc.li,b,opts,0));
    }
    return {markdown,withHtml,text:text.length ? text.join('\n\n') : null,html:html.join('\n')};
  }

  /** Render a whole document - used only for export/print, never for the live view. */
  function renderDocument(li, blocks, opts) {
    opts = Object.assign({}, opts);
    if (opts.forExport === undefined) opts.forExport = true;
    if (opts.forExport) opts.footnoteRefs ??= new Map();
    if (opts.refs === undefined) opts.refs = MF.collectRefDefs(li, blocks);
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].type === 'blank') continue;
      var html = renderBlock(li, blocks[i], opts, 0);
      if (html && opts.inspect) opts.inspect(html);
      if (html) out.push(html);
    }
    return out.join('\n');
  }

  MF.renderMathBody = renderMathBody;
  MF.codeBody = codeBody;
  MF.renderBlock = renderBlock;
  MF.blockToPlainText = blockToPlainText;
  MF.clipboardSteps = clipboardSteps;
  MF.clipboardBlocks = (...args) => MF.work.finish(clipboardSteps(...args));
  MF.renderDocument = renderDocument;
  MF.renderLines = renderLines;
  MF.foldImageUrl = foldImageUrl;
  MF.refDefImage = refDefImage;
  MF.imagePreviewInfo = imagePreviewInfo;
  MF.parseRefDefParts = parseRefDefParts;
  MF.renderRefDefSyntaxHtml = renderRefDefSyntaxHtml;

})(typeof window !== 'undefined' ? window : globalThis);
