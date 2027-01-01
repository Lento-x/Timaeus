/* Read one draft, validate its identity, write once, then restore the view.
 * No recovery step below may repeat a document mutation. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {rawBody,restoreRawSeparators,isContainedRawType} = MF.blockSyntax;

  Editor.prototype.readRichDraft = function (idx,b,view,oldRaw = this.doc.getBlockText(b)) {
    let emptyRich;
    var hadNl = !!b.hadNl || /\n$/.test(oldRaw) || (idx + 1 < this.doc.blockCount());
    const opts = {...this.ui.getRenderOpts(),hadNewline:hadNl};
    let newRaw = MF.viewToMarkdown(view, opts);
    if (/\r\n/.test(oldRaw)) newRaw = restoreRawSeparators(oldRaw, rawBody(newRaw));
    else if (!oldRaw.includes('\n')) {
      var eol = this._editEol;
      if (!eol && b.empty) {
        var near = idx + 1 < this.doc.blockCount() ? idx + 1 : idx - 1;
        if (near >= 0) eol = this.doc.getBlockText(near).match(/\r?\n/)?.[0];
      }
      if (eol === '\r\n') newRaw = newRaw.replace(/\n/g, '\r\n');
    }
    if (newRaw !== oldRaw && (newRaw === '' || newRaw === '\n' || newRaw === '\r\n')) {
      emptyRich = b.empty;
      newRaw = '';
    }
    if (newRaw && idx + 1 < this.doc.blockCount()) {
      var nextAfterEdit = this.doc.getBlock(idx + 1);
      if (nextAfterEdit && nextAfterEdit.type !== 'blank') {
        var bodyCheck = newRaw.replace(/\r?\n$/, '');
        var needTightSep = false;
        if (b.type === 'html' && b.isComment) {
          var stillClosedComment = /^ {0,3}<!--[\s\S]*?-->[ \t]*$/.test(bodyCheck) &&
            bodyCheck.indexOf('-->', bodyCheck.indexOf('<!--') + 2) === bodyCheck.lastIndexOf('-->');
          if (!stillClosedComment) needTightSep = true;
        } else if (b.type === 'paragraph') {
          var firstLineCheck = bodyCheck.split(/\r?\n/)[0] || '';
          if ((MF.startsHtmlBlock && MF.startsHtmlBlock(firstLineCheck)) ||
              (MF.RE && (MF.RE.fence.test(firstLineCheck) || MF.RE.mathFence.test(firstLineCheck)))) {
            needTightSep = true;
          }
        }
        if (needTightSep) {
          var sepEol = /\r\n/.test(newRaw) ? '\r\n' : '\n';
          newRaw += sepEol;
        }
      }
    }
    return {newRaw,emptyRich};
  };

  Editor.prototype.readEdit = function (idx, b, view, ta, cancel, snapshot) {
    var wasRich = this.rich;
    var emptyRich, oldRaw = this.doc.getBlockText(b);
    var newRaw = oldRaw;
    if (!cancel && this.changed && (wasRich ? !view : !ta)) return false;
    if (!cancel && wasRich && this.changed) {
      if (!snapshot) this.syncMarkerState();
      ({newRaw,emptyRich} = this.readRichDraft(idx,b,view,oldRaw));
    } else if (!cancel && ta) {
      if (!ta._mfBlockSource && (!this.ui || !this.ui.getMode || this.ui.getMode() !== 'source') && this.containRawEdit &&
          isContainedRawType(b.type)) {
        newRaw = this.containRawEdit(idx, b, oldRaw, ta.value, !!ta._mfHadTrailingSameLine);
      } else {
        newRaw = restoreRawSeparators(oldRaw, ta.value);
      }
      if (!oldRaw && newRaw && b.empty && b.hadNl && idx + 1 < this.doc.blockCount()) {
        // An empty paragraph between blocks still occupies a source line.
        var nextRaw = this.doc.getBlockText(idx + 1);
        newRaw += (nextRaw.match(/\r\n|\r|\n/) || ['\n'])[0];
      }
    }
    return { oldRaw: oldRaw, newRaw: newRaw, emptyRich: emptyRich };
  };

  // Snapshot, commit and structural writes must all point to the block
  // that is still mounted, even when the virtualizer recycles a view.
  Editor.prototype.editTarget = function () {
    const idx = this.editing;
    if (idx < 0) return null;
    const el = this.viewport.getMountedElement(idx), b = this.doc.getBlock(idx);
    if (!b || el?.getAttribute('data-id') !== String(b.id)) return null;
    return {idx,b,el,view:el.querySelector('.mf-view'),ta:this.rich ? null : el.querySelector('.mf-src')};
  };

  // The same token guards synchronous writes and deferred UI results.
  Editor.prototype.editVersion = function () {
    const doc = this.doc, idx = this.editing;
    return {idx,id:doc.getBlock(idx)?.id,session:this._editSession,draft:this._draftRevision,docId:doc.getDocId?.(),
      revision:doc.getRevision?.(),epoch:doc.getPartitionEpoch?.(),sequence:doc.getChangeSeq?.()};
  };

  Editor.prototype.isCurrentEdit = function (saved) {
    const live = this.editVersion();
    return Object.keys(live).every(key => live[key] === saved[key]);
  };

  Editor.prototype.snapshotEdit = function () {
    const target = !this.composing && this.editTarget();
    if (!target) return null;
    const {idx,b,view,ta} = target;
    const edit = this.readEdit(idx,b,view,ta,false,true);
    return edit ? {...this.editVersion(),text:edit.emptyRich ? edit.oldRaw : edit.newRaw} : null;
  };

  // Only the host writes to the model. Restore a selection cleared by a
  // rejecting host, including a failed commit from an active draft.
  Editor.prototype.writeEditPlan = function (plan,history,version,selection = this.guardDocSelection(plan.bounds,version)) {
    if (version && !this.isCurrentEdit(version)) return null;
    if (selection && !selection.current()) return null;
    const {first,last = first,raw,joinTypes,focusEmpty,write} = plan;
    let receipt;
    try {
      if (write) receipt = write(history);
      else if (plan.apply) receipt = this.doc.applyEdit(first,raw,history,plan.editingView);
      else receipt = this.doc.mergeBlocks(first,last,raw,joinTypes,{history,focusEmpty});
    } catch (error) {
      console.error('Edit rejected',error);
    }
    if (receipt?.ok) return receipt;
    selection?.restore();
    return null;
  };

  // Both history replay and structural edits can lose the first mount.
  // Only retry the position itself, before any new session takes ownership.
  Editor.prototype.restoreAfterWrite = function (place) {
    for (let pass = 0; pass < 2; pass++) {
      const version = this.editVersion(), mountAttempt = {};
      try { place(mountAttempt); return; }
      catch (error) {
        // The requested mount can fail *after* enter took ownership but
        // before its selection or local history was ready. Discard only
        // that untouched view. Never cancel a redirected or newer edit.
        const started = mountAttempt.started;
        if (started && version.idx < 0 && started.session === version.session+1 &&
            !this.changed && !this.composing && !this.hasDocSelection() &&
            this.isCurrentEdit({...version,...started})) {
          this.endEditSession(() => this.viewport.rebuild());
          version.session = started.session;
        }
        if (pass || this.isEditing() || this.hasDocSelection() || !this.isCurrentEdit(version)) throw error;
      }
    }
  };

  // An applied edit can already have recycled the old element. Only a
  // cancellation or a draft that did not change needs an explicit repaint.
  function release(editor,target,receipt,edit,cancel) {
    const applied = receipt?.changed;
    const {idx,b,el,view,ta} = target, rich = editor.rich, eol = editor._editEol;
    editor.endEditSession(() => {
      editor.ui.hideTip?.();
      if (edit) {
        editor.clearDocSelection(true);
        editor.scheduleContext();
      }
      if (applied && (editor.viewport.getMountedElement(idx) !== el || !el.classList.contains('mf-editing'))) return;
      if (receipt?.retained && view === view.ownerDocument.activeElement) {
        // Start a fresh undo group without taking the text cursor away
        // from the author. A failed snapshot still follows normal recovery.
        editor.beginEditSession(idx,true);
        editor._editEol = eol;
        const started = editor.editVersion();
        try {
          editor.startRichHistory(idx,view);
          if (editor.isCurrentEdit(started)) editor.revealEditingCaret();
        }
        catch (error) {
          if (!editor.changed && !editor.composing && !editor.hasDocSelection() && editor.isCurrentEdit(started)) {
            editor.endEditSession();
            throw error;
          }
          console.error('History interrupted by another edit',error);
        }
        return;
      }
      editor.cleanupWidgets(el);
      if (rich && view) {
        editor.closeHtmlFields?.(view);
        view.removeAttribute('contenteditable');
      }
      if (applied) return;
      if (cancel && ta) ta.value = rawBody(edit.oldRaw);
      if (view) {
        view.innerHTML = b.empty ? '<p class="mf-p"><br></p>' : MF.renderBlock(editor.doc.getLi(),b,editor.ui.getRenderOpts(),0);
        if (!b.empty) MF.htmlSyntax.prepareReading(b,view);
        if (edit?.emptyRich) el.classList.add('mf-empty-block');
        if (!rich && b.type === 'code' && b.lang === 'mermaid') editor.viewport.renderMermaid(el,b);
      }
      editor.viewport.invalidate(idx);
    });
  }

  // A nonempty stack does not guarantee a replayable entry. Keep focus,
  // selection and the draft's own redo chain until the model accepts it.
  Editor.prototype.replayPastDraft = function (command) {
    const undo = command === 'undo';
    if (this.changed || this.composing || !(undo ? this.doc.canUndo() : this.doc.canRedo())) return false;
    const target = this.editTarget();
    if (!target) return false;
    const {idx,b,view,ta} = target;
    let future;
    try {
      if (!this.rich) {
        const edit = ta && this.readEdit(idx,b,view,ta,false,true);
        if (!edit || edit.newRaw !== edit.oldRaw) {
          this.ui.toast('当前区块还有改动，已保留在编辑处。','error');
          return false;
        }
      }
      if (undo) future = this.draftRedo();
    } catch (error) {
      this.ui.toast('未能读取这一步，当前编辑仍保留。','error');
      return false;
    }
    let reused;
    const accepted = this.doc.replayHistory(undo,future,retained => {
      reused = retained;
      // The viewport has applied the splice. Only a surviving view needs
      // repainting and measuring, at its current index, never its old one.
      const at = this.doc.indexOfId(b.id);
      if (!retained && at >= 0 && this.viewport.getMountedElement(at) === target.el && view?.parentNode === target.el) {
        release(this,{...target,idx:at,b:this.doc.getBlock(at)});
      } else this.endEditSession(() => this.ui.hideTip?.());
    });
    // If even the retry could not enter the destination, do not leave a
    // live contenteditable surface without a session to receive its edits.
    if (reused && view.isConnected && (!this.rich || this.activeView() !== view)) {
      try {
        view.removeAttribute('contenteditable');
        // A new source field can own this same block. Leave its controls
        // and active styling in place, even after a failed redirect.
        if (this.activeView() === view) target.el.classList.remove('mf-rich-editing');
        else this.cleanupWidgets(target.el);
      } catch (error) { console.error('History view cleanup failed',error); }
    }
    return accepted;
  };

  Editor.prototype.commit = function (cancel,pointedIndex,keepEditing) {
    if (this.editing < 0) return true;
    const target = (cancel || !this.composing) && this.editTarget();
    if (!target) return false;
    const {idx,b,view,ta} = target, version = this.editVersion();
    // A widget above the pointer can collapse on commit. Follow the
    // clicked block by identity even if the edit changed the block count.
    const pin = !this.rich && pointedIndex > idx && this.doc.getBlock(pointedIndex);
    const y = pin && this.viewport.blockY(pointedIndex);
    let edit, receipt;
    try {
      edit = this.readEdit(idx,b,view,ta,cancel,false);
      if (!edit) return false;
      // A later local step can equal the saved block and still have a future.
      if (!cancel && edit.newRaw === edit.oldRaw) this.retainDraftRedo();
      if (edit.newRaw !== edit.oldRaw && !edit.emptyRich) {
        const plan = {first:idx,raw:edit.newRaw,apply:true,editingView:keepEditing && this.rich && view};
        receipt = this.writeEditPlan(plan,this.historyBeforeWrite(false),version);
        if (!receipt) {
          this.ui.toast('暂时无法回写此区块，请继续编辑或使用源码模式。');
          return false;
        }
      }
    } catch (error) {
      this.ui.toast('暂时无法回写此区块，请继续编辑或使用源码模式。');
      return false;
    }
    release(this,target,receipt,edit,cancel);
    if (pin) {
      const next = this.doc.indexOfId(pin.id);
      if (next >= 0) this.viewport.scrollBy(this.viewport.blockY(next)-y);
    }
    return true;
  };

  // An operation owns either a live draft or two logical endpoints. Do
  // not release either one until the host accepts the replacement.
  Editor.prototype.transact = function (plan,focus) {
    const {first,last = first,draft,bounds} = plan;
    if (this.composing) return false;
    const active = this.editTarget();
    if (bounds) {
      if (this.changed || bounds.start.blockId !== this.doc.getBlock(first)?.id ||
          bounds.end.blockId !== this.doc.getBlock(last)?.id) {
        this.ui.toast('选区已变化，请重新选择。');
        return false;
      }
    } else if (!active || (draft && !this.isCurrentEdit(draft))) return false;
    const version = draft || this.editVersion();
    const selection = this.guardDocSelection(bounds,version);
    const carets = {};
    let receipt;
    try {
      carets.before = bounds ? this.selectionBookmark(bounds) : this.structuralCaret();
      const history = {...this.historyBeforeWrite(true,draft),carets};
      receipt = this.writeEditPlan(plan,history,version,selection);
    } catch (error) {
      console.error('History preparation failed',error);
    }
    if (!receipt) {
      this.ui.toast(plan.rejection || '无法安全完成这次编辑，已保留原文和选区。');
      return false;
    }
    if (active) release(this,active,receipt);
    try {
      if (bounds) this.clearDocSelection(false);
      if (focus) this.restoreAfterWrite(() => focus(receipt.focusIndex));
      carets.after = this.selectionBookmark(this.getDocSelectionBounds()) || this.structuralCaret();
    } catch (error) {
      console.error('Caret restoration failed',error);
      this.ui.toast('修改已保留，无法恢复光标位置。请重新选择位置。','error');
    }
    return true;
  };

  Editor.prototype.placeBlocks = function ({first,last=first,draft,bounds},parts) {
    const rejection = !parts.type && '无法确认粘贴后的段落边界，已保留原文和选区。请检查围栏和行首标记，或在源码中粘贴。';
    const write = history => this.doc.replaceWithBlocks(first,last,parts,history);
    return this.transact({first,last,draft,bounds,write,rejection},target => parts.type ?
      this.enterObject(target,parts.type) : this.enterKeepingScroll(target,{atStart:false}));
  };

  Editor.prototype.structureDraft = function () {
    this.syncMarkerState();
    return this.snapshotEdit();
  };
})(typeof window !== 'undefined' ? window : globalThis);
