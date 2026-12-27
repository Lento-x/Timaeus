/* Document IPC owns window-bound targets and transient, content-free diagnostics. */
'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { MAX_STRING_LENGTH } = require('node:buffer').constants;
const { isTextEncoding } = require('./text-codec');
const MD_FILTERS = [
  { name: 'Markdown 文档', extensions: ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'txt'] },
  { name: '所有文件', extensions: ['*'] }
];

// A restored copy has no path. Its encoding belongs to the snapshot,
// never to a possibly newer file on disk. EOLs are in the text itself.
function recoveryFormat(format) {
  if (!format) return;
  const {encoding,bom,lossy} = format;
  if (!isTextEncoding(encoding) || typeof bom!=='boolean' ||
      typeof lossy!=='boolean' || (encoding!=='utf8' && !bom)) return;
  return {encoding,bom,lossy};
}

function registerDocumentIPC({ recovery, recoveryEnabled, images, handle, senderWin, dialog, windowManager, store, addRecent, onSaved, onReady }) {
  const { readDoc, writeDestination, pathKey } = store;
  const grants = new WeakMap();
  function documentRequest(event, writing = false) {
    const sender = event.sender;
    const owner = senderWin(event);
    if (!owner) return null;
    const frame = sender.mainFrame;
    const epoch = windowManager.rendererEpoch(owner);
    let state = grants.get(sender);
    if (!state || state.epoch !== epoch || state.frame !== frame) {
      if (state && recovery) recovery(state, 'release');
      state = { epoch, frame, targets: new Map(), imageOrigins: new Map() };
      grants.set(sender, state);
    }
    // Typing changes a revision. Opening another manuscript (even the same
    // path again) changes the document and ends its outstanding permission.
    const id = state.documentId;
    const valid = () => !owner.isDestroyed() && !sender.isDestroyed() && !sender.isCrashed() &&
      sender.mainFrame === frame && windowManager.rendererEpoch(owner) === epoch &&
      (!writing || id === state.documentId);
    return {
      owner, valid, session: state,
      approve(file, purpose = 'write', text) {
        if (!valid()) return;
        const key = pathKey(file);
        state.targets.delete(key);
        state.targets.set(key, {purpose,names:images?.originalNames?.(text)});
        // Pending reads and cancelled copy dialogs must not grow without bound.
        if (state.targets.size > 8) state.targets.delete(state.targets.keys().next().value);
      },
      activate(file,documentId,restoreTicket) {
        const key = file && pathKey(file);
        const {purpose,names} = state.targets.get(key) || {};
        if (purpose === 'retry') return;
        if (documentId !== state.documentId || (names && state.active !== key)) {
          const restore = state.restore;
          state.restore = null;
          state.documentId = documentId;
          state.windowNotice = null;
          state.imageOrigins = new Map();
          if (names) for (const name of names) state.imageOrigins.set(name,file);
          // A recovery copy starts untitled. Only its actual installation
          // can retain the image names for undo after a later Save As.
          if (!key && restore && restore.ticket === restoreTicket) {
            // null denotes verified cache bytes. Keep an unavailable
            // image eligible for repair but never give its URL to Undo.
            for (const name of restore.names) state.imageOrigins.set(name,restore.unavailable.has(name) ? undefined : null);
          }
        }
        if (state.active === key) return;
        state.active = purpose ? key : null;
        if (purpose || !key) state.targets.clear();
        if (state.active) state.targets.set(key,{purpose:'write'});
        // Reading a file can still be followed by Cancel or a parse error.
        if (purpose === 'open') addRecent(file);
      },
      mayWrite(file, retry = false) {
        const key = pathKey(file);
        const purpose = state.targets.get(key)?.purpose;
        return valid() && (state.active === key || purpose === 'write' || (retry && purpose === 'retry'));
      }
    };
  }
  const expired = { code: 'window-expired', error: '文档窗口已失效，请重新打开文件。' };
  const invalid = { code: 'invalid-request', error: '文档参数无效。' };
  const validPath = file => typeof file === 'string' && path.isAbsolute(file) && !file.includes('\0');
  function validWrite(a) {
    const text = a?.text;
    const ticket = Number.isSafeInteger(text?.id) && text.id > 0 && Number.isSafeInteger(text.length) &&
      text.length > 0 && text.length <= MAX_STRING_LENGTH;
    return (typeof text === 'string' || ticket) && (a.sourcePath == null || validPath(a.sourcePath)) &&
      (a.expectedMtime == null || Number.isFinite(a.expectedMtime)) &&
      (a.force == null || typeof a.force === 'boolean') &&
      (a.expectedVersion == null || (typeof a.expectedVersion.digest === 'string' &&
        Number.isFinite(a.expectedVersion.mtimeMs) && Number.isSafeInteger(a.expectedVersion.size))) &&
      (!a.format || isTextEncoding(a.format.encoding));
  }
  const diagnostics = [];
  let sequence = 0;
  const errorCodes = { EACCES: 'permission', EPERM: 'permission', ENOSPC: 'disk-full', EBUSY: 'busy', ENOENT: 'missing' };
  const documentHandle = (channel, fn) => handle(channel, async (arg, event) => {
    const started = performance.now();
    const entry = { id: ++sequence, channel, stage: 'validate', retries: 0 };
    let result, request;
    try {
      request = documentRequest(event,channel === 'doc:save' || channel === 'doc:saveAs');
      result = request ? await fn(arg, request, entry) : expired;
    } catch (error) {
      result = { code: errorCodes[error.code] || 'io-error', error: String(error.message || error) };
    }
    entry.code = result?.code || (result?.error ? 'io-error' : result ? 'ok' : 'cancelled');
    entry.bytes = result?.bytes || 0;
    entry.elapsedMs = Math.round(performance.now() - started);
    diagnostics.push(entry);
    if (diagnostics.length > 64) diagnostics.shift();
    if (result?.error && request?.imageTarget) {
      result = {...result,path:request.imageTarget};
      if (request.copiedTo) result.imageDirectory = request.copiedTo;
    }
    return result;
  });
  handle('doc:diagnostics', (_arg, event) => documentRequest(event) ? diagnostics.slice() : []);
  handle('doc:open', async (arg, e) => {
    const request = documentRequest(e);
    if (!request) return expired;
    const defaultPath = typeof arg === 'string' ? arg : (arg && arg.defaultPath);
    const alwaysNewWindow = !!(arg && typeof arg === 'object' && arg.alwaysNewWindow);
    const parent = request.owner;
    const r = await dialog.showOpenDialog(parent, {
      title: alwaysNewWindow ? '在新窗口中打开 Markdown' : '打开 Markdown',
      defaultPath,
      filters: MD_FILTERS,
      properties: ['openFile', 'multiSelections']
    });
    if (!request.valid()) return expired;
    if (r.canceled || !r.filePaths || !r.filePaths.length) return null;
    if (windowManager) {
      if (alwaysNewWindow || !windowManager.isWindowBlank(parent) ||
          windowManager.findWindowByFile?.(r.filePaths[0], parent)) {
        windowManager.openFilesInWindows(r.filePaths, { forceNewWindow: alwaysNewWindow, parentWindow: parent });
        return { openedInWindows: r.filePaths.length, paths: r.filePaths };
      }
      if (r.filePaths.length > 1) {
        windowManager.openFilesInWindows(r.filePaths.slice(1), { forceNewWindow: true, parentWindow: parent });
      }
    }
    const doc = await readDoc(r.filePaths[0]);
    if (!request.valid()) return expired;
    request.approve(doc.path, 'open', doc.text);
    return doc;
  });
  documentHandle('doc:read', async (arg, request, entry) => {
    const preview = arg?.preview === true, opening = arg?.opening === true;
    const file = preview || opening ? arg.path : arg;
    if (!validPath(file)) return invalid;
    entry.stage = 'read';
    const doc = await readDoc(file);
    if (!request.valid()) return expired;
    if (!preview) {
      request.approve(file, opening ? 'open' : 'write', doc.text);
      if (!opening) addRecent(file);
    }
    return doc;
  });
  documentHandle('draft:request', async (arg, request, entry) => {
    const { op, data } = arg || {};
    if (!['write', 'read', 'remove', 'list'].includes(op)) return invalid;
    const session = request.session;
    if (op === 'write') {
      if (!data) return invalid;
      if (!await recoveryEnabled()) return {code:'recovery-disabled',error:'尚未在本地偏好中启用崩溃恢复'};
      if (!request.valid()) return expired;
      if (data.source != null && (!validPath(data.source) || !request.mayWrite(data.source))) return invalid;
      if (!session.watching) {
        session.watching = true;
        const sender = request.owner.webContents;
        const finish = (event, url, inPlace, main) => {
          if (typeof main === 'boolean' && (!main || inPlace)) return;
          for (const name of events) sender.removeListener(name, finish);
          const discard = windowManager.closingNormally(request.owner);
          recovery(session, discard ? 'discard' : 'release').catch(err => console.warn('Recovery cleanup:', err.code));
        };
        const events = ['destroyed', 'render-process-gone', 'did-start-navigation'];
        for (const name of events) sender.on(name, finish);
      }
    }
    // Restore a late paste from its actual folder, even if recovery runs
    // before the author next saves B. Never accept origins from the renderer.
    let payload = data;
    if (op === 'write') {
      const pending = outside(session,data.source);
      const imageOrigins = pending.size ? await images.originsFor(data.text,data.syntax,pending) : undefined;
      if (!request.valid()) return expired;
      payload = {...data,format:recoveryFormat(data.format),imageOrigins};
    }
    if (op === 'read') session.restore = {ticket:entry.id,names:[]};
    const result = await recovery(session, op, payload);
    if (op === 'read') {
      if (result.format != null) {
        result.format = recoveryFormat(result.format);
        if (!result.format) result.formatWarning = true;
      }
      result.assetBase = images.cacheBase;
      if (result.source) {
        if (result.version) {
          try {
            const stat = await store.statDoc(result.source);
            result.sourceChanged = !stat.exists || stat.size !== result.version.size ||
              stat.mtime !== result.version.mtimeMs || (await readDoc(result.source)).version.digest !== result.version.digest;
          } catch { result.sourceChanged = true; }
        }
      }
      const current = () => request.valid() && session.restore?.ticket === entry.id;
      if (!current()) return expired;
      try {
        const restored = await images.restore(result.source,result.text,result.syntax,new Map(result.imageOrigins));
        if (!current()) return expired;
        session.restore.names = restored.names;
        session.restore.unavailable = restored.unavailable;
        result.restoreTicket = entry.id;
        if (restored.unavailable.size) result.imageWarning = true;
        // Only names in this manuscript have been checked. A failed
        // verification must not fall back to a same-named cache entry.
        result.pendingImages = restored.names.map(name =>
          ['.assets/'+name,restored.unavailable.has(name) ? null : images.cacheBase]);
      } catch {
        if (!current()) return expired;
        result.imageWarning = true;
      }
      delete result.imageOrigins;
    }
    return result;
  });
  documentHandle('doc:saveImage', async (a, request) => {
    if (!a || typeof a.dataBase64 !== 'string' || (a.docPath && (!validPath(a.docPath) || !request.mayWrite(a.docPath)))) return invalid;
    const origins = request.session.imageOrigins;
    const result = await images.paste(a.docPath, Buffer.from(a.dataBase64, 'base64'), a.ext || 'png');
    origins.set(path.basename(result.src),a.docPath || null);
    // Order completed pastes, not the times at which the two IPC calls
    // began. Save As may wait in a file picker while new images arrive.
    const pasteVersion = (request.session.pasteVersion || 0)+1;
    request.session.pasteVersion = pasteVersion;
    return {...result,pasteVersion};
  });

  // Only the activated file and pastes in this manuscript supply origins.
  // Neither a URL in the draft nor a renderer-supplied path grants access.
  function outside(session,source) {
    const origins = new Map();
    const current = source ? path.dirname(source) : null;
    for (const [name,original] of session.imageOrigins) {
      const origin = original ? path.dirname(original) : null;
      if (origin !== current && (!origin || !current || pathKey(origin) !== pathKey(current))) origins.set(name,original);
    }
    return origins;
  }

  async function prepareImages(a, target, request, entry) {
    if (a.sourcePath && !request.mayWrite(a.sourcePath)) return invalid;
    entry.stage = 'images';
    request.imageTarget = target;
    request.references = await images.prepare(a.sourcePath, target, a.text, a.syntax,
      a.sourcePath ? outside(request.session,a.sourcePath) : request.session.imageOrigins,
      dir=>{request.copiedTo=dir;});
    return request.valid() ? null : expired;
  }
  // A disk version identifies bytes, not a second author. Carry a single
  // notice across the dialog and recheck the occupant at both store barriers.
  function guardWindow(request,target) {
    const key = pathKey(target);
    let seen = request.acknowledged;
    return () => {
      const peer = windowManager.findWindowByFile?.(target,request.owner);
      if (!peer) { seen = null; return false; }
      const epoch = windowManager.rendererEpoch(peer);
      const doc = grants.get(peer.webContents)?.documentId;
      if (seen && seen.key === key && seen.id === peer.id &&
          seen.epoch === epoch && seen.doc === doc) return false;
      request.occupied = {key,id:peer.id,epoch,doc};
      return true;
    };
  }

  function saveHandle(channel,save) {
    documentHandle(channel, async (a,request,entry) => {
      const direct = channel === 'doc:save';
      if (!validWrite(a) || direct && !validPath(a.path)) return invalid;
      const current = () => direct ? request.mayWrite(a.path,a.force) : request.valid();
      if (!current()) return { code: 'target-denied', error: '请先打开目标文件，或使用另存为。' };
      const notice = request.session.windowNotice;
      request.session.windowNotice = null;
      if (direct && a.force && notice && notice.ticket === a.windowNotice) request.acknowledged = notice;
      if (typeof a.text !== 'string') {
        entry.stage = 'receive';
        let text;
        try { text = await windowManager.receiveSnapshot(request.owner,a.text,current); }
        catch { return { code: 'incomplete', error: '未收到完整的保存内容，未写入。请保留窗口并重试。' }; }
        if (!current()) return expired;
        if (typeof text !== 'string' || text.length !== a.text.length) return invalid;
        a = {...a,text};
      }
      const result = await save(a,request,entry);
      if (result?.otherWindow && request.occupied && request.valid()) {
        request.session.windowNotice = {...request.occupied,ticket:entry.id};
        result.windowNotice = entry.id;
      }
      if (result?.path && !result.error && request.valid() && request.session.imageOrigins.size) {
        const origins = request.session.imageOrigins;
        result.pasteVersion = request.session.pasteVersion || 0;
        for (const name of origins.keys()) if (request.references?.has(name)) origins.set(name,result.path);
        const pending = outside(request.session,result.path);
        if (pending.size) result.pendingImages = Array.from(pending,([name,file])=>[
          '.assets/'+name,file ? pathToFileURL(path.dirname(file)+path.sep).href : file === null ? images.cacheBase : null
        ]);
      }
      return result;
    });
  }
  function notifySaved(file) {
    // A stopped note index or an unavailable profile does not undo a
    // verified write. Keep the receipt independent of these observers.
    try { onSaved?.(file); } catch (error) { console.warn('Index update failed',error.code); }
    try { addRecent(file); } catch (error) { console.warn('Recent update failed',error.code); }
  }
  saveHandle('doc:save', async (a, request, entry) => {
    if (a.force && !Object.hasOwn(a,'expectedVersion')) return invalid;
    const document = { format: a.format, convertedCopy: a.convertedCopy, sourcePath: a.sourcePath,
      metrics: entry, canPublish: () => request.mayWrite(a.path,a.force),
      confirmTarget: a.force ? guardWindow(request,a.path) : null };
    if ((a.sourcePath ? pathKey(a.sourcePath) !== pathKey(a.path) : a.force) ||
        outside(request.session,a.path).size) {
      document.prepare = () => prepareImages(a, a.path, request, entry);
    }
    const versioned = Object.hasOwn(a, 'expectedVersion');
    if (versioned) document.expectedVersion = a.expectedVersion;
    const r = await writeDestination(a.path, a.text, a.force ? null : a.expectedMtime, document);
    if (r.error) return r;
    if (a.force) request.approve(a.path);
    notifySaved(a.path);
    const receipt = versioned || a.format || a.convertedCopy ? r : { bytes: r.bytes, mtime: r.mtime };
    return { ok: true, path: a.path, ...receipt };
  });
  saveHandle('doc:saveAs', async (a, request, entry) => {
    entry.stage = 'choose';
    const parent = request.owner;
    const r = await dialog.showSaveDialog(parent, {
      title: a.convertedCopy ? '另存为 UTF-8 副本' : '另存为',
      defaultPath: a.defaultPath || a.defaultName || 'Untitled.md', filters: MD_FILTERS
    });
    if (r.canceled || !r.filePath) return null;
    if (!request.valid()) return expired;
    const target = r.filePath;
    if (a.sourcePath && !request.mayWrite(a.sourcePath)) return invalid;
    if (!a.sourcePath && a.checkImageFolder === true) {
      const {response} = await dialog.showMessageBox(parent,{
        type:'warning',title:'核对图片位置',message:'在这里保存并按这个位置读取图片？',
        detail:target+'\n\n相对图片地址会保持原样，按新目录读取。同名文件可能是另一张图。请确认图片与文稿的相对位置。',
        buttons:['取消','继续保存'],defaultId:0,cancelId:0,noLink:true
      });
      if (response !== 1) return null;
      if (!request.valid()) return expired;
    }
    const sameTarget = !!a.sourcePath && pathKey(a.sourcePath) === pathKey(target);
    const document = {
      metrics: entry, canPublish: () => request.valid() && (!a.sourcePath || request.mayWrite(a.sourcePath)),
      format: a.format, convertedCopy: a.convertedCopy, sourcePath: a.sourcePath,
      confirmTarget: guardWindow(request,target),
      prepare: sameTarget && !outside(request.session,target).size ? null : () => prepareImages(a, target, request, entry)
    };
    // A picker grants a path, never consent to replace unobserved content.
    if (!sameTarget) document.expectedVersion = null;
    else if (Object.hasOwn(a,'expectedVersion')) document.expectedVersion = a.expectedVersion;
    else if (a.expectedMtime == null) document.expectedVersion = null;
    const w = await writeDestination(target, a.text, sameTarget ? a.expectedMtime : null, document);
    if (!w.error) {
      request.approve(target);
      notifySaved(target);
    } else if (w.code === 'external-modified' && !w.recoveryPath && !request.mayWrite(target)) {
      // Cancelling a copy must not turn its picker into an ordinary save grant.
      request.approve(target,'retry');
    }
    return { path: target, name: path.basename(target), ...(w.error && {copyTarget: !sameTarget}), ...w };
  });
  handle('win:setFile', async (info, e) => {
    const request = documentRequest(e);
    if (!request || (info?.path && !validPath(info.path))) return false;
    request.activate(info?.path || null,info?.documentId,info?.restoreTicket);
    const result = windowManager.setWindowFile(request.owner, info);
    if (result && info?.path) onReady?.(request.owner);
    return result;
  });
  handle('win:close', async (_arg, e) => {
    const w = documentRequest(e)?.owner;
    if (!w) return false;
    if (w && !w.isDestroyed()) w.close();
    return true;
  });
  return function embedImages(event,proof) {
    const request = documentRequest(event,true);
    if (!request?.valid() || !Number.isSafeInteger(proof.documentId) ||
        request.session.documentId !== proof.documentId) return;
    const origins = new Map(request.session.imageOrigins);
    const embed = html => request.valid() && images.embed(html,proof,origins,request.valid);
    embed.valid = request.valid;
    return embed;
  };
}

module.exports = { registerDocumentIPC };
