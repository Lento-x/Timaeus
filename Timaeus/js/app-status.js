/* Document identity, counts and position. Opening details never serializes the draft. */
(function (global) {
  'use strict';
  const {MF, PF} = global;
  const {App} = MF;
  const {byId} = App._internal;

  App.prototype.bindStatus = function () {
    const {stPath, statsPopover} = this.dom;
    stPath.addEventListener('click', () => { if (this.filePath) this.revealInFolder(); });
    statsPopover.addEventListener('beforetoggle', e => {
      if (e.newState !== 'open') return;
      this.closeMenus();
      this.syncStatsPopover();
    });
  };

  // Retain both ends of a long filename. Never split a combining sequence.
  function showName(el, name) {
    if (el.textContent === name) return;
    const chars = Array.from(MF.inline.graphemes.segment(name));
    const split = chars.length > 12 ? chars.at(-8).index : name.length;
    const head = document.createElement('span'), tail = document.createElement('span');
    head.textContent = name.slice(0,split);
    tail.textContent = name.slice(split);
    el.replaceChildren(head,tail);
  }

  App.prototype.updateFileStatus = function () {
    const d = this.dom;
    if (!d?.stFile) return;
    showName(d.stFile,this.fileName);
    const state = this.dirty ? '未保存' : '';
    if (state !== d.stSave.textContent) d.stSave.textContent = state;
    d.dirtyDot.classList.toggle('on',this.dirty);
  };

  App.prototype.updateStatus = function (full) {
    this.updateFileStatus();
    if (this.sourcePane?.active) this.sourcePane.updatePosition();
    this.dom.stWords.textContent = (this._wordCount || 0).toLocaleString() + ' 词';
    if (this.dom.statsPopover.matches(':popover-open')) this.syncStatsPopover();
    if (full) this.computeCounts();
  };

  App.prototype.syncStatsPopover = function () {
    const path = PF.isElectron && this.filePath || '';
    byId('pop-name').textContent = this.fileName;
    this.dom.stPath.textContent = path;
    this.dom.stPath.hidden = !path;
    var readMin = this._wordCount ? Math.max(1, Math.round(this._wordCount / 300)) : 0;
    byId('pop-read').textContent = '约 ' + readMin + ' 分钟';
    byId('pop-words').textContent = (this._wordCount || 0).toLocaleString() + ' 词';
    byId('pop-chars').textContent = (this._charCount || 0).toLocaleString();
    var lineCount = this.blocks.length ? this.doc.totalSourceLines() : 0;
    byId('pop-lines').textContent = lineCount.toLocaleString();
    byId('pop-blocks').textContent = this.blocks.length.toLocaleString();
    byId('pop-open').textContent = Math.round(this._lastOpenMs) + ' ms';
    byId('pop-dom').textContent = (this.virt ? this.virt.domNodes() : 0) + ' 个区块节点';
  };

  App.prototype.updateScrollStatus = function () {
    const label = Math.round((this.sourcePane?.active ? this.sourcePane.progress() : this.virt.progress()) * 100) + '%';
    this.updateOutlineActive();
    if (this.dom.stScroll.textContent !== label) this.dom.stScroll.textContent = label;
    if (this.dom.statsPopover?.matches(':popover-open')) {
      byId('pop-dom').textContent = (this.virt ? this.virt.domNodes() : 0) + ' 个区块节点';
    }
  };

  App.prototype.scheduleCounts = function () { var self = this; clearTimeout(this._cntT); this._cntT = setTimeout(function () { self.computeCounts(); }, 300); };
  App.prototype.computeCounts = function () {
    var blocks = this.doc.blocks, li = this.li;
    var docId = this._docId, revision = this._revision, epoch = this.doc.partitionEpoch, token = ++this._countsToken;
    var chars = 0, n = blocks.length, i;
    for (i = 0; i < n; i++) if (!blocks[i].empty) chars += MF.blockCharLen(li, blocks[i]);
    this.doc.publishCounts(revision, epoch, chars);
    var self = this, idx = 0, words = 0;
    (function step() {
      if (self._countsToken !== token || self._docId !== docId || self._revision !== revision || self.doc.partitionEpoch !== epoch) return;
      var end = Math.min(n, idx + 5000);
      for (; idx < end; idx++) {
        var b = blocks[idx];
        if (b && b.type !== 'blank' && !b.empty && !(b.type === 'refdef' && b.isDataImg)) {
          words += MF.countWords(MF.blockText(li, b));
        }
      }
      if (idx < n) setTimeout(step, 0);
      else if (self.doc.publishCounts(revision, epoch, chars, words)) self.updateStatus();
    })();
  };
})(typeof window !== 'undefined' ? window : globalThis);
