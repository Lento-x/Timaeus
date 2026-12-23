'use strict';

// Keep the Windows caption buttons, resize borders, drag and snap targets.
// The renderer reserves their actual rectangle, including at fractional zoom.
function caption(color) {
  const [r,g,b] = color.slice(1).match(/../g).map(pair => parseInt(pair,16));
  const dark = r*299 + g*587 + b*114 < 145000;
  return { height:34, color, symbolColor:dark ? '#e6e9f0' : '#20242d' };
}

const commands = require('../js/commands');
const roleKeys = { cut:'Ctrl+X', copy:'Ctrl+C', paste:'Ctrl+V', selectAll:'Ctrl+A' };

function performRole(win, role) {
  const web = win.webContents;
  if (Object.hasOwn(roleKeys,role)) web[role]();
  else if (role === 'toggleDevTools') web.toggleDevTools();
  else return false;
  return true;
}

// The native application menu owns accelerators and the only action list.
// A displayed menu holds a snapshot: if the recent files or window order
// change, choosing an item must never target whatever replaced it at index i.
function createWindowMenus() {
  let serial = 0;
  const open = new WeakMap();

  function read(win, template, headingsOnly = false) {
    const items = new Map();
    function entry(item) {
      if (item.type === 'separator') return null;
      const key = item.submenu && item.label.match(/\(&([A-Z])\)$/)?.[1];
      const command = item.id && (commands.format[item.id] || commands[item.id]);
      const label = command?.label || (key ? item.label.slice(0,-4) : item.label).replaceAll('&&','&');
      if (item.submenu) return headingsOnly ? {label,key} : {label,key,children:item.submenu.map(entry)};
      const enabled = item.enabled !== false;
      const id = enabled ? ++serial : 0;
      if (id) items.set(id,item);
      const shortcut = command?.shortcut || roleKeys[item.role] ||
        item.accelerator?.replace('CmdOrCtrl','Ctrl').replace('Plus','+');
      return { id, label, shortcut, checked:item.checked, command:item.id };
    }
    const result = template.map(entry);
    if (!headingsOnly) open.set(win,items);
    return result;
  }

  function choose(win, id) {
    if (id === null) return open.delete(win);
    const item = open.get(win)?.get(id);
    if (!item || !win.isFocused() || win.webContents.isCrashed()) return false;
    open.delete(win);
    if (item.role) return performRole(win,item.role);
    item.click();
    return true;
  }

  return {read,choose,forget:win => open.delete(win)};
}

module.exports = { caption, createWindowMenus };
