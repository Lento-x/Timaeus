/* MarkFlow - convert an edited rendered block back to Markdown. */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  if (typeof module !== 'undefined' && module.exports) {
    require('./edit-content.js');
    require('./block-syntax.js');
    require('./lexer.js');
    require('./inline.js');
  }
  var BLOCK_TAGS = { P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, PRE: 1, TABLE: 1, HR: 1, DETAILS: 1 };

  function clean(text,node) { return MF.editContent.sourceText(String(text || ''),node).replace(/\u00a0/g,' '); }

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

  function escapeText(text, ctx, node) {
    return escapeLiteral(clean(text,node),ctx,node);
  }

  // Pasted text has no Chromium caret pads. Only normalize text from a DOM draft.
  function escapeLiteral(text, ctx, node) {
    // Most text nodes between marks have nothing to quote. Include the
    // starts of block prefixes as well as both ends of a reference label.
    if (!/[\\\x60*_<>~=#$\[\]0-9+-]/.test(text)) return text;
    var out = text
      // In authored prose the slash before a letter or number is literal,
      // as in a Windows path. Markdown escape pairs have their own node.
      .replace(node ? /\\(?![\p{L}\p{N}])/gu : /\\/g, '\\\\')
      .replace(/`/g, '\\`')
      .replace(/\*/g, '\\*')
      .replace(/_/g,(ch,i,s) => node && MF.inline.wordUnderscore(s,i,ctx?.underscoreWidth) ? ch : '\\_')
      .replace(/</g, '\\<');
    if (!ctx || ctx.mark !== false) out = out.replace(/==/g, '\\==');
    if (!ctx || ctx.strike !== false) out = out.replace(/~+/g, function (run) {
      return run.length > 2 ? run : run.replace(/~/g, '\\~');
    });
    if (!ctx || ctx.math !== false) out = out.replace(/\$/g, '\\$');
    var mid = !!(ctx && ctx.notLineStart);
    if (out.includes('[')) {
      const hits = MF.inline.literalBrackets(out,ctx,ctx?.refs);
      if (hits.length) out = out.replace(/\[/g, (mark,offset) => {
        if (offset !== hits[hits.length-1]) return mark;
        hits.pop();
        return '\\[';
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

  // splitTableRow removes one backslash before every pipe before parsing
  // Markdown. Its inverse belongs to the complete cell, including markers,
  // reference labels, TeX and footnotes, exactly once after serialization.
  function tablePipes(text, ctx) {
    return ctx && ctx.table ? text.replace(/\|/g, '\\|') : text;
  }


  function titleSuffix(node) {
    var title = node.getAttribute('title');
    return title ? ' "' + title.replace(/"/g, '\\"') + '"' : '';
  }

  function referenceImageText(el,alt) {
    const raw = el.getAttribute(el.getAttribute('data-mf-ref-style') === 'full' ?
      'data-mf-ref-original' : 'data-mf-ref');
    const quote = value => value.replace(/[\\[\]]/g,'\\$&');
    if (raw == null) return quote(alt);
    const before = MF.inline.referenceAlt(raw);
    if (before === alt) return raw;
    if (!raw.includes('\\')) return quote(alt);

    // Keep literal backslashes in unchanged text. If the next character
    // becomes a bracket, a backslash or the end, it now needs quoting.
    let left = 0, right = 0;
    const limit = Math.min(alt.length,before.length);
    while (left < limit && alt[left] === before[left]) left++;
    while (left+right < limit && alt.at(-1-right) === before.at(-1-right)) right++;
    const literal = new Set();
    for (let i=0, pos=0; i<raw.length; i++, pos++) {
      if (raw[i] !== '\\') continue;
      if (/[\\[\]]/.test(raw[i+1])) { i++; continue; }
      if (pos < left) literal.add(pos);
      else if (pos >= before.length-right) literal.add(pos+alt.length-before.length);
    }
    return alt.replace(/[\\[\]]/g,(ch,i) =>
      literal.has(i) && i+1 < alt.length && !/[\\[\]]/.test(alt[i+1]) ? ch : '\\'+ch);
  }

  const imageAltSource = alt => /[\[\]]/.test(alt) ? alt.replace(/[\\[\]]/g,'\\$&') : alt;

  // Encode delimiters only for a newly inserted file. Existing Markdown
  // keeps its exact spelling, including reference labels and angle brackets.
  MF.newImageMarkdown = function (src,alt = '') {
    const url = src.replace(/[\s<>()]/g, ch => ch === '(' ? '%28' : ch === ')' ? '%29' : encodeURIComponent(ch));
    return '!['+imageAltSource(alt)+']('+url+')';
  };

  // Both the marker bar and the writer show the author's spelling.
  // An alt attribute alone cannot distinguish a typed slash from an escape.
  MF.imageCaption = function (el) {
    const alt = el.getAttribute('alt') || '', ref = el.hasAttribute('data-mf-ref');
    const raw = el.getAttribute('data-mf-alt-source');
    if (raw != null && (ref ? MF.inline.referenceAlt(raw) : MF.inline.directAlt(raw)) === alt) return raw;
    if (ref) return referenceImageText(el,alt);
    return imageAltSource(alt);
  };

  // After a real opening marker, the first word of a style or caption
  // is already mid-line in the source, even in the first node of a paragraph.
  function afterOpening(ctx) {
    return ctx?.notLineStart ? ctx : {...ctx,notLineStart:true};
  }

  MF.referenceText = function (el,ctx) {
    if (el.tagName === 'IMG') return MF.imageCaption(el);
    const raw = inlineChildren(el,{...ctx,inLink:true,
      notLineStart:ctx?.notLineStart || el.getAttribute('data-mf-open') !== ''});
    // Protect programmatic insertions too, but never undo an explicit
    // delimiter edit. Pairs can span several formatted children.
    if (!/[\[\]]/.test(raw) || el.querySelector?.('.mf-raw-delim')) return raw;
    const hits = MF.inline.captionEscapes(raw,ctx,true);
    return hits.size ? raw.replace(/[\[\]]/g,(ch,i) => hits.has(i) ? '\\'+ch : ch) : raw;
  };

  // A shorthand can retain its destination after a caption edit only by
  // spelling out the second label. Show the same choice in the live fields.
  MF.referenceStyle = function (el,ctx,text) {
    const style = el.getAttribute('data-mf-ref-style');
    if (style !== 'shortcut' && style !== 'collapsed') return 'full';
    const original = el.getAttribute('data-mf-ref-original') ?? el.getAttribute('data-mf-ref');
    if (text == null) text = MF.referenceText(el,ctx);
    return text === original ? style : 'full';
  };

  function referenceMarkdown(el, text, prefix) {
    const label = el.getAttribute('data-mf-ref');
    if (label === null) return null;
    const style = MF.referenceStyle(el,null,text);
    if (style === 'shortcut') return prefix + '[' + label + ']';
    if (style === 'collapsed') return prefix + '[' + label + '][]';
    return prefix + '[' + text + '][' + label + ']';
  }

  MF.imageMarkdown = function (el,ctx) {
    const html = el.getAttribute('data-mf-raw-html');
    if (html !== null) return html;
    const label = MF.imageCaption(el);
    if (el.hasAttribute('data-mf-ref')) return referenceMarkdown(el,label,'!');
    const src = MF.inline.sourceUrl(el,ctx), target = MF.inline.originalLink(el);
    const dest = target && target.title === (el.getAttribute('title') || '') ?
      target.target(src) : '('+src+titleSuffix(el)+')';
    return '![' + label + ']' + dest;
  };

  function restoreSpace(value,raw) {
    return raw && !raw.startsWith('\u200b') ? value.replace(value.includes('\n') ? '\n' : ' ',() => raw) : value;
  }

  function codeSpan(el) {
    const literal = node => MF.editContent.sourceText(node.textContent,node).replace(/\n/g,' ');
    const body = el.firstElementChild ? Array.from(el.childNodes,
      n => restoreSpace(literal(n),n.dataset?.mfSpacing)).join('') : literal(el);
    const left = el.getAttribute('data-mf-open'), right = el.getAttribute('data-mf-close');
    if (left !== null && (!/^\x60+$/.test(left) || left !== (right ?? '\x60'))) {
      return inlineDelimiters(el,body,'\x60','\x60');
    }
    const padding = {before:el.getAttribute('data-mf-code-before'),after:el.getAttribute('data-mf-code-after')};
    const {open,close} = MF.inline.codeMarkers(body,left?.length,padding);
    return open + body + close;
  }

  function mathText(node) {
    return node.getAttribute('data-mf-tex') ?? clean(MF.editContent.extractMathTex(node)).trim();
  }

  function delimiter(el, name, fallback) {
    const raw = el.getAttribute(name);
    return raw === null ? fallback : clean(raw);
  }

  function inlineDelimiters(el, content, open, close) {
    const o = delimiter(el,'data-mf-open',open);
    const c = delimiter(el,'data-mf-close',close);
    return o && c ? o + content + c : content;
  }

  function commentNodeText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return MF.editContent.sourceText(node.nodeValue,node);
    if (node.nodeType !== 1) return '';
    if (node.classList && node.classList.contains('mf-comment-toggle')) return '';
    if (node.tagName === 'BR') return '\n';
    var out = '';
    for (var i = 0; i < node.childNodes.length; i++) out += commentNodeText(node.childNodes[i]);
    return out;
  }

  function specialInline(el, ctx) {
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
        if (rawEnt && zwClean === rawEnt) return rawEnt;
        return escapeText(zwClean, ctx);
      }
      var entVis = entText.replace(/\u200b/g, '');
      if (!entVis) return '';
      if (rawEnt && MF.inline && MF.inline.decodeEntity) {
        if (entVis === MF.inline.decodeEntity(rawEnt)) return rawEnt;
      } else if (rawEnt && (entVis === '\u00a0' || entVis.length === 1)) {
        return rawEnt;
      }
      return escapeText(entVis, ctx);
    }
    if (el.classList.contains('mf-comment')) return commentNodeText(el);
    if (el.classList.contains('mf-raw-delim')) return clean(el.textContent);
    if (el.classList.contains('mf-inline-html-raw')) return MF.editContent.sourceText(el.textContent,el);
    if (el.classList.contains('katex') || el.classList.contains('mf-math') || el.classList.contains('mf-math-inline')) {
      const texBody = mathText(el);
      // Consume escape pairs before quoting a bare dollar. An authored
      // \$ must not gain another backslash every time a neighbour changes.
      return inlineDelimiters(el, texBody.replace(/\\[\s\S]|\$/g, s => s === '$' ? '\\$' : s), '$', '$');
    }
    if (el.classList.contains('mf-fnref')) {
      var fnBody = clean(el.textContent,el);
      var customOpen = el.getAttribute('data-mf-open');
      var customClose = el.getAttribute('data-mf-close');
      if (customOpen !== null || customClose !== null) {
        return (customOpen === null ? '[^' : customOpen) + fnBody + (customClose === null ? ']' : customClose);
      }
      var id = MF.blockSyntax.sanitizeFootnoteId(fnBody,true);
      if (!id) {
        id = el.getAttribute('data-fn-id') || ((el.id && el.id.indexOf('fnref-') === 0) ? el.id.slice(6) : '');
      }
      return id ? ('[^' + id + ']') : '';
    }
  }

  function inline(node, ctx) {
    if (node.nodeType === 3) return escapeText(node.nodeValue, ctx, node);
    if (node.nodeType !== 1) return '';
    var el = node;
    var tag = el.tagName;
    if (el.classList.length !== 0) {
      const special = specialInline(el,ctx);
      if (special !== undefined) return special;
    }
    if (el.getAttribute('data-mf-ref-literal') !== null && !el.firstElementChild) {
      const text = MF.editContent.sourceText(el.textContent,el);
      if (MF.inline.isReferencePair(text)) return text;
    }
    var htmlSource = el.getAttribute('data-mf-html-source');
    if (htmlSource !== null) {
      // Text shown while the HTML switch is off can round-trip through a rich edit.
      try {
        var rawTag = JSON.parse(htmlSource);
        if (el.textContent === rawTag) return rawTag;
      } catch (err) { /* A pasted attribute is not necessarily editor metadata. */ }
    }
    const spacing = el.getAttribute('data-mf-spacing');
    if (spacing) {
      if (tag === 'BR') return spacing;
      // Chromium may normalize a soft newline to a space when the author
      // changes an adjacent character. Keep any text typed into this span.
      return restoreSpace(inlineChildren(el,ctx),spacing);
    }
    if (tag === 'BR') {
      var rawBr = el.getAttribute('data-mf-raw-br');
      if (rawBr !== null) return rawBr;
      var hard = el.getAttribute('data-mf-break');
      if (hard === 'slash') return '\\\n';
      return hard === 'space' || !MF.editContent.terminalBreak(el) ? '  \n' : '';
    }
    if (tag === 'IMG') return MF.imageMarkdown(el,ctx);
    var rawOpen = el.getAttribute && el.getAttribute('data-mf-raw-open');
    if (rawOpen !== null) {
      var rawClose = el.getAttribute('data-mf-raw-close');
      var rawContent = inlineChildren(el,rawOpen ? afterOpening(ctx) : ctx);
      return rawOpen + rawContent + (rawClose ?? '</' + tag.toLowerCase() + '>');
    }
    if (tag === 'CODE') {
      return codeSpan(el);
    }
    if (tag === 'A') {
      var isOpen = el.hasAttribute('data-mf-open');
      if (el.hasAttribute('data-mf-ref') && !el.hasAttribute('data-mf-url')) {
        var refContent = MF.referenceText(el,ctx);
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
      var href = MF.inline.sourceUrl(el,ctx);
      var customUrl = el.getAttribute('data-mf-url');
      var autolink = el.getAttribute('data-mf-autolink');
      var urlText = el.getAttribute('data-mf-url-text');
      if (autolink === 'angle') {
        var angleBody = clean(el.textContent);
        var angleOpen = el.getAttribute('data-mf-open');
        var angleClose = el.getAttribute('data-mf-close');
        if (angleOpen !== null || angleClose !== null) {
          return (angleOpen === null ? '<' : clean(angleOpen)) + angleBody + (angleClose === null ? '>' : clean(angleClose));
        }
        if (customUrl === null) return '<' + angleBody + '>';
      }
      if (autolink === 'bare' && !isOpen && customUrl === null && clean(el.textContent) === urlText) {
        return urlText;
      }
      if (isOpen) {
        // The editor only stores delimiters that changed. Typing beside
        // "[" can leave the other two at their implicit defaults.
        var open = el.getAttribute('data-mf-open'), sep = el.getAttribute('data-mf-sep') ?? '](', close = el.getAttribute('data-mf-close') ?? ')';
        if (!open || !sep || !close) return inlineChildren(el,ctx);
        return open + MF.referenceText(el,ctx) + sep + href + titleSuffix(el) + close;
      }
      var content = MF.referenceText(el,ctx);
      const original = MF.inline.originalLink(el);
      if (original && original.title === (el.getAttribute('title') || '')) {
        return '[' + content + ']' + original.target(customUrl);
      }
      return '[' + content + '](' + (href || '') + titleSuffix(el) + ')';
    }

    const spec = MF.inline.byTag[tag];
    if (spec) {
      const parent = ctx?.['in_'+spec.kind];
      const opening = delimiter(el,'data-mf-open',spec.open);
      const closing = delimiter(el,'data-mf-close',spec.close);
      if (!opening || !closing || (parent && el.getAttribute('data-mf-style-parent') !== parent+' '+opening)) {
        return inlineChildren(el,ctx);
      }
      // A lone text run has no child style to inherit this marker.
      // Underscores may still need the width of the enclosing delimiter.
      const only = el.firstChild;
      if (only?.nodeType === 3 && !only.nextSibling &&
          !only.data.includes('_') && !el.hasAttribute('data-mf-indent')) {
        const text = escapeText(only.data,afterOpening(ctx),only);
        return text && opening + text + closing;
      }
      const nested = {...ctx,notLineStart:true,['in_'+spec.kind]:opening};
      if (/^_+$/.test(opening)) {
        // The parser treats ___ as one combined marker. Its inner EM is
        // structural, not a separate single-underscore delimiter.
        const outer = el.parentElement;
        const paired = opening === '_' && ctx?.in_bold === '__' &&
          outer?.tagName === 'STRONG' && outer.dataset?.mfClose === '__' && el.dataset?.mfClose === '_' &&
          Array.from(outer.childNodes).every(n => n === el || n.classList?.contains('mf-delimiter'));
        nested.underscoreWidth = paired ? 3 : Math.min(ctx?.underscoreWidth || 3,opening.length);
      }
      const content = inlineChildren(el,nested);
      return content && opening + content + closing;
    }
    if (tag === 'SPAN' || tag === 'FONT') {
      // A Wiki compatibility span contains the author's exact literal
      // spelling. Editing a neighbour must not escape '_' in an old path.
      if (el.classList.contains('mf-wiki') && el.childNodes.length===1 && el.firstChild.nodeType===3 &&
          /^\[\[[^\[\]\r\n]+\]\]$/.test(el.textContent)) return el.textContent;
      const active = MF.inline.styleKinds(el).filter(kind => !ctx?.['in_'+kind]);
      if (!active.length) return inlineChildren(el,ctx);
      const nested = {...ctx,notLineStart:true};
      for (const kind of active) nested['in_'+kind] = true;
      let text = inlineChildren(el,nested);
      for (const kind of active) {
        const {open,close} = MF.inline.formats[kind];
        if (text) text = open + text + close;
      }
      return text;
    }
    if (tag === 'KBD' || tag === 'SUB' || (tag === 'SUP' && !el.classList.contains('mf-fnref'))) {
      const content = inlineChildren(el,afterOpening(ctx));
      if (!content) return '';
      const name = tag.toLowerCase();
      return '<'+name+'>'+content+'</'+name+'>';
    }
    return inlineChildren(el,ctx);
  }


  // Reuse an authored run only while every one of its underscores remains
  // text. Two formerly separate runs can become emphasis after deleting a
  // space. Let the same parser that renders this paragraph settle that case.
  function wordSpelling(parts,runs,ctx,recheck=false) {
    const source = parts.join('');
    if (!ctx?.underscoreWidth && /^[^_]*[A-Za-z0-9]_+[A-Za-z0-9][^_]*$/.test(source)) return source;
    let offset = 0, index = 0;
    for (const run of runs) {
      while (index < run.index) offset += parts[index++].length;
      run.from = offset + parts[index].indexOf(run.raw);
      run.to = run.from + run.raw.length;
      // Inside another underscore style protect both edges of the run.
      run.quote = ctx?.underscoreWidth && !(source.slice(run.from-2,run.from)==='\\_' &&
        /[A-Za-z0-9]/.test(source.charAt(run.to)));
    }
    const rule = !/[^\s_]/.test(source) || source.split('\n').some(line => MF.RE.hr.test(line));
    if (!rule) {
      const opts = {...MF.markdownSyntax(ctx || {}),forPlainText:true,katex:false,
        refs:ctx?.refs,inLink:!!ctx?.inLink};
      let next = 0;
      MF.inline.render(source,opts,(_,from,to)=>{
        while (next < runs.length && runs[next].to <= from) next++;
        while (next < runs.length && runs[next].from < to) runs[next++].quote = true;
      });
      if (!runs.some(run => run.quote)) return source;
    }
    // Escaping one run can change the next pair. Check the combined
    // spelling once more before retaining unrelated original runs.
    const keep = [];
    for (const run of runs) {
      if (rule || recheck || run.quote) parts[run.index] = run.escaped;
      else keep.push(run);
    }
    return keep.length ? wordSpelling(parts,keep,ctx,true) : parts.join('');
  }

  function inlineChildren(node, ctx) {
    var out = [], words;
    var atStart = !(ctx && ctx.notLineStart);
    var midCtx = atStart ? null : ctx;
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      // A soft or hard Markdown break restarts the line. Literal <br>
      // stays on the same source line, regardless of the screen layout.
      if (atStart && ctx?.notLineStart) ctx = {...ctx,notLineStart:false};
      var curCtx = atStart ? ctx : (midCtx || (midCtx = Object.assign({}, ctx, { notLineStart: true })));
      const raw = child.tagName === 'SPAN' && MF.inline.originalWordRun(child);
      const exact = raw && child.textContent === raw;
      let part = exact ? '\\_'.repeat(raw.length) : inline(child,curCtx);
      if (raw && (!ctx?.underscoreWidth || raw.length < ctx.underscoreWidth)) {
        const spelling = exact ? raw : part.replace('\\_'.repeat(raw.length),raw);
        if (spelling !== part) {
          (words ??= []).push({index:out.length,raw,escaped:part});
          part = spelling;
        }
      }
      out.push(part);
      if (part) {
        atStart = part.endsWith('\n') || (part.endsWith(' ') && child.dataset?.mfSpacing && /\n *$/.test(part));
      }
    }
    const text = words ? wordSpelling(out,words,ctx) : out.join('');
    return text && node.dataset?.mfIndent ? node.dataset.mfIndent + text : text;
  }

  function inlineMarkdown(node, ctx) {
    return tablePipes(inlineChildren(node,ctx),ctx);
  }
  MF.inlineMarkdown = inlineMarkdown;

  function fencedCode(text, lang, head) {
    var body = clean(text);
    var m = /^( {0,3})(\x60{3,}|~{3,})(.*)$/.exec(head || '');
    var indent = m ? m[1] : '';
    if (indent) body = body.replace(/^/gm,indent);
    const parsed = m && {fenced:true,indent,fence:m[2],info:m[3].trim(),infoSource:m[3]};
    return MF.blockSyntax.buildCodeRaw(parsed,body,parsed ? parsed.info : lang) + '\n\n';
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

  // An empty source prefix is meaningful. It survives edits to this
  // paragraph, never a new line or a line that now starts another block.
  function continues(lines,i,line,ctx) {
    return i > 0 && MF.lazyContinuation({count:lines.length,get:j=>lines[j]},i,line,ctx || {});
  }

  function prefixedText(body,prefix,node,explicit,ctx) {
    const original = node?.dataset?.mfQuotePrefixes?.split('\n');
    const lines = body.split('\n');
    const depthOf = p => (p.match(/>/g) || []).length;
    const depth = depthOf(prefix);
    const same = original?.length === lines.length && depthOf(original[0]) === depth;
    return lines.map((line,i) => {
      if (!line) return explicit ? prefix : prefix.trim();
      const saved = original?.[i];
      if (saved == null) return prefix + line;
      const count = depthOf(saved);
      if (count !== depth && !(same && count < depth && continues(lines,i,line,ctx))) return prefix + line;
      // ">甲" needs its optional space back if the author types a leading
      // space. Otherwise the quote parser would consume the new character.
      return saved + (saved.endsWith('>') && /^[ \t]/.test(line) ? ' ' : '') + line;
    }).join('\n');
  }

  function quoteLines(body, prefix,node,ctx) {
    var text = body.replace(/^\n+|\n+$/g, '');
    if (!text) return '';
    return prefixedText(text,prefix,node,false,ctx);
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
        if (MF.editContent.emptyMathExit(child)) continue;
        var pDepth = quoteDepthOf(child.querySelector(':scope > .mf-quote-marker'), depth);
        // A real trailing newline in a paragraph survives deletion of the
        // last character on its continuation. Only a placeholder BR is empty.
        const bodyText = inlineChildren(child, ctx);
        const prefix = quotePrefixForDepth(pDepth);
        const pText = bodyText && prefixedText(bodyText,prefix,child,true,ctx);
        const tight = child.dataset?.mfQuoteTight;
        if (pText) {
          segs.push({node:child, text:pText, firstDepth:pDepth, lastDepth:pDepth, empty:false, tight});
        } else if (pDepth > 0) {
          const explicit = child.dataset?.mfQuoteEmpty;
          segs.push({text:explicit ? prefix : prefix.trim(), firstDepth:pDepth, lastDepth:pDepth, empty:!explicit, tight});
        }
      } else if (child.nodeType === 1) {
        var body = block(child, ctx);
        if (child.dataset && body === child.dataset.mfQuoteBaseline) body = child.dataset.mfQuoteSource;
        var bText = quoteLines(body, quotePrefixForDepth(depth),child,ctx);
        if (bText) segs.push({node:child, text:bText, firstDepth:depth, lastDepth:depth, empty:false});
      }
    }
    flushInline();
    if (!segs.length) return null;
    const parts = [];
    const lastText = segs.findLastIndex(s => !s.empty);
    for (let i = 0; i < segs.length; i++) {
      const cur = segs[i], prev = segs[i-1];
      if (prev) {
        const shared = Math.min(depth, prev.lastDepth, cur.firstDepth);
        // A legacy run of bare blank markers shares one paragraph separator.
        const separate = !cur.tight && !prev.empty && i <= lastText;
        if (!shared) parts.push('\n\n');
        else if (!separate) parts.push('\n');
        else {
          const before = cur.node?.dataset?.mfQuoteBefore;
          const original = shared === depth && before && before === prev.node?.dataset?.mfQuoteAfter &&
            /^\d+(\n(?:[ \t>]+\n)?)$/.exec(before);
          parts.push(original ? original[1] : '\n' + quotePrefixForDepth(shared).trim() + '\n');
        }
      }
      parts.push(cur.text);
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

  // Only exceptional prefixes need storing. Fences and tables may also have
  // extra source syntax that a rendered object cannot reconstruct.
  MF.snapshotQuoteParts = function (quote, lines, ctx) {
    let previous;
    MF.visitQuote(lines,ctx,quote,(b,node,depth,start,end,inner) => {
      if (!node) return;
      // A text paragraph still owns a line if its last glyph is deleted.
      // Only legacy bare markers may collapse into the separator next door.
      if (b.type === 'paragraph') node.dataset.mfQuoteEmpty = '1';
      const normal = quotePrefixForDepth(depth);
      // Reuse an exceptional separator only while its two owners are still
      // neighbours. Newly inserted paragraphs get their own separator.
      if (previous && previous.node.parentNode === node.parentNode &&
          !b.quoteTight && b.type !== 'blank' && previous.type !== 'blank') {
        const gap = ['',...lines.slice(previous.end,start),''].join('\n');
        if (gap !== '\n'+normal.trim()+'\n') {
          node.dataset.mfQuoteBefore = previous.node.dataset.mfQuoteAfter = start + gap;
        }
      }
      previous = {node,end,type:b.type};
      const body = inner.slice(b.start,b.end);
      const prefixes = MF.containers.prefixes(lines,start,body,normal);
      if (prefixes != null) node.dataset.mfQuotePrefixes = prefixes;
      if ((b.type !== 'code' && b.type !== 'table') ||
          !node.matches('.mf-code-wrap,.mf-mermaid,.mf-table-wrap')) return;
      const source = body.join('\n');
      const baseline = block(node,ctx);
      if (baseline !== source + '\n\n') {
        node.dataset.mfQuoteSource = source;
        node.dataset.mfQuoteBaseline = baseline;
      }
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
      const saved = item.dataset?.mfIndents?.split('\n');
      const same = saved?.length === lines.length && saved[0] === marker;
      for (let k = 1; k < lines.length; k++) {
        const line = lines[k];
        if (!line) {
          if (same && /^[ \t]+$/.test(saved[k])) lines[k] = saved[k];
          continue;
        }
        let prefix = indent;
        if (same && saved[k] !== indent) {
          const candidate = saved[k] + line;
          // Don't consume whitespace just typed at the start of a lazy line.
          if (MF.dedent(candidate,indent.length) === line &&
              (MF.indentOf(saved[k]) >= indent.length || (lines[k-1].trim() && continues(lines,k,candidate,ctx)))) {
            prefix = saved[k];
          }
        }
        lines[k] = prefix + line;
      }
      const gap = i && Number(item.getAttribute?.('data-mf-gap'));
      out.push((gap > 0 ? '\n'.repeat(gap) : '') + lines.join('\n'));
    }
    return out.join('\n') + '\n\n';
  }

  function tableValues(row, ctx) {
    var opts = Object.assign({}, ctx, { table: true, notLineStart: true });
    return Array.prototype.map.call(row.cells, function (cell) {
      return inlineMarkdown(cell, opts).replace(/\n/g, ' ').trim();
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

  function tableRow(saved, values, delimiter = false) {
    if (saved) {
      var pair = JSON.parse(saved), raw = pair[0], original = pair[1];
      var spans = MF.tableCellSpans(raw);
      if (values.length === original.length && values.slice(spans.length).every(function (v) { return !v; })) {
        for (var c = Math.min(values.length, spans.length) - 1; c >= 0; c--) {
          if (values[c] === original[c]) continue;
          const [from,to] = MF.tableCellContent(raw,spans[c]);
          // Alignment only adds or removes colons. Keep the author's rule
          // length, padding, outer pipes and other columns verbatim.
          const value = delimiter ? values[c].replace('---',raw.slice(from,to).replaceAll(':','')) : values[c];
          raw = raw.slice(0,from) + value + raw.slice(to);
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
    const serialize = row => tableRow(row.dataset?.mfRow,tableValues(row,ctx));
    const delimiter = tableRow(node.dataset?.mfDelimiter,tableAlignments(rows[0]),true);
    const out = [serialize(rows[0]),delimiter];
    for (let i = 1; i < rows.length; i++) out.push(serialize(rows[i]));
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
        // Splitting or joining a paragraph can invalidate the previous
        // source end. The gap immediately before this surviving part is
        // still anchored. Copy only physical blank lines, never the head.
        let gap = start;
        if (previous) while (gap > 0 && /^[ \t]*$/.test(source.lines[gap-1])) gap--;
        if (gap < start) lines = lines.concat(source.lines.slice(gap,start));
        else lines.push('');
      } else {
        lines.length = 0;
      }
      if (unchanged && (start !== 0 || !lines.length)) {
        lines = lines.concat(source.lines.slice(start, end));
      } else {
        var edited = value.split('\n');
        for (var k = 0; k < edited.length; k++) {
          var prefix = !lines.length ? head :
            (start + k > 0 && start + k < end && source.prefixes[start + k] !== undefined ?
              source.prefixes[start + k] : base);
          // A changed block may have acquired new lines after a blank.
          if (lines.length && edited[k] && !prefix && !source.body[start + k]) prefix = base;
          const blank = start >= 0 && edited.length === end-start && source.lines[start+k];
          lines.push(edited[k] ? prefix + edited[k] : !lines.length ? head :
            blank && /^[ \t]+$/.test(blank) ? blank : '');
        }
      }
      previous = { end: end };
    }
    // The first unedited body block can reuse its entire source line.
    // Substitute the exact live prefix last, even for incomplete syntax.
    var label = node.querySelector(':scope > .mf-fn-label[data-mf-fn-head]');
    if (label && lines[0].startsWith(head)) lines[0] = label.textContent + lines[0].slice(head.length);
    return lines.join('\n');
  }

  function block(node, ctx) {
    if (node.nodeType === 3) return clean(node.nodeValue).trim() ? escapeText(node.nodeValue, ctx) + '\n\n' : '';
    if (node.nodeType !== 1) return '';
    var el = node;
    var tag = el.tagName;
    if (el.classList.contains('mf-footnote-def') && el.hasAttribute('data-mf-fn-source')) return footnote(el, ctx) + '\n\n';
    var heading = /^H([1-6])$/.exec(tag);
    if (heading) {
      const text = inlineChildren(el,{...ctx,notLineStart:true});
      const style = el.dataset?.mfHeading;
      return MF.blockSyntax.headingSource(+heading[1],text,style && JSON.parse(style),ctx) + '\n\n';
    }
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
        return (el.dataset.mfOpen ?? '$$\n') + mathText(el) + (el.dataset.mfClose ?? '\n$$') + '\n\n';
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

  // Record editable baselines from the inside out, before the first input.
  // A cell in a list, quote or footnote owns its row just like a top-level
  // cell. Only take table sources from the matching parse of this block.
  MF.snapshotRichSource = function (view,b,li,ctx) {
    MF.snapshotReferences(view,ctx);
    const tables = view.querySelectorAll('table.mf-table');
    // visitQuote descends through consecutive quotes. A list item or a
    // footnote starts its own quote tree, with its own local line prefixes.
    const roots = view.querySelectorAll(':not(blockquote) > blockquote.mf-quote');
    const quotes = [];
    const nested = roots.length > Number(b.type === 'quote');
    let objects;
    if (nested || (tables.length && b.type !== 'table')) {
      objects = MF.containers.textMap(b,MF.blockSyntax.body(MF.blockText(li,b)),ctx,lines=>quotes.push(lines)).objects;
    } else if (b.type === 'quote') quotes.push(MF.blockLinesT(li,b));
    if (tables.length) {
      const sources = b.type === 'table' ? [MF.blockLinesT(li,b)] :
        objects.filter(o => o.kind === 'table').map(o => o.lines);
      if (sources.length === tables.length) {
        tables.forEach((table,i) => MF.snapshotTable(table,sources[i],ctx));
      }
    }
    if (roots.length === quotes.length) roots.forEach((node,i) => MF.snapshotQuoteParts(node,quotes[i],ctx));
    snapshotFootnotes(view,ctx);
  };

  MF.snapshotReferences = function (view, ctx) {
    view.querySelectorAll('a[data-mf-ref]').forEach(function (el) {
      if (!el.hasAttribute('data-mf-ref-original')) {
        el.setAttribute('data-mf-ref-original', MF.referenceText(el,ctx));
      }
    });
  };
  MF.snapshotFootnotes = snapshotFootnotes;
  MF.viewToMarkdown = viewToMarkdown;
  MF.escapeMarkdownText = (text,ctx) => tablePipes(escapeLiteral(String(text ?? ''),ctx),ctx);
})(typeof window !== 'undefined' ? window : globalThis);
