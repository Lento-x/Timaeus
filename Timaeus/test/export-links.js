'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {fileURLToPath} = require('node:url');
const {BrowserWindow, nativeImage} = require('electron');

// A wrong relative base can still point to an existing file. Put a decoy
// beside each page, move the whole tree and let Chromium resolve the URLs.
module.exports = async function ({run,rec,dialog,dir,moveExport}) {
  const work = fs.mkdtempSync(path.join(dir,'搬迁 '));
  const root = path.join(work,'初始'), moved = path.join(work,'交付');
  const from = '原稿 #+% &', to = '单页', appendix = '附录 一.md', image = '候选图.png';
  const png = nativeImage.createFromPath(path.join(__dirname,'..','assets','icon.png'));
  for (const folder of [from,to]) {
    const src = folder === from;
    fs.mkdirSync(path.join(root,folder),{recursive:true});
    fs.writeFileSync(path.join(root,folder,appendix),src?'## 北岸':'## 同名');
    fs.writeFileSync(path.join(root,folder,image),png.resize({width:src?48:96}).toPNG());
  }
  const file = path.join(root,from,'原稿.md');
  const raw = '\ufeff'+['[直接](<./附录 一.md#北岸>)。见[间接][册]。',
    '[册]: ./附录%20一.md?q=1&x=2#北岸',
    '<figure><img alt="候选" src="./候选图.png"><figcaption>[图注](<./附录 一.md#北岸>)</figcaption></figure>',
    '<div><a HREF="./附录 一.md#北岸">内嵌</a></div>',
    '<div><img alt="候选" srcset="./候选图.png 1x"></div>'].join('\r\n\r\n');
  fs.writeFileSync(file,raw);
  const previous = dialog.showSaveDialog, message = dialog.showMessageBox;
  const original = await run('__app.settings.noteLinks');
  let review;
  try {
    dialog.showMessageBox = async (_win,opts) => {review=opts;return {response:0};};
    for (const on of [false,true]) {
      const filePath = path.join(root,to,on+'.html');
      dialog.showSaveDialog = async () => ({filePath,canceled:false});
      const ok = await run('('+ (async (file,on) => {
        const a = __app;
        a.settings.noteLinks = on;
        await a.openDoc(await PF.read(file));
        return a.renderOpts().noteLinks===on && await a.exportHtml() && !a.dirty;
      })+')('+JSON.stringify(file)+','+on+')');
      rec('export portable links, note associations '+on,ok && !review && fs.readFileSync(file,'utf8')===raw,review);
    }
    await moveExport(root,moved);
    const page = new BrowserWindow({show:false,webPreferences:{
      sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false
    }});
    try {
      for (const on of [false,true]) {
        await page.loadFile(path.join(moved,to,on+'.html'));
        const data = await page.webContents.executeJavaScript('('+(async () => {
          const img = document.images[0];
          await img.decode().catch(()=>{});
          return {width:img.naturalWidth,images:document.images.length,
            literal:document.body.textContent.includes('<div><a HREF=')&&document.body.textContent.includes('srcset='),
            links:Array.from(document.links,a=>({
            href:a.href,relative:!a.getAttribute('href').startsWith('file:'),query:a.search,
            section:decodeURIComponent(a.hash)
          }))};
        })+')()');
        const correct = path.join(moved,from,appendix);
        rec('the moved page resolves all three links and the right picture, associations '+on,
          data.width===48 && data.images===1 && data.literal && data.links.length===3 && data.links.every((l,i)=>
            l.relative && fileURLToPath(l.href)===correct && l.section==='#北岸' && l.query===(i===1?'?q=1&x=2':'')),data);
      }
    } finally { page.destroy(); }
  } finally {
    dialog.showSaveDialog = previous;
    dialog.showMessageBox = message;
    await run('__app.settings.noteLinks='+JSON.stringify(original));
  }
};
