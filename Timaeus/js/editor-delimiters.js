/*!
 * Timaeus - Two-Level Rich Editing & Extended Muted Delimiters
 * ---------------------------------------------------------------------------
 * Level 1 (dark visible text): typing or pasting in normal prose never
 * silently triggers Markdown formatting; syntax-sensitive characters are
 * wrapped in <span class="mf-escape"> so they serialize with '\' and reveal
 * an editable muted '\' delimiter when touched by the caret.
 *
 * Level 2 (muted source delimiters): touching rendered constructs reveals
 * their hidden Markdown delimiters (.mf-delimiter / .mf-quote-marker) for
 * direct editing — including '\' escapes, '### ' headings, paired inline
 * styles, [text](url), [text][ref], <url>, [^id], $math$, and ![alt](url).
 * Only editing muted delimiters or unescaped raw delimiter tokens
 * (.mf-raw-delim) runs Markdown source reconciliation.
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var Editor = MF && MF.Editor;
  if (!Editor) return;
  var H = Editor._internal;
  var STRUCTURAL_HISTORY = H.STRUCTURAL_HISTORY;
  var cleanDelimiterVal = H.cleanDelimiterVal;
  var cleanBoundary = H.cleanBoundary;
  var isPairedInlineOwner = H.isPairedInlineOwner;
  var inlineDefaultDelimiters = H.inlineDefaultDelimiters;

  var ASCII_PUNCT = /^[!-/:-@[-\x60{-~]$/;
  var RAW_DELIM_CHAR = /[!-/:-@[-\x60{-~ ]/;
  var LEVEL2_SKIP_SELECTOR = '.mf-delimiter, .mf-quote-marker, .mf-raw-delim, .mf-inline-html-raw, .mf-fnref, a[data-mf-autolink], code:not([data-mf-raw-open]), pre, .katex, .mf-math-inline, .mf-math-block, .mf-table-tools';
  var ENTITY_EXACT_RE = (MF.inline && MF.inline.ENTITY_EXACT_RE) || /^&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});$/;
  var ENTITY_SPACE_RE = (MF.inline && MF.inline.ENTITY_SPACE_RE) || /^&(?:nbsp|ensp|emsp|thinsp|numsp|puncsp|hairsp|#0*160|#x0*a0|#0*8194|#0*8195|#0*8201|#x0*200[239]);$/i;
  var ENTITY_ZW_RE = (MF.inline && MF.inline.ENTITY_ZW_RE) || /^&(?:ZeroWidthSpace|zwnj|zwj|shy|lrm|rlm|#0*173|#x0*ad|#0*8203|#0*8204|#0*8205|#0*8206|#0*8207|#0*65279|#x0*200[b-f]|#x0*feff);$/i;
  var SENTINEL_BASE = 0xE100;
  var RAW_HTML_PHRASING_RE = (MF.inline && MF.inline.PHRASING_HTML) ||
    /^(?:a|abbr|b|bdi|bdo|big|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|q|rp|rt|ruby|s|samp|small|span|strike|strong|sub|sup|time|tt|u|var)$/i;
  var RAW_HTML_DANGEROUS_RE = (MF.inline && MF.inline.DANGEROUS) ||
    /^(?:script|iframe|object|embed|applet|link|meta|base|form|input|button|textarea|select|style|frame|frameset|portal|svg|math|noscript|title|xmp|noembed|noframes|plaintext)$/i;
  var RAW_HTML_SINGLE_EXACT_RE = /^<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s>]|\/>)(?:"[^"]*"|'[^']*'|[^>"'])*>$/;
  var RAW_HTML_OPEN_EXACT_RE = /^<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>$/;
  var RAW_HTML_CLOSE_EXACT_RE = /^<\/([a-zA-Z][a-zA-Z0-9-]*)[ \t]*>$/;
  var RAW_HTML_IMG_EXACT_RE = /^<img(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*>$/i;

  /* ====================================================================== *
   * Owner Predicates & Helpers
   * ====================================================================== */
  function isEscapeOwner(el) {
    return !!(el && el.nodeType === 1 && el.classList && el.classList.contains('mf-escape'));
  }

  function isEntityOwner(el) {
    return !!(el && el.nodeType === 1 && el.classList && el.classList.contains('mf-entity') && !el.classList.contains('mf-entity-zw'));
  }

  function isHeadingOwner(el) {
    return !!(el && el.nodeType === 1 && /^H[1-6]$/.test(el.tagName));
  }

  function isRawHtmlOwner(el) {
    return !!(el && el.nodeType === 1 && el.hasAttribute && el.hasAttribute('data-mf-raw-open') &&
      !(el.closest && el.closest('.mf-html, .mf-refdef')));
  }

  function isRawHtmlImageOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'IMG' && el.hasAttribute('data-mf-raw-html') &&
      !(el.closest && el.closest('.mf-html, .mf-refdef')));
  }

  function isAngleAutolinkOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'A' && el.getAttribute('data-mf-autolink') === 'angle');
  }

  function isBareAutolinkOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'A' && el.getAttribute('data-mf-autolink') === 'bare');
  }

  function isRefLinkOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'A' && el.hasAttribute('data-mf-ref'));
  }

  function isImageOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'IMG' &&
      (el.classList.contains('mf-img') || el.hasAttribute('data-mf-raw-html')) &&
      !(el.closest && el.closest('.mf-refdef, .mf-html')));
  }

  function isExtendedDelimiterOwner(el) {
    return isRawHtmlOwner(el) || isEscapeOwner(el) || isEntityOwner(el) || isHeadingOwner(el) || isAngleAutolinkOwner(el) || isRefLinkOwner(el) || isImageOwner(el);
  }

  function isInlineHeadingTag(el) {
    return !!(el && el.nodeType === 1 && /^H[1-6]$/.test(el.tagName));
  }

  function abbreviateDataUrl(url) {
    if (!url) return '';
    if (/^data:image\//i.test(url) && url.length > 96) {
      return url.slice(0, 32) + '…';
    }
    return url;
  }

  function lookupRefDef(editor, label) {
    var opts = editor.ui.getRenderOpts();
    var refs = opts && opts.refs;
    if (!refs) return null;
    var key = MF.normalizeRefLabel ? MF.normalizeRefLabel(label) : String(label || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return Object.prototype.hasOwnProperty.call(refs, key) ? refs[key] : null;
  }

  function makeRawDelim(text) {
    var span = document.createElement('span');
    span.className = 'mf-raw-delim';
    span.textContent = text;
    return span;
  }

  function makeInlineHtmlRaw(text, kind) {
    var span = document.createElement('span');
    span.className = 'mf-inline-html-raw';
    if (kind) span.setAttribute('data-mf-html-kind', kind);
    span.textContent = text;
    return span;
  }

  function buildUnwrappedTagNodes(full) {
    var nodes = [];
    if (!full) return nodes;
    var ltAt = full.indexOf('<');
    if (ltAt >= 0) {
      if (ltAt > 0) nodes.push(document.createTextNode(full.slice(0, ltAt)));
      nodes.push(makeRawDelim('<'));
      if (ltAt + 1 < full.length) nodes.push(document.createTextNode(full.slice(ltAt + 1)));
      return nodes;
    }
    nodes.push(document.createTextNode(full));
    return nodes;
  }

  function abbreviateRawImgTag(rawTag) {
    var savedUrl = null;
    var abbrUrl = null;
    var display = String(rawTag || '').replace(/(\bsrc\s*=\s*)(["'])(data:image\/[^"']{97,})\2/i, function (full, pre, q, url) {
      savedUrl = url;
      abbrUrl = abbreviateDataUrl(url);
      return pre + q + abbrUrl + q;
    });
    return { display: display, savedUrl: savedUrl, abbrUrl: abbrUrl };
  }

  function restoreRawImgTag(edited, group) {
    if (group && group.savedDataUrl && group.abbrDataUrl && edited.indexOf(group.abbrDataUrl) >= 0) {
      return edited.replace(group.abbrDataUrl, group.savedDataUrl);
    }
    if (group) {
      group.savedDataUrl = null;
      group.abbrDataUrl = null;
    }
    return edited;
  }

  function applySanitizedRawAttrs(el, rawTag, opts) {
    if (!el || !rawTag) return false;
    var safe = (opts && opts.sanitize === false) ? rawTag : MF.sanitizeFragment(rawTag);
    var probe = document.createElement('div');
    probe.innerHTML = safe;
    var parsed = probe.firstElementChild;
    if (!parsed || parsed.tagName !== el.tagName) return false;
    var keepMarkers = el.classList.contains('mf-has-markers');
    var keepContext = el.classList.contains('mf-inline-context');
    var existing = Array.prototype.slice.call(el.attributes);
    for (var i = 0; i < existing.length; i++) {
      var nm = existing[i].name;
      if (nm === 'data-mf-inline-id' || nm === 'data-mf-raw-open' || nm === 'data-mf-raw-close' || nm === 'data-mf-raw-html') continue;
      el.removeAttribute(nm);
    }
    for (var j = 0; j < parsed.attributes.length; j++) {
      var attr = parsed.attributes[j];
      if (el.tagName === 'IMG' && attr.name.toLowerCase() === 'src') {
        var resolved = MF.inline.resolveUrl(attr.value, opts);
        el.setAttribute('src', resolved);
      } else {
        el.setAttribute(attr.name, attr.value);
      }
    }
    if (el.tagName === 'IMG') {
      var srcVal = parsed.getAttribute('src');
      var resSrc = srcVal ? MF.inline.resolveUrl(srcVal, opts) : '';
      el.classList.toggle('mf-img-empty', !srcVal || resSrc === '#');
    } else if (el.tagName === 'A' && el.hasAttribute('href')) {
      el.classList.add('mf-link');
    }
    if (keepMarkers) el.classList.add('mf-has-markers');
    if (keepContext) el.classList.add('mf-inline-context');
    return true;
  }

  function makeEscapeSpan(ch) {
    var span = document.createElement('span');
    span.className = 'mf-escape';
    span.textContent = ch;
    return span;
  }

  function restoreViewFocus(view) {
    if (!view || !view.isConnected) return;
    var active = document.activeElement;
    // Only reclaim focus when DOM reparenting dropped it to body/null or focus is already inside view;
    // never steal focus from findbar, modals, toolbar, or sidebar inputs.
    if (!active || active === document.body || active === document.documentElement || view.contains(active)) {
      try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    }
  }

  function setCollapsedCaret(node, offset) {
    var sel = global.getSelection();
    if (!sel || !node || !node.isConnected) return false;
    try {
      var r = document.createRange();
      var max = node.nodeType === 3 ? node.nodeValue.length : node.childNodes.length;
      r.setStart(node, Math.max(0, Math.min(offset, max)));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      return true;
    } catch (_) {
      return false;
    }
  }

  function caretOffsetInElement(el, sel) {
    if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return -1;
    try {
      var r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(sel.anchorNode, sel.anchorOffset);
      return cleanDelimiterVal(r.toString()).length;
    } catch (_) {
      return -1;
    }
  }

  function mergeAdjacentRawDelims(parent) {
    if (!parent) return;
    var sel = global.getSelection();
    var savedNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var savedOff = sel && sel.rangeCount ? sel.anchorOffset : 0;
    var cur = parent.firstChild;
    while (cur) {
      var next = cur.nextSibling;
      if (cur.nodeType === 1 && cur.classList.contains('mf-raw-delim')) {
        var cleanCur = (cur.textContent || '').replace(/\u200b/g, '');
        if (!cleanCur) {
          cur.remove();
          cur = next;
          continue;
        }
        while (next && next.nodeType === 1 && next.classList.contains('mf-raw-delim')) {
          var nextVal = (next.textContent || '').replace(/\u200b/g, '');
          var prevLen = cleanCur.length;
          var inNext = savedNode && next.contains(savedNode);
          var inNextOff = inNext ? caretOffsetInElement(next, sel) : -1;
          cleanCur += nextVal;
          cur.textContent = cleanCur;
          var afterNext = next.nextSibling;
          next.remove();
          next = afterNext;
          if (inNext && cur.firstChild) {
            savedNode = cur.firstChild;
            savedOff = prevLen + Math.max(0, inNextOff);
            setCollapsedCaret(savedNode, savedOff);
          }
        }
      }
      cur = next;
    }
  }

  function cleanTextOnly(str) {
    return String(str == null ? '' : str).replace(/\u200b/g, '');
  }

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

  Editor.prototype.imageUrl = function (img) {
    if (!img) return '';
    var custom = img.getAttribute('data-mf-url');
    if (custom !== null) return custom;
    var src = img.getAttribute('src') || '';
    var opts = this.ui.getRenderOpts();
    if (opts && opts.imageBases) {
      for (var base of opts.imageBases) {
        if (src.startsWith(base + '.assets/timaeus-')) return src.slice(base.length);
      }
    }
    var baseUrl = this.ui.getBaseUrl() || '';
    return baseUrl && src.indexOf(baseUrl) === 0 ? src.slice(baseUrl.length) : src;
  };

  /* ====================================================================== *
   * Extended Muted Delimiter Creation, Sync & Removal
   * ====================================================================== */
  Editor.prototype.removeMarkerGroup = function (group) {
    if (!group) return;
    if (group.bar && group.bar.isConnected) group.bar.remove();
    var roles = Object.keys(group.spans || {});
    for (var i = 0; i < roles.length; i++) {
      if (group.spans[roles[i]] && group.spans[roles[i]].isConnected) group.spans[roles[i]].remove();
    }
    if (group.owner && group.owner.classList) {
      group.owner.classList.remove('mf-has-markers', 'mf-inline-context');
    }
  };

  Editor.prototype.createExtendedMarkers = function (owner) {
    if (!isExtendedDelimiterOwner(owner)) return false;
    if (!owner.getAttribute('data-mf-inline-id')) owner.setAttribute('data-mf-inline-id', String(this._inlineMarkerId++));
    var parent = owner.parentNode;
    if (!parent) return false;
    var group = null;

    if (isRawHtmlOwner(owner)) {
      var rawOpenTxt = owner.getAttribute('data-mf-raw-open') || ('<' + owner.tagName.toLowerCase() + '>');
      var defaultCloseTxt = '</' + owner.tagName.toLowerCase() + '>';
      var rawCloseAttr = owner.getAttribute('data-mf-raw-close');
      var rawCloseTxt = rawCloseAttr !== null ? rawCloseAttr : defaultCloseTxt;
      group = {
        owner: owner, kind: 'rawHtml', spans: {},
        defaults: { open: rawOpenTxt, close: defaultCloseTxt }
      };
      group.spans.open = this.makeDelimiter(owner, 'open', rawOpenTxt);
      group.spans.close = this.makeDelimiter(owner, 'close', rawCloseTxt);
      parent.insertBefore(group.spans.open, owner);
      parent.insertBefore(group.spans.close, owner.nextSibling);
    } else if (isEscapeOwner(owner)) {
      group = { owner: owner, kind: 'escape', spans: {}, defaults: { escape: '\\' } };
      group.spans.escape = this.makeDelimiter(owner, 'escape', '\\');
      parent.insertBefore(group.spans.escape, owner);
    } else if (isEntityOwner(owner)) {
      var entRaw = owner.getAttribute('data-mf-entity') || '';
      group = { owner: owner, kind: 'entity', spans: {}, defaults: { entity: entRaw } };
      group.spans.entity = this.makeDelimiter(owner, 'entity', entRaw);
      parent.insertBefore(group.spans.entity, owner.nextSibling);
    } else if (isHeadingOwner(owner)) {
      var staleHead = owner.querySelectorAll(':scope > .mf-delimiter-heading');
      for (var sh = 0; sh < staleHead.length; sh++) staleHead[sh].remove();
      var lvl = parseInt(owner.tagName.slice(1), 10) || 1;
      var hashes = new Array(lvl + 1).join('#') + ' ';
      var selH = global.getSelection();
      var caretAtOwnerStart = !!(selH && selH.rangeCount && selH.isCollapsed &&
        selH.anchorNode === owner && selH.anchorOffset === 0);
      group = { owner: owner, kind: 'heading', spans: {}, defaults: { heading: hashes } };
      group.spans.heading = this.makeDelimiter(owner, 'heading', hashes);
      owner.insertBefore(group.spans.heading, owner.firstChild);
      if (caretAtOwnerStart) {
        var firstBody = group.spans.heading.nextSibling;
        if (firstBody && firstBody.nodeType === 3) setCollapsedCaret(firstBody, 0);
        else setCollapsedCaret(owner, 1);
      }
    } else if (isAngleAutolinkOwner(owner)) {
      var aOpen = owner.getAttribute('data-mf-open');
      var aClose = owner.getAttribute('data-mf-close');
      group = { owner: owner, kind: 'angle', spans: {}, defaults: { open: '<', close: '>' } };
      group.spans.open = this.makeDelimiter(owner, 'open', aOpen === null ? '<' : aOpen);
      group.spans.close = this.makeDelimiter(owner, 'close', aClose === null ? '>' : aClose);
      parent.insertBefore(group.spans.open, owner);
      parent.insertBefore(group.spans.close, owner.nextSibling);
    } else if (isRefLinkOwner(owner)) {
      var refStyle = owner.getAttribute('data-mf-ref-style') || 'full';
      var refLabel = owner.getAttribute('data-mf-ref') || '';
      var defaults = refStyle === 'full'
        ? { open: '[', sep: '][', ref: refLabel, close: ']' }
        : (refStyle === 'collapsed' ? { open: '[', close: '][]' } : { open: '[', close: ']' });
      group = { owner: owner, kind: 'refLink', style: refStyle, spans: {}, defaults: defaults };
      group.spans.open = this.makeDelimiter(owner, 'open', owner.getAttribute('data-mf-open') !== null ? owner.getAttribute('data-mf-open') : defaults.open);
      parent.insertBefore(group.spans.open, owner);
      if (refStyle === 'full') {
        group.spans.sep = this.makeDelimiter(owner, 'sep', owner.getAttribute('data-mf-sep') !== null ? owner.getAttribute('data-mf-sep') : defaults.sep);
        group.spans.ref = this.makeDelimiter(owner, 'ref', refLabel);
        group.spans.close = this.makeDelimiter(owner, 'close', owner.getAttribute('data-mf-close') !== null ? owner.getAttribute('data-mf-close') : defaults.close);
        parent.insertBefore(group.spans.sep, owner.nextSibling);
        parent.insertBefore(group.spans.ref, group.spans.sep.nextSibling);
        parent.insertBefore(group.spans.close, group.spans.ref.nextSibling);
      } else {
        group.spans.close = this.makeDelimiter(owner, 'close', owner.getAttribute('data-mf-close') !== null ? owner.getAttribute('data-mf-close') : defaults.close);
        parent.insertBefore(group.spans.close, owner.nextSibling);
      }
    } else if (isRawHtmlImageOwner(owner)) {
      var fullImgHtml = owner.getAttribute('data-mf-raw-html') || '<img src="">';
      var abbrInfo = abbreviateRawImgTag(fullImgHtml);
      var rawBar = document.createElement('span');
      rawBar.className = 'mf-delimiter mf-delimiter-img-bar';
      rawBar.contentEditable = 'false';
      rawBar.setAttribute('data-mf-for', owner.getAttribute('data-mf-inline-id'));
      group = {
        owner: owner, kind: 'rawImg', bar: rawBar, spans: {},
        defaults: { rawImg: abbrInfo.display },
        savedDataUrl: abbrInfo.savedUrl, abbrDataUrl: abbrInfo.abbrUrl
      };
      group.spans.rawImg = this.makeDelimiter(owner, 'rawImg', abbrInfo.display);
      group.spans.rawImg.classList.add('mf-delimiter-raw-img');
      rawBar.appendChild(group.spans.rawImg);
      parent.insertBefore(rawBar, owner);
    } else if (isImageOwner(owner)) {
      var isRefImg = owner.hasAttribute('data-mf-ref');
      var imgAlt = owner.getAttribute('alt') || '';
      var bar = document.createElement('span');
      bar.className = 'mf-delimiter mf-delimiter-img-bar';
      bar.contentEditable = 'false';
      bar.setAttribute('data-mf-for', owner.getAttribute('data-mf-inline-id'));

      if (isRefImg) {
        var imgRefStyle = owner.getAttribute('data-mf-ref-style') || 'full';
        var imgRefLabel = owner.getAttribute('data-mf-ref') || '';
        var imgDef = imgRefStyle === 'full'
          ? { open: '![', alt: imgAlt, sep: '][', ref: imgRefLabel, close: ']' }
          : (imgRefStyle === 'collapsed' ? { open: '![', alt: imgAlt, close: '][]' } : { open: '![', alt: imgAlt, close: ']' });
        group = { owner: owner, kind: 'image', isRef: true, style: imgRefStyle, bar: bar, spans: {}, defaults: imgDef };
        group.spans.open = this.makeDelimiter(owner, 'open', imgDef.open);
        group.spans.alt = this.makeDelimiter(owner, 'alt', imgDef.alt);
        bar.appendChild(group.spans.open);
        bar.appendChild(group.spans.alt);
        if (imgRefStyle === 'full') {
          group.spans.sep = this.makeDelimiter(owner, 'sep', imgDef.sep);
          group.spans.ref = this.makeDelimiter(owner, 'ref', imgDef.ref);
          group.spans.close = this.makeDelimiter(owner, 'close', imgDef.close);
          bar.appendChild(group.spans.sep);
          bar.appendChild(group.spans.ref);
          bar.appendChild(group.spans.close);
        } else {
          group.spans.close = this.makeDelimiter(owner, 'close', imgDef.close);
          bar.appendChild(group.spans.close);
        }
      } else {
        var fullUrl = this.imageUrl(owner);
        var displayUrl = abbreviateDataUrl(fullUrl);
        var abbreviated = displayUrl !== fullUrl;
        var inlDef = { open: '![', alt: imgAlt, sep: '](', url: displayUrl, close: ')' };
        group = {
          owner: owner, kind: 'image', isRef: false, bar: bar, spans: {}, defaults: inlDef,
          fullUrl: fullUrl, abbreviatedDisplay: abbreviated ? displayUrl : null
        };
        group.spans.open = this.makeDelimiter(owner, 'open', inlDef.open);
        group.spans.alt = this.makeDelimiter(owner, 'alt', inlDef.alt);
        group.spans.sep = this.makeDelimiter(owner, 'sep', inlDef.sep);
        group.spans.url = this.makeDelimiter(owner, 'url', inlDef.url);
        if (abbreviated) group.spans.url.setAttribute('data-mf-url-abbreviated', '1');
        group.spans.close = this.makeDelimiter(owner, 'close', inlDef.close);
        bar.appendChild(group.spans.open);
        bar.appendChild(group.spans.alt);
        bar.appendChild(group.spans.sep);
        bar.appendChild(group.spans.url);
        bar.appendChild(group.spans.close);
      }
      parent.insertBefore(bar, owner);
    }

    if (!group) return false;
    owner.classList.add('mf-has-markers');
    this._inlineMarkerGroups.push(group);
    this.syncMarkerState();
    return true;
  };

  Editor.prototype.syncExtendedMarkerState = function (group) {
    if (!group || !group.kind) return false;
    var owner = group.owner;
    if (!owner || !owner.isConnected) return true;

    if (group.kind === 'escape' || group.kind === 'heading') {
      return true;
    }
    if (group.kind === 'entity') {
      var eSpSync = group.spans.entity && group.spans.entity.isConnected ? group.spans.entity : null;
      var eValSync = eSpSync ? cleanDelimiterVal(eSpSync.textContent) : '';
      if (ENTITY_EXACT_RE.test(eValSync) && !ENTITY_ZW_RE.test(eValSync) && eValSync !== owner.getAttribute('data-mf-entity')) {
        owner.setAttribute('data-mf-entity', eValSync);
        owner.textContent = MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(eValSync) : eValSync;
        owner.classList.toggle('mf-entity-space', ENTITY_SPACE_RE.test(eValSync));
        group.defaults.entity = eValSync;
      }
      return true;
    }
    if (group.kind === 'rawHtml') {
      var hOpen = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var hClose = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      var omH = RAW_HTML_OPEN_EXACT_RE.exec(hOpen);
      var cmH = RAW_HTML_CLOSE_EXACT_RE.exec(hClose);
      var curTagLow = owner.tagName.toLowerCase();
      if (omH && cmH && omH[1].toLowerCase() === curTagLow && cmH[1].toLowerCase() === curTagLow && !/\/\s*>$/.test(hOpen)) {
        if (hOpen !== owner.getAttribute('data-mf-raw-open')) {
          owner.setAttribute('data-mf-raw-open', hOpen);
          group.defaults.open = hOpen;
          applySanitizedRawAttrs(owner, hOpen, this.ui.getRenderOpts());
        }
        if (hClose !== '</' + curTagLow + '>') owner.setAttribute('data-mf-raw-close', hClose);
        else owner.removeAttribute('data-mf-raw-close');
      }
      return true;
    }
    if (group.kind === 'rawImg') {
      var riVal = group.spans.rawImg && group.spans.rawImg.isConnected ? cleanDelimiterVal(group.spans.rawImg.textContent) : '';
      if (RAW_HTML_IMG_EXACT_RE.test(riVal)) {
        var fullRi = restoreRawImgTag(riVal, group);
        if (fullRi !== owner.getAttribute('data-mf-raw-html')) {
          owner.setAttribute('data-mf-raw-html', fullRi);
          applySanitizedRawAttrs(owner, fullRi, this.ui.getRenderOpts());
        }
      }
      return true;
    }
    if (group.kind === 'angle') {
      var oVal = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var cVal = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      if (owner.hasAttribute('data-mf-open') || oVal !== '<') owner.setAttribute('data-mf-open', oVal);
      if (owner.hasAttribute('data-mf-close') || cVal !== '>') owner.setAttribute('data-mf-close', cVal);
      return true;
    }
    if (group.kind === 'refLink') {
      var ro = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var rc = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      if (owner.hasAttribute('data-mf-open') || ro !== group.defaults.open) owner.setAttribute('data-mf-open', ro);
      if (owner.hasAttribute('data-mf-close') || rc !== group.defaults.close) owner.setAttribute('data-mf-close', rc);
      if (group.spans.sep) {
        var rs = group.spans.sep.isConnected ? cleanDelimiterVal(group.spans.sep.textContent) : '';
        if (owner.hasAttribute('data-mf-sep') || rs !== group.defaults.sep) owner.setAttribute('data-mf-sep', rs);
      }
      if (group.spans.ref && group.spans.ref.isConnected) {
        var rr = cleanDelimiterVal(group.spans.ref.textContent);
        if (rr !== owner.getAttribute('data-mf-ref')) owner.setAttribute('data-mf-ref', rr);
      }
      return true;
    }
    if (group.kind === 'image') {
      if (group.spans.alt && group.spans.alt.isConnected) {
        var altVal = cleanDelimiterVal(group.spans.alt.textContent);
        if (altVal !== (owner.getAttribute('alt') || '')) owner.setAttribute('alt', altVal);
      }
      if (group.isRef) {
        if (group.spans.ref && group.spans.ref.isConnected) {
          var ir = cleanDelimiterVal(group.spans.ref.textContent);
          if (ir !== owner.getAttribute('data-mf-ref')) owner.setAttribute('data-mf-ref', ir);
        }
      } else if (group.spans.url && group.spans.url.isConnected) {
        var uVal = cleanDelimiterVal(group.spans.url.textContent);
        if (group.abbreviatedDisplay !== null && uVal === group.abbreviatedDisplay) {
          // Preserve full data:image/... URI untouched.
        } else {
          group.abbreviatedDisplay = null;
          group.spans.url.removeAttribute('data-mf-url-abbreviated');
          group.fullUrl = uVal;
          if (uVal !== this.imageUrl(owner)) {
            owner.setAttribute('data-mf-url', uVal);
            owner.setAttribute('src', MF.inline.resolveUrl(uVal, this.ui.getRenderOpts()));
            owner.classList.toggle('mf-img-empty', !uVal);
          }
        }
      }
      return true;
    }
    return false;
  };

  /* ====================================================================== *
   * Unescape & Extended Delimiter Reconciliation (Level 2)
   * ====================================================================== */
  Editor.prototype.unescapeNode = function (escapeEl, caretAfter, opts) {
    if (!escapeEl || !escapeEl.parentNode) return false;
    opts = opts || {};
    var view = escapeEl.closest ? escapeEl.closest('.mf-view') : null;
    if (!opts.quiet) this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(escapeEl);
    if (group) {
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    }
    var ch = cleanTextOnly(escapeEl.textContent);
    var parent = escapeEl.parentNode;
    if (!ch) {
      escapeEl.remove();
      if (!opts.quiet) {
        this.markChanged(STRUCTURAL_HISTORY);
        if (view) this.updateContext();
      }
      return true;
    }
    var rawSpan = makeRawDelim(ch);
    parent.replaceChild(rawSpan, escapeEl);
    restoreViewFocus(view);
    if (rawSpan.firstChild) {
      setCollapsedCaret(rawSpan.firstChild, caretAfter ? ch.length : 0);
    }
    mergeAdjacentRawDelims(parent);
    if (!opts.skipReconcile && view) {
      this.reconcileLevel2Source(view);
    }
    if (!opts.quiet) {
      this.markChanged(STRUCTURAL_HISTORY);
      if (view) this.updateContext();
    }
    return true;
  };

  Editor.prototype.deleteEscapeNode = function (escapeEl) {
    if (!escapeEl || !escapeEl.parentNode) return false;
    var view = escapeEl.closest ? escapeEl.closest('.mf-view') : null;
    this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(escapeEl);
    if (group) {
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    }
    var parent = escapeEl.parentNode;
    var prev = escapeEl.previousSibling;
    var next = escapeEl.nextSibling;
    escapeEl.remove();
    restoreViewFocus(view);
    if (prev && prev.nodeType === 3 && next && next.nodeType === 3) {
      var prevClean = prev.nodeValue.replace(/\u200b/g, '');
      var off = prevClean.length;
      prev.nodeValue = prevClean + next.nodeValue.replace(/\u200b/g, '');
      next.remove();
      setCollapsedCaret(prev, off);
    } else if (prev && prev.nodeType === 3) {
      setCollapsedCaret(prev, prev.nodeValue.length);
    } else if (next && next.nodeType === 3) {
      setCollapsedCaret(next, 0);
    } else {
      var zw = document.createTextNode('\u200b');
      parent.insertBefore(zw, next);
      setCollapsedCaret(zw, 0);
    }
    this.markChanged({ kind: 'delete' });
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.deleteEntityNode = function (entityEl) {
    if (!entityEl || !entityEl.parentNode) return false;
    var view = entityEl.closest ? entityEl.closest('.mf-view') : null;
    this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(entityEl);
    if (group) {
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    }
    var parent = entityEl.parentNode;
    var prev = entityEl.previousSibling;
    var next = entityEl.nextSibling;
    entityEl.remove();
    restoreViewFocus(view);
    if (prev && prev.nodeType === 3 && next && next.nodeType === 3) {
      var prevClean = prev.nodeValue.replace(/\u200b/g, '');
      var off = prevClean.length;
      prev.nodeValue = prevClean + next.nodeValue.replace(/\u200b/g, '');
      next.remove();
      setCollapsedCaret(prev, off);
    } else if (prev && prev.nodeType === 3) {
      setCollapsedCaret(prev, prev.nodeValue.length);
    } else if (next && next.nodeType === 3) {
      setCollapsedCaret(next, 0);
    } else {
      var zw = document.createTextNode('\u200b');
      parent.insertBefore(zw, next);
      setCollapsedCaret(zw, 0);
    }
    this.markChanged({ kind: 'delete' });
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.unwrapEntityNode = function (entityEl, replacementText, caretOffset) {
    if (!entityEl || !entityEl.parentNode) return false;
    var view = entityEl.closest ? entityEl.closest('.mf-view') : null;
    var group = this.inlineMarkerGroupFor(entityEl);
    if (group) {
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    }
    var parent = entityEl.parentNode;
    var txt = String(replacementText || '');
    if (!txt) return this.deleteEntityNode(entityEl);
    var tn = document.createTextNode(txt);
    parent.replaceChild(tn, entityEl);
    restoreViewFocus(view);
    var off = caretOffset == null ? txt.length : Math.max(0, Math.min(caretOffset, txt.length));
    setCollapsedCaret(tn, off);
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.applyHeadingMarkerEdit = function (headingEl, group, newText, caretOffset) {
    if (!headingEl || !headingEl.parentNode) return false;
    var view = headingEl.closest('.mf-view');
    var normalized = cleanDelimiterVal(newText).replace(/\u00a0/g, ' ');
    var curLvl = parseInt(headingEl.tagName.slice(1), 10) || 1;
    var span = group && group.spans.heading;
    var match = /^(#{1,6}) $/.exec(normalized);

    if (match) {
      var nextLvl = match[1].length;
      if (span && span.textContent !== normalized) span.textContent = normalized;
      if (nextLvl !== curLvl) {
        var nextH = document.createElement('h' + nextLvl);
        nextH.className = 'mf-h mf-h' + nextLvl;
        var inlineId = headingEl.getAttribute('data-mf-inline-id');
        if (inlineId) nextH.setAttribute('data-mf-inline-id', inlineId);
        if (headingEl.classList.contains('mf-has-markers')) nextH.classList.add('mf-has-markers');
        while (headingEl.firstChild) nextH.appendChild(headingEl.firstChild);
        headingEl.parentNode.replaceChild(nextH, headingEl);
        if (group) {
          group.owner = nextH;
          group.defaults.heading = normalized;
        }
        if (this._marked) {
          var mi = this._marked.indexOf(headingEl);
          if (mi >= 0) this._marked[mi] = nextH;
        }
      }
      restoreViewFocus(view);
      if (span && caretOffset != null) this.placeCaretInSpan(span, caretOffset);
      this.markChanged(STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }

    // Remove heading markers and convert heading to paragraph.
    this.removeMarkerGroup(group);
    this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    var p = document.createElement('p');
    p.className = 'mf-p';
    while (headingEl.firstChild) p.appendChild(headingEl.firstChild);
    headingEl.parentNode.replaceChild(p, headingEl);
    restoreViewFocus(view);

    if (normalized === '' || /^ +$/.test(normalized)) {
      if (!p.firstChild) p.appendChild(document.createElement('br'));
      var firstBody = p.firstChild;
      if (firstBody && firstBody.nodeType === 3) setCollapsedCaret(firstBody, 0);
      else this.placeCaret(p, true);
    } else {
      var rawSpan = makeRawDelim(normalized);
      p.insertBefore(rawSpan, p.firstChild);
      var off = caretOffset == null ? normalized.length : Math.max(0, Math.min(caretOffset, normalized.length));
      if (rawSpan.firstChild) setCollapsedCaret(rawSpan.firstChild, off);
      mergeAdjacentRawDelims(p);
    }
    this.normalizeRichView(view);
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.unwrapOwnerToRawTokens = function (owner, pieces, caretPieceIdx, caretOffset) {
    if (!owner || !owner.parentNode) return false;
    var view = owner.closest ? owner.closest('.mf-view') : null;
    this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(owner);
    if (group) {
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
    }
    var parent = owner.parentNode;
    var caretTarget = null;
    var caretOff = 0;

    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i];
      if (piece.nodes) {
        for (var n = 0; n < piece.nodes.length; n++) {
          parent.insertBefore(piece.nodes[n], owner);
          if (i === caretPieceIdx && !caretTarget) {
            caretTarget = piece.nodes[n];
            caretOff = caretOffset == null ? (caretTarget.nodeType === 3 ? caretTarget.nodeValue.length : 0) : caretOffset;
          }
        }
      } else if (piece.text) {
        var node = piece.raw ? makeRawDelim(piece.text) : document.createTextNode(piece.text);
        parent.insertBefore(node, owner);
        if (i === caretPieceIdx) {
          caretTarget = node.nodeType === 1 ? node.firstChild : node;
          caretOff = caretOffset == null ? piece.text.length : Math.max(0, Math.min(caretOffset, piece.text.length));
        }
      } else if (i === caretPieceIdx) {
        caretTarget = null;
      }
    }
    var afterRef = owner.nextSibling;
    owner.remove();
    restoreViewFocus(view);
    if (!caretTarget) {
      var zw = document.createTextNode('\u200b');
      parent.insertBefore(zw, afterRef);
      caretTarget = zw;
      caretOff = 0;
    }
    setCollapsedCaret(caretTarget, caretOff);
    mergeAdjacentRawDelims(parent);
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.reconcileExtendedMarkers = function (view, group) {
    if (!group || !group.kind) return null;
    var owner = group.owner;
    if (!owner || !owner.isConnected || !view.contains(owner)) return false;

    if (group.kind === 'escape') {
      var sp = group.spans.escape;
      var val = sp && sp.isConnected ? cleanDelimiterVal(sp.textContent) : '';
      if (val === '\\') return false;
      if (val === '') {
        this.unescapeNode(owner, false);
        return true;
      }
      // Characters typed BEFORE '\' -> spill prefix before the escape delimiter.
      if (val.length > 1 && val.charAt(val.length - 1) === '\\') {
        var prefix = val.slice(0, -1);
        sp.textContent = '\\';
        var preNode = document.createTextNode(prefix);
        sp.parentNode.insertBefore(preNode, sp);
        setCollapsedCaret(preNode, prefix.length);
        this.normalizeLevel1Input(view, prefix);
        return true;
      }
      // Characters typed AFTER '\' (e.g. '\\' or '\x') -> Level-2 source edit!
      if (val.charAt(0) === '\\' && val.length > 1) {
        var mid = val.slice(1);
        var escCh = cleanTextOnly(owner.textContent);
        this.removeMarkerGroup(group);
        this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
        var parent = owner.parentNode;
        var firstMid = mid.charAt(0);
        if (ASCII_PUNCT.test(firstMid)) {
          var newEsc = makeEscapeSpan(firstMid);
          parent.insertBefore(newEsc, owner);
          if (mid.length > 1) parent.insertBefore(document.createTextNode(mid.slice(1)), owner);
          var rawTail = makeRawDelim(escCh);
          parent.replaceChild(rawTail, owner);
          restoreViewFocus(view);
          if (rawTail.firstChild) setCollapsedCaret(rawTail.firstChild, 0);
        } else {
          var rawAll = makeRawDelim(val);
          parent.insertBefore(rawAll, owner);
          var rawCh = makeRawDelim(escCh);
          parent.replaceChild(rawCh, owner);
          restoreViewFocus(view);
          if (rawAll.firstChild) setCollapsedCaret(rawAll.firstChild, val.length);
        }
        mergeAdjacentRawDelims(parent);
        this.reconcileLevel2Source(view);
        return true;
      }
      // Replaced '\' with something else -> unescape!
      var repParent = owner.parentNode;
      var repCh = cleanTextOnly(owner.textContent);
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
      var rawRep = makeRawDelim(val + repCh);
      repParent.replaceChild(rawRep, owner);
      restoreViewFocus(view);
      if (rawRep.firstChild) setCollapsedCaret(rawRep.firstChild, val.length);
      mergeAdjacentRawDelims(repParent);
      this.reconcileLevel2Source(view);
      return true;
    }

    if (group.kind === 'entity') {
      var eSp = group.spans.entity;
      var eVal = eSp && eSp.isConnected ? cleanDelimiterVal(eSp.textContent) : '';
      var curEnt = owner.getAttribute('data-mf-entity') || '';
      if (eVal === curEnt) return false;
      if (eVal === '') {
        this.deleteEntityNode(owner);
        return true;
      }
      // Spillover: text typed AFTER ';' -> keep entity intact and push trailing text into dark prose
      var entTrail = /^(&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)(.+)$/.exec(eVal);
      if (entTrail) {
        var keptTrailEnt = entTrail[1];
        var trailTxt = entTrail[2];
        eSp.textContent = keptTrailEnt;
        if (keptTrailEnt !== curEnt) {
          owner.setAttribute('data-mf-entity', keptTrailEnt);
          owner.textContent = MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(keptTrailEnt) : keptTrailEnt;
          owner.classList.toggle('mf-entity-space', ENTITY_SPACE_RE.test(keptTrailEnt));
          group.defaults.entity = keptTrailEnt;
        }
        var postEntNode = document.createTextNode(trailTxt);
        eSp.parentNode.insertBefore(postEntNode, eSp.nextSibling);
        setCollapsedCaret(postEntNode, trailTxt.length);
        this.normalizeLevel1Input(view, trailTxt);
        return true;
      }
      // Spillover: text typed BEFORE '&' -> keep entity intact and push leading text into dark prose
      var entLead = /^([^&]+)(&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)$/.exec(eVal);
      if (entLead) {
        var leadTxt = entLead[1];
        var keptLeadEnt = entLead[2];
        eSp.textContent = keptLeadEnt;
        if (keptLeadEnt !== curEnt) {
          owner.setAttribute('data-mf-entity', keptLeadEnt);
          owner.textContent = MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(keptLeadEnt) : keptLeadEnt;
          owner.classList.toggle('mf-entity-space', ENTITY_SPACE_RE.test(keptLeadEnt));
          group.defaults.entity = keptLeadEnt;
        }
        var preEntNode = document.createTextNode(leadTxt);
        owner.parentNode.insertBefore(preEntNode, owner);
        setCollapsedCaret(preEntNode, leadTxt.length);
        this.normalizeLevel1Input(view, leadTxt);
        return true;
      }
      // Valid entity syntax edit (e.g., &lt; -> &gt;, &copy; -> &reg;, &nbsp; -> &emsp;)
      if (ENTITY_EXACT_RE.test(eVal)) {
        if (ENTITY_ZW_RE.test(eVal)) {
          this.removeMarkerGroup(group);
          this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
          owner.className = 'mf-entity mf-entity-zw';
          owner.setAttribute('data-mf-entity', eVal);
          owner.textContent = eVal;
          restoreViewFocus(view);
          if (owner.firstChild) setCollapsedCaret(owner.firstChild, eVal.length);
          this.markChanged(STRUCTURAL_HISTORY);
          this.updateContext();
          return true;
        }
        owner.setAttribute('data-mf-entity', eVal);
        owner.textContent = MF.inline && MF.inline.decodeEntity ? MF.inline.decodeEntity(eVal) : eVal;
        owner.classList.toggle('mf-entity-space', ENTITY_SPACE_RE.test(eVal));
        group.defaults.entity = eVal;
        return false;
      }
      // Broken entity (e.g., deleted ';' -> '&lt') -> unwrap cleanly into literal text
      var selEnt = global.getSelection();
      var entOff = eSp && selEnt && selEnt.rangeCount && eSp.contains(selEnt.anchorNode) ? caretOffsetInElement(eSp, selEnt) : eVal.length;
      this.unwrapEntityNode(owner, eVal, entOff);
      return true;
    }

    if (group.kind === 'heading') {
      var hSp = group.spans.heading;
      var hVal = hSp && hSp.isConnected ? cleanDelimiterVal(hSp.textContent).replace(/\u00a0/g, ' ') : '';
      if (hVal === group.defaults.heading) return false;
      var sel = global.getSelection();
      var hOff = hSp && sel && sel.rangeCount && hSp.contains(sel.anchorNode) ? caretOffsetInElement(hSp, sel) : null;
      this.applyHeadingMarkerEdit(owner, group, hVal, hOff);
      return true;
    }

    if (group.kind === 'angle') {
      var ao = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var ac = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      var body = cleanTextOnly(owner.textContent);
      var targetHref = MF.inline.parseAngleLinkTarget(body);
      if (ao === '<' && ac === '>' && targetHref) {
        owner.setAttribute('href', MF.inline.safeUrl(targetHref));
        owner.setAttribute('data-mf-url-text', body);
        owner.removeAttribute('data-mf-open');
        owner.removeAttribute('data-mf-close');
        return false;
      }
      var selA = global.getSelection();
      var inOpen = group.spans.open && selA && selA.rangeCount && group.spans.open.contains(selA.anchorNode);
      var inClose = group.spans.close && selA && selA.rangeCount && group.spans.close.contains(selA.anchorNode);
      var cIdx = inOpen ? 0 : (inClose ? 2 : 1);
      var cOff = inOpen ? caretOffsetInElement(group.spans.open, selA) : (inClose ? caretOffsetInElement(group.spans.close, selA) : caretOffsetInElement(owner, selA));
      this.unwrapOwnerToRawTokens(owner, [
        { text: ao, raw: true },
        { text: body, raw: false },
        { text: ac, raw: true }
      ], cIdx, cOff < 0 ? null : cOff);
      return true;
    }

    if (group.kind === 'refLink') {
      var ro = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var rc = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      var rs = group.spans.sep && group.spans.sep.isConnected ? cleanDelimiterVal(group.spans.sep.textContent) : '';
      var rr = group.spans.ref && group.spans.ref.isConnected ? cleanDelimiterVal(group.spans.ref.textContent) : '';
      var style = group.style;

      // Support upgrading shortcut ']' -> '][]' or '][label]', and collapsed '][]' -> '][label]'!
      if ((style === 'shortcut' || style === 'collapsed') && ro === '[') {
        var upgradeFull = /^\]\[([^\[\]]+)\]$/.exec(rc);
        if (upgradeFull) {
          var newLbl = upgradeFull[1];
          var defFull = lookupRefDef(this, newLbl);
          if (defFull) {
            owner.setAttribute('data-mf-ref', newLbl);
            owner.setAttribute('data-mf-ref-style', 'full');
            owner.setAttribute('href', MF.inline.resolveUrl(defFull.url, this.ui.getRenderOpts()));
            if (defFull.title != null) owner.setAttribute('title', defFull.title);
            else owner.removeAttribute('title');
            owner.removeAttribute('data-mf-open');
            owner.removeAttribute('data-mf-close');
            this.removeMarkerGroup(group);
            this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
            this.createExtendedMarkers(owner);
            var ng = this.inlineMarkerGroupFor(owner);
            if (ng && ng.spans.ref) this.placeCaretInSpan(ng.spans.ref, newLbl.length);
            return true;
          }
        }
        if (style === 'shortcut' && rc === '][]') {
          owner.setAttribute('data-mf-ref-style', 'collapsed');
          owner.removeAttribute('data-mf-close');
          group.style = 'collapsed';
          group.defaults.close = '][]';
          return false;
        }
      }

      var validRef = false;
      if (style === 'full') {
        if (ro === '[' && rs === '][' && rc === ']') {
          validRef = true;
          var def = lookupRefDef(this, rr);
          if (def) {
            owner.setAttribute('href', MF.inline.resolveUrl(def.url, this.ui.getRenderOpts()));
            if (def.title != null) owner.setAttribute('title', def.title);
            else owner.removeAttribute('title');
          }
        }
      } else if (style === 'collapsed') {
        validRef = ro === '[' && rc === '][]';
      } else {
        validRef = ro === '[' && rc === ']';
      }
      if (validRef) return false;

      // Broken refLink brackets -> unwrap cleanly!
      var selR = global.getSelection();
      var rIdx = 1, rOff = null;
      if (group.spans.open && selR && selR.rangeCount && group.spans.open.contains(selR.anchorNode)) { rIdx = 0; rOff = caretOffsetInElement(group.spans.open, selR); }
      else if (group.spans.sep && selR && selR.rangeCount && group.spans.sep.contains(selR.anchorNode)) { rIdx = 2; rOff = caretOffsetInElement(group.spans.sep, selR); }
      else if (group.spans.ref && selR && selR.rangeCount && group.spans.ref.contains(selR.anchorNode)) { rIdx = 3; rOff = caretOffsetInElement(group.spans.ref, selR); }
      else if (group.spans.close && selR && selR.rangeCount && group.spans.close.contains(selR.anchorNode)) { rIdx = style === 'full' ? 4 : 2; rOff = caretOffsetInElement(group.spans.close, selR); }
      var childNodes = Array.prototype.slice.call(owner.childNodes);
      var pieces = style === 'full'
        ? [{ text: ro, raw: true }, { nodes: childNodes }, { text: rs, raw: true }, { text: rr, raw: false }, { text: rc, raw: true }]
        : [{ text: ro, raw: true }, { nodes: childNodes }, { text: rc, raw: true }];
      this.unwrapOwnerToRawTokens(owner, pieces, rIdx, rOff);
      return true;
    }

    if (group.kind === 'rawHtml') {
      var oSp = group.spans.open && group.spans.open.isConnected ? group.spans.open : null;
      var cSp = group.spans.close && group.spans.close.isConnected ? group.spans.close : null;
      var oVal = oSp ? cleanDelimiterVal(oSp.textContent) : '';
      var cVal = cSp ? cleanDelimiterVal(cSp.textContent) : '';
      var curTagLow = owner.tagName.toLowerCase();
      var om = RAW_HTML_OPEN_EXACT_RE.exec(oVal);
      var cm = RAW_HTML_CLOSE_EXACT_RE.exec(cVal);
      var validOpen = !!(om && !/\/\s*>$/.test(oVal));
      var validClose = !!cm;

      // 1. Valid matching open + close phrasing HTML tags -> live update attributes (or swap tag)!
      if (validOpen && validClose && om[1].toLowerCase() === cm[1].toLowerCase() && RAW_HTML_PHRASING_RE.test(om[1])) {
        var newTag = om[1].toLowerCase();
        if (newTag === curTagLow) {
          if (oVal !== owner.getAttribute('data-mf-raw-open')) {
            owner.setAttribute('data-mf-raw-open', oVal);
            group.defaults.open = oVal;
            applySanitizedRawAttrs(owner, oVal, this.ui.getRenderOpts());
          }
          if (cVal !== '</' + newTag + '>') owner.setAttribute('data-mf-raw-close', cVal);
          else owner.removeAttribute('data-mf-raw-close');
          return false;
        }
        // Both delimiters switched to another valid phrasing tag -> replace owner element cleanly.
        var selSwap = global.getSelection();
        var sNode = selSwap && selSwap.rangeCount ? selSwap.anchorNode : null;
        var sOff = selSwap && selSwap.rangeCount ? selSwap.anchorOffset : 0;
        var nextEl = document.createElement(newTag);
        var inlineId = owner.getAttribute('data-mf-inline-id');
        if (inlineId) nextEl.setAttribute('data-mf-inline-id', inlineId);
        nextEl.setAttribute('data-mf-raw-open', oVal);
        if (cVal !== '</' + newTag + '>') nextEl.setAttribute('data-mf-raw-close', cVal);
        if (owner.classList.contains('mf-has-markers')) nextEl.classList.add('mf-has-markers');
        if (owner.classList.contains('mf-inline-context')) nextEl.classList.add('mf-inline-context');
        applySanitizedRawAttrs(nextEl, oVal, this.ui.getRenderOpts());
        while (owner.firstChild) nextEl.appendChild(owner.firstChild);
        owner.parentNode.replaceChild(nextEl, owner);
        group.owner = nextEl;
        group.defaults.open = oVal;
        group.defaults.close = '</' + newTag + '>';
        if (this._marked) {
          var mIdx = this._marked.indexOf(owner);
          if (mIdx >= 0) this._marked[mIdx] = nextEl;
        }
        restoreViewFocus(view);
        if (sNode && sNode.isConnected) setCollapsedCaret(sNode === owner ? nextEl : sNode, sOff);
        return true;
      }

      // 2. 4-way edge spillover: typing plain text before '<tag>', after '>', before '</tag>', or after '</tag>'
      if (validClose && cm[1].toLowerCase() === curTagLow && oSp) {
        var preSpill = /^([^<>]+)(<[a-zA-Z][a-zA-Z0-9-]*(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>)$/.exec(oVal);
        if (preSpill && !/\/\s*>$/.test(preSpill[2])) {
          oSp.textContent = preSpill[2];
          var preTn = document.createTextNode(preSpill[1]);
          oSp.parentNode.insertBefore(preTn, oSp);
          setCollapsedCaret(preTn, preSpill[1].length);
          this.normalizeLevel1Input(view, preSpill[1]);
          return true;
        }
        var inStartSpill = /^(<[a-zA-Z][a-zA-Z0-9-]*(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>)([^<>]+)$/.exec(oVal);
        if (inStartSpill && !/\/\s*>$/.test(inStartSpill[1])) {
          oSp.textContent = inStartSpill[1];
          var firstCh = owner.firstChild;
          if (firstCh && firstCh.nodeType === 3) {
            firstCh.nodeValue = inStartSpill[2] + firstCh.nodeValue.replace(/^\u200b+/, '');
            setCollapsedCaret(firstCh, inStartSpill[2].length);
          } else {
            var inStartTn = document.createTextNode(inStartSpill[2]);
            owner.insertBefore(inStartTn, firstCh);
            setCollapsedCaret(inStartTn, inStartSpill[2].length);
          }
          this.normalizeLevel1Input(view, inStartSpill[2]);
          return true;
        }
      }
      if (validOpen && om[1].toLowerCase() === curTagLow && cSp) {
        var postSpill = /^(<\/[a-zA-Z][a-zA-Z0-9-]*[ \t]*>)([^<>]+)$/.exec(cVal);
        if (postSpill) {
          cSp.textContent = postSpill[1];
          var postTn = document.createTextNode(postSpill[2]);
          cSp.parentNode.insertBefore(postTn, cSp.nextSibling);
          setCollapsedCaret(postTn, postSpill[2].length);
          this.normalizeLevel1Input(view, postSpill[2]);
          return true;
        }
        var inEndSpill = /^([^<>]+)(<\/[a-zA-Z][a-zA-Z0-9-]*[ \t]*>)$/.exec(cVal);
        if (inEndSpill) {
          cSp.textContent = inEndSpill[2];
          var lastCh = owner.lastChild;
          if (lastCh && lastCh.nodeType === 3) {
            var baseV = lastCh.nodeValue.replace(/\u200b+$/, '');
            lastCh.nodeValue = baseV + inEndSpill[1];
            setCollapsedCaret(lastCh, lastCh.nodeValue.length);
          } else {
            var inEndTn = document.createTextNode(inEndSpill[1]);
            owner.appendChild(inEndTn);
            setCollapsedCaret(inEndTn, inEndSpill[1].length);
          }
          this.normalizeLevel1Input(view, inEndSpill[1]);
          return true;
        }
      }

      // 3. Broken / deleted / mismatched delimiter -> unwrap owner cleanly!
      // Intact surviving tag stays muted .mf-inline-html-raw; broken tag becomes muted .mf-raw-delim '<' + dark text.
      var selH = global.getSelection();
      var caretRegion = 'body', caretLocalOff = null;
      if (oSp && selH && selH.rangeCount && oSp.contains(selH.anchorNode)) {
        caretRegion = 'open'; caretLocalOff = caretOffsetInElement(oSp, selH);
      } else if (cSp && selH && selH.rangeCount && cSp.contains(selH.anchorNode)) {
        caretRegion = 'close'; caretLocalOff = caretOffsetInElement(cSp, selH);
      } else if (selH && selH.rangeCount && owner.contains(selH.anchorNode)) {
        caretRegion = 'preserve';
      }
      this.unwrapRawHtmlOwner(owner, group, oVal, cVal, caretRegion, caretLocalOff, selH);
      return true;
    }

    if (group.kind === 'rawImg') {
      var riSp = group.spans.rawImg && group.spans.rawImg.isConnected ? group.spans.rawImg : null;
      var riVal = riSp ? cleanDelimiterVal(riSp.textContent) : '';
      if (RAW_HTML_IMG_EXACT_RE.test(riVal)) {
        var fullTag = restoreRawImgTag(riVal, group);
        if (fullTag !== owner.getAttribute('data-mf-raw-html')) {
          owner.setAttribute('data-mf-raw-html', fullTag);
          applySanitizedRawAttrs(owner, fullTag, this.ui.getRenderOpts());
        }
        return false;
      }
      // Broken or deleted <img ...> delimiter -> unwrap to muted '<' + dark text!
      var selI = global.getSelection();
      var riOff = riSp && selI && selI.rangeCount && riSp.contains(selI.anchorNode) ? caretOffsetInElement(riSp, selI) : riVal.length;
      var fullBroken = restoreRawImgTag(riVal, group);
      var parentI = owner.parentNode;
      this.syncRichHistoryCaret(view);
      this.removeMarkerGroup(group);
      this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
      var brokenNodes = buildUnwrappedTagNodes(fullBroken);
      var afterRefI = owner.nextSibling;
      if (brokenNodes.length) {
        var fragI = document.createDocumentFragment();
        for (var bi = 0; bi < brokenNodes.length; bi++) fragI.appendChild(brokenNodes[bi]);
        parentI.replaceChild(fragI, owner);
        restoreViewFocus(view);
        placeCaretAtCommentTextOffset(brokenNodes, riOff < 0 ? fullBroken.length : riOff);
      } else {
        var prevI = owner.previousSibling;
        owner.remove();
        restoreViewFocus(view);
        if (prevI && prevI.nodeType === 3) setCollapsedCaret(prevI, prevI.nodeValue.length);
        else if (afterRefI && afterRefI.nodeType === 3) setCollapsedCaret(afterRefI, 0);
        else {
          var zwI = document.createTextNode('\u200b');
          parentI.insertBefore(zwI, afterRefI);
          setCollapsedCaret(zwI, 0);
        }
      }
      mergeAdjacentRawDelims(parentI);
      this.markChanged(STRUCTURAL_HISTORY);
      this.updateContext();
      return true;
    }

    if (group.kind === 'image') {
      var io = group.spans.open && group.spans.open.isConnected ? cleanDelimiterVal(group.spans.open.textContent) : '';
      var ia = group.spans.alt && group.spans.alt.isConnected ? cleanDelimiterVal(group.spans.alt.textContent) : '';
      var isep = group.spans.sep && group.spans.sep.isConnected ? cleanDelimiterVal(group.spans.sep.textContent) : '';
      var ic = group.spans.close && group.spans.close.isConnected ? cleanDelimiterVal(group.spans.close.textContent) : '';
      var iurl = group.isRef ? '' : (group.fullUrl || '');
      var iref = group.isRef && group.spans.ref && group.spans.ref.isConnected ? cleanDelimiterVal(group.spans.ref.textContent) : (owner.getAttribute('data-mf-ref') || '');

      owner.setAttribute('alt', ia);
      if (group.isRef && group.style === 'full') {
        var rDef = lookupRefDef(this, iref);
        if (rDef) owner.setAttribute('src', MF.inline.resolveUrl(rDef.url, this.ui.getRenderOpts()));
      }

      // Deleting '!' from '![' converts Image into Link!
      if (io === '[' && ((!group.isRef && isep === '](' && ic === ')') ||
          (group.isRef && ((group.style === 'full' && isep === '][' && ic === ']') ||
            (group.style === 'collapsed' && ic === '][]') || (group.style === 'shortcut' && ic === ']'))))) {
        this.removeMarkerGroup(group);
        this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(function (g) { return g !== group; });
        var aEl = document.createElement('a');
        aEl.className = 'mf-link';
        aEl.target = '_blank';
        aEl.rel = 'noopener noreferrer';
        if (group.isRef) {
          aEl.setAttribute('data-mf-ref', iref);
          aEl.setAttribute('data-mf-ref-style', group.style);
          var lDef = lookupRefDef(this, iref);
          aEl.setAttribute('href', lDef ? MF.inline.resolveUrl(lDef.url, this.ui.getRenderOpts()) : '#');
          aEl.textContent = ia || iref;
        } else {
          aEl.setAttribute('href', MF.inline.resolveUrl(iurl, this.ui.getRenderOpts()));
          aEl.setAttribute('data-mf-url', iurl);
          aEl.textContent = ia || iurl;
        }
        owner.parentNode.replaceChild(aEl, owner);
        restoreViewFocus(view);
        this.placeCaretInInlineOwner(aEl, true);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }

      var validImg = group.isRef
        ? (io === '![' && ((group.style === 'full' && isep === '][' && ic === ']') ||
            (group.style === 'collapsed' && ic === '][]') || (group.style === 'shortcut' && ic === ']')))
        : (io === '![' && isep === '](' && ic === ')');
      if (validImg) return false;

      // Broken image delimiters -> unwrap to raw text!
      var imgPieces = group.isRef
        ? (group.style === 'full'
          ? [{ text: io, raw: true }, { text: ia, raw: false }, { text: isep, raw: true }, { text: iref, raw: false }, { text: ic, raw: true }]
          : [{ text: io, raw: true }, { text: ia, raw: false }, { text: ic, raw: true }])
        : [{ text: io, raw: true }, { text: ia, raw: false }, { text: isep, raw: true }, { text: iurl, raw: false }, { text: ic, raw: true }];
      this.unwrapOwnerToRawTokens(owner, imgPieces, 1, ia.length);
      return true;
    }

    return null;
  };

  Editor.prototype.unwrapRawHtmlOwner = function (owner, group, openTxt, closeTxt, caretRegion, caretOff, sel) {
    if (!owner || !owner.parentNode) return false;
    var view = owner.closest ? owner.closest('.mf-view') : null;
    this.syncRichHistoryCaret(view);
    var savedNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var savedOff = sel && sel.rangeCount ? sel.anchorOffset : 0;

    // Remove this group and any nested marker groups inside owner
    var remaining = [];
    var allGroups = this._inlineMarkerGroups || [];
    for (var g = 0; g < allGroups.length; g++) {
      var grp = allGroups[g];
      if (grp === group || grp.owner === owner || owner.contains(grp.owner)) {
        this.removeMarkerGroup(grp);
      } else {
        remaining.push(grp);
      }
    }
    this._inlineMarkerGroups = remaining;

    var parent = owner.parentNode;
    var openNodes = [];
    if (openTxt) {
      if (RAW_HTML_SINGLE_EXACT_RE.test(openTxt)) openNodes.push(makeInlineHtmlRaw(openTxt));
      else openNodes = buildUnwrappedTagNodes(openTxt);
    }
    var closeNodes = [];
    if (closeTxt) {
      if (RAW_HTML_SINGLE_EXACT_RE.test(closeTxt)) closeNodes.push(makeInlineHtmlRaw(closeTxt));
      else closeNodes = buildUnwrappedTagNodes(closeTxt);
    }

    var bodyNodes = Array.prototype.slice.call(owner.childNodes);
    for (var i = 0; i < openNodes.length; i++) parent.insertBefore(openNodes[i], owner);
    for (var b = 0; b < bodyNodes.length; b++) parent.insertBefore(bodyNodes[b], owner);
    for (var j = 0; j < closeNodes.length; j++) parent.insertBefore(closeNodes[j], owner);
    var afterRef = owner.nextSibling;
    owner.remove();

    restoreViewFocus(view);
    if (caretRegion === 'open') {
      if (openNodes.length) {
        placeCaretAtCommentTextOffset(openNodes, caretOff == null ? openTxt.length : caretOff);
      } else if (bodyNodes.length && bodyNodes[0].nodeType === 3) {
        setCollapsedCaret(bodyNodes[0], 0);
      } else if (bodyNodes.length) {
        setCollapsedCaret(parent, Array.prototype.indexOf.call(parent.childNodes, bodyNodes[0]));
      } else if (afterRef && afterRef.nodeType === 3) {
        setCollapsedCaret(afterRef, 0);
      }
    } else if (caretRegion === 'close') {
      if (closeNodes.length) {
        placeCaretAtCommentTextOffset(closeNodes, caretOff == null ? closeTxt.length : caretOff);
      } else if (bodyNodes.length) {
        var lastB = bodyNodes[bodyNodes.length - 1];
        if (lastB.nodeType === 3) setCollapsedCaret(lastB, lastB.nodeValue.length);
        else setCollapsedCaret(parent, Array.prototype.indexOf.call(parent.childNodes, lastB) + 1);
      } else if (afterRef && afterRef.nodeType === 3) {
        setCollapsedCaret(afterRef, 0);
      }
    } else if (caretRegion === 'preserve' && savedNode && savedNode.isConnected) {
      setCollapsedCaret(savedNode, savedOff);
    } else if (bodyNodes.length && bodyNodes[0].nodeType === 3) {
      setCollapsedCaret(bodyNodes[0], 0);
    }

    mergeAdjacentRawDelims(parent);
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.syncBareAutolinks = function (view) {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || !view.contains(sel.anchorNode)) return false;
    var el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    var bare = el && el.closest ? el.closest('a[data-mf-autolink="bare"]') : null;
    if (!bare || !view.contains(bare)) return false;
    var txt = cleanTextOnly(bare.textContent);
    var href = MF.inline.parseBareLinkTarget(txt);
    if (href) {
      bare.setAttribute('href', MF.inline.safeUrl(href));
      bare.setAttribute('data-mf-url-text', txt);
      return false;
    }
    var off = caretOffsetInElement(bare, sel);
    var tn = document.createTextNode(txt);
    bare.parentNode.replaceChild(tn, bare);
    if (off >= 0) setCollapsedCaret(tn, off);
    return true;
  };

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
          editor._inlineMarkerGroups = (editor._inlineMarkerGroups || []).filter(function (g) { return g !== grpE; });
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
        editor._inlineMarkerGroups = (editor._inlineMarkerGroups || []).filter(function (g) { return g !== grpU; });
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

  function isAlwaysEscapedChar(ch, settings, inTable) {
    if (ch === '\\' || ch === '`' || ch === '*' || ch === '_' || ch === '<') return true;
    if (ch === '$' && (!settings || settings.math !== false)) return true;
    if (ch === '~' && (!settings || settings.strike !== false)) return true;
    if (ch === '|' && inTable) return true;
    return false;
  }

  function wrapCharsInTextNode(textNode, indices, caretVisOff) {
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
    // Returns true if targetTextNode is the first visible content node of host (or immediately follows <br>).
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
    return !!(prev && prev.nodeType === 1 && (prev.tagName === 'BR' || /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR)$/.test(prev.tagName)));
  }

  function findEscapeIndicesInText(vis, insStart, insEnd, settings, opts) {
    var indices = [];
    var sStart = Math.max(0, insStart);
    var sEnd = Math.min(vis.length, insEnd);

    // 1. Always-escaped syntax characters in the newly inserted slice
    for (var i = sStart; i < sEnd; i++) {
      if (isAlwaysEscapedChar(vis.charAt(i), settings, opts.inTable)) indices.push(i);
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

    // 3. Footnote [^id], inline link/image [text](url), ref link [text][ref], defined shortcut [ref], refdef [id]:
    if (!settings || settings.footnotes !== false) {
      var fnRe = /\[(?=\^[^\]\s]+\](?!:))/g, fm;
      while ((fm = fnRe.exec(vis)) !== null) indices.push(fm.index);
    }
    var linkRe = /\[(?=[^\]]*\]\()/g, lm;
    while ((lm = linkRe.exec(vis)) !== null) indices.push(lm.index);
    var refPairRe = /\[(?=[^\]]*\]\[)/g, rm;
    while ((rm = refPairRe.exec(vis)) !== null) indices.push(rm.index);
    if (opts.refs) {
      var shortRe = /\[([^\[\]\n]+)\]/g, sm;
      while ((sm = shortRe.exec(vis)) !== null) {
        var key = MF.normalizeRefLabel ? MF.normalizeRefLabel(sm[1]) : sm[1].trim().toLowerCase().replace(/\s+/g, ' ');
        if (Object.prototype.hasOwnProperty.call(opts.refs, key)) indices.push(sm.index);
      }
    }

    // 4. Line-start block triggers inside <p> / <li> (never inside <h1>-<h6>)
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
        var mHash = /^( {0,3})(#{1,6})(?=[ \t\u00a0]|$)/.exec(rest);
        if (mHash) { indices.push(ls + mHash[1].length); continue; }
        var mQuote = /^( {0,3})>/.exec(rest);
        if (mQuote) { indices.push(ls + mQuote[1].length); continue; }
        var mDash = /^( {0,3})([-+])(?=[ \t\u00a0]|$)/.exec(rest);
        if (mDash) { indices.push(ls + mDash[1].length); continue; }
        var mHr = /^( {0,3})(-)(?=[ \t]*-[ \t]*-[ \t-]*(\n|$))/.exec(rest);
        if (mHr) { indices.push(ls + mHr[1].length); continue; }
        var mTilde = /^( {0,3})(~)(?=~~)/.exec(rest);
        if (mTilde) { indices.push(ls + mTilde[1].length); continue; }
        var mEq = /^( {0,3})(=)(?==+[ \t]*(\n|$))/.exec(rest);
        if (mEq) { indices.push(ls + mEq[1].length); continue; }
        var mOrd = /^( {0,3})(\d{1,9})([.)])(?=[ \t\u00a0]|$)/.exec(rest);
        if (mOrd) { indices.push(ls + mOrd[1].length + mOrd[2].length); continue; }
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

  function relaxRedundantLeadingEscape(host) {
    // If user typed "-5", "1.5", or "#tag" at line start, the initial leading
    // escape ('\-', '\.', '\#') is no longer needed once a non-trigger char follows.
    if (!host || !/^(P|LI)$/.test(host.tagName)) return;
    var first = host.firstChild;
    while (first && ((first.nodeType === 3 && first.nodeValue.replace(/\u200b/g, '') === '') ||
        (first.nodeType === 1 && (first.classList.contains('mf-quote-marker') || first.classList.contains('mf-task') || first.classList.contains('mf-delimiter'))))) {
      first = first.nextSibling;
    }
    if (!first) return;
    // Case 1: Leading <span class="mf-escape">#|-|+</span>
    if (isEscapeOwner(first)) {
      var ch = cleanTextOnly(first.textContent);
      var next = first.nextSibling;
      while (next && next.nodeType === 3 && next.nodeValue.replace(/\u200b/g, '') === '') next = next.nextSibling;
      var nextCh = next && next.nodeType === 3 ? next.nodeValue.replace(/\u200b/g, '').charAt(0) : '';
      if (!nextCh) return;
      var redundant = (ch === '#' && nextCh !== '#' && !/[ \t\u00a0]/.test(nextCh)) ||
                      (ch === '-' && nextCh !== '-' && !/[ \t\u00a0]/.test(nextCh)) ||
                      (ch === '+' && !/[ \t\u00a0]/.test(nextCh));
      if (redundant) {
        var sel = global.getSelection();
        var sNode = sel && sel.rangeCount ? sel.anchorNode : null;
        var sOff = sel && sel.rangeCount ? sel.anchorOffset : 0;
        var plain = document.createTextNode(ch);
        first.parentNode.replaceChild(plain, first);
        if (sNode && sNode.isConnected) setCollapsedCaret(sNode, sOff);
      }
      return;
    }
    // Case 2: Leading digits + <span class="mf-escape">.</span> + non-space (e.g. "1.5")
    if (first.nodeType === 3 && /^ {0,3}\d{1,9}$/.test(first.nodeValue.replace(/\u200b/g, ''))) {
      var escDot = first.nextSibling;
      if (isEscapeOwner(escDot) && /^[.)]$/.test(cleanTextOnly(escDot.textContent))) {
        var afterDot = escDot.nextSibling;
        while (afterDot && afterDot.nodeType === 3 && afterDot.nodeValue.replace(/\u200b/g, '') === '') afterDot = afterDot.nextSibling;
        var afterCh = afterDot && afterDot.nodeType === 3 ? afterDot.nodeValue.replace(/\u200b/g, '').charAt(0) : '';
        if (afterCh && !/[ \t\u00a0]/.test(afterCh)) {
          var sel2 = global.getSelection();
          var sNode2 = sel2 && sel2.rangeCount ? sel2.anchorNode : null;
          var sOff2 = sel2 && sel2.rangeCount ? sel2.anchorOffset : 0;
          var dotText = document.createTextNode(cleanTextOnly(escDot.textContent));
          escDot.parentNode.replaceChild(dotText, escDot);
          if (sNode2 && sNode2.isConnected) setCollapsedCaret(sNode2, sOff2);
        }
      }
    }
  }

  function escapeCrossNodeBrackets(host, settings, refs) {
    // Handle literal "[**bold**](url)" or "[^6]" when '[' and '](url)' are separated by inline nodes.
    var textNodes = [];
    var buf = '';
    for (var ch = host.firstChild; ch; ch = ch.nextSibling) {
      if (ch.nodeType === 3) {
        var v = ch.nodeValue.replace(/\u200b/g, '');
        if (v) { textNodes.push({ node: ch, start: buf.length, end: buf.length + v.length }); buf += v; }
      } else if (ch.nodeType === 1 && !ch.classList.contains('mf-delimiter') && !ch.classList.contains('mf-quote-marker') && !ch.classList.contains('mf-escape') && !ch.classList.contains('mf-raw-delim')) {
        buf += '\uE050';
      }
    }
    if (buf.indexOf('[') < 0) return false;
    var hits = [];
    var re1 = /\[(?=[^\]]*\]\()/g, m;
    while ((m = re1.exec(buf)) !== null) hits.push(m.index);
    var re2 = /\[(?=[^\]]*\]\[)/g;
    while ((m = re2.exec(buf)) !== null) hits.push(m.index);
    if (!settings || settings.footnotes !== false) {
      var re3 = /\[(?=\^[^\]\s]+\](?!:))/g;
      while ((m = re3.exec(buf)) !== null) hits.push(m.index);
    }
    if (!hits.length) return false;

    var sel = global.getSelection();
    var ancNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var ancVis = ancNode && ancNode.nodeType === 3 ? visibleIndexInNode(ancNode.nodeValue, sel.anchorOffset) : null;
    var mutated = false;
    for (var t = textNodes.length - 1; t >= 0; t--) {
      var seg = textNodes[t];
      var local = [];
      for (var h = 0; h < hits.length; h++) {
        if (hits[h] >= seg.start && hits[h] < seg.end) local.push(hits[h] - seg.start);
      }
      if (!local.length) continue;
      var careted = wrapCharsInTextNode(seg.node, local, seg.node === ancNode ? ancVis : null);
      if (careted) setCollapsedCaret(careted.node, careted.offset);
      mutated = true;
    }
    return mutated;
  }

  Editor.prototype.normalizeLevel1Input = function (view, insertedData) {
    if (!view || view.contentEditable !== 'true') return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || !view.contains(sel.anchorNode)) return false;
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
              inTable: blkInTable,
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

    var indices = findEscapeIndicesInText(vis, insStart, insEnd, settings, {
      inTable: inTable,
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

    if (escapeCrossNodeBrackets(host, settings, renderOpts && renderOpts.refs)) mutated = true;
    relaxRedundantLeadingEscape(host);
    return mutated;
  };

  function isInlineDelimiterWrapper(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute('data-mf-raw-open')) return true;
    if (/^(STRONG|B|EM|I|U|DEL|S|STRIKE|MARK|CODE|A|KBD|SUP|SUB)$/.test(el.tagName)) return true;
    if (el.tagName === 'SPAN' || el.tagName === 'FONT') {
      var st = el.style || {};
      if (/bold|[6-9]00/i.test(st.fontWeight || '') || /italic/i.test(st.fontStyle || '') ||
          /line-through/i.test(st.textDecoration || st.textDecorationLine || '') ||
          (st.backgroundColor && el.hasAttribute && el.hasAttribute('data-mf-mark'))) return true;
    }
    return false;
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
        inTable: inTable,
        canBlockPrefix: canBlockPrefix,
        atLineStart: isTextAtBlockLineStart(blk, tn),
        inNonTaskLi: inNonTaskLi,
        refs: refs
      });
      if (indices.length) {
        var nextCaret = wrapCharsInTextNode(tn, indices, tn === caretNode ? caretVis : null);
        if (tn === caretNode && nextCaret) setCollapsedCaret(nextCaret.node, nextCaret.offset);
        mutated = true;
      }
    }
    for (var hi = 0; hi < hosts.length; hi++) {
      if (escapeCrossNodeBrackets(hosts[hi], settings, refs)) mutated = true;
      relaxRedundantLeadingEscape(hosts[hi]);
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
        firstItem.classList.add('mf-li-task');
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'mf-task'; cb.setAttribute('data-task', '1');
        cb.checked = tmLi[2].toLowerCase() === 'x';
        firstItem.insertBefore(cb, firstItem.firstChild);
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
        var liT = document.createElement('li'); liT.className = 'mf-li mf-li-task';
        var box = document.createElement('input'); box.type = 'checkbox'; box.className = 'mf-task'; box.setAttribute('data-task', '1');
        box.checked = tm[2].toLowerCase() === 'x';
        var innerP = document.createElement('p'); innerP.className = 'mf-p';
        while (host.firstChild) innerP.appendChild(host.firstChild);
        if (!innerP.firstChild) innerP.appendChild(document.createTextNode('\u200b'));
        liT.appendChild(box); liT.appendChild(innerP); ulT.appendChild(liT);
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
              var safeO = opts.sanitize === false ? tok : MF.sanitizeFragment(tok);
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

  /* ====================================================================== *
   * Keyboard & Caret Navigation for Extended Muted Delimiters
   * ====================================================================== */
  Editor.prototype.handleEscapeDelimiterKey = function (e, view, delimiter, escapeEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    if (e.key === 'Enter') {
      e.preventDefault();
      var ePos = sel.isCollapsed ? caretOffsetInElement(delimiter, sel) : 0;
      var eTxt = cleanDelimiterVal(delimiter.textContent);
      if (ePos >= eTxt.length && escapeEl.nextSibling && escapeEl.nextSibling.nodeType === 3) {
        setCollapsedCaret(escapeEl.nextSibling, escapeEl.nextSibling.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
      } else if (escapeEl.firstChild) {
        setCollapsedCaret(escapeEl.firstChild, ePos >= eTxt.length ? escapeEl.firstChild.nodeValue.length : 0);
      }
      this.updateContext();
      return true;
    }
    if (!sel.isCollapsed) return false;
    var pos = caretOffsetInElement(delimiter, sel);
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Backspace') {
      if (pos > 0) {
        e.preventDefault();
        if (txt.length <= 1) this.unescapeNode(escapeEl, false);
        else {
          delimiter.textContent = txt.slice(0, pos - 1) + txt.slice(pos);
          this.placeCaretInSpan(delimiter, pos - 1);
          this.reconcileInlineMarkers(view);
        }
        return true;
      }
      // At offset 0 of '\': delete preceding dark character if present
      var prev = delimiter.previousSibling;
      if (prev && prev.nodeType === 3) {
        var cleanPrev = prev.nodeValue.replace(/\u200b/g, '');
        if (cleanPrev.length > 0) {
          e.preventDefault();
          prev.nodeValue = cleanPrev.slice(0, -1);
          this.placeCaretInSpan(delimiter, 0);
          this.markChanged({ kind: 'delete' });
          return true;
        }
      }
      return false;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      if (pos < txt.length) {
        // Delete the muted '\' -> Level-2 unescape!
        this.unescapeNode(escapeEl, false);
      } else {
        // Caret at '\|*' + Delete -> delete the dark escaped char (Level-1 visible delete)!
        this.deleteEscapeNode(escapeEl);
      }
      return true;
    }

    if (!e.shiftKey && e.key === 'ArrowLeft') {
      if (pos === 0) {
        var pSib = delimiter.previousSibling;
        if (pSib && pSib.nodeType === 3) {
          var pClean = pSib.nodeValue.replace(/\u200b/g, '');
          if (pClean.length > 0) {
            e.preventDefault();
            setCollapsedCaret(pSib, rawIndexForVisible(pSib.nodeValue, pClean.length - 1));
            this.updateContext();
            return true;
          }
        }
      }
      return false;
    }

    if (!e.shiftKey && e.key === 'ArrowRight') {
      if (pos >= txt.length) {
        e.preventDefault();
        var next = escapeEl.nextSibling;
        if (next && next.nodeType === 3) {
          setCollapsedCaret(next, next.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        } else if (escapeEl.firstChild) {
          setCollapsedCaret(escapeEl.firstChild, escapeEl.firstChild.nodeValue.length);
        }
        this.updateContext();
        return true;
      }
      return false;
    }

    return false;
  };

  Editor.prototype.handleHeadingDelimiterKey = function (e, view, delimiter, headingEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var group = this.inlineMarkerGroupFor(headingEl);
    var txt = cleanDelimiterVal(delimiter.textContent).replace(/\u00a0/g, ' ');

    if (e.key === 'Enter') {
      e.preventDefault();
      // Jump to start of heading body text rather than breaking inside the delimiter span
      var next = delimiter.nextSibling;
      if (next && next.nodeType === 3) setCollapsedCaret(next, 0);
      else this.placeCaret(headingEl, true);
      return true;
    }

    if (!sel.isCollapsed && (e.key === 'Backspace' || e.key === 'Delete')) {
      var rng = sel.getRangeAt(0);
      if (delimiter.contains(rng.startContainer) && delimiter.contains(rng.endContainer)) {
        e.preventDefault();
        var rS = document.createRange(); rS.selectNodeContents(delimiter); rS.setEnd(rng.startContainer, rng.startOffset);
        var rE = document.createRange(); rE.selectNodeContents(delimiter); rE.setEnd(rng.endContainer, rng.endOffset);
        var sPos = cleanDelimiterVal(rS.toString()).length;
        var ePos = cleanDelimiterVal(rE.toString()).length;
        this.applyHeadingMarkerEdit(headingEl, group, txt.slice(0, sPos) + txt.slice(ePos), sPos);
        return true;
      }
      return false;
    }
    if (!sel.isCollapsed) return false;

    var pos = caretOffsetInElement(delimiter, sel);
    if (e.key === 'Backspace') {
      if (pos > 0) {
        e.preventDefault();
        this.applyHeadingMarkerEdit(headingEl, group, txt.slice(0, pos - 1) + txt.slice(pos), pos - 1);
        return true;
      }
      return false;
    }
    if (e.key === 'Delete') {
      if (pos < txt.length) {
        e.preventDefault();
        this.applyHeadingMarkerEdit(headingEl, group, txt.slice(0, pos) + txt.slice(pos + 1), pos);
        return true;
      }
      // At end of '### ': delete first character of heading body text
      var body = delimiter.nextSibling;
      if (body && body.nodeType === 3) {
        var bClean = body.nodeValue.replace(/\u200b/g, '');
        if (bClean.length > 0) {
          e.preventDefault();
          body.nodeValue = bClean.slice(1);
          this.placeCaretInSpan(delimiter, txt.length);
          this.markChanged({ kind: 'delete' });
          return true;
        }
      }
      return false;
    }
    if (!e.shiftKey && e.key === 'ArrowRight' && pos >= txt.length) {
      e.preventDefault();
      var bodyNode = delimiter.nextSibling;
      if (bodyNode && bodyNode.nodeType === 3) {
        var offR = bodyNode.nodeValue.charAt(0) === '\u200b' ? Math.min(2, bodyNode.nodeValue.length) : Math.min(1, bodyNode.nodeValue.length);
        setCollapsedCaret(bodyNode, offR);
      } else {
        this.placeCaret(headingEl, true);
      }
      this.updateContext();
      return true;
    }
    return false;
  };

  Editor.prototype.handleImageDelimiterKey = function (e, view, delimiter, imgEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    var group = this.inlineMarkerGroupFor(imgEl);
    if (!group || !group.bar) return false;

    if (e.key === 'Enter') {
      e.preventDefault();
      var afterImg = imgEl.nextSibling;
      if (afterImg && afterImg.nodeType === 3) setCollapsedCaret(afterImg, 0);
      else {
        var zw = document.createTextNode('\u200b');
        imgEl.parentNode.insertBefore(zw, afterImg);
        setCollapsedCaret(zw, 1);
      }
      this.updateContext();
      return true;
    }

    var roleOrder = group.kind === 'rawImg'
      ? ['rawImg']
      : (group.isRef
        ? (group.style === 'full' ? ['open', 'alt', 'sep', 'ref', 'close'] : ['open', 'alt', 'close'])
        : ['open', 'alt', 'sep', 'url', 'close']);
    var role = delimiter.getAttribute('data-mf-role');
    var rIdx = roleOrder.indexOf(role);
    var pos = caretOffsetInElement(delimiter, sel);
    var txt = cleanDelimiterVal(delimiter.textContent);
    var len = txt.length;

    if (group.kind === 'rawImg' && ((e.key === 'Backspace' && pos > 0) || (e.key === 'Delete' && pos < len))) {
      e.preventDefault();
      var nextImgTxt = e.key === 'Backspace' ? (txt.slice(0, pos - 1) + txt.slice(pos)) : (txt.slice(0, pos) + txt.slice(pos + 1));
      delimiter.textContent = nextImgTxt;
      this.placeCaretInSpan(delimiter, e.key === 'Backspace' ? pos - 1 : pos);
      if (!this.reconcileExtendedMarkers(view, group)) this.markChanged({ kind: 'delete' });
      return true;
    }

    if (!e.shiftKey && e.key === 'ArrowLeft' && pos === 0) {
      e.preventDefault();
      if (rIdx > 0) {
        var prevSp = group.spans[roleOrder[rIdx - 1]];
        if (prevSp) this.placeCaretInSpan(prevSp, cleanDelimiterVal(prevSp.textContent).length);
      } else {
        var beforeBar = group.bar.previousSibling;
        if (beforeBar && beforeBar.nodeType === 3) setCollapsedCaret(beforeBar, beforeBar.nodeValue.length);
        else {
          var zwB = document.createTextNode('\u200b');
          group.bar.parentNode.insertBefore(zwB, group.bar);
          setCollapsedCaret(zwB, 0);
        }
        this.updateContext();
      }
      return true;
    }
    if (!e.shiftKey && e.key === 'ArrowRight' && pos >= len) {
      e.preventDefault();
      if (rIdx >= 0 && rIdx + 1 < roleOrder.length) {
        var nextSp = group.spans[roleOrder[rIdx + 1]];
        if (nextSp) this.placeCaretInSpan(nextSp, 0);
      } else {
        var afterI = imgEl.nextSibling;
        if (afterI && afterI.nodeType === 3) setCollapsedCaret(afterI, 0);
        else {
          var zwA = document.createTextNode('\u200b');
          imgEl.parentNode.insertBefore(zwA, afterI);
          setCollapsedCaret(zwA, 1);
        }
        this.updateContext();
      }
      return true;
    }
    return false;
  };

  Editor.prototype.handleAngleOrRefLinkDelimiterKey = function (e, view, delimiter, linkEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var group = this.inlineMarkerGroupFor(linkEl);
    if (!group) return false;
    var role = delimiter.getAttribute('data-mf-role');
    if (e.key === 'Enter') {
      e.preventDefault();
      if (role === 'close' && linkEl.nextSibling) {
        var afterL = group.spans.close ? group.spans.close.nextSibling : linkEl.nextSibling;
        if (afterL && afterL.nodeType === 3) setCollapsedCaret(afterL, afterL.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        else this.placeCaretInInlineOwner(linkEl, false);
      } else {
        this.placeCaretInInlineOwner(linkEl, role === 'open');
      }
      this.updateContext();
      return true;
    }
    if (!sel.isCollapsed) return false;
    var pos = caretOffsetInElement(delimiter, sel);
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (group.kind === 'angle') {
      if ((e.key === 'Backspace' && pos > 0) || (e.key === 'Delete' && pos < txt.length)) {
        e.preventDefault();
        var nextTxt = e.key === 'Backspace' ? (txt.slice(0, pos - 1) + txt.slice(pos)) : (txt.slice(0, pos) + txt.slice(pos + 1));
        delimiter.textContent = nextTxt;
        this.placeCaretInSpan(delimiter, e.key === 'Backspace' ? pos - 1 : pos);
        this.reconcileExtendedMarkers(view, group);
        return true;
      }
      if (!e.shiftKey && e.key === 'ArrowRight' && role === 'open' && pos >= txt.length) {
        e.preventDefault();
        this.placeCaretInInlineOwner(linkEl, true);
        return true;
      }
      if (!e.shiftKey && e.key === 'ArrowLeft' && role === 'close' && pos === 0) {
        e.preventDefault();
        this.placeCaretInInlineOwner(linkEl, false);
        return true;
      }
      return false;
    }

    if (group.kind === 'refLink') {
      var afterOrder = group.style === 'full' ? ['sep', 'ref', 'close'] : ['close'];
      var ai = afterOrder.indexOf(role);
      if (!e.shiftKey && e.key === 'ArrowRight' && pos >= txt.length) {
        if (role === 'open') { e.preventDefault(); this.placeCaretInInlineOwner(linkEl, true); return true; }
        if (ai >= 0 && ai + 1 < afterOrder.length) {
          e.preventDefault();
          this.placeCaretInSpan(group.spans[afterOrder[ai + 1]], 0);
          return true;
        }
      }
      if (!e.shiftKey && e.key === 'ArrowLeft' && pos === 0) {
        if (ai === 0) { e.preventDefault(); this.placeCaretInInlineOwner(linkEl, false); return true; }
        if (ai > 0) {
          var prevSp = group.spans[afterOrder[ai - 1]];
          e.preventDefault();
          this.placeCaretInSpan(prevSp, cleanDelimiterVal(prevSp.textContent).length);
          return true;
        }
      }
    }
    return false;
  };

  Editor.prototype.handleRawHtmlDelimiterKey = function (e, view, delimiter, owner) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var group = this.inlineMarkerGroupFor(owner);
    if (!group || group.kind !== 'rawHtml') return false;
    var role = delimiter.getAttribute('data-mf-role');
    if (role !== 'open' && role !== 'close') return false;
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Enter') {
      e.preventDefault();
      this.placeCaretInInlineOwner(owner, role === 'open');
      return true;
    }

    if (!sel.isCollapsed && (e.key === 'Backspace' || e.key === 'Delete')) {
      var rng = sel.getRangeAt(0);
      if (delimiter.contains(rng.startContainer) && delimiter.contains(rng.endContainer)) {
        e.preventDefault();
        var rS = document.createRange(); rS.selectNodeContents(delimiter); rS.setEnd(rng.startContainer, rng.startOffset);
        var rE = document.createRange(); rE.selectNodeContents(delimiter); rE.setEnd(rng.endContainer, rng.endOffset);
        var sPos = cleanDelimiterVal(rS.toString()).length;
        var ePos = cleanDelimiterVal(rE.toString()).length;
        delimiter.textContent = txt.slice(0, sPos) + txt.slice(ePos);
        this.placeCaretInSpan(delimiter, sPos);
        if (!this.reconcileExtendedMarkers(view, group)) this.markChanged({ kind: 'delete' });
        return true;
      }
      return false;
    }
    if (!sel.isCollapsed) return false;

    var pos = caretOffsetInElement(delimiter, sel);
    if (e.key === 'Backspace') {
      if (pos > 0) {
        e.preventDefault();
        delimiter.textContent = txt.slice(0, pos - 1) + txt.slice(pos);
        this.placeCaretInSpan(delimiter, pos - 1);
        if (!this.reconcileExtendedMarkers(view, group)) this.markChanged({ kind: 'delete' });
        return true;
      }
      if (role === 'open') {
        var prevTxt = delimiter.previousSibling;
        if (prevTxt && prevTxt.nodeType === 3) {
          var cleanPrev = prevTxt.nodeValue.replace(/\u200b/g, '');
          if (cleanPrev.length > 0) {
            e.preventDefault();
            prevTxt.nodeValue = cleanPrev.slice(0, -1);
            this.placeCaretInSpan(delimiter, 0);
            this.markChanged({ kind: 'delete' });
            return true;
          }
        }
        return false;
      }
      if (role === 'close') {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, false);
        return true;
      }
    }
    if (e.key === 'Delete') {
      if (pos < txt.length) {
        e.preventDefault();
        delimiter.textContent = txt.slice(0, pos) + txt.slice(pos + 1);
        this.placeCaretInSpan(delimiter, pos);
        if (!this.reconcileExtendedMarkers(view, group)) this.markChanged({ kind: 'delete' });
        return true;
      }
      if (role === 'open') {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, true);
        return true;
      }
      if (role === 'close') {
        var nextTxt = delimiter.nextSibling;
        if (nextTxt && nextTxt.nodeType === 3) {
          var cleanNext = nextTxt.nodeValue.replace(/\u200b/g, '');
          if (cleanNext.length > 0) {
            e.preventDefault();
            nextTxt.nodeValue = cleanNext.slice(1);
            this.placeCaretInSpan(delimiter, txt.length);
            this.markChanged({ kind: 'delete' });
            return true;
          }
        }
        return false;
      }
    }
    if (!e.shiftKey && e.key === 'ArrowLeft') {
      if (role === 'open' && pos === 0) {
        var pSib = delimiter.previousSibling;
        if (pSib && pSib.nodeType === 3) {
          e.preventDefault();
          setCollapsedCaret(pSib, Math.max(0, pSib.nodeValue.length - 1));
          this.updateContext();
          return true;
        }
      } else if (role === 'close' && pos === 0) {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, false);
        return true;
      }
    }
    if (!e.shiftKey && e.key === 'ArrowRight') {
      if (role === 'open' && pos >= txt.length) {
        e.preventDefault();
        this.placeCaretInInlineOwner(owner, true);
        return true;
      } else if (role === 'close' && pos >= txt.length) {
        var nSib = delimiter.nextSibling;
        if (nSib && nSib.nodeType === 3) {
          e.preventDefault();
          var stepOff = nSib.nodeValue.charAt(0) === '\u200b' ? Math.min(nSib.nodeValue.length, 2) : Math.min(1, nSib.nodeValue.length);
          setCollapsedCaret(nSib, stepOff);
          this.updateContext();
          return true;
        }
      }
    }
    return false;
  };

  Editor.prototype.handleMarkdownLinkDelimiterKey = function (e, view, delimiter, linkEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var group = this.inlineMarkerGroupFor(linkEl);
    if (!group || group.kind) return false;
    var role = delimiter.getAttribute('data-mf-role');
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Enter') {
      e.preventDefault();
      if (role === 'open') {
        this.placeCaretInInlineOwner(linkEl, true);
      } else {
        var afterClose = group.spans.close ? group.spans.close.nextSibling : linkEl.nextSibling;
        if (afterClose && afterClose.nodeType === 3) {
          setCollapsedCaret(afterClose, afterClose.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        } else {
          var zwL = document.createTextNode('\u200b');
          var insRef = group.spans.close ? group.spans.close.nextSibling : linkEl.nextSibling;
          linkEl.parentNode.insertBefore(zwL, insRef);
          setCollapsedCaret(zwL, 1);
        }
        this.updateContext();
      }
      return true;
    }
    if (!sel.isCollapsed) return false;
    var pos = caretOffsetInElement(delimiter, sel);
    var afterOrder = ['sep', 'url', 'close'];
    var ai = afterOrder.indexOf(role);

    if ((role === 'open' || role === 'sep' || role === 'close') &&
        ((e.key === 'Backspace' && pos > 0) || (e.key === 'Delete' && pos < txt.length))) {
      e.preventDefault();
      var nextTxt = e.key === 'Backspace' ? (txt.slice(0, pos - 1) + txt.slice(pos)) : (txt.slice(0, pos) + txt.slice(pos + 1));
      delimiter.textContent = nextTxt;
      this.placeCaretInSpan(delimiter, e.key === 'Backspace' ? pos - 1 : pos);
      this.syncMarkerState();
      if (!this.reconcileInlineMarkers(view)) this.markChanged({ kind: 'delete' });
      return true;
    }
    if (!e.shiftKey && e.key === 'ArrowRight' && pos >= txt.length) {
      if (role === 'open') { e.preventDefault(); this.placeCaretInInlineOwner(linkEl, true); return true; }
      if (ai >= 0 && ai + 1 < afterOrder.length) {
        var nextSp = group.spans[afterOrder[ai + 1]];
        if (nextSp) { e.preventDefault(); this.placeCaretInSpan(nextSp, 0); return true; }
      }
      if (role === 'close') {
        var nSib = delimiter.nextSibling;
        if (nSib && nSib.nodeType === 3) {
          e.preventDefault();
          var offN = nSib.nodeValue.charAt(0) === '\u200b' ? Math.min(nSib.nodeValue.length, 2) : Math.min(1, nSib.nodeValue.length);
          setCollapsedCaret(nSib, offN);
          this.updateContext();
          return true;
        }
      }
    }
    if (!e.shiftKey && e.key === 'ArrowLeft' && pos === 0) {
      if (role === 'open') {
        var pSib = delimiter.previousSibling;
        if (pSib && pSib.nodeType === 3) {
          e.preventDefault();
          setCollapsedCaret(pSib, Math.max(0, pSib.nodeValue.length - 1));
          this.updateContext();
          return true;
        }
      }
      if (ai === 0) { e.preventDefault(); this.placeCaretInInlineOwner(linkEl, false); return true; }
      if (ai > 0) {
        var prevSp = group.spans[afterOrder[ai - 1]];
        if (prevSp) { e.preventDefault(); this.placeCaretInSpan(prevSp, cleanDelimiterVal(prevSp.textContent).length); return true; }
      }
    }
    return false;
  };

  Editor.prototype.handleInlineMathDelimiterKey = function (e, view, delimiter, mathEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var group = this.inlineMarkerGroupFor(mathEl);
    if (!group || group.kind) return false;
    var role = delimiter.getAttribute('data-mf-role');
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Enter') {
      e.preventDefault();
      if (role === 'open') {
        var pM = delimiter.previousSibling;
        if (pM && pM.nodeType === 3) setCollapsedCaret(pM, pM.nodeValue.length);
        else {
          var zwM0 = document.createTextNode('\u200b');
          delimiter.parentNode.insertBefore(zwM0, delimiter);
          setCollapsedCaret(zwM0, 0);
        }
      } else {
        var nM = delimiter.nextSibling;
        if (nM && nM.nodeType === 3) setCollapsedCaret(nM, nM.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        else {
          var zwM1 = document.createTextNode('\u200b');
          delimiter.parentNode.insertBefore(zwM1, nM);
          setCollapsedCaret(zwM1, 1);
        }
      }
      this.updateContext();
      return true;
    }
    if (!sel.isCollapsed) return false;
    var pos = caretOffsetInElement(delimiter, sel);
    if ((e.key === 'Backspace' && pos > 0) || (e.key === 'Delete' && pos < txt.length)) {
      e.preventDefault();
      var nextTxt = e.key === 'Backspace' ? (txt.slice(0, pos - 1) + txt.slice(pos)) : (txt.slice(0, pos) + txt.slice(pos + 1));
      delimiter.textContent = nextTxt;
      this.placeCaretInSpan(delimiter, e.key === 'Backspace' ? pos - 1 : pos);
      this.syncMarkerState();
      if (!this.reconcileInlineMarkers(view)) this.markChanged({ kind: 'delete' });
      return true;
    }
    if (!e.shiftKey && e.key === 'ArrowRight' && pos >= txt.length) {
      if (role === 'open' && group.spans.close) {
        e.preventDefault();
        this.placeCaretInSpan(group.spans.close, 0);
        return true;
      }
      if (role === 'close') {
        var afterM = delimiter.nextSibling;
        if (afterM && afterM.nodeType === 3) {
          e.preventDefault();
          setCollapsedCaret(afterM, afterM.nodeValue.charAt(0) === '\u200b' ? Math.min(afterM.nodeValue.length, 2) : Math.min(1, afterM.nodeValue.length));
          this.updateContext();
          return true;
        }
      }
    }
    if (!e.shiftKey && e.key === 'ArrowLeft' && pos === 0) {
      if (role === 'close' && group.spans.open) {
        e.preventDefault();
        this.placeCaretInSpan(group.spans.open, cleanDelimiterVal(group.spans.open.textContent).length);
        return true;
      }
      if (role === 'open') {
        var beforeM = delimiter.previousSibling;
        if (beforeM && beforeM.nodeType === 3) {
          e.preventDefault();
          setCollapsedCaret(beforeM, Math.max(0, beforeM.nodeValue.length - 1));
          this.updateContext();
          return true;
        }
      }
    }
    return false;
  };

  Editor.prototype.handleEntityDelimiterKey = function (e, view, delimiter, entityEl) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var txt = cleanDelimiterVal(delimiter.textContent);

    if (e.key === 'Enter') {
      e.preventDefault();
      var afterEnt = delimiter.nextSibling;
      if (afterEnt && afterEnt.nodeType === 3) {
        setCollapsedCaret(afterEnt, afterEnt.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
      } else {
        var zwEnt = document.createTextNode('\u200b');
        delimiter.parentNode.insertBefore(zwEnt, afterEnt);
        setCollapsedCaret(zwEnt, 1);
      }
      this.updateContext();
      return true;
    }

    if (!sel.isCollapsed) return false;
    var pos = caretOffsetInElement(delimiter, sel);

    if (e.key === 'Backspace' && pos === 0) {
      e.preventDefault();
      return this.deleteEntityNode(entityEl);
    }
    if (!e.shiftKey && e.key === 'ArrowLeft' && pos === 0) {
      e.preventDefault();
      if (entityEl.firstChild && entityEl.firstChild.nodeType === 3) {
        setCollapsedCaret(entityEl.firstChild, 0);
      } else {
        var preSibE = entityEl.previousSibling;
        if (preSibE && preSibE.nodeType === 3) setCollapsedCaret(preSibE, preSibE.nodeValue.length);
      }
      this.updateContext();
      return true;
    }
    if (!e.shiftKey && e.key === 'ArrowRight' && pos >= txt.length) {
      var nxSibE = delimiter.nextSibling;
      if (nxSibE && nxSibE.nodeType === 3) {
        e.preventDefault();
        var nextOff = nxSibE.nodeValue.charAt(0) === '\u200b' ? Math.min(nxSibE.nodeValue.length, 2) : Math.min(1, nxSibE.nodeValue.length);
        setCollapsedCaret(nxSibE, nextOff);
        this.updateContext();
        return true;
      }
    }
    return false;
  };

  Editor.prototype.handleExtendedDelimiterKey = function (e, view, delimiter, owner) {
    if (!owner) return false;
    if (isRawHtmlOwner(owner)) return this.handleRawHtmlDelimiterKey(e, view, delimiter, owner);
    if (isEscapeOwner(owner)) return this.handleEscapeDelimiterKey(e, view, delimiter, owner);
    if (isEntityOwner(owner)) return this.handleEntityDelimiterKey(e, view, delimiter, owner);
    if (isHeadingOwner(owner)) return this.handleHeadingDelimiterKey(e, view, delimiter, owner);
    if (isImageOwner(owner)) return this.handleImageDelimiterKey(e, view, delimiter, owner);
    if (isAngleAutolinkOwner(owner) || isRefLinkOwner(owner)) return this.handleAngleOrRefLinkDelimiterKey(e, view, delimiter, owner);
    if (owner.tagName === 'A' && !owner.closest('.mf-fnref')) return this.handleMarkdownLinkDelimiterKey(e, view, delimiter, owner);
    if (owner.classList && (owner.classList.contains('katex') || owner.classList.contains('mf-math') || owner.classList.contains('mf-math-inline'))) {
      return this.handleInlineMathDelimiterKey(e, view, delimiter, owner);
    }
    return false;
  };

  Editor.prototype.handleExtendedOwnerBoundaryKey = function (e, view, sel, anchor, anchorEl) {
    if (!sel || !sel.isCollapsed || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.shiftKey) return false;

    // 1. Caret inside a <span class="mf-escape">
    var inEscape = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-escape') : null;
    if (inEscape && view.contains(inEscape)) {
      var ePos = caretOffsetInElement(inEscape, sel);
      var eLen = cleanTextOnly(inEscape.textContent).length;
      if (ePos >= eLen) {
        if (e.key === 'Backspace') { e.preventDefault(); return this.deleteEscapeNode(inEscape); }
        if (e.key === 'ArrowLeft') {
          var eg = this.inlineMarkerGroupFor(inEscape);
          if (!eg) { this.updateContext(); eg = this.inlineMarkerGroupFor(inEscape); }
          if (eg && eg.spans.escape) { e.preventDefault(); return this.placeCaretInSpan(eg.spans.escape, 1); }
        }
      } else if (ePos === 0) {
        if (e.key === 'Backspace') { e.preventDefault(); return this.unescapeNode(inEscape, false); }
        if (e.key === 'Delete') { e.preventDefault(); return this.deleteEscapeNode(inEscape); }
        if (e.key === 'ArrowLeft') {
          var eg0 = this.inlineMarkerGroupFor(inEscape);
          if (!eg0) { this.updateContext(); eg0 = this.inlineMarkerGroupFor(inEscape); }
          if (eg0 && eg0.spans.escape) { e.preventDefault(); return this.placeCaretInSpan(eg0.spans.escape, 0); }
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          var nxE = inEscape.nextSibling;
          if (nxE && nxE.nodeType === 3) setCollapsedCaret(nxE, nxE.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
          else if (inEscape.firstChild) setCollapsedCaret(inEscape.firstChild, eLen);
          this.updateContext();
          return true;
        }
      }
      return false;
    }

    // 1b. Caret inside a <span class="mf-entity"> (non-zw)
    var inEntity = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-entity') : null;
    if (inEntity && isEntityOwner(inEntity) && view.contains(inEntity)) {
      var entPos = caretOffsetInElement(inEntity, sel);
      var entLen = (inEntity.textContent || '').replace(/\u200b/g, '').length;
      if (entPos >= entLen) {
        if (e.key === 'Backspace') { e.preventDefault(); return this.deleteEntityNode(inEntity); }
        if (e.key === 'ArrowRight') {
          var entGrpR = this.inlineMarkerGroupFor(inEntity);
          if (!entGrpR) { this.updateContext(); entGrpR = this.inlineMarkerGroupFor(inEntity); }
          if (entGrpR && entGrpR.spans.entity) { e.preventDefault(); return this.placeCaretInSpan(entGrpR.spans.entity, 1); }
        }
      } else if (entPos === 0) {
        if (e.key === 'Delete') { e.preventDefault(); return this.deleteEntityNode(inEntity); }
        if (e.key === 'ArrowLeft') {
          var preEnt = inEntity.previousSibling;
          if (preEnt && preEnt.nodeType === 3) {
            e.preventDefault();
            setCollapsedCaret(preEnt, Math.max(0, preEnt.nodeValue.length - 1));
            this.updateContext();
            return true;
          }
        }
      }
      return false;
    }

    // 2. Caret at start of heading body text + ArrowLeft -> step INTO muted '### ' heading delimiter!
    var inHeading = anchorEl && anchorEl.closest ? anchorEl.closest('h1,h2,h3,h4,h5,h6') : null;
    if (inHeading && view.contains(inHeading) && !anchorEl.closest('.mf-delimiter') && e.key === 'ArrowLeft') {
      var rH = document.createRange();
      rH.selectNodeContents(inHeading);
      rH.setEnd(anchor, sel.anchorOffset);
      var hFrag = rH.cloneContents();
      hFrag.querySelectorAll('.mf-delimiter').forEach(function (d) { d.remove(); });
      if (cleanBoundary(hFrag.textContent).length === 0) {
        var hg = this.inlineMarkerGroupFor(inHeading);
        if (!hg) { this.updateContext(); hg = this.inlineMarkerGroupFor(inHeading); }
        if (hg && hg.spans.heading && hg.spans.heading.isConnected) {
          var hLen = cleanDelimiterVal(hg.spans.heading.textContent).length;
          e.preventDefault();
          return this.placeCaretInSpan(hg.spans.heading, Math.max(0, hLen - 1));
        }
      }
    }

    // 2b. Caret inside a [data-mf-raw-open] paired HTML element at its start/end edges
    var curRaw = anchorEl;
    var insideRawOwner = null;
    while (curRaw && curRaw !== view) {
      if (isRawHtmlOwner(curRaw)) { insideRawOwner = curRaw; break; }
      curRaw = curRaw.parentElement;
    }
    if (insideRawOwner && !anchorEl.closest('.mf-delimiter')) {
      var rRawB = document.createRange(); rRawB.selectNodeContents(insideRawOwner); rRawB.setEnd(anchor, sel.anchorOffset);
      var rawBeforeLen = H.fragmentVisibleText(rRawB.cloneContents()).length;
      var rRawA = document.createRange(); rRawA.selectNodeContents(insideRawOwner); rRawA.setStart(anchor, sel.anchorOffset);
      var rawAfterLen = H.fragmentVisibleText(rRawA.cloneContents()).length;

      if (rawBeforeLen === 0 && (e.key === 'Backspace' || e.key === 'ArrowLeft')) {
        var rGrpL = this.inlineMarkerGroupFor(insideRawOwner);
        if (!rGrpL) { this.updateContext(); rGrpL = this.inlineMarkerGroupFor(insideRawOwner); }
        var rOpenSp = rGrpL && rGrpL.spans.open && rGrpL.spans.open.isConnected ? rGrpL.spans.open : null;
        var rOpenVal = rOpenSp ? cleanDelimiterVal(rOpenSp.textContent) : (insideRawOwner.getAttribute('data-mf-raw-open') || '');
        if (e.key === 'Backspace' && rOpenVal.length > 0 && rOpenSp) {
          e.preventDefault();
          rOpenSp.textContent = rOpenVal.slice(0, -1);
          this.placeCaretInSpan(rOpenSp, rOpenVal.length - 1);
          this.reconcileExtendedMarkers(view, rGrpL);
          return true;
        }
        if (e.key === 'ArrowLeft' && rOpenSp && rOpenVal.length > 0) {
          e.preventDefault();
          return this.placeCaretInSpan(rOpenSp, Math.max(0, rOpenVal.length - 1));
        }
      }
      if (rawAfterLen === 0 && (e.key === 'Delete' || e.key === 'ArrowRight')) {
        var rGrpR = this.inlineMarkerGroupFor(insideRawOwner);
        if (!rGrpR) { this.updateContext(); rGrpR = this.inlineMarkerGroupFor(insideRawOwner); }
        var rCloseSp = rGrpR && rGrpR.spans.close && rGrpR.spans.close.isConnected ? rGrpR.spans.close : null;
        var rCloseVal = rCloseSp ? cleanDelimiterVal(rCloseSp.textContent) : ('</' + insideRawOwner.tagName.toLowerCase() + '>');
        if (e.key === 'Delete' && rCloseVal.length > 0 && rCloseSp) {
          e.preventDefault();
          rCloseSp.textContent = rCloseVal.slice(1);
          this.placeCaretInSpan(rCloseSp, 0);
          this.reconcileExtendedMarkers(view, rGrpR);
          return true;
        }
        if (e.key === 'ArrowRight' && rCloseSp && rCloseVal.length > 0) {
          e.preventDefault();
          return this.placeCaretInSpan(rCloseSp, Math.min(1, rCloseVal.length));
        }
      }
    }

    // 3. Caret right outside a <span class="mf-escape"> or [data-mf-raw-open] (or their delimiters)
    var prevAdj = null, nextAdj = null;
    if (anchor && anchor.nodeType === 3) {
      var bTxt = anchor.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '');
      var aTxt = anchor.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '');
      if (bTxt === '') {
        prevAdj = anchor.previousSibling;
        while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      }
      if (aTxt === '') {
        nextAdj = anchor.nextSibling;
        while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
      }
    } else if (anchor && anchor.nodeType === 1 && !anchor.classList.contains('mf-delimiter')) {
      prevAdj = anchor.childNodes[sel.anchorOffset - 1] || null;
      while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      nextAdj = anchor.childNodes[sel.anchorOffset] || null;
      while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
    }

    if (prevAdj && isEscapeOwner(prevAdj)) {
      if (e.key === 'Backspace') { e.preventDefault(); return this.deleteEscapeNode(prevAdj); }
      if (e.key === 'ArrowLeft') {
        var pg = this.inlineMarkerGroupFor(prevAdj);
        if (!pg) { this.updateContext(); pg = this.inlineMarkerGroupFor(prevAdj); }
        if (pg && pg.spans.escape) { e.preventDefault(); return this.placeCaretInSpan(pg.spans.escape, 1); }
      }
    }

    if (prevAdj && (isEntityOwner(prevAdj) || (prevAdj.nodeType === 1 && prevAdj.classList.contains('mf-delimiter-entity')))) {
      var prevEnt = isEntityOwner(prevAdj) ? prevAdj : null;
      var prevEntDelim = null;
      if (!prevEnt) {
        var peId = prevAdj.getAttribute('data-mf-for');
        prevEnt = peId ? view.querySelector('.mf-entity[data-mf-inline-id="' + peId + '"]') : null;
        prevEntDelim = prevAdj;
      }
      if (prevEnt) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          if (prevEntDelim) {
            var peTxt = cleanDelimiterVal(prevEntDelim.textContent);
            prevEntDelim.textContent = peTxt.slice(0, -1);
            this.placeCaretInSpan(prevEntDelim, Math.max(0, peTxt.length - 1));
            this.reconcileExtendedMarkers(view, this.inlineMarkerGroupFor(prevEnt));
            return true;
          }
          return this.deleteEntityNode(prevEnt);
        }
        if (e.key === 'ArrowLeft') {
          var peg = this.inlineMarkerGroupFor(prevEnt);
          if (!peg) { this.updateContext(); peg = this.inlineMarkerGroupFor(prevEnt); }
          if (peg && peg.spans.entity) {
            e.preventDefault();
            var peLen = cleanDelimiterVal(peg.spans.entity.textContent).length;
            return this.placeCaretInSpan(peg.spans.entity, Math.max(0, peLen - 1));
          }
        }
      }
    }

    if (prevAdj && prevAdj.nodeType === 1 && (e.key === 'Backspace' || e.key === 'ArrowLeft')) {
      var prevRawOwner = null, prevRawClose = null;
      if (prevAdj.classList.contains('mf-delimiter-close')) {
        var prId = prevAdj.getAttribute('data-mf-for');
        var prCand = prId ? view.querySelector('[data-mf-inline-id="' + prId + '"]') : null;
        if (isRawHtmlOwner(prCand)) { prevRawOwner = prCand; prevRawClose = prevAdj; }
      } else if (isRawHtmlOwner(prevAdj)) {
        prevRawOwner = prevAdj;
        var prg = this.inlineMarkerGroupFor(prevRawOwner);
        if (!prg) { this.updateContext(); prg = this.inlineMarkerGroupFor(prevRawOwner); }
        prevRawClose = prg && prg.spans.close && prg.spans.close.isConnected ? prg.spans.close : null;
      }
      if (prevRawOwner && prevRawClose) {
        var prTxt = cleanDelimiterVal(prevRawClose.textContent);
        if (e.key === 'Backspace' && prTxt.length > 0) {
          e.preventDefault();
          prevRawClose.textContent = prTxt.slice(0, -1);
          this.placeCaretInSpan(prevRawClose, prTxt.length - 1);
          this.reconcileExtendedMarkers(view, this.inlineMarkerGroupFor(prevRawOwner));
          return true;
        }
        if (e.key === 'ArrowLeft' && prTxt.length > 0) {
          e.preventDefault();
          return this.placeCaretInSpan(prevRawClose, Math.max(0, prTxt.length - 1));
        }
      }
    }

    if (nextAdj) {
      var nextEsc = null;
      var nextIsRevealedDelim = false;
      if (isEscapeOwner(nextAdj)) nextEsc = nextAdj;
      else if (nextAdj.nodeType === 1 && nextAdj.classList.contains('mf-delimiter-escape')) {
        var nid = nextAdj.getAttribute('data-mf-for');
        nextEsc = nid ? view.querySelector('.mf-escape[data-mf-inline-id="' + nid + '"]') : null;
        nextIsRevealedDelim = !!nextEsc;
      }
      if (nextEsc) {
        if (e.key === 'Delete') {
          e.preventDefault();
          return nextIsRevealedDelim ? this.unescapeNode(nextEsc, false) : this.deleteEscapeNode(nextEsc);
        }
        if (e.key === 'ArrowRight') {
          var ng = this.inlineMarkerGroupFor(nextEsc);
          if (!ng) { this.updateContext(); ng = this.inlineMarkerGroupFor(nextEsc); }
          if (ng && ng.spans.escape) { e.preventDefault(); return this.placeCaretInSpan(ng.spans.escape, 1); }
        }
      }
      if (nextAdj && isEntityOwner(nextAdj)) {
        if (e.key === 'Delete') { e.preventDefault(); return this.deleteEntityNode(nextAdj); }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (nextAdj.firstChild && nextAdj.firstChild.nodeType === 3) {
            setCollapsedCaret(nextAdj.firstChild, nextAdj.firstChild.nodeValue.length);
          }
          this.updateContext();
          return true;
        }
      }
      if (nextAdj.nodeType === 1 && (e.key === 'Delete' || e.key === 'ArrowRight')) {
        var nextRawOwner = null, nextRawOpen = null;
        if (nextAdj.classList.contains('mf-delimiter-open')) {
          var nrId = nextAdj.getAttribute('data-mf-for');
          var nrCand = nrId ? view.querySelector('[data-mf-inline-id="' + nrId + '"]') : null;
          if (isRawHtmlOwner(nrCand)) { nextRawOwner = nrCand; nextRawOpen = nextAdj; }
        } else if (isRawHtmlOwner(nextAdj)) {
          nextRawOwner = nextAdj;
          var nrg = this.inlineMarkerGroupFor(nextRawOwner);
          if (!nrg) { this.updateContext(); nrg = this.inlineMarkerGroupFor(nextRawOwner); }
          nextRawOpen = nrg && nrg.spans.open && nrg.spans.open.isConnected ? nrg.spans.open : null;
        }
        if (nextRawOwner && nextRawOpen) {
          var nrTxt = cleanDelimiterVal(nextRawOpen.textContent);
          if (e.key === 'Delete' && nrTxt.length > 0) {
            e.preventDefault();
            nextRawOpen.textContent = nrTxt.slice(1);
            this.placeCaretInSpan(nextRawOpen, 0);
            this.reconcileExtendedMarkers(view, this.inlineMarkerGroupFor(nextRawOwner));
            return true;
          }
          if (e.key === 'ArrowRight' && nrTxt.length > 0) {
            e.preventDefault();
            return this.placeCaretInSpan(nextRawOpen, Math.min(1, nrTxt.length));
          }
        }
      }
    }

    return false;
  };

  Editor.prototype.repairRawDelimSpans = function (root) {
    return repairRawDelimSpans(root);
  };

  /* ====================================================================== *
   * In-Place Rich HTML Comment Editing (.mf-comment)
   * ====================================================================== */
  function commentAriaLabel(body) {
    var s = String(body || '');
    if (s.trim() === '') return '空 HTML 注释，点击展开';
    var lines = s.split('\n').length;
    return lines > 1 ? ('HTML 注释（' + lines + ' 行），点击展开') : 'HTML 注释，点击展开';
  }

  function makeCommentToggle() {
    var tog = document.createElement('span');
    tog.className = 'mf-comment-toggle';
    tog.contentEditable = 'false';
    tog.setAttribute('role', 'button');
    tog.setAttribute('aria-label', '收起 HTML 注释');
    return tog;
  }

  function commentPreviewSnippet(body) {
    var s = String(body || '');
    if (s.trim() === '') return '';
    var multiLine = s.indexOf('\n') >= 0;
    var firstLine = '';
    var parts = s.split('\n');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].trim() !== '') { firstLine = parts[i].replace(/\s+/g, ' ').trim(); break; }
    }
    var units = 0, cut = 0;
    for (var j = 0; j < firstLine.length; j++) {
      units += firstLine.charCodeAt(j) > 0x2e7f ? 2 : 1;
      if (units > 12) break;
      cut = j + 1;
    }
    var truncated = cut < firstLine.length || multiLine;
    var head = firstLine.slice(0, cut).replace(/\s+$/, '');
    return head + (truncated ? '…' : '');
  }

  function syncCommentMeta(c, bodyText) {
    if (!c) return;
    var body = bodyText != null ? String(bodyText) : '';
    var isEmpty = body.trim() === '';
    if (isEmpty) {
      c.setAttribute('data-mf-comment-empty', '1');
      c.removeAttribute('data-mf-comment-lines');
      c.removeAttribute('data-mf-preview');
    } else {
      c.removeAttribute('data-mf-comment-empty');
      var lines = body.split('\n').length;
      if (lines > 1) c.setAttribute('data-mf-comment-lines', String(lines));
      else c.removeAttribute('data-mf-comment-lines');
      c.setAttribute('data-mf-preview', commentPreviewSnippet(body));
    }
    c.removeAttribute('title');
    c.setAttribute('aria-label', commentAriaLabel(body));
  }

  function commentFullText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return (node.nodeValue || '').replace(/\u200b/g, '');
    if (node.nodeType !== 1 && node.nodeType !== 11) return '';
    if (node.nodeType === 1 && node.classList && node.classList.contains('mf-comment-toggle')) return '';
    if (node.nodeType === 1 && node.tagName === 'BR') return '\n';
    var out = '';
    for (var i = 0; i < node.childNodes.length; i++) out += commentFullText(node.childNodes[i]);
    return out;
  }

  function commentCaretOffset(root, point) {
    if (!root || !point || !point.anchorNode || !root.contains(point.anchorNode)) return -1;
    var r = document.createRange();
    r.selectNodeContents(root);
    try { r.setEnd(point.anchorNode, point.anchorOffset); } catch (_) { return -1; }
    return commentFullText(r.cloneContents()).length;
  }

  function placeCaretAtCommentTextOffset(nodes, targetOff) {
    var rem = Math.max(0, targetOff);
    var lastText = null;
    for (var i = 0; i < nodes.length; i++) {
      var nd = nodes[i];
      if (!nd || !nd.isConnected) continue;
      var tNode = nd.nodeType === 3 ? nd : (nd.firstChild && nd.firstChild.nodeType === 3 ? nd.firstChild : null);
      if (tNode) {
        var len = tNode.nodeValue.length;
        if (rem <= len) { setCollapsedCaret(tNode, rem); return true; }
        rem -= len;
        lastText = tNode;
      } else if (nd.nodeType === 1 && rem === 0) {
        setCollapsedCaret(nd, 0);
        return true;
      }
    }
    if (lastText) { setCollapsedCaret(lastText, lastText.nodeValue.length); return true; }
    return false;
  }

  function isOnlyMeaningfulChild(container, target) {
    if (!container) return false;
    for (var ch = container.firstChild; ch; ch = ch.nextSibling) {
      if (ch === target) continue;
      if (ch.nodeType === 3) {
        if (ch.nodeValue.replace(/[\u200b \t]/g, '') !== '') return false;
      } else if (ch.nodeType === 1) {
        if (ch.tagName === 'BR' && !ch.nextSibling) continue;
        if (ch.classList && (ch.classList.contains('mf-quote-marker') || ch.classList.contains('mf-delimiter'))) continue;
        return false;
      }
    }
    return true;
  }

  function makeCommentPart(cls, text) {
    var sp = document.createElement('span');
    sp.className = cls;
    if (text) sp.textContent = text;
    return sp;
  }

  function isCanonicalCommentEl(c, openTxt, bodyTxt, closeTxt) {
    var expanded = c.classList.contains('mf-comment-expanded');
    var expectedLen = expanded ? 4 : 3;
    if (c.childNodes.length !== expectedLen) return false;
    var o = c.childNodes[0], b = c.childNodes[1];
    var cl = expanded ? c.childNodes[3] : c.childNodes[2];
    if (expanded) {
      var tog = c.childNodes[2];
      if (!tog || tog.nodeType !== 1 || !tog.classList.contains('mf-comment-toggle')) return false;
    }
    if (o.nodeType !== 1 || !o.classList.contains('mf-comment-open') || o.childNodes.length !== 1 || o.firstChild.nodeType !== 3 || o.firstChild.nodeValue !== openTxt) return false;
    if (cl.nodeType !== 1 || !cl.classList.contains('mf-comment-close') || cl.childNodes.length !== 1 || cl.firstChild.nodeType !== 3 || cl.firstChild.nodeValue !== closeTxt) return false;
    if (b.nodeType !== 1 || !b.classList.contains('mf-comment-body')) return false;
    if (bodyTxt === '') return b.childNodes.length === 0;
    return b.childNodes.length === 1 && b.firstChild.nodeType === 3 && b.firstChild.nodeValue === bodyTxt;
  }

  function buildUnwrappedCommentNodes(full) {
    var nodes = [];
    var cAt = full.indexOf('<!--');
    if (cAt >= 0) {
      if (cAt > 0) nodes.push(document.createTextNode(full.slice(0, cAt)));
      nodes.push(makeRawDelim('<!--'));
      if (cAt + 4 < full.length) nodes.push(document.createTextNode(full.slice(cAt + 4)));
      return nodes;
    }
    var ltAt = full.indexOf('<');
    if (ltAt >= 0) {
      if (ltAt > 0) nodes.push(document.createTextNode(full.slice(0, ltAt)));
      nodes.push(makeRawDelim('<'));
      if (ltAt + 1 < full.length) nodes.push(document.createTextNode(full.slice(ltAt + 1)));
      return nodes;
    }
    if (full) nodes.push(document.createTextNode(full));
    return nodes;
  }

  Editor.prototype.reconcileComments = function (root) {
    var result = { mutated: false, spilled: false, unwrapped: false };
    if (!root) return result;
    var sel = global.getSelection();
    var comments = root.querySelectorAll('.mf-comment');

    for (var i = 0; i < comments.length; i++) {
      var c = comments[i];
      if (!c.isConnected) continue;
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && c.contains(sel.anchorNode));
      var absOff = caretInside ? commentCaretOffset(c, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var full = commentFullText(c);

      if (!full) {
        var prevS = c.previousSibling, nextS = c.nextSibling;
        c.remove();
        if (caretInside) {
          if (prevS && prevS.nodeType === 3) setCollapsedCaret(prevS, prevS.nodeValue.length);
          else if (nextS && nextS.nodeType === 3) setCollapsedCaret(nextS, 0);
        }
        result.mutated = true;
        continue;
      }

      var m = /^([\s\S]*?)(<!--)([\s\S]*?)(-->)([\s\S]*)$/.exec(full);
      var degenerate = null;
      if (!m) degenerate = /^([\s\S]*?)(<!-?)(-->)([\s\S]*)$/.exec(full);

      if (m || degenerate) {
        var prefix = m ? m[1] : degenerate[1];
        var openTxt = m ? m[2] : degenerate[2];
        var bodyTxt = m ? m[3] : '';
        var closeTxt = m ? m[4] : degenerate[3];
        var suffix = m ? m[5] : degenerate[4];

        if (!prefix && !suffix && isCanonicalCommentEl(c, openTxt, bodyTxt, closeTxt)) {
          syncCommentMeta(c, bodyTxt);
          continue;
        }

        var parent = c.parentNode;
        var pNode = null, sNode = null;
        if (prefix) {
          pNode = document.createTextNode(prefix);
          parent.insertBefore(pNode, c);
          result.spilled = true;
        }
        var wasExpanded = c.classList.contains('mf-comment-expanded');
        c.textContent = '';
        var openEl = makeCommentPart('mf-comment-delim mf-comment-open', openTxt);
        var bodyEl = makeCommentPart('mf-comment-body', bodyTxt);
        var closeEl = makeCommentPart('mf-comment-delim mf-comment-close', closeTxt);
        c.appendChild(openEl);
        c.appendChild(bodyEl);
        if (wasExpanded) c.appendChild(makeCommentToggle());
        c.appendChild(closeEl);
        syncCommentMeta(c, bodyTxt);
        if (wasExpanded) c.removeAttribute('contenteditable');
        else c.contentEditable = 'false';
        if (suffix) {
          sNode = document.createTextNode(suffix);
          parent.insertBefore(sNode, c.nextSibling);
          result.spilled = true;
        }
        if (caretInside && absOff >= 0) {
          var pLen = prefix.length;
          var oEnd = pLen + openTxt.length;
          var bEnd = oEnd + bodyTxt.length;
          var clEnd = bEnd + closeTxt.length;
          if (pNode && absOff <= pLen) {
            setCollapsedCaret(pNode, absOff);
          } else if (sNode && absOff > clEnd) {
            setCollapsedCaret(sNode, Math.min(sNode.nodeValue.length, absOff - clEnd));
          } else if (absOff <= oEnd) {
            setCollapsedCaret(openEl.firstChild, Math.max(0, absOff - pLen));
          } else if (absOff <= bEnd) {
            if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, Math.max(0, absOff - oEnd));
            else setCollapsedCaret(bodyEl, 0);
          } else {
            setCollapsedCaret(closeEl.firstChild, Math.min(closeTxt.length, Math.max(0, absOff - bEnd)));
          }
        }
        result.mutated = true;
      } else {
        // Broken delimiter (`<!--` or `-->` edited/deleted): unwrap immediately to muted .mf-raw-delim + dark text.
        var unwrappedNodes = buildUnwrappedCommentNodes(full);
        var frag = document.createDocumentFragment();
        for (var u = 0; u < unwrappedNodes.length; u++) frag.appendChild(unwrappedNodes[u]);
        c.parentNode.replaceChild(frag, c);
        if (caretInside && absOff >= 0) placeCaretAtCommentTextOffset(unwrappedNodes, absOff);
        result.mutated = true;
        result.unwrapped = true;
      }
    }

    // Clean up any orphaned .mf-comment-delim / .mf-comment-body left after partial range deletion.
    var orphans = root.querySelectorAll('.mf-comment-delim, .mf-comment-body');
    for (var k = 0; k < orphans.length; k++) {
      var orph = orphans[k];
      if (!orph.isConnected || orph.closest('.mf-comment')) continue;
      var oCaret = !!(sel && sel.rangeCount && sel.isCollapsed && orph.contains(sel.anchorNode));
      var oOff = oCaret ? commentCaretOffset(orph, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var oFull = commentFullText(orph);
      var oNodes = buildUnwrappedCommentNodes(oFull);
      var oFrag = document.createDocumentFragment();
      for (var oj = 0; oj < oNodes.length; oj++) oFrag.appendChild(oNodes[oj]);
      orph.parentNode.replaceChild(oFrag, orph);
      if (oCaret && oOff >= 0) placeCaretAtCommentTextOffset(oNodes, oOff);
      result.mutated = true;
      result.unwrapped = true;
    }

    return result;
  };

  Editor.prototype.handleCommentEnter = function (e, view, sel, anchorEl) {
    if (!sel || !sel.rangeCount) return false;
    var comment = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-comment') : null;
    if (!comment || !view.contains(comment)) return false;
    var range = sel.getRangeAt(0);
    if (!comment.contains(range.startContainer) || !comment.contains(range.endContainer)) return false;

    var openEl = comment.querySelector(':scope > .mf-comment-open');
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    var closeEl = comment.querySelector(':scope > .mf-comment-close');
    var full = commentFullText(comment);
    var absStart = commentCaretOffset(comment, { anchorNode: range.startContainer, anchorOffset: range.startOffset });
    var absEnd = range.collapsed ? absStart : commentCaretOffset(comment, { anchorNode: range.endContainer, anchorOffset: range.endOffset });
    if (absStart < 0 || absEnd < 0) return false;
    var openLen = openEl ? cleanTextOnly(openEl.textContent).length : 4;
    var closeLen = closeEl ? cleanTextOnly(closeEl.textContent).length : 3;
    var bodyEnd = Math.max(openLen, full.length - closeLen);

    // Offset 0 before `<!--`: move range before .mf-comment so normal Enter inserts a Level-1 paragraph above.
    if (range.collapsed && absStart === 0) {
      var rBefore = document.createRange();
      rBefore.setStartBefore(comment);
      rBefore.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rBefore);
      return false;
    }
    // Tail after `-->`: move range after .mf-comment so normal Enter opens/splits into a Level-1 paragraph below.
    if (range.collapsed && absStart >= full.length) {
      var rAfter = document.createRange();
      rAfter.setStartAfter(comment);
      rAfter.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rAfter);
      return false;
    }
    // Strictly inside `<!--` or `-->` delimiter token: do not tear delimiter with Enter.
    if (range.collapsed && ((absStart > 0 && absStart < openLen) || (absStart > bodyEnd && absStart < full.length))) {
      e.preventDefault();
      return true;
    }

    // Inside `.mf-comment-body` (or at `<!--|` / `|-->`): insert literal `\n` inside the comment.
    e.preventDefault();
    if (comment.closest('h1,h2,h3,h4,h5,h6,td,th')) return true;
    if (!bodyEl) return true;

    var bStart = Math.max(0, absStart - openLen);
    var bEnd = Math.max(bStart, Math.min(bodyEnd - openLen, absEnd - openLen));
    var bodyText = commentFullText(bodyEl);
    var hostP = comment.parentElement;
    var isStandalone = !!(hostP && hostP.tagName === 'P' && hostP.parentElement === view &&
      !comment.closest('blockquote,li') && isOnlyMeaningfulChild(hostP, comment));

    var nextBody = bodyText.slice(0, bStart) + '\n' + bodyText.slice(bEnd);
    if (!isStandalone && /\n[ \t]*\n/.test(nextBody)) {
      return true;
    }

    bodyEl.textContent = nextBody;
    syncCommentMeta(comment, nextBody);
    if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, bStart + 1);
    else setCollapsedCaret(bodyEl, 0);
    this.markChanged(STRUCTURAL_HISTORY);
    this.keepTypewriterScroll();
    return true;
  };

  Editor.prototype.prepareComments = function (root) {
    if (!root || !root.querySelectorAll) return;
    var comments = root.querySelectorAll('.mf-comment');
    for (var i = 0; i < comments.length; i++) {
      var c = comments[i];
      var bodyEl = c.querySelector(':scope > .mf-comment-body');
      syncCommentMeta(c, bodyEl ? commentFullText(bodyEl) : '');
      if (c.classList.contains('mf-comment-expanded')) {
        c.removeAttribute('contenteditable');
        var closeChild = c.querySelector(':scope > .mf-comment-close');
        var existTog = c.querySelector(':scope > .mf-comment-toggle');
        if (!existTog) c.insertBefore(makeCommentToggle(), closeChild);
        else if (existTog.nextSibling !== closeChild) c.insertBefore(existTog, closeChild);
      } else {
        var tog = c.querySelector(':scope > .mf-comment-toggle');
        if (tog) tog.remove();
        c.contentEditable = 'false';
      }
    }
  };

  Editor.prototype.expandComment = function (comment, opts) {
    if (!comment || !comment.isConnected || !comment.classList.contains('mf-comment')) return false;
    opts = opts || {};
    if (this.hideCommentTip) this.hideCommentTip();
    var view = comment.closest('.mf-view');
    comment.classList.add('mf-comment-expanded');
    comment.removeAttribute('data-mf-find-expanded');
    comment.removeAttribute('contenteditable');
    var closeExpandEl = comment.querySelector(':scope > .mf-comment-close');
    var existExpandTog = comment.querySelector(':scope > .mf-comment-toggle');
    if (!existExpandTog) comment.insertBefore(makeCommentToggle(), closeExpandEl);
    else if (existExpandTog.nextSibling !== closeExpandEl) comment.insertBefore(existExpandTog, closeExpandEl);
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    syncCommentMeta(comment, bodyEl ? commentFullText(bodyEl) : '');
    if (opts.focus !== false && view) {
      try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
      if (!opts.preserveSelection) {
        if (bodyEl) {
          if (bodyEl.firstChild && bodyEl.firstChild.nodeType === 3) {
            setCollapsedCaret(bodyEl.firstChild, opts.atStart ? 0 : bodyEl.firstChild.nodeValue.length);
          } else {
            setCollapsedCaret(bodyEl, 0);
          }
        } else {
          setCollapsedCaret(comment, comment.childNodes.length);
        }
      }
    }
    if (!opts.silent) {
      var idx = view ? this.blockIndexFrom(view) : -1;
      if (idx >= 0) this.viewport.invalidate(idx);
      if (opts.focus !== false) this.updateContext();
    }
    return true;
  };

  Editor.prototype.collapseComment = function (comment, opts) {
    if (!comment || !comment.isConnected || !comment.classList.contains('mf-comment')) return false;
    opts = opts || {};
    if (this.hideCommentTip) this.hideCommentTip();
    var view = comment.closest('.mf-view');
    var bodyEl = comment.querySelector(':scope > .mf-comment-body');
    syncCommentMeta(comment, bodyEl ? commentFullText(bodyEl) : '');
    var tog = comment.querySelector(':scope > .mf-comment-toggle');
    if (tog) tog.remove();
    comment.classList.remove('mf-comment-expanded');
    comment.removeAttribute('data-mf-find-expanded');
    comment.contentEditable = 'false';
    if (opts.placeCaretAfter && comment.parentNode) {
      if (view) {
        try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
      }
      var nextSib = comment.nextSibling;
      if (nextSib && nextSib.nodeType === 3) {
        setCollapsedCaret(nextSib, nextSib.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
      } else {
        var zw = document.createTextNode('\u200b');
        comment.parentNode.insertBefore(zw, nextSib);
        setCollapsedCaret(zw, 1);
      }
    }
    if (!opts.silent) {
      var idx = view ? this.blockIndexFrom(view) : -1;
      if (idx >= 0) this.viewport.invalidate(idx);
      if (opts.placeCaretAfter) this.updateContext();
    }
    return true;
  };

  Editor.prototype.collapseAllComments = function (root) {
    if (!root || !root.querySelectorAll) return false;
    var expanded = root.querySelectorAll('.mf-comment.mf-comment-expanded');
    if (!expanded.length) return false;
    for (var i = 0; i < expanded.length; i++) {
      this.collapseComment(expanded[i], { preserveSelection: true, silent: true });
    }
    return true;
  };

  Editor.prototype.syncExpandedComments = function (view, sel) {
    if (!view) return false;
    var expanded = view.querySelectorAll('.mf-comment.mf-comment-expanded');
    if (!expanded.length) return false;
    if (this.mouseSelecting && sel && !sel.isCollapsed) return false;
    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var changed = false;
    for (var i = 0; i < expanded.length; i++) {
      var c = expanded[i];
      if (!c.isConnected) continue;
      var keep = false;
      if (range) {
        if (c.contains(range.startContainer) || c.contains(range.endContainer)) {
          keep = true;
        } else if (!range.collapsed) {
          try { if (range.intersectsNode(c)) keep = true; } catch (_) {}
        }
      }
      if (!keep) {
        this.collapseComment(c, { preserveSelection: true, silent: true });
        changed = true;
      }
    }
    return changed;
  };

  Editor.prototype.handleCommentBoundaryKey = function (e, view, sel, anchor, anchorEl) {
    if (!sel || !sel.isCollapsed || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return false;
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && e.shiftKey) return false;

    // 1. Inside .mf-comment: Backspace/Delete/Arrow keys glide smoothly over the internal `.mf-comment-toggle`
    //    between `.mf-comment-body` and `.mf-comment-close`, and break delimiters at body boundaries.
    var inComment = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-comment') : null;
    if (inComment && view.contains(inComment)) {
      var openEl = inComment.querySelector(':scope > .mf-comment-open');
      var bodyEl = inComment.querySelector(':scope > .mf-comment-body');
      var closeEl = inComment.querySelector(':scope > .mf-comment-close');
      var abs = commentCaretOffset(inComment, { anchorNode: anchor, anchorOffset: sel.anchorOffset });
      var full = commentFullText(inComment);
      var openLen = openEl ? cleanTextOnly(openEl.textContent).length : 4;
      var closeLen = closeEl ? cleanTextOnly(closeEl.textContent).length : 3;
      var bodyEnd = Math.max(openLen, full.length - closeLen);

      if (e.key === 'ArrowRight') {
        if (bodyEl && bodyEl.contains(anchor) && abs === bodyEnd && closeEl && closeEl.firstChild) {
          e.preventDefault();
          setCollapsedCaret(closeEl.firstChild, 0);
          return true;
        }
        if (abs >= full.length && inComment.parentNode) {
          e.preventDefault();
          var nextSib = inComment.nextSibling;
          if (nextSib && nextSib.nodeType === 3) {
            setCollapsedCaret(nextSib, nextSib.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
          } else {
            var zwR = document.createTextNode('\u200b');
            inComment.parentNode.insertBefore(zwR, nextSib);
            setCollapsedCaret(zwR, 1);
          }
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'ArrowLeft') {
        if (closeEl && closeEl.contains(anchor) && abs === bodyEnd) {
          e.preventDefault();
          if (bodyEl && bodyEl.firstChild && bodyEl.firstChild.nodeType === 3) {
            setCollapsedCaret(bodyEl.firstChild, bodyEl.firstChild.nodeValue.length);
          } else if (bodyEl) {
            setCollapsedCaret(bodyEl, 0);
          } else if (openEl && openEl.firstChild) {
            setCollapsedCaret(openEl.firstChild, openEl.firstChild.nodeValue.length);
          }
          return true;
        }
        return false;
      }
      if (e.key === 'Delete' && abs >= full.length) {
        if (!this.richBoundary || !this.richBoundary(view, false)) {
          e.preventDefault();
          var rPost = document.createRange();
          rPost.setStartAfter(inComment);
          rPost.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rPost);
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'Backspace' && closeEl && closeEl.contains(anchor) && abs === bodyEnd && bodyEnd > openLen && bodyEl) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var bTxt = commentFullText(bodyEl);
        var nextBTxt = bTxt.slice(0, -1);
        bodyEl.textContent = nextBTxt;
        syncCommentMeta(inComment, nextBTxt);
        if (bodyEl.firstChild) setCollapsedCaret(bodyEl.firstChild, bodyEl.firstChild.nodeValue.length);
        else setCollapsedCaret(bodyEl, 0);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      if (e.key === 'Backspace' && abs === 0) {
        if (!this.richBoundary || !this.richBoundary(view, true)) {
          e.preventDefault();
          var rPre = document.createRange();
          rPre.setStartBefore(inComment);
          rPre.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rPre);
          this.updateContext();
          return true;
        }
        return false;
      }
      if (e.key === 'Backspace' && abs === openLen && openEl && openEl.firstChild) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var oTxt = cleanTextOnly(openEl.textContent);
        openEl.textContent = oTxt.slice(0, -1);
        if (openEl.firstChild) setCollapsedCaret(openEl.firstChild, openEl.firstChild.nodeValue.length);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      if (e.key === 'Delete' && abs === bodyEnd && closeEl && closeEl.firstChild) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var cTxt = cleanTextOnly(closeEl.textContent);
        closeEl.textContent = cTxt.slice(1);
        if (closeEl.firstChild) setCollapsedCaret(closeEl.firstChild, 0);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
      return false;
    }

    // 2. Immediately outside .mf-comment: Backspace after `-->` deletes `>`; Delete before `<!--` deletes `<`.
    var prevAdj = null, nextAdj = null;
    if (anchor && anchor.nodeType === 3) {
      if (anchor.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '') === '') {
        prevAdj = anchor.previousSibling;
        while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      }
      if (anchor.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '') === '') {
        nextAdj = anchor.nextSibling;
        while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
      }
    } else if (anchor && anchor.nodeType === 1 && !anchor.classList.contains('mf-delimiter')) {
      prevAdj = anchor.childNodes[sel.anchorOffset - 1] || null;
      while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      nextAdj = anchor.childNodes[sel.anchorOffset] || null;
      while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
    }

    if (e.key === 'Backspace' && prevAdj && prevAdj.nodeType === 1 && prevAdj.classList.contains('mf-comment')) {
      var pClose = prevAdj.querySelector(':scope > .mf-comment-close');
      if (pClose) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var pTxt = cleanTextOnly(pClose.textContent);
        pClose.textContent = pTxt.slice(0, -1);
        if (pClose.firstChild) setCollapsedCaret(pClose.firstChild, pClose.firstChild.nodeValue.length);
        else setCollapsedCaret(pClose, 0);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
    }
    if (e.key === 'Delete' && nextAdj && nextAdj.nodeType === 1 && nextAdj.classList.contains('mf-comment')) {
      var nOpen = nextAdj.querySelector(':scope > .mf-comment-open');
      if (nOpen) {
        e.preventDefault();
        this.syncRichHistoryCaret(view);
        var nTxt = cleanTextOnly(nOpen.textContent);
        nOpen.textContent = nTxt.slice(1);
        if (nOpen.firstChild) setCollapsedCaret(nOpen.firstChild, 0);
        else setCollapsedCaret(nOpen, 0);
        this.reconcileComments(view);
        this.markChanged(STRUCTURAL_HISTORY);
        return true;
      }
    }
    return false;
  };

  /* ====================================================================== *
   * In-Place Rich Raw Inline HTML Tag Editing (.mf-inline-html-raw)
   * ====================================================================== */
  var RAW_HTML_EMPTY_PAIR_WRAP = /^([\s\S]*?)(<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>[ \t]*<\/\3[ \t]*>)([\s\S]*)$/;
  var RAW_HTML_FILLED_PAIR_WRAP = /^([\s\S]*?)(<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]+?)(<\/\3[ \t]*>)([\s\S]*)$/;
  var RAW_HTML_SINGLE_WRAP = /^([\s\S]*?)(<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s>]|\/>)(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]*)$/;

  Editor.prototype.reconcileInlineHtmlRaw = function (root) {
    var result = { mutated: false, spilled: false, unwrapped: false };
    if (!root) return result;
    var spans = root.querySelectorAll('.mf-inline-html-raw');
    if (!spans.length) return result;
    var sel = global.getSelection();
    var opts = Object.assign({}, this.ui.getRenderOpts(), { live: true, autolink: false });

    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (!sp.isConnected) continue;
      var caretInside = !!(sel && sel.rangeCount && sel.isCollapsed && sp.contains(sel.anchorNode));
      var absOff = caretInside ? commentCaretOffset(sp, { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset }) : -1;
      var full = commentFullText(sp);

      if (!full) {
        var prevS = sp.previousSibling, nextS = sp.nextSibling;
        sp.remove();
        if (caretInside) {
          if (prevS && prevS.nodeType === 3) setCollapsedCaret(prevS, prevS.nodeValue.length);
          else if (nextS && nextS.nodeType === 3) setCollapsedCaret(nextS, 0);
        }
        result.mutated = true;
        continue;
      }

      // 1. Empty paired tag (e.g. <div></div>, <a id="k"></a>) with optional edge spill
      var mEmpty = RAW_HTML_EMPTY_PAIR_WRAP.exec(full);
      if (mEmpty && !/\/\s*>$/.test(mEmpty[2])) {
        var epPre = mEmpty[1], epPair = mEmpty[2], epSuf = mEmpty[4];
        if (!epPre && !epSuf && sp.childNodes.length === 1 && sp.firstChild.nodeType === 3 && sp.firstChild.nodeValue === epPair) {
          continue;
        }
        var epParent = sp.parentNode;
        var epNodes = [];
        if (epPre) {
          var epPreNode = document.createTextNode(epPre);
          epParent.insertBefore(epPreNode, sp);
          epNodes.push(epPreNode);
          result.spilled = true;
        }
        sp.textContent = epPair;
        epNodes.push(sp);
        if (epSuf) {
          var epSufNode = document.createTextNode(epSuf);
          epParent.insertBefore(epSufNode, sp.nextSibling);
          epNodes.push(epSufNode);
          result.spilled = true;
        }
        if (caretInside && absOff >= 0) placeCaretAtCommentTextOffset(epNodes, absOff);
        result.mutated = true;
        continue;
      }

      // 2. Non-whitespace text typed inside an empty pair (e.g. <span style="...">红</span> or <div>文</div>)
      var mFilled = RAW_HTML_FILLED_PAIR_WRAP.exec(full);
      if (mFilled && !/\/\s*>$/.test(mFilled[2])) {
        var fpPre = mFilled[1], fpOpen = mFilled[2], fpTag = mFilled[3], fpBody = mFilled[4], fpClose = mFilled[5], fpSuf = mFilled[6];
        var fpParent = sp.parentNode;
        if (opts.html !== false && RAW_HTML_PHRASING_RE.test(fpTag) && !RAW_HTML_DANGEROUS_RE.test(fpTag)) {
          var holder = document.createElement('div');
          holder.innerHTML = MF.inline.render(fpOpen + fpBody + fpClose, opts);
          var promoted = holder.firstElementChild;
          if (promoted) {
            var preNodeP = fpPre ? document.createTextNode(fpPre) : null;
            var sufNodeP = fpSuf ? document.createTextNode(fpSuf) : null;
            if (preNodeP) fpParent.insertBefore(preNodeP, sp);
            while (holder.firstChild) fpParent.insertBefore(holder.firstChild, sp);
            if (sufNodeP) fpParent.insertBefore(sufNodeP, sp);
            sp.remove();
            if (caretInside && absOff >= 0) {
              var bodyStart = fpPre.length + fpOpen.length;
              var bodyEnd = bodyStart + fpBody.length;
              if (preNodeP && absOff <= fpPre.length) setCollapsedCaret(preNodeP, absOff);
              else if (sufNodeP && absOff >= bodyEnd + fpClose.length) setCollapsedCaret(sufNodeP, absOff - (bodyEnd + fpClose.length));
              else {
                var innerOff = Math.max(0, Math.min(fpBody.length, absOff - bodyStart));
                placeCaretAtCommentTextOffset([promoted], innerOff);
              }
            }
            if (fpPre || fpSuf) result.spilled = true;
            result.mutated = true;
            continue;
          }
        }
        // Non-phrasing / dangerous pair -> split into muted open + dark body + muted close
        var fpKind = RAW_HTML_DANGEROUS_RE.test(fpTag) ? 'sanitized' : null;
        var splitNodes = [];
        if (fpPre) { splitNodes.push(document.createTextNode(fpPre)); result.spilled = true; }
        splitNodes.push(makeInlineHtmlRaw(fpOpen, fpKind));
        splitNodes.push(document.createTextNode(fpBody));
        splitNodes.push(makeInlineHtmlRaw(fpClose, fpKind));
        if (fpSuf) { splitNodes.push(document.createTextNode(fpSuf)); result.spilled = true; }
        var fpFrag = document.createDocumentFragment();
        for (var fi = 0; fi < splitNodes.length; fi++) fpFrag.appendChild(splitNodes[fi]);
        fpParent.replaceChild(fpFrag, sp);
        if (caretInside && absOff >= 0) placeCaretAtCommentTextOffset(splitNodes, absOff);
        result.mutated = true;
        continue;
      }

      // 3. Single complete HTML tag (e.g. <shifou>, </div>, <script>, <img ...>, or broken empty pair <div></div)
      var mSingle = RAW_HTML_SINGLE_WRAP.exec(full);
      if (mSingle) {
        var sgPre = mSingle[1], sgTag = mSingle[2], sgSuf = mSingle[3];
        var tmSg = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)/.exec(sgTag);
        var sgTagLow = tmSg ? tmSg[2].toLowerCase() : '';
        var sgIsClose = !!(tmSg && tmSg[1]);

        // Live promote if edited into an HTML <img> tag
        if (opts.html !== false && !sgIsClose && sgTagLow === 'img' && MF.inline.renderRawHtmlImg) {
          var imgHolder = document.createElement('div');
          imgHolder.innerHTML = MF.inline.renderRawHtmlImg(sgTag, opts);
          var imgEl = imgHolder.firstElementChild;
          if (imgEl && imgEl.tagName === 'IMG') {
            var sgParentI = sp.parentNode;
            if (sgPre) { sgParentI.insertBefore(document.createTextNode(sgPre), sp); result.spilled = true; }
            sgParentI.insertBefore(imgEl, sp);
            var afterImgNode = sgSuf ? document.createTextNode(sgSuf) : document.createTextNode('\u200b');
            sgParentI.insertBefore(afterImgNode, sp);
            if (sgSuf) result.spilled = true;
            sp.remove();
            if (caretInside) setCollapsedCaret(afterImgNode, sgSuf ? sgSuf.length : 1);
            result.mutated = true;
            continue;
          }
        }

        var wantSanitized = RAW_HTML_DANGEROUS_RE.test(sgTagLow) && opts.sanitize !== false;
        if (!sgPre && !sgSuf && sp.childNodes.length === 1 && sp.firstChild.nodeType === 3 && sp.firstChild.nodeValue === sgTag) {
          if (wantSanitized) sp.setAttribute('data-mf-html-kind', 'sanitized');
          else sp.removeAttribute('data-mf-html-kind');
          continue;
        }

        var sgParent = sp.parentNode;
        var sgNodes = [];
        if (sgPre) {
          var preNodeS = document.createTextNode(sgPre);
          sgParent.insertBefore(preNodeS, sp);
          sgNodes.push(preNodeS);
          if (sgPre.indexOf('>') >= 0) result.unwrapped = true;
          else result.spilled = true;
        }
        sp.textContent = sgTag;
        if (wantSanitized) sp.setAttribute('data-mf-html-kind', 'sanitized');
        else sp.removeAttribute('data-mf-html-kind');
        sgNodes.push(sp);
        if (sgSuf) {
          if (/^<\/[a-zA-Z]/.test(sgSuf) && sgSuf.indexOf('>') < 0 && caretInside && absOff > sgPre.length + sgTag.length) {
            // Broken closing tag from an empty pair (e.g. '<div></div') -> muted '<' + dark '/div'
            var brokenTail = buildUnwrappedTagNodes(sgSuf);
            var insertRef = sp.nextSibling;
            for (var bt = 0; bt < brokenTail.length; bt++) {
              sgParent.insertBefore(brokenTail[bt], insertRef);
              sgNodes.push(brokenTail[bt]);
            }
            result.unwrapped = true;
          } else {
            var sufNodeS = document.createTextNode(sgSuf);
            sgParent.insertBefore(sufNodeS, sp.nextSibling);
            sgNodes.push(sufNodeS);
            result.spilled = true;
          }
        }
        if (caretInside && absOff >= 0) placeCaretAtCommentTextOffset(sgNodes, absOff);
        result.mutated = true;
        continue;
      }

      // 4. Broken tag (no valid <tag> remains, e.g. '<shifou' or 'shifou>') -> unwrap to muted '<' + dark text!
      var uParent = sp.parentNode;
      var uNodes = buildUnwrappedTagNodes(full);
      var uFrag = document.createDocumentFragment();
      for (var ui = 0; ui < uNodes.length; ui++) uFrag.appendChild(uNodes[ui]);
      uParent.replaceChild(uFrag, sp);
      if (caretInside && absOff >= 0) placeCaretAtCommentTextOffset(uNodes, absOff);
      mergeAdjacentRawDelims(uParent);
      result.mutated = true;
      result.unwrapped = true;
    }

    return result;
  };

  Editor.prototype.handleInlineHtmlRawEnter = function (e, view, sel, anchorEl) {
    if (!sel || !sel.rangeCount) return false;
    var rawEl = anchorEl && anchorEl.closest ? anchorEl.closest('.mf-inline-html-raw') : null;
    if (!rawEl || !view.contains(rawEl)) return false;
    var range = sel.getRangeAt(0);
    if (!rawEl.contains(range.startContainer) || !rawEl.contains(range.endContainer)) return false;
    var full = commentFullText(rawEl);
    var absStart = commentCaretOffset(rawEl, { anchorNode: range.startContainer, anchorOffset: range.startOffset });
    if (absStart < 0) return false;

    if (range.collapsed && absStart === 0) {
      var rBefore = document.createRange();
      rBefore.setStartBefore(rawEl);
      rBefore.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rBefore);
      return false;
    }
    if (range.collapsed && absStart >= full.length) {
      var rAfter = document.createRange();
      rAfter.setStartAfter(rawEl);
      rAfter.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rAfter);
      return false;
    }
    e.preventDefault();
    return true;
  };

  Editor.prototype.handleInlineHtmlRawBoundaryKey = function (e, view, sel, anchor, anchorEl) {
    if (!sel || !sel.isCollapsed || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key !== 'Backspace' && e.key !== 'Delete') return false;
    if (anchorEl && anchorEl.closest && anchorEl.closest('.mf-inline-html-raw')) return false;

    var prevAdj = null, nextAdj = null;
    if (anchor && anchor.nodeType === 3) {
      if (anchor.nodeValue.slice(0, sel.anchorOffset).replace(/\u200b/g, '') === '') {
        prevAdj = anchor.previousSibling;
        while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      }
      if (anchor.nodeValue.slice(sel.anchorOffset).replace(/\u200b/g, '') === '') {
        nextAdj = anchor.nextSibling;
        while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
      }
    } else if (anchor && anchor.nodeType === 1 && !anchor.classList.contains('mf-delimiter')) {
      prevAdj = anchor.childNodes[sel.anchorOffset - 1] || null;
      while (prevAdj && prevAdj.nodeType === 3 && prevAdj.nodeValue.replace(/\u200b/g, '') === '') prevAdj = prevAdj.previousSibling;
      nextAdj = anchor.childNodes[sel.anchorOffset] || null;
      while (nextAdj && nextAdj.nodeType === 3 && nextAdj.nodeValue.replace(/\u200b/g, '') === '') nextAdj = nextAdj.nextSibling;
    }

    if (e.key === 'Backspace' && prevAdj && prevAdj.nodeType === 1 && prevAdj.classList.contains('mf-inline-html-raw')) {
      e.preventDefault();
      this.syncRichHistoryCaret(view);
      var pTxt = cleanTextOnly(prevAdj.textContent);
      prevAdj.textContent = pTxt.slice(0, -1);
      if (prevAdj.firstChild) setCollapsedCaret(prevAdj.firstChild, prevAdj.firstChild.nodeValue.length);
      else setCollapsedCaret(prevAdj, 0);
      this.reconcileInlineHtmlRaw(view);
      this.markChanged(STRUCTURAL_HISTORY);
      return true;
    }
    if (e.key === 'Delete' && nextAdj && nextAdj.nodeType === 1 && nextAdj.classList.contains('mf-inline-html-raw')) {
      e.preventDefault();
      this.syncRichHistoryCaret(view);
      var nTxt = cleanTextOnly(nextAdj.textContent);
      nextAdj.textContent = nTxt.slice(1);
      if (nextAdj.firstChild) setCollapsedCaret(nextAdj.firstChild, 0);
      else setCollapsedCaret(nextAdj, 0);
      this.reconcileInlineHtmlRaw(view);
      this.markChanged(STRUCTURAL_HISTORY);
      return true;
    }
    return false;
  };

  function hasMeaningfulAfterBr(br) {
    var boundary = br.parentElement;
    while (boundary && !/^(P|H[1-6]|LI|TD|TH|BLOCKQUOTE|DIV)$/.test(boundary.tagName)) boundary = boundary.parentElement;
    var cur = br;
    while (cur && cur !== boundary) {
      var nx = cur.nextSibling;
      while (nx) {
        if (nx.nodeType === 3 && nx.nodeValue.replace(/[\u200b \t\r\n]/g, '') !== '') return true;
        if (nx.nodeType === 1 && nx.tagName !== 'BR' && !nx.classList.contains('mf-delimiter')) {
          if (nx.textContent.replace(/[\u200b \t\r\n]/g, '') !== '' || nx.querySelector('img,input,svg,math')) return true;
        }
        nx = nx.nextSibling;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  Editor.prototype.reconcileTrailingRawBr = function (root) {
    if (!root) return false;
    var brs = root.querySelectorAll('br[data-mf-raw-br]');
    if (!brs.length) return false;
    var sel = global.getSelection();
    var mutated = false;
    for (var i = brs.length - 1; i >= 0; i--) {
      var br = brs[i];
      if (!br.isConnected || hasMeaningfulAfterBr(br)) continue;
      var rawTag = br.getAttribute('data-mf-raw-br') || '<br>';
      var parent = br.parentNode;
      var caretAfterBr = false;
      if (sel && sel.rangeCount && sel.isCollapsed && sel.anchorNode === parent) {
        var brIdx = Array.prototype.indexOf.call(parent.childNodes, br);
        if (sel.anchorOffset > brIdx) caretAfterBr = true;
      }
      var sp = makeInlineHtmlRaw(rawTag);
      parent.replaceChild(sp, br);
      if (caretAfterBr) {
        var nx = sp.nextSibling;
        if (nx && nx.nodeType === 3) {
          setCollapsedCaret(nx, nx.nodeValue.charAt(0) === '\u200b' ? 1 : 0);
        } else {
          var zw = document.createTextNode('\u200b');
          parent.insertBefore(zw, nx);
          setCollapsedCaret(zw, 1);
        }
      }
      mutated = true;
    }
    return mutated;
  };

  function buildUnwrappedFootnoteNodes(openTxt, bodyTxt, closeTxt) {
    var nodes = [];
    if (openTxt) nodes.push(openTxt === '[^' ? makeRawDelim(openTxt) : document.createTextNode(openTxt));
    if (bodyTxt) nodes.push(document.createTextNode(bodyTxt));
    if (closeTxt) nodes.push(document.createTextNode(closeTxt));
    return nodes;
  }

  Editor.prototype.cleanupInlineHtmlRaw = function (root) {
    return this.reconcileInlineHtmlRaw(root).mutated;
  };

  /* ====================================================================== *
   * Expose helpers back onto Editor._internal for editor.js / history
   * ====================================================================== */
  H.isEscapeOwner = isEscapeOwner;
  H.isEntityOwner = isEntityOwner;
  H.isHeadingOwner = isHeadingOwner;
  H.isRawHtmlOwner = isRawHtmlOwner;
  H.isRawHtmlImageOwner = isRawHtmlImageOwner;
  H.isAngleAutolinkOwner = isAngleAutolinkOwner;
  H.isBareAutolinkOwner = isBareAutolinkOwner;
  H.isRefLinkOwner = isRefLinkOwner;
  H.isImageOwner = isImageOwner;
  H.isExtendedDelimiterOwner = isExtendedDelimiterOwner;
  H.makeRawDelim = makeRawDelim;
  H.mergeAdjacentRawDelims = mergeAdjacentRawDelims;
  H.restoreViewFocus = restoreViewFocus;
  H.buildUnwrappedFootnoteNodes = buildUnwrappedFootnoteNodes;
  H.placeCaretAtLinearOffset = placeCaretAtCommentTextOffset;

})(typeof window !== 'undefined' ? window : globalThis);
