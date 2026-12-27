/* One per-window queue owns the current write, save-as barriers and
 * autosave scheduling. Only a confirmed snapshot advances _savedRevision. */
(function (global) {
  'use strict';
  const {MF,PF} = global;
  const {App,DocumentSession:{sameTarget,hasPendingEdit,hasDraft,isComposing}} = MF;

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

  // Undo can revisit the last receipt after a different snapshot has
  // replaced the file but before its own receipt reaches this window.
  function replacing(app, snapshot) {
    return !!snapshot && sameTarget(app,snapshot) && snapshot.revision !== app.doc.revision;
  }

  App.prototype.syncDirty = function () {
    this.dirty = this.doc.revision !== this._savedRevision || hasPendingEdit(this) ||
      replacing(this,this._activeSave?.snapshot);
    if (this.dirty || !this._lastWrite) dismissReceipt(this);
  };

  // A saved notice only describes the document and revision just written.
  // Leave unrelated errors and the permanent last-write details alone.
  function dismissReceipt(app) {
    const toast = app.dom?.toast;
    if (!toast?.classList.contains('save-confirmed')) return;
    clearTimeout(app._toastT);
    toast.classList.remove('show','save-confirmed');
    toast.classList.add('hidden');
  }

  App.prototype.reportDraft = function () {
    this.syncDirty();
    this.scheduleAutoSave();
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
  App.prototype._setSavePause = function (message, recoveryPath) {
    this._savePause = message;
    if (!message || recoveryPath) this._saveRecoveryPath = recoveryPath;
    if (message) this.cancelAutoSave();
    this.updateFileStatus?.();
  };

  App.prototype._confirmConvertedCopy = function () {
    return this.showDialog({
      title: '另存为 UTF-8 副本？',
      tone: 'warning',
      message: '原文件含有无法解码的字节。副本会保存当前看到的文本，包括替换字符。另存后，本窗口改用新文件。',
      buttons: [
        { id: 'cancel', label: '取消', default: true },
        { id: 'copy', label: '另存转换副本', primary: true }
      ]
    });
  };

  App.prototype._compareSaveConflict = async function (target, snapshot, isCurrent) {
    let disk;
    try { disk = await PF.read(target, {preview:true}); }
    catch (error) { disk = {error:error.message}; }
    if (!isCurrent()) return;
    const title = '比较保存内容';
    if (typeof disk?.text !== 'string') {
      await this.showDialog({title,message:disk?.error || '无法读取磁盘版本。',detail:target});
      return;
    }
    const label = App._internal.formatLabel;
    const a = snapshot.text, b = disk.text;
    const name = disk.name || target.split(/[\\/]/).pop();
    const versions = [
      {label:'窗口快照 · '+snapshot.name+' · '+label(snapshot.format,true),text:a},
      {label:'磁盘 · '+name+' · '+label(disk.format),text:b}
    ];
    if (a === b) {
      await this.showDialog({title,message:'解码后的文字相同。编码、原始字节或修改时间仍可能不同，请核对后决定。',
        detail:versions.map(v=>v.label).join('\n')+'\n'+target});
      return disk.version;
    }
    let offset = 0;
    while (offset < a.length && a.charCodeAt(offset) === b.charCodeAt(offset)) offset++;
    // A difference can start inside a surrogate pair, a combining sequence,
    // or the LF half of CRLF. Show the complete cluster from each version.
    const spans = versions.map(v=>MF.inline.graphemes.segment(v.text).containing(offset));
    const from = Math.min(...spans.map(s=>s?.index ?? offset));
    const samples = versions.map((v,i)=>({...v,from,
      to:spans[i] ? spans[i].index + spans[i].segment.length : offset}));
    const back = {id:'cancel',label:'返回选择',default:true};
    const choice = await this.showDialog({title,message:'首处差异 · '+name+'\n下方只显示第一处，后文还可能有改动。',samples,
      buttons:[{id:'review',label:'核对全文'},back]});
    if (choice === 'review' && isCurrent()) {
      await this.showDialog({title:'核对两份全文',hideIcon:true,
        message:'两份文字均已固定，只供核对。返回后再选择保存方式。',
        versions:[{...versions[0],path:snapshot.path},{...versions[1],path:target}],buttons:[back]});
    }
    return disk.version;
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
          !hasDraft(this)) {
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
      this._activeSave = null;
      if (request.unconfirmed && request.snapshot.path && sameTarget(this,request.snapshot)) {
        // Even a later undo must not certify the old bytes. Retain the
        // last receipt and version for display and the next comparison.
        this._savedRevision = -1;
        if (!this.dirty) this.reportDraft();
      } else if (this.doc.revision === this._savedRevision && replacing(this,request.snapshot) &&
                 !hasPendingEdit(this)) {
        // The picker was cancelled or the write definitely failed.
        this.reportDraft();
      }
      const next = this._saveQueue.shift();
      if (next) this._startSave(next,true);
      else {
        refreshButton(this);
        this._resumeAutoSave();
      }
    }
  };

  // Only an untitled document is gaining its first base. Ask the same
  // renderer that resolves reference labels and HTML images. Never treat
  // an example inside a code fence as a reason to interrupt a save.
  function needsImageFolder(app,snapshot) {
    const possible = /!\[|<(?:img|source)\b/i;
    if (snapshot.path || !PF.isElectron || !possible.test(snapshot.text)) return false;
    let found = false;
    try {
      const opts = {...app.renderOpts(),forExport:true,katex:false,
        unbasedImage() { found = true; return ''; }};
      for (const block of app.blocks) {
        if (block.type === 'code' || !possible.test(MF.blockText(app.li,block))) continue;
        MF.renderBlock(app.li,block,opts);
        if (found) return true;
      }
      return false;
    } catch (error) {
      // A display failure must not prevent saving the Markdown.
      console.warn('Image location check incomplete',error);
      return true;
    }
  }

  App.prototype._writeSave = async function (request, queued) {
    if (request.docId !== this._docId || (queued && !this.commitActiveEdit({keepEditing:true}))) return false;
    if (request.silent && this._savePause) return false;
    dismissReceipt(this);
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
      version: this.fileVersion, format: this.fileFormat, syntax: MF.markdownSyntax(this.settings),
      revision: this.doc.revision, text: this.doc.serialize()
    };
    function isCurrent() {
      return sameTarget(self, snapshot);
    }
    function separateTarget(result) {
      return result?.copyTarget ?? !!(saveAs && result?.path && result.path !== snapshot.path);
    }
    var r, convertedCopy = false, retried = false;
    var options = { sourcePath: snapshot.path, format: snapshot.format, syntax: snapshot.syntax, expectedMtime: snapshot.mtime };
    if (snapshot.version) options.expectedVersion = snapshot.version;
    if (needsImageFolder(this,snapshot)) options.checkImageFolder = true;
    function pickCopy(conflict = false) {
      retried = false;
      // A copy receives its own disk version when the selected destination is saved.
      var name = snapshot.name;
      var defaultPath = snapshot.path || undefined;
      if (convertedCopy || conflict) {
        name = name.replace(/(\.[^./\\]+)?$/, ext => (convertedCopy ? '-UTF-8' : '-副本') + ext);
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
        // A failed copy belongs to the chosen destination. Its conflict
        // must not pause automatic saves to the open document.
        const copyTarget = separateTarget(r);
        var versioned = Object.prototype.hasOwnProperty.call(r, 'observedVersion');
        var deleted = versioned && r.observedVersion === null;
        var buttons = [{ id: 'overwrite', label: deleted ? (copyTarget ? '创建文件' : '重新创建') : '覆盖保存', dangerGhost: true, splitLeft: true }];
        if (versioned) {
          buttons.push({ id: 'copy', label: '另存副本' });
          if (!deleted) buttons.push({ id: 'compare', label: '比较' });
        }
        buttons.push({ id: 'cancel', label: '取消', primary: true, default: true });
        if (!copyTarget) request.unconfirmed = true;
        if (!copyTarget && !self._savePause) {
          self._setSavePause(deleted ? '磁盘文件已移动或删除，请按 Ctrl+S 选择保存位置' :
            '磁盘已改，按 Ctrl+S 比较或另存副本');
          if (request.silent) self.toast('磁盘文件已变化，自动保存已暂停。请手动保存处理。', 'error');
        }
        if (request.silent) return false;
        const heading = r.otherWindow ? '另一窗口正在使用这个位置' :
          deleted ? '磁盘文件已被移动或删除' :
          retried ? '文件已在其他程序中再次修改' :
          copyTarget ? '这个位置已有同名文件' : '文件已在其他程序中修改';
        const behind = self.doc.revision !== snapshot.revision || hasDraft(self);
        const action = deleted ? '将把窗口快照写入这个位置。' : '覆盖会用窗口快照替换磁盘上的版本。';
        var choice = await self.showDialog({
          title: heading,
          tone: 'danger',
          icon: 'i-alert',
          message: action + (copyTarget ? '保存成功后，本窗口改用新文件。' :
            versioned ? '\n另存副本后，本窗口改用新文件。' : '') +
            (behind ? '\n这次保存不包含后来输入的文字。' : ''),
          detail: target + imageNotice(r),
          buttons: buttons
        });
        if (!isCurrent()) return false;
        if (choice === 'compare') {
          // The observed version may have changed between the conflict
          // and Compare. A later confirmation covers only the one displayed.
          const compared = await self._compareSaveConflict(target,snapshot,isCurrent);
          if (compared) r = {...r,observedVersion:compared};
        } else if (choice === 'copy') {
          saveAs = true;
          r = await pickCopy(true);
        } else if (choice === 'overwrite') {
          var targetName = r.name;
          var approval = Object.assign({}, options, { convertedCopy: convertedCopy });
          if (versioned) approval.expectedVersion = r.observedVersion;
          if (r.otherWindow && r.windowNotice) approval.windowNotice = r.windowNotice;
          retried = true;
          r = await PF.save(target, snapshot.text, snapshot.mtime, true, approval);
          if (saveAs && r) r = Object.assign({ path: target, name: targetName, copyTarget }, r);
        } else return false;
      }
    } catch (err) {
      if (isCurrent() && err?.name !== 'AbortError') {
        if (!separateTarget(r)) {
          request.unconfirmed = true;
          if (!self._savePause) self._setSavePause('未能确认写入，请核对磁盘或另存副本');
        }
        self.toast('保存失败：' + (err?.message || err), 'error');
      }
      return false;
    }
    if (!isCurrent()) return false;
    const original = !separateTarget(r);
    if (r?.recoveryPath) {
      if (original) request.unconfirmed = true;
      self._setSavePause(original ? '请核对磁盘副本' : self._savePause || '',r.recoveryPath);
      await self.showDialog({title:'保存时文件发生变化',tone:'danger',icon:'i-alert',
        message:r.error+' 当前编辑内容仍保留在窗口中。请核对以下副本，再决定是否另存。',
        detail:'目标文件\n'+(r.path || snapshot.path)+'\n保留的磁盘副本\n'+r.recoveryPath+imageNotice(r),
        buttons:[{id:'ok',label:'知道了',primary:true,default:true}]});
      return false;
    }
    if (r && r.error) {
      const reason = {permission:'没有写入权限或文件只读', 'disk-full':'磁盘空间不足', busy:'文件正被占用'}[r.code];
      if (original && (!r.code || ['missing','io-error','save-race'].includes(r.code))) request.unconfirmed = true;
      if (r.imageDirectory || r.code === 'missing') {
        if (original) self._setSavePause('请核对文件和随稿图片后再保存');
        if (!request.silent) await self.showDialog({
          title:'文稿未能确认保存', tone:'warning',
          message:(reason || r.error)+'\n当前修改仍保留在窗口中。',
          detail:(r.path || '')+imageNotice(r)
        });
        else self.toast('未能确认保存，请按 Ctrl+S 核对文稿和图片。','error');
        return false;
      }
      if (reason) {
        if (original) self._setSavePause(reason+'，请重试或另存');
        self.toast('保存失败，'+reason+'。当前修改仍在窗口中，请重试或另存到其他位置。', 'error');
        return false;
      }
      if (original) self._setSavePause(r.code === 'lossy-encoding' ?
        '编码无法无损保存，请另存副本' : '写入未确认，请核对磁盘或另存副本');
      self.toast('保存失败：' + r.error, 'error');
      return false;
    }
    if (!r) return false;
    request.unconfirmed = false;
    acceptSave(self,snapshot,r,saveAs,request.silent);
    return true;
  };

  function imageNotice(result) {
    return result.imageDirectory ? '\n已有图片复制到以下目录，重试时会复用相同的图片。\n'+result.imageDirectory : '';
  }

  function onMissingImage(app,docId,path) {
    let warned = false;
    return () => {
      if (warned || app._docId!==docId || app.filePath!==path) return;
      warned = true;
      app.toast('新目录中有图片无法显示。相对地址随文稿位置改变，请按原来的相对位置放好图片，或修改地址。','error');
    };
  }

  function rememberImage(app,{path,src,assetBase}) {
    if (!path || path!==app.filePath) {
      (app._pendingImages ||= new Map()).set(src,assetBase);
    } else if (app._pendingImages?.delete(src) && !app._pendingImages.size) {
      app._pendingImages = null;
    }
  }

  App.prototype.acceptPastedImage = function (path,{src,assetBase,pasteVersion}) {
    this._imageBases.add(assetBase);
    // A late bitmap can repair an earlier occurrence of the same plate.
    // Keep only receipts which overlap the active save, never image bytes.
    if (pasteVersion>(this._lastWrite?.pasteVersion || 0)) {
      const image = {path,src,assetBase,pasteVersion};
      if (this._activeSave) (this._activeSave.pastes ||= new Map()).set(src,image);
      rememberImage(this,image);
    }
    if (this.dom?.content) {
      try { MF.inline.refreshUrls(this.dom.content,this.renderOpts(),null,src); }
      catch (error) { console.error('Pasted image could not refresh',error); }
    }
  };

  function acceptSave(app,snapshot,result,saveAs,silent) {
    const previousBase = app.baseUrl || '';
    const previousImages = app._pendingImages;
    const path = result.path || snapshot.path;
    // Record the disk receipt first. Even if a status display or resource
    // refresh fails, the next write must verify against this version.
    app.filePath = path;
    app.fileName = result.name || snapshot.name;
    app.fileMtime = result.mtime ?? (saveAs ? null : snapshot.mtime);
    app.fileVersion = result.version || (saveAs ? null : snapshot.version);
    app.fileFormat = result.format || (saveAs ? null : snapshot.format);
    app._pendingImages = result.pendingImages ? new Map(result.pendingImages) : null;
    const pasteVersion = result.pasteVersion || 0;
    for (const image of app._activeSave?.pastes?.values() || []) {
      if (image.pasteVersion>pasteVersion) rememberImage(app,image);
    }
    app._savedRevision = snapshot.revision;
    app.syncDirty();
    scheduleBackup(app);
    app._lastWrite = {time:Date.now(),behind:app.dirty,pasteVersion};

    const message = app.dirty ? '已保存，后续修改仍未保存' : '已保存 '+app.fileName;
    let resourceError = false;
    try {
      // An explicit receipt separates typing before and after it. Do not
      // commit B or reset its selection, and never split typing on autosave.
      if (!silent && app.dirty) (app.sourcePane?.active ? app.sourcePane : app.editor)?.endTypingGroup?.();
      app._setSavePause('');
      app.baseUrl = app.computeBaseUrl(path);
      if (app.baseUrl) app._imageBases.add(app.baseUrl);
      if ((previousBase !== app.baseUrl || previousImages || app._pendingImages) && app.dom?.content) {
        // A later draft may still be active. Leave the DOM and selection
        // in place and update only the resolved addresses.
        try {
          MF.inline.refreshUrls(app.dom.content,app.renderOpts(),
            previousBase!==app.baseUrl && onMissingImage(app,snapshot.docId,path));
        } catch (error) {
          resourceError = true;
          console.error('Saved resources could not refresh',error);
        }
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
    if (resourceError) app.toast(message+'。图片和链接显示未能更新，请重新打开副本核对。','error');
    else if (!silent && (saveAs || !app.dom?.stSave)) app.toast(message,'saved');
  };

  App.prototype.scheduleAutoSave = function () {
    scheduleBackup(this);
    try { this.notes?.changed(); }
    catch (error) { console.error('Note refresh failed',error); }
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
      if (self._modalResolve || self._transitioning || isComposing(self) || self.editor?.isEditing()) return;
      self._autoSavePending = false;
      self.save({ silent: true });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
