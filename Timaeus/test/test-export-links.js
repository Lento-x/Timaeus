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
