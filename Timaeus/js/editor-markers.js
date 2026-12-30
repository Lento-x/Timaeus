/* Marker rendering and synchronization for every inline owner. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {markerOwner,sourceText,visibleTextLength} = MF.editContent;
  const {ENTITY_EXACT_RE,ENTITY_SPACE_RE,ENTITY_ZW_RE} = MF.inline;

  Editor.prototype.linkUrl = Editor.prototype.imageUrl = function (el) {
    return el ? MF.inline.sourceUrl(el,this.ui.getRenderOpts()) : '';
  };

  function cleanDelimiterVal(str,owner) {
    const text = sourceText(String(str ?? ''),owner);
    // Raw tags, image descriptions and link titles may span source lines.
    // Use the same spelling for caret offsets, reconciliation and undo.
    return /^(?:open|close|sep|alt|rawImg)$/.test(owner?.dataset?.mfRole) ?
      text : text.replace(/[\r\n]/g,'');
  }

  function isPairedInlineOwner(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute('data-mf-raw-open')) return false;
    if (el.classList && el.classList.contains('mf-fnref')) return false;
    var tag = el.tagName;
    if (tag === 'CODE' && el.parentElement && el.parentElement.tagName === 'PRE') return false;
    return !!MF.inline.byTag[tag];
  }

  function inlineDefaultDelimiters(owner) {
    if (owner.classList.contains('mf-fnref')) return {open:'[^',close:']'};
    return MF.inline.byTag[owner.tagName] || {open:'$',close:'$'};
  }

  function classifyPairedDelimiters(owner,open,close) {
    const style = MF.inline.byTag[owner.tagName], {bold,italic} = MF.inline.formats;
    if (open === style.open && close === style.close || open === close && style.pattern?.test(open)) return {valid:true};
    const other = style === bold ? italic : style === italic ? bold : null;
    return open === close && other?.pattern.test(open) ? {convert:other.tag.toUpperCase()} : {unwrap:true};
  }

  // A removed marker counts as empty. An inactive marker has no span and
  // takes its value from the owner's source attributes or its defaults.
  function markerText(span) {
    return span?.isConnected ? cleanDelimiterVal(span.textContent,span) : '';
  }

  function pairedText(owner,group,role) {
    const span = group?.spans[role];
    return span ? markerText(span) : cleanDelimiterVal(owner.getAttribute('data-mf-'+role) ?? inlineDefaultDelimiters(owner)[role]);
  }
  Editor.prototype.inlineMarkerGroupFor = function (owner) {
    return this._inlineMarkerGroups?.find(group => group.owner === owner) || null;
  };

  function detachMarkers(group) {
    group.bar?.remove();
    for (const span of Object.values(group.spans)) span?.remove();
    group.owner.classList.remove('mf-has-markers','mf-inline-context');
  }

  Editor.prototype.removeMarkerGroup = function (group) {
    if (!group) return;
    detachMarkers(group);
    this._inlineMarkerGroups = this._inlineMarkerGroups.filter(g => g !== group);
  };

  Editor.prototype.removeMarkersWithin = function (owner) {
    this._inlineMarkerGroups = (this._inlineMarkerGroups || []).filter(group => {
      if (!owner.contains(group.owner)) return true;
      detachMarkers(group);
      return false;
    });
  };

  var ASCII_PUNCT = /^[!-/:-@[-\x60{-~]$/;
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
    return !!(el && el.nodeType === 1 && el.classList && el.classList.contains('mf-entity') &&
      !el.classList.contains('mf-entity-zw') && el.dataset.mfEntity !== '\u00a0');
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

  function isRefLinkOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'A' && el.hasAttribute('data-mf-ref'));
  }

  function isImageOwner(el) {
    return !!(el && el.nodeType === 1 && el.tagName === 'IMG' &&
      (el.classList.contains('mf-img') || el.hasAttribute('data-mf-raw-html')) &&
      !(el.closest && el.closest('.mf-refdef, .mf-html')));
  }

  // The field keeps the actual source. The visible prefix and ellipsis
  // are not an address and may be repeated elsewhere in an HTML tag.
  function imageFold(text,url,start=0) {
    if (!url || url.length <= 96 || !/^data:image\//i.test(url) || url.includes('…')) return;
    const gap = start + 32, end = gap + 1;
    const display = text.slice(0,gap)+'…'+text.slice(start+url.length);
    return {display,full:text,start,gap,end};
  }

  function rawImageFold(tag) {
    // Skip quoted attributes as units (even an alt containing src="…").
    // Only shorten an actual quoted src, never a data-src or another field.
    for (const m of tag.matchAll(/"[^"]*"|'[^']*'|\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|[^\s>]+)/gi)) {
      if (!/^\s/.test(m[0])) continue;
      const url = m[1] ?? m[2];
      if (url) return imageFold(tag,url,m.index+m[0].length-url.length-1);
      return;
    }
  }

  Editor.prototype.prepareImageInput = function (field,range) {
    const f = field?._imageFold;
    if (!f) return false;
    f.side = MF.editContent.foldInput(field,range,f.start,f.gap,f.end);
    return f.side === 'cross';
  };

  const imageFoldHint = '图片地址中间已折叠。按 F2 或按住 Alt 单击图片，可在此处编辑完整源码。';

  Editor.prototype.explainImageFold = function () {
    this.ui.toast(imageFoldHint);
  };

  function imageFieldSource(display,field,accepted) {
    const f = field?._imageFold;
    if (!f) return display;
    if (!accepted && display === f.display) return f.full;
    const side = f.side;
    f.side = null;
    if (side !== 'whole' && display === f.display) return f.full;
    const at = MF.editContent.foldOffset(f.display,display,f.gap,side);
    if (at < 0) {
      // A direct DOM edit may have no beforeinput (e.g. an editing command).
      if (side !== 'whole' && display === f.display.slice(0,f.gap)+f.display.slice(f.gap+1)) {
        field.textContent = f.display;
        return f.full;
      }
      delete field._imageFold;
      field.removeAttribute('data-mf-url-abbreviated');
      field.removeAttribute('title');
      field.removeAttribute('aria-description');
      return display;
    }
    const hidden = f.full.slice(f.gap,f.gap+f.full.length-f.display.length+1);
    const full = display.slice(0,at)+hidden+display.slice(at+1);
    const q = f.start ? f.display[f.start-1] : null;
    const start = q ? display.lastIndexOf(q,at)+1 : 0;
    const end = q ? display.indexOf(q,at+1) : display.length;
    Object.assign(f,{display,full,start,gap:at,end:end<0?display.length:end});
    return full;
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
    if (text?.includes('\u200b')) span.dataset.mfSpacing = '\u200b';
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

  function applySanitizedRawAttrs(el, rawTag, opts) {
    if (!el || !rawTag) return false;
    var safe = MF.sanitizeFragment(rawTag,opts);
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
    for (const attr of parsed.attributes) el.setAttribute(attr.name,attr.value);
    if (el.tagName === 'IMG') {
      var srcVal = parsed.getAttribute('src');
      el.classList.toggle('mf-img-empty', (!srcVal || srcVal === '#') && !parsed.getAttribute('srcset')?.trim());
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
      return cleanDelimiterVal(r.toString(),el).length;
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


  /* ====================================================================== *
   * Extended Muted Delimiter Creation, Sync & Removal
   * ====================================================================== */
  function placeCaretAtLinearOffset(nodes, targetOff) {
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

  function buildUnwrappedFootnoteNodes(openTxt, bodyTxt, closeTxt) {
    var nodes = [];
    if (openTxt) nodes.push(openTxt === '[^' ? makeRawDelim(openTxt) : document.createTextNode(openTxt));
    if (bodyTxt) nodes.push(document.createTextNode(bodyTxt));
    if (closeTxt) nodes.push(document.createTextNode(closeTxt));
    return nodes;
  }

  Editor.prototype.makeDelimiter = function (owner, role, text) {
    var span = document.createElement('span');
    span.className = 'mf-delimiter mf-delimiter-' + role;
    span.contentEditable = 'true';
    span.spellcheck = false;
    span.setAttribute('data-mf-for', owner.getAttribute('data-mf-inline-id'));
    span.setAttribute('data-mf-role', role);
    if ((/^(?:ref|alt|url|close|rawImg)$/.test(role) || (role === 'open' && owner.hasAttribute('data-mf-raw-open'))) &&
        text?.includes('\u200b')) span.dataset.mfSpacing = '\u200b';
    span.textContent = text;
    return span;
  };

  function reference(owner,head,style = owner.dataset.mfRefStyle || 'full') {
    const tail = style === 'full' ? {sep:'][',ref:owner.dataset.mfRef,close:']'} :
      {close:style === 'collapsed' ? '][]' : ']'};
    return {style,defaults:{...head,...tail}};
  }

  // Keep the caption and its selection in place. Until the author edits
  // the second label, restoring the caption restores the initial shorthand.
  function refreshReference(editor,group) {
    const {owner,spans,defaults,order} = group;
    if (editor.composing || owner.dataset.mfRefStyle === 'full' ||
        !spans.close.isConnected || markerText(spans.close) !== defaults.close) return;
    const style = MF.referenceStyle(owner,editor.ui.getRenderOpts());
    if (style === group.style) return;
    const tail = reference(owner,{},style).defaults;
    for (const role of ['sep','ref']) {
      if (style === 'full') {
        defaults[role] = tail[role];
        spans.close.before(spans[role] = editor.makeDelimiter(owner,role,tail[role]));
        order.splice(order.indexOf('close'),0,role);
      } else {
        spans[role].remove();
        delete spans[role];
        delete defaults[role];
        order.splice(order.indexOf(role),1);
      }
    }
    if (defaults.close !== tail.close) spans.close.textContent = defaults.close = tail.close;
    group.style = style;
  }

  function directTarget(owner,url) {
    const raw = MF.inline.originalLink(owner), title = owner.getAttribute('title') || '';
    if (raw && raw.title === title) return {sep:']'+raw.prefix,url,close:raw.suffix};
    return {sep:'](',url,close:title ? ' "'+title.replace(/"/g,'\\"')+'")' : ')'};
  }

  function describe(editor,owner) {
    if (isRawHtmlOwner(owner)) {
      const tag = owner.tagName.toLowerCase();
      return {kind:'rawHtml',defaults:{open:owner.dataset.mfRawOpen || '<'+tag+'>',close:'</'+tag+'>'}};
    }
    if (isEscapeOwner(owner)) return {kind:'escape',defaults:{escape:'\\'}};
    if (isEntityOwner(owner)) return {kind:'entity',defaults:{entity:owner.dataset.mfEntity || ''}};
    if (isHeadingOwner(owner)) {
      const style = owner.dataset.mfHeading && JSON.parse(owner.dataset.mfHeading);
      const setext = !!style && style.suffix.startsWith('\n');
      const defaults = setext ? {} : {heading:style ? style.prefix : '#'.repeat(+owner.tagName[1])+' '};
      if (style?.suffix) defaults.headingTail = setext ? style.suffix.slice(1) : style.suffix;
      return {kind:'heading',setext,defaults};
    }
    if (isAngleAutolinkOwner(owner)) return {kind:'angle',defaults:{open:'<',close:'>'}};
    if (isRefLinkOwner(owner)) return {kind:'refLink',...reference(owner,{open:'['})};
    if (isRawHtmlImageOwner(owner)) {
      const raw = owner.dataset.mfRawHtml || '<img src="">', fold = rawImageFold(raw);
      return {kind:'rawImg',defaults:{rawImg:fold?.display ?? raw},fold};
    }
    if (isImageOwner(owner)) {
      const head = {open:'![',alt:MF.imageCaption(owner)};
      if (owner.hasAttribute('data-mf-ref')) return {kind:'image',isRef:true,...reference(owner,head)};
      const fullUrl = editor.imageUrl(owner), fold = imageFold(fullUrl,fullUrl);
      return {kind:'image',isRef:false,direct:true,fullUrl,fold,
        defaults:{...head,...directTarget(owner,fold?.display ?? fullUrl)}};
    }
    if (owner.tagName === 'A') {
      return {direct:true,defaults:{open:'[',...directTarget(owner,editor.linkUrl(owner))}};
    }
    const {open,close} = inlineDefaultDelimiters(owner);
    return {defaults:{open,close}};
  }

  // The order used for mounting is also the order for cursor navigation.
  // null stands for the actual editable content between marker spans.
  Editor.prototype.createInlineMarkers = function (owner) {
    if (!owner.parentNode) return;
    if (!owner.dataset.mfInlineId) owner.dataset.mfInlineId = String(this._inlineMarkerId++);
    const {fold,...info} = describe(this,owner);
    const group = {owner,spans:{},...info};
    const {defaults,kind,spans} = group;
    const order = group.order = Object.keys(defaults);
    if (kind === 'image' || kind === 'rawImg') {
      const bar = group.bar = document.createElement('span');
      bar.className = 'mf-delimiter mf-delimiter-img-bar';
      bar.contentEditable = 'false';
      bar.dataset.mfFor = owner.dataset.mfInlineId;
      for (const role of order) bar.append(spans[role] = this.makeDelimiter(owner,role,defaults[role]));
      if (kind === 'rawImg') spans.rawImg.classList.add('mf-delimiter-raw-img');
      if (fold) {
        const field = spans.rawImg || spans.url;
        field._imageFold = fold;
        field.dataset.mfUrlAbbreviated = '1';
        field.title = imageFoldHint;
        field.setAttribute('aria-description',imageFoldHint);
      }
      owner.before(bar);
    } else if (kind === 'heading') {
      owner.querySelectorAll(':scope > :is(.mf-delimiter-heading,.mf-delimiter-headingTail)').forEach(n => n.remove());
      const sel = global.getSelection();
      const atStart = sel?.isCollapsed && sel.anchorNode === owner && !sel.anchorOffset;
      if (defaults.heading != null) owner.prepend(spans.heading = this.makeDelimiter(owner,'heading',defaults.heading));
      if (defaults.headingTail != null) {
        const tail = spans.headingTail = this.makeDelimiter(owner,'headingTail',defaults.headingTail);
        if (group.setext) tail.classList.add('mf-setext-marker');
        owner.append(tail);
      }
      if (atStart && spans.heading) {
        const first = spans.heading.nextSibling;
        if (first?.nodeType === 3) setCollapsedCaret(first,0);
        else setCollapsedCaret(owner,1);
      }
    } else {
      const after = [];
      for (const role of order) {
        const attr = kind === 'rawHtml' ? 'data-mf-raw-' : 'data-mf-';
        const value = owner.getAttribute(attr+role) ?? defaults[role];
        const span = spans[role] = this.makeDelimiter(owner,role,value);
        if (role === 'open' || role === 'escape') owner.before(span);
        else after.push(span);
      }
      if (after.length) owner.after(...after);
      if (spans.open && !owner.matches('.katex,.mf-math,.mf-math-inline')) order.splice(1,0,null);
    }
    owner.classList.add('mf-has-markers');
    this._inlineMarkerGroups.push(group);
    this.syncMarkerState();
  };

  // Keep the address as a distinct editable span. The spans on each side
  // also carry the author's angle brackets, title quotes and spacing. A
  // valid edit to that spelling must survive marker dismissal and undo.
  function syncDirectTarget(editor,group,value,url = value('url')) {
    const {owner,defaults} = group;
    const sep = value('sep'), close = value('close');
    if (sep!==defaults.sep || close!==defaults.close) {
      const raw = sep.slice(1)+url+close;
      const parsed = sep[0]===']' && MF.inline.parseLinkTarget(raw);
      if (parsed && parsed.url===url && sep===']'+parsed.prefix) {
        owner.dataset.mfLinkSource = raw;
        if (parsed.title) owner.setAttribute('title',parsed.title);
        else owner.removeAttribute('title');
        defaults.sep = sep;
        defaults.close = close;
      }
    }
    if (owner.tagName === 'A' && url!==defaults.url) {
      owner.dataset.mfUrl = url;
      owner.setAttribute('href',MF.inline.resolveUrl(url,editor.ui.getRenderOpts()));
      defaults.url = url;
    }
  }

  Editor.prototype.syncImageCaption = function (group,raw) {
    const {owner,defaults,isRef} = group;
    if (raw === MF.imageCaption(owner)) return;
    // Keep the escape characters in an existing label and let the author
    // edit them. A newly typed unmatched ']' must not redirect the image.
    const spelled = /[\[\]]|\\\\/.test(defaults.alt);
    const decode = isRef ? MF.inline.referenceAlt : MF.inline.directAlt;
    if (spelled && MF.inline.completeCaption(raw,this.ui.getRenderOpts())) owner.dataset.mfAltSource = raw;
    owner.alt = spelled ? decode(raw) : raw;
  };

  Editor.prototype.syncMarkerState = function (editedField) {
    for (const group of this._inlineMarkerGroups || []) {
      const {owner,kind,spans,defaults} = group;
      if (!owner.isConnected || kind === 'escape' || kind === 'heading') continue;
      const value = role => markerText(spans[role]);
      // Blink removes the editable span along with its last character.
      // Recreate the empty field only between two intact, adjacent edges.
      const target = spans.ref || spans.url;
      if (target && !target.isConnected && spans.sep?.isConnected && spans.sep.nextSibling === spans.close &&
          value('sep') === defaults.sep && value('close') === defaults.close) {
        target.textContent = '';
        spans.close.before(target);
      }
      if (kind === 'image' && spans.alt?.isConnected) this.syncImageCaption(group,value('alt'));
      if (kind === 'refLink' || group.isRef) {
        if (spans.ref?.isConnected) {
          const label = value('ref'), opts = this.ui.getRenderOpts();
          // An empty second label makes the caption the destination key.
          const implicit = label ? null : MF.referenceText(owner,opts);
          if (label !== owner.dataset.mfRef || (implicit != null && implicit !== group.implicit)) {
            if (group.isRef && owner.dataset.mfRefStyle !== 'full') owner.dataset.mfRefOriginal = owner.dataset.mfRef;
            MF.inline.setReference(owner,label,opts,MF.inline.definition(implicit ?? label,opts));
          }
          group.implicit = implicit;
        }
        refreshReference(this,group);
      }
      if (kind === 'entity') {
        const raw = value('entity');
        if (ENTITY_EXACT_RE.test(raw) && !ENTITY_ZW_RE.test(raw) && raw !== owner.dataset.mfEntity) {
          owner.dataset.mfEntity = defaults.entity = raw;
          owner.textContent = MF.inline.decodeEntity(raw);
          owner.classList.toggle('mf-entity-space',ENTITY_SPACE_RE.test(raw));
        }
      } else if (kind === 'rawHtml') {
        const open = value('open'), close = value('close'), tag = owner.tagName.toLowerCase();
        if (RAW_HTML_OPEN_EXACT_RE.exec(open)?.[1].toLowerCase() !== tag ||
            RAW_HTML_CLOSE_EXACT_RE.exec(close)?.[1].toLowerCase() !== tag || /\/\s*>$/.test(open)) continue;
        if (open !== owner.dataset.mfRawOpen) {
          owner.dataset.mfRawOpen = defaults.open = open;
          applySanitizedRawAttrs(owner,open,this.ui.getRenderOpts());
        }
        if (close !== defaults.close) owner.dataset.mfRawClose = close;
        else owner.removeAttribute('data-mf-raw-close');
      } else if (kind === 'rawImg') {
        const raw = value('rawImg');
        if (!RAW_HTML_IMG_EXACT_RE.test(raw)) continue;
        const full = imageFieldSource(raw,spans.rawImg,editedField === spans.rawImg);
        if (full !== owner.dataset.mfRawHtml) {
          owner.dataset.mfRawHtml = full;
          applySanitizedRawAttrs(owner,full,this.ui.getRenderOpts());
        }
      } else if (kind === 'image') {
        if (!spans.url?.isConnected) continue;
        const url = imageFieldSource(value('url'),spans.url,editedField === spans.url);
        syncDirectTarget(this,group,value,url);
        if (url === group.fullUrl && spans.url._imageFold) continue;
        group.fullUrl = url;
        if (url !== this.imageUrl(owner)) {
          owner.dataset.mfUrl = url;
          const target = MF.inline.resolveUrl(url,this.ui.getRenderOpts(),true);
          owner.setAttribute('src',target);
          owner.classList.toggle('mf-img-empty',!target || target === '#');
        }
      } else {
        if (group.direct) syncDirectTarget(this,group,value);
        for (const role of Object.keys(spans)) {
          if (role === 'ref') continue;
          const attr = 'data-mf-'+role, old = owner.getAttribute(attr), next = value(role);
          if (next !== (old ?? defaults[role])) owner.setAttribute(attr,next);
        }
      }
    }
  };

  Editor.prototype.unwrapInlineOwner = function (owner, caretSpec, opts) {
    if (!owner || !owner.parentNode) return false;
    opts = opts || {};
    var view = owner.closest ? owner.closest('.mf-view') : null;
    if (!opts.quiet) this.syncRichHistoryCaret(view);
    var group = this.inlineMarkerGroupFor(owner);
    const openTxt = opts.openTxt === undefined ? pairedText(owner,group,'open') : cleanDelimiterVal(opts.openTxt);
    const closeTxt = opts.closeTxt === undefined ? pairedText(owner,group,'close') : cleanDelimiterVal(opts.closeTxt);
    const sel = global.getSelection();
    if (!caretSpec && !opts.noCaret && sel?.rangeCount) {
      caretSpec = {region:'preserve',node:sel.anchorNode,offset:sel.anchorOffset};
      for (const region of ['open','close']) {
        const offset = caretOffsetInElement(group?.spans[region],sel);
        if (offset >= 0) { caretSpec = {region,offset}; break; }
      }
    }
    this.removeMarkersWithin(owner);
    owner.classList.remove('mf-has-markers','mf-inline-context');

    var parent = owner.parentNode;

    var openSpan = openTxt ? makeRawDelim(openTxt) : null;
    if (openSpan) parent.insertBefore(openSpan, owner);

    var firstMoved = owner.firstChild;
    var lastMoved = owner.lastChild;
    while (owner.firstChild) parent.insertBefore(owner.firstChild, owner);

    var closeSpan = closeTxt ? makeRawDelim(closeTxt) : null;
    if (closeSpan) parent.insertBefore(closeSpan, owner);

    var prevSib = openSpan ? openSpan.previousSibling : (firstMoved ? firstMoved.previousSibling : owner.previousSibling);
    var nextSib = owner.nextSibling;
    owner.remove();

    var targetNode = null, targetOffset = 0;
    if (caretSpec) {
      if (caretSpec.region === 'open') {
        if (openSpan && openSpan.firstChild) {
          targetNode = openSpan.firstChild;
          targetOffset = Math.max(0, Math.min(caretSpec.offset, openTxt.length));
        } else if (firstMoved && firstMoved.nodeType === 3) {
          targetNode = firstMoved; targetOffset = 0;
        } else if (prevSib && prevSib.nodeType === 3) {
          targetNode = prevSib; targetOffset = prevSib.nodeValue.length;
        } else {
          targetNode = parent; targetOffset = firstMoved ? Array.prototype.indexOf.call(parent.childNodes, firstMoved) : 0;
        }
      } else if (caretSpec.region === 'close') {
        if (closeSpan && closeSpan.firstChild) {
          targetNode = closeSpan.firstChild;
          targetOffset = Math.max(0, Math.min(caretSpec.offset, closeTxt.length));
        } else if (lastMoved && lastMoved.nodeType === 3) {
          targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length;
        } else if (nextSib && nextSib.nodeType === 3) {
          targetNode = nextSib; targetOffset = 0;
        } else {
          targetNode = parent; targetOffset = lastMoved ? Array.prototype.indexOf.call(parent.childNodes, lastMoved) + 1 : parent.childNodes.length;
        }
      } else if (caretSpec.region === 'contentStart') {
        if (firstMoved && firstMoved.nodeType === 3) { targetNode = firstMoved; targetOffset = 0; }
        else if (openSpan && openSpan.firstChild) { targetNode = openSpan.firstChild; targetOffset = openTxt.length; }
        else { targetNode = parent; targetOffset = firstMoved ? Array.prototype.indexOf.call(parent.childNodes, firstMoved) : 0; }
      } else if (caretSpec.region === 'contentEnd') {
        if (lastMoved && lastMoved.nodeType === 3) { targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length; }
        else if (closeSpan && closeSpan.firstChild) { targetNode = closeSpan.firstChild; targetOffset = 0; }
        else { targetNode = parent; targetOffset = lastMoved ? Array.prototype.indexOf.call(parent.childNodes, lastMoved) + 1 : parent.childNodes.length; }
      } else if (caretSpec.region === 'preserve') {
        if (caretSpec.node === owner) {
          if (caretSpec.offset === 0) {
            if (firstMoved && firstMoved.nodeType === 3) { targetNode = firstMoved; targetOffset = 0; }
            else if (openSpan && openSpan.firstChild) { targetNode = openSpan.firstChild; targetOffset = openTxt.length; }
          } else {
            if (lastMoved && lastMoved.nodeType === 3) { targetNode = lastMoved; targetOffset = lastMoved.nodeValue.length; }
            else if (closeSpan && closeSpan.firstChild) { targetNode = closeSpan.firstChild; targetOffset = 0; }
          }
        } else if (caretSpec.node && caretSpec.node.isConnected) {
          targetNode = caretSpec.node;
          targetOffset = caretSpec.offset;
        }
      }
    }

    if (!parent.textContent && !parent.querySelector('img,input,svg,math,br')) {
      var emptyZw = document.createTextNode('\u200b');
      parent.appendChild(emptyZw);
      targetNode = emptyZw;
      targetOffset = 0;
    }

    if (!opts.noCaret && targetNode && sel) {
      restoreViewFocus(view);
      try {
        var rFin = document.createRange();
        var maxOff = targetNode.nodeType === 3 ? targetNode.nodeValue.length : targetNode.childNodes.length;
        rFin.setStart(targetNode, Math.max(0, Math.min(targetOffset, maxOff)));
        rFin.collapse(true);
        sel.removeAllRanges();
        sel.addRange(rFin);
      } catch (_) {}
    }
    mergeAdjacentRawDelims(parent);
    if (!opts.quiet) {
      this.markChanged();
      if (view && !opts.skipContext) this.updateContext();
    }
    return true;
  };

  Editor.prototype.convertInlineOwner = function (owner, newTag, openTxt, closeTxt) {
    if (!owner || !owner.parentNode) return false;
    this.syncRichHistoryCaret(owner.closest('.mf-view'));
    var group = this.inlineMarkerGroupFor(owner);
    var sel = global.getSelection();
    var savedNode = sel && sel.rangeCount ? sel.anchorNode : null;
    var savedOff = sel && sel.rangeCount ? sel.anchorOffset : 0;
    var newEl = document.createElement(newTag.toLowerCase());
    var inlineId = owner.getAttribute('data-mf-inline-id');
    if (inlineId) newEl.setAttribute('data-mf-inline-id', inlineId);
    newEl.setAttribute('data-mf-open', openTxt);
    newEl.setAttribute('data-mf-close', closeTxt);
    if (owner.classList.contains('mf-has-markers')) newEl.classList.add('mf-has-markers');
    if (owner.classList.contains('mf-inline-context')) newEl.classList.add('mf-inline-context');
    while (owner.firstChild) newEl.appendChild(owner.firstChild);
    owner.parentNode.replaceChild(newEl, owner);
    if (group) group.owner = newEl;
    if (this._marked) {
      var mIdx = this._marked.indexOf(owner);
      if (mIdx >= 0) this._marked[mIdx] = newEl;
    }
    if (sel && savedNode) {
      var restoreNode = savedNode === owner ? newEl : savedNode;
      if (restoreNode.isConnected) {
        try {
          var rr = document.createRange();
          rr.setStart(restoreNode, savedOff);
          rr.collapse(true);
          sel.removeAllRanges();
          sel.addRange(rr);
        } catch (_) {}
      }
    }
    this.markChanged();
    this.updateContext();
    return newEl;
  };

  // Only one delimiter may have extra text. Text on its outer side
  // belongs to the paragraph, text on the inner side to the formatted
  // body (or the URL at the closing parenthesis of a link).
  function spill(editor,view,group,open,close) {
    const {owner,spans,defaults} = group;
    const link = !!spans.url, paired = isPairedInlineOwner(owner);
    let left = defaults.open, right = defaults.close;
    if (paired) {
      const style = MF.inline.byTag[owner.tagName];
      left = style.open;
      right = style.close;
      const intact = style.pattern && [open,close].find(value => style.pattern.test(value));
      if (intact) left = right = intact;
    }
    const opening = close === right;
    if (!opening && open !== left) return false;
    const role = opening ? 'open' : 'close', span = spans[role];
    const value = opening ? open : close, expected = opening ? left : right;
    if (!span?.isConnected || !expected || value.length <= expected.length) return false;
    // Repeated brackets outside a footnote still belong to the prose.
    const note = owner.classList.contains('mf-fnref');
    const after = note ? !opening : value.startsWith(expected);
    if (after ? !value.startsWith(expected) : !value.endsWith(expected)) return false;
    const text = after ? value.slice(expected.length) : value.slice(0,-expected.length);
    if (!note && (expected.includes('<') ? /[<>/]/.test(text) : text.includes(expected[0]))) return false;
    const inside = opening === after;
    const label = group.kind === 'refLink' && (opening || !spans.ref);
    if (inside && !paired && !link && !label) return false;
    span.textContent = expected;
    if (paired) owner.setAttribute('data-mf-'+role,expected);
    else owner.removeAttribute('data-mf-'+role);
    if (inside && link && !opening) {
      const url = cleanDelimiterVal(spans.url.textContent)+text;
      spans.url.textContent = url;
      owner.dataset.mfUrl = url;
      owner.setAttribute('href',MF.inline.resolveUrl(url,editor.ui.getRenderOpts()));
      editor.placeCaretInSpan(spans.url,url.length);
      return true;
    }
    const parent = inside ? owner : span.parentNode;
    const ref = inside ? (after ? owner.firstChild : null) : (after ? span.nextSibling : span);
    let target = after ? ref : (ref ? ref.previousSibling : parent.lastChild);
    if (target?.nodeType !== 3 || (!inside && !paired)) {
      target = parent.insertBefore(document.createTextNode(''),ref);
    }
    target.data = after ? text+target.data.replace(/^\u200b+/,'') : target.data.replace(/\u200b+$/,'')+text;
    setCollapsedCaret(target,after ? text.length : target.length);
    if (paired) {
      editor.markChanged();
      editor.updateContext();
    } else editor.normalizeLevel1Input(view,text);
    return true;
  }

  Editor.prototype.reconcileInlineMarkers = function (view) {
    if (!view || view.contentEditable !== 'true') return false;
    var groups = (this._inlineMarkerGroups || []).slice();
    var mutated = false;
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i], owner = group.owner;
      if (!owner.isConnected || !view.contains(owner)) {
        this.removeMarkerGroup(group);
        mutated = true;
        continue;
      }
      const {spans,defaults} = group;
      if (owner.tagName === 'A' && (group.direct || group.kind === 'refLink')) {
        const open = markerText(spans.open), close = markerText(spans.close);
        const sep = markerText(spans.sep);
        // Blink can append the first address character to the separator.
        // Keep the delimiter intact and put the caret beside the new text.
        if (spans.sep && open === defaults.open && close === defaults.close &&
            sep !== defaults.sep && sep.startsWith(defaults.sep)) {
          const extra = sep.slice(defaults.sep.length), field = spans.url || spans.ref;
          if (field?.isConnected && !/[\[\]()<>\s]/.test(extra)) {
            spans.sep.textContent = defaults.sep;
            owner.removeAttribute('data-mf-sep');
            field.textContent = extra + markerText(field);
            this.syncMarkerState(field);
            this.placeCaretInSpan(field,extra.length);
            mutated = true;
          }
        }
        if (group.kind === 'refLink' && (open !== defaults.open || close !== defaults.close) &&
            (!spans.sep || sep === defaults.sep) && spill(this,view,group,open,close)) {
          mutated = true;
          continue;
        }
      }
      if (group.kind && this.reconcileExtendedMarkers) {
        if (this.reconcileExtendedMarkers(view, group)) mutated = true;
        continue;
      }
      const open = markerText(spans.open), close = markerText(spans.close);
      if (owner.classList.contains('mf-fnref')) {
        if (open === defaults.open && close === defaults.close) continue;
        if (!spill(this,view,group,open,close)) {
          const sel = global.getSelection();
          const start = sel?.isCollapsed ? caretOffsetInElement(spans.open,sel) : -1;
          const end = sel?.isCollapsed ? caretOffsetInElement(spans.close,sel) : -1;
          const length = open.length + visibleTextLength(owner.textContent,owner);
          this.unwrapFootnoteRef(owner,start >= 0 ? start : length + Math.max(0,end));
        }
        mutated = true;
      } else if (isPairedInlineOwner(owner)) {
        const decision = classifyPairedDelimiters(owner,open,close);
        if (decision.valid) continue;
        if (decision.convert) this.convertInlineOwner(owner,decision.convert,open,close);
        else if (!spill(this,view,group,open,close)) this.unwrapInlineOwner(owner,null);
        mutated = true;
      } else if (owner.tagName === 'A') {
        const sep = markerText(spans.sep), url = markerText(spans.url);
        if (url !== this.linkUrl(owner)) {
          owner.dataset.mfUrl = url;
          owner.setAttribute('href',MF.inline.resolveUrl(url,this.ui.getRenderOpts()));
        }
        if (sep === defaults.sep && open === defaults.open && close === defaults.close) continue;
        if (sep !== defaults.sep || !spill(this,view,group,open,close)) {
          let index = 1, offset = null;
          for (const [i,span] of [spans.open,null,spans.sep,spans.url,spans.close].entries()) {
            const pos = caretOffsetInElement(span,global.getSelection());
            if (pos >= 0) { index = i; offset = pos; break; }
          }
          this.unwrapOwnerToRawTokens(owner,[
            {text:open,raw:true},{nodes:[...owner.childNodes]},{text:sep,raw:true},
            {text:url,raw:false},{text:close,raw:true}
          ],index,offset);
        }
        mutated = true;
      } else if (owner.matches('.katex,.mf-math,.mf-math-inline')) {
        if (open === defaults.open && close === defaults.close) continue;
        if (!spill(this,view,group,open,close)) {
          const tex = MF.editContent.extractMathTex(owner);
          const sel = global.getSelection(), start = caretOffsetInElement(spans.open,sel), end = caretOffsetInElement(spans.close,sel);
          this.unwrapOwnerToRawTokens(owner,[
            {text:open,raw:true},{text:tex,raw:false},{text:close,raw:true}
          ],start >= 0 ? 0 : 2,start >= 0 ? start : end >= 0 ? end : close.length);
        }
        mutated = true;
      }
    }
    return mutated;
  };

  // Snapshots and marker dismissal must strip exactly the same temporary
  // attributes. Preserve non-default delimiter spellings and empty values.
  function clearMarkerDefaults(owner,source = owner) {
    function trim(role,value) {
      const attr = 'data-mf-'+role;
      if (owner.getAttribute(attr) === value) owner.removeAttribute(attr);
    }
    let defaults;
    if (owner.hasAttribute('data-mf-raw-open')) {
      trim('raw-close','</'+owner.tagName.toLowerCase()+'>');
      return;
    }
    // A snapshot may only have copied the element's attributes. Its
    // source still knows whether CODE is inside a fenced block.
    if (isPairedInlineOwner(source) || owner.classList.contains('mf-fnref')) defaults = inlineDefaultDelimiters(owner);
    else if (isAngleAutolinkOwner(owner)) defaults = {open:'<',close:'>'};
    else if (isRefLinkOwner(owner)) defaults = reference(owner,{open:'['}).defaults;
    if (!defaults) return;
    trim('open',defaults.open);
    trim('close',defaults.close);
    if (defaults.sep) trim('sep',defaults.sep);
  }

  function finishMarker(editor,owner) {
    if (owner.classList.contains('mf-fnref')) {
      const open = owner.dataset.mfOpen ?? '[^', close = owner.dataset.mfClose ?? ']';
      const body = sourceText(owner.textContent,owner);
      if (open !== '[^' || close !== ']' || !body || /[\s\]]/.test(body)) {
        const parent = owner.parentNode;
        owner.replaceWith(...buildUnwrappedFootnoteNodes(open,body,close));
        mergeAdjacentRawDelims(parent);
        return;
      }
      editor.syncFootnoteRef(owner);
    } else if (isPairedInlineOwner(owner)) {
      const spec = inlineDefaultDelimiters(owner);
      const openTxt = cleanDelimiterVal(owner.dataset.mfOpen ?? spec.open);
      const closeTxt = cleanDelimiterVal(owner.dataset.mfClose ?? spec.close);
      const decision = classifyPairedDelimiters(owner,openTxt,closeTxt);
      if (decision.unwrap) return editor.unwrapInlineOwner(owner,null,{noCaret:true,quiet:true,openTxt,closeTxt});
      if (decision.convert) return editor.convertInlineOwner(owner,decision.convert,openTxt,closeTxt);
    }
    clearMarkerDefaults(owner);
  }

  // A revealed URL or an unconfirmed IME candidate can narrow another
  // column and wrap every row above the caret. Both borrow the reading
  // proportions until the next context update. The active row may grow.
  function holdColumnWidths(owner) {
    const table = owner?.closest('table.mf-table');
    const cells = table?.rows[0]?.cells;
    if (!cells?.length) return;
    const first = table.firstElementChild;
    if (first.tagName === 'COLGROUP') {
      if (!first.classList.contains('mf-marker-columns')) return;
      if (first.childElementCount === cells.length) return first;
      first.remove();
    }
    const widths = Array.from(cells,c => c.getBoundingClientRect().width);
    const total = widths.reduce((sum,width) => sum+width,0);
    if (!total) return;
    const columns = document.createElement('colgroup');
    columns.className = 'mf-marker-columns';
    for (const width of widths) {
      const col = document.createElement('col');
      col.style.width = (100*width/total)+'%';
      columns.append(col);
    }
    table.prepend(columns);
    return columns;
  }

  Editor.prototype.updateInlineMarkers = function (view,marked) {
    this.syncMarkerState();
    const active = view && this.rich && this.activeView() === view;
    const keep = [];
    for (const group of this._inlineMarkerGroups || []) {
      const {owner} = group;
      if (active && marked.includes(owner)) {
        keep.push(group);
        continue;
      }
      detachMarkers(group);
      if (!this.mouseSelecting && owner.isConnected) finishMarker(this,owner);
    }
    this._inlineMarkerGroups = keep;
    const root = view || this.activeView();
    if (root?.isConnected) {
      const alive = new Set();
      for (const group of keep) {
        if (group.bar) alive.add(group.bar);
        for (const span of Object.values(group.spans)) alive.add(span);
      }
      const columns = active && holdColumnWidths(marked[0]);
      if (columns) alive.add(columns);
      for (const el of root.querySelectorAll('.mf-delimiter,.mf-marker-columns')) if (!alive.has(el)) el.remove();
    }
    if (!active) return;
    for (const owner of marked) if (!this.inlineMarkerGroupFor(owner)) this.createInlineMarkers(owner);
  };

  Editor.prototype.inlineEdge = function (owner,atStart,requireText) {
    const walker = document.createTreeWalker(owner,NodeFilter.SHOW_TEXT);
    let edge;
    for (let n; (n = walker.nextNode());) {
      if (n.parentElement.closest('.mf-delimiter') || (requireText && !visibleTextLength(n.data))) continue;
      edge = n;
      if (atStart) break;
    }
    return edge;
  };

  Editor.prototype.placeCaretInInlineOwner = function (owner,atStart) {
    if (!owner?.isConnected) return false;
    const node = this.inlineEdge(owner,atStart) || owner;
    global.getSelection().collapse(node,atStart ? 0 : node.length ?? node.childNodes.length);
    this.updateContext();
    return true;
  };
  Editor.prototype.applyPairedDelimiterMutation = function (owner, role, newRoleText, caretOffset) {
    const group = this.inlineMarkerGroupFor(owner), span = group?.spans[role];
    if (span?.isConnected) span.textContent = newRoleText;
    const openTxt = role === 'open' ? newRoleText : pairedText(owner,group,'open');
    const closeTxt = role === 'close' ? newRoleText : pairedText(owner,group,'close');
    owner.setAttribute('data-mf-open', openTxt);
    owner.setAttribute('data-mf-close', closeTxt);
    var decision = classifyPairedDelimiters(owner, openTxt, closeTxt);
    if (decision.unwrap) {
      this.unwrapInlineOwner(owner, { region: role, offset: caretOffset }, { openTxt: openTxt, closeTxt: closeTxt });
      return true;
    }
    if (decision.convert) {
      var converted = this.convertInlineOwner(owner, decision.convert, openTxt, closeTxt);
      var newGrp = this.inlineMarkerGroupFor(converted);
      if (newGrp && newGrp.spans[role]) this.placeCaretInSpan(newGrp.spans[role], caretOffset);
      return true;
    }
    if (span?.isConnected) this.placeCaretInSpan(span,caretOffset);
    this.markChanged();
    return true;
  };

  // An inside Backspace edits the opening marker. From outside the
  // same Backspace touches the closing marker of the preceding owner.
  Editor.prototype.handlePairedOwnerBoundaryKey = function (e,view,edge,anchorEl,htmlOwner) {
    const {backward,arrow,near} = edge;
    const matches = htmlOwner || isPairedInlineOwner;
    let owner = anchorEl;
    while (owner && owner !== view && !matches(owner)) owner = owner.parentElement;
    const inside = owner && owner !== view && !anchorEl.closest('.mf-delimiter') && this.richBoundary(owner,backward);
    const opening = inside ? backward : !backward;
    const role = opening ? 'open' : 'close';
    let span;
    if (!inside) {
      if (near?.nodeType !== 1) return false;
      if (near.matches('.mf-delimiter-' + role)) span = near;
      owner = span ? markerOwner(view,span) : near;
      if (!matches(owner)) return false;
    }
    let group = this.inlineMarkerGroupFor(owner);
    if (!span && !group && (inside || htmlOwner)) {
      this.updateContext();
      group = this.inlineMarkerGroupFor(owner);
    }
    if (!span && group?.spans[role]?.isConnected) span = group.spans[role];
    if (!span && (arrow || htmlOwner)) return false;
    const value = span ? markerText(span) : cleanDelimiterVal(owner.getAttribute('data-mf-' + role) ??
      inlineDefaultDelimiters(owner)[role]);
    if (!value && (!arrow || inside || htmlOwner)) return false;
    e.preventDefault();
    if (arrow) {
      if (value) this.placeCaretInSpan(span,backward ? value.length-1 : 1);
      else this.placeCaretInInlineOwner(owner,!backward);
    } else {
      const text = backward ? value.slice(0,-1) : value.slice(1);
      const offset = backward ? text.length : 0;
      if (htmlOwner) {
        span.textContent = text;
        this.placeCaretInSpan(span,offset);
        this.reconcileExtendedMarkers(view,group);
      } else this.applyPairedDelimiterMutation(owner,role,text,offset);
    }
    return true;
  };

  MF.markers = Object.freeze({clearMarkerDefaults,holdColumnWidths,
    cleanDelimiterVal,markerText,isPairedInlineOwner,inlineDefaultDelimiters,
    ASCII_PUNCT,RAW_HTML_SINGLE_EXACT_RE,RAW_HTML_OPEN_EXACT_RE,RAW_HTML_CLOSE_EXACT_RE,RAW_HTML_IMG_EXACT_RE,
    isEscapeOwner,isEntityOwner,isRawHtmlOwner,makeEscapeSpan,makeRawDelim,makeInlineHtmlRaw,buildUnwrappedTagNodes,
    imageFieldSource,applySanitizedRawAttrs,restoreViewFocus,setCollapsedCaret,caretOffsetInElement,
    mergeAdjacentRawDelims,cleanTextOnly,placeCaretAtLinearOffset,buildUnwrappedFootnoteNodes
  });
})(typeof window !== 'undefined' ? window : globalThis);
