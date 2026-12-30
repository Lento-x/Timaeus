/* Image data is never an HTML fragment. Keep the existing raster policy
 * separate from the narrower SVG permission for Markdown image sources. */
(function (global) {
  'use strict';
  const raster = 'png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\\.microsoft\\.icon|tiff?';
  const rasterData = new RegExp('^data:image/(?:'+raster+')(?:;[^,]*)?,','i');
  const header = new RegExp('^data:image/('+raster+'|svg\\+xml)(?:;charset=utf-?8)?;base64,','i');
  const labels = {jpg:'JPEG',tif:'TIFF','x-icon':'ICO','vnd.microsoft.icon':'ICO','svg+xml':'SVG'};

  function base64Info(url) {
    const match = header.exec(url);
    if (!match) return null;
    const type = match[1].toLowerCase(), start = match[0].length;
    const padding = url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0;
    const digits = url.length-start-padding;
    // Never decode untrusted XML into the editor. Check only the transport
    // here, leaving image decoding to <img>. Allow omitted Base64 padding.
    if (type === 'svg+xml' && (!digits || digits%4 === 1 || (padding && (digits+padding)%4) ||
        /[^A-Za-z0-9+/]/.test(url.slice(start,start+digits)))) return null;
    return {mime:labels[type] || type.toUpperCase(),dataBytes:Math.floor(digits*3/4)};
  }

  const formats = {
    base64Info,
    isRasterData: url => rasterData.test(url),
    isSvgData: url => /^data:image\/svg\+/i.test(url) && base64Info(url)?.mime === 'SVG'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = formats;
  else global.MF.imageFormats = formats;
})(typeof window !== 'undefined' ? window : globalThis);
