/* Translate only the two endpoints of a bookmark. DOM nodes and parsed runs
 * live for one conversion, never in the document or in history. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {pointAtCharOffset,restoreSelectionPoints,selectionSpans} = MF.editContent;

  // Pair in document order. A mismatch must never shift subsequent
  // paragraphs or assign a missing cell the text of its neighbour.
  Editor.prototype.textMap = function (idx,opts,draft) {
    const block = this.doc.getBlock(idx);
    const raw = draft ?? this.doc.getBlockText(block);
    const body = MF.blockSyntax.body(raw);
    const base = this.doc.sourceLineOf(idx)-1;
    // A just-created quote can still be a paragraph in the committed model.
    // The draft is authoritative only if it parses as one matching view.
    const map = draft == null ? MF.containers.textMap(block,body,opts) :
      MF.containers.reparseText(body,null,base,opts);
    if (!map) return null;
    const {runs} = map;
    if (!runs.length) return null;
    const root = this.docBlockRoot(idx,opts);
    const elements = MF.editContent.proseElements(root);
    if (elements.length !== runs.length) return null;
    const spans = selectionSpans(root,elements);
    for (const [i,run] of runs.entries()) {
      if (!run) continue;
      if (run.src && !spans[i]) return null;
      run.element = elements[i];
      run.span = spans[i];
      // An empty paragraph has a distinct DOM slot but no source text.
      if (!run.src && run.span) run.span.end = run.span.start;
    }
    // Keep the source slot of every cell, including empty and missing cells.
    // They occupy no visible characters but still precede the next paragraph.
    return {...map,base,root,terminal:raw.slice(body.length)};
  };

  // Reading, source navigation and replacement use the same affinity at
  // a seam. A visible offset alone cannot distinguish adjacent paragraphs.
  function inline(run,opts) {
    if (!run?.span) return null;
    const map = run.map ??= MF.inlinePositions(run.src,opts);
    return map.length === run.span.end-run.span.start ? map : null;
  }

  // Structural edges are empty text positions in their parent, not
  // positions inside the adjacent cell or the preceding list item.
  function boundaryPoint(map,boundary,opts) {
    const {kind,index,after} = boundary;
    const object = map.objects.filter(o => o.kind === kind)[index];
    if (!object || object.first === object.last) return null;
    const first = map.runs[object.first];
    if (kind === 'task' && after) {
      const body = inline(first,opts);
      return body && first.at === object.body ? {map,index:object.first,run:first,inline:body,pos:0} : null;
    }
    const at = after ? object.to : object.from;
    const slot = after ? object.last : object.first;
    const owner = kind === 'task' ? {...first.owner,task:null} : object.owner;
    const run = {at:object.from,end:object.to,src:'',owner,toRaw:() => at};
    return {map,index:slot,run,inline:MF.inlinePositions('',opts),pos:0,boundary};
  }

  MF.textPoint = function (map,point,opts) {
    if (!map) return null;
    let {charOffset,bias,atStart,boundary} = point;
    if (boundary) return boundaryPoint(map,boundary,opts);
    const {runs} = map;
    const right = charOffset !== Infinity && (atStart || bias > 0);
    if (charOffset === Infinity) charOffset = runs.findLast(r => r?.span)?.span.end;
    const index = runs.findIndex(r => {
      const span = r?.span;
      return span && charOffset >= span.start &&
        (charOffset < span.end || (charOffset === span.end && (!right || span.start === span.end)));
    });
    const run = runs[index], body = inline(run,opts);
    return body && {map,index,run,inline:body,pos:charOffset-run.span.start,affinity:point};
  };

  // In a draft "&copy;" occupies six characters. After commit the glyph
  // occupies one. Compare the two views in units of the written spelling.
  // selectionSpans already ignores quote markers and other editor controls.
  function spellings(root) {
    const tokens = Array.from(root.querySelectorAll('.mf-entity[data-mf-entity],a[data-mf-autolink="bare"]'));
    if (!tokens.length) return [];
    const spans = selectionSpans(root,tokens), items = [];
    let extra = 0;
    for (let i=0; i<tokens.length; i++) {
      if (!spans[i]) continue;
      const {start,end} = spans[i], token = tokens[i];
      const text = MF.editContent.typedSource(token);
      if (!text) continue;
      items.push({start,end,text,at:start+extra,node:token});
      extra += text.length-(end-start);
    }
    return items;
  }

  function writtenOffset(spans,pos) {
    let offset = pos;
    for (const {start,end,text} of spans) {
      if (pos<=start) break;
      if (pos<end) return text.length===end-start ? offset : null;
      offset += text.length-(end-start);
    }
    return offset;
  }

  function renderedPoint(map,point,written) {
    const spans = map.spellings ??= spellings(map.root);
    let charOffset = written;
    for (const {start,end,text,at} of spans) {
      if (written<at) break;
      if (written===at || written===at+text.length) {
        return {...point,charOffset:written===at ? start : end,bias:0};
      }
      if (written<at+text.length) {
        return {...point,charOffset:start,bias:0,inside:written-at,written:text};
      }
      charOffset -= text.length-(end-start);
    }
    return charOffset===point.charOffset ? point : {...point,charOffset};
  }

  function positions(editor) {
    const {doc} = editor, opts = {...editor.ui.getRenderOpts(),katex:false};
    let cachedIdx, cached;
    function block(idx) {
      if (idx !== cachedIdx) {
        cachedIdx = idx;
        cached = editor.textMap(idx,opts);
      }
      return cached;
    }
    function toSource(point,written) {
      const idx = doc.indexOfId(point.blockId);
      const map = idx >= 0 && block(idx);
      if (written===null) return null;
      if (map && written!==undefined && !point.boundary) point = renderedPoint(map,point,written);
      if (map && point.boundary?.kind === 'cell') {
        const cell = MF.editContent.selectionPoint(map.root,point).node;
        const run = map.runs.find(r => r?.element === cell);
        return run?.cell && !run.src ? map.lines.position(run.at,map.base) : null;
      }
      const p = MF.textPoint(map,point,opts);
      if (!p) return null;
      if (p.boundary) return map.lines.position(p.run.toRaw(0),map.base);
      const depth = point.charOffset === Infinity || point.boundary ? 0 : point.depth;
      let offset = p.inline.toSource(p.pos,{bias:point.bias,depth});
      if (offset==null) return null;
      if (point.inside) {
        if (!p.run.src.startsWith(point.written,offset)) return null;
        offset += point.inside;
      }
      const pos = p.run.toRaw(offset);
      return pos == null ? null : map.lines.position(pos,map.base);
    }
    function toLive({line,ch},reading,selected) {
      const idx = doc.indexAtLine(line+1);
      const map = block(idx);
      if (!map) return null;
      const {runs,lines,base} = map;
      const pos = lines.lineStart(line-base) + ch;
      const limit = reading ? lines.lineEnd(line-base) : pos;
      const run = runs.find(r => (r?.span || r?.cell && !r.src) && limit >= r.at && pos <= r.end);
      if (run?.cell && !run.src) {
        const node = run.element;
        const boundary = MF.editContent.objectEdge(map.root,node,0);
        if (!boundary) return null;
        const charOffset = editor.charOffsetAtPoint(map.root,node,0);
        return {logical:{blockIdx:idx,blockId:doc.getBlock(idx).id,charOffset,boundary},dom:() => ({node,offset:0})};
      }
      if (!run && selected && !reading) {
        const obj = map.objects.find(o => o.first !== o.last &&
          (o.from === pos || (o.kind === 'table' && o.to === pos)));
        if (obj) {
          const after = pos === obj.to;
          const boundary = {kind:obj.kind,after,index:map.objects.filter(o=>o.kind===obj.kind).indexOf(obj)};
          const edge = MF.editContent.selectionPoint(map.root,{boundary});
          const charOffset = editor.charOffsetAtPoint(map.root,edge.node,edge.offset);
          const logical = {blockIdx:idx,blockId:doc.getBlock(idx).id,charOffset,boundary};
          return {logical,dom:() => edge};
        }
      }
      const inner = run?.toInline(pos,limit);
      if (inner == null) return null;
      const point = inline(run,opts)?.toVisible(inner,!reading);
      if (!point) return null;
      const {offset,bias,depth,edge} = point;
      const logical = {blockIdx:idx,blockId:doc.getBlock(idx).id,charOffset:run.span.start+offset,
        bias,depth,atStart:!offset};
      if (point.inside) {
        const tokens = map.spellings ??= spellings(map.root);
        const token = tokens.find(t => t.start===logical.charOffset && t.text===point.written);
        if (!token || !run.element.contains(token.node)) return null;
        return {logical,run,token,tokens,inside:point.inside};
      }
      return {logical,run,dom:caret => {
        const p = pointAtCharOffset(run.element,offset,edge || bias);
        if (!edge) return p;
        // For an image or formula the DOM point is already in its parent.
        // Include the atom so a restored caret sits beside its delimiters.
        const leaf = p.node.nodeType === 3 ? p.node : p.node.childNodes[p.offset - Number(edge < 0)];
        const path = [];
        for (let n = leaf; n && n !== run.element; n = n.parentNode) path.push(n);
        const owner = path.at(-1-depth);
        if (!owner || owner.nodeType !== 1) return p;
        if (caret) return MF.editContent.besidePoint(owner,edge > 0);
        const index = Array.prototype.indexOf.call(owner.parentNode.childNodes,owner);
        return {node:owner.parentNode,offset:index + Number(edge < 0)};
      }};
    }
    return {toSource,toLive};
  }

  // A textarea exposes offsets but no DOM range. Measure its prefix with
  // the same wrapping and font only when moving between views or sessions.
  function fieldLine(input) {
    if (input.tagName !== 'TEXTAREA') return 0;
    const end = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
    const css = getComputedStyle(input);
    const probe = input.cloneNode(false);
    probe.value = input.value.slice(0,end);
    Object.assign(probe.style,{position:'absolute',visibility:'hidden',width:css.width,
      height:'0',minHeight:'0',overflow:'hidden'});
    input.after(probe);
    try {
      return input.clientTop + probe.scrollHeight - parseFloat(css.paddingBottom) - parseFloat(css.lineHeight);
    } finally {
      probe.remove();
    }
  }

  Editor.prototype.alignField = function (input,y) {
    const top = fieldLine(input);
    if (input.clientHeight && input.scrollHeight > input.clientHeight &&
        (top < input.scrollTop || top > input.scrollTop+input.clientHeight-24)) {
      input.scrollTop = top-input.clientHeight*0.4;
    }
    this.alignPoint({node:input,dy:top-input.scrollTop},y);
  };

  function topOf(node,offset) {
    const r = document.createRange();
    r.setStart(node,offset);
    r.collapse(true);
    const rect = r.getBoundingClientRect();
    return rect.height ? rect.top : (node.nodeType === 1 ? node : node.parentElement).getBoundingClientRect().top;
  }

  // Use the live endpoints, not the caret of the last history entry. A
  // mounted paragraph can extend far above and below the current page.
  Editor.prototype.navigationCaret = function () {
    if (!this.isEditing()) return this.selectionBookmark(this.selectionBounds());
    const box = this.viewport.getScroller().getBoundingClientRect();
    if (!this.rich) {
      const field = this.structuralCaret();
      if (!field) return;
      if (field.refdefInline) {
        const sel = global.getSelection();
        if (!this.editTarget().el.querySelector('.mf-refdef-syntax')?.contains(sel?.focusNode)) return;
        const y = topOf(sel.focusNode,sel.focusOffset)-box.top;
        if (y >= 0 && y < box.height) return {...field,y};
        return;
      }
      const input = this.fieldInput(this.editTarget().el,field);
      if (!input?.clientHeight) return;
      const top = input.getBoundingClientRect().top, dy = fieldLine(input)-input.scrollTop;
      const y = top+dy-box.top;
      if (dy >= 0 && dy < input.clientHeight && y >= 0 && y < box.height) return {...field,y};
      return;
    }
    const view = this.activeView(), sel = global.getSelection();
    if (!view?.contains(sel.focusNode)) return;
    const y = topOf(sel.focusNode,sel.focusOffset);
    if (y < box.top || y >= box.bottom) return;
    const caret = this.captureRichCaret(view);
    if (caret) return {id:this.doc.getBlock(this.editing).id,caret,eol:this._editEol};
  };

  // Capture before commit detaches the edited DOM. A scrolled-away cursor
  // must not pull a reader back to an earlier chapter.
  Editor.prototype.livePosition = function () {
    if (this.isEditing() && !this.rich) {
      const field = this.navigationCaret();
      if (field) return field;
    }
    const box = this.viewport.getScroller().getBoundingClientRect();
    const bounds = this.selectionBounds(this.isEditing()), sel = global.getSelection();
    const field = this.footnoteHeadRange(sel);
    if (field && field.label.parentElement.parentElement === this.activeView()) {
      const y = topOf(sel.focusNode,sel.focusOffset) - box.top;
      if (y >= 0 && y < box.height) {
        const line = this.doc.sourceLineOf(this.editing)-1;
        return sourceRange({line,ch:field.anchor},{line,ch:field.head},false,y);
      }
    }
    if (bounds && sel.rangeCount) {
      const y = topOf(sel.focusNode,sel.focusOffset) - box.top;
      if (y >= 0 && y < box.height) {
        const result = {selection:bounds,y};
        // Even a clean editor can still expose letters inside a token
        // after a save. The current DOM, not the dirty flag, decides.
        const view = this.rich && this.isEditing() && this.activeView();
        if (view && view.contains(sel.anchorNode) && view.contains(sel.focusNode)) {
          const spans = spellings(view);
          result.written = {start:writtenOffset(spans,bounds.start.charOffset),
            end:writtenOffset(spans,bounds.end.charOffset)};
        }
        return result;
      }
    }
    if (bounds && this.hasDocSelection()) return {selection:bounds};
    const pt = this.resolveSelectionPoint(box.left + box.width/2,box.top+32);
    if (!pt) return null;
    const start = this.docPointFromDom(pt.node,pt.offset);
    if (start) return {selection:{start,end:start},y:topOf(pt.node,pt.offset)-box.top,reading:true};
  };

  Editor.prototype.sourcePosition = function (point) {
    if (!point || point.source) return point;
    let {selection,caret,id,y,reading} = point;
    if (point.input) {
      const idx = this.doc.indexOfId(id), block = this.doc.getBlock(idx);
      if (block?.type !== point.input) return null;
      const map = MF.containers.fieldMap(block.type,this.doc.getBlockText(block),point.blockSource);
      const run = point.language ? map?.language : map?.body;
      if (!run) return null;
      const from = run.toRaw(point.start), to = run.toRaw(point.end);
      if (from == null || to == null) return null;
      const base = this.doc.sourceLineOf(idx)-1;
      return sourceRange(map.lines.position(from,base),map.lines.position(to,base),point.direction === 'backward',y);
    }
    if (caret?.anchor && caret.focus) {
      selection = {start:{...caret.anchor,blockId:id},end:{...caret.focus,blockId:id}};
    }
    if (!selection) return null;
    const {start,end,reversed} = selection;
    const map = positions(this);
    const a = map.toSource(start,point.written?.start);
    const b = start===end ? a : map.toSource(end,point.written?.end);
    return a && b && sourceRange(a,b,reversed,y,reading);
  };

  // A structured HTML block is one editable source field. Pair the clicked
  // paragraph with its source run, even inside another fold or a quotation.
  // Identical passages must never be located by a whole-document indexOf.
  Editor.prototype.htmlSourcePoint = function (idx,hit) {
    const node = hit.startContainer;
    const parent = node.nodeType === 1 ? node : node.parentElement;
    if (!parent?.closest('.mf-html')) return;
    const view = parent.closest('.mf-view');
    if (!view) return;
    const block = this.doc.getBlock(idx), opts = this.ui.getRenderOpts();
    const raw = MF.blockSyntax.body(this.doc.getBlockText(block));
    const elements = MF.editContent.proseElements(view,true);
    const i = elements.findIndex(p=>p.contains(node));
    if (i < 0) return;
    const {runs} = MF.containers.inlineMap(block,raw,opts);
    const run = runs[i];
    if (runs.length !== elements.length || !run?.htmlContainer) return;
    const pos = this.charOffsetAtPoint(elements[i],node,hit.startOffset) - (run.commentPrefix || 0);
    const spans = MF.inlineSourceSpans(run.src,opts);
    const text = spans.find(s=>s.kind==='text' && pos>=s.visible && pos<=s.visible+s.end-s.start);
    const n = text ? text.start+pos-text.visible : MF.inlinePositions(run.src,opts).toSource(pos);
    const offset = run.toRaw(n ?? 0);
    if (offset == null) return;
    const point = new MF.LineIndex(raw).position(offset,this.doc.sourceLineOf(idx)-1);
    return sourceRange(point,point,false);
  };

  function sourceRange(a,b,reversed,y,reading) {
    return {source:[reversed ? {anchor:b,head:a} : {anchor:a,head:b}],primary:0,y,reading};
  }

  function fieldPosition(doc,idx,anchor,head) {
    const block = doc.getBlock(idx);
    if (!block || doc.indexAtLine(anchor.line+1) !== idx) return;
    const map = MF.containers.fieldMap(block.type,doc.getBlockText(block));
    if (!map) return;
    const base = doc.sourceLineOf(idx)-1;
    const at = pos => map.lines.lineStart(pos.line-base)+pos.ch;
    for (const run of [map.body,map.language]) {
      if (!run) continue;
      const a = run.toInline(at(anchor)), b = run.toInline(at(head));
      if (a == null || b == null) continue;
      return {id:block.id,input:block.type,language:run===map.language,
        start:Math.min(a,b),end:Math.max(a,b),direction:a>b?'backward':'forward'};
    }
  }

  // Source endpoints can cut through an entity or a bare URL. If the
  // renderer confirmed the identical spelling, expose just those tokens
  // as text for this edit. Include intervening spellings too, so a
  // replacement never cuts through a partially decoded selection.
  function placeWritten(a,f) {
    const exposed = new Map();
    const left = Math.min(a.logical.charOffset,f.logical.charOffset);
    const right = Math.max(a.logical.charOffset,f.logical.charOffset);
    for (const t of a.tokens || f.tokens) {
      if (t===a.token || t===f.token || (left<=t.start && t.end<=right && a.run.element.contains(t.node))) {
        exposed.set(t.node,document.createTextNode(t.text));
      }
    }
    function endpoint(p) {
      if (!p.token) return p.dom(false);
      return {node:exposed.get(p.token.node),offset:p.inside};
    }
    const start = endpoint(a), end = a===f ? start : endpoint(f);
    const parents = new Set();
    for (const [node,literal] of exposed) {
      parents.add(node.parentNode);
      node.replaceWith(literal);
    }
    restoreSelectionPoints(global.getSelection(),start.node,start.offset,end.node,end.offset);
    for (const parent of parents) parent.normalize();
  }

  Editor.prototype.restoreSourcePosition = function ({source,primary,y,reading}) {
    const {anchor,head} = source[primary] || source[0];
    const idx = this.doc.indexAtLine(head.line+1);
    if (!reading && source.length===1 && !this.isRichBlock(this.doc.getBlock(idx))) {
      const point = fieldPosition(this.doc,idx,anchor,head);
      if (point) return this.restoreStructuralCaret({...point,y});
    }
    if (!this.viewport.getMountedElement(idx)) this.viewport.scrollToIndex(idx,'start');
    if (!reading && source.length === 1 && anchor.line === head.line && this.doc.getBlock(idx)?.type === 'footnote' &&
        head.line === this.doc.sourceLineOf(idx)-1) {
      const label = this.viewport.getMountedElement(idx)?.querySelector('.mf-view > [data-mf-fn-source] > .mf-fn-label');
      const prefix = label && MF.footnoteSource(JSON.parse(label.parentElement.dataset.mfFnSource)).prefixes[0];
      if (prefix && Math.min(anchor.ch,head.ch) < prefix.length && Math.max(anchor.ch,head.ch) <= prefix.length) {
        this.enter(idx,{placeCaret:view => {
          const node = view.querySelector('.mf-fn-label').firstChild;
          global.getSelection().setBaseAndExtent(node,anchor.ch,node,head.ch);
        }});
        const s = global.getSelection();
        return this.alignPoint({node:s.focusNode,offset:s.focusOffset},y);
      }
    }
    const map = positions(this);
    const collapsed = anchor.line === head.line && anchor.ch === head.ch;
    const f = map.toLive(head,reading,!collapsed), a = collapsed ? f : map.toLive(anchor,false,true);
    const spelling = a?.token || f?.token;
    // A virtual cross-block selection cannot carry a partially exposed
    // token. Leave it unarmed, like any other unrepresentable source range.
    if (!f || !a || source.length!==1 ||
        (spelling && (reading || a.run!==f.run || !this.isRichBlock(this.doc.getBlock(idx)))) ||
        (!spelling && !collapsed && a.logical.blockIdx===idx && a.logical.charOffset===f.logical.charOffset)) {
      this.viewport.scrollToIndex(idx,'start');
      if (!reading) this.ui.toast('此源码位置无法在正文中完整表示，已定位到所在区块。');
      return;
    }
    if (!reading) {
      if (a.logical.blockIdx !== idx) {
        const reverse = a.logical.blockIdx > idx;
        this.showSelection(reverse ? f.logical : a.logical,reverse ? a.logical : f.logical,reverse);
      } else {
        this.enter(idx,{placeCaret() {
          if (spelling) return placeWritten(a,f);
          const start = a.dom(collapsed), end = collapsed ? start : f.dom();
          restoreSelectionPoints(global.getSelection(),start.node,start.offset,end.node,end.offset);
        }});
      }
    }
    if (spelling && this.editing!==idx) return;
    const sel = global.getSelection();
    this.alignPoint(this.editing === idx ? {node:sel.focusNode,offset:sel.focusOffset} : f.dom(),y);
  };

  Editor.prototype.alignPoint = function ({node,offset,dy},y) {
    const box = this.viewport.getScroller().getBoundingClientRect();
    const measure = () => (dy == null ? topOf(node,offset) : node.getBoundingClientRect().top+dy)-box.top;
    const top = measure();
    if (y == null && top >= 0 && top < box.height-32) return;
    const target = y ?? box.height*0.4;
    // A distant jump can mount earlier paragraphs whose measured heights
    // differ from estimates. Settle them before the final pixel adjustment.
    if (this.viewport.scrollBy(top-target)) {
      this.viewport.render(false);
      if (node.isConnected) this.viewport.scrollBy(measure()-target);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
