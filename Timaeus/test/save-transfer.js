'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// Cross a surrogate pair and a CRLF exactly at the two transfer boundaries.
// Use the real isolated preload and IPC, then independently compare disk bytes.
module.exports = async function ({run,rec}) {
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
  } finally {
    fs.rmSync(directory,{recursive:true,force:true,maxRetries:4});
  }
};
