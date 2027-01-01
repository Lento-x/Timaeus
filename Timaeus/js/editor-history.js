/*!
 * Timaeus - editor rich & raw undo/redo history engine
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var Editor = MF && MF.Editor;
  if (!Editor) return;
  const {STRUCTURAL_HISTORY,DRAFT_HISTORY_LIMIT,RICH_FIXED_CONTENT} = MF.editSession;
  const {cleanDelimiterVal,clearMarkerDefaults} = MF.markers;
  const {restoreSelectionPoints,sourceText,visibleTextLength,typedSource,RICH_HISTORY_SKIP} = MF.editContent;

  // Each plain edit is one replacement relative to the initial text.
  // No chains to replay, so trimming or branching history cannot orphan it.
  function plainText(view) {
    const p = view.firstChild;
    if (!p || p.nextSibling || p.tagName !== 'P' || p.className !== 'mf-p' ||
        p.attributes.length !== 1 || p.childElementCount) return;
    return p.textContent.replace(/\u200b/g,'');
  }

  function patched(base,change) {
    return base.slice(0,change.from) + change.insert + base.slice(change.to);
  }

  // A layout is shared across consecutive edits until an element, attribute
  // or text boundary changes. Never keep DOM nodes or a chain of patches.
  const supported = /^(?:P|H[1-6]|DIV|BLOCKQUOTE|UL|OL|LI|INPUT|BR|HR|SPAN|A|IMG|STRONG|B|EM|I|S|DEL|STRIKE|U|MARK|CODE|SUP|SUB|PRE|TABLE|THEAD|TBODY|TR|TH|TD)$/;
  const opaque = '[data-mf-raw-open],[data-mf-raw-html],.mf-html';
  const typeset = ':is(.katex,.mf-math-block:not(.mf-math-raw))';
  function captureLayout(root,previous) {
    if (root.querySelector('[data-mf-raw-html],.mf-html')) return;
    const children = [], values = [], structure = [];
    // One read-only pass over the editable tree. Content and parent IDs
    // follow the same order as a cleaned, normalized DOM snapshot.
    let markup = 0;
    function walk(parent,at,parentId) {
      for (let n = parent.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) {
          // Skipped markers and empty caret pads can separate two parts
          // of one logical text node. Never normalize the live selection.
          const value = sourceText(n.data,n);
          if (!value) continue;
          const last = children[children.length-1];
          if (last?.slot !== undefined && last.at === at) values[last.slot] += value;
          else {
            children.push({at,slot:values.length});
            values.push(value);
          }
        } else {
          if (n.nodeType !== 1) return false;
          const attributed = n.hasAttributes();
          if (attributed && n.matches(RICH_HISTORY_SKIP)) continue;
          // Plain phrasing tags retain their authored delimiters as text.
          // Keep active resources and presentation attributes on the full
          // fallback path. Never reconstruct a tag by parsing its source.
          const authored = attributed && n.hasAttribute('data-mf-raw-open');
          if (authored ? !MF.inline.PHRASING_HTML.test(n.tagName) : !supported.test(n.tagName)) return false;
          const attrs = [];
          markup += n.tagName.length*2 + 5;
          const formula = attributed && formulaCopy(n);
          const attributes = attributed && cleanElement(formula || n.cloneNode(false),n).attributes;
          for (let i = 0; attributes && i < attributes.length; i++) {
            const a = attributes[i];
            if (authored && !/^(?:data-mf-raw-(?:open|close)|title|lang|dir)$/.test(a.name)) return false;
            // Attribute names from arbitrary HTML need not be valid for setAttribute.
            if (!/^[a-zA-Z_][\w.:-]*$/.test(a.name) || /^on/i.test(a.name)) return false;
            attrs.push(a.name,a.value);
            markup += a.name.length + a.value.length + 4;
          }
          const index = children.length;
          children.push({at,tag:n.tagName,attrs});
          const childId = structure.length;
          structure.push(parentId + ':' + n.tagName);
          if (!formula && !walk(n,index,childId)) return false;
        }
      }
      return true;
    }
    if (!walk(root,-1,-1)) return;
    const same = previous && previous.children.length === children.length && children.every((node,i) => {
      const old = previous.children[i];
      return node.at === old.at && node.tag === old.tag && node.slot === old.slot && sameArray(node.attrs,old.attrs);
    });
    return {structure:structure.join(','),...snapshotFields(same ? previous : {children,base:values,markup},values)};
  }

  // Only the current edit session knows a text node. The individual undo
  // entries always refer to absolute slots of the shared, detached layout.
  function updateTextSlot(entry,slot,text) {
    const {layout,structure} = entry, base = layout.base[slot];
    const edits = entry.edits.slice();
    let i = edits.findIndex(e => e.slot >= slot);
    if (i < 0) i = edits.length;
    const old = edits[i]?.slot === slot ? edits.splice(i,1)[0] : null;
    const before = old ? patched(base,old) : base;
    if (text !== base) edits.splice(i,0,{slot,...difference(base,text)});
    return {snap:{layout,structure,edits,size:entry.size + text.length - before.length},
      boundary:crossesBoundary(before,text)};
  }

  // A complete pass verifies that each normalized slot has exactly one
  // nonempty live text node. Remember only the active one. A child or
  // attribute mutation, a coalesced node or another target revokes it.
  function changedText(view,entry,records,hist) {
    const {layout,structure} = entry;
    const last = hist.textRun;
    hist.textRun = null;
    if (!layout || !records?.length ||
        records.some(r => r.type !== 'characterData' || !visibleTextLength(r.target.data,r.target))) return;
    const target = records[0].target;
    const same = records.every(r => r.target === target);
    const run = same && last?.get(target);
    if (run) {
      hist.textRun = last;
      return updateTextSlot(entry,run.slot,sourceText(target.data,target));
    }
    // Checkbox state can change without enqueueing a mutation.
    if (view.querySelector('input.mf-task')) return;
    const skip = RICH_HISTORY_SKIP + ',' + typeset;
    const {SHOW_TEXT,SHOW_ELEMENT,FILTER_ACCEPT,FILTER_SKIP,FILTER_REJECT} = NodeFilter;
    const walker = view.querySelector(skip) ? document.createTreeWalker(view,SHOW_TEXT|SHOW_ELEMENT,{
      acceptNode: n => n.nodeType === 3 ? FILTER_ACCEPT : n.matches(skip) ? FILTER_REJECT : FILTER_SKIP
    }) : document.createTreeWalker(view,SHOW_TEXT);
    const values = [];
    let slot;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node === target) slot = values.length;
      const text = sourceText(node.data,node);
      if (text) values.push(text);
    }
    if (values.length !== layout.base.length) return;
    if (same && slot != null) hist.textRun = new WeakMap([[target,{slot}]]);
    return {snap:{structure,...snapshotFields(layout,values)}};
  }

  function snapshotFields(layout,values,size = values.reduce((n,s) => n+s.length,layout.markup)) {
    const edits = [];
    if (layout.base !== values) for (let i = 0; i < values.length; i++) {
      if (values[i] !== layout.base[i]) edits.push({slot:i,...difference(layout.base[i],values[i])});
    }
    return {layout,edits,size};
  }

  function fieldValues(entry) {
    const fields = entry.layout.base.slice();
    for (const edit of entry.edits) fields[edit.slot] = patched(fields[edit.slot],edit);
    return fields;
  }

  function textOf(hist,entry) {
    if (entry.layout) return fieldValues(entry).join('');
    return entry.change ? patched(hist.entries[0].text,entry.change) : entry.text;
  }

  function sameContent(hist,current,next) {
    if (next.plain) return current.plain && textOf(hist,current) === next.text;
    if (!next.layout) return next.html === current.html;
    return current.layout === next.layout && current.edits.length === next.edits.length &&
      current.edits.every((a,i) => {
        const b = next.edits[i];
        return a.slot === b.slot && a.from === b.from && a.to === b.to && a.insert === b.insert;
      });
  }

  // Chromium may split a very long paragraph into adjacent text nodes.
  // Preserve the other nodes only when a single replacement fits one
  // node and the whole paragraph still matches the accepted snapshot.
  function patchPlain(view,hist,entry) {
    const current = hist.entries[hist.pos];
    if (!entry.plain || !current.plain || hist.dirty || view !== document.activeElement ||
        !view.firstChild?.firstChild?.nextSibling) return false;
    const before = textOf(hist,current), next = textOf(hist,entry);
    if (!before || !next || plainText(view) !== before) return false;
    const {from,to,insert} = difference(before,next);
    let start = 0, target, offset;
    for (const node of view.firstChild.childNodes) {
      if (node.nodeType !== 3 || !node.length || node.data.includes('\u200b')) return false;
      const end = start+node.length;
      if (start <= from && to <= end && node.length > to-from) {
        target = node;
        offset = from-start;
      }
      start = end;
    }
    if (!target) return false;
    target.replaceData(offset,to-from,insert);
    return true;
  }

  function restoreEntry(root,hist,entry) {
    const doc = root.ownerDocument;
    if (entry.layout) {
      const values = fieldValues(entry), nodes = [], fragment = doc.createDocumentFragment();
      for (const {at,tag,attrs,slot} of entry.layout.children) {
        const node = tag ? doc.createElement(tag) : doc.createTextNode(values[slot]);
        if (tag) for (let i = 0; i < attrs.length; i += 2) node.setAttribute(attrs[i],attrs[i+1]);
        (nodes[at] || fragment).appendChild(node);
        nodes.push(node);
      }
      root.replaceChildren(fragment);
    } else if (entry.plain) {
      const p = doc.createElement('p');
      p.className = 'mf-p';
      p.textContent = textOf(hist,entry);
      root.replaceChildren(p);
    } else root.innerHTML = entry.html;
  }

  function history(idx,first) {
    return {idx,entries:[first],pos:0,lastAt:0,lastKind:null};
  }

  Editor.prototype.endTypingGroup = function () {
    if (this._draftHistory) this._draftHistory.lastKind = null;
  };

  Editor.prototype.startRichHistory = function (idx,view) {
    const first = this.captureRichSnapshot(view);
    // A cursor movement without a DOM change needs only logical points.
    // takeRecords also sees mutations in the current input event, before
    // the observer's microtask. Actual writes always capture fresh content.
    this._draftHistory?.observer?.disconnect();
    const hist = this._draftHistory = history(idx,first);
    if (!global.MutationObserver) return;
    hist.observer = new global.MutationObserver(() => { hist.dirty = true; });
    hist.observer.observe(view,{subtree:true,childList:true,characterData:true,attributes:true});
  };

  // A code block has two fields, body and language. A formula or raw source
  // has one. They use the same text slots and branch rules as rich drafts.
  function fieldCaret(input) {
    return {kind:'field',language:input.classList.contains('mf-lang-input'),
      start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection};
  }

  function fieldEntry(editor,el,target,layout) {
    const input = editor.rawHistoryInput(el), values = [input.value];
    const language = el.querySelector('.mf-lang-input');
    if (language) values.push(language.value);
    return {...snapshotFields(layout || {base:values},values,input.value.length),
      caret:fieldCaret(target || input),trailing:input._mfHadTrailingSameLine};
  }

  Editor.prototype.startFieldHistory = function (idx,el,ta) {
    const first = fieldEntry(this,el);
    const hist = this._draftHistory = history(idx,first);
    hist.raw = {source:ta.value,base:first.layout.base,blockSource:ta._mfBlockSource,code:el.querySelector('.mf-code-editor')?._parsed,
      math:el.querySelector('.mf-math-editor')?._parsed};
  };

  Editor.prototype.syncFieldCaret = function (target) {
    const hist = this._draftHistory;
    if (!hist?.raw || this.composing || this._applyingHistory || !target?.matches('textarea,.mf-lang-input')) return;
    const entry = hist.entries[hist.pos], caret = fieldCaret(target);
    if (!sameCaret(entry.caret,caret)) hist.lastKind = null;
    entry.caret = caret;
  };

  // A run of spaces can gain or lose its span on the next render. Count
  // its text with the adjacent prose so later words and marker owners keep
  // the same path. Never flatten a hard break, object or nested format.
  function spacingText(node) {
    return node.tagName === 'SPAN' && node.attributes.length === 1 &&
      /^[ \u00a0\u200b]$/.test(node.getAttribute('data-mf-spacing')) &&
      node.firstChild?.nodeType === 3 && node.firstChild === node.lastChild && node.firstChild;
  }

  // HTML serialization joins adjacent text nodes and drops empty ones. Use the
  // same logical children for caret paths, even when a live marker splits text.
  function richHistoryChildren(parent) {
    var children = [], at = 0;
    for (var node = parent.firstChild, i = 0; node; node = node.nextSibling, i++) {
      if (node.nodeType === 1 && node.matches(RICH_HISTORY_SKIP)) continue;
      var child = children[children.length - 1];
      const text = node.nodeType === 3 ? node : spacingText(node);
      if (text) {
        if (!child || !child.text) {
          child = { node: text, at, start: i, end: i + 1, text: [], length: 0 };
          children.push(child);
        }
        child.text.push({ node: text, index: i, start: child.length });
        child.end = i + 1;
        const size = visibleTextLength(text.nodeValue,text);
        child.length += size;
        at += size;
      } else {
        const written = typedSource(node);
        children.push({ node, at, written, start:i, end:i+1 });
        at += written?.length || 1;
      }
    }
    return children.filter(function (child) { return !child.text || child.length > 0; });
  }

  function richHistoryPath(view, node) {
    var path = [];
    while (node !== view) {
      var parent = node && node.parentNode;
      if (!parent) return null;
      const item = richHistoryChildren(parent).find(child => child.node === node);
      if (!item) return null;
      path.unshift(item.at);
      node = parent;
    }
    return path;
  }

  function richHistoryNode(view, path) {
    var node = view;
    for (var i = 0; path && i < path.length && node; i++) {
      var child = richHistoryChildren(node).find(item => item.at === path[i]);
      node = child && child.node;
    }
    return path && node;
  }

  // The hundreds of descendants KaTeX creates are a preview, not editable
  // slots. Copy just the TeX and the outer attributes (including delimiters).
  // The serializer already understands this representation without typesetting.
  function formulaCopy(node) {
    if (node.matches?.(typeset) && !node.closest(opaque) &&
        node.querySelector('annotation[encoding="application/x-tex"]')) {
      const atom = node.cloneNode(false);
      atom.dataset.mfTex = MF.editContent.extractMathTex(node);
      return atom;
    }
  }

  function historyCopy(node) {
    const formula = formulaCopy(node);
    if (formula) return formula;
    if (!node.firstElementChild || !node.querySelector('.katex')) return node.cloneNode(true);
    const copy = node.cloneNode(false);
    for (const child of node.childNodes) copy.appendChild(historyCopy(child));
    return copy;
  }

  function cleanElement(el,source = el) {
    el.removeAttribute('data-mf-inline-id');
    el.removeAttribute('data-mf-find-expanded');
    el.removeAttribute('contenteditable');
    MF.editContent.clearEditingClasses(el,'mf-comment-expanded');
    // A folded comment has a label. Editing hides it, without changing
    // the manuscript or the caret at the start of the next undo group.
    if (el.classList.contains('mf-comment')) el.removeAttribute('aria-label');
    clearMarkerDefaults(el,source);
    // A directory change is not a text change. Recompute these addresses
    // from their authored values when restoring a snapshot.
    if (el.matches(MF.inline.resource)) el.removeAttribute(el.tagName === 'A' ? 'href' : 'src');
    if (el.matches('input.mf-task')) el.toggleAttribute('checked', el.checked);
    return el;
  }

  function captureContent(view,previous) {
    const plain = plainText(view);
    if (plain !== undefined) return {plain:true,text:plain,structure:'-1:P'};
    const direct = captureLayout(view,previous);
    if (direct) return direct;
    // Opaque HTML and unsupported elements keep a complete, inert
    // snapshot, including attributes the layout cannot reconstruct.
    var clone = historyCopy(view);
    clone.querySelectorAll(RICH_HISTORY_SKIP).forEach(function (el) { el.remove(); });
    var structure = [], indices = new Map([[clone, -1]]);
    clone.querySelectorAll('*').forEach(function (el, i) {
      cleanElement(el);
      // Quote markers carry the serializer's per-paragraph depth, including
      // edited markers and empty lines. Only their editability is transient.
      structure.push(indices.get(el.parentNode) + ':' + el.tagName);
      indices.set(el, i);
    });
    var walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.includes('\u200b')) node.nodeValue = sourceText(node.nodeValue,node);
    }
    clone.normalize();
    return {structure:structure.join(','),html:clone.innerHTML,text:clone.textContent};
  }

  Editor.prototype.captureRichCaret = function (view) {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || !view.contains(sel.anchorNode) || !view.contains(sel.focusNode)) return null;
    var self = this;
    function point(node, offset) {
      var charOffset = self.charOffsetAtPoint(view, node, offset);
      const inside = spacingText(node);
      if (inside) {
        node = inside;
        offset = offset ? node.length : 0;
      }
      var isText = node.nodeType === 3;
      const slot = isText && spacingText(node.parentNode) ? node.parentNode : node;
      var parent = isText ? slot.parentNode : slot;
      var path = richHistoryPath(view, parent);
      if (!path) return {charOffset,...MF.editContent.textAffinity(node,offset)};
      var liveOffset = isText ? Array.prototype.indexOf.call(parent.childNodes, slot) : offset;
      var children = richHistoryChildren(parent);
      var i = 0;
      for (; i < children.length; i++) {
        var child = children[i];
        if (child.text && (isText ? liveOffset >= child.start && liveOffset < child.end :
          liveOffset > child.start && liveOffset < child.end)) {
          var textOffset = 0;
          for (var j = 0; j < child.text.length; j++) {
            var part = child.text[j];
            if (part.index >= liveOffset) {
              if (part.node === node) textOffset += visibleTextLength(node.nodeValue.slice(0, offset),node);
              break;
            }
            textOffset += visibleTextLength(part.node.nodeValue,part.node);
          }
          return {path,child:child.at,offset:textOffset,charOffset,...MF.editContent.textAffinity(node,offset)};
        }
        if (child.start >= liveOffset) break;
      }
      return {path,offset:children[i]?.at ?? -1,charOffset,...MF.editContent.textAffinity(node,offset),
        placeholder: isText && !visibleTextLength(node.nodeValue,node) && node.nodeValue.length > 0 };
    }
    var anchor = point(sel.anchorNode, sel.anchorOffset);
    var focus = sel.isCollapsed ? anchor : point(sel.focusNode, sel.focusOffset);
    var el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    var delimiter = el && (el.closest('.mf-delimiter[data-mf-role]') || el.closest('.mf-delimiter'));
    if (delimiter && delimiter.contains(sel.focusNode)) {
      const owner = MF.editContent.markerOwner(view,delimiter);
      var ownerPath = owner && richHistoryPath(view, owner);
      if (ownerPath) {
        var range = document.createRange();
        range.selectNodeContents(delimiter);
        range.setEnd(sel.anchorNode, sel.anchorOffset);
        var offset = cleanDelimiterVal(range.toString(),delimiter).length;
        range.setEnd(sel.focusNode, sel.focusOffset);
        return { kind: 'delimiter', ownerPath: ownerPath, role: delimiter.getAttribute('data-mf-role'),
          offset: offset, focusOffset: cleanDelimiterVal(range.toString(),delimiter).length, anchor: anchor, focus: focus };
      }
    }
    return { kind: 'range', anchor: anchor, focus: focus };
  };

  // A selection in freshly typed prose can cut through a glyph and its
  // source, or a newly linked URL. Keep the selected spelling editable
  // until this draft closes. Already rendered tokens have their own path.
  function childrenForCaret(parent,point,other) {
    const children = richHistoryChildren(parent);
    if (point.child === undefined) return children;
    const at = point.child+point.offset;
    const same = point.child === other.child && sameArray(point.path,other.path);
    const to = same ? other.child+other.offset : at;
    const low = Math.min(at,to), high = Math.max(at,to);
    let exposed = false;
    for (const item of children) {
      if (!item.written || item.at < point.child || item.at >= high || item.at+item.written.length <= low) continue;
      item.node.replaceWith(item.written);
      exposed = true;
    }
    if (!exposed) return children;
    // Adjacent text nodes here came from one run. A selection split
    // between them would be mistaken for a cross-format edit.
    parent.normalize();
    return richHistoryChildren(parent);
  }

  Editor.prototype.restoreRichCaret = function (view, caret) {
    if (!caret) { this.placeCaret(view, false); return; }
    var sel = global.getSelection();
    if (caret.kind === 'delimiter') {
      var owner = richHistoryNode(view, caret.ownerPath);
      if (owner && owner.nodeType === 1) {
        if (owner.tagName === 'IMG' && owner.parentNode) {
          var imgPos = Array.prototype.indexOf.call(owner.parentNode.childNodes, owner) + 1;
          restoreSelectionPoints(sel, owner.parentNode, imgPos, owner.parentNode, imgPos);
          this.updateContext();
        } else {
          this.placeCaretInInlineOwner(owner, true);
        }
        var group = this.inlineMarkerGroupFor(owner);
        var span = group && group.spans[caret.role];
        if (this.placeCaretInSpan(span, caret.offset)) {
          if (span.firstChild && caret.focusOffset !== caret.offset) {
            var max = span.firstChild.nodeValue.length;
            restoreSelectionPoints(sel, span.firstChild, Math.min(caret.offset, max),
              span.firstChild, Math.min(caret.focusOffset, max));
          }
          return;
        }
      }
    }
    const {anchor:start,focus:end} = caret;
    function resolve(point,other) {
      var parent = richHistoryNode(view, point.path);
      if (parent) {
        const children = childrenForCaret(parent,point,other);
        const at = (point.child ?? 0) + point.offset;
        const edge = point.child === undefined && children.find(item => item.at === at);
        if (edge || at === -1) {
          var offset = edge ? edge.start : parent.childNodes.length;
          if (point.placeholder && caret.anchor === caret.focus) {
            var placeholder = document.createTextNode('\u200b');
            parent.insertBefore(placeholder, parent.childNodes[offset] || null);
            return { node: placeholder, offset: 1 };
          }
          return { node: parent, offset: offset };
        }
        var child = children.find(c => c.text && c.at <= at && at <= c.at+c.length);
        if (child) {
          for (var i = 0; i < child.text.length; i++) {
            var part = child.text[i], value = part.node.nodeValue;
            var remaining = at - child.at - part.start;
            const length = visibleTextLength(value,part.node);
            if (remaining > length) continue;
            if (length === value.length) return {node:part.node,offset:remaining};
            var textOffset = 0;
            while (remaining > 0 && textOffset < value.length) {
              if (value.charAt(textOffset++) !== '\u200b') remaining--;
            }
            return { node: part.node, offset: textOffset };
          }
        }
        const token = children.find(c => c.written && (c.at === at || c.at+c.written.length === at));
        if (token) return {node:parent,offset:token.at === at ? token.start : token.end};
      }
      return MF.editContent.selectionPoint(view,point);
    }
    var anchor = resolve(start,end);
    var focus = start === end ? anchor : resolve(end,start);
    if (this.expandComment) {
      var aEl = anchor.node && (anchor.node.nodeType === 1 ? anchor.node : anchor.node.parentElement);
      var fEl = focus.node && (focus.node.nodeType === 1 ? focus.node : focus.node.parentElement);
      var aComm = aEl && aEl.closest ? aEl.closest('.mf-comment') : null;
      var fComm = fEl && fEl.closest ? fEl.closest('.mf-comment') : null;
      if (aComm && !aComm.classList.contains('mf-comment-expanded')) {
        this.expandComment(aComm, { focus: false, preserveSelection: true, silent: true });
      }
      if (fComm && fComm !== aComm && !fComm.classList.contains('mf-comment-expanded')) {
        this.expandComment(fComm, { focus: false, preserveSelection: true, silent: true });
      }
    }
    restoreSelectionPoints(sel, anchor.node, anchor.offset, focus.node, focus.offset);
  };

  Editor.prototype.captureRichSnapshot = function (view,previous) {
    const snapshot = captureContent(view,previous);
    snapshot.caret = this.captureRichCaret(view);
    return snapshot;
  };

  function sameArray(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function sameRichPoint(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.child === b.child && a.offset === b.offset && a.charOffset === b.charOffset &&
      !!a.placeholder === !!b.placeholder && sameArray(a.path, b.path);
  }

  function sameCaret(a, b) {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'field') return a.language === b.language && a.start === b.start &&
      a.end === b.end && a.direction === b.direction;
    if (a.kind === 'delimiter') {
      return a.role === b.role && a.offset === b.offset && a.focusOffset === b.focusOffset &&
        sameArray(a.ownerPath, b.ownerPath) && sameRichPoint(a.anchor, b.anchor) && sameRichPoint(a.focus, b.focus);
    }
    return sameRichPoint(a.anchor, b.anchor) && sameRichPoint(a.focus, b.focus);
  }

  // A collapsed caret moving inside the same ordinary text node keeps its
  // parent path and both offsets at the node's start. Recompute its affinity
  // at each edge. Never reuse a position inside hidden controls or atoms.
  function historyCaret(editor,view,hist) {
    const sel = global.getSelection(), node = sel?.focusNode;
    const run = sel?.isCollapsed && hist.textRun?.get(node);
    if (!run || node.data.includes('\u200b')) return editor.captureRichCaret(view);
    const offset = sel.focusOffset;
    if (run.point) {
      const {path,child,base} = run.point;
      const point = {path,child,offset,charOffset:base+offset,...MF.editContent.textAffinity(node,offset)};
      return {kind:'range',anchor:point,focus:point};
    }
    const caret = editor.captureRichCaret(view), p = caret?.anchor;
    if (caret?.kind === 'range' && p.child != null && p.offset === offset &&
        !node.parentElement.closest(MF.editContent.DOC_SELECTION_SKIP+','+MF.editContent.SELECTION_ATOM)) {
      run.point = {path:p.path,child:p.child,base:p.charOffset-offset};
    }
    return caret;
  }

  Editor.prototype.syncRichHistoryCaret = function (view) {
    var hist = this._draftHistory;
    if (!view || !hist || hist.raw || hist.idx !== this.editing || this._applyingHistory || this.composing) return;
    var entry = hist.entries[hist.pos];
    if (view !== this.activeView()) return;
    if (!hist.observer || hist.dirty || hist.observer.takeRecords().length) {
      hist.textRun = null;
      hist.dirty = !sameContent(hist,entry,captureContent(view,entry.layout));
      if (hist.dirty) return;
      hist.observer?.takeRecords();
    }
    var caret = historyCaret(this,view,hist);
    if (!caret) return;
    if (hist.lastKind && !sameCaret(entry.caret, caret)) hist.lastKind = null;
    entry.caret = caret;
  };



  function difference(before, after) {
    var start = 0, endBefore = before.length, endAfter = after.length;
    while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
    while (start < endBefore && start < endAfter && before[endBefore - 1] === after[endAfter - 1]) {
      endBefore--; endAfter--;
    }
    return {from:start,to:endBefore,insert:after.slice(start,endAfter)};
  }

  function crossesBoundary(before,after) {
    const {from,to,insert} = difference(before,after);
    return /[\s\p{P}]/u.test(before.slice(from,to)+insert);
  }

  Editor.prototype.recordDraftHistory = function (opts,field) {
    var hist = this._draftHistory;
    if (!hist || hist.idx !== this.editing || this._applyingHistory || this.composing) return;
    var view = hist.raw ? this.editTarget()?.el : this.activeView();
    if (!view) return;
    opts = opts || STRUCTURAL_HISTORY;
    const cur = hist.entries[hist.pos];
    const kind = opts.kind;
    const ordinary = kind === 'insert' || kind === 'delete';
    let snap, update;
    if (hist.raw) snap = fieldEntry(this,view,field,cur.layout);
    else {
      if (ordinary && !hist.dirty) update = changedText(view,cur,hist.observer?.takeRecords(),hist);
      if (update) {
        snap = update.snap;
        snap.caret = historyCaret(this,view,hist);
      } else {
        hist.textRun = null;
        snap = this.captureRichSnapshot(view,cur.layout);
      }
    }
    hist.observer?.takeRecords();
    hist.dirty = false;
    if (sameContent(hist,cur,snap)) {
      if (snap.caret && !sameCaret(cur.caret, snap.caret)) {
        cur.caret = snap.caret;
        hist.lastKind = null;
      }
      return;
    }
    snap.structural = !ordinary;
    const boundary = ordinary && (update?.boundary ?? crossesBoundary(textOf(hist,cur),textOf(hist,snap)));
    if (snap.plain && hist.entries[0].plain) {
      snap.change = difference(hist.entries[0].text,snap.text);
      delete snap.text;
    }
    var now = Date.now();
    var atTip = hist.pos === hist.entries.length - 1;
    hist.entries.length = hist.pos + 1;
    if (atTip && hist.pos > 0 && ordinary && kind === hist.lastKind && now - hist.lastAt < 450 &&
        !opts.forceNew && !boundary && cur.structure === snap.structure) {
      hist.entries[hist.pos] = snap;
    } else {
      hist.entries.push(snap);
      hist.pos++;
      if (hist.entries.length > DRAFT_HISTORY_LIMIT) {
        hist.entries.splice(1, 1);
        hist.pos--;
      }
    }
    hist.lastKind = boundary ? null : kind;
    hist.lastAt = now;
  };


  Editor.prototype.canUndo = function () {
    if (!this._draftHistory) return true;
    return !!((this._draftHistory && this._draftHistory.pos > 0) || this.doc.canUndo());
  };

  Editor.prototype.canRedo = function () {
    if (!this._draftHistory) return true;
    var hist = this._draftHistory;
    return !!((hist && hist.pos < hist.entries.length - 1) || (!this.changed && this.doc.canRedo()));
  };

  // A reversible change to one text node leaves the rest of the layout
  // (including already rendered formulas) intact. Require both the previous
  // value and the destination caret. Otherwise rebuild from the snapshot.
  function replayText(view,hist,current,entry,accept) {
    if (!entry.layout || current.layout !== entry.layout || hist.dirty ||
        view !== document.activeElement || !hist.textRun || entry.caret?.kind !== 'range') return false;
    const sel = global.getSelection(), node = sel.focusNode;
    const run = sel.isCollapsed && hist.textRun.get(node);
    const p = entry.caret.anchor, loc = run?.point;
    if (!loc || !sameRichPoint(p,entry.caret.focus) || p.child !== loc.child ||
        !sameArray(p.path,loc.path) || p.charOffset !== loc.base+p.offset ||
        current.edits.some(e => e.slot !== run.slot) || entry.edits.some(e => e.slot !== run.slot)) return false;
    const base = entry.layout.base[run.slot];
    const value = snap => snap.edits.length ? patched(base,snap.edits[0]) : base;
    const next = value(entry);
    if (node.data !== value(current) || !next || p.offset > next.length) return false;
    node.data = next;
    accept();
    sel.collapse(node,p.offset);
    hist.observer.takeRecords();
    return true;
  }

  // Code and math have a visible field and a separate Markdown source.
  // Until the latter accepts the edit, keep the original field and direction.
  function replayFields(editor,{idx,el,ta},entry,accept) {
    const input = editor.rawHistoryInput(el), language = el.querySelector('.mf-lang-input');
    const values = fieldValues(entry), active = document.activeElement;
    const caret = active === input || active === language ? fieldCaret(active) : null;
    const old = input.value, trailing = input._mfHadTrailingSameLine, info = language?.value;
    let written = false;
    const done = () => { written = true; accept(); };
    editor._applyingHistory = true;
    try {
      input.value = values[0];
      input._mfHadTrailingSameLine = entry.trailing;
      if (language) language.value = values[1];
      if (input === ta) {
        done();
        editor.onRawSrcInput(input);
      } else editor.onWidgetInput(input,undefined,done);
      if (!written) throw Error('Inactive history field');
      editor.restoreFieldCaret(el,entry.caret);
      editor.viewport.invalidate(idx);
    } finally {
      editor._applyingHistory = false;
      if (!written) {
        input.value = old;
        input._mfHadTrailingSameLine = trailing;
        if (language) language.value = info;
        if (caret) active.setSelectionRange(caret.start,caret.end,caret.direction);
      }
    }
  }

  function historyWarning(editor,message,error) {
    console.error(message,error);
    try { editor.ui.toast(message,'error'); }
    catch (failure) { console.error('History warning failed',failure); }
  }

  Editor.prototype.applyDraftHistory = function (command) {
    const active = this.editTarget(), hist = this._draftHistory;
    if (!active || this.composing || this._applyingHistory) return false;
    const {idx,el,view} = active;
    if (el.classList.contains('mf-refdef-widget-editing')) return this.applyRefDefHistory(el,command);
    if (!hist || hist.idx !== idx) return false;
    var next = hist.pos + (command === 'undo' ? -1 : 1);
    if (next < 0 || next >= hist.entries.length) return this.replayPastDraft(command);

    // Publish the new position and dirty state at the content write. A
    // failed preview, focus or scroll must not hide that content from Save.
    let applied = false;
    const accept = () => {
      applied = true;
      this._draftRevision++;
      hist.pos = next;
      hist.lastKind = null;
      this._pendingInputType = null;
      try { this.reportDraftChange(next !== 0); }
      catch (error) { historyWarning(this,'内容已恢复，修改状态未能更新。请手动保存。',error); }
    };
    const current = hist.entries[hist.pos], entry = hist.entries[next];
    try {
      if (hist.raw) replayFields(this,active,entry,accept);
      else {
        this.syncRichHistoryCaret(view);
        if (replayText(view,hist,current,entry,accept)) {
          this.syncEmptyBlockState(idx,view);
          this.updateContext();
          this.viewport.invalidate(idx);
        } else this.restoreRichEntry(view,entry,true,accept);
      }
    } catch (error) {
      historyWarning(this,applied ? '内容已恢复，显示或光标位置未能更新。请重新选择输入位置。' :
        '未能恢复这一步，原有编辑仍保留。',error);
    }
    return applied;
  };

  // IME cancellation restores the current entry without moving the history
  // cursor. Undo and redo choose a different entry and own the dirty flag.
  Editor.prototype.restoreRichEntry = function (view,entry,focus = true,accept) {
    const idx = this.editing, hist = this._draftHistory;
    this._applyingHistory = true;
    try {
      this.updateInlineMarkers(null, []);
      this.hideFloatingTableTools();
      this._activeCell = null;
      hist.textRun = null;
      if (!accept || !patchPlain(view,hist,entry)) restoreEntry(view,hist,entry);
      accept?.();
      const opts = this.ui.getRenderOpts();
      for (const atom of view.querySelectorAll(typeset+'[data-mf-tex]:empty')) {
        if (atom.closest(opaque)) continue;
        const render = atom.classList.contains('mf-math-block') ? MF.renderMathBody : MF.inline.renderMath;
        const box = document.createElement('template');
        box.innerHTML = render(atom.dataset.mfTex,opts);
        const formula = box.content.firstElementChild;
        for (const a of atom.attributes) if (!formula.hasAttribute(a.name)) formula.setAttribute(a.name,a.value);
        atom.replaceWith(formula);
      }
      MF.inline.refreshUrls(view,opts);
      view.querySelectorAll(RICH_FIXED_CONTENT).forEach(function (el) { el.contentEditable = 'false'; });
      this.normalizeRichView(view);
      this.prepareComments(view);
      this.prepareQuoteMarkers(view);
      this.syncEmptyBlockState(idx, view);
      if (focus) {
        view.focus({ preventScroll: true });
        this.restoreRichCaret(view, entry.caret);
        this.updateContext();
      }
      this.updateFloatingTableTools();
      this.viewport.invalidate(idx);
    } finally {
      this._applyingHistory = false;
    }
  };

  Editor.prototype.rawHistoryInput = function (el) {
    return el && (el.querySelector('.mf-code-area, .mf-math-area') || el.querySelector('.mf-src'));
  };

  Editor.prototype.fieldInput = function (el,point) {
    return point.language ? el?.querySelector('.mf-lang-input') : this.rawHistoryInput(el);
  };

  Editor.prototype.restoreFieldCaret = function (el,point) {
    const input = this.fieldInput(el,point);
    if (!input) return;
    input.focus({preventScroll:true});
    input.setSelectionRange(point.start,point.end,point.direction);
    this.alignField(input,point.y);
  };

  // Store logical points only. DOM nodes and view HTML must not escape a session.
  Editor.prototype.structuralCaret = function (pos) {
    const hist = this._draftHistory;
    if (hist?.idx !== this.editing) return;
    if (hist.raw) {
      const active = this.editTarget();
      if (!active) return;
      const {el,b} = active;
      if (hist.raw.refdef) return {id:b.id,input:b.type,...this.refDefFieldCaret(el.querySelector('.mf-refdef-syntax'),pos)};
      const current = el.contains(document.activeElement) && document.activeElement.matches('textarea,.mf-lang-input');
      const caret = pos != null ? hist.entries[pos].caret : fieldCaret(current ? document.activeElement : this.rawHistoryInput(el));
      return {id:b.id,input:b.type,blockSource:hist.raw.blockSource,...caret};
    }
    return {id:this.doc.getBlock(this.editing).id, caret:hist.entries[pos ?? hist.pos].caret, eol:this._editEol};
  };

  Editor.prototype.restoreStructuralCaret = function (point,mountAttempt) {
    if (point.source) return this.restoreSourcePosition(point);
    if (point.selection) return this.restoreSelectionBookmark(point.selection);
    const idx = this.doc.indexOfId(point.id);
    if (!(idx >= 0)) return;
    if (point.taskAt != null) {
      const el = this.viewport.getMountedElement(idx) || this.viewport.scrollToIndex(idx,'nearest');
      el?.querySelector('.mf-task[data-task-at="'+point.taskAt+'"]')?.focus();
      return;
    }
    const block = this.doc.getBlock(idx);
    if (point.input) {
      if (block?.type !== point.input || (!point.blockSource && this.isRichBlock(block)) || this.ui.getMode() === 'source') return;
      if (point.refdefInline && point.closed) return;
      if (point.refdefInline && block.isDataImg)
        return this.enterKeepingScroll(idx,{mountAttempt,refdefInline:true,caretOffset:point.offset,focusOffset:point.focusOffset});
      this.enterKeepingScroll(idx,{mountAttempt,atStart:true,blockSource:point.blockSource});
      this.restoreFieldCaret(this.viewport.getMountedElement(idx),point);
      return;
    }
    if (!this.isRichBlock(block)) return;
    this.enterKeepingScroll(idx,{mountAttempt,placeCaret:view => this.restoreRichCaret(view,point.caret)});
    this._editEol = point.eol;
  };

  // Translate snapshots only when crossing a session boundary. Both
  // directions use the same serializer and keep DOM nodes out of history.
  function draftBudget() {
    return {remaining:1024*1024};
  }

  function draftSteps(editor,hist,b,redo,budget = draftBudget()) {
    const steps = [];
    const step = redo ? 1 : -1;
    for (let i = hist.pos+step; i > 0 && i < hist.entries.length; i += step) {
      const entry = hist.entries[i];
      if (!redo && !entry.structural && !hist.entries[i+1].structural) continue;
      const size = entry.size ?? (entry.plain ? textOf(hist,entry).length : entry.html.length);
      if (size > budget.remaining) break;
      budget.remaining -= size;
      let newRaw;
      if (hist.raw) {
        const value = hist.raw.refdef ? editor.refDefHistorySource(entry) : editor.fieldSource(hist.raw,...fieldValues(entry));
        newRaw = editor.readEdit(hist.idx,b,null,{value,_mfBlockSource:hist.raw.blockSource,_mfHadTrailingSameLine:entry.trailing},false,true).newRaw;
      } else {
        const template = document.createElement('template');
        if (entry.html != null) template.innerHTML = entry.html;
        else restoreEntry(template.content,hist,entry);
        newRaw = editor.readRichDraft(hist.idx,b,template.content).newRaw;
      }
      if (newRaw) steps.push({text:newRaw,caret:editor.structuralCaret(i)});
      else if (redo) break;
    }
    return redo ? steps : steps.reverse();
  }

  Editor.prototype.draftRedo = function () {
    const hist = this._draftHistory;
    if (!hist || hist.pos+1 >= hist.entries.length || hist.idx !== this.editing) return;
    const b = this.doc.getBlock(hist.idx);
    if (!b || b.empty) return;
    return {idx:hist.idx,id:b.id,initial:this.structuralCaret(hist.pos),steps:draftSteps(this,hist,b,true)};
  };

  Editor.prototype.retainDraftRedo = function () {
    const future = this.draftRedo();
    if (future) this.doc.retainDraftRedo(future.idx,future.id,future.initial,future.steps);
  };

  Editor.prototype.historyBeforeWrite = function (includeCurrent, draft) {
    const hist = this._draftHistory, idx = this.editing, b = this.doc.getBlock(idx);
    if (!this.changed || !hist?.pos || hist.idx !== idx || !b || b.empty) return;
    // A mode switch accepts the current step without branching. A new
    // structural operation replaces the future. Give the two directions
    // a single allowance, keeping the existing undo range first.
    const budget = draftBudget();
    const steps = draftSteps(this,hist,b,false,budget);
    const future = !includeCurrent && hist.pos+1 < hist.entries.length ?
      draftSteps(this,hist,b,true,budget) : null;
    if (includeCurrent) {
      const text = (draft || this.snapshotEdit())?.text;
      if (text) steps.push({text,caret:this.structuralCaret()});
    }
    return {id:b.id,steps,future,initial:this.structuralCaret(0),last:includeCurrent ? null : this.structuralCaret()};
  };


})(typeof window !== 'undefined' ? window : globalThis);
