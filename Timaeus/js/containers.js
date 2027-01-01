/* One source projection for block quotes, list items and footnote bodies.
 * Line numbers stay relative to the parent. Only leading syntax is removed,
 * so offsets into the source can always be recovered from the line end. */
(function (global) {
  'use strict';
  const MF = global.MF;
  if (typeof module !== 'undefined' && module.exports) {
    require('./block-syntax.js');
    require('./format-inline.js');
  }
  const MAX_DEPTH = 16;

  function dedent(line, n) {
    var i = 0, w = 0;
    while (i < line.length && w < n) {
      var c = line.charCodeAt(i);
      if (c === 32) { w++; i++; }
      else if (c === 9) { w += 4 - (w % 4); i++; }
      else break;
    }
    return line.slice(i);
  }

  function parseLines(lines, opts) {
    var sub = new MF.LineIndex(lines.join('\n'));
    return { lines, li: sub, blocks: MF.scan(sub, 0, sub.count, [], 1, opts) };
  }

  // The separator in "> a\n>\n> b" has no caret. A literal "> " is
  // an editable empty paragraph, even at the end or between separators.
  // Keep legacy runs of bare markers editable, one per extra line.
  function parseQuote(source, opts) {
    const lines = quoteLines(source);
    const fragment = parseLines(lines, opts);
    const children = [];
    for (const b of fragment.blocks) {
      if (b.type !== 'blank') { children.push(b); continue; }
      for (let i = b.start; i < b.end;) {
        if (source[i].endsWith('> ')) {
          children.push({type:'blank', start:i, end:i+1, explicit:true});
          i++;
          continue;
        }
        let end = i+1;
        while (end < b.end && !source[end].endsWith('> ')) end++;
        const separator = i > 0 && end < lines.length;
        for (let n = i; n < end - Number(separator); n++) {
          children.push({type:'blank', start:n, end:n+1, separator, trailing:i > 0 && end === lines.length});
        }
        i = end;
      }
    }
    // An empty continuation has its own caret target, but no paragraph
    // margin or synthetic ">" separator on either side of a single LF.
    for (let i = 1; i < children.length; i++) {
      const prev = children[i-1], cur = children[i];
      if (prev.end === cur.start && (prev.explicit || prev.type === 'paragraph') &&
          (cur.explicit || cur.type === 'paragraph')) cur.quoteTight = true;
    }
    return {li:fragment.li, blocks:children, lines};
  }
  MF.parseQuote = parseQuote;

  // Use the same child order for rendering, preserving object source, and
  // mapping edits. Never look inside a list, table or fence for quote syntax.
  MF.visitQuote = function visitQuote(source, opts, parent, visit, base = 0, depth = 1) {
    const {lines,blocks} = parseQuote(source,opts);
    // Typing the first or deleting the last glyph of a continuation can
    // change its paragraph count. Only remap inside a single tight run.
    const children = parent && Array.from(parent.children).filter(n => !MF.editContent.emptyMathExit(n));
    let rows = blocks;
    if (children && children.length !== blocks.length) {
      rows = [];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i], p = children[rows.length];
        if (!p) return false;
        if (!blocks[i+1]?.quoteTight && !children[rows.length+1]?.dataset.mfQuoteTight) {
          rows.push(b);
          continue;
        }
        if (b.type !== 'paragraph' && !b.explicit) return false;
        while (blocks[i+1]?.quoteTight) i++;
        let start = b.start;
        do {
          const node = children[rows.length];
          if (node?.tagName !== 'P') return false;
          const text = MF.inlineMarkdown(node,opts);
          const end = start + text.split('\n').length;
          rows.push({type:text ? 'paragraph' : 'blank',explicit:!text,start,end});
          start = end;
        } while (children[rows.length]?.dataset.mfQuoteTight);
        if (start !== blocks[i].end) return false;
      }
      if (rows.length !== children.length) return false;
    }
    return rows.every((b,i) => {
      const node = children?.[i], start = base + b.start;
      if (b.type === 'quote' && depth < MAX_DEPTH) {
        return visitQuote(lines.slice(b.start,b.end),opts,node,visit,start,depth+1);
      }
      visit(b,node,depth,start,base+b.end,lines);
      return true;
    });
  };

  function quoteLines(lines) {
    return lines.map(line => line.replace(MF.RE.quote,''));
  }

  /* -------------------------------- lists ------------------------------- */

  function listItemLines(sourceLines, b, item) {
    var lines = sourceLines.slice(item.start - b.start, item.end - b.start);
    if (!lines.length) return lines;
    lines[0] = lines[0].slice(item.prefix);
    for (var k = 1; k < lines.length; k++) lines[k] = dedent(lines[k], item.indent);
    return lines;
  }

  var TASK_MARKER = /^ {0,3}\[([ xX])\][ \t]+/;

  function listFragment(lines, opts) {
    var innerOpts = opts && opts.inListItem ? opts : Object.assign({}, opts, { inListItem: true });
    var fragment = parseLines(lines, innerOpts);
    const [head,next] = fragment.blocks;
    if (head?.type === 'blank' && (!next || next.type === 'list')) head.placeholder = true;
    if (opts && opts.tasks === false) return fragment;
    var first = fragment.blocks.find(function (b) { return b.type !== 'blank'; });
    var marker = first && first.type === 'paragraph' && TASK_MARKER.exec(lines[first.start]);
    if (marker) {
      fragment.task = { marker: marker[0], line: first.start, column: marker[0].indexOf('[') + 1, checked: marker[1].toLowerCase() === 'x' };
      first.raw = fragment.li.sliceLines(first.start, first.end).slice(marker[0].length);
      first.empty = !first.raw.trim();
    }
    return fragment;
  }

  function footnoteSource(raw) {
    var lines = Array.isArray(raw) ? raw : raw.replace(/\r?\n$/, '').split(/\r?\n/);
    var prefixes = lines.map(function (line, i) {
      var m = (i === 0 ? MF.footnoteDefinition : MF.footnoteIndent).exec(line);
      return m ? m[0] : '';
    });
    return { lines: lines, prefixes: prefixes, body: lines.map(function (line, i) {
      return line.slice(prefixes[i].length);
    }) };
  }

  function parse(block,source,opts,item) {
    if (item) return listFragment(listItemLines(source,block,item),opts);
    if (block.type === 'quote') return parseQuote(source,opts);
    if (block.type === 'footnote' && opts?.footnotes !== false) {
      const fragment = parseLines(footnoteSource(source).body,opts);
      const [head,next] = fragment.blocks;
      if (head?.type === 'blank' && !next) head.placeholder = true;
      return fragment;
    }
    return parseLines(source,opts);
  }

  function offsets(starts,source,fragment,first = 0) {
    return fragment.lines.map((line,i) => starts[first+i]+source[first+i].length-line.length);
  }

  // Lines lose only leading syntax when entering a container. Record its
  // spelling if the default would change any line (including a lazy one).
  function prefixes(source,first,body,normal,skipMarker = false) {
    const prefix = (line,i) => source[first+i].slice(0,source[first+i].length-line.length);
    for (let i = skipMarker ? 1 : 0; i < body.length; i++) {
      const expected = skipMarker && !body[i] ? '' : normal;
      if (prefix(body[i],i) !== expected) return body.map(prefix).join('\n');
    }
  }

  // Body slices are shared by rendering, source positions and formatting.
  function proseLine(b, line) {
    if (b.type !== 'heading' || b.setext) return {start:line.match(/^ */)[0].length,end:line.length};
    const parts = MF.blockSyntax.headingParts(line);
    return {start:parts?.prefix.length || 0,end:line.length - (parts?.suffix.length || 0)};
  }

  // Each gap in a run contributes exactly one character to the inline
  // parser: a newline (including CRLF and continuation prefixes) or a pipe.
  function textRun(raw, ranges, cell = false) {
    const at = ranges[0].start, end = ranges.at(-1).end;
    let offset = 0;
    const src = ranges.map(r => {
      r.offset = offset;
      offset += r.end - r.start + 1;
      return raw.slice(r.start,r.end);
    }).join(cell ? '|' : '\n');
    return {
      at, end, src, cell,
      toRaw(pos) {
        if (pos == null) return null;
        const r = ranges.findLast(r => r.offset <= pos);
        return r && pos <= r.offset + r.end - r.start ? r.start + pos - r.offset : null;
      },
      toInline(pos,lineEnd = pos) {
        // A reading anchor in the margin may advance past a container
        // prefix on this same line. Editing always requires an exact hit.
        let lo = 0, hi = ranges.length;
        while (lo < hi) {
          const mid = (lo+hi) >>> 1;
          if (ranges[mid].end < pos) lo = mid+1;
          else hi = mid;
        }
        const r = ranges[lo];
        return r && r.start <= lineEnd ? r.offset + Math.max(0,pos-r.start) : null;
      },
      replace(value) {
        if (cell) {
          if (value.endsWith('\\') && raw[end] === '|') return null;
          return value.replace(/\|/g, '\\|');
        }
        const lines = value.split('\n');
        if (lines.length !== ranges.length) return null;
        return lines.map((line,i) => (i ? raw.slice(ranges[i-1].end,ranges[i].start) : '') + line).join('');
      }
    };
  }

  // Half-open source intervals, relative to the original block including
  // CRLF and container prefixes. Only a partial intersection needs a rule
  // specific to the object. Touching an edge does not select its neighbour.
  function coverage({from,to},start,end) {
    if (start >= to || end <= from || end <= start) return 'outside';
    return start <= from && end >= to ? 'whole' : 'partial';
  }

  function objectSource(map,object) {
    return object.marker ?? map.lines.text.slice(object.from,object.to);
  }

  // Compare in source order. A newly placed object is exempt only by
  // identity, never by kind or by matching another table's contents.
  function preservesObjects(map,expected,inserted) {
    const objects = map.objects || [];
    if (objects.length !== expected.length + Number(!!inserted)) return false;
    let i = 0;
    for (const object of objects) {
      if (object === inserted) continue;
      const old = expected[i++];
      if (!old || old.kind !== object.kind || old.source !== objectSource(map,object)) return false;
    }
    return i === expected.length;
  }

  // A task exposes a marker and an editable body. Everything else is
  // indivisible at block level. A selection may cover any number of whole
  // objects. Without a cut, preserve all of them in their original order.
  function sourceRange(map,from=0,to=from) {
    const before = [], after = [];
    for (const object of map.objects || []) {
      const relation = coverage(object,from,to);
      if (relation === 'whole') continue;
      if (relation === 'partial' && !(object.body != null && from >= object.body)) {
        return {blocked:object.kind};
      }
      const side = object.from < from ? before : after;
      side.push({kind:object.kind,source:objectSource(map,object)});
    }
    return {from,to,before,after};
  }

  // The editor keeps the entire HTML block indivisible. Readers may
  // inspect the Markdown after a closed comment on its final line.
  function commentParts(raw,b) {
    const parts = /^( {0,3})(<!--[\s\S]*?-->)([\s\S]*)$/.exec(raw);
    if (parts && b?.unclosedTail) {
      const {row,column} = b.unclosedTail;
      const lines = raw.split('\n',row+1);
      lines[row] = lines[row].slice(0,column);
      const at = lines.join('\n').length;
      parts[3] = raw.slice(parts[1].length+parts[2].length,at);
      parts.unclosed = raw.slice(at);
    }
    return parts;
  }

  function inlineMap(block,raw,opts) {
    return textMap(block,raw,opts,null,true);
  }

  // A number or a local anchor can name a real note, not the spelling
  // of one in code, a link label or an HTML attribute. Use the same
  // container boundaries and inline tokens as the reader.
  function visitFootnotes(li,block,opts,definition,reference) {
    if (opts?.footnotes===false || (!block.commentTrailing && !block.htmlContainer &&
        !/^(paragraph|heading|list|quote|table|footnote|math)$/.test(block.type))) return;
    const raw = MF.blockText(li,block);
    if (!raw.includes('[^')) return;
    const settings = {...opts,katex:false,onFootnoteDefinition:definition};
    const {runs} = inlineMap(block,raw.replace(/\r?\n$/,''),settings);
    if (!reference) return;
    for (const run of runs) {
      if (!run?.src.includes('[^')) continue;
      // Runs can contain several lines. A nested marker keeps its own
      // source offset rather than borrowing the start of the paragraph.
      function visit(nodes,at) {
        for (const node of nodes) {
          if (node.type==='atom' && node.open==='[^') reference(node.value,run,at);
          else if (node.children) visit(node.children,at+node.open.length);
          at += node.raw.length;
        }
      }
      visit(MF.inlineTree(run.src,settings),0);
    }
  }

  // Runs address text. Objects describe the structure around it, including
  // objects with no editable text. Both use the same source coordinates.
  function textMap(block, raw, opts, onQuote, readInline = false, level = 0) {
    const index = new MF.LineIndex(raw), runs = [], objects = [];
    function walk(b, lines, base, depth, owner, parent) {
      const lineStart = row => index.lineEnd(base+row) - lines[row].length;
      if (b.type === 'quote' || b.type === 'list' || b.type === 'footnote') {
        if (readInline && b.type==='footnote' && opts?.footnotes!==false) {
          opts?.onFootnoteDefinition?.(b.footnoteId,lineStart(0));
        }
        // Match renderLines. Stop before opening another container, while
        // retaining the last rendered paragraph for selection, find and images.
        if (depth > MAX_DEPTH) return;
        if (b.type === 'quote' && owner?.type !== 'quote') onQuote?.(lines);
        for (const item of b.type === 'list' ? b.items : [null]) {
          const fragment = parse(b,lines,opts,item);
          const offset = base + (item ? item.start-b.start : 0);
          const scope = {};
          let task;
          if (fragment.task) {
            const {line,marker} = fragment.task;
            const from = index.lineEnd(offset+line)-fragment.lines[line].length;
            task = {kind:'task',from,to:index.lineEnd(offset+fragment.lines.length-1),
              body:from+marker.length,marker,first:runs.length};
            objects.push(task);
          }
          for (const child of fragment.blocks) {
            // Sibling items and ordinary paragraphs share the enclosing
            // quote/footnote. A nested list belongs to its own parent item.
            const context = {type:b.type,scope:item ? parent : scope};
            const body = fragment.lines.slice(child.start,child.end);
            if (fragment.task?.line === child.start) {
              context.task = task.marker;
              body[0] = body[0].slice(task.marker.length);
            }
            if (item && child.start === 0) {
              context.marker = lines[item.start-b.start].slice(0,item.prefix);
            }
            if (child.explicit || child.placeholder || child.empty) {
              const start = index.lineEnd(offset+child.start);
              runs.push({...textRun(raw,[{start,end:start}]),owner:context});
              continue;
            }
            if (child.type === 'blank') continue;
            walk(child,body,offset+child.start,depth+1,context,scope);
          }
          if (task) task.last = runs.length;
        }
      } else if (b.type === 'table') {
        const table = {kind:b.type,from:lineStart(0),to:index.lineEnd(base+lines.length-1),first:runs.length,owner,lines};
        objects.push(table);
        const width = MF.splitTableRow(lines[0]).cells.length;
        for (let row = 0; row < lines.length; row++) {
          if (row === 1) continue;
          const cells = MF.tableCellSpans(lines[row]);
          for (let col = 0; col < width; col++) {
            if (!cells[col]) { runs.push(null); continue; }
            const [from,to] = MF.tableCellContent(lines[row],cells[col]);
            const value = lines[row].slice(from,to), ranges = [];
            let start = lineStart(row) + from;
            for (const part of value.split('\\|')) {
              ranges.push({start,end:start + part.length});
              start += part.length + 2;
            }
            runs.push(textRun(raw,ranges,true));
          }
        }
        table.last = runs.length;
      } else if (b.type === 'paragraph' || b.type === 'heading') {
        if (b.setext) lines.pop();
        if (!lines.length) return;
        const run = textRun(raw,lines.map((line,n) => {
          const {start,end} = proseLine(b,line), at = lineStart(n);
          return {start:at + start,end:at + end};
        }));
        run.owner = owner;
        run.heading = b.type === 'heading';
        runs.push(run);
      } else if (b.type !== 'blank' && lines.length) {
        const object = {kind:b.type,from:lineStart(0),to:index.lineEnd(base+lines.length-1)};
        // With math switched off the renderer reads this body as inline
        // Markdown, while range editing must still protect the whole object.
        if (readInline && b.type === 'math' && opts?.math === false) {
          runs.push(textRun(raw,lines.map((line,n)=>{
            const start = lineStart(n);
            return {start,end:start+line.length};
          })));
        }
        if (readInline && b.htmlContainer && opts?.html !== false && depth < MAX_DEPTH) {
          // Keep the block indivisible for editing. Its readable parts
          // still contribute real links, anchors, images and footnotes.
          const outer = textRun(raw,lines.map((line,n)=>({start:lineStart(n),end:lineStart(n)+line.length})));
          const sub = new MF.LineIndex(outer.src);
          const group = MF.htmlSyntax.structure(sub,0,sub.count);
          function include(src,from,child) {
            let pos = 0;
            const cell = !!child?.cell;
            const ranges = src.split(cell ? '|' : '\n').map(text=>{
              const start = outer.toRaw(from+(child ? child.toRaw(pos) : pos));
              pos += text.length+1;
              return {start,end:start+text.length};
            });
            const run = textRun(raw,ranges,cell);
            if (child?.commentPrefix) run.commentPrefix = child.commentPrefix;
            run.htmlContainer = true;
            runs.push(run);
          }
          if (group && !group.invalid) for (const {from,to,markdown} of group.parts) {
            const src = outer.src.slice(from,to);
            if (!markdown) { include(src,from); continue; }
            const fragment = parseLines(src.split('\n'),opts);
            for (const child of fragment.blocks) {
              if (child.type === 'blank') continue;
              const text = MF.blockText(fragment.li,child).replace(/\n$/,'');
              const at = from + fragment.li.lineStart(child.start);
              const inner = textMap(child,text,opts,null,true,depth+1);
              for (const run of inner.runs) {
                if (run) include(run.src,at,run);
                else runs.push(null);
              }
            }
          }
        }
        if (readInline && b.isComment) {
          // A comment without prose still occupies a p.mf-p slot. Never
          // shift a following link onto the wrong paragraph in Find.
          const parts = b.commentTrailing && commentParts(lines.join('\n'),b);
          if (parts && parts[3]) {
            const first = parts[2].split('\n').length-1;
            const run = textRun(raw,parts[3].split('\n').map((line,i)=>{
              const start = lineStart(first+i) + (i ? 0 : lines[first].indexOf('-->')+3);
              return {start,end:start+line.length};
            }));
            run.commentPrefix = parts[1].length + parts[2].length;
            runs.push(run);
          } else runs.push(null);
        }
        objects.push(object);
      }
    }
    walk(block, raw.split(/\r?\n/), 0, level);
    return {type:block.type,lines:index,runs,objects};
  }

  function reparseText(body,type,base,opts) {
    const blocks = MF.relex(body,base,true,opts);
    return blocks.length === 1 && (!type || blocks[0].type === type) ? textMap(blocks[0],body,opts) : null;
  }

  // CodeMirror and native fields both count LF as one character. Delimiters
  // and per-line indentation stay outside the editable runs in both directions.
  function fieldMap(type,raw,blockSource = false) {
    const text = MF.blockSyntax.rawBody(raw), lines = new MF.LineIndex(text);
    const run = (start,length) => textRun(text,[{start,end:start+length}]);
    if (blockSource) return {lines,body:run(0,text.length)};
    if (type === 'code') {
      const code = MF.blockSyntax.parseCodeRaw(raw);
      if (code.prefixes) {
        const body = textRun(text,code.prefixes.map((prefix,i) =>
          ({start:lines.lineStart(i)+prefix.length,end:lines.lineEnd(i)})));
        return {lines,body};
      }
      const info = code.infoSource;
      const language = run(lines.lineEnd(0)-info.trimStart().length,code.info.length);
      const body = lines.count > 1 && run(lines.lineStart(1),code.body.length);
      return {lines,body,language};
    }
    if (type === 'math') {
      const {open,body} = MF.blockSyntax.parseMathRaw(text);
      return {lines,body:run(open.length,body.length)};
    }
    if (MF.blockSyntax.isContainedRawType(type)) return {lines,body:run(0,text.length)};
  }

  MF.containers = {parse,parseLines,quoteLines,offsets,prefixes,MAX_DEPTH,proseLine,textMap,inlineMap,visitFootnotes,commentParts,fieldMap,reparseText,
    coverage,sourceRange,preservesObjects};
  MF.footnoteSource = footnoteSource;
  MF.dedent = dedent;
})(typeof window !== 'undefined' ? window : globalThis);
