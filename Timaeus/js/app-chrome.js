/*!
 * Timaeus - document surfaces, sidebar and editing context
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var PF = global.PF;
  var App = MF && MF.App;
  if (!App) return;
  var H = App._internal;
  var byId = H.byId;

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }


  /* ---------------- modes / theme / sidebar (Outline + Files) ---------------- */
  // Commit and translate the live endpoints under the old grammar. A modal
  // can outlive several reparses, so keep only the first source position.
  App.prototype.changeSyntax = function (apply) {
    const previous = this._panel?.previous;
    const point = previous ? previous.position : livePosition(this);
    if (!this.commitActiveEdit()) return false;
    const source = point && this.editor.sourcePosition(point);
    if (point && previous) {
      previous.position = null;
      previous.source = source;
      previous.version = MF.DocumentSession.sourceVersion(this);
    }
    apply();
    this.editor.clearDocSelection(false);
    var oldTop = this.virt.visibleRange().first;
    var anchor = this.doc.sourceLineOf(Math.max(0, oldTop));
    const previousSyntax = this.doc.syntax;
    var repartitioned = this.doc.setSyntax(this.settings);
    this.virt.setDocument(this.li, this.doc.blocks, true);
    if (repartitioned) {
      var idx = this.doc.sourceLines.indexAt(anchor - 1);
      if (idx !== oldTop) this.virt.scrollToIndex(idx, 'start');
      this.editor.lastIndex = -1;
      this.buildOutline();
      this.updateStatus(true);
      if (this.finder) this.finder.onDocumentEdit();
      // Another window can change the grammar while a footnote page is
      // still loading. Invalidate it only after translating the return point.
      this.hideReadingTip?.();
      if (this.dom.noteReader) this.closePanel(this.dom.noteReader);
    } else if (previousSyntax!==this.doc.syntax) this.buildOutline();
    if (source && !previous) this.editor.restoreSourcePosition(source);
    return true;
  };

  // Return an explicit handoff to the current editing surface or the reader.
  App.prototype.focusDocument = function () {
    if (this.dom.welcome.offsetHeight) return this.dom.welcome.querySelector('.primary').focus();
    if (this.mode === 'source') return this.sourcePane.cm.focus();
    const block = this.virt.getMountedElement(this.editor.editing);
    const field = this.editor.rawHistoryInput(block) || block?.querySelector('.mf-view');
    (field || this.dom.scroller).focus({preventScroll:true});
  };

  // PageUp/PageDown need a scroll target. Keep controls in focus, except
  // for a chapter button that belongs to the manuscript being replaced.
  App.prototype.focusReader = function ({opening = false} = {}) {
    const scroller = this.dom.scroller, page = scroller?.ownerDocument;
    if (this.mode !== 'live' || !page) return;
    if (page.activeElement === page.body || page.activeElement?.closest('#source-pane') ||
        (opening && this.dom.outlineList?.contains(page.activeElement))) {
      scroller.focus({preventScroll:true});
    }
  };

  // One mounted block may span many pages. Starting Tab traversal at its
  // first DOM link can pull the reader back to the beginning of a chapter.
  App.prototype.tabFromPage = function (e) {
    const {scroller,content} = this.dom;
    if (e.target !== scroller || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !scroller.scrollTop) return;
    const page = scroller.getBoundingClientRect();
    for (const el of content.querySelectorAll('a[href],button:enabled,input:enabled,textarea:enabled,summary,[tabindex],[contenteditable=true]')) {
      if (el.tabIndex < 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom <= page.top || !rect.height) continue;
      if (rect.top >= page.bottom) break;
      el.focus({preventScroll:true});
      if (el === document.activeElement) return e.preventDefault();
    }
    const next = document.querySelector('#statusbar button:enabled:not(.hidden)');
    if (next?.getClientRects().length) {
      next.focus({preventScroll:true});
      e.preventDefault();
    }
  };

  App.prototype.setMode = async function (m) {
    if (this.mode === m || !this.dom.loading.classList.contains('hidden')) return;
    if (m === 'source' && !this.blocks.length) {
      if (!await this.newFile() || !this.blocks.length) return;
    }
    const source = m === 'source';
    let ticket, prepared, position;
    try {
      if (source) this.sourcePane ||= new MF.SourcePane(this);
      if (source && MF.SourcePane.large(this.doc.totalSourceLines())) {
        if (!this.commitActiveEdit({keepEditing:true})) return;
        const session = MF.DocumentSession, version = session.sourceVersion(this);
        ticket = ++this._openToken;
        this.sourcePane.preparing = ticket;
        const current = () => ticket === this._openToken && session.isSourceCurrent(this,version);
        this.showLoading('正在准备源码…',0);
        const steps = this.sourcePane.prepare(this.doc.serialize(),this.doc.li,true);
        prepared = await MF.work.inSlices(steps,current,p => this.setLoadProgress(p));
        await this.waitForLoadClick(ticket);
        if (!prepared || !current()) return;
      }
      // Capture the most recent selection only once the new view is ready.
      position = source ? this.editor.livePosition() : this.sourcePane.livePosition();
      const anchor = this.editor.isEditing() ? this.editor.editing : this.virt.visibleRange().first;
      if (!this.commitActiveEdit()) return;
      this._displayMode(m,position,anchor,prepared);
    } catch (error) {
      if (!source) throw error;
      this._sourceFailed(error,position);
    } finally {
      if (ticket && ticket === this._openToken) this.hideLoading();
      if (ticket && this.sourcePane?.preparing === ticket) {
        if (this.mode === 'live') this._hideSource();
        else this.sourcePane.preparing = null;
      }
    }
  };

  App.prototype._hideSource = function () {
    this.sourcePane.preparing = null;
    try { this.sourcePane.hide(); }
    catch (error) {
      // A failed swap can also prevent resetting to a blank document.
      console.error('Could not reset source pane',error);
      this.sourcePane = null;
    }
  };

  // The model is authoritative after a commit, a book change or a replay.
  // A broken view must never accept input for the previous version.
  App.prototype._sourceFailed = function (error,position) {
    console.error('Could not display source',error);
    if (this.mode === 'source') this._displayMode('live',position);
    this.toast('源码无法显示，文稿已保留，已返回正文。','error');
  };

  App.prototype._displayMode = function (m,position,anchor,prepared) {
    const source = m === 'source';
    this.editor.clearDocSelection(false);
    this.hideFloatingBar();
    this.hideReadingTip?.();
    this.closePanel(this.dom.noteReader);
    this.closePanel(this.dom.linkReader);
    this.mode = m;
    this.notes?.margins?.sync();
    document.body.classList.toggle('source-mode', source);
    this.dom.stMode.textContent = source ? '源码' : '实时';
    if (source) {
      this.sourcePane.load(this.doc.sourceLineOf(Math.max(0,anchor))-1,true,this.editor.sourcePosition(position),prepared);
      this.updateFormatButtons({});
    } else {
      this._hideSource();
      // Source receipts have already updated the hidden live view. Keep
      // measured heights and mounted blocks when returning to the page.
      this.virt.render(true);
      this.focusReader();
      if (this.blocks.length && position) this.editor.restoreStructuralCaret(position);
    }
    this.updateChrome();
    this.updateStatus();
    this.updateScrollStatus();
    if (this.finder?.isOpen()) this.finder.paintHighlights();
  };
  App.prototype.toggleSource = function () {
    this.closePanel();
    return this.setMode(this.mode === 'live' ? 'source' : 'live');
  };

  App.prototype.bindSidebar = function () {
    var self = this, d = this.dom;
    this._folded = new Set();
    document.addEventListener('focusout', e => {
      if (d.outline.contains(e.relatedTarget) && !d.outline.contains(e.target) && !e.target.closest('.modal-layer,#settings')) {
        this._beforeSidebar = this.chromeFocus(e.target);
      }
    });
    d.outline.addEventListener('keydown', e => {
      if (e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (global.innerWidth <= 900) this.toggleOutline();
        if (this.sourcePane?.active) this.sourcePane.cm.focus();
        else this.restoreChromeFocus(this._beforeSidebar);
        this._beforeSidebar = null;
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Enter') return;
      const up = e.key === 'ArrowUp';
      if (e.target === d.outlineFilter) {
        e.preventDefault();
        const list = this._outlineView;
        const i = up ? list.rows.length-1 : 0;
        if (e.key === 'Enter' && list.rows[i]) this.focusOutlineHeading(list.rows[i].id);
        else list.focusRow(i);
      } else if (e.target === d.filesFilter) {
        e.preventDefault();
        const item = [...d.filesList.querySelectorAll('.file-item')].at(up ? -1 : 0);
        if (e.key === 'Enter') item?.click();
        else item?.focus();
      }
    });
    const grip = byId('sidebar-grip');
    let preferred = 264;
    try { preferred = Number(localStorage.getItem('timaeus.sidebarWidth')) || preferred; } catch (_) {}
    const resize = (width, persist) => {
      const max = Math.max(210, Math.min(innerWidth - 40, innerWidth > 900 ? innerWidth - 560 : 540));
      const size = Math.round(Math.max(210, Math.min(max, width)));
      d.outline.style.setProperty('--sidebar-width', size + 'px');
      grip.setAttribute('aria-valuemin', 210);
      grip.setAttribute('aria-valuemax', max);
      grip.setAttribute('aria-valuenow', size);
      if (persist) {
        preferred = size;
        try { localStorage.setItem('timaeus.sidebarWidth', size); } catch (_) {}
      }
    };
    resize(preferred);
    window.addEventListener('resize', () => {
      resize(preferred);
      // A docked outline becomes an overlay when the window narrows.
      if (d.findbar.contains(document.activeElement)) this.closeOverlaySidebar();
    });
    grip.onpointerdown = e => {
      if (e.button || !e.isPrimary || grip.classList.contains('dragging')) return;
      e.preventDefault();
      const start = d.outline.offsetWidth - e.clientX;
      const drag = new AbortController();
      const opts = {signal:drag.signal, capture:true};
      const finish = event => {
        if (event.pointerId != null && event.pointerId !== e.pointerId) return;
        drag.abort();
        grip.classList.remove('dragging');
        document.body.classList.remove('resizing-sidebar');
        resize(event.type === 'pointerup' ? start + event.clientX : d.outline.offsetWidth, true);
      };
      grip.classList.add('dragging');
      document.body.classList.add('resizing-sidebar');
      if (e.buttons) grip.setPointerCapture(e.pointerId);
      window.addEventListener('pointermove', event => {
        if (event.pointerId === e.pointerId) resize(start + event.clientX);
      }, opts);
      for (const name of ['pointerup','pointercancel','blur']) window.addEventListener(name,finish,{signal:drag.signal});
      grip.addEventListener('lostpointercapture',finish,opts);
    };
    grip.ondblclick = () => resize(264,true);
    grip.onkeydown = e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      resize(d.outline.offsetWidth + (e.key === 'ArrowLeft' ? -12 : 12), true);
    };
    byId('outline-fold').onclick = () => {
      self.outlineQuery = '';
      d.outlineFilter.value = '';
      const branches = self.outline.filter(o => o.branch);
      const collapse = branches.some(o => !self._folded.has(o.id));
      self._folded = new Set(collapse ? branches.map(o => o.id) : []);
      self.renderOutline(true);
    };
    // Keep the editor selection available until the jump captures it.
    d.outlineList.addEventListener('mousedown', e => {
      if (e.button === 0 && e.target.closest('.ol-item')) e.preventDefault();
    });
    d.outlineList.addEventListener('click', function (e) {
      const turn = e.target.closest('button.ol-turn');
      if (turn) {
        const key = +turn.dataset.id;
        if (!self._folded.delete(key)) self._folded.add(key);
        self.renderOutline(true);
        d.outlineList.querySelector('button.ol-turn[data-id="' + key + '"]')?.focus({preventScroll:true});
        return;
      }
      var it = e.target.closest('.ol-item'); if (!it) return;
      var id = parseInt(it.getAttribute('data-id'), 10);
      const heading = self._outlineView.rows[+it.parentNode.dataset.row];
      if (self.focusOutlineHeading(id)) self._outlineView.select(heading,true);
    });
    if (d.outlineFilter) {
      d.outlineFilter.addEventListener('input', function () {
        self.outlineQuery = this.value.trim().toLowerCase();
        self.renderOutline();
      });
    }
    if (d.filesFilter) {
      d.filesFilter.addEventListener('input', function () {
        self.filesQuery = this.value.trim().toLowerCase();
        self.renderFilesList();
      });
    }
    bindFileRows(this,d.filesList);
    bindFileRows(this,d.recentList);
  };

  function newWindowButton(type,label) {
    return '<button type="button" class="'+type+'-newwin" data-open-new-win title="在新窗口中打开" '+
      'aria-label="在新窗口中打开 '+MF.escapeHtml(label)+'">'+
      '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-outside"/></svg></button>';
  }

  // Both lists have one path per row, with two destinations for opening it.
  // Use sibling rows so an arrow press never scans a whole directory.
  function bindFileRows(app,list) {
    if (!list) return;
    function open(e) {
      const button = e.target.closest('button'), path = button?.closest('[data-path]')?.dataset.path;
      if (!path || (e.type === 'auxclick' && e.button !== 1)) return;
      if (e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || button.hasAttribute('data-open-new-win')) {
        e.preventDefault();
        app.newWindow(path);
      } else app.openPath(path);
    }
    // On a scrollable list Chromium can start auto-scroll on middle down
    // and swallow both auxclick and the next press used to stop scrolling.
    list.addEventListener('mousedown',e => {
      if (e.button === 1 && e.target.closest('button')) e.preventDefault();
    });
    list.addEventListener('click',open);
    list.addEventListener('auxclick',open);
    list.addEventListener('keydown',e => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const row = e.target.closest('[data-path]');
      if (!row) return;
      let next = row, secondary = e.target.hasAttribute('data-open-new-win');
      switch (e.key) {
        case 'ArrowLeft': secondary = false; break;
        case 'ArrowRight': secondary = true; break;
        case 'ArrowUp': next = row.previousElementSibling; break;
        case 'ArrowDown': next = row.nextElementSibling; break;
        case 'Home': next = list.firstElementChild; break;
        case 'End':
          next = list.lastElementChild;
          while (next && !next.dataset.path) next = next.previousElementSibling;
          break;
        default: return;
      }
      e.preventDefault();
      if (next?.dataset.path) (secondary ? next.lastElementChild : next.firstElementChild).focus();
    });
  }

  function pendingOutlineMoves(app) {
    const pending = app._olT;
    if (pending && pending.doc === app.doc && pending.li === app.doc.li &&
        pending.partitionEpoch === app.doc.partitionEpoch && pending.outline === app.outline &&
        pending.before !== app.doc.revision && pending.moves.length) return pending.moves;
  }

  App.prototype.focusOutlineHeading = function (id) {
    if (this.dom.outline.contains(document.activeElement) && this._beforeSidebar?.caret) {
      this.restoreChromeFocus(this._beforeSidebar);
    }
    this._beforeSidebar = null;
    // Committing a draft can move the target. Resolve its stable ID afterwards.
    const origin = this.beginNavigation('outline');
    if (!origin) return false;
    // The visible button still belongs to the previous outline. The first
    // block ID can already name a different section before the 40 ms redraw.
    for (const match of pendingOutlineMoves(this) || []) {
      const group = match(old => old === id)?.[0];
      if (!group) continue;
      if (group[0].length !== 1) { id = null; break; }
      id = group[1][0];
    }
    const idx = this.indexOfId(id);
    if (idx < 0 || this.doc.getBlock(idx).type !== 'heading') {
      this.resumeReading(origin);
      return false;
    }
    this.rememberOrigin(origin);
    this.closeOverlaySidebar();
    if (this.sourcePane?.active) {
      const line = this.doc.sourceLineOf(idx) - 1;
      const text = this.sourcePane.cm.getLine(line);
      const prefix = this.doc.getBlock(idx).setext ? /^ */ : /^ {0,3}#{1,6}[ \t]*/;
      this.sourcePane.goto(line,true,text.match(prefix)?.[0].length || 0);
    } else {
      const el = this.virt.scrollToIndex(idx,'start');
      const heading = el?.querySelector('.mf-view > .mf-h');
      if (!heading) return false;
      // Start outside any leading link, emphasis or inline object.
      const range = document.createRange();
      range.setStart(heading,0);
      range.collapse(true);
      this.editor.enter(idx,{range});
    }
    return true;
  };

  App.prototype.openDocumentSidebar = function (headings) {
    const panel = this.dom.outline;
    if (this.sidebarTab === 'relations' && this.notes?.active) return;
    const filesOpen = this.sidebarTab === 'files' && !panel.classList.contains('hidden');
    // A lone title at the start offers nowhere to navigate.
    const sections = headings.length > 1 || headings[0]?.idx > 0;
    const show = global.innerWidth > 900 && (filesOpen || sections);
    if (show && !filesOpen && this.sidebarTab === 'files') this.showSidebarTab('outline');
    panel.classList.toggle('hidden', !show);
  };

  App.prototype.showSidebarTab = function (tab,focus) {
    if (focus) this.closePanel();
    this.sidebarTab = tab === 'relations' && this.notes?.active ? tab : tab === 'files' ? 'files' : 'outline';
    this.dom.outline.classList.remove('hidden');
    var isFiles = this.sidebarTab === 'files';
    const relations = this.sidebarTab === 'relations';
    byId('outline-fold').classList.toggle('hidden', isFiles || relations);
    this.dom.paneOutline.classList.toggle('hidden', isFiles || relations);
    this.dom.paneFiles.classList.toggle('hidden', !isFiles);
    byId('pane-relations')?.classList.toggle('hidden', !relations);
    H.markTab(relations ? byId('tab-btn-relations') : isFiles ? this.dom.tabFiles : this.dom.tabOutline);
    if (relations) this.notes.refresh();
    else if (!isFiles) this.renderOutline();
    else this.renderFilesList();
    if (focus) {
      const input = relations ? byId('note-search') : isFiles ? this.dom.filesFilter : this.dom.outlineFilter;
      input.focus({preventScroll:true});
      input.select();
    }
    this.updateChrome();
    this.virt.invalidateAll();
  };

  App.prototype.closeOverlaySidebar = function () {
    if (global.innerWidth <= 900 && !this.dom.outline.classList.contains('hidden')) this.toggleOutline();
  };

  App.prototype.toggleOutline = function () {
    this.dom.outline.classList.toggle('hidden');
    if (!this.dom.outline.classList.contains('hidden')) {
      if (this.sidebarTab === 'files') this.renderFilesList();
      else if (this.sidebarTab === 'relations') this.notes?.refresh();
      else this.buildOutline();
    }
    this.updateChrome();
    this.virt.invalidateAll();
  };

  App.prototype.renderFilesList = function () {
    var d = this.dom;
    if (!d.filesList) return;
    if (!this.folderData || !this.folderData.files) {
      d.folderName.textContent = '未打开文件夹';
      d.filesList.innerHTML = '<div class="ol-empty">打开任意本地 Markdown 文件后会自动列出同目录文档，也可点击上方「打开目录」。</div>';
      return;
    }
    d.folderName.textContent = this.folderData.name || this.folderData.root;
    d.folderName.title = this.folderData.root || '';
    var q = this.filesQuery;
    var list = this.folderData.files.filter(function (f) {
      return !q || f.rel.toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) {
      d.filesList.innerHTML = '<div class="ol-empty">' + (this.folderData.partial ? '部分目录读取失败' : this.folderData.truncated ? '已达到扫描上限' : q ? '无匹配文件' : '该目录下暂无 Markdown 文件') + '</div>';
      return;
    }
    var h = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var isCurrent = this.filePath && MF.filePaths.key(f.path)===MF.filePaths.key(this.filePath);
      var large = f.size >= 2 * 1048576;
      h.push(
        '<div class="file-row' + (isCurrent ? ' active' : '') + '" data-path="' + MF.escapeHtml(f.path) + '">' +
          '<button type="button" class="file-item' + (isCurrent ? ' active' : '') + '"' +
            (isCurrent ? ' aria-current="page"' : '') + ' title="' + MF.escapeHtml(f.rel + ' · ' + formatBytes(f.size) + '（Ctrl+点击或中键在新窗口打开）') + '">' +
            '<svg class="ic file-ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<span class="file-label"><bdi>' + MF.escapeHtml(f.name) + '</bdi>' +
              (f.folderLabel || f.dir ? '<small>' + MF.escapeHtml(f.folderLabel || f.dir) + '</small>' : '') + '</span>' +
            '<span class="file-size' + (large ? ' large' : '') + '">' + formatBytes(f.size) + '</span>' +
          '</button>' +
          newWindowButton('file',f.rel) +
        '</div>'
      );
    }
    if (this.folderData.partial) h.push('<div class="ol-empty">部分目录或文件读取失败</div>');
    if (this.folderData.truncated) h.push('<div class="ol-empty">已达到扫描深度或文件数量上限</div>');
    d.filesList.innerHTML = h.join('');
    this.notes?.actions?.refresh();
  };

  App.prototype.buildOutline = function (out = MF.outline.headings(this.doc)) {
    const moves = pendingOutlineMoves(this);
    clearTimeout(this._olT?.timer);
    this._olT = null;
    // A parent can temporarily lose all children, or disappear until undo.
    // Remember explicit choices by ID until expand-all or a new manuscript.
    this.outline = out;
    this.renderOutline(false,moves);
  };

  App.prototype.renderOutline = function (keepScroll,moves) {
    const el = this.dom.outlineList, fold = byId('outline-fold');
    this._outlineView ??= new MF.outline.OutlineList(el,H.labelEnds,byId('outline-caption'),this.dom.outlineFilter);
    const heading = this.virt && this.syncChapter();
    this._outlineView.reset(this.outline,this.outlineQuery,this._folded,heading,keepScroll,moves);
    const collapse = this.outline.some(o => o.branch && !this._folded.has(o.id));
    fold.disabled = !collapse && !this.outline.some(o => o.branch);
    fold.title = collapse ? '全部收起' : '全部展开';
    fold.setAttribute('aria-label',fold.title);
    fold.querySelector('use').setAttribute('href',collapse ? '#i-fold' : '#i-unfold');
  };

  Object.defineProperty(App.prototype,'_activeOutlineBtn',{get() { return this._outlineView?.current || null; }});
  App.prototype.syncChapter = function (first) {
    // A folded or filtered outline can point at an ancestor. The status
    // bar always identifies the actual section under the reading line.
    const heading = this.outline.length ?
      MF.outline.at(this.outline,first ?? this.sourcePane?.firstBlock() ?? this.virt.readingBlock()) : null;
    this.updateChapter(heading?.text || '');
    return heading;
  };
  App.prototype.updateOutlineActive = function (first, keepScroll) {
    const heading = this.syncChapter(first);
    if (this.dom.outline && (this.dom.outline.classList.contains('hidden') || this.sidebarTab !== 'outline')) return;
    this._outlineView?.select(heading,keepScroll);
  };
  App.prototype.scheduleOutline = function (change) {
    // Coalesce structural changes without postponing the first refresh on
    // every keystroke. While one is pending the old tree is not authoritative.
    if (this._olT) {
      const {moves} = this._olT, move = change.headingMoves;
      if (move?.key && moves.at(-1)?.key === move.key) moves.pop();
      else if (move) moves.push(move);
      return;
    }
    if (this._outlineView?.rename(this.outline,this.doc,change)) return this.updateOutlineActive(null,true);
    const {doc,outline} = this;
    const {changeSeq,partitionEpoch} = doc;
    const pending = this._olT = {doc,li:doc.li,partitionEpoch,outline,before:change.beforeRevision,
      moves:change.headingMoves ? [change.headingMoves] : []};
    pending.timer = setTimeout(() => {
      if (pending !== this._olT) return;
      const single = doc === this.doc && pending.li === doc.li && outline === this.outline && doc.changeSeq === changeSeq &&
        doc.revision === change.revision && doc.partitionEpoch === partitionEpoch;
      this.buildOutline(single && MF.outline.update(outline,doc,change) ? outline : undefined);
    },40);
  };


  App.prototype.updateTitle = function () {
    this.updateFileStatus();
    if (PF.windowMenu) {
      const caption = byId('window-name');
      caption.textContent = this.fileName;
      caption.classList.toggle('dirty',this.dirty);
    }
    PF.setTitle((this.dirty ? '• ' : '') + this.fileName + ' — Timaeus');
    this.syncWindowMeta();
    this.updateChrome();
  };

  /* ---------------- find & replace (delegated to MF.FindReplace) ---------------- */
  App.prototype.bindFind = function () { if (this.finder) this.finder.bind(); };
  App.prototype.openFind = function (withReplace) {
    this.closeMenus();
    this.closePanel();
    if (this.finder) this.finder.open(withReplace);
  };
  App.prototype.toggleReplaceRow = function () { if (this.finder) this.finder.toggleReplaceRow(); };
  App.prototype.toggleFindCase = function () { if (this.finder) this.finder.toggleCase(); };
  App.prototype.toggleFindWord = function () { if (this.finder) this.finder.toggleWord(); };
  App.prototype.toggleFindRegex = function () { if (this.finder) this.finder.toggleRegex(); };
  App.prototype.closeFind = function () { if (this.finder) this.finder.close(); };
  App.prototype.updateFindState = function (done) { if (this.finder) this.finder.updateUI(done); };
  App.prototype.runFind = function (q, opts) { return this.finder?.runFind(q, opts); };
  App.prototype.findNext = function () { if (this.finder) this.finder.findNext(); };
  App.prototype.findPrev = function () { if (this.finder) this.finder.findPrev(); };
  App.prototype.gotoMatch = function () {
    if (this.finder) this.finder.gotoMatch();
  };
  App.prototype.replaceOne = function () { return this.finder ? this.finder.replaceOne() : false; };
  App.prototype.replaceAll = function () { return this.finder ? this.finder.replaceAll() : 0; };

  /* ---------------- right-click context menu & clipboard helpers ---------------- */
  App.prototype.bindContextMenu = function () {
    var self = this, menu = this.dom.ctxMenu;
    if (!menu) return;
    byId('editor-wrap').addEventListener('contextmenu', function (e) {
      if (e.target.closest('#findbar,#welcome') || MF.DocumentSession.isComposing(self)) return;
      e.preventDefault();
      self.closeMenus();
      // Chromium targets the editing host for Shift+F10, not the list item
      // or cell that owns the active end of the selection.
      const keyboard = e.button < 0;
      const focus = keyboard && global.getSelection()?.focusNode;
      const target = focus && e.target.contains(focus) ? focus : e.target;
      const targetEl = target.nodeType === 1 ? target : target.parentElement;
      var idx = self.editor.blockIndexFrom(targetEl);
      if (idx >= 0) self.editor.lastIndex = idx;

      var ctxTable = null;
      if (self.mode !== 'source' && targetEl && targetEl.closest && !targetEl.closest('.mf-table-tools')) {
        var cell = targetEl.closest('.mf-table td, .mf-table th');
        var wrap = cell ? cell.closest('.mf-table-wrap') : targetEl.closest('.mf-table-wrap');
        var tbl = wrap && wrap.querySelector('table');
        if (tbl && tbl.rows.length) {
          if (!cell) {
            cell = (self.editor._activeCell && tbl.contains(self.editor._activeCell))
              ? self.editor._activeCell
              : tbl.rows[0].cells[0];
          }
          if (cell && cell.parentElement) {
            ctxTable = {
              blockIdx: idx,
              rowIdx: cell.parentElement.rowIndex,
              colIdx: cell.cellIndex,
              cell: cell,
              wrap: wrap
            };
            self.editor.syncTableMenu(self.dom.ctxTableSection,tbl,cell);
          }
        }
      }
      var ctxList = null;
      if (self.mode !== 'source' && !ctxTable && idx >= 0 && targetEl && targetEl.closest) {
        var ctxView = targetEl.closest('.mf-view');
        var ctxLi = ctxView ? targetEl.closest('li') : null;
        if (ctxLi && ctxView.contains(ctxLi)) {
          const sel = global.getSelection();
          const selected = self.editor.editing === idx && sel?.rangeCount && !sel.isCollapsed &&
            sel.getRangeAt(0).intersectsNode(ctxLi);
          const state = self.editor.listCommandState(ctxView,ctxLi,selected ? sel : null);
          ctxList = {blockIdx:idx,li:ctxLi};
          self.dom.ctxListDim.textContent = state.listDepth + ' 级' + MF.commands.format[state.innerListKind].label;
          for (const button of self.dom.ctxListSection.querySelectorAll('[data-act]')) {
            self.syncFormat(button.dataset.act,[button],state);
          }
        }
      }
      if (self.dom.ctxListSection) self.dom.ctxListSection.classList.toggle('hidden', !ctxList);
      if (self.dom.ctxTableSection) self.dom.ctxTableSection.classList.toggle('hidden', !ctxTable);
      if (self.dom.ctxBlockSection) self.dom.ctxBlockSection.classList.toggle('hidden', !!ctxTable);

      const item = menu.querySelector('[data-act="blockSource"]');
      const block = self.mode === 'live' && idx >= 0 && self.blocks[idx];
      item.classList.toggle('hidden',!block || block.type === 'blank');
      item.querySelector('span').textContent = self.editor.editing === idx && idx >= 0 &&
        self.editor.editTarget()?.ta?._mfBlockSource ? '收起区块源码' : MF.commands.blockSource.label;
      self.showMenu(menu,{focus:keyboard,context:{x:e.clientX,y:e.clientY,list:ctxList,table:ctxTable,blockId:block?.id}});
    });
    document.addEventListener('mousedown', e => {
      if (self.openMenu === menu.id && !menu.contains(e.target)) self.closeMenus();
    });
  };

  App.prototype.prepareContextListTarget = function (ctxList) {
    if (!ctxList || !this.editor || this.mode === 'source') return false;
    var li = ctxList.li;
    if (!li || !li.isConnected || ctxList.blockIdx < 0 || !this.blocks[ctxList.blockIdx]) return false;
    const blockId = this.blocks[ctxList.blockIdx].id;
    if (li.closest('.mf-block')?.getAttribute('data-id') !== String(blockId)) return false;
    var sel = global.getSelection();
    if (this.editor.editing === ctxList.blockIdx && sel && sel.rangeCount && !sel.isCollapsed) {
      var curRange = sel.getRangeAt(0);
      if (curRange.intersectsNode(li)) return true;
    }
    var target = li.querySelector(':scope > p') || li;
    var range = document.createRange();
    var firstText = null;
    for (var i = 0; i < target.childNodes.length; i++) {
      var ch = target.childNodes[i];
      if (ch.nodeType === 3 && ch.nodeValue.replace(/\u200b/g, '').length) { firstText = ch; break; }
    }
    if (firstText) range.setStart(firstText, 0);
    else {
      var idx0 = 0;
      while (idx0 < target.childNodes.length && target.childNodes[idx0].nodeType === 1 && target.childNodes[idx0].classList.contains('mf-task')) idx0++;
      range.setStart(target, idx0);
    }
    range.collapse(true);
    if (this.editor.editing !== ctxList.blockIdx) {
      this.editor.enter(ctxList.blockIdx, { range: range });
      if (this.blocks[this.editor.editing]?.id !== blockId ||
          !this.editor.activeView()?.contains(li)) return false;
    } else if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
      this.editor.updateContext();
    }
    return true;
  };

  App.prototype.runTableAction = function (tblAct,ctx) {
    if (!tblAct || !this.editor) return false;
    var wrap = null;
    if (ctx && ctx.blockIdx >= 0 && this.blocks[ctx.blockIdx]) {
      if (this.editor.editing !== ctx.blockIdx) {
        this.editor.enter(ctx.blockIdx, { focus: true });
      }
      var view = this.editor.activeView();
      if (view) {
        wrap = (ctx.wrap && view.contains(ctx.wrap)) ? ctx.wrap : view.querySelector('.mf-table-wrap');
        var tbl = wrap && wrap.querySelector('table');
        if (tbl && tbl.rows.length) {
          var targetCell = (ctx.cell && tbl.contains(ctx.cell)) ? ctx.cell : null;
          if (!targetCell) {
            var r = Math.max(0, Math.min(ctx.rowIdx || 0, tbl.rows.length - 1));
            var c = Math.max(0, Math.min(ctx.colIdx || 0, tbl.rows[r].cells.length - 1));
            targetCell = tbl.rows[r].cells[c];
          }
          if (targetCell) this.editor._activeCell = targetCell;
        }
      }
    } else {
      var activeView = this.editor.activeView();
      if (activeView) {
        wrap = (this.editor._activeCell && activeView.contains(this.editor._activeCell))
          ? this.editor._activeCell.closest('.mf-table-wrap')
          : activeView.querySelector('.mf-table-wrap');
      }
    }
    if (!wrap) return false;
    this.editor.handleTableAction(tblAct, wrap);
    return true;
  };

  App.prototype.copySelectionText = async function (format) {
    const markdown = format === 'markdown';
    const cm = this.sourcePane?.active && this.sourcePane.cm, editor = this.editor;
    const copying = !cm && editor.copyDocSelectionDirect(false,format);
    if (copying) {
      if (!await copying) return false;
    } else {
      const text = cm ? cm.getSelection() || (markdown ? cm.getLine(cm.getCursor().line) : null)
        : editor.textForCopy(format);
      if (text == null) { this.toast('请先选中要复制的文字'); return false; }
      if (!await editor.copyText(text)) return false;
    }
    this.toast(markdown ? '已复制为 Markdown' : '已复制为纯文本');
    return true;
  };

  App.prototype.readClipboardPlainText = async function () {
    if (PF.isElectron && PF.readClipboardText) {
      var nativeText = await PF.readClipboardText();
      if (typeof nativeText === 'string') return nativeText;
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      return await navigator.clipboard.readText();
    }
    return '';
  };

  function insertionCheck(app) {
    return app.editor.insertionCheck(app.sourcePane?.active && app.sourcePane.selectionCheck());
  }

  async function pasteText(app,value,markdown) {
    try {
      if (typeof value !== 'string') {
        const valid = insertionCheck(app);
        value = await app.readClipboardPlainText();
        if (!valid()) {
          app.toast('插入位置已改变，未粘贴。');
          return false;
        }
      }
      if (!value) return false;
      if (app.sourcePane?.active) {
        app.sourcePane.cm.replaceSelection(value,'end','paste');
        app.sourcePane.cm.focus();
        return true;
      }
      return markdown ? app.editor.pasteMarkdownText(value) : app.editor.pastePlainText(value);
    } catch (_) { return false; }
  }

  App.prototype.pasteAsPlainText = function (text) { return pasteText(this,text,false); };
  App.prototype.pasteAsMarkdown = function (text) { return pasteText(this,text,true); };

  App.prototype.insertLocalImage = async function () {
    if (!PF.isElectron || !PF.pickImage) return this.fmt('image');
    const valid = insertionCheck(this);
    const picked = await PF.pickImage(this.filePath);
    if (!picked) return false;
    if (!valid()) {
      this.toast('插入位置已改变，未插入图片。');
      return false;
    }
    if (picked.error) { this.toast('无法插入图片。'+picked.error,'error'); return false; }
    const alt = (picked.name || '图片').replace(/\.[^.]+$/, '');
    if (this.editor.rich) return this.editor.insertImage(picked.src,alt);
    return this.insertBlock('![' + MF.imageAltSource(alt) + '](' + picked.src + ')');
  };

  // An input's select() can replace Chromium's selection in the underlying
  // contenteditable. Reuse the history coordinates only on the same live draft.
  App.prototype.chromeFocus = function (el = document.activeElement) {
    const caret = this.editor.rich && el === this.editor.activeView() && this.editor.captureRichCaret(el);
    return {el,caret};
  };
  function livePosition(app) {
    if (app.mode === 'live' && app.blocks.length && app.dom.scroller.contains(document.activeElement)) {
      return app.editor.livePosition();
    }
  }
  App.prototype.modalFocus = function () {
    return {...this.chromeFocus(),position:livePosition(this)};
  };
  App.prototype.restoreChromeFocus = function (previous) {
    if (previous?.source && this.mode === 'live' && MF.DocumentSession.isSourceCurrent(this,previous.version)) {
      this.dom.scroller.focus({preventScroll:true});
      this.editor.restoreSourcePosition(previous.source);
      return;
    }
    const el = previous?.el;
    if (el && el !== document.body && el.getClientRects().length) {
      el.focus({ preventScroll: true });
      if (document.activeElement === el) {
        if (previous.caret && this.editor.rich && el === this.editor.activeView()) {
          this.editor.restoreRichCaret(el,previous.caret);
          this.editor.updateContext();
        }
        return;
      }
    }
    this.dom.scroller.focus({ preventScroll: true });
  };

  /* ---------------- dialogs / chrome ---------------- */
  // Search, replacement review and conflicting versions all describe the
  // original source. Trim the context at whole characters, never the edit.
  function markedText(token) {
    return ({__proto__:null,'\r\n':'CRLF','\n':'LF','\r':'CR','\t':'Tab',' ':'␠'})[token] ||
      token.replace(/\r\n?|\n/g,'↵');
  }
  function sourceExcerpt(text,from,to,lead,tail,limit) {
    const spans = MF.inline.graphemes.segment(text);
    const edge = index => spans.containing(Math.max(0,index))?.index ?? text.length;
    const start = edge(from-lead), end = edge(to+tail);
    const stop = to-from > limit ? edge(from+limit) : to;
    const focus = markedText(text.slice(from,stop)) || (from === text.length ? '文末' : '空位置');
    return {
      before:(start ? '…' : '') + text.slice(start,from),
      focus:focus + (stop < to ? '…' : ''),
      after:text.slice(to,end) + (end < text.length ? '…' : '')
    };
  }
  App.prototype.describeMatch = function (match,showSource) {
    const {findContext:context,findSource:sample} = this.dom;
    if (!context) return;
    sample.hidden = !match || !showSource;
    let message = '';
    if (match) {
      const {before,focus,after} = sourceExcerpt(match.snapshot.raw,match.offset,match.offset+match.length,16,16,32);
      const left = before.split(/\r\n?|\n/).at(-1), right = after.split(/\r\n?|\n/)[0];
      message = [left && '前文「'+left+'」','当前匹配「'+focus+'」',right && '后文「'+right+'」'].filter(Boolean).join('，');
      if (!sample.hidden) {
        const [prefix,hit,suffix] = sample.children;
        prefix.textContent = left;
        hit.textContent = focus;
        suffix.textContent = right;
      }
    }
    if (context.textContent !== message) context.textContent = message;
  };

  function appendSourceSample(parent,{label,text,from,to,change}) {
    const row = document.createElement('span'), head = document.createElement('strong');
    row.className = 'source-sample';
    head.textContent = label;
    const {before,focus,after} = sourceExcerpt(text,from,to,30,48,90);
    const mark = document.createElement('mark');
    mark.textContent = focus;
    const context = s => s.replace(/\r\n?|\n/g,'↵');
    row.append(head,context(before),mark);
    if (change === '') {
      const removal = document.createElement('em');
      removal.textContent = '删除此处';
      row.append(' → ',removal);
    } else if (change != null) {
      const ins = document.createElement('ins');
      const cut = change.length > 90 ? MF.inline.graphemes.segment(change).containing(90).index : change.length;
      ins.textContent = markedText(change.slice(0,cut))+(cut<change.length?'…':'');
      row.append(' → ',ins);
    }
    row.append(context(after));
    parent.append(row);
  }

  // A read-only view of the two fixed sources. Bound the DOM even for a
  // long book or a single Base64 line. Adjacent pages share an exact edge.
  function showVersions(parent, versions) {
    const root = document.createElement('div');
    root.id = 'modal-versions';
    const chunk = 32768;
    const count = Math.max(1,...versions.map(v=>Math.ceil(v.text.length/chunk)));
    const pages = versions.map(({text,label,path})=>{
      const section = document.createElement('div'), title = document.createElement('strong');
      const location = document.createElement('span'), pre = document.createElement('pre');
      title.textContent = label;
      location.textContent = path || '';
      pre.setAttribute('role','region');
      pre.setAttribute('aria-label',label);
      pre.tabIndex = 0;
      section.append(title,location,pre);
      root.append(section);
      const spans = text.length>chunk && MF.inline.graphemes.segment(text);
      const edge = n => {
        if (!n || n>=text.length) return Math.min(n,text.length);
        const line = text.slice(n-2048,n).lastIndexOf('\n');
        return line<0 ? spans.containing(n).index : n-2048+line+1;
      };
      return (index,end) => {
        pre.textContent = text.slice(edge(index*chunk),edge((index+1)*chunk));
        pre.scrollTop = end ? pre.scrollHeight : 0;
      };
    });
    const nav = document.createElement('div'), status = document.createElement('span');
    let index = 0;
    const go = (i,end = false) => {
      index = i;
      for (const show of pages) show(i,end);
      status.textContent = (i+1)+' / '+count;
      for (const btn of nav.querySelectorAll('button')) {
        btn.setAttribute('aria-disabled',String(i===(['first','prev'].includes(btn.dataset.page)?0:count-1)));
      }
    };
    if (count>1) {
      nav.className = 'version-pages';
      status.setAttribute('role','status');
      function turn(page,label,destination) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.page = page;
        btn.className = 'btn';
        btn.textContent = label;
        btn.onclick = () => { if (btn.getAttribute('aria-disabled')!=='true') go(destination(),page==='last'); };
        return btn;
      }
      nav.append(turn('first','首页',()=>0),turn('prev','上一页',()=>index-1),status,
        turn('next','下一页',()=>index+1),turn('last','末页',()=>count-1));
      root.prepend(nav);
    }
    go(0);
    parent.append(root);
  }

  App.prototype.showDialog = function (opts) {
    var self = this;
    if (this._modalResolve) this.closeDialog('cancel');
    this.closeMenus();
    if (!opts.keepPanel) this.closePanel();
    var card = byId('modal').querySelector('.modal-card');
    var tone = opts.tone || (opts.input ? 'info' : 'neutral');
    if (card) card.setAttribute('data-tone', tone);
    var badge = byId('modal-badge');
    if (badge) {
      var iconId = opts.icon || (tone === 'warning' ? 'i-save' : tone === 'danger' ? 'i-alert' : opts.input ? 'i-link' : 'i-doc');
      badge.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#' + iconId + '"/></svg>';
      badge.classList.toggle('hidden', opts.hideIcon === true);
    }
    byId('modal-title').textContent = opts.title || '';
    byId('modal-message').textContent = opts.message || '';
    const detail = byId('modal-detail');
    detail.textContent = opts.detail || '';
    for (const sample of opts.samples || []) appendSourceSample(detail,sample);
    var modalInput = byId('modal-input');
    if (modalInput) {
      if (opts.input) {
        modalInput.classList.remove('hidden');
        modalInput.value = opts.value != null ? String(opts.value) : '';
        modalInput.placeholder = opts.placeholder || '';
      } else {
        modalInput.classList.add('hidden');
        modalInput.value = '';
      }
    }
    var actions = byId('modal-actions'); actions.innerHTML = '';
    this._modalDefault = null;
    (opts.buttons || [{ id: 'cancel', label: '关闭' }]).forEach(function (spec) {
      var btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'btn' + (spec.primary ? ' primary' : '') + (spec.danger ? ' danger' : '') + (spec.dangerGhost ? ' danger-ghost' : '') + (spec.splitLeft ? ' modal-btn-left' : '');
      btn.textContent = spec.label; btn.setAttribute('data-choice', spec.id);
      if (spec.default) { self._modalDefault = spec.id; btn.setAttribute('data-default', 'true'); }
      btn.addEventListener('click', function () { self.closeDialog(spec.id); });
      actions.appendChild(btn);
    });
    this._modalPrevious = this.chromeFocus();
    if (this._panel) this._panel.layer.inert = true;
    byId('modal').classList.remove('hidden');
    const body = card.querySelector('.modal-body');
    if (opts.versions) showVersions(body,opts.versions);
    body.scrollTop = 0;
    body.tabIndex = body.scrollHeight > body.clientHeight ? 0 : -1;
    return new Promise(function (resolve) {
      self._modalResolve = resolve;
      if (opts.input && modalInput) {
        modalInput.focus();
        modalInput.select();
      } else {
        var focus = actions.querySelector('[data-default]') || actions.querySelector('.primary') || actions.querySelector('button');
        if (focus) focus.focus();
      }
    });
  };
  App.prototype.promptInput = function (opts) {
    if (typeof global.prompt === 'function' && global.prompt !== this._nativePrompt) {
      return global.prompt(opts.message || opts.title || '', opts.value || '');
    }
    if (opts.noteLink && this.notes?.picker) return this.notes.picker.prompt(opts);
    return this.showDialog({
      title: opts.title || '输入',
      message: opts.message || '',
      detail: opts.detail,
      input: true,
      value: opts.value || '',
      placeholder: opts.placeholder || '',
      buttons: [
        { id: 'cancel', label: '取消' },
        { id: 'ok', label: '确定', primary: true, default: true }
      ]
    }).then(function (choice) {
      if (choice !== 'ok') return null;
      var inp = byId('modal-input');
      return inp ? inp.value : null;
    });
  };
  App.prototype.closeDialog = function (choice) {
    if (!this._modalResolve) return;
    var resolve = this._modalResolve; this._modalResolve = null;
    byId('modal').classList.add('hidden');
    byId('modal-versions')?.remove();
    resolve(choice);
    var previous = this._modalPrevious; this._modalPrevious = null;
    if (this._panel) this._panel.layer.inert = false;
    if (previous) this.restoreChromeFocus(previous);
    this._resumeAutoSave();
  };
  App.prototype.bindLoading = function () {
    const stop = this.dom.loadCancel;
    stop.addEventListener('mousedown',e => e.preventDefault());
    // Escape must reach the loader before the underlying editing surface.
    window.addEventListener('keydown',e => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || this._modalResolve ||
          MF.DocumentSession.isComposing(this) || this.dom.loading.classList.contains('hidden')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop.click();
    },true);

    // A press queued during the last layout can hit the paragraph or checkbox
    // replacing the loader. Keep its release and click on the inert wrapper.
    byId('editor-wrap').addEventListener('pointerdown', e => {
      if (!e.isTrusted || e.button !== 0 || e.timeStamp >= this._uncoveredAt || this.dom.loading.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
    }, true);
  };
  App.prototype.showLoading = function (text, p, onCancel) {
    this.dom.loadCancel.onclick = () => {
      ++this._openToken;
      this.hideLoading();
      onCancel?.();
      this.focusReader();
    };
    this.dom.loadText.textContent = text; this.setLoadProgress(p || 0); this.dom.loading.classList.remove('hidden');
  };
  // Leave the button in place between press and release. The browser decides
  // whether releasing here (cancel) or elsewhere (continue) produces a click.
  App.prototype.waitForLoadClick = async function (ticket) {
    while (ticket === this._openToken && this.dom.loadCancel?.matches(':active') &&
           !document.hidden && document.hasFocus()) {
      await new Promise(resolve => setTimeout(resolve,16));
    }
  };
  App.prototype.setLoadProgress = function (p) {
    var value = Math.round(Math.max(0, Math.min(1, p || 0)) * 100);
    this.dom.loadBar.style.width = value + '%'; byId('load-progress').setAttribute('aria-valuenow', String(value));
  };
  App.prototype.hideLoading = function () {
    this.dom.loadCancel.onclick = null;
    this.dom.loading.classList.add('hidden');
    // No click can be aimed at the new page before its first render step.
    this._uncoveredAt = Infinity;
    requestAnimationFrame(() => { this._uncoveredAt = performance.now(); });
  };
  App.prototype.toast = function (msg, type) {
    var t = this.dom.toast; t.textContent = msg; t.classList.toggle('error', type === 'error'); t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.classList.toggle('save-confirmed', type === 'saved');
    t.classList.remove('hidden'); t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => {
      t.classList.remove('show');
      this._toastT = setTimeout(() => t.classList.add('hidden'), 220);
    }, type === 'error' ? 4800 : 2400);
  };
  App.prototype.refreshRecent = async function () {
    const {welcome, recentList, recentWrap} = this.dom;
    const request = ++this._recentRequest;
    const items = PF.isElectron && !welcome.classList.contains('hidden') ? await PF.recent() : [];
    if (request !== this._recentRequest) return;
    const active = document.activeElement;
    const focused = active?.closest('#recent-list li');
    const oldIndex = focused && Array.from(recentList.children).indexOf(focused);
    const rows = Array.isArray(items) ? items : [];
    recentWrap.classList.toggle('hidden', !rows.length);
    recentList.innerHTML = rows.map(item => {
      const ep = MF.escapeHtml(item.path);
      const parent = item.folderLabel || item.path.split(/[\\/]/).at(-2) || '';
      const label = item.name + ' · ' + parent;
      return '<li data-path="' + ep + '">' +
          '<button type="button" class="recent-item" title="' + ep + '（Ctrl+点击或中键在新窗口打开）">' +
            '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<bdi class="recent-name"></bdi><span class="rpath">' + MF.escapeHtml(parent) + '</span>' +
          '</button>' +
          newWindowButton('recent',label) +
        '</li>';
    }).join('');
    rows.forEach((item,i) => H.labelEnds(recentList.children[i].querySelector('.recent-name'),item.name));
    if (focused && !welcome.classList.contains('hidden')) {
      const current = rows.findIndex(item => item.path === focused.dataset.path);
      const row = recentList.children[current >= 0 ? current : Math.min(oldIndex,rows.length-1)];
      const next = row?.querySelector(active.matches('.recent-newwin') ? '.recent-newwin' : '.recent-item');
      (next || welcome.querySelector('[data-act="open"]')).focus();
    }
  };
  App.prototype.revealInFolder = async function (path = this.filePath) {
    if (!path) { this.toast('请先将文档保存到本地磁盘'); return false; }
    if (!PF.revealInFolder) return false;
    var r = await PF.revealInFolder(path);
    if (r && r.error) { this.toast(r.error, 'error'); return false; }
    return true;
  };
  App.prototype.about = async function () {
    const info = await PF.info();
    const runtime = info.electron ? 'Electron ' + info.electron : info.platform;
    const version = (info.version || '5.0.0').replace(/^(\d+\.\d+)\.0$/, '$1');
    this.toast('Timaeus V' + version + ' · ' + runtime);
  };
  App.prototype.aboutLarge = function () { this.toast('虚拟化渲染：仅渲染可视区块（约40个节点）；Fenwick 树增量管理高度；编辑只重排当前区块。'); };


  if (typeof document !== 'undefined' && document.addEventListener && typeof App.boot === 'function') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', App.boot);
    else App.boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
