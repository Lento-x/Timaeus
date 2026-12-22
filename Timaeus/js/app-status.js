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

  // File and heading names stay complete for speech, tooltips and copying.
  // CSS may shorten the middle, preserving the suffix at a grapheme boundary.
  function labelEnds(el, name, suffix = 8) {
    if (el.textContent === name) return;
    if (name.length <= 12) {
      el.textContent = name;
      return;
    }
    const split = MF.inline.graphemes.segment(name).containing(name.length-suffix).index;
    const head = document.createElement('span'), tail = document.createElement('span');
    head.textContent = name.slice(0,split);
    tail.textContent = name.slice(split);
    el.replaceChildren(head,tail);
  }
  App._internal.labelEnds = labelEnds;

  // These facts belong to independent writes. The last backup can predate
  // a later keystroke, so never present it as a promise about current text.
  function fileState(app) {
    if (!app.filePath) return '未保存';
    if (app._savePause) return app.dirty ? '未保存' : '待核对';
    if (app.dirty) return app._lastWrite?.behind ? '仍有新修改' : '有修改';
    return app._lastWrite ? '已保存' : '已打开';
  }

  function formatLabel(format, encodingOnly = false) {
    if (!format) return '未知';
    const {encoding,bom,dominantEol,mixedEol,lossy} = format;
    const codec = {utf8:'UTF-8',utf16le:'UTF-16 LE',utf16be:'UTF-16 BE'}[encoding] || encoding || '未知';
    const eol = {'\r\n':'CRLF','\n':'LF','\r':'CR'}[dominantEol];
    const label = codec + (bom ? ' BOM' : '') + (lossy ? ' · 含解码替换' : '');
    return encodingOnly ? label : label+' · '+(mixedEol ? '混合换行，主要为 '+eol : eol || '无换行');
  }
  App._internal.formatLabel = formatLabel;

  function warning(el, message) {
    if (!el || el.textContent === message) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function refreshWarnings(app) {
    const reason = app._savePause;
    const paused = reason && app.settings.autoSave && app.filePath;
    warning(app._saveWarning,reason ? reason+(paused ? '，自动保存已暂停' : '') : '');
    const failure = app.settings.recovery && app._draft?.failure;
    const time = app._draft?.receipt?.time;
    warning(app.dom.draftWarning,failure ? '本次未备份 · '+failure.replace(/。+$/,'')+'。'+
      (time ? '上次备份 '+new Date(time).toLocaleTimeString() : '本稿还没有备份')+'。请按 Ctrl+S 保存文稿。' : '');
  }

  function diskDetails(app, path) {
    const stamp = ms => new Date(ms).toLocaleString();
    const when = app._lastWrite ? '上次写入 '+stamp(app._lastWrite.time) :
      app.fileMtime ? '打开时的修改时间 '+stamp(app.fileMtime) : '';
    byId('pop-disk').textContent = path ? when || '尚无写入记录' : '尚未指定本地文件';
    byId('pop-format').textContent = path ? formatLabel(app.fileFormat) : '';
    const copy = app._draft?.receipt;
    const recovery = !app.settings.recovery ? '已关闭' :
      app._draft?.failure ? (copy ? '本次未备份' : '本稿还没有备份') : copy ? '' : app.dirty ? '等待首次备份' : '暂无待备份修改';
    byId('pop-recovery').textContent = [recovery,copy && '上次备份 '+stamp(copy.time)].filter(Boolean).join(' · ');
    byId('pop-recovery-path').textContent = copy?.path || '';
    byId('pop-draft').hidden = !PF.recovery;
    byId('pop-receipt').textContent = app._saveRecoveryPath || '';
  }

  App.prototype.updateFileStatus = function () {
    const d = this.dom;
    if (!d?.stFile) return;
    labelEnds(d.stFile,this.fileName);
    const state = PF.isElectron ? fileState(this) : this.dirty ? '未保存' : '';
    if (state !== d.stSave.textContent) d.stSave.textContent = state;
    d.dirtyDot.classList.toggle('on',this.dirty);
    refreshWarnings(this);
    if (d.statsPopover.matches(':popover-open')) diskDetails(this,this.filePath);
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
    diskDetails(this,path);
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

  App.prototype.updateChapter = function (title) {
    const d = this.dom;
    if (!d?.stChapter || d.stChapter.textContent === title) return;
    d.stChapter.textContent = title;
    d.stScroll.title = title || '阅读位置与文件详情';
    byId('pop-chapter').textContent = title;
  };

  App.prototype.updateScrollStatus = function () {
    const source = this.sourcePane?.active;
    const fraction = source ? this.sourcePane.progress() : this.virt.progress();
    const label = !source && !fraction && this.virt.maxScrollTop() <= 2 ?
      '一页' : '约 '+Math.min(100,Math.floor(fraction*100))+'%';
    this.updateOutlineActive();
    if (this.dom.stProgress.textContent !== label) this.dom.stProgress.textContent = label;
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
