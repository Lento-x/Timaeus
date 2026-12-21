'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {nativeImage} = require('electron');

// Replace only the file picker. Both saves, reads, late edits and image
// loads go through Electron in a directory created just for this run.
module.exports = async function ({run,rec,sendChars,dialog,dir}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const work = fs.mkdtempSync(path.join(dir,'两岸 #+% & '));
  const icon = nativeImage.createFromPath(path.join(__dirname,'..','assets','icon.png'));
  const url = '水位%20图%23.png';
  const [from,to] = ['原稿','副本'].map((name,i) => {
    const folder = path.join(work,name);
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder,'水位 图#.png'),icon.resize({width:i ? 48 : 24}).toPNG());
    return path.join(folder,'小桥.md');
  });
  const text = [
    '甲乙 [本地](附录.md) [另册](<副册 A.md> "题") ![图](<./'+url+"> '南岸') ![详图][岸]",
    '<div>旧卷 <img src="./'+url+'"> <a href="副册 A.md">卷二</a></div>',
    '[岸]: '+url
  ].join('\r\n\r\n');
  fs.writeFileSync(from,'\ufeff'+text);
  const previous = dialog.showSaveDialog;
  let release, picked;
  const ready = new Promise(resolve => { picked = resolve; });
  dialog.showSaveDialog = () => new Promise(resolve => {
    release = () => resolve({filePath:to,canceled:false});
    picked();
  });
  const read = () => call(async () => {
    const a=window.__app,e=a.editor,root=a.dom.content;
    const images=[...root.querySelectorAll('img:not(.mf-refdef-thumb)')];
    await Promise.allSettled(images.map(img=>img.decode()));
    const links=[...root.querySelectorAll('a[href]')].map(link=>link.getAttribute('href'));
    const sel=getSelection();
    return {widths:images.map(img=>img.naturalWidth),links,base:a.baseUrl,dirty:a.dirty,
      active:e.editing,offset:sel.anchorOffset,raw:a.doc.serializeDraft(e.snapshotEdit())};
  });
  const check = (s,width) => s.widths.length >= 3 && s.widths.every(w=>w===width) &&
    s.links.length >= 3 && s.links.every(link=>link.startsWith(s.base)) &&
    s.links.some(link=>link.endsWith('副册%20A.md'));
  try {
    await call(async file=>{const a=window.__app;a.setMode('live');await a.openDoc(await PF.read(file));},from);
    const initial=await read();
    rec('markdown, reference and raw HTML load from the document directory',check(initial,24),initial);
    const pending=call(()=>window.__app.saveAs());
    await Promise.race([ready,pending.then(()=>{throw Error('save ended before picker');})]);
    await call(()=>{
      const e=window.__app.editor;
      e.enter(0);getSelection().collapse(e.activeView().querySelector('p').firstChild,1);
    });
    await sendChars('中');
    release();
    const ok=await pending, saved=await read();
    const edited=text.replace('甲乙','甲中乙');
    rec('Save As rebases mounted URLs in place and keeps the newer draft dirty',
      ok && check(saved,48) && saved.base!==initial.base && saved.dirty && saved.active===0 &&
      saved.offset===2 && saved.raw===edited && fs.readFileSync(to,'utf8')==='\ufeff'+text,saved);
    await call(()=>{ window.__app.undo(); });
    const prior=await read();
    await call(()=>{ window.__app.redo(); });
    const next=await read();
    rec('draft undo and redo resolve URLs in the new folder',
      !prior.dirty && prior.raw===text && check(prior,48) && next.dirty && next.raw===edited && check(next,48),{prior,next});
    await sendChars('中');
    const final=text.replace('甲乙','甲中中乙');
    const written=await call(()=>window.__app.save());
    await call(async file=>{await window.__app.openDoc(await PF.read(file));},to);
    const again=await read();
    rec('immediate typing and reopen keep source spelling and both file versions',
      written && check(again,48) && !again.dirty && again.raw===final &&
      fs.readFileSync(to,'utf8')==='\ufeff'+final && fs.readFileSync(from,'utf8')==='\ufeff'+text,again);
  } finally {
    release?.();
    dialog.showSaveDialog=previous;
  }
};
