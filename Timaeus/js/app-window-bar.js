/* Windows paints the caption controls. Timaeus lays out the manuscript
   name and presents the same command tree as the native application menu. */
(function (global) {
  'use strict';
  const {App,commands} = global.MF;
  const {byId} = App._internal;

  function button(label,role='menuitem') {
    const el = document.createElement('button');
    el.type = 'button';
    el.tabIndex = -1;
    el.setAttribute('role',role);
    const text = document.createElement('span');
    text.textContent = label;
    el.append(text);
    return el;
  }

  function option(item,app) {
    if (!item) {
      const divider = document.createElement('div');
      divider.className = 'menu-divider';
      divider.setAttribute('role','separator');
      return divider;
    }
    const format = commands.isFormat(item.command);
    const checked = format ? app.formatContext[item.command] : item.checked;
    const btn = button(item.label,checked == null ? 'menuitem' : 'menuitemcheckbox');
    btn.className = 'menu-item';
    if (checked != null) btn.setAttribute('aria-checked',String(checked));
    if (item.children) {
      btn.setAttribute('aria-haspopup','menu');
      const icon = byId('btn-block-format').querySelector('.caret').cloneNode(true);
      btn.append(icon);
    } else {
      btn.disabled = !item.id;
      if (item.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.textContent = item.shortcut.replace(/\+(?=.)/g,' ');
        btn.append(kbd);
      }
    }
    if (format) app.syncFormat(item.command,[btn]);
    return btn;
  }

  App.prototype.bindWindowBar = function (bridge) {
    const app = this, nav = byId('window-menus'), menu = byId('window-menu');
    const compact = button('菜单');
    const open = () => app._menu?.menu === menu;
    const blocked = () => app._modalResolve || app._panel || app.editor?.composing || app.sourcePane?.composing;
    byId('window-bar').classList.remove('hidden');

    function add(label,key,el=button(label)) {
      el.dataset.key = key;
      el.setAttribute('aria-haspopup','menu');
      el.setAttribute('aria-controls',menu.id);
      el.setAttribute('aria-expanded','false');
      if (key) el.setAttribute('aria-keyshortcuts','Alt+'+key);
      nav.append(el);
    }
    add('菜单','',compact);
    bridge.read(true).then(groups => {
      if (Array.isArray(groups)) for (const group of groups) add(group.label,group.key);
    });

    // Exchange the contents of one popup. Preserve the same return focus
    // and the same native snapshot when crossing the menu bar or drilling
    // into recent files. No action is looked up by the text of a filename.
    function draw(state,focus,backTo) {
      const panel = state.path.at(-1);
      menu.setAttribute('aria-label',panel.label);
      const nodes = [];
      if (state.path.length > 1) {
        const back = button('‹  '+state.path.at(-2).label);
        back.className = 'menu-item';
        back.onclick = () => up(state);
        nodes.push(back,option(null));
      }
      let target;
      for (const item of panel.children) {
        const btn = option(item,app);
        nodes.push(btn);
        if (!item) continue;
        if (item === backTo || !target && !btn.disabled) target = btn;
        btn.onclick = () => {
          if (state !== app._menu || blocked()) return;
          if (item.children) {
            state.path.push(item);
            return draw(state,true);
          }
          state.choice = item.id;
          app.closeMenus(true);
        };
      }
      menu.replaceChildren(...nodes);
      menu.scrollTop = 0;
      app.positionMenu();
      (focus ? target || menu : menu).focus({preventScroll:true});
      if (focus) target?.scrollIntoView({block:'nearest'});
    }

    function up(state) {
      if (state.path.length <= 1) return false;
      const child = state.path.pop();
      draw(state,true,child);
      return true;
    }

    function select(state,key,focus) {
      const group = state.groups.find(g => g.key === key);
      const trigger = compact.offsetWidth ? compact :
        [...nav.children].find(el => el.dataset.key === key) || nav.children[1];
      if (!trigger) return app.closeMenus(true);
      if (trigger !== state.trigger) {
        state.trigger.setAttribute('aria-expanded','false');
        state.trigger = trigger;
        trigger.setAttribute('aria-expanded','true');
      }
      state.path = [{label:'菜单',children:state.groups}];
      if (group && trigger === compact) state.path.push(group);
      else if (trigger !== compact) state.path = [group || state.groups[0]];
      draw(state,focus);
    }

    async function show(trigger,focus) {
      if (blocked() || !trigger) return;
      if (open() && app._menu.groups.length) return select(app._menu,trigger.dataset.key,focus);
      app.closeMenus(true);
      const state = app.showMenu(menu,{
        focus:true, trigger:trigger.offsetWidth ? trigger : compact,
        onClose() {
          menu.replaceChildren();
          bridge.choose(state.choice ?? null).then(ok => {
            if (state.choice && ok !== true) app.toast('窗口或菜单已变化，请重新选择。');
          });
        }
      });
      state.groups = [];
      state.path = [];
      const groups = await bridge.read();
      if (app._menu !== state) return;
      if (!Array.isArray(groups) || !groups.length) return app.closeMenus(true);
      state.groups = groups;
      select(state,trigger.dataset.key,focus);
    }

    menu.addEventListener('click',e => e.stopPropagation());
    nav.addEventListener('click',e => {
      const trigger = e.target.closest('button');
      if (!trigger) return;
      e.stopPropagation();
      if (open() && trigger === app._menu.trigger) app.closeMenus(true);
      else show(trigger,!e.detail);
    });
    nav.addEventListener('pointerover',e => {
      const trigger = e.target.closest('button');
      if (open() && trigger && trigger !== app._menu.trigger && app._menu.groups.length)
        select(app._menu,trigger.dataset.key,false);
    });
    global.addEventListener('blur',() => { alt = false; if (open()) app.closeMenus(true); });
    global.addEventListener('resize',() => {
      if (open() && !app._menu.trigger.offsetWidth) app.closeMenus(true);
    });

    function toggle() {
      if (open()) app.closeMenus(true);
      else show(compact.offsetWidth ? compact : nav.children[1],true);
    }
    let alt = false;
    global.addEventListener('keyup',e => {
      if (alt && e.key === 'Alt' && !blocked() && !e.isComposing) toggle();
      alt = false;
    },true);
    global.addEventListener('keydown',e => {
      alt = false;
      if (blocked() || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'Alt') { alt = !e.repeat; return; }
      const key = e.key.toUpperCase();
      const access = e.altKey && [...nav.children].find(el => el.dataset.key === key);
      let act;
      if (access) act = () => show(access,true);
      else if (e.altKey) return;
      else if (key === 'F10') act = toggle;
      else if (open() && app._menu.path.length) {
        const state = app._menu;
        if ((key === 'ESCAPE' || key === 'ARROWLEFT') && state.path.length > 1)
          act = () => up(state);
        else if (key === 'ARROWRIGHT' && e.target.hasAttribute?.('aria-haspopup'))
          act = () => e.target.click();
        else if ((key === 'ARROWLEFT' || key === 'ARROWRIGHT') && state.trigger !== compact) {
          const i = state.groups.indexOf(state.path[0]), n = state.groups.length;
          act = () => select(state,state.groups[(i+n+(key === 'ARROWRIGHT' ? 1 : -1))%n].key,true);
        }
      }
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      act();
    },true);
  };
})(typeof window !== 'undefined' ? window : globalThis);
