/* Table controls, code and equation editors. */
(function (global) {
  'use strict';
  const MF = global.MF, Editor = MF.Editor;
  const {rawBody,parseCodeRaw,buildCodeRaw} = MF.blockSyntax;

  // One toolbar follows the selected table. The context menu uses the
  // same commands, including the exact affected row and column ranges.
  const align = [
    ['alignLeft','居左','左对齐'],
    ['alignCenter','居中','居中对齐'],
    ['alignRight','居右','右对齐']
  ];
  const insert = [
    ['rowAbove','上行','在上方插入行'],
    ['rowBelow','下行','在下方插入行','Ctrl Enter'],
    ['colLeft','左列','在左侧插入列'],
    ['colRight','右列','在右侧插入列']
  ];
  const remove = [['rowDel','删行','删除当前行'],['colDel','删列','删除当前列']];
  function icon(act) {
    return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-'+act+'"/></svg>';
  }
  function barButton([act,short,title,key]) {
    const content = '<span>'+short+'</span>';
    if (act.endsWith('Del')) return '<button type="button" class="mf-tbl-btn danger" data-tbl-act="'+act+'">'+content+'</button>';
    const hint = key ? title+' ('+key.replaceAll(' ','+')+')' : title;
    return '<button type="button" class="mf-tbl-btn" data-tbl-act="'+act+'" aria-label="'+title+'" title="'+hint+'">'+
      icon(act)+content+'</button>';
  }
  function menuButton([act,short,title,key]) {
    const ref = 'type="button" data-act="tbl:'+act+'" data-ctx-tbl="'+act+'"';
    if (act.startsWith('align')) return '<button '+ref+' class="ctx-tbl-chip" role="menuitemradio" title="'+title+'">'+icon(act)+short+'</button>';
    const danger = act.endsWith('Del');
    return '<button '+ref+' class="menu-item'+(danger ? ' ctx-danger' : '')+'">'+(danger ? '' : icon(act))+
      '<span>'+title+'</span>'+(key ? '<kbd>'+key+'</kbd>' : '')+'</button>';
  }
  MF.tableMenuButtons = '<div class="ctx-tbl-align-row" role="group" aria-label="列对齐方式">'+
    align.map(menuButton).join('')+'</div>'+insert.concat(remove).map(menuButton).join('');
  const tableTools =
    '<div class="mf-tbl-tools">'+
      '<div class="mf-tbl-label"><span class="mf-tbl-dim" title="表格大小，行数包含表头"></span><span class="mf-tbl-pos"></span></div>'+
      '<div class="mf-tbl-align" role="group" aria-label="列对齐方式">'+align.map(barButton).join('')+'</div>'+
    '</div><div class="mf-tbl-tools">'+
      '<div class="mf-tbl-add">'+insert.map(barButton).join('')+'</div>'+
      '<div class="mf-tbl-remove">'+remove.map(barButton).join('')+'</div>'+
    '</div>'+
    '<button type="button" class="mf-tbl-toggle">'+icon('up')+icon('table')+'</button>';

  Editor.prototype.bindTableTools = function () {
    const bar = this._floatingTableBar = document.getElementById('table-tools-float');
    if (!bar) return;
    bar.innerHTML = tableTools;
    bar.addEventListener('mousedown',e => e.preventDefault());
    bar.addEventListener('click',e => {
      const button = e.target.closest('button');
      if (!button) return;
      const cell = this._activeCell;
      if (button.classList.contains('mf-tbl-toggle')) {
        this._foldedTable = this._foldedTable ? null : cell?.closest('table');
        this.updateFloatingTableTools();
      } else this.handleTableAction(button.dataset.tblAct,cell?.closest('.mf-table-wrap'));
    });
  };

  // The clicked cell sets alignment and the insertion point. A range
  // inside this table owns the full interval of rows or columns.
  function tableTarget(table,active) {
    const header = table?.rows[0];
    if (!header?.cells.length) return null;
    const cell = selectedTableCell(active,table) || header.cells[0];
    const sel = global.getSelection();
    const a = !sel?.isCollapsed && selectedTableCell(sel?.anchorNode,table);
    const b = a && selectedTableCell(sel.focusNode,table);
    const first = b ? a : cell, last = b || cell;
    const row = c => c.parentElement.rowIndex;
    const firstRow = Math.min(row(first),row(last)), lastRow = Math.max(row(first),row(last));
    const firstCol = Math.min(first.cellIndex,last.cellIndex), lastCol = Math.max(first.cellIndex,last.cellIndex);
    const cols = header.cells.length, rows = table.rows.length;
    return {cell,header,rIdx:row(cell),cIdx:cell.cellIndex,cols,rows,firstRow,lastRow,firstCol,lastCol,
      whole:firstCol === 0 && lastCol === cols-1, headerOnly:rows === 1 && !b};
  }

  // A fixed breakpoint can add a second row as a window grows: the
  // width needed depends on the actual coordinates and deletion ranges.
  // Remeasure only when the captions or available width change.
  function fitTableLabels(bar,width,labels) {
    const display = form => {
      for (const item of labels) if (item.el.textContent !== item[form]) item.el.textContent = item[form];
    };
    if (width == null) return display('full'); // context menu
    const form = bar.classList.contains('compact') ? 'short' : 'full';
    if (bar.style.width === width+'px' && labels.every(item => item.el.textContent === item[form])) return;
    bar.style.width = width+'px';
    bar.classList.remove('compact');
    display('full');
    if (bar.clientHeight > bar.querySelector('button').offsetHeight) {
      bar.classList.add('compact');
      display('short');
    }
  }

  function showTableTarget(bar,area,width,composing = false) {
    if (!bar || !area) return;
    const {header,cell,cols,rows,rIdx,cIdx,firstRow,lastRow,firstCol,lastCol,whole,headerOnly} = area;
    const labels = [];
    const label = (el,full,short = full) => { if (el) labels.push({el,full,short}); };
    const span = (a,b) => a === b ? a+1 : (a+1)+'–'+(b+1);
    label(bar.querySelector('.mf-tbl-dim'),rows+' × '+cols,rows+'×'+cols);
    label(bar.querySelector('.mf-tbl-pos'),(rIdx ? '第 '+(rIdx+1)+' 行' : '表头')+' · 第 '+(cIdx+1)+' 列',
      (rIdx ? '行'+(rIdx+1) : '表头')+'·列'+(cIdx+1));
    const align = cell.style.textAlign || header.cells[cIdx]?.style.textAlign;
    for (const button of bar.querySelectorAll('[data-tbl-act],[data-ctx-tbl]')) {
      const act = button.dataset.tblAct || button.dataset.ctxTbl;
      // Native disabled swallows mousedown before the bar can keep focus,
      // which makes Chromium commit unconfirmed preedit text on click.
      const disabled = composing || (act === 'rowDel' && headerOnly);
      if (button.ariaDisabled !== String(disabled)) button.ariaDisabled = String(disabled);
      if (act.startsWith('align')) {
        const pressed = act.slice(5).toLowerCase() === align;
        button.classList.toggle('active',pressed);
        const state = button.dataset.ctxTbl ? 'ariaChecked' : 'ariaPressed';
        if (button[state] !== String(pressed)) button[state] = String(pressed);
      } else if (act === 'rowDel' || act === 'colDel') {
        const row = act === 'rowDel', allRows = !headerOnly && !firstRow && lastRow === rows-1;
        const what = row ? '第 '+span(firstRow,lastRow)+' 行' : whole ? '整表' : '第 '+span(firstCol,lastCol)+' 列';
        const text = row && allRows ? '清空各行' : (button.dataset.ctxTbl ? '删除' : '删')+what;
        // A single cell already has coordinates next to the buttons.
        // Never abbreviate a range, a whole table or a clearing action.
        const brief = firstRow === lastRow && firstCol === lastCol && !(row ? allRows : whole);
        label(button.querySelector('span'),text,brief ? (row ? '删行' : '删列') : text);
        // selectionchange can arrive after click. Always recheck the live
        // range in handleTableAction rather than dropping the event.
        const title = row && headerOnly ? '仅有表头，可选中文字后清空，或删除整表' :
          row && !firstRow && !allRows ? text+'，下一行将成为表头' : text;
        if (button.title !== title) button.title = button.ariaLabel = title;
      }
    }
    fitTableLabels(bar,width,labels);
  }

  Editor.prototype.syncTableMenu = function (menu,tbl,cell) {
    showTableTarget(menu,tableTarget(tbl,cell));
  };

  Editor.prototype.hideFloatingTableTools = function () {
    if (this._tableToolsRaf) cancelAnimationFrame(this._tableToolsRaf);
    this._tableToolsRaf = 0;
    const bar = this._floatingTableBar;
    if (bar && !bar.classList.contains('hidden')) bar.classList.add('hidden');
    this._foldedTable = null;
  };

  Editor.prototype.scheduleFloatingTableTools = function () {
    if (this._tableToolsRaf || !this._activeCell) return;
    this._tableToolsRaf = requestAnimationFrame(() => {
      this._tableToolsRaf = 0;
      this.updateFloatingTableTools();
    });
  };

  // Never change the manuscript's layout to make room for controls.
  // Prefer the top margin, then the space below a short table. When a
  // tall table fills the page, pin to an edge clear of the selection.
  function tableToolPosition(rect, page, height, area) {
    const top = page.top+3, bottom = page.bottom-height-3;
    if (bottom < top) return null;
    if (rect.top-height >= page.top) return {y:rect.top-height};
    if (rect.bottom <= bottom) return {y:rect.bottom,below:true};
    const rows = area.cell.closest('table').rows;
    const above = rows[area.firstRow].getBoundingClientRect().top >= top+height+2;
    if (above && area.header.getBoundingClientRect().bottom <= top) return {y:top};
    if (rows[area.lastRow].getBoundingClientRect().bottom <= bottom-2) return {y:bottom,below:true};
    return above ? {y:top} : null;
  }

  Editor.prototype.updateFloatingTableTools = function () {
    const bar = this._floatingTableBar;
    if (!bar) return;
    const view = this.rich && this.editing >= 0 && this.ui.getMode() !== 'source' && this.activeView();
    const sel = global.getSelection();
    const cell = view && selectedTableCell(sel?.anchorNode);
    const wrap = cell && view.contains(cell) && cell.closest('.mf-table-wrap');
    const table = wrap && cell.closest('table');
    if (!table || (!sel.isCollapsed && !selectedTableCell(sel.focusNode,table)) || this.hasMultiBlockDocSelection()) {
      this._activeCell = null;
      return this.hideFloatingTableTools();
    }
    this._activeCell = cell;
    if (this._foldedTable !== table) this._foldedTable = null;
    const page = this.viewport.getScroller().getBoundingClientRect();
    const rect = wrap.getBoundingClientRect();
    if (rect.bottom <= page.top || rect.top >= page.bottom) return bar.classList.add('hidden');
    const area = tableTarget(table,cell);
    if (!area) return this.hideFloatingTableTools();

    const folded = !!this._foldedTable, toggle = bar.querySelector('.mf-tbl-toggle');
    if (toggle.ariaExpanded !== String(!folded)) {
      toggle.ariaExpanded = String(!folded);
      toggle.ariaLabel = toggle.title = folded ? '展开表格工具' : '暂时收起表格工具';
    }
    const frame = bar.parentElement.getBoundingClientRect();
    const width = Math.floor(Math.min(Math.max(rect.width,352),page.width-22));
    const left = Math.max(page.left+8,Math.min(rect.left,page.right-14-width));
    bar.classList.remove('hidden');
    showTableTarget(bar,area,width,this.composing);
    const pos = tableToolPosition(rect,page,bar.offsetHeight,area);
    if (!pos) return bar.classList.add('hidden');
    bar.classList.toggle('at-bottom',!!pos.below);
    bar.style.left = (left-frame.left)+'px';
    bar.style.top = (pos.y-frame.top)+'px';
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
    if (cell.closest('.mf-table-wrap')) {
      // Apply the destination's markers first. A wrapped address in the old
      // cell may otherwise scroll the new one entirely out of view.
      this.updateContext({preserveRow:false});
      cell.scrollIntoView({block:'nearest',inline:'nearest'});
      this.updateFloatingTableTools();
    }
  };

  function selectedTableCell(node, table) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    var cell = el && el.closest('td,th');
    return cell && (!table || cell.closest('table') === table) ? cell : null;
  }

  Editor.prototype.handleTableAction = function (act, wrap) {
    if (this.composing || !wrap) return;
    var tbl = wrap.querySelector('table');
    const area = tableTarget(tbl,this._activeCell);
    if (!area || (act === 'rowDel' && area.headerOnly)) return;
    const {header,cell,rIdx,cIdx,cols:colCount,firstRow,lastRow,firstCol,lastCol} = area;
    this.syncRichHistoryCaret(wrap.closest('.mf-view'));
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
      if (area.whole) return this.removeTable(wrap);
      for (var rd = 0; rd < tbl.rows.length; rd++) {
        var cells = tbl.rows[rd].cells;
        for (var cd = Math.min(lastCol, cells.length - 1); cd >= firstCol; cd--) cells[cd].remove();
      }
      var targetCol = Math.min(firstCol, tbl.rows[rIdx].cells.length - 1);
      this.focusCell(tbl.rows[rIdx].cells[targetCol], false);
    }

    this.markChanged();
    this.scheduleFloatingTableTools();
  };

  // The preview and field use LF even for a CRLF file. Count the text
  // across highlight spans, including any indent hidden by the fence.
  Editor.prototype.previewOffset = function (pre,range,code) {
    if (!pre || !range || !pre.contains(range.startContainer)) return;
    const prefix = document.createRange();
    prefix.selectNodeContents(pre);
    prefix.setEnd(range.startContainer,range.startOffset);
    const text = prefix.toString();
    if (!code?.indent) return text.length;
    const width = MF.indentOf(code.indent);
    const lines = code.body.split('\n',text.split('\n').length);
    return lines.reduce((n,line) => n + line.length - MF.dedent(line,width).length,text.length);
  };

  function focusWidget(area,opts,offset) {
    if (opts?.focus === false) return;
    area.focus({preventScroll:true});
    const pos = opts?.atStart ? 0 : offset ?? area.value.length;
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
    if (isMermaid) this.describeDiagram(el);
    const offset = opts?.range && this.previewOffset(el.querySelector('.mf-view .mf-pre'),opts.range,parsed);
    focusWidget(area,opts,offset);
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

  Editor.prototype.onWidgetInput = function (target,opts,sourceWritten) {
    const active = this.editTarget();
    if (!active?.ta || !active.el.contains(target)) return;
    const {el,ta,idx} = active;
    const code = target.closest('.mf-code-editor');
    const area = code ? code.querySelector('.mf-code-area') : target;
    const language = code?.querySelector('.mf-lang-input').value;
    const body = area.value;
    ta.value = this.fieldSource(this._draftHistory.raw,body,language);
    if (typeof sourceWritten === 'function') sourceWritten();
    if (code) this.refreshCodeMirror(code);
    else {
      this.autoGrow(area);
      this.refreshMathPreview(el,body);
    }
    this.markChanged(opts,target);
    if (code) this.scheduleDiagram(active,body,language);
  };

  Editor.prototype.describeDiagram = function (el) {
    const field = el.querySelector('.mf-code-area');
    if (!field) return;
    const note = el.querySelector('.mf-diagram-error');
    if (note && el.classList.contains('mf-mermaid-editing')) {
      field.setAttribute('aria-invalid','true');
      field.setAttribute('aria-describedby',note.id);
    } else {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  };

  Editor.prototype.scheduleDiagram = function ({el,b,idx,view},body,language) {
    const diagram = /^mermaid(?:\s|$)/i.test(language.trim());
    el.classList.toggle('mf-mermaid-editing',diagram);
    const box = view.querySelector('.mf-mermaid');
    if (box) box._renderId = null;
    clearTimeout(this._mermaidTimer);
    if (!diagram || !global.mermaid) {
      if (box) this.describeDiagram(el);
      return;
    }
    if (!box) view.innerHTML = '<div class="mf-mermaid" lang="mermaid"></div>';
    const version = this.editVersion();
    this._mermaidTimer = setTimeout(() => {
      if (this.isCurrentEdit(version) && this.viewport.getMountedElement(idx) === el) {
        this.viewport.renderMermaid(el,b,{body,version});
      }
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
