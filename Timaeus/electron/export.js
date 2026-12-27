/* Desktop exports keep their own destination and version, never the
 * manuscript's save state. PDF and paper use the same isolated print page. */
'use strict';
const {ipcMain,BrowserWindow,dialog} = require('electron');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {fileURLToPath,pathToFileURL} = require('node:url');
const {randomUUID} = require('node:crypto');
const mathSheet = require('../js/math-sheet');
const prepareHtml = mathSheet(file => fsp.readFile(
  path.join(__dirname,'..',file),
  file.endsWith('.css') ? 'utf8' : 'base64'
));

// Only the renderer's per-export base is substituted. Relative URL tails
// already contain the original escaping, query and fragment.
function rebaseHtml(html,file,base,warnings) {
  if (!base || !/^timaeus-[a-f0-9-]{36}\/$/.test(base.marker)) return html;
  const folder = fileURLToPath(base.url);
  const rel = path.relative(path.dirname(file),folder);
  if (path.isAbsolute(rel)) {
    // A link cannot cross volumes as a relative URL. Only attributes
    // produced with this export's random marker are eligible for removal.
    const labels = html.replace(new RegExp(' href="'+base.marker+'[^"]*"','g'),'');
    if (labels.length !== html.length) {
      warnings.push('网页与原稿不在同一磁盘。跨盘的相对链接将只保留文字。要保留链接，请在原稿所在磁盘导出。');
      html = labels;
    }
    if (html.includes(base.marker)) warnings.push('跨盘引用图片等资源会在网页中写入本机绝对路径。要使用相对路径，请在原稿所在磁盘导出。');
  }
  const prefix = path.isAbsolute(rel)
    ? pathToFileURL(folder).href.replace(/\/?$/, '/').replace(/&/g,'&amp;')
    : rel ? rel.split(path.sep).map(encodeURIComponent).join('/')+'/' : './';
  return html.replaceAll(base.marker,() => prefix);
}

async function exportWriter(file,owner,store,windowManager,valid) {
  function available() {
    if (windowManager?.findWindowByFile?.(file)) {
      throw new Error('目标文件正在 Timaeus 中打开。请换一个导出文件名，原稿未改动。');
    }
    return owner && !owner.isDestroyed() && (!valid || valid());
  }
  available();
  const write = await store.prepareExport(file,available);
  return async data => {
    const result = await write(data);
    if (result.error) return result;
    return { path:file, name:path.basename(file), bytes:result.bytes };
  };
}

// Check local paths only. This preflight never downloads images. Repeated
// references count separately on the page but need just one local check.
async function checkImages(images,file,base) {
  const local = new Map(), missing = new Set();
  let absent = 0, external = 0;
  for (const src of images) {
    if (!src || src.startsWith('#')) { absent++; continue; }
    try {
      const url = base?.marker && src.startsWith(base.marker)
        ? new URL(src.slice(base.marker.length),base.url) : new URL(src,pathToFileURL(file));
      if (url.protocol !== 'file:' || url.hostname || url.pathname.startsWith('//')) { external++; continue; }
      const p = fileURLToPath(url);
      local.set(p,(local.get(p)||0)+1);
    } catch (_) { absent++; }
  }
  for (const [p,count] of local) {
    const stat = await fsp.stat(p).catch(() => null);
    if (stat?.isFile() && stat.size) continue;
    absent += count;
    if (missing.size < 3) missing.add(path.basename(p));
  }
  return [
    absent && absent+' 张图片的本地文件为空、缺失或无法核对。'+[...missing].join('、'),
    external && external+' 张图片依赖外部地址，离线时可能无法显示。'
  ].filter(Boolean);
}

async function confirmIssues(owner,format,file,warnings,hasPaths = true) {
  if (!owner || owner.isDestroyed()) return false;
  if (!warnings.length) return true;
  const action = format === '打印' ? '打印' : '导出 '+format;
  const note = format !== 'HTML' ? '只印入已加载的图片。'
    : hasPaths && '移动网页时请一起移动按路径引用的本地图片，并保留相对位置。';
  const {response} = await dialog.showMessageBox(owner,{
    type:'warning',title:action,message:format==='打印'?'打印前请核对内容':'请核对即将导出的 '+format+' 文件',
    detail:[file,...warnings,note].filter(Boolean).join('\n\n'),
    buttons:['取消',format==='打印'?'继续打印':'继续导出'],defaultId:0,cancelId:0,noLink:true
  });
  return response === 1 && !owner.isDestroyed();
}

async function printHtml(html,owner,file,write,warnings) {
  const tmp = path.join(os.tmpdir(),'markflow-print-'+randomUUID()+'.html');
  let w,timer,ready,failed;
  const imagesReady = new Promise((resolve,reject) => { ready = resolve; failed = reject; });
  function onReady(event,missing) {
    if (!w || w.isDestroyed() || event.sender !== w.webContents || event.senderFrame !== w.webContents.mainFrame) return;
    ready(missing ? missing+' 张图片未能加载，请检查文件路径或网络。' : '');
  }
  try {
    await fsp.writeFile(tmp,html,'utf8');
    w = new BrowserWindow({show:false,webPreferences:{
      offscreen:true,contextIsolation:true,nodeIntegration:false,sandbox:true,
      preload:path.join(__dirname,'print-preload.js')
    }});
    w.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    ipcMain.on('print:ready',onReady);
    // A remote image can delay load indefinitely. Start the deadline when parsed.
    w.webContents.once('dom-ready',() => {
      timer = setTimeout(() => ready('部分资源加载超时，请核对图片和公式。'),5000);
    });
    w.loadFile(tmp).catch(failed);
    const warning = await imagesReady;
    if (warning) warnings.push(warning);
    if (!await confirmIssues(owner,write?'PDF':'打印',file,warnings)) return null;
    if (write) {
      const data = await w.webContents.printToPDF({printBackground:true,pageSize:'A4'});
      return {...await write(data),warning};
    }
    return await new Promise((resolve,reject) => {
      w.webContents.print({printBackground:true},(success,reason) => {
        if (success || /cancel/i.test(reason || '')) resolve({printed:success,cancelled:!success,warning});
        else reject(new Error(reason || '打印失败'));
      });
    });
  } finally {
    clearTimeout(timer);
    ipcMain.removeListener('print:ready',onReady);
    try { w?.destroy(); } catch (_) {}
    try { await fsp.unlink(tmp); } catch (_) {}
  }
}

function registerExportIPC({handle,senderWin,windowManager,store,embedImages}) {
  async function publish(a,event,format) {
    const owner = senderWin(event), html = format === 'HTML';
    const warnings = a.report?.warnings || [];
    const portable = html && a.report?.portable;
    const embed = portable && embedImages?.(event,portable);
    if (portable && !embed) return {error:'文稿已切换或无法核对暂存图片，未导出。'};
    if (format === '打印') return printHtml(await prepareHtml(a.html),owner,null,null,warnings);
    const result = await dialog.showSaveDialog(owner,{
      title:html ? '导出' : '导出 PDF',
      defaultPath:a.defaultName || (html ? 'document.html' : (a.title || 'document')+'.pdf'),
      buttonLabel:html?'导出 HTML':'导出 PDF',
      filters:html ? a.filters || [{name:'HTML 网页',extensions:['html']}] : [{name:'PDF 文档',extensions:['pdf']}]
    });
    const file = result.filePath;
    if (result.canceled || !file || owner.isDestroyed() || (embed && !embed.valid())) return null;
    // Pin the version *before* checking resources or asking for confirmation.
    const write = await exportWriter(file,owner,store,windowManager,embed?.valid);
    if (!html) return printHtml(await prepareHtml(a.html),owner,file,write,warnings);
    const missing = await checkImages(a.report?.images || [],file,a.base);
    let page = rebaseHtml(a.text,file,a.base,missing);
    if (portable) {
      try { page = await embed(page); }
      catch (err) {
        if (err.code === 'image-limit') return {error:'暂存图片嵌入网页后会超过 32 MiB，未导出。请先保存文稿，再导出网页并随附图片文件夹。'};
        if (err.code === 'ENOENT') return {error:'找不到暂存图片，未导出。请补回原图或重新插入。'};
        if (err.code === 'image-changed') return {error:'暂存图片的内容已改变，未导出。请核对原图后重新插入。'};
        page = null;
      }
      if (!page) return {error:'无法核对暂存图片，未导出。请检查图片路径或用 Markdown 图片语法重新插入。'};
      warnings.push('有 '+portable.names.length+' 张图片尚未随稿保存，将嵌入网页。导出后请打开网页，检查图片能否正常显示。');
    }
    if (!await confirmIssues(owner,format,file,warnings.concat(missing),!!a.report?.images?.length)) return null;
    const saved = await write(await prepareHtml(page));
    return {...saved,warning:missing.join(' ')};
  }
  handle('doc:export',(a,e)=>publish(a,e,'HTML'));
  handle('doc:pdf',(a,e)=>publish(a,e,'PDF'));
  handle('doc:print',(a,e)=>publish(a,e,'打印'));
}

module.exports = {registerExportIPC,rebaseHtml};
