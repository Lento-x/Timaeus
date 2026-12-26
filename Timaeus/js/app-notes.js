/* Read a definition outside the manuscript. Reuse the page grammar but carry
   across only text and typographic structure, never IDs or active controls. */
(function (global) {
  'use strict';
  const MF = global.MF, {App} = MF;
  const missing = '未找到对应的脚注定义。';
  const empty = '这条脚注还没有正文。';

  function readingCopy(node) {
    if (node.nodeType === 3) return document.createTextNode(node.data);
    if (node.nodeType !== 1) return document.createDocumentFragment();
    const tag = node.localName;
    if (tag === 'img') return document.createTextNode(node.getAttribute('alt') || '〔图片〕');
    if (tag === 'input') return document.createTextNode(node.checked ? '☑ ' : '☐ ');
    const keep = /^(?:p|br|strong|b|em|i|del|s|u|mark|sup|sub|kbd|code|pre|h[1-6]|blockquote|ol|ul|li|hr|table|thead|tbody|tr|td|th)$/;
    const copy = keep.test(tag) ? document.createElement(tag) : document.createDocumentFragment();
    if (tag === 'ol' && node.start !== 1) copy.start = node.start;
    for (const child of node.childNodes) copy.append(readingCopy(child));
    return copy;
  }

  function readingOptions(app) {
    return {...app.renderOpts(),live:false,forClipboard:true,katex:false,sanitize:true};
  }

  function typography(li,block,opts) {
    const template = document.createElement('template');
    template.innerHTML = MF.renderBlock(li,block,opts,1);
    const fragment = document.createDocumentFragment();
    for (const child of template.content.childNodes) fragment.append(readingCopy(child));
    return fragment;
  }

  // Use one source projection for both views. The short one only needs the
  // first paragraph. Even in a long note links and controls stay inert.
  function contents({li,block},opts,limit = Infinity) {
    const raw = MF.blockText(li,block);
    const lines = MF.blockLinesT(li,{raw:raw.slice(0,limit)});
    if (raw.length > 1024*1024 && limit === Infinity) {
      const runs = textRuns(MF.footnoteSource(lines).body.join('\n'));
      return {blocks:Array.from(runs),length:raw.length};
    }
    const part = MF.containers.parse(block,lines,opts), blocks = [];
    for (const child of part.blocks) {
      if (child.type === 'blank' || child.type === 'refdef') continue;
      if (MF.blockCharLen(part.li,child)>65536) {
        for (const run of textRuns(MF.blockText(part.li,child))) blocks.push(run);
      } else blocks.push(child);
    }
    return {li:part.li,blocks,length:raw.length};
  }

  App.prototype.noteSummary = async function (id,current) {
    const note = await this.locateNote(id,current,true);
    if (!current()) return;
    if (!note) return {lead:missing};
    if (note.deferred) return {lead:'展开时读取脚注正文。',more:true};
    const limit = 2048, opts = readingOptions(this);
    const {li,blocks,length} = contents(note,opts,limit);
    const first = blocks[0], more = length>limit || blocks.length>1;
    if (!first) return {lead:empty,more};
    if (first.type !== 'paragraph') {
      return {lead:MF.blockToPlainText(li,first,opts).trim() || '阅读此处的注文',more:true};
    }
    const lead = typography(li,first,opts);
    return {lead:lead.textContent.trim() ? lead : empty,more};
  };

  // No second Markdown grammar. Only an exceptionally large *single*
  // block needs a line-wrapped literal view, split at whole characters.
  function* textRuns(text) {
    const breaks = MF.inline.graphemes.segment(text);
    for (let from = 0; from < text.length;) {
      const end = breaks.containing(from+3072)?.index ?? text.length;
      const to = end > from ? end : from+breaks.containing(from).segment.length;
      yield {type:'literal',raw:text.slice(from,to)};
      from = to;
    }
  }

  function typeset({li,blocks,length},opts,page,body,start=0) {
    if (!blocks.length) { body.textContent = empty; return; }
    // Normal notes are a single selectable document. Book-length notes
    // use the same measured, scroll-anchored window as the main text.
    if (blocks.length<=128 && length<=8192) {
      const out = document.createDocumentFragment();
      let anchor;
      for (const [i,child] of blocks.entries()) {
        const part = typography(li,child,opts);
        if (i===start) anchor = part.firstElementChild;
        out.append(part);
      }
      body.replaceChildren(out);
      if (!body.textContent.trim()) body.textContent = empty;
      if (anchor && start) {
        const top = anchor.getBoundingClientRect().top-body.getBoundingClientRect().top;
        const extra = top+page.clientHeight-page.scrollHeight;
        if (extra>0) body.style.paddingBottom = (parseFloat(getComputedStyle(body).paddingBottom)+extra+1)+'px';
        page.scrollTop = top;
      }
      return MF.watchReadingPosition(page,body);
    }
    body.classList.add('note-book');
    const view = new MF.Virtualizer({
      scroller:page,content:body,overscanTop:2,overscanBottom:3,
      estimate:child => 12+28*Math.ceil(MF.blockCharLen(li,child)/32),
      create(child,i,el) {
        if (child.type === 'literal') el.textContent = child.raw;
        else el.append(typography(li,child,opts));
      }
    });
    // A native End can stop at an earlier height estimate after a resize.
    const edge = e => {
      if (e.shiftKey || e.altKey || e.isComposing || (e.key!=='Home' && e.key!=='End')) return;
      e.preventDefault();
      if (e.key==='Home') view.scrollToIndex(0,'start');
      else view.scrollToIndex(view.count()-1,'end');
    };
    try {
      view.setDocument(li,blocks,true);
      if (start) {
        view.scrollToIndex(start,'start');
        const extra = view.topOf(start)+page.clientHeight-page.scrollHeight;
        if (extra>0) body.style.paddingBottom = (parseFloat(getComputedStyle(body).paddingBottom)+extra+1)+'px';
        view.setScrollTop(view.topOf(start));
        view.render(true,true);
      }
      page.addEventListener('keydown',edge);
      return () => {
        page.removeEventListener('keydown',edge);
        view.destroy();
      };
    } catch (error) {
      view.destroy();
      throw error;
    }
  }

  // Read another manuscript with its own syntax facts. Neither definition
  // lookup nor relative resources can inherit the document being edited.
  MF.readLinkedNote = async (app,text,chapter,page,body,current) => {
    const opts = {...readingOptions(app),baseUrl:'',imageBases:null,pendingImages:null,refs:null};
    const result = text.length>128*1024 ?
      await MF.lexChunked(text,null,4096,()=>!current(),opts) : MF.lex(text,opts);
    if (!current() || !result) return;
    const {li,blocks:source} = result;
    opts.refs = MF.collectRefDefs(li,source);
    const blocks = [];
    let start = -1;
    for (const block of source) {
      if (block.type==='blank' || block.type==='refdef') continue;
      if (block.type==='heading' && block.start===chapter?.line) start = blocks.length;
      if (MF.blockCharLen(li,block)>65536) {
        for (const part of textRuns(MF.blockText(li,block))) blocks.push(part);
      } else blocks.push(block);
    }
    if (chapter && start<0) throw new Error('Missing preview heading');
    if (!blocks.length) { body.textContent = '这篇笔记还没有正文。'; return; }
    return typeset({li,blocks,length:text.length},opts,page,body,Math.max(0,start));
  };

  App.prototype.bindNoteReader = function () {
    const layer = this.dom.noteReader, slip = layer.querySelector('.note-slip');
    layer.querySelector('button').addEventListener('click',() => this.closePanel(layer));
    slip.addEventListener('mousedown',e => { if (e.ctrlKey || e.metaKey) e.preventDefault(); });
    slip.addEventListener('click',e => {
      if ((e.ctrlKey || e.metaKey) && e.button === 0 && !e.target.closest('button')) {
        const id = layer.dataset.note;
        this.closePanel(layer);
        this.scrollToAnchor('fn-'+id);
      }
    });
    // Never let a document shortcut (including cut/paste over an existing
    // reverse selection) reach the writing surface behind the reader.
    for (const dialog of [layer,this.dom.linkReader]) {
      for (const name of ['keydown','keypress','copy','cut','paste','drop']) {
        dialog.addEventListener(name,e => {
          e.stopPropagation();
          if (name === 'cut' || name === 'paste' || name === 'drop') e.preventDefault();
        });
      }
    }
  };

  App.prototype.readNote = async function (id) {
    if (!id || this._panel || this._modalResolve || this.mode !== 'live' || this.editor.composing) return;
    const layer = this.dom.noteReader, page = layer.querySelector('.note-page');
    const body = page.querySelector('.note-text'), name = layer.querySelector('.note-name');
    this.hideReadingTip();
    let release;
    const dispose = () => {
      release?.();
      body.replaceChildren();
      body.classList.remove('note-book');
      body.removeAttribute('style');
      body.removeAttribute('aria-busy');
      name.textContent = '';
      layer.querySelector('[role=dialog]').removeAttribute('aria-label');
      delete layer.dataset.note;
    };
    if (!this.openPanel(layer,() => page.focus({preventScroll:true}),dispose)) return;
    const panel = this._panel, current = () => this._panel === panel;
    layer.dataset.note = id;
    layer.querySelector('[role=dialog]').setAttribute('aria-label','脚注 '+id);
    name.textContent = '['+id+']';
    page.scrollTop = 0;
    body.setAttribute('aria-busy','true');
    try {
      const note = await this.locateNote(id,current);
      if (!current()) return;
      if (note) {
        const opts = readingOptions(this);
        release = typeset(contents(note,opts),opts,page,body);
      }
      else body.textContent = missing;
    } catch (error) {
      if (current()) body.textContent = '暂时无法显示这条脚注。请按 Ctrl 单击查看原文。';
      console.warn('Footnote preview unavailable',error);
    } finally {
      if (current()) body.removeAttribute('aria-busy');
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
