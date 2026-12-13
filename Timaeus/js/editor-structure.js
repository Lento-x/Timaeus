/* Local structural changes share one model operation and one caret restore. */
(function (global) {
  'use strict';
  const Editor = global.MF.Editor;
  Editor.prototype.replaceStructure = function (first, last, raw, focus) {
    const draft = this.snapshotEdit();
    if (!draft || draft.idx < first || draft.idx > last) return false;
    // Keep any pending typing independently undoable, and reject a stale
    // range if committing it changed the partition or adjacent block IDs.
    const before = this.doc.blockCount();
    const neighbor = draft.idx === first ? last : first;
    const id = this.doc.getBlock(neighbor).id;
    if (!this.commit(false) || before !== this.doc.blockCount() ||
        this.doc.getBlockText(draft.idx) !== draft.text ||
        (neighbor !== draft.idx && this.doc.getBlock(neighbor).id !== id)) return false;
    const idx = this.doc.mergeBlocks(first, last, raw);
    if (idx < 0) return false;
    const target = focus(idx, this.doc);
    if (target != null) {
      this.viewport.scrollToIndex(target, 'nearest');
      this.enter(target, {atStart: true});
      this.keepTypewriterScroll();
    }
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);
