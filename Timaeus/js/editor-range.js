/* A draft and a virtual selection both reduce to two ordered text points.
 * Only the ends survive replacement. The middle needs no rendered view. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {joinText} = MF.blockSyntax;

  function endpoint(editor,map,line,node,offset,opts) {
    const boundary = MF.editContent.objectEdge(map.root,node,offset);
    if (boundary) return MF.textPoint(map,{boundary},opts);
    const run = map.runs.find(r => r?.span && r.element === line);
    if (!run) return null;
    const pos = editor.charOffsetAtPoint(line,node,offset);
    const point = MF.textPoint(map,{...MF.editContent.textAffinity(node,offset),charOffset:run.span.start+pos,atStart:!pos},opts);
    return point?.run === run ? point : null;
  }

  // Enter creates a sibling. Pasted paragraphs continue the same item.
  // Both inherit the outer prefix and the line ending at the cut.
  function continuation({lines,terminal},run) {
    const row = lines.position(run.at).line;
    const eol = lines.text.slice(lines.lineEnd(row),lines.lineStart(row+1)) || terminal || '\n';
    const prefix = lines.text.slice(lines.lineStart(row),run.at);
    const {type,marker,task} = run.owner || {};
    if (!type) return {eol,sibling:eol+eol,indent:''};
    if (marker) {
      const m = MF.listMarker(marker);
      if (!m) return null;
      const at = prefix.lastIndexOf(marker);
      if (at < 0) return null;
      const outer = prefix.slice(0,at);
      const next = m.ordered ? marker.replace(/\d+/,String(m.number+1)) : marker;
      const box = task ? task.replace(/[xX]/,' ') : '';
      return {eol,sibling:eol+outer+next+box,indent:outer+' '.repeat(m.indent),box};
    }
    const indent = type === 'footnote' ? '    ' : prefix;
    if (type !== 'footnote' && !(type === 'quote' && prefix.includes('>'))) return null;
    return {eol,sibling:eol+indent.trimEnd()+eol+indent,indent};
  }

  function formatRange({map,a,b,opts},kind) {
    if (MF.inline.formats[kind]) {
      return MF.formatTextRuns(kind,map,a.run.span.start+a.pos,b.run.span.start+b.pos,opts);
    }
    return MF.sourceFormat.transformRuns(map,a.run,b.run,kind,opts);
  }

  function sourceCut(point,insertion = false,scope) {
    if (!point || !point.inline.boundary(point.pos)) return null;
    const cut = point.inline.cut(point.pos,insertion ? point.affinity : undefined,scope);
    const at = cut && point.run.toRaw(cut.raw);
    return at == null ? null : {...cut,at};
  }

  // Two cuts in a single prose run. Only the selected characters become
  // object content. Keep untouched source, including each continuation line.
  Editor.prototype.proseSlice = function (draft,range,opts) {
    if (!MF.blockSyntax.body(draft.text)) return {content:'',prefix:'',suffix:''};
    const map = this.textMap(this.editing,opts,draft.text);
    if (!map) return null;
    const {sameLine} = this.inspectRange(range);
    const line = sameLine || (map.type === 'paragraph' && map.runs[0]?.element);
    if (!line || line.tagName !== 'P') return null;
    const a = endpoint(this,map,line,range.startContainer,range.startOffset,opts);
    const b = endpoint(this,map,line,range.endContainer,range.endOffset,opts);
    if (!a || a.run !== b?.run || a.boundary || b.boundary || a.run.heading) return null;
    const {run,inline} = a;
    const x = sourceCut(a), y = sourceCut(b), content = inline.literal(a.pos,b.pos);
    if (!x || !y || content == null) return null;
    // A delimiter beside the cut can acquire a different meaning at the
    // new paragraph edge. Verify both surviving fragments before writing.
    const same = (text,from,to) => {
      const m = MF.inlinePositions(text,opts);
      return m.length === to-from && m.fragment(0,m.length) === inline.fragment(from,to);
    };
    if (!same(run.src.slice(0,x.raw)+x.close,0,a.pos) ||
        !same(y.open+run.src.slice(y.raw),b.pos,inline.length)) return null;
    const body = map.lines.text;
    const prefix = a.pos ? body.slice(run.owner ? run.at : 0,x.at)+x.close : '';
    const suffix = b.pos < inline.length ? y.open+body.slice(y.at,run.end) : '';
    return {map,run,content,prefix,suffix};
  };

  Editor.prototype.placeNestedBlock = function (draft,{map,run,prefix,suffix},value,type,opts) {
    const reject = () => { this.ui.toast(unsafe); return false; };
    const context = continuation(map,run);
    if (!context) return reject();
    const {eol,indent} = context;
    const gap = eol+indent.trimEnd()+eol+indent;
    const before = map.lines.text.slice(0,run.at) + (prefix ? prefix+gap : '');
    const object = value.replace(/\n/g,eol+indent);
    const text = before+object+(suffix ? gap+suffix : '')+map.lines.text.slice(run.end);
    const next = MF.containers.reparseText(text,map.type,map.base,opts);
    const inserted = next?.objects.find(o => o.kind === type && o.from === before.length && o.to === before.length+object.length);
    if (!inserted) return reject();
    const retained = MF.containers.sourceRange(map,0,0).after;
    const others = MF.containers.sourceRange({...next,objects:next.objects.filter(o => o !== inserted)},0,0).after;
    if (retained.length !== others.length || retained.some((s,i) => s !== others[i])) return reject();
    const index = next.objects.filter(o => o.kind === type).indexOf(inserted);
    this.syncRichHistoryCaret(map.root);
    return this.transact({first:this.editing,draft,raw:text+map.terminal,joinTypes:[map.type]},
      target => this.enterObject(target,type,index));
  };

  // There is no text run on the other side of a whole-block selection.
  // Use the same source cut and protection rules for its one partial edge.
  Editor.prototype.containerFragment = function (point,left,opts) {
    const map = this.textMap(point.blockIdx,opts);
    const p = MF.textPoint(map,point,opts);
    const cut = sourceCut(p);
    if (!cut || p.run.cell) return null;
    const {lines} = map;
    const range = MF.containers.sourceRange(map,left ? cut.at : 0,left ? lines.text.length : cut.at);
    if (range.blocked) return null;
    if (left) return lines.text.slice(0,range.from) + cut.close;
    const row = lines.position(p.run.at).line;
    const prefix = lines.text.slice(lines.lineStart(row),p.run.at);
    return prefix + cut.open + lines.text.slice(range.to);
  };

  function replaceRange({map,a,b,opts},action) {
    const md = action.markdown, literal = action.text || '';
    const single = !action.enter && !action.blocks && !/[\r\n]/.test(md ?? literal);
    const scope = single && a.inline === b.inline ? a.inline.enclosure(a,b,md) : null;
    const x = sourceCut(a,true,scope), y = sourceCut(b,false,scope);
    if (!x || !y) return null;
    const left = a.run.src.slice(scope?.from ?? 0,x.raw), suffix = b.run.src.slice(y.raw,scope?.to);
    const right = y.open + suffix;
    const insert = md ?? (x.literal && single ? literal :
      MF.escapeMarkdownText(literal,{...opts,notLineStart:!!scope || !!left}));
    if (map === b.map && x.at > y.at) return null;
    const keep = MF.containers.sourceRange(map,x.at,map === b.map ? y.at : map.lines.text.length);
    const rest = map === b.map ? keep : MF.containers.sourceRange(b.map,0,y.at);
    if (keep.blocked || rest.blocked) return {blocked:keep.blocked || rest.blocked};
    const objects = keep.before;
    let head = map.lines.text.slice(0,keep.from);
    // The closing hashes or Setext underline belong to the heading, not
    // its last visible character. A join retains the left block's syntax.
    const closing = map.type === 'heading' ? map.lines.text.slice(a.run.end) : '';
    let tail = b.map.lines.text.slice(rest.to,b.map.type === 'heading' ? b.run.end : undefined);
    // A surviving table needs a paragraph separator on the edited side.
    if (a.boundary?.after) {
      const gap = continuation(map,a.run);
      if (!gap) return null;
      head += gap.sibling;
    }
    if (b.boundary && !b.boundary.after) {
      const gap = continuation(b.map,b.run);
      if (!gap || b.boundary.kind !== 'table') return null;
      tail = gap.sibling + tail;
    }
    if (action.enter || /[\r\n]/.test(insert)) {
      const context = continuation(map,a.run);
      if (!context) return null;
      const {eol,sibling,indent} = context;
      const [first,...rows] = insert.split(/\r\n?|\n/);
      const inner = action.enter ? sibling : first + rows.map((line,i) =>
        eol + (!line && i < rows.length-1 ? indent.trimEnd() : indent) + line).join('');
      const before = head + x.close + closing + inner;
      const expected = action.enter ? [left+x.close,right] :
        (left+x.close + insert.replace(/\r\n?/g,'\n') + right).split(/\n\n/);
      if (action.enter && context.box) objects.push('task:'+context.box);
      return {text:before + y.open + tail,caret:before.length,expected,objects:objects.concat(rest.after)};
    }
    // Typed text inherits the retained style. Pasted Markdown brings its
    // own wrappers. Refuse joins which silently create another inline token.
    const inherit = md == null || scope?.literal;
    const prefix = inherit ? left + insert + x.close : joinText(left+x.close,insert,false,opts);
    if (prefix == null) return null;
    const joined = scope?.literal ? prefix+right : joinText(prefix,right,false,opts);
    if (joined == null) return null;
    if (!joined.startsWith(left) || !joined.endsWith(suffix) || joined.length < left.length+suffix.length) return null;
    const middle = joined.slice(left.length,joined.length-suffix.length);
    const caret = head.length + (inherit ? insert.length : Math.min(middle.length,prefix.length-left.length));
    const text = head + middle + tail + closing;
    const expected = scope ? a.run.src.slice(0,scope.from) + joined + b.run.src.slice(scope.to) : joined;
    return {text,caret,expected:[expected],objects:objects.concat(rest.after)};
  }

  // Enter can create a paragraph, and changing a marker can divide a list.
  // Keep positions relative to this splice even when it spans several blocks.
  function parseResult(text,map,opts,expected,format) {
    const split = expected?.length > 1 && /^(paragraph|heading)$/.test(map.type);
    const lists = map.type === 'list' && MF.sourceFormat.listKinds.test(format);
    if (!split && !lists) return MF.containers.reparseText(text,map.type,map.base,opts);
    const lines = new MF.LineIndex(text), runs = [];
    for (const block of MF.relex(text,map.base,true,opts)) {
      if (block.type === 'blank') continue;
      if (block.type !== (split && runs.length ? 'paragraph' : map.type)) return null;
      const at = lines.lineStart(block.start-map.base);
      const body = text.slice(at,lines.lineEnd(block.end-map.base-1));
      for (const run of MF.containers.textMap(block,body,opts).runs) {
        if (!run) return null;
        runs.push({src:run.src,toInline:pos => run.toInline(pos-at),toRaw(pos) {
          const local = run.toRaw(pos);
          return local == null ? null : at+local;
        }});
      }
    }
    return {lines,runs,multiple:true};
  }

  // Re-read the candidate before releasing the draft. Every surviving
  // paragraph and both ends of the new selection must be addressable.
  function planRange(input,action) {
    const {map,a,b,opts,reverse} = input;
    if (action.format && (!a.inline.boundary(a.pos) || !b.inline.boundary(b.pos))) return null;
    const result = action.format ? {text:formatRange(input,action.format)} : replaceRange(input,action);
    if (result?.blocked) return result;
    if (result?.text == null) return null;
    const {text,caret,expected} = result;
    const next = parseResult(text,map,opts,expected,action.format);
    if (!next) return null;
    const runs = next.runs;
    if (expected) {
      const actual = MF.containers.sourceRange(next,0,0).after;
      if (actual.length !== result.objects.length || actual.some((item,i) => item !== result.objects[i])) return null;
      const sources = [...map.runs.slice(0,a.index).map(r => r?.src), ...expected,
        ...b.map.runs.slice(b.index+Number(!b.boundary)).map(r => r?.src)];
      if (sources.length !== runs.length || sources.some((src,i) => src !== runs[i]?.src)) return null;
      const target = runs[a.index+expected.length-1];
      const inner = target.toInline(caret);
      const last = MF.inlinePositions(target.src,opts);
      const first = expected.length === 1 ? last : MF.inlinePositions(runs[a.index].src,opts);
      const suffix = last.length - (b.inline.length-b.pos);
      // A new delimiter can absorb text outside the selection, even when
      // the block parser still sees the original number of paragraphs.
      if (inner == null || !last.toVisible(inner) || suffix < 0 ||
          first.fragment(0,a.pos) !== a.inline.fragment(0,a.pos) ||
          last.fragment(suffix,last.length) !== b.inline.fragment(b.pos,b.inline.length)) return null;
    } else if (runs.length !== map.runs.length) return null;
    function position(point,bias) {
      const run = runs[point.index];
      if (!run) return null;
      const inline = run.map ??= MF.inlinePositions(run.src,opts);
      if (inline.length !== point.inline.length) return null;
      // Newly created markers belong outside the selected text. The old
      // affinity described the plain text, not these new boundaries.
      const side = MF.inline.formats[action.format] ? {bias} : point.affinity;
      return run.toRaw(inline.toSource(point.pos,side) ?? inline.toSource(point.pos));
    }
    const from = caret ?? position(a,1), to = caret ?? position(b,-1);
    if (from == null || to == null) return null;
    const start = next.lines.position(from,map.base), end = next.lines.position(to,map.base);
    const joinTypes = next.multiple ? undefined : [map.type];
    return {text,joinTypes,source:[reverse ? {anchor:end,head:start} : {anchor:start,head:end}]};
  }

  const unsafe = '无法在保留段落和行内格式的同时完成本次编辑，请缩小选区或使用源码。';

  // Read both ends before the browser can replace them with an IME
  // candidate. A preedit and a direct keystroke differ only in when the
  // final text becomes available. Nothing is written until commitRange.
  function readRange(editor,{view,info,range,bounds,reverse}) {
    const first = bounds ? bounds.start.blockIdx : editor.editing;
    const last = bounds ? bounds.end.blockIdx : first;
    const opts = {...editor.ui.getRenderOpts(),katex:false};
    try {
      const draft = view && (editor.changed ? editor.structureDraft() : editor.editVersion());
      if (view && !draft) return {error:unsafe};
      const map = editor.textMap(first,opts,draft?.text);
      const endMap = first === last ? map : editor.textMap(last,opts);
      if (!map || !endMap) return {error:unsafe};
      const a = bounds ? MF.textPoint(map,bounds.start,opts) :
        endpoint(editor,map,info.startLine,range.startContainer,range.startOffset,opts);
      const b = bounds ? MF.textPoint(endMap,bounds.end,opts) :
        endpoint(editor,map,info.endLine,range.endContainer,range.endOffset,opts);
      if (!a || !b || (map === endMap && a.index > b.index)) return {error:unsafe};
      if (view) editor.syncRichHistoryCaret(view);
      return {first,last,draft,bounds,map,a,b,opts,reverse};
    } catch (error) {
      console.error('Cannot resolve selection',error);
      return {error:unsafe};
    }
  }

  Editor.prototype.commitRange = function (input,action) {
    const reject = message => { this.ui.toast(message); return false; };
    if (input.error) return reject(input.error);
    const {first,last,draft,bounds,map,a,b} = input;
    if (!action.format && (a.run.cell || b.run.cell)) {
      return reject('选区只覆盖表格的一部分。请在同一单元格内编辑，或选中整张表格。');
    }
    const nestedHeading = point => point.run.heading && point.map.type !== 'heading';
    if (!MF.inline.formats[action.format] && (nestedHeading(a) || nestedHeading(b) ||
        (map === b.map && a.run.owner?.scope !== b.run.owner?.scope))) {
      return reject('选区跨越不同层级，请在同一层内编辑。');
    }
    let plan;
    try { plan = planRange(input,action); }
    catch (error) { console.error('Cannot prepare replacement',error); }
    if (plan?.blocked === 'task') return reject('这次接合会丢失另一项任务的勾选状态。请保留它的复选框，或选中整项任务。');
    if (!plan || plan.blocked) return reject(unsafe);
    if (map === b.map && plan.text === map.lines.text && action.format) return true;
    const raw = plan.text + b.map.terminal;
    return this.transact({first,last,raw,joinTypes:plan.joinTypes,bounds,draft},
      () => this.restoreSourcePosition(plan));
  };

  // Resolve a single continuous selection without changing focus, delimiters,
  // or history. A completion may be cancelled while the draft is still live.
  Editor.prototype.noteSelection = function () {
    if (!this.isEditing() || !this.rich || this.composing) return null;
    const view = this.activeView(), range = this.currentRange();
    if (!range || !view?.contains(range.commonAncestorContainer)) return null;
    const info = this.inspectRange(range,true);
    if (info.crossCell || info.sourceLocked || info.inPre || info.literal) return null;
    const input = readRange(this,{view,range,info});
    const {first,draft,map,a,b,opts} = input;
    if (input.error) {
      if (!range.collapsed || this.changed || !this.doc.getBlock(this.editing)?.empty) return null;
      const raw = this.doc.getBlockText(this.doc.getBlock(this.editing));
      return {raw,first:this.editing,draft:this.editVersion(),from:0,to:0,opts:this.ui.getRenderOpts()};
    }
    if (a.boundary || b.boundary || a.run!==b.run) return null;
    const raw = map.lines.text+map.terminal;
    const offset = (point,bias) => point.run.toRaw(point.inline.toSource(point.pos,
      range.collapsed ? point.affinity : {bias}));
    const from = offset(a,1), to = offset(b,-1);
    if (from==null || to==null || from>to || /[\r\n]/.test(raw.slice(from,to))) return null;
    return {raw,first,draft,from,to,opts,run:a.run};
  };

  Editor.prototype.editDocumentRange = function (bounds,action) {
    const {start,end,reversed} = bounds;
    if (start.boundary?.kind === 'cell' || end.boundary?.kind === 'cell') {
      this.ui.toast('选区从空单元格跨到表外，请在单元格内编辑或选中整张表格。');
      return false;
    }
    const type = this.doc.getBlock(start.blockIdx)?.type;
    // A whole block, an untouched right boundary and a standalone pasted
    // block have no pair of inline cuts. Keep the surrounding blocks apart.
    const inside = start.boundary || ((start.atStart || start.bias > 0) && /^(quote|list|footnote|table)$/.test(type));
    if (this.ui.getMode() === 'source' || end.charOffset === Infinity || !end.charOffset ||
        (!start.charOffset && !inside && start.blockIdx !== end.blockIdx) ||
        (action.blocks && type === 'paragraph')) {
      return this.replaceBlockSelection(bounds,action);
    }
    return this.commitRange(readRange(this,{bounds,reverse:reversed}),action);
  };

  Editor.prototype.selectedRangeInput = function (view,action = {},info) {
    const sel = global.getSelection();
    if (!view || !sel?.rangeCount || this.composing) return false;
    const range = sel.getRangeAt(0);
    if (!view.contains(range.commonAncestorContainer)) return false;
    info ||= this.inspectRange(range);
    const {startLine,endLine,sameLine,crossCell,partial} = info;
    const kind = action.format;
    const wrap = MF.sourceFormat.listKinds.test(kind) &&
      startLine?.matches('blockquote > p,.mf-fn-body > p') && startLine.parentElement === endLine?.parentElement;
    const type = this.doc.getBlock(this.editing)?.type;
    const list = startLine?.closest('ul,ol');
    // A marker belongs to its item, whether the text is selected or the
    // caret is inside it. Lifting and reparenting keep their separate rules.
    const inList = list && list === endLine?.closest('ul,ol');
    const changeMarker = inList && (kind === 'olist' ? list.tagName === 'UL' : kind === 'list' && list.tagName === 'OL');
    if (!wrap && sel.isCollapsed && !changeMarker) return false;
    if (partial || crossCell) return kind ? false : {error:'请在同一单元格或完整的行内对象内编辑。'};
    const inline = MF.inline.formats[kind];
    if (!wrap && !/^(paragraph|heading|quote|list|footnote)$/.test(type) && !(inline && sameLine && info.cell)) return false;
    if (!startLine || !endLine) {
      if (kind || (!MF.editContent.objectEdge(view,range.startContainer,range.startOffset) &&
          !MF.editContent.objectEdge(view,range.endContainer,range.endOffset))) return false;
    }
    if (!wrap && kind && !inline && inList) {
      if (!changeMarker || !startLine.matches('li > p:first-of-type') || endLine.nextElementSibling) return false;
    } else if (!wrap && sameLine) {
      if (action.blocks || info.protectedSource || info.leftAtom || info.rightAtom) return false;
      // Applying a style creates two new boundaries even in plain text.
      // A native replacement within a single text owner still needs none.
      if (!inline) {
        if (kind || info.cell || info.literal) return false;
        const parent = range.commonAncestorContainer;
        if (parent !== sameLine && !MF.inline.isWrapper(parent.tagName) &&
            !(action.markdown && MF.inline.isWrapper(parent.parentElement?.tagName))) return false;
      }
    }
    const reverse = MF.editContent.selectionReversed(sel,range);
    return readRange(this,{view,info,range,reverse});
  };

  Editor.prototype.editSelectedRange = function (view,action,info) {
    const input = this.selectedRangeInput(view,action,info);
    if (!input) return false; // Native edit inside a single text owner.
    this.commitRange(input,action);
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
