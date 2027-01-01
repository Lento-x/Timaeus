/* The Markdown document owns its spelling. A tag may delimit a token
 * without giving the renderer permission to construct that element. */
(function (global) {
  'use strict';
  const MF = global.MF ||= {};
  const token = /<!--(?:-?>|[\s\S]*?-->)|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![A-Za-z][^>]*>|<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s>]|\/>)(?:"[^"]*"|'[^']*'|[^<>"'])*>/y;
  const phrasing = /^(?:sup|sub|em|strong|u|b|i|mark|s|del|ins|ruby|rt|rp|code|a)$/i;
  const containers = /^(?:dl|dt|dd|figure|figcaption|details|summary)$/;
  const open = /^<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])/;
  const close = /^<\/([a-zA-Z][a-zA-Z0-9-]*)[ \t\n\r]*>$/;
  const attribute = /[ \t\n\r]+([a-zA-Z_:][\w.:-]*)(?:[ \t\n\r]*=[ \t\n\r]*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/y;
  const space = /^[ \t\n\r]*\/?>$/;
  const control = /[\x00-\x1f\x7f]/;
  const dimension = /^[1-9][0-9]{0,4}$/;

  // Parse only the few attributes for which the reader implements a
  // meaning. Never copy arbitrary names, styles, events or data-* to DOM.
  function tag(raw) {
    const start = open.exec(raw);
    if (!start || !raw.endsWith('>')) return;
    const name = start[1].toLowerCase();
    if (!(phrasing.test(name) || containers.test(name) || /^(?:br|hr|img)$/.test(name))) return;
    const attrs = Object.create(null);
    let at = start[0].length, count = 0;
    for (;;) {
      attribute.lastIndex = at;
      const m = attribute.exec(raw);
      if (!m) break;
      const key = m[1].toLowerCase();
      if (Object.hasOwn(attrs,key)) return;
      const value = m[2] ?? m[3] ?? m[4];
      if (name === 'details' && key === 'open') {
        if (value && !/^open$/i.test(value)) return;
        attrs.open = true;
      } else {
        if (value == null || !(name === 'img' && /^(?:src|alt|title|width|height)$/.test(key) ||
            name === 'a' && /^(?:href|name|id)$/.test(key))) return;
        attrs[key] = value.includes('&') ? MF.inline.decodeReferences(value) : value;
      }
      count++;
      at = attribute.lastIndex;
    }
    const rest = raw.slice(at);
    if (!space.test(rest) || (rest.includes('/') && !/^(?:img|hr|br)$/.test(name))) return;
    if (name === 'a') {
      if (count !== 1) return;
      const target = attrs.id ?? attrs.name;
      if (target != null) {
        if (!target || /[\x00-\x20\x7f]/.test(target)) return;
        return {name,anchor:target};
      }
      const href = attrs.href;
      if (!href?.startsWith('#') || href.length < 2 || control.test(href)) return;
      try { if (control.test(decodeURIComponent(href))) return; } catch (_) { return; }
    }
    if (name === 'img') {
      for (const key of ['width','height']) {
        if (key in attrs && (!dimension.test(attrs[key]) || +attrs[key] > 16384)) return;
      }
      const url = attrs.src?.trim();
      if (!url || control.test(url) || url === '#') return;
      // The same passive image transport as ![](). Inline SVG, script
      // schemes and other data types never acquire an execution context.
      if (/^data:/i.test(url)) {
        if (!(MF.imageFormats.isRasterData(url) || MF.imageFormats.isSvgData(url))) return;
      } else if (/^[a-z][\w+.-]*:/i.test(url) && !/^(?:https?:|file:|[a-z]:[\\/])/i.test(url)) return;
      attrs.src = url;
    }
    return {name,attrs};
  }

  function wrapper(raw, parentRuby = false) {
    const spec = tag(raw);
    if (!spec || spec.anchor || !phrasing.test(spec.name)) return;
    if ((spec.name === 'rp' || spec.name === 'rt') && !parentRuby) return;
    return spec;
  }

  function tokenAt(src,at) {
    token.lastIndex = at;
    return token.exec(src)?.[0];
  }

  function single(raw) {
    return /^<\/?[a-zA-Z]/.test(raw) && tokenAt(raw,0) === raw;
  }

  // An editable field may now include prose typed at either edge. Use
  // the reader's token boundary even for a quoted '>' or mixed-case pair.
  function field(src) {
    for (let at=src.indexOf('<'); at>=0; at=src.indexOf('<',at+1)) {
      const head = tokenAt(src,at);
      if (!head) continue;
      const before = src.slice(0,at), after = src.slice(at+head.length);
      const name = open.exec(head)?.[1].toLowerCase();
      if (name && after.includes('</') && !head.endsWith('/>') && !/^(?:img|br|hr)$/.test(name)) {
        const tail = new RegExp('</'+name+'[ \\t\\r\\n]*>', 'i').exec(after);
        if (tail) return {before,head,body:after.slice(0,tail.index),close:tail[0],
          after:after.slice(tail.index+tail[0].length)};
      }
      return {before,head,after};
    }
  }

  // Markdown code spans can contain apparent tags. Share this linear
  // delimiter index with the inline renderer, including unpaired runs.
  function nextTicks(src) {
    const latest = new Map(), next = new Map();
    for (const m of src.matchAll(/\x60+/g)) {
      const size = m[0].length, previous = latest.get(size);
      if (previous !== undefined) next.set(previous,m.index);
      latest.set(size,m.index);
    }
    return next;
  }

  const verbatim = /^(?:script|style|pre|textarea|template|svg|math|iframe|object|title|xmp|noembed|noframes|noscript|plaintext)$/;
  const blockStart = /^ {0,3}<(details|figure|dl|hr)(?=[\s/>])/i;
  const members = {details:['summary'],figure:['figcaption'],dl:['dt','dd']};

  // Only these containers may continue through an empty line. Find their
  // own closing line, never an example in a fence, comment or attribute.
  // Positions are relative to this opening line, including CRLFs.
  function structure(li,start,limit) {
    const first = li.get(start);
    const m = blockStart.exec(first);
    if (!m) return;
    const name = m[1].toLowerCase(), indent = first.indexOf('<');
    const head = tokenAt(first,indent), spec = head && tag(head);
    if (!head || head.endsWith('/>') && name!=='hr') return;
    const after = indent+head.length;
    if (name === 'hr') return !spec || first.slice(after).trim() ? null : {name,end:start+1,parts:[]};
    const parts = [], nested = [];
    let part, cursor = after, fence, comment = false, literal, invalid = !spec;
    function textBefore(to) {
      if (cursor >= to) return;
      const a = li.lineStart(start);
      const text = li.text.slice(a+cursor,a+to);
      if (!text.trim()) return;
      if (name === 'dl') { invalid = true; return; }
      const left = text.match(/^(?:[ \t]*\r?\n)*/)[0].length;
      const right = text.trimEnd().length;
      parts.push({from:cursor+left,to:cursor+right,markdown:true});
    }
    function finish(end,to) {
      if (part) invalid = true;
      textBefore(to);
      if (name === 'dl' && (parts[0]?.tag !== 'dt' || parts.at(-1)?.tag !== 'dd')) invalid = true;
      if (name === 'details' && parts.some((p,i)=>p.tag && i!==0)) invalid = true;
      if (name === 'figure' && (parts.filter(p=>p.tag).length>1 ||
          parts.some((p,i)=>p.tag && i && i!==parts.length-1))) invalid = true;
      return {name,attrs:spec?.attrs,end,parts,invalid};
    }
    for (let row=start;row<limit;row++) {
      const line = li.get(row), offset = li.lineStart(row)-li.lineStart(start);
      let at = row===start ? after : 0;
      if (row > start && !comment && !literal) {
        const run = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
        if (fence) {
          if (run && run[1][0] === fence[0] && run[1].length >= fence.length && !run[2].trim()) fence = null;
          continue;
        }
        if (run && (run[1][0] !== '\x60' || !run[2].includes('\x60'))) { fence = run[1]; continue; }
      }
      const marks = /\\.|<|\x60+/g;
      let ticks;
      while (at < line.length) {
        if (literal) {
          literal.lastIndex = at;
          if (!literal.test(line)) break;
          at = literal.lastIndex;
          literal = null;
        }
        if (comment) {
          const closeAt = line.indexOf('-->',at);
          if (closeAt < 0) break;
          comment = false;
          at = closeAt+3;
        }
        marks.lastIndex = at;
        const marker = marks.exec(line);
        if (!marker) break;
        at = marks.lastIndex;
        if (marker[0][0] === '\x60') {
          const end = (ticks ??= nextTicks(line)).get(marker.index);
          if (end !== undefined) at = end+marker[0].length;
        }
        if (marker[0] !== '<') continue;
        const pos = marker.index;
        const raw = tokenAt(line,pos);
        if (!raw) {
          if (line.startsWith('<!--',pos)) { comment = true; break; }
          continue;
        }
        at = pos + raw.length;
        const closing = close.exec(raw);
        const key = (closing || open.exec(raw))?.[1].toLowerCase();
        if (!key) continue;
        if (!closing && (verbatim.test(key) || key==='code') && !raw.endsWith('/>')) {
          literal = new RegExp('</'+key+'[ \\t\\r\\n]*>', 'ig');
          continue;
        }
        if (/^(details|figure|dl)$/.test(key)) {
          if (!closing) {
            if (raw.endsWith('/>')) { invalid = true; continue; }
            if (nested.length >= 16) return;
            nested.push(key);
          } else if (nested.length) {
            if (nested.pop() !== key) invalid = true;
          } else if (key===name && !line.slice(at).trim()) {
            return finish(row+1,offset+pos);
          } else invalid = true;
          continue;
        }
        if (nested.length || !members[name].includes(key)) continue;
        if (closing) {
          if (part?.tag !== key) { invalid = true; continue; }
          part.to = offset+pos;
          parts.push(part);
          cursor = offset+at;
          part = null;
        } else {
          if (part || tag(raw)?.name !== key) invalid = true;
          textBefore(offset+pos);
          part = {tag:key,from:offset+at,markdown:key==='dd'};
        }
      }
    }
  }

  // Literal blocks are never reparsed as DOM. Identify comments once
  // so even a partial clipboard selection omits a complete private field.
  function literal(raw,opts,unclosed) {
    const escape = MF.escapeHtml;
    if (!raw.includes('<!--')) return escape(raw);
    const live = MF.inline.isLiveRich(opts);
    const scanner = new RegExp(token.source+'|<!--[\\s\\S]*$', 'g');
    let out = '', from = 0;
    for (const match of raw.matchAll(scanner)) {
      const part = match[0];
      if (!part.startsWith('<!--')) continue;
      out += escape(raw.slice(from,match.index));
      if (live) out += '<span class="mf-html-comment-source">'+escape(part)+'</span>';
      if (!part.endsWith('-->') && part !== '<!-->') {
        if (unclosed) unclosed(match.index);
        else opts?.incompleteComment?.();
      }
      from = match.index+part.length;
    }
    return out+escape(raw.slice(from));
  }

  // Reading a disclosure never writes an 'open' attribute to the
  // manuscript. Its state lasts as long as the underlying block.
  const folds = new WeakMap();
  function rememberFold(block,details) {
    const root = details.closest('.mf-block');
    if (!root || !block) return;
    if (!details.open) details.removeAttribute('data-mf-find-expanded');
    const positions = Array.from(root.querySelectorAll('.mf-html details'),
      item=>item.open && !item.hasAttribute('data-mf-find-expanded'));
    folds.set(block,positions);
  }

  function prepareReading(block,root) {
    const p = root.firstElementChild;
    if (p?.matches('.mf-p') && p.firstElementChild &&
        Array.from(p.childNodes).every(node=>node.nodeType===3 ? !node.data.trim() :
          node.matches?.('[data-mf-anchor],.mf-comment'))) p.classList.add('mf-annotation-line');
    const positions = folds.get(block);
    if (!positions) return;
    root.querySelectorAll('.mf-html details').forEach((item,i)=>{
      if (i < positions.length) item.open = positions[i];
    });
  }

  MF.htmlSyntax = {rememberFold,prepareReading,literal,nextTicks,verbatim,structure,blockStart,token,tokenAt,phrasing,containers,open,close,tag,wrapper,field,single};
})(typeof window !== 'undefined' ? window : globalThis);
