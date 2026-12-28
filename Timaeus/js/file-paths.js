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

  const paths = {slash,native,windowsName,key,localPath,inside};
  if (typeof module !== 'undefined' && module.exports) module.exports = paths;
  else global.MF.filePaths = paths;
})(typeof window !== 'undefined' ? window : globalThis);
