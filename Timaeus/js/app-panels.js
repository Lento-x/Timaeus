/* One return location for preferences, the guide and long notes, even when switching
   directly between them. Keep menu and dialog focus on the same contract. */
(function (global) {
  'use strict';

  const {App} = global.MF;
  const {byId} = App._internal;

  // Sidebar, settings and help expose the same tablist keyboard contract.
  function tabKeys(list) {
    list.addEventListener('keydown',e => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const vertical = list.getAttribute('aria-orientation') === 'vertical';
      const tabs = [...list.querySelectorAll('[role=tab]:not([hidden])')];
      let i = tabs.indexOf(e.target);
      if (i < 0) return;
      if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = tabs.length-1;
      else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) i = (i+tabs.length-1)%tabs.length;
      else if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) i = (i+1)%tabs.length;
      else return;
      e.preventDefault();
      tabs[i].focus();
      tabs[i].click();
    });
  }

  function cycleModalFocus(layer,e) {
    const controls = [...layer.querySelectorAll('button:enabled,input:enabled,select:enabled,summary,[tabindex="0"]')]
      .filter(el => el.tabIndex >= 0 && el.getClientRects().length && (el.type !== 'radio' || el.checked));
    if (document.activeElement === controls[e.shiftKey ? 0 : controls.length-1] ||
        !controls.includes(document.activeElement)) {
      e.preventDefault();
      controls[e.shiftKey ? controls.length-1 : 0]?.focus();
    }
  }

  function markTab(tab) {
    for (const button of tab.closest('[role=tablist]').querySelectorAll('[role=tab]')) {
      button.tabIndex = button === tab ? 0 : -1;
      button.ariaSelected = String(button === tab);
    }
  }
  App._internal.markTab = markTab;

  function bindLayer(app,layer) {
    layer.addEventListener('mousedown',e => { if (e.target === layer) e.preventDefault(); });
    layer.addEventListener('click',e => { if (e.target === layer) app.closePanel(layer); });
    layer.addEventListener('keydown',e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Tab') return cycleModalFocus(layer,e);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        app.closePanel(layer);
      }
    });
  }

  function bindPanel(app,layer,filter,update) {
    tabKeys(layer.querySelector('[role=tablist]'));
    layer.addEventListener('click',e => {
      const tab = e.target.closest('[role=tab]');
      if (tab) update(tab);
      if (e.target.closest('.panel-search .tb')) {
        filter.value = '';
        update();
        filter.focus();
      }
    });
    filter.addEventListener('input',() => update());
    layer.addEventListener('keydown',e => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing &&
          e.keyCode !== 229 && e.target !== filter) {
        e.preventDefault();
        filter.focus();
        filter.select();
      }
    });
  }

  App.prototype.bindPanels = function () {
    const {settings,helpModal,helpFilter,helpBody,outline} = this.dom;
    for (const layer of [settings,helpModal,this.dom.noteReader,this.dom.linkReader]) bindLayer(this,layer);
    tabKeys(outline.querySelector('[role=tablist]'));
    const list = settings.querySelector('[role=tablist]');
    // The CSS layout can change before a pending media/resize notification.
    // Read the displayed direction at the key as well as on resize, so the
    // first arrow after zoom uses the same row or column the reader sees.
    const orient = () => {
      const axis = global.getComputedStyle(list).flexDirection === 'row' ? 'horizontal' : 'vertical';
      if (list.getAttribute('aria-orientation') !== axis) list.setAttribute('aria-orientation',axis);
    };
    orient();
    global.matchMedia('(max-width:640px)').addEventListener('change',orient);
    list.addEventListener('focusin',orient);
    list.addEventListener('keydown',orient);
    for (const tab of helpModal.querySelectorAll('[role=tab]')) {
      tab.tabIndex = tab.ariaSelected === 'true' ? 0 : -1;
      tab.setAttribute('aria-controls',helpBody.id);
    }
    helpBody.addEventListener('focusin',e=>{
      if (!e.target.matches('.guide-source:focus-visible')) return;
      const range = document.createRange();
      range.selectNodeContents(e.target);
      const selection = global.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    bindPanel(this,helpModal,helpFilter,tab => {
      if (tab) markTab(tab);
      this.renderHelp();
    });
    bindPanel(this,settings,byId('settings-filter'),settingsSearch(settings));
    for (const button of settings.querySelectorAll('[data-guide]')) {
      button.addEventListener('click',()=>this.openHelp(button));
    }
    document.addEventListener('focusin',e => {
      const layer = this._panel?.layer;
      if (!layer || this._modalResolve || layer.contains(e.target)) return;
      this._panel.focus();
    });
  };

  function dismiss(panel) {
    panel.layer.classList.add('hidden');
    panel.layer.inert = false;
    panel.dispose?.();
  }

  App.prototype.openPanel = function (layer,focus,dispose) {
    if (!layer || this._modalResolve) return false;
    this.closeMenus(true);
    if (!layer.matches('.reading-layer') && this.finder?.isOpen()) this.closeFind();
    const previous = this._panel?.previous || this.modalFocus();
    if (this._panel) dismiss(this._panel);
    this._panel = {layer,previous,focus,dispose};
    byId('app').inert = true;
    layer.classList.remove('hidden');
    focus();
    this.updateChrome();
    return true;
  };
  App.prototype.closePanel = function (layer = this._panel?.layer) {
    if (!layer || this._panel?.layer !== layer) return false;
    const panel = this._panel;
    this._panel = null;
    dismiss(panel);
    if (panel.guideOrigin) {
      this._panel = panel.guideOrigin;
      this._panel.layer.classList.remove('hidden');
      panel.returnFocus.focus({preventScroll:true});
      this.updateChrome();
      return true;
    }
    byId('app').inert = false;
    this.updateChrome();
    this.restoreChromeFocus(panel.previous);
    this.hideReadingTip?.();
    return true;
  };
  App.prototype.isSettingsOpen = function () { return !!this._panel && this._panel.layer === this.dom.settings; };
  App.prototype.toggleSettings = function () {
    const layer = this.dom.settings;
    if (this.closeSettings()) return true;
    this.syncSettingsUI();
    return this.openPanel(layer,() => {
      layer.querySelector('[role=tab][aria-selected=true]').focus();
      layer.querySelector('.search-current')?.scrollIntoView({block:'nearest'});
    });
  };
  App.prototype.closeSettings = function () { return this.closePanel(this.dom.settings); };
  App.prototype.openHelp = function (button) {
    const origin = button?.dataset?.guide && this.isSettingsOpen() && this._panel;
    if (origin) {
      this.dom.helpFilter.value = '';
      markTab(this.dom.helpModal.querySelector('[data-help-cat="'+button.dataset.guide+'"]'));
    }
    this.renderHelp();
    const opened = this.openPanel(this.dom.helpModal,() => {
      this.dom.helpFilter.focus();
      this.dom.helpFilter.select();
    });
    if (opened && origin) Object.assign(this._panel,{guideOrigin:origin,returnFocus:button});
    return opened;
  };
  App.prototype.closeHelp = function () { return this.closePanel(this.dom.helpModal); };
  App.prototype.toggleHelp = function () { return this.closeHelp() || this.openHelp(); };

  // Search the actual labels and descriptions. Reveal each result in its
  // original group so neighbouring controls and dependencies stay visible.
  function settingsSearch(layer) {
    const filter = byId('settings-filter'), count = byId('settings-count'), next = byId('settings-next');
    const body = layer.querySelector('.settings-body');
    const entries = [...body.querySelectorAll('.settings-choice,.chk,.setting-row,button')];
    const panel = item => item.closest('[role=tabpanel]');
    let matches = [], index = 0;

    function reveal(tab) {
      markTab(tab);
      const id = tab.getAttribute('aria-controls');
      for (const section of body.children) section.hidden = section.id !== id;
      body.scrollTop = 0;
    }
    function keepVisible() {
      if (!layer.classList.contains('hidden'))
        matches[index]?.scrollIntoView({block:'nearest'});
    }
    global.addEventListener('resize',keepVisible);
    next.addEventListener('click',e => {
      show(index+(e.shiftKey ? -1 : 1));
      filter.focus();
    });
    function show(at) {
      if (!matches.length) return;
      index = (at+matches.length)%matches.length;
      const row = matches[index];
      for (const item of matches) item.classList.toggle('search-current',item === row);
      reveal(byId(panel(row).getAttribute('aria-labelledby')));
      keepVisible();
      count.textContent = (index+1)+' / '+matches.length;
    }
    filter.addEventListener('keydown',e => {
      if (e.isComposing || e.keyCode === 229 || !matches.length) return;
      if (e.key === 'ArrowUp') show(index-1);
      else if (e.key === 'ArrowDown') show(index+1);
      else if (e.key === 'Enter') {
        const row = matches[index];
        (row.matches('button') ? row : row.querySelector('input:enabled'))?.focus();
      } else return;
      e.preventDefault();
    });
    return function update(tab) {
      if (tab) {
        filter.value = '';
        reveal(tab);
        tab.focus();
      }
      for (const item of matches) item.classList.remove('search-hit','search-current');
      const query = filter.value.trim().toLowerCase();
      matches = query ? entries.filter(item => !item.closest('[hidden]:not([role=tabpanel]),.hidden') &&
        (item.textContent+' '+(item.dataset.search || '')).toLowerCase().includes(query)) : [];
      for (const item of matches) item.classList.add('search-hit');
      next.hidden = !query;
      next.disabled = matches.length < 2;
      count.textContent = query ? '无匹配' : '';
      show(0);
    };
  }

  App.prototype.bindDialog = function () {
    const layer = byId('modal');
    layer.addEventListener('mousedown',e => { if (e.target === layer) this.closeDialog('cancel'); });
    layer.addEventListener('keydown',e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Tab') return cycleModalFocus(layer,e);
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeDialog('cancel');
      } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && this._modalDefault) {
        e.preventDefault();
        this.closeDialog(this._modalDefault);
      }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
