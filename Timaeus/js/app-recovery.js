// Each open document owns a separate queue so a late write cannot outlive its cleanup.
(function (global) {
  'use strict';
  var App = global.MF.App, PF = global.PF;
  if (!PF?.recovery) return;
  const IDLE_MS = 1200, MAX_WAIT_MS = 5000, MAX_BYTES = 8 * 1024 * 1024;

  async function request(op, data) {
    var result = await PF.recovery(op, data);
    if (result?.error) throw new Error(result.error);
    return result;
  }

  App.prototype.initRecovery = function () {
    var byId = App._internal.byId;
    byId('recovery-controls').classList.remove('hidden');
    byId('set-recovery').onchange = async event => {
      this.settings.recovery = event.target.checked;
      await this.saveSettings();
      this.scheduleRecovery();
      this.updateFileStatus();
    };
    var welcome = byId('recover-welcome');
    welcome.onclick = byId('manage-drafts').onclick = () => this.manageDrafts();
    this.refreshDrafts = async () => {
      const count = byId('draft-count');
      const drafts = await request('list').catch(error => {
        count.textContent = '无法读取恢复目录';
        throw error;
      });
      const bad = drafts.filter(d => d.damaged).length;
      count.textContent = drafts.length ?
        (drafts.length-bad)+' 份可恢复'+(bad ? '，'+bad+' 份无法读取' : '') : '暂无历史草稿';
      welcome.textContent = '恢复草稿（' + drafts.length + '）';
      welcome.classList.toggle('hidden', !drafts.length);
      return drafts;
    };
    this.refreshDrafts().catch(() => this.toast('无法读取恢复目录', 'error'));
  };

  App.prototype.endRecovery = function () {
    var session = this._draft;
    if (!session) return;
    this._draft = null;
    clearTimeout(session.timer);
    return session.tail.then(async () => {
      if (session.id) await request('remove', { id: session.id });
    }).catch(() => this.toast('清理草稿失败，请检查恢复目录', 'error'));
  };

  App.prototype.scheduleRecovery = function () {
    if (!this.dirty) return this.endRecovery();
    if (!this.settings?.recovery) {
      clearTimeout(this._draft?.timer);
      if (this._draft) this._draft.deadline = null;
      return;
    }
    var session = this._draft || (this._draft = {
      tail: Promise.resolve(), get id() { return this.receipt?.id; }
    });
    // A queued snapshot reads the newest draft when its predecessor finishes.
    // Only edits *after* that read need another request.
    if (session.queued) return;
    const now = performance.now();
    session.deadline ??= now + MAX_WAIT_MS;
    clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      session.queued = true;
      session.tail = session.tail.then(async () => {
        session.queued = false;
        if (this._draft !== session || !this.dirty || !this.settings.recovery) return;
        // The live DOM can contain an unconfirmed candidate. Keep the
        // deadline so confirmation or cancellation can catch up immediately.
        var editing = this.editor.hasUncommittedChanges();
        if (editing && this.editor.composing) return;
        session.deadline = null;
        // Counts describe the committed document. The author can just have
        // shortened a large block or deleted most of the source selection.
        if (!editing && !this.sourcePane?.pending && this.doc.charCount > MAX_BYTES)
          throw new Error('草稿超过 8 MiB');
        var edit = editing && this.editor.snapshotEdit();
        if (editing && !edit) throw new Error('暂时无法读取当前编辑段，请手动保存');
        var text = this.sourcePane?.active ? this.sourcePane.snapshot() : this.doc.serializeDraft(edit);
        if (text.length > MAX_BYTES || new Blob([text]).size > MAX_BYTES) throw new Error('草稿超过 8 MiB');
        session.receipt = await request('write', { id: session.id, name: this.fileName,
          source: this.filePath, version: this.fileVersion, revision: this.doc.revision,
          documentId: this._docId, syntax: global.MF.markdownSyntax(this.settings), text: text });
        session.failure = '';
      }).catch(err => {
        session.failure = err?.message || '无法写入恢复目录';
      }).then(() => {
        // An old session may still need its receipt for cleanup. It cannot
        // clear a warning or announce a backup for the new document.
        if (this._draft === session) this.updateFileStatus?.();
      }).catch(err => {
        console.error('Backup status display failed',err);
      });
    }, Math.max(0,Math.min(IDLE_MS,session.deadline-now)));
  };

  App.prototype.restoreDraft = async function (id) {
    return this.replaceDocument(async () => {
      var data = await request('read', { id: id });
      if (!await this.openDoc({ name: '恢复-' + data.name, text: data.text, assetBase: data.assetBase })) return false;
      this._savedRevision = -1;
      this.reportDraft();
      var warnings = [];
      if (data.sourceChanged) warnings.push('原件已变化或无法读取，已恢复为单独副本');
      if (data.imageWarning) warnings.push('部分图片无法恢复，请核对原目录');
      if (warnings.length) this.toast(warnings.join('。'), 'error');
      return true;
    });
  };

  App.prototype.manageDrafts = async function () {
    try {
      var drafts = await this.refreshDrafts(), i = 0;
      if (!drafts.length) {
        if (!this.isSettingsOpen()) this.toast('暂无可恢复的草稿');
        return;
      }
      while (drafts.length) {
        var item = drafts[i % drafts.length];
        var buttons = [{ id: 'delete', label: '删除', dangerGhost: true, splitLeft: true }];
        if (drafts.length > 1) buttons.push({ id: 'next', label: '下一份' });
        buttons.push({ id: 'cancel', label: '关闭', default: true });
        if (!item.damaged) buttons.push({ id: 'restore', label: '恢复为副本', primary: true });
        var choice = await this.showDialog({ title: '恢复草稿（' + (i % drafts.length + 1) + '/' + drafts.length + '）',
          message: item.name, detail: new Date(item.time).toLocaleString() + (item.damaged ?
            '\n副本损坏或无法读取。可以保留这份草稿，稍后再试。' :
            ' · ' + (item.source || '未命名') + '\n恢复后请另存副本。原文件不会被覆盖，历史草稿保留至手动删除。'),
          buttons: buttons });
        if (choice === 'restore') return await this.restoreDraft(item.id);
        if (choice === 'next') { i++; continue; }
        if (choice !== 'delete') return;
        if (await this.showDialog({ title: '永久删除这份草稿？', message: item.name, buttons: [
          { id: 'cancel', label: '取消', default: true }, { id: 'delete', label: '永久删除', dangerGhost: true }
        ] }) === 'delete') {
          await request('remove', { id: item.id });
          drafts = await this.refreshDrafts();
        }
      }
    } catch (err) { this.toast('草稿操作失败：' + err.message, 'error'); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
