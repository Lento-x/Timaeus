/* One per-window queue owns the current write, save-as barriers and
 * autosave scheduling. Only a confirmed snapshot advances _savedRevision. */
(function (global) {
  'use strict';
  const {MF,PF} = global;
  const {App,DocumentSession:{sameTarget}} = MF;

  Object.defineProperty(App.prototype,'_savePromise',{get() {
    return this._activeSave?.promise || null;
  }});

  App.prototype.cancelAutoSave = function () {
    const pending = !!(this._autoSaveT || this._autoSavePending);
    clearTimeout(this._autoSaveT);
    this._autoSaveT = null;
    this._autoSavePending = false;
    return pending;
  };

  App.prototype.resetSaveQueue = function () {
    this.cancelAutoSave();
    this._activeSave = null;
    for (const request of this._saveQueue.splice(0)) request.resolve(false);
  };

  App.prototype.syncDirty = function () {
    this.dirty = this.doc.revision !== this._savedRevision || !!this.sourcePane?.pending || !!(this.editor && this.editor.hasUncommittedChanges());
    scheduleBackup(this);
  };

  App.prototype.reportDraft = function () {
    this.syncDirty();
    try { this.updateTitle(); }
    catch (error) {
      console.error('Draft display failed',error);
      this.toast('窗口标题未能更新，请核对保存状态。','error');
    }
  };

  // A draft may change many times while the dirty flag stays true.
  // Failure to schedule its backup cannot reject an accepted keystroke.
  function scheduleBackup(app) {
    try { app.scheduleRecovery?.(); }
    catch (error) {
      console.error('Draft scheduling failed',error);
      app.toast('无法安排草稿备份，请手动保存。','error');
    }
  }

  App.prototype.save = function (opts) {
    return this._saveDocument(false, !!(opts && opts.silent));
  };
  App.prototype.saveAs = function () {
    return this._saveDocument(true, false);
  };
  App.prototype._setSavePause = function (message) {
    this._savePause = message;
    if (message) this.cancelAutoSave();
    var file = this.dom && this.dom.stFile;
    if (!this._saveWarning && message && file && file.parentNode) {
      this._saveWarning = document.createElement('span');
      this._saveWarning.className = 'st-item';
      this._saveWarning.setAttribute('role', 'status');
      file.after(this._saveWarning);
    }
    if (this._saveWarning) {
      this._saveWarning.textContent = message;
      this._saveWarning.hidden = !message;
    }
  };

  App.prototype._confirmConvertedCopy = function () {
    return this.showDialog({
      title: '另存为 UTF-8 副本？',
      tone: 'warning',
      message: '原文件含有无法解码的字节。副本会保存当前看到的文本，包括替换字符。',
      buttons: [
        { id: 'cancel', label: '取消', default: true },
        { id: 'copy', label: '另存转换副本', primary: true }
      ]
    });
  };

  App.prototype._compareSaveConflict = async function (target, text, isCurrent) {
    var disk = await PF.read(target, { preview: true });
    if (!isCurrent()) return;
    var detail = disk && disk.error;
    if (disk && typeof disk.text === 'string') {
      var offset = 0, limit = Math.min(disk.text.length, text.length);
      while (offset < limit && disk.text[offset] === text[offset]) offset++;
      if (disk.text === text) detail = '当前文本与磁盘文本一致。';
      else {
        var start = Math.max(0, offset - 40);
        detail = '磁盘版本片段：\n' + disk.text.slice(start, offset + 200) +
          '\n\n当前文本片段：\n' + text.slice(start, offset + 200);
      }
    }
    await this.showDialog({ title: '比较保存内容', detail: detail || '无法读取磁盘版本。' });
  };

  App.prototype._saveDocument = function (saveAs, silent) {
    if (silent && this._savePause) return Promise.resolve(false);
    if (!this.commitActiveEdit({keepEditing:true})) return Promise.resolve(false);
    var active = this._activeSave, queue = this._saveQueue;
    if (!saveAs) {
      // Merge only adjacent ordinary saves so Save As keeps its place in the queue.
      var tail = queue[queue.length - 1];
      if (tail && !tail.saveAs) {
        tail.silent = tail.silent && silent;
        return tail.promise;
      }
      if (!tail && active?.snapshot && !active.saveAs && sameTarget(this,active.snapshot) &&
          active.snapshot.revision === this.doc.revision &&
          !(this.editor && this.editor.hasUncommittedChanges())) {
        active.silent = active.silent && silent;
        return active.promise;
      }
    }
    var request = { docId: this._docId, saveAs: saveAs, silent: silent };
    request.promise = new Promise(function (resolve) { request.resolve = resolve; });
    if (active) queue.push(request);
    else this._startSave(request, false);
    return request.promise;
  };

  function refreshButton(app) {
    try { app.updateChrome(); }
    catch (error) { console.error('Save button update failed',error); }
  }

  App.prototype._startSave = async function (request, queued) {
    this._activeSave = request;
    refreshButton(this);
    try {
      request.resolve(await this._writeSave(request,queued));
    } catch (error) {
      request.resolve(false);
      console.error('Save request failed',error);
      if (this._docId === request.docId) this.toast('未能确认保存结果，请保留窗口并核对磁盘文件。','error');
    } finally {
      if (this._activeSave !== request) return;
      const next = this._saveQueue.shift();
      if (next) this._startSave(next,true);
      else {
        this._activeSave = null;
        refreshButton(this);
        this._resumeAutoSave();
      }
    }
  };

  App.prototype._writeSave = async function (request, queued) {
    if (request.docId !== this._docId || (queued && !this.commitActiveEdit({keepEditing:true}))) return false;
    if (request.silent && this._savePause) return false;
    var self = this;
    if (!this.filePath) {
      request.saveAs = true;
      request.silent = false;
    }
    var saveAs = request.saveAs;
    // The next explicit Ctrl+S may upgrade a silent request while its
    // immutable text, revision and destination stay together.
    const snapshot = request.snapshot = {
      docId:request.docId,
      path: this.filePath, name: this.fileName, mtime: this.fileMtime,
      version: this.fileVersion, format: this.fileFormat,
      revision: this.doc.revision, text: this.doc.serialize()
    };
    function isCurrent() {
      return sameTarget(self, snapshot);
    }
    var r, convertedCopy = false;
    var options = { sourcePath: snapshot.path, format: snapshot.format, expectedMtime: snapshot.mtime };
    if (snapshot.version) options.expectedVersion = snapshot.version;
    function pickCopy() {
      // A copy receives its own disk version when the selected destination is saved.
      var name = snapshot.name;
      var defaultPath = snapshot.path || undefined;
      if (convertedCopy) {
        name = name.replace(/(\.[^./\\]+)?$/, function (ext) { return '-UTF-8' + ext; });
        if (defaultPath) defaultPath = defaultPath.slice(0, defaultPath.length - snapshot.name.length) + name;
      }
      return PF.saveAs(name, snapshot.text, defaultPath, Object.assign({}, options, { convertedCopy: convertedCopy }));
    }
    try {
      if (snapshot.format && snapshot.format.lossy) {
        if (await self._confirmConvertedCopy() !== 'copy' || !isCurrent()) return false;
        saveAs = convertedCopy = true;
      }
      r = saveAs ? await pickCopy() : await PF.save(snapshot.path, snapshot.text, snapshot.mtime, false, options);
      while (isCurrent() && r?.code === 'external-modified' && !r.recoveryPath) {
        var target = r.path || snapshot.path;
        var versioned = Object.prototype.hasOwnProperty.call(r, 'observedVersion');
        var deleted = versioned && r.observedVersion === null;
        var buttons = [{ id: 'overwrite', label: deleted ? '重新创建' : '覆盖保存', danger: true, splitLeft: true }];
        if (versioned) {
          buttons.push({ id: 'copy', label: '另存副本' });
          if (!deleted) buttons.push({ id: 'compare', label: '比较' });
        }
        buttons.push({ id: 'cancel', label: '取消', primary: true, default: true });
        if (!self._savePause) {
          self._setSavePause('保存冲突，自动保存已暂停');
          if (request.silent) self.toast('磁盘文件已变化，自动保存已暂停。请手动保存处理。', 'error');
        }
        if (request.silent) return false;
        var choice = await self.showDialog({
          title: deleted ? '磁盘文件已被移动或删除' : '文件已在其他程序中修改',
          tone: 'danger',
          icon: 'i-alert',
          message: deleted ? '可以在原位置重新创建文件，或另存副本。' : '直接保存将会覆盖磁盘上的版本。',
          detail: target,
          buttons: buttons
        });
        if (!isCurrent()) return false;
        if (choice === 'compare') {
          await self._compareSaveConflict(target, snapshot.text, isCurrent);
        } else if (choice === 'copy') {
          saveAs = true;
          r = await pickCopy();
        } else if (choice === 'overwrite') {
          var targetName = r.name;
          var approval = Object.assign({}, options, { convertedCopy: convertedCopy });
          if (versioned) approval.expectedVersion = r.observedVersion;
          r = await PF.save(target, snapshot.text, snapshot.mtime, true, approval);
          if (saveAs && r) r = Object.assign({ path: target, name: targetName }, r);
        } else return false;
      }
    } catch (err) {
      if (isCurrent() && (!err || err.name !== 'AbortError')) self.toast('保存失败：' + (err && err.message || err), 'error');
      return false;
    }
    if (!isCurrent()) return false;
    if (r?.recoveryPath) {
      self._setSavePause('请核对磁盘副本，自动保存已暂停');
      await self.showDialog({title:'保存时文件发生变化',tone:'danger',icon:'i-alert',
        message:r.error+' 当前编辑内容仍保留在窗口中，自动保存已暂停。',
        detail:r.recoveryPath,buttons:[{id:'ok',label:'知道了',primary:true,default:true}]});
      return false;
    }
    if (r && r.error) {
      const reason = {permission:'没有写入权限或文件只读', 'disk-full':'磁盘空间不足', busy:'文件正被占用'}[r.code];
      if (reason) {
        if (!saveAs) self._setSavePause(reason+(self.settings.autoSave ? '，自动保存已暂停' : '，请重试或另存'));
        self.toast('保存失败，'+reason+'。当前修改仍在窗口中，请重试或另存到其他位置。', 'error');
        return false;
      }
      if (r.code === 'lossy-encoding' && !saveAs) self._setSavePause('编码无法无损保存，请另存副本');
      self.toast('保存失败：' + r.error, 'error');
      return false;
    }
    if (!r) return false;
    acceptSave(self,snapshot,r,saveAs,request.silent);
    return true;
  };

  function acceptSave(app,snapshot,result,saveAs,silent) {
    const previousBase = app.baseUrl || '';
    const path = result.path || snapshot.path;
    // Record the disk receipt first. Even if a status display or resource
    // refresh fails, the next write must verify against this version.
    app.filePath = path;
    app.fileName = result.name || snapshot.name;
    app.fileMtime = result.mtime ?? (saveAs ? null : snapshot.mtime);
    app.fileVersion = result.version || (saveAs ? null : snapshot.version);
    app.fileFormat = result.format || (saveAs ? null : snapshot.format);
    app._savedRevision = snapshot.revision;
    app.syncDirty();

    const message = app.dirty ? '已保存，后续修改仍未保存' : '已保存 '+app.fileName;
    try {
      app._setSavePause('');
      app.baseUrl = app.computeBaseUrl(path);
      if (app.baseUrl) app._imageBases.add(app.baseUrl);
      if (previousBase !== app.baseUrl && app.dom?.content) {
        // A later draft may still be active. Leave the DOM and selection
        // in place and update only the resolved addresses.
        MF.inline.refreshUrls(app.dom.content,app.renderOpts());
      }
      app.updateTitle();
      app.updateStatus();
      if (saveAs) app.refreshRecent();
      if (path && (saveAs || snapshot.path !== path)) app.loadFolderForPath(path);
      else {
        const file = app.folderData?.files?.find(item => item.path === path);
        if (file) {
          if (Number.isFinite(result.bytes)) file.size = result.bytes;
          file.mtime = app.fileMtime;
          app.renderFilesList();
        }
      }
    } catch (error) {
      console.error('Saved file display failed',error);
      // The native window must learn the new path even if updating the
      // title failed. Its file ownership controls duplicate opens.
      try { app.syncWindowMeta(); }
      catch (metaError) { console.error('Window path update failed',metaError); }
      app.toast(message+'。窗口显示未能完全更新，请核对文件位置。','error');
      return;
    }
    if (!silent) app.toast(message);
  };

  App.prototype.scheduleAutoSave = function () {
    scheduleBackup(this);
    clearTimeout(this._autoSaveT);
    this._autoSaveT = null;
    if (this._savePause || !this.settings.autoSave || !this.filePath || !this.dirty) {
      this._autoSavePending = false;
      return;
    }
    if (this._autoSavePending) { this._resumeAutoSave(); return; }
    var self = this, docId = this._docId;
    this._autoSaveT = setTimeout(function () {
      if (docId !== self._docId) return;
      self._autoSaveT = null;
      self._autoSavePending = true;
      self._resumeAutoSave();
    }, 1800);
  };

  App.prototype._resumeAutoSave = function () {
    if (!this._autoSavePending) return;
    var self = this, docId = this._docId;
    // The editor can close its session before it finishes committing or canceling.
    queueMicrotask(function () {
      if (docId !== self._docId || !self._autoSavePending) return;
      if (self._activeSave || self._saveQueue.length) return;
      if (self._savePause || !self.settings.autoSave || !self.filePath || !self.dirty) {
        self._autoSavePending = false;
        return;
      }
      if (self._modalResolve || self._transitioning || self.sourcePane?.composing ||
          self.editor?.composing || self.editor?.isEditing()) return;
      self._autoSavePending = false;
      self.save({ silent: true });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
