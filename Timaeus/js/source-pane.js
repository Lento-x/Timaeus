/* One virtualized text document. Convert changes back to model block ranges
 * only at a checkpoint, never as the cursor crosses a Markdown boundary. */
(function (global) {
  'use strict';
  const MF = global.MF;
  class SourcePane {
    constructor(app) {
      this.app = app;
      const root = document.getElementById('source-pane');
      this.root = root;
      this.marks = [];
      this.cm = CodeMirror(root, {
        dragDrop:false, mode:'markdown', lineNumbers:true, lineWrapping:true, styleActiveLine:true,
        indentUnit:2, tabSize:4, viewportMargin:8, maxHighlightLength:5000,
        screenReaderLabel:'Markdown 源码', extraKeys:{
          Tab: cm => cm.somethingSelected() ? cm.indentSelection('add') : cm.replaceSelection('  '),
          'Ctrl-]': cm => cm.indentSelection('add'),
          'Ctrl-[': 'indentLess',
          'Ctrl-U':() => app.dispatch('underline'),
          'Shift-Tab':'indentLess', 'Ctrl-Z':() => app.undo(), 'Ctrl-Y':() => app.redo(),
          'Shift-Ctrl-Z':() => app.redo()
        }
      });
      const cm = this.cm;
      cm.on('beforeChange', (_, change) => {
        // Track unaffected lines from both ends. Offsets after the change
        // may shift, but the number of untouched lines at the end does not.
        this.prefix = Math.min(this.prefix, change.from.line);
        this.suffix = Math.min(this.suffix, cm.lineCount() - change.to.line - 1);
      });
      cm.on('changes', () => {
        if (!this.active || this.loading) return;
        this.clearHits();
        this.pending = !cm.isClean(this.generation);
        app.syncDirty();
        app.updateTitle();
        app.scheduleAutoSave();
        this.schedule();
      });
      cm.on('cursorActivity', () => { if (this.active && !this.loading) this.updatePosition(); });
      cm.on('viewportChange', () => {
        if (this.active && !this.loading && app.finder?.isOpen()) app.finder.paintHighlights();
      });
      cm.on('scroll', () => {
        if (!this.active || this.loading) return;
        app.updateScrollStatus();
        app.updateOutlineActive(this.firstBlock());
      });
      cm.on('paste', (_, event) => {
        const image = Array.from(event.clipboardData?.files || []).find(f => /^image\//i.test(f.type));
        if (!image || event.defaultPrevented) return;
        event.preventDefault();
        this.pasteImage(image);
      });
      const input = cm.getInputField();
      input.addEventListener('compositionstart', () => { this.composing = true; });
      input.addEventListener('compositionend', () => { this.composing = false; this.schedule(); });
      new ResizeObserver(() => { if (this.active) cm.refresh(); }).observe(root);
    }

    pasteImage(file) {
      const cm = this.cm, doc = cm.getDoc(), gen = cm.changeGeneration();
      const anchor = cm.getCursor('anchor'), head = cm.getCursor('head');
      // Never replace a different selection if the save dialog ran asynchronously.
      return this.app.editor.pasteImageFile(file,null,{
        isCurrent: () => this.active && doc === cm.getDoc() && cm.isClean(gen) &&
          !CodeMirror.cmpPos(anchor,cm.getCursor('anchor')) && !CodeMirror.cmpPos(head,cm.getCursor('head')),
        insert: src => this.app.insertBlock('![](' + src + ')')
      });
    }
    get active() { return this.app.mode === 'source'; }
    schedule() {
      clearTimeout(this.timer);
      if (this.pending) this.timer = setTimeout(() => this.commit(), 900);
    }
    reset() {
      clearTimeout(this.timer);
      this.prefix = this.suffix = Infinity;
      this.pending = false;
      this.cm.clearHistory();
      this.generation = this.cm.changeGeneration(true);
    }
    load(line = 0, focus = false) {
      const cm = this.cm;
      this.loading = true;
      this.clearHits();
      this.root.classList.remove('hidden');
      const raw = this.app.doc.serialize();
      this.eol = raw.match(/\r?\n/)?.[0] || '\n';
      // A base64 data URI can be hundreds of thousands of characters long.
      cm.setOption('lineWrapping', !raw.split('\n').some(line => line.length > 16000));
      cm.swapDoc(new CodeMirror.Doc(raw, 'markdown'));
      this.reset();
      this.loading = false;
      cm.refresh();
      this.goto(line, focus);
    }
    hide() {
      clearTimeout(this.timer);
      this.clearHits();
      this.root.classList.add('hidden');
      this.cm.swapDoc(new CodeMirror.Doc('','markdown'));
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
      this.app.dom.stBlocks.textContent = '行 ' + (pos.line+1) + '，列 ' + (pos.ch+1);
    }
    returnLine() {
      const cm = this.cm, {top,clientHeight} = cm.getScrollInfo();
      const caret = cm.cursorCoords(null,'local');
      return caret.bottom > top && caret.top < top + clientHeight ?
        cm.getCursor().line : cm.lineAtHeight(top,'local');
    }
    firstBlock() {
      if (!this.active) return null;
      return this.app.doc.sourceLines.indexAt(this.cm.lineAtHeight(this.cm.getScrollInfo().top,'local'));
    }
    progress() {
      const s = this.cm.getScrollInfo();
      return s.top / Math.max(1,s.height - s.clientHeight);
    }
    patch() {
      const {doc} = this.app, cm = this.cm;
      const first = doc.sourceLines.indexAt(this.prefix);
      const endLine = doc.totalSourceLines() - this.suffix - 1;
      let last = doc.sourceLines.indexAt(endLine);
      // A leading editable empty paragraph occupies no source bytes. Its
      // following separator owns line zero and must be in this replacement.
      while (last + 1 < doc.blockCount() && doc.sourceLines.prefix(last + 1) <= endLine) last++;
      const start = doc.sourceLineOf(first) - 1;
      const end = last + 1 === doc.blockCount() ? cm.lineCount() :
        doc.sourceLineOf(last + 1) - 1 + cm.lineCount() - doc.totalSourceLines();
      const text = cm.getRange({line:start,ch:0},{line:end,ch:0});
      const old = doc.serialize(first,last-first+1);
      // Keep CRLF and mixed separators on unchanged lines. A virtual final
      // character makes adding/removing the terminal newline an ordinary edit.
      const raw = old.includes('\n') ?
        MF.Editor._internal.restoreRawSeparators(old + '#',text + '#').slice(0,-1) :
        text.replace(/\n/g,this.eol);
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
        const p = this.patch();
        const receipt = p.raw !== p.old && app.doc.mergeBlocks(p.first,p.last,p.raw);
        if (p.raw !== p.old && !receipt?.ok) throw Error('Source edit rejected');
        this.reset();
        if (receipt) app._applyModelReceipt(receipt,{fromSource:true});
        else app.syncDirty();
        app.updateTitle();
        return true;
      } catch (error) {
        console.error(error);
        app.toast('无法写回源码，已保留编辑内容。','error');
        return false;
      }
    }
    history(undo) {
      if (this.composing) return false;
      const key = undo ? 'undo' : 'redo';
      if (this.cm.historySize()[key]) {
        this.cm[key]();
        return true;
      }
      return false;
    }
    format(kind) {
      const cm = this.cm;
      if (this.composing) return false;
      if (kind === 'indent' || kind === 'outdent') {
        cm.indentSelection(kind === 'indent' ? 'add' : 'subtract');
        cm.focus();
        return true;
      }
      if (MF.sourceFormat.kinds.test(kind)) {
        const doc = this.app.doc, a = cm.getCursor('from'), z = cm.getCursor('to');
        const reversed = CodeMirror.cmpPos(cm.getCursor('anchor'), cm.getCursor('head')) > 0;
        // Include enclosing fences and list ancestors. Pending changes can
        // open a fence anywhere above the selection, invalidating model offsets.
        const first = this.pending ? 0 : doc.sourceLines.indexAt(a.line);
        const last = this.pending ? doc.blockCount() : doc.sourceLines.indexAt(z.line) + 1;
        const base = doc.sourceLineOf(first) - 1;
        const limit = last >= doc.blockCount() ? cm.lastLine() : doc.sourceLineOf(last) - 2;
        const text = cm.getRange({line:base,ch:0}, {line:Math.max(limit,z.line),ch:null});
        const index = new MF.LineIndex(text);
        const offset = p => index.lineStart(p.line - base) + p.ch;
        const change = MF.sourceFormat.plan(text, offset(a), offset(z), kind, this.app.renderOpts(), base);
        if (change) cm.operation(() => {
          const start = {line:a.line, ch:0};
          const end = {line:z.line - Number(!z.ch && z.line > a.line), ch:null};
          cm.replaceRange(change.value, start, end, 'format');
          const pos = n => {
            if (n > change.from + change.value.length) return z;
            const rows = change.value.slice(0,n-change.from).split('\n');
            return {line:a.line+rows.length-1, ch:rows.at(-1).length};
          };
          const left = pos(change.start), right = pos(change.end);
          cm.setSelection(reversed ? right : left, reversed ? left : right);
        });
        cm.focus();
        return true;
      }
      const from = {line:cm.getCursor('from').line,ch:0};
      const to = {line:cm.getCursor('to').line,ch:null};
      // Reuse the Markdown toolbar transforms on just the selected lines.
      const input = document.createElement('textarea');
      input.value = cm.getRange(from,to);
      const start = cm.getCursor('from').ch;
      input.setSelectionRange(start,start + cm.getSelection().length);
      if (!this.app.editor.applyRawFormat(kind,input)) return false;
      const pos = n => {
        const lines = input.value.slice(0,n).split('\n');
        return {line:from.line + lines.length - 1,ch:lines.at(-1).length};
      };
      cm.operation(() => {
        cm.replaceRange(input.value,from,to,'format');
        cm.setSelection(pos(input.selectionStart),pos(input.selectionEnd));
      });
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
        const bounds = m => {
          const raw = doc.serialize(m.idx,1);
          const point = i => {
            const lines = raw.slice(0,i).split('\n');
            return {line:doc.sourceLineOf(m.idx) + lines.length - 2,ch:lines.at(-1).length};
          };
          return [point(m.offset),point(m.offset + m.length)];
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
