/* Exercise the same read-only worker the desktop uses. The corpus is always
 * generated in a private empty temporary directory and is never user data. */
'use strict';
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const {Worker} = require('node:worker_threads');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const app = process.env.TIMAEUS_NOTE_APP || path.resolve(__dirname,'..');

async function trial(count) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-metrics-')));
  let worker, bytes = 0, peak = 0, id = 0;
  const pending = new Map();
  const call = data=>new Promise(done=>{
    pending.set(++id,done);
    worker.postMessage({...data,id});
  });
  const target = path.join(root,'来源.md');
  const measure = async callback=>{
    const times = [];
    for (let i=0;i<30;i++) {
      const start = performance.now();
      await callback(i);
      times.push(performance.now()-start);
    }
    return Math.round(times.sort((a,b)=>a-b)[28]*10)/10;
  };
  try {
    for (let i=0;i<count;i++) {
      const text = i ? '# 第 '+i+' 则\n\n随笔中的来源只是文字。\n\n## 比较\n\n[回顾](../来源.md#解释) 与 [前一篇](./短稿'+Math.max(1,i-1)+'.md)。\n' :
        '# 来源\n\n## 解释\n\n正文。';
      bytes += Buffer.byteLength(text);
      if (i===0) {
        await fs.writeFile(target,text);
        await fs.mkdir(path.join(root,'资料'));
      } else await fs.writeFile(path.join(root,'资料','短稿'+i+'.md'),text);
    }
    const start = performance.now(), initial = process.memoryUsage.rss();
    worker = new Worker(path.join(app,'electron/note-worker.js'),{workerData:{root,syntax:{}}});
    worker.on('message',({status,id,data})=>{
      if (status) {
        peak = Math.max(peak,process.memoryUsage.rss()-initial);
        if (status.phase==='ready') worker.emit('ready',status);
        if (status.phase==='error') worker.emit('error',new Error('scan failed'));
      } else {
        pending.get(id)?.(data);
        pending.delete(id);
      }
    });
    const [status] = await once(worker,'ready');
    const scanMs = Math.round(performance.now()-start);
    assert.equal(status.checked,count);
    assert.equal(status.failed,0);
    const quickP95 = await measure(async i=>{
      const result = await call({op:'search',query:['短稿','短稿73','来源','比较',''][i%5]});
      assert.ok(result.rows.length>0);
    });
    const incomingP95 = await measure(async()=>{
      const result = await call({op:'relations',file:target,limit:60});
      assert.equal(result.counts?.incoming?.uses ?? result.incoming.length,count-1);
    });
    const testFile = path.join(root,'资料','短稿1.md');
    // As in the live editor, unsaved addresses share one index round trip.
    // Opening one original is a separate, explicit request with a digest.
    const uses = Array.from({length:128},(_,i)=>({kind:'inline',url:i?'./短稿'+(i+1)+'.md#比较':'../来源.md#解释'}));
    let expected;
    const captions128P95 = await measure(async()=>{
      const rows = await call({op:'captions',file:testFile,uses});
      assert.equal(rows.length,uses.length);
      assert.equal(rows[0].chapter.text,'解释');
      assert.ok(rows.slice(1).every((r,i)=>r.name==='短稿'+(i+2) && r.chapter.text==='比较' && r.digest && !r.text));
      expected = {path:rows[0].path,digest:rows[0].digest};
    });
    const readNoteP95 = await measure(async()=>{
      const result = await call({op:'readNote',file:testFile,use:uses[0],expected});
      assert.equal(result.target.path,target);
      assert.equal(result.text,'# 来源\n\n## 解释\n\n正文。');
    });
    const saved = performance.now();
    const settled = once(worker,'ready');
    await fs.writeFile(testFile,'移除了显式引用。');
    await call({op:'saved',file:testFile});
    await settled;
    const result = await call({op:'relations',file:target,limit:60});
    assert.equal(result.counts?.incoming?.uses ?? result.incoming.length,count-2);
    console.log(JSON.stringify({count,bytes,scanMs,quickP95,incomingP95,captions128P95,readNoteP95,
      saveToResultMs:Math.round(performance.now()-saved),scanRssChangeMiB:Math.round(peak/1048576)}));
  } finally {
    await worker?.terminate();
    await fs.rm(root,{recursive:true,force:true,maxRetries:4});
  }
}
(async()=>{
  for (const size of [1000,10000]) await trial(size);
})().catch(err=>{ console.error(err); process.exitCode = 1; });
