/* Focus, navigation and dismissal for command surfaces. */
(function (global) {
  'use strict';
  const {MF} = global;
  const {App} = MF;
  const {byId} = App._internal;

  // Horizontal movement follows reading order. Vertical movement follows
  // rendered rows, including a short last row or a change of column count.
  function adjacentButton(items, current, key) {
    const index = items.indexOf(current);
    if (index < 0) return ['ArrowUp','ArrowLeft','End'].includes(key) ? items.at(-1) : items[0];
    if (key === 'Home') return items[0];
    if (key === 'End') return items.at(-1);
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const rows = Object.values(Object.groupBy(items, item => item.offsetTop));
      const row = rows.findIndex(line => line.includes(current));
      const column = rows[row].indexOf(current);
      const step = key === 'ArrowDown' ? 1 : -1;
      const next = rows[(row + step + rows.length) % rows.length];
      return next[Math.min(column, next.length - 1)];
    }
    const rtl = getComputedStyle(current).direction === 'rtl';
    const forward = (key === 'ArrowRight') !== rtl;
    return items[(index + (forward ? 1 : -1) + items.length) % items.length];
  }

  App._internal.adjacentButton = adjacentButton;

  Object.defineProperty(App.prototype,'openMenu',{get() { return this._menu?.menu.id || null; }});
  App.prototype.bindMenus = function () {
    var self = this;
    if (global.PF.windowMenu) this.bindWindowBar(global.PF.windowMenu);
    this.dom.ctxTableSection.insertAdjacentHTML('beforeend',MF.tableMenuButtons);
    for (const item of document.querySelectorAll('#toolbar .dropdown button,#ctx-menu button')) {
      if (item.hasAttribute('aria-pressed')) {
        item.setAttribute('role','menuitemcheckbox');
        item.setAttribute('aria-checked',item.getAttribute('aria-pressed'));
        item.removeAttribute('aria-pressed');
      } else if (!item.hasAttribute('role')) item.setAttribute('role','menuitem');
    }
    global.addEventListener('resize', function () {
      if (!self.openMenu) return;
      self.positionMenu();
      const active = document.activeElement;
      if (self._menu.menu.contains(active)) active.scrollIntoView({block:'nearest'});
    });
    global.addEventListener('keydown', function (e) {
      // A pointer can open a menu without taking focus from a live draft or CodeMirror.
      if (!e.defaultPrevented && self.openMenu && e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 &&
          !self.editor?.composing && !self.sourcePane?.composing) {
        e.preventDefault(); e.stopPropagation(); self.closeMenus(true);
      }
    }, true);
    document.addEventListener('keydown', function (e) {
      if (self._modalResolve || e.isComposing || e.keyCode === 229) return;
      var trigger = e.target.closest?.('#toolbar [aria-haspopup="menu"]');
      if (trigger && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); self.toggleMenu(trigger.getAttribute('aria-controls'), true); return;
      }
      const menu = e.target.closest?.('.dropdown,#ctx-menu');
      if (!menu) return;
      if (e.key === 'Tab') return self.closeMenus(true);
      if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key) &&
          !((menu.id === 'theme-menu' || menu === self.dom.ctxMenu) && ['ArrowLeft','ArrowRight'].includes(e.key))) return;
      const items = Array.from(menu.querySelectorAll('button:enabled')).filter(b => b.getClientRects().length);
      e.preventDefault();
      adjacentButton(items,document.activeElement,e.key)?.focus();
    });
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('#toolbar [aria-haspopup="menu"]:not([data-act])');
      if (trigger) { e.preventDefault(); self.toggleMenu(trigger.getAttribute('aria-controls'), !e.detail); return; }
      var theme = e.target.closest('#theme-menu [data-theme-value]');
      if (theme) {
        if (self.setTheme(theme.getAttribute('data-theme-value'))) {
          self.closeMenus(true);
          self.toast('主题：' + self.themeName(self.settings.theme));
        }
        return;
      }
      if (e.target.closest('#toolbar [data-act="theme"],#toolbar [data-act="export"],[popovertarget]')) return;
      if (!e.target.closest('.dropdown')) self.closeMenus();
    });
  };
  App.prototype.toggleMenu = function (id, focus) {
    var menu = byId(id);
    if (!menu || this._modalResolve) return;
    var isTheme = id === 'theme-menu';
    var opening = menu.classList.contains('hidden');
    this.closeMenus(isTheme && !opening);
    if (!opening) return;
    this.closePanel();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    this.showMenu(menu,{focus});
  };
  App.prototype.showMenu = function (menu,{focus,context,trigger,onClose}) {
    if (!context && !trigger) trigger = document.querySelector('#toolbar [aria-controls="' + menu.id + '"]');
    // A pointer-opened list of toolbar commands doesn't take focus. All
    // other menus remember the actual owner and give it back on dismissal.
    focus = focus || document.activeElement === trigger;
    const previous = focus || context ? this.chromeFocus() : null;
    this._menu = {menu,trigger,previous,context,onClose};
    trigger?.setAttribute('aria-expanded','true');
    menu.classList.remove('hidden');
    menu.scrollTop = 0;
    this.positionMenu();
    if (context) (focus ? menu.querySelector('button') : menu).focus({preventScroll:true});
    else {
      const active = menu.querySelector('.active:enabled');
      if (focus) (active || menu.querySelector('button:enabled') || menu).focus({preventScroll:true});
      if (menu.id === 'theme-menu') active?.scrollIntoView({block:'nearest'});
    }
    return this._menu;
  };
  App.prototype.closeMenus = function (restoreFocus) {
    if (this.dom.statsPopover?.matches(':popover-open')) this.dom.statsPopover.hidePopover();
    if (!this._menu) return;
    const session = this._menu, active = document.activeElement;
    const {menu,trigger,previous} = session;
    this._menu = null;
    menu.classList.add('hidden');
    trigger?.setAttribute('aria-expanded','false');
    // Don't pull focus back from an edit, dialog or outside click.
    if (menu.contains(active) || previous && (restoreFocus || active === document.body)) {
      const target = previous || {el:trigger};
      if (target.el === trigger && !trigger?.getClientRects().length) target.el = byId('btn-tools');
      this.restoreChromeFocus(target);
    }
    session.onClose?.();
  };
  App.prototype.positionMenu = function () {
    const {menu,context,trigger:opener} = this._menu;
    if (context) {
      const {x,y} = context;
      menu.style.left = Math.max(8,Math.min(x,global.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8,Math.min(y,global.innerHeight - menu.offsetHeight - 8)) + 'px';
      return;
    }
    const trigger = opener?.getClientRects().length ? opener : byId('btn-tools');
    const anchor = trigger.getClientRects().length ? trigger.getBoundingClientRect() : null;
    const margin = 10, gap = 4, width = menu.offsetWidth;
    const left = !anchor ? (global.innerWidth - width) / 2 :
      trigger.closest('.tb-view') ? anchor.right - width : anchor.left;
    var top = anchor ? Math.min(anchor.bottom + gap, global.innerHeight - margin) : margin;
    var below = global.innerHeight - top - margin;
    var above = anchor ? anchor.top - gap - margin : 0;
    var openAbove = menu.scrollHeight > below && above > below;
    menu.style.maxHeight = Math.max(0, Math.min(540, openAbove ? above : below)) + 'px';
    if (openAbove) top = anchor.top - gap - menu.offsetHeight;
    menu.style.left = Math.round(Math.max(margin, Math.min(left, global.innerWidth - width - margin))) + 'px';
    menu.style.top = Math.round(top) + 'px';
  };
})(typeof window !== 'undefined' ? window : globalThis);
