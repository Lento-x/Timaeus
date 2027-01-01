'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {BrowserWindow,shell} = require('electron');

// A published page has no preload or access to the application. Move the
// folder before reopening it so an absolute path cannot make the test pass.
async function readPage(file,inspect) {
  const page = new BrowserWindow({show:false,width:600,height:620,webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false
  }});
  try {
    await page.loadFile(file);
    if (inspect) return await page.webContents.executeJavaScript('('+inspect+')()');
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

module.exports = async function ({run,rec,dialog,dir,sendChars,moveExport}) {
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
    '![读数][图]','[图]: '+url,'<figure><img width="60" alt="内嵌" src="'+url+'"><figcaption>内嵌的图</figcaption></figure>',
    '$$\nx^2\n$$','~~~mermaid\nflowchart LR\nA[测量] --> B[誊写]\n~~~',
    '~~~js\nconst id = "'+'x'.repeat(220)+'";\n~~~',
    '记录号 | 备注\n--- | ---\n'+Array.from({length:50},(_,i)=>'M'+(100+i)+' | '+(i===21?'A'.repeat(110):'苔痕')).join('\n')
  ].join('\n\n').replaceAll('\n','\r\n');
  fs.writeFileSync(doc,'\ufeff'+raw);
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const previous = dialog.showSaveDialog, message = dialog.showMessageBox, reveal=shell.showItemInFolder;
  let choice = 0, review, revealed;
  try {
    dialog.showMessageBox = async (_win,opts) => {
      review=opts;
      return {response:choice};
    };
    shell.showItemInFolder = file => { revealed=file; };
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
      return await window.finishExport() && a.readDraft() === src.replace('甲乙','甲中乙') &&
        a.dirty && !!a.undo() && a.readDraft() === src && !a.dirty;
    },raw);
    rec('typing during diagram export keeps the new draft and undo independent',frozen);
    const last=await call(async()=>{
      const a=__app;
      await a.dispatch('export');
      const menu=document.getElementById('export-menu'),item=menu.querySelector('[data-act="revealExport"]');
      const state={visible:!!item?.offsetWidth,path:item?.title,info:menu.innerText,source:a.filePath};
      await a.dispatch('revealExport');a.closeMenus();return state;
    });
    rec('healthy export keeps resource terms visible and reveals only the exported file',
      !review&&last.visible&&last.path===html&&last.info.includes('图片')&&revealed===html&&last.source===doc,last);
    const moved = path.join(work,'搬迁后');
    await moveExport(root,moved);
    const page = await readPage(path.join(moved,'预览','文章.html'));
    for (const [key,ok] of Object.entries(page)) rec('standalone HTML '+key,ok,page);

    const missing=path.join(work,'缺图.html');
    dialog.showSaveDialog = async () => ({filePath:missing,canceled:false});
    const stopped=await call(()=>__app.exportHtml());
    rec('HTML missing image review, cancel before creating the destination',
      !stopped&&!fs.existsSync(missing)&&review?.defaultId===0&&review.cancelId===0&&
      review.detail.includes(missing)&&review.detail.includes('2 张')&&review.detail.includes('水位 图#.png'),review);
    dialog.showMessageBox = async (_win,opts) => {
      fs.writeFileSync(missing,'外部新稿');return {response:1};
    };
    const raced=await call(()=>__app.exportHtml());
    rec('destination written by someone else during review survives the confirmation',
      !raced&&fs.readFileSync(missing,'utf8')==='外部新稿');
    review=null;
    dialog.showMessageBox = async (_win,opts) => {review=opts;return {response:choice}};
    dialog.showSaveDialog = async () => ({filePath:pdf,canceled:false});
    const stoppedPdf=await call(()=>__app.exportPdf());
    rec('PDF missing image review precedes publication',
      !stoppedPdf&&!fs.existsSync(pdf)&&review?.detail.includes(pdf)&&review.detail.includes('2 张'),review);
    choice=1;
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
    review=null;
    dialog.showSaveDialog = async () => ({filePath:bad,canceled:false});
    const error = await call(async () => {
      const a = window.__app;
      await a.openText('~~~mermaid\nunfinished <草图>\n~~~\n\n未完成 $\\frac{x$。\n','草图.md',null);
      const stale=!!document.querySelector('[data-act="revealExport"]')?.title;
      const ok = await a.exportHtml();
      return {ok,message:a.dom.toast.textContent,dirty:a.dirty,stale};
    });
    rec('failed diagram preserves its literal source and explains the fallback',
      error.ok && /保留源码/.test(error.message) && !error.dirty && !error.stale &&
      review?.detail.includes('图表')&&review.detail.includes('公式')&&
      fs.readFileSync(bad,'utf8').includes('unfinished &lt;草图&gt;'),{error,review});
    for (const [kind,partial] of [['comment','<div>\n轻舟<!-- 内部校记'],['attribute','<div\n title="轻舟'],
      ['details','<details>\n<summary>轻舟</summary><!-- 内部校记']]) {
      const name=path.join(work,kind+'.html');
      const text=partial+'\n\n## 下一节\n\n江陵。\n';
      dialog.showSaveDialog=async()=>({filePath:name,canceled:false});
      review=null;
      const result=await call(async text=>{
        const a=__app;await a.openText(text,'未完.md',null);
        const issue=a.dom.content.querySelector('[data-mf-error]')?.dataset.mfError;
        return {issue,ok:await a.exportHtml(),clean:!a.dirty&&a.doc.serialize()===text};
      },text);
      const visible=await call(html=>{
        const body=new DOMParser().parseFromString(html,'text/html').body;
        const title=body.querySelector('h2');
        return {title:title?.textContent,hidden:!!title?.closest('details'),tail:body.textContent.includes('江陵'),leaked:body.textContent.includes('内部校记')};
      },fs.readFileSync(name,'utf8'));
      rec('unfinished HTML '+kind+' cannot swallow the following chapter',
        result.ok&&result.clean&&result.issue?.includes('第 2 行')&&review?.detail.includes('HTML 区块')&&
        visible.title==='下一节'&&!visible.hidden&&visible.tail&&!visible.leaked,{result,visible,review});
    }

    // A good preview can outlive the file on disk. Damage just this temporary
    // copy after it has loaded. Also check an embedded image and an alternate
    // candidate, without handing the full data URL to the warning dialog.
    const image=path.join(work,'船 影.png'),source=path.join(work,'核图.md'),pageFile=path.join(work,'核图.html');
    fs.copyFileSync(path.join(__dirname,'..','assets','icon.png'),image);
    const good='data:image/png;base64,'+fs.readFileSync(image).toString('base64');
    const text=['甲乙。','![直接](./船%20影.png) ![间接][照]','[照]: ./船%20影.png',
      '![内嵌](data:image/png;base64,iVBORw0KGgo=)',
      '<img src="./船%20影.png" alt="内文图">',
      '<div><img src="'+good+'" srcset="./船%20影.png 2x" alt="候选图"></div>'].join('\r\n\r\n');
    fs.writeFileSync(source,'\ufeff'+text);
    const loaded=await call(async file=>{
      const a=__app;
      await a.openDoc(await PF.read(file));
      const img=a.dom.content.querySelector('img[alt="直接"]');
      await img.decode();
      return img.naturalWidth>0;
    },source);
    fs.writeFileSync(image,Buffer.from('89504e470d0a1a0a','hex'));
    dialog.showSaveDialog=async()=>({filePath:pageFile,canceled:false});
    choice=0;review=null;
    const cancelled=await call(()=>__app.exportHtml());
    const detail=review?.detail || '';
    rec('HTML reviews real images without promoting srcset inside a literal HTML block',
      loaded&&!cancelled&&!fs.existsSync(pageFile)&&review?.defaultId===0&&review.cancelId===0&&
      detail.includes('4 张图片')&&detail.includes('船 影.png')&&!detail.includes('base64'),
      {loaded,cancelled,reviewed:!!review,count:detail.match(/\d+ 张图片/)?.[0]});

    choice=1;review=null;
    const after=await call(async original=>{
      const a=__app,e=a.editor,decode=HTMLImageElement.prototype.decode;
      let edited=false,probes=0;
      HTMLImageElement.prototype.decode=function(){
        if (this.src.includes('timaeus-check=')) {
          probes++;
          if (!edited) {
            e.enter(0,{placeCaret(view){getSelection().collapse(view.querySelector('p').firstChild,1);}});
            e.pastePlainText('中');
            edited=true;
          }
        }
        return decode.call(this);
      };
      try{
        const ok=await a.exportHtml(),late=edited&&a.dirty&&a.readDraft()===original.replace('甲乙','甲中乙');
        return {ok,late,probes,restored:late&&!!a.undo()&&!a.dirty&&a.readDraft()===original};
      }finally{HTMLImageElement.prototype.decode=decode;}
    },text);
    const exported=fs.existsSync(pageFile)?fs.readFileSync(pageFile,'utf8'):'';
    rec('one check per distinct file preserves the export snapshot and later writing after confirmation',
      after.ok&&after.late&&after.restored&&after.probes===1&&review?.detail.includes('4 张图片')&&
      exported.includes('甲乙')&&!exported.includes('甲中乙')&&!exported.includes('timaeus-check=')&&
      fs.readFileSync(source,'utf8')==='\ufeff'+text,after);

    const network=await call(async()=>{
      // Feed an inert fragment directly to the inspector. No address goes to
      // the live page, a real Image, or the desktop filesystem bridge.
      const a=__app,build=a.buildExportHtml,save=PF.export,Image=window.Image;
      let requests=0,reported=0;
      window.Image=class {set src(value){requests++;} async decode(){} removeAttribute(){}};
      a.buildExportHtml=opts=>{
        opts.inspect('<img src="https://example.invalid/a.png"><img src="file://example.invalid/share/b.png">'+
          '<img src="//example.invalid/c.png"><span>&lt;img src="https://example.invalid/inert"&gt;</span>');
        return '<!doctype html>';
      };
      PF.export=async(name,text,filters,base,report)=>{reported=report.images.length;return null;};
      try{await a.exportHtml();return {requests,reported};}
      finally{a.buildExportHtml=build;PF.export=save;window.Image=Image;}
    });
    rec('HTML preflight leaves remote URLs and file shares to the existing offline warning',
      network.requests===0&&network.reported===3,network);

    const before = path.join(work,'页内跳转.html'), movedPage = path.join(moved,'预览','页内跳转.html');
    dialog.showSaveDialog = async ()=>({filePath:before,canceled:false});
    review=null;choice=0;
    const saved = await call(async()=>{
      const a=__app, noteLinks=a.settings.noteLinks;
      const raw=['[首处](#fnref-甲) [定义](#fn-甲) [重名](#fn-X) [首章](#fn-x)',
        '<a id="fnref-甲"></a>示例 <a name="fn-甲"></a>示例',
        '> 正文[^甲]。','> [^甲]: 注文。','文末[^甲]。','<a id="fnref:2:甲"></a>示例',
        '# fn-X','# fn-X','[^X]: 同形的注。'].join('\r\n\r\n');
      try {
        a.settings.noteLinks=true;
        await a.openText(raw,'同名.md',null);
        return await a.exportHtml() && !a.dirty && a.doc.serialize()===raw;
      } finally { a.settings.noteLinks=noteLinks; }
    });
    if (saved) fs.renameSync(before,movedPage);
    const landed = saved && await readPage(movedPage,async()=>{
      const all=selector=>Array.from(document.querySelectorAll(selector));
      const ids=all('[id]').map(n=>n.id), refs=all('.mf-fnref'), backs=all('.mf-returns a');
      const [first,note,ambiguous,chapter]=all('a.mf-link'), def=document.querySelector('.mf-footnote-def');
      const check=async (link,expected)=>{
        if (!link?.hasAttribute('href') || !expected) return false;
        link.click();
        await new Promise(resolve=>requestAnimationFrame(resolve));
        return document.querySelector(':target')===expected;
      };
      const jumps=[];
      for (let i=0;i<refs.length;i++) {
        jumps.push(await check(refs[i].querySelector('a'),def),await check(backs[i],refs[i]));
      }
      return {unique:new Set(ids).size===ids.length && all('a[id]:not([href])').length===3,
        quiet:ambiguous?.textContent==='重名' && !ambiguous.hasAttribute('href'),
        links:await check(first,document.getElementById('fnref-甲')) && await check(note,document.getElementById('fn-甲')) && await check(chapter,document.querySelector('h1')),
        jumps,returns:backs.length};
    });
    rec('a moved page keeps explicit addresses separate from footnotes and ambiguous headings',
      !review && landed?.unique && landed.quiet && landed.links && landed.returns===2 &&
      landed.jumps.length===4 && landed.jumps.every(Boolean),{landed,review});
  } finally {
    dialog.showSaveDialog=previous;
    dialog.showMessageBox=message;
    shell.showItemInFolder=reveal;
    await run('window.finishExport?.()');
  }
};
