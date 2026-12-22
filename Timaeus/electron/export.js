/* Desktop exports keep their own destination and version, never the
 * manuscript's save state. PDF and paper use the same isolated print page. */
'use strict';
const {ipcMain,BrowserWindow,dialog} = require('electron');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {fileURLToPath,pathToFileURL} = require('node:url');
const {randomUUID} = require('node:crypto');
let katexCssPromise = null;

async function prepareHtml(html) {
  if (!html || html.indexOf('<!-- MARKFLOW_KATEX -->') < 0) return html;
  if (!katexCssPromise) {
    katexCssPromise = (async () => {
      const base = path.join(__dirname, '..', 'node_modules', 'katex', 'dist');
      let css = await fsp.readFile(path.join(base, 'katex.min.css'), 'utf8');
      const matches = Array.from(css.matchAll(/url\((['"]?)(fonts\/[^)'"\s]+)\1\)/g));
      const seen = new Set();
      for (const m of matches) {
        if (seen.has(m[0])) continue;
        seen.add(m[0]);
        const data = await fsp.readFile(path.join(base, m[2]));
        const mime = /\.woff2$/i.test(m[2]) ? 'font/woff2' : /\.woff$/i.test(m[2]) ? 'font/woff' : 'font/ttf';
        css = css.split(m[0]).join('url(data:' + mime + ';base64,' + data.toString('base64') + ')');
      }
      return css;
    })().catch(e => { katexCssPromise = null; throw e; });
  }
  return html.replace('<!-- MARKFLOW_KATEX -->', '<style>' + await katexCssPromise + '</style>');
}

// Only the renderer's per-export base is substituted. Relative URL tails
// already contain the original escaping, query and fragment.
function rebaseHtml(html,file,base) {
  if (!base || !/^timaeus-[a-f0-9-]{36}\/$/.test(base.marker)) return html;
  const folder = fileURLToPath(base.url);
  const rel = path.relative(path.dirname(file),folder);
  const prefix = path.isAbsolute(rel)
    ? pathToFileURL(folder).href.replace(/\/?$/, '/').replace(/&/g,'&amp;')
    : rel ? rel.split(path.sep).map(encodeURIComponent).join('/')+'/' : './';
  return html.replaceAll(base.marker,() => prefix);
}

async function exportWriter(file,owner,store,windowManager) {
  function available() {
    if (windowManager?.findWindowByFile?.(file)) {
      throw new Error('目标文件正在 Timaeus 中打开。请换一个导出文件名，原稿未改动。');
    }
    return owner && !owner.isDestroyed();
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

async function confirmIssues(owner,format,file,warnings) {
  if (!owner || owner.isDestroyed()) return false;
  if (!warnings.length) return true;
  const action = format === '打印' ? '打印' : '导出 '+format;
  const note = format === 'HTML' ? '图片仍按路径引用。移动网页时请一起移动图片并保留目录关系。'
    : '只印入已加载的图片。';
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

function registerExportIPC({handle,senderWin,windowManager,store}) {
  async function publish(a,event,format) {
    const owner = senderWin(event), html = format === 'HTML';
    const warnings = a.report?.warnings || [];
    if (format === '打印') return printHtml(await prepareHtml(a.html),owner,null,null,warnings);
    const result = await dialog.showSaveDialog(owner,{
      title:html ? '导出' : '导出 PDF',
      defaultPath:a.defaultName || (html ? 'document.html' : (a.title || 'document')+'.pdf'),
      buttonLabel:html?'导出 HTML':'导出 PDF',
      filters:html ? a.filters || [{name:'HTML 网页',extensions:['html']}] : [{name:'PDF 文档',extensions:['pdf']}]
    });
    const file = result.filePath;
    if (result.canceled || !file || owner.isDestroyed()) return null;
    // Pin the version *before* checking resources or asking for confirmation.
    const write = await exportWriter(file,owner,store,windowManager);
    if (!html) return printHtml(await prepareHtml(a.html),owner,file,write,warnings);
    const missing = await checkImages(a.report?.images || [],file,a.base);
    if (!await confirmIssues(owner,format,file,warnings.concat(missing))) return null;
    const saved = await write(await prepareHtml(rebaseHtml(a.text,file,a.base)));
    return {...saved,warning:missing.join(' ')};
  }
  handle('doc:export',(a,e)=>publish(a,e,'HTML'));
  handle('doc:pdf',(a,e)=>publish(a,e,'PDF'));
  handle('doc:print',(a,e)=>publish(a,e,'打印'));
}

module.exports = {registerExportIPC};
