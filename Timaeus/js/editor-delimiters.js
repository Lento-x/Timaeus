/* Reconcile edited Markdown delimiters and route their navigation keys. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {STRUCTURAL_HISTORY} = MF.editSession;
  const {cleanDelimiterVal,isPairedInlineOwner,ASCII_PUNCT,
    RAW_HTML_SINGLE_EXACT_RE,RAW_HTML_OPEN_EXACT_RE,RAW_HTML_CLOSE_EXACT_RE,RAW_HTML_IMG_EXACT_RE,
    isEscapeOwner,isEntityOwner,isRawHtmlOwner,makeRawDelim,makeInlineHtmlRaw,buildUnwrappedTagNodes,
    imageFieldSource,applySanitizedRawAttrs,makeEscapeSpan,restoreViewFocus,setCollapsedCaret,
    caretOffsetInElement,mergeAdjacentRawDelims,cleanTextOnly,placeCaretAtLinearOffset} = MF.markers;
  const {ENTITY_EXACT_RE,ENTITY_SPACE_RE,ENTITY_ZW_RE,PHRASING_HTML:RAW_HTML_PHRASING_RE,graphemeStep:step,cutEdge} = MF.inline;

  function lookupRefDef(editor, label) {
    var opts = editor.ui.getRenderOpts();
    var refs = opts && opts.refs;
    if (!refs) return null;
    var key = MF.normalizeRefLabel ? MF.normalizeRefLabel(label) : String(label || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return Object.prototype.hasOwnProperty.call(refs, key) ? refs[key] : null;
  }

  /* ====================================================================== *
   * Unescape & Extended Delimiter Reconciliation (Level 2)
   * ====================================================================== */
  Editor.prototype.unescapeNode = function (owner) {
    if (!owner?.parentNode) return false;
    const view = owner.closest('.mf-view'), parent = owner.parentNode;
    this.syncRichHistoryCaret(view);
    this.removeMarkerGroup(this.inlineMarkerGroupFor(owner));
    const ch = cleanTextOnly(owner.textContent);
    if (ch) {
      const raw = makeRawDelim(ch);
      owner.replaceWith(raw);
      restoreViewFocus(view);
      setCollapsedCaret(raw.firstChild,0);
      mergeAdjacentRawDelims(parent);
      if (view) this.reconcileLevel2Source(view);
    } else owner.remove();
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  // At the visible text level an escape and a character entity are both
  // one unit. Rejoin their neighbours without moving past the next glyph.
  Editor.prototype.deleteInlineCharacter = function (owner) {
    if (!owner?.parentNode) return false;
    const view = owner.closest('.mf-view'), parent = owner.parentNode;
    this.syncRichHistoryCaret(view);
    this.removeMarkerGroup(this.inlineMarkerGroupFor(owner));
    const prev = owner.previousSibling, next = owner.nextSibling;
    owner.remove();
    restoreViewFocus(view);
    if (prev?.nodeType === 3 && next?.nodeType === 3) {
      const left = cleanTextOnly(prev.data);
      prev.data = left + cleanTextOnly(next.data);
      next.remove();
      setCollapsedCaret(prev,left.length);
    } else if (prev?.nodeType === 3) setCollapsedCaret(prev,prev.length);
    else if (next?.nodeType === 3) setCollapsedCaret(next,0);
    else setCollapsedCaret(parent.insertBefore(document.createTextNode('\u200b'),next),0);
    this.markChanged({kind:'delete'});
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.unwrapEntityNode = function (owner,text,offset) {
    if (!owner?.parentNode) return false;
    if (!text) return this.deleteInlineCharacter(owner);
    const view = owner.closest('.mf-view'), node = document.createTextNode(text);
    this.removeMarkerGroup(this.inlineMarkerGroupFor(owner));
    owner.replaceWith(node);
    restoreViewFocus(view);
    setCollapsedCaret(node,offset ?? node.length);
    this.markChanged(STRUCTURAL_HISTORY);
    if (view) this.updateContext();
    return true;
  };

  Editor.prototype.applyHeadingMarkerEdit = function (headingEl, group, newText, caretOffset, role = 'heading') {
    if (!headingEl || !headingEl.parentNode) return false;
    var view = headingEl.closest('.mf-view');
    var normalized = cleanDelimiterVal(newText).replace(/\u00a0/g, ' ');
    var curLvl = parseInt(headingEl.tagName.slice(1), 10) || 1;
    var span = group.spans[role];
    const tail = role === 'headingTail';
    const match = !tail && /^ {0,3}(#{1,6})[ \t]+$/.exec(normalized);
    if (match || tail) {
      let nextLvl = match ? match[1].length : curLvl;
      if (group.setext) {
        if (/^ {0,3}=+[ \t]*$/.test(normalized)) nextLvl = 1;
        if (/^ {0,3}-+[ \t]*$/.test(normalized)) nextLvl = 2;
      }
      group.defaults[role] = normalized;
      const prefix = group.defaults.heading ?? '';
      const suffix = (group.setext ? '\n' : '') + (group.defaults.headingTail || '');
      // An unfinished underline is still authored text. Do not replace
      // it with a generated ATX heading while the writer is changing it.
      if (prefix === '#'.repeat(nextLvl)+' ' && !suffix) delete headingEl.dataset.mfHeading;
      else headingEl.dataset.mfHeading = JSON.stringify({prefix,suffix,edited:true});
      if (span && span.textContent !== normalized) span.textContent = normalized;
      if (nextLvl !== curLvl) {
        var nextH = document.createElement('h' + nextLvl);
        for (const attr of headingEl.attributes) nextH.setAttribute(attr.name,attr.value);
        nextH.classList.replace('mf-h'+curLvl,'mf-h'+nextLvl);
        while (headingEl.firstChild) nextH.appendChild(headingEl.firstChild);
        headingEl.parentNode.replaceChild(nextH, headingEl);
        group.owner = nextH;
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
    var p = document.createElement('p');
    p.className = 'mf-p';
    while (headingEl.firstChild) p.appendChild(headingEl.firstChild);
    if (group.defaults.headingTail) p.append(makeRawDelim(group.defaults.headingTail));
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
        this.unescapeNode(owner);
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
        this.deleteInlineCharacter(owner);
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
      for (const role of group.order) {
        const span = group.spans[role];
        const value = span?.isConnected ? cleanDelimiterVal(span.textContent).replace(/\u00a0/g,' ') : '';
        if (value === group.defaults[role]) continue;
        const sel = global.getSelection();
        const off = span?.contains(sel?.anchorNode) ? caretOffsetInElement(span,sel) : null;
        return this.applyHeadingMarkerEdit(owner,group,value,off,role);
      }
      return false;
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
            this.createInlineMarkers(owner);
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
        var fullTag = imageFieldSource(riVal,riSp);
        if (fullTag !== owner.getAttribute('data-mf-raw-html')) {
          owner.setAttribute('data-mf-raw-html', fullTag);
          applySanitizedRawAttrs(owner, fullTag, this.ui.getRenderOpts());
        }
        return false;
      }
      // Broken or deleted <img ...> delimiter -> unwrap to muted '<' + dark text!
      var selI = global.getSelection();
      var riOff = riSp && selI && selI.rangeCount && riSp.contains(selI.anchorNode) ? caretOffsetInElement(riSp, selI) : riVal.length;
      var fullBroken = imageFieldSource(riVal,riSp);
      if (riSp?._imageFold && riOff > riSp._imageFold.gap) riOff += fullBroken.length-riVal.length;
      var parentI = owner.parentNode;
      this.syncRichHistoryCaret(view);
      this.removeMarkerGroup(group);
      var brokenNodes = buildUnwrappedTagNodes(fullBroken);
      var afterRefI = owner.nextSibling;
      if (brokenNodes.length) {
        var fragI = document.createDocumentFragment();
        for (var bi = 0; bi < brokenNodes.length; bi++) fragI.appendChild(brokenNodes[bi]);
        parentI.replaceChild(fragI, owner);
        restoreViewFocus(view);
        placeCaretAtLinearOffset(brokenNodes, riOff < 0 ? fullBroken.length : riOff);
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
      var isep = group.spans.sep?.isConnected ? group.spans.sep.textContent.replace(/\u200b/g,'') : '';
      var ic = group.spans.close?.isConnected ? group.spans.close.textContent.replace(/\u200b/g,'') : '';
      var iurl = group.isRef ? '' : (group.fullUrl || '');
      var iref = group.isRef && group.spans.ref && group.spans.ref.isConnected ? cleanDelimiterVal(group.spans.ref.textContent) : (owner.getAttribute('data-mf-ref') || '');

      owner.setAttribute('alt', ia);
      if (group.isRef && group.style === 'full') {
        var rDef = lookupRefDef(this, iref);
        if (rDef) owner.setAttribute('src', MF.inline.resolveUrl(rDef.url, this.ui.getRenderOpts(), true));
      }

      // Deleting '!' from '![' converts Image into Link!
      if (io === '[' && ((!group.isRef && isep === group.defaults.sep && ic === group.defaults.close) ||
          (group.isRef && ((group.style === 'full' && isep === '][' && ic === ']') ||
            (group.style === 'collapsed' && ic === '][]') || (group.style === 'shortcut' && ic === ']'))))) {
        this.removeMarkerGroup(group);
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
          for (const attr of ['title','data-mf-link-source']) {
            if (owner.hasAttribute(attr)) aEl.setAttribute(attr,owner.getAttribute(attr));
          }
          aEl.textContent = ia;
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
        : (io === '![' && isep === group.defaults.sep && ic === group.defaults.close);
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

    this.removeMarkersWithin(owner);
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
        placeCaretAtLinearOffset(openNodes, caretOff == null ? openTxt.length : caretOff);
      } else if (bodyNodes.length && bodyNodes[0].nodeType === 3) {
        setCollapsedCaret(bodyNodes[0], 0);
      } else if (bodyNodes.length) {
        setCollapsedCaret(parent, Array.prototype.indexOf.call(parent.childNodes, bodyNodes[0]));
      } else if (afterRef && afterRef.nodeType === 3) {
        setCollapsedCaret(afterRef, 0);
      }
    } else if (caretRegion === 'close') {
      if (closeNodes.length) {
        placeCaretAtLinearOffset(closeNodes, caretOff == null ? closeTxt.length : caretOff);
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
   * Keyboard & Caret Navigation for Extended Muted Delimiters
   * ====================================================================== */
  function escapeKey(editor,e,view,span,owner,sel) {
    const pos = sel.isCollapsed ? caretOffsetInElement(span,sel) : 0;
    const text = cleanDelimiterVal(span.textContent);
    const end = pos >= text.length;
    if (e.key === 'Enter' || (sel.isCollapsed && !e.shiftKey && e.key === 'ArrowRight' && end)) {
      e.preventDefault();
      if (end && owner.nextSibling?.nodeType === 3) return beside(editor,owner,false);
      if (owner.firstChild) setCollapsedCaret(owner.firstChild,end ? owner.firstChild.length : 0);
      editor.updateContext();
      return true;
    }
    if (!sel.isCollapsed) return false;
    if (e.key === 'Delete') {
      e.preventDefault();
      if (end) editor.deleteInlineCharacter(owner);
      else editor.unescapeNode(owner);
      return true;
    }
    if (pos === 0 && (e.key === 'Backspace' || (e.key === 'ArrowLeft' && !e.shiftKey))) {
      if (!adjacentText(editor,span,true,e.key === 'Backspace')) return false;
    } else if (pos > 0 && e.key === 'Backspace') {
      if (text.length === 1) editor.unescapeNode(owner);
      else {
        const from = step(text,pos,true);
        span.textContent = text.slice(0,from)+text.slice(pos);
        editor.placeCaretInSpan(span,from);
        editor.reconcileInlineMarkers(view);
      }
    } else return false;
    e.preventDefault();
    return true;
  }
  function beside(editor,edge,back,skipPad = true) {
    const {node,offset} = MF.editContent.besidePoint(edge,back,skipPad);
    setCollapsedCaret(node,offset);
    editor.updateContext();
    return true;
  }

  function adjacentText(editor,delimiter,back,remove) {
    const node = back ? delimiter.previousSibling : delimiter.nextSibling;
    if (node?.nodeType !== 3) return false;
    if (!remove) {
      const start = back ? node.length : Number(node.data.startsWith('\u200b'));
      setCollapsedCaret(node,step(node.data,start,back));
      editor.updateContext();
      return true;
    }
    const value = node.data.replace(/\u200b/g,'');
    if (!value) return false;
    node.data = cutEdge(value,back);
    editor.placeCaretInSpan(delimiter,back ? 0 : cleanDelimiterVal(delimiter.textContent).length);
    editor.markChanged({kind:'delete'});
    return true;
  }

  function deleteOwnerEdge(editor,owner,back) {
    const node = editor.inlineEdge(owner,!back,true);
    if (!node) return editor.placeCaretInInlineOwner(owner,!back);
    const text = node.data.replace(/\u200b/g,'');
    node.data = cutEdge(text,back);
    setCollapsedCaret(node,back ? node.length : 0);
    editor.markChanged({kind:'delete'});
    editor.updateContext();
    return true;
  }

  function editMarker(editor,view,group,delimiter,role,text,offset) {
    if (group.kind === 'heading') return editor.applyHeadingMarkerEdit(group.owner,group,text,offset,role);
    if (isPairedInlineOwner(group.owner)) {
      return editor.applyPairedDelimiterMutation(group.owner,role,text,offset);
    }
    delimiter.textContent = text;
    editor.placeCaretInSpan(delimiter,offset);
    if (!group.kind) editor.syncMarkerState();
    const changed = group.kind ? editor.reconcileExtendedMarkers(view,group) : editor.reconcileInlineMarkers(view);
    if (!changed) editor.markChanged({kind:'delete'});
    return true;
  }

  Editor.prototype.handleDelimiterKey = function (e,view,delimiter,owner) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const sel = global.getSelection(), group = this.inlineMarkerGroupFor(owner);
    if (!sel?.rangeCount || !group || owner.matches('.mf-fnref')) return false;
    if (isEscapeOwner(owner)) return escapeKey(this,e,view,delimiter,owner,sel);
    const {kind,spans,bar} = group, role = delimiter.dataset.mfRole;
    const pair = isPairedInlineOwner(owner), html = kind === 'rawHtml', heading = kind === 'heading';
    const math = owner.matches('.katex,.mf-math,.mf-math-inline');
    const link = !kind && owner.tagName === 'A' && !owner.closest('.mf-fnref');
    const image = kind === 'image' || kind === 'rawImg', entity = isEntityOwner(owner);
    if (image && (!bar || !sel.isCollapsed)) return false;
    if (!pair && !html && !heading && !math && !image && !entity && !link && kind !== 'angle' && kind !== 'refLink') return false;

    const back = e.key === 'Backspace' || e.key === 'ArrowLeft';
    const remove = e.key === 'Backspace' || e.key === 'Delete';
    const arrow = !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
    const open = role === 'open';
    if (e.key === 'Enter') {
      e.preventDefault();
      if (heading) {
        if (delimiter.nextSibling?.nodeType === 3) setCollapsedCaret(delimiter.nextSibling,0);
        else this.placeCaret(owner,true);
        return true;
      }
      if (image) return beside(this,owner,false,false);
      if (entity || math) return beside(this,delimiter,math && open);
      if (link && !open) return beside(this,spans.close || owner,false);
      if ((kind === 'angle' || kind === 'refLink') && role === 'close') {
        const end = spans.close || owner;
        if (end.nextSibling?.nodeType === 3) return beside(this,end,false);
      }
      return this.placeCaretInInlineOwner(owner,open);
    }
    if (!remove && !arrow) return false;
    const text = cleanDelimiterVal(delimiter.textContent).replace(/\u00a0/g,' ');
    if (!sel.isCollapsed) {
      if (!remove || !(pair || html || heading)) return false;
      const range = sel.getRangeAt(0);
      if (!delimiter.contains(range.commonAncestorContainer)) return false;
      const prefix = document.createRange();
      prefix.selectNodeContents(delimiter);
      prefix.setEnd(range.startContainer,range.startOffset);
      const start = cleanDelimiterVal(prefix.toString()).length;
      const end = start + cleanDelimiterVal(range.toString()).length;
      e.preventDefault();
      return editMarker(this,view,group,delimiter,role,text.slice(0,start)+text.slice(end),start);
    }
    const pos = caretOffsetInElement(delimiter,sel);
    if (pos < 0) return false;
    let handled = false;
    if (back ? pos > 0 : pos < text.length) {
      // Browser editing owns free-form URLs, image labels and references.
      if (!remove || !(pair || html || heading || math || kind === 'angle' || kind === 'rawImg' ||
          (link && role !== 'url'))) return false;
      const next = step(text,pos,back), from = Math.min(pos,next);
      if (delimiter._imageFold?.gap === from) {
        e.preventDefault();
        this.explainImageFold();
        return true;
      }
      handled = editMarker(this,view,group,delimiter,role,text.slice(0,from)+text.slice(Math.max(pos,next)),from);
    } else if (heading) {
      if (role === 'headingTail') {
        if (!back) { e.preventDefault(); return true; }
        if (arrow) {
          e.preventDefault();
          setCollapsedCaret(owner,Array.prototype.indexOf.call(owner.childNodes,delimiter));
          return true;
        }
        return false;
      }
      if (back) return false;
      handled = adjacentText(this,delimiter,false,remove);
      if (arrow && !handled) { this.placeCaret(owner,true); handled = true; }
    } else if (entity) {
      if (back && remove) handled = this.deleteInlineCharacter(owner);
      else if (back && arrow) {
        const n = owner.firstChild?.nodeType === 3 ? owner.firstChild : owner.previousSibling;
        if (n?.nodeType === 3) setCollapsedCaret(n,n === owner.firstChild ? 0 : n.length);
        this.updateContext();
        handled = true;
      } else if (arrow) handled = adjacentText(this,delimiter,false,false);
    } else if (remove) {
      if (!pair && !html) return false;
      if (back === open) handled = adjacentText(this,delimiter,back,true);
      else handled = html ? this.placeCaretInInlineOwner(owner,open) : deleteOwnerEdge(this,owner,back);
    } else {
      const order = group.order, i = order.indexOf(role);
      if (i < 0) return false;
      const to = order[i+(back ? -1 : 1)];
      if (to === null) handled = this.placeCaretInInlineOwner(owner,!back);
      else if (spans[to]) {
        const span = spans[to];
        this.placeCaretInSpan(span,back ? cleanDelimiterVal(span.textContent).length : 0);
        handled = true;
      } else if (image) handled = beside(this,back ? bar : owner,back,false);
      else if (pair || html || link || math) handled = adjacentText(this,delimiter,back,false);
    }
    if (handled) e.preventDefault();
    return handled;
  };
  Editor.prototype.handleExtendedOwnerBoundaryKey = function (e,view,sel,{backward:back,arrow,near},anchor) {
    const enter = (owner,role,offset) => {
      let group = this.inlineMarkerGroupFor(owner);
      if (!group) {
        this.updateContext();
        group = this.inlineMarkerGroupFor(owner);
      }
      const span = group?.spans[role];
      if (!span?.isConnected) return false;
      const text = cleanDelimiterVal(span.textContent);
      e.preventDefault();
      return this.placeCaretInSpan(span,offset ?? step(text,text.length,true));
    };
    const erase = (owner,unescape) => {
      e.preventDefault();
      return unescape ? this.unescapeNode(owner) : this.deleteInlineCharacter(owner);
    };
    const move = (node,offset) => {
      e.preventDefault();
      setCollapsedCaret(node,offset);
      this.updateContext();
      return true;
    };

    // Escapes reveal a prefix; named entities reveal a suffix.
    const current = anchor.closest('.mf-escape,.mf-entity:not(.mf-entity-zw)');
    if (current && view.contains(current)) {
      const escape = isEscapeOwner(current);
      const pos = caretOffsetInElement(current,sel), len = cleanTextOnly(current.textContent).length;
      const end = pos >= len;
      if (!end && pos !== 0) return false;
      if (!arrow) {
        if (back === end) return erase(current,false);
        return back && escape && erase(current,true);
      }
      if (escape && back) return enter(current,'escape',end ? 1 : 0);
      if (end) return !escape && !back && enter(current,'entity',1);
      const next = current.nextSibling, prev = current.previousSibling;
      if (escape) return next?.nodeType === 3 ? move(next,Number(next.data.startsWith('\u200b'))) : move(current.firstChild,len);
      return back && prev?.nodeType === 3 && move(prev,step(prev.data,prev.length,true));
    }
    if (arrow && !anchor.closest('.mf-delimiter')) {
      const heading = anchor.closest('h1,h2,h3,h4,h5,h6');
      if (heading && view.contains(heading) && this.richBoundary(heading,back) &&
          enter(heading,back ? 'heading' : 'headingTail',back ? undefined : 0)) return true;
    }
    if (this.handlePairedOwnerBoundaryKey(e,view,{backward:back,arrow,near},anchor,isRawHtmlOwner)) return true;
    if (near?.nodeType !== 1) return false;
    const marker = near.matches(back ? '.mf-delimiter-entity' : '.mf-delimiter-escape');
    const owner = marker ? MF.editContent.markerOwner(view,near) : near;
    if (isEscapeOwner(owner)) return arrow ? enter(owner,'escape',1) : erase(owner,marker);
    if (!isEntityOwner(owner)) return false;
    if (arrow) {
      if (back) return enter(owner,'entity');
      return move(owner.firstChild,owner.firstChild?.length || 0);
    }
    if (!marker) return erase(owner,false);
    e.preventDefault();
    near.textContent = cutEdge(cleanDelimiterVal(near.textContent),true);
    this.placeCaretInSpan(near,near.textContent.length);
    this.reconcileExtendedMarkers(view,this.inlineMarkerGroupFor(owner));
    return true;
  };

})(typeof window !== 'undefined' ? window : globalThis);
