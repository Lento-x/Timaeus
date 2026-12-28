/* Shared by document windows. The only way to select a new library root is
 * the native directory chooser. The ordinary folder browser never calls it. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {Worker} = require('node:worker_threads');
const scope = require('./note-scope');
const {key} = require('../js/file-paths');
const expired = {cancelled:true};
require('../js/lexer');

function createNoteService({profile,writeProfileJson,dialog,notify,windows,getRecent,powerMonitor}) {
  const config = path.join(profile,'note-library.json');
  let enabled = false, root = '', paused = false, syntax, worker, status = {}, epoch = 0, id = 0;
  let exclusions = scope.defaults;
  const pending = new Map();
  const routes = new Map();
  const versions = new WeakMap();
  const picked = new WeakMap();
  const state = () => ({...status,enabled,root,epoch,exclusions});
  const send = () => notify('notes:updated',state());
  const resume = () => worker?.postMessage({op:'refresh'});
  function stop() {
    epoch++;
    for (const route of routes.values()) route.finish(expired);
    powerMonitor?.removeListener('resume',resume);
    if (worker) { worker.terminate().catch(()=>{}); worker = null; }
    for (const resolve of pending.values()) resolve(expired);
    pending.clear();
    status = {};
  }
  function configure() {
    stop();
    if (!enabled || !root || paused) {
      status = {phase:!enabled ? 'off' : !root ? 'single' : 'paused'};
      send();
      return;
    }
    status = {phase:'starting'};
    send();
    const fail = () => {
      stop();
      status = {phase:'error',error:'笔记库检查中断。请重新检查或选择其他文件夹。'};
      send();
    };
    try {
      const current = worker = new Worker(path.join(__dirname,'note-worker.js'),{workerData:{root,syntax,exclusions}});
      powerMonitor?.on('resume',resume);
      current.on('message',message=>{
        if (worker!==current) return;
        if (message.status) {
          status = message.status;
          send();
        } else {
          pending.get(message.id)?.(message.data);
          pending.delete(message.id);
        }
      });
      current.on('error',()=>{ if (worker===current) fail(); });
      current.on('exit',()=>{ if (worker===current) fail(); });
    } catch { fail(); }
  }
  function settings(data={}) {
    const next = data?.noteLinks===true;
    if (!next && !enabled) return;
    const rules = globalThis.MF.markdownSyntax(data || {});
    if (next===enabled && JSON.stringify(syntax)===JSON.stringify(rules)) return;
    if (!enabled && next) {
      root = '';
      paused = false;
      exclusions = scope.defaults;
      try {
        const saved = JSON.parse(fs.readFileSync(config,'utf8'));
        if (typeof saved.root==='string' && path.isAbsolute(saved.root) && !/^[\\/]{2}/.test(saved.root)) {
          if (Array.isArray(saved.exclusions)) exclusions = scope.names(saved.exclusions.join(','));
          root = path.resolve(saved.root);
          paused = saved.paused===true;
        }
      } catch { /* No library until the user chooses one. */ }
    }
    syntax = rules;
    enabled = next;
    configure();
  }
  function select(next,pause=false,names=next && root && key(root)===key(next)?exclusions:scope.defaults) {
    writeProfileJson(config,{root:next,paused:pause,exclusions:names});
    exclusions = names;
    root = next;
    paused = pause;
    configure();
    return state();
  }
  function query(data) {
    if (!worker) return Promise.resolve(expired);
    return new Promise((resolve,reject)=>{
      pending.set(++id,resolve);
      try { worker.postMessage({...data,id}); }
      catch (e) { pending.delete(id); reject(e); }
    });
  }
  function saved(file) {
    if (worker) worker.postMessage({op:'saved',file});
  }
  const sameFile = (a,b) => key(a)===key(b) || windows.sameWindowFile?.(a,b);
  function dirtyFiles() {
    return windows?.getWindows?.().map(w=>windows.noteDocument?.(w))
      .filter(doc=>doc?.filePath && doc.dirty).map(doc=>doc.filePath) || [];
  }
  // Keep at most one request per destination. A window may have been
  // created but not yet loaded its file. Wait for win:setFile in that case.
  function ready(w) {
    if (worker) {
      const doc = windows.noteDocument?.(w);
      const prev = versions.get(w);
      if (doc?.filePath!==prev?.filePath || doc?.dirty!==prev?.dirty) {
        if (doc) versions.set(w,doc);
        if (doc?.dirty || prev?.dirty) send();
      }
    }
    const route = routes.get(w);
    if (!route || route.sent || w.isDestroyed()) return;
    const doc = windows.noteDocument(w);
    if (doc?.filePath && sameFile(doc.filePath,route.file)) {
      route.sent = true;
      try { w.webContents.send('notes:route',{...route.packet,file:doc.filePath}); }
      catch { route.finish(expired); }
    }
  }
  async function route(data,owner) {
    const {history,target,newWindow} = data;
    let {file} = data;
    if (typeof file!=='string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file) ||
        !/\.(md|markdown|mdown|mkd|mkdn)$/i.test(file)) return {error:'请选择本机 Markdown 文件。'};
    let w = windows.findWindowByFile(file,owner);
    if (!w && !newWindow) return {here:true};
    if (!w) {
      file = (await require('./note-library').checkedPath(file)).file;
      if (owner.isDestroyed() || data.epoch!==epoch) return expired;
      const opened = await windows.openFileInWindow(file,{forceNewWindow:true,parentWindow:owner});
      if (owner.isDestroyed() || data.epoch!==epoch) return expired;
      w = opened?.window;
    }
    if (!w || w.isDestroyed()) return expired;
    routes.get(w)?.finish(expired);
    return new Promise(resolve=>{
      const packet = {id:++id,epoch,file,history,target};
      const timer = setTimeout(()=>finish({error:'目标窗口尚未就绪，未记录这次跳转。'}),30000);
      const closed = () => finish(expired);
      function finish(result) {
        clearTimeout(timer);
        routes.delete(w);
        w.removeListener('closed',closed);
        resolve(result);
      }
      w.once('closed',closed);
      routes.set(w,{file,packet,finish});
      ready(w);
    });
  }
  async function request(data,owner) {
    const {op,file} = data || {};
    if (!enabled) return expired;
    if (op==='status') return state();
    if (data.epoch!==epoch) return expired;
    if (op==='route') return route(data,owner);
    if (op==='arrived') {
      const route = routes.get(owner);
      if (!route || route.packet.id!==data.id) return expired;
      const arrived = data.ok && windows.findWindowByFile(route.file)===owner;
      route.finish({arrived:!!arrived});
      if (arrived) windows.focusWindowByFile(route.file);
      return true;
    }
    const renderer = windows.rendererEpoch(owner);
    const valid = () => enabled && epoch===data.epoch && !owner.isDestroyed() && windows.rendererEpoch(owner)===renderer;
    if (op==='choose' || op==='pick') {
      const directory = op==='choose';
      const options = directory ? {title:'选择笔记库文件夹',properties:['openDirectory']} :
        {title:'选择本地笔记',properties:['openFile'],filters:[{name:'Markdown 笔记',extensions:['md','markdown','mdown','mkd','mkdn']}]};
      const doc = windows.noteDocument?.(owner);
      const result = await dialog.showOpenDialog(owner,{...options,
        defaultPath:directory && root || (doc?.filePath ? path.dirname(doc.filePath) : undefined)});
      const selected = result.filePaths[0];
      if (result.canceled || !selected || !valid()) return expired;
      const local = require('./note-library');
      const {file:chosen,stat} = await local.checkedPath(selected,directory);
      if (!valid()) return expired;
      if (directory) return select(chosen);
      const {text,digest,stamp} = await local.snapshot(chosen,stat);
      if (!valid()) return expired;
      picked.set(owner,{epoch,file:chosen,stamp,digest});
      return {path:chosen,picked:true,digest,headings:local.outline(text,syntax)};
    }
    if (op==='verify') {
      if (!data.picked) return query(data);
      const choice = picked.get(owner);
      if (choice?.epoch!==epoch || choice.file!==file || choice.digest!==data.digest) return false;
      const fresh = await require('./note-library').unchanged(file,choice.stamp);
      return valid() && picked.get(owner)===choice ? fresh : expired;
    }
    if (op==='leave') return select('');
    if (op==='scope' && root) return select(root,paused,scope.names(data.text));
    if (op==='pause' && root) return select(root,true);
    if (op==='rebuild' && root) return select(root);
    if (op==='search') return query({...data,recent:getRecent().map(x=>x.path)});
    if (op==='captions' || op==='readNote') {
      if (!worker || !file || typeof file!=='string') return expired;
      if (op==='captions') {
        if (!Array.isArray(data.uses) || data.uses.length>128) return expired;
        return query(data);
      }
      const result = await query(data);
      if (!valid() || result.cancelled) return expired;
      const dirty = result.target && dirtyFiles().some(p=>sameFile(p,result.target.path));
      return {...result,dirty};
    }
    if (op==='report' || op==='relations') {
      const result = await query(data);
      return valid() && !result.cancelled ? {...result,dirty:dirtyFiles()} : expired;
    }
    if (op==='refresh' || op==='resolve' || op==='outline') return query(data);
    if (op==='preview') {
      if (root) return query(data);
      // With no library, a preview requires an explicit modifier on a link
      // in this window. Do not inspect neighbours or follow nested resources.
      const doc = windows.noteDocument?.(owner);
      const local = require('./note-library');
      const target = require('../js/note-links').resolve(doc?.filePath,data.url);
      if (target?.path!==file || !file) return expired;
      const {text} = await local.snapshot(file);
      return valid() ? local.preview(text,syntax,target.fragment) : expired;
    }
    return expired;
  }
  return {settings,request,saved,stop,state,ready};
}
module.exports = {createNoteService};
