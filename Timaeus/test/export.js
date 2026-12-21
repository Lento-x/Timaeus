'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {BrowserWindow} = require('electron');

// A published page has no preload or access to the application. Move the
// folder before reopening it so an absolute path cannot make the test pass.
async function readPage(file) {
  const page = new BrowserWindow({show:false,width:600,height:620,webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false
  }});
  try {
    await page.loadFile(file);
    return await page.webContents.executeJavaScript('('+(async () => {
      const images = Array.from(document.images);
      for (const image of images) image.loading = 'eager';
      await Promise.allSettled(images.map(img => img.decode()));
      await document.fonts.ready;
      const all = selector => Array.from(document.querySelectorAll(selector));
      const ids = all('[id]').map(el => el.id);
      const links = all('a[href^="#"]');
      const target = link => document.getElementById(decodeURIComponent(link.hash.slice(1)));
      const notes = all('.mf-footnote-def a').map(link => target(link)?.id);
      const appendix = document.querySelector('a[href*="q=1"]');
      return {
        snapshot:document.body.textContent.includes('甲乙') && !document.body.textContent.includes('甲中乙'),
        refs:links.length === 5 && links.every(link => !link.target && target(link)) && new Set(ids).size === ids.length &&
          notes.length === 2 && new Set(notes).size === 2 && document.querySelector('.mf-footnote-def').innerText.includes('[岸]'),
        offline:images.length === 2 && images.every(i => i.naturalWidth && !i.getAttribute('src').includes('file:')) &&
          appendix?.search === '?q=1&x=2' && decodeURIComponent(appendix.hash) === '#结论' && !appendix.getAttribute('href').startsWith('file:'),
        clean:!all('*').some(el => el.getAttributeNames().some(k => k.startsWith('data-mf-'))) &&
          !document.querySelector('button,script,[contenteditable]'),
        math:!!document.querySelector('.katex') && document.fonts.check('14px KaTeX_Main'),
        diagram:!!document.querySelector('.mf-mermaid svg') && !document.body.textContent.includes('flowchart LR'),
        width:document.documentElement.scrollWidth === document.documentElement.clientWidth &&
          all('pre,td').every(el => el.scrollWidth <= el.clientWidth+1) && document.querySelector('tbody').rows.length === 50
      };
    })+')()');
  } finally { page.destroy(); }
}

module.exports = async function ({run,rec,dialog,dir,sendChars}) {
  const work = fs.mkdtempSync(path.join(dir,'导出 '));
  const root = path.join(work,'初始'), from = path.join(root,'资料 #+% &'), to = path.join(root,'预览');
  fs.mkdirSync(from,{recursive:true});
  fs.mkdirSync(to);
  const doc = path.join(from,'原稿.md'), html = path.join(to,'文章.html'), pdf = path.join(work,'分页.pdf');
  fs.copyFileSync(path.join(__dirname,'..','assets','icon.png'),path.join(from,'水位 图#.png'));
  const url = './水位%20图%23.png';
  const raw = [
    '甲乙。参照[下节](#石阶%20A)和[附录](附录.md?q=1&x=2#结论)。[^岸]',
    '[^岸]: 岸边的零点。','## 石阶 A','- [x] 复核。[^岸]',
    '![读数][图]','[图]: '+url,'<div><img width="60" alt="内嵌" src="'+url+'"></div>',
    '$$\nx^2\n$$','~~~mermaid\nflowchart LR\nA[测量] --> B[誊写]\n~~~',
    '~~~js\nconst id = "'+'x'.repeat(220)+'";\n~~~',
    '记录号 | 备注\n--- | ---\n'+Array.from({length:50},(_,i)=>'M'+(100+i)+' | '+(i===21?'A'.repeat(110):'苔痕')).join('\n')
  ].join('\n\n').replaceAll('\n','\r\n');
  fs.writeFileSync(doc,'\ufeff'+raw);
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const previous = dialog.showSaveDialog;
  try {
    dialog.showSaveDialog = async () => ({filePath:html,canceled:false});
    const copy = await call(async (file,src) => {
      const a = window.__app, e = a.editor;
      a.setMode('live');
      await a.openDoc(await PF.read(file));
      e.selectDocument();
      const payload = e.extractDocSelectionPayload();
      e.clearDocSelection(true);
      const render = mermaid.render;
      let resume;
      const untilTyped = new Promise(resolve => { resume=resolve; });
      mermaid.render = async function (id,...args) {
        if (id.startsWith('mmd-export-')) await untilTyped;
        return render.call(this,id,...args);
      };
      const exported = a.exportHtml();
      window.finishExport = async () => {
        try { resume(); return await exported; }
        finally { mermaid.render=render; delete window.finishExport; }
      };
      e.enter(0);
      getSelection().collapse(e.activeView().querySelector('p').firstChild,1);
      return payload.markdown === src && !/data-mf-|contenteditable/.test(payload.html) && payload.text.includes('甲乙');
    },doc,raw);
    rec('copy contains prose and original Markdown without editor helpers',copy);
    await sendChars('中');
    const frozen = await call(async src => {
      const a = window.__app;
      return await window.finishExport() && a.serialize() === src.replace('甲乙','甲中乙') &&
        a.dirty && !!a.undo() && a.serialize() === src && !a.dirty;
    },raw);
    rec('typing during diagram export keeps the new draft and undo independent',frozen);
    const moved = path.join(work,'搬迁后');
    fs.renameSync(root,moved);
    const page = await readPage(path.join(moved,'预览','文章.html'));
    for (const [key,ok] of Object.entries(page)) rec('standalone HTML '+key,ok,page);

    dialog.showSaveDialog = async () => ({filePath:pdf,canceled:false});
    const warning = await call(async () => {
      const a = window.__app;
      const ok = await a.exportPdf();
      return {ok,message:a.dom.toast.textContent,dirty:a.dirty};
    });
    rec('missing images in print output are disclosed, manuscript remains unchanged',
      warning.ok && /2 张图片/.test(warning.message) && !warning.dirty &&
      fs.readFileSync(pdf).subarray(0,5).toString()==='%PDF-' &&
      fs.readFileSync(path.join(moved,path.relative(root,doc)),'utf8')==='\ufeff'+raw,warning);
    const bad = path.join(work,'草图.html');
    dialog.showSaveDialog = async () => ({filePath:bad,canceled:false});
    const error = await call(async () => {
      const a = window.__app;
      await a.openText('~~~mermaid\nunfinished <草图>\n~~~\n','草图.md',null);
      const ok = await a.exportHtml();
      return {ok,message:a.dom.toast.textContent,dirty:a.dirty};
    });
    rec('failed diagram preserves its literal source and explains the fallback',
      error.ok && /保留源码/.test(error.message) && !error.dirty &&
      fs.readFileSync(bad,'utf8').includes('unfinished &lt;草图&gt;'),error);
  } finally {
    dialog.showSaveDialog=previous;
    await run('window.finishExport?.()');
  }
};
