/*!
 * Timaeus - document lifecycle, incremental block operations & history
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var PF = global.PF;
  var App = MF && MF.App;
  if (!App) return;
  var H = App._internal;
  var BT = H.BT;
  var FENCE = H.FENCE;

  var DEMO_MD = [
    '# Timaeus 演示文档', '',
    '从一篇短札到一部长书，在同一张纸上**阅读**、*修改*，随时回到原稿。', '',
    '> 点击普通文本即可在原排版中直接编辑，移开光标提交修改。正文直写不会误触发 Markdown 语法；将光标移到标题、粗体、链接或转义符号上，即可编辑浮现的淡色源码界定符。', '',
    '## 行内样式', '',
    '支持 **粗体**、*斜体*、***粗斜体***、~~删除线~~、==高亮==、' + BT + '行内代码' + BT + '，以及 [链接](https://example.com) 和自动链接 https://example.com 。', '',
    '## 列表与任务', '',
    '- 第一项', '- 第二项', '  - 嵌套项', '- [ ] 待办事项（点击复选框可切换）', '- [x] 已完成事项', '',
    '1. 有序一', '2. 有序二', '3. 有序三', '',
    '## 代码块', '',
    FENCE + 'js', 'const total = items.reduce((n, x) => n + x.value, 0);', 'function greet(name) { return name.toUpperCase(); }', FENCE, '',
    '## 表格', '',
    '| 操作 | 快捷键 | 用途 |', '|:-----|:------:|---------:|', '| 阅读 | F8 | 专注当前段落 |', '| 编辑 | Ctrl+/ | 切换源码 |', '| 返回 | Alt+← | 回到跳转前的位置 |', '',
    '## 数学公式', '', '$$', 'e^{i\\pi} + 1 = 0', '$$', '', '行内公式 $E = mc^2$ 也支持。', '',
    '## 引用与分隔', '', '> 单层引用', '> > 嵌套引用', '', '---', '',
    '结束。试着打开一个 5MB 甚至 10MB 的文件看看流畅度。', ''
  ].join('\n');


  /* ---------------- document lifecycle ---------------- */
  App.prototype._sourceGutter = function (idx, count) { return this.doc.sourceGutter(idx, count); };
  App.prototype.rebuildIdIndex = function () { this.doc.rebuildIndexes(); };
  App.prototype.indexOfId = function (id) { return this.doc.indexOfId(id); };
  App.prototype.computeBaseUrl = function (p) {
    if (!p || !PF.isElectron) return '';
    var norm = p.replace(/\\/g, '/'); var idx = norm.lastIndexOf('/');
    var dir = idx >= 0 ? norm.slice(0, idx + 1) : '';
    return dir ? 'file:///' + encodeURI(dir.replace(/^\/+/, '')).replace(/#/g, '%23').replace(/\?/g, '%3F') : '';
  };


  var { sourceVersion, isSourceCurrent, needsDecision, isComposing } = MF.DocumentSession;

  function checkOpenSource(app, source) {
    if (isSourceCurrent(app, source)) return true;
    app.toast('当前文档又有修改，已取消切换。');
    return false;
  }

  function commitBeforeOpen(app) {
    if (isComposing(app)) {
      app.toast('请先完成当前输入，再切换文档。');
      return false;
    }
    return app.commitActiveEdit();
  }

  App.prototype.openDoc = function (doc) { return this._openCandidate(doc); };

  async function missingRecent(app, path, error, current) {
    const items = await PF.recent();
    if (!current()) return null;
    if (!Array.isArray(items) || !items.some(item => item.path === path)) return error;
    app.hideLoading();
    const choice = await app.showDialog({
      title:'找不到最近打开的文件', message:'文件可能已移动，或所在磁盘尚未连接。',
      detail:path+'\n移出列表只会移除这条记录，不会删除文件。',
      buttons:[
        {id:'remove',label:'移出列表',splitLeft:true},
        {id:'cancel',label:'取消',default:true},
        {id:'locate',label:'定位文件…',primary:true}
      ]
    });
    if (!current()) return null;
    if (choice === 'locate') return PF.open(path);
    if (choice === 'remove') {
      const result = await PF.removeRecent(path);
      if (result?.error) app.toast('无法移出列表。'+result.error,'error');
    }
    return null;
  }

  function* prepareDocument(app,syntax,{li,blocks},text) {
    const candidate = new MF.DocumentModel(syntax);
    const {fontSize,lineWidth} = app.settings;
    const heights = new MF.PagedMetrics(), estimate = block => app.estimate(block,li);
    for (const batch of candidate.loadSteps(li,blocks,text)) {
      heights.splice(heights.size,0,batch,estimate,true);
      yield heights.size / candidate.blockCount();
    }
    // A setting may have changed while the detached book was being built.
    const valid = fontSize === app.settings.fontSize && lineWidth === app.settings.lineWidth;
    return {candidate,heights:valid ? heights : null};
  }

  App.prototype._openCandidate = async function (doc, pathToRead) {
    if (!pathToRead && !doc) return false;
    if (doc && doc.error) { this.toast('打开失败：' + doc.error, 'error'); return false; }
    var source = this._transitionSource;
    if (!source) {
      if (!commitBeforeOpen(this)) return false;
      source = sourceVersion(this);
    }
    if (!checkOpenSource(this, source)) return false;
    var self = this, ticket = ++this._openToken;
    var reading = !!pathToRead;
    try {
      if (reading) {
        // Reading may continue in the main process. Cancel releases this
        // window immediately and the late result has no publication path.
        const cancelled = new Promise(resolve => this.showLoading('正在打开…',0,resolve));
        doc = await Promise.race([PF.read(pathToRead),cancelled]);
        await this.waitForLoadClick(ticket);
        if (ticket !== this._openToken) return false;
        if (doc?.code === 'missing' && PF.isElectron) {
          doc = await missingRecent(this,pathToRead,doc,() => ticket === this._openToken && checkOpenSource(this,source));
          if (!doc || doc.openedInWindows || ticket !== this._openToken) return false;
        }
        if (!doc || doc.error) {
          this.toast('无法打开：' + ((doc && doc.error) || pathToRead), 'error');
          return false;
        }
        if (!checkOpenSource(this, source)) return false;
        reading = false;
      }
      var text = doc.text || '';
      this.showLoading('正在打开 ' + (doc.name || '') + ' …', 0);
      var t0 = performance.now();
      const large = text.length > 500000;
      let prepared;
      for (;;) {
        prepared = null;
        const syntax = this.doc.syntax;
        const current = () => ticket === this._openToken && syntax === this.doc.syntax && isSourceCurrent(this,source);
        const result = large ? await MF.lexChunked(text,p => this.setLoadProgress(p*.68),8192,() => !current(),syntax)
          : MF.lex(text,syntax);
        if (result && current()) {
          const steps = prepareDocument(this,syntax,result,text);
          const pane = this.sourcePane?.active && MF.SourcePane.large(result.li.count) && this.sourcePane;
          prepared = large || pane ? await MF.work.inSlices(steps,current,p => this.setLoadProgress(.68+(pane ? .16 : .32)*p))
            : MF.work.finish(steps);
          if (prepared && pane) {
            prepared.source = await MF.work.inSlices(pane.prepare(text,result.li),current,p => this.setLoadProgress(.84+.16*p));
            if (!prepared.source) prepared = null;
          }
          if (large || pane) await this.waitForLoadClick(ticket);
        }
        if (ticket !== this._openToken || !checkOpenSource(this,source)) return false;
        if (syntax === this.doc.syntax) break;
      }
      if (!prepared) return false;
      const {candidate,heights} = prepared;
      var filePath = doc.path || null;
      var baseUrl = this.computeBaseUrl(filePath);
      if (!this.commitActiveEdit() || !checkOpenSource(this, source)) return false;
      if (this.editor) this.editor.hideFloatingTableTools();
      if (!this.dom.findbar.classList.contains('hidden')) this.finder.close(false);
      this.hideFloatingBar();
      this.hideReadingTip?.();
      this.closePanel(this.dom.noteReader);
      this.closePanel(this.dom.linkReader);
      this.editor.clearDocSelection(false);
      // The editor and finder keep references to this model instance.
      this.flushScrollPosition();
      this.endRecovery?.();
      Object.assign(this.doc, candidate);
      this._trail.length = 0;
      this._beforeSidebar = null;
      this.dom.back?.classList.add('hidden');
      this._docId++;
      this._restoreTicket = doc.restoreTicket;
      this.setLastExport(null);
      this.resetSaveQueue();
      this.filePath = filePath; this.fileName = doc.name || '未命名.md'; this.fileMtime = doc.mtime == null ? null : doc.mtime;
      this.fileVersion = doc.version || null;
      this.fileFormat = doc.format || null;
      this._lastWrite = null;
      this._saveRecoveryPath = null;
      this._setSavePause(this.fileFormat && this.fileFormat.lossy ? '编码无法无损保存，请另存副本' : '');
      this._imageBases = new Set(baseUrl ? [baseUrl] : []);
      this._pendingImages = doc.pendingImages?.length ? new Map(doc.pendingImages) : null;
      if (doc.assetBase) this._imageBases.add(doc.assetBase);
      this.baseUrl = baseUrl;
      this._savedRevision = this.doc.revision;
      this.syncDirty();
      if (this.finder) this.finder.onDocumentReset();
      this.editor.lastIndex = -1;
      this._folded?.clear();
      this.outlineQuery = '';
      if (this.dom.outlineFilter) this.dom.outlineFilter.value = '';
      // Choose the reading width before measuring the first screen.
      const headings = this.dom.outline && MF.outline.headings(this.doc);
      if (headings) this.openDocumentSidebar(headings);
      this.virt.setScrollTop(0);
      this.virt.setDocument(this.li, this.doc.blocks, true,heights);
      if (this.sourcePane?.active) {
        try { this.sourcePane.load(0,true,null,prepared.source); }
        catch (error) { this._sourceFailed(error); }
      }
      this.reopenPage();
      this.dom.welcome.classList.add('hidden');
      if (text) this.focusReader({opening:true});
      this.buildOutline(headings);
      this._lastOpenMs = performance.now() - t0;
      this.updateStatus(true);
      this.updateTitle();
      this.refreshRecent();
      this.renderFilesList();
      this.notes?.opened();
      if (this.filePath) this.loadFolderForPath(this.filePath);
      if (!text) requestAnimationFrame(function () { if (self.mode !== 'source' && ticket === self._openToken && self.blocks[0]) self.editor.enter(0, { atStart: true }); });
      return true;
    } catch (err) {
      if (ticket === this._openToken) this.toast((reading ? '无法打开：' : '无法解析文档：') + (err && err.message || err), 'error');
      return false;
    } finally {
      if (ticket === this._openToken) this.hideLoading();
    }
  };
  App.prototype.openText = function (text, name, path) { return this.openDoc({ text: text, name: name || '未命名.md', path: path || null, bytes: (text || '').length, mtime: null }); };

  // Switching and closing have different guards, but discard has the
  // same consequence. Neither action may treat a backup as a saved file.
  function unsavedPrompt(app, title, saveLabel) {
    const detail = [
      PF.isElectron && app.filePath,
      app._savePause,
      app._draft?.failure && '本次未备份 · '+app._draft.failure,
      app._draft?.receipt ? '不保存会放弃当前修改，并移除本窗口的临时恢复副本。' :
        '不保存会放弃当前修改。'
    ].filter(Boolean).join('\n');
    return {title,tone:'warning',icon:'i-save',detail,
      message:'文档“'+app.fileName+'”有尚未保存的修改。',
      buttons:[
        {id:'discard',label:'不保存',dangerGhost:true,splitLeft:true},
        {id:'cancel',label:'取消'},
        {id:'save',label:saveLabel,primary:true,default:true}
      ]};
  }

  App.prototype.replaceDocument = async function (task) {
    if (this._transitioning) { this.toast('请先完成当前文档操作。'); return false; }
    this._transitioning = true;
    try {
      if (!commitBeforeOpen(this)) return false;
      var source = sourceVersion(this);
      if (this.dirty) {
        var choice = await this.showDialog(unsavedPrompt(this,'切换前保存更改？','保存并继续'));
        if (!choice || choice === 'cancel') return false;
        if (!checkOpenSource(this, source)) return false;
        if (choice === 'save') {
          if (!await this.save()) return false;
          if (this.dirty || !isSourceCurrent(this, source)) { this.toast('保存期间又产生了修改，已暂停切换；请再次保存。'); return false; }
        }
      }
      this._transitionSource = source;
      return await task();
    } finally {
      this._transitionSource = null;
      this._transitioning = false;
      this._resumeAutoSave();
    }
  };

  App.prototype.confirmWindowClose = async function (opts) {
    if (isComposing(this)) {
      this.toast('请先确认或取消正在输入的文字，再关闭窗口。');
      return 'cancel';
    }
    var quitting = !!(opts && opts.quitting);
    var ask = dialog => {
      var result = this.showDialog(dialog);
      if (opts && opts.onModal) opts.onModal(this._modalResolve);
      return result;
    };
    if (this.hasPendingSettings() && !await this.flushSettings()) {
      if (opts && opts.current && !opts.current()) return 'cancel';
      var proceed = await ask({
        title: '偏好设置尚未保存', message: '设置写入失败或超时。取消关闭可重试，继续将放弃未写入的设置。',
        buttons: [{ id: 'cancel', label: '取消关闭' }, { id: 'continue', label: '继续关闭' }]
      });
      if (proceed !== 'continue') return 'cancel';
    }
    if (isComposing(this) || (opts && opts.current && !opts.current())) return 'cancel';
    if (!needsDecision(this)) return 'discard';
    var choice = await ask(unsavedPrompt(this,quitting ? '退出前保存更改？' : '关闭前保存更改？',
      quitting ? '保存并退出' : '保存并关闭'));
    if (choice === 'discard') {
      this.cancelAutoSave();
      return 'discard';
    }
    if (choice === 'save') {
      var ok = await this.save();
      if (ok && !needsDecision(this)) return 'saved';
      if (ok && this.dirty) this.toast('保存期间又产生了修改，已取消关闭。请再次保存。');
    }
    return 'cancel';
  };

  App.prototype.isBlankWindow = function () {
    if (this.dom.welcome && !this.dom.welcome.classList.contains('hidden')) return true;
    return !this.filePath && !needsDecision(this) && !this.li.text &&
      this.blocks.length <= 1 && (!this.blocks[0] || this.blocks[0].empty || !MF.blockText(this.li, this.blocks[0]).trim());
  };

  App.prototype.syncWindowMeta = function () {
    if (PF.setWindowFile) {
      PF.setWindowFile({
        documentId: this._docId,
        restoreTicket: this._restoreTicket,
        path: this.filePath || null,
        name: this.fileName || '未命名.md',
        dirty: needsDecision(this),
        isBlank: this.isBlankWindow()
      });
    }
  };

  App.prototype.openFileDialog = async function (opts) {
    if (!commitBeforeOpen(this)) return false;
    var doc = await PF.open(this.filePath || undefined, opts);
    if (!doc) return false;
    if (doc.openedInWindows) return true;
    var self = this; return this.replaceDocument(function () { return self.openDoc(doc); });
  };

  App.prototype.newWindow = function (filePath) {
    if (PF.newWindow) return PF.newWindow(filePath ? { path: filePath } : undefined);
    return false;
  };

  App.prototype.closeWindow = function () {
    if (PF.closeWindow) return PF.closeWindow();
    return false;
  };

  App.prototype.openFolderDialog = async function () {
    if (!PF.isElectron || !PF.openFolder) {
      this.toast('桌面版支持打开本地文件夹工作区。');
      return false;
    }
    var docId = this._docId, filePath = this.filePath, request = ++this._folderRequest;
    var folder = await PF.openFolder(this.folderData && this.folderData.root || filePath || undefined);
    if (docId !== this._docId || filePath !== this.filePath || request !== this._folderRequest) return false;
    if (!folder) return false;
    if (folder.error) { this.toast('无法读取文件夹：' + folder.error, 'error'); return false; }
    this.folderData = folder;
    this.showSidebarTab('files');
    this.renderFilesList();
    if (folder.files && folder.files.length && this.dom.welcome && !this.dom.welcome.classList.contains('hidden')) {
      await this.openPath(folder.files[0].path);
    }
    return true;
  };

  App.prototype.loadFolderForPath = async function (filePath) {
    if (!PF.isElectron || !PF.listFolder || !filePath) return;
    var docId = this._docId, currentPath = this.filePath, request = ++this._folderRequest;
    try {
      var res = await PF.listFolder(filePath);
      if (docId === this._docId && currentPath === this.filePath && request === this._folderRequest && res && !res.error) {
        this.folderData = res;
        this.renderFilesList();
      }
    } catch (e) {}
  };

  App.prototype.openPath = async function (p, opts) {
    if (!p) return false;
    var normTarget = String(p).replace(/\//g, '\\').toLowerCase();
    var normCurrent = this.filePath ? String(this.filePath).replace(/\//g, '\\').toLowerCase() : '';
    if (normCurrent && normCurrent === normTarget && !(opts && opts.forceReload)) {
      return true;
    }
    if (!commitBeforeOpen(this)) return false;
    if (PF.isElectron && PF.focusWindowByFile && !(opts && opts.skipFocusOther)) {
      try {
        if (await PF.focusWindowByFile(p)) return true;
      } catch (e) {}
    }
    var self = this;
    return this.replaceDocument(function () { return self._openCandidate(null, p); });
  };

  App.prototype.newFile = function () {
    var self = this;
    return this.replaceDocument(async function () {
      var ok = await self.openText('', '未命名.md', null);
      if (ok && self.blocks[0]) self.editor.enter(0, { atStart: true });
      return ok;
    });
  };

  App.prototype.zoomText = function (d) {
    var f = Math.min(32, Math.max(12, (this.settings.fontSize || 16) + d));
    if (f === this.settings.fontSize) return;
    this.settings.fontSize = f; this.applySettings(); this.saveSettings(); this.syncSettingsUI(); this.virt.invalidateAll();
  };
  App.prototype.bindZoom = function () {
    var self = this;
    document.addEventListener('wheel', function (e) {
      if (!e.ctrlKey || self._modalResolve) return;
      e.preventDefault(); self.zoomText(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  };
  App.prototype.openDemo = function (opts) {
    if (PF.isElectron && opts && opts.preferNewWindow && !this.isBlankWindow() && PF.newWindow) {
      return PF.newWindow({ action: 'demo', forceNewWindow: true });
    }
    var self = this;
    return this.replaceDocument(function () { return self.openText(DEMO_MD, 'demo.md', null); });
  };
  App.prototype.openLargeDemo = function (opts) {
    if (PF.isElectron && !this.isBlankWindow() && !(opts && opts.inCurrentWindow) && PF.newWindow) {
      return PF.newWindow({ action: 'largeDemo', forceNewWindow: true });
    }
    var self = this;
    return this.replaceDocument(function () {
      var unit = ['## 章节标题', '', '这是一个 **压力测试** 段落，包含 [链接](https://example.com)、' + BT + '行内代码' + BT + ' 与一些中文文字，用来模拟真实文档的排版密度。', '',
        '- 列表项一', '- 列表项二', '  - 嵌套项', '', FENCE + 'js', 'const total = items.reduce((n, x) => n + x.value, 0);', FENCE, '',
        '| 列 A | 列 B |', '|---|---|', '| 值 | 值 |', '', '> 一条引用说明。', ''].join('\n');
      var target = 5 * 1048576, s = '';
      while (s.length < target) s += unit;
      return self.openText(s, 'stress-5MB.md', null);
    });
  };

  App.prototype.commitActiveEdit = function ({keepEditing = false} = {}) {
    if (this.sourcePane?.active) return this.sourcePane.commit();
    // A virtual selection can own an IME composition without an active block.
    const editor = this.editor;
    if (editor?.composing) return false;
    if (!editor?.isEditing()) return true;
    // Saving and exporting need the latest text, but do not leave the page.
    // Restore synchronously. The user can already be elsewhere when I/O ends.
    if (keepEditing && !editor.hasUncommittedChanges()) return true;
    const caret = keepEditing && this.dom.content?.contains(document.activeElement) && editor.navigationCaret();
    if (!editor.commit(false,undefined,!!caret)) return false;
    // A retained view already owns its caret. An intervening edit may
    // also have taken focus elsewhere while the old draft was closing.
    if (caret && !editor.isEditing() && !editor.hasDocSelection()) restorePosition(this,{caret});
    return true;
  };

  // Confirmed text, including uncommitted input. Empty is valid; null
  // means no trustworthy reading is available at this instant.
  App.prototype.readDraft = function () {
    return MF.DocumentSession.readDraft(this);
  };

  /* ---------------- incremental editing & block operations ---------------- */
  // Undo can update the source view while the live viewport is hidden.
  // Even if *both* live renders fail, CodeMirror must receive the new
  // revision before it can accept another keystroke.
  // Even a failed notification after acceptance must not turn success
  // into a request to repeat the edit.
  function editWarning(app,message) {
    try { app.toast(message,'error'); }
    catch (error) { console.error('Edit warning could not be shown',error); }
  }

  function restorePosition(app,receipt,fromSource) {
    try { syncPosition(app,receipt,fromSource); }
    catch (error) {
      console.error('Position restoration failed',error);
      editWarning(app,'修改已保留，但无法恢复原来的输入位置。请重新选择位置。');
    }
  }

  function syncPosition(app,receipt,fromSource) {
    if (fromSource) return;
    const pane = app.sourcePane?.active && app.sourcePane;
    if (pane) {
      try { pane.refresh(receipt); }
      catch (error) {
        console.error('Source synchronization failed',error);
        try { pane.load(0,true,app.editor.sourcePosition(receipt.caret)); }
        catch (reloadError) { app._sourceFailed(reloadError,receipt.caret); }
      }
    } else if (receipt.caret) {
      app.editor.restoreAfterWrite(mount => app.editor.restoreStructuralCaret(receipt.caret,mount));
    }
  }

  App.prototype._applyModelReceipt = function (receipt,{scrollTop,fromSource,editingView,finishHistory} = {}) {
    if (!receipt?.ok) return null;
    // The renderer needs the result, never the model's live blocks or history.
    const {ok,changed,idx,removedCount,insertedCount,focusIndex,beforeRevision,revision} = receipt;
    const result = {ok,changed,idx,removedCount,insertedCount,focusIndex,beforeRevision,revision};
    if (!changed) return Object.freeze(result);
    ++this._countsToken;
    // From here on the model is committed. A view error must not retry the edit.
    try { this.syncDirty(); }
    catch (error) {
      this.dirty = true;
      console.error('Dirty state update failed',error);
      editWarning(this,'修改已保留，保存状态更新失败。请手动保存。');
    }
    try {
      if (this.editor && this.editor.hasDocSelection()) this.editor.clearDocSelection(false);
      const replay = finishHistory && this.editor.rich && receipt.caret?.caret?.kind === 'range' &&
        receipt.caret.id === receipt.inserted?.[0]?.id;
      if (this._refreshEditedRange(receipt,scrollTop,replay ? this.editor.activeView() : editingView,replay)) {
        result.retained = true;
      }
    } catch (error) {
      try {
        this.virt.setDocument(this.li, this.doc.blocks, true);
        if (scrollTop != null) this.virt.setScrollTop(scrollTop);
      } catch (rebuildError) {
        editWarning(this,'修改已保留，但视图刷新失败。请另存副本后重新打开。');
      }
    }
    if (finishHistory) {
      try { finishHistory(result.retained); }
      catch (error) {
        console.error('History cleanup failed',error);
        editWarning(this,'内容已恢复，请重新选择输入位置。');
      }
    }
    restorePosition(this,receipt,fromSource);
    try { this.scheduleAutoSave(); }
    catch (error) {
      console.error('Save scheduling failed',error);
      editWarning(this,'修改已保留，自动保存未能启动。请手动保存。');
    }
    try { this.reportEdit(receipt); }
    catch (error) {
      console.error('Edit notification failed', error);
      editWarning(this,'修改已保留，状态栏更新失败。请手动保存。');
    }
    return Object.freeze(result);
  };

  // The accepted Markdown decides what may stay on screen. Compare the
  // current paragraph with a fresh, inert rendering before retaining focus.
  // Widgets, open markers, references and structural edits remount as usual.
  function matchingParagraph(app,idx,b,view,replay) {
    const el = view.parentElement, p = view.firstChild;
    if (!el || app.virt.getMountedElement(idx) !== el ||
        b.type !== 'paragraph' || b.empty || el.dataset.id !== String(b.id) ||
        !el.classList.contains('mf-block-paragraph') ||
        view.ownerDocument.activeElement !== view ||
        p?.tagName !== 'P' || p.nextSibling || p.className !== 'mf-p' || p.attributes.length !== 1 ||
        p.querySelector(':not(strong,em,del,mark),[data-mf-raw-open]')) return;
    const template = view.ownerDocument.createElement('template');
    template.innerHTML = MF.renderBlock(app.li,b,app.renderOpts(),0);
    const fresh = template.content.firstChild;
    if (!fresh || fresh.nextSibling) return;
    if (fresh.isEqualNode(p)) return el;
    if (replay) return replayParagraph(p,fresh) ? el : undefined;

    // Chromium splits long plain text at internal size limits. Typing can
    // move that boundary by a character. Join adjacent text only on copies,
    // never in the author's selection or across a formatting boundary.
    if (p.childElementCount || fresh.childElementCount) return;
    const copy = p.cloneNode(true);
    copy.normalize();
    fresh.normalize();
    if (fresh.isEqualNode(copy)) return el;
  }

  // Undo already has a model revision and an explicit destination caret.
  // A single differing text run can stay in place only if substituting it
  // in the detached copy proves the rest of the rendering is identical.
  function replayParagraph(p,fresh) {
    if (!p.childElementCount && !fresh.childElementCount) {
      // For split long text, use exactly the text nodes a remount would
      // produce. Caret paths into the second node must remain valid.
      if (!p.cloneNode(false).isEqualNode(fresh.cloneNode(false))) return false;
      p.replaceChildren(...fresh.childNodes);
      return true;
    }
    const walk = root => root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const left = walk(p), right = walk(fresh);
    while (left.nextNode() && right.nextNode()) {
      const before = left.currentNode, after = right.currentNode;
      const data = after.data;
      if (before.data === data) continue;
      after.data = before.data;
      if (!p.isEqualNode(fresh)) return false;
      before.data = data;
      return true;
    }
    return false;
  }

  App.prototype._refreshEditedRange = function (receipt,scrollTop,editingView,replay) {
    const {idx,removedCount:count} = receipt;
    if (receipt.sameBlockOrder && this.virt.refreshText) this.virt.refreshText(this.doc.blocks);
    else if (receipt.fullRefresh || receipt.touchesRefs || !this.virt.replaceRange) this.virt.setDocument(this.li, this.doc.blocks);
    else {
      const reading = receipt.matchBlock && !receipt.caret && this.mode === 'live' && !this.editor?.isEditing();
      const retained = editingView && count === 1 && receipt.inserted.length === 1 &&
        matchingParagraph(this,idx,receipt.inserted[0],editingView,replay);
      this.virt.replaceRange(this.doc.blocks,idx,count,receipt.inserted,reading && receipt.matchBlock,retained);
      if (retained && this.virt.getMountedElement(idx) === retained &&
          editingView.ownerDocument.activeElement === editingView) return true;
    }
    if (receipt.fullRefresh && scrollTop != null && scrollTop !== this.virt.getScrollTop()) {
      this.virt.setScrollTop(scrollTop);
      this.virt.render(true);
    }
  };

  App.prototype.applyEdit = function (idx,newRaw,history,editingView) {
    return this._applyModelReceipt(this.doc.applyEdit(idx,newRaw,{history}),{editingView});
  };

  App.prototype.splitBlockIntoTwo = function (idx, leftMd, rightMd, splitOpts) {
    return this._applyModelReceipt(this.doc.splitBlockIntoTwo(idx, leftMd, rightMd, {
      history: splitOpts?.history,
      emptyBeforeRight: !!splitOpts?.emptyBeforeRight, preserveTerminal: !!splitOpts?.preserveTerminal
    }));
  };

  App.prototype.appendEmptyParagraphAfter = function (idx,ephemeral,history) {
    return this._applyModelReceipt(this.doc.appendEmptyParagraphAfter(idx,ephemeral,{history}));
  };

  App.prototype.insertEmptyParagraphBefore = function (idx, headingRaw, history) {
    return this._applyModelReceipt(this.doc.insertEmptyParagraphBefore(idx,{headingRaw,history}));
  };

  App.prototype.convertBlockToEmptyParagraph = function (idx,history) {
    return this._applyModelReceipt(this.doc.convertBlockToEmptyParagraph(idx,{history}));
  };

  App.prototype.removeEmptyBlockAt = function (idx) {
    return this._applyModelReceipt(this.doc.removeEmptyBlockAt(idx));
  };

  App.prototype.mergeBlocks = function (firstIdx, lastIdx, mergedRaw, joinTypes, options) {
    return this._applyModelReceipt(this.doc.mergeBlocks(firstIdx,lastIdx,mergedRaw,{joinTypes,...options}));
  };

  App.prototype.reportEdit = function (receipt) {
    this.updateTitle();
    if (this._countsReady) this.updateStatus(false);
    else this.scheduleCounts();
    if ((receipt.fullRefresh && !receipt.sameBlockOrder) || receipt.anyHeading ||
        (receipt.touchesRefs && this.outline?.some(h=>h.usesRefs))) this.scheduleOutline(receipt);
    if (this.finder) this.finder.onDocumentEdit();
  };

  App.prototype.applyBatchReplace = function (replaceBlock,job) {
    if (!this.blocks.length) return 0;
    const replace = raw => replaceBlock(raw);
    const finish = receipt => {
      if (!receipt?.ok) return 0;
      let scrollTop;
      try { scrollTop = this.virt.getScrollTop(); }
      catch (error) { console.error('Scroll position unavailable after replacement',error); }
      this._applyModelReceipt(receipt,{scrollTop});
      return receipt.totalReplaced;
    };
    if (!job) return finish(this.doc.applyBatchReplace(replace));
    const source = sourceVersion(this), {mode,_openToken:open} = this;
    const current = () => job.current() && this.mode === mode && this._openToken === open &&
      !this._transitioning && !this._modalResolve && !this.editor.isEditing() && isSourceCurrent(this,source);
    return MF.work.inSlices(this.doc.batchReplaceSteps(replace),current,job.progress,finish);
  };


  App.prototype._replayHistory = function (undo) {
    if (isComposing(this)) return false;
    if (this.sourcePane?.active && this.sourcePane.pending) {
      const revision = this.doc.revision;
      if (!undo || !this.sourcePane.commit()) return false;
      if (this.doc.revision === revision) return true;
    }
    if (this.editor && this.editor.isEditing()) return this.editor.applyDraftHistory(undo ? 'undo' : 'redo');
    return this._replayDocumentHistory(undo);
  };

  App.prototype._replayDocumentHistory = function (undo,future,finishHistory) {
    let receipt;
    try { receipt = undo ? this.doc.undo({future}) : this.doc.redo(); }
    catch (error) {
      console.error('History replay failed',error);
      editWarning(this,'未能恢复这一步，原有编辑仍保留。');
      return false;
    }
    if (!receipt?.ok) {
      if (finishHistory) editWarning(this,'这一步与当前文稿不符，原有编辑仍保留。');
      return false;
    }
    return !!this._applyModelReceipt(receipt,{finishHistory});
  };

  App.prototype.undo = function () { return this._replayHistory(true); };
  App.prototype.redo = function () { return this._replayHistory(false); };
  function enterInsertedBlock(app,receipt,carets,options) {
    if (!receipt) return false;
    try {
      app.editor.restoreAfterWrite(mountAttempt => app.editor.enterKeepingScroll(receipt.focusIndex,{...options,mountAttempt}));
      carets.after = app.editor.structuralCaret();
    } catch (error) {
      console.error('Inserted block focus failed',error);
      editWarning(app,'修改已保留，请重新选择输入位置。');
    }
    return true;
  }

  App.prototype.insertBlock = function (raw,{before,select,afterCurrent} = {}) {
    if (isComposing(this)) return false;
    if (this.sourcePane?.active) {
      const cm = this.sourcePane.cm;
      cm.replaceSelection(raw,'end','insert');
      cm.focus();
      return true;
    }
    const carets = {before:before ?? this.editor.navigationCaret()};
    // Committing can split the draft into several blocks. Keep the next
    // sibling as the boundary so the template follows the last fragment.
    const idx = this.editor.isEditing() ? this.editor.editing : this.editor.lastIndex;
    const next = afterCurrent && idx >= 0 && this.doc.getBlock(idx+1);
    if (!this.commitActiveEdit() || !this.blocks.length) return false;
    const end = next ? this.doc.indexOfId(next.id) : this.blocks.length;
    let receipt;
    try { receipt = this._applyModelReceipt(this.doc.insertBlockAfter(end-1,raw,{carets})); }
    catch (error) { console.error('Block insertion failed',error); }
    if (!receipt) {
      if (carets.before) this.editor.restoreStructuralCaret(carets.before);
      this.toast('此处无法插入独立区块，请检查围栏是否闭合，或换一个位置。');
      return false;
    }
    return enterInsertedBlock(this,receipt,carets,select && {
      placeCaret:view => this.editor.selectText(view,select) || this.editor.placeCaret(view,false)
    });
  };

  App.prototype.insertMermaid = function () {
    if (!this.blocks.length) return this.newFile().then(ok => ok && this.insertMermaid());
    const snippet = FENCE + 'mermaid\ngraph TD\n  A[开始] --> B[结束]\n' + FENCE;
    return this.insertBlock(this.sourcePane?.active ? snippet+'\n' : snippet,{afterCurrent:true});
  };

  App.prototype.insertFootnoteDef = function () {
    if (isComposing(this)) return false;
    var self = this;
    if (this.settings.footnotes === false) {
      this.toast('请先在 Markdown 设置中启用脚注语法。');
      return false;
    }
    if (!this.blocks.length) {
      return this.newFile().then(function (ok) { if (ok) return self.insertFootnoteDef(); return false; });
    }
    const cm = this.sourcePane?.active && this.sourcePane.cm;
    const before = !cm && this.editor.navigationCaret();
    if (!cm && !this.commitActiveEdit()) return false;
    const opts = {...this.renderOpts(),katex:false,onFootnoteRef:reserve};
    const {li,blocks} = cm ? MF.lex(cm.getValue(),opts) : this;
    let maxId = '0';
    function reserve(id) {
      if (!/^\d+$/.test(id)) return;
      id = id.replace(/^0+(?=\d)/,'');
      if (id.length > maxId.length || (id.length === maxId.length && id > maxId)) maxId = id;
    }
    for (const b of blocks) {
      if (b.type === 'footnote') reserve(b.footnoteId);
      if (!/^(paragraph|heading|list|quote|table|footnote)$/.test(b.type)) continue;
      const body = MF.blockText(li,b);
      if (!body.includes('[^')) continue;
      MF.renderBlock(li,b,opts,0);
    }
    var nextId = String(BigInt(maxId) + 1n);
    const select = '脚注说明', raw = '[^' + nextId + ']: ' + select;
    if (cm) {
      const from = cm.getCursor('from'), to = cm.getCursor('to');
      const head = from.ch ? '\n\n' : cm.getLine(from.line-1)?.trim() ? '\n' : '';
      const tail = to.ch < cm.getLine(to.line).length ? '\n\n' : cm.getLine(to.line+1)?.trim() ? '\n' : '';
      cm.operation(() => {
        const end = cm.indexFromPos(from)+head.length+raw.length;
        cm.replaceSelection(head+raw+tail,'end','insert');
        cm.setSelection(cm.posFromIndex(end-select.length),cm.posFromIndex(end));
      });
      cm.focus();
      return true;
    }
    return this.insertBlock(raw,{before,select});
  };

  App.prototype.insertFrontmatter = function () {
    var self = this;
    if (this.settings.frontmatter === false) {
      this.toast('请先在 Markdown 设置中启用 Front matter（YAML）语法。');
      return false;
    }
    if (!this.blocks.length) {
      return this.newFile().then(function (ok) { if (ok) return self.insertFrontmatter(); return false; });
    }
    var template = '---\ntitle: \n---\n';
    if (this.sourcePane?.active) {
      var cm = this.sourcePane.cm;
      if (this.sourcePane.composing) return false;
      if (/^ {0,3}---[ \t]*$/.test(cm.getLine(0) || '') &&
          MF.scan(new MF.LineIndex(cm.getValue()), 0, 1, [], 0, this.renderOpts())[0]?.type === 'frontmatter') {
        cm.setCursor(Math.min(1, cm.lastLine()), (cm.getLine(1) || '').length);
        cm.focus();
        this.toast('文档顶部已存在前置元数据');
        return true;
      }
      cm.operation(() => {
        cm.replaceRange(template + '\n', { line: 0, ch: 0 }, { line: 0, ch: 0 }, 'insert');
        cm.setCursor(1, 7);
      });
      cm.focus();
      return true;
    }
    const carets = {before:this.editor.navigationCaret()};
    if (!this.commitActiveEdit()) return false;
    var first = this.doc.getBlock(0);
    if (first && first.type === 'frontmatter') {
      this.virt.scrollToIndex(0, 'start');
      this.editor.enter(0, { atStart: false });
      this.toast('已定位到文档前置元数据');
      return true;
    }
    const nl = this.doc.preferredEol(0,true);
    const firstRaw = MF.blockText(this.li,first);
    const fm = template.replace(/\n/g,nl) + (firstRaw && first.type !== 'blank' ? nl : '');
    const receipt = this.applyEdit(0,fm+firstRaw,{carets});
    return enterInsertedBlock(this,receipt,carets,{caretOffset:template.indexOf('\n---',4)});
  };

  App.prototype.fmt = function (kind) {
    var self = this;
    if (isComposing(this)) return false;
    const reason = this.editor.formatReason(kind,{},this.renderOpts());
    if (reason) { this.toast(reason); return false; }
    if (!this.blocks.length) {
      this.newFile().then(function (ok) { if (ok) { self.editor.enter(0, { atStart: true }); self.fmt(kind); } });
      return;
    }
    if (kind==='link' && this.sourcePane?.active && this.notes?.picker) return this.notes.picker.sourceCommand();
    if (this.sourcePane?.active) return this.sourcePane.format(kind);
    // A rejected command still has a target. Never turn it into a new block.
    if (this.editor.isEditing() || this.editor.lastIndex >= 0 || this.editor.selectionIndex() !== -1) {
      return this.editor.applyFormat(kind);
    }
    if (kind === 'indent' || kind === 'outdent') {
      this.toast('请先将光标移至列表项内（无序、有序或任务列表）再调整层级');
      return;
    }
    var T = {
      paragraph: '正文', bold: '**粗体**', italic: '*斜体*', underline: '<u>下划线</u>', strike: '~~删除线~~',
      code: BT + '代码' + BT, link: '[链接](https://example.com)', footnote: '[^1]', mathinline: '$E = mc^2$',
      comment: '<!-- 注释 -->',
      h1: '# 标题一', h2: '## 标题二', h3: '### 标题三', h4: '#### 标题四', h5: '##### 标题五', h6: '###### 标题六',
      mark: '==高亮==', list: '- 项目', olist: '1. 项目', tasklist: '- [ ] 待办事项', quote: '> 引用', mathblock: '$$\n\n$$',
      table: '| 列1 | 列2 |\n|---|---|\n| a | b |', codeblock: FENCE + 'js\n\n' + FENCE, image: '![描述](https://)', hr: '---'
    };
    if (T[kind] != null) this.insertBlock(T[kind]);
  };

})(typeof window !== 'undefined' ? window : globalThis);
