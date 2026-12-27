'use strict';
const assert = require('node:assert/strict'), test = require('node:test');
const links = require('../js/note-links'), insert = require('../js/note-insert');
require('../js/render');

// The markers are offsets in the source. Rich selections supply the same
// mapped run as Editor.noteSelection, with the original container prefixes.
function fixture(marked,source=true,completion=false) {
  const raw = marked.replaceAll('◇',''), from = marked.indexOf('◇');
  const to = Math.max(from,marked.lastIndexOf('◇')-1);
  const {li,blocks} = MF.lex(raw);
  // Source edits can add definitions before the live view sees them.
  const opts = {noteLinks:true,live:true,refs:source?{}:MF.collectRefDefs(li,blocks)};
  const edits = [], notices = [];
  const capture = {};
  const apply = (value,left,right) => {
    edits.push(value);
    capture.next = raw.slice(0,left)+value+raw.slice(right);
  };
  const offset = p => li.lineStart(p.line)+p.ch;
  const cm = {
    listSelections:()=>[{}],getValue:()=>raw,getLine:i=>li.get(i),
    getCursor:which=>li.position(which==='from'?from:to),operation:fn=>fn(),
    replaceRange(value,a,b){ apply(value,offset(a),offset(b)); },
    setCursor(p){ capture.cursor=p; },focus(){ capture.focused=true; }
  };
  const bounds = {start:{blockId:1,charOffset:from},end:{blockId:1,charOffset:to}};
  const editor = {
    noteSelection() {
      const text = MF.blockText(li,blocks[0]);
      const {runs} = MF.containers.textMap(blocks[0],MF.blockSyntax.body(text),opts);
      const run = runs.find(r=>r?.toInline(from)!=null && r.toInline(to)!=null);
      return run && {raw:text,first:0,draft:{},from,to,opts,run};
    },
    selectionBounds:()=>bounds,isCurrentEdit:()=>true,activeView:()=>({}),
    syncRichHistoryCaret(){ capture.history=true; },
    transact({raw:text},restore){ apply(text,0,MF.blockText(li,blocks[0]).length);restore();return true; },
    restoreSourcePosition(p){ capture.cursor=p.source[0].head; }
  };
  const app = {editor,mode:source?'source':'live',doc:{sourceLineOf:()=>1},
    sourcePane:{active:source,cm,selectionCheck:()=>()=>true},
    renderOpts:()=>opts,toast:msg=>notices.push(msg)};
  const slot = insert.capture(app,completion);
  if (!slot) return {raw,edits,notices,capture,slot};
  return {raw,edits,notices,capture,slot,apply:(url,name)=>insert.apply(app,slot,url,name)};
}

for (const source of [true,false]) {
  const mode = source?'source':'rich';
  test(mode+' refuses a consumed link without a write, focus change or history entry',()=>{
    for (const marked of ['目录\\◇','[旧]◇','![旧]◇','**[旧]◇**','[旧]◇原字◇',
      '[旧]◇\n\n[甲乙]: ./别稿.md#别章','[旧]◇原字◇\n\n[原字]: ./别稿.md',
      '[甲乙](#甲乙) [旧]◇','[旧]◇ [甲乙](#甲乙)']) {
      const f=fixture(marked,source);
      assert.equal(f.apply('#甲乙','甲乙'),false,marked);
      assert.deepEqual(f.edits,[]);
      assert.deepEqual(f.capture,{});
      assert.match(f.notices[0],f.slot.from===f.slot.to ? /链接失效/ : /无法完整保留/);
    }
  });
  test(mode+' keeps literal brackets, complete links, selected styles and escaped slashes',()=>{
    for (const marked of ['目录\\\\◇','\\[旧\\]◇','[旧] ◇','[旧](old.md)◇','**查阅◇**',
      '*查阅◇*','> - **查阅◇**','<u>查阅◇</u>','\x60[旧]\x60◇']) {
      const f=fixture(marked,source);
      assert.equal(f.apply('#甲乙','甲乙'),true,marked);
      assert.equal(f.capture.next,marked.replace('◇','[甲乙](#甲乙)'));
      assert.equal(links.analyze(f.capture.next).uses.at(-1).url,'#甲乙');
    }
    const f=fixture('选 ◇**原字**◇ 后',source);
    assert.ok(f.apply('#甲乙','甲乙'));
    assert.equal(f.capture.next,'选 [**原字**](#甲乙) 后');
  });
  test(mode+' a generated pipe stays in its own table cell, including the header',()=>{
    for (const marked of ['| 主题◇ | 备注 |\n| --- | --- |\n| 查阅 | 保留 |',
      '| 主题 | 备注 |\n| --- | --- |\n| 查阅◇ | 保留 |',
      '> | 主题 | 备注 |\n> | --- | --- |\n> | 查阅◇ | 保留 |']) {
      const f=fixture(marked,source);
      assert.ok(f.apply('#甲乙','甲|乙'));
      assert.equal(f.capture.next,marked.replace('◇','[甲\\|乙](#甲乙)'));
      const after=links.analyze(f.capture.next);
      assert.deepEqual(after.uses.map(u=>[u.label,u.url]),[['甲|乙','#甲乙']]);
      const {li,blocks}=MF.lex(f.capture.next);
      const html=MF.renderBlock(li,blocks[0],{live:true},0);
      assert.match(html,/<td>保留<\/td>/);
      assert.match(html,/<a class="mf-link" [^>]*>甲\|乙<\/a>/);
      const cursor=new MF.LineIndex(f.capture.next).position(f.capture.next.indexOf('](#甲乙)')+6);
      assert.deepEqual(f.capture.cursor,cursor);
    }
  });
  test(mode+' does not double-escape selected pipes or reformat existing destinations',()=>{
    const table='| A | B |\n| --- | --- |\n| ';
    for (const [before,after] of [
      ['◇甲\\|乙◇','[甲\\|乙](#新)'],
      ['[甲◇\\|乙](<旧.md> "题\\|注")','[甲\\|乙](<#新> "题\\|注")'],
      ['[甲◇\\|乙][t]','[甲\\|乙](#新 "题\\|注")']
    ]) {
      const tail=' | 留 |\n\n[t]: ./旧.md "题|注"';
      const f=fixture(table+before+tail,source);
      assert.ok(f.apply('#新','新'));
      assert.equal(f.capture.next,table+after+tail);
      assert.equal(links.analyze(f.capture.next).uses[0].url,'#新');
    }
    const multi=fixture('> [甲◇乙](\r\n> <旧.md> "原题")',source);
    assert.ok(multi.apply('./新.md','新'));
    assert.equal(multi.capture.next,'> [甲乙](\r\n> <./新.md> "原题")');
  });
  test(mode+' keeps the alias for a table completion',()=>{
    const marked='| A | B |\n| --- | --- |\n| [[章节\\|别名◇ | 保留 |';
    const f=fixture(marked,source,true);
    assert.ok(f.apply('./新.md','新'));
    assert.equal(f.capture.next,marked.replace('[[章节\\|别名◇','[别名](./新.md)'));
  });
}

test('a generated label is literal in a heading link and does not become a footnote',()=>{
  for (const name of ['^x','^标题','^_x','^1','^单 独','甲==乙==','A=B']) {
    const md='['+links.literal(name)+'](#章)';
    for (const footnotes of [true,false]) {
      const opts={footnotes};
      assert.equal(links.analyze(md,opts).uses[0]?.url,'#章',md);
      const html=MF.inline.render(md,opts);
      assert.doesNotMatch(html,/mf-fnref|<mark>/);
      assert.equal(MF.inline.htmlToText(html),name,md);
    }
    const f=fixture('查阅◇');
    assert.ok(f.apply('#章',name));
    assert.equal(f.capture.next,'查阅'+md);
  }
});


test('indentation starts code or continues a real paragraph, footnote or list',()=>{
  for (const line of ['    ◇','\t◇','普通段\n\n    ◇','- 列表\n\n        ◇','[^水]: 旁\n\n        ◇']) {
    const f=fixture('# 甲\n\n'+line);
    assert.equal(f.slot,null,line);
    assert.deepEqual(f.edits,[]);
  }
  for (const line of ['   ◇','  ◇  ','段落\n    ◇','> 引语\n    ◇','- 列表\n\n    ◇','[^水]: 旁\n    ◇']) {
    const marked='# 甲\n\n'+line, f=fixture(marked);
    assert.ok(f.apply('#甲','甲'),line);
    assert.equal(f.capture.next,marked.replace('◇','[甲](#甲)'));
    assert.deepEqual(links.analyze(f.capture.next).uses.map(u=>[u.url,u.from]),[['#甲',marked.indexOf('◇')]]);
  }
});
