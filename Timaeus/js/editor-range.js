/* A range inside one editable container has two ordered endpoints.
 * Direction belongs to the selection, never to the choice of paragraph. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {terminal,joinText} = MF.blockSyntax;

  // A list item and a neighbouring paragraph may both belong to one
  // quote. A sublist belongs to its parent item, one level further in.
  function paragraphParent(line) {
    const containers = 'li,blockquote,.mf-fn-body';
    const owner = line.closest(containers);
    return owner?.matches('li') ? owner.parentElement.closest(containers) : owner;
  }

  function endpoint(editor,map,line,node,offset,opts) {
    const index = map.runs.findIndex(run => run.element === line);
    if (index < 0) return null;
    const run = map.runs[index], inline = MF.inlinePositions(run.src,opts);
    const pos = editor.charOffsetAtPoint(line,node,offset);
    if (inline.length !== run.span.end-run.span.start || !inline.boundary(pos)) return null;
    return {index,run,inline,pos};
  }

  // Enter creates a sibling. Pasted paragraphs continue the same item.
  // Both inherit the outer prefix and the line ending at the cut.
  function continuation(lines,run) {
    const row = lines.position(run.at).line;
    const eol = lines.text.slice(lines.lineEnd(row),lines.lineStart(row+1));
    const prefix = lines.text.slice(lines.lineStart(row),run.at);
    const {type,marker} = run.owner || {};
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
    const rows = lines.text.split(/\r?\n/);
    const next = MF.sourceFormat.transform(rows,first,last,kind,opts,base);
    if (!next) return null;
    return next.map((line,i) => line + lines.text.slice(lines.lineEnd(i),lines.lineStart(i+1))).join('');
  }

  function replaceRange({map,a,b,opts},action) {
    const x = a.inline.cut(a.pos), y = b.inline.cut(b.pos);
    if (!x || !y) return null;
    const left = a.run.src.slice(0,x.raw), right = y.open + b.run.src.slice(y.raw);
    const md = action.markdown;
    const insert = md ?? MF.escapeMarkdownText(action.text || '',{...opts,notLineStart:!!left});
    const start = a.run.toRaw(x.raw), end = b.run.toRaw(y.raw);
    const raw = map.lines.text, head = raw.slice(0,start), tail = raw.slice(end);
    if (action.enter || /[\r\n]/.test(insert)) {
      const context = continuation(map.lines,a.run);
      if (!context) return null;
      const {eol,sibling,indent} = context;
      const [first,...rows] = insert.split(/\r\n?|\n/);
      const inner = action.enter ? sibling : first + rows.map((line,i) =>
        eol + (!line && i < rows.length-1 ? indent.trimEnd() : indent) + line).join('');
      const before = head + x.close + inner;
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
    const text = head + middle + tail;
    return {text,caret,expected:[joined]};
  }

  // Re-read the candidate before releasing the draft. Every surviving
  // paragraph and both ends of the new selection must be addressable.
  function planRange(input,action) {
    const {map,a,b,type,opts,reverse} = input;
    const result = action.format ? {text:formatRange(input,action.format)} : replaceRange(input,action);
    if (result?.text == null) return null;
    const {text,caret,expected} = result;
    const next = MF.containers.reparseText(text,type,map.base,opts);
    if (!next) return null;
    const runs = next.runs;
    if (expected) {
      const sources = map.runs.map(r => r.src);
      sources.splice(a.index,b.index-a.index+1,...expected);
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
    return {text,source:[reverse ? {anchor:end,head:start} : {anchor:start,head:end}]};
  }

  Editor.prototype.editSelectedRange = function (view,action,info) {
    const sel = global.getSelection();
    if (!view || !sel?.rangeCount || sel.isCollapsed || this.composing) return false;
    const range = sel.getRangeAt(0);
    if (!view.contains(range.commonAncestorContainer)) return false;
    const idx = this.editing, block = this.doc.getBlock(idx);
    if (!/^(quote|list|footnote)$/.test(block?.type)) return false;
    info ||= this.inspectRange(range);
    const {startLine,endLine,sameLine,crossCell,partial} = info;
    const reject = message => { this.ui.toast(message); return true; };
    if (!action.format && (partial || crossCell)) return reject('请在同一单元格或完整的行内对象内编辑。');
    if (sameLine || !startLine || !endLine || crossCell || partial) return false;
    const style = MF.inline.formats[action.format];
    const list = startLine.closest('ul,ol');
    if (action.format && !style && list && list === endLine.closest('ul,ol')) return false;
    const objects = 'table,pre,.mf-math-block,.mf-html,.mf-li-task,hr';
    if (!action.format && Array.from(view.querySelectorAll(objects)).some(el => range.intersectsNode(el))) {
      return reject('选区跨过任务、表格或独立对象，请分开编辑。');
    }
    // Styles operate on independent runs, even across nested containers.
    // Joining two paragraphs instead needs a single surviving owner.
    if (!style && (!startLine.matches('p') || !endLine.matches('p') ||
        paragraphParent(startLine) !== paragraphParent(endLine))) {
      return reject('选区跨越不同层级，请在同一层内编辑。');
    }
    const opts = {...this.ui.getRenderOpts(),katex:false};
    if (style && opts[action.format === 'underline' ? 'html' : action.format] === false) {
      return reject('请先在 Markdown 设置中启用对应语法。');
    }
    const reverse = sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset;
    let draft, map, plan;
    try {
      draft = this.changed ? this.structureDraft() : null;
      map = (!this.changed || draft) && this.textMap(idx,opts,draft?.text);
      const a = map && endpoint(this,map,startLine,range.startContainer,range.startOffset,opts);
      const b = map && endpoint(this,map,endLine,range.endContainer,range.endOffset,opts);
      if (a && b && a.index < b.index) plan = planRange({map,a,b,opts,reverse,type:block.type},action);
    } catch (error) {
      // Prevent the browser from deleting a range the parser could not read.
      console.error('Cannot resolve selection',error);
    }
    if (!plan) return reject('无法在保留段落和行内格式的同时完成本次编辑，请缩小选区或使用源码。');
    if (plan.text === map.lines.text) return true;
    this.syncRichHistoryCaret(view);
    const raw = plan.text + terminal(draft?.text ?? this.doc.getBlockText(block));
    this.transact({first:idx,raw,joinTypes:[block.type],draft},() => this.restoreSourcePosition(plan));
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
