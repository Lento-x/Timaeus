/* Portable Markdown addresses and read-only facts about one snapshot.
 * Offsets are UTF-16 offsets in the original text, never in rendered HTML. */
(function (global) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) {
    require('./lexer'); require('./inline'); require('./containers'); require('./format-inline');
  }
  const {MF} = global;
  const markdown = /\.(?:md|markdown|mdown|mkd|mkdn)$/i;
  const noteFile = path => markdown.test(path);
  // Ordinary documents may be linked explicitly but never enter the note index.
  const documentFile = path => markdown.test(path) || /\.(?:txt|mdx|pdf|docx?|rtf|odt|epub|xlsx?|ods|pptx?|odp)$/i.test(path);
  const {slash,native,key,localPath,inside,relativeParts} = MF.filePaths || require('./file-paths');
  const basename = p => slash(p).split('/').pop().replace(markdown,'');
  function segment(s) {
    const url = s.replace(/[\s\x00-\x1f\x7f%#&+?()[\]<>"'`\\|{}^!]/gu,
      c => encodeURIComponent(c).replace(/[()'!]/g,v => '%'+v.charCodeAt(0).toString(16)));
    // Some Markdown readers compose Unicode before parsing a destination.
    // Only protect the clusters whose spelling would change. Two spellings
    // can be different filenames, even in a single folder on Windows.
    if (url.normalize('NFC') === url) return url;
    let exact = '';
    for (const {segment:part} of MF.inline.graphemes.segment(url))
      exact += part.normalize('NFC') === part ? part : encodeURIComponent(part);
    return exact;
  }
  const literal = s => s.replace(/&(?=(?:#\d{1,7}|#[xX][a-fA-F0-9]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g,'&amp;')
    .replace(/([\\*_`~$<>]|^\^(?=\S+$)|=(?==))/g,'\\$1').replace(/\[/g,'&#91;').replace(/\]/g,'&#93;');

  function isNoteUrl(url) {
    if (!url || /^(?!file:|[a-z]:[\\/])[a-z][a-z0-9+.-]*:/i.test(url)) return false;
    if (url.startsWith('#')) return url.length>1;
    const file = url.split(/[?#]/,1)[0];
    if (markdown.test(file)) return true;
    if (!file.includes('%')) return false;
    try { return markdown.test(decodeURIComponent(file)); }
    catch { return false; }
  }


  // The portable unit is the chosen directory. Both ends must move with
  // it. A same-drive neighbour outside it must keep its own file URL.
  function address(from,to,fragment,root) {
    const anchor = fragment ? '#'+segment(fragment) : '';
    if (anchor && ((!from && !to) || (from && to && key(from)===key(to)))) return anchor;
    if (!localPath(from) || !localPath(to) || !documentFile(to) ||
        slash(from).startsWith('/')!==slash(to).startsWith('/')) return null;
    const file = slash(to), parts = file.split('/');
    if (!inside(root,from) || !inside(root,to)) {
      return (file.startsWith('/') ? 'file://' : 'file:///') + parts.map(segment).join('/') + anchor;
    }
    const relative = relativeParts(from,to);
    if (!relative?.length) return null;
    return (relative[0]==='..'?'':'./') + relative.map(segment).join('/') + anchor;
  }

  // Only on an explicit edit in the link dialog. Never rewrite a loaded
  // document, markup in the editor, an opaque address or a web URL.
  function promptAddress(from,raw,root) {
    if (!from || !raw || raw.startsWith('#')) return raw;
    // Explorer's Copy as path supplies a native path, often quoted. Its
    // percent signs and number signs are filename characters, not escapes.
    let url = raw;
    if (/^"?[a-z]:\\/i.test(raw)) {
      const file = slash(raw.replace(/^"(.+)"$/,'$1'));
      const hash = file.lastIndexOf('#');
      const split = !documentFile(file) && hash>0 && documentFile(file.slice(0,hash));
      url = (split ? file.slice(0,hash) : file).replace(/%/g,'%25').replace(/#/g,'%23');
      if (split) url += '#'+segment(file.slice(hash+1));
    }
    const target = localTarget(from,url,documentFile);
    return target?.path ? address(from,target.path,target.fragment,root) || raw : raw;
  }

  // Split *before* decoding, once, so e.g. "%2520", "%23" and "#" stay distinct.
  function resolve(source,raw) {
    return localTarget(source,raw,noteFile);
  }

  function localTarget(source,raw,accepts) {
    if (!raw) return null;
    let url = raw.replace(/\\([()#% ])/g,'$1');
    if (/^file:\/\/(?:localhost)?\/[a-z]:\//i.test(url)) url = url.replace(/^file:\/\/(?:localhost)?\//i,'');
    else if (source?.startsWith('/') && /^file:\/\/(?:localhost)?\/(?!\/)/i.test(url))
      url = url.replace(/^file:\/\/(?:localhost)?/i,'');
    if (/^(?:file:|[\\/]{2})/i.test(url)) return {problem:'outside'};
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[a-z]:[\\/]/i.test(url)) return null;
    const hash = url.indexOf('#'), path = hash<0 ? url : url.slice(0,hash);
    if (path.includes('?')) return {problem:'query'};
    if (/%(?:2f|5c)/i.test(path)) return {problem:'encoding'};
    let file,fragment;
    try {
      file = slash(decodeURIComponent(path));
      fragment = hash<0 ? '' : decodeURIComponent(url.slice(hash+1));
    } catch (_) { return {problem:'encoding'}; }
    if (/[\x00-\x1f]/.test(file+fragment)) return {problem:'encoding'};
    if (!file) return fragment ? {path:source,fragment} : null;
    if (!accepts(file)) return null;
    const drive = /^[a-z]:\//i.test(file);
    if ((!source && !drive) || file[0]==='/' && source?.[0]!=='/') return {problem:'base'};
    const parts = drive || file.startsWith('/') ? [] : slash(source).split('/').slice(0,-1);
    for (const part of file.split('/')) {
      if (part==='..') {
        if (parts.length<=1) return {problem:'outside'};
        parts.pop();
      } else if (part!=='.' && (part || !parts.length)) {
        if (parts.length && /[:*?"<>|]/.test(part)) return {problem:'encoding'};
        parts.push(part);
      }
    }
    return {path:native(parts.join('/')),fragment};
  }

  function headingTable(items) {
    const used = new Set(), next = new Map(), ancestors = [];
    return Array.from(items, item => {
      const name = (item.text || '').trim();
      const base = (item.anchorText ?? name).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{S}_\s-]/gu,'')
        .replace(/[+<=>~^|`$\u200b]/g,'').replace(/\s/g,'-');
      let slug = base;
      if (base) {
        let n = next.get(base) || 1;
        while (used.has(slug)) slug = base+'-'+n++;
        next.set(base,n);
        used.add(slug);
      }
      while (ancestors.length && ancestors.at(-1).level>=item.level) ancestors.pop();
      const parent = ancestors.map(h=>h.text).join(' › ');
      ancestors.push(item);
      const h = {text:name,level:item.level,line:item.line,idx:item.idx,slug,parent};
      if (item.anchorText!=null) h.anchorText = item.anchorText;
      return h;
    });
  }

  const headingKey = text => text.toLowerCase().replace(/\s+/g,'-');

  // The address is the stable identity. A label may also be used to find
  // a chapter, but never in preference to an existing or ambiguous address.
  const addressKey = h => headingKey(h.anchorText ?? h.text);
  function remember(map,key,h) {
    if (!key) return;
    if (!map.has(key)) map.set(key,h);
    else if (map.get(key)!==h) map.set(key,null);
  }

  // Export does these lookups for every internal link. Build the maps once.
  function headingLookup(headings) {
    const exact = new Map(), original = new Map(), labels = new Map();
    for (const h of headings) {
      if (h.slug) exact.set(h.slug,h);
      remember(original,h.slug,h);
      remember(original,addressKey(h),h);
      if (h.anchorText!=null) remember(labels,headingKey(h.text),h);
    }
    return (fragment,onMissing) => {
      if (!fragment) return null;
      if (exact.has(fragment)) return exact.get(fragment);
      const key = headingKey(fragment);
      if (original.has(key)) return original.get(key);
      if (labels.has(key)) return labels.get(key);
      return onMissing ? onMissing(fragment) : null;
    };
  }

  // A spelling that names two headings is still a heading address. Only
  // the complete absence of such a name permits a local element fallback.
  function heading(headings,fragment,onMissing) {
    if (!fragment) return null;
    const exact = headings.find(h=>h.slug===fragment);
    if (exact) return exact;
    const key = headingKey(fragment);
    let matches = headings.filter(h=>h.slug===key || addressKey(h)===key);
    if (!matches.length) matches = headings.filter(h=>h.anchorText!=null && headingKey(h.text)===key);
    if (!matches.length && onMissing) return onMissing(fragment);
    return matches.length===1 ? matches[0] : null;
  }

  // A chevron can be part of a heading. Never split the presentation
  // string used in the picker, or infer parents from the fragment spelling.
  function sameTitle(label,name) {
    const clean = value => value.trim().normalize('NFC').replace(/^《(.+)》$/u,'$1').trim();
    return clean(label)===clean(name);
  }
  function chapter(headings,target,name) {
    if (!target) return null;
    const parents = [];
    let level = target.level;
    for (let i=headings.indexOf(target)-1; i>=0 && level>1; i--) {
      const h = headings[i];
      if (h.level>=level) continue;
      level = h.level;
      if (h.text && !(level===1 && sameTitle(h.text,name))) parents.unshift(h.text);
    }
    return {text:target.text,level:target.level,line:target.line,parents};
  }

  function definitions(li,blocks,refs) {
    const positions = new Map();
    for (const block of blocks) {
      if (block.type!=='refdef' || positions.has(block.labelKey)) continue;
      const raw = MF.blockText(li,block), url = refs[block.labelKey]?.url;
      if (!url) continue;
      const local = raw.indexOf(url,raw.indexOf(']:')+2);
      if (local>=0) positions.set(block.labelKey,li.lineStart(block.start)+local);
    }
    return positions;
  }

  // The editor has already separated escapes, images, math, code, raw HTML
  // and ordinary Markdown. Only the remaining literal text may contain Wiki links.
  function inlineUses(src,opts,defs,add,anchor) {
    const tree = MF.inlineTree(src,opts);
    // The context appears in both directions of the relationship panel.
    // Use the parser's comment ranges, never a search for angle brackets in
    // code or a URL. Link offsets still refer to the original manuscript.
    const hidden = [];
    function comments(nodes,start) {
      for (const n of nodes) {
        if (n.type==='atom' && n.raw.startsWith('<!--')) hidden.push([start,start+n.raw.length]);
        else if (n.children) comments(n.children,start+n.open.length);
        start += n.raw.length;
      }
    }
    if (src.includes('<!--')) comments(tree,0);
    let index = 0, left = 0;
    function emit(start,end,url,label,kind,at,labelAt=start+1,length=url.length) {
      while (index<hidden.length && hidden[index][1]<=start) left = hidden[index++][1];
      if (index<hidden.length && hidden[index][0]<end) {
        let text = '', pos = labelAt;
        while (index<hidden.length && hidden[index][0]<end) {
          const [from,to] = hidden[index++];
          text += src.slice(pos,from);
          pos = to;
        }
        label = text+src.slice(pos,labelAt+label.length);
      }
      add(start,end,url,label,kind,at,left,hidden[index]?.[0] ?? src.length,length);
      if (index && hidden[index-1][1]>start) left = end;
    }
    function walk(nodes,start) {
      for (const n of nodes) {
        const end = start+n.raw.length;
        if (n.anchor) anchor?.(n.anchor,start);
        else if (n.href && add) {
          const attr = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(n.open);
          const written = attr[1] ?? attr[2] ?? attr[3];
          const at = start+attr.index+attr[0].length-written.length-(attr[3] == null ? 1 : 0);
          emit(start,end,n.href,n.raw.slice(n.open.length,-n.close.length),'html',at,start+n.open.length,written.length);
        } else if (n.type==='link' && add) {
          const url = n.destination?.url ?? opts.refs[n.ref]?.url;
          const at = n.destination ? end-n.close.length+1+n.destination.prefix.length : defs.get(n.ref);
          if (at!=null && isNoteUrl(url)) {
            emit(start,end,url,n.raw.slice(1,n.raw.length-n.close.length),n.ref?'reference':'inline',at);
          }
        } else if (add && n.type==='text' && n.raw.includes('[[')) {
          for (const m of n.raw.matchAll(/(?<![!\[])\[\[([^\[\]\r\n|]+)(?:\|([^\[\]\r\n]*))?\]\](?!\])/g)) {
            if (m[1].includes('#^') || !m[1].trim()) continue;
            const from = start+m.index;
            emit(from,from+m[0].length,m[1],m[2] || m[1],'wiki',from+2);
          }
        } else if (n.children && n.type!=='link' && !n.href) walk(n.children,start+n.open.length);
        start = end;
      }
    }
    walk(tree,0);
  }

  // Collect only the explicit same-document note anchors that need a
  // lookup. A normal note without a #fn- link keeps no footnote index.
  function localNotes(li,blocks,opts,uses,fragment) {
    if (opts.footnotes===false) return;
    const needed = new Set();
    const want = id=>{ if (/^fn(?:ref)?-.+/.test(id)) needed.add(id); };
    if (fragment) want(fragment);
    for (const u of uses) {
      if (u.url.startsWith('#')) want(resolve(null,u.url)?.fragment);
    }
    if (!needed.size) return;
    const notes = new Map();
    opts.refs ??= MF.collectRefDefs(li,blocks);
    for (const b of blocks) {
      function record(id,offset) {
        if (!needed.delete(id)) return;
        const {line} = li.position(li.lineStart(b.start)+offset);
        notes.set(id,line);
      }
      MF.containers.visitFootnotes(li,b,opts,(id,pos)=>record('fn-'+id,pos),(id,run,pos)=>{
        const anchor = 'fnref-'+id;
        if (needed.has(anchor)) record(anchor,run.toRaw(pos));
      });
      if (!needed.size) break;
    }
    return notes;
  }

  // A hover reads only a short passage. Keep real comments and Base64
  // payloads out of snippets, without rendering or indexing another page.
  function excerpt(text,syntax,start=0,end=text.length) {
    let raw = text.slice(start,Math.min(start+550,end));
    if (!raw.includes('<') && !/data:image\//i.test(raw)) return raw.trim();
    const data = raw.search(/data:image\//i);
    if (data >= 0) raw = raw.slice(0,data);
    if (typeof module !== 'undefined' && module.exports) require('./render');
    const {li,blocks} = MF.lex(raw,syntax);
    return blocks.map(b=>MF.blockToPlainText(li,b,syntax)).join('\n').trim().slice(0,550);
  }

  const possibleAnchor = /<a\s+(?:id|name)\s*=/i;
  const hasInline = b => b.commentTrailing || b.htmlContainer || /^(paragraph|heading|list|quote|table|footnote|math)$/.test(b.type);

  // Keep explicit IDs separate from headings. The first definition is the
  // same one used for export. A duplicate remains visible to the author.
  function register(map,key,point) {
    const earlier = map.get(key);
    if (earlier) earlier.duplicate = true;
    else map.set(key,point);
  }

  const indexed = new WeakMap();
  function documentAnchors(doc,syntax) {
    if (!doc || !doc.blocks || syntax?.html === false) return;
    const cached = indexed.get(doc);
    if (cached && cached.rev === doc.revision && cached.epoch === doc.partitionEpoch &&
        cached.li === doc.li && cached.blocks === doc.blocks && cached.syntax === doc.syntax) return cached.map;
    const map = new Map(), opts = {...syntax,refs:doc.refs,katex:false,forPlainText:true,noteTokens:true};
    for (let idx=0; idx<doc.blocks.length;idx++) {
      const block = doc.blocks[idx];
      if (!hasInline(block)) continue;
      const source = MF.blockText(doc.li,block);
      if (!possibleAnchor.test(source)) continue;
      const raw = source.replace(/\r?\n$/,'');
      const positions = new MF.LineIndex(raw);
      for (const run of MF.containers.inlineMap(block,raw,opts).runs) {
        if (!run || !possibleAnchor.test(run.src)) continue;
        inlineUses(run.src,opts,null,null,(key,at)=>{
          const pos = positions.position(run.toRaw(at));
          register(map,key,{idx,line:doc.sourceLineOf(idx)-1+pos.line,ch:pos.ch});
        });
      }
    }
    indexed.set(doc,{rev:doc.revision,epoch:doc.partitionEpoch,li:doc.li,blocks:doc.blocks,syntax:doc.syntax,map});
    return map;
  }

  function analyze(text,syntax={},onlyHeadings=false,localFragment) {
    const {li,blocks} = MF.lex(text,syntax);
    const items = [], uses = [], contexts = new Map(), addresses = new Map(), htmlAnchors = new Map();
    let refs = onlyHeadings ? null : MF.collectRefDefs(li,blocks);
    const opts = {...syntax,live:false,katex:false,noteLinks:true,noteTokens:true,refs};
    const defs = !onlyHeadings && definitions(li,blocks,refs);
    for (const b of blocks) {
      if (b.type==='heading') {
        if (b.refHeading) refs ??= MF.collectRefDefs(li,blocks);
        items.push({...MF.headingLabel(b,refs,syntax),level:b.level,line:b.start});
      }
      if (!hasInline(b)) continue;
      const raw = MF.blockText(li,b);
      const findHtml = opts.html !== false && (onlyHeadings ? possibleAnchor : /<a\s/i).test(raw);
      if (!findHtml && (onlyHeadings || !raw.includes('['))) continue;
      if (findHtml && !opts.refs) opts.refs = refs = MF.collectRefDefs(li,blocks);
      const base = li.lineStart(b.start);
      const ordinals = new Map();
      const blockText = raw.replace(/\r?\n$/,'');
      const clip = blockText.includes('<!--');
      for (const run of MF.containers.inlineMap(b,blockText,opts).runs) {
        if (!run || (!findHtml && !run.src.includes('['))) continue;
        inlineUses(run.src,opts,defs,onlyHeadings ? null : (start,end,url,label,kind,at,publicStart,publicEnd,length) => {
          const left = run.toRaw(start), right = run.toRaw(end);
          if (left==null || right==null) return;
          const from = base+left, to = base+right;
          const addressStart = kind==='reference' ? at : base+run.toRaw(at);
          const addressEnd = kind==='reference' ? at+length : base+run.toRaw(at+length);
          const {line,ch} = li.position(from);
          const leftEdge = clip ? base+run.toRaw(publicStart) : 0;
          const rightEdge = clip ? base+run.toRaw(publicEnd) : text.length;
          const before = text.slice(Math.max(leftEdge,li.lineStart(line),from-52),from);
          const after = text.slice(to,Math.min(rightEdge,li.lineEnd(li.position(to).line),to+72));
          const slot = (kind==='wiki'?'wiki:':'link:')+url;
          const ordinal = ordinals.get(slot) || 0;
          ordinals.set(slot,ordinal+1);
          const use = {kind,url,label,from,to,line,ch,ordinal,addressStart,addressEnd,
            section:items.length-1,before,after};
          // A later edit may leave a single indistinguishable copy. Keep
          // the ambiguity flag, not another copy of the manuscript.
          // A reference definition may have a very long shared address.
          if (!addresses.has(url)) addresses.set(url,addresses.size);
          const context = JSON.stringify([kind,addresses.get(url),label,before,after]);
          const earlier = contexts.get(context);
          if (earlier) use.repeatedContext = earlier.repeatedContext = true;
          else contexts.set(context,use);
          uses.push(use);
        },(key,at)=>{
          const source = base+run.toRaw(at);
          register(htmlAnchors,key,{...li.position(source),offset:source});
        });
      }
    }
    const noteAnchors = localNotes(li,blocks,opts,uses,localFragment);
    return {headings:headingTable(items),uses,noteAnchors,htmlAnchors};
  }

  MF.noteLinks = {address,promptAddress,inside,resolve,basename,key,markdown,slash,native,literal,isNoteUrl,headingTable,heading,headingLookup,chapter,sameTitle,analyze,documentAnchors,excerpt};
  if (typeof module !== 'undefined' && module.exports) module.exports = MF.noteLinks;
})(typeof window !== 'undefined' ? window : globalThis);
