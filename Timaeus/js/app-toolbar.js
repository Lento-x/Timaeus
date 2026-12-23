/* One command can have several buttons. Measure its state once for the
   current selection and apply it to every surface without moving focus. */
(function (global) {
  'use strict';
  const {App,commands} = global.MF;
  const {byId,adjacentButton} = App._internal;

  // The native menu, keyboard, help and buttons share command definitions.
  // A context menu may use a more specific verb, e.g. 插入表格.
  function labelCommand(act,buttons) {
    const cmd = commands.format[act] || commands[act];
    if (!cmd?.shortcut) return;
    const tab = act === 'indent' ? 'Tab' : act === 'outdent' ? 'Shift+Tab' : '';
    for (const button of buttons) {
      const name = button.dataset.label || cmd.label;
      button.setAttribute('aria-keyshortcuts',cmd.aria);
      button.setAttribute('aria-label',name);
      const hint = act === 'footnote' ? ' [^]' : act === 'tasklist' ? ' / 切换复选框' : '';
      button.title = name + hint + ' (' + (tab ? tab+' / ' : '') + cmd.shortcut + ')';
      if (button.classList.contains('menu-item')) {
        const label = document.createElement('span'), keys = document.createElement('kbd');
        label.textContent = name;
        keys.textContent = tab ? tab.replace('+',' ') : cmd.keys.join(' ');
        button.append(label,keys);
      }
    }
  }

  App.prototype.bindToolbar = function () {
    const tb = this.dom.toolbar, more = byId('btn-tools');
    function copy(command,className) {
      const button = command.cloneNode(true);
      button.className = className;
      return button;
    }
    // Copy the pictograms before adding menu labels or assigning tab stops.
    const shortcuts = tb.querySelector('.tb-structure');
    for (const act of ['quote','list','olist','tasklist']) {
      const button = copy(tb.querySelector('#block-menu [data-act="'+act+'"]'),'tb');
      button.setAttribute('aria-pressed','false');
      shortcuts.append(button);
    }
    const inline = [...tb.querySelectorAll('.tb-inline > button')];
    this.dom.floatBar.prepend(...inline.map(b => copy(b,'fb-btn')));
    this.dom.ctxMenu.querySelector('.ctx-inline-row').append(...inline.map(b => copy(b,'ctx-icon-btn')));
    const groups = Object.entries(Object.groupBy(document.querySelectorAll('button[data-act]'),b => b.dataset.act));
    for (const [act,controls] of groups) labelCommand(act,controls);
    this._formatControls = groups.filter(([act]) => commands.isFormat(act));

    document.addEventListener('mousedown', function (e) {
      if (e.target.closest('#toolbar button, #float-bar button, #ctx-menu button, #window-bar button, #window-menu button')) e.preventDefault();
    });
    document.addEventListener('click', e => {
      const btn = e.target.closest('[data-act]');
      if (!btn || btn.disabled) return;
      // Restore the author before a command reads the selection. Context
      // commands also need the row/list target consumed by dispatch().
      if (btn.closest('.dropdown')) this.closeMenus(true);
      this.dispatch(btn.dataset.act);
    });

    const expanded = () => more.getAttribute('aria-expanded') === 'true';
    function showTools(show) {
      more.setAttribute('aria-expanded',String(show));
      more.querySelector('span').textContent = show ? '收起' : '更多';
    }
    more.addEventListener('click', () => showTools(!expanded()));

    // One tab stop even as commands change rows. CSS keeps the original
    // order within a row, so only an expanded toolbar needs a stable sort.
    const buttons = Array.from(tb.querySelectorAll('.tb'));
    let stop = buttons[0];
    for (const button of buttons) button.tabIndex = button === stop ? 0 : -1;
    function tabStop(button) {
      if (stop === button) return;
      stop.tabIndex = -1;
      stop = button;
      stop.tabIndex = 0;
    }
    tb.addEventListener('focusin', e => { if (buttons.includes(e.target)) tabStop(e.target); });
    tb.addEventListener('focusout', e => {
      if (tb.contains(e.relatedTarget)) return;
      tabStop(buttons[0]);
      if (e.relatedTarget || !tb.getClientRects().length) return;
      // A command can disable its own button. Preserve any focus it restored.
      if (e.target.disabled) this.focusDocument();
      else if (!e.target.getClientRects().length) {
        const next = more.getClientRects().length ? more : buttons[0];
        next.focus({preventScroll:true});
      }
    });
    tb.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229 || !buttons.includes(e.target)) return;
      if (e.key === 'Escape' && !this.openMenu) {
        e.preventDefault();
        e.stopPropagation();
        if (expanded() && more.getClientRects().length) {
          more.focus({preventScroll:true});
          showTools(false);
        } else this.focusDocument();
        return;
      }
      const down = e.target === more && e.key === 'ArrowDown';
      if (!down && !['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
      if (down) showTools(true);
      const items = buttons.filter(b => !b.disabled && b.offsetParent !== null);
      if (expanded()) items.sort((a,b) => a.offsetTop-b.offsetTop);
      const next = down ? items.find(b => b.offsetTop > more.offsetTop) : adjacentButton(items,e.target,e.key);
      e.preventDefault();
      next?.focus();
    });
  };

  function attribute(el,name,value) {
    if (el.getAttribute(name) === value) return;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name,value);
  }

  function toggle(button,active,pressed = false) {
    button.classList.toggle('active',active);
    if (button.hasAttribute('aria-checked')) attribute(button,'aria-checked',String(active));
    else if (pressed || button.hasAttribute('aria-pressed')) attribute(button,'aria-pressed',String(active));
  }

  // A disabled format command remains reachable so it can explain why.
  // Transient menus can point at a different list item than the caret.
  App.prototype.syncFormat = function (act,buttons,state = this.formatContext,opts = this.renderOpts()) {
    const reason = this.editor.formatReason(act,state,opts);
    const active = !!state[act];
    for (const button of buttons) {
      attribute(button,'aria-description',reason || null);
      if (reason || button.hasAttribute('aria-disabled')) attribute(button,'aria-disabled',String(!!reason));
      if (act === 'codeblock') {
        if (reason && button.title) {
          button.dataset.enabledTitle = button.title;
          button.removeAttribute('title');
        } else if (!reason && button.dataset.enabledTitle) {
          button.title = button.dataset.enabledTitle;
          delete button.dataset.enabledTitle;
        }
      }
      toggle(button,active);
    }
  };

  App.prototype.updateFormatButtons = function (context = this.formatContext) {
    const ctx = this.formatContext = {canIndent:false,canOutdent:false,...context};
    const opts = this.renderOpts();
    for (const [act,buttons] of this._formatControls) this.syncFormat(act,buttons,ctx,opts);

    // The label and pictogram always describe the same innermost block.
    const list = ctx.innerListKind || (ctx.tasklist ? 'tasklist' : ctx.list ? 'list' : ctx.olist ? 'olist' : '');
    const heading = ['h1','h2','h3','h4','h5','h6'].find(key => ctx[key]);
    let label = heading ? heading.toUpperCase() : '正文';
    let icon = heading ? 'heading' : 'paragraph';
    if (list) {
      const kind = list === 'tasklist' ? '任务' : list === 'olist' ? '有序' : '无序';
      label = kind + (ctx.listDepth > 1 ? ' · ' + ctx.listDepth + '级' : '列表');
      icon = list === 'tasklist' ? 'task' : list;
    } else if (ctx.quote) {
      label = '引用';
      icon = 'quote';
    } else if (ctx.codeblock) {
      label = '代码块';
      icon = 'codeblock';
    }
    const block = byId('btn-block-format'), title = byId('block-format-label');
    if (title.textContent !== label) {
      title.textContent = label;
      block.querySelector('use').setAttribute('href','#i-' + icon);
      block.setAttribute('aria-label','正文格式与列表，当前' + label);
      block.classList.toggle('active',icon !== 'paragraph');
    }
    byId('btn-insert').classList.toggle('active',!!(ctx.table || ctx.mathblock || ctx.mathinline || ctx.image));
  };

  App.prototype.updateChrome = function () {
    const d = this.dom;
    if (!d.btnUndo) return;
    const history = this.editor?.isEditing() ? this.editor : this.doc;
    const pending = this.sourcePane?.active && this.sourcePane.pending;
    d.btnUndo.toggleAttribute('disabled',!pending && !history.canUndo());
    d.btnRedo.toggleAttribute('disabled',!!pending || !history.canRedo());
    d.btnSave.toggleAttribute('disabled',!!this._savePromise);
    attribute(d.btnSave,'title',this._savePromise ? '正在保存…' : (this.dirty ? '保存未保存的修改 (Ctrl+S)' : '保存 (Ctrl+S)'));
    attribute(d.btnSave,'aria-label',this.dirty ? '保存（有未保存修改）' : '保存');
    const sidebarOpen = !d.outline.classList.contains('hidden');
    const searching = this.finder?.isOpen();
    const replacing = searching && this.finder.isReplaceOpen();
    const states = [
      [d.btnSource, this.mode === 'source'],
      [d.btnFind, !!searching && !replacing],
      [d.btnReplace, !!replacing],
      [d.btnOutline, sidebarOpen],
      [d.btnSettings, !d.settings.classList.contains('hidden')],
      [byId('st-btn-sidebar'), sidebarOpen],
      [d.stSource, this.mode === 'source'],
      [byId('st-btn-focus'), !!this.settings.focusMode],
      [byId('st-btn-tw'), !!this.settings.typewriter],
      [byId('st-btn-tb'), this.settings.showToolbar !== false],
      [byId('st-btn-help'), !!(d.helpModal && !d.helpModal.classList.contains('hidden'))]
    ];
    for (const [button,active] of states) {
      if (button) toggle(button,active,true);
    }
    const next = this.mode === 'source' ? '返回实时模式' : '查看源码';
    for (const button of [d.btnSource,d.stSource]) {
      attribute(button,'title',next+' ('+commands.source.shortcut+')');
      attribute(button,'aria-label',next);
    }
    const theme = '主题：' + this.themeName(this.settings.theme);
    attribute(d.btnTheme,'aria-label',theme);
    attribute(d.btnTheme,'title',theme + ' · 点击选择 (Ctrl+Shift+L)');
    if (this.openMenu) this.positionMenu();
  };
})(typeof window !== 'undefined' ? window : globalThis);
