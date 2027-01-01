'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {nativeImage,BrowserWindow} = require('electron');

// Replace the file picker and the confirmation for embedded images. The
// manuscript and the exported page both use the normal desktop paths.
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
    '旧卷 <img src="./'+url+'"> [卷二](<副册 A.md>)',
    '<div><img src="./不应读取.png"> <a href="不应打开.md">边界</a></div>',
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
      active:e.editing,offset:sel.anchorOffset,raw:a.readDraft()};
  });
  const check = (s,width) => s.widths.length === 3 && s.widths.every(w=>w===width) &&
    s.links.length === 4 && s.links.every(link=>link.startsWith(s.base)) &&
    s.links.some(link=>link.endsWith('水位%20图%23.png')) &&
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
    const separate=path.join(work,'自管图');
    fs.mkdirSync(separate);
    const own=path.join(separate,'小桥.md');
    dialog.showSaveDialog=async()=>({filePath:own,canceled:false});
    const ownSaved=await call(()=>__app.saveAs());
    const broken=await read();
    const hint=await call(()=>__app.dom.toast.textContent);
    rec('a missing user-managed picture keeps its exact address and explains the change of directory',
      ownSaved && broken.widths.every(w=>!w) && hint.includes('相对位置') && fs.readdirSync(separate).length===1 &&
      fs.readFileSync(own,'utf8')==='\ufeff'+final && broken.raw===final,{hint,broken});
    // B's paste must survive the path change without leaking into A.
    const folder=path.join(work,'异地 #100%');
    fs.mkdirSync(folder);
    const late=path.join(folder,'桥.md'),source=path.join(work,'原稿','桥.md');
    fs.writeFileSync(source,'江岸。');
    await call(async file=>{
      const a=__app;
      await a.openDoc(await PF.read(file));
      a.editor.enter(0,{atStart:false});
    },source);
    const pendingPicker=new Promise(resolve=>{picked=resolve});
    dialog.showSaveDialog=()=>new Promise(resolve=>{
      release=()=>resolve({filePath:late,canceled:false});
      picked();
    });
    const saveA=call(()=>__app.saveAs());
    await Promise.race([pendingPicker,saveA.then(()=>{throw Error('picker missing')})]);
    const inserted=await call(async data=>{
      const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'岸.png',{type:'image/png'});
      const a=__app;
      if(!await a.editor.pasteImageFile(file))throw Error('image not inserted');
      return a.readDraft();
    },icon.resize({width:36}).toPNG().toString('base64'));
    const image=inserted.match(/\.assets\/timaeus-[\da-f]+\.png/)?.[0];
    if(!image)throw Error('no pasted image in draft');
    const destImage=path.join(folder,image),srcImage=path.join(path.dirname(source),image);
    release();
    const savedA=await saveA, stateA=await read();
    rec('a paste after the snapshot remains visible without leaking into the first copy',
      savedA && stateA.dirty && stateA.raw===inserted && stateA.widths.includes(36) &&
      fs.readFileSync(late,'utf8')==='江岸。' && !fs.existsSync(destImage),stateA);
    const savedB=await call(()=>__app.save());
    const stateB=await read();
    rec('the very next save brings the later image to the new location',
      savedB && !stateB.dirty && fs.readFileSync(late,'utf8')===inserted &&
      fs.existsSync(destImage)&&fs.readFileSync(destImage).equals(fs.readFileSync(srcImage)),stateB);
    if(!fs.existsSync(destImage))throw Error('missing image on second save');
    // Start from a new document: these bytes came from disk, not a paste
    // pending in this renderer. Removing the only use must not migrate it.
    const historySource=path.join(folder,'图版.md'),historyDir=path.join(work,'还原 #20%');
    fs.mkdirSync(historyDir);
    const historyTarget=path.join(historyDir,'图版.md');
    const definition='\r\n\r\n[图]: <./'+image+'> "水尺"';
    const withPlate='岸边。![图版][图]'+definition,withoutPlate='岸边。'+definition;
    fs.writeFileSync(historySource,'\ufeff'+withPlate);
    dialog.showSaveDialog=async()=>({filePath:historyTarget,canceled:false});
    await call(async p=>{
      const a=__app;
      await a.openDoc(await PF.read(p));
      a.applyEdit(0,'岸边。\r\n');
    },historySource);
    const copied=await call(()=>__app.saveAs());
    const retained=await read();
    rec('Save As leaves a removed image behind even with its definition intact',
      copied&&!retained.dirty&&retained.raw===withoutPlate&&
      fs.readFileSync(historyTarget,'utf8')==='\ufeff'+withoutPlate&&!fs.existsSync(path.join(historyDir,image)),retained);
    await call(()=>{__app.undo()});
    const recovered=await read();
    rec('undo immediately shows the original image in the new draft before saving',
      recovered.raw===withPlate&&recovered.dirty&&recovered.widths.includes(36)&&
      !fs.existsSync(path.join(historyDir,image)),recovered);
    // Delivery before saving the restored image must stand on its own.
    const page=path.join(historyDir,'岸.html'), offline=path.join(work,'校读.html');
    const confirm=dialog.showMessageBox;
    dialog.showSaveDialog=async()=>({filePath:page,canceled:false});
    try {
      let response=0,detail;
      dialog.showMessageBox=async (_owner,opts)=>{ detail=opts.detail; return {response}; };
      rec('embedding a pending picture can be cancelled without creating a page',
        !await call(()=>__app.exportHtml())&&!fs.existsSync(page)&&detail?.includes('嵌入'),detail);
      response=1;
      const exported=await call(()=>__app.exportHtml()), draft=await read();
      const body=fs.readFileSync(page,'utf8');
      rec('the page contains the exact picture, no private path, and leaves the draft unsaved',
        exported&&draft.raw===withPlate&&draft.dirty&&!fs.existsSync(path.join(historyDir,image))&&
        fs.readFileSync(historyTarget,'utf8')==='\ufeff'+withoutPlate&&
        body.includes('data:image/png;base64,'+fs.readFileSync(srcImage).toString('base64'))&&
        !/file:|timaeus-asset-/i.test(body),draft);
      fs.renameSync(page,offline);
    } finally {dialog.showMessageBox=confirm;}
    const committed=await call(()=>__app.save());
    rec('the restored reference and its verified bytes move together on the next save',
      committed&&fs.readFileSync(historySource,'utf8')==='\ufeff'+withPlate&&
      fs.readFileSync(historyTarget,'utf8')==='\ufeff'+withPlate&&fs.existsSync(path.join(historyDir,image))&&
      fs.readFileSync(path.join(historyDir,image)).equals(fs.readFileSync(srcImage)),committed);

    // A restored note is a new, untitled copy. Its first Save As may not
    // contain the image, even though a later Undo can bring that image back.
    const recoveryDir=path.join(work,'复原 #51%');
    fs.mkdirSync(recoveryDir);
    const delivered=path.join(recoveryDir,'桥.md'),picture=path.join(recoveryDir,image);
    const previousRecovery=await call(()=>__app.settings.recovery);
    dialog.showSaveDialog=async()=>({filePath:delivered,canceled:false});
    try {
      const ready=await call(async()=>{
        const a=__app;
        a.settings.recovery=true;
        await a.saveSettings();
        const copy=await PF.recovery('write',{name:a.fileName,source:a.filePath,
          version:a.fileVersion,text:a.readDraft(),syntax:MF.markdownSyntax(a.settings)});
        if(!copy?.id)throw Error(copy?.error||'No recovery note');
        try {return !!await a.restoreDraft(copy.id)&&!a.filePath&&a.dirty;}
        finally {await PF.recovery('remove',{id:copy.id});}
      });
      const before=await read();
      const savedCopy=await call(async()=>{
        __app.applyEdit(0,'岸边。\r\n');
        return __app.saveAs();
      });
      rec('a restored copy starts with a readable plate and omits deleted bytes on Save As',
        ready&&before.raw===withPlate&&before.widths.includes(36)&&savedCopy&&
        (await read()).raw===withoutPlate&&!fs.existsSync(picture),{ready,savedCopy,before});
      await call(()=>{__app.undo()});
      const undoCopy=await read();
      rec('undo in a relocated recovery copy can still preview the correct plate before saving',
        undoCopy.dirty&&undoCopy.raw===withPlate&&undoCopy.widths.includes(36)&&!fs.existsSync(picture),undoCopy);
      const savedUndo=await call(()=>__app.save());
      await call(async p=>{
        await __app.openText('','空页.md',null);
        await __app.openDoc(await PF.read(p));
      },delivered);
      const solo=await read();
      rec('saving and reopening the undone recovery copy includes the exact original image bytes',
        savedUndo&&!solo.dirty&&solo.raw===withPlate&&solo.widths.includes(36)&&
        fs.existsSync(picture)&&fs.readFileSync(picture).equals(fs.readFileSync(srcImage)),{savedUndo,solo});
    } finally {
      await call(async previous=>{
        __app.settings.recovery=previous;
        await __app.saveSettings();
        await __app.endRecovery();
      },previousRecovery);
    }

    const nearby=path.join(recoveryDir,'桥的副本.md');
    dialog.showSaveDialog=async()=>({filePath:nearby,canceled:false});
    fs.renameSync(picture,picture+'.away');
    try {
      const missing=await call(async()=>{
        const a=__app,dialog=a.showDialog;
        let warning;
        try {
          a.showDialog=async value=>{warning=value.message;return 'ok';};
          return {saved:await a.saveAs(),current:a.filePath,text:a.readDraft(),warning};
        } finally {a.showDialog=dialog;}
      });
      rec('a new name in the same folder cannot report success with a missing plate',
        !missing.saved&&missing.current===delivered&&missing.text===withPlate&&
        missing.warning?.includes('随稿图片')&&!fs.existsSync(nearby),missing);
    } finally {fs.renameSync(picture+'.away',picture);}
    const retried=await call(()=>__app.saveAs());
    rec('the same copy succeeds once the original plate is back',
      retried&&fs.readFileSync(nearby,'utf8')===withPlate&&
      fs.readFileSync(picture).equals(fs.readFileSync(srcImage)),retried);

    const linked=path.join(folder,'引用.md'), other=path.join(work,'独立 #100%');
    fs.mkdirSync(other);
    const target=path.join(other,'引用.md');
    const ref='> - ![水尺][岸]\r\n\r\n[^注]: ![岸][]\r\n\r\n[岸]: <./'+image+'> "图题"';
    fs.writeFileSync(linked,'\ufeff'+ref);
    dialog.showSaveDialog=async()=>({filePath:target,canceled:false});
    await call(async p=>__app.openDoc(await PF.read(p)),linked);
    const moved=await call(()=>__app.saveAs());
    await call(()=>__app.openText('另一本','临时.md',null));
    fs.renameSync(folder,folder+' 隔离');
    fs.renameSync(path.dirname(source),path.dirname(source)+' 隔离');
    await call(async p=>__app.openDoc(await PF.read(p)),historyTarget);
    const reader=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
    try {
      await reader.loadFile(offline);
      const width=await reader.webContents.executeJavaScript('('+ (async()=>{
        const img=document.images[0];
        img.loading='eager';
        await img.decode();
        return img.naturalWidth;
      }) +')()');
      rec('the exported picture decodes in a separate reader with the old folders offline',width===36,width);
    } finally {reader.destroy();}
    const reopened=await read();
    rec('the restored plate opens alone when both earlier directories are offline',
      !reopened.dirty&&reopened.raw===withPlate&&reopened.widths.includes(36),reopened);
    await call(async p=>__app.openDoc(await PF.read(p)),target);
    const alone=await read();
    rec('nested and footnote references decode after both source directories become unavailable',
      moved && alone.raw===ref && alone.widths.filter(w=>w===36).length===2 &&
      fs.readFileSync(target,'utf8')==='\ufeff'+ref && fs.readdirSync(path.join(other,'.assets')).length===1,alone);
  } finally {
    release?.();
    dialog.showSaveDialog=previous;
  }
};
