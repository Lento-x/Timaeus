'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const name of ['lexer','height-map','inline','highlighter','render','note-links','document-model']) {
  require('../js/'+name);
}
const {MF} = globalThis;
const {analyze,documentAnchors} = MF.noteLinks;
const {render,escapeHtml} = MF.inline;
const live = {live:true};
function page(raw,options={}) {
  const {li,blocks} = MF.lex(raw,options);
  const opts = {...options,refs:MF.collectRefDefs(li,blocks)};
  return {
    blocks,
    live:blocks.map(b=>MF.renderBlock(li,b,{...opts,live:true})).join('\n'),
    published:MF.renderDocument(li,blocks,opts),
    plain:blocks.map(b=>MF.blockToPlainText(li,b,opts)).join('\n'),
    copy:MF.clipboardBlocks({li,getBlock:i=>blocks[i],serialize:()=>raw},0,blocks.length,{...opts,forClipboard:true},0)
  };
}

test('each phrasing form carries its spelling during edits and exports just its meaning',()=>{
  for (const tag of ['sup','sub','em','strong','u','i','b','s','mark','ins','del']) {
    const open = '<'+tag.toUpperCase()+'  >', end = '</'+tag+' >';
    const raw = open+'雨 **落**'+end;
    const html = render(raw,live);
    assert.ok(html.includes('data-mf-raw-open="'+escapeHtml(open)+'"'),tag);
    assert.ok(html.includes('data-mf-raw-close="'+escapeHtml(end)+'"'),tag);
    assert.equal(render(raw,{forExport:true}),'<'+tag+'>雨 <strong>落</strong></'+tag+'>');
  }
  const ruby = '<ruby>行<rp>（</rp><rt>háng</rt><rp>）</rp></ruby>';
  assert.equal(render(ruby,{forExport:true}),ruby);
  for (const name of ['rt','rp']) assert.doesNotMatch(render('<'+name+'>行</'+name+'>',live),/<r[tp]\b/);
  const code = '<code>**雨** <em>示例</em> [A](A.md)</code>';
  assert.equal(render(code,{}),'<code class="mf-code">**雨** &lt;em&gt;示例&lt;/em&gt; [A](A.md)</code>');
  assert.equal(analyze(code).uses.length,0);
  for (const br of ['<br>','<BR />','<br/>','<br  >']) {
    assert.match(render('甲'+br+'乙',live),/data-mf-raw-br/);
    assert.equal(render('甲'+br+'乙',{}),'甲<br>乙');
  }
  assert.equal(page('<hr />\n## 下文').blocks[0].htmlContainer,'hr');
});

test('only exact semantics are active; a disabled switch and legacy preferences never grant HTML rights',()=>{
  for (const raw of ['<em style="color:red">甲</em>','<sup id="x">甲</sup>','<b onclick=bad()>甲</b>',
    '<a href="file:///D:/x">外部</a>','<a href="Book.md#一">跨文件</a>','<a name="a">带正文</a>',
    '<a href="https://example.org">外部</a>','<a href="javascript:bad()">甲</a>',
    '<a href="#abc" rel=nofollow>乙</a>','<a id="x" NAME="x"></a>','<a href="#%00">空</a>',
    '<img src="javascript:bad">','<img src="java&#115;cript:bad">','<img src="data:text/html,hi">',
    '<img src="x" width="1px">','<img src="x" height="0">','<img src="x" width="16385">',
    '<img SRC="x" src="y">','<img src="x" data-mf-ref="x">','<img src="x" alt="图" onerror="a()">',
    '<img srcset="x 1x, y 2x">','<br style="color:red">','<wbr>','<kbd>Ctrl</kbd>',
    '<span class="foo">行</span>','<button>执行</button>','<input type=checkbox checked>',
    '<q>原文</q>','<samp>样例</samp>','<var>变量</var>','<custom-element title="A > B">']) {
    for (const opts of [live,{forExport:true,sanitize:false},{forClipboard:true},{html:false}]) {
      const html = render(raw,{...opts,onImage:()=>assert.fail(raw)});
      assert.equal(html.replace(/<\/?span(?: [^>]*)?>/g,''),escapeHtml(raw),raw);
      assert.match(html,/mf-inline-html-raw/,raw);
    }
  }
  const inline = render('前<span title="A > B">**正文**</span>后',live);
  assert.match(inline,/&gt; B&quot;&gt;<\/span><strong>正文<\/strong>/);
  assert.match(render('<em>**字**</em>',{html:false}),/mf-inline-html-raw.*<strong>字<\/strong>/);
});

test('source blocks, instructions and active-content examples never run their contents',()=>{
  const hidden = '[书](书.md) <img src="probe.png"> <a id="x"></a> **原文**';
  for (const snippet of ['<div>\n'+hidden+'\n</div>','<script> <em> '+hidden+'</script>',
    '<svg>'+hidden+'</svg>','<pre>\n'+hidden+'\n</pre>','<table><tr><td>'+hidden+'</td></tr></table>',
    '<details open class="wide"><summary>题</summary>\n\n'+hidden+'\n\n</details>',
    '<dl><dd>'+hidden+'</dd></dl>','<figure><figcaption>名</figcaption>'+hidden+'<figcaption>名</figcaption></figure>',
    '<!DOCTYPE html>','<?xml version="1.0"?>','<![CDATA['+hidden+']]>']) {
    const result = page(snippet,{sanitize:false,onImage:()=>assert.fail(snippet)});
    for (const out of [result.live,result.published,result.copy.html]) {
      assert.doesNotMatch(out,/<(?:script|img|a|table|svg|details|strong|figure|dl)\b/i,snippet);
      assert.ok(out.includes(escapeHtml(snippet)),snippet);
    }
    const facts = analyze(snippet);
    assert.equal(facts.uses.length,0);
    assert.equal(facts.htmlAnchors.size,0);
  }
  for (const snippet of ['前<script><em> '+hidden+'</script>后','前<style>'+hidden,'前<svg>'+hidden+'</svg>后']) {
    assert.doesNotMatch(render(snippet,live),/<(?:a|img|svg|script|strong)\b/);
    assert.equal(analyze(snippet).uses.length,0);
  }
});

test('unfinished boundaries disclose omissions and complete literal examples remain quiet',()=>{
  const next = '\r\n\r\n## 下一节\r\n\r\n末段';
  for (const fragment of ['<div>\r\n轻舟<!-- 私注','<div\r\n title="轻舟','<details>\r\n<summary>开头</summary><!-- 私注']) {
    const messages = [];
    const result = page(fragment+next,{incompleteHtml:message=>messages.push(message)});
    assert.match(result.live,/data-mf-error="HTML 区块[^"]*第 2 行/);
    assert.match(messages[0],/第 2 行/);
    assert.match(result.published,/<h2\b[^>]*>下一节<\/h2>/);
    for (const out of [result.published,result.copy.html,result.copy.text]) assert.doesNotMatch(out,/私注/);
    assert.match(result.copy.markdown,/末段/);
  }
  const example = '<div title="<!-- 仅作示例 -->">\n文本\n</div>';
  const quiet = page(example,{incompleteHtml:()=>assert.fail('unexpected boundary warning')});
  assert.doesNotMatch(quiet.live,/data-mf-error/);
  assert.match(quiet.published,/仅作示例/);
});

test('Markdown examples, escape sequences, addresses, autolinks and entities keep priority',()=>{
  const src = '\x60<sup>3</sup>\x60 \\<sub>2\\</sub> <mail@example.org> <https://example.org> &amp; 2 < 3';
  for (const html of [true,false]) {
    const out = render(src,{html});
    assert.doesNotMatch(out,/<su[bp]/);
    assert.match(out,/mailto:mail@example.org/);
    assert.match(out,/href="https:\/\/example.org"/);
    assert.match(out,/&amp; 2 &lt; 3/);
    const note = page('![图][p]\n\n[p]: <data:image/jpeg;base64,AAAA>',{html});
    assert.match(note.live,/<img [^>]*src="data:image\/jpeg;base64,AAAA"/);
    assert.equal(note.blocks.at(-1).type,'refdef');
  }
  const sample = page('~~~html\n<!-- 在代码里 -->\n<a id="a"></a>\n~~~');
  assert.match(sample.copy.text,/在代码里/);
  assert.equal(analyze(sample.copy.markdown).htmlAnchors.size,0);
});

test('HTML images use the image transport without revealing editable markup to readers',()=>{
  const raw = '<IMG alt="墨 &amp; 纸" src="./图/页 2.svg" width=320 height="180" title="A > B" />';
  const opts = {baseUrl:'file:///D:/notes/'};
  const html = render(raw,{...opts,live:true});
  assert.match(html,/data-mf-raw-html=/);
  assert.ok(html.includes('src="file:///D:/notes/图/页%202.svg"'));
  assert.ok(html.includes('alt="墨 &amp; 纸"'));
  assert.ok(html.includes('width="320" height="180"'));
  assert.ok(!render(raw,{...opts,forExport:true}).includes('data-mf-'));
  const url = 'data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  assert.ok(render('<img src="'+url+'">',live).includes('src="'+url+'"'));
  assert.ok(!render('<svg xmlns="http://www.w3.org/2000/svg"/>',live).includes('<svg'));
});

test('private comments, including an unfinished tail, stop at the current paragraph',()=>{
  for (const html of [true,false]) {
    let warnings = 0;
    const raw = '甲<!-- 私注 [密](密.md) -->乙\n\n另段 <!-- 未完 [密](密.md)\n\n公开 [书](书.md)';
    const result = page(raw,{html,incompleteComment(){ warnings++; }});
    assert.ok(warnings);
    assert.match(result.live,/私注/);
    assert.match(result.live,/未完/);
    assert.equal(result.copy.markdown,raw);
    for (const out of [result.plain,result.copy.text,result.copy.html,result.published]) {
      assert.doesNotMatch(out,/私注|未完|密/);
      assert.match(out,/甲乙/);
      assert.match(out,/公开/);
    }
    assert.deepEqual(analyze(raw,{html}).uses.map(u=>u.url),['书.md']);
  }
  const raw = '<div title="<!-- 示例 -->">\n<!-- 私稿 -->\n原文\n</div>';
  assert.doesNotMatch(page(raw).published,/私稿/);
  assert.match(page(raw).published,/示例/);
});

test('structural HTML reuses Markdown and respects nested fences, comments and inline examples',()=>{
  const raw = ['<details>','<summary>**札记**</summary>','','第一段','',
    '<details open><summary>里层</summary>','','~~~html','</details>','~~~','','\x60</details>\x60',
    '','<!-- 私稿 </details> -->','','</details>','','第二段','','</details>','## 下一章'].join('\r\n');
  const {live:body,published,blocks,copy} = page(raw);
  assert.deepEqual(blocks.map(b=>b.type),['html','heading']);
  assert.match(body,/<details><summary><strong>札记<\/strong><\/summary>/);
  assert.match(body,/<details open><summary>里层/);
  assert.match(body,/<p class="mf-p">第二段/);
  assert.equal((published.match(/<details/g)||[]).length,2);
  assert.doesNotMatch(published,/私稿|data-mf-block-html/);
  assert.equal(copy.markdown,raw);
  assert.match(page(raw,{expandDetails:true}).published,/<details open><summary><strong>/);
  assert.doesNotMatch(page(raw,{html:false}).live,/<details/);
  const list = page('<dl><dt>术语</dt><dd>**解释**</dd><dd>第二个定义</dd></dl>');
  assert.match(list.published,/<dt>术语<\/dt>[\s\S]*<dd><p[^>]*><strong>解释<\/strong><\/p><\/dd>/);
  const figure = page('<figure>\n![水尺](图.png)\n<figcaption>图一 · *雨*</figcaption>\n</figure>');
  assert.match(figure.published,/<figure>[\s\S]*<img [\s\S]*<figcaption>图一 · <em>雨<\/em><\/figcaption>/);
});

test('navigation indexes exact IDs, real source offsets and protected ranges in nested documents',()=>{
  const raw = ['> <details open>','> <summary>说明</summary>','>','> [章节](#h) text <a id="h"></a>','>',
    '> \x60[不算](#no)\x60','>','> </details>','',
    '<dl><dt><a name="go"></a>词</dt><dd>[章节](b.md)</dd></dl>','',
    '<figure>![hi](fig.png)<figcaption><a href="#go">读<!-- 私注 -->完</a> [注](#h)</figcaption></figure>','',
    '<a id="h"></a> <a id="H"></a> <a id="A&amp;B"></a> <a href="#A&amp;B">回</a>',
    '','<sup>[1](#go)</sup>','', '~~~','<a id="skip"></a>','~~~'].join('\r\n');
  const {htmlAnchors,uses} = analyze(raw);
  assert.deepEqual([...htmlAnchors.keys()],['h','go','H','A&B']);
  assert.equal(htmlAnchors.get('h').duplicate,true);
  assert.equal(htmlAnchors.get('h').line,3);
  for (const point of htmlAnchors.values()) assert.ok(raw.slice(point.offset).startsWith('<a '));
  assert.deepEqual(uses.map(x=>x.url),['#h','b.md','#go','#h','#A&B','#go']);
  for (const u of uses) assert.equal(raw.slice(u.addressStart,u.addressEnd),u.url.replace('&','&amp;'));
  assert.equal(uses[2].label,'读完');
  assert.doesNotMatch(JSON.stringify(uses),/私注/);
  assert.equal(analyze(raw,{html:false}).htmlAnchors.size,0);
  const doc = new MF.DocumentModel();
  doc.load(raw);
  const points = documentAnchors(doc,{});
  for (const [name,{line,ch}] of htmlAnchors) {
    const point = points.get(name);
    assert.equal(point.line,line);
    assert.equal(point.ch,ch);
  }
  assert.equal(documentAnchors(doc,{}),points);
  doc.mergeBlocks(0,0,'替换\r\n');
  assert.equal(documentAnchors(doc,{}).get('h').duplicate,undefined);
  assert.ok(doc.undo());
  assert.equal(documentAnchors(doc,{}).get('h').line,3);
  assert.equal(doc.serialize(),raw);
});
