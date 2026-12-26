// Version checks shared by open, save and the multi-window quit handshake.
(function (global) {
  'use strict';

  function hasPendingEdit(app) {
    const e = app.editor;
    return !!app.sourcePane?.pending || !!(e?.hasUncommittedChanges ? e.hasUncommittedChanges() : e?.changed);
  }

  function isComposing(app) {
    return !!app.editor?.composing || !!app.sourcePane?.composing;
  }

  function hasDraft(app) {
    return isComposing(app) || hasPendingEdit(app);
  }

  // An IME candidate is not saved text, but must block a change of owner.
  function needsDecision(app) {
    return !!app.dirty || hasDraft(app);
  }

  // A read never commits, changes focus or treats a failed snapshot as
  // permission to fall back to older model text. SourcePane.snapshot()
  // replays only its accepted steps, independently of an IME candidate.
  function readDraft(app) {
    try {
      if (app.sourcePane?.active) return app.sourcePane.snapshot();
      if (!hasPendingEdit(app)) return app.doc.serialize();
      if (app.editor?.composing) return null;
      const edit = app.editor?.snapshotEdit();
      return edit ? app.doc.serializeDraft(edit) : null;
    } catch {
      // Stale targets and failed conversions never stand for an empty edit.
      return null;
    }
  }

  // Saving may legitimately change a path without changing the source.
  // A write receipt, in contrast, must still belong to the original target.
  function sameTarget(app, snapshot) {
    return app._docId === snapshot.docId && app.filePath === snapshot.path;
  }

  function sourceVersion(app) {
    return { docId: app._docId, revision: app.doc.revision, changeSeq: app.doc.changeSeq };
  }

  function isSourceCurrent(app, source) {
    // Undo can revisit a revision. changeSeq still records intervening edits.
    // The baseline has no draft, so any pending draft or composition is newer.
    return app._docId === source.docId && app.doc.revision === source.revision &&
      app.doc.changeSeq === source.changeSeq &&
      !hasDraft(app);
  }

  function closeVersion(app) {
    return Object.assign(sourceVersion(app), { openToken: app._openToken, path: app.filePath, dirty: app.dirty });
  }

  function canClose(app, version, saved) {
    return !!version && isSourceCurrent(app, version) && app._openToken === version.openToken &&
      (saved ? !app.dirty : sameTarget(app, version) && app.dirty === version.dirty);
  }

  global.MF.DocumentSession = Object.freeze({ hasPendingEdit, isComposing, hasDraft, needsDecision, readDraft, sameTarget, sourceVersion, isSourceCurrent, closeVersion, canClose });
})(typeof window !== 'undefined' ? window : globalThis);
