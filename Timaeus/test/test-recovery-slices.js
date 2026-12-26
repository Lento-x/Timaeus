'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setImmediate: turn} = require('node:timers/promises');
const {createRecovery,limits} = require('../electron/recovery');
const chunk = 128*1024;

async function fixture(t,options) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-draft-slices-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const disk = Object.create(fs);
  return {root,disk,use:createRecovery(root,{disk,...options})};
}

test('draft slicing preserves exact JSON bytes, metadata order, escapes and paired or isolated surrogates',async t=>{
  const {use} = await fixture(t);
  const name = '正文 "text":"" .md';
  const escaped = '\r\n\t\b\f"\\\u0000\u001f\u2028\u2029';
  const body = '\udc00'+'桥'.repeat(chunk-2)+'𠮷'+'x'.repeat(chunk-2)+'\ud800'+escaped+
    '舟'.repeat(chunk)+'\udc00甲\ud800';
  const syntax = {nested:{text:''},other:'"text":"body"'};
  const imageOrigins = [['.assets/图.png','folder\\a'],['.assets/图2.png','\n']];
  let id;
  for(const order of [
    {name,text:'甲乙今日渡口江水平静'},
    {text:'x'.repeat(2*chunk),name},
    {name,text:'x'.repeat(2*chunk+1),ignored:undefined},
    {text:body,name,syntax,imageOrigins},
    {name,syntax,text:body,imageOrigins},
    {name,syntax,imageOrigins,text:body},
    {name,text:'\ud800'.repeat(2*chunk+1),ignored:undefined}
  ]) {
    const input = {id,...order};
    const result = await use(1,'write',input);
    id = result.id;
    assert.ok((await fs.readFile(result.path)).equals(Buffer.from(JSON.stringify({...input,id}))));
    assert.ok((await use(1,'read',{id})).text===order.text);
  }
});

test('a pending draft yields to input and keeps one version through a queued read and removal',async t=>{
  const {use,disk,root} = await fixture(t);
  const {id} = await use(1,'write',{name:'原稿.md',text:'原稿'});
  const events = [];
  disk.readdir = (...args)=>{events.push('quota');return fs.readdir(...args);};
  const text = '水'.repeat(3*chunk)+'𠮷';
  const input = {id,name:'续写.md',text,metadata:{text:'一'}};
  const writing = use(1,'write',input);
  const next = turn().then(()=>{
    events.push('input');
    input.text = '另一份稿';
    input.metadata.text = '二';
  });
  const wrongOwner = assert.rejects(use(2,'write',{...input}),/失效/);
  const reading = use(1,'read',{id});
  const removing = use(1,'remove',{id});
  const late = assert.rejects(use(1,'write',{id,name:'续写.md',text}),/失效/);
  const [,,,snapshot] = await Promise.all([writing,next,wrongOwner,reading,removing,late]);
  assert.deepEqual(events,['input','quota']);
  assert.ok(snapshot.text===text);
  assert.equal(snapshot.metadata.text,'一');
  assert.deepEqual(await fs.readdir(root),[]);
});

test('UTF-8 quota and expanded JSON quota stay independent while two windows contend',async t=>{
  const text = '桥'.repeat(2796202)+'ab';
  assert.equal(Buffer.byteLength(text),limits.textBytes);
  const doc = {name:'同舟.md',text};
  const limit = Buffer.byteLength(JSON.stringify({...doc,id:'x'.repeat(36)}));
  const {use} = await fixture(t,{limit});
  const first = use(1,'write',doc);
  const second = assert.rejects(use(2,'write',doc),/空间已满/);
  const {id} = await first;
  await second;
  await assert.rejects(use(1,'write',{...doc,id,text:text+'c'}),/草稿超过/);
  await assert.rejects(use(1,'write',{...doc,id,text:text.slice(0,-1)+'\n'}),/空间已满/);
  assert.ok((await use(1,'read',{id})).text===text);
  await use(1,'write',{...doc,id,text:text.slice(0,-1)});
  assert.ok((await use(1,'read',{id})).text===text.slice(0,-1));
});

test('short, corrupted and failed large temporary writes retain the previous complete draft',async t=>{
  const {use,root,disk} = await fixture(t);
  const {id} = await use(1,'write',{name:'过桥.md',text:'上次确认'});
  const next = {id,name:'过桥.md',text:'新稿\r\n'.repeat(chunk)};
  for(const failure of ['short','corrupt','rename']){
    disk.writeFile = async (p,bytes,options)=>{
      const copy = Buffer.from(bytes);
      if(failure==='corrupt')copy[chunk]^=1;
      return fs.writeFile(p,failure==='short'?copy.subarray(0,chunk):copy,options);
    };
    if(failure==='rename')disk.rename = async ()=>{throw Error('publish failed');};
    await assert.rejects(use(1,'write',next),failure==='rename'?/publish failed/:/核对/);
    assert.equal((await use(1,'read',{id})).text,'上次确认');
    assert.deepEqual(await fs.readdir(root),[id+'.json']);
  }
  delete disk.writeFile;
  delete disk.rename;
  await use(1,'write',next);
  assert.ok((await use(1,'read',{id})).text===next.text);
});
