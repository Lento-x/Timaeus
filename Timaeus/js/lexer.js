/*!
 * MarkFlow - block lexer
 * ---------------------------------------------------------------------------
 * Splits a Markdown document into top-level blocks carrying exact line ranges.
 *
 * Why this shape:
 *  - The document text is stored exactly once. Lines are addressed by offset
 *    and never materialised into an array of strings, which roughly halves peak
 *    memory on multi-megabyte files.
 *  - Lexing is a single forward pass over lines with no backtracking: O(n).
 *  - Lexing can be suspended at safe boundaries so the UI thread never freezes,
 *    and can be re-run on one block so an edit costs O(block), not O(document).
 *  - Blocks partition the document with no gaps, so concatenating their raw
 *    source reproduces the original bytes exactly (lossless round-trip).
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  if (typeof module !== 'undefined' && module.exports) require('./work.js');

  /* ====================================================================== *
   * Line index - offset table instead of an array of line strings
   * ====================================================================== */
  function LineIndex(text) {
    this.text = text;
    var starts = [0];
    var i = text.indexOf('\n');
    while (i !== -1) {
      starts.push(i + 1);
      i = text.indexOf('\n', i + 1);
    }
    this.starts = starts;
    this.count = starts.length;
  }

  LineIndex.prototype.lineStart = function (i) { return this.starts[i]; };

  LineIndex.prototype.position = function (offset, base = 0) {
    let lo = 0, hi = this.count;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.starts[mid] <= offset) lo = mid;
      else hi = mid;
    }
    return {line:base + lo,ch:offset - this.starts[lo]};
  };

  /** Offset just past the last content character of line i (excludes CR/LF). */
  LineIndex.prototype.lineEnd = function (i) {
    var e = (i + 1 < this.count) ? this.starts[i + 1] - 1 : this.text.length;
    if (e > this.starts[i] && this.text.charCodeAt(e - 1) === 13) e--;
    return e;
  };

  /** Content of line i without its line terminator. */
  LineIndex.prototype.get = function (i) {
    if (i < 0 || i >= this.count) return '';
    return this.text.slice(this.starts[i], this.lineEnd(i));
  };

  /** Exact source text of lines [a,b), including their trailing newlines. */
  LineIndex.prototype.sliceLines = function (a, b) {
    if (a < 0) a = 0;
    var s = this.starts[a];
    var e = (b >= this.count) ? this.text.length : this.starts[b];
    if (e < s) e = s;
    return this.text.slice(s, e);
  };

  /* ====================================================================== *
   * Line patterns
   * ====================================================================== */
  var RE = {
    blank:      /^[ \t]*$/,
    atx:        /^( {0,3})(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/,
    fence:      /^( {0,3})(\x60{3,}|~{3,})[ \t]*(.*)$/,
    hr:         /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*$/,
    quote:      /^ {0,3}>[ \t]?/,
    bullet:     /^( {0,3})([-*+])([ \t]+|$)/,
    ordered:    /^( {0,3})(\d{1,9})([.)])([ \t]+|$)/,
    setext:     /^ {0,3}(=+|-+)[ \t]*$/,
    tableDelim: /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/,
    html15:     /^ {0,3}(?:<(?:pre|script|style|textarea)(?:[\s>]|$)|<!--|<\?|<!\[CDATA\[|<![A-Za-z])/i,
    html6:      /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[\s>]|\/?>|$)/i,
    html7:      /^ {0,3}(?:<[a-zA-Z][a-zA-Z0-9-]*(?:\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[a-zA-Z][a-zA-Z0-9-]*\s*>)[ \t]*$/,
    mathFence:  /^ {0,3}\$\$/,
    indent4:    /^(?: {4}|\t)/,
    fmDelim:    /^ {0,3}(?:---|\.\.\.)[ \t]*$/,
    footnoteDef:/^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/
  };

  function normalizeRefLabel(label) {
    return String(label || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  var RASTER_IMAGE_TYPE = 'png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\\.microsoft\\.icon|tiff?';
  var DATA_IMAGE_URI = new RegExp('^data:image/(?:' + RASTER_IMAGE_TYPE + ')(?:;[^,]*)?,', 'i');
  var BASE64_IMAGE_URI = new RegExp('^data:image/(' + RASTER_IMAGE_TYPE + ');base64,', 'i');
  var REF_LABEL = /^ {0,3}\[((?:\\[^\r\n]|[^\[\]\\\r\n])+)\]:/;
  var REF_BARE_URL = /[^\s<>]+/y;

  function skipHorizontalSpace(line, at) {
    while (line.charAt(at) === ' ' || line.charAt(at) === '\t') at++;
    return at;
  }

  function parseRefDestination(line, at) {
    var start = skipHorizontalSpace(line, at);
    var url, end;
    if (line.charAt(start) === '<') {
      var closeAngle = line.indexOf('>', start + 1);
      if (closeAngle === -1) return null;
      url = line.slice(start + 1, closeAngle);
      if (/[<\r\n]/.test(url)) return null;
      end = closeAngle + 1;
    } else {
      REF_BARE_URL.lastIndex = start;
      var urlMatch = REF_BARE_URL.exec(line);
      if (!urlMatch || !/[:/#.\\]/.test(urlMatch[0])) return null;
      url = urlMatch[0];
      end = REF_BARE_URL.lastIndex;
    }

    var titleStart = skipHorizontalSpace(line, end);
    var title = null;
    if (titleStart < line.length) {
      if (titleStart === end) return null;
      var opening = line.charAt(titleStart);
      if (opening !== '"' && opening !== "'" && opening !== '(') return null;
      var closing = opening === '(' ? ')' : opening;
      var pos = titleStart + 1;
      while (pos < line.length && line.charAt(pos) !== closing) {
        var ch = line.charAt(pos);
        if (ch === '\r' || ch === '\n' || (opening === '(' && ch === '(')) return null;
        pos += ch === '\\' ? 2 : 1;
      }
      if (line.charAt(pos) !== closing || skipHorizontalSpace(line, pos + 1) !== line.length) return null;
      title = line.slice(titleStart + 1, pos)
        .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/g, '$1');
    }
    return { url: url, title: title };
  }

  function parseRefDefLine(li, i, line, opts) {
    if (!/^ {0,3}\[/.test(line) || (opts.footnotes !== false && /^ {0,3}\[\^/.test(line))) return null;
    var match = REF_LABEL.exec(line.slice(0, 512));
    if (!match) return null;
    var label = match[1];
    var labelKey = normalizeRefLabel(label);
    if (!labelKey) return null;

    var at = skipHorizontalSpace(line, match[0].length);
    var end = i + 1;
    if (at === line.length && end < li.count) {
      line = li.get(end++);
      // A second definition cannot supply the first one's destination.
      if (REF_LABEL.test(line.slice(0, 512))) return null;
      at = 0;
    }
    var dest = parseRefDestination(line, at);
    if (!dest) return null;

    var url = dest.url;
    var isDataUri = /^data:/i.test(url);
    var image = isDataUri ? BASE64_IMAGE_URI.exec(url) : null;
    var mime = image ? image[1].toUpperCase() : '';
    if (mime === 'JPG') mime = 'JPEG';
    if (mime === 'TIF') mime = 'TIFF';
    if (mime === 'X-ICON' || mime === 'VND.MICROSOFT.ICON') mime = 'ICO';
    return {
      end: end,
      label: label, labelKey: labelKey, url: url, title: dest.title,
      isDataUri: isDataUri, isDataImg: !!image,
      mime: mime, dataBytes: image ? Math.round((url.length - image[0].length) * 3 / 4) : 0
    };
  }

  function scanRefDef(li, i, hardTo, line, opts) {
    var def = parseRefDefLine(li, i, line, opts);
    if (!def || def.end > hardTo) return null;
    return { end: def.end, block: mkBlock('refdef', i, def.end, def) };
  }

  /** Visual indent width of a line, expanding tabs to 4-column stops. */
  function indentOf(line) {
    var n = 0;
    for (var k = 0; k < line.length; k++) {
      var c = line.charCodeAt(k);
      if (c === 32) n++;
      else if (c === 9) n += 4 - (n % 4);
      else break;
    }
    return n;
  }

  /**
   * Identity of a line's list marker: the bullet char, or the ordered delimiter.
   * CommonMark only lets markers of the SAME identity continue one list, so
   * "- foo" followed by "1. bar" is two lists, not one.
   */
  function markerKey(line) {
    var b = RE.bullet.exec(line);
    if (b) return b[2];
    var o = RE.ordered.exec(line);
    if (o) return o[3];
    return null;
  }

  // Single-line empty paired HTML tag (e.g. <div></div> or <div></div>紧跟正文), excluding visual/Type-1/dangerous tags.
  var HTML_EMPTY_PAIR_RE = /^ {0,3}<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>[ \t]*<\/\1[ \t]*>(.*)$/i;
  var HTML_KEEP_EMPTY_TAG = /^(?:pre|script|style|textarea|iframe|details|svg|canvas|video|audio|object|embed|input|button|select|progress|meter|title|xmp|noembed|noframes|plaintext)$/i;
  var HTML6_KEEP_SINGLE_TAG = /^(?:hr|iframe|details|base|basefont|col|link|param|track|title|noframes|form|frame|frameset)$/i;

  // CommonMark §4.6 HTML block start (Types 1-7):
  // - Types 1-5: pre/script/style/textarea, comments, PI, declarations, CDATA
  // - Type 6: standard HTML block tags
  // - Type 7: complete single-line opening/closing tag (must have closing '>')
  // Unclosed non-block fragments like '<shifou sdf', orphan closing tags ('</div>'),
  // single-line empty containers ('<div></div>', '<div></div>紧跟正文'), standalone '<br>'/'<wbr>',
  // and inline HTML '<img>' stay in rich paragraphs for boxless editing.
  function startsHtmlBlock(line) {
    var i = 0;
    while (i < 3 && line.charCodeAt(i) === 32) i++;
    if (line.charCodeAt(i) !== 60) return false;
    if (line.charCodeAt(i + 1) === 47) return false; // orphan closing tag (e.g. </div>, </span>, </details>)
    if (/^ {0,3}<u>.*<\/u>/i.test(line)) return false;
    if (/^ {0,3}<img(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*>/i.test(line)) return false;
    if (/^ {0,3}<(?:br|wbr)\s*\/?>[ \t]*$/i.test(line)) return false;
    // A single-line HTML comment followed by non-whitespace text (e.g. "<!-- 注释 -->紧跟正文")
    // stays in a normal rich paragraph so both comment and trailing prose render and edit seamlessly.
    if (line.slice(i, i + 4) === '<!--') {
      var closeAt = line.indexOf('-->', i + 2);
      if (closeAt >= 0 && line.slice(closeAt + 3).trim() !== '') return false;
    }
    var emptyPair = HTML_EMPTY_PAIR_RE.exec(line);
    if (emptyPair && !HTML_KEEP_EMPTY_TAG.test(emptyPair[1])) return false;
    return RE.html15.test(line) || RE.html6.test(line) || RE.html7.test(line);
  }

  /** True when a line unambiguously begins a new block (blocks lazy continuation). */
  function startsNewBlock(line, opts) {
    return RE.blank.test(line) || RE.atx.test(line) || RE.fence.test(line) ||
           RE.hr.test(line) || RE.quote.test(line) || RE.mathFence.test(line) ||
           startsHtmlBlock(line) || (opts.footnotes !== false && RE.footnoteDef.test(line));
  }

  // An omitted quote marker or indentation is legal only as long as
  // this line cannot start a different block. Writing uses the same test.
  function lazyContinuation(li, i, line, opts) {
    return !startsNewBlock(line,opts) && !markerKey(line) && !RE.setext.test(line) &&
      !parseRefDefLine(li,i,line,opts);
  }

  /* ====================================================================== *
   * Blocks
   * ====================================================================== */
  var uid = 1;

  // A null raw value refers to the original lines. Keep the same record for
  // headings, paragraphs and separators. Adding level and text only to headings
  // slowed full serialization after an edit (see bench:edit, serializeMs).
  function mkBlock(type, start, end, extra) {
    const block = { id: uid++, type, start, end, raw: null, level: 0, text: null };
    return extra ? Object.assign(block, extra) : block;
  }

  function createEmptyParagraph(line, hadNl) {
    line = line || 0;
    return mkBlock('paragraph', line, line + 1, { raw: '', empty: true, hadNl: !!hadNl });
  }

  function makeBlankBlock(line, raw) {
    line = line || 0;
    return mkBlock('blank', line, line + 1, { raw });
  }

  /** Source text of a block, materialised on first use. */
  function blockRaw(li, b) {
    if (b.raw === null || b.raw === undefined) b.raw = li.sliceLines(b.start, b.end);
    return b.raw;
  }

  /**
   * Source text WITHOUT caching. Rendering uses this so that scrolling through a
   * huge document does not progressively materialise every block it passes and
   * silently double peak memory. Only blocks that are actually edited keep raw.
   */
  function blockText(li, b) {
    return (b.raw !== null && b.raw !== undefined) ? b.raw : li.sliceLines(b.start, b.end);
  }

  /** Character length of a block computed from offsets - no allocation at all. */
  function blockCharLen(li, b) {
    if (b.raw !== null && b.raw !== undefined) return b.raw.length;
    var s = li.lineStart(b.start);
    var e = (b.end >= li.count) ? li.text.length : li.lineStart(b.end);
    return e - s;
  }

  function blockLinesT(li, b) {
    var out = blockText(li, b).split('\n');
    if (out.length && out[out.length - 1] === '') out.pop();
    for (var i = 0; i < out.length; i++) {
      var l = out[i];
      if (l.length && l.charCodeAt(l.length - 1) === 13) out[i] = l.slice(0, -1);
    }
    return out;
  }

  /** Lines of a block without terminators (caching variant). */
  function blockLines(li, b) {
    var out = blockRaw(li, b).split('\n');
    if (out.length && out[out.length - 1] === '') out.pop();
    for (var i = 0; i < out.length; i++) {
      var l = out[i];
      if (l.length && l.charCodeAt(l.length - 1) === 13) out[i] = l.slice(0, -1);
    }
    return out;
  }

  /* ====================================================================== *
   * Block scanners.
   * Each one searches to the real end of the document (hardTo) so a chunk
   * boundary can never truncate a block; the caller's softTo only decides where
   * to stop STARTING new blocks.
   * ====================================================================== */

  function scanFrontmatter(li, i, hardTo) {
    var j = i + 1;
    while (j < hardTo && !RE.fmDelim.test(li.get(j))) j++;
    if (j >= hardTo) return null;
    j++;
    return { end: j, block: mkBlock('frontmatter', i, j) };
  }

  function closingFence(fence, flags) {
    var ch = fence.charAt(0) === '~' ? '~' : '\\x60';
    return new RegExp('^ {0,3}(' + ch + '{' + fence.length + ',})[ \\t]*$', flags);
  }

  function scanFence(li, i, hardTo, m) {
    var info = m[3].trim();
    var closeRe = closingFence(m[2]);
    var j = i + 1;
    var closed = false;
    while (j < hardTo) {
      if (closeRe.test(li.get(j))) { closed = true; j++; break; }
      j++;
    }
    return {
      end: j,
      block: mkBlock('code', i, j, {
        lang: (info.split(/[ \t]+/)[0] || '').toLowerCase(),
        info: info,
        closed: closed,
        indented: false
      })
    };
  }

  function scanMath(li, i, hardTo) {
    var first = li.get(i).trim();
    if (first.length > 2 && first.indexOf('$$', 2) !== -1) {
      return { end: i + 1, block: mkBlock('math', i, i + 1, { oneLine: true }) };
    }
    var j = i + 1;
    var closed = false;
    while (j < hardTo) {
      if (li.get(j).indexOf('$$') !== -1) { j++; closed = true; break; }
      j++;
    }
    return { end: j, block: mkBlock('math', i, j, { oneLine: false, closed: closed }) };
  }

  function scanQuote(li, i, hardTo, opts) {
    var j = i;
    while (j < hardTo) {
      var l = li.get(j);
      // Only a marked blank line belongs to the quote. An unmarked
      // blank ends the container even when another quote follows.
      if (RE.blank.test(l)) break;
      if (RE.quote.test(l)) { j++; continue; }
      if (lazyContinuation(li,j,l,opts)) { j++; continue; }
      break;
    }
    if (j === i) j = i + 1;
    return { end: j, block: mkBlock('quote', i, j) };
  }

  function listMarker(line) {
    var m = RE.ordered.exec(line) || RE.bullet.exec(line);
    if (!m) return null;
    var ordered = m.length === 5;
    var gap = m[ordered ? 4 : 3];
    var width = m[0].length - gap.length;
    var column = width;
    for (var i = 0; i < gap.length; i++) column += gap.charAt(i) === '\t' ? 4 - (column % 4) : 1;
    var padding = column - width;
    return { ordered: ordered, indent: width + (padding > 4 ? 1 : padding || 1),
      start: width + (padding > 4 ? 1 : gap.length), marker: m[ordered ? 3 : 2], number: ordered ? Number(m[2]) : 1 };

  }

  function scanList(li, i, hardTo, opts) {
    var first = listMarker(li.get(i));
    var marker = first;
    var items = [];
    var itemStart = i;
    var tight = true;
    var j = i + 1;

    while (j < hardTo) {
      var l = li.get(j);

      if (RE.blank.test(l)) {
        var k = j;
        while (k < hardTo && RE.blank.test(li.get(k))) k++;
        if (k >= hardTo) break;
        var nk = li.get(k);
        var nkIndent = indentOf(nk);
        var continues = nkIndent >= marker.indent || markerKey(nk) === first.marker;
        if (continues) { tight = false; j = k; continue; }
        break;
      }

      var ind = indentOf(l);
      if (ind >= marker.indent) { j++; continue; }

      var next = listMarker(l);
      if (next && !RE.hr.test(l)) {
        if (next.marker !== first.marker) break;
        items.push({ start: itemStart, end: j, prefix: marker.start, indent: marker.indent });
        itemStart = j;
        marker = next;
        j++;
        continue;
      }

      if (lazyContinuation(li,j,l,opts)) { j++; continue; }
      break;
    }

    items.push({ start: itemStart, end: j, prefix: marker.start, indent: marker.indent });

    return {
      end: j,
      block: mkBlock('list', i, j, {
        ordered: first.ordered,
        marker: first.marker,
        startNum: first.number,
        contentIndent: first.indent,
        tight: tight,
        items: items
      })
    };
  }

  // Original cell boundaries, including padding and surplus GFM cells.
  function tableCellSpans(raw) {
    var spans = [], start = raw.search(/\S/);
    if (raw[start] === '|') start++;
    for (var i = start; i < raw.length; i++) {
      if (raw[i] === '\\' && raw[i + 1] === '|') i++;
      else if (raw[i] === '|') { spans.push([start, i]); start = i + 1; }
    }
    if (raw.slice(start).trim() || !spans.length) spans.push([start, raw.length]);
    return spans;
  }

  // The source caret, visible text and replacement all share one cell
  // interval. In an empty cell, land between the two halves of its padding.
  function tableCellContent(raw,[from,to]) {
    const padded = raw.slice(from,to), value = padded.trim();
    const start = from + (value ? padded.indexOf(value) : Math.ceil(padded.length/2));
    return [start,start+value.length];
  }

  // A pipe escaped at the table layer belongs to the cell even inside code spans.
  function splitTableRow(line) {
    var text = line.trim();
    var cells = [], start = text.charAt(0) === '|' ? 1 : 0;
    var cell = '', pipes = start;
    for (var i = start; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '\\' && text.charAt(i + 1) === '|') {
        cell += '|';
        i++;
      } else if (ch === '|') {
        cells.push(cell.trim());
        cell = '';
        pipes++;
      } else {
        cell += ch;
      }
    }
    if (cell || !cells.length || text.charAt(text.length - 1) !== '|') cells.push(cell.trim());
    return { cells: cells, pipes: pipes };
  }

  function interruptsParagraph(line, opts) {
    var ordered = RE.ordered.exec(line);
    return startsNewBlock(line, opts) || (RE.bullet.test(line) && !/^ {0,3}[-*+][ \t]*$/.test(line)) ||
      (ordered && ordered[2] === '1' && ordered[0].length < line.length);
  }

  function scanFootnote(li, i, hardTo, match, opts) {
    var j = i + 1;
    var first = li.get(i).slice(match[0].length);
    var opener = RE.fence.exec(first);
    var fence = opener && closingFence(opener[2]);
    var lazy = !startsNewBlock(first, opts) && !markerKey(first) && !RE.indent4.test(first);
    while (j < hardTo) {
      var line = li.get(j);
      if (RE.blank.test(line)) {
        var k = j + 1;
        while (k < hardTo && RE.blank.test(li.get(k))) k++;
        if (k >= hardTo || !RE.indent4.test(li.get(k))) break;
        j = k;
        lazy = !fence;
        line = li.get(j);
      }
      if (RE.indent4.test(line)) {
        var body = line.replace(RE.indent4, '');
        if (fence) {
          if (fence.test(body)) fence = null;
        } else {
          opener = RE.fence.exec(body);
          if (opener) fence = closingFence(opener[2]);
          if (startsNewBlock(body, opts) || markerKey(body) || RE.indent4.test(body) || RE.setext.test(body)) lazy = false;
        }
      } else if (!lazy || !lazyContinuation(li,j,line,opts)) {
        break;
      }
      j++;
    }
    return { end: j, block: mkBlock('footnote', i, j, { footnoteId: match[1] }) };
  }

  function scanTable(li, i, hardTo, opts) {
    var j = i + 2;
    while (j < hardTo) {
      var line = li.get(j);
      if (startsNewBlock(line, opts) || markerKey(line) || RE.indent4.test(line) || parseRefDefLine(li, j, line, opts)) break;
      j++;
    }
    return { end: j, block: mkBlock('table', i, j) };
  }

  var HTML_TYPE1_START = /^ {0,3}<(?:pre|script|style|textarea)(?:[\s>]|$)/i;
  var HTML_TYPE1_CLOSE = /<\/(?:pre|script|style|textarea)>/i;
  var HTML_UNCLOSED_LOOKAHEAD = 200;

  // CommonMark §4.6 closing conditions for HTML block Types 1-5.
  function htmlType15CloseSpec(line) {
    if (HTML_TYPE1_START.test(line)) return { close: HTML_TYPE1_CLOSE, reopen: HTML_TYPE1_START, noNest: false, isComment: false };
    if (/^ {0,3}<!--/.test(line)) return { close: /-->/, reopen: /<!--/, noNest: true, isComment: true };
    if (/^ {0,3}<\?/.test(line)) return { close: /\?>/, reopen: /<\?/, noNest: false, isComment: false };
    if (/^ {0,3}<!\[CDATA\[/.test(line)) return { close: /\]\]>/, reopen: /<!\[CDATA\[/, noNest: false, isComment: false };
    if (/^ {0,3}<![A-Za-z]/.test(line)) return { close: />/, reopen: /^ {0,3}<![A-Za-z]/, noNest: false, isComment: false };
    return null;
  }

  // Only a genuine second opener in prose continues a comment block.
  // Code, escaped delimiters and link destinations are already tokens.
  function openCommentInProse(src,opts) {
    if (src.lastIndexOf('<!--') <= src.lastIndexOf('-->')) return -1;
    if (typeof module !== 'undefined' && module.exports) {
      require('./inline.js');
      require('./format-inline.js');
    }
    function walk(nodes,at) {
      for (const node of nodes) {
        if (node.type === 'text') {
          const pos = node.raw.indexOf('<!--');
          if (pos >= 0) return at+pos;
        } else if (node.children) {
          const pos = walk(node.children,at+node.open.length);
          if (pos >= 0) return pos;
        }
        at += node.raw.length;
      }
      return -1;
    }
    // Only structural switches may change the partition used by Save As.
    return walk(MF.inlineTree(src,{footnotes:opts.footnotes,katex:false,forPlainText:true}),0);
  }

  function commentTail(li,start,row,from,hardTo,opts,extra) {
    while (row < hardTo) {
      const open = openCommentInProse(li.get(row).slice(from),opts);
      if (open < 0) break;
      const until = Math.min(hardTo,row+1+HTML_UNCLOSED_LOOKAHEAD);
      let end = row+1, closed = false;
      for (let next=row+1;next<until;next++) {
        const line = li.get(next), close = line.indexOf('-->'), again = line.indexOf('<!--');
        if (again >= 0 && (close < 0 || again < close)) break;
        if (close >= 0) {
          row = next;
          from = close+3;
          closed = true;
          break;
        }
        if (next === end && lazyContinuation(li,next,line,opts)) end++;
      }
      if (!closed) {
        // Never consume an independent paragraph when the end is missing.
        extra.unclosedTail = {row:row-start,column:from+open};
        return end;
      }
    }
    return row+1;
  }

  function scanHtml(li, i, hardTo, opts) {
    var first = li.get(i);
    var spec = htmlType15CloseSpec(first);
    if (spec) {
      var cm0 = spec.close.exec(first);
      if (cm0) {
        if (spec.isComment) {
          if (first.slice(cm0.index + cm0[0].length).trim() !== '') return null;
          return { end: i + 1, block: mkBlock('html', i, i + 1, { isComment: true, hasBlank: false }) };
        }
        return { end: i + 1, block: mkBlock('html', i, i + 1) };
      }
      var firstBlank = -1;
      var limit = hardTo;
      for (var j = i + 1; j < limit; j++) {
        var line = li.get(j);
        if (RE.blank.test(line)) {
          if (firstBlank < 0) {
            firstBlank = j;
            limit = Math.min(hardTo, j + HTML_UNCLOSED_LOOKAHEAD);
          }
          continue;
        }
        var cm = spec.close.exec(line);
        var rm = spec.reopen.exec(line);
        if (rm && (!cm || rm.index < cm.index) && (firstBlank >= 0 || spec.noNest)) {
          // Unclosed HTML comment falls through to a normal paragraph (rendered with muted `<!--`).
          if (spec.isComment) return null;
          // Other unclosed Type 1/3/4/5 blocks stop at the blank line so prose below is never swallowed.
          var stopAt = firstBlank >= 0 ? firstBlank : j;
          return { end: stopAt, block: mkBlock('html', i, stopAt) };
        }
        if (cm) {
          if (spec.isComment) {
            var hasTail = line.slice(cm.index + cm[0].length).trim() !== '';
            if (hasTail && firstBlank < 0) return null;
            const extra = {isComment:true,hasBlank:firstBlank >= 0,commentTrailing:hasTail};
            const end = hasTail ? commentTail(li,i,j,cm.index+3,hardTo,opts,extra) : j+1;
            return {end,block:mkBlock('html',i,end,extra)};
          }
          return { end: j + 1, block: mkBlock('html', i, j + 1) };
        }
      }
      if (spec.isComment) return null;
      var fallbackEnd = firstBlank >= 0 ? firstBlank : hardTo;
      return { end: fallbackEnd, block: mkBlock('html', i, fallbackEnd) };
    }
    var k = i + 1;
    while (k < hardTo && !RE.blank.test(li.get(k))) k++;
    if (k === i + 1) {
      // Single-line Type 7 (e.g. '<shifou>', '<span>', '<a id="top">') falls through to rich paragraph,
      // while multi-line Type 7 (k > i + 1) keeps block HTML semantics.
      if (!RE.html6.test(first)) return null;
      // Single-line Type 6: lift unclosed fragments ('<div class="x'), self-closing non-void ('<div/>'),
      // and unclosed non-void container opens ('<div>', '<div>正文') into rich paragraphs.
      var open6 = /^ {0,3}<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*(\/?)>/.exec(first);
      if (!open6) return null;
      var tag6 = open6[1];
      if (!HTML6_KEEP_SINGLE_TAG.test(tag6)) {
        if (open6[2] === '/') return null;
        var close6 = new RegExp('<\\/' + tag6 + '[ \\t]*>', 'i');
        if (!close6.test(first.slice(open6[0].length))) return null;
      }
    }
    return { end: k, block: mkBlock('html', i, k) };
  }

  function scanIndentedCode(li, i, hardTo) {
    var j = i;
    while (j < hardTo) {
      var l = li.get(j);
      if (RE.blank.test(l)) {
        var k = j;
        while (k < hardTo && RE.blank.test(li.get(k))) k++;
        if (k < hardTo && RE.indent4.test(li.get(k))) { j = k; continue; }
        break;
      }
      if (RE.indent4.test(l)) { j++; continue; }
      break;
    }
    return { end: j, block: mkBlock('code', i, j, { lang: '', info: '', indented: true, closed: true }) };
  }

  function scanParagraph(li, i, hardTo, opts) {
    var j = i + 1;
    var level = 0;
    var setext = false;

    while (j < hardTo) {
      var l = li.get(j);
      if (RE.blank.test(l)) break;
      if (opts.inListItem && !RE.hr.test(l)) {
        if (RE.bullet.test(l)) break;
        var nestedOrd = RE.ordered.exec(l);
        if (nestedOrd && nestedOrd[2] === '1') break;
      }
      // Test the setext underline before the thematic break: "---" is both.
      if (RE.setext.test(l)) {
        setext = true;
        level = l.replace(/[ \t]/g, '').charAt(0) === '=' ? 1 : 2;
        j++;
        break;
      }
      if (interruptsParagraph(l, opts) || parseRefDefLine(li, j, l, opts)) break;
      j++;
    }

    if (setext) {
      var body = li.sliceLines(i, j - 1).replace(/^[ \t]+/, '').trim();
      return { end: j, block: headingBlock(i,j,level,body,true) };
    }
    return { end: j, block: mkBlock('paragraph', i, j) };
  }

  /* ====================================================================== *
   * Main scan loop
   * ====================================================================== */

  function scan(li, from, softTo, out, baseLine, opts) {
    opts = opts || {};
    out = out || [];
    var hardTo = li.count;
    if (softTo > hardTo) softTo = hardTo;
    var i = from;

    while (i < softTo && i < hardTo) {
      var line = li.get(i);
      var res = null;

      if (RE.blank.test(line)) {
        var j = i;
        while (j < hardTo && RE.blank.test(li.get(j))) j++;
        out.push(mkBlock('blank', i, j));
        i = j;
        continue;
      }

      if (!baseLine && i === 0 && line.indexOf('---') !== -1 && RE.fmDelim.test(line)) res = scanFrontmatter(li, i, hardTo);
      if (!res) { var fcm = RE.fence.exec(line); if (fcm) res = scanFence(li, i, hardTo, fcm); }
      if (!res && RE.mathFence.test(line)) res = scanMath(li, i, hardTo);
      if (!res && RE.hr.test(line)) res = { end: i + 1, block: mkBlock('hr', i, i + 1) };
      if (!res) {
        var am = RE.atx.exec(line);
        if (am) {
          var txt = (am[3] || '').replace(/[ \t]+#+[ \t]*$/, '').trim();
          res = { end: i + 1, block: headingBlock(i,i+1,am[2].length,txt) };
        }
      }
      if (!res && RE.quote.test(line)) res = scanQuote(li, i, hardTo, opts);
      if (!res && (RE.bullet.test(line) || RE.ordered.test(line))) res = scanList(li, i, hardTo, opts);
      if (!res) res = scanRefDef(li, i, hardTo, line, opts);
      if (!res && opts.footnotes !== false) {
        var fn = RE.footnoteDef.exec(line);
        if (fn) res = scanFootnote(li, i, hardTo, fn, opts);
      }
      if (!res && startsHtmlBlock(line)) res = scanHtml(li, i, hardTo, opts);
      if (!res && RE.indent4.test(line)) res = scanIndentedCode(li, i, hardTo);
      if (!res && opts.tables !== false && i + 1 < hardTo) {
        var d = li.get(i + 1);
        if (RE.tableDelim.test(d) && !RE.indent4.test(d)) {
          var head = splitTableRow(line), delim = splitTableRow(d);
          // The unadorned one-column case is a Setext underline.
          var unambiguous = head.pipes || delim.pipes || !RE.setext.test(d);
          if (unambiguous && head.cells.length === delim.cells.length) res = scanTable(li, i, hardTo, opts);
        }
      }
      if (!res) res = scanParagraph(li, i, hardTo, opts);

      if (!res || res.end <= i) res = { end: i + 1, block: mkBlock('paragraph', i, i + 1) };
      out.push(res.block);
      i = res.end;
    }

    return out;
  }

  /* ====================================================================== *
   * Text helpers
   * ====================================================================== */

  // The text used for a shareable fragment stays independent of inline
  // display switches. Only project a different label when one can apply.
  const headingOptions = {katex:false,forPlainText:true,headingAddress:true};
  function stripInline(md,refs,opts) {
    let text = String(md);
    if (!MF.inline && typeof module !== 'undefined' && module.exports) require('./inline.js');
    if (MF.inline) text = MF.inline.plainText(text,!refs && !opts ? headingOptions : {
      ...headingOptions,headingAddress:!opts,refs,mark:opts?.mark,strike:opts?.strike,footnotes:opts?.footnotes,
      math:opts?.math,html:opts?.html,autolink:opts?.autolink
    });
    return text.replace(/\s+/g, ' ').trim();
  }

  function headingBlock(start,end,level,body,setext) {
    const text = stripInline(body);
    const block = mkBlock('heading',start,end,{level,text});
    if (setext) block.setext = true;
    if (/==|[~$<@&]|\[\^|https?:\/\/|www\./i.test(body)) block.inlineHeading = body;
    // A later definition or a display switch may expose a reference.
    if ((block.inlineHeading || text.includes('[')) && body.includes('[')) block.refHeading = body;
    return block;
  }

  MF.headingText = (block,refs) => block.refHeading && refs && block.text.includes('[')
    ? stripInline(block.refHeading,refs) : block.text;

  // Remember at most one alternate reading per live block. Never cache a
  // reference table or a label resolved against an earlier definition.
  const variants = new WeakMap();
  MF.headingLabel = (block,refs,opts) => {
    const anchorText = MF.headingText(block,refs), src = block.inlineHeading;
    if (!src) return {text:anchorText};
    opts ??= {};
    const key = (opts.mark===false && src.includes('==')) |
      (opts.strike===false && src.includes('~')) << 1 |
      (opts.footnotes===false && src.includes('[^')) << 2 |
      (opts.math===false && src.includes('$')) << 3 |
      (opts.html===false && src.includes('<')) << 4 |
      (opts.autolink===false && /@|https?:\/\/|www\./i.test(src)) << 5 |
      src.includes('&') << 6;
    if (!key) return {text:anchorText};
    let label = variants.get(block);
    if (label?.key!==key) {
      label = {key,text:stripInline(src,null,opts)};
      variants.set(block,label);
    }
    const text = block.refHeading && refs && label.text.includes('[')
      ? stripInline(src,refs,opts) : label.text;
    return text===anchorText ? {text} : {text,anchorText};
  };

  var CJK_RUNS = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]+/g;
  var LATIN_RE = /[A-Za-z0-9_$\u00C0-\u024F'-]+/g;

  /** Each counted CJK character is one UTF-16 unit. Remove whole runs to
   * measure them without allocating an array entry per character. Latin
   * runs must still use the original text, so "a中b" counts as three. */
  function countWords(text) {
    if (!text) return 0;
    var cjk = text.length - text.replace(CJK_RUNS,'').length;
    var latin = text.match(LATIN_RE);
    return cjk + (latin ? latin.length : 0);
  }

  /* ====================================================================== *
   * Public API
   * ====================================================================== */

  /** Synchronous full-document lex. Fine to a few MB; prefer lexChunked above that. */
  function lex(text, opts) {
    var li = new LineIndex(text);
    return { li: li, blocks: scan(li, 0, li.count, [], 0, opts) };
  }

  function collectRefDefs(li, blocks) {
    var refs = Object.create(null);
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.type === 'refdef' && refs[b.labelKey] === undefined) {
        refs[b.labelKey] = {
          label: b.label, url: b.url, title: b.title,
          isDataImg: b.isDataImg, mime: b.mime, dataBytes: b.dataBytes
        };
      }
    }
    return refs;
  }

  // Scan through the end of the current block, even at a slice boundary.
  // A nested fragment uses the same baseLine as containers.parseLines.
  function* lexSteps(text, opts, {chunkLines,baseLine=0,onProgress,current}={}) {
    const li = new LineIndex(text), blocks = [];
    yield;
    for (let i = 0; i < li.count;) {
      const before = blocks.length;
      scan(li,i,Math.min(li.count,i+(chunkLines || 25000)),blocks,baseLine,opts);
      i = blocks.length > before ? blocks.at(-1).end : li.count;
      if (current && !current()) return null;
      onProgress?.(i / li.count,i,li.count);
      if (i < li.count) yield;
    }
    return {li,blocks};
  }

  function lexChunked(text, onProgress, chunkLines, shouldAbort, opts) {
    const current = () => !shouldAbort?.();
    return MF.work.inSlices(lexSteps(text,opts,{chunkLines,onProgress,current}),current);
  }

  /**
   * Re-lex one edited region. Returned blocks have materialised raw text and
   * line numbers continuous with baseLine, so they splice straight into place.
   */
  function relex(raw, baseLine, atDocumentEnd, opts) {
    var hadNL = !atDocumentEnd && raw.endsWith('\n');
    var body = hadNL ? raw.slice(0, -1) : raw;
    var sub = new LineIndex(body);
    var bs = scan(sub, 0, sub.count, [], baseLine, opts);
    for (var k = 0; k < bs.length; k++) {
      var b = bs[k];
      b.raw = sub.sliceLines(b.start, b.end);
      b.start += baseLine;
      b.end += baseLine;
      if (b.items) {
        for (var itemIndex = 0; itemIndex < b.items.length; itemIndex++) {
          b.items[itemIndex].start += baseLine;
          b.items[itemIndex].end += baseLine;
        }
      }
    }
    if (bs.length && hadNL) bs[bs.length - 1].raw += '\n';
    return bs;
  }

  /**
   * Expand extra top-level blank lines into editable empty paragraph blocks
   * interleaved with single-line blank separators so blank lines created
   * between blocks (or at document start/end) survive save & reopen while
   * keeping standard single-blank-line separators zero-overhead.
   */
  function expandBlankBlocks(li, blocks, opts) {
    if (!blocks || !blocks.length) return blocks;
    var hasPrevOut = !!(opts && opts.hasPrevOutside);
    var hasNextOut = !!(opts && opts.hasNextOutside);
    var n = blocks.length;
    var out = null;

    for (var i = 0; i < n; i++) {
      var b = blocks[i];
      if (b.type === 'blank') {
        var hasPrev = i > 0 ? blocks[i - 1].type !== 'blank' : hasPrevOut;
        var hasNext = i + 1 < n ? blocks[i + 1].type !== 'blank' : hasNextOut;
        // Fast path for the 99.9% case: a single blank line separating two blocks.
        if (hasPrev && hasNext && (b.end - b.start) <= 1 && (b.raw == null || (b.raw.match(/\n/g) || []).length <= 1)) {
          if (out) out.push(b);
          continue;
        }
        var raw = blockText(li, b);
        if (raw.indexOf('\n') === -1) {
          if (out) out.push(b);
          continue;
        }
        var chunks = raw.match(/[^\n]*\n/g) || [];
        var matched = 0;
        for (var m = 0; m < chunks.length; m++) matched += chunks[m].length;
        if (matched < raw.length && chunks.length) chunks[chunks.length - 1] += raw.slice(matched);
        var len = chunks.length;
        var needsExpand = (hasPrev && hasNext) ? len >= 2 : len >= 1;
        if (needsExpand) {
          if (!out) out = blocks.slice(0, i);
          var ln = b.start || 0;
          if (!hasPrev) out.push(createEmptyParagraph(ln, true));
          for (var c = 0; c < len; c++) {
            out.push(makeBlankBlock(ln + c, chunks[c]));
            if (c + 1 < len || !hasNext) out.push(createEmptyParagraph(ln + c + 1, true));
          }
          continue;
        }
      }
      if (out) out.push(b);
    }
    return out || blocks;
  }

  MF.LineIndex = LineIndex;
  // Snapshot only grammar switches. Views, file preparation and recovery
  // share the same defaults without retaining the mutable settings object.
  MF.markdownSyntax = function (s = {}) {
    return {
      tables:s.tables !== false, tasks:s.tasks !== false, strike:s.strike !== false,
      autolink:s.autolink !== false, mark:s.mark !== false, footnotes:s.footnotes !== false,
      math:s.math !== false, frontmatter:s.frontmatter !== false, html:s.html !== false,
      sanitize:s.sanitize !== false, noteLinks:s.noteLinks === true
    };
  };
  MF.lex = lex;
  MF.normalizeRefLabel = normalizeRefLabel;
  MF.collectRefDefs = collectRefDefs;
  MF.isDataImageUrl = function (url) { return DATA_IMAGE_URI.test(url); };
  MF.lexChunked = lexChunked;
  MF.lexSteps = lexSteps;
  MF.relex = relex;
  MF.expandBlankBlocks = expandBlankBlocks;
  MF.createEmptyParagraph = createEmptyParagraph;
  MF.makeBlankBlock = makeBlankBlock;
  MF.scan = scan;
  MF.splitTableRow = splitTableRow;
  MF.tableCellSpans = tableCellSpans;
  MF.tableCellContent = tableCellContent;
  MF.footnoteDefinition = RE.footnoteDef;
  MF.closingFence = closingFence;
  MF.footnoteIndent = RE.indent4;
  MF.blockRaw = blockRaw;
  MF.blockText = blockText;
  MF.blockCharLen = blockCharLen;
  MF.blockLines = blockLines;
  MF.blockLinesT = blockLinesT;
  MF.stripInline = stripInline;
  MF.countWords = countWords;
  MF.indentOf = indentOf;
  MF.startsNewBlock = startsNewBlock;
  MF.lazyContinuation = lazyContinuation;
  MF.startsHtmlBlock = startsHtmlBlock;
  MF.markerKey = markerKey;
  MF.listMarker = listMarker;
  MF.RE = RE;
  MF.nextBlockId = function () { return uid++; };

})(typeof window !== 'undefined' ? window : globalThis);
