'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// Cross a surrogate pair and a CRLF exactly at the two transfer boundaries.
// Use the real isolated preload and IPC, then independently compare disk bytes.
module.exports = async function ({run,rec,sendChars}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'timaeus-transfer-'));
  const file = path.join(directory,'秋水 #01.md');
  const part = 2 * 1024 * 1024;
  const text = 'a'.repeat(part-1)+'🚣'+'乙'.repeat(part-2)+'\r\n中e\u0301  ';
  fs.writeFileSync(file,'\ufeff原件');
  try {
    const outcome = await run('('+ (async (file,part)=>{
      const a=__app;
      await a.setMode('live');
      if(!await a.openDoc(await PF.read(file)) || a.filePath!==file)throw Error('Wrong transfer test file');
      const text = 'a'.repeat(part-1)+'🚣'+'乙'.repeat(part-2)+'\r\n中e\u0301  ';
      const write = value => PF.save(file,value,a.fileMtime,false,{expectedVersion:a.fileVersion,format:a.fileFormat});
      const bad = await write(text+'\ud800');
      const retained = (await PF.read(file,{preview:true})).text==='原件';
      const good = await write(text);
      const stale = await write(text+'不应写入');
      const reopened = await PF.read(file,{preview:true});
      await a.openText('已完成核对。','核对.md');
      return {bad:bad?.code,retained,good:good?.ok,stale:stale?.code,exact:reopened.text===text};
    }).toString()+')('+JSON.stringify(file)+','+part+')');
    const disk = fs.readFileSync(file).equals(Buffer.from('\ufeff'+text));
    rec('large snapshot crosses emoji and CRLF, rejects malformed and stale saves, and reopens byte-exact',
      outcome.bad==='invalid-text'&&outcome.retained&&outcome.good&&outcome.stale==='external-modified'&&
      outcome.exact&&disk,{...outcome,disk});

    const manuscript=path.join(directory,'潮水 #02.md');
    const raw='> - **轻舟**  \r\n潮水刚落。[^尺]\n\n[^尺]: 刻度。\r\n';
    const expected=raw.replace('轻','轻中');
    fs.writeFileSync(manuscript,'\ufeff'+raw);
    const call=fn=>run('('+fn+')('+JSON.stringify(manuscript)+')');
    await call(async file=>{
      const a=__app;
      if (!await a.openDoc(await PF.read(file)) || a.filePath!==file) throw Error('Wrong manuscript');
      a.editor.enter(0,{placeCaret(view){getSelection().collapse(view.querySelector('strong').firstChild,1)}});
    });
    await sendChars('中');
    const saved=await call(async file=>{
      const a=__app;
      if (a.filePath!==file || !await a.save()) throw Error('Manuscript save failed');
      await a.openText('','空页.md',null);
      await a.openDoc(await PF.read(file));
      const raw=a.serialize();
      await a.openText('','空页.md',null);
      return raw;
    });
    const exact=fs.readFileSync(manuscript).equals(Buffer.from('\ufeff'+expected));
    rec('one typed character survives save and reopen with BOM, hard break, lazy line, mixed EOL and footnote',
      saved===expected && exact,{saved,expected,exact});
  } finally {
    fs.rmSync(directory,{recursive:true,force:true,maxRetries:4});
  }
};
