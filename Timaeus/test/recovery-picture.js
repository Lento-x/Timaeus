'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {nativeImage,dialog} = require('electron');

// The application itself contains assets/icon.png. Until the author
// assigns a folder to the restored copy it must not appear in the text.
// Distinct dimensions identify the original, its neighbour and the icon.
module.exports = async function ({run,rec,dir}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const root = fs.mkdtempSync(path.join(dir,'复原 核对 # '));
  function folder(name,n) {
    const base = path.join(root,name);
    fs.mkdirSync(path.join(base,'assets'),{recursive:true});
    const pixels = Buffer.alloc(n*n*4,Buffer.from([n,117,96,255]));
    const png = nativeImage.createFromBitmap(pixels,{width:n,height:n}).toPNG();
    fs.writeFileSync(path.join(base,'assets','icon.png'),png,{flag:'wx'});
    return base;
  }
  const first = folder('初稿',27), second = folder('交付',48);
  const file = path.join(first,'江边.md'), url = './assets/icon.png';
  const srcset = url+' 1x, '+url+' 2x';
  const text = ['# 江边','![水位]('+url+')','![船期][图]',
    '影印 <img alt="图版" src="'+url+'" srcset="'+srcset+'">。',
    '<div><picture><source srcset="'+srcset+'"><img src="'+url+'" alt="河岸"></picture></div>',
    '[图]: '+url,'结束。'].join('\r\n\r\n');
  fs.writeFileSync(file,'\ufeff'+text,{flag:'wx'});
  const old = {showSaveDialog:dialog.showSaveDialog,showMessageBox:dialog.showMessageBox};
  const prior = await call(()=>__app.settings.recovery);
  let output, choice;
  const prompts = [];
  dialog.showSaveDialog = async()=>({filePath:output,canceled:false});
  dialog.showMessageBox = async(_parent,arg)=>{ prompts.push(arg); return {response:choice}; };
  const look = ()=>call(async()=>{
    const a = __app, content = a.dom.content;
    const imgs = [...content.querySelectorAll('img:not(.mf-refdef-thumb)')];
    for (const img of imgs) img.loading = 'eager';
    await Promise.allSettled(imgs.map(i=>i.decode()));
    const sets = [...content.querySelectorAll('img[srcset],source[srcset]')];
    // A srcset 2x candidate has half the naturalWidth in CSS pixels.
    // Decode the chosen URL by itself to measure the actual file.
    const widths = await Promise.all(imgs.map(async i=>{
      if (!i.currentSrc || !i.naturalWidth) return 0;
      const copy = new Image();
      copy.src = i.currentSrc;
      await copy.decode();
      return copy.naturalWidth;
    }));
    return {raw:a.readDraft(),widths,
      paths:imgs.filter(i=>i.getAttribute('src')||i.currentSrc).length,
      sets:sets.length,choices:sets.filter(i=>i.getAttribute('srcset').trim()).length,
      dirty:a.dirty,saved:!!a.filePath};
  });
  async function write(action,name,response) {
    output = path.join(second,name);
    choice = response;
    prompts.length = 0;
    const ok = await call(async action=>!!(await __app[action]()),action);
    return {ok,exists:fs.existsSync(output),count:prompts.length,detail:prompts[0]?.detail};
  }
  try {
    await call(async file=>{
      const a=__app;
      await a.setMode('live');
      await a.openDoc(await PF.read(file));
      a.settings.recovery=true;
      await a.saveSettings();
    },file);
    const original = await look();
    const known = (s,n)=>s.saved&&!s.dirty&&s.raw===text&&s.widths.length===4&&s.widths.every(w=>w===n)&&s.sets===2&&s.choices===2;
    rec('the saved manuscript resolves each picture and candidate from its own folder',known(original,27),original);
    const ready = await call(async()=>{
      const a = __app;
      const backup = await PF.recovery('write',{name:a.fileName,source:a.filePath,
        version:a.fileVersion,text:a.readDraft(),syntax:MF.markdownSyntax(a.settings)});
      if (!backup?.id) throw new Error(backup?.error||'No recovery copy');
      try { return !!(await a.restoreDraft(backup.id)); }
      finally { await PF.recovery('remove',{id:backup.id}); }
    });
    const restored = await look();
    rec('no installed icon or same-named picture is read into the untitled recovery',
      ready&&!restored.saved&&restored.dirty&&restored.raw===text&&restored.widths.length===4&&
      restored.widths.every(w=>!w)&&!restored.paths&&restored.sets===2&&!restored.choices,restored);
    for (const [action,name,reason] of [
      ['exportHtml','取消.html','同名'],['exportPdf','取消.pdf','图片未载入'],['save','取消.md','同名']
    ]) {
      const r = await write(action,name,0);
      const now = await look();
      rec('cancel '+action+' with a missing base leaves the copy and destination alone',
        !r.ok&&!r.exists&&r.count===1&&r.detail?.includes(reason)&&!now.saved&&now.dirty&&now.raw===text&&!now.paths,r);
    }
    const web = await write('exportHtml','复原.html',1);
    const html = web.exists && fs.readFileSync(output,'utf8');
    rec('confirmed standalone HTML keeps the written image addresses without local file names',
      web.ok&&web.count===1&&html&&html.includes('src="'+url+'"')&&html.includes('srcset="'+srcset+'"')&&
      !/file:\/|data-mf-(?:relative|url|srcset)/.test(html),web);
    const copy = await write('save','另存.md',1);
    const saved = await look();
    rec('the first accepted folder supplies the pictures and keeps all Markdown bytes',
      copy.ok&&copy.count===1&&known(saved,48)&&fs.readFileSync(output,'utf8').replace(/^\ufeff/,'')===text&&
      fs.readFileSync(file,'utf8')==='\ufeff'+text,{copy,saved});
    const regular = await write('save','另存.md',0);
    rec('ordinary save is uninterrupted after the first folder choice',regular.ok&&regular.count===0,regular);
  } finally {
    Object.assign(dialog,old);
    await call(async setting=>{ __app.settings.recovery=setting; await __app.saveSettings(); },prior);
  }
};
