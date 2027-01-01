/* Read-only index for one explicitly selected directory. Runs off the UI
 * thread. Each source owns its uses, including the ones with no target yet.
 * We can answer incoming queries for a new target without rereading sources. */
'use strict';
const fs = require('node:fs');
const disk = fs.promises;
const path = require('node:path');
const {createHash} = require('node:crypto');
const {decodeText} = require('./text-codec');
const links = require('../js/note-links');
const {windowsName} = require('../js/file-paths');
const {markdown,slash,key,inside,basename,heading,resolve,analyze} = links;

const {matcher} = require('./note-scope');
const signature = st => [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join('/');
const collate = new Intl.Collator('zh-CN',{numeric:true});
const compare = (a,b) => collate.compare(a.rel,b.rel);
const normalize = str => str.normalize('NFC').toLowerCase();

// A directory junction may also lead to a path whose upper-case spelling
// happens to match. Check every component before accepting a case variant.
async function plainPath(root,file,exclude) {
  let item = root;
  for(const name of path.relative(root,file).split(path.sep)) {
    if (exclude?.(name)) return false;
    item = path.join(item,name);
    if ((await disk.lstat(item)).isSymbolicLink()) return false;
  }
  return true;
}
async function checkedPath(file,dir=false) {
  if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file)) throw new Error('请选择本机磁盘上的文件或目录。');
  const stat = await disk.lstat(file,{bigint:true});
  if (dir ? stat.isDirectory() : stat.isFile()) {
    const actual = await disk.realpath(file);
    if (key(actual)===key(file)) return {file,stat};
    if (process.platform==='win32' && key(actual).toUpperCase()===key(file).toUpperCase() &&
        await plainPath(path.parse(file).root,file)) return {file:actual,stat};
  }
  throw new Error('已跳过链接、联接目录或特殊文件。');
}

async function snapshot(file,initial) {
  if (!markdown.test(file)) throw new Error('请选择 Markdown 文档。');
  const before = initial || (await checkedPath(file)).stat;
  const input = await disk.open(file,'r');
  try {
    const same = st => signature(before)===signature(st);
    if (!same(await input.stat({bigint:true}))) throw new Error('文件已被替换。');
    const bytes = await input.readFile();
    if (!same(await input.stat({bigint:true})) || !same(await disk.lstat(file,{bigint:true})))
      throw new Error('读取时文件有变化。');
    const {text,format} = decodeText(bytes);
    if (format.nul || format.lossy) throw new Error('无法可靠解码。');
    return {text,digest:createHash('sha256').update(bytes).digest('hex'),stamp:signature(before)};
  } finally { await input.close(); }
}

async function unchanged(file,stamp) {
  try { return stamp===signature((await checkedPath(file)).stat); }
  catch { return false; }
}

function changeSet(map,id,value,add) {
  let set = map.get(id);
  if (add) {
    if (!set) map.set(id,set=new Set());
    set.add(value);
  } else {
    set?.delete(value);
    if (!set?.size) map.delete(id);
  }
}

class Library {
  constructor(root,syntax={},notify=()=>{},exclusions) {
    this.root = path.resolve(root);
    this.syntax = syntax;
    this.notify = notify;
    this.exclude = matcher(exclusions);
    this.files = new Map();
    this.names = new Map();
    this.incoming = new Map();
    this.spellings = new Map();
    this.bare = new Map();
    this.watchers = new Map();
    this.knownDirs = new Set();
    this.pending = new Set();
    this.errors = new Map();
    this.directories = new Map();
    this.phase = 'starting';
    this.revision = 0;
    this.reads = 0;
  }

  status() {
    return {root:this.root,phase:this.phase,total:this.files.size,checked:this.checked || 0,
      failed:this.errors.size+this.directories.size,excluded:this.excluded || 0,
      watching:!this.watchFailed,revision:this.revision};
  }
  publish() {
    if (this.closed) return;
    this.lastUpdate = Date.now();
    this.revision++;
    this.notify(this.status());
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.watchRetry);
    clearInterval(this.periodic);
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
    this.pending.clear();
  }
  watch(dir) {
    if (this.watchers.has(dir) || this.closed) return;
    let watcher;
    const failed = () => {
      if (this.closed || watcher && this.watchers.get(dir)!==watcher) return;
      watcher?.close();
      this.watchers.delete(dir);
      this.watchFailed = true;
      // On Windows, the child handle may fail before the parent receives
      // the rename. Do not discard knowledge of that directory with it.
      if (!this.watchRetry) {
        this.watchRetry = setTimeout(()=>{
          this.watchRetry = null;
          this.queue();
        },this.lastWatchFailure && Date.now()-this.lastWatchFailure<10000 ? 30000 : 350);
        this.lastWatchFailure = Date.now();
        this.watchRetry.unref();
      }
      this.publish();
    };
    try {
      watcher = fs.watch(dir,{persistent:false},(_,name) => {
        if (!name) this.queue();
        else if (!this.exclude(name)) this.queue(path.resolve(dir,name));
      });
      this.watchers.set(dir,watcher);
      watcher.on('error',failed);
    } catch { failed(); }
  }
  queue(file) {
    if (this.closed || (file && !inside(this.root,file))) return;
    this.pending.add(file || '');
    if (!this.busy && !this.timer) this.timer = setTimeout(()=>this.drain(),95);
  }
  async start() {
    // Reconcile after missed notifications, even if there is no subsequent save.
    this.periodic = setInterval(()=>this.queue(),120000);
    this.periodic.unref();
    this.pending.add('');
    await this.drain();
  }
  async drain() {
    if (this.busy || this.closed) return;
    this.busy = true;
    clearTimeout(this.timer);
    this.timer = null;
    try {
      while (this.pending.size && !this.closed) {
        const jobs = this.pending;
        this.pending = new Set();
        this.phase = 'checking';
        let all = jobs.has('') || jobs.size>80;
        if (!all) {
          for (const file of jobs) {
            const rel = path.relative(this.root,file);
            if (rel.split(path.sep).some(this.exclude)) continue;
            const id = key(file);
            if (this.knownDirs.has(id)) { all = true; continue; }
            if (!markdown.test(file)) {
              if ((await disk.lstat(file).catch(()=>null))?.isDirectory()) all = true;
              continue;
            }
            // A save or a watcher can use a different spelling from
            // readdir. Re-list before creating a second entry for it.
            if (!this.files.has(id) && this.possibleSpelling(file)) { all = true; continue; }
            await this.read(file,true);
          }
        }
        if (all) await this.reconcile();
        await this.confirmSpellings();
        this.checked = this.files.size-this.errors.size;
      }
      this.phase = 'ready';
    } catch (err) {
      // A root might have been unplugged, renamed or replaced with a junction.
      // Never advertise its previous incoming links as current.
      for (const doc of this.files.values()) this.remove(doc);
      for (const w of this.watchers.values()) w.close();
      this.watchers.clear();
      this.knownDirs.clear();
      this.checked = 0;
      this.phase = 'error';
      this.directories.set(this.root,err.message);
    } finally {
      this.busy = false;
      this.publish();
    }
  }

  async reconcile() {
    const seen = new Set(), dirs = new Set(), todo = [this.root], files = [];
    this.directories.clear();
    this.excluded = 0;
    this.watchFailed = false;
    this.phase = 'listing';
    this.publish();
    while (todo.length && !this.closed) {
      const dir = todo.pop();
      let entries;
      try {
        await checkedPath(dir,true);
        dirs.add(dir);
        this.watch(dir);
        entries = await disk.readdir(dir,{withFileTypes:true});
      } catch (error) {
        if (dir===this.root) throw error;
        this.directories.set(dir,'无法读取目录');
        continue;
      }
      for (const e of entries) {
        if (this.exclude(e.name) || e.isSymbolicLink()) { this.excluded++; continue; }
        const file = path.join(dir,e.name);
        if (e.isDirectory()) todo.push(file);
        else if (e.isFile() && markdown.test(file)) {
          const id = key(file);
          if (seen.has(id)) {
            this.directories.set(file,'路径大小写冲突');
            continue;
          }
          seen.add(id);
          files.push(file);
          this.ensure(file);
        }
      }
    }
    if (this.closed) return;
    this.knownDirs = new Set(Array.from(dirs,key));
    for (const [dir,w] of this.watchers) {
      if (!dirs.has(dir)) { w.close(); this.watchers.delete(dir); }
    }
    for (const doc of this.files.values()) if (!seen.has(doc.id)) this.remove(doc);
    this.phase = 'scanning';
    this.checked = 0;
    this.publish();
    let index = 0;
    const load = async () => {
      while (index<files.length && !this.closed) {
        const file = files[index++];
        await this.read(file,false);
        this.checked++;
        if (Date.now()-this.lastUpdate>220) this.publish();
      }
    };
    await Promise.all([load(),load(),load()]);
  }
  ensure(file) {
    const id = key(file);
    let doc = this.files.get(id);
    if (doc && doc.path!==file) this.remove(doc);
    if (!this.files.has(id)) {
      const rel = slash(path.relative(this.root,file));
      doc = {id,path:file,rel,name:basename(file),uses:[],headings:[]};
      this.files.set(id,doc);
      this.spellings.delete(id);
      changeSet(this.names,possibleName(doc.name),doc,true);
    }
    return doc;
  }
  remove(doc) {
    this.edges(doc,false);
    changeSet(this.names,possibleName(doc.name),doc,false);
    this.errors.delete(doc.id);
    this.files.delete(doc.id);
    this.trackSpelling(doc.id);
  }
  async read(file,force) {
    const old = this.files.get(key(file));
    try {
      const {stat:st} = await checkedPath(file);
      if (!force && old?.stamp===signature(st)) return;
      const {text,digest} = await snapshot(file,st);
      if (this.closed) return;
      this.reads++;
      const doc = this.ensure(file);
      if (doc.digest!==digest) {
        const facts = analyze(text,this.syntax);
        this.edges(doc,false);
        Object.assign(doc,facts,{digest});
        this.edges(doc,true);
      }
      doc.stamp = signature(st);
      this.errors.delete(doc.id);
    } catch (e) {
      if (this.closed) return;
      if (e.code==='ENOENT' || e.code==='ENOTDIR') {
        if (old) this.remove(old);
      } else {
        const doc = this.ensure(file);
        this.edges(doc,false);
        Object.assign(doc,{uses:[],headings:[],stamp:null,digest:null});
        this.errors.set(doc.id,e.code || e.message);
      }
    }
  }

  async verify(file,digest) {
    const doc = this.files.get(key(file));
    if (!doc || !digest || digest!==doc.digest) return false;
    const current = await unchanged(doc.path,doc.stamp);
    if (!current) this.queue(doc.path);
    return current && this.files.get(doc.id)===doc && doc.digest===digest;
  }

  destination(file,use) {
    if (use.kind!=='wiki') {
      const target = resolve(file,use.url);
      if (target?.fragment && use.url.startsWith('#')) target.localAnchor = true;
      return target;
    }
    const hash = use.url.indexOf('#');
    const fragment = hash<0 ? '' : use.url.slice(hash+1).trim();
    const name = slash(hash<0 ? use.url : use.url.slice(0,hash)).trim();
    if (!name) return {path:file,fragment,localAnchor:true};
    if (name.startsWith('/') || name.split('/').includes('..') || name.includes(':')) return {problem:'outside'};
    if (!name.includes('/')) return {bare:keyName(basename(name)),fragment};
    return {path:path.join(this.root,markdown.test(name)?name:name+'.md'),fragment};
  }
  edges(doc,add) {
    for (const use of doc.uses) {
      if (add) {
        use.source = doc.id;
        use.target = this.destination(doc.path,use);
      }
      const t = use.target;
      if (t?.bare) changeSet(this.bare,t.bare,use,add);
      else if (t?.path && inside(this.root,t.path)) {
        const id=key(t.path);
        changeSet(this.incoming,id,use,add);
        this.trackSpelling(id);
      }
    }
  }
  // Keep only unresolved non-ASCII spellings that are actually written in
  // the library. Case handling can differ by volume. A search match alone
  // must not grant an address or make a preview read from disk.
  trackSpelling(id) {
    if (process.platform!=='win32') return;
    if (this.files.has(id) || !this.incoming.has(id)) this.spellings.delete(id);
    else if (!this.spellings.has(id)) {
      const letters=id.replace(/[a-z]/g,'');
      if (letters.toLowerCase()!==letters.toUpperCase()) this.spellings.set(id,null);
    }
  }
  possibleSpelling(file) {
    if (process.platform!=='win32') return false;
    const candidates = this.names.get(possibleName(basename(file)));
    if (!candidates) return false;
    const upper = key(file).toUpperCase();
    for (const doc of candidates) if (doc.id.toUpperCase()===upper) return true;
    return false;
  }
  async confirmSpelling(file) {
    if (!this.possibleSpelling(file)) return null;
    // Only compare alternate spellings of an indexed path. Never follow
    // a junction or a file link to obtain a new destination.
    try {
      if (!await plainPath(this.root,file,this.exclude)) return null;
      const actual = key(await disk.realpath(file));
      if (this.files.has(actual) && actual.toUpperCase()===key(file).toUpperCase()) return actual;
    } catch { /* A missing name stays unresolved until the next refresh. */ }
    return null;
  }
  async confirmSpellings() {
    for (const id of this.spellings.keys()) {
      if (this.closed) return;
      const file = this.incoming.get(id).values().next().value.target.path;
      this.spellings.set(id,await this.confirmSpelling(file));
    }
  }
  knownId(file) {
    const id = key(file);
    return this.spellings.get(id) || id;
  }
  check(target,override,caption=false) {
    if (!target) return {problem:'unsupported'};
    if (target.problem) return target;
    const {fragment,bare} = target;
    let file = target.path;
    if (bare) {
      const candidates = Array.from(this.names.get(possibleName(bare)) || []).filter(d=>keyName(d.name)===bare);
      if (candidates.length>1) return caption ? {problem:'ambiguous'} :
        {problem:'ambiguous',candidates:candidates.map(summary)};
      if (this.phase!=='ready' || this.directories.size || this.errors.size) return {problem:'unknown'};
      file = candidates[0]?.path;
    }
    if (!file) return {problem:'missing'};
    if (!inside(this.root,file)) return {problem:'outside',path:file,fragment};
    if (path.relative(this.root,file).split(path.sep).some(this.exclude)) return {problem:'excluded',path:file,fragment};
    const id = this.knownId(file);
    const doc = override?.id===id ? override : this.files.get(id);
    if (!doc) return {problem:this.phase==='ready' && !this.directories.size ? 'missing':'unknown',path:file,fragment};
    const result = {path:doc.path,rel:doc.rel,fragment};
    if (this.errors.has(id)) return {...result,problem:'unreadable'};
    if (!doc.digest) return {...result,problem:'unknown'};
    if (caption) {
      result.name = doc.name;
      result.digest = doc.digest;
      if (this.names.get(possibleName(doc.name))?.size>1) result.directory = slash(path.dirname(doc.rel));
    }
    if (fragment) {
      const point = doc.htmlAnchors?.get(fragment);
      if (point) {
        if (caption) result.chapter = {anchor:fragment,text:fragment,line:point.line,parents:[]};
        return result;
      }
      const h = heading(doc.headings,fragment,anchor=>{
        if (target.localAnchor) {
          if (doc.noteAnchors?.has(anchor)) return {local:true};
          // h-N is a transient editor id, never the Nth title in a file.
          if (/^h-[1-9]\d*$/.test(anchor)) return {session:true};
        }
        return null;
      });
      if (h?.local) return result;
      if (!h || h.session) return {...result,problem:h?.session?'session':'section'};
      result.slug = h.slug;
      if (caption) result.chapter = links.chapter(doc.headings,h,doc.name);
    }
    return result;
  }

  // The viewport supplies the addresses it actually renders (including
  // unsaved edits). Resolve against the in-memory index only. Looking at a
  // paragraph must never open a file or create a new relationship.
  caption(file,use) {
    if (!file || !this.files.get(this.knownId(file))?.digest || !use?.url || typeof use.url!=='string') return null;
    const result = this.check(this.destination(file,use),null,true);
    if (result.problem && result.problem!=='section' || !result.path || key(result.path)===this.knownId(file)) return null;
    return result;
  }

  // Recheck the target on explicit activation. A reused name, ambiguous
  // Wiki link or moved heading must not silently yield another passage.
  async readNote(file,use,expected) {
    const current = () => {
      const hit = !this.closed && this.caption(file,use);
      return hit && !hit.problem && hit.path===expected?.path && hit.digest===expected.digest && hit;
    };
    const target = current();
    if (target) {
      try {
        const written = this.destination(file,use)?.path;
        if (written && key(written)!==key(target.path) && await this.confirmSpelling(written)!==key(target.path)) {
          this.queue();
          return {problem:'changed'};
        }
        const {text,digest} = await snapshot(target.path);
        if (digest===target.digest && current()) return {text,target};
      } catch { /* Reconcile a moved, replaced or unreadable file below. */ }
      if (!this.closed) this.queue(target.path);
    }
    return {problem:'changed'};
  }

  relations(file,draft,{pages={},section='',limit=Infinity}={}) {
    const id = this.knownId(file), original = this.files.get(id);
    if (!original) return {outside:!inside(this.root,file),pending:!this.files.has(id)};
    const doc = typeof draft==='string' ? {...original,...analyze(draft,this.syntax)} : original;
    const incoming = [], outgoing = [], issues = [], chapters = new Set(), checked = new Map();
    const accept = use => {
      if (use.source===id) return;
      // Reverse edges in this bucket already have the same destination.
      // Resolve each distinct section just once, including ambiguous bare names.
      const cacheKey = (use.target.bare?'wiki:':'file:')+use.target.fragment;
      if (!checked.has(cacheKey)) checked.set(cacheKey,this.check(use.target,doc));
      const target = checked.get(cacheKey);
      if (!target.path || key(target.path)!==id) return;
      const other = this.files.get(use.source);
      if (target.slug) chapters.add(target.slug);
      incoming.push({other,use,target});
    };
    this.incoming.get(id)?.forEach(accept);
    for (const [alias,actual] of this.spellings) if (actual===id) this.incoming.get(alias)?.forEach(accept);
    this.bare.get(keyName(doc.name))?.forEach(accept);
    for (const use of doc.uses) {
      const target = this.check(use.target || this.destination(file,use),doc);
      const row = {other:doc,use,target};
      if (target.problem) issues.push(row);
      if (target.path && key(target.path)!==id && (!target.problem || target.problem==='section')) outgoing.push(row);
    }
    const selected = chapters.has(section) ? incoming.filter(r=>r.target.slug===section) : incoming;
    selected.sort((a,b)=>compare(a.other,b.other)||a.use.from-b.use.from);
    const counts = {};
    const page = (kind,rows) => {
      const offset = Number.isFinite(limit) && rows.length ?
        Math.min(Math.max(0,pages[kind]|0),Math.floor((rows.length-1)/limit)*limit) : 0;
      const group = r=>kind==='incoming' ? r.other.path : r.target.path;
      const groups = new Map();
      for (const row of rows) groups.set(group(row),(groups.get(group(row))||0)+1);
      counts[kind] = {uses:rows.length,notes:groups.size,offset};
      return rows.slice(offset,offset+limit).map(({other,use,target})=>({
        ...this.row(other,use,target),groupCount:groups.get(kind==='incoming'?other.path:target.path)
      }));
    };
    // A reader distinguishes "原文 › 核心论点" from "辨析 › 核心论点"
    // by its parent, not by an otherwise invisible slug suffix.
    const sections = [], names = new Map();
    for (const h of doc.headings) {
      if (!chapters.has(h.slug)) continue;
      const label = [h.parent.split(' › ').at(-1),h.text].filter(Boolean).join(' › ');
      names.set(label,(names.get(label)||0)+1);
      sections.push([h.slug,label,h.line]);
    }
    return {incoming:page('incoming',selected),outgoing:page('outgoing',outgoing),issues:page('issues',issues),
      counts,sections:sections.map(([slug,label,line])=>[slug,names.get(label)>1?label+' · 第 '+(line+1)+' 行':label]),
      digest:original.digest,rel:doc.rel};
  }

  row(doc,use,target) {
    const {source,target:_,...fact} = use;
    // Candidate paths are fetched only on explicit disambiguation.
    const {candidates,...result} = target;
    const sourceInfo = summary(doc);
    // Rows computed from a draft must not certify a line or ordinal
    // against the digest of the on-disk manuscript after a later Undo.
    if (doc!==this.files.get(doc.id)) sourceInfo.digest = null;
    return {...fact,...sourceInfo,section:doc.headings[use.section]?.text || '',target:result};
  }

  report() {
    const rows = [];
    for (const doc of this.files.values()) {
      for (const use of doc.uses) {
        const result = this.check(use.target);
        if (result.problem) rows.push(this.row(doc,use,result));
      }
    }
    for (const [dir,error] of this.directories) rows.push({path:dir,rel:slash(path.relative(this.root,dir))||dir,error});
    for (const [id,error] of this.errors) rows.push({...summary(this.files.get(id)),error});
    return rows.sort((a,b)=>compare(a,b)||a.from-b.from);
  }

  search(input='',recent=[],headingsOnly=false) {
    const q = normalize(input.trim()), hits = [];
    const order = new Map(recent.map((f,i)=>[key(f),i]));
    for (const doc of this.files.values()) {
      const name = normalize(doc.name), rel = normalize(doc.rel);
      const rank = !q ? 5 : name===q || rel===q ? 0 : name.startsWith(q) ? 1 :
        name.includes(q) ? 2 : rel.includes(q) ? 3 : 5;
      if (!headingsOnly && (rank<5 || !q)) {
        hits.push({...summary(doc),rank,recent:order.get(doc.id)??Infinity});
      } else {
        for (const h of doc.headings) {
          if (!h.slug || !normalize(h.text).includes(q)) continue;
          hits.push({...summary(doc),rank:normalize(h.text)===q?1:4,section:h,recent:order.get(doc.id)??Infinity});
          if (!headingsOnly) break;
        }
      }
    }
    return hits.sort((a,b)=>a.rank-b.rank || a.recent-b.recent || compare(a,b));
  }
}

// A broad bucket can suggest a disk check, never a destination on its own.
function possibleName(name) { return process.platform==='win32' ? name.toUpperCase() : name; }
function keyName(name) { return process.platform==='win32' ? windowsName(name) : name; }
function summary({name,path,rel,digest}) { return {name,path,rel,digest}; }

function outline(text,syntax) {
  const {headings} = analyze(text,syntax,true);
  const lines = new MF.LineIndex(text);
  return headings.map((h,i) => {
    const start = lines.lineStart(h.line+1) ?? text.length;
    const end = headings[i+1] ? lines.lineStart(headings[i+1].line) : text.length;
    return {...h,hint:links.excerpt(text,syntax,start,Math.min(start+108,end)).replace(/\s+/g,' ').slice(0,58)};
  });
}

function preview(text,syntax,fragment) {
  let start=0,end=text.length,section;
  if (fragment) {
    const {headings,htmlAnchors} = analyze(text,syntax,true);
    section = htmlAnchors.get(fragment) || heading(headings,fragment);
    if (!section) return {problem:'section'};
    const li = new MF.LineIndex(text);
    start = section.offset ?? li.lineStart(section.line);
    const next = section.offset == null && headings.find(h=>h.line>section.line);
    if (next) end = li.lineStart(next.line);
  }
  return {text:links.excerpt(text,syntax,start,end),section};
}

module.exports = {Library,inside,checkedPath,snapshot,unchanged,outline,preview};
