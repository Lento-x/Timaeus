/* Source-only operations shared by rich editing, source mode and serialization. */
(function (global) {
  'use strict';
  const MF = global.MF || (global.MF = {});
  function sanitizeFootnoteId(text,keepSpacing=false) {
    // Exported references wrap the label in brackets. A leading '[' on
    // its own, as in [^[图], belongs to the identifier.
    return String(text || '').replace(/^\[([^\]]*)\]$/, '$1')
      .replace(keepSpacing ? /[\s\]]+/g : /[\u200b\s\]]+/g,'');
  }

  function rawBody(raw) {
    return raw.replace(/(?:\r\n|\r|\n)$/, '').replace(/\r\n?/g, '\n');
  }

  function restoreRawSeparators(raw, value) {
    var terminal = (raw.match(/(?:\r\n|\r|\n)$/) || [''])[0];
    const content = raw.slice(0,raw.length - terminal.length);
    return restoreLineEndings(content,value,content.match(/\r\n?|\n/)?.[0] || terminal || '\n') + terminal;
  }

  // A source selection can own its last newline. A block control instead
  // leaves its terminal newline outside the editable body.
  function restoreLineEndings(raw, value, fallback) {
    var originalBody = raw.replace(/\r\n?/g,'\n');
    if (value === originalBody) return raw;
    var separators = raw.match(/\r\n?|\n/g) || [];
    if (separators.every(function (s) { return s === fallback; })) {
      return value.replace(/\n/g, fallback);
    }

    // Keep separators with matching lines even when a draft inserts or removes lines.
    var before = originalBody.split('\n'), after = value.split('\n');
    var endings = new Array(after.length - 1).fill(fallback);
    var first = 0, oldEnd = before.length, newEnd = after.length;
    function keepEnding(oldLine, newLine) {
      if (newLine < endings.length && oldLine < separators.length) endings[newLine] = separators[oldLine];
    }
    while (first < oldEnd && first < newEnd && before[first] === after[first]) {
      keepEnding(first, first);
      first++;
    }
    while (oldEnd > first && newEnd > first && before[oldEnd - 1] === after[newEnd - 1]) {
      keepEnding(--oldEnd, --newEnd);
    }
    var positions = new Map();
    for (var i = oldEnd - 1; i >= first; i--) {
      var lines = positions.get(before[i]);
      if (!lines) positions.set(before[i], lines = []);
      lines.push(i);
    }
    var oldStart = first, newStart = first;
    function keepChangedEndings(nextOld, nextNew) {
      // Align changed runs at their end so a split keeps the old line's following separator.
      while (nextOld > oldStart && nextNew > newStart) keepEnding(--nextOld, --nextNew);
    }
    for (var j = first; j < newEnd; j++) {
      var matches = positions.get(after[j]);
      if (!matches) continue;
      while (matches.length && matches[matches.length - 1] < oldStart) matches.pop();
      if (!matches.length) continue;
      var oldLine = matches.pop();
      keepChangedEndings(oldLine, j);
      keepEnding(oldLine, j);
      oldStart = oldLine + 1;
      newStart = j + 1;
    }
    keepChangedEndings(oldEnd, newEnd);
    return after.map(function (line, idx) {
      return line + separateEnding(endings[idx-1],line,endings[idx] || '');
    }).join('');
  }

  // Removing all text between a lone CR and LF must still leave two breaks.
  function separateEnding(previous,line,ending) {
    return previous === '\r' && !line && ending === '\n' ? '\r\n' : ending;
  }

  function sourceSliceOffset(raw, offset) {
    if (offset === Infinity) return raw.length;
    // DOM text uses LF even for a block read from a CRLF document.
    for (var i = raw.indexOf('\r\n'); i >= 0 && i < offset; i = raw.indexOf('\r\n', i + 2)) offset++;
    return Math.min(offset, raw.length);
  }

  // Leave the exact spelling of both math delimiters outside the field.
  function parseMathRaw(raw) {
    const open = raw.match(/^[ \t]*\$\$(?:[ \t]*\n)?/)?.[0] || '';
    const content = raw.slice(open.length);
    const close = content.match(/(?:\n[ \t]*)?\$\$\s*$/)?.[0] || '';
    return {open,body:content.slice(0,content.length-close.length),close};
  }

  function buildMathRaw({open,close,body},value) {
    if (body === value) return open + body + close;
    // The empty two-line form has a single separator shared by both fences.
    if (!body && open.endsWith('\n') && close.startsWith('$$')) close = '\n' + close;
    return open + value + close;
  }

  function parseCodeRaw(raw) {
    const lines = rawBody(raw).split('\n'), first = lines[0];
    const m = MF.RE.fence.exec(first);
    if (!m) {
      const body = lines.map(line => MF.dedent(line,4));
      const prefixes = lines.map((line,i) => line.slice(0,line.length-body[i].length));
      return {fenced:false,info:'',body:body.join('\n'),prefixes};
    }
    const [,indent,fence,info] = m;
    const closed = lines.length > 1 && MF.closingFence(fence).test(lines.at(-1));
    const end = lines.length - Number(closed);
    return {fenced:true,indent,fence,info:info.trim(),infoSource:first.slice(indent.length+fence.length),
      closed,closing:lines[end],hasBodyLine:end > 1,body:lines.slice(1,end).join('\n')};
  }

  function buildCodeRaw(parsed,body,info,newline) {
    const lang = (info || '').trim(), content = String(body || ''), nl = newline || '\n';
    // Indented code cannot express a language or leading/trailing blank lines.
    if (parsed?.prefixes && !lang) {
      const lines = content.split('\n');
      if (lines[0].trim() && lines.at(-1).trim()) {
        return lines.map((line,i) => {
          const prefix = parsed.prefixes[i] ?? '    ';
          return (line && !MF.RE.indent4.test(prefix) ? '    ' : prefix) + line;
        }).join(nl);
      }
    }
    const original = parsed?.fence || '\x60\x60\x60', indent = parsed?.indent || '';
    let length = original.length;
    for (const m of content.matchAll(MF.closingFence(original,'gm'))) {
      length = Math.max(length,m[1].length+1);
    }
    const fence = original[0].repeat(length);
    let infoText = lang;
    if (parsed?.fenced) {
      const source = parsed.infoSource;
      infoText = parsed.info ? source.replace(parsed.info,() => lang) : source + lang;
    }
    if (infoText.startsWith(original[0])) infoText = ' ' + infoText;
    const head = indent + fence + infoText;
    const value = parsed?.hasBodyLine === false && !content ? head : head + nl + content;
    if (parsed?.closed === false) return value;
    const closing = parsed?.closing;
    return value + nl + (closing ? closing.replace(closing.trim(),m => m.length < length ? fence : m) : indent+fence);
  }

  var CONTAINED_RAW_TYPES = { html: 1, frontmatter: 1, refdef: 1 };
  var RAW_HTML_TYPE1_START = /^ {0,3}<(?:pre|script|style|textarea)(?:[\s>]|$)/i;
  var RAW_HTML_TYPE1_CLOSE = /<\/(?:pre|script|style|textarea)>/i;
  var RAW_FM_OPEN = /^ {0,3}---[ \t]*$/;
  var RAW_FM_CLOSE = /^ {0,3}(?:---|\.\.\.)[ \t]*$/;

  function isContainedRawType(type) {
    return !!(type && CONTAINED_RAW_TYPES[type]);
  }

  function currentLineSlice(value, pos) {
    var ls = value.lastIndexOf('\n', pos - 1) + 1;
    var le = value.indexOf('\n', pos);
    if (le < 0) le = value.length;
    return { start: ls, end: le, text: value.slice(ls, le) };
  }

  function analyzeRawBlockBoundary(blockType, value, hadTrailingSameLine) {
    var text = String(value || '').replace(/\r\n?/g, '\n');
    if (blockType === 'html') {
      var mComment = /^ {0,3}<!--/.exec(text);
      if (mComment) {
        var cAt = text.indexOf('-->', Math.max(0, mComment[0].length - 2));
        if (cAt >= 0) {
          var cEnd = cAt + 3;
          var cNl = text.indexOf('\n', cEnd);
          var cLineEnd = cNl >= 0 ? cNl : text.length;
          var cTail = text.slice(cEnd, cLineEnd).trim();
          var allowSameLine = !!hadTrailingSameLine && cTail.length > 0;
          return {
            kind: 'html-comment',
            closed: true,
            openEnd: mComment[0].length,
            closeStart: cAt,
            closeEnd: cEnd,
            closeLineEnd: cLineEnd,
            trailingOnCloseLine: cTail,
            hardTextBoundary: allowSameLine ? cLineEnd : cEnd,
            enterExitFrom: allowSameLine ? cLineEnd : cEnd,
            allowBeforeEnter: true,
            closeRe: /-->/
          };
        }
        return {
          kind: 'html-open',
          closed: false,
          openEnd: mComment[0].length,
          closeStart: -1,
          closeEnd: -1,
          closeLineEnd: text.length,
          trailingOnCloseLine: '',
          hardTextBoundary: text.length,
          enterExitFrom: -1,
          allowBeforeEnter: true,
          closeRe: /-->/
        };
      }
      var spec = null;
      var m15 = RAW_HTML_TYPE1_START.exec(text);
      if (m15) spec = { m: m15, closeRe: RAW_HTML_TYPE1_CLOSE };
      else if ((m15 = /^ {0,3}<\?/.exec(text))) spec = { m: m15, closeRe: /\?>/ };
      else if ((m15 = /^ {0,3}<!\[CDATA\[/.exec(text))) spec = { m: m15, closeRe: /\]\]>/ };
      else if ((m15 = /^ {0,3}<![A-Za-z]/.exec(text))) spec = { m: m15, closeRe: />/ };
      if (spec) {
        var rest = text.slice(spec.m[0].length);
        var cm = spec.closeRe.exec(rest);
        if (cm) {
          var tStart = spec.m[0].length + cm.index;
          var tEnd = tStart + cm[0].length;
          var tNl = text.indexOf('\n', tEnd);
          var tLineEnd = tNl >= 0 ? tNl : text.length;
          var tTail = text.slice(tEnd, tLineEnd).trim();
          var tSameLine = !!hadTrailingSameLine && tTail.length > 0;
          return {
            kind: 'html-type15',
            closed: true,
            openEnd: spec.m[0].length,
            closeStart: tStart,
            closeEnd: tEnd,
            closeLineEnd: tLineEnd,
            trailingOnCloseLine: tTail,
            hardTextBoundary: tSameLine ? tLineEnd : tEnd,
            enterExitFrom: tSameLine ? tLineEnd : tEnd,
            allowBeforeEnter: true,
            closeRe: spec.closeRe
          };
        }
      }
      return {
        kind: 'html-open',
        closed: false,
        openEnd: 0,
        closeStart: -1,
        closeEnd: -1,
        closeLineEnd: text.length,
        trailingOnCloseLine: '',
        hardTextBoundary: text.length,
        enterExitFrom: -1,
        allowBeforeEnter: true,
        closeRe: null
      };
    }
    if (blockType === 'frontmatter') {
      var nl0 = text.indexOf('\n');
      if (nl0 >= 0 && RAW_FM_OPEN.test(text.slice(0, nl0))) {
        var pos = nl0 + 1;
        while (pos <= text.length) {
          var nextNl = text.indexOf('\n', pos);
          var lineEnd = nextNl >= 0 ? nextNl : text.length;
          var line = text.slice(pos, lineEnd);
          if (RAW_FM_CLOSE.test(line)) {
            var trimEnd = pos + line.replace(/[ \t]+$/, '').length;
            return {
              kind: 'frontmatter',
              closed: true,
              openEnd: nl0 + 1,
              closeStart: pos,
              closeEnd: trimEnd,
              closeLineEnd: lineEnd,
              trailingOnCloseLine: '',
              hardTextBoundary: trimEnd,
              enterExitFrom: trimEnd,
              allowBeforeEnter: false,
              closeRe: null
            };
          }
          if (nextNl < 0) break;
          pos = nextNl + 1;
        }
      }
      return {
        kind: 'frontmatter',
        closed: false,
        openEnd: 0,
        closeStart: -1,
        closeEnd: -1,
        closeLineEnd: text.length,
        trailingOnCloseLine: '',
        hardTextBoundary: text.length,
        enterExitFrom: -1,
        allowBeforeEnter: false,
        closeRe: null
      };
    }
    return {
      kind: blockType === 'refdef' ? 'refdef' : 'other',
      closed: false,
      openEnd: 0,
      closeStart: -1,
      closeEnd: -1,
      closeLineEnd: text.length,
      trailingOnCloseLine: '',
      hardTextBoundary: text.length,
      enterExitFrom: -1,
      allowBeforeEnter: blockType === 'refdef',
      closeRe: null
    };
  }

  function sanitizeRawSrcInsertion(blockType, value, start, end, insertText, hadTrailingSameLine) {
    var text = String(value || '').replace(/\r\n?/g, '\n');
    var ins = String(insertText || '').replace(/\r\n?/g, '\n');
    var info = analyzeRawBlockBoundary(blockType, text, hadTrailingSameLine);
    if (info.closed) {
      if (start >= info.hardTextBoundary) return null;
      if (end <= info.closeStart) {
        if (info.kind === 'html-comment') {
          ins = ins.replace(/-->/g, '-- >');
        } else if (info.kind === 'frontmatter') {
          ins = ins.replace(/^ {0,3}(?:---|\.\.\.)[ \t]*$/gm, function (m) { return '    ' + m.trim(); });
        } else if (info.kind === 'html-type15' && info.closeRe) {
          var closeGlobal = new RegExp(info.closeRe.source, 'gi');
          ins = ins.replace(closeGlobal, '');
        }
        return ins;
      }
      // Selection overlaps or replaces the closing delimiter itself.
      var candidate = text.slice(0, start) + ins + text.slice(end);
      var afterInfo = analyzeRawBlockBoundary(blockType, candidate, hadTrailingSameLine);
      if (afterInfo.closed && candidate.length > afterInfo.hardTextBoundary) {
        if (afterInfo.hardTextBoundary <= start + ins.length) {
          return ins.slice(0, Math.max(0, afterInfo.hardTextBoundary - start));
        }
        var keep = Math.max(0, afterInfo.hardTextBoundary - start - (text.length - end));
        return ins.slice(0, keep);
      }
      if (!afterInfo.closed) {
        ins = ins.replace(/\n(?:[ \t]*\n)+/g, '\n');
      }
      return ins;
    }
    if (blockType === 'refdef') {
      return ins.replace(/[ \t]*\n[ \t\n]*/g, ' ');
    }
    if (blockType === 'html' && MF.htmlSyntax.blockStart.test(text)) return ins;
    // Open HTML block or unclosed frontmatter: never allow blank-line splits.
    ins = ins.replace(/\n(?:[ \t]*\n)+/g, '\n');
    if (start > 0 && text.charAt(start - 1) === '\n') ins = ins.replace(/^\n+/, '');
    if (end < text.length && text.charAt(end) === '\n') ins = ins.replace(/\n+$/, '');
    return ins;
  }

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

  function headingSource(level,text,style,opts) {
    if (style?.edited) return writeHeading(style,text);
    // An edited Setext heading may now be a list or a fence. Only reuse
    // the old spelling if the entire result is still the intended heading.
    if (style && text.trim()) {
      const raw = writeHeading(style,text), li = new MF.LineIndex(raw);
      const block = MF.scan(li,0,1,[],1,opts)[0];
      if (block?.type === 'heading' && block.level === level && block.end === li.count) return raw;
    }
    return '#'.repeat(level) + ' ' + (text.trim() ? text : '');
  }

  function joinText(left, right, isHeading, opts) {
    if (!left || !right) return left || right;
    const a = body(left), b = body(right);
    const parts = isHeading && headingParts(a);
    const x = parts ? parts.text : a;
    let combined = x + b;
    // Closing and opening delimiter runs can turn into literal text or
    // change the code span. Only coalesce pairs with equivalent rendering.
    // An unmatched opener can also bind to the other side, for example
    // joining "[label]" and "(url)" must not silently create a link.
    if (/[!*_\x60~=<\[\\$&]/.test(x) ||
        (opts?.autolink !== false && /https?:\/\/|www\.|@/i.test(combined))) {
      const lhs = MF.renderInline(x, opts), rhs = MF.renderInline(b, opts);
      const close = /<\/(strong|em|del|mark|code)>$/.exec(lhs);
      // Live rendering annotates non-default Markdown markers. Accept only
      // those paired attributes, never arbitrary HTML styling or metadata.
      const open = /^<(strong|em|del|mark|code)(?: class="mf-code")?(?: data-mf-open="(_{1,2}|~|\x60+)" data-mf-close="\2")?>/.exec(rhs);
      const same = close && close[1] === open?.[1];
      const expected = same && lhs.slice(0, close.index) + rhs.slice(open[0].length);
      const tokens = open?.[2] ? [open[2]] : ['**','__','~~','==','*','_','\x60'];
      const token = same && tokens.find(t =>
        x.endsWith(t) && b.startsWith(t) && MF.renderInline(x.slice(0,-t.length) + b.slice(t.length), opts) === expected);
      if (!token && MF.renderInline(combined, opts) !== lhs + rhs) return null;
      if (token) combined = x.slice(0,-token.length) + b.slice(token.length);
    }
    return (parts ? writeHeading(parts, combined) : combined) + terminal(right);
  }

  // Before changing a container, check whether its inner grammar would
  // reinterpret a joined line as a fence, heading, list or inline object.
  function joinProse (left,right,heading,opts) {
    const text = joinText(left,right,heading,opts);
    const parsed = text && MF.relex(text,1,true,opts);
    if (text !== null && (!parsed || (parsed.length === 1 &&
        parsed[0].type === (heading ? 'heading' : 'paragraph')))) return text;
    return null;
  }

  MF.blockSyntax = Object.freeze({terminal,body,headingParts,writeHeading,headingSource,joinText,joinProse,
    rawBody,restoreRawSeparators,restoreLineEndings,separateEnding,sanitizeFootnoteId,sourceSliceOffset,
    parseCodeRaw,buildCodeRaw,parseMathRaw,buildMathRaw,isContainedRawType,currentLineSlice,analyzeRawBlockBoundary,sanitizeRawSrcInsertion});
})(typeof window !== 'undefined' ? window : globalThis);
