'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
require('../js/document-model.js');
require('../js/lexer.js');
require('../js/height-map.js');
require('../js/containers.js');
require('../js/document-session.js');
const MF = globalThis.MF;
MF.App = class {
  constructor(text) {
    this.doc = new MF.DocumentModel();
    this.doc.load(text);
    this.settings = {footnotes:true};
    this.editor = {editing:-1,changed:false};
  }
  get li() { return this.doc.li; }
  renderOpts() { return this.settings; }
};
require('../js/app-navigation.js');

const gap = '另一页。\n\n'.repeat(620);
const prefix = '读到这里[^尺]。\n\n~~~md\n[^尺]: 示例甲\n~~~\n\n> ~~~\n> [^尺]: 示例乙\n> ~~~\n\n';
const caption = '[^尺]: 第一条。';
async function read(app,id='尺',peek=false) {
  const found = await app.locateNote(id,()=>true,peek);
  if (found?.block) return MF.blockText(found.li,found.block).trimEnd();
}
function countReads(app) {
  const get = app.doc.getBlock;
  let n = 0;
  app.doc.getBlock = function (i) { n++; return get.call(this,i); };
  return () => n;
}

test('a distant definition found by the preview is reused by the reader without scanning the book again',async () => {
  for (const source of [caption,'> - '+caption,'[^外]: '+caption]) {
    const raw = prefix+gap+source+'\n\n[^尺]: 后来的同名定义。\n';
    const app = new MF.App(raw), reads = countReads(app);
    assert.equal(await read(app,'尺',true),caption);
    const first = reads();
    assert.equal(await read(app),caption);
    assert.ok(reads()-first<=2,'blocks read on repeat: '+(reads()-first));
    assert.equal(app.doc.serialize(),raw);
  }
});

test('a changed, renamed or newly inserted active definition cannot be hidden by a prior hit',async () => {
  const raw = '[^甲]: 原本的注。\n\n'+gap+caption;
  const app = new MF.App(raw);
  assert.equal(await read(app),caption);
  const i = app.doc.blocks.findIndex(b => b.footnoteId==='尺');
  let text = '[^尺]: 修订中的注。';
  app.editor = {editing:i,changed:true,snapshotEdit:()=>({text})};
  assert.equal(await read(app),text);
  text = '[^乙]: 改名。';
  assert.equal(await read(app),undefined);
  assert.equal(await read(app,'乙'),text);
  app.editor.editing = 0;
  text = '[^尺]: 改了更早的一条。';
  assert.equal(await read(app),text);
  app.editor.editing = 2;
  text = '[^尺]: 原来的普通段落改为脚注。';
  assert.equal(await read(app),text);
  app.editor.changed = false;
  assert.equal(await read(app),caption);
  assert.equal(app.doc.serialize(),raw);
});

test('a prior hit survives neither a changed partition nor an unrelated manuscript with identical counters',async () => {
  const raw = '[^甲]: 待改的注。\n\n'+gap+caption;
  const app = new MF.App(raw), doc = app.doc;
  assert.equal(await read(app),caption);
  const early = '[^尺]: 改在前面。';
  assert.ok(doc.applyEdit(0,early+'\n'));
  assert.equal(await read(app),early);
  assert.ok(doc.undo());
  assert.equal(await read(app),caption);
  assert.ok(doc.redo());
  assert.equal(await read(app),early);
  app.settings.footnotes = false;
  doc.setSyntax(app.settings);
  assert.equal(await read(app),undefined);
  app.settings.footnotes = true;
  doc.setSyntax(app.settings);
  assert.equal(await read(app),early);
  // Real document installation keeps the same model instance.
  Object.assign(doc,new MF.App(gap+caption).doc);
  assert.equal(await read(app),caption);
  Object.assign(doc,new MF.App('[^尺]: 新稿第一条。\n\n'+gap+'[^尺]: 新稿最后一条。').doc);
  assert.equal(await read(app),'[^尺]: 新稿第一条。');
});

test('cancelled lookups and deferred previews do not publish unverified positions',async () => {
  const raw = gap+'> ~~~\n> [^尺]: '+'示'.repeat(17000)+'\n> ~~~\n\n'+caption;
  const app = new MF.App(raw);
  let live = true;
  const pending = app.locateNote('尺',()=>live);
  live = false;
  assert.equal(await pending,null);
  assert.ok((await app.locateNote('尺',()=>true,true)).deferred);
  assert.equal(await read(app),caption);
  assert.equal(app.doc.serialize(),raw);
});

test('a long note renamed in an active draft must not show a later duplicate in its place',async () => {
  const raw = '[^旧]: '+'岸'.repeat(17000)+'\n\n'+gap+caption;
  const app = new MF.App(raw);
  assert.equal(await read(app),caption);
  let reads = 0;
  const text = raw.slice(0,raw.indexOf('\n')).replace('[^旧]:','[^尺]:');
  app.editor = {changed:true,editing:0,snapshotEdit:()=>{reads++;return {text};}};
  const peek = await app.locateNote('尺',()=>true,true);
  assert.ok(peek.deferred && peek.index===0);
  assert.equal(reads,0);
  assert.equal(await read(app),text);
  assert.equal(reads,1);
  app.editor.changed = false;
  assert.equal(await read(app),caption);
});

test('a mark on either edge of a batch is found in full, with original indentation and line endings',async () => {
  const ids = [511,512,513,1023,1024,1025];
  for (const eol of ['\n','\r\n']) {
    const rows = Array.from({length:1200},(_,i) => ids.includes(i) ?
      '  [^号'+i+']:\t 第'+i+'行。' : '# 章'+i);
    const raw = rows.join(eol);
    const app = new MF.App(raw);
    for (const id of ids) {
      const hit = await app.locateNote('号'+id,()=>true,true);
      assert.equal(hit.index,id);
      assert.equal(MF.blockText(hit.li,hit.block),rows[id]+eol);
    }
    assert.equal(app.doc.serialize(),raw);
  }
});

test('expanded blank lines, long fenced examples and repartitioned tables never steal a nested definition',async () => {
  const raw = '\n\n'+'段落。\n\n\n\n'.repeat(135)+
    '~~~md\n[^尺]: '+'示'.repeat(140000)+'\n~~~\n\n'+
    '甲|乙\n---|---\n一|二\n\n'+gap+'> - '+caption+'\n';
  const app = new MF.App(raw);
  for (const tables of [true,false,true]) {
    app.settings.tables = tables;
    app.doc.setSyntax(app.settings);
    assert.equal(await read(app),caption);
    assert.equal(await read(app,'尺',true),caption);
    assert.equal(app.doc.serialize(),raw);
  }
});

test('a suspended batch never reads a newer manuscript through its old source offsets',async () => {
  for (const replace of [true,false]) {
    const app = new MF.App(gap+caption);
    const pending = app.locateNote('尺',()=>true);
    if (replace) Object.assign(app.doc,new MF.App('[^尺]: 另一本。\n\n'+gap+caption).doc);
    else assert.ok(app.doc.applyEdit(0,'[^尺]: 另一本。\n'));
    assert.equal(await pending,undefined);
    assert.equal(await read(app),'[^尺]: 另一本。');
  }
});
