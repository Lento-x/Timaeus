// node 规划/99分/验收/1228-note-paths.cjs
// Uses synthetic drive letters and Pandoc's stdin. No manuscript is opened.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path').win32;
const {pathToFileURL,fileURLToPath} = require('node:url');
const {spawnSync} = require('node:child_process');
const links = require('../../../Timaeus/js/note-links');
const insert = require('../../../Timaeus/js/note-insert');

const root = 'D:\\文稿_资料 #1 (录入)\\日常';
const moved = 'E:\\迁移\\札记';
const source = path.join(root,'稿件','春雨前（草稿）.md');
const external = path.join(path.dirname(root),'日常-外篇');
const url = p=>pathToFileURL(p,{windows:true});
const original = url(source), next = url(source.replace(root,moved));
const fragments = ['第二章-1','part-2','école','甲#乙','e\u0301','%23'];
const names = new Set([
  '第 20 章','第#1回','%23','［底稿］ (原作)','_Table','==mark==','^2026','^abc x','^_a','~书名~','$$',
  '[1]','[]','[^1]','![a]','F 有两个  空格','前面和后面 ',' Écrits','A&amp;B','&copy;','&#x000A;',
  '🎵 - voix','👩‍👧','a%5Cb','%2520','100%','1. 文字','---','===','Version.1.1','e\u0301','K',
  '\u1100\u1161','\uF900','e\u0301xÁñ¿','目录[旧][新版]','﹟','(附页!()[#])','«autre»\u00a0'
]);
for (const c of "！#$%&()+,-.;=@[]^_{}~'\x60") {
  names.add(c+'甲').add('甲'+c+'乙').add('甲'+c).add(c+c+'甲'+c+c);
}
assert.equal(names.size,131);
const directory = [path.dirname(source),path.join(root,'原著'),external,'F:\\另一张卡'];
const samples = [];
function checkURL(href,base,target,fragment) {
  const dest = new URL(href,base);
  assert.equal(fileURLToPath(dest,{windows:true}),target);
  assert.equal(decodeURIComponent(dest.hash.slice(1)),fragment);
}
for (const [index,dir] of directory.entries()) {
  for (const [i,name] of [...names].entries()) {
    const fragment = fragments[(i+3)%fragments.length], to = path.join(dir,name+'.md');
    const href = links.address(source,to,fragment,root);
    assert.ok(href.startsWith(['./','../','file:///D:/','file:///F:/'][index]),href);
    const after = index<2 ? to.replace(root,moved) : to;
    checkURL(href,original,to,fragment);
    checkURL(href,next,after,fragment);
    assert.deepEqual(links.resolve(source,href),{path:to,fragment});
    assert.equal(links.promptAddress(source,url(to).href+'#'+encodeURIComponent(fragment),root),href);
    assert.equal(links.promptAddress(source,'"'+to+'"',root),href.split('#')[0]);
    const raw = insert.plan({raw:'读。',from:1,to:1,opts:{}},href,name).next;
    assert.equal(raw,'读['+links.literal(name)+']('+href+')。');
    const {uses} = links.analyze(raw);
    assert.equal(uses.length,1);
    assert.equal(uses[0].url,href);
    assert.equal(raw.slice(uses[0].addressStart,uses[0].addressEnd),href);
    assert.equal(MF.inline.htmlToText(MF.inline.render(raw,{})),'读'+name+'。');
    samples.push({raw,name,after,fragment});
  }
}
console.log('Generated, edited, moved and resolved',samples.length);
const input = samples.map(t=>t.raw).join('\n\n');
// Compare displayed words with whitespace collapsed. Keep exact address spelling.
const label = s=>s.normalize('NFC').replace(/\s+/g,' ');
for (const format of ['commonmark','gfm']) {
  const out = spawnSync('pandoc',['-f',format,'-t','json'],{input,windowsHide:true,encoding:'utf8'});
  if (out.error) throw out.error;
  assert.equal(out.status,0,out.stderr);
  const blocks = JSON.parse(out.stdout).blocks;
  assert.equal(blocks.length,samples.length);
  for (const [i,block] of blocks.entries()) {
    const refs = block.c.filter(t=>t.t==='Link');
    assert.equal(refs.length,1);
    const {name,after,fragment} = samples[i];
    const [,words,[href]] = refs[0].c;
    assert.ok(words.every(t=>t.t==='Str'||t.t==='Space'),name);
    assert.equal(label(words.map(t=>t.t==='Str'?t.c:' ').join('')),label(name));
    checkURL(href,next,after,fragment);
  }
  console.log(format,blocks.length);
}
