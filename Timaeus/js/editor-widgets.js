/* Table controls, code and equation editors. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {rawBody,parseCodeRaw,buildCodeRaw} = MF.blockSyntax;

  function tableToolsMarkup(dims) {
    return (
      '<span class="mf-tbl-dim">' + dims + '</span>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignLeft" title="左对齐">居左</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignCenter" title="居中对齐">居中</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="alignRight" title="右对齐">居右</button>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="rowAbove" title="在上方插入行">+上行</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="rowBelow" title="在下方插入行 (Ctrl+Enter)">+下行</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="colLeft" title="在左侧插入列">+左列</button>' +
      '<button type="button" class="mf-tbl-btn" data-tbl-act="colRight" title="在右侧插入列">+右列</button>' +
      '<span class="mf-tbl-sep"></span>' +
      '<button type="button" class="mf-tbl-btn danger" data-tbl-act="rowDel" title="删除行">删行</button>' +
      '<button type="button" class="mf-tbl-btn danger" data-tbl-act="colDel" title="删除列">删列</button>'
    );
  }

  Editor.prototype.prepareTableTools = function (view) {
    var wraps = view.querySelectorAll('.mf-table-wrap');
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      if (!wrap.querySelector(':scope > .mf-table-tools')) {
        var bar = document.createElement('div');
        bar.className = 'mf-table-tools';
        bar.contentEditable = 'false';
        var tbl = wrap.querySelector('table');
        var dims = tbl ? (tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0)) : '';
        bar.innerHTML = tableToolsMarkup(dims);
        wrap.insertBefore(bar, wrap.firstChild);
      }
      this.syncTableToolState(wrap);
    }
    this.updateFloatingTableTools();
  };

  Editor.prototype.syncTableToolState = function (wrap) {
    if (!wrap) return;
    var tbl = wrap.querySelector('table');
    if (!tbl || !tbl.rows.length) return;
    var dims = tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0);
    var cell = this._activeCell && tbl.contains(this._activeCell) ? this._activeCell : tbl.rows[0].cells[0];
    var align = '';
    if (cell) {
      align = cell.style.textAlign || (tbl.rows[0].cells[cell.cellIndex] && tbl.rows[0].cells[cell.cellIndex].style.textAlign) || '';
    }
    var bars = [];
    var inlineBar = wrap.querySelector(':scope > .mf-table-tools');
    if (inlineBar) bars.push(inlineBar);
    if (this._floatingTableBar && this._floatingTableWrap === wrap) bars.push(this._floatingTableBar);
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      var dimEl = b.querySelector('.mf-tbl-dim');
      if (dimEl) dimEl.textContent = dims;
      var btns = b.querySelectorAll('[data-tbl-act^="align"]');
      for (var j = 0; j < btns.length; j++) {
        var act = btns[j].getAttribute('data-tbl-act');
        var match = (act === 'alignLeft' && align === 'left') || (act === 'alignCenter' && align === 'center') || (act === 'alignRight' && align === 'right');
        btns[j].classList.toggle('active', match);
        btns[j].setAttribute('aria-pressed', match ? 'true' : 'false');
      }
    }
  };

  Editor.prototype.hideFloatingTableTools = function () {
    if (this._tableToolsRaf) { cancelAnimationFrame(this._tableToolsRaf); this._tableToolsRaf = 0; }
    if (this._floatingTableWrap) {
      var prevInline = this._floatingTableWrap.querySelector(':scope > .mf-table-tools');
      if (prevInline) prevInline.classList.remove('mf-table-tools-ghost');
      this._floatingTableWrap = null;
    }
    if (this._floatingTableBar) {
      this._floatingTableBar.classList.add('hidden');
    }
  };

  Editor.prototype.scheduleFloatingTableTools = function () {
    if (this._tableToolsRaf) return;
    var self = this;
    this._tableToolsRaf = requestAnimationFrame(function () {
      self._tableToolsRaf = 0;
      self.updateFloatingTableTools();
    });
  };

  Editor.prototype.updateFloatingTableTools = function () {
    if (this._tableToolsRaf) { cancelAnimationFrame(this._tableToolsRaf); this._tableToolsRaf = 0; }
    if (!this._floatingTableBar) this._floatingTableBar = document.getElementById('table-tools-float');
    var floatBar = this._floatingTableBar;
    if (!floatBar) return;
    if (this.editing < 0 || !this.rich || this.ui.getMode() === 'source') {
      this.hideFloatingTableTools();
      return;
    }
    var view = this.activeView();
    if (!view) { this.hideFloatingTableTools(); return; }
    var wrap = (this._activeCell && view.contains(this._activeCell)) ? this._activeCell.closest('.mf-table-wrap') : null;
    if (!wrap) wrap = view.querySelector('.mf-table-wrap');
    var inlineBar = wrap && wrap.querySelector(':scope > .mf-table-tools');
    if (!wrap || !inlineBar) { this.hideFloatingTableTools(); return; }

    var editorWrap = document.getElementById('editor-wrap');
    var scroller = this.viewport.getScroller();
    if (!editorWrap || !scroller) { this.hideFloatingTableTools(); return; }

    var edRect = editorWrap.getBoundingClientRect();
    var scRect = scroller.getBoundingClientRect();
    var wrapRect = wrap.getBoundingClientRect();
    var barRect = inlineBar.getBoundingClientRect();

    // Float inside the top inner edge of the visible editor viewport only when
    // the table's top toolbar has actually scrolled above the viewport while the table remains visible.
    var shouldFloat = barRect.top < scRect.top - 1 && wrapRect.bottom > scRect.top + 36 && wrapRect.top < scRect.bottom;
    if (!shouldFloat) {
      this.hideFloatingTableTools();
      return;
    }

    if (this._floatingTableWrap && this._floatingTableWrap !== wrap) {
      var oldInline = this._floatingTableWrap.querySelector(':scope > .mf-table-tools');
      if (oldInline) oldInline.classList.remove('mf-table-tools-ghost');
    }
    if (this._floatingTableWrap !== wrap || !floatBar.firstElementChild) {
      var tbl = wrap.querySelector('table');
      var dims = tbl ? (tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0)) : '';
      floatBar.innerHTML = tableToolsMarkup(dims);
    }
    this._floatingTableWrap = wrap;
    inlineBar.classList.add('mf-table-tools-ghost');
    floatBar.classList.remove('hidden');
    this.syncTableToolState(wrap);

    var left = Math.max(8, Math.round(wrapRect.left - edRect.left));
    var rightLimit = Math.max(208, Math.round(edRect.width - 18));
    var right = Math.min(Math.round(wrapRect.right - edRect.left), rightLimit);
    var width = Math.max(200, right - left);
    if (left + width > rightLimit) left = Math.max(8, rightLimit - width);
    var barH = floatBar.offsetHeight || barRect.height || 31;
    var top = Math.min(6, Math.round(wrapRect.bottom - edRect.top - barH - 4));
    floatBar.style.left = left + 'px';
    floatBar.style.width = width + 'px';
    floatBar.style.top = top + 'px';
  };

  Editor.prototype.removeTableTools = function (view) {
    this.hideFloatingTableTools();
    if (!view) return;
    var bars = view.querySelectorAll('.mf-table-tools');
    for (var i = 0; i < bars.length; i++) bars[i].remove();
  };

  Editor.prototype.focusCell = function (cell, atStart) {
    if (!cell) return;
    this._activeCell = cell;
    var r = document.createRange();
    if (!cell.childNodes.length) cell.appendChild(document.createTextNode('\u200b'));
    r.selectNodeContents(cell);
    r.collapse(!!atStart);
    var s = global.getSelection();
    s.removeAllRanges(); s.addRange(r);
    var wrap = cell.closest && cell.closest('.mf-table-wrap');
    if (wrap) this.syncTableToolState(wrap);
  };

  function selectedTableCell(node, table) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    var cell = el && el.closest('td,th');
    return cell && cell.closest('table') === table ? cell : null;
  }

  Editor.prototype.handleTableAction = function (act, wrap) {
    if (!wrap) return;
    var tbl = wrap.querySelector('table');
    if (!tbl || !tbl.rows.length) return;
    var header = tbl.rows[0];
    var cell = selectedTableCell(this._activeCell, tbl) || header.cells[0];
    if (!cell) return;
    var rIdx = cell.parentElement.rowIndex;
    var cIdx = cell.cellIndex;
    var firstRow = rIdx, lastRow = rIdx, firstCol = cIdx, lastCol = cIdx;
    var sel = global.getSelection();
    var selecting = sel && !sel.isCollapsed;
    var anchorCell = selecting && selectedTableCell(sel.anchorNode, tbl);
    var focusCell = selecting && selectedTableCell(sel.focusNode, tbl);
    if (anchorCell && focusCell) {
      firstRow = Math.min(anchorCell.parentElement.rowIndex, focusCell.parentElement.rowIndex);
      lastRow = Math.max(anchorCell.parentElement.rowIndex, focusCell.parentElement.rowIndex);
      firstCol = Math.min(anchorCell.cellIndex, focusCell.cellIndex);
      lastCol = Math.max(anchorCell.cellIndex, focusCell.cellIndex);
    }
    this.syncRichHistoryCaret(wrap.closest('.mf-view'));
    var colCount = header.cells.length;
    var tbody = tbl.tBodies[0] || tbl.appendChild(document.createElement('tbody'));

    function makeCell(tag, align) {
      var td = document.createElement(tag);
      if (align) td.style.textAlign = align;
      td.innerHTML = '';
      return td;
    }

    function makeBodyRow() {
      var tr = document.createElement('tr');
      for (var c = 0; c < colCount; c++) tr.appendChild(makeCell('td', header.cells[c].style.textAlign));
      return tr;
    }

    if (act === 'alignLeft' || act === 'alignCenter' || act === 'alignRight') {
      var align = act === 'alignLeft' ? 'left' : act === 'alignCenter' ? 'center' : 'right';
      for (var r = 0; r < tbl.rows.length; r++) {
        if (tbl.rows[r].cells[cIdx]) tbl.rows[r].cells[cIdx].style.textAlign = align;
      }
      this.focusCell(cell, false);
    } else if (act === 'rowBelow' || act === 'rowAbove') {
      var above = act === 'rowAbove';
      var edgeRow = tbl.rows[above ? firstRow : lastRow];
      var newTr = makeBodyRow();
      if (edgeRow === header) {
        tbody.insertBefore(newTr, tbody.firstChild);
      } else {
        edgeRow.parentNode.insertBefore(newTr, above ? edgeRow : edgeRow.nextSibling);
      }
      this.focusCell(newTr.cells[Math.min(cIdx, newTr.cells.length - 1)], true);
    } else if (act === 'rowDel') {
      if (firstRow === 0 && !tbody.rows.length && !(anchorCell && focusCell)) return;
      var promoted = tbl.rows[lastRow + 1];
      if (firstRow === 0 && promoted && promoted.dataset.mfRow &&
          MF.splitTableRow(JSON.parse(promoted.dataset.mfRow)[0]).cells.length > colCount) {
        this.ui.toast('下一行含隐藏列，请在源码模式下调整表头，以免丢失数据。');
        return;
      }
      var nextFocusRow = tbl.rows[lastRow + 1] || tbl.rows[firstRow - 1];
      for (var d = lastRow; d >= Math.max(1, firstRow); d--) tbl.rows[d].remove();
      if (firstRow === 0) {
        var promote = tbody.rows[0];
        for (var p = 0; p < colCount; p++) {
          header.cells[p].innerHTML = promote && promote.cells[p] ? promote.cells[p].innerHTML : '';
        }
        if (promote) promote.remove();
        nextFocusRow = header;
      }
      if (!tbody.rows.length) {
        var blankTr = tbody.appendChild(makeBodyRow());
        if (firstRow > 0) nextFocusRow = blankTr;
      }
      this.focusCell(nextFocusRow.cells[Math.min(cIdx, nextFocusRow.cells.length - 1)], false);
    } else if (act === 'colLeft' || act === 'colRight') {
      var insertPos = act === 'colLeft' ? firstCol : lastCol + 1;
      var insertedCell;
      for (var rr = 0; rr < tbl.rows.length; rr++) {
        var tr = tbl.rows[rr];
        var tag = rr === 0 ? 'th' : 'td';
        var nc = makeCell(tag, '');
        if (rr === 0) nc.textContent = '新列';
        tr.insertBefore(nc, tr.cells[insertPos] || null);
        if (rr === rIdx) insertedCell = nc;
      }
      this.focusCell(insertedCell, false);
    } else if (act === 'colDel') {
      if (colCount <= 1 || (firstCol === 0 && lastCol >= colCount - 1)) {
        return this.removeTable(wrap);
      }
      for (var rd = 0; rd < tbl.rows.length; rd++) {
        var cells = tbl.rows[rd].cells;
        for (var cd = Math.min(lastCol, cells.length - 1); cd >= firstCol; cd--) cells[cd].remove();
      }
      var targetCol = Math.min(firstCol, tbl.rows[rIdx].cells.length - 1);
      this.focusCell(tbl.rows[rIdx].cells[targetCol], false);
    }

    this.syncTableToolState(wrap);
    this.markChanged();
    this.updateFloatingTableTools();
    var selfTbl = this;
    requestAnimationFrame(function () { selfTbl.updateFloatingTableTools(); });
  };

  function focusWidget(area,opts) {
    if (opts?.focus === false) return;
    area.focus({preventScroll:true});
    const pos = opts?.atStart ? 0 : area.value.length;
    area.setSelectionRange(pos,pos);
  }

  // The native datalist can terminate the Electron process on Windows.
  // Keep suggestions inside the widget; free-form info strings remain valid.
  const languages = [
    'javascript', 'typescript', 'python', 'rust', 'go', 'c', 'cpp', 'csharp', 'java',
    'kotlin', 'swift', 'bash', 'shell', 'powershell', 'json', 'yaml', 'toml', 'html',
    'css', 'scss', 'sql', 'markdown', 'xml', 'dockerfile', 'diff', 'lua', 'ruby',
    'php', 'r', 'mermaid', 'plaintext'
  ];

  function languageOptions(editor,box,id) {
    const input = box.querySelector('.mf-lang-input');
    const list = document.createElement('div');
    list.id = 'mf-languages-'+id;
    list.className = 'mf-lang-options';
    list.popover = 'manual';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label','代码语言建议');
    input.setAttribute('aria-controls',list.id);
    input.after(list);
    const active = () => list.querySelector('[aria-selected=true]');
    function hide() {
      if (list.matches(':popover-open')) list.hidePopover();
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
      list.replaceChildren();
    }
    function show() {
      hide();
      const word = input.value.split(/\s/,1)[0].toLowerCase();
      if (editor.composing || document.activeElement !== input || input.selectionStart > word.length) return;
      for (const lang of languages) {
        if (!lang.startsWith(word) || lang === word) continue;
        const option = document.createElement('div');
        option.id = list.id+'-'+lang;
        option.setAttribute('role','option');
        option.textContent = lang;
        list.append(option);
      }
      if (!list.firstChild) return;
      list.showPopover();
      input.setAttribute('aria-expanded','true');
    }
    function accept(option) {
      editor.syncFieldCaret(input);
      input.setRangeText(option.textContent,0,input.value.match(/^\S*/)[0].length,'end');
      hide();
      editor.onWidgetInput(input,MF.editSession.STRUCTURAL_HISTORY);
    }
    input.addEventListener('blur',hide);
    input.addEventListener('compositionstart',hide);
    input.addEventListener('click',show);
    input.addEventListener('input',show);
    input.addEventListener('keydown',e => {
      if (editor.composing || e.isComposing || e.keyCode===229) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return hide();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!list.firstChild) show();
        if (!list.firstChild) return;
        const prev = active();
        const next = e.key === 'ArrowDown' ? prev?.nextSibling || list.firstChild : prev?.previousSibling || list.lastChild;
        prev?.removeAttribute('aria-selected');
        next.setAttribute('aria-selected','true');
        input.setAttribute('aria-activedescendant',next.id);
        next.scrollIntoView({block:'nearest'});
        e.preventDefault();
      } else if (e.key === 'Escape' && list.firstChild) {
        hide();
        e.preventDefault();
      } else if (e.key === 'Enter' && active()) {
        accept(active()); // Let the existing Enter path return to the code.
      }
    });
    list.addEventListener('mousedown',e => {e.preventDefault();e.stopPropagation();});
    list.addEventListener('click',e => {
      e.stopPropagation();
      if (e.target.parentNode === list) accept(e.target);
    });
  }

  Editor.prototype.mountCodeWidget = function (el, b, raw, opts) {
    var parsed = parseCodeRaw(raw);
    var isMermaid = (parsed.info.split(/\s+/)[0] || '').toLowerCase() === 'mermaid' || b.lang === 'mermaid';
    el.classList.toggle('mf-mermaid-editing', isMermaid);
    el.classList.add('mf-code-widget-editing');

    var box = el.querySelector('.mf-code-editor');
    if (!box) {
      box = document.createElement('div');
      box.className = 'mf-code-editor';
      box.innerHTML =
        '<div class="mf-code-ed-bar">' +
          '<span class="mf-code-ed-badge">代码块</span>' +
          '<div class="mf-code-ed-actions">' +
            '<input type="text" class="mf-lang-input" placeholder="选择语言…" spellcheck="false" aria-label="代码语言" ' +
              'role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off">' +
            '<button type="button" class="mf-copy" data-copy="1">复制</button>' +
          '</div>' +
        '</div>' +
        '<div class="mf-code-ed-stage">' +
          '<div class="mf-code-gutter" aria-hidden="true"></div>' +
          '<div class="mf-code-canvas">' +
            '<pre class="mf-code-mirror cm-s-inner" aria-hidden="true"><code></code></pre>' +
            '<textarea class="mf-code-area" spellcheck="false" wrap="soft" aria-label="代码内容"></textarea>' +
          '</div>' +
        '</div>';
      el.appendChild(box);
      languageOptions(this,box,b.id);
    }
    box._parsed = parsed;
    var langInput = box.querySelector('.mf-lang-input');
    var area = box.querySelector('.mf-code-area');
    langInput.value = parsed.info;
    area.value = parsed.body;
    this.refreshCodeMirror(box);
    focusWidget(area,opts);
  };

  Editor.prototype.refreshCodeMirror = function (box) {
    var area = box.querySelector('.mf-code-area');
    var lang = (box.querySelector('.mf-lang-input').value || '').trim().split(/\s+/)[0].toLowerCase();
    var mirror = box.querySelector('.mf-code-mirror code');
    var gutter = box.querySelector('.mf-code-gutter');
    var val = area.value;
    // Trailing newline ensures mirror matches textarea height when ending with \n
    mirror.innerHTML = MF.highlight(val, lang) + (/\n$/.test(val) || !val ? '\n' : '');
    var lineCount = Math.max(1, val.split('\n').length);
    var nums = [];
    for (var i = 1; i <= Math.min(lineCount, 5000); i++) nums.push(i);
    gutter.textContent = nums.join('\n');
    area.style.height = 'auto';
    var h = Math.max(44, area.scrollHeight);
    area.style.height = h + 'px';
  };

  Editor.prototype.fieldSource = function (raw,body,language) {
    if (body === raw.base[0] && language === raw.base[1]) return raw.source;
    if (raw.code) return buildCodeRaw(raw.code,body,language);
    return raw.math ? MF.blockSyntax.buildMathRaw(raw.math,body) : body;
  };

  Editor.prototype.onWidgetInput = function (target,opts) {
    const active = this.editTarget();
    if (!active?.ta || !active.el.contains(target)) return;
    const {el,ta,idx} = active;
    const code = target.closest('.mf-code-editor');
    const area = code ? code.querySelector('.mf-code-area') : target;
    const language = code?.querySelector('.mf-lang-input').value;
    const body = area.value;
    ta.value = this.fieldSource(this._draftHistory.raw,body,language);
    const diagram = code && /^mermaid(?:\s|$)/i.test(language.trim());
    if (code) {
      this.refreshCodeMirror(code);
      el.classList.toggle('mf-mermaid-editing',diagram);
    } else {
      this.autoGrow(area);
      this.refreshMathPreview(el,body);
    }
    clearTimeout(this._mermaidTimer);
    this.markChanged(opts,target);
    if (!diagram || !global.mermaid) return;
    const token = this.editVersion();
    const current = () => this.isCurrentEdit(token) && this.viewport.getMountedElement(idx) === el;
    this._mermaidTimer = setTimeout(async () => {
      if (!current()) return;
      const view = el.querySelector('.mf-view');
      if (!view) return;
      if (!view.querySelector('.mf-mermaid')) view.innerHTML = '<div class="mf-mermaid" lang="mermaid"></div>';
      const box = view.querySelector('.mf-mermaid');
      try {
        const svg = await MF.renderDiagram('mmd-live-' + this.viewport.nextMermaidId(),body);
        if (!current() || !el.contains(box)) return;
        box.innerHTML = svg;
        this.viewport.invalidate(idx);
      } catch (_) { /* An incomplete diagram can be edited further. */ }
    },220);
  };

  Editor.prototype.mountMathWidget = function (el, _b, raw, opts) {
    el.classList.add('mf-math-widget-editing');
    const parsed = MF.blockSyntax.parseMathRaw(rawBody(raw));
    var box = el.querySelector('.mf-math-editor');
    if (!box) {
      box = document.createElement('div');
      box.className = 'mf-math-editor';
      box.innerHTML =
        '<div class="mf-math-ed-head"><span>$$ 数学公式块 (LaTeX)</span><span class="mf-math-ed-hint">Ctrl+Enter 完成 · Esc 取消</span></div>' +
        '<textarea class="mf-math-area" spellcheck="false" wrap="soft" placeholder="输入 LaTeX 公式，如 \\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}"></textarea>';
      el.insertBefore(box, el.firstChild);
    }
    var area = box.querySelector('.mf-math-area');
    box._parsed = parsed;
    area.value = parsed.body;
    this.autoGrow(area);
    this.refreshMathPreview(el,parsed.body);
    focusWidget(area,opts);
  };

  Editor.prototype.refreshMathPreview = function (el, tex) {
    var view = el.querySelector('.mf-view');
    if (!view) return;
    view.innerHTML = MF.renderMathBody(String(tex || ''),{katex:this.ui.getSettings().math !== false});
    const area = el.querySelector('.mf-math-area');
    const error = view.firstElementChild?.dataset.mfError;
    if (area) {
      area.setAttribute('aria-invalid',String(!!error));
      if (error) area.setAttribute('aria-description',error);
      else area.removeAttribute('aria-description');
    }
  };

  Editor.prototype.onWidgetKey = function (e, ta, isCode) {
    if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && (e.key === '[' || e.key === ']'))) {
      e.preventDefault();
      this.indentOutdent(ta, e.key === 'Tab' ? e.shiftKey : e.key === '[');
      return;
    }
    if (isCode && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var pos = ta.selectionStart;
      var line = ta.value.slice(pos ? ta.value.lastIndexOf('\n', pos - 1) + 1 : 0, pos);
      var indent = e.shiftKey ? '' : /^[ \t]*/.exec(line)[0];
      if (!e.shiftKey && /[{[(:]$/.test(line.trim())) indent += '  ';
      e.preventDefault();
      this.replaceRawSelection(ta,'\n' + indent,pos,ta.selectionEnd);
      return;
    }
    if (e.key === 'Backspace' && ta.value === '' && ta.selectionStart === 0 && ta.selectionEnd === 0) {
      e.preventDefault();
      this.clearEmptyWidget();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var up = e.key === 'ArrowUp';
      var p = ta.selectionStart;
      if (p !== ta.selectionEnd) return;
      var lineStart = ta.value.lastIndexOf('\n', p - 1) + 1;
      var lineEnd = ta.value.indexOf('\n', p); if (lineEnd === -1) lineEnd = ta.value.length;
      if (up && lineStart === 0 && p <= lineEnd) { e.preventDefault(); this.moveVertical(true); }
      else if (!up && lineEnd === ta.value.length && p >= lineStart) {
        e.preventDefault();
        this.moveVertical(false, true);
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
