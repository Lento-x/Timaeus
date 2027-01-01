'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createDocumentStore } = require('../electron/document-store');
const publication = require('../electron/publication');
const { decodeText, encodeText, inspectText, describeEol } = require('../electron/text-codec');

async function fixture(t, data) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timaeus-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'note.md');
  await fs.writeFile(file, data);
  return file;
}

test('save checks the same encoding and invalid bytes as preview without returning the old text', () => {
  for (const hex of ['', 'efbbbf', 'efbbbf61ff', 'fffe41', 'feffd800', 'fffefffe', 'e794b20d0a', 'feff0041']) {
    const bytes = Buffer.from(hex, 'hex');
    const { encoding, bom, lossy } = decodeText(bytes).format;
    assert.deepEqual(inspectText(bytes), { encoding, bom, lossy });
  }
});

test('line endings are counted as whole pairs with ties settled by the first occurrence', () => {
  for (const [sample,dominantEol,mixedEol] of [
    ['',null,false],['甲\u2028乙',null,false],['\r\n\r\n','\r\n',false],['甲\r乙\r','\r',false],['\n\n','\n',false],
    ['\r\r\n','\r',true],['\r\n\r','\r\n',true],['\n\r\n','\n',true],['\r\n\n','\r\n',true],
    ['甲\n乙\r丙\r','\r',true],['甲\r\n乙\n丙\n','\n',true],['甲\r\n'.repeat(90000)+'\n','\r\n',true]
  ]) {
    assert.deepEqual(describeEol(sample),{dominantEol,mixedEol});
  }
});

test('format round trips preserve BOM, surrogate pairs and mixed line endings', async t => {
  const { readDoc, writeDestination } = createDocumentStore();
  const text = '甲😀\r\nB\nC';
  for (const encoding of ['utf8', 'utf16le', 'utf16be']) {
    for (const bom of encoding === 'utf8' ? [false, true] : [true]) {
      const bytes = encodeText(text, { encoding, bom });
      const file = await fixture(t, bytes);
      const doc = await readDoc(file);
      const before = await fs.stat(file,{bigint:true});
      assert.equal(doc.text, text);
      assert.deepEqual(doc.format, { encoding, bom, lossy: false, dominantEol: '\r\n', mixedEol: true });
      const saved = await writeDestination(file, doc.text, doc.mtime, { expectedVersion: doc.version, format: doc.format });
      assert.deepEqual(saved,{version:doc.version,bytes:doc.bytes,mtime:doc.mtime,format:doc.format});
      const after = await fs.stat(file,{bigint:true});
      assert.equal(after.ino,before.ino);
      assert.equal(after.mtimeNs,before.mtimeNs);
      assert.deepEqual(saved.version, (await readDoc(file)).version);
      assert.deepEqual(await fs.readFile(file), bytes);
    }
  }
  for (const hex of ['', 'fffe', 'feff', 'efbbbf']) {
    const bytes = Buffer.from(hex, 'hex');
    const { text, format } = decodeText(bytes);
    assert.deepEqual(encodeText(text, format), bytes);
  }
  // The text alone cannot decide whether a write is needed.
  const file = await fixture(t,text);
  const saved = await writeDestination(file,text,null,{format:{encoding:'utf8',bom:true}});
  assert.ok(saved.version,saved.error);
  assert.deepEqual(await fs.readFile(file),Buffer.from('\ufeff'+text));
});

test('unchanged saves read once and still publish a later edit',async t => {
  const original = '甲'.repeat(180000)+'乙';
  const file = await fixture(t,original);
  const doc = await createDocumentStore().readDoc(file);
  const fsp = Object.create(fs);
  const opened = [];
  fsp.open = async (name,mode) => {
    opened.push([name,mode]);
    return fs.open(name,mode);
  };
  const store = createDocumentStore({fsp});
  const options = {expectedVersion:doc.version,format:doc.format};
  for (let i=0; i<2; i++) {
    const saved = await store.writeDestination(file,doc.text,null,options);
    assert.deepEqual(saved.version,doc.version);
    assert.equal(saved.bytes,doc.bytes);
  }
  assert.deepEqual(opened,[[file,'r'],[file,'r']]);
  const edited = original.slice(0,-1)+'丙';
  const saved = await store.writeDestination(file,edited,null,options);
  assert.ok(saved.version,saved.error);
  assert.notEqual(saved.version.digest,doc.version.digest);
  assert.equal(await fs.readFile(file,'utf8'),edited);
});

test('unchanged text still needs an approved version, complete images and a live window',async t => {
  const file = await fixture(t,'');
  const store = createDocumentStore();
  const first = await store.readDoc(file);
  const stamp = new Date(1700000000000);
  await fs.utimes(file,stamp,stamp);
  const {version} = await store.readDoc(file);
  const save = options => store.writeDestination(file,'',null,{expectedVersion:version,...options});
  for (const expectedVersion of [null,first.version]) {
    const result = await save({expectedVersion,prepare:()=>assert.fail('stale approval')});
    assert.equal(result.code,'external-modified');
    assert.deepEqual(result.observedVersion,version);
  }
  const error = {code:'missing-image',error:'missing'};
  assert.deepEqual(await save({prepare:async()=>error}),error);
  let prepared = false;
  const prepare = async () => { prepared = true; };
  assert.equal((await save({prepare,canPublish:()=>!prepared})).code,'window-expired');
  prepared = false;
  const occupied = await save({prepare,confirmTarget:()=>prepared});
  assert.equal(occupied.otherWindow,true);
  assert.deepEqual(occupied.observedVersion,version);
  prepared = false;
  assert.deepEqual((await save({prepare})).version,version);
  assert.equal(prepared,true);
  assert.deepEqual((await store.readDoc(file)).version,version);
  assert.equal((await store.writeDestination(file+'.new','',null,{expectedVersion:null})).bytes,0);
  assert.equal((await fs.stat(file+'.new')).size,0);
});

test('unchanged save rechecks content and file identity after closing the initial read and preparing images',async t => {
  const stamp = new Date(1700000000000);
  for (const phase of ['close','prepare']) for (const operation of ['edit','swap','delete']) {
    const file = await fixture(t,'甲');
    await fs.utimes(file,stamp,stamp);
    const fsp = Object.create(fs), store = createDocumentStore({fsp});
    const {version} = await store.readDoc(file);
    async function change() {
      if (operation === 'delete') return fs.unlink(file);
      if (operation === 'swap') await fs.rename(file,file+'.old');
      await fs.writeFile(file,operation === 'swap' ? '甲' : '乙');
      await fs.utimes(file,stamp,stamp);
    }
    if (phase === 'close') {
      fsp.open = async (...args) => {
        delete fsp.open;
        const handle = await fs.open(...args);
        const close = handle.close.bind(handle);
        handle.close = async () => { await close(); await change(); };
        return handle;
      };
    }
    const result = await store.writeDestination(file,'甲',null,{
      expectedVersion:version,prepare:phase === 'prepare' ? change : null
    });
    assert.equal(result.code,'external-modified',phase+' '+operation);
    if (operation === 'delete') {
      assert.equal(result.observedVersion,null);
      await assert.rejects(fs.stat(file),{code:'ENOENT'});
    } else {
      const after = await store.readDoc(file);
      assert.equal(after.text,operation === 'swap' ? '甲' : '乙');
      assert.equal(after.mtime,version.mtimeMs);
      assert.deepEqual(result.observedVersion,after.version);
      if (operation === 'swap') assert.deepEqual(result.observedVersion,version);
    }
  }
});

test('unchanged save cannot acknowledge an unreadable target after preparation',async t => {
  const file = await fixture(t,'甲');
  const fsp = Object.create(fs);
  const store = createDocumentStore({fsp});
  const {version} = await store.readDoc(file);
  await assert.rejects(store.writeDestination(file,'甲',null,{expectedVersion:version,async prepare() {
    fsp.open = async () => { throw Object.assign(new Error('unreadable'),{code:'EIO'}); };
  }}),{code:'EIO'});
  assert.deepEqual(await fs.readdir(path.dirname(file)),['note.md']);
  await fs.writeFile(file,'乙'); // The read guard was released even on error.
  assert.equal(await fs.readFile(file,'utf8'),'乙');
});

test('unchanged save keeps a file symlink and rejects a retargeted link',async t => {
  const file = await fixture(t,'甲');
  const other = file+'.other', link = file+'.link';
  const stamp = new Date(1700000000000);
  await fs.writeFile(other,'甲');
  for (const name of [file,other]) await fs.utimes(name,stamp,stamp);
  try { await fs.symlink(file,link,'file'); }
  catch (error) {
    if (error.code === 'EPERM' && process.platform === 'win32') return t.skip('file symlinks unavailable');
    throw error;
  }
  const store = createDocumentStore();
  const {version} = await store.readDoc(link);
  const saved = await store.writeDestination(link,'甲',null,{expectedVersion:version});
  assert.deepEqual(saved.version,version);
  assert.equal((await fs.lstat(link)).isSymbolicLink(),true);
  const result = await store.writeDestination(link,'甲',null,{expectedVersion:version,async prepare() {
    await fs.unlink(link);
    await fs.symlink(other,link,'file');
  }});
  assert.equal(result.code,'external-modified');
  assert.deepEqual(result.observedVersion,version);
  assert.equal((await fs.lstat(link)).isSymbolicLink(),true);
});

test('Windows unchanged save preserves the file through a junction and detects a switch during preparation',
  {skip:process.platform !== 'win32'},async t => {
  const first = await fixture(t,'甲'), second = await fixture(t,'甲');
  const link = path.join(path.dirname(await fixture(t,'')),'current');
  const file = path.join(link,path.basename(first));
  const stamp = new Date(1700000000000);
  for (const name of [first,second]) await fs.utimes(name,stamp,stamp);
  const store = createDocumentStore();
  const identity = async name => (await fs.stat(name,{bigint:true})).ino;
  const a = await identity(first), b = await identity(second);
  assert.notEqual(a,b);
  const pointTo = async name => fs.symlink(await fs.realpath(path.dirname(name)),link,'junction');
  await pointTo(first);
  try {
    const {version} = await store.readDoc(file);
    assert.deepEqual((await store.readDoc(second)).version,version);
    const saved = await store.writeDestination(file,'甲',null,{expectedVersion:version});
    assert.deepEqual(saved.version,version);
    assert.equal(await identity(file),a);
    const result = await store.writeDestination(file,'甲',null,{expectedVersion:version,async prepare() {
      await fs.unlink(link);
      await pointTo(second);
    }});
    assert.equal(result.code,'external-modified');
    assert.deepEqual(result.observedVersion,version);
    assert.equal(await identity(file),b);
    assert.equal((await fs.lstat(link)).isSymbolicLink(),true);
    for (const name of [first,second]) assert.deepEqual((await store.readDoc(name)).version,version);
  } finally {
    await fs.unlink(link).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
});

test('one 中 changes only the intended bytes and reopens in a fresh reader',async t=>{
  const store=createDocumentStore();
  const input='春😀  \r\n轻舟靠岸。\n丙\r没有末尾换行', changed=input.replace('轻舟','轻中舟');
  for (const [encoding,bom] of [['utf8',false],['utf8',true],['utf16le',true],['utf16be',true]]) {
    // Keep expectations independent of the application codec.
    const encode=text=>{
      const value=(bom?'\ufeff':'')+text;
      if (encoding==='utf8') return Buffer.from(value);
      const buffer=Buffer.from(value,'utf16le');
      return encoding==='utf16be' ? buffer.swap16() : buffer;
    };
    const original=encode(input), expected=encode(changed), file=await fixture(t,original);
    const opened=await store.readDoc(file);
    const saved=await store.writeDestination(file,changed,opened.mtime,{expectedVersion:opened.version,format:opened.format});
    assert.equal(saved.bytes-original.byteLength,encoding==='utf8'?3:2);
    const reader=require('node:child_process').execFileSync(process.execPath,['-e',[
      "const file=process.argv[1];",
      "const store=require(process.argv[2]).createDocumentStore();",
      "store.readDoc(file).then(({text,version})=>process.stdout.write(JSON.stringify({",
      "text,version,bytes:require('node:fs').readFileSync(file).toString('hex')})))"
    ].join(''),file,require.resolve('../electron/document-store')],{windowsHide:true,encoding:'utf8'});
    assert.deepEqual(JSON.parse(reader),{text:changed,version:saved.version,bytes:expected.toString('hex')});
  }
});

test('a leading character matching the signature survives a save and reopen',async t => {
  const store = createDocumentStore();
  const file = await fixture(t,'原稿');
  const {version,format} = await store.readDoc(file);
  const text = '\ufeff正文';
  const saved = await store.writeDestination(file,text,null,{expectedVersion:version,format});
  const reopened = await store.readDoc(file);
  assert.equal(reopened.text,text);
  assert.deepEqual(reopened.format,saved.format);
  assert.deepEqual(await fs.readFile(file),Buffer.from('\ufeff'+text));
});

test('NUL-bearing input is protected on open, overwrite, and first save',async t => {
  const store = createDocumentStore();
  for (const hex of ['41004200','fffe000041000000','0000feff00000041','efbbbf410042','feff0000']) {
    const bytes = Buffer.from(hex,'hex'), file = await fixture(t,bytes);
    await assert.rejects(store.readDoc(file),/NUL/);
    assert.equal((await store.writeDestination(file,'改写',null,{})).code,'unsupported-text');
    assert.deepEqual(await fs.readFile(file),bytes);
    await assert.rejects(fs.stat(file+'.new'),{code:'ENOENT'});
    const saved = await store.writeDestination(file+'.new','甲\0乙',null,{});
    assert.equal(saved.code,'invalid-text');
    assert.deepEqual(await fs.readdir(path.dirname(file)),['note.md']);
  }
});

test('a split character cannot silently turn into replacement bytes on disk',async t => {
  const store = createDocumentStore();
  for (const encoding of ['utf8','utf16le','utf16be']) {
    const original = encodeText('桥𠮷岸。',{encoding,bom:true});
    const file = await fixture(t,original);
    const {version,format} = await store.readDoc(file);
    const save = text => store.writeDestination(file,text,null,{expectedVersion:version,format});
    for (const bad of ['桥\ud842','桥\udfb7岸。']) {
      const refused = await save(bad);
      assert.equal(refused.code,'invalid-text');
      assert.match(refused.error,/字符/);
      assert.deepEqual(await fs.readFile(file),original);
    }
    assert.equal((await save('桥𠮷岸。中')).error,undefined);
    assert.equal((await store.readDoc(file)).text,'桥𠮷岸。中');
  }
});

test('invalid input can only be converted to a distinct copy', async t => {
  const store = createDocumentStore();
  for (const hex of ['41ff42', 'fffe41', 'feffd800']) {
    const bytes = Buffer.from(hex, 'hex');
    const file = await fixture(t, bytes);
    const { text, format } = await store.readDoc(file);
    assert.equal(format.lossy, true);
    const options = { sourcePath: file, format };
    assert.equal((await store.writeDestination(file, text, null, options)).code, 'lossy-encoding');
    options.convertedCopy = true;
    assert.equal((await store.writeDestination(file, text, null, options)).code, 'lossy-encoding');
    const copy = file + '.copy';
    const saved = await store.writeDestination(copy, text, null, options);
    assert.equal(saved.format.encoding, 'utf8');
    assert.deepEqual(await fs.readFile(file), bytes);
    assert.equal(await fs.readFile(copy, 'utf8'), text);
  }
});

test('large-file verification streams the last partial chunk and detects its replacement', async t => {
  const prefix = 'x'.repeat(1024 * 1024);
  const file = await fixture(t,prefix+'a');
  const store = createDocumentStore();
  const saved = await store.writeDestination(file,prefix+'b',null,{expectedVersion:(await store.readDoc(file)).version});
  assert.deepEqual(saved.version,(await store.readDoc(file)).version);
  const changed = createDocumentStore({publisher:{...publication,async publish(...args) {
    await publication.publish(...args);
    await fs.writeFile(file,prefix+'d');
  }}});
  const result = await changed.writeDestination(file,prefix+'c',null,{expectedVersion:saved.version});
  assert.equal(result.code,'external-modified');
  assert.deepEqual(result.observedVersion,(await store.readDoc(file)).version);
});

test('same-time modifications and changes after overwrite approval conflict', async t => {
  const file = await fixture(t, 'aaaa');
  const store = createDocumentStore();
  const stamp = new Date(1700000000000);
  await fs.utimes(file, stamp, stamp);
  let { version } = await store.readDoc(file);
  for (const next of ['bbbb', 'cccc']) {
    await fs.writeFile(file, next);
    await fs.utimes(file, stamp, stamp);
    const result = await store.writeDestination(file, 'mine', null, { expectedVersion: version });
    assert.equal(result.code, 'external-modified');
    assert.equal(result.observedVersion.mtimeMs, version.mtimeMs);
    assert.equal(await fs.readFile(file, 'utf8'), next);
    version = result.observedVersion;
  }
});

for (const [phase,code] of [['open','EACCES'],['writeFile','ENOSPC'],['sync','ENOSPC']]) {
  test('temporary '+phase+' failure preserves the original and permits a clean retry',async t => {
    const file = await fixture(t,'原稿\r\n');
    const fsp = Object.create(fs);
    const fail = () => { throw Object.assign(new Error(phase),{code}); };
    fsp.open = async (name,mode) => {
      if (mode !== 'wx') return fs.open(name,mode);
      if (phase === 'open') fail();
      const handle = await fs.open(name,mode);
      handle[phase] = async () => {
        if (phase === 'writeFile') await handle.write('半');
        fail();
      };
      return handle;
    };
    const store = createDocumentStore({fsp});
    const {version} = await store.readDoc(file);
    const save = () => store.writeDestination(file,'新稿\r\n',null,{expectedVersion:version});
    await assert.rejects(save(),{code});
    assert.equal(await fs.readFile(file,'utf8'),'原稿\r\n');
    assert.deepEqual(await fs.readdir(path.dirname(file)),['note.md']);
    delete fsp.open;
    assert.equal((await save()).error,undefined);
    assert.equal(await fs.readFile(file,'utf8'),'新稿\r\n');
  });
}

for (const phase of ['sync', 'retry']) {
  test('rechecks target after ' + phase + ' and removes temporary file', async t => {
    const file = await fixture(t, 'original');
    const alter = () => fs.writeFile(file, 'external');
    const fsp = Object.create(fs);
    if (phase === 'sync') {
      fsp.open = async (p, mode) => {
        const handle = await fs.open(p, mode);
        if (mode === 'wx') {
          const sync = handle.sync.bind(handle);
          handle.sync = async () => { await sync(); await alter(); };
        }
        return handle;
      };
    }
    const publisher = phase === 'retry' ? {async publish() {throw Object.assign(new Error('busy'),{code:'EBUSY'});}} : undefined;
    const store = createDocumentStore({ fsp, platform: 'win32', wait: alter, publisher });
    const { version } = await store.readDoc(file);
    const result = await store.writeDestination(file, 'mine', null, { expectedVersion: version });
    assert.equal(result.code, 'external-modified');
    assert.equal(await fs.readFile(file, 'utf8'), 'external');
    assert.deepEqual(await fs.readdir(path.dirname(file)), ['note.md']);
  });
}

test('create never overwrites a file that appeared after verification', async t => {
  const file = await fixture(t,'unused')+'.new';
  const store = createDocumentStore({publisher:{...publication,async publish(tmp,target,backup) {
    await fs.writeFile(file,'another editor');
    await publication.publish(tmp,target,backup);
  }}});
  const result = await store.writeDestination(file,'draft',null,{expectedVersion:null});
  assert.equal(result.code,'external-modified');
  assert.equal(await fs.readFile(file,'utf8'),'another editor');
  assert.deepEqual((await fs.readdir(path.dirname(file))).sort(),['note.md','note.md.new']);
});

test('another editor replacing our completed save is not acknowledged as saved',async t => {
  const file = await fixture(t,'initial');
  const store = createDocumentStore({publisher:{...publication,async publish(...args) {
    await publication.publish(...args);
    await fs.writeFile(file,'other');
  }}});
  const result = await store.writeDestination(file,'draft');
  assert.equal(result.code,'external-modified');
  assert.equal((await store.readDoc(file)).text,'other');
  if (publication.hasBackup) assert.equal(await fs.readFile(result.recoveryPath,'utf8'),'initial');
});

for (const phase of ['before replacement','after replacement']) {
  test('identical bytes in a different file '+phase+' are detected',async t => {
    const file = await fixture(t,'approved'), stamp = new Date(1700000000000);
    await fs.utimes(file,stamp,stamp);
    const store = createDocumentStore({publisher:{...publication,async publish(...args) {
      const before = phase === 'before replacement';
      if (!before) await publication.publish(...args);
      await fs.rename(file,file+'.removed');
      await fs.writeFile(file,before ? 'approved' : 'draft');
      await fs.utimes(file,stamp,stamp);
      if (before) await publication.publish(...args);
    }}});
    if (phase === 'before replacement' && !publication.hasBackup) return;
    const result = await store.writeDestination(file,'draft');
    assert.equal(result.code,phase === 'before replacement' ? 'save-race' : 'external-modified');
    if (publication.hasBackup) assert.equal(await fs.readFile(result.recoveryPath,'utf8'),'approved');
    assert.equal(await fs.readFile(file,'utf8'),'draft');
  });
}

test('post-publication permission failure without a backup is an unconfirmed replacement',async t => {
  const file = await fixture(t,'old');
  const store = createDocumentStore({publisher:{
    publish:(tmp,target)=>fs.rename(tmp,target),
    holdPublished() { throw Object.assign(new Error('denied'),{code:'EACCES'}); }
  }});
  const result = await store.writeDestination(file,'new');
  assert.equal(await fs.readFile(file,'utf8'),'new');
  assert.equal(result.code,'save-race');
  assert.equal(result.recoveryPath,undefined);
});

for (const failure of ['missing','unreadable','replaced backup']) {
  test('confirmation retains the previous file on '+failure,async t => {
    const file = await fixture(t,'approved');
    const fsp = Object.create(fs);
    let published = false, savedPath;
    fsp.open = async (name,mode) => {
      if (published && name === file && failure === 'unreadable') {
        throw Object.assign(new Error('read denied'),{code:'EACCES'});
      }
      if (published && name === file && failure === 'replaced backup') {
        await fs.rename(savedPath,savedPath+'.saved');
        await fs.writeFile(savedPath,'unrelated');
      }
      return fs.open(name,mode);
    };
    const store = createDocumentStore({fsp,publisher:{hasBackup:true,async publish(tmp,target,backup) {
      await fs.rename(target,backup);
      await fs.rename(tmp,target);
      if (failure === 'missing') await fs.unlink(target);
      savedPath = backup;
      published = true;
    }}});
    const result = await store.writeDestination(file,'draft');
    assert.equal(result.code,failure === 'missing' ? 'external-modified' : 'save-race');
    assert.equal(result.recoveryPath,savedPath);
    assert.equal(await fs.readFile(savedPath,'utf8'),failure === 'replaced backup' ? 'unrelated' : 'approved');
    if (failure === 'replaced backup') assert.equal(await fs.readFile(savedPath+'.saved','utf8'),'approved');
  });
}

test('Windows guards the published path through backup cleanup and then releases it',
  {skip:!publication.holdPublished},async t => {
  const file = await fixture(t,'initial'), fsp = Object.create(fs);
  let checked = 0;
  fsp.unlink = async name => {
    if (name.endsWith('.bak')) {
      const denied = e => ['EBUSY','EPERM','EACCES'].includes(e.code);
      assert.equal(await fs.readFile(file,'utf8'),'draft');
      await assert.rejects(fs.writeFile(file,'interleaved'),denied);
      await assert.rejects(fs.rename(file,file+'.swapped'),denied);
      checked++;
    }
    return fs.unlink(name);
  };
  const result = await createDocumentStore({fsp}).writeDestination(file,'draft');
  assert.ok(result.version,result.error);
  assert.equal(checked,1);
  await fs.writeFile(file,'later');
  assert.equal(await fs.readFile(file,'utf8'),'later');
});

test('Windows protects the approved file from an in-place writer', {skip:!publication.hold},async t => {
  const file = await fixture(t,'initial');
  const writer = await fs.open(file,'r+');
  try {
    const store = createDocumentStore({wait:async()=>{}});
    await assert.rejects(store.writeDestination(file,'draft'),{code:'EBUSY'});
    await assert.rejects(store.writeDestination(file,'initial',null,{}),{code:'EBUSY'});
    assert.equal(await fs.readFile(file,'utf8'),'initial');
  } finally { await writer.close(); }
  await createDocumentStore().writeDestination(file,'unlocked');
  assert.equal(await fs.readFile(file,'utf8'),'unlocked');
});

test('Windows retains a swapped-in version even with identical length and time', {skip:!publication.hasBackup},async t => {
  const file = await fixture(t,'first'), stamp = new Date(1700000000000);
  await fs.utimes(file,stamp,stamp);
  const store = createDocumentStore({publisher:{...publication,async publish(tmp,target,backup) {
    const replace = target+'.other';
    await fs.writeFile(replace,'other');
    await fs.utimes(replace,stamp,stamp);
    // A plain overwrite rename is blocked by the live reader on Windows.
    // A writer can still move the approved file away and reuse its name.
    await fs.rename(target,target+'.old');
    await fs.rename(replace,target);
    await publication.publish(tmp,target,backup);
  }}});
  const result = await store.writeDestination(file,'draft');
  assert.equal(result.code,'save-race');
  assert.equal(await fs.readFile(result.recoveryPath,'utf8'),'other');
  assert.equal(await fs.readFile(file,'utf8'),'draft');
});

test('never clean up a displaced version when replacement is interrupted',async t => {
  const file = await fixture(t,'initial');
  const store = createDocumentStore({publisher:{hasBackup:true,async publish(tmp,target,backup) {
    await fs.rename(target,backup);
    throw Object.assign(new Error('interrupted'),{code:'EBUSY'});
  }}});
  const result = await store.writeDestination(file,'draft');
  assert.equal(result.code,'save-race');
  assert.equal(await fs.readFile(result.recoveryPath,'utf8'),'initial');
  assert.deepEqual(await fs.readdir(path.dirname(file)),[path.basename(result.recoveryPath)]);
});

test('an export snapshot protects an existing, newly created, changed or newly claimed target', async t => {
  const store = createDocumentStore();
  const file = await fixture(t, 'before');
  let allowed = true;
  const choose = () => store.prepareExport(file,() => allowed);
  const older = await choose();
  const write = await store.writeDestination(file,'latest');
  assert.equal(write.bytes,6);
  assert.equal((await older(Buffer.from('%PDF'))).code,'external-modified');
  assert.equal(await fs.readFile(file,'utf8'),'latest');

  const lost = await choose();
  await fs.unlink(file);
  assert.equal((await lost('stale')).code,'external-modified');
  const empty = await choose();
  await fs.writeFile(file,'new');
  assert.equal((await empty('stale')).code,'external-modified');

  const prior = await choose();
  allowed = false;
  assert.equal((await prior('stale')).code,'window-expired');
  assert.equal(await fs.readFile(file,'utf8'),'new');
  allowed = true;
  const current = await choose();
  const bytes = Buffer.from([0,37,80,68,70,255]);
  assert.equal((await current(bytes)).bytes,bytes.length);
  assert.deepEqual(await fs.readFile(file),bytes);
  assert.deepEqual(await fs.readdir(path.dirname(file)),[path.basename(file)]);
});

test('expired publisher leaves disk untouched and removes the temporary file', async t => {
  const file = await fixture(t, 'before');
  const result = await createDocumentStore().writeDestination(file, 'after', null, { canPublish: () => false });
  assert.equal(result.code, 'window-expired');
  assert.equal(await fs.readFile(file, 'utf8'), 'before');
  assert.deepEqual(await fs.readdir(path.dirname(file)), ['note.md']);
});

test('pasted images survive first save and cross-directory copies without overwriting conflicts', async t => {
  const source = await fixture(t, '');
  const root = path.dirname(source);
  const images = require('../electron/managed-images').createManagedImages(path.join(root, 'cache'));
  const bytes = Buffer.from('test image');
  const image = await images.paste(null, bytes, 'png');
  const md = '![图片](' + image.src + ')\n![手写](.assets/other.png)';
  await images.prepare(null, source, md);
  const third = path.join(root,'加注释','手稿.md');
  await images.prepare(source,third,"![岸](<./"+image.src+"> '标题')");
  assert.deepEqual(await fs.readFile(path.join(path.dirname(third),image.src)),bytes);
  const second = path.join(root, 'new', 'copy.md');
  await images.prepare(source, second, md);
  await images.prepare(source, second, md);
  const target = path.join(path.dirname(second), image.src);
  assert.deepEqual(await fs.readFile(target), bytes);
  await fs.writeFile(target, 'unrelated');
  await assert.rejects(images.prepare(source, second, md), /同名/);
  assert.equal(await fs.readFile(target, 'utf8'), 'unrelated');
  assert.deepEqual(await fs.readFile(image.path), bytes);
  assert.deepEqual(await fs.readFile(path.join(root, image.src)), bytes);
});

test('only Markdown images in the saved syntax travel with a copy',async t=>{
  const source = await fixture(t,'A'), root = path.dirname(source);
  const images = require('../electron/managed-images').createManagedImages(path.join(root,'cache'));
  const bytes = await fs.readFile(path.join(__dirname,'../assets/icon.png'));
  const {src} = await images.paste(source,bytes,'png');
  const direct = '![岸](<./'+src+"> '图题')";
  const ref = '![水尺][ 岸 ]', def = '[岸]: <'+src+'> "图题"';
  const missing = '.assets/timaeus-'+'a'.repeat(64)+'.png';
  const lost = '![]('+missing+')';
  const cases = [
    ['full',ref+'\n\n'+def,true],
    ['collapsed','![岸][]\n\n'+def,true],
    ['shortcut','![岸]\n\n'+def,true],
    ['first definition','![岸]\n\n'+def+'\n\n[岸]: '+missing,true],
    ['duplicate',direct+' '+direct+' '+ref+'\r\n\r\n'+def,true],
    ['nested','> - **'+ref+'**\n\n'+def,true],
    ['heading','## '+direct,true],
    ['table','| 甲 | 乙 |\n|---|---|\n| '+ref+' | '+direct+' | \n\n'+def,true],
    ['note','[^1]: '+ref+'\n\n'+def,true],
    ['long','雨。\n\n'.repeat(5000)+ref+'\n\n'+def,true],
    ['code','\x60'+direct+'\x60',false],
    ['fence','~~~md\n'+direct+'\n~~~',false],
    ['nested fence','> - ~~~md\n>   '+direct+'\n>   ~~~',false],
    ['html comment','岸 <!-- '+direct+' -->',false],
    ['html','<div>\n'+direct+'\n</div>',false],
    ['escape','\\'+direct,false],
    ['unused',def,false],
    ['ordinary link','[岸]('+src+')',false],
    ['frontmatter','---\nexample: '+direct+'\n---\n',false],
    ['missing sample','\x60'+lost+'\x60\n\n~~~\n'+lost+'\n~~~',false],
    ['html image','<img src="'+src+'">',true],
    ['disabled image','<img src="'+src+'">',false,{html:false}],
    ['unknown image attributes','<img src="'+src+'" loading="lazy">',false],
    ['inert example','<pre><img src="'+src+'"></pre>',false],
    ['figure','<figure>\n<img alt="岸" src="'+src+'" width="540">\n<figcaption>岸</figcaption>\n</figure>',true],
    ['folded','<details><summary>图</summary>\n\n'+direct+'\n\n</details>',true],
    ['math','$'+direct+'$',false,{math:true}],
    ['disabled math','$'+direct+'$',true,{math:false}],
    ['disabled block math','$$\n'+direct+'\n$$',true,{math:false}],
    ['disabled nested math','> $$\n> '+direct+'\n> $$',true,{math:false}],
    ['commonmark',ref+'\n\n'+def,true,{tables:false,footnotes:false,math:false}]
  ];
  require('../js/lexer');require('../js/inline');require('../js/highlighter');require('../js/render');
  const {MF}=globalThis;
  for(const [name,text,want,syntax={}] of cases){
    const dest=path.join(root,name,'副本 #%.md');
    const {li,blocks}=MF.lex(text,syntax);
    const opts={...syntax,live:true,refs:MF.collectRefDefs(li,blocks)};
    const shown=blocks.some(b=>b.type!=='refdef'&&MF.renderBlock(li,b,opts).includes('class="mf-img"'));
    assert.equal(shown,want,name+' renderer');
    await images.prepare(source,dest,text,syntax);
    const dir=path.join(path.dirname(dest),'.assets');
    const names=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e});
    assert.deepEqual(names,want?[path.basename(src)]:[],name);
    if(want)assert.deepEqual(await fs.readFile(path.join(path.dirname(dest),src)),bytes,name);
  }
  await assert.rejects(images.prepare(source,path.join(root,'missing','稿.md'),lost),{code:'ENOENT'});
  await assert.rejects(images.prepare(source,null,'![岸]\n\n[岸]: '+missing),{code:'ENOENT'});
  await images.prepare(source,source,lost);
  await images.prepare(source,null,ref+'\n\n'+def);
  assert.deepEqual(await fs.readFile(path.join(root,'cache',src)),bytes);
});

test('the last rendered quote agrees with plain text, search spans and the image inventory',async t=>{
  require('../js/lexer'); require('../js/inline'); require('../js/highlighter');
  require('../js/render'); require('../js/find-replace');
  const {MF} = globalThis, {findInText,compileMatcher} = MF.FindReplace;
  assert.equal(MF.containers.MAX_DEPTH,16);
  const source = await fixture(t,'原件'), root = path.dirname(source);
  const images = require('../electron/managed-images').createManagedImages(path.join(root,'cache'));
  const bytes = Buffer.from('image bytes');
  const {src} = await images.paste(source,bytes,'png');
  const direct = '![水尺]('+src+')', def = '\r\n\r\n[图]: <./'+src+'>';
  const cases = [
    ['direct','渡口 '+direct,true],
    ['reference','渡口 ![水尺][图]',true],
    ['heading','## 渡口 '+direct,true],
    ['table','| 渡口 | 岸 |\n|---|---|\n| 甲 | ![水尺][图] |',true],
    ['inline code','渡口 ' + '\x60'+direct+'\x60',false],
    ['fence','~~~md\n渡口 '+direct+'\n~~~',false],
    ['prose','渡口 **轻舟**',false]
  ];
  for (const depth of [16,17,18]) for (const [kind,body,picture] of cases) {
    const prefix = '> '.repeat(depth), label = kind+'-'+depth;
    const quoted = body.split('\n').map(line=>prefix+line).join('\r\n');
    const text = quoted+def, syntax = {noteLinks:true};
    const {li,blocks} = MF.lex(text,syntax);
    const opts = {...syntax,live:true,refs:MF.collectRefDefs(li,blocks)};
    const html = MF.renderBlock(li,blocks[0],opts);
    const visible = picture && depth<=17;
    assert.equal(html.includes('class="mf-img"'),visible,label);
    const [hit] = findInText(quoted,compileMatcher('渡口'));
    assert.equal(hit.offset,quoted.indexOf('渡口'),label);
    const {runs} = MF.containers.textMap(blocks[0],quoted,opts);
    if (depth<=17 && kind!=='fence') {
      const run = runs.find(r=>r?.src.includes('渡口'));
      assert.equal(run.toRaw(run.src.indexOf('渡口')),hit.offset,label);
    } else assert.equal(runs.length,0,label);
    if (kind==='prose') {
      assert.equal(html.includes('class="mf-pre"'),depth===18,label);
      assert.equal(MF.blockToPlainText(li,blocks[0],opts),depth<=17?'渡口 轻舟':body,label);
    }
    const dest = path.join(root,label,'副本.md');
    await images.prepare(source,dest,text,syntax);
    const image = path.join(path.dirname(dest),src);
    if (visible) assert.deepEqual(await fs.readFile(image),bytes,label);
    else await assert.rejects(fs.stat(image),{code:'ENOENT'},label);
  }
});

test('a multiline HTML comment protects its body but not the Markdown on its closing line',async t=>{
  require('../js/lexer'); require('../js/inline'); require('../js/highlighter');
  require('../js/render'); require('../js/find-replace');
  const {MF} = globalThis, {findInText,compileMatcher} = MF.FindReplace;
  const source = await fixture(t,'原件'), root = path.dirname(source);
  const images = require('../electron/managed-images').createManagedImages(path.join(root,'cache'));
  const bytes = Buffer.from('picture');
  const {src} = await images.paste(source,bytes,'png');
  const hidden = '.assets/timaeus-'+'0'.repeat(64)+'.png';
  const comment = '<!-- 私注 ![藏]('+hidden+')\r\n\r\n校样 -->';
  const defs = '\r\n\r\n[图]: <./'+src+'>';
  const cases = [
    ['top',comment+' 正文 ![水尺]('+src+')'],
    ['quote','> > '+comment.replaceAll('\r\n','\r\n> > ')+' 正文 [![水尺][图]](岸.md)'],
    ['list','- '+(comment+' 正文 ![水尺][图]').replaceAll('\r\n','\r\n  ')],
    ['footnote','[^岸]: '+(comment+' 正文 ![水尺][图]').replaceAll('\r\n','\r\n    ')]
  ];
  for (const [label,body] of cases) for (const html of [true,false]) {
    const text = body+defs, syntax = {html};
    const {li,blocks} = MF.lex(text,syntax);
    const opts = {html,refs:MF.collectRefDefs(li,blocks)};
    const live = MF.renderBlock(li,blocks[0],{...opts,live:true});
    assert.equal(live.includes('class="mf-img"'),true,label);
    const dest = path.join(root,label+'-'+html,'副本.md');
    await images.prepare(source,dest,text,syntax);
    const pic = path.join(path.dirname(dest),src);
    assert.deepEqual(await fs.readFile(pic),bytes,label);
    const exported = MF.renderDocument(li,blocks,opts);
    const copy = MF.clipboardBlocks({li,getBlock:i=>blocks[i],serialize:()=>text},0,blocks.length,{...opts,forClipboard:true},0);
    assert.equal(copy.markdown,text);
    for (const output of [exported,copy.html,copy.text]) {
      assert.match(output,/正文/);
      assert.doesNotMatch(output,/私注|校样|藏/);
    }
    for (const output of [exported,copy.html]) assert.ok(output.includes('class="mf-img"'),label);
    assert.doesNotMatch(copy.text,/\.assets|!\[/);
    const [hit] = findInText(body,compileMatcher('正文'));
    const run = MF.containers.inlineMap(blocks[0],body,opts).runs.find(r=>r?.src.includes('正文'));
    assert.ok(run,label);
    if (run) assert.equal(run.toRaw(run.src.indexOf('正文')),hit.offset,label);
    assert.ok(!MF.containers.textMap(blocks[0],body,opts).runs.some(Boolean));
  }
});

test('a second comment on the closing line cannot grant a read or leak into published prose',async t=>{
  require('../js/lexer'); require('../js/inline'); require('../js/highlighter'); require('../js/render');
  const {MF} = globalThis, links = require('../js/note-links');
  const source = await fixture(t,'原件'), root = path.dirname(source);
  const images = require('../electron/managed-images').createManagedImages(path.join(root,'cache'));
  const {src} = await images.paste(source,Buffer.from('picture'),'png');
  const hidden = '.assets/timaeus-'+'0'.repeat(64)+'.png';
  const start = '<!-- 私稿\n\n校完 --> 正文 [岸](岸.md) ';
  const secret = '保密 [密](密.md) ![藏]('+hidden+')';
  const pic = ' ![舟]('+src+')';
  const cases = [
    ['unfinished',pic+' <!-- '+secret,true],
    ['continued',pic+' <!-- 备注\n'+secret,true],
    ['closed','<!-- 备注\n\n'+secret+'\n收尾 --> [读](读.md)'+pic,false],
    ['examples','\x60<!-- 例\x60 \\<!-- [书](书.md "<!-- 例")'+pic,false]
  ];
  for (const [name,tail,unfinished] of cases) for (const prefix of ['','> > ']) {
    const label = name+(prefix?'quote':'top');
    const text = (start+tail).split('\n').map(line=>prefix+line).join('\r\n')+'\r\n\r\n另段';
    const {li,blocks} = MF.lex(text,{}), opts = {refs:MF.collectRefDefs(li,blocks)};
    const dest = path.join(root,label,'副本.md');
    await images.prepare(source,dest,text,{});
    assert.deepEqual(await fs.readdir(path.join(root,label,'.assets')),[path.basename(src)]);
    const live = MF.renderBlock(li,blocks[0],{...opts,live:true});
    assert.equal(live.includes('data-mf-error'),unfinished,label);
    assert.ok(!live.includes(hidden) || !live.includes('src="'+hidden+'"'));
    let warnings = 0;
    const html = MF.renderDocument(li,blocks,{...opts,incompleteComment(){ warnings++; }});
    assert.equal(warnings,Number(unfinished),label);
    const copy = MF.clipboardBlocks({li,getBlock:i=>blocks[i],serialize:()=>text},0,blocks.length,{...opts,forClipboard:true},0);
    assert.equal(copy.markdown,text);
    for (const prose of [copy.text,copy.html,html]) {
      assert.doesNotMatch(prose,/私稿|保密|密\.md|藏/);
      assert.match(prose,/正文[\s\S]*舟[\s\S]*另段/);
    }
    const {uses} = links.analyze(text);
    assert.doesNotMatch(JSON.stringify(uses),/保密|密\.md|藏/);
    const expected = name==='closed'?['岸.md','读.md']:name==='examples'?['岸.md','书.md']:['岸.md'];
    assert.deepEqual(uses.map(u=>u.url),expected);
    for (const u of uses) assert.equal(text.slice(u.addressStart,u.addressEnd),u.url);
  }
});

test('comment boundaries agree with the loaded document across view switches',async()=>{
  for (const mod of ['lexer','inline','height-map','document-model','render']) require('../js/'+mod);
  const {MF} = globalThis;
  const name = 'timaeus-'+'a'.repeat(64)+'.png';
  const images = require('../electron/managed-images').createManagedImages('unused');
  for (const marker of ['<!-- 私注','$x<!-- y$','\x60<!-- 例\x60']) {
    const text = '<!-- 首\r\n\r\n结束 --> 正文 '+marker+'\r\n![图](.assets/'+name+')\r\n--> 尾文';
    for (const html of [false,true]) for (const math of [false,true]) {
      const opts = MF.markdownSyntax({html,math}), doc = new MF.DocumentModel(opts);
      doc.load(text);
      const rendered = doc.blocks.map(b=>MF.renderBlock(doc.li,b,{...opts,live:true})).join('');
      const projected = await images.originsFor(text,opts,new Map([[name,null]]));
      assert.equal(!!projected?.length,rendered.includes('class="mf-img"'),marker+' '+html+' '+math);
      if (marker==='<!-- 私注') assert.ok(!projected?.length);
      assert.equal(doc.serialize(),text);
    }
  }
});
