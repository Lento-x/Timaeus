/*!
 * MarkFlow - inline renderer
 * ---------------------------------------------------------------------------
 * A "next interesting character" regex skips plain runs natively, and rules
 * are consulted only at candidate positions. Strikethrough indexes delimiter
 * runs once when the first eligible tilde is reached.
 *
 * Raw HTML is passed through but sanitised: scriptable elements are escaped and
 * event-handler / script-URL attributes are stripped. This matters because a
 * .md file is untrusted input the moment it is downloaded or opened from a repo.
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  if (typeof module !== 'undefined' && module.exports) MF.imageFormats = require('./image-formats.js');

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var DANGEROUS = /^(?:script|iframe|object|embed|applet|link|meta|base|form|input|button|textarea|select|style|frame|frameset|portal|svg|math|noscript|title|xmp|noembed|noframes|plaintext)$/i;

  function isBlockedUrl(url) {
    return /^(?:javascript|vbscript|livescript):/i.test(url) ||
           (/^data:/i.test(url) && !/^data:(?:font|video|audio)\//i.test(url) && !MF.imageFormats.isRasterData(url));
  }

  function safeUrl(u) {
    var t = String(u == null ? '' : u).replace(/[\u0000-\u0020]/g, '');
    return isBlockedUrl(t) ? '#' : t;
  }

  function sanitizeAttrs(s,opts) {
    return s.replace(/[\s/]+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
      function (full, name, dq, sq, bare, offset) {
        if (offset < 2) return full;
        const sanitize = opts?.sanitize !== false;
        if (sanitize && /^on[a-z]/i.test(name)) return '';
        if (opts?.exportAnchors && (/^id$/i.test(name) || (/^name$/i.test(name) && /^<a[\s/>]/i.test(s)))) {
          opts.exportAnchors.reserve((dq ?? sq ?? bare ?? '').replace(textEntities,decodeEntity));
        }
        const candidates = (sanitize || opts?.forExport || (isLiveRich(opts) && opts.baseUrl != null)) &&
          /^srcset$/i.test(name) && /^<(?:img|source)(?=[\s/>])/i.test(s);
        if (!candidates && !/^(?:href|src|xlink:href|formaction|action|background|poster)$/i.test(name)) return full;
        var val = dq !== undefined ? dq : sq !== undefined ? sq : bare;
        if (val === undefined) return full;
        if (candidates) {
          const original = val.replace(textEntities,decodeEntity);
          const set = resolveSrcset(original,opts);
          if (set === original) return full;
          const spelling = isLiveRich(opts) ? ' data-mf-srcset="'+escapeHtml(original)+'"' : '';
          return ' srcset="'+escapeHtml(set)+'"'+spelling;
        }
        var decoded = val.replace(/&#x([0-9a-f]+);?/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
                         .replace(/&#([0-9]+);?/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
                         .replace(/&colon;/g, ':').replace(/&(?:Tab|NewLine);/g, '')
                         .replace(/[\u0000-\u0020]/g, '');
        if (isBlockedUrl(decoded)) {
          // HTML on the clipboard is converted to Markdown. Keep only an
          // IMG's data source for that conversion, never a link or raw SVG.
          if (opts?.fromClipboard && /^src$/i.test(name) && /^<img(?=[\s/>])/i.test(s) &&
              MF.imageFormats.isSvgData(val)) return full;
          return sanitize ? ' ' + name + '="#"' : full;
        }
        if (opts && /^(?:src|href)$/i.test(name) && /^<(?:img|a)(?=[\s/>])/i.test(s)) {
          const url = decodeBasicEntities(val).trim().replace(/ /g,'%20');
          if (isRelative(url)) return ' ' + urlAttribute(name.toLowerCase(),url,opts);
        }
        return full;
      });
  }

  function sanitizeFragment(html,opts) {
    return html.replace(/<!--[\s\S]*?-->|<\/?\s*([a-z][a-z0-9-]*)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*>/gi,
      function (tag, name) {
        if (!name) return tag;
        if (DANGEROUS.test(name)) return opts?.sanitize === false ? tag : escapeHtml(tag);
        return sanitizeAttrs(tag,opts);
      });
  }

  // A comma inside an image URL (notably data:) is not a separator.
  // Only map the URL token, preserving whitespace and density/width hints.
  function mapSrcset(value,map) {
    const parts = [];
    let i = 0, last = 0;
    while (i < value.length) {
      while (i < value.length && /[,\t\n\f\r ]/.test(value[i])) i++;
      const start = i;
      while (i < value.length && !/[\t\n\f\r ]/.test(value[i])) i++;
      let end = i;
      while (end > start && value[end-1] === ',') end--;
      if (end === i) {
        let paren = false;
        while (i < value.length) {
          const ch = value[i++];
          if (ch === '(') paren = true;
          if (ch === ')') paren = false;
          if (ch === ',' && !paren) break;
        }
      }
      if (end > start) {
        const url = map(value.slice(start,end));
        parts.push(value.slice(last,start),url);
        // Removing just the URL would turn its 2x or 640w into a URL.
        last = url === '' ? i : end;
      }
    }
    parts.push(value.slice(last));
    return parts.join('');
  }

  // A spelling can request verification. Only the document owner can
  // decide whether the image belongs to this manuscript.
  const assetName = new RegExp('\\.assets/(timaeus-([a-f0-9]{64})\\.(?:'+MF.imageFormats.extensions.join('|')+'))');
  const managedImage = new RegExp('^(?:\\./)?'+assetName.source+'(?:[?#].*)?$');

  function isRelative(url) {
    return !!url && !/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(url);
  }

  // Raw HTML keeps its own URL policy, including each candidate in srcset.
  function resolveSrcset(value,opts) {
    return mapSrcset(value,url => /^data:/i.test(url) ? safeUrl(url) : resolveUrl(url,opts,true));
  }

  /** Resolve a relative reference against the document folder when known. */
  function resolveUrl(u, opts, image = false) {
    if (image && MF.imageFormats.isSvgData(u)) return u;
    var s = safeUrl(u);
    if (s !== '#' && typeof u === 'string' && u.includes(' ')) s = safeUrl(u.replace(/ /g,'%20'));
    if (!image && s.startsWith('#') && opts?.anchorUrl) return opts.anchorUrl(s);
    if (!isRelative(s)) return s;
    if (image && opts?.pendingImages) {
      const relative = s.replace(/^\.\//,'');
      const pending = opts.pendingImages.get(relative.split(/[?#]/,1)[0]);
      if (pending !== undefined) return opts.portableImage?.(relative) ?? (pending ? pending+relative : '');
    }
    if (!opts?.baseUrl) {
      // A portable HTML export must obtain a proof even for a managed
      // name typed by hand. Never give it a cache path or probe the folder.
      if (image && opts?.portableImage && managedImage.test(s)) {
        return opts.portableImage(s.replace(/^\.\//,''));
      }
      // A relative picture must never come from the installed program
      // or the temporary print folder.
      if (image && opts?.unbasedImage) return opts.unbasedImage(s);
      if (image && isLiveRich(opts) && opts.baseUrl === '') return '';
      return s;
    }
    return opts.baseUrl.replace(/\/$/, '') + '/' + s.replace(/^\.\//, '');
  }

  // The browser needs a resolved address. Editing and Save As both need
  // the spelling the author used, even if another folder is now current.
  function relativeOrigin(url,opts) {
    return isLiveRich(opts) && isRelative(url) ? ' data-mf-relative="'+escapeHtml(url)+'"' : '';
  }

  function urlAttribute(name,url,opts) {
    if (name==='href' && opts?.forExport && !opts.relativeExport && isRelative(url) &&
        MF.noteLinks?.isNoteUrl(url)) {
      // Direct render has no destination. Only a real export with a
      // per-document marker can rebase this link without exposing its folder.
      return 'href="'+escapeHtml(resolveUrl(url))+'"';
    }
    return name+'="'+escapeHtml(resolveUrl(url,opts,name==='src'))+'"'+relativeOrigin(url,opts);
  }

  // Plain typing must remain literal if the next ']' completes a link,
  // a note or a defined shortcut. Work backwards so all preceding '['
  // share that decision without repeatedly scanning to the end of the line.
  // Offsets are returned rightmost first for edits spanning several nodes.
  function literalBrackets(text,opts,refs) {
    const hits = [], first = text.indexOf('[');
    // The reader accepts images, but no second link or footnote inside
    // a link. Keep the same distinction when protecting literal input.
    if (first < 0 || (opts?.inLink && !text.includes('!['))) return hits;
    let close, link, note, shortcut;
    for (let i=text.lastIndexOf(']');i>=first;i--) {
      const c = text[i];
      if (c === ']') {
        close = i;
        link = text[i+1] === '(' || text[i+1] === '[';
        note = !link && opts?.footnotes !== false && text[i+1] !== ':';
        shortcut = !!refs;
      } else if (c === '[') {
        if (opts?.inLink && text[i-1] !== '!') { shortcut = false; continue; }
        if (link || (note && text[i+1]==='^' && i+2<close) ||
            (shortcut && i+1<close && Object.hasOwn(refs,MF.normalizeRefLabel(text.slice(i+1,close))))) {
          hits.push(i);
        }
        shortcut = false;
      } else {
        if (note && /\s/.test(c)) note = false;
        if (c === '\n') shortcut = false;
      }
    }
    return hits;
  }

  function definition(label,opts) {
    const refs = opts?.refs, key = MF.normalizeRefLabel(label);
    return refs && Object.prototype.hasOwnProperty.call(refs,key) ? refs[key] : null;
  }

  // The label can be temporarily unresolved while its owner is being
  // edited. Clear all traces of the former destination until it resolves.
  function setReference(el,label,opts,def) {
    const img = el.tagName === 'IMG', attr = img ? 'src' : 'href';
    el.dataset.mfRef = label;
    el.dataset.mfRefStyle = 'full';
    const target = def && resolveUrl(def.url,opts,img);
    if (def) el.setAttribute(attr,target);
    else el.removeAttribute(attr);
    if (isRelative(def?.url)) el.dataset.mfRelative = def.url;
    else el.removeAttribute('data-mf-relative');
    if (def?.title != null) el.setAttribute('title',def.title);
    else el.removeAttribute('title');
    if (img) el.classList.toggle('mf-img-empty',!target || target === '#');
  }

  function sourceUrl(el,opts) {
    const label = el.getAttribute('data-mf-ref');
    if (label != null && opts?.refs) return definition(label || MF.referenceText(el,opts),opts)?.url ?? '';
    const written = el.getAttribute('data-mf-url') ?? el.getAttribute('data-mf-relative') ?? originalLink(el)?.url;
    if (written != null) return written;
    // Fallback for pasted nodes without Markdown metadata.
    const url = el.getAttribute(el.tagName === 'IMG' ? 'src' : 'href') || '';
    for (const base of opts?.imageBases || []) {
      if (url.startsWith(base+'.assets/timaeus-')) return url.slice(base.length);
    }
    return opts?.baseUrl && url.startsWith(opts.baseUrl) ? url.slice(opts.baseUrl.length) : url;
  }

  const resource = ':is(a,img):is([data-mf-relative],[data-mf-url])';
  function refreshUrls(root,opts,unavailable,repasted) {
    for (const el of root.querySelectorAll(':is(img,source)[data-mf-srcset]')) {
      if (repasted && !el.dataset.mfSrcset.includes(repasted)) continue;
      const set = resolveSrcset(el.dataset.mfSrcset,opts);
      if (el.getAttribute('srcset') !== set) el.setAttribute('srcset',set);
      if (el.tagName==='IMG' && !el.getAttribute('src')) el.classList.toggle('mf-img-empty',!set.trim());
    }
    for (const el of root.querySelectorAll(resource)) {
      const name = el.tagName === 'IMG' ? 'src' : 'href';
      if (repasted && name!=='src') continue;
      const written = sourceUrl(el,opts);
      if (repasted && written.replace(/^\.\//,'').split(/[?#]/,1)[0]!==repasted) continue;
      const resolved = resolveUrl(written,opts,name==='src');
      // A failed local image can become readable at the very same URL.
      if (el.getAttribute(name)===resolved && !(repasted && el.complete && !el.naturalWidth)) continue;
      // Only explain a local picture which was visible before Save As.
      // Do not read other files, trigger lazy loads or alter the author's alt/title.
      if (unavailable && name==='src' && el.naturalWidth && isRelative(written) && resolved.startsWith('file:')) {
        const finish = event => {
          el.removeEventListener('error',finish);
          el.removeEventListener('load',finish);
          if (event.type==='error' && el.isConnected && el.getAttribute(name)===resolved) unavailable();
        };
        el.addEventListener('load',finish);
        el.addEventListener('error',finish);
      }
      el.setAttribute(name,resolved);
      if (name === 'src') el.classList.toggle('mf-img-empty',
        (!resolved || resolved === '#') && !el.getAttribute('srcset')?.trim());
    }
  }

  // Live rendering, formatting commands, the toolbar and the serializer
  // share the same default markers. Preserve explicit source spellings.
  const formats = Object.create(null), byTag = Object.create(null);
  function pair(kind,tags,open,pattern,close = open) {
    const spec = Object.freeze({kind,tag:tags[0].toLowerCase(),open,close,pattern});
    formats[kind] = spec;
    for (const tag of tags) byTag[tag] = spec;
  }
  pair('bold',['STRONG','B'],'**',/^(?:\*\*|__)$/);
  pair('italic',['EM','I'],'*',/^[*_]$/);
  pair('underline',['U'],'<u>',null,'</u>');
  pair('strike',['DEL','S','STRIKE'],'~~',/^~{1,2}$/);
  pair('mark',['MARK'],'==');
  pair('code',['CODE'],'\x60',/^\x60+$/);
  Object.freeze(formats);
  Object.freeze(byTag);

  function referenceId(label,n) {
    return (n > 1 ? 'fnref:'+n+':' : 'fnref-') + label;
  }

  function renderFootnoteRef(label,opts) {
    var id = escapeHtml(label);
    if (opts?.forPlainText) return id;
    if (opts?.forExport || opts?.forClipboard) {
      const refs = opts.footnoteRefs;
      const n = (refs?.get(label) || 0) + 1;
      refs?.set(label,n);
      const anchors = opts.exportAnchors;
      const target = refs ? ' id="'+(anchors ? anchors.id(referenceId(label,n)) : referenceId(id,n))+'"' : '';
      const href = anchors ? anchors.note(label) : '#fn-'+encodeURIComponent(label);
      return '<sup class="mf-fnref"'+target+'><a href="'+href+'" aria-label="查看脚注 '+id+'">['+id+']</a></sup>';
    }
    return '<sup class="mf-fnref" id="fnref-' + id + '" data-fn-id="' + id + '"><a href="#fn-' + id + '" draggable="false" aria-label="查看脚注 ' + id + '">' + id + '</a></sup>';
  }

  function isWrapper(tag) {
    return !!byTag[tag] || /^(A|KBD|SUP|SUB)$/.test(tag);
  }

  // Chromium may use a styled SPAN or FONT instead of a semantic element.
  function styleKinds(el) {
    const style = el.style || {}, kinds = [];
    if (/bold|[6-9]00/i.test(style.fontWeight)) kinds.push('bold');
    if (/italic/i.test(style.fontStyle)) kinds.push('italic');
    if (/line-through/i.test(style.textDecoration || style.textDecorationLine)) kinds.push('strike');
    if (style.backgroundColor && el.hasAttribute('data-mf-mark')) kinds.push('mark');
    return kinds;
  }

  // Markdown folds a line break into one space. A single matching
  // pair of spaces is padding unless the whole span is whitespace.
  function codePadding(text) {
    return /^[ \n]/.test(text) && /[ \n]$/.test(text) && /\S/.test(text);
  }

  function codeBody(source) {
    const text = source.replace(/\n/g,' ');
    const pad = codePadding(text);
    return {value:pad ? text.slice(1,-1) : text, before:pad ? source[0] : '', after:pad ? source.at(-1) : ''};
  }

  function codeMarkers(body,width = 1,original) {
    const runs = body.match(/\x60+/g);
    // Only a run of the exact same length would end an existing span.
    if (runs?.some(run => run.length === width)) {
      for (const run of runs) width = Math.max(width,run.length+1);
    }
    const fence = '\x60'.repeat(width);
    const pad = codePadding(body) || /^\x60|\x60$/.test(body) || original?.before && /\S/.test(body);
    return pad ? {open:fence+(original?.before || ' '),close:(original?.after || ' ')+fence} :
      {open:fence,close:fence};
  }

  // Track the source spellings of nested styles in the live editor.
  // New wrappers created by the browser carry no source marker.
  function styleBody(src,opts,parents,stack) {
    if (isLiveRich(opts) && /[*_~]/.test(src)) opts = {...opts,styleParents:{...opts.styleParents,...parents}};
    return render(src,opts,null,stack);
  }

  function styled(kind,body,marker,opts,preserve = isLiveRich(opts)) {
    const {tag,open} = formats[kind];
    let attrs = marker !== open && preserve ?
      ' data-mf-open="'+marker+'" data-mf-close="'+marker+'"' : '';
    const parent = opts?.styleParents?.[kind];
    // Triple markers can also enclose their own bold or italic spelling.
    if (parent && isLiveRich(opts)) attrs += ' data-mf-style-parent="'+escapeHtml(parent+' '+marker)+'"';
    return '<'+tag+attrs+'>'+body+'</'+tag+'>';
  }

  const graphemes = new Intl.Segmenter(undefined,{granularity:'grapheme'});
  // A single editing step is a grapheme, including a combining mark or a
  // joined emoji sequence. Offsets on a DOM Range are UTF-16 code units.
  function graphemeStep(text,pos,back) {
    const span = graphemes.segment(text).containing(back ? pos-1 : pos);
    return !span ? pos : back ? span.index : span.index+span.segment.length;
  }

  function cutEdge(value,back) {
    return back ? value.slice(0,graphemeStep(value,value.length,true)) : value.slice(graphemeStep(value,0,false));
  }


  function commentMeta(body) {
    const empty = !body.trim(), lines = empty ? 1 : body.split('\n').length;
    const label = empty ? '空 HTML 注释，点击展开' :
      lines > 1 ? 'HTML 注释（'+lines+' 行），点击展开' : 'HTML 注释，点击展开';
    const first = empty ? '' : body.trimStart().split('\n',1)[0].replace(/\s+/g,' ').trimEnd();
    let units = 0, head = '';
    for (const {segment} of graphemes.segment(first)) {
      units += segment.codePointAt(0) > 0x2e7f ? 2 : 1;
      if (units > 12) break;
      head += segment;
    }
    const preview = head.trimEnd() + (head.length < first.length || lines > 1 ? '…' : '');
    return {'data-mf-comment-empty':empty ? '1' : '', 'data-mf-comment-lines':lines > 1 ? String(lines) : '',
      'data-mf-preview':preview, 'aria-label':label};
  }

  // These editable fields have a single text node. Preserve its spelling
  // without introducing nested spans that would break their caret model.
  function literalSpacing(raw) {
    return raw.includes('\u200b') ? ' data-mf-spacing="\u200b"' : '';
  }

  function literalTag(raw,sanitized=false) {
    const kind = sanitized ? ' data-mf-html-kind="sanitized"' : '';
    return '<span class="mf-inline-html-raw"'+kind+literalSpacing(raw)+'>'+escapeHtml(raw)+'</span>';
  }

  function renderCommentSpan(raw) {
    raw = String(raw ?? '');
    const open = raw.slice(0,Math.min(4,raw.length-3)), body = raw.slice(4,-3);
    let attrs = '';
    for (const [name,value] of Object.entries(commentMeta(body))) {
      if (value) attrs += ' '+name+'="'+escapeHtml(value)+'"';
    }
    return '<span class="mf-comment" contenteditable="false"'+attrs+'><span class="mf-comment-delim mf-comment-open">'+
      escapeHtml(open)+'</span><span class="mf-comment-body"'+literalSpacing(body)+'>'+escapeHtml(body)+'</span>'+
      '<span class="mf-comment-delim mf-comment-close">--&gt;</span></span>';
  }

  function isLiveRich(opts) {
    return !!(opts && opts.live && !opts.forClipboard && !opts.forExport && !opts.forPlainText);
  }

  function titleAttr(title) {
    return title == null ? '' : ' title="' + escapeHtml(title) + '"';
  }

  var PHRASING_HTML = /^(?:a|abbr|b|bdi|bdo|big|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|q|rp|rt|ruby|s|samp|small|span|strike|strong|sub|sup|time|tt|u|var)$/i;
  const namedEntities = typeof module !== 'undefined' && module.exports
    ? require('./character-entities.js') : MF.characterEntities;
  const entity = /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/;
  const ENTITY_EXACT_RE = new RegExp('^'+entity.source+'$');
  const textEntities = new RegExp(entity.source,'g');
  var ENTITY_SPACE_RE = /^&(?:nbsp|ensp|emsp|thinsp|numsp|puncsp|hairsp|#0*160|#x0*a0|#0*8194|#0*8195|#0*8201|#x0*200[239]);$/i;
  // U+200B is also our empty caret pad. Keep every spelling that produces
  // it as editable source so removing a pad cannot erase authored text.
  var ENTITY_ZW_RE = /^&(?:ZeroWidthSpace|Negative(?:Medium|Thick|Thin|VeryThin)Space|zwnj|zwj|shy|lrm|rlm|#0*173|#x0*ad|#0*8203|#0*8204|#0*8205|#0*8206|#0*8207|#0*65279|#x0*200[b-f]|#x0*feff);$/i;
  function codePoint(cp) {
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
      ? String.fromCodePoint(cp) : '\ufffd';
  }

  // Chromium interprets numeric references in this range as Windows-1252.
  // Use the same reading when the note index runs without a document.
  const c1 = new TextDecoder('windows-1252').decode(Uint8Array.from({length:32},(_,i)=>i+128));
  function decodeEntity(raw) {
    if (!raw || typeof raw !== 'string') return '';
    if (raw[1]!=='#') return Object.hasOwn(namedEntities,raw) ? namedEntities[raw] : raw;
    const m = /^&#(x[\da-f]{1,6}|\d{1,7});$/i.exec(raw);
    if (!m) return raw;
    const cp = raw[2].toLowerCase()==='x' ? parseInt(raw.slice(3,-1),16) : Number(m[1]);
    return cp>=128 && cp<160 ? c1[cp-128] : codePoint(cp);
  }
  var VOID_HTML = /^(?:br|hr|img|wbr)$/i;

  function findMatchingCloseTag(src, from, tagName) {
    var re = /<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
    re.lastIndex = from;
    var target = tagName.toLowerCase();
    var depth = 1, tm;
    while ((tm = re.exec(src)) !== null) {
      if (tm[2].toLowerCase() !== target) continue;
      if (tm[1]) {
        depth--;
        if (depth === 0) return { start: tm.index, end: re.lastIndex, raw: tm[0] };
      } else if (!/\/\s*>$/.test(tm[0])) {
        depth++;
      }
    }
    return null;
  }

  function decodeBasicEntities(s) {
    return String(s == null ? '' : s)
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function renderRawHtmlImg(rawTag, opts) {
    var safe = sanitizeFragment(rawTag,opts);
    if (safe.charAt(safe.length - 1) !== '>') return '<span class="mf-inline-html-raw">' + escapeHtml(rawTag) + '</span>';
    var selfClose = /\/\s*>$/.test(safe);
    var body = selfClose ? safe.replace(/\/\s*>$/, '') : safe.slice(0, -1);
    const src = /\s+src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/i.exec(body);
    const url = src && (src[1] ?? src[2] ?? src[3]);
    const candidates = /\ssrcset="([^"]*)"/i.exec(body);
    if ((!url || url === '#') && !candidates?.[1].trim()) {
      if (/\sclass\s*=\s*"([^"]*)"/i.test(body)) {
        body = body.replace(/(\sclass\s*=\s*")([^"]*)"/i, '$1$2 mf-img-empty"');
      } else if (/\sclass\s*=\s*'([^']*)'/i.test(body)) {
        body = body.replace(/(\sclass\s*=\s*')([^']*)'/i, "$1$2 mf-img-empty'");
      } else {
        body += ' class="mf-img-empty"';
      }
    }
    return body + ' data-mf-raw-html="' + escapeHtml(rawTag) + '">';
  }

  // A failed preview still represents a formula. KaTeX's error span has
  // neither the TeX annotation nor the semantics needed by the editor.
  function typeset(tex,opts,displayMode) {
    if (!opts?.katex || !global.katex) return {};
    try {
      return {html:global.katex.renderToString(tex || '\\;',{throwOnError:true,displayMode})};
    } catch (e) {
      const details = String(e?.rawMessage || '');
      let reason = /expected '\}'/i.test(details) ? '缺少右花括号 }' :
        /Undefined control sequence/i.test(details) ? '无法识别的命令' : '请检查公式';
      if (Number.isInteger(e?.position)) {
        const lines = tex.slice(0,e.position).split('\n');
        let column = 1;
        for (const _ of graphemes.segment(lines.at(-1))) column++;
        reason = (displayMode ? '第 '+lines.length+' 行' : '')+'第 '+column+' 列 · '+reason;
      }
      return {error:reason};
    }
  }

  function renderMath(tex,opts) {
    const {html,error} = typeset(tex,opts,false);
    if (html) return html;
    const escaped = escapeHtml(tex);
    const hint = error ? error+(isLiveRich(opts) ? ' · 双击编辑公式' : '') : tex;
    const problem = error ? ' data-mf-error="'+escapeHtml(error)+'" aria-invalid="true"' : '';
    return '<span class="mf-math mf-math-inline'+(error ? ' mf-math-error' : '')+'"'+problem+
      ' title="'+escapeHtml(hint)+'">'+escaped+'</span>';
  }

  function image(alt, url, title, opts, refAttrs, source) {
    opts?.onImage?.(url);
    if (opts && opts.forPlainText) return '<img alt="' + escapeHtml(alt) + '">';
    var resolved = resolveUrl(url, opts, true);
    var load = /^data:/i.test(resolved) ? '' : ' loading="lazy" decoding="async"';
    var emptyCls = isLiveRich(opts) && (!resolved || resolved === '#') ? ' mf-img-empty' : '';
    var urlAttr = isLiveRich(opts) && !refAttrs ? ' data-mf-url="' + escapeHtml(url) + '"' : '';
    const src = 'src="' + escapeHtml(resolved) + '"' + (refAttrs ? relativeOrigin(url,opts) : '');
    return '<img class="mf-img' + emptyCls + '"' + load + ' ' + src + ' alt="' +
           escapeHtml(alt) + '"' + titleAttr(title) + urlAttr + (refAttrs || source || '') + '>';
  }

  // The navigable href has already resolved "./". Keep spelling that
  // cannot be recovered from it, including brackets and title spacing.
  const destination = plain => new RegExp(/(?<prefix>\(\s*)/.source+
    '(?:<(?<angle>[^<>\\r\\n]*)>|(?<plain>'+plain+'))'+
    /(?:\s+(?:"(?<quoted>[^"]*)"|'(?<single>[^']*)'))?\s*\)/.source,'y');
  // The target belongs to the Markdown, whether or not a library is
  // open. A parenthesized filename must have the same extent everywhere.
  const part = /(?:[^\s<>\\()]|\\[^\s])/.source;
  let balanced = part + '*';
  for (let depth=0; depth<4; depth++) balanced = '(?:'+part+'|\\('+balanced+'\\))*';
  const targetPattern = destination(balanced);
  function targetAt(src,at) {
    if (src[at] !== '(') return null;
    targetPattern.lastIndex = at;
    return targetPattern.exec(src);
  }

  // Ordinary labels need no index. On a nested or opaque span, pair the
  // brackets once for this paragraph. A ']' in code, a quoted attribute
  // or a nested image title cannot end the enclosing label.
  const simpleLabel = /\[[^\[\]\\\x60<$]*\]/y;
  const refTail = /\[((?:\\[\s\S]|[^\[\]\\])*)\]/y;
  const labelPart = /\\[\s\S]|\x60+|[\[\]$<]/g;
  const htmlToken = /<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s>]|\/>)(?:"[^"]*"|'[^']*'|[^>"'])*>/y;

  function pairedLabels(src,at,opts,unmatched) {
    const pairs = unmatched ? null : new Map(), stack = [];
    let ticks, m;
    labelPart.lastIndex = at;
    while ((m = labelPart.exec(src))) {
      const pos = m.index, ch = m[0][0];
      if (ch === '[') stack.push(pos);
      else if (ch === ']') {
        if (!stack.length) { unmatched?.add(pos); continue; }
        const open = stack.pop();
        if (pairs) pairs.set(open,pos);
        const target = targetAt(src,pos+1);
        if (target) labelPart.lastIndex += target[0].length;
      } else if (ch === '\x60') {
        ticks ??= nextTicks(src);
        const close = ticks.get(pos);
        if (close !== undefined) labelPart.lastIndex = close+m[0].length;
      } else if (ch === '<' || (ch === '$' && opts?.math !== false)) {
        const rule = ch === '<' ? htmlToken : inlineMath;
        rule.lastIndex = pos;
        if (rule.test(src)) labelPart.lastIndex = rule.lastIndex;
      }
    }
    // An unmatched close always precedes any opens left on the stack.
    if (unmatched) for (const pos of stack) unmatched.add(pos);
    return pairs;
  }

  // A direct caption may end with a literal slash or contain an
  // unmatched '['. Only use that reading if no paired label exists.
  const looseCaption = /\[[^\[\]\x60<$]*(?:\\|(?<!!)\[[^\[\]\x60<$]*)\](?=\()/y;
  function captionEnd(src,open,img) {
    // The caption may itself be the entire body of a linked image.
    if (!img && !src.startsWith('[![',open)) return;
    looseCaption.lastIndex = img ? open : open+2;
    if (!looseCaption.test(src)) return;
    if (img) return looseCaption.lastIndex-1;
    const inner = targetAt(src,looseCaption.lastIndex);
    if (!inner) return;
    const close = looseCaption.lastIndex + inner[0].length;
    if (src[close] === ']') return close;
  }
  function matchLink(src,at,opts,labels) {
    const img = src[at] === '!', open = img ? at+1 : at;
    let end;
    simpleLabel.lastIndex = open;
    if (simpleLabel.test(src)) end = simpleLabel.lastIndex-1;
    else {
      labels.pairs ??= pairedLabels(src,open,opts);
      end = labels.pairs.get(open);
    }
    const paired = end != null;
    if (!paired) end = captionEnd(src,open,img);
    if (end == null) return null;
    const target = targetAt(src,end+1);
    if (!paired && !target) return null;
    refTail.lastIndex = end+1;
    const tail = !target && src[end+1] === '[' && refTail.exec(src);
    // A shortcut requires a definition. Its name cannot contain another
    // unescaped bracket pair. Do not normalize the same long tail again.
    if (!target && !tail) {
      refTail.lastIndex = open;
      if (!opts?.refs || !refTail.test(src) || refTail.lastIndex !== end+1) return null;
    }
    const last = target ? end+1+target[0].length : tail ? refTail.lastIndex : end+1;
    const match = [src.slice(at,last),src.slice(open+1,end),tail ? tail[1] : undefined];
    if (target) match.groups = target.groups;
    return match;
  }

  function linkToken(src,at,opts,labels) {
    const img = src[at] === '!';
    const match = matchLink(src,at,opts,labels);
    if (!match) return null;
    const direct = !!match.groups;
    const html = (direct ? directLink : reference)(match,src,at,opts);
    if (html === null) return null;
    const name = direct ? (img ? 'img' : 'link') : (img ? 'refImg' : 'refLink');
    return {name,match,html,end:at+match[0].length};
  }

  function completeCaption(raw,opts) {
    const src = '['+raw+']';
    return pairedLabels(src,0,opts).get(0) === src.length-1;
  }

  // Typed image-like text stays literal. For an already written caption
  // respect the same linked-image exception as matchLink, including a
  // literal final slash in the alt text.
  function captionEscapes(text,opts,asMarkdown = false) {
    const hits = new Set(asMarkdown ? [] : literalBrackets(text,{...opts,inLink:true},opts?.refs));
    if (hits.size) text = text.replace(/\[/g,(ch,i) => hits.has(i) ? '\ufffc' : ch);
    pairedLabels(text,0,opts,hits);
    if (asMarkdown && hits.size && text.startsWith('![') &&
        captionEnd('['+text+']',0,false) === text.length+1) hits.clear();
    return hits;
  }

  function isReferencePair(raw) {
    if (!raw.startsWith('[') && !raw.startsWith('![')) return false;
    const match = matchLink(raw,0,null,{});
    return match?.[2] !== undefined && match[0].length === raw.length;
  }

  function linkParts({prefix,angle,plain,quoted,single}) {
    return {prefix:prefix+(angle == null ? '' : '<'),url:angle ?? plain,title:quoted ?? single};
  }
  function directLink(m,src,at,opts) {
    const img = m[0][0] === '!', parts = linkParts(m.groups), url = parts.url;
    let title = parts.title;
    let source = '';
    if (isLiveRich(opts)) {
      let target = m[0].slice(m[1].length+(img ? 3 : 2));
      // A newline inside the destination is consumed by this token, so
      // lineBreak() never gets to put back the following line's indent.
      if (opts.indents && target.includes('\n')) {
        let row = (opts.row || 0) + (m[1].match(/\n/g)?.length || 0);
        target = target.replace(/\n/g,c => c+(opts.indents[++row] || ''));
        if (title?.includes('\n')) title = parseLinkTarget(target)?.title ?? title;
      }
      if (target !== '('+url+')' || (!img && (/^(?:\.\/|file:)/i.test(url) || isBlockedUrl(url)))) {
        source = ' data-mf-link-source="'+escapeHtml(target)+'"';
      }
    }
    if (!img) return link(m[1],url,title,opts,source);
    if (isLiveRich(opts) && /[\[\]]/.test(m[1])) source += ' data-mf-alt-source="'+escapeHtml(m[1])+'"';
    return image(directAlt(m[1]),url,title,opts,null,source);
  }

  function parseLinkTarget(raw) {
    const match = raw && targetAt(raw,0);
    if (!match || match[0] !== raw) return null;
    const {prefix,url,title} = linkParts(match.groups);
    const suffix = raw.slice(prefix.length + url.length);
    return {url,prefix,suffix,title:title || '',target:edited => edited == null ? raw : prefix+edited+suffix};
  }

  function originalLink(el) {
    return parseLinkTarget(el.getAttribute('data-mf-link-source'));
  }

  function link(body, url, title, opts, attrs, emptySource) {
    var content = render(body, Object.assign({}, opts, { inLink: true }));
    if (opts && opts.forPlainText) return content;
    var emptyAttr = '';
    if (isLiveRich(opts) && !content.trim()) {
      var label = emptySource || ('[](' + url + ')');
      emptyAttr = ' data-mf-empty-link="' + escapeHtml(label) + '"';
    }
    const target = opts?.forExport && url.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';
    return '<a class="mf-link" ' + urlAttribute('href',url,opts) +
           target + titleAttr(title) + emptyAttr + (attrs || '') + '>' +
           content + '</a>';
  }

  // Existing direct images display ordinary backslashes literally.
  function directAlt(label) {
    return /\\[\[\]]/.test(label) ? referenceAlt(label) : label;
  }

  function referenceAlt(label) {
    return label.replace(/\\([\\[\]])/g, '$1');
  }

  function reference(m, src, at, opts) {
    var style = m[2] === undefined ? 'shortcut' : (m[2] === '' ? 'collapsed' : 'full');
    var label = style === 'full' ? m[2] : m[1];
    const def = definition(label,opts);
    // Consume both bracket pairs together, even if the first label could
    // resolve on its own or the second pair resembles another inline token.
    if (!def) {
      if (style === 'shortcut') return null;
      const text = escapeHtml(m[0]);
      return isLiveRich(opts) ? '<span data-mf-ref-literal'+literalSpacing(m[0])+'>'+text+'</span>' : text;
    }
    var attrs = opts.forClipboard || opts.forPlainText || opts.forExport ? '' :
      ' data-mf-ref="' + escapeHtml(label) + '" data-mf-ref-style="' + style + '"';
    if (m[0].charAt(0) === '!') {
      // Both \Q and \\Q display as \Q. A full reference stores only
      // its second label, so keep the first spelling for rich edits.
      if (isLiveRich(opts) && style === 'full' && /[\\\[\]]/.test(m[1])) {
        attrs += ' data-mf-ref-original="' + escapeHtml(m[1]) + '"';
      }
      return image(referenceAlt(m[1]), def.url, def.title, opts, attrs);
    }
    var emptyRef = style === 'full' ? '[][' + label + ']' : (style === 'collapsed' ? '[][]' : '[]');
    return link(m[1], def.url, def.title, opts, attrs, emptyRef);
  }

  /* ---------------------------------------------------------------------- *
   * Rules - sticky, so they only ever match at the candidate position.
   * Order is significant: code spans must win over emphasis, images over links.
   * ---------------------------------------------------------------------- */
  var TILDE_OR_CODE = /\\[\\~\x60]|~+|\x60+/g;
  var BACKTICKS = /\x60+/g;
  var PUNCT = /[\p{P}\p{S}]/u;
  var SPACE = /\s/;

  // Index delimiter pairs once. Unmatched runs and code spans never cause
  // rescans of the remaining text, even in a long paragraph full of tildes.
  function nextTicks(src) {
    var runs = new Map(), nextTick = new Map();
    if (src.includes('\x60')) {
      BACKTICKS.lastIndex = 0;
      var ticks = [], tick;
      while ((tick = BACKTICKS.exec(src))) ticks.push(tick);
      for (var k = ticks.length - 1; k >= 0; k--) {
        var length = ticks[k][0].length;
        nextTick.set(ticks[k].index, runs.get(length));
        runs.set(length, ticks[k].index);
      }
    }
    return nextTick;
  }

  function strikeRanges(src) {
    const nextTick = nextTicks(src);
    var opens = [], pairs = new Map(), m;
    TILDE_OR_CODE.lastIndex = 0;
    while ((m = TILDE_OR_CODE.exec(src))) {
      var at = m.index, size = m[0].length, ch = m[0].charAt(0);
      if (ch === '\x60') {
        var closeTick = nextTick.get(at);
        if (closeTick !== undefined) TILDE_OR_CODE.lastIndex = closeTick + size;
        continue;
      }
      if (ch !== '~' || size > 2 || src.charAt(at - 1) === '~') continue;
      var prev = src.charAt(at - 1), next = src.charAt(at + size);
      var prevSpace = !prev || SPACE.test(prev), nextSpace = !next || SPACE.test(next);
      var prevPunct = PUNCT.test(prev), nextPunct = PUNCT.test(next);
      var canClose = !prevSpace && (!prevPunct || nextSpace || nextPunct);
      var canOpen = !nextSpace && (!nextPunct || prevSpace || prevPunct);
      var opener = canClose ? opens[size] : null;
      if (opener != null) {
        pairs.set(opener, { start: opener, end: at + size, size: size });
        for (var n = 1; n <= 2; n++) if (opens[n] >= opener) opens[n] = null;
      } else if (canOpen) {
        opens[size] = at;
      }
    }
    return pairs;
  }

  var EMAIL_LOCAL = "[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+";
  var EMAIL_DOMAIN = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*';
  var ANGLE_LINK = new RegExp('<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\\s<>]*|' + EMAIL_LOCAL + '@' + EMAIL_DOMAIN + ')>', 'y');
  var BARE_LINK = /(?:https?:\/\/|www\.)[^\s<>。！？、，；：〉」』】]+|[A-Za-z0-9._+-]+@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/iy;
  var WEB_DOMAIN = /^[\w-]+(?:\.[\w-]+)+/;
  var URL_TRAIL = /[?!.,:;*_~"'。！？、，；：）》】〉」』”’\]}]/u;

  function autolink(label, href, kind, opts) {
    if (opts && opts.forPlainText) return escapeHtml(label);
    var text = escapeHtml(label);
    var attrs = opts && (opts.forClipboard || opts.forExport) ? '' :
      ' data-mf-autolink="' + kind + '" data-mf-url-text="' + text + '"';
    return '<a class="mf-link' + (kind === 'bare' ? ' mf-bare' : '') + '" href="' +
      escapeHtml(safeUrl(href)) + '" target="_blank" rel="noopener noreferrer"' + attrs + '>' + text + '</a>';
  }

  function bareLink(src, at, opts) {
    if (at && !/[\s*_~(（]/u.test(src.charAt(at - 1))) return null;
    BARE_LINK.lastIndex = at;
    var m = BARE_LINK.exec(src);
    if (!m) return null;
    var label = m[0];
    var scheme = /^(?:https?:\/\/|www\.)/i.exec(label);
    var href;
    if (scheme) {
      var www = /^www\./i.test(label);
      var domain = WEB_DOMAIN.exec(www ? label : label.slice(scheme[0].length));
      if (!domain || domain[0].split('.').slice(-2).some(function (part) { return part.includes('_'); })) return null;
      var depth = 0, unmatched = new Set();
      for (var i = 0; i < label.length; i++) {
        if (label.charAt(i) === '(') depth++;
        if (label.charAt(i) === ')') {
          if (depth) depth--;
          else unmatched.add(i);
        }
      }
      var end = label.length;
      var entity = /&[a-zA-Z0-9]+;$/.exec(label);
      if (entity) end = entity.index;
      while (end) {
        var tail = label.charAt(end - 1);
        if (unmatched.has(end - 1) || URL_TRAIL.test(tail)) end--;
        else break;
      }
      label = label.slice(0, end);
      href = (www ? 'http://' : '') + label;
    } else {
      if (/[-_]$/.test(label)) return null;
      href = 'mailto:' + label;
    }
    return { html: autolink(label, href, 'bare', opts), end: at + label.length };
  }

  // Consume a backslash and its following character together. A literal
  // star just before the closing pair must not become part of that pair.
  function paired(n,marker,fn) {
    const literal = marker.replace(/\*/g,'\\*');
    const re = new RegExp(String.raw`(${literal})(?=\S)((?:[^\\]|\\[\s\S])+?)(?<!\s)\1`,'y');
    return {n,marker,re,fn};
  }

  function strongEm(m,opts) {
    const body = styleBody(m[2],opts,{bold:m[1].slice(1),italic:m[1][0]});
    return styled('bold',styled('italic',body,m[1][0],opts),m[1].slice(1),opts);
  }

  function bold(m,opts) {
    return styled('bold',styleBody(m[2],opts,{bold:m[1]}),m[1],opts);
  }

  function italic(m,opts) {
    return styled('italic',styleBody(m[2],opts,{italic:m[1]}),m[1],opts);
  }

  const PAIRS = {
    '*': [paired('strongEm','***',strongEm), paired('strong','**',bold), paired('em','*',italic)],
    '_': [paired('strongEm','___',strongEm), paired('strongU','__',bold), paired('emU','_',italic)],
    '=': [paired('mark','==',(m,opts) => styled('mark',render(m[2],opts),m[1],opts))]
  };

  function pairedToken(src,at,opts,rules,skipUntil) {
    for (const {n,marker,re,fn} of rules) {
      if (at < skipUntil[marker] || !src.startsWith(marker,at)) continue;
      if (n === 'mark' && opts?.mark === false) continue;
      if ((n === 'emU' || n === 'strongU') && /\w/.test(src.charAt(at-1))) continue;
      re.lastIndex = at;
      const m = re.exec(src);
      if (!m) {
        // A complete opener before non-space searched the entire suffix.
        // A later closer for the same marker would have closed this one
        // too. Escapes cannot span a later opener ending in *, _ or =.
        if (/\S/.test(src.charAt(at+marker.length))) skipUntil[marker] = src.length;
        continue;
      }
      const end = at+m[0].length;
      if (n === 'emU' && /\w/.test(src.charAt(end))) {
        // Earlier openers would all find the same rejected closer. The
        // preceding character can start a new pair with a nonempty body.
        skipUntil[marker] = end-2;
        continue;
      }
      return {html:fn(m,opts),end,name:n,match:m};
    }
    return null;
  }

  const inlineMath = /\$(?!\s)((?:\\.|[^$\\\r\n])+)(?<!\s)\$(?!\d)/y;
  var RULES = [
    { n: 'escape', re: /\\([!-/:-@[-\x60{-~])/y,
      fn: function (m, src, at, opts) {
        var ch = escapeHtml(m[1]);
        return isLiveRich(opts) ? '<span class="mf-escape">' + ch + '</span>' : ch;
      } },

    { n: 'hardbr', re: /\\[ \t]*\n/y, break: true },

    { n: 'entity', re: new RegExp('\u00a0|'+entity.source,'y'),
      // HTML can consume a prefix of an unknown name. Markdown needs a
      // complete reference, including the semicolon and the original case.
      guard: (src,at,[raw],opts) => raw[0]!=='&' || raw[1]==='#' || Object.hasOwn(namedEntities,raw) || opts?.headingAddress,
      fn: function (m, src, at, opts) {
        var raw = m[0];
        if (opts?.forPlainText && !opts.headingAddress && ENTITY_ZW_RE.test(raw)) return escapeHtml(raw);
        if (!isLiveRich(opts)) return raw;
        // A literal non-breaking space has no entity source to reveal.
        // Give it the same editable slot it has when typed or pasted.
        if (raw === '\u00a0') return spaced(raw,raw);
        if (ENTITY_ZW_RE.test(raw)) {
          return '<span class="mf-entity mf-entity-zw" data-mf-entity="' + escapeHtml(raw) + '">' + escapeHtml(raw) + '</span>';
        }
        var cls = ENTITY_SPACE_RE.test(raw) ? 'mf-entity mf-entity-space' : 'mf-entity';
        return '<span class="' + cls + '" data-mf-entity="' + escapeHtml(raw) + '">' + raw + '</span>';
      } },

    { n: 'code', re: /(?<!\x60)(\x60+)(?!\x60)([\s\S]*?)(?<!\x60)\1(?!\x60)/y,
      fn: function (m, src, at, opts) {
        const {value,before,after} = codeBody(m[2]);
        const live = isLiveRich(opts);
        let attrs = live && m[1].length > 1 ?
          ' data-mf-open="'+m[1]+'" data-mf-close="'+m[1]+'"' : '';
        let html;
        if (live && value !== m[2]) {
          // Reuse the soft break span at each folded space. Both sides
          // can then change independently without losing the raw break.
          let row = opts.row || 0;
          const gap = c => c === '\n' ? c+(opts.indents?.[++row] || '') : c;
          const left = gap(before);
          const inner = m[2].slice(before.length,m[2].length-after.length);
          html = prose(inner,opts).replace(/\n/g,c => spaced(gap(c),' '));
          if (before) attrs += ' data-mf-code-before="'+escapeHtml(left)+'" data-mf-code-after="'+escapeHtml(gap(after))+'"';
        } else html = prose(value,opts);
        return '<code class="mf-code"'+attrs+'>'+html+'</code>';
      } },

    { n: 'math', re: inlineMath,
      fn: function (m, src, at, opts) {
        return renderMath(m[1],opts);
      } },

    { n: 'fnref', re: /\[\^([^\]\s]+)\](?!:)/y,
      fn: function (m, src, at, opts) {
        if (opts?.onFootnoteRef) opts.onFootnoteRef(m[1]);
        return renderFootnoteRef(m[1],opts);
      } },

    { n: 'autolink', re: ANGLE_LINK,
      fn: function (m, src, at, opts) {
        if (isBlockedUrl(m[1]) || /^data:/i.test(m[1])) return escapeHtml(m[0]);
        return autolink(m[1], m[1].includes(':') ? m[1] : 'mailto:' + m[1], 'angle', opts);
      } },

    { n: 'br', re: /\n/y, break: true },

    { n: 'emptyHtml', re: /<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>[ \t]*<\/\1[ \t]*>/y,
      guard: function (src, at, m, opts) {
        return isLiveRich(opts) && (!opts || opts.html !== false) && !VOID_HTML.test(m[1]) && !DANGEROUS.test(m[1]);
      },
      fn: function (m) {
        return literalTag(m[0]);
      } },

    { n: 'html', re: htmlToken,
      fn: function (m, src, at, opts, htmlStack) {
        if (opts && opts.html === false) {
          var literal = escapeHtml(m[0]);
          if (opts.forClipboard || opts.forExport || opts.forPlainText) return literal;
          return '<span data-mf-html-source="' + escapeHtml(JSON.stringify(m[0])) + '"'+literalSpacing(m[0])+'>' + literal + '</span>';
        }
        if (opts && opts.forClipboard && m[0].slice(0, 4) === '<!--') return '';
        if (isLiveRich(opts)) {
          if (m[0].slice(0, 4) === '<!--') {
            return renderCommentSpan(m[0]);
          }
          var tm = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)/.exec(m[0]);
          if (tm) {
            var isClose = !!tm[1];
            var tagName = tm[2];
            var tagLower = tagName.toLowerCase();
            var selfClosing = /\/\s*>$/.test(m[0]);
            if (DANGEROUS.test(tagName)) {
              if (opts.sanitize === false) return m[0];
              return literalTag(m[0],true);
            }
            if (VOID_HTML.test(tagName)) {
              if (isClose) return literalTag(m[0]);
              if (tagLower === 'wbr') return literalTag(m[0]);
              if (tagLower === 'br') {
                var afterBr = src.slice(at + m[0].length).replace(/<br\s*\/?>/gi, '').trim();
                if (!afterBr) return literalTag(m[0]);
                return '<br data-mf-raw-br="' + escapeHtml(m[0]) + '">';
              }
              if (tagLower === 'img') return renderRawHtmlImg(m[0], opts);
              return opts.sanitize === false ? m[0] : sanitizeFragment(m[0]);
            }
            if (!PHRASING_HTML.test(tagName) || selfClosing) {
              return literalTag(m[0]);
            }
            if (!isClose) {
              var matchClose = findMatchingCloseTag(src, at + m[0].length, tagName);
              if (!matchClose) {
                return literalTag(m[0]);
              }
              if (htmlStack) htmlStack.push(tagLower);
              if (/^<u>$/i.test(m[0])) return m[0];
              var safeOpen = sanitizeFragment(m[0],opts);
              if (safeOpen.charAt(safeOpen.length - 1) === '>') {
                var closeAttr = matchClose.raw !== ('</' + tagLower + '>')
                  ? ' data-mf-raw-close="' + escapeHtml(matchClose.raw) + '"' : '';
                return safeOpen.slice(0, -1) + ' data-mf-raw-open="' + escapeHtml(m[0]) + '"' + closeAttr + '>';
              }
              return safeOpen;
            } else {
              if (htmlStack) {
                var stackIdx = htmlStack.lastIndexOf(tagLower);
                if (stackIdx < 0) return literalTag(m[0]);
                htmlStack.splice(stackIdx, 1);
              } else {
                var openRe = new RegExp('<' + tagName + '(?:[\\s>])', 'i');
                if (!openRe.test(src.slice(0, at))) {
                  return literalTag(m[0]);
                }
              }
            }
          }
        }
        return sanitizeFragment(m[0],opts);
      } }
  ];

  // Single and double runs between ASCII letters or digits cannot open
  // emphasis here. A triple run can, even inside a word. In an existing
  // underscore style a run as wide as its delimiter can also close it.
  function wordUnderscore(text,at,limit=3) {
    const left = text[at-1] === '_' ? at-2 : at-1;
    const right = text[at+1] === '_' ? at+2 : at+1;
    return right-left-1 < limit && /[A-Za-z0-9]/.test(text.charAt(left)) &&
      /[A-Za-z0-9]/.test(text.charAt(right));
  }

  // The browser can put typing at either edge inside this inline span.
  // Only remember the original run while its underscores are still intact.
  function originalWordRun(el) {
    const raw = el?.dataset?.mfWordRun;
    if (!raw || el.firstElementChild || !/^_+$/.test(raw)) return '';
    const text = el.textContent;
    return text.includes(raw) && text.lastIndexOf('_')-text.indexOf('_')+1 === raw.length ? raw : '';
  }

  function matchUnclosedDelimiter(src, pos, opts) {
    var ch = src.charAt(pos);
    var end = pos + 1;
    if (ch === '*' || ch === '\x60') {
      while (end < src.length && src.charAt(end) === ch) end++;
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">' + escapeHtml(src.slice(pos, end)) + '</span>', end: end };
    }
    if (ch === '_') {
      while (end < src.length && src.charAt(end) === '_') end++;
      var intraword = pos > 0 && /\w/.test(src.charAt(pos - 1)) && end < src.length && /\w/.test(src.charAt(end));
      if (intraword) {
        if (end-pos >= 3 || src[pos-1] === '_') {
          const raw = src.slice(pos,end);
          return {name:'wordRun',html:'<span data-mf-word-run="'+raw+'">'+raw+'</span>',end};
        }
        return { skipTo: end };
      }
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">' + escapeHtml(src.slice(pos, end)) + '</span>', end: end };
    }
    if (ch === '~' && (!opts || opts.strike !== false)) {
      while (end < src.length && src.charAt(end) === '~') end++;
      if (end - pos > 2) return { skipTo: end };
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">' + escapeHtml(src.slice(pos, end)) + '</span>', end: end };
    }
    if (ch === '=' && (!opts || opts.mark !== false)) {
      while (end < src.length && src.charAt(end) === '=') end++;
      if (end - pos < 2) return null;
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">' + escapeHtml(src.slice(pos, end)) + '</span>', end: end };
    }
    if (ch === '$' && (!opts || opts.math !== false)) {
      while (end < src.length && src.charAt(end) === '$') end++;
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">' + escapeHtml(src.slice(pos, end)) + '</span>', end: end };
    }
    if (ch === '<') {
      if (src.slice(pos, pos + 4) === '<!--') {
        return { name: 'rawDelim', html: '<span class="mf-raw-delim">&lt;!--</span>', end: pos + 4 };
      }
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">&lt;</span>', end: pos + 1 };
    }
    if (ch === '[' && (!opts || opts.footnotes !== false) && src.charAt(pos + 1) === '^') {
      return { name: 'rawDelim', html: '<span class="mf-raw-delim">[^</span>', end: pos + 2 };
    }
    return null;
  }

  /** Characters that can begin any construct above, plus bare-URL starts. */
  var SPECIAL = /[\x60\\!\[<~*_=$&\u00a0\n]/g;
  var SPECIAL_LINKS = /https?:\/\/|www\.|(?<![A-Za-z0-9._+-])[A-Za-z0-9._+-]+(?=@)|[\x60\\!\[<~*_=$&\u00a0\n]/gi;

  function spaced(raw,visible) {
    return '<span data-mf-spacing="'+escapeHtml(raw)+'">'+visible+'</span>';
  }

  // Leave the real characters in the DOM. Only the live editor also uses
  // bare U+200B as a transient caret pad.
  function prose(text,opts) {
    return isLiveRich(opts) && /[\u200b\t]|  /.test(text) ? literalText(text) : escapeHtml(text);
  }

  // Preserve explicit spacing. In particular, a run of ordinary spaces
  // must survive Chromium collapsing it on the very next keystroke.
  function literalText(text) {
    return escapeHtml(text).replace(/\u200b+|\u00a0|[ \t]{2,}|\t/g,
      raw => spaced(/^[ \t]/.test(raw) ? ' ' : raw[0],raw));
  }

  // A break owns both the trailing spaces and the next line's hidden
  // indent. Cloning a range brings them along through splits and joins.
  function lineBreak(src,at,end,name,opts) {
    let start = at;
    while (start && /[ \t]/.test(src[start-1])) start--;
    const kind = name === 'hardbr' ? 'slash' : src.endsWith('  ',at) ? 'space' : '';
    let html = kind ? '<br>' : '\n';
    if (isLiveRich(opts)) {
      const raw = src.slice(start,end) + (opts.indents?.[(opts.row || 0)+1] || '');
      if (kind) {
        const normal = kind === 'slash' ? '\\\n' : '  \n';
        const attr = raw === normal ? '' : ' data-mf-spacing="'+escapeHtml(raw)+'"';
        html = '<br data-mf-break="'+kind+'"'+attr+'>';
      } else html = spaced(raw,'\n');
    }
    return {name,start,end,html};
  }

  function tryRules(src, at, opts, htmlStack) {
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      if (opts) {
        if (opts.footnotes === false && r.n === 'fnref') continue;
        if (opts.math === false && r.n === 'math') continue;
        if (opts.inLink && (r.n === 'autolink' || r.n === 'fnref')) continue;
      }
      const rule = r.re;
      rule.lastIndex = at;
      var m = rule.exec(src);
      if (!m || !m[0].length) continue;
      if (r.guard && !r.guard(src, at, m, opts)) continue;
      const end = at + m[0].length;
      if (r.break) return lineBreak(src,at,end,r.n,opts);
      var html = r.fn(m, src, at, opts, htmlStack);
      if (html !== null) return {html,end,name:r.n,match:m};
    }
    return null;
  }

  function render(src, opts, onToken, _htmlStack) {
    src = String(src == null ? '' : src);
    if (!src) return '';
    var out = [];
    var textStart = 0;
    var allowLinks = !opts || (opts.autolink !== false && !opts.inLink);
    var candidates = allowLinks ? SPECIAL_LINKS : SPECIAL;
    let labels,skipUntil;
    var htmlStack = (isLiveRich(opts) && !onToken) ? (_htmlStack || []) : null;
    var strikes;
    var m;
    candidates.lastIndex = 0;
    while ((m = candidates.exec(src)) !== null) {
      var pos = m.index;
      var hit = null;
      if (m[0] === '~' && (!opts || opts.strike !== false)) {
        if (!strikes) strikes = strikeRanges(src);
        var strike = strikes.get(pos);
        if (strike) {
          var delim = '~'.repeat(strike.size);
          const body = styleBody(src.slice(pos+strike.size,strike.end-strike.size),opts,{strike:delim},htmlStack);
          hit = {name:'strike',html:styled('strike',body,delim,opts,!opts?.forClipboard && !opts?.forExport),end:strike.end};
        }
      }
      if (!hit && allowLinks && (m[0].length > 1 || src.charAt(pos + 1) === '@')) hit = bareLink(src, pos, opts);
      if (!hit) {
        const pairs = PAIRS[src.charAt(pos)];
        hit = pairs ? pairedToken(src,pos,opts,pairs,skipUntil ??= {}) : tryRules(src,pos,opts,htmlStack);
      }
      if (!hit && ((m[0] === '[' && !opts?.inLink) || (m[0] === '!' && src[pos+1] === '['))) {
        hit = linkToken(src,pos,opts,labels ??= {});
      }
      if (!hit && !onToken && opts?.noteLinks && !opts.inLink && isLiveRich(opts) && !htmlStack?.length &&
          src.startsWith('[[',pos) && !/[!\[]/.test(src.charAt(pos-1))) {
        // Keep every typed bracket in the editable text. This span only
        // distinguishes an explicit, unescaped example from plain prose.
        const wiki = /^\[\[([^\[\]\r\n|]+)(?:\|[^\[\]\r\n]*)?\]\](?!\])/.exec(src.slice(pos));
        if (wiki && wiki[1].trim() && !wiki[1].includes('#^') &&
            MF.inlineTree?.(wiki[0],{...opts,noteLinks:false,live:false,katex:false}).every(n=>n.type==='text')) {
          hit = {html:'<span class="mf-wiki">'+escapeHtml(wiki[0])+'</span>',end:pos+wiki[0].length};
        }
      }
      if (!hit && isLiveRich(opts) && !onToken) {
        var unclosed = matchUnclosedDelimiter(src, pos, opts);
        if (unclosed && unclosed.skipTo) { candidates.lastIndex = unclosed.skipTo; continue; }
        if (unclosed) hit = unclosed;
      }
      if (!hit) { candidates.lastIndex = pos + m[0].length; continue; }
      var seg = src.slice(textStart, hit.start ?? pos);
      if (opts?.indents) {
        // A nested style or an opaque token may span several physical lines.
        const count = hit.start != null ? 1 : src.slice(pos,hit.end).match(/\n/g)?.length;
        if (count) opts = {...opts,row:(opts.row || 0)+count};
      }
      if (seg) out.push(prose(seg,opts));
      if (onToken) onToken(hit.name || 'bare', pos, hit.end, hit.html,hit.match);
      out.push(hit.html);
      textStart = hit.end;
      candidates.lastIndex = hit.end;
    }
    if (textStart < src.length) {
      // Chromium can remove even a single trailing space when typing on
      // either side. Interior separators need no additional markup.
      const tail = src.slice(textStart);
      if (isLiveRich(opts) && /(?<![ \t]) $/.test(tail)) {
        out.push(prose(tail.slice(0,-1),opts),spaced(' ',' '));
      } else out.push(prose(tail,opts));
    }
    return out.join('');
  }

  function parseAngleLinkTarget(label) {
    var src = '<' + String(label == null ? '' : label) + '>';
    ANGLE_LINK.lastIndex = 0;
    var m = ANGLE_LINK.exec(src);
    if (!m || m[0].length !== src.length) return null;
    if (isBlockedUrl(m[1]) || /^data:/i.test(m[1])) return null;
    return m[1].includes(':') ? m[1] : 'mailto:' + m[1];
  }

  function parseBareLinkTarget(label) {
    var src = String(label == null ? '' : label);
    if (!src) return null;
    var hit = bareLink(src, 0, {});
    if (!hit || hit.end !== src.length) return null;
    var scheme = /^(?:https?:\/\/|www\.)/i.exec(src);
    if (scheme) return (/^www\./i.test(src) ? 'http://' : '') + src;
    return 'mailto:' + src;
  }

  var HTML_TAG = /<!--[\s\S]*?-->|<\/?[a-z][\w-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;

  // Stable section addresses historically read only the basic HTML escapes.
  // A richer display must not silently retarget a link to a namesake.
  function addressEntities(text) {
    return text.replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (whole,value) => {
      if (value[0] !== '#') return namedEntities[whole.toLowerCase()];
      return codePoint(value[1].toLowerCase()==='x' ? parseInt(value.slice(2),16) : Number(value.slice(1)));
    });
  }

  function htmlToText(html,opts) {
    const text = html.replace(HTML_TAG, function (tag) {
      if (/^<br[\s/>]/i.test(tag)) return '\n';
      if (/^<img[\s/>]/i.test(tag)) {
        var alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
        return alt ? (alt[1] || alt[2] || alt[3] || '') : '';
      }
      return '';
    });
    return opts?.headingAddress ? addressEntities(text) : text.replace(textEntities,decodeEntity);
  }

  function inlineText(src, opts) {
    if (!/[\x60\\!\[<~*=$&\n]/.test(src)) {
      let at = src.indexOf('_');
      while (at >= 0 && wordUnderscore(src,at)) at = src.indexOf('_',at+1);
      if (at < 0) return src;
    }
    // Use the rendering grammar with literal math, then decode the output once.
    return htmlToText(MF.inline.render(src, opts),opts);
  }

  MF.inline = {
    plainText:inlineText, htmlToText, literalText,
    captionLink:'a.mf-link:not([data-mf-raw-open],[data-mf-autolink])',
    definition, setReference, literalBrackets, referenceId, referenceAlt, directAlt, completeCaption, captionEscapes, isReferencePair, linkParts, parseLinkTarget, wordUnderscore, originalWordRun,
    formats, byTag, isLiveRich, typeset, renderMath, renderImage:image, renderFootnoteRef, isWrapper, styleKinds, codeBody, codeMarkers, graphemes, graphemeStep, cutEdge, commentMeta,
    render: render, escapeHtml: escapeHtml, safeUrl: safeUrl, assetName, managedImage, resolveUrl, urlAttribute, sourceUrl, refreshUrls, resource, originalLink,
    sanitizeAttrs: sanitizeAttrs, mapSrcset, strikeRanges: strikeRanges, renderCommentSpan: renderCommentSpan,
    renderRawHtmlImg: renderRawHtmlImg, findMatchingCloseTag: findMatchingCloseTag,
    PHRASING_HTML: PHRASING_HTML, DANGEROUS: DANGEROUS, VOID_HTML: VOID_HTML,
    ENTITY_EXACT_RE: ENTITY_EXACT_RE, ENTITY_SPACE_RE: ENTITY_SPACE_RE, ENTITY_ZW_RE: ENTITY_ZW_RE, decodeEntity: decodeEntity,
    parseAngleLinkTarget: parseAngleLinkTarget, parseBareLinkTarget: parseBareLinkTarget
  };
  MF.sanitizeFragment = sanitizeFragment;
  MF.renderInline = render;
  MF.escapeHtml = escapeHtml;

})(typeof window !== 'undefined' ? window : globalThis);
