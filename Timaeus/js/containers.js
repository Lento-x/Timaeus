/* One source projection for block quotes, list items and footnote bodies.
 * Line numbers stay relative to the parent. Only leading syntax is removed,
 * so offsets into the source can always be recovered from the line end. */
(function (global) {
  'use strict';
  const MF = global.MF;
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
          (cur.explicit || cur.type === 'paragraph')) cur.tight = true;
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
    let rows = blocks;
    if (parent && parent.children.length !== blocks.length) {
      rows = [];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i], p = parent.children[rows.length];
        if (!p) return false;
        if (!blocks[i+1]?.tight && !p.nextElementSibling?.dataset.mfQuoteTight) {
          rows.push(b);
          continue;
        }
        if (b.type !== 'paragraph' && !b.explicit) return false;
        while (blocks[i+1]?.tight) i++;
        let start = b.start;
        do {
          const node = parent.children[rows.length];
          if (node?.tagName !== 'P') return false;
          const text = MF.inlineMarkdown(node,opts);
          const end = start + text.split('\n').length;
          rows.push({type:text ? 'paragraph' : 'blank',explicit:!text,start,end});
          start = end;
        } while (parent.children[rows.length]?.dataset.mfQuoteTight);
        if (start !== blocks[i].end) return false;
      }
      if (rows.length !== parent.children.length) return false;
    }
    return rows.every((b,i) => {
      const node = parent?.children[i], start = base + b.start;
      if (b.type === 'quote' && depth < MAX_DEPTH) {
        return visitQuote(lines.slice(b.start,b.end),opts,node,visit,start,depth+1);
      }
      visit(b,node,depth,start,base+b.end,lines);
      return true;
    });
  };

  function quoteLines(lines) {
    return lines.map(function (l) { return l.replace(/^ {0,3}>[ \t]?/, ''); });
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
    if (block.type === 'footnote' && opts?.footnotes !== false) return parseLines(footnoteSource(source).body,opts);
    return parseLines(source,opts);
  }

  function offsets(starts,source,fragment,first = 0) {
    return fragment.lines.map((line,i) => starts[first+i]+source[first+i].length-line.length);
  }

  // Map editable lines to source offsets using exactly the container parsing
  // used by renderQuote/renderList. Never treat nested code or tables as prose.
  function visitTextParagraphs(block, raw, opts, visit, visitTable) {
    var index = new MF.LineIndex(raw);
    function walk(b, lines, base, depth) {
      if (depth > MAX_DEPTH) return;
      if (b.type === 'quote' || b.type === 'list' || b.type === 'footnote') {
        for (const item of b.type === 'list' ? b.items : [null]) {
          const fragment = parse(b,lines,opts,item);
          const offset = base + (item ? item.start-b.start : 0);
          for (const child of fragment.blocks) {
            if (child.type === 'blank' || child.empty) continue;
            const body = fragment.lines.slice(child.start,child.end);
            if (fragment.task?.line === child.start) body[0] = body[0].slice(fragment.task.marker.length);
            walk(child,body,offset+child.start,depth+1);
          }
        }
      } else if (b.type === 'table' && visitTable) {
        visitTable(lines, row => index.lineEnd(base + row) - lines[row].length);
      } else if (b.type === 'paragraph' || b.type === 'heading') {
        if (b.setext) lines.pop();
        var ranges = lines.map(function (line, n) {
          var end = index.lineEnd(base + n);
          var text = b.type === 'heading' && !b.setext ? line.replace(/^ {0,3}#{1,6}[ \t]*/, '') : line;
          var start = end - text.length;
          if (b.type === 'heading' && !b.setext) text = text.replace(/[ \t]+#+[ \t]*$/, '');
          return { start: start, end: start + text.length };
        });
        visit(ranges, base, b);
      }
    }
    walk(block, raw.split(/\r?\n/), 0, 0);
  }

  MF.containers = {parse,parseLines,offsets,MAX_DEPTH};
  MF.visitTextParagraphs = visitTextParagraphs;
  MF.footnoteSource = footnoteSource;
  MF.dedent = dedent;
})(typeof window !== 'undefined' ? window : globalThis);
