/* One worker per active library. No database, markup rendering, or writes.
 * Results and change notifications are accepted only from the current worker. */
'use strict';
const {parentPort,workerData} = require('node:worker_threads');
const {Library,outline,preview,snapshot,inside} = require('./note-library');
const {key} = require('../js/note-links');
const {root,syntax} = workerData;
const library = new Library(root,syntax,status=>parentPort.postMessage({status}),workerData.exclusions);

async function request({op,file,draft,query,fragment,use,uses,expected,recent,headingsOnly,offset,pages,section,limit,digest}) {
  switch (op) {
    case 'refresh': library.queue(); return true;
    case 'saved': library.queue(file); return true;
    case 'search':
    case 'report': {
      const from = Math.max(0,offset|0);
      const matches = op==='search' ? library.search(query,recent,headingsOnly) : library.report();
      return {total:matches.length,rows:matches.slice(from,from+60)};
    }
    case 'relations': return library.relations(file,draft,{pages,section,limit:Math.max(1,Math.min(120,limit||60))});
    case 'verify': return library.verify(file,digest);
    case 'captions': return uses.map(item=>library.caption(file,item));
    case 'readNote': return library.readNote(file,use,expected);
    case 'resolve': {
      const result = library.check(library.destination(file,use));
      if (!result.problem) result.digest = library.files.get(key(result.path))?.digest;
      return result;
    }
    case 'outline':
    case 'preview': {
      if (!inside(root,file)) return {problem:'outside'};
      const checked = library.check({path:file});
      if (checked.problem) return checked;
      const {text,digest:version} = await snapshot(checked.path);
      if (op==='preview') return preview(text,syntax,fragment);
      return {path:checked.path,digest:version,headings:outline(text,syntax)};
    }
    default: throw new Error('未识别的笔记操作。');
  }
}

parentPort.on('message',async message=>{
  try {
    const data = await request(message);
    if (message.id) parentPort.postMessage({id:message.id,data});
  } catch (err) {
    if (message.id) parentPort.postMessage({id:message.id,data:{error:err.message}});
  }
});
library.start();
