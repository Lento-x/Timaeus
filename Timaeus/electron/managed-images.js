'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Use the renderer's spelling, including ./ and a possible fragment.
// Load the full inline grammar only when a manuscript mentions an asset.
function imageGrammar() {
  require('../js/inline');
  return globalThis.MF.inline;
}

// A small sliced filename kept for Undo can retain an entire manuscript.
// The managed filename pattern accepts ASCII only.
const detachedName = name => Buffer.from(name,'ascii').toString('ascii');

// Limit the total expansion of temporary images in the single HTML page,
// including repetitions. Saved images remain ordinary relative URLs.
const MAX_EMBEDDED = 32*1024*1024;
function checkSize(length,budget) {
  if (length > budget) throw Object.assign(new Error('暂存图片过大。'),{code:'image-limit'});
}

// A source may already contain assets before the first paste in this session.
// Keep only possible names for undo across Save As. This grants no file read:
// references() must still find a real image in the snapshot being published.
function originalNames(text) {
  if (!text?.includes('.assets/timaeus-')) return;
  const names = new Set();
  for (const [,name] of text.matchAll(new RegExp(imageGrammar().assetName.source,'g'))) {
    if (!names.has(name)) names.add(detachedName(name));
  }
  if (names.size) return names;
}

async function references(text,syntax) {
  if (!text.includes('.assets/timaeus-')) return new Map();
  require('../js/lexer');
  const {managedImage} = imageGrammar();
  require('../js/containers');
  const {MF} = globalThis;
  const files = new Map(), opts = MF.markdownSyntax(syntax || {});
  const {li,blocks} = text.length > 512*1024 ?
    await MF.lexChunked(text,null,4096,null,opts) : MF.lex(text,opts);
  opts.refs = MF.collectRefDefs(li,blocks);
  opts.forPlainText = true;
  opts.onImage = url => {
    const match = managedImage.exec(url);
    if (match) files.set(match[1],match[2]);
  };
  function* visit() {
    for (let i=0;i<blocks.length;i++) {
      if (i && !(i%512)) yield;
      const b = blocks[i];
      if (!b.commentTrailing && !/^(paragraph|heading|list|quote|table|footnote|math)$/.test(b.type)) continue;
      const raw = MF.blockText(li,b);
      if (!raw.includes('![')) continue;
      const {runs,objects} = MF.containers.inlineMap(b,raw.replace(/\r?\n$/,''),opts);
      for (const run of runs) if (run?.src.includes('![')) MF.inline.render(run.src,opts);
      for (const object of objects) if (object.inline) MF.inline.render(object.inline,opts);
    }
    return files;
  }
  return MF.work.inSlices(visit(),()=>true);
}

async function ensureDirectory(dir) {
  await fs.mkdir(dir, { recursive: true });
  if ((await fs.lstat(dir)).isSymbolicLink()) throw new Error('图片目录是链接，请选择其他保存位置。');
}

async function publish(dir, name, bytes) {
  await ensureDirectory(dir);
  const file = path.join(dir, name);
  const tmp = path.join(dir, '.image-' + randomUUID());
  try {
    await fs.writeFile(tmp, bytes, { flag: 'wx' });
    // A hard link publishes complete bytes without replacing an existing file.
    try { await fs.link(tmp, file); }
    catch (error) {
      if (['ENOTSUP', 'EPERM', 'ENOSYS', 'EINVAL'].includes(error.code)) {
        await fs.copyFile(tmp, file, fs.constants.COPYFILE_EXCL);
      } else throw error;
    }
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!(await fs.lstat(file)).isFile() || !(await fs.readFile(file)).equals(bytes)) {
      throw new Error('目标目录已有不同内容的同名图片，已取消保存。');
    }
    return false;
  } finally { await fs.unlink(tmp).catch(() => {}); }
  return true;
}

function createManagedImages(cache) {
  const folder = file => path.join(file ? path.dirname(file) : cache, '.assets');
  async function originsFor(text, syntax, pending) {
    if (!pending.size || typeof text !== 'string') return;
    const files = await references(text,syntax);
    const used = [];
    for (const [name,source] of pending) {
      if (files.has(name)) used.push([name,source ?? null]);
    }
    return used.length ? used : undefined;
  }
  async function paste(file, bytes, extension) {
    if (!bytes.length || !/^(png|jpeg|jpg|gif|bmp|webp|avif|svg|svgxml|tiff|ico)$/i.test(extension)) {
      throw new Error('不支持的图片格式或图片为空。');
    }
    const name = 'timaeus-' + digest(bytes) + '.' + extension.toLowerCase().replace('svgxml', 'svg');
    const dir = folder(file);
    await publish(dir, name, bytes);
    return { src: '.assets/' + name, path: path.join(dir,name), assetBase: pathToFileURL(path.dirname(dir) + path.sep).href };
  }
  async function verifiedImage(origin, name, hash, budget = Infinity, valid) {
    const file = path.join(origin, name);
    let bytes;
    try {
      if ((await fs.lstat(origin)).isSymbolicLink()) throw new Error('原图片目录是链接，请核对图片后再另存。');
      const stat = await fs.lstat(file);
      if (!stat.isFile()) throw new Error('原图片不是普通文件，已取消保存。');
      checkSize(stat.size,budget);
      if (valid && !valid()) return null;
      bytes = await fs.readFile(file);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      throw Object.assign(new Error('找不到随稿图片。请补回图片后重试，或先将源码复制到新文稿保留文字。\n'+file),{code:e.code});
    }
    if (valid && !valid()) return null;
    checkSize(bytes.length,budget);
    if (digest(bytes) !== hash) throw Object.assign(
      new Error('原图片内容已改变，请核对后重新插入。\n'+file),{code:'image-changed'});
    return bytes;
  }
  async function copyImage(origin, to, name, hash) {
    const bytes = await verifiedImage(origin,name,hash);
    return origin !== to && publish(to, name, bytes);
  }

  // Never accept a renderer path. Require both a real Markdown image in
  // the frozen manuscript and an origin granted to this window.
  async function embed(html,{key,names,text,syntax},origins,valid) {
    if (!valid() || typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key) ||
        typeof text !== 'string' || !Array.isArray(names) || !names.length) return;
    const prefix = 'timaeus-asset-'+key+'-';
    if (text.includes(prefix)) return;
    const files = await references(text,syntax);
    const {managedImage} = imageGrammar();
    const pattern = new RegExp(prefix+'(0|[1-9]\\d*)/','g');
    const counts = new Map(), urls = [];
    for (const [,i] of html.matchAll(pattern)) counts.set(+i,(counts.get(+i)||0)+1);
    if (counts.size !== names.length) return;
    let budget = MAX_EMBEDDED;
    for (let i=0;i<names.length;i++) {
      const match = managedImage.exec(names[i]), count = counts.get(i);
      if (!match || !count || !valid()) return;
      const [,name,hash] = match;
      if (names[i] !== '.assets/'+name || !origins.has(name) || files.get(name)!==hash) return;
      const ext = path.extname(name).slice(1);
      const mime = ({svg:'svg+xml',jpg:'jpeg',ico:'x-icon'})[ext] || ext;
      const head = 'data:image/'+mime+';base64,';
      // Base64 consumes four characters per started three-byte group.
      const limit = Math.floor((budget/count-head.length)/4)*3;
      const bytes = await verifiedImage(folder(origins.get(name)),name,hash,limit,valid);
      if (!bytes?.length) return;
      urls.push(head+bytes.toString('base64'));
      budget -= urls[i].length*count;
    }
    return valid() ? html.replace(pattern,(_,i)=>urls[+i]) : null;
  }
  async function prepare(source, target, text, syntax, origins, onCopy) {
    const from = folder(source), to = folder(target);
    // A new manuscript can share an asset folder with the old one.
    // Verify the image even when no copy is needed, including a return
    // to the original folder after undo. Keep ordinary saves local.
    const sameFile = source === target;
    if (sameFile && (!origins?.size || (origins.size < 5 &&
        ![...origins.keys()].some(name=>text.includes(name))))) return;
    const files = await references(text,syntax);
    for (const [name,hash] of files) {
      // With no source folder the only usable pictures are the ones
      // actually pasted into or recovered with this document.
      if (!source && origins && !origins.has(name)) throw Object.assign(
        new Error('这份文稿没有对应的随稿图片。请重新插入图片，或先复制源码保留文字。'),{code:'ENOENT'});
      const origin = origins?.has(name) ? folder(origins.get(name)) : from;
      if (sameFile && origin === to) continue;
      if (await copyImage(origin,to,name,hash)) onCopy?.(to);
    }
    return files;
  }
  async function restore(source, text, syntax, origins) {
    const files = await references(text,syntax);
    const to = folder(null);
    const unavailable = new Set();
    // Check cache-only images too. Keep missing references pending so an
    // undo cannot silently publish a broken link. Recover the other images.
    for (const [name,hash] of files) {
      const origin = folder(origins.has(name) ? origins.get(name) : source);
      try { await copyImage(origin,to,name,hash); }
      catch { unavailable.add(detachedName(name)); }
    }
    return {names:Array.from(files.keys(),detachedName),unavailable};
  }
  return { paste, prepare, restore, originsFor, originalNames, embed, cacheBase: pathToFileURL(cache + path.sep).href };
}
module.exports = { createManagedImages };
