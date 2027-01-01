/* Read a definition outside the manuscript. Reuse the page grammar but carry
   across only text and typographic structure, never IDs or active controls. */
(function (global) {
  'use strict';
  const MF = global.MF, {App} = MF;
  const missing = '未找到对应的脚注定义。';
  const empty = '这条脚注还没有正文。';
  const expand = '展开时读取脚注正文。';
  const longFootnote = '这段注文较长，请按住 Ctrl 单击此处查看原文。';
  const longNote = '这段内容较长，请打开原文查看。';
  const syncLimit = 128*1024;

  function readingCopy(node) {
    if (node.nodeType === 3) return document.createTextNode(node.data);
    if (node.nodeType !== 1) return document.createDocumentFragment();
    const tag = node.localName;
    if (tag === 'img') return document.createTextNode(node.getAttribute('alt') || '〔图片〕');
    if (tag === 'input') return document.createTextNode(node.checked ? '☑ ' : '☐ ');
    const keep = /^(?:p|br|strong|b|em|i|del|s|u|mark|sup|sub|ins|ruby|rp|rt|kbd|code|pre|dl|dt|dd|figure|figcaption|details|summary|h[1-6]|blockquote|ol|ul|li|hr|table|thead|tbody|tr|td|th)$/;
    const raw = tag==='span' && node.classList.contains('mf-inline-html-raw');
    const copy = raw || keep.test(tag) ? document.createElement(tag) : document.createDocumentFragment();
    if (raw) copy.className = 'mf-inline-html-raw';
    if (tag==='pre' && node.classList.contains('mf-html-source-code')) copy.className = 'mf-html-source-code';
    if (tag==='details') copy.open = true;
    if (tag === 'ol' && node.start !== 1) copy.start = node.start;
    for (const child of node.childNodes) copy.append(readingCopy(child));
    return copy;
  }

  function readingOptions(app) {
    return {...app.renderOpts(),live:false,forClipboard:true,katex:false};
  }

  function typography(li,block,opts) {
    const template = document.createElement('template');
    template.innerHTML = MF.renderBlock(li,block,opts,1);
    const fragment = document.createDocumentFragment();
    for (const child of template.content.childNodes) fragment.append(readingCopy(child));
    return fragment;
  }

  // This only rules out a literal fallback. Let the Markdown renderer decide
  // which comments are real and which belong to e.g. an inline code sample.
  function mayHideSource(raw,opts) {
    const syntax = opts.html===false ? /!\[|data:image\//i : /<!--|<img[\s/>]|!\[|data:image\//i;
    return syntax.test(raw);
  }

  function* readingBlocks({li,blocks:source},opts,length,warning,chapter) {
    const blocks = [];
    let start = -1;
    for (let i=0; i<source.length; i++) {
      if (i && i%4096===0) yield;
      const block = source[i];
      if (block.type==='blank' || block.type==='refdef' ||
          opts.html!==false && block.isComment && !block.commentTrailing) continue;
      if (chapter?.anchor ? block.start<=chapter.line && chapter.line<block.end :
          block.type==='heading' && block.start===chapter?.line) start = blocks.length;
      if (MF.blockCharLen(li,block)<=65536) {
        blocks.push(block);
        continue;
      }
      yield;
      let text = MF.blockText(li,block);
      const literal = block.type==='code' || block.type==='frontmatter' || block.type==='math' && opts.math!==false;
      if (!literal && mayHideSource(text,opts)) {
        // Never send a giant payload to the inline parser just to preview it.
        if (text.length>syncLimit) {
          blocks.push({type:'notice',raw:warning});
          continue;
        }
        text = MF.blockToPlainText(li,block,opts);
      }
      for (const run of textRuns(text)) blocks.push(run);
    }
    if (chapter && start<0) throw new Error('Missing preview heading');
    return {li,blocks,length,start:Math.max(0,start)};
  }

  function* contents({li,block},opts,limit = Infinity) {
    const raw = MF.blockText(li,block);
    let part = raw.slice(0,limit);
    // Cutting inside a comment or an image turns its contents into text.
    // Keep the safe beginning and leave the rest for the expanded reader.
    if (part.length<raw.length) {
      const comment = opts.html===false ? -1 : part.indexOf('<!--',part.lastIndexOf('-->'));
      if (comment>=0) part = part.slice(0,comment);
      const payload = part.search(/data:image\/[^)>]*$/i);
      if (payload>=0) {
        const image = Math.max(part.lastIndexOf('![',payload),part.toLowerCase().lastIndexOf('<img',payload));
        part = part.slice(0,image>=0 ? image : payload);
      }
    }
    if (part.length>syncLimit) {
      yield;
      const text = MF.footnoteSource(MF.blockLinesT(li,block)).body.join('\n');
      if (raw.length>1024*1024 && !mayHideSource(text,opts)) {
        return {blocks:Array.from(textRuns(text)),length:raw.length};
      }
      // Split the definition at real block boundaries before deciding which
      // individual passages are too large. Keep the surrounding text legible.
      const page = yield* MF.lexSteps(text,opts,{chunkLines:4096,baseLine:1});
      return yield* readingBlocks(page,opts,raw.length,longFootnote);
    }
    const lines = MF.blockLinesT(li,{raw:part});
    return yield* readingBlocks(MF.containers.parse(block,lines,opts),opts,raw.length,longFootnote);
  }

  App.prototype.noteSummary = async function (id,current) {
    const note = await this.locateNote(id,current,true);
    if (!current()) return;
    if (!note) return {lead:missing};
    if (note.deferred) return {lead:expand,more:true};
    const limit = 2048, opts = readingOptions(this);
    const {li,blocks,length} = MF.work.finish(contents(note,opts,limit));
    const first = blocks[0], more = length>limit || blocks.length>1;
    if (!first) return {lead:more ? expand : empty,more};
    if (first.type !== 'paragraph') {
      return {lead:MF.blockToPlainText(li,first,opts).trim() || '阅读此处的注文',more:true};
    }
    const lead = typography(li,first,opts);
    return {lead:lead.textContent.trim() ? lead : (more ? expand : empty),more};
  };

  // Keep graphemes whole when a very long passage needs a literal view.
  function* textRuns(text) {
    const breaks = MF.inline.graphemes.segment(text);
    for (let from = 0; from < text.length;) {
      const end = breaks.containing(from+3072)?.index ?? text.length;
      const to = end > from ? end : from+breaks.containing(from).segment.length;
      yield {type:'literal',raw:text.slice(from,to)};
      from = to;
    }
  }

  function typeset({li,blocks,length,start=0},opts,page,body,emptyMessage=empty) {
    if (!blocks.length) { body.textContent = emptyMessage; return; }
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
      if (!body.textContent.trim()) { body.textContent = emptyMessage; return; }
      return MF.watchReadingPosition(page,body,start ? anchor : null);
    }
    body.classList.add('note-book');
    const view = new MF.Virtualizer({
      scroller:page,content:body,overscanTop:2,overscanBottom:3,readingStart:start,
      estimate:child => 12+28*Math.ceil(MF.blockCharLen(li,child)/32),
      create(child,i,el) {
        if (child.type === 'notice') {
          const message = document.createElement('div');
          message.className = 'linked-notice';
          message.setAttribute('role','note');
          message.style.userSelect = 'none';
          message.textContent = child.raw;
          el.append(message);
        } else if (child.type === 'literal') el.textContent = child.raw;
        else el.append(typography(li,child,opts));
      }
    });
    // A native End can stop at an earlier height estimate after a resize.
    const edge = e => {
      if (e.shiftKey || e.altKey || e.isComposing || (e.key!=='Home' && e.key!=='End')) return;
      e.preventDefault();
      if (e.key==='Home') view.scrollToIndex(0,'start');
      else {
        // Measure the last blocks first, then include the space below the
        // final line so resizing can keep the reader at the actual end.
        view.scrollToIndex(view.count()-1,'end');
        page.scrollTop = page.scrollHeight;
      }
    };
    try {
      view.setDocument(li,blocks,true);
      if (start) {
        view.scrollToIndex(start,'start');
        view.setScrollTop(view.topOf(start));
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
    const result = text.length>syncLimit ?
      await MF.lexChunked(text,null,4096,()=>!current(),opts) : MF.lex(text,opts);
    if (!current() || !result) return;
    opts.refs = MF.collectRefDefs(result.li,result.blocks);
    const reading = await MF.work.inSlices(readingBlocks(result,opts,text.length,longNote,chapter),current);
    if (current() && reading) return typeset(reading,opts,page,body,'这篇笔记没有可预览的正文。');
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
        const reading = await MF.work.inSlices(contents(note,opts),current);
        if (current() && reading) release = typeset(reading,opts,page,body);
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
