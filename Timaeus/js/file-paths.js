/* A path is an address. Full Unicode lowercasing is useful for search but
 * can merge distinct entries on Windows (e.g. K.md and K.md). Keep the
 * original spelling beyond ASCII unless the file system confirms an alias. */
(function (global) {
  'use strict';
  const slash = p => p.replace(/\\/g,'/');
  const native = p => /^[a-z]:\//i.test(p) ? p.replace(/\//g,'\\') : p;
  const windowsName = name => name.replace(/[A-Z]+/g,part=>part.toLowerCase());
  const key = p => /^[a-z]:[\\/]/i.test(p) ? windowsName(slash(p)) : p;

  // Only already resolved local paths participate in library membership.
  function localPath(path) {
    if (typeof path!=='string') return false;
    const file = slash(path);
    return /^(?:[a-z]:)?\//i.test(file) && !/\/\/|\/\.\.?(?:\/|$)|[\x00-\x1f]/.test(file);
  }
  function inside(root,file) {
    return localPath(root) && localPath(file) &&
      key(file).startsWith(key(root).replace(/\/$/,'')+'/');
  }

  // The caller supplies the document being written and its destination
  // (a file or folder). Split before encoding so a real '../' is never
  // confused with punctuation in a name. An empty list means this folder.
  function relativeParts(from,to) {
    if (!localPath(from) || !localPath(to)) return null;
    const a = key(from).split('/'), b = key(to).replace(/\/$/,'').split('/');
    if (a[0]!==b[0]) return null;
    a.pop();
    let common = 1;
    while (common<a.length && common<b.length && a[common]===b[common]) common++;
    const tail = slash(to).replace(/\/$/,'').split('/').slice(common);
    return Array(a.length-common).fill('..').concat(tail);
  }

  const paths = {slash,native,windowsName,key,localPath,inside,relativeParts};
  if (typeof module !== 'undefined' && module.exports) module.exports = paths;
  else global.MF.filePaths = paths;
})(typeof window !== 'undefined' ? window : globalThis);
