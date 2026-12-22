/* Timaeus - application controller.
 * Wires the block lexer, Fenwick virtualizer and Typora-grade WYSIWYG editor.
 * The document model is a list of blocks over an immutable original text:
 * untouched blocks index the original, edited blocks carry their own raw
 * source, so edits are O(block) and 10MB+ documents stay instant. */
(function (global) {
  'use strict';
  var MF = global.MF;
  var PF = global.PF;
  function byId(id) { return document.getElementById(id); }

  var DEFAULTS = {
    fontSize: 16, lineWidth: 740, clickMode: 'single',
    recovery: false, autoSave: false, hideRecent: false, smartPasteSpaces: true, focusMode: false, typewriter: false, showToolbar: true,
    tables: true, tasks: true, strike: true, autolink: true,
    mark: true, footnotes: true, math: true, frontmatter: true, html: true, sanitize: true,
    theme: 'light'
  };
  var EXTENSION_PRESETS = {
    extCM: { tables: false, tasks: false, strike: false, autolink: false, mark: false, footnotes: false, math: false, frontmatter: false, html: true },
    extGFM: { tables: true, tasks: true, strike: true, autolink: true, mark: false, footnotes: true, math: false, frontmatter: false, html: true },
    extAll: { tables: true, tasks: true, strike: true, autolink: true, mark: true, footnotes: true, math: true, frontmatter: true, html: true }
  };
  var THEME_NAMES = { light: '浅色', dark: '深色', sepia: '护眼', paper: '学术纸面', terminal: '终端', newsprint: '报纸', pastel: '柔彩', nord: '冷灰', ink: '高对比' };
  var BT = String.fromCharCode(96); var FENCE = BT + BT + BT;


  function App() {
    this.doc = new MF.DocumentModel();
    this.filePath = null;
    this.fileName = '未命名.md';
    this.fileMtime = null;
    this.baseUrl = '';
    this._imageBases = new Set();
    this.folderData = null;
    this.sidebarTab = 'outline';
    this.dirty = false;
    this._savedRevision = 0;
    this._docId = 0;
    this._trail = [];
    this._openToken = 0;
    this._countsToken = 0;
    this._folderRequest = 0;
    this._recentRequest = 0;
    this._mermaidSeq = 0;
    this._activeSave = null;
    this._saveQueue = [];
    this._autoSaveT = null;
    this._autoSavePending = false;
    this._transitioning = false;
    this._modalResolve = null;
    this.mode = 'live';
    this.settings = Object.assign({}, DEFAULTS);
    this.finder = null;
    this._nativePrompt = global.prompt;
    this.outline = [];
    this._outlineView = null;
    this.outlineQuery = '';
    this.filesQuery = '';
    this.helpCat = 'all';
    this.helpQuery = '';
    this.formatContext = {};
    this.openMenu = null;
    this._ctxTable = null;
    this._lastOpenMs = 0;
    this.dom = {};
    this.virt = null;
    this.editor = null;
  }

  // Object-valued fields are narrowed separately in document-view.js.
  var documentFields = {
    _revision: 'revision', _changeSeq: 'changeSeq',
    _charCount: 'charCount', _wordCount: 'wordCount', _countsReady: 'countsReady'
  };
  Object.keys(documentFields).forEach(function (key) {
    var field = documentFields[key];
    Object.defineProperty(App.prototype, key, {
      get: function () { return this.doc[field]; }
    });
  });

  Object.defineProperty(App.prototype, 'originalText', {
    get: function () { return this.doc && this.doc.li ? this.doc.li.text : ''; }
  });

  App.prototype.init = function () {
    var self = this, d = this.dom;
    d.toolbar = byId('toolbar');
    d.scroller = byId('scroller'); d.content = byId('write'); d.welcome = byId('welcome');
    d.loading = byId('loading'); d.loadText = byId('load-text'); d.loadBar = byId('load-bar');
    d.outline = byId('outline'); d.outlineList = byId('outline-list'); d.outlineFilter = byId('outline-filter');
    d.paneOutline = byId('pane-outline'); d.paneFiles = byId('pane-files');
    d.tabOutline = byId('tab-btn-outline'); d.tabFiles = byId('tab-btn-files');
    d.folderName = byId('folder-name'); d.filesFilter = byId('files-filter'); d.filesList = byId('files-list');
    d.findbar = byId('findbar'); d.findInput = byId('find-input'); d.findCount = byId('find-count');
    d.findGuide = byId('find-guide');
    d.replaceRow = byId('replace-row'); d.replaceInput = byId('replace-input');
    d.btnFindExpand = byId('btn-find-expand'); d.btnFindCase = byId('btn-find-case');
    d.btnFindWord = byId('btn-find-word'); d.btnFindRegex = byId('btn-find-regex');
    d.btnReplaceOne = byId('btn-replace-one'); d.btnReplaceAll = byId('btn-replace-all');
    d.settings = byId('settings'); d.toast = byId('toast');
    d.revealExport = byId('reveal-export');
    d.floatBar = byId('float-bar'); d.ctxMenu = byId('ctx-menu'); d.statsPopover = byId('stats-popover');
    d.ctxTableSection = byId('ctx-table-section'); d.ctxBlockSection = byId('ctx-block-section');
    d.ctxListSection = byId('ctx-list-section'); d.ctxListDim = byId('ctx-list-dim');
    d.helpModal = byId('help-modal'); d.helpFilter = byId('help-filter'); d.helpBody = byId('help-body');
    d.stFile = byId('st-file'); d.stPath = byId('st-path'); d.stMode = byId('st-mode');
    d.stPosition = byId('st-position'); d.stWords = byId('st-words');
    d.stSave = byId('st-save'); d.stScroll = byId('st-scroll'); d.dirtyDot = byId('dirty-dot');
    d.stChapter = byId('st-chapter'); d.stProgress = byId('st-progress');
    this._saveWarning = byId('save-warning');
    d.draftWarning = byId('draft-warning');
    d.btnSource = byId('btn-source'); d.recentWrap = byId('recent-wrap'); d.recentList = byId('recent-list');
    d.btnUndo = byId('btn-undo'); d.btnRedo = byId('btn-redo'); d.btnFind = byId('btn-find'); d.btnReplace = byId('btn-replace');
    d.btnOutline = byId('btn-outline'); d.btnTheme = byId('btn-theme'); d.btnSettings = byId('btn-settings');
    d.btnSave = byId('btn-save');
    d.back = byId('st-back');
    d.stSource = byId('st-btn-source');
    for (const button of [d.btnFind,d.btnReplace,d.btnSource,d.stSource,d.back]) {
      const command = MF.commands[button.dataset.act];
      button.setAttribute('aria-keyshortcuts',command.aria);
      button.setAttribute('aria-label',command.label);
      button.title = command.label+' ('+command.shortcut+')';
    }
    d.findPrev = d.findbar.querySelector('[data-act="findPrev"]');
    d.findNext = d.findbar.querySelector('[data-act="findNext"]');

    this.content = d.content;
    this.loadSettings();
    this.doc.setSyntax(this.settings);
    this.applySettings();
    this.applyTheme(this.settings.theme);

    this.virt = new MF.Virtualizer({
      scroller: d.scroller, content: d.content, blockView: MF.readDocumentData,
      estimate: b => this.estimate(b),
      create: function (b, i, el) { self.createBlock(b, i, el); },
      onRange: function () { if (self.mode !== 'source') self.updateScrollStatus(); },
      hasDocSelection: function () { return self.editor && self.editor.hasDocSelection(); },
      onRender: function (first, last) {
        if (self.finder && self.finder.isOpen()) self.finder.paintHighlights();
        if (self.editor) {
          self.editor.syncSelectionAfterRender(first, last);
          self.editor.scheduleFloatingTableTools();
        }
      },
      overscanTop: 8, overscanBottom: 12
    });
    this.editor = new MF.Editor({
      doc: {
        getDocId: function () { return self._docId; },
        getRevision: function () { return self.doc.revision; },
        getChangeSeq: function () { return self.doc.changeSeq; },
        getLi: function () { return self.li; },
        getPartitionEpoch: function () { return self.doc.partitionEpoch; },
        sourceLineOf: function (idx) { return self.doc.sourceLineOf(idx); },
        clipboardSteps: (from,to,opts,edges) => MF.clipboardSteps(self.doc,from,to,opts,edges),
        preferredEol: idx => self.doc.preferredEol(idx),
        indexAtLine: function (line) { return self.doc.sourceLines.indexAt(Math.max(0,line-1)); },
        blockCount: function () { return self.doc.blockCount(); },
        getBlock: function (idx) { return MF.readDocumentData(self.doc.getBlock(idx)); },
        getBlockText: function (blockOrIdx) {
          var block = typeof blockOrIdx === 'number' ? self.doc.getBlock(blockOrIdx) : blockOrIdx;
          return MF.blockText(self.doc.li, block);
        },
        indexOfId: function (id) { return self.doc.indexOfId(id); },
        applyEdit: function (idx, newRaw, history) { return self.applyEdit(idx, newRaw, history); },
        replaceWithBlocks(first,last,parts,history) {
          return self._applyTarget(self.doc.replaceWithBlocks(first,last,parts,history));
        },
        retainDraftRedo: (idx,id,initial,steps) => self.doc.retainDraftRedo(idx,id,initial,steps),
        splitBlockIntoTwo: function (idx, leftMd, rightMd, splitOpts) { return self.splitBlockIntoTwo(idx, leftMd, rightMd, splitOpts); },
        appendEmptyParagraphAfter: (idx,ephemeral,history) => self.appendEmptyParagraphAfter(idx,ephemeral,history),
        insertEmptyParagraphBefore: function (idx, headingRaw, history) { return self.insertEmptyParagraphBefore(idx, headingRaw, history); },
        convertBlockToEmptyParagraph: (idx,history) => self.convertBlockToEmptyParagraph(idx,history),
        removeEmptyBlockAt: function (idx) { return self.removeEmptyBlockAt(idx); },
        mergeBlocks: function (firstIdx, lastIdx, mergedRaw, joinTypes, options) { return self.mergeBlocks(firstIdx, lastIdx, mergedRaw, joinTypes, options); },
        canUndo: function () { return self.doc.canUndo(); },
        canRedo: function () { return self.doc.canRedo(); },
        undo: function () { return self.undo(); },
        redo: function () { return self.redo(); }
      },
      viewport: {
        getScroller: function () { return d.scroller; },
        scrollBy: function (deltaY) { return self.virt.scrollBy(deltaY); },
        getScrollTop: function () { return self.virt.getScrollTop(); },
        getContent: function () { return d.content; },
        getMountedElement: function (idx) { return self.virt.getMountedElement(idx); },
        forEachMounted: function (fn) { self.virt.forEachMounted(fn); },
        invalidate: function (idx) { self.virt.invalidate(idx); },
        invalidateAll: function () { self.virt.invalidateAll(); },
        rebuild: () => self.virt.setDocument(self.li,self.doc.blocks,true),
        scrollToIndex: function (idx, align) { return self.virt.scrollToIndex(idx, align); },
        render: function (force, skipReanchor) { self.virt.render(force, skipReanchor); },
        isRendering: function () { return self.virt.isRendering(); },
        scrollToAnchor: function (href) { return self.scrollToAnchor(href); },
        renderMermaid: (...args) => self.renderMermaid(...args)
      },
      ui: {
        getMode: function () { return self.mode; },
        getRenderOpts: function () { return self.renderOpts(); },
        getSettings: function () { return self.settings; },
        isDocumentOpen: function () { return d.welcome.classList.contains('hidden'); },
        isModalOpen: function () { return !!self._modalResolve || self.isSettingsOpen() || !d.helpModal.classList.contains('hidden'); },
        isMenuOpen: function () { return !!self.openMenu; },
        toast: function (msg, type) { self.toast(msg, type); },
        promptInput: function (opts) { return self.promptInput(opts); },
        updateChrome: function () { self.updateChrome(); },
        updateTitle: function () { self.updateTitle(); },
        updateFormatButtons: function (formats) { self.updateFormatButtons(formats); },
        updateFloatingBar: function (sel, view) { self.updateFloatingBar(sel, view); },
        hideFloatingBar: function () { self.hideFloatingBar(); }
      },
      window: {
        saveImage: async function (path, data, ext) {
          var id = self._docId, saved = await PF.saveImage(path, data, ext);
          if (id === self._docId && saved && saved.assetBase) self._imageBases.add(saved.assetBase);
          return saved;
        },
        getFilePath: function () { return self.filePath; },
        isCurrentEditor: function (editor) { return self.editor === editor; },
        onDirtyChange: function () { self.reportDraft(); },
        scheduleAutoSave: function () { self.scheduleAutoSave(); },
        resumeAutoSave: function () { self._resumeAutoSave(); }
      }
    });
    this.finder = new MF.FindReplace({
      doc: {
        getDocId: function () { return self._docId; },
        getRevision: function () { return self.doc.revision; },
        getPartitionEpoch: function () { return self.doc.partitionEpoch; },
        blockCount: function () { return self.doc.blockCount(); },
        getBlock: function (idx) { return MF.readDocumentData(self.doc.getBlock(idx)); },
        getBlockText: function (blockOrIdx) {
          var block = typeof blockOrIdx === 'number' ? self.doc.getBlock(blockOrIdx) : blockOrIdx;
          return MF.blockText(self.doc.li, block);
        },
        searchTextAt: idx => self.doc.searchTextAt(idx),
        sourceLineOf: idx => self.doc.sourceLineOf(idx),
        getBlockCharLen: function (block) { return MF.blockCharLen(self.doc.li, block); },
        indexOfId: function (id) { return self.doc.indexOfId(id); },
        applyEdit: function (idx, newRaw) { return self.applyEdit(idx, newRaw); },
        applyBatchReplace: (replaceBlock,job) => self.applyBatchReplace(replaceBlock,job)
      },
      viewport: {
        getScroller: function () { return d.scroller; },
        scrollBy: function (deltaY) { return self.virt.scrollBy(deltaY); },
        getScrollTop: function () { return self.virt.getScrollTop(); },
        getVisibleRange: function () { return self.virt.visibleRange(); },
        scrollToIndex: function (idx, align) { return self.virt.scrollToIndex(idx, align); },
        invalidate: function (idx) { self.virt.invalidate(idx); },
        render: function (force, skipReanchor) { self.virt.render(force, skipReanchor); },
        forEachMounted: function (fn) { self.virt.forEachMounted(fn); }
      },
      editor: {
        isEditing: function () { return self.sourcePane?.pending || self.editor.isEditing(); },
        source: function () { return self.mode === 'source' ? self.sourcePane : null; },
        getEditingIndex: function () { return self.editor.isEditing() ? self.editor.editing : -1; },
        commit: function () { return self.commitActiveEdit(); },
        setLastIndex: function (idx) { self.editor.lastIndex = idx; },
        focusActive: function () {
          if (self.mode === 'source') return self.sourcePane.cm.focus();
          var el = self.virt.getMountedElement(self.editor.editing);
          var target = el && (el.querySelector('.mf-code-area') || el.querySelector('.mf-math-area') ||
            el.querySelector('.mf-src') || el.querySelector('.mf-view'));
          if (target) target.focus({ preventScroll: true });
          else self.dom.scroller.focus({ preventScroll:true });
        }
      },
      ui: {
        dom: {
          findbar: d.findbar, findGuide: d.findGuide, findInput: d.findInput, replaceRow: d.replaceRow, replaceInput: d.replaceInput,
          findCount: d.findCount, findPrev: d.findPrev, findNext: d.findNext, btnFindCase: d.btnFindCase,
          btnFindWord: d.btnFindWord, btnFindRegex: d.btnFindRegex, btnFindExpand: d.btnFindExpand,
          btnReplace: d.btnReplace, btnReplaceOne: d.btnReplaceOne, btnReplaceAll: d.btnReplaceAll
        },
        getMode: function () { return self.mode; },
        prepareOpen: function () { self.closeMenus(); self.closeSettings(); self.closeOverlaySidebar(); },
        review: async (count,samples) => {
          if (self._modalResolve || self._transitioning) return false;
          return await self.showDialog({
            title:'全部替换 '+count.toLocaleString('zh-CN')+' 处匹配？',
            message:'将逐区块替换“'+self.fileName+'”全文的 Markdown 原稿，包括格式标记、链接地址和代码。可一次撤销。',
            detail:count > samples.length ? '以下抽查首、中、末三处，按原稿显示上下文。' : '',
            samples,buttons:[{id:'cancel',label:'取消',default:true},{id:'replace',label:'全部替换',primary:true}]
          }) === 'replace';
        },
        beginSearch: () => self.beginNavigation('search'),
        rememberOrigin: origin => self.rememberOrigin(origin),
        resumeSearch: origin => self.resumeReading(origin),
        updateChrome: function () { self.updateChrome(); },
        toast: function (msg, type) { self.toast(msg, type); }
      }
    });

    this.bindDialog(); this.bindHelp(); this.bindToolbar(); this.bindMenus(); this.bindContextMenu();
    this.bindKeys(); this.bindDrop(); this.bindFind(); this.bindSidebar(); this.bindZoom();
    this.bindSettings(); this.bindPlatform();

    d.scroller.addEventListener('scroll', function () {
      self.updateScrollStatus();
      if (d.floatBar && !d.floatBar.classList.contains('hidden')) d.floatBar.classList.add('hidden');
      if (self.editor) self.editor.scheduleFloatingTableTools();
      self.saveScrollPosition();
    }, { passive: true });

    d.recentList.addEventListener('click', function (e) {
      var li = e.target.closest('li[data-path]');
      if (!li) return;
      var p = li.getAttribute('data-path');
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('.recent-newwin')) self.newWindow(p);
      else self.openPath(p);
    });
    d.recentList.addEventListener('auxclick', function (e) {
      if (e.button !== 1) return;
      var li = e.target.closest('li[data-path]');
      if (li) { e.preventDefault(); self.newWindow(li.getAttribute('data-path')); }
    });
    this.bindStatus();

    this.buildThemeMenu();
    this.syncSettingsUI();
    this.loadTyporaThemes();
    this.refreshRecent();
    this.updateStatus();
    this.updateTitle();
    global.__app = this;
    this.initRecovery?.();
  };

  /* ---------------- rendering ---------------- */
  App.prototype.renderOpts = function () {
    return { live: true, baseUrl: this.baseUrl, imageBases: this._imageBases, refs: this.refs, katex: this.settings.math && !!global.katex, sanitize: this.settings.sanitize !== false, tables: this.settings.tables !== false, tasks: this.settings.tasks !== false, strike: this.settings.strike !== false, autolink: this.settings.autolink !== false, mark: this.settings.mark !== false, footnotes: this.settings.footnotes !== false, math: this.settings.math !== false, frontmatter: this.settings.frontmatter !== false, html: this.settings.html !== false };
  };

  App.prototype.createBlock = function (b, i, el) {
    el.classList.toggle('mf-empty-block', !!b.empty);
    if (b.type === 'blank') { el.innerHTML = ''; return; }
    var html = b.empty ? '<p class="mf-p"><br></p>' : MF.renderBlock(this.li, b, this.renderOpts(), 0);
    el.innerHTML = '<div class="mf-view">' + html + '</div>';
    if (b.type === 'html') {
      var htmlBox = el.querySelector('.mf-view > .mf-html:not(.mf-html-source)');
      if (htmlBox && !(htmlBox.textContent || '').trim() &&
          !htmlBox.querySelector('img,svg,canvas,video,audio,iframe,hr,input,button,select,textarea,table,details,object,embed,progress,meter')) {
        htmlBox.classList.add('mf-html-source');
        htmlBox.setAttribute('data-mf-html-fallback', '1');
        var pre = document.createElement('pre');
        pre.className = 'mf-html-source-code';
        pre.textContent = MF.blockText(this.li, b).replace(/\r?\n$/, '');
        htmlBox.textContent = '';
        htmlBox.appendChild(pre);
      }
    }
    if (b.type === 'code' && b.lang === 'mermaid') this.renderMermaid(el, b);
  };

  // The diagram library leaves a temporary error drawing in the document
  // on some parse failures. Give each render its own disposable host.
  MF.renderDiagram = async function (id,body) {
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;inset:0;overflow:hidden';
    document.body.appendChild(host);
    try { return (await global.mermaid.render(id,body,host)).svg; }
    finally { host.remove(); }
  };

  // The same preview and error location apply while reading and typing.
  // A late success must never replace the explanation for a newer draft.
  App.prototype.renderMermaid = async function (el,b,draft) {
    const box = el.querySelector('.mf-mermaid');
    if (!box || !global.mermaid) return;
    const body = draft?.body ?? MF.codeBody(this.li,b);
    const id = box._renderId = (draft ? 'mmd-live-' : 'mmd-'+b.id+'-')+(++this._mermaidSeq);
    // Inserting a paragraph above a diagram moves the same mounted block.
    const index = () => Number(el.dataset.idx);
    const current = () => box._renderId === id && el.contains(box) &&
      this.virt.getMountedElement(index()) === el && el.dataset.id === String(b.id) &&
      (!draft || this.editor.isCurrentEdit(draft.version));
    try {
      if (!draft) {
        // Let the text paint before running a diagram's synchronous layout.
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve,0)));
        if (!current()) return;
      }
      const svg = await MF.renderDiagram(id,body);
      if (!current()) return;
      box.innerHTML = svg;
    } catch (error) {
      if (!current()) return;
      const line = error?.hash?.loc?.first_line ?? Number(/\bon line (\d+)/i.exec(error?.message)?.[1]);
      const near = line > 0 ? '第 '+Math.min(line,body.split('\n').length)+' 行附近' : '';
      const note = document.createElement('div');
      note.className = 'mf-diagram-error';
      note.id = id+'-error';
      note.setAttribute('role','status');
      note.textContent = '图表未能绘制，请检查 Mermaid 源码'+near+'。';
      // Keep the raw fallback for reading, never an obsolete SVG.
      const source = box.querySelector('pre');
      box.replaceChildren(note);
      if (source) box.prepend(source);
    }
    this.editor.describeDiagram(el);
    this.virt.invalidate(index());
  };

  App.prototype.estimate = function (b, li = this.li) {
    if (b.type === 'blank') return 0;
    if (b.empty) return this.settings.fontSize * 1.75 + 16;
    var fs = this.settings.fontSize, lh = fs * 1.75;
    var cpl = Math.max(20, Math.floor(Math.max(200, this.settings.lineWidth) / (fs * 0.52)));
    var len = MF.blockCharLen(li, b);
    var lines = Math.max(1, Math.ceil(len / cpl));
    switch (b.type) {
      case 'refdef': return b.isDataImg ? 38 : 30;
      case 'paragraph':
        if (len > 4000 && /data:image\//i.test(MF.blockText(li, b))) return 280;
        return lines * lh + fs;
      case 'heading': {
        var lvl = b.level || 1;
        var hScale = lvl === 1 ? 4.8 : lvl === 2 ? 3.8 : lvl === 3 ? 3.0 : 2.5;
        return fs * hScale;
      }
      case 'hr': return fs * 2.9;
      case 'code': { var n = b.raw ? b.raw.split('\n').length : lines; return Math.max(48, n * (fs * 0.87 * 1.62) + 52); }
      case 'table': return lines * lh + 42;
      case 'math': return lines * lh + 32;
      case 'list': {
        var lLines = Math.max(lines, b.raw ? b.raw.split('\n').length : ((b.end || 1) - (b.start || 0)));
        return lLines * lh + 20;
      }
      case 'quote': {
        var qLines = Math.max(lines, b.raw ? b.raw.split('\n').length : ((b.end || 1) - (b.start || 0)));
        return qLines * lh + 28;
      }
      case 'html': {
        if (b.isComment) return lh + fs;
        return lines * lh + fs;
      }
      default: return lines * lh + fs;
    }
  };


  App.prototype.action = function (act, opts) {
    switch (act) {
      case 'open': return this.openFileDialog();
      case 'openInNewWindow': return this.openFileDialog({ alwaysNewWindow: true });
      case 'newWindow': return this.newWindow();
      case 'closeWindow': return this.closeWindow();
      case 'openFolder': return this.openFolderDialog();
      case 'save': return this.save();
      case 'saveAs': return this.saveAs();
      case 'undo': return this.undo();
      case 'redo': return this.redo();
      case 'back': return this.returnToReading();
      case 'find': return this.openFind(false);
      case 'replace': return this.openFind(true);
      case 'toggleReplaceRow': return this.toggleReplaceRow();
      case 'toggleFindCase': return this.toggleFindCase();
      case 'toggleFindWord': return this.toggleFindWord();
      case 'toggleFindRegex': return this.toggleFindRegex();
      case 'replaceOne': return this.replaceOne();
      case 'replaceAll': return this.finder.reviewAll();
      case 'findNext': return this.findNext();
      case 'findPrev': return this.findPrev();
      case 'findClose': return this.closeFind();
      case 'outline': case 'toggleOutline': return this.toggleOutline();
      case 'outlineTab': return this.showSidebarTab('outline',document.activeElement !== this.dom.tabOutline);
      case 'filesTab': return this.showSidebarTab('files',document.activeElement !== this.dom.tabFiles);
      case 'source': case 'toggleSource': return this.toggleSource();
      case 'toggleFocus': return this.toggleFocusMode();
      case 'toggleTypewriter': return this.toggleTypewriter();
      case 'toggleToolbar': return this.toggleToolbar();
      case 'toggleStats': return this.dom.statsPopover.togglePopover();
      case 'theme': return this.toggleTheme(this.dom.btnTheme);
      case 'toggleTheme': return this.toggleTheme();
      case 'settings': return this.toggleSettings();
      case 'settingsClose': return this.closeSettings();
      case 'copyMarkdown': return this.copySelectionText('markdown');
      case 'copyPlain': return this.copySelectionText('text');
      case 'pastePlain': return this.pasteAsPlainText();
      case 'pasteMarkdown': return this.pasteAsMarkdown();
      case 'insertLocalImage': return this.insertLocalImage();
      case 'mermaid': return this.insertMermaid();
      case 'footnotedef': return this.insertFootnoteDef();
      case 'frontmatter': return this.insertFrontmatter();
      case 'revealInFolder': return this.revealInFolder();
      case 'ctxCut':
      case 'ctxCopy':
        var cut = act === 'ctxCut';
        if (this.mode === 'source') this.sourcePane.cm.focus();
        if (this.editor.activeDocSelectionBounds() && (!cut || global.getSelection().isCollapsed)) {
          return this.editor.copyDocSelectionDirect(cut);
        }
        document.execCommand(cut ? 'cut' : 'copy');
        return true;
      case 'ctxPaste':
        if (this.mode === 'source') {
          this.sourcePane.cm.focus();
        } else if (!this.editor.isEditing() && !this.editor.activeDocSelectionBounds() && this.editor.lastIndex >= 0) {
          this.editor.enter(this.editor.lastIndex);
        }
        if (PF.isElectron && PF.paste) return PF.paste();
        return this.pasteAsPlainText();
      case 'extCM':
      case 'extGFM':
      case 'extAll': return this.setExtensions(EXTENSION_PRESETS[act]);
      case 'settingsReset': return this.resetSettings();
      case 'retrySettings': return this.flushSettings();
      case 'export': return this.toggleMenu('export-menu');
      case 'exportHtml': return this.exportHtml();
      case 'exportPdf': return this.exportPdf();
      case 'revealExport': return this._lastExport && this.revealInFolder(this._lastExport);
      case 'print': return this.print();
      case 'new': return this.newFile();
      case 'zoomIn': return this.zoomText(1);
      case 'zoomOut': return this.zoomText(-1);
      case 'zoomReset': this.settings.fontSize = 16; this.applySettings(); this.saveSettings(); this.syncSettingsUI(); this.virt.invalidateAll(); return true;
      case 'demo': return this.openDemo(opts);
      case 'largeDemo': return this.openLargeDemo(opts);
      case 'clearRecent': var self = this; return PF.clearRecent().then(function (result) {
        if (result && result.error) { self.toast(result.error, 'error'); return false; }
        self.refreshRecent(); self.toast('已清空最近打开'); return true; });
      case 'reload': return this.replaceDocument(function () { global.location.reload(); return true; });
      case 'about': return this.about();
      case 'aboutLarge': return this.aboutLarge();
      case 'help': case 'shortcuts': return this.toggleHelp();
      case 'helpClose': return this.closeHelp();
      default:
        if (act && act.indexOf('tbl:') === 0) return this.runTableAction(act.slice(4));
        if (MF.Editor && MF.Editor.prototype.FORMAT_ACTION.test(act)) {
          this.closeSettings();
          this.closeHelp();
          return this.fmt(act);
        }
    }
  };
  App.prototype.dispatch = function (act, opts) {
    var self = this;
    if (this.dom.ctxMenu) this.dom.ctxMenu.classList.add('hidden');
    var ctxList = this._ctxList;
    this._ctxList = null;
    if (this.editor?.composing || this.sourcePane?.composing) return Promise.resolve(false);
    if (ctxList && /^(indent|outdent|list|olist|tasklist)$/.test(act) && this.prepareContextListTarget) {
      if (!this.prepareContextListTarget(ctxList)) return Promise.resolve(false);
    }
    try {
      return Promise.resolve(this.action(act, opts)).catch(function (err) { self.toast('操作未完成：' + (err && err.message || err), 'error'); return false; });
    } catch (err) { this.toast('操作未完成：' + (err && err.message || err), 'error'); return Promise.resolve(false); }
  };


  App.prototype.keymap = function () {
    var self = this;
    var mod = function (e) { return e.ctrlKey || e.metaKey; };
    var low = function (e) { return (e.key || '').toLowerCase(); };
    var byCode = function (c, shift) { return function (e) { return mod(e) && e.code === c && !!e.shiftKey === !!shift; }; };
    var byKey = function (ch, shift) { return function (e) { return mod(e) && low(e) === ch && !!e.shiftKey === !!shift; }; };
    var dispatch = function (n) { return function () { self.dispatch(n); }; };
    var editing = function () { return self.editor.isEditing(); };
    var jump = function (idx) { return function () { if (!self.commitActiveEdit()) return; self.virt.scrollToIndex(typeof idx === 'function' ? idx() : idx); }; };
    return [
      [MF.commands.find.matches, dispatch('find')],
      [MF.commands.replace.matches, dispatch('replace')],
      [MF.commands.source.matches, dispatch('source')],
      [byKey(','), function () { self.dispatch('settings'); }],
      [function (e) { return e.key === 'F1' || (mod(e) && e.shiftKey && !e.altKey && (e.key === '?' || e.key === '/' || e.code === 'Slash')); }, function () { self.toggleHelp(); }],
      [byKey('l', true), function () { self.toggleTheme(); }],
      [byKey('n', true), function () { self.dispatch('newWindow'); }],
      [byKey('n'), function () { self.dispatch('new'); }],
      [byKey('w'), function () { self.dispatch('closeWindow'); }],
      [byKey('s', true), function () { self.dispatch('saveAs'); }],
      [byKey('s'), function () { self.dispatch('save'); }],
      [byKey('o', true), function () { self.dispatch('openFolder'); }],
      [byKey('o'), function () { self.dispatch('open'); }],
      [byKey('f', true), dispatch('footnote')],
      [byKey('p'), function () { self.dispatch('print'); }],
      [byKey('k'), dispatch('link')],
      [byKey('c', true), function () { self.dispatch('copyMarkdown'); }],
      [function (e) { return mod(e) && e.altKey && !e.shiftKey && low(e) === 'v'; }, function () { self.dispatch('pasteMarkdown'); }],
      [function (e) { return mod(e) && e.key === '\\'; }, function () { self.toggleOutline(); }],
      [function (e) { return mod(e) && e.altKey && !e.shiftKey && (e.code === 'Slash' || e.key === '/'); }, dispatch('comment')],
      [function (e) { return e.key === 'F8'; }, function () { self.toggleFocusMode(); }],
      [function (e) { return e.key === 'F9'; }, function () { self.toggleTypewriter(); }],
      [function (e) { return mod(e) && !e.shiftKey && low(e) === 'b'; }, dispatch('bold')],
      [function (e) { return mod(e) && !e.shiftKey && low(e) === 'i'; }, dispatch('italic')],
      [function (e) { return mod(e) && !e.shiftKey && low(e) === 'u'; }, dispatch('underline')],
      [function (e) { return mod(e) && !e.altKey && !e.shiftKey && low(e) === 'z' && !editing(); }, function () { self.undo(); }],
      [function (e) { return mod(e) && !e.altKey && ((!e.shiftKey && low(e) === 'y') || (e.shiftKey && low(e) === 'z')) && !editing(); }, function () { self.redo(); }],
      [byCode('KeyT'), dispatch('table')],
      [byCode('KeyK', true), dispatch('codeblock')],
      [byCode('KeyQ', true), dispatch('quote')],
      [byCode('KeyI', true), dispatch('image')],
      [byCode('KeyM', true), dispatch('mathblock')],
      [byCode('KeyE', true), dispatch('mathinline')],
      [byCode('KeyH', true), dispatch('mark')],
      [byCode('KeyX', true), dispatch('tasklist')],
      [byCode('BracketRight', true), dispatch('list')],
      [byCode('BracketLeft', true), dispatch('olist')],
      [function (e) { return mod(e) && !e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.key === ']'); }, dispatch('indent')],
      [function (e) { return mod(e) && !e.shiftKey && !e.altKey && (e.code === 'BracketLeft' || e.key === '['); }, dispatch('outdent')],
      [byCode('Backquote', true), dispatch('code')],
      [function (e) { return e.altKey && e.shiftKey && e.code === 'Digit5'; }, dispatch('strike')],
      [function (e) { return mod(e) && e.shiftKey && !e.altKey && e.code === 'Digit0'; }, dispatch('paragraph')],
      [function (e) { return mod(e) && !e.shiftKey && /^Digit[1-6]$/.test(e.code); }, function (e) { self.dispatch('h' + e.code.slice(5)); }],
      [byCode('Digit1', true), function () { self.showSidebarTab('outline',true); }],
      [byCode('Digit2', true), function () { self.showSidebarTab('files',true); }],
      [function (e) { return e.key === 'F3'; }, function (e) { if (e.shiftKey) self.findPrev(); else self.findNext(); }],
      [function (e) { return mod(e) && e.code === 'KeyG'; }, function (e) { if (e.shiftKey) self.findPrev(); else self.findNext(); }],
      [function (e) { return mod(e) && e.key === 'Home'; }, jump(0)],
      [function (e) { return mod(e) && e.key === 'End'; }, jump(function () { return self.blocks.length - 1; })],
      [function (e) { return mod(e) && e.code === 'Equal'; }, function () { self.zoomText(1); }],
      [function (e) { return mod(e) && e.shiftKey && !e.altKey && e.code === 'Minus'; }, dispatch('hr')],
      [function (e) { return mod(e) && !e.shiftKey && e.code === 'Minus'; }, function () { self.zoomText(-1); }],
      [function (e) { return mod(e) && !e.shiftKey && e.code === 'Digit0'; }, function () { self.action('zoomReset'); }],
      [function (e) { return e.key === 'Escape'; }, function () {
        if (self.openMenu) self.closeMenus(true);
        else if (self.dom.helpModal && !self.dom.helpModal.classList.contains('hidden')) self.closeHelp();
        else if (self.dom.ctxMenu && !self.dom.ctxMenu.classList.contains('hidden')) { self.dom.ctxMenu.classList.add('hidden'); self._ctxTable = null; self._ctxList = null; }
        else if (self.dom.statsPopover.matches(':popover-open')) self.dom.statsPopover.hidePopover();
        else if (!self.dom.findbar.classList.contains('hidden')) self.closeFind();
        else self.closeSettings();
      }, true]
    ];
  };

  App.prototype.bindKeys = function () {
    var self = this, map = this.keymap();
    const stop = byId('load-cancel');
    stop.addEventListener('mousedown',e => e.preventDefault());
    // Escape must reach the loader before the underlying editing surface.
    window.addEventListener('keydown',e => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || this._modalResolve ||
          this.editor?.composing || this.sourcePane?.composing || this.dom.loading.classList.contains('hidden')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop.click();
    },true);
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || self._modalResolve || e.isComposing || e.keyCode === 229 ||
          self.editor?.composing || self.sourcePane?.composing) return;
      var target = e.target, tag = target && target.tagName;
      if (e.key === 'Tab' && target === self.dom.scroller) return self.tabFromPage(e);
      var isEditorTextarea = target && target.classList && (target.classList.contains('mf-src') || target.classList.contains('mf-code-area') || target.classList.contains('mf-math-area'));
      var formInput = /^(INPUT|SELECT|TEXTAREA)$/.test(tag) && !isEditorTextarea && !target.closest('#source-pane,.mf-task');
      var settingsOpen = self.isSettingsOpen();
      if (MF.commands.back.matches(e) &&
          !settingsOpen && !self.openMenu && self.dom.helpModal.classList.contains('hidden') &&
          (!formInput || target.closest('#findbar')) && self._trail.length) {
        e.preventDefault();
        self.dispatch('back');
        return;
      }
      if (formInput && !settingsOpen && !(e.ctrlKey && e.shiftKey && /^Digit[12]$/.test(e.code))) {
        var mod = e.ctrlKey || e.metaKey, key = (e.key || '').toLowerCase();
        if (!(e.key === 'F1' || e.key === 'F3' || e.key === 'Escape' ||
              (mod && (/^(f|h|g|o|s|,)$/.test(key) || (e.shiftKey && key === 'l') ||
                (MF.commands.source.matches(e) && target.matches('.mf-lang-input')))))) return;
      }
      for (var i = 0; i < map.length; i++) {
        if (map[i][0](e)) { if (!map[i][2]) e.preventDefault(); map[i][1](e); return; }
      }
    });
  };

  App.prototype.bindDrop = function () {
    var self = this, depth = 0;
    function hasFiles(e) { return !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0); }
    document.addEventListener('dragenter', function (e) {
      if (!hasFiles(e)) return; e.preventDefault(); depth++; document.body.classList.add('dragging-file');
    });
    document.addEventListener('dragover', function (e) {
      if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', function (e) { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-file'); } });
    document.addEventListener('drop', async function (e) {
      var files = e.dataTransfer && e.dataTransfer.files; if (!files || !files.length) return;
      e.preventDefault(); depth = 0; document.body.classList.remove('dragging-file');
      var f = files[0];
      if (files.length === 1 && /^image\//i.test(f.type || '') && self.blocks.length) {
        if (self.sourcePane?.active) self.sourcePane.pasteImage(f);
        else self.editor.pasteImageFile(f);
        return;
      }
      var mdFiles = Array.prototype.filter.call(files, function (item) {
        return /\.(md|markdown|mdown|mkd|mkdn|mdx|txt)$/i.test(item.name || '');
      });
      if (!mdFiles.length) { self.toast('请选择 Markdown、纯文本或图片文件。', 'error'); return; }
      try {
        if (PF.isElectron) {
          var paths = mdFiles.map(function (item) { return PF.pathForFile(item); }).filter(Boolean);
          if (!paths.length) return;
          if (PF.openInWindows) {
            await PF.openInWindows(paths, false);
          } else {
            await self.openPath(paths[0]);
          }
        } else {
          if (mdFiles.length > 1) self.toast('浏览器模式一次打开一个文件，已选择第一个。');
          await self.replaceDocument(async function () { var text = await mdFiles[0].text(); return self.openText(text, mdFiles[0].name, null); });
        }
      } catch (err) { self.toast('打开失败：' + (err && err.message || err), 'error'); }
    });
  };

  App.prototype.resolveLocalPath = function (href) {
    if (!PF.isElectron) return null;
    if (/^[a-zA-Z]:[\\/]/.test(href) || /^\\\\/.test(href)) return href;
    if (!this.baseUrl && !/^[a-z][a-z0-9+.-]*:/i.test(href)) return null;
    try {
      var url = new URL(href, this.baseUrl || 'file:///'); if (url.protocol !== 'file:') return null;
      var p = decodeURIComponent(url.pathname.replace(/%(?![0-9a-fA-F]{2})/g, '%25'));
      if (url.host) p = '//' + url.host + p;
      if (/^\/[a-zA-Z]:\//.test(p)) p = p.slice(1);
      return p;
    } catch (e) { return null; }
  };

  App.prototype.bindPlatform = function () {
    var self = this;
    this._unsubs = this._unsubs || [];
    var unsubMenu = PF.onMenu(function (a) {
      if (!a || !a.action) return;
      self.dispatch(a.action, a.inNewWindow ? { inCurrentWindow: true } : undefined);
    });
    if (typeof unsubMenu === 'function') this._unsubs.push(unsubMenu);
    if (PF.onSettingsUpdated) this._unsubs.push(PF.onSettingsUpdated(function (receipt) { self.syncDesktopSettings(receipt); }));
    if (PF.onRecentUpdated) this._unsubs.push(PF.onRecentUpdated(() => {
      if (!self.dom.welcome.classList.contains('hidden')) self.refreshRecent();
    }));
    global.addEventListener('unload', function () { self.destroy(); });
    global.addEventListener('beforeunload', function (e) { if (!PF.isElectron && self.dirty) { e.preventDefault(); e.returnValue = ''; } });
    this.dom.content.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.mf-link');
      if (!a || (!e.ctrlKey && !e.metaKey && !(e.isTrusted && e.detail === 0 && a === document.activeElement))) return;
      var custom = a.getAttribute('data-mf-url');
      var href = custom !== null ? custom : (a.getAttribute('href') || '');
      if (!href) return;
      e.preventDefault();
      if (href.charAt(0) === '#') {
        self.scrollToAnchor(href.slice(1));
        return;
      }
      var local = self.resolveLocalPath(href);
      if (local && /\.(md|markdown|mdown|mkd|mkdn|mdx|txt)$/i.test(local)) {
        if (e.shiftKey && PF.newWindow) self.newWindow(local);
        else self.openPath(local).catch(function (err) { self.toast('打开失败：' + (err && err.message || err), 'error'); });
      } else {
        Promise.resolve(PF.openExternal(href)).then(function (r) { if (r && r.error) self.toast('无法打开链接：' + r.error, 'error'); }).catch(function () { self.toast('无法打开链接。', 'error'); });
      }
    });
  };


  App.prototype.destroy = function () {
    this.cancelAutoSave();
    this.flushScrollPosition();
    clearTimeout(this._olT); this._olT = null;
    clearTimeout(this._cntT); this._cntT = null;
    clearTimeout(this._toastT); this._toastT = null;
    if (this._unsubs) {
      for (var i = 0; i < this._unsubs.length; i++) { try { this._unsubs[i](); } catch (_) {} }
      this._unsubs.length = 0;
    }
    if (this.virt && this.virt.destroy) this.virt.destroy();
  };

  App._internal = {
    byId: byId,
    DEFAULTS: DEFAULTS,
    THEME_NAMES: THEME_NAMES,
    EXTENSION_PRESETS: EXTENSION_PRESETS,
    BT: BT,
    FENCE: FENCE
  };

  function boot() { var app = new App(); app.init(); return app; }
  App.boot = boot;
  MF.App = App;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    MF.commands = require('./commands.js');
    require('./document-model.js');
    require('./document-view.js');
    require('./document-session.js');
    require('./app-save.js');
    require('./app-document.js');
    require('./app-navigation.js');
    require('./app-recovery.js');
    require('./outline.js');
    require('./app-export.js');
    require('./app-status.js');
    require('./app-chrome.js');
  }
})(typeof window !== 'undefined' ? window : globalThis);
