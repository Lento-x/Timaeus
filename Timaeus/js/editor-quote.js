/* Paragraph keys edit a single Markdown interval. The renderer decides
 * which lines are paragraphs, empty caret positions or opaque objects. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {splitParts,liftChild} = MF.structure;
  const {headingParts} = MF.blockSyntax;
  const {STRUCTURAL_HISTORY} = MF.editSession;
  const prose = row => row && /^(paragraph|blank|heading)$/.test(row.type);
  const prefix = depth => '> '.repeat(depth);
  const quoted = (text, depth) => prefix(depth) + text.replace(/\n/g, '\n' + prefix(depth));

  // Descend only through quotes. A list item, table or fence owns its
  // contents, regardless of any apparent quote syntax inside it.
  function fragment(raw, opts, root) {
    const li = new MF.LineIndex(raw.replace(/\r?\n$/,''));
    const rows = [];
    const ok = MF.visitQuote(li.text.split(/\r?\n/),opts,root,(b,node,depth,start,end,lines) => {
      const text = prose(b) ? lines.slice(b.start,b.end).join('\n') : '';
      rows.push({type:b.type,explicit:b.explicit,separator:b.separator,trailing:b.trailing,node,depth,start,end,text});
    });
    if (!ok) return null;
    const nl = raw.match(/\r?\n/)?.[0] || '\n';
    return {rows, nl, before:i => raw.slice(0,li.lineStart(i)),
      after:i => raw.slice(li.lineEnd(i-1)), slice:(start,end) => raw.slice(li.lineStart(start),li.lineEnd(end-1))};
  }

  function write(editor,first,last,raw,line,draft,{offset,empty,nl} = {}) {
    const doc = editor.doc, absolute = doc.sourceLineOf(first) + line;
    editor.transact({first,last,raw,draft,focusEmpty:empty}, target => {
      const idx = empty ? target : doc.indexAtLine(absolute);
      editor.enterKeepingScroll(idx,{placeCaret(view) {
        let host = view.firstElementChild;
        if (host?.tagName === 'BLOCKQUOTE') {
          const local = absolute - doc.sourceLineOf(idx);
          const src = fragment(doc.getBlockText(idx),editor.ui.getRenderOpts(),host);
          const row = src?.rows.find(r => r.start <= local && local < r.end);
          host = row?.node;
          if (host && row.start < local) {
            const point = editor.pointAtLineStart(host,local-row.start);
            if (point) return global.getSelection().collapse(point.node,point.offset);
          }
        }
        if (!host?.matches('p,h1,h2,h3,h4,h5,h6')) editor.placeCaret(view,true);
        else if (offset) editor.placeCaretAtTextOffset(host,offset,true);
        else editor.placeCaretInQuoteParagraph(host,true);
      }});
      editor._editEol = nl;
    });
    return true;
  }

  function split(editor,src,row,range,opts) {
    const {node,depth,start,end} = row;
    function half(part) {
      if (!MF.editContent.hasContent(part)) return '';
      if (part.tagName === 'P') return MF.inlineMarkdown(part,opts);
      const box = document.createElement('div');
      box.append(part);
      return MF.viewToMarkdown(box,{...opts,hadNewline:false});
    }
    const parts = splitParts(node,range);
    const a = half(parts.left), b = half(parts.right);
    const left = range.collapsed && !b ? src.slice(start,end) : quoted(a,depth).replace(/\n/g,src.nl);
    const right = quoted(range.collapsed && !a && row.type === 'paragraph' ? row.text : b,depth)
      .replace(/\n/g,src.nl);
    const raw = src.before(start) + left + src.nl + prefix(depth).trim() + src.nl + right + src.after(end);
    return write(editor,editor.editing,editor.editing,raw,start+left.split('\n').length+1,src.draft);
  }

  function lift(editor,src,i) {
    const row = src.rows[i], prev = src.rows[i-1], next = src.rows[i+1];
    const heading = row.type === 'heading' && headingParts(row.text);
    const depth = row.depth - (heading ? 0 : 1);
    const empty = row.type === 'blank', idx = editor.editing;
    const text = heading ? heading.text : row.text;
    // A bare continuation after a quote would be parsed back into it.
    // Lower the adjacent separator too, without consuming visible blanks.
    const first = prev?.end ?? row.start, last = next?.start ?? row.end;
    if (empty && !depth) {
      const before = prev ? src.before(first) + src.nl : '';
      // On splitting a legacy blank run its shared separator disappears.
      const end = row.separator ? row.end+1 : last;
      return write(editor,idx,idx,before + (next ? src.after(end) : ''),first,src.draft,{empty:true});
    }
    const gap = other => prefix(Math.min(other.depth,depth)).trim();
    const lead = prev && (first < row.start || prev.depth >= depth) ? gap(prev) + src.nl : '';
    // The leading blank of a newly independent quote no longer needs
    // the shared separator of its former internal blank run.
    const end = !depth && next?.separator ? last+1 : last;
    const tail = next && (end > row.end || (depth > 0 && next.depth >= depth)) ? src.nl + gap(next) : '';
    const raw = src.before(first) + lead + quoted(text,depth).replace(/\n/g,src.nl) + tail + src.after(end);
    return write(editor,idx,idx,raw,lead ? first+1 : first,src.draft);
  }

  // Forward Delete and Backspace from the following ordinary paragraph
  // share this splice, including inline marker reconciliation and caret math.
  function join(editor,first,last,a,left,b,right,opts) {
    if (!prose(left) || !prose(right)) return true;
    const rhs = right.type === 'heading' ? headingParts(right.text)?.text : right.text;
    if (rhs == null) return true;
    const heading = left.type === 'heading';
    const text = editor.joinProse(left.text,rhs,heading,opts);
    if (text === null) return true;
    const seam = left.type === 'blank' ? 0 :
      editor.charOffsetAtPoint(left.node,left.node,left.node.childNodes.length);
    const bare = left.type === 'blank' && !left.explicit;
    const start = bare && a === b ? right.start - 1 : left.start;
    const joined = bare && right.type === 'blank' ? a.slice(left.start,left.end) :
      quoted(text,left.depth).replace(/\n/g,a.nl);
    // A trailing run of bare markers gains a shared separator when text
    // follows it. Without it one additional editable blank would disappear.
    const separator = left.trailing && a !== b && text ? prefix(left.depth).trim()+a.nl : '';
    const raw = a.before(start) + separator + joined + b.after(right.end);
    return write(editor,first,last,raw,separator ? start+1 : start,a.draft,{offset:seam,nl:a.nl});
  }

  function ordinary(raw,type = 'paragraph') {
    const tail = raw.match(/\r?\n$/)?.[0] || '';
    return {rows:[{type,text:raw.slice(0,raw.length-tail.length).replace(/\r\n/g,'\n')}],after:() => tail};
  }

  Editor.prototype.joinPreviousQuote = function (idx,there,draft) {
    const opts = this.ui.getRenderOpts();
    const a = fragment(there,opts,this.docBlockRoot(idx,opts).firstElementChild), b = ordinary(draft.text);
    if (!a) return true;
    a.draft = draft;
    return join(this,idx,this.editing,a,a.rows.at(-1),b,b.rows[0],opts);
  };

  Editor.prototype.quoteKey = function (view,sel,anchor,key) {
    const host = anchor.closest('p,h1,h2,h3,h4,h5,h6');
    const quote = anchor.closest('blockquote'), range = sel.getRangeAt(0);
    if (!host || host.parentElement !== quote || !host.contains(range.commonAncestorContainer)) return true;
    const marker = anchor.closest('.mf-quote-marker');
    if (marker && key !== 'Enter' && !this.richBoundary(marker,false)) {
      return key === 'Backspace' && this.richBoundary(marker,true);
    }
    if (key !== 'Enter' && !(marker && key === 'Backspace') &&
        MF.editContent.hasSide(host,sel.anchorNode,sel.anchorOffset,key === 'Backspace')) return false;
    if (marker) { range.setStartAfter(marker); range.collapse(true); }
    if (view.children.length !== 1 || !view.firstElementChild.matches('blockquote') ||
        quote.closest('li,.mf-fn-body')) {
      return this.nestedQuoteKey(view,quote,host,range,key);
    }
    const draft = this.structureDraft(), opts = this.ui.getRenderOpts();
    const src = draft && fragment(draft.text,opts,view.firstElementChild);
    const i = src?.rows.findIndex(row => row.node === host);
    if (!(i >= 0) || !prose(src.rows[i])) {
      this.ui.toast('无法定位引用段落，已保留原文。');
      return true;
    }
    src.draft = draft;
    const row = src.rows[i], idx = draft.idx;
    if (!draft.text.includes('\n') && this._editEol) src.nl = this._editEol;
    if (key === 'Enter') return split(this,src,row,range,opts);
    if (key === 'Backspace') return lift(this,src,i);
    if (i+1 < src.rows.length) return join(this,idx,idx,src,row,src,src.rows[i+1],opts);
    const next = idx + (this.doc.getBlock(idx+1)?.type === 'blank' ? 2 : 1);
    const block = this.doc.getBlock(next);
    if (!block || block.empty || !/^(quote|paragraph|heading)$/.test(block.type)) return true;
    const raw = this.doc.getBlockText(next);
    const other = block.type === 'quote' ? fragment(raw,opts) : ordinary(raw,block.type);
    // A heading can stand directly above prose. Once its text moves into
    // the quote, separate the following paragraph from lazy continuation.
    if (block.type === 'heading' && this.doc.getBlock(next+1)?.type === 'paragraph') {
      other.after = () => src.nl + (raw.match(/\r?\n$/)?.[0] || src.nl);
    }
    return join(this,idx,next,src,row,other,other.rows[0],opts);
  };

  // An outer list/footnote supplies its own indentation, numbering and undo.
  Editor.prototype.nestedQuoteKey = function (view,quote,p,range,key) {
    if (key === 'Enter') this.splitContainerParagraph(view,p,range);
    else if (key === 'Backspace') {
      if (/^H[1-6]$/.test(p.tagName)) return this.demoteHeading(view,p);
      const marker = p.querySelector(':scope > .mf-quote-marker');
      if (marker) MF.removeQuoteMarker(marker);
      liftChild(quote,p,[p]);
      this.prepareQuoteMarkers(view);
      this.placeCaretInQuoteParagraph(p,true);
      this.markChanged(STRUCTURAL_HISTORY);
    } else if (p.nextElementSibling?.tagName === 'P') {
      this.joinParagraphNodes(p,p.nextElementSibling);
    }
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
