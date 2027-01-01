'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),path=require('node:path');
globalThis.PF={isElectron:false};
const links=require('../js/note-links');
const {Library,outline,preview}=require('../electron/note-library');
const {MF}=globalThis;
const samples=[
  ['mark','甲==标==乙','甲标乙','甲==标==乙'],
  ['strike','甲~~删~~乙','甲删乙','甲~~删~~乙'],
  ['math','甲$x_y$乙','甲x_y乙','甲$x_y$乙'],
  ['html','甲<em>乙</em>','甲乙','甲<em>乙</em>'],
  ['footnotes','甲[^一]乙','甲一乙','甲[^一]乙'],
  ['autolink','https://a.test/x==y==z','https://a.test/x==y==z','https://a.test/xyz'],
  ['mark','甲==[字][r]==','甲字','甲==字==','[r]: x.md'],
  ['html','甲<em>[字][r]</em>','甲字','甲<em>字</em>','[r]: x.md'],
  ['footnotes','甲[^a]','甲a','甲^a','[^a]: y.md']
];
// Run the index's heading-only and full paths before loading a view.
const indexed=samples.map(([key,title,on,off,defs=''])=>[true,false].map(enabled=>{
  const opts={[key]:enabled,noteLinks:true},target=enabled?on:off;
  const raw='# '+title+' ###\r\n\r\n'+title+'\n====\n\n'+defs+'\n';
  return {opts,target,raw,only:links.analyze(raw,opts,true).headings,all:links.analyze(raw,opts).headings};
}));
for(const name of ['render','height-map','app'])require('../js/'+name);
globalThis.document={documentElement:{}};
globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});

for(const pair of indexed)test('settings govern ATX, Setext, reference definitions and previews: '+pair[0].raw.split('\r')[0],()=>{
  for(const {opts,target,raw,only,all} of pair){
    const d=new MF.DocumentModel(opts);d.load(raw);
    const sections=MF.outline.headings(d);
    const body=sections.map(h=>MF.blockToPlainText(d.li,d.getBlock(h.idx),{...opts,refs:d.refs}).trim());
    assert.deepEqual(body,[target,target]);
    for(const view of [only,all,sections,outline(raw,opts)])assert.deepEqual(view.map(h=>h.text),body);
    assert.equal(preview(raw,opts,all[1].slug).section.line,2);
    assert.equal(d.serialize(),raw);
    assert.equal(d.undoStack.length,0);
  }
});
function fixture(raw) {
  const a=new MF.App(),d=a.doc;
  a.settings.noteLinks=true;d.load(raw);
  a.dom={scroller:{contains:()=>false,focus(){}}};
  a.editor={clearDocSelection(){},isEditing:()=>false};
  a.virt={visibleRange:()=>({first:0}),setDocument(){},scrollToIndex(i){a.landed=i;}};
  a.commitActiveEdit=()=>true;
  a.renderOutline=a.hideReadingTip=a.updateStatus=a.rememberOrigin=()=>{};
  a.beginNavigation=()=>({});
  a.buildOutline();
  a.switchTo=patch=>a.changeSyntax(()=>Object.assign(a.settings,patch));
  return a;
}
test('switching inline syntax does not repartition, rebuild history, or retain a stale heading on replay',()=>{
  const initial='# 初==稿==\r\n\r\n内容\r\n';
  const a=fixture(initial),d=a.doc;
  const changed=d.applyEdit(0,'# 再==稿==\r\n');
  assert.ok(MF.outline.update(a.outline,d,changed));
  const revision=d.revision,li=d.li,epoch=d.partitionEpoch,block=d.getBlock(0);
  const after=d.serialize();
  assert.ok(a.switchTo({mark:false}));
  assert.equal(d.li,li);
  assert.equal(d.partitionEpoch,epoch);
  assert.equal(d.revision,revision);
  assert.equal(d.getBlock(0),block);
  assert.equal(a.outline[0].text,'再==稿==');
  assert.equal(d.serialize(),after);
  assert.equal(d.undoStack.length,1);
  assert.ok(MF.outline.update(a.outline,d,d.undo()));
  assert.equal(a.outline[0].text,'初==稿==');
  assert.equal(d.serialize(),initial);
  assert.ok(MF.outline.update(a.outline,d,d.redo()));
  assert.equal(a.outline[0].text,'再==稿==');
  assert.equal(d.serialize(),after);
  assert.ok(a.switchTo({mark:true}));
  assert.equal(a.outline[0].text,'再稿');
  assert.equal(d.li,li);
});
test('display switches keep authored anchors stable across navigation, captions and export',()=>{
  const raw='# <em>甲</em>\n\n## 甲\n\n[去](#甲)\n';
  const a=fixture(raw),root=path.resolve('in-memory'),target=path.join(root,'章.md'),source=path.join(root,'文.md');
  for(const html of [true,false,true,false]){
    assert.ok(a.switchTo({html}));
    const slot=0,where=a.outline[slot];
    assert.equal(where.text,html?'甲':'<em>甲</em>');
    const table=links.headingTable(a.outline);
    assert.deepEqual(table.map(h=>h.slug),['甲','甲-1']);
    assert.equal(links.heading(table,'甲-1').idx,a.outline[1].idx);
    const lib=new Library(root,a.settings);lib.phase='ready';
    const add=(file,body)=>{
      const item=lib.ensure(file);
      Object.assign(item,links.analyze(body,a.settings),{digest:'synthetic'});
      lib.edges(item,true);return item;
    };
    add(target,raw);
    const other=add(source,'[去](./章.md#甲)');
    const chapter=lib.caption(source,other.uses[0]).chapter;
    assert.equal(chapter.line,slot*2);
    assert.equal(preview(raw,a.settings,'甲').section.line,chapter.line);
    assert.equal(lib.reads,0);
    for(const pending of [null,{}]){
      a._olT=pending;
      assert.ok(a.scrollToAnchor(encodeURIComponent('甲')));
      assert.equal(a.landed,where.idx);
      const out=a.buildExportHtml();
      assert.ok(out.includes('href="#h-'+where.id+'"'));
      assert.ok(out.includes(html?'<em>甲</em>':'<span class="mf-inline-html-raw">&lt;em&gt;</span>甲<span class="mf-inline-html-raw">&lt;/em&gt;</span>'));
    }
    a._olT=null;
    assert.equal(a.doc.serialize(),raw);
  }
});
test('footnotes retain their structural toggle and references follow the current definition',()=>{
  const raw='# [^a]\n\n[^a]: a.md\n\n## 第==[篇][b]==\n\n[b]: b.md\n';
  const a=fixture(raw),d=a.doc,epoch=d.partitionEpoch;
  assert.ok(a.switchTo({footnotes:false,mark:false}));
  assert.ok(d.partitionEpoch>epoch);
  const titles=()=>MF.outline.headings(d).map(h=>h.text);
  assert.deepEqual(titles(),['^a','第==篇==']);
  const def=d.blocks.findIndex(b=>b.labelKey==='b');
  d.applyEdit(def,'[c]: c.md\n');
  assert.deepEqual(titles(),['^a','第==[篇][b]==']);
  d.undo();
  assert.deepEqual(titles(),['^a','第==篇==']);
  assert.ok(a.switchTo({footnotes:true,mark:true}));
  assert.deepEqual(titles(),['a','第篇']);
  assert.equal(d.serialize(),raw);
});
test('repeat lookups avoid rendering ordinary, unrelated and already resolved heading labels',()=>{
  const raw='# 甲==乙==\n\n## **普通**\n\n## a_b_c\n\n## ~~删~~\n\n## $x$\n\n## 甲<em>乙</em>\n';
  const a=fixture(raw),d=a.doc;
  const render=MF.inline.render;
  let calls=0;
  MF.inline.render=(...args)=>{calls++;return render(...args);};
  try {
    a.switchTo({mark:false});
    assert.equal(a.outline[0].text,'甲==乙==');
    assert.equal(calls,1);
    for(let i=0;i<4;i++)assert.equal(MF.outline.headings(d)[0].text,'甲==乙==');
    assert.equal(calls,1);
    a.switchTo({mark:true});
    assert.equal(a.outline[0].text,'甲乙');
    assert.equal(calls,1);
  } finally { MF.inline.render=render; }
});

test('moving a chapter after an inline switch follows the same source, even without a lead paragraph',()=>{
  const raw='# ==甲==\n## 一\n# ==乙==\n## 二\n# 终\n';
  const a=fixture(raw),d=a.doc,first=a.outline[0].id;
  a.switchTo({mark:false});
  const move=d.mergeBlocks(0,3,'# ==乙==\n## 二\n# ==甲==\n## 一\n');
  const destination=d.getBlock(2).id;
  assert.ok(move.headingMoves?.(id=>id===first));
  assert.equal(d.readingId(first,0),destination);
  assert.equal(MF.outline.headings(d)[2].text,'==甲==');
  assert.ok(d.undo());
  assert.equal(d.serialize(),raw);
  assert.equal(MF.outline.headings(d)[0].text,'==甲==');
});

test('chunked parsing, edits and history retain syntax values without retaining callbacks or mutable settings',async()=>{
  const raw='# ==甲== ![乙](x.png) [^a]\n\n==[丙][r]==\r\n====\r\n\n[r]: b.md\n';
  const trap=()=>assert.fail('A heading lookup must not trigger a rendering callback');
  const opts={mark:false,footnotes:false,live:true,onImage:trap,onFootnoteRef:trap,baseUrl:'unused/'};
  const parsed=await MF.lexChunked(raw,null,1,null,opts);
  const d=new MF.DocumentModel();
  d.loadLexed(parsed.li,parsed.blocks,raw,opts);
  opts.mark=true;
  const titles=()=>MF.outline.headings(d).map(h=>h.text);
  assert.deepEqual(titles(),['==甲== 乙 [^a]','==丙==']);
  assert.equal(d.syntax.onImage,undefined);
  assert.equal(d.syntax.baseUrl,undefined);
  d.applyEdit(0,'# ==丁== ![戊](x.png) [^a]\n');
  assert.deepEqual(titles(),['==丁== 戊 [^a]','==丙==']);
  d.setSyntax(opts);
  assert.deepEqual(titles(),['丁 戊 [^a]','丙']);
  d.undo();
  assert.deepEqual(titles(),['甲 乙 [^a]','丙']);
  assert.equal(d.serialize(),raw);
  assert.equal(MF.stripInline('![乙](x.png) [^a]',null,{...opts,footnotes:true}),'乙 a');
});

test('a syntax switch may expose a previously hidden reference and then hide it again',()=>{
  const raw='# [x $]$]([r])\n\n[r]: y.md\n';
  const a=fixture(raw),d=a.doc;
  assert.equal(a.outline[0].text,'x ]');
  a.switchTo({math:false});
  const read=()=>MF.outline.headings(d)[0].text;
  assert.equal(a.outline[0].text,'[x $]$](r)');
  assert.equal(a.outline[0].text,links.analyze(raw,a.settings,true).headings[0].text);
  assert.equal(a.outline[0].usesRefs,true);
  const def=d.blocks.findIndex(b=>b.labelKey==='r');
  const change=d.applyEdit(def,'[q]: y.md\n');
  assert.ok(change.touchesRefs);
  assert.equal(read(),'[x $]$]([r])');
  d.undo();
  assert.equal(read(),'[x $]$](r)');
  a.switchTo({math:true});
  assert.equal(a.outline[0].text,'x ]');
  assert.equal(d.serialize(),raw);
});


test('64 syntax combinations change visible titles without renumbering the same headings',()=>{
  const keys=['mark','strike','math','html','autolink','footnotes'];
  const spellings=['甲==标==乙','甲~~删~~乙','甲~删~乙','甲$x_y$乙','甲<em>乙</em>','甲[^一]乙','https://a.test/x==y==z','Y==[字][r]==',
    '甲<em>[字][r]</em>','甲[^a]','甲$[r]$乙','甲==![a\\](other)](right.png)==乙','甲\\==乙==丙','甲<u title="[r]">在<u>','a_b_c',
    '==[a](x.md)== 和 ~~![图](x)~~ 与 [r]','[a](x.md) 后 ==[r]==','甲$\\displaystyle f$丙','www.ex.net/x==甲==','<https://a.test/y==a==>',
    '甲 <em>==a $[r]$ ~~[字][r]~~==</em> 乙 [^a]','甲~https://a.test/x==y==z~','甲 [r] 梯队','甲 乙','甲 乙','甲==乙==','甲乙',
    '甲 <em>甲</em>','甲 甲','甲\\[x\\]','甲\u0060==x==\u0060','[r]','[x $]$]([r])','![x $]$]([r])'];
  const raw=spellings.map((s,i)=>i%2===0?'# '+s+' ###\r\n':s+'\n====\n').join('\n')+'\n[r]: y.md\n\n[^a]: z.md\n';
  const d=new MF.DocumentModel();d.load(raw);
  const canonical=links.analyze(raw,{},true).headings;
  for(let i=0;i<64;i++){
    const bits=i^(i>>1); // Change a single switch at each step.
    const opts=Object.fromEntries(keys.map((key,n)=>[key,!(bits&(1<<n))]));
    d.setSyntax(opts);
    const current=MF.outline.headings(d);
    const fresh=MF.lex(raw,opts),refs=MF.collectRefDefs(fresh.li,fresh.blocks);
    const displayed=fresh.blocks.filter(b=>b.type==='heading')
      .map(b=>MF.blockToPlainText(fresh.li,b,{...opts,refs}).replace(/\s+/g,' ').trim());
    const all=links.analyze(raw,opts).headings;
    assert.equal(d.serialize(),raw);
    assert.equal(current.length,spellings.length);
    for(const table of [links.headingTable(current),links.analyze(raw,opts,true).headings,all]){
      assert.deepEqual(table.map(h=>h.text),displayed);
      assert.deepEqual(table.map(h=>h.slug),canonical.map(h=>h.slug));
    }
    for(const h of canonical) assert.equal(links.heading(all,h.slug)?.line,h.line);
    const example=canonical[bits%spellings.length];
    assert.equal(preview(raw,opts,example.slug).section?.line,example.line);
  }
});


test('heading labels and plain text read entities once without changing their authored targets',()=>{
  const samples=[
    ['江&copy;岸','江©岸','江copy岸'],
    ['江©岸','江©岸','江©岸'],
    ['桨&Lt;水','桨≪水','桨水'],
    ['桨&lt;水','桨<水','桨水-1'],
    ['旗&alpha;&Alpha;','旗αΑ','旗alphaalpha'],
    ['[树&sect;][r]','树§','树sect'],
    ['舟&emsp;港','舟 港','舟emsp港'],
    ['舟&hellip;港','舟…港','舟hellip港'],
    ['原&amp;copy;','原&copy;','原copy'],
    ['转\\&copy;','转&copy;','转copy'],
    ['码 `&copy;`','码 &copy;','码-copy'],
    ['图 ![&copy;](x.png)','图 &copy;','图-copy'],
    ['未&copycat;知','未&copycat;知','未copycat知'],
    ['误&Quot;写','误&Quot;写','误写'],
    ['零&#8203;宽','零&#8203;宽','零宽'],
    ['角&#128;色','角€色','角色'],
    ['数字&#x1f6f6;','数字🛶','数字🛶']
  ];
  const raw=samples.map(([t],i)=>i%2?t+'\r\n===':'## '+t+' ##').join('\r\n\r\n')+'\r\n\r\n[r]: a.md\r\n';
  const d=new MF.DocumentModel();d.load(raw);
  const list=MF.outline.headings(d);
  const names=samples.map(s=>s[1]),slugs=samples.map(s=>s[2]);
  const copy=list.map(h=>MF.blockToPlainText(d.li,d.getBlock(h.idx),{refs:d.refs}).replace(/\s+/g,' ').trim());
  for(const table of [links.analyze(raw,{},true).headings,links.analyze(raw).headings,links.headingTable(list)]){
    assert.deepEqual(table.map(h=>h.slug),slugs);
    assert.deepEqual(table.map(h=>h.text),names);
    for(const h of table)assert.equal(links.heading(table,h.slug)?.line,h.line);
  }
  assert.deepEqual(copy,names);
  assert.equal(d.serialize(),raw);
  assert.equal(d.undoStack.length,0);
});

test('names must match the whole token and are case-sensitive even without a browser',()=>{
  for(const [raw,want] of [['&alpha;','α'],['&Alpha;','Α'],['&notin;','∉'],['&NotEqualTilde;','≂\u0338'],
    ['&CounterClockwiseContourIntegral;','∳'],['&Lt;','≪'],['&LT;','<'],['&#x80;','€'],
    ['&#x9f;','Ÿ'],['&#0;','\ufffd'],['&#xD800;','\ufffd'],['&#1114112;','\ufffd'],
    ['&Copy;','&Copy;'],['&notreal;','&notreal;'],['&constructor;','&constructor;']]){
    assert.equal(MF.inline.decodeEntity(raw),want);
    assert.equal(MF.inline.plainText(raw,{forPlainText:true}),want);
  }
  assert.equal(MF.inline.render('A&copycat;B &notreal; C&LT;D',{forExport:true}),'A&amp;copycat;B &amp;notreal; C&LT;D');
});


test('a unique original fragment wins before a display label, even when both titles now look alike',()=>{
  const text='# A&copy;B\n\n## A©B\n\n### 标&copy;题\n\n# 章&copy;末\n\n# 章&COPY;末\n';
  const table=links.analyze(text).headings, lookup=links.headingLookup(table);
  assert.deepEqual(table.map(h=>h.text),['A©B','A©B','标©题','章©末','章©末']);
  for(const [fragment,line] of [['acopyb',0],['A&copy;B',0],['A&COPY;B',0],['a©b',2],['A©B',2],
    ['标copy题',4],['标&copy;题',4],['标©题',4],['章copy末',6],['章copy末-1',8],
    ['章©末',null],['章&copy;末',null],['章&COPY;末',null]]){
    const h=line==null?null:table.find(v=>v.line===line);
    assert.equal(links.heading(table,fragment),h,fragment);
    assert.equal(lookup(fragment),h,fragment);
    if(h)assert.equal(preview(text,{},fragment).section.line,line,fragment);
  }
});
