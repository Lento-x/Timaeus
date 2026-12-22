/* Native menus and the renderer describe the same keys. The renderer owns
   focus, IME guards, changing labels and the actual operation. */
(function (global) {
  'use strict';

  function command(label, key, modifier = 'Ctrl') {
    const alt = modifier === 'Alt';
    const keys = Object.freeze([modifier, key === 'ArrowLeft' ? '←' : key]);
    return Object.freeze({
      label, keys, shortcut:keys.join('+'),
      aria:(alt ? 'Alt+' : 'Control+') + key,
      // Alt+Left is local to the reading surface. Don't intercept it in
      // a text field, a dialog or another window with a native accelerator.
      accelerator:alt ? undefined : 'CmdOrCtrl+' + key,
      matches(e) {
        const ctrl = e.ctrlKey || e.metaKey;
        const exact = alt ? e.altKey && !ctrl : ctrl && !e.altKey;
        return !!exact && !e.shiftKey && (e.key || '').toLowerCase() === key.toLowerCase();
      }
    });
  }

  const commands = Object.freeze({
    find:command('查找','F'),
    replace:command('查找与替换','H'),
    source:command('切换源码模式','/'),
    back:command('返回原处','ArrowLeft','Alt')
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = commands;
  else global.MF.commands = commands;
})(typeof window !== 'undefined' ? window : globalThis);
