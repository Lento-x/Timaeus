/* Exact names only. A library filter cannot expand a filesystem boundary. */
'use strict';

const defaults = Object.freeze(['node_modules','dist','build','release','target','__pycache__']);

function names(text) {
  if (typeof text!=='string' || text.length>2048) throw new Error('排除名单过长。');
  const unique = new Map();
  for (const part of text.split(/[,，、\r\n]/)) {
    const name = part.trim();
    if (!name) continue;
    if (name==='.' || name==='..' || /[\\/:*?"<>|\x00-\x1f]/.test(name))
      throw new Error('请填写文件或文件夹的名称，不含路径或通配符。');
    unique.set(name.toLowerCase(),name);
  }
  return [...unique.values()];
}

function matcher(exclusions=defaults) {
  const ignored = new Set(exclusions.map(n=>n.toLowerCase()));
  return name => name.startsWith('.') || name.startsWith('~$') || /\.assets$/i.test(name) || ignored.has(name.toLowerCase());
}

module.exports = {defaults,names,matcher};
