'use strict';

const fs = require('node:fs'), path = require('node:path');
const {dialog} = require('electron');

// Independent byte expectations. Do not use the editor's decoder or its
// writer to check that an emergency copy kept the original signature.
module.exports = async function ({run,rec,dir}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const root = fs.mkdtempSync(path.join(dir,'恢复 编码 # '));
  const show = dialog.showSaveDialog;
  const previous = await call(async()=>{
    const a = __app, old = a.settings.recovery;
    a.settings.recovery = true;
    await a.saveSettings();
    return old;
  });
  const ordinary = '渡口\r\n\r\n甲乙🌙\n丙\r\n', broken = '渡口\r\n\r\n丢�字\n丙\r\n';
  try {
    for (const kind of ['utf8','utf8-bom','utf16le','utf16be','lossy']) {
      const source = path.join(root,kind+'原件.md'), target = path.join(root,kind+'副本.md');
      function bytes(text) {
        if (kind==='utf8') return Buffer.from(text);
        if (kind==='utf8-bom') return Buffer.from('\ufeff'+text);
        if (kind==='lossy') return Buffer.concat([Buffer.from(text.split('�')[0]),Buffer.from([0xff]),Buffer.from(text.split('�')[1])]);
        const b = Buffer.from('\ufeff'+text,'utf16le');
        return kind==='utf16be'?b.swap16():b;
      }
      const raw = kind==='lossy' ? broken : ordinary;
      const expected = raw.replace('渡口','新渡口');
      const file = bytes(raw), final = kind==='lossy' ? Buffer.from(expected) : bytes(expected);
      fs.writeFileSync(source,file,{flag:'wx'});
      let choices = 0;
      dialog.showSaveDialog = async()=>{ choices++; return {filePath:target,canceled:false}; };
      const ready = await call(async file=>{
        const a = __app;
        await a.setMode('live');
        await a.openDoc(await PF.read(file));
        a.applyEdit(0,'新渡口\r\n');
        a.scheduleRecovery();
        const draft = a._draft;
        // Bring forward only this autosnapshot's timer, no second writer.
        draft.deadline = 0;
        a.scheduleRecovery();
        await new Promise(r=>setTimeout(r,20));
        await draft.tail;
        if (!draft.id) throw Error(draft.failure || 'No snapshot');
        return {id:draft.id,raw:a.readDraft()};
      },source);
      // This later disk version must not decide how to write the backup.
      const disk = kind==='utf16be' ? Buffer.from('校对稿。') : file;
      if (disk!==file) fs.writeFileSync(source,disk);
      const restored = await call(async id=>{
        const a = __app, show = a.showDialog;
        try {
          a.showDialog = async()=> 'discard';
          const ok = await a.restoreDraft(id);
          return {ok:!!ok,dirty:a.dirty,untitled:!a.filePath,format:a.fileFormat,raw:a.readDraft()};
        } finally { a.showDialog = show; }
      },ready.id);
      if (kind==='lossy') {
        const refused = await call(async()=>{
          const a = __app, show = a.showDialog;
          let prompted = false;
          try {
            a.showDialog = async d=>{ prompted = d.title.includes('UTF-8');return 'cancel'; };
            return !(await a.saveAs()) && prompted && a.dirty && !a.filePath;
          } finally {a.showDialog = show;}
        });
        rec('a restored lossy draft asks before making a converted copy',
          refused&&!choices&&!fs.existsSync(target)&&fs.readFileSync(source).equals(disk),{refused,choices});
      }
      const result = await call(async (kind,target)=>{
        const a = __app, show = a.showDialog;
        try {
          const prompts = [];
          a.showDialog = async d=>{ prompts.push(d.title); return kind==='lossy'?'copy':'cancel'; };
          if (!await a.saveAs()) return {prompts,saved:false};
          await a.openText('','空页.md',null);
          await a.openDoc(await PF.read(target));
          return {prompts,saved:true,clean:!a.dirty,raw:a.readDraft()};
        } finally {a.showDialog = show;}
      },kind,target);
      const same = fs.existsSync(target)&&fs.readFileSync(target).equals(final);
      rec('the emergency copy keeps its own bytes independently of the disk '+kind,
        ready.raw===expected&&restored.ok&&restored.dirty&&restored.untitled&&restored.raw===expected&&
        choices===1&&result.saved&&result.clean&&result.raw===expected&&same&&fs.readFileSync(source).equals(disk)&&
        result.prompts.length===Number(kind==='lossy'),{restored,result,choices,same});
    }
  } finally {
    dialog.showSaveDialog = show;
    await call(async previous=>{const a=__app;a.settings.recovery=previous;await a.saveSettings();},previous);
  }
};
