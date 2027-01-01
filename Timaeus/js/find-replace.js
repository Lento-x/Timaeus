/*!
 * MarkFlow - Find & Replace Engine
 * ---------------------------------------------------------------------------
 * Dedicated, IME-safe, zero-focus-theft Find & Replace controller:
 * - Uses the CSS Custom Highlight API (::highlight(mf-find-match) and
 *   ::highlight(mf-find-active)) so searching never mutates DOM nodes and
 *   never calls window.getSelection() — keeping input focus & CJK IME intact.
 * - Supports case-sensitive (Aa), whole-word (Ab), and regular expression (.*)
 *   matching with capture-group expansion ($1, $&, $<name>, etc.).
 * - Converges virtualized scrolling directly to the exact matched line inside
 *   prose, headings, lists, tables, code blocks, frontmatter, and source mode.
 * - Supports single-match replacement (advancing past the replacement without
 *   infinite loops) and batched full-document replacement with atomic Undo.
 */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});
  if (typeof module !== 'undefined' && module.exports) require('./work.js');

  var LIVE_SKIP = '.mf-code-bar, .mf-table-tools, .mf-delimiter, .mf-quote-marker, .mf-fn-back, .mf-comment-toggle, .katex, .mf-math-inline, script, style';
  var SYNC_BLOCK_LIMIT = 2500;
  const CHUNK_BLOCKS = 512;
  const CHUNK_CHARS = 65536;
  const CHUNK_HITS = 2048;
  const REGEX_TASK_CHARS = 2048;

  function isSameDocument(doc, docId, epoch) {
    return doc.getDocId() === docId && doc.getPartitionEpoch() === epoch;
  }

  function matchBlockIndex(doc, match) {
    if (match.blockId == null) return -1;
    var idx = doc.indexOfId(match.blockId);
    var block = doc.getBlock(idx);
    return block && block.id === match.blockId ? idx : -1;
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isAsciiWord(ch) {
    return /^[A-Za-z0-9_]$/.test(ch);
  }

  /** Compile a search query + options into a reusable matcher descriptor. */
  function compileMatcher(query, opts) {
    opts = opts || {};
    var q = query == null ? '' : String(query);
    if (!q) return { empty: true };
    var cs = !!opts.caseSensitive;
    var word = !!opts.wholeWord;
    var isRegex = !!opts.regex;
    // Unicode matching consumes both halves of a supplementary character.
    // Offsets remain UTF-16 indices, as used by the document and DOM.
    var flags = cs ? 'gu' : 'giu';
    var pattern = isRegex ? q : escapeRegex(q);
    if (word) {
      if (isRegex) {
        pattern = '\\b(?:' + pattern + ')\\b';
      } else {
        var pre = isAsciiWord(q.charAt(0)) ? '\\b' : '';
        var post = isAsciiWord(q.charAt(q.length - 1)) ? '\\b' : '';
        pattern = pre + pattern + post;
      }
    }
    try {
      var re = new RegExp(pattern, flags);
      // V8 can defer compiling a large pattern until the first exec for
      // each string representation. Check both before publishing any hits.
      if (pattern.length > 4096) {
        re.exec('');
        re.exec('文');
        re.lastIndex = 0;
      }
      return {
        empty: false,
        error: null,
        query: q,
        source: pattern,
        flags: flags,
        regex: re,
        isRegex: isRegex,
        caseSensitive: cs,
        wholeWord: word
      };
    } catch (err) {
      return { empty: false, isRegex, error: (err && err.message) || 'Invalid regex' };
    }
  }

  // Consume at most one batch. lastIndex lives only inside this call; a
  // highlight pass is free to reuse the same expression between batches.
  function scanPart(input,re,start,end,base,visit) {
    re.lastIndex = start;
    let budget = CHUNK_HITS, m;
    while ((m = re.exec(input)) && m.index < end) {
      if (m[0]) visit(m,base+m.index);
      // Unicode mode can otherwise step back onto the same empty match.
      else re.lastIndex += input.codePointAt(re.lastIndex) > 0xffff ? 2 : 1;
      if (re.lastIndex >= end || !--budget) return re.lastIndex;
    }
    return end;
  }

  // Each hit, including one of zero width, advances by at least one UTF-16
  // unit. A short block therefore needs no iterator or resumable state.
  function visitMatches(text,matcher,visit) {
    if (text.length > CHUNK_HITS) return matchSteps(text,matcher,visit);
    scanPart(text,matcher.regex,0,text.length,0,visit);
    matcher.regex.lastIndex = 0;
  }

  // A literal owns matches starting in its window. Look past the edge for
  // the rest of the literal and the two neighbours needed by \b. A hit that
  // crosses the edge advances the next window past its *end*, as /g does.
  // Regexes always see the complete block, including lookarounds and anchors.
  function* matchSteps(text, matcher, visit) {
    const re = matcher.regex, length = text.length;
    const width = matcher.isRegex ? length : Math.max(CHUNK_CHARS,matcher.query.length);
    let from = 0;
    while (from < length) {
      const end = Math.min(length,from+width);
      const base = Math.max(0,from-2);
      const input = !base && end === length ? text : text.slice(base,end+matcher.query.length+2);
      let next = from;
      do {
        next = base+scanPart(input,re,next-base,end-base,base,visit);
        if (next < end) yield next/length;
      } while (next < end);
      if (next >= length) break;
      from = text.codePointAt(next-1) > 0xffff ? next+1 : next;
      yield from/length;
    }
    re.lastIndex = 0;
  }

  /** Find all non-empty matches of a compiled matcher inside a string. */
  function findInText(text, matcher) {
    var out = [];
    if (!text || !matcher || matcher.empty || matcher.error || !matcher.regex) return out;
    const steps = visitMatches(text,matcher,(m,offset) => {
      out.push({ offset, length:m[0].length, text:m[0], occurrence:out.length });
    });
    if (steps) MF.work.finish(steps);
    return out;
  }

  /** Expand JS regex replacement tokens ($&, $`, $', $$, $n, $<name>) against a match. */
  function expandRegexTemplate(rawText, matchObj, template) {
    var full = matchObj[0];
    var start = matchObj.index;
    var groups = matchObj.groups || null;
    // Without named groups, $<...> is ordinary text. Tokens nested in it
    // (for example $<id-$1>) must still be expanded by the normal rules.
    const tokens = groups ? /\$([$&`']|\d{1,2}|<[^>]*>)/g : /\$([$&`']|\d{1,2})/g;
    return String(template).replace(tokens, function (token, key) {
      if (key === '$') return '$';
      if (key === '&') return full;
      if (key === '`') return rawText.slice(0, start);
      if (key === "'") return rawText.slice(start + full.length);
      if (key.charAt(0) === '<' && key.charAt(key.length - 1) === '>') {
        var name = key.slice(1, -1);
        return groups[name] !== undefined ? groups[name] : '';
      }
      var num = parseInt(key, 10);
      if (num >= 1 && num < matchObj.length) return matchObj[num] !== undefined ? matchObj[num] : '';
      if (key.length === 2) {
        var single = parseInt(key.charAt(0), 10);
        if (single >= 1 && single < matchObj.length) {
          return (matchObj[single] !== undefined ? matchObj[single] : '') + key.charAt(1);
        }
      }
      return token;
    });
  }

  /** Recheck the original context before expanding captures. A stale hit
   * must never fall back to a match against just the selected substring. */
  function exactMatch(rawText,match,exact) {
    exact.lastIndex = match.offset;
    const found = exact.exec(rawText);
    if (!found || found.index !== match.offset || !match.length ||
        found[0].length !== match.length || found[0] !== match.text) return null;
    return found;
  }

  function expandReplacement(rawText, match, replacement, matcher) {
    const found = exactMatch(rawText,match,new RegExp(matcher.source,matcher.flags.replace('g','y')));
    if (!found) return null;
    const rep = String(replacement ?? '');
    return matcher.isRegex ? expandRegexTemplate(rawText,found,rep) : rep;
  }

  /** Replace all non-empty matches in rawText and return { text, count }. */
  function replaceAllInText(rawText, replacement, matcher) {
    const result = prepareReplacement(rawText,replacement,matcher);
    return result.next ? MF.work.finish(result) : result;
  }

  function prepareReplacement(rawText, replacement, matcher, known, report) {
    if (!rawText || !matcher || matcher.empty || matcher.error || !matcher.regex) {
      return { text: rawText, count: 0 };
    }
    var rep = replacement == null ? '' : String(replacement);
    var out = '';
    var lastEnd = 0;
    var count = 0, changed = 0;
    function write(m,offset) {
      const value = matcher.isRegex ? expandRegexTemplate(rawText, m, rep) : rep;
      // Leave identical hits in the source slice. An entirely unchanged
      // paragraph can be returned by identity, without building a copy.
      if (value !== m[0]) {
        out += rawText.slice(lastEnd, offset);
        out += value;
        lastEnd = offset + m[0].length;
        changed++;
      }
      count++;
    }
    function* replay() {
      // The worker already scanned the gaps between matches. Recheck only
      // the reviewed positions, against the full block, to recover captures.
      const exact = new RegExp(matcher.source,matcher.flags.replace('g','y'));
      for (const hit of known) {
        const m = exactMatch(rawText,hit,exact);
        if (!m) throw new Error('Search result changed before replacement');
        write(m,hit.offset);
        if (count % CHUNK_HITS === 0) yield count/known.length;
      }
    }
    function result() {
      if (report) report.total += count;
      if (!changed) return { text:rawText,count };
      out += rawText.slice(lastEnd);
      if (report && out !== rawText) report.changed += changed;
      return { text:out,count };
    }
    const steps = known ? replay() : visitMatches(rawText,matcher,write);
    if (!steps) return result();
    return (function* () { yield* steps; return result(); })();
  }

  /** Binary search for the first match at or after { idx, offset }, wrapping to 0. */
  function pickInitialMatch(matches, anchor) {
    if (!matches || !matches.length) return -1;
    if (!anchor || anchor.idx == null) return 0;
    var targetIdx = anchor.idx;
    var targetOff = anchor.offset || 0;
    var lo = 0, hi = matches.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      var m = matches[mid];
      if (m.idx < targetIdx || (m.idx === targetIdx && m.offset < targetOff)) lo = mid + 1;
      else hi = mid;
    }
    return lo < matches.length ? lo : 0;
  }

  // Bind only objects produced by the inline grammar, in this run's own
  // element. A missing object must never move its neighbour into its slot.
  const objects = {
    link:'a.mf-link:not([data-mf-autolink])',
    img:'img.mf-img:not([data-mf-raw-html])',
    math:'.katex,.mf-math-inline'
  };
  function mapInlineHits(run,element,opts) {
    const spans = MF.inlineSourceSpans(run.src,opts);
    for (const [kind,selector] of Object.entries(objects)) {
      const targets = spans.filter(span => span.kind === kind);
      if (!targets.length) continue;
      const nodes = element.querySelectorAll(selector);
      if (nodes.length === targets.length) targets.forEach((span,i) => { span.element = nodes[i]; });
    }
    let index = 0, text;
    return match => {
      const start = run.toInline(match.offset), end = run.toInline(match.offset+match.length);
      if (start == null || end == null) return;
      while (index < spans.length && spans[index].end <= start) index++;
      const part = spans[index];
      if (!part || start < part.start || end > part.end) return;
      if (part.kind !== 'text') return part.element && {match,element:part.element};
      const at = (run.commentPrefix || 0) + part.visible + start - part.start;
      text ??= {nodes:MF.editContent.selectionTextNodes(element)};
      const range = rangeFromSpan(text,at,at + end-start);
      if (range && range.toString() === match.text) return {match,range};
    };
  }

  // Runs and find results are both ordered by source offset. Materialize a
  // paragraph's inline map only if this query actually hits that paragraph.
  function proseHits(block,raw,matches,view,opts) {
    const {runs} = MF.containers.inlineMap(block,MF.blockSyntax.body(raw),opts);
    const elements = MF.editContent.proseElements(view,true);
    if (elements.length !== runs.length) return matches.map(match=>({match,element:view}));
    let index = 0, resolve;
    return matches.map(match => {
      while (index < runs.length && (!runs[index] || runs[index].end <= match.offset)) {
        index++;
        resolve = null;
      }
      const run = runs[index];
      const inside = run && run.at <= match.offset && match.offset+match.length <= run.end;
      if (inside) {
        resolve ??= mapInlineHits(run,elements[index],opts);
        const hit = resolve(match);
        if (hit) return hit;
      }
      return {match,element:inside ? elements[index] : view};
    });
  }

  /** Collect searchable text nodes inside a DOM subtree. */
  function collectTextMap(root, skipSelector) {
    var nodes = [], text = '';
    if (!root) return { text: text, nodes: nodes };
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue) continue;
      if (skipSelector) {
        var p = node.parentElement;
        if (p && p.closest(skipSelector)) continue;
      }
      var start = text.length;
      text += node.nodeValue;
      nodes.push({ node: node, start: start, end: text.length });
    }
    return { text: text, nodes: nodes };
  }

  /** Build a DOM Range from character offsets [start, end) inside a text map. */
  function rangeFromSpan(map, start, end) {
    if (!map || !map.nodes.length || end <= start) return null;
    var nodes = map.nodes;
    var lo = 0, hi = nodes.length - 1, si = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (nodes[mid].end <= start) lo = mid + 1;
      else if (nodes[mid].start > start) hi = mid - 1;
      else { si = mid; break; }
    }
    if (si < 0) return null;
    var ei = si;
    while (ei < nodes.length && nodes[ei].end < end) ei++;
    if (ei >= nodes.length) {
      ei = nodes.length - 1;
      end = nodes[ei].end;
    }
    try {
      var r = document.createRange();
      r.setStart(nodes[si].node, Math.max(0, start - nodes[si].start));
      r.setEnd(nodes[ei].node, Math.max(0, end - nodes[ei].start));
      return r;
    } catch (_) {
      return null;
    }
  }

  // A long plain paragraph can contain more hits than can be passed to a
  // Highlight constructor. Each hit has the same offset in the source and in
  // these text nodes. Find the lines in view by their actual layout, keeping
  // the active range even before gotoMatch has scrolled it into view.
  function paragraphWindow(el,block,raw,hits,scroller) {
    if (!scroller || block.type !== 'paragraph' || hits.length < CHUNK_HITS) return;
    const p = el.querySelector('.mf-view > .mf-p');
    if (!p || p.childElementCount) return;
    const map = collectTextMap(p);
    const lastHit = hits[hits.length-1];
    if (!raw.startsWith(map.text) || !/^(?:\r\n|\r|\n)?$/.test(raw.slice(map.text.length)) ||
        lastHit.offset+lastHit.length > map.text.length) return;
    const resolve = match => ({match,range:rangeFromSpan(map,match.offset,match.offset+match.length)});
    function boundary(y,edge) {
      let lo = 0, hi = hits.length;
      while (lo < hi) {
        const mid = (lo+hi) >> 1;
        const rect = resolve(hits[mid]).range.getBoundingClientRect();
        if (rect[edge] < y) lo = mid+1;
        else hi = mid;
      }
      return lo;
    }
    let from, to, visible;
    return active => {
      const {top,bottom} = scroller.getBoundingClientRect();
      const first = boundary(top,'bottom'), last = boundary(bottom,'top');
      if (from == null || first < from || last > to) {
        from = Math.max(0,first-64);
        to = Math.min(hits.length,last+64);
        visible = hits.slice(from,to).map(resolve);
      }
      if (active && (active.occurrence < from || active.occurrence >= to)) return visible.concat(resolve(active));
      return visible;
    };
  }

  // Fields expose the body, with LF line breaks and sometimes less code
  // indentation. Project both endpoints from the original lines. Neither
  // a hidden fence nor a stale field may borrow the next visible hit.
  function fieldRanges(raw,map,start,dedent = false) {
    const source = new MF.LineIndex(raw), visible = new MF.LineIndex(map.text);
    const first = source.position(start).line;
    function position(offset) {
      if (offset < start) return null;
      const {line} = source.position(offset), row = line-first;
      if (row < 0 || row >= visible.count) return null;
      const begin = row ? source.lineStart(line) : start;
      const at = visible.lineStart(row), length = visible.lineEnd(row)-at;
      const body = dedent ? source.lineEnd(line)-length : begin;
      if (body < begin || offset < body || offset > body+length ||
          (body > begin && /\S/.test(raw.slice(begin,body)))) return null;
      return at+offset-body;
    }
    return hit => {
      const a = position(hit.offset), b = position(hit.offset+hit.length);
      if (a == null || b == null || b <= a || map.text.slice(a,b) !== hit.text.replace(/\r\n/g,'\n')) return null;
      return rangeFromSpan(map,a,b);
    };
  }

  /** Resolve all matches inside one mounted block to DOM Ranges and/or fallback elements. */
  function resolveBlockMatches(el, block, rawSrc, blockMatches, matcher, getRenderOpts) {
    var results = [];
    if (!el || !block || !blockMatches || !blockMatches.length) {
      return results;
    }

    var view = el.querySelector('.mf-view');
    const fromSource = () => proseHits(block,rawSrc,blockMatches,view,{...getRenderOpts?.(),katex:false});

    // Code blocks in live mode (supports both read view .mf-pre code & live .mf-code-mirror code)
    if (block.type === 'code') {
      var isMermaid = block.lang === 'mermaid';
      var codeEl = el.querySelector('.mf-code-mirror code') || (!isMermaid ? el.querySelector('.mf-pre code') : null);
      if (isMermaid && !el.querySelector('.mf-code-mirror code')) {
        var mmdEl = el.querySelector('.mf-mermaid') || view || el;
        for (var mm = 0; mm < blockMatches.length; mm++) {
          results.push({ match: blockMatches[mm], range: null, element: mmdEl });
        }
        return results;
      }
      var codeMap = collectTextMap(codeEl, null);
      var bodyStart = block.indented ? 0 : rawSrc.indexOf('\n')+1;
      const range = fieldRanges(rawSrc,codeMap,bodyStart,true);
      var langBadge = el.querySelector('.mf-code-lang') || el.querySelector('.mf-code-wrap') || el;
      for (var c = 0; c < blockMatches.length; c++) {
        var cm = blockMatches[c];
        if (!block.indented && cm.offset < bodyStart) {
          results.push({ match: cm, range: null, element: langBadge });
          continue;
        }
        var cRange = range(cm);
        results.push({ match: cm, range: cRange, element: cRange ? null : (codeEl || el) });
      }
      return results;
    }

    // 3. Math blocks in live mode
    if (block.type === 'math') {
      var mathRaw = el.querySelector('.mf-math-raw');
      if (!mathRaw && view?.querySelector('p.mf-p')) return fromSource();
      if (mathRaw) {
        var mrMap = collectTextMap(mathRaw, null);
        const {open} = MF.blockSyntax.parseMathRaw(MF.blockSyntax.rawBody(rawSrc));
        const range = fieldRanges(rawSrc,mrMap,MF.blockSyntax.sourceSliceOffset(rawSrc,open.length));
        for (var mr = 0; mr < blockMatches.length; mr++) {
          var mrRange = range(blockMatches[mr]);
          results.push({ match: blockMatches[mr], range: mrRange, element: mrRange ? null : mathRaw });
        }
      } else {
        var mathEl = el.querySelector('.mf-math-block') || view || el;
        for (var mb = 0; mb < blockMatches.length; mb++) {
          results.push({ match: blockMatches[mb], range: null, element: mathEl });
        }
      }
      return results;
    }

    // 4. Frontmatter blocks in live mode
    if (block.type === 'frontmatter') {
      var fmPre = el.querySelector('.mf-frontmatter pre') || el.querySelector('.mf-frontmatter-raw');
      var fmDetails = el.querySelector('.mf-frontmatter');
      var fmMap = collectTextMap(fmPre, null);
      var fmOpen = !fmDetails || fmDetails.open;
      const start = fmDetails ? rawSrc.match(/^---\s*/)?.[0].length || 0 : 0;
      const range = fmOpen && fieldRanges(rawSrc,fmMap,start);
      for (var fm = 0; fm < blockMatches.length; fm++) {
        var fmRange = fmOpen ? range(blockMatches[fm]) : null;
        results.push({ match: blockMatches[fm], range: fmRange, element: fmRange ? null : (fmDetails || fmPre || el) });
      }
      return results;
    }

    // Hidden text is located by its occurrence in the manuscript, never
    // by comparing URLs, TeX strings or the number of visible hits.
    if (block.type === 'refdef') {
      const element = view?.querySelector('.mf-refdef') || view || el;
      return blockMatches.map(match => ({match,element}));
    }
    if (view?.querySelector('a.mf-link,img.mf-img,.katex,.mf-math-inline')) return fromSource();

    const map = collectTextMap(view,LIVE_SKIP);
    // A worker search has already resolved the raw offsets. Do not repeat a
    // potentially long, unsuccessful regex scan when painting plain text.
    if (matcher.deferred && map.text !== rawSrc) {
      if (view?.querySelector('.mf-p,.mf-h,td,th')) return fromSource();
      return blockMatches.map(match=>({match,element:view||el}));
    }
    const visible = map.text === rawSrc ? blockMatches : findInText(map.text,matcher);
    if (visible.length !== blockMatches.length && view?.querySelector('.mf-p,.mf-h,td,th')) return fromSource();
    for (const [i,match] of blockMatches.entries()) {
      const hit = visible[i];
      const range = hit && rangeFromSpan(map,hit.offset,hit.offset+hit.length);
      results.push({match,range,element:range ? null : view || el});
    }
    return results;
  }

  /* ====================================================================== *
   * FindReplace Controller
   * ====================================================================== */
  function stopSearch(finder) {
    finder._search?.stop?.();
    return ++finder._token;
  }

  // A single exec cannot yield. Quantified regexes on longer blocks may
  // need an interruptible task, even when the result is empty. Keep at most
  // one worker and one pending block, only for the life of this query.
  async function resumeSearch(search,steps,step,current,progress,finish,failed) {
    let worker, reply;
    search.stop = () => {
      worker?.terminate();
      worker = null;
      reply?.(null);
      reply = null;
    };
    function* localSteps() {
      while (!step.done && !step.value?.text) {
        yield;
        step = steps.next();
      }
    }
    try {
      while (current()) {
        if (step.done) return finish();
        if (!step.value?.text) {
          await MF.work.inSlices(localSteps(),current,progress);
          continue;
        }
        progress();
        let spans;
        try {
          worker ??= new global.Worker(new URL('js/find-regex-worker.js',global.location.href));
          spans = await new Promise((resolve,reject) => {
            reply = resolve;
            worker.onmessage = e => resolve(e.data);
            worker.onerror = worker.onmessageerror = reject;
            const {source,flags} = search.matcher;
            worker.postMessage({text:step.value.text,source,flags});
          });
        } catch {
          if (current()) failed();
          return;
        }
        if (!spans || !current()) return;
        step = steps.next(spans);
      }
    } finally {
      search.stop();
      delete search.stop;
    }
  }

  function FindReplace(host) {
    this.doc = host.doc;
    this.viewport = host.viewport;
    this.editor = host.editor;
    this.ui = host.ui || {};
    this.dom = this.ui.dom || {};
    this.matches = [];
    this.byBlock = new Map();
    this.matchPos = -1;
    this.caseSensitive = false;
    this.wholeWord = false;
    this.useRegex = false;
    this.matcher = { empty: true };
    this.done = true;
    this.composing = false;
    this.activeTarget = null;
    this._token = 0;
    this._debounceT = null;
    this._editRefindT = null;
    this._suppressEditRefind = false;
    this._search = null;
    this.replacement = null;
    this._activeEl = null;
    this._highlightCache = new WeakMap();
    this._supportsHighlight = !!(global.CSS && global.CSS.highlights && typeof global.Highlight === 'function');
  }

  FindReplace.prototype.bind = function () {
    var self = this;
    var d = this.dom;
    var bar = d.findbar;
    var inp = d.findInput;
    var rep = d.replaceInput;
    if (!bar || !inp) return;

    // Re-apply the same visibility rule after wrapping or shrinking the
    // reading area. Never pull a reader back after they left the search.
    const scroller = this.viewport?.getScroller?.();
    if (scroller && d.findGuide && global.matchMedia) {
      this.contrast = global.matchMedia('(forced-colors:active)');
      this.contrast.addEventListener('change', () => self.syncGuide());
      scroller.addEventListener('scroll', e => {
        if (e.target !== scroller && self.contrast.matches) self.syncGuide();
      }, true);
    }
    if (scroller && global.ResizeObserver) new ResizeObserver(() => {
      const hit = self.matches[self.matchPos];
      if (!hit || !bar.contains(document.activeElement)) return;
      requestAnimationFrame(() => {
        if (!bar.contains(document.activeElement) || hit !== self.matches[self.matchPos] ||
            !currentQuery(self) || self._search.keepPosition) return;
        const pane = self.editor?.source?.();
        if (pane) pane.highlight(self,true);
        else if (self.activeTarget?.match === hit) self.scrollTargetIntoView(self.activeTarget);
      });
    }).observe(scroller);

    // Keep text input focus when clicking findbar action buttons (prev/next/options/replace)
    bar.addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) e.preventDefault();
    });

    bar.addEventListener('focusout', e => {
      if (!e.relatedTarget && e.target.disabled && self.isOpen()) {
        const field = rep && d.replaceRow?.contains(e.target) ? rep : inp;
        field.focus({preventScroll:true});
      }
    });

    inp.addEventListener('compositionstart', function () {
      self.composing = true;
      stopSearch(self);
      clearTimeout(self._debounceT);
    });
    inp.addEventListener('compositionend', function () {
      self.composing = false;
      self.scheduleFind(0);
    });
    function flushPendingFind() {
      if (!self._debounceT) return false;
      clearTimeout(self._debounceT);
      self._debounceT = null;
      self.runFind(inp.value, { jump: true });
      return true;
    }
    function handleCommonKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); self.close(); return true; }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        var k = (e.key || '').toLowerCase();
        if (k === 'c') { e.preventDefault(); self.toggleCase(); return true; }
        if (k === 'w') { e.preventDefault(); self.toggleWord(); return true; }
        if (k === 'r') { e.preventDefault(); self.toggleRegex(); return true; }
      }
      return false;
    }

    inp.addEventListener('input', function () {
      if (self.composing) return;
      self.scheduleFind(110);
    });
    inp.addEventListener('keydown', function (e) {
      if (e.isComposing || self.composing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (flushPendingFind()) return;
        if (e.shiftKey) self.findPrev();
        else self.findNext();
      } else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && rep && self.isReplaceOpen()) {
        e.preventDefault();
        flushPendingFind();
        rep.focus();
        rep.select();
      } else {
        handleCommonKey(e);
      }
    });

    if (rep) {
      rep.addEventListener('compositionstart', function () { self.composing = true; });
      rep.addEventListener('compositionend', function () { self.composing = false; });
      rep.addEventListener('keydown', function (e) {
        if (e.isComposing || self.composing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          if (e.ctrlKey || e.metaKey) self.reviewAll();
          else self.replaceOne();
        } else if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          inp.focus();
          inp.select();
        } else {
          handleCommonKey(e);
        }
      });
    }
  };

  FindReplace.prototype.isOpen = function () {
    return !!(this.dom.findbar && !this.dom.findbar.classList.contains('hidden'));
  };

  FindReplace.prototype.isReplaceOpen = function () {
    return !!(this.dom.replaceRow && !this.dom.replaceRow.classList.contains('hidden'));
  };

  FindReplace.prototype.scheduleFind = function (delay) {
    var self = this;
    clearTimeout(this._debounceT);
    if (!this.dom.findInput) return;
    stopSearch(this);
    this.ui.describeMatch?.(null);
    var q = this.dom.findInput.value;
    if (!delay) {
      this._debounceT = null;
      this.runFind(q, { jump: true });
      return;
    }
    if (this.matches.length) {
      this.matches = [];
      this.byBlock = new Map();
      this.matchPos = -1;
      this.clearHighlights();
      this.updateUI(false);
    }
    this._debounceT = setTimeout(function () {
      self._debounceT = null;
      if (!self.composing) self.runFind(self.dom.findInput.value, { jump: true });
    }, delay);
  };

  FindReplace.prototype.onDocumentEdit = function () {
    stopSearch(this);
    if (this._suppressEditRefind || !this.isOpen() || this.composing) return;
    this.ui.describeMatch?.(null);
    var self = this;
    clearTimeout(this._editRefindT);
    this._editRefindT = setTimeout(function () {
      if (!self.isOpen() || !self.dom.findInput || self.composing) return;
      self.runFind(self.dom.findInput.value, { jump: false });
    }, 180);
  };

  FindReplace.prototype.onDocumentReset = function () {
    this.setReplacement(null);
    clearTimeout(this._debounceT);
    clearTimeout(this._editRefindT);
    this._debounceT = null;
    stopSearch(this);
    this._search = null;
    this._highlightCache = new WeakMap();
    this.matches = [];
    this.byBlock = new Map();
    this.matchPos = -1;
    this.done = true;
    this.clearHighlights();
  };

  FindReplace.prototype.open = function (withReplace) {
    var d = this.dom, editor = this.editor;
    if (!d.findbar || !d.findInput) return;
    const seed = global.getSelection()?.toString();
    if (!this.isOpen() && this.ui.beginSearch) {
      this.origin = this.ui.beginSearch();
      if (this.origin === false) return;
    } else if (editor && editor.isEditing() && !editor.commit()) return;
    if (this.ui.prepareOpen) this.ui.prepareOpen();
    d.findbar.classList.remove('hidden');
    this.setReplaceRowVisible(!!withReplace || !!this.replacement);

    // Seed search box from non-multiline editor selection when opening from the document
    var active = document.activeElement;
    var fromBar = active === d.findInput || active === d.replaceInput;
    if (!fromBar) {
      if (seed?.trim() && !seed.includes('\n') && seed.length <= 200) d.findInput.value = seed;
    }

    if (withReplace && d.replaceInput && d.findInput.value) {
      d.replaceInput.focus();
      d.replaceInput.select();
    } else {
      d.findInput.focus();
      d.findInput.select();
    }
    if (d.findInput.value) this.runFind(d.findInput.value, { jump: true });
    else {
      this.matches = [];
      this.byBlock = new Map();
      this.matchPos = -1;
      this.clearHighlights();
      this.updateUI(true);
    }
  };

  FindReplace.prototype.setReplaceRowVisible = function (visible) {
    var d = this.dom;
    if (!d.replaceRow) return;
    d.replaceRow.classList.toggle('hidden', !visible);
    d.btnFindExpand?.setAttribute('aria-expanded',String(visible));
    this.ui.updateChrome?.();
  };

  FindReplace.prototype.toggleReplaceRow = function () {
    const expand = !this.isReplaceOpen();
    this.setReplaceRowVisible(expand);
    const field = expand ? this.dom.replaceInput : this.dom.findInput;
    field.focus();
    field.select();
  };

  function toggleOption(finder,option,button) {
    const active = finder[option] = !finder[option];
    button?.classList.toggle('active',active);
    button?.setAttribute('aria-pressed',String(active));
    const query = finder.dom.findInput?.value;
    if (query) finder.runFind(query,{jump:true});
  }

  FindReplace.prototype.toggleCase = function () { toggleOption(this,'caseSensitive',this.dom.btnFindCase); };
  FindReplace.prototype.toggleWord = function () { toggleOption(this,'wholeWord',this.dom.btnFindWord); };
  FindReplace.prototype.toggleRegex = function () { toggleOption(this,'useRegex',this.dom.btnFindRegex); };

  FindReplace.prototype.close = function (resume = true) {
    this.setReplacement(null);
    const origin = this.origin;
    this.origin = null;
    var d = this.dom;
    clearTimeout(this._debounceT);
    clearTimeout(this._editRefindT);
    this._debounceT = null;
    stopSearch(this);
    this._search = null;
    this._highlightCache = new WeakMap();
    this.composing = false;
    if (d.findbar) {
      d.findbar.classList.add('hidden');
      d.findbar.classList.remove('no-results');
    }
    this.matches = [];
    this.byBlock = new Map();
    this.matchPos = -1;
    this.done = true;
    this.clearHighlights();
    this.ui.updateChrome?.();

    if (resume && origin?.context && !this.editor.isEditing() && this.ui.resumeSearch(origin)) return;
    if (this.editor) this.editor.focusActive();
  };

  FindReplace.prototype.updateUI = function (done) {
    if (this.replacement) return;
    var d = this.dom;
    var q = d.findInput ? d.findInput.value : '';
    var count = this.matches.length;
    var invalid = !!(this.matcher && this.matcher.error);
    this.done = done;

    if (d.findCount && invalid) {
      d.findCount.textContent = this.matcher.failed ? '查找未完成' : this.matcher.isRegex ? '正则无效' : '查找内容过长';
    } else if (d.findCount) {
      d.findCount.textContent = count
        ? ((this.matchPos >= 0 ? this.matchPos + 1 : 0) + ' / ' + count + (done ? '' : '…'))
        : (q ? (done ? '无结果' : '查找中…') : '0 / 0');
    }
    this.ui.describeMatch?.(done && !invalid && q ? this.matches[this.matchPos] : null,this._search?.showSource);
    if (d.findbar) d.findbar.classList.toggle('no-results', invalid || (!!q && done && !count));

    var noNav = !count || invalid;
    if (d.findPrev) d.findPrev.disabled = noNav;
    if (d.findNext) d.findNext.disabled = noNav;
    if (d.btnReplaceOne) d.btnReplaceOne.disabled = noNav || !done;
    if (d.btnReplaceAll) d.btnReplaceAll.disabled = noNav;
  };

  FindReplace.prototype.setReplacement = function (job) {
    if (this.replacement === job) return;
    this.replacement = job;
    const d = this.dom;
    if (d.btnReplaceAll) {
      d.btnReplaceAll.textContent = job ? '取消替换' : '全部替换';
      d.btnReplaceAll.title = job ? '取消本次替换 (Esc)' : '预览并替换全部匹配 (Ctrl+Enter)';
      d.btnReplaceAll.disabled = false;
    }
    if (job) {
      if (d.btnReplaceOne) d.btnReplaceOne.disabled = true;
      this.ui.describeMatch?.(null);
      job.progress(0);
    } else this.updateUI(this.done);
  };

  FindReplace.prototype.runFind = function (q, opts) {
    this.setReplacement(null);
    opts = opts || {};
    var self = this;
    var doc = this.doc, viewport = this.viewport;
    var token = stopSearch(this);
    clearTimeout(this._debounceT);
    clearTimeout(this._editRefindT);
    this._debounceT = null;

    var query = q == null ? '' : String(q);
    var options = {
      caseSensitive: this.caseSensitive,
      wholeWord: this.wholeWord,
      regex: this.useRegex
    };
    var matcher = compileMatcher(query, options);
    var size = doc.blockCount(), epoch = doc.getPartitionEpoch();
    var docId = doc.getDocId(), revision = doc.getRevision();
    var jump = opts.jump !== false;
    var anchor = opts.anchor || null;
    if (!anchor && jump && viewport && size) {
      anchor = { idx: viewport.getVisibleRange().first, offset: 0 };
    }
    const search = this._search = { token, docId: docId, revision: revision, epoch: epoch, query: query, mode:this.ui.getMode?.(),
      options: options, matcher: matcher, anchor: anchor };
    this._highlightCache = new WeakMap();
    this.matcher = matcher;
    this.matches = [];
    this.byBlock = new Map();
    this.matchPos = -1;
    this.setActiveTarget(null);

    if (matcher.empty || matcher.error) {
      this.clearHighlights();
      this.updateUI(true);
      return;
    }

    var matches = this.matches;
    var byBlock = this.byBlock;
    const interruptible = !opts.sync && matcher.isRegex && /[+*{]/.test(matcher.source) &&
      typeof global.Worker === 'function' && (global.PF?.isElectron || /^https?:$/.test(global.location?.protocol));

    function isCurrent() {
      return token === self._token && isSameDocument(doc, docId, epoch) && doc.getRevision() === revision;
    }

    function* scan() {
      let chars = 0, hits = 0;
      let i, rawSrc, list, snapshot;
      function collect(text,offset) {
        if (!list) {
          list = [];
          snapshot = Object.freeze({block:doc.getBlock(i),raw:rawSrc});
        }
        list.push({idx:i,blockId:snapshot.block.id,offset,length:text.length,
          text,occurrence:list.length,snapshot});
      }
      const capture = (m,offset) => collect(m[0],offset);
      for (i = 0; i < size; i++) {
        if ((!opts.completeLiteral && size > SYNC_BLOCK_LIMIT && i && i % CHUNK_BLOCKS === 0) ||
            chars >= CHUNK_CHARS || hits >= CHUNK_HITS) {
          yield;
          chars = hits = 0;
        }
        if (opts.completeLiteral) chars++; // Count even empty blocks in the immediate Enter budget.
        rawSrc = doc.searchTextAt(i);
        if (rawSrc == null) continue;
        list = null;
        if (interruptible && rawSrc.length >= REGEX_TASK_CHARS) {
          const spans = yield {text:rawSrc};
          for (let j=0; j<spans.length; j+=2) {
            const offset = spans[j];
            collect(rawSrc.slice(offset,offset+spans[j+1]),offset);
            if (list.length % CHUNK_HITS === 0) yield;
          }
          matcher.deferred = true;
          (search.scanned ||= new Map()).set(rawSrc,list || []);
        } else {
          const steps = visitMatches(rawSrc,matcher,capture);
          if (steps) yield* steps;
        }
        chars += rawSrc.length;
        if (!list) continue;
        // Only complete blocks may be painted or used for navigation. In
        // particular never remap a whole paragraph on every partial batch.
        byBlock.set(i,list);
        hits += list.length;
        if (size === 1) self.matches = matches = list;
        else for (let j = 0; j < list.length; j++) matches.push(list[j]);
      }
    }

    function finish() {
      if (!isCurrent()) return;
      // A reader can already be on the second result while a later block
      // is in flight. Do not take the selection back on completion.
      const selected = self.matchPos >= 0 && matches[self.matchPos];
      if (!selected && matches.length) {
        var resolvedAnchor = anchor;
        if (resolvedAnchor && resolvedAnchor.blockId != null) {
          var bIdx = doc.indexOfId(resolvedAnchor.blockId);
          var offset = resolvedAnchor.offset || 0;
          resolvedAnchor = bIdx >= 0 ? { idx: bIdx, offset: offset } : { idx: 0, offset: 0 };
        }
        self.matchPos = pickInitialMatch(matches, resolvedAnchor);
      } else if (!matches.length) {
        self.matchPos = -1;
      }
      if (search.pending && (search.mode !== self.ui.getMode?.() || self.editor?.isEditing())) search.keepPosition = true;
      if (jump && self.matchPos >= 0 && !selected && !search.keepPosition) {
        self.gotoMatch(true);
      } else {
        self.updateUI(true);
        self.paintHighlights();
      }
    }

    const steps = scan();
    if (opts.sync) {
      MF.work.finish(steps);
      return finish();
    }
    // Keep a short search synchronous. After the first pause, inSlices must
    // return control before taking another step, even on a single block.
    const first = steps.next();
    if (first.done) return finish();
    let painted = -1;
    // Starting IME input in the query invalidates the token. Composing in
    // the separate replacement field must not strand an unfinished search.
    const current = () => isCurrent() && (!self.dom.findInput || self.dom.findInput.value === query);
    const progress = () => {
      self.updateUI(false);
      if (painted !== byBlock.size) {
        painted = byBlock.size;
        self.paintHighlights();
      }
    };
    const failed = () => {
      matcher.failed = matcher.error = true;
      search.scanned?.clear();
      self._highlightCache = new WeakMap();
      self.matches = [];
      self.matchPos = -1;
      byBlock.clear();
      self.clearHighlights();
      self.updateUI(true);
      self.ui.toast?.('未能完成正则查找，已清除部分结果，原文未修改。','error');
    };
    search.pending = resumeSearch(search,steps,first,current,progress,finish,failed);
    return search.pending;
  };

  function readyToNavigate(finder) {
    if (finder.composing || finder.replacement) return false;
    if (currentQuery(finder)) return finder.matches.length > 0;
    if (finder.isOpen() && finder.dom.findInput?.value) finder.runFind(finder.dom.findInput.value,{jump:true});
    return false;
  }

  FindReplace.prototype.findNext = function () {
    if (!readyToNavigate(this)) return;
    this.matchPos = (this.matchPos + 1) % this.matches.length;
    this.gotoMatch();
  };

  FindReplace.prototype.findPrev = function () {
    if (!readyToNavigate(this)) return;
    this.matchPos = (Math.max(0,this.matchPos) - 1 + this.matches.length) % this.matches.length;
    this.gotoMatch();
  };

  FindReplace.prototype.gotoMatch = function (done = this.done) {
    var doc = this.doc, viewport = this.viewport, editor = this.editor;
    var match = this.matches[this.matchPos];
    if (!match || !currentQuery(this)) return;
    this._search.keepPosition = false;
    this.updateUI(done);
    var idx = match.idx;

    // Commit edits in another block without letting reportEdit overwrite our navigation
    if (editor && editor.isEditing() && editor.getEditingIndex() !== idx) {
      this._suppressEditRefind = true;
      try { if (!editor.commit()) return; } finally { this._suppressEditRefind = false; }
      if (!currentQuery(this)) {
        this.runFind(this.dom.findInput?.value,{jump:false,anchor:{blockId:match.blockId,offset:match.offset}});
        return;
      }
      if (match.blockId != null) {
        var mapped = doc.indexOfId(match.blockId);
        if (mapped >= 0) idx = match.idx = mapped;
      }
    }
    if (this.origin) {
      this.ui.rememberOrigin(this.origin);
      this.origin = null;
    }
    if (editor) editor.setLastIndex(idx);

    const pane = editor?.source?.();
    if (pane) return pane.highlight(this,true);
    // 1. Convergent scroll to mount & measure target block reliably
    if (!viewport) return;
    var el = viewport.scrollToIndex(idx, 'center');

    // 2. Auto-expand collapsed frontmatter <details> if active match lives inside it
    var block = doc.getBlock(idx);
    if (el && block && block.type === 'frontmatter' && (!this.ui.getMode || this.ui.getMode() !== 'source')) {
      var details = el.querySelector('details.mf-frontmatter');
      if (details && !details.open) {
        details.open = true;
        viewport.invalidate(idx);
        viewport.scrollToIndex(idx, 'center');
      }
    }

    // 3. Paint all visible matches + active match (zero selection / focus disruption)
    this.paintHighlights();

    // A search hit may live inside a collapsed fold, a compact address,
    // or both. Only reveal the path to this occurrence.
    const node = this.activeTarget?.range?.startContainer || this.activeTarget?.element;
    const target = node?.nodeType === 1 ? node : node?.parentElement;
    if (this.revealFindPath(target)) {
      viewport.invalidate(idx);
      viewport.scrollToIndex(idx, 'center');
      this.paintHighlights();
    }

    // 4. Fine-tune scroll directly to the exact match line inside tall/wide blocks
    if (this.activeTarget) {
      this.scrollTargetIntoView(this.activeTarget);
    }
  };

  function hitBox(target) {
    const { range, element } = target;
    const start = range?.startContainer || element;
    const node = start?.nodeType === 1 ? start : start?.parentElement;
    const rect = range?.getClientRects()[0] || (range || element)?.getBoundingClientRect();
    return { rect, wrap: node?.closest('.mf-pre, .mf-table-wrap') };
  }

  FindReplace.prototype.setActiveTarget = function (target) {
    this.activeTarget = target;
    // An object highlight cannot show which bytes would change. Once we
    // need the excerpt, keep its line stable as F3 moves through this query.
    const search = this._search;
    if (target?.element && this.done && search?.token === this._token && !search.showSource) {
      search.showSource = true;
      this.ui.describeMatch?.(target.match,true);
    }
    this.syncGuide();
  };

  // Chromium gives every CSS Highlight the system selection colours. Mark
  // the active range outside #write, without wrapping or changing its text.
  FindReplace.prototype.syncGuide = function () {
    const line = this.dom.findGuide;
    if (!line) return;
    const target = this.activeTarget;
    if (!this.contrast?.matches || !target?.range) {
      if (!line.hidden) line.hidden = true;
      return;
    }
    const { rect, wrap } = hitBox(target);
    const view = this.viewport.getScroller(), box = view.getBoundingClientRect();
    const clip = wrap ? wrap.getBoundingClientRect() : box;
    const left = Math.max(rect.left, clip.left), right = Math.min(rect.right, clip.right);
    line.hidden = right <= left || !rect.height;
    if (line.hidden) return;
    line.style.left = (left - box.left + view.scrollLeft) + 'px';
    line.style.top = (rect.bottom - box.top + view.scrollTop + 1) + 'px';
    line.style.width = (right - left) + 'px';
  };

  FindReplace.prototype.scrollTargetIntoView = function (target) {
    var viewport = this.viewport;
    var scroller = viewport && viewport.getScroller();
    if (!scroller || !target) return;
    const { rect, wrap: hWrap } = hitBox(target);
    if (!rect || (!rect.width && !rect.height)) return;

    var sRect = scroller.getBoundingClientRect();
    var targetY = sRect.top + sRect.height * 0.42;
    var matchCenterY = rect.top + rect.height / 2;
    var deltaY = matchCenterY - targetY;

    // The scroller excludes the search strip. Reserve context in proportion
    // to the actual reading area, even at high zoom.
    if (rect.top < sRect.top || rect.bottom > sRect.bottom || Math.abs(deltaY) > sRect.height * 0.28) {
      var before = viewport.getScrollTop ? viewport.getScrollTop() : scroller.scrollTop;
      if (Math.abs(Math.max(0, before + deltaY) - before) > 1 &&
          (viewport.scrollBy ? viewport.scrollBy(deltaY) : (scroller.scrollTop += deltaY) !== before)) {
        viewport.render(true, true);
        this.paintHighlights();
      }
    }

    // Scroll horizontally inside wide code blocks / tables if needed
    if (hWrap && hWrap.scrollWidth > hWrap.clientWidth) {
      var wRect = hWrap.getBoundingClientRect();
      if (rect.left < wRect.left + 16 || rect.right > wRect.right - 16) {
        var deltaX = (rect.left + rect.width / 2) - (wRect.left + wRect.width / 2);
        hWrap.scrollLeft = Math.max(0, hWrap.scrollLeft + deltaX);
      }
    }
  };

  FindReplace.prototype.revealFindPath = function (target) {
    const path = new Set();
    const mark = target?.closest('[data-mf-anchor]');
    if (mark) path.add(mark);
    for (let el=target; el; el=el.parentElement) {
      if (el.matches('.mf-html details') && !el.querySelector(':scope > summary')?.contains(target)) path.add(el);
    }
    let changed = false;
    for (const el of this._findPath || []) {
      if (path.has(el) || !el.hasAttribute('data-mf-find-expanded')) continue;
      el.removeAttribute('data-mf-find-expanded');
      if (el.localName === 'details') el.open = false;
      changed = true;
    }
    this._findPath = path;
    for (const el of path) {
      if (el.open || el.hasAttribute('data-mf-find-expanded')) continue;
      el.setAttribute('data-mf-find-expanded','1');
      if (el.localName === 'details') el.open = true;
      changed = true;
    }
    const comment = target?.closest('.mf-comment');
    this.collapseFindComment(comment);
    if (comment && !comment.classList.contains('mf-comment-expanded')) {
      comment.setAttribute('data-mf-find-expanded', '1');
      comment.classList.add('mf-comment-expanded');
      this._findExpandedComment = comment;
      changed = true;
    }
    return changed;
  };

  FindReplace.prototype.collapseFindComment = function (keepEl) {
    var prev = this._findExpandedComment;
    if (!prev || prev === keepEl) return;
    this._findExpandedComment = null;
    if (prev.isConnected && prev.hasAttribute('data-mf-find-expanded')) {
      var sel = global.getSelection ? global.getSelection() : null;
      var caretInside = !!(sel && sel.rangeCount && (prev.contains(sel.anchorNode) || prev.contains(sel.focusNode)));
      prev.removeAttribute('data-mf-find-expanded');
      if (!caretInside) {
        var tog = prev.querySelector(':scope > .mf-comment-toggle');
        if (tog) tog.remove();
        prev.classList.remove('mf-comment-expanded');
        prev.contentEditable = 'false';
        if (this.viewport && this.editor && this.editor.blockIndexFrom) {
          var pIdx = this.editor.blockIndexFrom(prev);
          if (pIdx >= 0) this.viewport.invalidate(pIdx);
        }
      }
    }
  };

  FindReplace.prototype.clearHighlights = function () {
    this.ui.describeMatch?.(null);
    this.setActiveTarget(null);
    this.revealFindPath(null);
    this.editor?.source?.()?.clearHits();
    if (this._supportsHighlight) {
      try {
        global.CSS.highlights.delete('mf-find-match');
        global.CSS.highlights.delete('mf-find-active');
      } catch (_) {}
    }
    if (this._activeEl) {
      this._activeEl.classList.remove('mf-find-el-active');
      this._activeEl = null;
    }
  };

  FindReplace.prototype.paintHighlights = function () {
    const s = this._search;
    if (s && !this.done && s.mode !== this.ui.getMode?.()) s.keepPosition = true;
    if (!this.viewport || !this.isOpen() || !this.matches.length || !this.matcher || this.matcher.empty || this.matcher.error ||
        !currentQuery(this)) {
      this.clearHighlights();
      return;
    }
    var doc = this.doc, viewport = this.viewport, editor = this.editor;
    const pane = editor?.source?.();
    if (pane) {
      this.setActiveTarget(null);
      return pane.highlight(this,false);
    }
    var activeMatch = this.matchPos >= 0 ? this.matches[this.matchPos] : null;
    var passiveRanges = [];
    var activeRange = null;
    var activeEl = null;
    var activeTarget = null;

    var self = this;
    var editingIdx = editor ? editor.getEditingIndex() : -1;
    var cacheToken = this._token, cacheRev = doc.getRevision(), cacheMode = this.ui.getMode ? this.ui.getMode() : 'live';
    viewport.forEachMounted(function (el, idx) {
      var blockMatches = self.byBlock.get(idx);
      if (!blockMatches || !blockMatches.length) return;
      var block = doc.getBlock(idx);
      if (!block) return;
      var rawSrc = doc.getBlockText(block);
      var resolved = null, windowHits;
      var canCache = idx !== editingIdx;
      const expanded = block.type === 'frontmatter' && el.querySelector('.mf-frontmatter')?.open;
      if (canCache) {
        var cached = self._highlightCache.get(el);
        if (cached && cached.token === cacheToken && cached.rev === cacheRev && cached.mode === cacheMode &&
            cached.blockId === block.id && cached.rawSrc === rawSrc && cached.count === blockMatches.length &&
            cached.expanded === expanded) {
          resolved = cached.resolved;
          windowHits = cached.windowHits;
        }
      }
      if (!resolved && !windowHits) {
        windowHits = paragraphWindow(el,block,rawSrc,blockMatches,viewport.getScroller?.());
        if (!windowHits) resolved = resolveBlockMatches(el, block, rawSrc, blockMatches, self.matcher, self.ui.getRenderOpts);
        if (canCache) {
          self._highlightCache.set(el, {
            token: cacheToken, rev: cacheRev, mode: cacheMode,
            blockId: block.id, rawSrc: rawSrc, count: blockMatches.length, expanded, resolved, windowHits
          });
        }
      }
      if (windowHits) resolved = windowHits(activeMatch?.idx === idx ? activeMatch : null);
      for (const r of resolved) {
        var isActive = activeMatch && r.match === activeMatch;
        if (isActive) {
          activeTarget = { idx: idx, match: r.match, range: r.range, element: r.element };
          if (r.range) activeRange = r.range;
          else activeEl = r.element || el;
        } else if (r.range) {
          passiveRanges.push(r.range);
        }
      }
    });

    this.setActiveTarget(activeTarget);

    if (this._activeEl && this._activeEl !== activeEl) {
      this._activeEl.classList.remove('mf-find-el-active');
      this._activeEl = null;
    }
    if (activeEl) {
      activeEl.classList.add('mf-find-el-active');
      this._activeEl = activeEl;
    }

    if (this._supportsHighlight) {
      try {
        if (passiveRanges.length) {
          const highlights = new global.Highlight();
          for (const range of passiveRanges) highlights.add(range);
          global.CSS.highlights.set('mf-find-match', highlights);
        } else {
          global.CSS.highlights.delete('mf-find-match');
        }
        if (activeRange) {
          global.CSS.highlights.set('mf-find-active', new global.Highlight(activeRange));
        } else {
          global.CSS.highlights.delete('mf-find-active');
        }
      } catch (_) {}
    } else if (activeTarget && !activeEl && activeTarget.range) {
      var fallbackNode = activeTarget.range.startContainer;
      var fallbackHost = fallbackNode && (fallbackNode.nodeType === 1 ? fallbackNode : fallbackNode.parentElement);
      if (fallbackHost) {
        fallbackHost.classList.add('mf-find-el-active');
        this._activeEl = fallbackHost;
      }
    }
  };

  function sameQuery(finder,q) {
    const s = finder._search;
    return s && s.query === q && s.options.caseSensitive === finder.caseSensitive &&
      s.options.wholeWord === finder.wholeWord && s.options.regex === finder.useRegex &&
      s.matcher === finder.matcher;
  }

  function currentQuery(finder) {
    const s = finder._search;
    return !!s && s.token === finder._token && sameQuery(finder,finder.dom.findInput?.value ?? s.query) &&
      s.revision === finder.doc.getRevision() && isSameDocument(finder.doc,s.docId,s.epoch);
  }

  function commitBeforeReplace(finder) {
    if (!finder.editor?.isEditing()) return true;
    finder._suppressEditRefind = true;
    try { return finder.editor.commit(); }
    finally { finder._suppressEditRefind = false; }
  }

  // Review the current result set. Do not scan the document again just
  // to show three examples, or hold a staged replacement across a dialog.
  FindReplace.prototype.reviewAll = async function () {
    if (this.composing) return 0;
    if (this.replacement) return this.replaceAll(); // The same button cancels preparation.
    const {doc,dom:d,ui} = this, q = d.findInput.value, rep = d.replaceInput.value;
    if (!q || !this.isOpen() || !this.isReplaceOpen() || !commitBeforeReplace(this)) return 0;
    const fresh = () => d.findInput.value === q && currentQuery(this);
    if (!fresh() || this._debounceT) this.runFind(q,{jump:false});
    const token = this._token, mode = ui.getMode();
    const current = () => token === this._token && !this.composing && !this.replacement && !this.editor.isEditing() &&
      this.isOpen() && this.isReplaceOpen() && mode === ui.getMode() &&
      d.findInput.value === q && d.replaceInput.value === rep && fresh();
    if (!this.done) await this._search.pending;
    const n = this.matches.length;
    if (!n || !this.done || !current()) return 0;
    const samples = [];
    for (const i of new Set([0,Math.floor(n/2),n-1])) {
      const match = this.matches[i], text = match.snapshot.raw;
      const change = expandReplacement(text,match,rep,this.matcher);
      if (change == null) return 0;
      let line = doc.sourceLineOf(match.idx);
      for (let at = text.indexOf('\n'); at >= 0 && at < match.offset; at = text.indexOf('\n',at+1)) line++;
      samples.push({label:'第 '+(i+1)+' 处 · 第 '+line+' 行',text,from:match.offset,to:match.offset+match.length,change});
    }
    if (!await ui.review(n,samples)) return 0;
    if (!current()) {
      ui.toast('原稿或查找条件已改变，已取消替换。');
      return 0;
    }
    return this.replaceAll();
  };

  FindReplace.prototype.replaceOne = function () {
    if (this.replacement) return false;
    var doc = this.doc, d = this.dom;
    if (this.composing || !d.findInput) return false;
    const q = d.findInput.value, search = this._search;
    if (!q) return false;
    if (!sameQuery(this,q) || this._debounceT) {
      this.runFind(q,{jump:false});
      return false;
    }
    // A just-confirmed literal may span many very short paragraphs. Enter
    // can finish that small scan within the usual character and hit limits.
    // Never force an unfinished regex, or replace an unseen stale result.
    const completeLiteral = !this.done && !this.useRegex && doc.blockCount() > SYNC_BLOCK_LIMIT && currentQuery(this);
    if (!this.done && !completeLiteral) {
      if (!currentQuery(this)) this.runFind(q,{jump:false});
      return false;
    }
    var docId = doc.getDocId(), epoch = doc.getPartitionEpoch();
    if (!commitBeforeReplace(this)) return false;

    if (q !== d.findInput.value || search !== this._search || !isSameDocument(doc, docId, epoch) ||
        !isSameDocument(doc, search.docId, search.epoch)) {
      this.runFind(d.findInput.value,{jump:false});
      return false;
    }
    var selected = this.matches[this.matchPos];
    var refresh = !currentQuery(this) || !this.done;
    var refreshAnchor = search.anchor;
    var mappedOffset = -1;
    if (selected) {
      var selectedIdx = matchBlockIndex(doc, selected);
      var currentBlock = doc.getBlock(selectedIdx);
      var snapshot = selected.snapshot;
      if (currentBlock && snapshot && snapshot.block.id === selected.blockId) {
        refreshAnchor = { blockId: selected.blockId, offset: 0 };
        var start = selected.offset, end = start + selected.length;
        if (start >= 0 && selected.length > 0 && snapshot.raw.slice(start, end) === selected.text) {
          var currentRaw = doc.getBlockText(currentBlock);
          refreshAnchor.offset = start;
          if (currentRaw === snapshot.raw) {
            mappedOffset = start;
          } else {
            var oldLength = snapshot.raw.length, newLength = currentRaw.length;
            var commonLength = Math.min(oldLength, newLength);
            var prefix = 0, suffix = 0;
            while (prefix < commonLength && snapshot.raw[prefix] === currentRaw[prefix]) prefix++;
            while (suffix < commonLength &&
                snapshot.raw[oldLength - 1 - suffix] === currentRaw[newLength - 1 - suffix]) suffix++;
            // Repeated text can let the same edit slide through overlapping prefix and suffix.
            // Preserve ranges that stay outside the edit at either extreme of that overlap.
            var earliestStart = Math.min(prefix, commonLength - suffix);
            var latestEnd = Math.max(oldLength - suffix, prefix + oldLength - commonLength);
            if (end <= earliestStart) mappedOffset = start;
            else if (start >= latestEnd) mappedOffset = start + newLength - oldLength;
          }
          if (mappedOffset >= 0) refreshAnchor.offset = mappedOffset;
          refresh = refresh || snapshot.block !== currentBlock || currentRaw !== snapshot.raw;
        }
      }
      refresh = refresh || mappedOffset < 0;
    }

    if (refresh) {
      this.runFind(q,{jump:false,anchor:refreshAnchor,completeLiteral});
      if (!this.done || !currentQuery(this) || (!selected && !completeLiteral)) return false;
    }
    var match = this.matches[this.matchPos];
    if (!match) return false;
    if (selected && (match.blockId !== selected.blockId || match.offset !== mappedOffset ||
        match.length !== selected.length || match.text !== selected.text)) return false;

    var idx = matchBlockIndex(doc, match);
    if (idx < 0) {
      this.runFind(q, { jump: false });
      return false;
    }

    var b = doc.getBlock(idx);
    var oldRaw = doc.getBlockText(b);
    const replacement = expandReplacement(oldRaw,match,d.replaceInput?.value,this.matcher);
    if (replacement === null) {
      this.runFind(q, { jump: false, anchor: { blockId: b.id, offset: 0 } });
      return false;
    }
    var newRaw = oldRaw.slice(0, match.offset) + replacement + oldRaw.slice(match.offset + match.length);

    this._suppressEditRefind = true;
    let receipt;
    try { receipt = doc.applyEdit(idx,newRaw); }
    catch (error) { console.error('Replacement rejected',error); }
    finally { this._suppressEditRefind = false; }
    if (!receipt?.ok) {
      this.ui.toast?.('未能替换这一处，已保留原文。请重新查找。','error');
      return false;
    }

    // Relexing can split the replacement across blocks. Advance past the inserted text.
    var offset = match.offset + replacement.length;
    idx = matchBlockIndex(doc, match);
    while (idx >= 0 && idx + 1 < doc.blockCount()) {
      var length = doc.getBlockCharLen(doc.getBlock(idx));
      if (offset < length) break;
      offset -= length;
      idx++;
    }
    var anchor = idx >= 0 ? { blockId: doc.getBlock(idx).id, offset: offset } : null;
    this.runFind(q, { jump: true, anchor: anchor });
    return true;
  };

  FindReplace.prototype.replaceAll = function () {
    var doc = this.doc, d = this.dom;
    var q = d.findInput && d.findInput.value;
    if (this.replacement) {
      this.runFind(q,{jump:false});
      this.ui.toast?.('已取消替换');
      return 0;
    }
    if (!q || this.composing) return 0;
    // The direct command has the same freshness requirement as reviewAll.
    // Do not rescan a still-running worker request on the renderer thread.
    if (!this._search) {
      // Only a headless host has no preceding find bar. An old command
      // after close or document reset never starts a replacement by itself.
      if (d.findbar) return 0;
      this.runFind(q,{jump:false});
    }
    if (!currentQuery(this)) {
      this.runFind(q,{jump:false});
      return 0;
    }
    const previous = this._search, matcher = previous.matcher;
    if (!this.done || matcher.failed) return 0;
    if (matcher.error) {
      this.updateUI(true);
      if (this.ui.toast) this.ui.toast(matcher.isRegex ? '正则表达式无效：' + matcher.error : '查找内容过长', 'error');
      return 0;
    }
    if (matcher.empty) return 0;

    if (!commitBeforeReplace(this) || previous !== this._search || !currentQuery(this)) return 0;

    var rep = d.replaceInput ? (d.replaceInput.value || '') : '';
    const scanned = previous.scanned;
    const report = {total:0,changed:0};
    const replace = raw => prepareReplacement(raw,rep,matcher,scanned?.get(raw),report);
    const finish = count => {
      if (count) {
        clearTimeout(this._editRefindT);
        this.runFind(q,{jump:false});
        this.ui.toast?.(report.changed === report.total
          ? '已全部替换 ' + report.changed + ' 处'
          : '已处理 ' + report.total + ' 处匹配，改动 ' + report.changed + ' 处');
        return report.changed;
      } else {
        this.ui.toast?.('没有需要更改的内容');
      }
      return count;
    };

    let large = doc.blockCount() > SYNC_BLOCK_LIMIT || !!this._search?.pending;
    // Programmatic replacements may start without a preceding search.
    if (!large && doc.getBlockCharLen) {
      for (let i = 0; i < doc.blockCount(); i++) {
        if (doc.getBlockCharLen(doc.getBlock(i)) > CHUNK_CHARS) {
          large = true;
          break;
        }
      }
    }
    if (!large || !this.isOpen()) {
      this._suppressEditRefind = true;
      try { return finish(doc.applyBatchReplace(replace)); }
      finally { this._suppressEditRefind = false; }
    }

    // Stop the old search. A new query, edit or closed find bar cancels
    // preparation. Keep document notifications live while work is paused.
    clearTimeout(this._editRefindT);
    clearTimeout(this._debounceT);
    this._debounceT = null;
    const token = stopSearch(this);
    const job = {
      current: () => this.replacement === job && token === this._token && !this.composing &&
        d.findInput.value === q && (d.replaceInput?.value || '') === rep,
      progress: fraction => {
        if (d.findCount) d.findCount.textContent = '替换 ' + Math.floor(fraction*100) + '%';
      }
    };
    return this.runReplacement(replace,job,finish);
  };

  FindReplace.prototype.runReplacement = async function (replace,job,finish) {
    this.setReplacement(job);
    try {
      const count = await this.doc.applyBatchReplace(replace,job);
      if (this.replacement !== job) return 0;
      this.setReplacement(null);
      if (!count && !this.composing) this.runFind(this.dom.findInput.value,{jump:false});
      if (count == null) {
        this.ui.toast?.('文稿或查找条件已改变，已取消替换');
        return 0;
      }
      return finish(count);
    } catch (error) {
      console.error('Batch replacement failed',error);
      if (this.replacement === job) {
        this.setReplacement(null);
        this.runFind(this.dom.findInput.value,{jump:false});
        this.ui.toast?.('未能完成替换，请检查原文和查找条件。','error');
      }
      return 0;
    }
  };

  // Expose pure helpers for unit testing
  FindReplace.compileMatcher = compileMatcher;
  FindReplace.matchSteps = matchSteps;
  FindReplace.findInText = findInText;
  FindReplace.expandReplacement = expandReplacement;
  FindReplace.replaceAllInText = replaceAllInText;
  FindReplace.pickInitialMatch = pickInitialMatch;

  MF.FindReplace = FindReplace;
})(typeof window !== 'undefined' ? window : globalThis);
