/* MarkFlow - convert an edited rendered block back to Markdown. */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  if (typeof module !== 'undefined' && module.exports) require('./edit-content.js');
  var BLOCK_TAGS = { P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, PRE: 1, TABLE: 1, HR: 1, DETAILS: 1 };

  function clean(text) { return String(text || '').replace(/[\u200b\u00a0]/g, function (c) { return c === '\u00a0' ? ' ' : ''; }); }

  var LS_PREFIX = /(^|\n)( {0,3})(#{1,6}|[-+*])(?=[ \t]|$)/g;
  var NL_PREFIX = /(\n)( {0,3})(#{1,6}|[-+*])(?=[ \t]|$)/g;
  var LS_QUOTE = /(^|\n)( {0,3})>/g;
  var NL_QUOTE = /(\n)( {0,3})>/g;
  var LS_HR = /(^|\n)( {0,3})(-)(?=[ \t]*-[ \t]*-[ \t-]*(\n|$))/g;
  var NL_HR = /(\n)( {0,3})(-)(?=[ \t]*-[ \t]*-[ \t-]*(\n|$))/g;
  var LS_TILDE = /(^|\n)( {0,3})(~)(?=~~)/g;
  var NL_TILDE = /(\n)( {0,3})(~)(?=~~)/g;
  var LS_SETEXT = /(^|\n)( {0,3})(=)(?==+[ \t]*(\n|$))/g;
  var NL_SETEXT = /(\n)( {0,3})(=)(?==+[ \t]*(\n|$))/g;
  var LS_ORD = /(^|\n)( {0,3})(\d{1,9})([.)])(?=[ \t]|$)/g;
  var NL_ORD = /(\n)( {0,3})(\d{1,9})([.)])(?=[ \t]|$)/g;
  var LS_REFDEF = /(^|\n)( {0,3})\[(?=[^\]\n]+\]:)/g;
  var NL_REFDEF = /(\n)( {0,3})\[(?=[^\]\n]+\]:)/g;

  function escapeText(text, ctx) {
    var out = clean(text)
      .replace(/\\/g, '\\\\')
      .replace(/`/g, '\\`')
      .replace(/\*/g, '\\*')
      .replace(/_/g, '\\_')
      .replace(/</g, '\\<');
    if (!ctx || ctx.mark !== false) out = out.replace(/==/g, '\\==');
    if (!ctx || ctx.strike !== false) out = out.replace(/~+/g, function (run) {
      return run.length > 2 ? run : run.replace(/~/g, '\\~');
    });
    if (!ctx || ctx.math !== false) out = out.replace(/\$/g, '\\$');
    if (ctx && ctx.table) out = out.replace(/\|/g, '\\|');
    var mid = !!(ctx && ctx.notLineStart);
    if (ctx && ctx.referenceText) {
      out = out.replace(/[\[\]]/g, '\\$&');
    } else {
      out = out.replace(/\[/g, function (m, offset, str) {
        var rest = str.slice(offset + 1);
        if ((!ctx || ctx.footnotes !== false) && /^\^[^\]\s]+\](?!:)/.test(rest)) return '\\[';
        if (/^[^\]]*\]\(/.test(rest)) return '\\[';
        if (/^[^\]]*\]\[/.test(rest)) return '\\[';
        if (ctx && ctx.refs) {
          var sm = /^([^\[\]\n]+)\]/.exec(rest);
          if (sm) {
            var key = MF.normalizeRefLabel ? MF.normalizeRefLabel(sm[1]) : sm[1].trim().toLowerCase().replace(/\s+/g, ' ');
            if (Object.prototype.hasOwnProperty.call(ctx.refs, key)) return '\\[';
          }
        }
        return m;
      });
      out = out.replace(mid ? NL_REFDEF : LS_REFDEF, '$1$2\\[');
    }
    out = out.replace(mid ? NL_PREFIX : LS_PREFIX, '$1$2\\$3');
    out = out.replace(mid ? NL_QUOTE : LS_QUOTE, '$1$2\\>');
    out = out.replace(mid ? NL_HR : LS_HR, '$1$2\\$3');
    out = out.replace(mid ? NL_TILDE : LS_TILDE, '$1$2\\$3');
    out = out.replace(mid ? NL_SETEXT : LS_SETEXT, '$1$2\\$3');
    out = out.replace(mid ? NL_ORD : LS_ORD, '$1$2$3\\$4');
    return out;
  }

  function tablePipes(text, ctx) {
    return ctx && ctx.table ? text.replace(/\|/g, '\\|') : text;
  }

  function sourceUrl(value, ctx) {
    var url = value || '';
    if (ctx && ctx.imageBases) {
      for (var base of ctx.imageBases) {
        if (url.startsWith(base + '.assets/timaeus-')) return url.slice(base.length);
      }
    }
    if (ctx && ctx.baseUrl && url.indexOf(ctx.baseUrl) === 0) return url.slice(ctx.baseUrl.length);
    return url;
  }

  function titleSuffix(node) {
    var title = node.getAttribute('title');
    return title ? ' "' + title.replace(/"/g, '\\"') + '"' : '';
  }

  function referenceMarkdown(el, text, prefix) {
    var label = el.getAttribute('data-mf-ref');
    if (label === null) return null;
    var style = el.getAttribute('data-mf-ref-style');
    var original = el.getAttribute('data-mf-ref-original');
    if (text !== (original === null ? label : original)) return prefix + '[' + text + '][' + label + ']';
    if (style === 'shortcut') return prefix + '[' + label + ']';
    if (style === 'collapsed') return prefix + '[' + label + '][]';
    return prefix + '[' + text + '][' + label + ']';
  }

  function codeSpan(text) {
    var body = clean(text).replace(/\n/g, ' ');
    var runs = body.match(/`+/g) || [];
    var max = 0;
    for (var i = 0; i < runs.length; i++) max = Math.max(max, runs[i].length);
    var fence = new Array(max + 2).join('`');
    var pad = /^\s|\s$|^`|`$/.test(body) ? ' ' : '';
    return fence + pad + body + pad + fence;
  }

  function mathText(node) {
    var annotation = node.querySelector && node.querySelector('annotation[encoding="application/x-tex"]');
    return clean(annotation ? annotation.textContent : node.textContent).trim();
  }

  function inlineDelimiters(el, content, open, close) {
    var customOpen = el.getAttribute('data-mf-open');
    var customClose = el.getAttribute('data-mf-close');
    var o = customOpen === null ? open : clean(customOpen);
    var c = customClose === null ? close : clean(customClose);
    if ((customOpen !== null && o === '') || (customClose !== null && c === '')) return content;
    return o + content + c;
  }

  function commentNodeText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return clean(node.nodeValue);
    if (node.nodeType !== 1) return '';
    if (node.classList && node.classList.contains('mf-comment-toggle')) return '';
    if (node.tagName === 'BR') return '\n';
    var out = '';
    for (var i = 0; i < node.childNodes.length; i++) out += commentNodeText(node.childNodes[i]);
    return out;
  }

  function inline(node, ctx) {
    if (node.nodeType === 3) return escapeText(node.nodeValue, ctx);
    if (node.nodeType !== 1) return '';
    var el = node;
    var tag = el.tagName;
    if (el.classList.contains('mf-quote-marker')) {
      var prefix = quoteMarkerPrefix(el);
      if (!el.firstElementChild && el.textContent === prefix) return '';
      var copy = el.cloneNode(true);
      stripQuotePrefix(copy, prefix.length);
      return Array.from(copy.childNodes, function (child) {
        if (child.nodeType === 1 && BLOCK_TAGS[child.tagName]) return '\n\n' + block(child, ctx);
        if (child.nodeType === 1 && child.matches('input.mf-task')) return child.checked ? '[x] ' : '[ ] ';
        return inline(child, ctx);
      }).join('');
    }
    if (el.classList.contains('mf-hash') || el.classList.contains('mf-code-bar') || el.classList.contains('mf-delimiter') || el.classList.contains('mf-fn-label') || el.classList.contains('mf-fn-back') || el.classList.contains('mf-table-tools')) return '';
    if (el.classList.contains('mf-escape')) {
      var escVal = clean(el.textContent);
      if (!escVal) return '';
      if (escVal.length === 1 && /^[!-/:-@[-\x60{-~]$/.test(escVal)) return '\\' + escVal;
      var firstCh = escVal.charAt(0);
      return (/^[!-/:-@[-\x60{-~]$/.test(firstCh) ? '\\' + firstCh : escapeText(firstCh, ctx)) +
        escapeText(escVal.slice(1), ctx);
    }
    if (el.classList.contains('mf-entity')) {
      var rawEnt = el.getAttribute('data-mf-entity');
      var entText = String(el.textContent || '');
      if (el.classList.contains('mf-entity-zw')) {
        var zwClean = entText.replace(/\u200b/g, '');
        if (rawEnt && zwClean === rawEnt) return tablePipes(rawEnt, ctx);
        return escapeText(zwClean, ctx);
      }
      var entVis = entText.replace(/\u200b/g, '');
      if (!entVis) return '';
      if (rawEnt && MF.inline && MF.inline.decodeEntity) {
        if (entVis === MF.inline.decodeEntity(rawEnt)) return tablePipes(rawEnt, ctx);
      } else if (rawEnt && (entVis === '\u00a0' || entVis.length === 1)) {
        return tablePipes(rawEnt, ctx);
      }
      return escapeText(entVis, ctx);
    }
    if (el.classList.contains('mf-comment')) return tablePipes(commentNodeText(el), ctx);
    if (el.classList.contains('mf-raw-delim')) return clean(el.textContent);
    if (el.classList.contains('mf-inline-html-raw')) return tablePipes(clean(el.textContent), ctx);
    if (el.classList.contains('katex') || el.classList.contains('mf-math') || el.classList.contains('mf-math-inline')) {
      var customTex = el.getAttribute('data-mf-tex');
      var texBody = customTex !== null ? customTex : mathText(el);
      return inlineDelimiters(el, texBody.replace(/\$/g, '\\$'), '$', '$');
    }
    if (el.classList.contains('mf-fnref')) {
      var fnBody = clean(el.textContent);
      var customOpen = el.getAttribute('data-mf-open');
      var customClose = el.getAttribute('data-mf-close');
      if (customOpen !== null || customClose !== null) {
        return (customOpen === null ? '[^' : customOpen) + fnBody + (customClose === null ? ']' : customClose);
      }
      var id = fnBody.replace(/^\[|\]$/g, '').replace(/[\s\]]+/g, '');
      if (!id) {
        id = el.getAttribute('data-fn-id') || ((el.id && el.id.indexOf('fnref-') === 0) ? el.id.slice(6) : '');
      }
      return id ? ('[^' + id + ']') : '';
    }
    var htmlSource = el.getAttribute('data-mf-html-source');
    if (htmlSource !== null) {
      // Text shown while the HTML switch is off can round-trip through a rich edit.
      try {
        var rawTag = JSON.parse(htmlSource);
        if (el.textContent === rawTag) return tablePipes(rawTag, ctx);
      } catch (err) { /* A pasted attribute is not necessarily editor metadata. */ }
    }
    if (tag === 'BR') {
      var rawBr = el.getAttribute('data-mf-raw-br');
      if (rawBr !== null) return rawBr;
      var hard = el.getAttribute('data-mf-break');
      if (hard === 'slash') return '\\\n';
      return hard === 'space' || !MF.editContent.terminalBreak(el) ? '  \n' : '';
    }
    if (tag === 'IMG') {
      var rawImgHtml = el.getAttribute('data-mf-raw-html');
      if (rawImgHtml !== null) return tablePipes(rawImgHtml, ctx);
      var alt = clean(el.getAttribute('alt'));
      var imageRef = referenceMarkdown(el, alt.replace(/[\\[\]]/g, '\\$&'), '!');
      if (imageRef !== null) return imageRef;
      var customImgUrl = el.getAttribute('data-mf-url');
      var imgSrc = customImgUrl !== null ? customImgUrl : sourceUrl(el.getAttribute('src'), ctx);
      return '![' + alt.replace(/\]/g, '\\]') + '](' + tablePipes(imgSrc, ctx) + titleSuffix(el) + ')';
    }
    var rawOpen = el.getAttribute && el.getAttribute('data-mf-raw-open');
    if (rawOpen !== null) {
      var rawClose = el.getAttribute('data-mf-raw-close');
      var rawCtx = ctx && ctx.notLineStart ? ctx : Object.assign({}, ctx, { notLineStart: true });
      var rawContent = inlineChildren(el, rawCtx);
      return tablePipes(rawOpen, ctx) + rawContent + tablePipes(rawClose !== null ? rawClose : ('</' + tag.toLowerCase() + '>'), ctx);
    }
    if (tag === 'CODE') {
      var code = el.hasAttribute('data-mf-open') ? inlineDelimiters(el, clean(el.textContent), '`', '`') : codeSpan(el.textContent);
      return tablePipes(code, ctx);
    }
    if (tag === 'A') {
      var isOpen = el.hasAttribute('data-mf-open');
      if (el.hasAttribute('data-mf-ref') && !el.hasAttribute('data-mf-url')) {
        var refContent = inlineChildren(el, Object.assign({}, ctx, { referenceText: true }));
        if (isOpen) {
          var rOpen = el.getAttribute('data-mf-open');
          var rSep = el.getAttribute('data-mf-sep');
          var rClose = el.getAttribute('data-mf-close');
          var rStyle = el.getAttribute('data-mf-ref-style');
          var rLabel = el.getAttribute('data-mf-ref');
          if (rOpen === '[' && (
              (rStyle === 'full' && rSep === '][' && rClose === ']') ||
              (rStyle === 'collapsed' && rClose === '][]') ||
              (rStyle === 'shortcut' && rClose === ']'))) {
            return referenceMarkdown(el, refContent, '');
          }
          return (rOpen || '') + refContent + (rSep || '') + (rStyle === 'full' ? (rLabel || '') : '') + (rClose || '');
        }
        return referenceMarkdown(el, refContent, '');
      }
      var href = sourceUrl(el.getAttribute('href'), ctx);
      var customUrl = el.getAttribute('data-mf-url');
      if (customUrl !== null) href = customUrl;
      var autolink = el.getAttribute('data-mf-autolink');
      var urlText = el.getAttribute('data-mf-url-text');
      if (autolink === 'angle') {
        var angleBody = clean(el.textContent);
        var angleOpen = el.getAttribute('data-mf-open');
        var angleClose = el.getAttribute('data-mf-close');
        if (angleOpen !== null || angleClose !== null) {
          return tablePipes((angleOpen === null ? '<' : clean(angleOpen)) + angleBody + (angleClose === null ? '>' : clean(angleClose)), ctx);
        }
        if (customUrl === null) return tablePipes('<' + angleBody + '>', ctx);
      }
      if (autolink === 'bare' && !isOpen && customUrl === null && clean(el.textContent) === urlText) {
        return tablePipes(urlText, ctx);
      }
      href = tablePipes(href, ctx);
      var content = inlineChildren(el, ctx);
      if (isOpen) {
        var open = el.getAttribute('data-mf-open'), sep = el.getAttribute('data-mf-sep'), close = el.getAttribute('data-mf-close');
        if (!open || !sep || !close) return content;
        return open + content + sep + href + titleSuffix(el) + close;
      }
      return '[' + content + '](' + (href || '') + titleSuffix(el) + ')';
    }

    var isStrong = tag === 'STRONG' || tag === 'B';
    var isEm = tag === 'EM' || tag === 'I';
    var isU = tag === 'U';
    var isDel = tag === 'DEL' || tag === 'S' || tag === 'STRIKE';
    var isMark = tag === 'MARK';
    var spanBold = false, spanItalic = false, spanDel = false, spanMark = false;
    if (tag === 'SPAN' || tag === 'FONT') {
      var style = el.style || {};
      spanBold = /bold|[6-9]00/i.test(style.fontWeight || '');
      spanItalic = /italic/i.test(style.fontStyle || '');
      spanDel = /line-through/i.test(style.textDecoration || style.textDecorationLine || '');
      spanMark = !!(style.backgroundColor && el.hasAttribute && el.hasAttribute('data-mf-mark'));
    }
    var addStrong = (isStrong || spanBold) && !(ctx && ctx.inStrong);
    var addEm = (isEm || spanItalic) && !(ctx && ctx.inEm);
    var addU = isU && !(ctx && ctx.inU);
    var addDel = (isDel || spanDel) && !(ctx && ctx.inDel);
    var addMark = (isMark || spanMark) && !(ctx && ctx.inMark);
    var childCtx = ctx;
    if (addStrong || addEm || addU || addDel || addMark) {
      childCtx = Object.assign({}, ctx);
      if (addStrong) childCtx.inStrong = true;
      if (addEm) childCtx.inEm = true;
      if (addU) childCtx.inU = true;
      if (addDel) childCtx.inDel = true;
      if (addMark) childCtx.inMark = true;
    }

    var content = inlineChildren(el, childCtx);
    if (!content) return '';
    if (isStrong) return (ctx && ctx.inStrong) ? content : inlineDelimiters(el, content, '**', '**');
    if (isEm) return (ctx && ctx.inEm) ? content : inlineDelimiters(el, content, '*', '*');
    if (isU) return (ctx && ctx.inU) ? content : inlineDelimiters(el, content, '<u>', '</u>');
    if (isDel) return (ctx && ctx.inDel) ? content : inlineDelimiters(el, content, '~~', '~~');
    if (isMark) return (ctx && ctx.inMark) ? content : inlineDelimiters(el, content, '==', '==');
    if (tag === 'KBD') return '<kbd>' + content + '</kbd>';
    if (tag === 'SUP' && !el.classList.contains('mf-fnref')) return '<sup>' + content + '</sup>';
    if (tag === 'SUB') return '<sub>' + content + '</sub>';
    if (tag === 'SPAN' || tag === 'FONT') {
      if (addStrong) content = '**' + content + '**';
      if (addEm) content = '*' + content + '*';
      if (addDel) content = '~~' + content + '~~';
      if (addMark) content = '==' + content + '==';
    }
    return content;
  }

  function inlineChildren(node, ctx) {
    var out = [];
    var atStart = !(ctx && ctx.notLineStart);
    var midCtx = null;
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (child.nodeType === 1 && child.tagName === 'BR') {
        out.push(inline(child, ctx));
        atStart = true;
        continue;
      }
      var curCtx = atStart ? ctx : (midCtx || (midCtx = Object.assign({}, ctx, { notLineStart: true })));
      var part = inline(child, curCtx);
      out.push(part);
      if (part) {
        atStart = part.charAt(part.length - 1) === '\n';
      }
    }
    return out.join('');
  }

  function fencedCode(text, lang, head) {
    var body = clean(text);
    var m = /^( {0,3})(\x60{3,}|~{3,})(.*)$/.exec(head || '');
    var indent = m ? m[1] : '';
    var original = m ? m[2] : '\x60\x60\x60';
    var marker = original[0];
    var runs = body.match(marker === '~' ? /~+/g : /\x60+/g) || [];
    var size = original.length;
    for (var run of runs) size = Math.max(size, run.length + 1);
    var fence = indent + marker.repeat(size);
    if (indent) body = body.replace(/^/gm, indent);
    return fence + (m ? m[3] : lang || '') + '\n' + body + '\n' + fence + '\n\n';
  }

  // A contenteditable marker can acquire text, images or inline markup during
  // native editing. Only its leading quote syntax belongs to the editor.
  function quoteMarkerPrefix(marker) {
    var text = marker.textContent;
    if (marker.firstElementChild) {
      text = '';
      for (var n = marker.firstChild; n && n.nodeType === 3; n = n.nextSibling) text += n.nodeValue;
    }
    if (/^[> \t\u00a0\u200b]*$/.test(text)) return text;
    return (/^(?:[ \t\u00a0\u200b]*>)*[ \t\u00a0\u200b]?/.exec(text))[0];
  }

  MF.quoteMarkerPrefix = quoteMarkerPrefix;

  function stripQuotePrefix(marker, length) {
    while (length && marker.firstChild && marker.firstChild.nodeType === 3) {
      var text = marker.firstChild;
      if (text.length > length) { text.deleteData(0, length); break; }
      length -= text.length;
      text.remove();
    }
  }

  MF.removeQuoteMarker = function (marker) {
    stripQuotePrefix(marker, quoteMarkerPrefix(marker).length);
    while (marker.firstChild) marker.parentNode.insertBefore(marker.firstChild, marker);
    marker.remove();
  };

  function quoteDepthOf(marker, depth) {
    if (!marker) return depth;
    return (quoteMarkerPrefix(marker).match(/>/g) || []).length;
  }

  function quotePrefixForDepth(d) {
    return d > 0 ? new Array(d + 1).join('> ') : '';
  }

  function quoteLines(body, prefix) {
    var text = body.replace(/^\n+|\n+$/g, '');
    if (!text) return '';
    return text.split('\n').map(function (line) { return line ? prefix + line : prefix.trim(); }).join('\n');
  }

  function isInlineNode(node) {
    return !!node && (node.nodeType === 3 || (node.nodeType === 1 && !BLOCK_TAGS[node.tagName]));
  }

  function quoteSegment(node, ctx, depth) {
    depth = depth || 1;
    var segs = [];
    var inlineBuf = [];
    var inlineDepth = depth;
    function flushInline() {
      if (!inlineBuf.length) return;
      var joined = inlineBuf.join('');
      inlineBuf.length = 0;
      if (!joined.trim()) { inlineDepth = depth; return; }
      var qText = quoteLines(joined, quotePrefixForDepth(inlineDepth));
      if (qText) segs.push({ text: qText, firstDepth: inlineDepth, lastDepth: inlineDepth, empty: false });
      inlineDepth = depth;
    }
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (isInlineNode(child)) {
        if (child.nodeType === 1 && child.classList && child.classList.contains('mf-quote-marker')) {
          inlineDepth = quoteDepthOf(child, depth);
        }
        inlineBuf.push(inline(child, ctx));
        continue;
      }
      flushInline();
      if (child.nodeType === 1 && child.tagName === 'BLOCKQUOTE') {
        var sub = quoteSegment(child, ctx, depth + 1);
        if (sub) segs.push({ text: sub.text, firstDepth: sub.firstDepth, lastDepth: sub.lastDepth, empty: false });
      } else if (child.nodeType === 1 && child.tagName === 'P') {
        var pDepth = quoteDepthOf(child.querySelector(':scope > .mf-quote-marker'), depth);
        var pText = quoteLines(inlineChildren(child, ctx), quotePrefixForDepth(pDepth));
        if (pText) {
          segs.push({ text: pText, firstDepth: pDepth, lastDepth: pDepth, empty: false });
        } else if (pDepth > 0) {
          segs.push({ text: quotePrefixForDepth(pDepth).trim(), firstDepth: pDepth, lastDepth: pDepth, empty: true });
        }
      } else if (child.nodeType === 1) {
        var body = block(child, ctx);
        if (child.dataset && body === child.dataset.mfQuoteBaseline) body = child.dataset.mfQuoteSource;
        var bText = quoteLines(body, quotePrefixForDepth(depth));
        if (bText) segs.push({ text: bText, firstDepth: depth, lastDepth: depth, empty: false });
      }
    }
    flushInline();
    if (!segs.length) return null;
    var parts = [];
    for (var k = 0; k < segs.length; ) {
      if (!segs[k].empty) {
        if (k > 0 && !segs[k - 1].empty) {
          var sepDepth = Math.min(depth, segs[k - 1].lastDepth, segs[k].firstDepth);
          parts.push(sepDepth > 0 ? ('\n' + quotePrefixForDepth(sepDepth).trim() + '\n') : '\n\n');
        }
        parts.push(segs[k].text);
        k++;
        continue;
      }
      var end = k;
      while (end < segs.length && segs[end].empty) end++;
      var prevD = k > 0 ? segs[k - 1].lastDepth : -1;
      var nextD = end < segs.length ? segs[end].firstDepth : -1;
      if (prevD > 0 && nextD > 0) {
        var gapDepth = Math.min(prevD, nextD, segs[k].firstDepth);
        parts.push('\n' + quotePrefixForDepth(gapDepth).trim() + '\n');
      } else if (prevD >= 0) {
        parts.push(prevD > 0 ? '\n' : '\n\n');
      }
      for (var m = k; m < end; m++) {
        if (m > k) parts.push('\n');
        parts.push(segs[m].text);
      }
      if (nextD >= 0) parts.push(nextD > 0 ? '\n' : '\n\n');
      k = end;
    }
    return {
      text: parts.join(''),
      firstDepth: segs[0].firstDepth,
      lastDepth: segs[segs.length - 1].lastDepth
    };
  }

  function quote(node, ctx, depth) {
    var seg = quoteSegment(node, ctx, depth || 1);
    return seg ? seg.text + '\n\n' : '';
  }

  // Fences and tables have source spelling (and possibly extra table cells)
  // that the rendered object cannot reconstruct when a sibling is unquoted.
  MF.snapshotQuoteObjects = function (quote, lines, ctx) {
    var objects = quote.querySelectorAll(':scope > .mf-code-wrap, :scope > .mf-mermaid, :scope > .mf-table-wrap');
    if (!objects.length) return;
    var inner = lines.map(function (line) { return line.replace(/^ {0,3}>[ \t]?/, ''); });
    var li = new MF.LineIndex(inner.join('\n'));
    var blocks = MF.scan(li, 0, li.count, [], 1, ctx).filter(function (b) { return b.type === 'code' || b.type === 'table'; });
    if (objects.length !== blocks.length) return;
    objects.forEach(function (node, i) {
      var b = blocks[i];
      if ((b.type === 'table') !== node.classList.contains('mf-table-wrap')) return;
      var source = inner.slice(b.start, b.end).join('\n');
      var baseline = block(node, ctx);
      if (baseline === source + '\n\n') return;
      node.dataset.mfQuoteSource = source;
      node.dataset.mfQuoteBaseline = baseline;
    });
  };

  function itemMarker(item, ordered, number) {
    const original = item.getAttribute?.('data-mf-prefix');
    const m = original != null && /^( {0,3})(?:(\d{1,9})([.)])|([-+*]))([ \t]*)$/.exec(original);
    if (!m || !!m[2] !== ordered) return ordered ? number+'. ' : '- ';
    if (!ordered || Number(item.getAttribute('data-mf-number') ?? m[2]) === number) return original;
    return m[1] + number + m[3] + (m[5] || ' ');
  }

  function list(node, ctx) {
    var ordered = node.tagName === 'OL';
    var number = ordered ? Number(node.getAttribute('start') ?? 1) : 0;
    var items = Array.prototype.filter.call(node.children, function (el) { return el.tagName === 'LI'; });
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var task = null;
      var directTask = item.querySelector(':scope > .mf-task');
      if (directTask) task = directTask.checked ? '[x] ' : '[ ] ';
      var parts = [], inlineBuf = [];
      var liAtStart = true, liMidCtx = null;
      function flushLiInline() {
        liAtStart = true;
        if (!inlineBuf.length) return;
        var joined = inlineBuf.join('');
        inlineBuf.length = 0;
        if (joined.trim()) parts.push({ text: joined });
      }
      for (var j = 0; j < item.childNodes.length; j++) {
        var child = item.childNodes[j];
        if (child.nodeType === 1 && (child.tagName === 'UL' || child.tagName === 'OL')) {
          flushLiInline();
          parts.push({ text: list(child, ctx).replace(/^\n+|\n+$/g, ''), nested: true,
            before: Number(child.getAttribute?.('data-mf-before')) || 0 });
        } else if (child.nodeType === 1 && child.classList.contains('mf-task')) {
          task = child.checked ? '[x] ' : '[ ] ';
        } else if (child.nodeType === 1 && BLOCK_TAGS[child.tagName]) {
          flushLiInline();
          var blkBody = block(child, ctx).replace(/^\n+|\n+$/g, '');
          if (blkBody) parts.push({ text: blkBody });
        } else if (child.nodeType === 1 && child.tagName === 'BR') {
          inlineBuf.push(inline(child, ctx));
          liAtStart = true;
        } else {
          var liCurCtx = liAtStart ? ctx : (liMidCtx || (liMidCtx = Object.assign({}, ctx, { notLineStart: true })));
          var liPart = inline(child, liCurCtx);
          inlineBuf.push(liPart);
          if (liPart) liAtStart = liPart.charAt(liPart.length - 1) === '\n';
        }
      }
      flushLiInline();
      var marker = itemMarker(item,ordered,number+i);
      if (task) {
        const original = item.getAttribute?.('data-mf-box');
        if (original && /^ {0,3}\[[ xX]\][ \t]+$/.test(original)) {
          task = original.replace(/\[([ xX])\]/, (_,x) => directTask.checked ? (x === 'X' ? '[X]' : '[x]') : '[ ]');
        }
      }
      var body = parts.map(function (part, idx) {
        return (idx ? (part.nested ? '\n'.repeat(1 + part.before) : '\n\n') : '') + part.text;
      }).join('').replace(/^\n+|\n+$/g, '');
      // An empty parent must not absorb its first child's list marker.
      if (parts[0]?.nested && item.querySelector(':scope > p:first-of-type')) body = '\n' + body;
      if (!task && (!ctx || ctx.tasks !== false) && /^ {0,3}\[[ xX]\][ \t]+/.test(body)) {
        body = body.replace(/^( {0,3})\[/, '$1\\[');
      }
      if ((task || body) && !/[ \t]$/.test(marker)) marker += ' ';
      var text = marker + (task || '') + body;
      var indent = ' '.repeat(MF.listMarker(marker)?.indent || marker.length);
      var lines = text.split('\n');
      for (var k = 1; k < lines.length; k++) lines[k] = lines[k] ? indent + lines[k] : '';
      const gap = i && Number(item.getAttribute?.('data-mf-gap'));
      out.push((gap > 0 ? '\n'.repeat(gap) : '') + lines.join('\n'));
    }
    return out.join('\n') + '\n\n';
  }

  function tableValues(row, ctx) {
    var opts = Object.assign({}, ctx, { table: true, notLineStart: true });
    return Array.prototype.map.call(row.cells, function (cell) {
      return inlineChildren(cell, opts).replace(/\n/g, ' ').trim();
    });
  }

  // Keep raw separators and surplus GFM cells attached to their row through
  // local history and row moves. A removed row takes its own surplus with it.
  MF.snapshotTable = function (node, lines, ctx) {
    if (!node || lines.length !== node.rows.length + 1) return;
    node.dataset.mfDelimiter = JSON.stringify([lines[1], tableAlignments(node.rows[0])]);
    Array.prototype.forEach.call(node.rows, function (row, i) {
      row.dataset.mfRow = JSON.stringify([lines[i ? i + 1 : 0], tableValues(row, ctx)]);
    });
  };

  function tableRow(row, values) {
    var saved = row.dataset && row.dataset.mfRow;
    if (saved) {
      var pair = JSON.parse(saved), raw = pair[0], original = pair[1];
      var spans = MF.tableCellSpans(raw);
      if (values.length === original.length && values.slice(spans.length).every(function (v) { return !v; })) {
        for (var c = Math.min(values.length, spans.length) - 1; c >= 0; c--) {
          if (values[c] === original[c]) continue;
          var from = spans[c][0], to = spans[c][1], old = raw.slice(from, to);
          raw = raw.slice(0, from) + old.match(/^\s*/)[0] + values[c] +
            (old.trim() ? old.match(/\s*$/)[0] : '') + raw.slice(to);
        }
        return raw;
      }
      for (var j = original.length; j < spans.length; j++) {
        values.push(raw.slice(spans[j][0], spans[j][1]).trim());
      }
    }
    return '| ' + values.join(' | ') + ' |';
  }

  function table(node, ctx) {
    var rows = node.rows;
    if (!rows || !rows.length) return '';
    var head = tableValues(rows[0], ctx);
    var aligns = tableAlignments(rows[0]);
    var saved = node.dataset && node.dataset.mfDelimiter && JSON.parse(node.dataset.mfDelimiter);
    var delimiter = saved && saved[1].join('|') === aligns.join('|') ? saved[0] : '| ' + aligns.join(' | ') + ' |';
    var out = [tableRow(rows[0], head), delimiter];
    for (var i = 1; i < rows.length; i++) out.push(tableRow(rows[i], tableValues(rows[i], ctx)));
    return out.join('\n') + '\n\n';
  }

  function tableAlignments(row) {
    return Array.prototype.map.call(row.cells, function (cell) {
      var align = cell.style.textAlign || cell.getAttribute('align') || '';
      return align === 'center' ? ':---:' : align === 'right' ? '---:' : align === 'left' ? ':---' : '---';
    });
  }

  function footnotePart(node, ctx) {
    return block(node, ctx).replace(/^\n+|\n+$/g, '');
  }

  // Rich history stores the DOM. Keep the baseline with its source fragment so
  // an undo, or editing another paragraph in the note, can reuse the exact text.
  function snapshotFootnotes(view, ctx) {
    var parts = view.querySelectorAll('[data-mf-fn-part]');
    for (var i = parts.length - 1; i >= 0; i--) {
      var part = parts[i];
      part.setAttribute('data-mf-fn-initial', footnotePart(part, ctx));
    }
  }

  function footnote(node, ctx) {
    var source = MF.footnoteSource(JSON.parse(node.getAttribute('data-mf-fn-source')));
    var body = node.querySelector(':scope > .mf-fn-body');
    var base = source.prefixes.slice(1).find(function (prefix, i) {
      return prefix && source.body[i + 1].trim();
    }) || '    ';
    var head = source.prefixes[0];
    var lines = [head];
    var previous = null;
    var children = body ? body.childNodes : [];
    for (var i = 0; i < children.length; i++) {
      var part = children[i];
      var value = footnotePart(part, ctx);
      var range = part.nodeType === 1 && part.getAttribute('data-mf-fn-part');
      var bounds = range && /^(\d+):(\d+)$/.exec(range);
      var start = bounds ? Number(bounds[1]) : -1;
      var end = bounds ? Math.min(Number(bounds[2]), source.lines.length) : -1;
      var unchanged = bounds && value === part.getAttribute('data-mf-fn-initial');
      if (!value && !unchanged) continue;
      if (!previous && start > 0 && source.body.slice(0, start).every(function (line) { return !line.trim(); })) {
        lines = source.lines.slice(0, start);
      } else if (previous && start >= 0 && previous.end >= 0 && start >= previous.end &&
          source.body.slice(previous.end, start).every(function (line) { return !line.trim(); })) {
        lines = lines.concat(source.lines.slice(previous.end, start));
      } else if (previous || start > 0) {
        lines.push('');
      } else {
        lines.length = 0;
      }
      if (unchanged && (start !== 0 || !lines.length)) {
        lines = lines.concat(source.lines.slice(start, end));
      } else {
        var edited = value.split('\n');
        for (var k = 0; k < edited.length; k++) {
          var prefix = !lines.length ? (/[ \t]$/.test(head) ? head : head + ' ') :
            (start + k > 0 && start + k < end && source.prefixes[start + k] !== undefined ?
              source.prefixes[start + k] : base);
          // A changed block may have acquired new lines after a blank.
          if (lines.length && edited[k] && !prefix && !source.body[start + k]) prefix = base;
          lines.push(edited[k] ? prefix + edited[k] : (!lines.length ? head : ''));
        }
      }
      previous = { end: end };
    }
    return lines.join('\n');
  }

  function block(node, ctx) {
    if (node.nodeType === 3) return clean(node.nodeValue).trim() ? escapeText(node.nodeValue, ctx) + '\n\n' : '';
    if (node.nodeType !== 1) return '';
    var el = node;
    var tag = el.tagName;
    if (el.classList.contains('mf-footnote-def') && el.hasAttribute('data-mf-fn-source')) return footnote(el, ctx) + '\n\n';
    var heading = /^H([1-6])$/.exec(tag);
    if (heading) return new Array(+heading[1] + 1).join('#') + ' ' + inlineChildren(el, Object.assign({}, ctx, { notLineStart: true })).trim() + '\n\n';
    if (tag === 'P') {
      // The inline serializer knows whether a textless object has source.
      var paragraph = inlineChildren(el, ctx);
      if (paragraph) return paragraph + '\n\n';
      const gap = Number(el.getAttribute('data-mf-list-gap'));
      return gap > 1 ? '\n'.repeat(gap - 1) : '';
    }
    if (tag === 'BLOCKQUOTE') return quote(el, ctx);
    if (tag === 'UL' || tag === 'OL') return list(el, ctx);
    if (tag === 'TABLE') return table(el, ctx);
    if (tag === 'HR') return '---\n\n';
    if (tag === 'PRE') return fencedCode(el.textContent, el.getAttribute('data-lang') || '');
    if (tag === 'DETAILS') return '---\n' + clean(el.querySelector('pre') ? el.querySelector('pre').textContent : el.textContent).replace(/^前置元数据\s*/, '').trim() + '\n---\n\n';
    if (tag === 'DIV') {
      if (el.classList.contains('mf-code-wrap') || el.classList.contains('mf-mermaid')) {
        var pre = el.querySelector('pre');
        var codeLang = el.classList.contains('mf-mermaid') ? 'mermaid' : (el.getAttribute('data-lang') || '');
        return fencedCode(pre ? pre.textContent : el.textContent, codeLang, el.dataset.mfFence);
      }
      if (el.classList.contains('mf-table-wrap')) {
        var tbl = el.querySelector('table');
        return tbl ? table(tbl, ctx) : '';
      }
      if (el.classList.contains('mf-math-block') || el.hasAttribute('data-mf-math')) {
        var blkTex = el.getAttribute('data-mf-tex');
        return '$$\n' + (blkTex !== null ? blkTex : mathText(el)) + '\n$$\n\n';
      }
      if (el.classList.contains('mf-html')) return (el.classList.contains('mf-html-source') ? el.textContent : el.innerHTML) + '\n\n';
      var hasBlock = false;
      for (var i = 0; i < el.children.length; i++) if (BLOCK_TAGS[el.children[i].tagName]) { hasBlock = true; break; }
      if (hasBlock) return blockChildren(el, ctx);
    }
    if (BLOCK_TAGS[tag] && tag !== 'DIV') return blockChildren(el, ctx);
    return inline(el, ctx) + '\n\n';
  }

  function blockChildren(node, ctx) {
    var out = [];
    var inlineBuf = [];
    function flushInline() {
      if (!inlineBuf.length) return;
      var joined = inlineBuf.join('');
      inlineBuf.length = 0;
      if (joined.trim()) out.push(joined + '\n\n');
    }
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (isInlineNode(child)) {
        inlineBuf.push(inline(child, ctx));
      } else {
        flushInline();
        out.push(block(child, ctx));
      }
    }
    flushInline();
    return out.join('');
  }

  function viewToMarkdown(view, opts) {
    var only = view.childNodes.length === 1 && view.firstElementChild;
    var raw = only && only.hasAttribute('data-mf-fn-source') ? footnote(only, opts) :
      blockChildren(view, opts || {}).replace(/^\n+|\n+$/g, '');
    if (!opts || opts.hadNewline !== false) raw += '\n';
    return raw;
  }

  MF.snapshotReferences = function (view, ctx) {
    var opts = Object.assign({}, ctx, { referenceText: true });
    view.querySelectorAll('a[data-mf-ref]').forEach(function (el) {
      if (!el.hasAttribute('data-mf-ref-original')) {
        el.setAttribute('data-mf-ref-original', inlineChildren(el, opts));
      }
    });
  };
  MF.snapshotFootnotes = snapshotFootnotes;
  MF.viewToMarkdown = viewToMarkdown;
  MF.escapeMarkdownText = escapeText;
})(typeof window !== 'undefined' ? window : globalThis);
