// Sandboxed print pages get no document or filesystem bridge.
'use strict';
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', async () => {
  const images = Array.from(document.images);
  for (const image of images) image.loading = 'eager';
  await Promise.allSettled(images.map(image => image.decode()));
  await document.fonts.ready;
  ipcRenderer.send('print:ready',images.filter(image => !image.naturalWidth).length);
}, { once: true });
