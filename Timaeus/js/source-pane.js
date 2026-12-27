/* CodeMirror groups input. The document owns undo, including after save. */
(function (global) {
  'use strict';
  const MF = global.MF;
  const REPLAY = 'timaeus-history';

  function bookmark(cm) {
    const primary = cm.getCursor('head');
    const source = cm.listSelections().map(({anchor,head}) => ({anchor,head}));
    return {source, primary:source.findIndex(r => !CodeMirror.cmpPos(r.head,primary))};
  }

  // Typing and IME updates often replace only the text just inserted.
  // Fold these into the same replacement instead of rebuilding a long line
  // for every keystroke at the next checkpoint.
  function appendChange(changes, change) {
    const last = changes.at(-1), {from,to,text,removed} = change;
    if (last?.text.length === 1 && text.length === 1 && from.line === last.from.line && to.line === from.line) {
      const a = from.ch - last.from.ch, z = to.ch - last.from.ch, value = last.text[0];
      if (a >= 0 && z <= value.length && value.slice(a,z) === removed[0]) {
        changes[changes.length-1] = {...last,text:[value.slice(0,a) + text[0] + value.slice(z)]};
        return;
      }
    }
    changes.push(change);
  }

  // Changes use the coordinates just before each replacement. Keep the
  // delimiters themselves between the lines, including on duplicate lines.
  function replaceLines(raw, start, changes, eol) {
    // Even positions hold line bodies, odd positions their exact endings.
    let parts = raw.split(/(\r\n?|\n)/);
    for (const {from,to,text,removed} of changes) {
      const a = 2 * (from.line - start), z = 2 * (to.line - start);
      if (a < 0 || z >= parts.length || from.ch > parts[a].length || to.ch > parts[z].length) {
        throw Error('Source range outside the document');
      }
      const left = parts[a].slice(0,from.ch), right = parts[z].slice(to.ch);
      const old = a === z ? parts[a].slice(from.ch,to.ch) :
        parts[a].slice(from.ch) + parts.slice(a+1,z).join('') + parts[z].slice(0,to.ch);
      if (old.replace(/\r\n?/g,'\n') !== removed.join('\n')) {
        throw Error('Source range no longer matches the document');
      }
      if (a === z && text.length === 1) {
        parts[a] = left + text[0] + right;
      } else {
        const insert = MF.blockSyntax.restoreLineEndings(old,text.join('\n'),eol);
        const lines = (left + insert + right).split(/(\r\n?|\n)/);
        parts = parts.slice(0,a).concat(lines,parts.slice(z+1));
      }
    }
    if (parts.includes('\r')) {
      for (let i=3; i<parts.length; i+=2) {
        parts[i] = MF.blockSyntax.separateEnding(parts[i-2],parts[i-1],parts[i]);
      }
    }
    return parts.join('');
  }

  const BATCH_LINES = 16384;
  // The line index already has each LF and CRLF boundary. Fall back to
  // CodeMirror for a batch with standalone CR, including a final CR that
  // LineIndex.get() would otherwise strip as a terminator.
  function indexedBatch(index,start,end) {
    const lines = [];
    for (let i = start; i < end; i++) {
      const line = index.get(i);
      if (line.includes('\r')) return null;
      lines.push(line);
    }
    if (end < index.count) lines.push('');
    else if (index.text.endsWith('\r')) return null;
    return lines;
  }

  // Check wrapping on the lines CodeMirror will display.
  function* splitSource(raw, index) {
    const batches = [];
    let wrap = true, bareCR = false;
    const count = index?.count || 1;
    for (let i = 0; i < count; i += BATCH_LINES) {
      const end = Math.min(i+BATCH_LINES,count);
      let lines = index && indexedBatch(index,i,end);
      if (!lines) {
        const part = index ? index.sliceLines(i,end) : raw;
        lines = CodeMirror.splitLines(part);
        bareCR ||= /\r(?!\n)/.test(part);
      }
      batches.push(lines);
      if (wrap && lines.some(line => line.length > 16000)) wrap = false;
      yield .25 * end/count;
    }
    return {batches,wrap,bareCR,eol:raw.match(/\r\n?|\n/)?.[0] || '\n'};
  }

  class SourcePane {
    static large(lines) { return lines >= 2*BATCH_LINES; }
    constructor(app) {
      this.app = app;
      const root = document.getElementById('source-pane');
      this.root = root;
      this.marks = [];
      this.cm = CodeMirror(null, {
        dragDrop:false, mode:'markdown', lineNumbers:true, lineWrapping:true, styleActiveLine:true,
        indentUnit:2, tabSize:4, viewportMargin:8, maxHighlightLength:5000, workTime:8, workDelay:18,
        screenReaderLabel:'Markdown 源码', extraKeys:{
          Tab: cm => cm.somethingSelected() ? cm.indentSelection('add') : cm.replaceSelection('  '),
          'Ctrl-]': cm => cm.indentSelection('add'),
          'Ctrl-[': 'indentLess',
          'Alt-Left': () => !app._trail.length || this.composing ? CodeMirror.Pass : app.returnToReading(),
          'Ctrl-U':() => app.dispatch('underline'),
          'Shift-Tab':'indentLess', 'Ctrl-Z':() => app.undo(), 'Ctrl-Y':() => app.redo(),
          'Shift-Ctrl-Z':() => app.redo()
        }
      });
      const cm = this.cm;
      cm.on('beforeChange', (_, change) => {
        if (!this.active || this.loading || change.origin === REPLAY) return;
        if (!change.text[0] && change.text.length === 1 && !CodeMirror.cmpPos(change.from,change.to)) return;
        this.before ??= bookmark(cm);
      });
      cm.on('changes', (_, changes) => {
        if (!this.active || this.loading) return;
        changes = changes.filter(change => change.origin !== REPLAY);
        if (!changes.length) return;
        if (this.composing) {
          for (const change of changes) appendChange(this.preedit.changes,change);
          this.before = null;
          return;
        }
        this.accept(changes,cm.historySize().undo,this.before);
        if (this.app.notes?.picker) {
          const typed = changes.length===1 && changes[0].origin==='+input';
          this.app.notes.picker.typed(typed ? changes[0].text.join('\n') : '');
        }
        this.before = null;
      });
      cm.on('cursorActivity', () => {
        if (!this.active || this.loading) return;
        this.reading = false;
        this.updatePosition();
      });
      cm.on('viewportChange', () => {
        if (this.active && !this.loading && app.finder?.isOpen()) app.finder.paintHighlights();
      });
      cm.on('scroll', () => {
        if (this.active && !this.loading) app.updateScrollStatus();
      });
      cm.on('paste', (_, event) => {
        const image = Array.from(event.clipboardData?.files || []).find(f => /^image\//i.test(f.type));
        if (!image || event.defaultPrevented) return;
        event.preventDefault();
        this.pasteImage(image);
      });
      const input = cm.getInputField();
      // CodeMirror puts a zero-height wrapper at the top of the visible line.
      // Keep Chromium from scrolling the IME anchor up inside that wrapper.
      input.parentElement.style.overflow = 'clip';
      input.style.bottom = '-1lh';
      input.addEventListener('compositionstart', () => {
        if (this.composing || !this.active) return;
        cm.changeGeneration(true);
        this.preedit = {before:bookmark(cm),changes:[],reading:this.reading};
        this.composing = true;
      });
      input.addEventListener('compositionend', e => {
        if (!this.composing) return;
        const {changes,before,reading} = this.preedit;
        this.preedit = null;
        this.composing = false;
        this.before = null;
        if (e.data === '') {
          // CodeMirror has already deleted the old selection. Invert only
          // the IME changes, preserving pending work and the redo branch.
          cm.operation(() => {
            for (const change of changes.reverse()) {
              cm.replaceRange(change.removed,change.from,CodeMirror.changeEnd(change),REPLAY);
            }
            cm.setSelections(before.source,before.primary,{scroll:false});
          });
          this.reading = reading;
          this.schedule();
          app._resumeAutoSave();
        } else if (changes.length) {
          this.accept(changes,cm.historySize().undo,before);
        }
        this.app.notes?.picker?.typed('');
        cm.changeGeneration(true);
      });
      this.resizeObserver = new ResizeObserver(() => {
        if (this.active && this.resized) this.layout();
      });
    }

    get resized() {
      return this.root.clientWidth !== this.width || this.root.clientHeight !== this.height;
    }

    layout(opening = false) {
      // refresh() replaces measured wrapped heights with estimates. Opening
      // already did this once, before placing the cursor. During a real
      // resize, keep the visible line without touching the selection or IME.
      const saved = !opening && this.livePosition();
      this.width = this.root.clientWidth;
      this.height = this.root.clientHeight;
      this.cm.refresh();
      if (saved && saved.y != null) this.align(saved.source[saved.primary].head,saved.y);
    }

    align(pos,y) {
      const cm = this.cm;
      // The first scroll can materialize previously estimated long lines.
      const target = () => cm.cursorCoords(pos,'local').top-y;
      const top = target();
      cm.scrollTo(null,top);
      const measured = target();
      if (Math.abs(measured-top)>1) cm.scrollTo(null,measured);
      // Near either end CodeMirror can run out of page before reaching
      // the requested height. That limit is not a scroll by the author.
      const actual = cm.getScrollInfo().top;
      this.clamped = Math.abs(measured-actual)>1 ?
        {line:pos.line,local:measured+y,top:actual,y} : null;
    }

    selectionCheck() {
      if (this.composing) return () => false;
      const cm = this.cm, doc = cm.getDoc(), gen = cm.changeGeneration();
      const saved = bookmark(cm);
      return () => {
        if (!this.active || this.composing || doc !== cm.getDoc() || !cm.isClean(gen)) return false;
        const live = bookmark(cm);
        return saved.primary === live.primary && saved.source.length === live.source.length &&
          saved.source.every(({anchor,head},i) => !CodeMirror.cmpPos(anchor,live.source[i].anchor) &&
            !CodeMirror.cmpPos(head,live.source[i].head));
      };
    }
    pasteImage(file) {
      return this.app.editor.pasteImageFile(file,null,{
        isCurrent:this.selectionCheck(),insert:src => this.app.insertBlock('![](' + src + ')')
      });
    }
    get active() { return this.app.mode === 'source'; }
    get pending() { return !!this.steps?.length; }
    accept(changes,depth,before) {
      this.reading = false;
      this.clearHits();
      this.record(changes,depth,before,bookmark(this.cm));
      this.app.reportDraft();
      this.schedule();
    }
    endTypingGroup() {
      if (this.pending && !this.composing) this.cm.changeGeneration(true);
    }
    record(changes,depth,before,after) {
      // Use CodeMirror's grouping except for inserted line breaks. Enter
      // stands alone, typing over a multiline selection still forms a word.
      const boundary = changes.some(c => c.text.length > 1);
      let step = this.steps.at(-1);
      if (!step || step.depth !== depth || boundary) {
        step = {depth,changes:[],carets:{before}};
        this.steps.push(step);
      }
      for (const change of changes) appendChange(step.changes,change);
      step.carets.after = after;
      if (boundary) this.cm.changeGeneration(true);
    }
    schedule() {
      clearTimeout(this.timer);
      if (this.pending) this.timer = setTimeout(() => this.commit(), 900);
    }
    reset() {
      clearTimeout(this.timer);
      this.steps = [];
      this.before = null;
      this.cm.clearHistory();
    }
    releaseDocument() {
      this.clamped = null;
      clearTimeout(this.timer);
      this.clearHits();
      const cm = this.cm;
      // CodeMirror 5 keeps line handles for painting, active-line styling
      // and the last offscreen measurement. Any one can retain the whole
      // document. Move all three to a blank line while it can still render,
      // before hiding the view or changing its wrapping policy.
      cm.operation(() => {
        cm.swapDoc(new CodeMirror.Doc('','markdown'));
        cm.setCursor(0,0);
        cm.cursorCoords(null,'local');
      });
    }
    attach(wrap) {
      const wrapper = this.cm.getWrapperElement();
      if (wrapper.isConnected) this.releaseDocument();
      else this.root.append(wrapper);
      this.root.classList.remove('hidden');
      this.cm.setOption('lineWrapping',wrap);
      this.layout(true);
      this.resizeObserver.observe(this.root);
    }
    // The live page owns focus until the last batch. Reuse its idle source
    // pane to measure each batch once. When another book is already being
    // edited in source, leave that pane alone and build a detached Doc.
    *prepare(raw, index, attached = false) {
      yield 0;
      if (index && index.text !== raw) index = new MF.LineIndex(raw);
      const {batches,...info} = yield* splitSource(raw,index);
      if (!index) return {...info,doc:new CodeMirror.Doc(batches[0],'markdown')};
      const cm = this.cm;
      if (attached) {
        this.root.style.visibility = 'hidden';
        this.attach(info.wrap);
      }
      const doc = attached ? cm.getDoc() : new CodeMirror.Doc('','markdown');
      for (let i = 0; i < batches.length; i++) {
        const append = () => {
          // A non-final batch owns its newline and ends with an empty line.
          doc.replaceRange(batches[i],{line:doc.lastLine(),ch:0});
          doc.setCursor(0,0,{scroll:false});
          doc.clearHistory();
        };
        if (attached) cm.operation(append);
        else append();
        batches[i] = null;
        yield .25 + .75 * (i+1)/batches.length;
      }
      return {...info,doc};
    }
    load(line = 0, focus = false, position, prepared) {
      const cm = this.cm;
      const ready = prepared?.doc === cm.getDoc();
      this.loading = true;
      try {
        const data = prepared || MF.work.finish(this.prepare(this.app.doc.serialize()));
        this.eol = data.eol;
        this.bareCR = data.bareCR;
        if (!ready) this.attach(data.wrap);
        else if (this.resized) this.layout(true);
        if (this.bareCR) position = null;
        this.root.style.visibility = '';
        // A first layout at the head of a book is wasted when the reader
        // is halfway through it. Give CodeMirror both changes together.
        cm.operation(() => {
          if (!ready) cm.swapDoc(data.doc);
          this.reset();
          // As in the live editor, focus an empty selection first. Publish
          // the restored selection to the IME once, at the end of the operation.
          if (focus) cm.focus();
          if (position) this.restorePosition({...position,y:null});
          else this.goto(line,false);
        });
      } finally { this.loading = false; }
      if (position?.y != null) this.align(cm.getCursor(),position.y);
      this.reading = !position || !!position.reading;
    }
    hide() {
      this.resizeObserver.disconnect();
      try { this.releaseDocument(); }
      finally {
        this.root.style.visibility = '';
        this.root.classList.add('hidden');
        // Detaching the input also releases Chromium's native editing history.
        this.cm.getWrapperElement().remove();
      }
    }
    goto(line, focus = true, ch = 0) {
      const cm = this.cm;
      line = Math.min(Math.max(0,line),cm.lastLine());
      cm.setCursor(line,ch);
      cm.scrollTo(0,line ? cm.heightAtLine(line,'local') : 0);
      if (focus) cm.focus();
    }
    updatePosition() {
      const pos = this.cm.getCursor();
      this.app.dom.stPosition.textContent = '行 ' + (pos.line+1) + '，列 ' + (pos.ch+1);
    }
    restorePosition({source,primary,y,reading}) {
      const cm = this.cm;
      cm.setSelections(source,primary,{scroll:false});
      cm.scrollIntoView(cm.getCursor(),60);
      if (y != null) this.align(cm.getCursor(),y);
      // setSelections fires cursorActivity, which normally starts editing.
      // Explicitly returning to a reading point must stay in reading mode.
      this.reading = !!reading;
    }
    livePosition() {
      const cm = this.cm, {top,height,clientHeight} = cm.getScrollInfo();
      const caret = cm.cursorCoords(null,'local');
      if (caret.bottom > top && caret.top < top + clientHeight) {
        // The top margin of the first line and the position of a line in
        // a short document are dictated by the source pane's own padding.
        const fixed = height <= clientHeight ||
          (!top && !cm.getCursor().line && Math.abs(caret.top-cm.heightAtLine(0,'local')) < 1);
        const edge = this.clamped;
        const sameRow = edge && edge.top === top && edge.line === cm.getCursor().line && Math.abs(edge.local-caret.top) < 1;
        const y = sameRow ? edge.y : fixed ? undefined : caret.top-top;
        return {...bookmark(cm),y,reading:this.reading};
      }
      if (cm.somethingSelected()) return bookmark(cm);
      const {line,ch} = cm.coordsChar({left:18,top:top+32},'local');
      const head = {line,ch};
      return {source:[{anchor:head,head}],primary:0,reading:true,y:cm.cursorCoords(head,'local').top-top};
    }
    firstBlock() {
      if (!this.active) return null;
      return this.app.doc.sourceLines.indexAt(this.cm.lineAtHeight(this.cm.getScrollInfo().top,'local'));
    }
    progress() {
      const s = this.cm.getScrollInfo();
      return s.top / Math.max(1,s.height - s.clientHeight);
    }
    patch(changes = this.steps.flatMap(step => step.changes)) {
      const {doc} = this.app;
      let prefix = Infinity, endLine = 0, delta = 0;
      for (const {from,to,text} of changes) {
        prefix = Math.min(prefix,from.line);
        endLine = Math.max(endLine,to.line - delta);
        delta += text.length - 1 - (to.line - from.line);
      }
      // The model indexes LF. Only legacy files with lone CR need the
      // entire range to use the same line coordinates as CodeMirror.
      let first = this.bareCR ? 0 : doc.sourceLines.indexAt(prefix);
      let last = this.bareCR ? doc.blockCount()-1 : doc.sourceLines.indexAt(endLine);
      // Empty paragraphs have no bytes. The preceding separator can own
      // trailing spaces at EOF, and the following one can own line zero.
      if (first && doc.getBlock(first).empty && doc.getBlock(first-1).type === 'blank') first--;
      while (last + 1 < doc.blockCount() && doc.sourceLines.prefix(last + 1) <= endLine) last++;
      const start = doc.sourceLineOf(first) - 1;
      const old = doc.serialize(first,last-first+1);
      const raw = replaceLines(old,start,changes,this.eol);
      return {first,last,raw,old};
    }
    snapshot() {
      const doc = this.app.doc;
      if (!this.pending) return doc.serialize();
      const p = this.patch();
      return doc.serialize(0,p.first) + p.raw + doc.serialize(p.last+1);
    }
    commit() {
      if (this.composing) return false;
      if (!this.pending) return true;
      const app = this.app;
      try {
        while (this.pending) {
          const {changes,carets} = this.steps[0];
          const p = this.patch(changes);
          const receipt = p.raw !== p.old && app.doc.mergeBlocks(p.first,p.last,p.raw,{history:{carets}});
          if (p.raw !== p.old && !receipt?.ok) throw Error('Source edit rejected');
          // Each accepted operation advances the base of the next. If a
          // later write fails, retry only the uncommitted remainder.
          this.steps.shift();
          if (receipt) app._applyModelReceipt(receipt,{fromSource:true});
        }
      } catch (error) {
        console.error(error);
        app.toast('无法写回源码，已保留编辑内容。','error');
        return false;
      }
      // The pane has no unaccepted steps at this point. A notification
      // failure cannot undo the checkpoint or cause it to be retried.
      try { this.reset(); app.reportDraft(); }
      catch (error) {
        console.error('Source checkpoint notification failed',error);
        app.toast('修改已保留，源码视图未能完全更新。请手动保存。','error');
      }
      return true;
    }
    applyHistoryPatch(patch) {
      if (!patch || this.bareCR) return false;
      const cm = this.cm, from = {line:patch.line,ch:0};
      const old = patch.old.replace(/\r\n/g,'\n'), rows = old.split('\n');
      const to = {line:patch.line+rows.length-1,ch:rows.at(-1).length};
      if (cm.getRange(from,to) !== old) return false;
      this.clearHits();
      cm.replaceRange(patch.raw,from,to,REPLAY);
      this.reset();
      return true;
    }
    refresh({caret,sourcePatch}) {
      const cm = this.cm, pos = cm.getCursor(), scroll = cm.getScrollInfo();
      let applied;
      try {
        applied = this.applyHistoryPatch(sourcePatch);
      } catch (error) {
        // The model already moved to the new revision. Rebuild from there.
        console.error('Source view patch failed',error);
      }
      if (!applied) this.load(pos.line);
      const position = caret?.source ? caret : !this.bareCR && this.app.editor.sourcePosition(caret);
      if (position) this.restorePosition(position);
      else {
        cm.setCursor(pos);
        cm.scrollTo(scroll.left,scroll.top);
      }
    }
    placeObject(kind) {
      const {cm,app} = this;
      const refuse = () => {
        app.toast('无法在此处插入独立区块，请选择正文或完整的区块。');
        return false;
      };
      if (this.bareCR || cm.listSelections().length !== 1) return refuse();
      if (!this.commit()) return false;
      const a = cm.getCursor('from'), end = cm.getCursor('to');
      const z = !end.ch && end.line > a.line ? {line:end.line-1,ch:cm.getLine(end.line-1).length} : end;
      const plan = MF.sourceFormat.objectPlan(app.doc,a,z,kind,app.renderOpts());
      if (!plan) return refuse();
      const {first,last,parts,caret,line,old} = plan;
      const carets = {before:bookmark(cm),after:{source:[{anchor:caret,head:caret}]}};
      let receipt;
      try {
        receipt = app.doc.replaceWithBlocks(first,last,parts,{carets});
      } catch (error) {
        console.error('Cannot place object',error);
      }
      if (!receipt) return refuse();
      if (receipt.changed) {
        receipt.caret = carets.after;
        receipt.sourcePatch = {line,old,raw:app.doc.serialize(first,receipt.insertedCount)};
        app._applyModelReceipt(receipt);
      } else cm.setCursor(caret);
      cm.focus();
      return true;
    }
    format(kind) {
      const cm = this.cm;
      if (this.composing) return false;
      if (MF.sourceFormat.objectKinds.test(kind)) return this.placeObject(kind);
      if (kind === 'indent' || kind === 'outdent') {
        cm.indentSelection(kind === 'indent' ? 'add' : 'subtract');
        cm.focus();
        return true;
      }
      const a = cm.getCursor('from'), z = cm.getCursor('to');
      const reversed = CodeMirror.cmpPos(cm.getCursor('anchor'), cm.getCursor('head')) > 0;
      const replace = (to,value,start,end) => cm.operation(() => {
        cm.replaceRange(value,{line:a.line,ch:0},to,'format');
        const index = new MF.LineIndex(value);
        const left = index.position(start,a.line);
        const right = end > value.length ? z : index.position(end,a.line);
        cm.setSelection(reversed ? right : left,reversed ? left : right);
      });
      if (MF.sourceFormat.kinds.test(kind)) {
        const doc = this.app.doc;
        // Include enclosing fences and list ancestors. Pending changes can
        // open a fence anywhere above the selection, invalidating model offsets.
        const first = this.pending ? 0 : doc.sourceLines.indexAt(a.line);
        const last = this.pending ? doc.blockCount() : doc.sourceLines.indexAt(z.line) + 1;
        const base = doc.sourceLineOf(first) - 1;
        const limit = last >= doc.blockCount() ? cm.lastLine() : doc.sourceLineOf(last) - 2;
        const text = cm.getRange({line:base,ch:0}, {line:Math.max(limit,z.line),ch:null});
        const index = new MF.LineIndex(text);
        const offset = p => index.lineStart(p.line - base) + p.ch;
        const change = MF.sourceFormat.plan(index,offset(a),offset(z),kind,this.app.renderOpts(),base);
        if (change) {
          const to = {line:z.line - Number(!z.ch && z.line > a.line),ch:null};
          replace(to,change.value,change.start-change.from,change.end-change.from);
        }
      } else {
        // Reuse the Markdown toolbar transforms on just the selected lines.
        const input = document.createElement('textarea'), to = {line:z.line,ch:null};
        input.value = cm.getRange({line:a.line,ch:0},to);
        input.setSelectionRange(a.ch,a.ch+cm.getSelection().length);
        if (!this.app.editor.applyRawFormat(kind,input)) return false;
        replace(to,input.value,input.selectionStart,input.selectionEnd);
      }
      cm.focus();
      return true;
    }
    clearHits() {
      if (this.marks.length) this.cm.operation(() => this.marks.splice(0).forEach(m => m.clear()));
    }
    highlight(finder, jump) {
      if (this.pending || this.loading || this.painting) return;
      this.painting = true;
      try {
        const cm = this.cm, doc = this.app.doc;
        const active = finder.matches[finder.matchPos];
        let block, index, base;
        const bounds = m => {
          if (block !== m.idx) {
            block = m.idx;
            index = new MF.LineIndex(doc.serialize(block,1));
            base = doc.sourceLineOf(block)-1;
          }
          return [index.position(m.offset,base),index.position(m.offset+m.length,base)];
        };
        cm.operation(() => {
          this.clearHits();
          if (active && jump) {
            const [from,to] = bounds(active);
            cm.setSelection(from,to,{scroll:false});
            cm.scrollIntoView({from,to},60);
          }
          const {from,to} = cm.getViewport();
          const last = doc.sourceLines.indexAt(to);
          for (let i = doc.sourceLines.indexAt(from); i <= last; i++) {
            for (const m of finder.byBlock.get(i) || []) {
              if (this.marks.length >= 500) break;
              if (m !== active) this.marks.push(cm.markText(...bounds(m),{className:'source-hit'}));
            }
          }
          if (active) this.marks.push(cm.markText(...bounds(active),{className:'source-current'}));
        });
      } finally { this.painting = false; }
    }
  }
  MF.SourcePane = SourcePane;
})(globalThis);
