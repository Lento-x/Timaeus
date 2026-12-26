// Sandboxed print pages get no document or filesystem bridge.
'use strict';
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', async () => {
  // Chromium would otherwise resolve a local link against the temporary
  // print file and embed that private path in the PDF. Keep its label.
  for (const link of document.querySelectorAll('a,area')) {
    for (const name of ['href','xlink:href']) {
      const value = link.getAttribute(name)?.trim();
      if (value == null) continue;
      if (value.startsWith('#')) {
        let id = value.slice(1);
        try { id = decodeURIComponent(id); } catch (_) {}
        if (id && (document.getElementById(id) || document.getElementsByName(id).length)) continue;
      }
      try {
        const url = new URL(value,document.baseURI);
        if (url.protocol !== 'file:' && !/^[a-z]:$/i.test(url.protocol)) continue;
      } catch (_) {}
      link.removeAttribute(name);
    }
  }
  const images = Array.from(document.images);
  for (const image of images) image.loading = 'eager';
  await Promise.allSettled(images.map(image => image.decode()));
  await document.fonts.ready;
  ipcRenderer.send('print:ready',images.filter(image => !image.naturalWidth).length);
}, { once: true });
