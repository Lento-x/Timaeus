/* Normalize literal typing and reparse explicitly edited Markdown inside its current container. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {ASCII_PUNCT,RAW_HTML_OPEN_EXACT_RE,isEscapeOwner,makeRawDelim,makeInlineHtmlRaw,makeEscapeSpan,
    setCollapsedCaret,caretOffsetInElement,mergeAdjacentRawDelims,cleanTextOnly} = MF.markers;
  const {ENTITY_EXACT_RE,ENTITY_SPACE_RE,ENTITY_ZW_RE,PHRASING_HTML:RAW_HTML_PHRASING_RE} = MF.inline;

  var LEVEL2_SKIP_SELECTOR = '.mf-delimiter, .mf-quote-marker, .mf-raw-delim, .mf-inline-html-raw, [data-mf-ref-literal], .mf-fnref, .mf-fn-label, a[data-mf-autolink], code:not([data-mf-raw-open]), pre, .katex, .mf-math-inline, .mf-math-block, .mf-table-tools';
  var SENTINEL_BASE = 0xE100;
  function visibleIndexInNode(nodeValue, rawOffset) {
    return nodeValue.slice(0, rawOffset).replace(/\u200b/g, '').length;
  }

  function rawIndexForVisible(nodeValue, visOffset) {
    var count = 0;
    for (var i = 0; i < nodeValue.length; i++) {
      if (count >= visOffset) return i;
      if (nodeValue.charCodeAt(i) !== 0x200b) count++;
    }
    return nodeValue.length;
  }

  /* ====================================================================== *
   * Level-1 Strict Literal Auto-Escape Normalization
   * ====================================================================== */
  function repairEscapeSpans(host) {
    if (!host) return false;
    var spans = host.querySelectorAll('.mf-escape');
    if (!spans.length) return false;
    var sel = global.getSelection();
    var mutated = false;

    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (!sp.isConnected) continue;
      var raw = sp.textContent || '';
      var val = raw.replace(/\u200b/g, '');
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && sp.contains(sel.anchorNode));
      var caretOff = caretInside ? caretOffsetInElement(sp, sel) : -1;

      if (!val) {
        var prev = sp.previousSibling, next = sp.nextSibling;
        sp.remove();
        if (caretInside) {
          if (prev && prev.nodeType === 3) setCollapsedCaret(prev, prev.nodeValue.length);
          else if (next && next.nodeType === 3) setCollapsedCaret(next, 0);
        }
        mutated = true;
        continue;
      }

      if (val.length === 1) {
        if (!ASCII_PUNCT.test(val)) {
          var plain = document.createTextNode(val);
          sp.parentNode.replaceChild(plain, sp);
          if (caretInside) setCollapsedCaret(plain, caretOff);
          mutated = true;
        } else if (raw !== val || sp.childNodes.length !== 1 || sp.firstChild.nodeType !== 3) {
          sp.textContent = val;
          if (caretInside && sp.firstChild) setCollapsedCaret(sp.firstChild, caretOff);
          mutated = true;
        }
        continue;
      }

      // Multiple characters ended up inside <span class="mf-escape">:
      // keep the single escaped punctuation char and spill the rest outside!
      var spilledBefore = '', spilledAfter = '', kept = '';
      if (caretInside && caretOff < val.length) {
        kept = val.slice(-1);
        spilledBefore = val.slice(0, -1);
      } else {
        kept = val.slice(0, 1);
        spilledAfter = val.slice(1);
      }
      if (!ASCII_PUNCT.test(kept)) {
        var whole = document.createTextNode(val);
        sp.parentNode.replaceChild(whole, sp);
        if (caretInside) setCollapsedCaret(whole, caretOff);
        mutated = true;
        continue;
      }
      sp.textContent = kept;
      if (spilledBefore) {
        var beforeNode = document.createTextNode(spilledBefore);
        sp.parentNode.insertBefore(beforeNode, sp);
        if (caretInside) setCollapsedCaret(beforeNode, caretOff);
      }
      if (spilledAfter) {
        var afterNode = document.createTextNode(spilledAfter);
        sp.parentNode.insertBefore(afterNode, sp.nextSibling);
        if (caretInside) setCollapsedCaret(afterNode, Math.max(0, caretOff - 1));
      }
      mutated = true;
    }
    return mutated;
  }

  function repairEntitySpans(host, editor) {
    if (!host) return false;
    var spans = host.querySelectorAll('.mf-entity');
    if (!spans.length) return false;
    var sel = global.getSelection();
    var mutated = false;

    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (!sp.isConnected) continue;
      var rawEnt = sp.getAttribute('data-mf-entity') || '';
      var isZw = sp.classList.contains('mf-entity-zw');
      var raw = sp.textContent || '';
      var val = raw.replace(/\u200b/g, '');
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && sp.contains(sel.anchorNode));
      var caretOff = caretInside ? caretOffsetInElement(sp, sel) : -1;

      if (!val) {
        var grpE = editor && editor.inlineMarkerGroupFor ? editor.inlineMarkerGroupFor(sp) : null;
        if (grpE) {
          editor.removeMarkerGroup(grpE);
        }
        var prev = sp.previousSibling, next = sp.nextSibling;
        sp.remove();
        if (caretInside) {
          if (prev && prev.nodeType === 3) setCollapsedCaret(prev, prev.nodeValue.length);
          else if (next && next.nodeType === 3) setCollapsedCaret(next, 0);
        }
        mutated = true;
        continue;
      }

      if (isZw) {
        if (val === rawEnt) continue;
        if (ENTITY_EXACT_RE.test(val)) {
          sp.setAttribute('data-mf-entity', val);
          if (!ENTITY_ZW_RE.test(val)) {
            sp.className = ENTITY_SPACE_RE.test(val) ? 'mf-entity mf-entity-space' : 'mf-entity';
            sp.textContent = MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(val) : val;
            if (caretInside && sp.firstChild) setCollapsedCaret(sp.firstChild, sp.firstChild.nodeValue.length);
          }
          mutated = true;
          continue;
        }
        var zwPlain = document.createTextNode(val);
        sp.parentNode.replaceChild(zwPlain, sp);
        if (caretInside) setCollapsedCaret(zwPlain, caretOff);
        mutated = true;
        continue;
      }

      var expected = rawEnt && MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(rawEnt) : '';
      if (expected && val === expected) {
        if (raw !== val || sp.childNodes.length !== 1 || sp.firstChild.nodeType !== 3) {
          sp.textContent = val;
          if (caretInside && sp.firstChild) setCollapsedCaret(sp.firstChild, Math.min(caretOff, val.length));
          mutated = true;
        }
        continue;
      }

      // Text typed into the edges of an .mf-entity -> spill dark text outside and keep the entity lossless!
      var spilledBefore = '', spilledAfter = '';
      if (expected && val.length > expected.length) {
        if (caretInside && caretOff <= val.length - expected.length && val.slice(-expected.length) === expected) {
          spilledBefore = val.slice(0, -expected.length);
        } else if (val.slice(0, expected.length) === expected) {
          spilledAfter = val.slice(expected.length);
        } else if (val.slice(-expected.length) === expected) {
          spilledBefore = val.slice(0, -expected.length);
        }
      }
      if (spilledBefore || spilledAfter) {
        sp.textContent = expected;
        if (spilledBefore) {
          var preN = document.createTextNode(spilledBefore);
          sp.parentNode.insertBefore(preN, sp);
          if (caretInside) setCollapsedCaret(preN, Math.min(caretOff, spilledBefore.length));
        }
        if (spilledAfter) {
          var afterRef = sp.nextSibling;
          var grpS = editor && editor.inlineMarkerGroupFor ? editor.inlineMarkerGroupFor(sp) : null;
          if (grpS && grpS.spans && grpS.spans.entity && grpS.spans.entity.isConnected && grpS.spans.entity.parentNode === sp.parentNode) {
            afterRef = grpS.spans.entity.nextSibling;
          }
          var postN = document.createTextNode(spilledAfter);
          sp.parentNode.insertBefore(postN, afterRef);
          if (caretInside) setCollapsedCaret(postN, Math.max(0, caretOff - expected.length));
        }
        mutated = true;
        continue;
      }

      // Entity glyph was replaced completely -> unwrap cleanly into literal text
      var grpU = editor && editor.inlineMarkerGroupFor ? editor.inlineMarkerGroupFor(sp) : null;
      if (grpU) {
        editor.removeMarkerGroup(grpU);
      }
      var repTn = document.createTextNode(val);
      sp.parentNode.replaceChild(repTn, sp);
      if (caretInside) setCollapsedCaret(repTn, caretOff);
      mutated = true;
    }
    return mutated;
  }

  function repairRawDelimSpans(host) {
    if (!host) return false;
    var spans = host.querySelectorAll('.mf-raw-delim');
    if (!spans.length) return false;
    var sel = global.getSelection();
    var mutated = false;

    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (!sp.isConnected) continue;
      var val = cleanTextOnly(sp.textContent);
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && sp.contains(sel.anchorNode));
      var caretOff = caretInside ? caretOffsetInElement(sp, sel) : -1;

      if (!val) {
        var p = sp.previousSibling, n = sp.nextSibling;
        sp.remove();
        if (caretInside) {
          if (p && p.nodeType === 3) setCollapsedCaret(p, p.nodeValue.length);
          else if (n && n.nodeType === 3) setCollapsedCaret(n, 0);
        }
        mutated = true;
        continue;
      }

      // Spill non-syntax text typed at either edge of a muted .mf-raw-delim into dark prose.
      // Allow trailing space inside .mf-raw-delim only when it can complete a line-start block prefix.
      var blockHost = sp.closest && sp.closest('p,li');
      var allowSpace = !!(blockHost && hostLineStartInfo(blockHost, sp) && /^[#>\-+*.\d) \t]+$/.test(val));
      var leadPlain = (allowSpace ? /^([^!-/:-@[-\x60{-~ \t\u00a0]+)/ : /^([^!-/:-@[-\x60{-~]+)/).exec(val);
      var trailPlain = (allowSpace ? /([^!-/:-@[-\x60{-~ \t\u00a0]+)$/ : /([^!-/:-@[-\x60{-~]+)$/).exec(val);
      if (leadPlain && leadPlain[1].length === val.length) {
        var txtOnly = document.createTextNode(val);
        sp.parentNode.replaceChild(txtOnly, sp);
        if (caretInside) setCollapsedCaret(txtOnly, caretOff);
        mutated = true;
        continue;
      }
      if (leadPlain) {
        var lp = leadPlain[1];
        val = val.slice(lp.length);
        sp.textContent = val;
        var lNode = document.createTextNode(lp);
        sp.parentNode.insertBefore(lNode, sp);
        if (caretInside) {
          if (caretOff <= lp.length) setCollapsedCaret(lNode, caretOff);
          else if (sp.firstChild) setCollapsedCaret(sp.firstChild, caretOff - lp.length);
          caretOff -= lp.length;
        }
        mutated = true;
      }
      if (trailPlain && val.length > trailPlain[1].length) {
        var tp = trailPlain[1];
        var keepLen = val.length - tp.length;
        sp.textContent = val.slice(0, keepLen);
        var tNode = document.createTextNode(tp);
        sp.parentNode.insertBefore(tNode, sp.nextSibling);
        if (caretInside && caretOff > keepLen) {
          setCollapsedCaret(tNode, caretOff - keepLen);
        }
        mutated = true;
      }
    }
    return mutated;
  }

  // A pipe inside a table is quoted once by the whole cell writer. An
  // inline escape here would quote it again, even in an untouched cell.
  function isAlwaysEscapedChar(ch, settings) {
    if (ch === '\\' || ch === '`' || ch === '*' || ch === '_' || ch === '<') return true;
    if (ch === '$' && (!settings || settings.math !== false)) return true;
    if (ch === '~' && (!settings || settings.strike !== false)) return true;
    return false;
  }

  function wrapCharsInTextNode(textNode, indices, caretVisOff, caption = false) {
    if (!indices.length || !textNode || !textNode.parentNode) return null;
    indices.sort(function (a, b) { return a - b; });
    var unique = [];
    for (var u = 0; u < indices.length; u++) {
      if (u === 0 || indices[u] !== indices[u - 1]) unique.push(indices[u]);
    }
    var raw = textNode.nodeValue || '';
    var vis = raw.replace(/\u200b/g, '');
    var parent = textNode.parentNode;
    var frag = document.createDocumentFragment();
    var pos = 0;
    var newCaretNode = null, newCaretOff = 0;

    for (var i = 0; i < unique.length; i++) {
      var idx = unique[i];
      if (idx < pos || idx >= vis.length) continue;
      if (idx > pos) {
        var seg = vis.slice(pos, idx);
        var segNode = document.createTextNode(seg);
        frag.appendChild(segNode);
        if (caretVisOff != null && caretVisOff >= pos && caretVisOff <= idx) {
          newCaretNode = segNode;
          newCaretOff = caretVisOff - pos;
        }
      }
      var esc = makeEscapeSpan(vis.charAt(idx));
      if (caption || (caretVisOff != null && /^[#.+)-]$/.test(vis[idx]))) esc.dataset.mfProvisional = vis[idx];
      frag.appendChild(esc);
      if (caretVisOff != null && caretVisOff === idx + 1) {
        newCaretNode = null; // will land at start of following text node (or new trailing node)
        newCaretOff = -1;
      }
      pos = idx + 1;
    }
    var tail = vis.slice(pos);
    var tailNode = tail ? document.createTextNode(tail) : null;
    if (tailNode) {
      frag.appendChild(tailNode);
      if (caretVisOff != null && newCaretOff === -1) {
        newCaretNode = tailNode;
        newCaretOff = 0;
      } else if (caretVisOff != null && caretVisOff >= pos && !newCaretNode) {
        newCaretNode = tailNode;
        newCaretOff = caretVisOff - pos;
      }
    } else if (caretVisOff != null && (newCaretOff === -1 || (!newCaretNode && caretVisOff >= pos))) {
      // Caret right after an escape span at the end of the text node:
      // place in a fresh trailing anchor after the escape span so further typing stays outside!
      var anchor = document.createTextNode('\u200b');
      frag.appendChild(anchor);
      newCaretNode = anchor;
      newCaretOff = 1;
    }
    parent.replaceChild(frag, textNode);
    return newCaretNode ? { node: newCaretNode, offset: newCaretOff } : null;
  }

  function hostLineStartInfo(host, targetTextNode) {
    // The first visible content node of this host, excluding editor controls.
    var cur = host.firstChild;
    while (cur) {
      if (cur === targetTextNode) return true;
      if (cur.nodeType === 3 && cur.nodeValue.replace(/\u200b/g, '') !== '') return false;
      if (cur.nodeType === 1) {
        if (cur.classList.contains('mf-quote-marker') || cur.classList.contains('mf-task') ||
            cur.classList.contains('mf-delimiter') || cur.classList.contains('mf-fn-label')) {
          cur = cur.nextSibling;
          continue;
        }
        return false;
      }
      cur = cur.nextSibling;
    }
    return false;
  }

  function isLineStartTextNode(host, textNode) {
    if (hostLineStartInfo(host, textNode)) return true;
    var prev = textNode.previousSibling;
    while (prev && prev.nodeType === 3 && prev.nodeValue.replace(/\u200b/g, '') === '') prev = prev.previousSibling;
    if (prev?.nodeType !== 1) return false;
    // A literal HTML break wraps on screen but does not start a Markdown line.
    if (prev.tagName === 'BR') return !prev.hasAttribute('data-mf-raw-br');
    return /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR)$/.test(prev.tagName);
  }

  // These block openers may turn into ordinary words on the next key.
  function provisionalPrefix(rest) {
    const m = /^( {0,3})(?:#{1,6}|[-+])(?=[ \t\u00a0]|$)/.exec(rest) ||
      /^( {0,3})-(?=[ \t]*-[ \t]*-[ \t-]*(?:\n|$))/.exec(rest) ||
      /^( {0,3}\d{1,9})[.)](?=[ \t\u00a0]|$)/.exec(rest);
    return m ? m[1].length : -1;
  }

  function findEscapeIndicesInText(vis, insStart, insEnd, settings, opts) {
    var indices = opts.link ? [] : MF.inline.literalBrackets(vis,settings,opts.refs);
    var sStart = Math.max(0, insStart);
    var sEnd = Math.min(vis.length, insEnd);

    // 1. Always-escaped syntax characters in the newly inserted slice
    for (var i = sStart; i < sEnd; i++) {
      // A full paste scan also sees prose that was already in the view.
      // Directly typed syntax still gets its own explicit escape.
      if (opts.rescan && vis[i] === '_' && MF.inline.wordUnderscore(vis,i)) continue;
      if (isAlwaysEscapedChar(vis.charAt(i), settings)) indices.push(i);
    }

    // 2. '==' highlight pair (check any '==' touching the edited point)
    if (!settings || settings.mark !== false) {
      var eqFrom = Math.max(0, sStart - 1);
      var eqTo = Math.min(vis.length, sEnd + 1);
      var eqPos = vis.indexOf('==', eqFrom);
      while (eqPos >= 0 && eqPos < eqTo) {
        indices.push(eqPos);
        eqPos = vis.indexOf('==', eqPos + 2);
      }
    }

    // 3. Line-start block triggers inside <p> / <li> (never inside <h1>-<h6>)
    if (opts.canBlockPrefix) {
      var lineStarts = [];
      if (opts.atLineStart) lineStarts.push(0);
      var nl = vis.indexOf('\n');
      while (nl >= 0) {
        lineStarts.push(nl + 1);
        nl = vis.indexOf('\n', nl + 1);
      }
      for (var li = 0; li < lineStarts.length; li++) {
        var ls = lineStarts[li];
        var rest = vis.slice(ls);
        const prefix = provisionalPrefix(rest);
        if (prefix >= 0) { indices.push(ls + prefix); continue; }
        var mQuote = /^( {0,3})>/.exec(rest);
        if (mQuote) { indices.push(ls + mQuote[1].length); continue; }
        var mTilde = /^( {0,3})(~)(?=~~)/.exec(rest);
        if (mTilde) { indices.push(ls + mTilde[1].length); continue; }
        var mEq = /^( {0,3})(=)(?==+[ \t]*(\n|$))/.exec(rest);
        if (mEq) { indices.push(ls + mEq[1].length); continue; }
        var mDef = /^( {0,3})\[(?=[^\]\n]+\]:)/.exec(rest);
        if (mDef) { indices.push(ls + mDef[1].length); continue; }
        if (opts.inNonTaskLi && (!settings || settings.tasks !== false)) {
          var mTask = /^( {0,3})\[(?=[ xX]\][ \t\u00a0])/.exec(rest);
          if (mTask) { indices.push(ls + mTask[1].length); continue; }
        }
      }
    }

    return indices;
  }

  // Reconsider only punctuation protected by this draft. The flag survives
  // undo, but is never read from or written to the author's Markdown.
  function relaxRedundantLeadingEscape(editor,host) {
    const sel = global.getSelection(), tail = sel?.anchorNode;
    if (!sel?.isCollapsed || tail?.nodeType !== 3 || tail.parentNode !== host ||
        !/^(P|LI)$/.test(host.tagName)) return false;
    let mark = tail.previousSibling;
    while (mark?.nodeType === 3 && !mark.data.replace(/\u200b/g,'')) mark = mark.previousSibling;
    const char = mark?.dataset?.mfProvisional;
    if (!char || !isEscapeOwner(mark) || cleanTextOnly(mark.textContent) !== char) return false;

    // The slash can still be visible between the number and its period.
    const group = editor.inlineMarkerGroupFor(mark);
    const prior = (group?.spans.escape || mark).previousSibling;
    const before = prior?.nodeType === 3 ? prior : null;
    if (!hostLineStartInfo(host,before || mark)) return false;
    const head = before?.data.replace(/\u200b/g,'') || '';
    const next = tail.data.replace(/^\u200b+/,'');
    if (!next || provisionalPrefix(head + char + next) === head.length) return false;

    // Keep the word in one text node. A separate '#' would still look
    // like a heading to the serializer even before a following digit.
    const pads = tail.length - next.length;
    const offset = Math.max(0,sel.anchorOffset - pads) + head.length + 1;
    tail.replaceData(0,pads,head + char);
    before?.remove();
    editor.removeMarkerGroup(group);
    mark.remove();
    setCollapsedCaret(tail,offset);
    return true;
  }

  // Pair across styles, never across a link boundary. An existing escape
  // is an author's choice. Only provisional brackets can lose their slash
  // when a later keystroke completes a pair.
  function protectCaption(editor,link,opts) {
    if (!link || !/[\[\]]/.test(link.textContent)) return false;
    const walker = document.createTreeWalker(link,NodeFilter.SHOW_TEXT);
    const runs = [];
    let text = '';
    for (let node; (node = walker.nextNode());) {
      const p = node.parentElement;
      if (p.closest('.mf-delimiter')) continue;
      const provisional = isEscapeOwner(p) && p.dataset.mfProvisional === node.data;
      if (!provisional && p.closest(LEVEL2_SKIP_SELECTOR + ', .mf-comment, .mf-escape, .mf-entity')) {
        text += '\ufffc';
        continue;
      }
      const value = node.data.replace(/\u200b/g,'');
      if (/[\[\]]/.test(value)) runs.push({node,from:text.length,value,provisional});
      text += value;
    }
    if (!runs.length) return false;
    const hits = MF.inline.captionEscapes(text,opts);
    const sel = global.getSelection();
    let changed = false;
    for (const {node,from,value,provisional} of runs) {
      const at = sel?.isCollapsed && sel.anchorNode === node ? visibleIndexInNode(node.data,sel.anchorOffset) : null;
      if (provisional) {
        if (hits.has(from)) continue;
        const owner = node.parentElement;
        editor.removeMarkerGroup(editor.inlineMarkerGroupFor(owner));
        owner.replaceWith(node);
        if (at != null) setCollapsedCaret(node,at);
      } else {
        const indices = [];
        for (let i=0;i<value.length;i++) if (hits.has(from+i)) indices.push(i);
        if (!indices.length) continue;
        const caret = wrapCharsInTextNode(node,indices,at,true);
        if (caret) setCollapsedCaret(caret.node,caret.offset);
      }
      changed = true;
    }
    return changed;
  }

  function escapeCrossNodeBrackets(host, settings) {
    // A paragraph with thousands of styled spans often has no brackets.
    // Check once before allocating a map of all the visible text nodes.
    if (!host.textContent.includes('[')) return false;
    // Handle literal "[**bold**](url)" or "[^6]" when '[' and '](url)' are separated by inline nodes.
    var textNodes = [];
    var buf = '';
    for (var ch = host.firstChild; ch; ch = ch.nextSibling) {
      if (ch.nodeType === 3) {
        var v = ch.nodeValue.replace(/\u200b/g, '');
        if (v) { textNodes.push({ node: ch, start: buf.length }); buf += v; }
      } else if (ch.nodeType === 1 && !ch.classList.contains('mf-delimiter') && !ch.classList.contains('mf-quote-marker') && !ch.classList.contains('mf-escape') && !ch.classList.contains('mf-raw-delim')) {
        buf += '\uE050';
      }
    }
    var hits = MF.inline.literalBrackets(buf,settings);
    if (!hits.length) return false;

    var sel = global.getSelection();
    var ancNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var ancVis = ancNode && ancNode.nodeType === 3 ? visibleIndexInNode(ancNode.nodeValue, sel.anchorOffset) : null;
    var mutated = false;
    for (var t = textNodes.length - 1, h = 0; t >= 0 && h < hits.length; t--) {
      var seg = textNodes[t];
      var local = [];
      while (h < hits.length && hits[h] >= seg.start) local.push(hits[h++] - seg.start);
      if (!local.length) continue;
      var careted = wrapCharsInTextNode(seg.node, local, seg.node === ancNode ? ancVis : null);
      if (careted) setCollapsedCaret(careted.node, careted.offset);
      mutated = true;
    }
    return mutated;
  }

  // Match committed characters to the new text only. Chromium can change
  // a non-breaking space into a regular one, or borrow the preceding
  // inline span for the next letter. Never mark a caret pad as user text.
  const explicitSpace = /[\u200b\u00a0\t]/;
  function markInput(editor,node,end,data,sel) {
    const start = end-data.length, el = node.parentElement;
    const comparable = s => s.replace(/[\t\u00a0]/g,' ');
    if (start<0 || comparable(node.data.slice(start,end))!==comparable(data)) return false;
    if (el.closest('.mf-delimiter,.mf-comment,.mf-inline-html-raw,.mf-raw-delim,[data-mf-ref-literal],[data-mf-html-source]')) {
      if (data.includes('\u200b')) el.dataset.mfSpacing = '\u200b';
      node.replaceData(start,data.length,data);
      sel?.collapse(node,end);
      return true;
    }
    if (el.closest('.mf-fn-label,.mf-quote-marker,.katex,.mf-math-inline')) return false;

    const space = el.dataset.mfSpacing;
    const token = el.matches('.mf-entity,.mf-escape');
    if (token && start && end!==node.length) return false;
    const field = token || (space && !space.includes('\n') && el.tagName==='SPAN' && !el.className && el.childNodes.length===1);
    if (field && space?.startsWith('\u200b') && /^\u200b+$/.test(data)) return true;
    const t = document.createElement('template');
    t.innerHTML = MF.inline.literalText(data);
    const last = t.content.lastChild;
    node.deleteData(start,data.length);
    if (field && (!start || start===node.length)) {
      const group = token && editor.inlineMarkerGroupFor(el);
      if (start) (group?.spans?.entity || el).after(t.content);
      else (group?.spans?.escape || el).before(t.content);
      if (!node.length) {
        if (group) editor.removeMarkerGroup(group);
        el.remove();
      }
    } else if (field) {
      // A word was inserted between two runs of original spaces.
      const rest = el.cloneNode(false);
      rest.append(node.splitText(start));
      el.after(t.content,rest);
    } else {
      node.splitText(start).before(t.content);
    }
    const at = last.nodeType===3 ? last : last.lastChild;
    if (sel && at) sel.collapse(at,at.length);
    return true;
  }

  Editor.prototype.preserveInputSpaces = function (view,data) {
    const sel = global.getSelection(), node = sel?.anchorNode;
    if (!explicitSpace.test(data) && !node?.parentElement?.dataset.mfSpacing) return;
    if (this.composing || !sel?.isCollapsed || !view.contains(node)) return;
    if (!data.includes('\n')) {
      if (node.nodeType===3) markInput(this,node,sel.anchorOffset,data,sel);
      return;
    }
    // Native multiline paste preserves the surrounding styles and may
    // split them across paragraphs. Verify each inserted line from the caret.
    const walker = document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
    walker.currentNode = node;
    let current = node, end = node.nodeType===3 ? sel.anchorOffset : 0;
    for (const line of data.split('\n').reverse()) {
      if (!line) continue;
      while (!end) {
        current = walker.previousNode();
        if (!current) return;
        end = current.length;
      }
      if (line.length>end) return;
      if (explicitSpace.test(line)) {
        if (!markInput(this,current,end,line,current===node?sel:null)) return;
      } else if (!current.data.slice(0,end).endsWith(line)) return;
      end = 0;
    }
  };

  Editor.prototype.normalizeLevel1Input = function (view, insertedData) {
    if (!view || view.contentEditable !== 'true') return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || !view.contains(sel.anchorNode)) return false;
    // Chromium can put the first character before the inline task paragraph,
    // between the checkbox and P. Keep that character in the paragraph.
    const inserted = sel.anchorNode;
    if (sel.isCollapsed && inserted.nodeType === 3 && inserted.previousSibling?.matches?.('input.mf-task') &&
        inserted.nextSibling?.matches?.('p.mf-p')) {
      const offset = sel.anchorOffset;
      inserted.nextSibling.prepend(inserted);
      sel.collapse(inserted,offset);
    }
    var anchorEl = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    if (!anchorEl) return false;
    if (anchorEl.closest(LEVEL2_SKIP_SELECTOR)) return false;

    var host = anchorEl.closest('p,h1,h2,h3,h4,h5,h6,li,td,th') || view;
    if (!view.contains(host)) host = view;

    var mutated = false;
    if (repairEscapeSpans(host)) mutated = true;
    if (repairEntitySpans(host, this)) mutated = true;
    if (repairRawDelimSpans(host)) mutated = true;

    sel = global.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed || !view.contains(sel.anchorNode)) return mutated;

    var node = sel.anchorNode;
    var offset = sel.anchorOffset;
    if (node.nodeType === 1) {
      var prevChild = offset > 0 ? node.childNodes[offset - 1] : null;
      if (prevChild && prevChild.nodeType === 3) {
        node = prevChild;
        offset = prevChild.nodeValue.length;
      } else {
        return mutated;
      }
    }
    if (node.nodeType !== 3) return mutated;
    var parentEl = node.parentElement;
    if (!parentEl || parentEl.closest(LEVEL2_SKIP_SELECTOR + ', .mf-escape, .mf-entity')) return mutated;

    var settings = this.ui.getSettings();
    var renderOpts = this.ui.getRenderOpts();
    var inTable = !!parentEl.closest('td,th');
    var canBlockPrefix = (host.tagName === 'P' || host.tagName === 'LI') && !inTable;
    var liOwner = host.tagName === 'LI' ? host : (host.tagName === 'P' && host.parentElement && host.parentElement.tagName === 'LI' && host.parentElement.firstElementChild === host ? host.parentElement : null);
    var inNonTaskLi = !!(liOwner && !liOwner.classList.contains('mf-li-task'));
    var vis = node.nodeValue.replace(/\u200b/g, '');
    var caretVis = visibleIndexInNode(node.nodeValue, offset);

    var insLen = typeof insertedData === 'string' && insertedData.length > 0 ? insertedData.replace(/\r/g, '').length : 0;
    var insStart = insLen > 0 ? Math.max(0, caretVis - insLen) : caretVis;
    var insEnd = caretVis;

    // Also handle multi-block plain paste where insertedData contained '\n' and created multiple blocks/lines:
    if (typeof insertedData === 'string' && insertedData.indexOf('\n') >= 0) {
      var ps = view.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, td, th');
      for (var pi = 0; pi < ps.length; pi++) {
        var blk = ps[pi];
        var blkInTable = !!blk.closest('td,th');
        var blkCanPrefix = (blk.tagName === 'P' || blk.tagName === 'LI') && !blkInTable;
        var blkLi = blk.tagName === 'LI' ? blk : (blk.tagName === 'P' && blk.parentElement && blk.parentElement.tagName === 'LI' && blk.parentElement.firstElementChild === blk ? blk.parentElement : null);
        var blkNonTask = !!(blkLi && !blkLi.classList.contains('mf-li-task'));
        for (var c = blk.firstChild; c; ) {
          var nx = c.nextSibling;
          if (c.nodeType === 3 && c !== node) {
            var cv = c.nodeValue.replace(/\u200b/g, '');
            var cIdx = findEscapeIndicesInText(cv, 0, cv.length, settings, {
              rescan: true,
              canBlockPrefix: blkCanPrefix,
              atLineStart: isLineStartTextNode(blk, c),
              inNonTaskLi: blkNonTask,
              refs: renderOpts && renderOpts.refs
            });
            if (cIdx.length) { wrapCharsInTextNode(c, cIdx, null); mutated = true; }
          }
          c = nx;
        }
      }
      // For the active line of a multi-line paste, check from start of this text node to caret.
      insStart = 0;
    }

    const link = parentEl !== host && parentEl.closest(MF.inline.captionLink);
    var indices = findEscapeIndicesInText(vis, insStart, insEnd, settings, {
      link,
      rescan: typeof insertedData === 'string' && insertedData.includes('\n'),
      canBlockPrefix: canBlockPrefix,
      atLineStart: isLineStartTextNode(host, node),
      inNonTaskLi: inNonTaskLi,
      refs: renderOpts && renderOpts.refs
    });

    if (indices.length) {
      var nextCaret = wrapCharsInTextNode(node, indices, caretVis);
      if (nextCaret) setCollapsedCaret(nextCaret.node, nextCaret.offset);
      mutated = true;
    }

    if (protectCaption(this,link,renderOpts)) mutated = true;
    if (escapeCrossNodeBrackets(host, settings)) mutated = true;
    if (relaxRedundantLeadingEscape(this,host)) mutated = true;
    return mutated;
  };

  function isInlineDelimiterWrapper(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute('data-mf-raw-open')) return true;
    return MF.inline.isWrapper(el.tagName) ||
      ((el.tagName === 'SPAN' || el.tagName === 'FONT') && MF.inline.styleKinds(el).length > 0);
  }

  function isTextAtBlockLineStart(blk, textNode) {
    var cur = textNode;
    while (cur && cur !== blk) {
      if (!isLineStartTextNode(cur.parentNode, cur)) return false;
      var p = cur.parentNode;
      if (p !== blk && isInlineDelimiterWrapper(p)) return false;
      cur = p;
    }
    return cur === blk;
  }

  // Immediately wrap Level-1 syntax characters inside freshly pasted rich HTML so
  // touching '*' or '<' reveals muted '\' within the same edit session (Audit #14).
  Editor.prototype.wrapLevel1EscapesInView = function (view) {
    if (!view || view.contentEditable !== 'true') return false;
    var settings = this.ui.getSettings();
    var renderOpts = this.ui.getRenderOpts();
    var refs = renderOpts && renderOpts.refs;
    var skipSel = LEVEL2_SKIP_SELECTOR + ', .mf-escape, .mf-entity, .mf-comment';
    var sel = global.getSelection();
    var caretNode = sel && sel.rangeCount && sel.isCollapsed && view.contains(sel.anchorNode) ? sel.anchorNode : null;
    var caretOff = caretNode ? sel.anchorOffset : -1;
    var caretVis = (caretNode && caretNode.nodeType === 3) ? visibleIndexInNode(caretNode.nodeValue, caretOff) : -1;

    var walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT, null);
    var textNodes = [];
    var t;
    while ((t = walker.nextNode())) {
      var pEl = t.parentElement;
      if (!pEl || pEl.closest(skipSel)) continue;
      if (!t.nodeValue || !t.nodeValue.replace(/\u200b/g, '')) continue;
      textNodes.push(t);
    }

    var mutated = false;
    var hosts = [];
    for (var i = 0; i < textNodes.length; i++) {
      var tn = textNodes[i];
      if (!tn.isConnected) continue;
      var parentEl = tn.parentElement;
      if (!parentEl || parentEl.closest(skipSel)) continue;
      var blk = parentEl.closest('p,div,h1,h2,h3,h4,h5,h6,li,td,th') || view;
      if (!view.contains(blk)) blk = view;
      if (hosts.indexOf(blk) < 0) hosts.push(blk);

      var inTable = !!parentEl.closest('td,th');
      var canBlockPrefix = (blk.tagName === 'P' || blk.tagName === 'LI' || blk.tagName === 'DIV') && !inTable;
      var liOwner = blk.tagName === 'LI' ? blk : (blk.tagName === 'P' && blk.parentElement && blk.parentElement.tagName === 'LI' && blk.parentElement.firstElementChild === blk ? blk.parentElement : null);
      var inNonTaskLi = !!(liOwner && !liOwner.classList.contains('mf-li-task'));
      var vis = tn.nodeValue.replace(/\u200b/g, '');
      var indices = findEscapeIndicesInText(vis, 0, vis.length, settings, {
        link: parentEl !== blk && parentEl.closest(MF.inline.captionLink),
        rescan: true,
        canBlockPrefix: canBlockPrefix,
        atLineStart: isTextAtBlockLineStart(blk, tn),
        inNonTaskLi: inNonTaskLi,
        refs: refs
      });
      if (indices.length && MF.inline.originalWordRun(parentEl)) indices = indices.filter(i => vis[i] !== '_');
      if (indices.length) {
        var nextCaret = wrapCharsInTextNode(tn, indices, tn === caretNode ? caretVis : null);
        if (tn === caretNode && nextCaret) setCollapsedCaret(nextCaret.node, nextCaret.offset);
        mutated = true;
      }
    }
    for (const link of view.querySelectorAll(MF.inline.captionLink)) {
      if (protectCaption(this,link,renderOpts)) mutated = true;
    }
    for (var hi = 0; hi < hosts.length; hi++) {
      if (escapeCrossNodeBrackets(hosts[hi], settings)) mutated = true;
      if (relaxRedundantLeadingEscape(this,hosts[hi])) mutated = true;
    }
    return mutated;
  };

  /* ====================================================================== *
   * Level-2 Source Reconciliation (ONLY after muted delimiter / unescape edits)
   * ====================================================================== */
  function readLeadingRawPrefix(host) {
    // Reads contiguous plain text and .mf-raw-delim at the start of host.
    // Stops at any .mf-escape or formatted element.
    var parts = [];
    var text = '';
    var hasRaw = false;
    var cur = host.firstChild;
    while (cur) {
      if (cur.nodeType === 1 && (cur.classList.contains('mf-quote-marker') || cur.classList.contains('mf-task') || cur.classList.contains('mf-delimiter'))) {
        cur = cur.nextSibling;
        continue;
      }
      if (cur.nodeType === 3) {
        var v = cur.nodeValue.replace(/\u200b/g, '');
        if (v) { parts.push({ node: cur, start: text.length, end: text.length + v.length, raw: false }); text += v; }
        cur = cur.nextSibling;
        continue;
      }
      if (cur.nodeType === 1 && cur.classList.contains('mf-raw-delim')) {
        var rv = cleanTextOnly(cur.textContent);
        if (rv) { parts.push({ node: cur, start: text.length, end: text.length + rv.length, raw: true }); text += rv; hasRaw = true; }
        cur = cur.nextSibling;
        continue;
      }
      break;
    }
    return { text: text, parts: parts, hasRaw: hasRaw };
  }

  function consumeLeadingPrefix(parts, length) {
    var remaining = length;
    var firstRemainingNode = null;
    for (var i = 0; i < parts.length && remaining > 0; i++) {
      var p = parts[i];
      var len = p.end - p.start;
      if (len <= remaining) {
        remaining -= len;
        p.node.remove();
      } else {
        if (p.raw) {
          var rest = cleanTextOnly(p.node.textContent).slice(remaining);
          var tn = document.createTextNode(rest);
          p.node.parentNode.replaceChild(tn, p.node);
          firstRemainingNode = tn;
        } else {
          var rawVal = p.node.nodeValue;
          var cut = rawIndexForVisible(rawVal, remaining);
          p.node.nodeValue = rawVal.slice(cut);
          firstRemainingNode = p.node;
        }
        remaining = 0;
      }
    }
    return firstRemainingNode;
  }

  Editor.prototype.reconcileLevel2BlockPrefix = function (view, host) {
    if (!host || !view.contains(host)) return false;
    var tag = host.tagName;
    if (tag !== 'P' && tag !== 'LI') return false;
    var info = readLeadingRawPrefix(host);
    if (!info.hasRaw || !info.text) return false;
    var lead = info.text.replace(/\u00a0/g, ' ');
    var settings = this.ui.getSettings();

    // Task checkbox inside <li>
    var firstItem = tag === 'LI' ? host : (tag === 'P' && host.parentElement && host.parentElement.tagName === 'LI' &&
      host.parentElement.firstElementChild === host ? host.parentElement : null);
    if (firstItem && !firstItem.classList.contains('mf-li-task') && settings.tasks !== false) {
      var tmLi = /^( {0,3}\[([ xX])\][ \t]+)/.exec(lead);
      if (tmLi) {
        var remNode = consumeLeadingPrefix(info.parts, tmLi[1].length);
        MF.editContent.makeTask(firstItem,tmLi[2].toLowerCase() === 'x');
        if (remNode) setCollapsedCaret(remNode, 0);
        else this.placeCaret(firstItem, true);
        this.normalizeRichView(view);
        return true;
      }
      return false;
    }

    if (tag !== 'P' || host.closest('blockquote,li,td,th')) return false;

    // Heading: # .. ###### + space
    var hm = /^( {0,3}(#{1,6})[ \t]+)/.exec(lead);
    if (hm) {
      var lvl = hm[2].length;
      var remH = consumeLeadingPrefix(info.parts, hm[1].length);
      var hEl = document.createElement('h' + lvl);
      hEl.className = 'mf-h mf-h' + lvl;
      while (host.firstChild) hEl.appendChild(host.firstChild);
      if (!hEl.firstChild) hEl.appendChild(document.createTextNode('\u200b'));
      host.replaceWith(hEl);
      if (remH && remH.isConnected) setCollapsedCaret(remH, 0);
      else this.placeCaret(hEl, true);
      return true;
    }

    // Task list: - [ ] / - [x]
    if (settings.tasks !== false) {
      var tm = /^( {0,3}[-*+][ \t]+\[([ xX])\][ \t]+)/.exec(lead);
      if (tm) {
        var remT = consumeLeadingPrefix(info.parts, tm[1].length);
        var ulT = document.createElement('ul'); ulT.className = 'mf-list mf-tight';
        var liT = document.createElement('li'); liT.className = 'mf-li';
        var innerP = document.createElement('p'); innerP.className = 'mf-p';
        while (host.firstChild) innerP.appendChild(host.firstChild);
        if (!innerP.firstChild) innerP.appendChild(document.createTextNode('\u200b'));
        liT.appendChild(innerP); ulT.appendChild(liT);
        MF.editContent.makeTask(liT,tm[2].toLowerCase() === 'x');
        host.replaceWith(ulT);
        if (remT && remT.isConnected) setCollapsedCaret(remT, 0);
        else this.placeCaret(innerP, true);
        return true;
      }
    }

    // Bullet list: - / * / + + space
    var bm = /^( {0,3}[-*+][ \t]+)/.exec(lead);
    if (bm) {
      var remB = consumeLeadingPrefix(info.parts, bm[1].length);
      var ul = document.createElement('ul'); ul.className = 'mf-list mf-tight';
      var li = document.createElement('li'); li.className = 'mf-li';
      while (host.firstChild) li.appendChild(host.firstChild);
      if (!li.firstChild) li.appendChild(document.createTextNode('\u200b'));
      ul.appendChild(li);
      host.replaceWith(ul);
      if (remB && remB.isConnected) setCollapsedCaret(remB, 0);
      else this.placeCaret(li, true);
      return true;
    }

    // Ordered list: 1. / 1) + space
    var om = /^( {0,3}(\d{1,9})[.)][ \t]+)/.exec(lead);
    if (om) {
      var remO = consumeLeadingPrefix(info.parts, om[1].length);
      var ol = document.createElement('ol'); ol.className = 'mf-list mf-tight';
      var startN = parseInt(om[2], 10);
      if (startN !== 1) ol.setAttribute('start', String(startN));
      var oli = document.createElement('li'); oli.className = 'mf-li';
      while (host.firstChild) oli.appendChild(host.firstChild);
      if (!oli.firstChild) oli.appendChild(document.createTextNode('\u200b'));
      ol.appendChild(oli);
      host.replaceWith(ol);
      if (remO && remO.isConnected) setCollapsedCaret(remO, 0);
      else this.placeCaret(oli, true);
      return true;
    }

    // Blockquote: > or > + space
    var qm = /^( {0,3}>[ \t]?)/.exec(lead);
    if (qm) {
      var remQ = consumeLeadingPrefix(info.parts, qm[1].length);
      var bq = document.createElement('blockquote'); bq.className = 'mf-quote';
      var qp = document.createElement('p'); qp.className = 'mf-p';
      while (host.firstChild) qp.appendChild(host.firstChild);
      if (!qp.firstChild) qp.appendChild(document.createTextNode('\u200b'));
      bq.appendChild(qp);
      host.replaceWith(bq);
      this.prepareQuoteMarkers(view);
      if (remQ && remQ.isConnected) setCollapsedCaret(remQ, 0);
      else this.placeCaretInQuoteParagraph(qp, true);
      return true;
    }

    return false;
  };

  function pairedRunFits(buf, start, end, name) {
    // Prevent partial consumption of a longer same-char delimiter run (e.g. '**bold*' must NOT turn into '*<em>bold</em>').
    var ch = null, size = 0;
    if (name === 'em' || name === 'strong' || name === 'strongEm') { ch = '*'; size = name === 'em' ? 1 : (name === 'strong' ? 2 : 3); }
    else if (name === 'emU' || name === 'strongU') { ch = '_'; size = name === 'emU' ? 1 : 2; }
    else if (name === 'strike') { ch = '~'; size = buf.slice(start, start + 2) === '~~' ? 2 : 1; }
    else if (name === 'mark') { ch = '='; size = 2; }
    if (!ch) return true;
    if (start > 0 && buf.charAt(start - 1) === ch) return false;
    if (buf.charAt(start + size) === ch) return false;
    if (end < buf.length && buf.charAt(end) === ch) return false;
    if (buf.charAt(end - size - 1) === ch) return false;
    return true;
  }

  function restorePlaceholders(root, placeholders) {
    if (!placeholders.length) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    for (var i = 0; i < nodes.length; i++) {
      var tn = nodes[i], val = tn.nodeValue;
      var hasSentinel = false;
      for (var c = 0; c < val.length; c++) {
        var code = val.charCodeAt(c);
        if (code >= SENTINEL_BASE && code < SENTINEL_BASE + placeholders.length) { hasSentinel = true; break; }
      }
      if (!hasSentinel) continue;
      var frag = document.createDocumentFragment();
      var start = 0;
      for (var j = 0; j < val.length; j++) {
        var cp = val.charCodeAt(j);
        if (cp >= SENTINEL_BASE && cp < SENTINEL_BASE + placeholders.length) {
          if (j > start) frag.appendChild(document.createTextNode(val.slice(start, j)));
          frag.appendChild(placeholders[cp - SENTINEL_BASE]);
          start = j + 1;
        }
      }
      if (start < val.length) frag.appendChild(document.createTextNode(val.slice(start)));
      tn.parentNode.replaceChild(frag, tn);
    }
  }

  Editor.prototype.reconcileLevel2Inline = function (view, container) {
    if (!container || !container.querySelector('.mf-raw-delim')) return false;
    var segments = [];
    var placeholders = [];
    var buf = '';
    var rawFlags = [];

    for (var node = container.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 1 && (node.classList.contains('mf-delimiter') || node.classList.contains('mf-quote-marker') || node.classList.contains('mf-task'))) {
        continue;
      }
      if (node.nodeType === 3) {
        var tv = node.nodeValue.replace(/\u200b/g, '');
        if (!tv) continue;
        segments.push({ node: node, start: buf.length, end: buf.length + tv.length, kind: 'text', text: tv });
        for (var a = 0; a < tv.length; a++) rawFlags.push(false);
        buf += tv;
      } else if (node.nodeType === 1 && node.classList.contains('mf-raw-delim')) {
        var rv = cleanTextOnly(node.textContent);
        if (!rv) continue;
        segments.push({ node: node, start: buf.length, end: buf.length + rv.length, kind: 'raw', text: rv });
        for (var b = 0; b < rv.length; b++) rawFlags.push(true);
        buf += rv;
      } else if (node.nodeType === 1 && node.classList.contains('mf-inline-html-raw')) {
        var hv = cleanTextOnly(node.textContent);
        if (!hv) continue;
        segments.push({ node: node, start: buf.length, end: buf.length + hv.length, kind: 'rawHtml', text: hv });
        for (var h = 0; h < hv.length; h++) rawFlags.push(false);
        buf += hv;
      } else if (node.nodeType === 1) {
        if (placeholders.length >= 200) break;
        var sentinel = String.fromCharCode(SENTINEL_BASE + placeholders.length);
        placeholders.push(node);
        segments.push({ node: node, start: buf.length, end: buf.length + 1, kind: 'elem' });
        rawFlags.push(false);
        buf += sentinel;
      }
    }

    if (!buf) return false;
    var opts = Object.assign({}, this.ui.getRenderOpts(), { live: true, autolink: false });
    var hit = null;

    var RAW_TEXT_ONLY_RULES = { code: 1, math: 1, fnref: 1, angle: 1, img: 1, refImg: 1 };
    function hasSentinelIn(str, from, to) {
      if (!placeholders.length) return false;
      var lo = SENTINEL_BASE, hi = SENTINEL_BASE + placeholders.length;
      for (var i = from; i < to; i++) {
        var cp = str.charCodeAt(i);
        if (cp >= lo && cp < hi) return true;
      }
      return false;
    }
    function touchesRawDelim(from, to) {
      for (var k = from; k < to; k++) if (rawFlags[k]) return true;
      return false;
    }

    MF.inline.render(buf, opts, function (name, start, end, html) {
      if (hit || name === 'bare' || name === 'br' || name === 'hardbr' || name === 'entity' || name === 'escape' || name === 'rawDelim') return;
      if (name === 'emptyHtml') {
        if (opts.html !== false && touchesRawDelim(start, end) && !hasSentinelIn(buf, start, end)) {
          hit = { name: 'emptyHtml', start: start, end: end, html: html };
        }
        return;
      }
      if (name === 'html') {
        if (opts.html === false) return;
        var tok = buf.slice(start, end);
        if (tok.slice(0, 4) === '<!--' && tok.slice(-3) === '-->') {
          if (touchesRawDelim(start, end) && !hasSentinelIn(buf, start, end)) {
            hit = { name: 'comment', start: start, end: end, html: html };
          }
          return;
        }
        // Paired phrasing HTML open tag (including re-closing either side when the other side is .mf-inline-html-raw)
        var om = RAW_HTML_OPEN_EXACT_RE.exec(tok);
        if (om && !/\/\s*>$/.test(tok) && RAW_HTML_PHRASING_RE.test(om[1]) && MF.inline.findMatchingCloseTag) {
          var matchClose = MF.inline.findMatchingCloseTag(buf, end, om[1]);
          if (matchClose && matchClose.start > end &&
              touchesRawDelim(start, matchClose.end) &&
              !hasSentinelIn(buf, start, end) &&
              !hasSentinelIn(buf, matchClose.start, matchClose.end)) {
            var innerHtml = MF.inline.render(buf.slice(end, matchClose.start), opts);
            var tagLow = om[1].toLowerCase();
            if (/^<u>$/i.test(tok) && /^<\/u>$/i.test(matchClose.raw)) {
              hit = { name: 'underline', start: start, end: matchClose.end, html: '<u>' + innerHtml + '</u>' };
            } else {
              var safeO = MF.sanitizeFragment(tok,opts);
              var closeAttr = matchClose.raw !== ('</' + tagLow + '>')
                ? ' data-mf-raw-close="' + MF.escapeHtml(matchClose.raw) + '"' : '';
              var openHtml = safeO.charAt(safeO.length - 1) === '>'
                ? safeO.slice(0, -1) + ' data-mf-raw-open="' + MF.escapeHtml(tok) + '"' + closeAttr + '>' : safeO;
              hit = { name: 'rawHtml', start: start, end: matchClose.end, html: openHtml + innerHtml + '</' + tagLow + '>' };
            }
            return;
          }
        }
        // Standalone complete HTML tag (<shifou>, </div>, <img ...>, <br>, <wbr>, <script>, unclosed <span>)
        if (touchesRawDelim(start, end) && !hasSentinelIn(buf, start, end)) {
          hit = { name: 'html', start: start, end: end, html: html };
        }
        return;
      }
      if (!touchesRawDelim(start, end)) return;
      if (RAW_TEXT_ONLY_RULES[name] && hasSentinelIn(buf, start, end)) return;
      if (!pairedRunFits(buf, start, end, name)) return;
      hit = { name: name, start: start, end: end, html: html };
    });

    if (!hit) return false;

    // Pre-build holder and guarantee no PUA sentinel leaked into any HTML attribute (e.g. href/src/alt/data-mf-tex).
    var holder = document.createElement('div');
    holder.innerHTML = hit.html;
    if (placeholders.length) {
      var hEls = holder.querySelectorAll('*');
      for (var he = 0; he < hEls.length; he++) {
        var attrs = hEls[he].attributes;
        for (var ha = 0; ha < attrs.length; ha++) {
          if (hasSentinelIn(attrs[ha].value, 0, attrs[ha].value.length)) return false;
        }
      }
    }

    // Splice the matched [hit.start, hit.end) range out of `container`'s child segments!
    var firstSegIdx = -1, lastSegIdx = -1;
    for (var si = 0; si < segments.length; si++) {
      if (segments[si].end > hit.start && firstSegIdx < 0) firstSegIdx = si;
      if (segments[si].start < hit.end) lastSegIdx = si;
    }
    if (firstSegIdx < 0 || lastSegIdx < firstSegIdx) return false;

    var firstSeg = segments[firstSegIdx];
    var lastSeg = segments[lastSegIdx];
    var insertBeforeRef = lastSeg.node.nextSibling;

    var prefixStr = hit.start > firstSeg.start ? firstSeg.text.slice(0, hit.start - firstSeg.start) : '';
    var suffixStr = hit.end < lastSeg.end ? lastSeg.text.slice(hit.end - lastSeg.start) : '';

    // Remove spanned text/raw nodes (preserved elem nodes will be re-inserted by restorePlaceholders)
    for (var ri = firstSegIdx; ri <= lastSegIdx; ri++) {
      if (segments[ri].kind !== 'elem') segments[ri].node.remove();
    }

    restorePlaceholders(holder, placeholders);
    // Mark math / fnref fixed content
    var fixed = holder.querySelectorAll('.katex, .mf-math-inline');
    for (var fi = 0; fi < fixed.length; fi++) fixed[fi].contentEditable = 'false';

    var newFrag = document.createDocumentFragment();
    if (prefixStr) {
      newFrag.appendChild(firstSeg.kind === 'raw' ? makeRawDelim(prefixStr)
        : (firstSeg.kind === 'rawHtml' ? makeInlineHtmlRaw(prefixStr) : document.createTextNode(prefixStr)));
    }
    var createdEl = holder.firstElementChild;
    while (holder.firstChild) newFrag.appendChild(holder.firstChild);
    var afterCaretNode = null;
    if (suffixStr) {
      afterCaretNode = lastSeg.kind === 'raw' ? makeRawDelim(suffixStr)
        : (lastSeg.kind === 'rawHtml' ? makeInlineHtmlRaw(suffixStr) : document.createTextNode(suffixStr));
      newFrag.appendChild(afterCaretNode);
    } else if (!insertBeforeRef || insertBeforeRef.nodeType !== 3) {
      afterCaretNode = document.createTextNode('\u200b');
      newFrag.appendChild(afterCaretNode);
    }

    container.insertBefore(newFrag, insertBeforeRef);
    if (createdEl && createdEl.classList && createdEl.classList.contains('mf-fnref')) {
      this.prepareFootnoteRefs(container);
    }
    if (createdEl && createdEl.classList && createdEl.classList.contains('mf-comment')) {
      this.prepareComments(container);
    }

    // Place caret cleanly inside/after the newly reconciled construct
    if (afterCaretNode) {
      var target = afterCaretNode.nodeType === 1 ? afterCaretNode.firstChild : afterCaretNode;
      setCollapsedCaret(target, afterCaretNode.nodeType === 3 && afterCaretNode.nodeValue === '\u200b' ? 1 : 0);
    } else if (insertBeforeRef && insertBeforeRef.nodeType === 3) {
      setCollapsedCaret(insertBeforeRef, 0);
    } else if (createdEl) {
      this.placeCaretInInlineOwner(createdEl, false);
    }

    mergeAdjacentRawDelims(container);
    // Recurse once in case another raw-delim pair exists in the same container
    if (container.querySelector('.mf-raw-delim')) this.reconcileLevel2Inline(view, container);
    return true;
  };

  Editor.prototype.reconcileLevel2Source = function (view) {
    if (!view || view.contentEditable !== 'true') return false;
    var rawDelims = view.querySelectorAll('.mf-raw-delim');
    if (!rawDelims.length) return false;
    var mutated = false;

    // 1. Try block-prefix reconciliation on any <p> / <li> owning a leading raw delim
    var checkedHosts = [];
    for (var i = 0; i < rawDelims.length; i++) {
      if (!rawDelims[i].isConnected) continue;
      var host = rawDelims[i].closest('p,h1,h2,h3,h4,h5,h6,li,td,th');
      if (host && view.contains(host) && checkedHosts.indexOf(host) < 0) checkedHosts.push(host);
    }
    for (var j = 0; j < checkedHosts.length; j++) {
      if (checkedHosts[j].isConnected && this.reconcileLevel2BlockPrefix(view, checkedHosts[j])) {
        mutated = true;
      }
    }

    // 2. Try inline reconciliation on every parent element containing a .mf-raw-delim
    var remaining = view.querySelectorAll('.mf-raw-delim');
    var parents = [];
    for (var k = 0; k < remaining.length; k++) {
      var par = remaining[k].parentElement;
      if (par && view.contains(par) && parents.indexOf(par) < 0) parents.push(par);
    }
    for (var p = 0; p < parents.length; p++) {
      if (parents[p].isConnected && this.reconcileLevel2Inline(view, parents[p])) {
        mutated = true;
      }
    }

    return mutated;
  };

  Editor.prototype.repairRawDelimSpans = function (root) {
    return repairRawDelimSpans(root);
  };
})(typeof window !== 'undefined' ? window : globalThis);
