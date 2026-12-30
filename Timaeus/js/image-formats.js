/* Image data is never an HTML fragment. Keep the existing raster policy
 * separate from the narrower SVG permission for Markdown image sources. */
(function (global) {
  'use strict';
  // File suffix -> MIME subtypes. Write the first spelling, read all.
  const types = {
    png:['png'],jpg:['jpeg','jpg'],gif:['gif'],bmp:['bmp'],webp:['webp'],avif:['avif'],
    svg:['svg+xml'],tiff:['tiff','tif'],ico:['x-icon','vnd.microsoft.icon']
  };
  const byType = new Map();
  for (const [ext,names] of Object.entries(types)) {
    for (const name of names) byType.set(name,ext);
  }
  // Keep existing .jpeg asset names valid. Never use an unchecked IPC
  // value as a suffix, even when an earlier renderer supplied a subtype.
  const extensions = [...Object.keys(types),'jpeg'];
  // The native picker offers the formats already supported there. Retain
  // other existing assets for paste, undo, Save As and portable export.
  const pickerExtensions = extensions.filter(ext => ext !== 'tiff' && ext !== 'ico');
  // A matching name alone never grants access to an image on disk.
  const assetNames = new RegExp('\\.assets/(timaeus-([a-f0-9]{64})\\.(?:'+extensions.join('|')+'))','g');
  const managedImage = new RegExp('^(?:\\./)?'+assetNames.source+'(?:[?#].*)?$');

  function assetExtension(value) {
    const ext = typeof value === 'string' ? value.toLowerCase() : '';
    if (ext === 'svg+xml' || ext === 'svgxml') return 'svg';
    return extensions.includes(ext) ? ext : '';
  }

  function fileExtension(file) {
    const type = (file.type || '').split(';',1)[0].trim().toLowerCase();
    if (type.startsWith('image/')) {
      const subtype = type.slice(6);
      return byType.get(subtype) || assetExtension(subtype);
    }
    // Some Windows registrations report a generic XML type or no type.
    const ext = /\.([a-z0-9]+)$/i.exec(file.name || '')?.[1]?.toLowerCase();
    if (ext === 'svg' && (type === 'text/xml' || type === 'application/xml')) return 'svg';
    return (!type || type === 'application/octet-stream') && extensions.includes(ext) ? ext : '';
  }

  function dataPrefix(extension) {
    const ext = assetExtension(extension);
    const subtype = types[ext === 'jpeg' ? 'jpg' : ext]?.[0];
    return subtype ? 'data:image/'+subtype+';base64,' : '';
  }

  function isRasterData(url) {
    const match = /^data:image\/([a-z0-9.+-]{1,40})(?:;[^,]*)?,/i.exec(url);
    const ext = match && byType.get(match[1].toLowerCase());
    return !!ext && ext !== 'svg';
  }

  // Highlighting can find a header anywhere in a line. A destination
  // must start with it, including when displayed as a reference card.
  const base64Prefix = /data:image\/([a-z0-9.+-]{1,40})(?:;charset=utf-?8)?;base64,/i;
  const header = new RegExp('^'+base64Prefix.source,'i');
  function base64Info(url) {
    const match = header.exec(url);
    const ext = match && byType.get(match[1].toLowerCase());
    if (!ext) return null;
    const start = match[0].length;
    const padding = url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0;
    const digits = url.length-start-padding;
    // Never decode untrusted XML into the editor. Check only the transport
    // here, leaving image decoding to <img>. Allow omitted Base64 padding.
    if (ext === 'svg' && (!digits || digits%4 === 1 || (padding && (digits+padding)%4) ||
        /[^A-Za-z0-9+/]/.test(url.slice(start,start+digits)))) return null;
    return {ext,mime:ext === 'jpg' ? 'JPEG' : ext.toUpperCase(),dataBytes:Math.floor(digits*3/4)};
  }

  const formats = {
    pickerExtensions,assetNames,managedImage,assetExtension,fileExtension,
    dataPrefix,base64Prefix,base64Info,isRasterData,
    isSvgData: url => /^data:image\/svg\+/i.test(url) && base64Info(url)?.ext === 'svg'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = formats;
  else (global.MF ||= {}).imageFormats = formats;
})(typeof window !== 'undefined' ? window : globalThis);
