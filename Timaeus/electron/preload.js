/* Timaeus - preload: the only bridge between renderer and Node/Electron. */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Keep the native background visible until the first renderer theme is ready.
let revealPage = () => {};
function hidePageUntilThemed() {
  const root = document.documentElement;
  if (!root) return false;
  root.style.opacity = '0';
  const fallback = setTimeout(() => revealPage(), 4000);
  revealPage = () => {
    clearTimeout(fallback);
    root.style.removeProperty('opacity');
    revealPage = () => {};
  };
  return true;
}
if (!hidePageUntilThemed()) {
  const observer = new MutationObserver(() => { if (hidePageUntilThemed()) observer.disconnect(); });
  observer.observe(document, { childList: true });
}

const desktop = require('./desktop-ipc').createRendererIPC(ipcRenderer);
function subscribe(channel, callback) {
  const handler = (_event, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('markflow', {
  isElectron: true,
  windowMenu: process.argv.includes('--timaeus-window-bar') ? {
    read: (headings = false) => ipcRenderer.invoke('win:menu', headings),
    choose: id => ipcRenderer.invoke('win:chooseMenu', id)
  } : null,
  open: (defaultPath, opts) => ipcRenderer.invoke('doc:open', opts ? Object.assign({ defaultPath }, opts) : defaultPath),
  documentDiagnostics: () => ipcRenderer.invoke('doc:diagnostics'),
  read: (p, options) => ipcRenderer.invoke('doc:read', options?.preview ? { path:p, preview:true } : { path:p, opening:true }),
  save: (p, text, expectedMtime, force, options) => desktop.submit('doc:save', { ...options, path: p, text, expectedMtime, force }),
  saveAs: (defaultName, text, defaultPath, options) => desktop.submit('doc:saveAs', { ...options, defaultName, text, defaultPath }),
  export: (defaultName, text, filters, base, report) => ipcRenderer.invoke('doc:export', { defaultName, text, filters, base, report }),
  print: (html, title, report) => ipcRenderer.invoke('doc:print', { html, title, report }),
  pdf: (html, title, defaultName, report) => ipcRenderer.invoke('doc:pdf', { html, title, defaultName, report }),
  stat: (p) => ipcRenderer.invoke('doc:stat', p),
  recent: () => ipcRenderer.invoke('recent:get'),
  clearRecent: () => ipcRenderer.invoke('recent:clear'),
  removeRecent: path => ipcRenderer.invoke('recent:remove', path),
  onRecentUpdated: cb => subscribe('recent:updated', cb),
  setTitle: (t) => ipcRenderer.invoke('win:title', t),
  paste: () => ipcRenderer.invoke('win:paste'),
  readClipboardText: () => ipcRenderer.invoke('clipboard:readText'),
  setWindowFile: (info) => ipcRenderer.invoke('win:setFile', info),
  setThemeBg: (color) => { revealPage(); return ipcRenderer.invoke('win:themeBg', color); },
  loadSettingsSync: () => ipcRenderer.sendSync('settings:getSync'),
  patchSettings: patch => ipcRenderer.invoke('settings:patch', patch),
  onSettingsUpdated: cb => subscribe('settings:updated', cb),
  notes: data => ipcRenderer.invoke('notes:request', data),
  onNotes: cb => subscribe('notes:updated', cb),
  onNoteRoute: cb => subscribe('notes:route', cb),
  onMenu: cb => subscribe('menu:action', cb),
  registerDesktop: desktop.register,
  focusWindowByFile: (p) => ipcRenderer.invoke('win:focusFile', p),
  newWindow: (opts) => ipcRenderer.invoke('win:new', opts),
  openInWindows: (paths, forceNewWindow) => ipcRenderer.invoke('win:openPaths', { paths, forceNewWindow: !!forceNewWindow }),
  closeWindow: () => ipcRenderer.invoke('win:close'),
  windowCount: () => ipcRenderer.invoke('win:count'),
  info: () => ipcRenderer.invoke('app:info'),
  openExternal: (u) => ipcRenderer.invoke('shell:open', u),
  revealInFolder: (p) => ipcRenderer.invoke('shell:reveal', p),
  openFolder: (defaultPath) => ipcRenderer.invoke('folder:open', defaultPath),
  listFolder: (dirPath) => ipcRenderer.invoke('folder:list', dirPath),
  recoveryLimits: require('./recovery').limits,
  recovery: (op, data) => ipcRenderer.invoke('draft:request', { op, data }),
  saveImage: (docPath, dataBase64, ext) => ipcRenderer.invoke('doc:saveImage', { docPath, dataBase64, ext }),
  pickImage: (docPath) => ipcRenderer.invoke('doc:pickImage', docPath),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } }
});
