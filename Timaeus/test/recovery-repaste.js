'use strict';
const fs = require('node:fs'), path = require('node:path');
const {createHash} = require('node:crypto');
const {dialog,nativeImage} = require('electron');

module.exports = async function ({run,rec,dir}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const root = fs.mkdtempSync(path.join(dir,'缺图 # '));
  const before = path.join(root,'江岸.md'), next = path.join(root,'交付','江岸.md');
  fs.mkdirSync(path.dirname(next));
  const image = n=>{
    const data = Buffer.alloc(n*n*4,Buffer.from([38,n,96,255]));
    const png = nativeImage.createFromBitmap(data,{width:n,height:n}).toPNG();
    const hash = createHash('sha256').update(png).digest('hex');
    return {png,src:'.assets/timaeus-'+hash+'.png'};
  };
  const ink = image(27), sky = image(43);
  const line = '河滩。![水尺](./'+ink.src+'#图)和![云层]('+sky.src+')';
  const raw = line+'\r\n\r\n落款。', plain = '河滩。\r\n\r\n落款。';
  fs.writeFileSync(before,'\ufeff'+raw,{flag:'wx'});
  const old = {showSaveDialog:dialog.showSaveDialog,showMessageBox:dialog.showMessageBox};
  const prior = await call(()=>__app.settings.recovery);
  let output = next;
  dialog.showSaveDialog = async()=>({filePath:output,canceled:false});
  dialog.showMessageBox = async()=>({response:1});
  const look = ()=>call(async()=>{
    const a = __app, imgs = [...a.dom.content.querySelectorAll('img')];
    for (const img of imgs) img.loading = 'eager';
    await Promise.allSettled(imgs.map(i=>i.decode()));
    return {width:imgs.map(i=>i.naturalWidth).join(','),raw:a.readDraft(),dirty:a.dirty,
      selected:a.editor.isEditing(),missing:imgs.filter(i=>i.classList.contains('mf-img-empty')).length};
  });
  const insert = png=>call(async data=>{
    const a = __app, e = a.editor;
    if (!e.isEditing()) e.enter(a.doc.blocks.length-1,{atStart:false});
    const file = new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'江岸.png',{type:'image/png'});
    return !!await e.pasteImageFile(file);
  },png.toString('base64'));
  const recover = ()=>call(async file=>{
    const a = __app;
    await a.setMode('live');
    await a.openDoc(await PF.read(file));
    a.settings.recovery = true;
    await a.saveSettings();
    const copy = await PF.recovery('write',{name:a.fileName,source:a.filePath,
      version:a.fileVersion,text:a.readDraft(),syntax:MF.markdownSyntax(a.settings)});
    if (!copy?.id) throw Error(copy?.error||'No recovery note');
    try {return !!(await a.restoreDraft(copy.id))&&!a.filePath;}
    finally {await PF.recovery('remove',{id:copy.id});}
  },before);
  try {
    const opened = await recover();
    const first = await look();
    const saved = await call(async()=>{
      const a = __app;
      a.applyEdit(0,'河滩。\r\n');
      if (!await a.saveAs()) return false;
      a.undo();return true;
    });
    const restored = await look();
    rec('restored missing pictures remain unresolved after Save As and Undo',
      opened&&first.width==='0,0'&&first.raw===raw&&saved&&restored.raw===raw&&restored.width==='0,0'&&
      fs.readFileSync(next,'utf8')===plain,{first,restored});
    const pasted = await insert(ink.png);
    const one = await look();
    const withInk = raw+'![图片]('+ink.src+')';
    rec('repasting a missing plate immediately repairs all its uses and only its uses',
      pasted&&one.selected&&one.dirty&&one.width==='27,0,27'&&one.raw===withInk&&one.missing===1,one);
    const undo = await call(()=>!!__app.undo()), again = await look();
    const redo = await call(()=>!!__app.redo()), redone = await look();
    rec('undo of the insertion keeps the earlier matching plate readable',
      undo&&again.raw===raw&&again.width==='27,0'&&redo&&redone.raw===withInk&&redone.width==='27,0,27',{again,redone});
    const second = await insert(sky.png);
    const both = await look();
    const final = withInk+'![图片]('+sky.src+')';
    const ok = await call(()=>__app.save());
    if (ok) await call(async file=>{
      const a = __app;await a.openText('','空页.md',null);await a.openDoc(await PF.read(file));
    },next);
    const reopened = await look();
    rec('both repaired pictures and their original spellings survive an independent reopen',
      second&&both.width==='27,43,27,43'&&both.raw===final&&ok&&!reopened.dirty&&reopened.raw===final&&
      reopened.width===both.width&&fs.readFileSync(next,'utf8')===final&&fs.readFileSync(before,'utf8')==='\ufeff'+raw&&
      [ink,sky].every(x=>fs.readFileSync(path.join(path.dirname(next),x.src)).equals(x.png)),{both,reopened});
    // Hold only the reply. The file has already been written and the main
    // process has already assembled the list of missing pictures.
    const later = path.join(root,'后到','稿.md');
    fs.mkdirSync(path.dirname(later));
    output = later;
    if (!await recover()) throw Error('Could not repeat recovery');
    const delayed = await call(async data=>{
      const a = __app, save = PF.saveAs;
      let inserted = false;
      PF.saveAs = async(...args)=>{
        const receipt = await save(...args);
        if (!receipt?.path) return receipt;
        a.undo();
        a.editor.enter(a.doc.blocks.length-1,{atStart:false});
        const file = new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'水尺.png',{type:'image/png'});
        inserted = !!await a.editor.pasteImageFile(file);
        return receipt;
      };
      try {
        a.applyEdit(0,'河滩。\r\n');
        return !!await a.saveAs() && inserted;
      } finally { PF.saveAs = save; }
    },ink.png.toString('base64'));
    const late = await look();
    rec('an older Save As receipt cannot cover a newly repaired plate',
      delayed&&late.width==='27,0,27'&&late.raw===withInk&&late.dirty&&
      fs.readFileSync(later,'utf8')===plain&&!fs.existsSync(path.join(path.dirname(later),ink.src)),late);

    // No directory change and no recovery data. Here src stays identical.
    await call(async file=>{await __app.openDoc(await PF.read(file));},before);
    const missing = await look(), supplied = await insert(ink.png), ready = await look();
    rec('a failed local image reloads when its bytes return at the same address',
      missing.width==='0,0'&&supplied&&ready.width==='27,0,27'&&ready.raw===withInk&&
      fs.readFileSync(before,'utf8')==='\ufeff'+raw,{missing,ready});
  } finally {
    Object.assign(dialog,old);
    await call(async previous=>{const a=__app;a.settings.recovery=previous;await a.saveSettings();},prior);
  }
};
