'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {rebaseHtml} = require('../electron/export');
for (const file of ['lexer','inline','render','note-links']) require('../js/'+file);
const {MF} = globalThis;
const marker = 'timaeus-12345678-0000-4000-9999-123456789abc/';
const folder = path.resolve('原稿 #+% &');
const base = {url:pathToFileURL(folder).href+'/',marker};
const target = path.resolve('网页','交付.html');

test('standalone and destination-aware HTML never confuse the reader base with the exported address', () => {
  const md = '[正文](<./附录 一.md?版=1&序=二#北岸>) 和 [间接][册]。 [本站](#节)\n\n'+
    '[册]: ./附录%20一.md?版=1&序=二#北岸\n\n'+
    '<div><a HREF="./附录 一.md?版=1&amp;序=二#北岸">原生</a></div>\n\n'+
    '[远端](https://example.org/test.md) 和原文中写出的 ./附录%20一.md';
  const {li,blocks} = MF.lex(md,{});
  for (const noteLinks of [false,true]) {
    const opts = {forExport:true,noteLinks,refs:MF.collectRefDefs(li,blocks)};
    const html = MF.renderDocument(li,blocks,{...opts,baseUrl:base.url});
    assert.doesNotMatch(html,/file:|data-mf-/);
    const received = MF.renderDocument(li,blocks,{...opts,baseUrl:marker,relativeExport:true});
    const warnings = [], moved = rebaseHtml(received,target,base,warnings);
    assert.deepEqual(warnings,[]);
    assert.doesNotMatch(moved,/file:|timaeus-/);
    const links = [...moved.matchAll(/ href="([^"]+)"/g)].map(m=>m[1]);
    const prefix = '../'+encodeURIComponent(path.basename(folder))+'/';
    assert.equal(links.filter(l=>l===prefix+'附录%20一.md?版=1&amp;序=二#北岸').length,3);
    assert.ok(links.includes('#节') && links.includes('https://example.org/test.md'));
    assert.ok(moved.includes('原文中写出的 ./附录%20一.md'));
  }
});

test('a moved HTML page must still read the chosen document and image, even in a lookalike folder',async t=>{
  const fs = require('node:fs/promises'), os = require('node:os');
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'timaeus-export-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
  const dest = path.join(root,'K'), source = path.join(root,'K');
  await fs.mkdir(dest);
  try { await fs.mkdir(source); }
  catch(e){ if(e.code==='EEXIST')return t.skip('volume aliases Unicode names'); throw e; }
  const page = path.join(dest,'读本.html');
  const raw = '[原著](./附录.md#章节)\n\n![画](插图.png)';
  const refs = {url:pathToFileURL(source).href+'/',marker};
  const {li,blocks} = MF.lex(raw,{});
  const warnings = [], html = rebaseHtml(MF.renderDocument(li,blocks,{forExport:true,baseUrl:marker,relativeExport:true}),page,refs,warnings);
  assert.deepEqual(warnings,[]);
  await fs.writeFile(page,html);
  for(const [attr,name] of [['href','附录.md'],['src','插图.png']]){
    await fs.writeFile(path.join(source,name),'原稿 '+name);
    await fs.writeFile(path.join(dest,name),'同名文件');
    const value = (await fs.readFile(page,'utf8')).match(new RegExp(attr+'="([^"]+)"'))[1];
    const target = new URL(value,pathToFileURL(page));
    assert.equal(await fs.readFile(target,'utf8'),'原稿 '+name);
    if (attr==='href') assert.equal(decodeURIComponent(target.hash),'#章节');
    assert.match(value,/^\.\.\//);
  }
});

test('picture candidates preserve data commas, descriptors, spacing, query and fragment', () => {
  const value = '免改.png,\tdata:image/png;base64,AAAA 1x,  甲,乙.png 2x, 原图%20A.png?q=1&x=2#图 800w';
  const urls = [];
  assert.equal(MF.inline.mapSrcset(value,u=>{urls.push(u);return u;}),value);
  assert.deepEqual(urls,['免改.png','data:image/png;base64,AAAA','甲,乙.png','原图%20A.png?q=1&x=2#图']);
  const tag = '<SOURCE SRCSET="'+value.replace('&','&amp;')+'">';
  const rendered = MF.inline.sanitizeAttrs(tag,{forExport:true,baseUrl:marker});
  assert.equal(rendered,'<SOURCE srcset="'+marker+'免改.png,\tdata:image/png;base64,AAAA 1x,  '+
    marker+'甲,乙.png 2x, '+marker+'原图%20A.png?q=1&amp;x=2#图 800w">');
  assert.equal(MF.inline.sanitizeAttrs(tag,{live:true}),tag);
  assert.equal(MF.inline.mapSrcset(', ,,  ',() => assert.fail()),', ,,  ');
});

test('separate Windows volumes cannot turn rebased local hyperlinks into private absolute paths',
  {skip:process.platform!=='win32'},()=>{
    const other = (/^C:/i.test(target)?'D':'C')+':\\交付\\网页.html';
    const source = '<a href="'+marker+'note1.md">一</a> <a href="#内">二</a> <a href="https://example.org">三</a>';
    const warnings = [];
    const html = rebaseHtml(source,other,base,warnings);
    assert.equal(html,'<a>一</a> <a href="#内">二</a> <a href="https://example.org">三</a>');
    assert.ok(warnings.some(w=>w.includes('跨盘')));
    const warnImage = [];
    rebaseHtml('<img src="'+marker+'local.png">',other,base,warnImage);
    assert.ok(warnImage.some(w=>w.includes('绝对路径')));
    assert.equal(rebaseHtml(source,other,{...base,marker:'bad/'},[]),source);
  });


test('unbased pictures never fall back to the application or a print folder, including srcset descriptors',()=>{
  const relative = './assets/icon.png';
  const set = relative+' 640w, data:image/gif;base64,R0lGODlh 1x, ../高.png 2x';
  const tag = '<source srcset="'+set+'">';
  const live = {live:true,baseUrl:''};
  const filtered = MF.inline.sanitizeAttrs(tag,live);
  assert.match(filtered,/srcset=" data:image\/gif;base64,R0lGODlh 1x, "/);
  assert.ok(filtered.includes('data-mf-srcset="'+set+'"'));
  const observed = [];
  const pdf = {forExport:true,baseUrl:'',unbasedImage(src) { observed.push(src); return ''; }};
  assert.equal(MF.inline.sanitizeAttrs(tag,pdf),'<source srcset=" data:image/gif;base64,R0lGODlh 1x, ">');
  assert.deepEqual(observed,[relative,'../高.png']);
  const raw = '![原文]('+relative+')';
  const liveImage = MF.renderInline(raw,live);
  assert.ok(liveImage.includes('data-mf-url="'+relative+'"') && liveImage.includes('src=""'));
  assert.equal(MF.inline.resolveUrl(relative,live),relative);
  assert.equal(MF.inline.resolveUrl(relative,live,true),'');
  const own = {...live,pendingImages:new Map([[relative.slice(2),base.url]])};
  assert.equal(MF.inline.resolveUrl(relative,own,true),base.url+relative.slice(2));
  assert.equal(MF.inline.resolveUrl('./.assets/timaeus-label.png',own,true),'');
  assert.equal(MF.inline.resolveUrl('data:image/png;base64,YWJj',own,true),'data:image/png;base64,YWJj');
  assert.equal(MF.inline.resolveUrl('https://example.org/a.png',own,true),'https://example.org/a.png');
});

// Use the publication path so that references written below a definition
// and its deferred return links are both checked in the finished page.
globalThis.PF = {isElectron:false};
require('../js/height-map');
require('../js/app');
globalThis.document = {documentElement:{},createElement:()=>({})};
globalThis.getComputedStyle = ()=>({getPropertyValue:()=>''});
function manuscript(raw,noteLinks=true) {
  const a = new MF.App();
  a.settings.noteLinks = noteLinks;
  a.doc.load(raw);
  a.outline = MF.outline.headings(a.doc);
  a.commitActiveEdit = ()=>true;
  a.toast = ()=>{};
  return a;
}
async function page(a) {
  let html;
  PF.export = async (_,text)=>{ html=text;return {name:'交付.html'}; };
  assert.ok(await a.exportHtml());
  return html.slice(html.indexOf('<body'));
}
const matches = (body,re)=>Array.from(body.matchAll(re),m=>m[1]);
const hrefs = body=>matches(body,/ href="#([^"]+)"/g).map(decodeURIComponent);

test('ambiguous chapter links cannot fall through to a footnote, whose own controls still work',async()=>{
  const raw = '# fn-X\n\n# fn-X\n\n正文[^X]。\n\n[^X]: 注。\n\n[去](#fn-X) [第一](#fn-x) [第二](#fn-x-1)';
  const a = manuscript(raw), html = await page(a);
  assert.deepEqual(hrefs(html),['fn-X','fnref-X',...a.outline.map(h=>'h-'+h.id)]);
  assert.match(html,/>去</);
  assert.equal(a.doc.serialize(),raw);
});

test('generated targets yield to raw IDs while each note, return and explicit link keeps its intended target',async()=>{
  const raw = ['<span id="fnref-x">示例</span> <a href="#fnref-x">原生</a>',
    '> 甲[^x]。','> [^x]: 说明。','乙[^x]。',
    '[原句](#fnref-x) [说明](#fn-x)','<div ID="fn&#45;x">例</div>',
    '<span id="fnref:2:x">末尾示例</span>'].join('\r\n\r\n');
  for (const enabled of [true,false]) {
    const a = manuscript(raw,enabled), html = await page(a);
    const refs = matches(html,/<sup class="mf-fnref" id="([^"]+)"/g);
    const defs = matches(html,/<div class="mf-footnote-def" id="([^"]+)"/g);
    assert.equal(refs.length,2);
    assert.equal(defs.length,1);
    assert.equal(new Set(['fnref-x','fnref:2:x','fn-x',...refs,...defs]).size,6);
    assert.deepEqual(hrefs(html),['fnref-x',...defs,...refs,...defs,refs[0],...defs]);
    assert.ok(html.includes('<span id="fnref-x">示例</span>') && html.includes('ID="fn&#45;x"'));
    assert.equal(await page(a),html);
    assert.equal(a.doc.serialize(),raw);
  }
});

test('an empty first definition remains reachable and a missing note cannot borrow a raw ID',async()=>{
  const raw = '正文[^x]和[^未定]。\n\n[^x]:\n\n[^x]: 次定义。\n\n<span id="fn-未定">示例</span>';
  const html = await page(manuscript(raw));
  const definitions = matches(html,/<div class="mf-footnote-def" id="([^"]+)"/g);
  assert.equal(definitions[0],'fn-x');
  assert.equal(new Set(definitions).size,2);
  assert.equal(hrefs(html)[0],definitions[0]);
  assert.ok(html.includes('[未定]') && !hrefs(html).includes('fn-未定'));
});

test('a nested namesake cannot replace its enclosing definition or change unoccupied return addresses',async()=>{
  const raw = '甲[^岸]。乙[^岸]。\n\n[^岸]: 外注。\n\n    [^岸]: 内注。';
  const html = await page(manuscript(raw));
  assert.ok(html.includes('id="fn-岸"><span>[岸]</span><div><p class="mf-p">外注。</p>'));
  assert.ok(html.includes('href="#fnref:2:'+encodeURIComponent('岸')+'"'));
});

test('heading collisions, quoted note labels and reserved names stay inside their own attributes',async()=>{
  const label = 'q"&%<>', spelling = MF.escapeHtml(label);
  const a = manuscript('# 标题\n\n[章节](#标题) 正文[^'+label+']\n\n[^'+label+']: 注文。\n\n尾句。');
  const id = 'h-'+a.outline[0].id;
  const raw = '<span id="'+id+'">原文</span> <span id="fn-'+spelling+'">示例</span>';
  a.doc.applyEdit(a.doc.blockCount()-1,raw);
  const html = await page(a), heading = matches(html,/<h1 [^>]* id="([^"]+)"/g)[0];
  assert.ok(html.includes(raw) && heading && heading!==id);
  assert.equal(hrefs(html)[0],heading);
  assert.notEqual(hrefs(html)[1],'fn-'+label);
  assert.ok(hrefs(html)[1].endsWith('fn-'+label));
  assert.equal(hrefs(html)[2],'fnref-'+label);
  assert.ok(!html.includes(label));
});
