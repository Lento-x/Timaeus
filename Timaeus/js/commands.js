/* Native menus and the renderer describe the same keys. The renderer owns
   focus, IME guards, changing labels and the actual operation. */
(function (global) {
  'use strict';

  // Compare the whole chord. In particular Ctrl+Alt can be a character
  // key on Windows. Shift also changes the printed key (e.g. 5 becomes %).
  function command(label, chord, code, alsoKey = false) {
    const keys = chord.split('+'), key = keys.at(-1).toLowerCase();
    const ctrl = keys.includes('Ctrl'), alt = keys.includes('Alt'), shift = keys.includes('Shift');
    const shortcut = chord.replace('ArrowLeft','←');
    return Object.freeze({
      label, shortcut, keys:Object.freeze(shortcut.split('+')),
      aria:chord.replace(/^Ctrl\+/,'Control+'),
      // Alt+Left stays local to the reading surface.
      accelerator:key === 'arrowleft' ? undefined : chord.replace(/^Ctrl\+/,'CmdOrCtrl+'),
      matches(e) {
        if (!!(e.ctrlKey || e.metaKey) !== ctrl || !!e.altKey !== alt || !!e.shiftKey !== shift) return false;
        // Physical shortcuts stay unambiguous on other keyboard layouts.
        // Indent and comment also accept the bracket or slash on the printed key.
        if (code && e.code) {
          if (e.code === code) return true;
          if (!alsoKey) return false;
        }
        return (e.key || '').toLowerCase() === key;
      }
    });
  }

  const format = {
    paragraph:command('普通段落','Ctrl+Shift+0','Digit0'),
    list:command('无序列表','Ctrl+Shift+]','BracketRight'),
    olist:command('有序列表','Ctrl+Shift+[','BracketLeft'),
    tasklist:command('任务列表','Ctrl+Shift+X','KeyX'),
    indent:command('增加缩进（子列表）','Ctrl+]','BracketRight',true),
    outdent:command('减少缩进（升级列表）','Ctrl+[','BracketLeft',true),
    quote:command('引用','Ctrl+Shift+Q','KeyQ'),
    codeblock:command('代码块','Ctrl+Shift+K','KeyK'),
    table:command('表格','Ctrl+T','KeyT'),
    mathblock:command('数学公式块','Ctrl+Shift+M','KeyM'),
    hr:command('水平分隔线','Ctrl+Shift+-','Minus'),
    comment:command('HTML 注释','Ctrl+Alt+/','Slash',true),
    bold:command('加粗','Ctrl+B'),
    italic:command('斜体','Ctrl+I'),
    underline:command('下划线','Ctrl+U'),
    strike:command('删除线','Alt+Shift+5','Digit5'),
    code:command('行内代码','Ctrl+Shift+`','Backquote'),
    mark:command('高亮','Ctrl+Shift+H','KeyH'),
    mathinline:command('行内公式','Ctrl+Shift+E','KeyE'),
    link:command('超链接','Ctrl+K'),
    footnote:command('脚注引用','Ctrl+Shift+F'),
    image:command('图片','Ctrl+Shift+I','KeyI')
  };
  for (let i = 1; i <= 6; i++) {
    format['h'+i] = command('一二三四五六'[i-1]+'级标题','Ctrl+'+i,'Digit'+i);
  }
  const commands = Object.freeze({
    find:command('查找','Ctrl+F'),
    replace:command('查找与替换','Ctrl+H'),
    source:command('切换源码模式','Ctrl+/'),
    blockSource:command('编辑此区块源码','F2'),
    back:command('返回原处','Alt+ArrowLeft'),
    format:Object.freeze(format),
    isFormat:action => Object.hasOwn(format,action)
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = commands;
  else global.MF.commands = commands;
})(typeof window !== 'undefined' ? window : globalThis);
