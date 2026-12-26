'use strict';
// Explicit opt-in: node test/recovery-quota.js uses a private directory and
// the real default quotas. Small injected limits stay in the regular tests.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createRecovery,limits} = require('../electron/recovery');

(async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-draft-quota-'));
  const use=createRecovery(root);
  const doc={name:'江上.md',text:'桥'.repeat(2796202)+'ab'};
  const write=data=>use(1,'write',data);
  try {
    assert.equal(Buffer.byteLength(doc.text),8388608);
    const escaped='桥\n\\\t"🌉'.repeat(140000);
    const {id,path:file}=await write({...doc,text:escaped});
    const expanded=(await fs.stat(file)).size;
    assert.ok(expanded>Buffer.byteLength(escaped));
    assert.equal((await use(1,'read',{id})).text,escaped);
    const below=doc.text.slice(0,-1);
    assert.equal(Buffer.byteLength(below),limits.textBytes-1);
    await write({...doc,id,text:below});
    assert.equal((await use(1,'read',{id})).text,below);
    await write({...doc,id});
    await assert.rejects(write({...doc,id,text:doc.text+'x'}),/8 MiB/);
    assert.equal((await use(1,'read',{id})).text,doc.text);
    for(let n=0;n<5;n++)await write(doc);
    const race=await Promise.allSettled([use(2,'write',doc),use(3,'write',doc)]);
    assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
    assert.match(race.find(r=>r.status==='rejected').reason.message,/空间已满/);
    await use(2,'release');await use(3,'release');
    // The storage quota includes the JSON metadata, not just the manuscript.
    await assert.rejects(write(doc),/空间已满/);
    assert.equal((await fs.readdir(root)).length,7);
    await write({...doc,id,text:'中'});
    await write(doc);
    await use(1,'release');
    const reopened=createRecovery(root);
    const entries=await reopened(2,'list');
    assert.equal(entries.length,8);
    assert.equal((await reopened(2,'read',{id})).text,'中');
    const bytes=(await Promise.all((await fs.readdir(root)).map(name=>fs.stat(path.join(root,name)))))
      .reduce((n,file)=>n+file.size,0);
    assert.ok(bytes<=limits.totalBytes);
    console.log(JSON.stringify({one:Buffer.byteLength(doc.text),reopened:entries.length,total:bytes,
      escaped:Buffer.byteLength(escaped),expanded,competingWindows:race.map(r=>r.status)}));
  } finally {
    await fs.rm(root,{recursive:true,force:true});
  }
})().catch(err=>{console.error(err);process.exitCode=1});
