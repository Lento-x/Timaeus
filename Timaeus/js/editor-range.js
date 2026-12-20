/* A draft and a virtual selection both reduce to two ordered text points.
 * Only the ends survive replacement. The middle needs no rendered view. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {joinText} = MF.blockSyntax;
  const objects = 'table,pre,.mf-math-block,.mf-html,.mf-li-task,hr';

  // A list item and a neighbouring paragraph may both belong to one
  // quote. A sublist belongs to its parent item, one level further in.
  function paragraphParent(line) {
    const containers = 'li,blockquote,.mf-fn-body';
    const owner = line.closest(containers);
    return owner?.matches('li') ? owner.parentElement.closest(containers) : owner;
  }

  function endpoint(editor,map,line,node,offset,opts) {
    const run = map.runs.find(r => r.element === line);
    if (!run) return null;
    const pos = editor.charOffsetAtPoint(line,node,offset);
    const point = MF.textPoint(map,{charOffset:run.span.start+pos,atStart:!pos},opts);
    return point?.run === run ? point : null;
  }

  // Enter creates a sibling. Pasted paragraphs continue the same item.
  // Both inherit the outer prefix and the line ending at the cut.
  function continuation({lines,terminal},run) {
    const row = lines.position(run.at).line;
    const eol = lines.text.slice(lines.lineEnd(row),lines.lineStart(row+1)) || terminal || '\n';
    const prefix = lines.text.slice(lines.lineStart(row),run.at);
    const {type,marker} = run.owner || {};
    if (!type) return {eol,sibling:eol+eol,indent:''};
    if (marker) {
      const m = MF.listMarker(marker);
      if (!m) return null;
      const at = prefix.lastIndexOf(marker);
      if (at < 0) return null;
      const outer = prefix.slice(0,at);
      const next = m.ordered ? marker.replace(/\d+/,String(m.number+1)) : marker;
      return {eol,sibling:eol+outer+next,indent:outer+' '.repeat(m.indent)};
    }
    const indent = type === 'footnote' ? '    ' : prefix;
    if (type !== 'footnote' && !(type === 'quote' && prefix.includes('>'))) return null;
    return {eol,sibling:eol+indent.trimEnd()+eol+indent,indent};
  }

  function formatRange({map,a,b,opts},kind) {
    const {lines,base} = map;
    if (MF.inline.formats[kind]) {
      return MF.formatTextRuns(kind,map,a.run.span.start+a.pos,b.run.span.start+b.pos,opts);
    }
    const first = lines.position(a.run.at).line, last = lines.position(b.run.end).line;
    return MF.sourceFormat.transformText(lines,first,last,kind,opts,base);
  }

  function replaceRange({map,a,b,opts},action) {
    const x = a.inline.cut(a.pos), y = b.inline.cut(b.pos);
    if (!x || !y) return null;
    const left = a.run.src.slice(0,x.raw), right = y.open + b.run.src.slice(y.raw);
    const md = action.markdown;
    const insert = md ?? MF.escapeMarkdownText(action.text || '',{...opts,notLineStart:!!left});
    const start = a.run.toRaw(x.raw), end = b.run.toRaw(y.raw);
    const head = map.lines.text.slice(0,start);
    // The closing hashes or Setext underline belong to the heading, not
    // its last visible character. A join retains the left block's syntax.
    const closing = map.type === 'heading' ? map.lines.text.slice(a.run.end) : '';
    const tail = b.map.lines.text.slice(end,b.map.type === 'heading' ? b.run.end : undefined);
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
      return {text:before + y.open + tail,caret:before.length,expected};
    }
    // Typed text inherits the retained style. Pasted Markdown brings its
    // own wrappers. Refuse joins which silently create another inline token.
    const prefix = md == null ? left + insert + x.close : joinText(left+x.close,insert,false,opts);
    if (prefix == null) return null;
    const joined = joinText(prefix,right,false,opts);
    if (joined == null) return null;
    const suffix = b.run.src.slice(y.raw);
    if (!joined.startsWith(left) || !joined.endsWith(suffix) || joined.length < left.length+suffix.length) return null;
    const middle = joined.slice(left.length,joined.length-suffix.length);
    const caret = start + (md == null ? insert.length : Math.min(middle.length,prefix.length-left.length));
    const text = head + middle + tail + closing;
    return {text,caret,expected:[joined]};
  }

  // Top-level Enter and multi-paragraph paste produce separate blocks.
  // Keep candidate offsets in the coordinate system of the whole splice.
  function parseResult(text,map,opts,expected) {
    if (!(expected?.length > 1 && /^(paragraph|heading)$/.test(map.type))) {
      return MF.containers.reparseText(text,map.type,map.base,opts);
    }
    const lines = new MF.LineIndex(text), runs = [];
    for (const block of MF.relex(text,map.base,true,opts)) {
      if (block.type === 'blank') continue;
      if (block.type !== (runs.length ? 'paragraph' : map.type)) return null;
      const at = lines.lineStart(block.start-map.base);
      const body = text.slice(at,lines.lineEnd(block.end-map.base-1));
      const [run] = MF.containers.textMap(block,body,opts).runs;
      if (!run) return null;
      runs.push({src:run.src,toInline:pos => run.toInline(pos-at)});
    }
    return {lines,runs,multiple:true};
  }

  // Re-read the candidate before releasing the draft. Every surviving
  // paragraph and both ends of the new selection must be addressable.
  function planRange(input,action) {
    const {map,a,b,opts,reverse} = input;
    if (!a.inline.boundary(a.pos) || !b.inline.boundary(b.pos)) return null;
    const result = action.format ? {text:formatRange(input,action.format)} : replaceRange(input,action);
    if (result?.text == null) return null;
    const {text,caret,expected} = result;
    const next = parseResult(text,map,opts,expected);
    if (!next) return null;
    const runs = next.runs;
    if (expected) {
      const sources = [...map.runs.slice(0,a.index).map(r => r.src), ...expected,
        ...b.map.runs.slice(b.index+1).map(r => r.src)];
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
    function position(point) {
      const run = runs[point.index];
      if (!run) return null;
      const inline = MF.inlinePositions(run.src,opts);
      if (inline.length !== point.inline.length) return null;
      return run.toRaw(inline.toSource(point.pos));
    }
    const from = caret ?? position(a), to = caret ?? position(b);
    if (from == null || to == null) return null;
    const start = next.lines.position(from,map.base), end = next.lines.position(to,map.base);
    const joinTypes = next.multiple ? undefined : [map.type];
    return {text,joinTypes,source:[reverse ? {anchor:end,head:start} : {anchor:start,head:end}]};
  }

  const unsafe = '无法在保留段落和行内格式的同时完成本次编辑，请缩小选区或使用源码。';
  const independent = '选区跨过任务、表格或独立对象，请分开编辑。';
  function intersectsObject(editor,root,range,start,end) {
    const elements = root.querySelectorAll(objects);
    if (!elements.length) return false;
    range ||= editor.docBlockRange(root,start,end);
    return Array.from(elements).some(el => range.intersectsNode(el));
  }

  // Resolve both endpoints against one immutable draft, or against the
  // two original blocks. Never apply the deletion before planning insertion.
  function applyRange(editor,action,{view,info,range,bounds,reverse}) {
    const first = bounds ? bounds.start.blockIdx : editor.editing;
    const last = bounds ? bounds.end.blockIdx : first;
    const opts = {...editor.ui.getRenderOpts(),katex:false};
    const reject = message => { editor.ui.toast(message); return false; };
    if (MF.inline.formats[action.format] && opts[action.format === 'underline' ? 'html' : action.format] === false) {
      return reject('请先在 Markdown 设置中启用对应语法。');
    }
    let draft, map, endMap, plan;
    try {
      if (view && editor.changed) {
        draft = editor.structureDraft();
        if (!draft) return reject(unsafe);
      }
      map = editor.textMap(first,opts,draft?.text);
      endMap = first === last ? map : editor.textMap(last,opts);
      if (!map || !endMap) return reject(unsafe);
      const a = bounds ? MF.textPoint(map,bounds.start,opts) :
        endpoint(editor,map,info.startLine,range.startContainer,range.startOffset,opts);
      const b = bounds ? MF.textPoint(endMap,bounds.end,opts) :
        endpoint(editor,map,info.endLine,range.endContainer,range.endOffset,opts);
      if (!a || !b || (map === endMap && a.index > b.index)) return reject(unsafe);
      if (!action.format) {
        const start = bounds?.start.charOffset, end = bounds?.end.charOffset;
        if (intersectsObject(editor,map.root,range,start,map === endMap ? end : Infinity) ||
            (map !== endMap && intersectsObject(editor,endMap.root,null,0,end))) {
          return reject(independent);
        }
      }
      const prose = point => point.map.type === 'heading' || point.run.element.matches('p');
      if (!MF.inline.formats[action.format] && (!prose(a) || !prose(b) ||
          (map === endMap && paragraphParent(a.run.element) !== paragraphParent(b.run.element)))) {
        return reject('选区跨越不同层级，请在同一层内编辑。');
      }
      plan = planRange({map,a,b,opts,reverse},action);
    } catch (error) {
      console.error('Cannot resolve selection',error);
    }
    if (!plan) return reject(unsafe);
    if (map === endMap && plan.text === map.lines.text && action.format) return true;
    if (view) editor.syncRichHistoryCaret(view);
    const raw = plan.text + endMap.terminal;
    return editor.transact({first,last,raw,joinTypes:plan.joinTypes,bounds,draft},
      () => editor.restoreSourcePosition(plan));
  }

  Editor.prototype.editDocumentRange = function (bounds,action) {
    const {start,end,reversed} = bounds;
    const type = this.doc.getBlock(start.blockIdx)?.type;
    // A whole block, an untouched right boundary and a standalone pasted
    // block have no pair of inline cuts. Keep the surrounding blocks apart.
    if (this.ui.getMode() === 'source' || end.charOffset === Infinity || !end.charOffset ||
        (!start.charOffset && start.blockIdx !== end.blockIdx) ||
        (action.blocks && type === 'paragraph')) {
      return this.replaceBlockSelection(bounds,action);
    }
    return applyRange(this,action,{bounds,reverse:reversed});
  };

  Editor.prototype.editSelectedRange = function (view,action,info) {
    const sel = global.getSelection();
    if (!view || !sel?.rangeCount || sel.isCollapsed || this.composing) return false;
    const range = sel.getRangeAt(0);
    if (!view.contains(range.commonAncestorContainer)) return false;
    if (!/^(quote|list|footnote)$/.test(this.doc.getBlock(this.editing)?.type)) return false;
    info ||= this.inspectRange(range);
    const {startLine,endLine,sameLine,crossCell,partial} = info;
    if (!action.format && (partial || crossCell)) {
      this.ui.toast('请在同一单元格或完整的行内对象内编辑。');
      return true;
    }
    if (sameLine || !startLine || !endLine || crossCell || partial) return false;
    const list = startLine.closest('ul,ol');
    if (action.format && !MF.inline.formats[action.format] && list && list === endLine.closest('ul,ol')) return false;
    const reverse = sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset;
    applyRange(this,action,{view,info,range,reverse});
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
