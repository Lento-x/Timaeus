/* Source commands edit parser-owned prefixes. CodeMirror and local source
 * fields share the same transformations and half-open selection rules. */
(function (global) {
  'use strict';
  const MF = global.MF;
  const kinds = /^(paragraph|h[1-6]|quote|list|olist|tasklist)$/;
  const listKinds = /^(list|olist|tasklist)$/;

  function listPrefix(kind,number) {
    return kind === 'olist' ? number + '. ' : kind === 'tasklist' ? '- [ ] ' : '- ';
  }

  function transform(lines, first, last, kind, opts, base) {
    let unsafe = false;
    const selected = i => first <= i && i <= last;
    function walk(inner, offset, depth, inList) {
      const result = inner.slice();
      if (depth > MF.containers.MAX_DEPTH) return result;
      const li = new MF.LineIndex(inner.join('\n'));
      const syntax = inList ? { ...opts, inListItem: true } : opts;
      const blocks = MF.scan(li, 0, li.count, [], depth || base, syntax);
      let number = 1;
      for (const b of blocks) {
        const from = offset + b.start, to = offset + b.end - 1;
        if (to < first || from > last) continue;
        if (b.type === 'quote' || (b.type === 'footnote' && listKinds.test(kind))) {
          const rows = inner.slice(b.start, b.end);
          const body = b.type === 'quote' ? MF.containers.quoteLines(rows) : MF.footnoteSource(rows).body;
          if (kind === 'paragraph' || kind === 'quote') {
            if (kind === 'paragraph') body.forEach((line, j) => {
              if (selected(from + j)) result[b.start + j] = line;
            });
          } else {
            const changed = walk(body, from, depth + 1, inList);
            changed.forEach((line, j) => {
              result[b.start + j] = rows[j].slice(0, rows[j].length - body[j].length) + line;
            });
          }
          continue;
        }
        if (b.type === 'list') {
          for (const item of b.items) {
            const at = item.start, i = offset + at, end = offset + item.end - 1;
            if (end < first || i > last) continue;
            const line = inner[at], body = line.slice(item.prefix);
            const task = opts.tasks !== false && /^ {0,3}\[[xX ]\][ \t]+/.exec(body);
            let width = item.indent;
            if (selected(i)) {
              if (kind === 'paragraph') {
                result[at] = body.slice(task ? task[0].length : 0);
                width = 0;
              } else if (kind === 'list' || kind === 'olist') {
                if (b.ordered !== (kind === 'olist')) {
                  const prefix = /^ */.exec(line)[0] + (kind === 'list' ? '- ' : number++ + '. ');
                  result[at] = prefix + body;
                  width = prefix.length;
                } else if (b.ordered) number = MF.listMarker(line).number + 1;
              } else if (kind === 'quote') {
                result[at] = '> ' + line;
              } else if (!MF.RE.fence.test(body) && !MF.RE.mathFence.test(body) && !MF.RE.indent4.test(body)) {
                if (kind === 'tasklist') {
                  if (!task) result[at] = line.slice(0, item.prefix) + '[ ] ' + body;
                } else if (/^h/.test(kind) && body.trim()) {
                  const prefix = line.slice(0, item.prefix) + (task ? task[0] : '');
                  result[at] = prefix + heading(body.slice(task ? task[0].length : 0), kind);
                }
              }
            }
            if (end === i) continue;
            // An unselected continuation must not become a sibling or leave
            // its list just because the marker changed width.
            if (width !== item.indent && end > last &&
                inner.slice(last + 1 - offset, item.end).some(s => s.trim())) unsafe = true;
            if (last <= i) continue;
            const children = inner.slice(at, item.end);
            children[0] = body;
            for (let j = 1; j < children.length; j++) children[j] = MF.dedent(children[j], item.indent);
            const wrap = kind === 'quote' && selected(i);
            const changed = !width || wrap ? children : walk(children, i, depth + 1, true);
            for (let j = 1; j < children.length && i + j <= last; j++) {
              const original = inner[at + j];
              if (!selected(i + j) || !original.trim()) continue;
              const indent = original.slice(0, original.length - children[j].length);
              result[at + j] = wrap ? '> ' + original :
                (width === item.indent || !indent ? indent : ' '.repeat(width)) + changed[j];
            }
          }
          continue;
        }
        if (inList || !/^(paragraph|heading|blank)$/.test(b.type)) continue;
        if (b.setext && (first > from || last < to)) continue;
        for (let i = Math.max(first, from); i <= Math.min(last, to); i++) {
          const at = i - offset, line = inner[at];
          if (kind === 'paragraph') {
            if (b.type === 'heading') result[at] = b.setext ? (i === to ? '' : line) :
              MF.blockSyntax.headingParts(line)?.text ?? line;
          } else if (kind === 'quote') {
            result[at] = '> ' + line;
          } else if (b.setext && i === to) {
            result[at] = '';
          } else if (b.type !== 'blank' || first === last) {
            if (listKinds.test(kind)) {
              result[at] = listPrefix(kind,number++) + line;
            } else result[at] = heading(line, kind);
          }
        }
      }
      return result;
    }
    const result = walk(lines, 0, 0, false);
    return unsafe ? null : result;
  }

  function heading(line, kind) {
    const marker = '#'.repeat(Number(kind[1]));
    return MF.RE.atx.test(line) ? line.replace(/^( {0,3})#{1,6}/, '$1' + marker) : marker + ' ' + line;
  }

  function plan(input, start, end, kind, opts = {}, base = 0) {
    const index = typeof input === 'string' ? new MF.LineIndex(input) : input;
    const {text} = index;
    const first = index.position(start).line;
    const last = index.position(end > start ? end-1 : end).line;
    const lines = text.split('\n');
    let result;
    if (kind === 'indent' || kind === 'outdent') {
      result = lines.slice();
      for (let i = first; i <= last; i++) {
        result[i] = kind === 'indent' ? '  ' + lines[i] : lines[i].replace(/^(?:\t| {1,2})/, '');
      }
    } else result = transform(lines, first, last, kind, opts, base);
    if (!result) return null;
    const from = index.lineStart(first), to = index.lineEnd(last);
    const value = result.slice(first, last + 1).join('\n');
    if (value === text.slice(from, to)) return null;
    function mapped(row, pos) {
      const col = pos - index.lineStart(row);
      const original = lines[row], after = result[row];
      if (col === 0 && start !== end) return 0;
      // Removing ATX syntax can shorten both ends of a line. Match the
      // retained body before translating a selection inside the heading.
      const heading = kind === 'paragraph' && MF.blockSyntax.headingParts(original);
      const before = heading && after === heading.text ? heading.prefix + heading.text : original;
      let common = 0;
      while (common < before.length && common < after.length && before.at(-common-1) === after.at(-common-1)) common++;
      return Math.min(after.length, Math.max(0, col + after.length - before.length, after.length - common));
    }
    const newEnd = end > to ? end + value.length - (to - from) :
      from + value.length - result[last].length + mapped(last, end);
    return { from, to, value, start: from + mapped(first, start), end: newEnd };
  }
  function transformRuns(map,firstRun,lastRun,kind,opts,base=map.base) {
    const {lines} = map;
    // One paragraph becomes one item. Continuations keep their own outer
    // prefixes and separators, including lazy lines and hard breaks.
    if (listKinds.test(kind)) {
      const touched = map.runs.slice(map.runs.indexOf(firstRun),map.runs.indexOf(lastRun)+1);
      if (touched.length && touched.every(r => !r?.heading && /^(quote|footnote)$/.test(r?.owner?.type))) {
        let at = 0, text = '';
        for (const [i,run] of touched.entries()) {
          const prefix = listPrefix(kind,i+1);
          const indent = ' '.repeat(MF.listMarker(prefix).indent);
          text += lines.text.slice(at,run.at) + run.replace(prefix + run.src.replace(/\n/g,'\n'+indent));
          at = run.end;
        }
        return text + lines.text.slice(at);
      }
    }
    const first = lines.position(firstRun.at).line, last = lines.position(lastRun.end).line;
    const rows = lines.text.split(/\r?\n/);
    const next = transform(rows,first,last,kind,opts,base);
    return next?.map((line,i) => line + lines.text.slice(lines.lineEnd(i),lines.lineStart(i+1))).join('');
  }

  // The renderer and the source pane both insert complete Markdown
  // objects. Live text needs escaping; a raw selection already is Markdown.
  const objectKinds = /^(codeblock|mathblock|table)$/;
  function object(kind,content,opts,nl,raw = false) {
    if (kind === 'codeblock') {
      return {type:'code',value:MF.blockSyntax.buildCodeRaw(null,content,'',nl)};
    }
    if (kind === 'mathblock') return {type:'math',value:['$$',content,'$$'].join(nl)};
    const lines = content.split(/\r?\n/).filter(s => s.trim());
    const grid = lines.length > 1 && /[|\t,]/.test(content);
    const rows = grid ? lines.map(line => line.split(/[|\t,]/)) :
      [[content.replace(/\r?\n/g,' ').trim() || '列 1','列 2'],['','']];
    const width = rows.reduce((n,row) => Math.max(n,row.length),1);
    const context = {...opts,table:true,notLineStart:true};
    const values = rows.map(row => Array.from({length:width},(_,i) => {
      const text = (row[i] || '').trim();
      return raw ? text.replace(/(?<!\\)\|/g,'\\|') : MF.escapeMarkdownText(text,context);
    }));
    values.splice(1,0,Array(width).fill('---'));
    return {type:'table',value:values.map(cells => '| '+cells.join(' | ')+' |').join(nl)};
  }

  // A partial source edge must be ordinary prose at an outer boundary.
  // A complete selection may include other objects, e.g. a fenced example.
  function canCut(doc,i,pos,opts) {
    const b = doc.getBlock(i);
    if (b.type !== 'paragraph') return false;
    const src = MF.blockSyntax.rawBody(MF.blockText(doc.li,b));
    if (pos === 0 || pos === src.length) return true;
    const map = MF.inlinePositions(src,opts), p = map.toVisible(pos);
    return !!p && map.boundary(p.offset) && map.toSource(p.offset,{depth:0}) === pos;
  }

  function objectPlan(doc,a,z,kind,opts) {
    const first = doc.sourceLines.indexAt(a.line), last = doc.sourceLines.indexAt(z.line);
    const line = doc.sourceLineOf(first)-1;
    const old = doc.serialize(first,last-first+1), index = new MF.LineIndex(old);
    const offset = p => index.lineStart(p.line-line)+p.ch;
    const body = MF.blockSyntax.body(old);
    const from = Math.min(offset(a),body.length), to = Math.min(offset(z),body.length);
    if (!(from >= 0 && to >= from)) return null;
    const prefix = body.slice(0,from), suffix = body.slice(to);
    const lf = s => s.replace(/\r\n/g,'\n').length;
    if (prefix && !canCut(doc,first,lf(prefix),opts) ||
        suffix && !canCut(doc,last,lf(body.slice(index.lineStart(doc.sourceLineOf(last)-1-line),to)),opts)) return null;
    const nl = doc.preferredEol(first);
    const {type,value} = object(kind,body.slice(from,to),opts,nl,true);
    const parts = {type,value,prefix,suffix,nl,terminal:old.slice(body.length)};
    const pos = new MF.LineIndex(value);
    const start = line + (prefix ? new MF.LineIndex(prefix).count+1 : 0);
    const row = type === 'table' && pos.get(2);
    const caret = row ? {line:start+2,ch:MF.tableCellContent(row,MF.tableCellSpans(row)[0])[0]} :
      pos.position(value.lastIndexOf(nl),start);
    return {first,last,parts,line,old,caret};
  }

  MF.sourceFormat = { kinds, listKinds, plan, transform, transformRuns, objectKinds, object, objectPlan };
})(typeof window !== 'undefined' ? window : globalThis);
