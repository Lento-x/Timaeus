/* Editing uses the same token matches as rendering. Only build a tree for
 * the paragraphs involved in the command, never for the rest of the file. */
(function (global) {
  'use strict';
  const MF = global.MF;
  const styles = { strong: 'bold', strongU: 'bold', em: 'italic', emU: 'italic',
    strongEm: 'both', strike: 'strike', mark: 'mark' };


  function parse(src, opts, offset = 0, depth = 0) {
    if (depth > 24) return [{ type: 'atom', raw: src, value: src, open:'', close:'', start: offset, end: offset + src.length }];
    const nodes = [];
    let at = 0, pos = offset;
    function add(type, raw, value, open = '', close = '', children = null) {
      const end = children ? children[children.length - 1]?.end ?? pos : pos + value.length;
      const node = { type, raw, value, start: pos, end, open, close, children };
      nodes.push(node);
      pos = end;
      return node;
    }
    function plain(end) {
      if (end > at) add('text', src.slice(at, end), src.slice(at, end));
    }
    function wrap(type, raw, open, close) {
      const body = raw.slice(open.length, -close.length);
      const nested = type === 'link' ? { ...opts, inLink: true } : opts;
      const children = parse(body, nested, pos, depth + 1);
      return add(type, raw, '', open, close, children);
    }
    MF.inline.render(src, opts, (name, i, end, html, match) => {
      if (i < at) return;
      if (name === 'br' || name === 'hardbr') {
        while (i > at && /[ \t]/.test(src[i - 1])) i--;
      }
      plain(i);
      at = end;
      const raw = src.slice(i, end);
      if (styles[name]) {
        const size = name === 'strongEm' ? 3 : name === 'strike' ? (raw.startsWith('~~') ? 2 : 1) :
          name === 'em' || name === 'emU' ? 1 : 2;
        const delim = raw.slice(0, size);
        wrap(styles[name], raw, delim, delim);
      } else if (name === 'link' || (name === 'refLink' && html.startsWith('<a '))) {
        // The renderer already knows where the label ends, even with an
        // escaped bracket. Unresolved reference pairs stay literal.
        const node = wrap('link', raw, '[', raw.slice(1+match[1].length));
        if (opts?.noteTokens) {
          if (name === 'link') node.destination = MF.inline.linkParts(match.groups);
          else node.ref = MF.normalizeRefLabel(match[2] || match[1]);
        }
      } else if (name === 'html' && opts.html !== false) {
        const openTag = /^<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>$/.exec(raw);
        if (openTag && !/\/\s*>$/.test(raw) && MF.inline.PHRASING_HTML && MF.inline.PHRASING_HTML.test(openTag[1]) && MF.inline.findMatchingCloseTag) {
          const close = MF.inline.findMatchingCloseTag(src, end, openTag[1]);
          if (close && close.start > end) {
            at = close.end;
            if (/^<u>$/i.test(raw) && /^<\/u>$/i.test(close.raw)) {
              wrap('underline', src.slice(i, at), raw, close.raw);
            } else {
              wrap('rawHtml', src.slice(i, at), raw, close.raw);
            }
            return;
          }
        }
        if (/^<br(?=[\s/>])/i.test(raw) && html && /^<br\b/i.test(html)) {
          add('break', raw, '\n');
          return;
        }
        if (/^<img(?=[\s/>])/i.test(raw)) {
          const altM = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/i.exec(raw);
          const altVal = altM ? (altM[1] ?? altM[2] ?? altM[3] ?? '') : '';
          add('atom', raw, altVal || '\ufffc');
          return;
        }
        add('atom', raw, raw);
      } else if (name === 'code') {
        const ticks = raw.match(/^\x60+/)[0];
        const {value,before,after} = MF.inline.codeBody(raw.slice(ticks.length,-ticks.length));
        add('code',raw,value,ticks+before,after+ticks);
      } else if (name === 'fnref') {
        add('atom', raw, raw.slice(2,-1), '[^', ']');
      } else if (name === 'escape') add('escape', raw, raw.slice(1));
      else if (name === 'br' || name === 'hardbr') add('break', raw, '\n');
      else {
        // Preserve opaque atoms, including image destinations and math.
        let value = raw;
        let object;
        if (name === 'img' || (name === 'refImg' && html.startsWith('<img '))) {
          object = 'img';
          value = name === 'img' ? MF.inline.directAlt(match[1]) : MF.inline.referenceAlt(match[1]);
          if (!value) value = '\ufffc';
        } else if (name === 'math') {
          object = 'math';
          value = raw.slice(1,-1);
        } else if (name === 'autolink') value = raw.slice(1, -1);
        else if (name === 'entity') {
          if (opts && opts.live && MF.inline && MF.inline.ENTITY_ZW_RE && MF.inline.ENTITY_ZW_RE.test(raw)) {
            value = raw;
          } else if (MF.inline && MF.inline.decodeEntity) {
            value = MF.inline.decodeEntity(raw);
          } else if (global.document) {
            const decoder = document.createElement('textarea');
            decoder.innerHTML = raw;
            value = decoder.value;
          }
        }
        const atom = add('atom', raw, value);
        if (object) atom.object = object;
      }
    });
    plain(src.length);
    return nodes;
  }

  MF.inlineTree = parse;

  // A source hit can also belong to syntax with no caret stop. Expose
  // disjoint pieces in source order, keeping link labels transparent.
  MF.inlineSourceSpans = function (src,opts) {
    const spans = [];
    function walk(nodes,at) {
      for (const n of nodes) {
        const end = at+n.raw.length;
        if (n.children) {
          walk(n.children,at+n.open.length);
          if (n.type === 'link') spans.push({kind:'link',start:end-n.close.length,end});
        } else if (n.object) {
          spans.push({kind:n.object,start:at,end,value:n.value});
        } else if (n.value) {
          // Literal text, inline code, footnote labels and autolinks.
          // Decoded entities need not have a one-to-one source spelling.
          const offset = n.raw.indexOf(n.value,n.type === 'escape' ? 1 : n.open.length);
          if (offset >= 0) {
            spans.push({kind:'text',start:at+offset,end:at+offset+n.value.length,visible:n.start});
          }
        }
        at = end;
      }
    }
    walk(parse(src,opts),0);
    return spans;
  };

  function has(n, kind) {
    return n.type === kind || (n.type === 'both' && (kind === 'bold' || kind === 'italic'));
  }

  function surround(s, kind, alternate) {
    if (!s.trim()) return s;
    const body = s.trim(), at = s.indexOf(body);
    let {open,close} = kind === 'code' ? MF.inline.codeMarkers(body) : MF.inline.formats[kind];
    if (alternate && (kind === 'bold' || kind === 'italic')) open = close = '_'.repeat(open.length);
    return s.slice(0, at) + open + body + close + s.slice(at + body.length);
  }

  function hasOpaque(n) {
    return n.type === 'atom' || n.type === 'link' || n.type === 'rawHtml' || !!n.children?.some(hasOpaque);
  }

  function plainText(nodes) {
    return nodes.map(n => n.children ? plainText(n.children) : n.value).join('');
  }

  // For partial endpoints descend inside the old delimiters. A whole run can
  // instead share one pair of delimiters, even if some leaves already had it.
  function rewrite(nodes, kind, start, end, remove, alternate, strip = false) {
    let out = '', run = '';
    function flush() {
      out += (remove || strip) ? run : surround(run, kind, alternate);
      run = '';
    }
    for (const n of nodes) {
      if (n.end <= start || n.start >= end) { flush(); out += n.raw; continue; }
      const whole = start <= n.start && n.end <= end;
      if (n.type === 'text') {
        const a = Math.max(0, start - n.start), z = Math.min(n.raw.length, end - n.start);
        if (a) { flush(); out += n.raw.slice(0, a); }
        run += n.raw.slice(a, z);
        if (z < n.raw.length) { flush(); out += n.raw.slice(z); }
      } else if (n.children && (!whole || (remove && kind === 'code'))) {
        flush();
        if (has(n, kind)) {
          if (!remove) { out += n.raw; continue; }
          const retained = n.type === 'both' ? n.open.slice(kind === 'bold' ? 2 : 1) : '';
          // Removing part of one style requires splitting its wrapper.
          // A second wrapper for the same style can be removed across
          // plain text. Leave siblings outside the selection verbatim.
          const plain = ch => ch.type === 'text' || ch.type === 'escape';
          if (n.children.some(ch => !plain(ch) && (ch.type !== kind || !ch.children?.every(plain)))) return null;
          const pieces = n.children.flatMap(ch =>
            ch.type === kind && ch.start < end && ch.end > start ? ch.children : [ch]);
          let pre = '', mid = '', post = '';
          for (const ch of pieces) {
            if (ch.end <= start) pre += ch.raw;
            else if (ch.start >= end) post += ch.raw;
            else if (ch.type === 'escape') mid += ch.raw;
            else {
              const a = Math.max(0, start - ch.start), z = Math.min(ch.raw.length, end - ch.start);
              pre += ch.raw.slice(0, a);
              mid += ch.raw.slice(a, z);
              post += ch.raw.slice(z);
            }
          }
          out += retained + surround(pre, kind, alternate) + mid
            + surround(post, kind, alternate) + retained;
        } else {
          const child = rewrite(n.children, kind, start, end, remove, alternate);
          if (child === null) return null;
          out += n.open + child + n.close;
        }
      } else if (!whole) return null;
      else if (n.type === 'break') { flush(); out += n.raw; }
      else if (n.type === 'atom' || (kind !== 'code' && n.type === 'code')) { flush(); out += n.raw; }
      else if (kind === 'code') {
        if (hasOpaque(n)) return null;
        run += n.children ? plainText(n.children) : n.value;
      } else if (n.children) {
        const inner = rewrite(n.children, kind, start, end, remove, alternate, true);
        if (inner === null) return null;
        if (n.type === 'both' && has(n, kind)) {
          const keep = n.open.slice(kind === 'bold' ? 2 : 1);
          run += keep + inner + keep;
        } else run += has(n, kind) ? inner : n.open + inner + n.close;
      } else run += n.raw;
    }
    flush();
    return out;
  }

  function covered(nodes, start, end, kind, parent = false) {
    let found = false;
    for (const n of nodes) {
      if (n.start >= end || n.end <= start || n.type === 'atom' || n.type === 'break' ||
          (n.type === 'code' && kind !== 'code')) continue;
      if (n.children) {
        const state = covered(n.children, start, end, kind, parent || has(n, kind));
        if (state === false) return false;
        if (state) found = true;
      } else if (n.value.slice(Math.max(0, start - n.start), end - n.start).trim()) {
        if (!parent && !has(n, kind)) return false;
        found = true;
      }
    }
    return found || null;
  }

  function styleKey(n) {
    if (n.type === 'rawHtml') return 'rawHtml:' + n.open + '|' + n.close;
    if (n.type !== 'link') return n.type;
    // In [label][] and [label] the label itself identifies the destination.
    return 'link' + (n.close === ']' || n.close === '][]' ? n.raw : n.close);
  }

  // Compare runs, not just the concatenated prose. A candidate can leave
  // the text intact while dropping a link, object or unrelated formatting.
  function signature(nodes, kind, start, end, desired, inside) {
    const runs = [];
    function visit(items, styles) {
      for (const n of items) {
        if (n.children) {
          const own = n.type === 'both' ? ['bold','italic'] : [styleKey(n)];
          visit(n.children, styles.concat(own));
          continue;
        }
        const cuts = [n.start, start, end, n.end].filter(x => x >= n.start && x <= n.end).sort((a,b) => a-b);
        for (let i = 1; i < cuts.length; i++) {
          const a = cuts[i - 1], z = cuts[i];
          if (a === z) continue;
          if (!kind && (a < start || z > end)) continue;
          const target = a >= start && z <= end && n.type !== 'atom' && n.type !== 'break' &&
            (kind === 'code' || n.type !== 'code');
          const raw = n.value.slice(a - n.start, z - n.start);
          if (!raw.trim() && n.type !== 'atom') continue;
          let names = n.type === 'code' ? styles.concat('code') : styles;
          if (target && desired !== undefined) {
            names = names.filter(k => k !== kind);
            if (desired) names = kind === 'code' && !inside ? ['code'] : names.concat(kind);
          }
          const key = JSON.stringify([Array.from(new Set(names)).sort(), n.type === 'atom' ? n.raw : '']);
          const prev = runs[runs.length - 1];
          const value = raw.replace(/\s/g, '');
          if (prev && prev.key === key) prev.value += value;
          else runs.push({ key, value });
        }
      }
    }
    visit(nodes, []);
    return JSON.stringify(runs);
  }

  // One ordered set of addressable intervals, shared in both directions.
  // A literal maps 1:1. A wrapper has two stops outside its delimiters
  // and editable children inside. URLs and marker interiors have no stop.
  MF.inlinePositions = function (src, opts) {
    const nodes = parse(src,opts), spans = [];
    function visit(items,raw,depth,parent) {
      for (const n of items) {
        const end = raw + n.raw.length;
        if (n.type === 'text') {
          spans.push({raw,start:n.start,end:n.end,depth,parent});
        } else {
          spans.push({raw,start:n.start,end:n.start,depth,edge:1,parent,
            atom:n.type==='atom' && !n.open && n.raw});
          const inner = raw + n.open.length;
          const owner = {node:n,parent,from:inner,to:end-n.close.length,literal:n.type === 'code'};
          if (n.children) visit(n.children,inner,depth + (n.type === 'both' ? 2 : 1),owner);
          else if (n.open) spans.push({raw:inner,start:n.start,end:n.end,depth:depth+1,parent:owner});
          spans.push({raw:end,start:n.end,end:n.end,depth,edge:-1,parent});
        }
        raw = end;
      }
    }
    visit(nodes,0,0);
    if (!src) spans.push({raw:0,start:0,end:0,depth:0});
    function locate(pos,{bias,depth} = {}) {
      return spans.find(s => s.start <= pos && pos <= s.end &&
        (depth == null || s.depth === depth) &&
        !(bias > 0 && pos === s.end) && !(bias < 0 && pos === s.start));
    }
    // A partial selection can edit the body of one wrapper in place.
    // Use source containment, never equality of styles or destinations.
    // A fully selected child travels with the selection.
    function enclosure(a,b,markdown) {
      if (a.pos >= b.pos) return null;
      const left = locate(a.pos,a.affinity), right = locate(b.pos,b.affinity);
      if (!left || !right) return null;
      const end = right.raw + b.pos - right.start;
      let shared = null;
      for (let p = left.parent; p; p = p.parent) {
        const n = p.node;
        if (n.type === 'rawHtml' || n.type === 'atom') return null;
        // An incoming link or note cannot live inside an existing label.
        if (n.type === 'link' && markdown && !shared?.literal &&
            MF.renderInline(markdown,opts) !== MF.renderInline(markdown,{...opts,inLink:true})) return null;
        if (!shared && end <= p.to && (a.pos > n.start || b.pos < n.end)) shared = p;
      }
      return shared;
    }
    // A structural cut keeps complete tokens. At the insertion end only,
    // a caret explicitly inside the last character retains its closing
    // markers (including a link destination) to the right of new text.
    function cut(pos,affinity,scope) {
      if (scope && (pos === scope.node.start || pos === scope.node.end)) {
        const raw = pos === scope.node.start ? scope.from : scope.to;
        return {raw,open:'',close:'',literal:scope.literal};
      }
      const stop = (affinity?.bias < 0 || affinity?.depth > 0) && locate(pos,affinity);
      const owner = stop?.parent?.node;
      const span = owner && owner.end === pos && owner.type !== 'atom' && owner.type !== 'rawHtml'
        ? stop : spans.find(s => s.start <= pos && pos <= s.end && s.parent?.node.end !== pos);
      if (!span) return null;
      let open = '', close = '';
      for (let p = span.parent; p && p !== scope; p = p.parent) {
        const n = p.node;
        // Code fences and link destinations travel with the surviving text.
        // The splice planner re-parses both fragments before committing.
        if (n.end !== pos && (n.type === 'atom' || n.type === 'rawHtml')) return null;
        open = n.open + open;
        close += n.close;
      }
      const result = {raw:span.raw + pos - span.start,open,close};
      if (span.parent?.node.type === 'code') result.literal = true;
      return result;
    }
    const length = nodes.at(-1)?.end ?? 0;
    return {
      length,
      cut,enclosure,
      style(kind,start,end) {
        // Selecting the text of a label is different from selecting the
        // whole link. Keep the URL and any enclosing styles around it.
        const s = locate(start,{bias:1});
        const inside = s?.parent && end <= s.end && !s.parent.literal;
        const at = inside ? s.raw + start - s.start : null;
        return stylePlan(src,nodes,kind,opts,start,end,at);
      },
      boundary(pos) {
        return pos === 0 || pos === length || MF.inline.graphemes.segment(plainText(nodes)).containing(pos)?.index === pos;
      },
      fragment(from,to) {
        return JSON.stringify([plainText(nodes).slice(from,to),signature(nodes,null,from,to)]);
      },
      literal(from,to) {
        // A visible label cannot stand in for an address or a footnote.
        const safe = n => from >= n.end || to <= n.start ||
          !['link','rawHtml','atom'].includes(n.type) && (!n.children || n.children.every(safe));
        return from===to ? '' : nodes.every(safe) ? plainText(nodes).slice(from,to) : null;
      },
      toSource(pos,affinity) {
        const span = locate(pos,affinity);
        return span ? span.raw + pos - span.start : null;
      },
      toVisible(pos,withSpelling=false) {
        const s = spans.find(s => s.raw <= pos && pos <= s.raw + s.end - s.start);
        if (!s && withSpelling) {
          // No visible edge at this point. An editor may still display the
          // literal spelling if it can verify the exact token in its view.
          const t = spans.find(t => t.atom && t.raw<pos && pos<t.raw+t.atom.length);
          if (t) return {offset:t.start,inside:pos-t.raw,written:t.atom};
        }
        if (!s) return null;
        const offset = s.start + pos - s.raw;
        return s.start === s.end ? {offset,depth:s.depth,edge:s.edge} :
          {offset,bias:offset === s.start ? 1 : offset === s.end ? -1 : 0};
      }
    };
  };

  MF.inlineStylePlan = (src, kind, opts, start = 0, end = Infinity) =>
    stylePlan(src,parse(src,opts),kind,opts,start,end);

  function stylePlan(src,nodes,kind,opts,start,end,at) {
    const text = plainText(nodes);
    if (start >= text.length || end <= 0) return { length: text.length, skip: true };
    const active = covered(nodes, start, end, kind);
    if (active === null) return { length: text.length, skip: true };
    return { length: text.length, active, build(remove) {
      if (active && !remove) return src;
      const inside = !remove && at != null;
      const expected = signature(nodes,kind,start,end,!remove,inside);
      function safe(result) {
        if (result == null || result.split('\n').some(line => MF.RE.fence.test(line))) return false;
        const after = parse(result,opts);
        return plainText(after) === text && signature(after,kind,start,end) === expected;
      }
      if (inside) {
        const inner = src.slice(0,at) + surround(text.slice(start,end),kind) + src.slice(at+end-start);
        if (safe(inner)) return inner;
      }
      // Adjacent pairs (e.g. four tildes) can stop delimiting text.
      // Extend the existing style only if it uses the same spelling.
      let from = start, to = end;
      if (!remove && kind !== 'code') {
        for (const n of nodes) {
          if (n.type !== kind || n.open !== MF.inline.formats[kind].open) continue;
          if (n.end === start) from = n.start;
          if (n.start === end) to = n.end;
        }
      }
      const result = rewrite(nodes,kind,from,to,remove,false);
      if (safe(result)) return result;
      if (kind === 'bold' || kind === 'italic') {
        const alt = rewrite(nodes,kind,start,end,remove,true);
        if (safe(alt)) return alt;
      }
      return null;
    } };
  }
})(typeof window !== 'undefined' ? window : globalThis);
