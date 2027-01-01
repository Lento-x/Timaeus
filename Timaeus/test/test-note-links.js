'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const links = require('../js/note-links');
const insert = require('../js/note-insert');
require('../js/render');
const sample = require('./note-sample');
const source = 'D:\\札记库\\20_写作\\论文\\初稿.md';
const dest = 'D:\\札记库\\10_概念\\赠予.md';

test('the editable link parts reproduce every bracket, space, quote and line break',()=>{
  for (const [url,before,after] of [
    ['./礼物.md','(',')'],
    ['./原典 摘录.md#读书','(  <','>   "说明"  )'],
    ['../(甲)/乙.md','(\t',"   '题名'  )"],
    ['./丙.md','(\n<','>\n"第一行\n第二行")']
  ]) {
    const raw = before+url+after;
    const target = MF.inline.parseLinkTarget(raw);
    assert.equal(target.url,url);
    assert.equal(target.prefix,before);
    assert.equal(target.suffix,after);
    assert.equal(target.target('./新.md'),before+'./新.md'+after);
  }
  for (const invalid of ['(./a.md)后文','(./a.md','( <a.md)']) {
    assert.equal(MF.inline.parseLinkTarget(invalid),null);
  }
  assert.equal(links.sameTitle('《春夜喜雨》','春夜喜雨'),true);
  assert.equal(links.sameTitle('赠语的条件','赠语'),false);
});

test('neither switch position overrides footnote clipboard rendering or exported return links',()=>{
  const {li,blocks} = MF.lex('本文[^one]\n\n[^one]: [出处](./原典.md)',{});
  for (const noteLinks of [true,false]) {
    const opts = {noteLinks,footnotes:true,live:false};
    const clip = MF.renderDocument(li,blocks,{...opts,forClipboard:true});
    assert.match(clip,/mf-footnote-def/);
    assert.match(clip,/原典\.md/);
    const exported = MF.renderDocument(li,blocks,{...opts,forExport:true,
      footnoteReturns:label=>'<a href="#fnref-'+label+'">↩</a>'});
    assert.match(exported,/<a href="#fnref-one">↩<\/a>/);
  }
});

test('a percent-encoded attachment is not a broken note, encoded extensions still count',()=>{
  const raw = '[照片](./原图%20A.jpg) [文章](./有%20空格.pdf) [网页](https://外部/a%2Emd) '+
    '[稿件](./文档%2Em%64) [错码](./a%ZZ.md) [附件](./资料.zip?file=%20) [空](#)';
  assert.deepEqual(links.analyze(raw).uses.map(u=>u.label),['稿件','错码']);
  assert.equal(links.resolve(source,'./文档%2Em%64').path,source.replace('初稿','文档'));
  assert.equal(links.literal('A&amp;B [1] & Q'),'A&amp;amp;B &#91;1&#93; & Q');
  const exported = MF.inline.render(raw,{noteLinks:true,forExport:true,baseUrl:'file:///private'});
  assert.match(exported,/href="\.\/文档%2Em%64"/);
  assert.doesNotMatch(exported,/private\/文档/);
});

function inspect(raw,from,to,completion=false) {
  const {li,blocks} = MF.lex(raw,{});
  const opts = {refs:MF.collectRefDefs(li,blocks)};
  const run = MF.containers.textMap(blocks[0],raw,opts).runs.find(r=>r?.toInline(from)!=null && r.toInline(to)!=null);
  return run && insert.inspect({run,raw,from,to,opts},completion);
}
test('single-use splices preserve surrounding Markdown and existing address styles',()=>{
  const url = links.address(source,dest,'核心论点-1','D:\\札记库');
  for (const raw of ['这里的 **don**。','> - 在解释 don 时','[^a]: 这是 don','## don','段落的 *don*']) {
    const from = raw.indexOf('don'), slot = inspect(raw,from,from+3);
    const edit = insert.plan(slot,url,'赠予');
    assert.equal(edit.next,raw.replace('don','[don]('+url+')'));
    assert.equal(edit.caret,from+edit.insert.length);
  }
  const raw = '核对 [**旧名**](<原典 摘录.md> "说明")。';
  const slot = inspect(raw,6,6);
  assert.equal(insert.plan(slot,url,'赠予').next,raw.replace('原典 摘录.md',url));
  const wiki = '[[10_概念/赠予#辨析|don]]';
  assert.equal(insert.plan(inspect(wiki,5,5),'../../10_概念/赠予.md#辨析','').next,'[don](../../10_概念/赠予.md#辨析)');
  const pair = '[前文][g] 和 [后文][g]\n\n[g]: old.md "共享说明"';
  const second = pair.indexOf('后文');
  const edit = inspect(pair,second,second+2);
  assert.equal(insert.plan(edit,'old.md','').next,pair);
  assert.equal(insert.plan(edit,url,'').next,pair.replace('[后文][g]','[后文]('+url+' "共享说明")'));
  const duplicate = '[甲](old.md) 与 [乙](old.md)';
  const at = duplicate.indexOf('乙');
  assert.equal(insert.plan(inspect(duplicate,at,at+1),url,'').next,'[甲](old.md) 与 [乙]('+url+')');
  const fragile = '原句有[方括号]';
  assert.equal(insert.plan(inspect(fragile,0,fragile.length),url,''),null);
});
test('the library and the ordinary reader use the same real destinations inside paired labels',()=>{
  for(const body of ['\x60](other.md)\x60','图 [卷[一]](other.md)','<span title="](other.md)">字</span>']){
    const filename='./甲(序).md';
    const raw='参见 [图 !['+body+'](./水(校本).png)]('+filename+')。';
    const {uses}=links.analyze(raw);
    assert.equal(uses.length,1);
    assert.equal(raw.slice(uses[0].addressStart,uses[0].addressEnd),filename);
    assert.ok(MF.inline.render(raw,{}).includes('href="'+filename+'"'));
    const from=raw.indexOf('图');
    assert.equal(insert.plan(inspect(raw,from,from+1),'./新.md','').next,raw.replace(filename,'./新.md'));
  }
});
test('only literal openings in prose may initiate completion',()=>{
  const beforeLink = '[[这里的 [don](./赠予.md)';
  assert.equal(inspect(beforeLink,2,2,true).query,'');
  assert.equal(links.analyze(beforeLink).uses[0].label,'don');
  const protectedName = '[[10\\_概念/赠予';
  assert.equal(inspect(protectedName,protectedName.length,protectedName.length,true).query,'10_概念/赠予');
  for (const text of ['\\[[','![[','`[[`','$[[$','[已有](./[[.md)','[文[[字](./x.md)','<!-- [[ -->','<code>[[</code>','<span title="[[">字</span>','[已有](./[[']) {
    const pos = text.indexOf('[[')+2;
    assert.ok(!inspect(text,pos,pos,true),text);
  }
  assert.equal(inspect('<span>[[</span>',8,8,true).query,'');
  const raw = '这里 [[10_概念/赠予#辨析|don';
  const slot = inspect(raw,raw.length,raw.length,true);
  assert.equal(slot.alias,'don');
  assert.equal(slot.query,'10_概念/赠予#辨析');
  assert.equal(insert.plan(slot,'./a.md','a').next,'这里 [don](./a.md)');
});

test('generated addresses stay readable, relative and round-trip through the Markdown parser', () => {
  const base = '../../10_概念/';
  for (const [file, written] of [
    ['赠予.md','赠予.md'], ['A #1(修订)%.md','A%20%231%28修订%29%25.md'],
    ['%20.md','%2520.md'], ['片段 [甲]&+.md','片段%20%5B甲%5D%26%2B.md']
  ]) {
    const target = dest.replace('赠予.md',file);
    const url = links.address(source,target,'核心论点-1','D:\\札记库');
    assert.equal(url,base+written+'#核心论点-1');
    const raw = '[don]('+url+')';
    const [use] = links.analyze(raw).uses;
    assert.equal(use.url,url);
    assert.equal(raw.slice(use.addressStart,use.addressEnd),url);
    assert.deepEqual(links.resolve(source,url),{path:target,fragment:'核心论点-1'});
    assert.match(MF.inline.render(raw,{}),/class="mf-link"/);
  }
  assert.equal(links.address(source,source,'辨析'),'#辨析');
  assert.equal(links.address(source,source.replace('初稿','二稿'),'','D:\\札记库'),'./二稿.md');
  assert.equal(links.address(null,null,'本节'),'#本节');
  assert.equal(links.address(null,dest),null);
  assert.equal(links.address(source,'C:\\资料\\赠予.md','','D:\\札记库'),'file:///C:/资料/赠予.md');
  assert.equal(links.resolve(source,'./%E8%B5%A0%E4%BA%88.md').path,source.replace('初稿','赠予'));
  for (const url of ['//server/path.md','file://server/share.md','../%2f.md','%5C.md','./%ZZ.md','a.md?raw','a.md#%ZZ']) {
    assert.ok(links.resolve(source,url)?.problem,url);
  }
  for (const url of ['https://a.test/n.md','mailto:person@example.com','a.txt','a.jpeg','']) assert.equal(links.resolve(source,url),null);
});

test('addresses use the containing library, not just the current drive',()=>{
  const root = 'D:\\札记库';
  const target = 'D:\\札记库备份\\10_概念\\赠予 #1(新)%.md';
  const abs = 'file:///D:/札记库备份/10_概念/赠予%20%231%28新%29%25.md';
  const foreign = 'E:\\外部 手稿\\[岸]&+.markdown';
  for (const [from,to,base,want] of [
    [source,dest,root,'../../10_概念/赠予.md'],
    [source,dest,'d:/札记库/','../../10_概念/赠予.md'],
    ['D:\\Notes\\Diary\\甲.md','d:\\notes\\diary\\乙.mkd','D:/NOTES','./乙.mkd'],
    [source,target,root,abs], [source,foreign,root,'file:///E:/外部%20手稿/%5B岸%5D%26%2B.markdown'],
    [target,dest,root,'file:///D:/札记库/10_概念/赠予.md'],
    [source,dest,'','file:///D:/札记库/10_概念/赠予.md'],
    [source,dest,'D:/','../../10_概念/赠予.md'],
    ['/work/library/甲.md','/work/other/乙.md','/work/library','file:///work/other/乙.md']
  ]) {
    const url=links.address(from,to,'第 2 节#附录',base);
    assert.equal(url,want+'#第%202%20节%23附录');
    assert.equal(links.key(links.resolve(from,url).path),links.key(to));
    assert.equal(links.resolve(from,url).fragment,'第 2 节#附录');
    const raw='另见[原文]('+url+' "说明")。';
    const [use]=links.analyze(raw).uses;
    assert.equal(use.url,url);
    assert.equal(raw.slice(use.addressStart,use.addressEnd),url);
    assert.match(MF.inline.render(raw,{live:true,noteLinks:false}),/class="mf-link"/);
  }
  assert.equal(links.address(source,'\\\\server\\share\\笔记.md','',root),null);
  assert.equal(links.address(source,'D:\\札记库\\..\\另一份.md','',root),null);
  assert.equal(links.address(null,dest,'章节',root),null);
  assert.equal(links.address(source,source,'同篇',''),'#同篇');
  assert.equal(links.address(source,source,'同篇',root),'#同篇');
});

test('generated destinations survive Unicode composition without changing ordinary words',()=>{
  // A combining accent and its precomposed neighbour can name two distinct files.
  const root='D:\\文库', from=root+'\\字母\\题记.md';
  const labels=['e\u0301','\u1100\u1161','\u212B','\uF900'];
  for(const word of labels){
    const spelling=encodeURIComponent(word);
    const to=root+'\\手稿'+word+'\\在'+word+'里 #1%.md';
    const moved=to.replace(root,'F:\\异地\\资料');
    for(const [file,prefix] of [[to,'../'],[moved,'file:///F:/异地/资料/']]){
      const fragment='附录'+word;
      const url=links.address(from,file,fragment,root);
      assert.equal(url,prefix+'手稿'+spelling+'/在'+spelling+'里%20%231%25.md#附录'+spelling);
      assert.equal(links.promptAddress(from,'"'+file+'"',root),url.split('#')[0]);
      const [use]=links.analyze(('[书名]('+url+')').normalize('NFC')).uses;
      assert.deepEqual(links.resolve(from,use.url),{path:file,fragment});
      assert.notEqual(url,links.address(from,file.normalize('NFC'),fragment,root));
    }
  }
  assert.equal(links.address(from,root+'\\原作\\一封信 à Léa.md','序言',root),
    '../原作/一封信%20à%20Léa.md#序言');
  const authored='[校本](../原作/e\u0301.md)';
  assert.equal(links.analyze(authored).uses[0].url,'../原作/e\u0301.md');
});

test('lookalike file and folder names must not shorten a link or consume its heading',()=>{
  const base='D:\\笔记';
  for(const [first,second] of [['K','K'],['Å','Å'],['Ω','Ω'],['İ','i\u0307'],['ẞ','ß'],['𐐀','𐐨']]){
    const root=base+'\\'+first,from=root+'\\原稿.md',to=base+'\\'+second+'\\原稿.md';
    assert.notEqual(links.key(from),links.key(to));
    assert.equal(links.inside(root,to),false);
    const external=links.address(from,to,'章节',root);
    assert.ok(external.startsWith('file:///D:/'));
    assert.deepEqual(links.resolve(from,external),{path:to,fragment:'章节'});
    const local=links.address(from,to,'章节',base);
    assert.ok(local.startsWith('../'));
    assert.deepEqual(links.resolve(from,local),{path:to,fragment:'章节'});
  }
});

test('moving an entire library to another drive keeps prose, shared definitions and sections',()=>{
  const root = 'D:\\札记库', moved='F:\\迁移\\读写';
  const url=links.address(source,dest,'核心论点-1',root);
  const text='参看[正文]('+url+')和[补充][gift]。\r\n\r\n[gift]: '+url+' "旧稿"\r\n';
  for (const base of [root,moved]) {
    const from=source.replace(root,base),to=dest.replace(root,base);
    const uses=links.analyze(text).uses;
    assert.equal(uses.length,2);
    assert.equal(links.address(from,to,'核心论点-1',base),url);
    for (const use of uses)assert.deepEqual(links.resolve(from,use.url),{path:to,fragment:'核心论点-1'});
  }
});

test('explicit link prompt accepts file URLs and local paths without changing web addresses',()=>{
  const root = 'D:\\札记库';
  for(const [input,want] of [
    ['file:///D:/札记库/10_概念/赠予.md#核心论点-1','../../10_概念/赠予.md#核心论点-1'],
    ['D:\\札记库\\10_概念\\原典 摘录.md','../../10_概念/原典%20摘录.md'],
    ['../../../外面/原稿%2520.md#一%20节','file:///D:/外面/原稿%2520.md#一%20节'],
    ['../别稿/另一篇.md','../别稿/另一篇.md'],
    ['file:///D:/札记库/20_写作/论文/初稿.md#本节','#本节']
  ]) assert.equal(links.promptAddress(source,input,root),want);
  for(const literal of ['#本节','https://example.invalid/a.md#标题','mailto:book@example.org',
      'http://localhost:3000/手稿.md','file://server/share/文.md','//files/a.md','./章.md?raw=1','./坏%ZZ.md'])
    assert.equal(links.promptAddress(source,literal,root),literal);
});

test('the prompt distinguishes Explorer paths from already encoded URLs and leaves the index Markdown-only',()=>{
  const root='D:\\札记库';
  for(const [input,want] of [
    ['D:\\札记库\\10_概念\\回信 #1(初稿)%.md','../../10_概念/回信%20%231%28初稿%29%25.md'],
    ['D:\\札记库\\#旧记\\%20.md','../../%23旧记/%2520.md'],
    ['"D:\\札记库\\#旧记\\%20.md"','../../%23旧记/%2520.md'],
    ['D:\\札记库\\10_概念\\原典.md#一 节','../../10_概念/原典.md#一%20节'],
    ['D:\\外文\\%E5%AD%97.md','file:///D:/外文/%25E5%25AD%2597.md'],
    ['file:///D:/外文/%E5%AD%97.md','file:///D:/外文/字.md'],
    ['file:///D:/札记库/附录/书%20稿.pdf#page=3','../../附录/书%20稿.pdf#page=3'],
    ['D:\\札记库\\附录\\底稿 #2.docx','../../附录/底稿%20%232.docx'],
    ['../../../校本/原始 稿.txt','file:///D:/校本/原始%20稿.txt'],
    ['E:\\批阅\\原始稿.mdx','file:///E:/批阅/原始稿.mdx']
  ]) assert.equal(links.promptAddress(source,input,root),want,input);
  for(const raw of ['file:///D:/札记库/附件/照片.jpg','https://a.example/著作.pdf','mailto:example@a.org',
      '../手记/档案.zip','../../../应用.exe','//fileserver/docs/文献.pdf','file://host/archive/a.md',
      'javascript:read.md','./坏%2F址.md','./稿.md?form=test#本节'])
    assert.equal(links.promptAddress(source,raw,root),raw);
  for(const doc of ['../校本/原稿.pdf#page=3','../书稿.mdx','../书稿.txt','../书稿.docx']){
    assert.equal(links.resolve(source,doc),null);
    assert.equal(links.analyze('[普通链接]('+doc+')').uses.length,0);
  }
  assert.equal(links.address(source,'/no-drive/article.md','',root),null);
});

test('two same-named sections, a definition shared by two citations, no implicit relationships', () => {
  const [card,concept,excerpt,draft] = Object.values(sample(5000)).map(text => links.analyze(text));
  assert.equal(card.uses.length,2);
  assert.equal(card.uses[0].addressStart,card.uses[1].addressStart);
  assert.equal(card.uses[0].label,'赠予的定义');
  assert.deepEqual(card.uses.map(x => x.line),[0,2]);
  assert.equal(excerpt.uses.length,0);
  assert.deepEqual(draft.uses.map(x => links.resolve(source,x.url).path),[dest,dest.replace('10_概念','30_译名')]);
  const h = links.heading(concept.headings,'核心论点-1');
  assert.equal(h.parent,'赠予 › 辨析');
  assert.ok(h.line>10000);
  assert.equal(links.heading(concept.headings,'核心论点').parent,'赠予 › 原文');
  assert.equal(links.heading(concept.headings,'消失'),null);
  const headingList = links.analyze('## A **B**!\n\nA B\n===\n\n# A B-1\n\n# A B').headings;
  assert.deepEqual(headingList.map(h=>h.slug),['a-b','a-b-1','a-b-1-1','a-b-2']);
});

test('the same inline and container boundaries as the editor, including literal examples', () => {
  const raw = [
    '---','example: [排除](x.md)','---','','# 题',
    '> - **[甲](<./a b.md> "原题")**','>   和 [乙](./b(修订).md)','','[丙][d] [d][] [d]',
    '','[d]: <sub/资料 一.md> "标题"','[unused]: other.md','','[d]: bad.md',
    '','| 一 | 二 |','| --- | --- |','| [表](c.md) | [另](d.md) |',
    '','[^a]: [注](f.md)','',
    '`[行内代码](no.md)` ![图](no.md) \\[转义](no.md) $[公式](no.md)$',
    '','<!-- [隐藏](no.md) -->','','~~~md','[示例](no.md) [[代码]]','~~~',
    '','[空]() [外](https://example.org/no.md) [页脚](#题) [图](p.png)',
    '','[[10_概念/赠予#辨析|don]] [[赠予]] \\[[排除]] ![[嵌入]] [[赠予#^p1]]'
  ].join('\r\n');
  const {uses} = links.analyze(raw);
  assert.deepEqual(uses.map(x=>x.label),['甲','乙','丙','d','d','表','另','注','页脚','don','赠予']);
  for (const use of uses) {
    assert.ok(raw.slice(use.from,use.to).includes(use.label));
    assert.equal(raw.slice(use.addressStart,use.addressEnd),use.url);
    assert.equal(raw.slice(0,use.from).split('\n').length-1,use.line);
  }
  assert.equal(uses[2].url,'sub/资料 一.md');
  assert.equal(uses[1].url,'./b(修订).md');
  assert.equal(uses.at(-2).kind,'wiki');
  assert.equal(links.analyze('赠予，赠予，don。').uses.length,0);
});

test('the closing line of an HTML comment exposes only its prose to note analysis',()=>{
  for (const prefix of ['','> > ']) {
    const text = ['<!-- 私注 [甲](甲.md)','', '私末 [[乙]] --> 正文 [岸](岸.md) <!-- 私注 [[丙]] --> [[舟]] [查][注]']
      .map(line=>prefix+line).join('\r\n')+'\r\n\r\n[注]: <../注 释.md>';
    const {uses} = links.analyze(text);
    assert.deepEqual(uses.map(use=>use.url),['岸.md','舟','../注 释.md']);
    for (const use of uses) {
      assert.equal(text.slice(use.addressStart,use.addressEnd),use.url);
      assert.ok(text.slice(use.from,use.to).includes(use.label));
      assert.equal(use.line,2);
      assert.doesNotMatch(use.before+use.after,/私注|私末|乙|丙/);
    }
    assert.deepEqual(links.analyze(text,{html:false}).uses,uses);
  }
});


test('note label and nearby prose omit real comments, including nested and multiline comments',()=>{
  const raw='正文 [西<!-- 私甲 -->岸](岸.md) 再读 [舟](舟.md) <!-- 私乙\r\n私丙 --> 尾文 [南**渡<!-- 私丁 -->口**](口.md)';
  const uses=links.analyze(raw).uses;
  assert.deepEqual(uses.map(x=>x.label),['西岸','舟','南**渡口**']);
  assert.match(uses[2].before,/尾文/);
  for(const u of uses){
    assert.doesNotMatch(u.before+u.label+u.after,/私|<!--|-->/);
    assert.equal(raw.slice(u.addressStart,u.addressEnd),u.url);
    assert.match(raw.slice(u.from,u.to),/^\[.+\]\(.+\.md\)$/);
  }
  const table='| 甲 | 乙 |\n|---|---|\n| <!-- 私稿 --> | [岸](岸.md) |';
  assert.doesNotMatch(links.analyze(table).uses[0].before,/私稿/);
  const example='示例 \x60<!-- 原样 -->\x60 [岸](岸.md)';
  assert.match(links.analyze(example).uses[0].before,/原样/);
  assert.deepEqual(links.analyze(raw,{html:false}).uses,uses);
});


test('a nested unfinished HTML comment stays out of both plain and rich reading copies',()=>{
  for (const [head,rest] of [['',''],['> ','> '],['- ','  '],['[^渡]: ','    ']]) {
    const source = head+'<div>正文<!-- 私注\n'+rest+'</div>';
    for (const html of [true,false]) {
      const opts = {html,sanitize:true,forClipboard:true}, {li,blocks} = MF.lex(source,opts);
      const plain = MF.blockToPlainText(li,blocks[0],opts);
      const rich = MF.inline.htmlToText(MF.renderBlock(li,blocks[0],opts,1));
      assert.equal(plain,'<div>正文');
      assert.ok(rich.endsWith(plain));
      assert.equal(MF.blockText(li,blocks[0]),source);
    }
  }
  const example='~~~html\n<div>正文<!-- 私注\n</div>\n~~~';
  const {li,blocks}=MF.lex(example);
  assert.equal(MF.blockToPlainText(li,blocks[0],{html:true}),'<div>正文<!-- 私注\n</div>');
});

test('sliced reading keeps top-level chapter lines and the footnote grammar distinct',async()=>{
  const source = '---\ntitle: 章一\n---\n\n<!-- 另起一行\n私注 -->\n\n## 后文\n\n末段。';
  const opts = {html:true,frontmatter:true};
  const page = MF.lex(source,opts);
  const note = MF.containers.parseLines(source.split('\n'),opts);
  assert.equal(page.blocks[0].type,'frontmatter');
  assert.equal(note.blocks[0].type,'hr');
  const structure=doc=>doc.blocks.map(({id,...block})=>block);
  assert.deepEqual(structure(await MF.lexChunked(source,null,1,null,opts)),structure(page));
  assert.deepEqual(structure(MF.work.finish(MF.lexSteps(source,opts,{chunkLines:1,baseLine:1}))),structure(note));
  let current=true;
  const pending=MF.work.inSlices(MF.lexSteps(source,opts,{chunkLines:1,baseLine:1}),()=>current);
  current=false;
  assert.equal(await pending,null);
});

test('inactive display math exposes the same inline links, words and raw offsets as the page',()=>{
  const {MF} = globalThis;
  const dest = './乙.md#渡口';
  const body = '岸边 [启航]('+dest+')、[水位][甲]，\x60[例](例.md)\x60 <!-- [隐](隐.md) -->';
  for (const [head,rest] of [['',''],['> ','> '],['- ','  '],['[^x]: ','    '],['> - ','>   ']]) {
    for (const eol of ['\n','\r\n']) for (const math of [true,false]) {
      const raw = head+'$$'+eol+rest+body+eol+rest+'$$'+eol+eol+'[甲]: '+dest;
      const opts = {math,html:true}, {li,blocks} = MF.lex(raw,opts);
      opts.refs = MF.collectRefDefs(li,blocks);
      const view = MF.renderBlock(li,blocks[0],opts,0);
      const {uses} = links.analyze(raw,opts);
      assert.equal((view.match(/class="mf-link"/g)||[]).length,math ? 0 : 2);
      assert.deepEqual(uses.map(u=>u.label),math ? [] : ['启航','水位']);
      assert.deepEqual(uses.map(u=>u.ordinal),math ? [] : [0,1]);
      for (const u of uses) {
        assert.equal(raw.slice(u.addressStart,u.addressEnd),dest);
        assert.equal(u.from,raw.indexOf('['+u.label+']'));
        assert.deepEqual([u.line,u.ch],[1,u.from-raw.indexOf('\n')-1]);
        assert.ok(!u.after.includes('隐'));
      }
      const block = blocks[0], src = MF.blockSyntax.body(MF.blockText(li,block));
      const edit = MF.containers.textMap(block,src,opts);
      assert.ok(edit.objects.some(o=>o.kind==='math'));
      assert.ok(!edit.runs.some(r=>r?.src.includes('启航')));
      if (!head&&!math) {
        assert.doesNotMatch(view,/\r/);
        const words = MF.blockToPlainText(li,block,opts);
        assert.ok(words.startsWith('$$\n岸边 启航、水位')&&words.endsWith('\n$$'));
        assert.doesNotMatch(words,/乙\.md|隐\.md/);
      }
    }
  }
});
