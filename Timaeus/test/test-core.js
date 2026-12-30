/* MarkFlow core test harness (Node).  Run: node test/test-core.js */
'use strict';
require('../js/lexer.js');
require('../js/inline.js');
require('../js/highlighter.js');
require('../js/render.js');
require('../js/height-map.js');
require('../js/document-model.js');
require('../js/virtualizer.js');
require('../js/find-replace.js');
require('../js/serializer.js');
require('../js/editor.js');
const MF = globalThis.MF;
let pass = 0; const fails = [];
const BT = String.fromCharCode(96);
const F = BT + BT + BT;
require('../js/editor-widgets.js');
for (const fence of ['~~~', F]) {
  const body = 'before\n' + fence + fence + '\nafter';
  const raw = MF.blockSyntax.buildCodeRaw({ fence }, body, 'js');
  const parsed = MF.lex(raw);
  eq('embedded closing fence stays inside one block ' + fence, parsed.blocks.length, 1);
  eq('fence retains marker and body ' + fence, raw, fence[0].repeat(7) + 'js\n' + body + '\n' + fence[0].repeat(7));
}

function ok(name, cond, extra) { if (cond) pass++; else fails.push(name + (extra !== undefined ? ' :: ' + extra : '')); }
function eq(name, a, b) { ok(name, a === b, 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }

{
  const {parseMathRaw,buildMathRaw,parseCodeRaw,buildCodeRaw} = MF.blockSyntax;
  for (const [raw,body,expected] of [
    ['  $$x$$  ','x','  $$y$$  '],
    ['  $$ \n x\n  $$\t',' x','  $$ \ny\n  $$\t'],
    ['$$\n$$','','$$\ny\n$$'],
    ['$$\n\n$$','','$$\ny\n$$'],
    ['$$\nx','x','$$\ny']
  ]) {
    const parsed = parseMathRaw(raw);
    eq('formula field keeps the original fences '+raw,parsed.body,body);
    eq('unchanged formula round trips '+raw,buildMathRaw(parsed,body),raw);
    eq('formula edit touches only its body '+raw,buildMathRaw(parsed,'y'),expected);
  }
  const code = '  ~~~~  js\t  \nabc\n ~~~~~ ';
  eq('language change leaves spacing intact',buildCodeRaw(parseCodeRaw(code),'abc','ts'),code.replace('js','ts'));
  for (const raw of ['    舟\n\t夜行','\t舟\n  \n    江','~~~js\n舟','~~~js\n舟 ~~~~\n ~~~  ']) {
    const parsed = parseCodeRaw(raw);
    eq('one character code edit preserves its delimiters '+raw,
      buildCodeRaw(parsed,parsed.body.replace('舟','中'),parsed.info),raw.replace('舟','中'));
  }
  for (const raw of ['~~~js','~~~js\n~~~','~~~js\n\n~~~']) {
    eq('language change preserves body slots '+raw,buildCodeRaw(parseCodeRaw(raw),'','ts'),raw.replace('js','ts'));
  }
  eq('embedded fence retains original close spaces',buildCodeRaw(parseCodeRaw('~~~\nx\n  ~~~\t'),'~~~',''),
    '~~~~\n~~~\n  ~~~~\t');
  eq('indented code with a new language uses fences',buildCodeRaw(parseCodeRaw('    abc'),'abc','js'),
    F+'js\nabc\n'+F);
}

{
  const {coverage,textMap}=MF.containers;
  const raw='> - 甲\r\n> - [X]  乙\n>\r\n> | 列 |\n> | --- |\r\n> | 值 |\n>\n> ~~~\n> 代码\n> ~~~';
  const map=textMap(MF.lex(raw).blocks[0],raw,{});
  const [task,table,code]=map.objects;
  eq('source intervals retain CRLF, quote prefixes and alignment rows',
    map.objects.map(o=>raw.slice(o.from,o.to)).join('/'),
    '[X]  乙/| 列 |\n> | --- |\r\n> | 值 |/~~~\n> 代码\n> ~~~');
  eq('task source starts after its original box',raw.slice(task.body,task.to),'乙');
  eq('cell text excludes padding',map.runs.slice(table.first,table.last).map(r=>r.src).join(','),'列,值');
  for (const o of [task,table,code]) {
    eq(o.kind+' exact coverage',coverage(o,o.from,o.to),'whole');
    eq(o.kind+' fully enclosed',coverage(o,0,raw.length),'whole');
    eq(o.kind+' only prefix',coverage(o,0,o.to-1),'partial');
    eq(o.kind+' only suffix',coverage(o,o.from+1,raw.length),'partial');
    eq(o.kind+' untouched left',coverage(o,0,o.from),'outside');
    eq(o.kind+' untouched right',coverage(o,o.to,Infinity),'outside');
    eq(o.kind+' empty',coverage(o,o.from+1,o.from+1),'outside');
  }
  eq('task syntax disabled has no task scope',textMap(MF.lex(raw).blocks[0],raw,{tasks:false}).objects.length,2);
  const {sourceRange,preservesObjects}=MF.containers;
  const expected=sourceRange(map).after;
  const reread=text=>textMap(MF.lex(text).blocks[0],text,{});
  eq('retain exact task marker while typing in its body',preservesObjects(reread(raw.replace('乙','乙中')),expected),true);
  eq('changing the original task case is not a safe side effect',preservesObjects(reread(raw.replace('[X]','[x]')),expected),false);
  eq('keep the alignment row and its CRLF',preservesObjects(reread(raw.replace('--- |\r\n','--- |\n')),expected),false);
  eq('fence spellings belong to the surviving object',preservesObjects(reread(raw.replaceAll('~~~','~~~~')),expected),false);
  eq('cut at task body leaves its marker',sourceRange(map,task.body,task.to).before[0].source,'[X]  ');
  eq('partial task prefix refused',sourceRange(map,0,task.body).blocked,'task');
  eq('cut ending in table refused',sourceRange(map,task.to,table.to-1).blocked,'table');
  const cut=sourceRange(map,table.from,table.to);
  eq('a whole table may be removed',preservesObjects({...map,objects:[task,code]},cut.before.concat(cut.after)),true);
  eq('the same objects in a new order are not equivalent',preservesObjects({...map,objects:[task,code,table]},expected),false);
  const extra={...table},next={...map,objects:[task,extra,table,code]};
  eq('insert a second, identical table',preservesObjects(next,expected,extra),true);
  eq('missing insertion identity cannot excuse a duplicate',preservesObjects(next,expected,{...table}),false);
  eq('insertion does not excuse lost neighbours',preservesObjects({...map,objects:[task,extra,code]},expected,extra),false);
}

{
  const opts = {live:true};
  for (const [src,html] of [
    ['**甲\\***','<strong>甲*</strong>'], ['**甲\\\\**','<strong>甲\\</strong>'],
    ['__甲\\___','<strong>甲_</strong>'], ['*甲\\**','<em>甲*</em>'],
    ['_甲\\__','<em>甲_</em>'], ['==甲\\===','<mark>甲=</mark>'],
    ['***甲\\****','<strong><em>甲*</em></strong>']
  ]) eq('escaped punctuation before a closing delimiter '+src,MF.renderInline(src,{}),html);
  for (const body of ['甲'+BT+BT+'乙','\n甲 ',' 甲\n',' 甲 ',' 甲','甲 ','   ','\t甲\t',BT+'甲',BT+'']) {
    const {open,close} = MF.inline.codeMarkers(body);
    const rendered = MF.renderInline(open+body+close,{});
    eq('code markers preserve the displayed value '+JSON.stringify(body),rendered,
      '<code class="mf-code">'+body.replace(/\n/g,' ')+'</code>');
  }
  const padded = BT+' 甲\n乙 '+BT;
  for (const key of ['forExport','forClipboard','forPlainText']) {
    eq(key+' omits live code whitespace metadata',MF.renderInline(padded,{live:true,[key]:true}),
      '<code class="mf-code">甲 乙</code>');
  }
  for (const src of ['甲**乙**[^注]丙','**甲[乙](a.md)丙**','[**甲**](a.md "题")',
    '甲\\*乙&amp;丙','甲![图](a.png)乙','甲  \n乙','***甲*** ~乙~','甲e\u0301👩‍💻乙',
    '甲'+BT+'乙丙'+BT+'丁','<u>甲**乙**</u>丙']) {
    const map = MF.inlinePositions(src,opts);
    const bad = [];
    for (let i = 0; i <= src.length; i++) {
      const p = map.toVisible(i);
      if (p && map.toSource(p.offset,p) !== i) bad.push(i);
    }
    eq('addressable inline positions round trip '+src,bad.join(), '');
  }
  const map = MF.inlinePositions('甲**乙丙**[丁](a.md)',opts);
  eq('end of plain text outside bold',map.toSource(1,{bias:-1}),1);
  eq('start of bold after opening marker',map.toSource(1,{bias:1}),3);
  eq('visible cut inside paired markers is unsafe',map.toSource(2,{depth:0}),null);
  eq('complete token cut is safe',map.toSource(3,{depth:0}),7);
  eq('partial marker has no visible offset',map.toVisible(2),null);
  eq('link destination has no visible offset',map.toVisible(12),null);
  eq('cut inside bold keeps both delimiters',JSON.stringify(map.cut(2)),'{"raw":4,"open":"**","close":"**"}');
  eq('cut at the end keeps the entire pair outside',map.cut(3).raw,7);
  // A visible seam has one structural cut, but typing may still belong to
  // the last text on the left. Both lookups must agree with source mode.
  for (const [marked,pos,affinity,close] of [
    ['甲**乙丙¦**丁',3,{bias:-1},'**'],
    ['甲**乙丙**¦丁',3,{depth:0},''],
    ['甲**乙丙**¦丁',3,{bias:1},''],
    ['**甲_乙¦_**丙',2,{bias:-1},'_**'],
    ['**甲_乙_¦**丙',2,{depth:1},'**'],
    ['[**甲¦**](a.md "题")乙',1,{bias:-1},'**](a.md "题")'],
    ['[**甲**¦](a.md "题")乙',1,{depth:1},'](a.md "题")'],
    ['[甲](a.md)¦[^注]',1,{depth:0},''],
    ['甲'+BT+'乙¦'+BT+'丙',2,{bias:-1},BT],
  ]) {
    const m=MF.inlinePositions(marked.replace('¦',''),opts);
    const cut=m.cut(pos,affinity);
    eq('insertion column '+marked,cut?.raw,marked.indexOf('¦'));
    eq('selection and source use the same stop '+marked,cut?.raw,m.toSource(pos,affinity));
    eq('closers retained verbatim '+marked,cut?.close,close);
  }
  eq('a complete note remains indivisible even at its text end',
    MF.inlinePositions('[^甲]乙',opts).cut(1,{bias:-1}).raw,4);
  eq('selecting from the first letter leaves no empty wrapper',
    MF.inlinePositions('甲**乙**',opts).cut(1,{bias:1}).raw,1);
  for(const [src,left,right] of [
    ['[甲乙](a.md)','[甲](a.md)','[乙](a.md)'],
    ['[甲乙](<图 目.md> "注")','[甲](<图 目.md> "注")','[乙](<图 目.md> "注")'],
    [BT+'甲乙'+BT,BT+'甲'+BT,BT+'乙'+BT]
  ]) {
    const positions=MF.inlinePositions(src,opts), cut=positions.cut(1);
    eq('left cut retains its original destination or fence '+src,src.slice(0,cut?.raw)+cut?.close,left);
    eq('right cut retains its original destination or fence '+src,cut?.open+src.slice(cut?.raw),right);
  }
  // Two cuts in one label share its original envelope. Equal URLs do
  // not make separate source objects interchangeable.
  for (const [src,start,end,body,inside] of [
    ['甲[乙丙丁](a.md "题")戊',1,2,'乙丙丁'],
    ['甲[乙丙丁](a.md "题")戊',1,2,null,false],
    ['甲[乙丙丁](a.md "题")戊',1,4,null],
    ['甲[乙丙丁](a.md "题")戊',3,4,'乙丙丁'],
    ['[甲乙](a.md)丙[丁戊](a.md)',1,4,null],
    ['[**甲乙**丙*丁戊*](a.md)',1,4,'**甲乙**丙*丁戊*'],
    ['[**甲乙**丙*丁戊*](a.md)',0,2,'**甲乙**丙*丁戊*'],
    ['[**甲乙**丙*丁戊*](a.md)',0,1,'甲乙'],
    ['[<kbd>**甲乙**</kbd>丙](a.md)',0,1,null],
    [BT+BT+'甲'+BT+'乙丙'+BT+BT,0,2,'甲'+BT+'乙丙']
  ]) {
    const m = MF.inlinePositions(src,opts);
    const scope = m.enclosure({pos:start,affinity:{bias:inside === false ? -1 : 1}},{pos:end,affinity:{bias:-1}});
    eq('shared body '+src+' '+start+'..'+end+' '+inside,scope ? src.slice(scope.from,scope.to) : null,body);
    if (scope) {
      const x = m.cut(start,undefined,scope), y = m.cut(end,undefined,scope);
      eq('both source cuts lie inside the retained body '+src,scope.from <= x.raw && x.raw < y.raw && y.raw <= scope.to,true);
    }
  }
  eq('a link label cannot be substituted for the linked object',MF.inlinePositions('[甲乙](a.md)',opts).literal(0,1),null);
  eq('cut inside a note identifier is refused',MF.inlinePositions('[^甲乙]',{...opts,footnotes:true}).cut(1),null);
  eq('nested wrappers close inside out',MF.inlinePositions('**甲_乙丙_丁**',opts).cut(2).close,'_**');
  const graphemes = MF.inlinePositions('e\u0301👩‍💻',opts);
  eq('combining accent is not an editing boundary',graphemes.boundary(1),false);
  eq('adjacent graphemes can be separated',graphemes.boundary(2),true);
  eq('emoji sequence is one character',graphemes.boundary(4),false);
  eq('retained text cannot silently lose bold',
    map.fragment(1,2) === MF.inlinePositions('乙',opts).fragment(0,1),false);
  const sample = '> - [X] 甲**乙**\r\n>   重复\n> - 重复';
  const block = MF.lex(sample,opts).blocks[0];
  const {runs} = MF.containers.textMap(block,sample,opts);
  eq('nested task body excludes repeated continuation prefix',runs[0].src,'甲**乙**\n重复');
  eq('only the first repeated word is in this run',runs[0].toRaw(7),sample.indexOf('重复'));
  eq('next repeated word has its own interval',runs[1].toRaw(0),sample.lastIndexOf('重复'));
  eq('no inline position for the container prefix',runs[0].toInline(sample.indexOf('>   ')),null);
  eq('rewrite reuses separators and exact indent',runs[0].replace('甲乙\n重复'),'甲乙\r\n>   重复');
  eq('mixed-ending source columns use UTF-16 offsets',
    JSON.stringify(new MF.LineIndex(sample).position(runs[1].toRaw(1),500)),'{"line":502,"ch":5}');
}

{
  function source(kind, text, start = 0, end = text.length, opts = {}) {
    const edit = MF.sourceFormat.plan(text, start, end, kind, opts);
    return edit ? text.slice(0, edit.from) + edit.value + text.slice(edit.to) : text;
  }
  const literal = '-5\n3.14\n*强调*\n#标签\n+7\n123)abc';
  eq('source paragraph retains literal prefixes',source('paragraph',literal),literal);
  eq('source paragraph clears real markers',source('paragraph','## 标题 ##\n\n- [x] 完成'), '标题\n\n完成');
  eq('change ATX level preserves indentation, spacing and suffix',
    source('h3','  ##  甲乙丙  ## '),'  ###  甲乙丙  ## ');
  const unwrapped = MF.sourceFormat.plan('## 甲乙丙 ##',4,5,'paragraph');
  eq('unwrapped heading keeps selection inside body',unwrapped.value.slice(unwrapped.start,unwrapped.end),'乙');
  eq('source paragraph respects task setting',source('paragraph','- [x] 完成',0,8,{tasks:false}),'[x] 完成');
  eq('source task keeps completion, continuation and depth',
    source('tasklist','- [X] 甲\n  续行\n  * 子\n    + 孙\n- 乙'),'- [X] 甲\n  续行\n  * [ ] 子\n    + [ ] 孙\n- [ ] 乙');
  eq('source list conversion adjusts nested indent and retains checkbox',
    source('olist','> - 甲\n>   - [x] 乙'),'> 1. 甲\n>    1. [x] 乙');
  eq('source list parent only cannot flatten unselected children',source('olist','- 甲\n  - 乙',0,3),'- 甲\n  - 乙');
  eq('source numbers a list and prose in one quote consecutively',
    source('olist','> - 甲\n> - 乙\n>\n> 丙'),'> 1. 甲\n> 2. 乙\n>\n> 3. 丙');
  eq('source format skips fenced code','~~~\n- 甲\n~~~\n乙',source('paragraph','~~~\n- 甲\n~~~\n- 乙'));
  eq('source inclusive first, exclusive next line',source('list','甲\n乙',0,2),'- 甲\n乙');
  eq('source indent single selection',source('indent','甲乙丙',1,2),'  甲乙丙');
  eq('source indent stops at next line start',source('indent','甲\n乙',0,2),'  甲\n乙');
  eq('source outdent restores lines',source('outdent','  甲\n\t乙'),'甲\n乙');
  eq('source no indent does not touch history',MF.sourceFormat.plan('甲乙丙',1,2,'outdent'),null);
  eq('source quote inside list preserves continuation', source('olist','- > 甲\n  > 乙'),'1. > 甲\n   > 乙');
  eq('source nested fence body remains code',source('tasklist','- ~~~js\n  - a\n  ~~~'),'- ~~~js\n  - a\n  ~~~');
  const join = MF.blockSyntax.joinText;
  eq('join Setext across mixed line endings', join('前文\n标题\r\n---\n','正文\r\n',true),'前文\n标题正文\r\n---\r\n');
  eq('join closed ATX heading',join('  ## 标题 ###  \r\n','正文',true),'  ## 标题正文 ###  ');
  eq('join code spans avoids a literal double backtick',join(BT+'甲'+BT+'\n',BT+'乙'+BT,false,{}),BT+'甲乙'+BT);
  eq('join adjacent equal bold markers',join('**甲**','**乙**',false,{live:true}),'**甲乙**');
  eq('join cannot extend a bare link',join('https://example.com','/path',false,{live:true}),null);
  eq('join cannot turn prose into a bare link',join('https:/','/example.com',false,{live:true}),null);
  eq('join cannot turn a link into an image',join('!','[甲](pic.png)',false,{live:true}),null);
  eq('join cannot turn independent text into a link',join('[甲]','(url)',false,{live:true}),null);
  eq('adjacent HTML and Markdown markers keep distinct attributes',
    join('<strong class="a">甲</strong>','**乙**',false,{live:true}),'<strong class="a">甲</strong>**乙**');
  eq('join underscore emphasis retains both sides',join('__甲__\n','__乙__',false,{}),'__甲乙__');
  eq('join live underscore emphasis with marker metadata',
    join('__甲__\n','__乙__',false,{live:true}),'__甲乙__');
  eq('join live long code spans without changing the marker',
    join(F+'甲'+F+'\n',F+'乙'+F,false,{live:true}),F+'甲乙'+F);
  eq('join ordinary whitespace and terminal newline',join('甲  \n','  乙\r\n',false),'甲    乙\r\n');
}

{
  const at=(line,ch)=>({line,ch});
  for (const [label,raw,a,z,kind,target] of [
    ['middle','甲水位乙\r\n\n尾',at(0,1),at(0,3),'mathblock','甲\r\n\r\n$$\r\n水位\r\n$$\r\n\r\n乙\r\n\n尾'],
    ['no final newline','水位',at(0,0),at(0,2),'table','| 水位 | 列 2 |\n| --- | --- |\n|  |  |'],
    ['mixed code','首段\n\n甲\r\n乙\n\n尾',at(2,0),at(3,1),'codeblock','首段\n\n'+F+'\n甲\r\n乙\n'+F+'\n\n尾'],
    ['complete markup','甲[题](a)乙',at(0,1),at(0,7),'codeblock','甲\n\n'+F+'\n[题](a)\n'+F+'\n\n乙'],
    ['inside link','甲[题](a)乙',at(0,2),at(0,3),'mathblock',null],
    ['partial task','- [x] 水位',at(0,6),at(0,8),'table',null],
    ['combining character','甲e\u0301乙',at(0,2),at(0,3),'codeblock',null]
  ]) {
    const doc=new MF.DocumentModel();
    doc.load(raw);
    const p=MF.sourceFormat.objectPlan(doc,a,z,kind,{});
    const placed=p && doc.replaceWithBlocks(p.first,p.last,p.parts);
    eq('source object plan '+label,placed ? doc.serialize() : null,target);
    if (placed) doc.undo();
    eq('source object plan original '+label,doc.serialize(),raw);
  }
}

// Exercise the virtual-selection path without building a DOM for any block.
function formatAll(raw, kind, settings = {}) {
  const model = new MF.DocumentModel(settings);
  model.load(raw);
  const e = Object.create(MF.Editor.prototype);
  e.editing = -1;
  e.ui = { getMode: () => 'live', getRenderOpts: () => settings, toast: () => {} };
  e.doc = {
    getBlock: i => model.getBlock(i), blockCount: () => model.blockCount(),
    indexOfId: id => model.indexOfId(id),
    getBlockText: b => MF.blockText(model.li,b),
    preferredEol: i => model.preferredEol(i),
    replaceWithBlocks: (...args) => model.replaceWithBlocks(...args),
    mergeBlocks: (first,last,value) => model.mergeBlocks(first,last,value)
  };
  e.enterObject = () => {};
  e.syncDocSelectionVisual = () => {};
  e.selectDocument();
  if (model.blockCount() === 1) e.formatSelection(kind);
  else e.applyFormat(kind);
  return model.serialize();
}
{
  const plain = '甲\n\n乙\n\n丙';
  eq('format paragraphs as one quote', formatAll(plain, 'quote'), '> 甲\n>\n> 乙\n>\n> 丙');
  eq('toggle connected and independent quotes off', formatAll('> 甲\n>\n> 乙\n\n> 丙', 'quote'), plain);
  eq('keep blank lines when mixing quotes with prose', formatAll('> 甲\n\n\n乙', 'quote'), '> 甲\n>\n>\n> 乙');
  eq('apply headings to paragraphs', formatAll(plain, 'h2'), '## 甲\n\n## 乙\n\n## 丙');
  eq('apply numbered list per paragraph', formatAll(plain, 'olist'), '1. 甲\n\n2. 乙\n\n3. 丙');
  eq('task list retains continuation indent', formatAll('甲\n续\n\n乙', 'tasklist', {tasks:true}), '- [ ] 甲\n      续\n\n- [ ] 乙');
  for (const [kind, flag] of [['mark','mark'],['strike','strike'],['underline','html'],['tasklist','tasks']]) {
    eq('disabled syntax protects source ' + kind, formatAll(plain, kind, {[flag]:false}), plain);
  }
  eq('setext, hard break and task remain structural',
    formatAll('标题\n===\n\n甲  \n乙\n\n- [x] 丙', 'bold'), '**标题**\n===\n\n**甲**  \n**乙**\n\n- [x] **丙**');
  const table = '| A | B |\n| --- | --- |\n| 1 | 2 |';
  eq('formatting through a table keeps the delimiter row intact', formatAll('甲\n\n' + table + '\n\n乙', 'italic'),
    '*甲*\n\n| *A* | *B* |\n| --- | --- |\n| *1* | *2* |\n\n*乙*');
  eq('quote leaves outside blank lines intact', formatAll('\n甲\n\n乙\n\n','quote'), '\n> 甲\n>\n> 乙\n\n');
  eq('quote does not join across protected objects', formatAll('甲\n\n' + table + '\n\n乙\n\n丙','quote'),
    '> 甲\n\n' + table + '\n\n> 乙\n>\n> 丙');
  eq('table escaped pipes, padding and surplus data survive',formatAll('A | B\n---|---\n  a\\|b | 词  | hidden\nx |','bold'),
    '**A** | **B**\n---|---\n  **a\\|b** | **词**  | hidden\n**x** |');
  eq('table inside quote keeps its container', formatAll('> A|B\n> ---|---\n> C|D','bold'),
    '> **A**|**B**\n> ---|---\n> **C**|**D**');
  for (const nl of ['\n','\r\n']) {
    const source = ['正文','','[^n]: 脚注','','    > - [x] 任务','    > - 乙','','    ~~~','    原样','    ~~~'].join(nl);
    const settings = {footnotes:true,tasks:true,mark:true,strike:true,html:true};
    for (const [kind,open,close = open] of [['bold','**'],['italic','*'],['mark','=='],['strike','~~'],
      ['code',BT],['underline','<u>','</u>']]) {
      const expected = source.replace(/正文|脚注|任务|乙/g,word => open+word+close);
      eq('format prose, footnote, nested quote and task '+kind+' '+nl.length,
        formatAll(source,kind,settings),expected);
      eq('unformat preserves prefix, task, fence and line endings '+kind+' '+nl.length,
        formatAll(expected,kind,settings),source);
    }
  }
  eq('paragraph with initial underline remains editable', MF.lex('<u>甲</u> **乙**').blocks[0].type, 'paragraph');
  eq('multiline raw HTML remains a block', MF.lex('<u>\n甲\n</u>').blocks[0].type, 'html');
  const mixed = formatAll('**甲**及乙\n\n丙', 'bold');
  eq('existing bold span does not terminate the outer span', MF.renderInline(mixed.split('\n')[0]), '<strong>甲及乙</strong>');
}

{
  const opts = {strike:true, mark:true, html:true, tasks:true};
  for (const [kind, input, expected] of [
    ['strike','~~甲~~和乙','~~甲和乙~~'],
    ['mark','==甲==和乙','==甲和乙=='],
    ['bold','A_B **bold** C','**A_B bold C**'],
    ['mark','**甲\n乙**','==**甲\n乙**=='],
    ['bold','甲\\\n乙','**甲**\\\n**乙**'],
    ['code','前\x60\x60甲\x60\x60后','\x60前甲后\x60'],
    ['code','**甲**','\x60甲\x60']
  ]) {
    const changed = formatAll(input + '\n\n段', kind, opts);
    eq('mixed syntax ' + kind + ' ' + input, changed.split('\n\n')[0], expected);
    eq('no accidental fence ' + input, MF.lex(changed + '\n\n# 末尾').blocks.at(-1).type, 'heading');
  }
  eq('list unwrap keeps nested code literal',
    formatAll('- 甲\n\n  ~~~\n  - 保留\n  ~~~\n\n丙','paragraph',opts), '甲\n\n~~~\n- 保留\n~~~\n\n丙');
  eq('list unwrap does not flatten nested items',formatAll('- 甲\n  - 子项\n- 乙\n\n丙','paragraph',opts),
    '甲\n- 子项\n\n乙\n\n丙');
  eq('unsafe conversion keeps whole selection',
    formatAll('\x60# 标题\x60\n\n\x60文字\x60','code',opts), '\x60# 标题\x60\n\n\x60文字\x60');
}

for (const nl of ['\n','\r\n']) {
  for (const tail of ['', nl]) {
    const code = ['  **甲**', '', '    中文', '', F + 'js', 'x', F, '', '乙'].join(nl);
    const result = formatAll(code + tail, 'codeblock');
    eq('wrap multi-block raw Markdown and preserve line endings ' + JSON.stringify([nl, tail]),
      result, F + BT + nl + code + nl + F + BT + tail);
    const blocks = MF.lex(result).blocks.filter(b => b.type !== 'blank');
    ok('one closed outer code block', blocks.length === 1 && blocks[0].type === 'code' && blocks[0].closed);
  }
}

/* ============ 1. Round-trip losslessness is the hard contract ============ */
const doc = [
  '---', 'title: Demo', 'tags: [a, b]', '---', '',
  '# Heading One', '',
  'Paragraph with **bold**, *em*, __su__, _eu_, ~~del~~, ==mark==, ' + BT + 'code' + BT + '.',
  'Second line of same paragraph.  ', 'hard break above.', '',
  'Setext H2', '-------', '',
  '- item one', '- item two', '  - nested', '  - nested2', '- [ ] task open', '- [x] task done', '',
  '1. first', '2. second', '',
  '> quote line', '> second quote line', '',
  F + 'js', 'const x = 1; // comment', 'function f(a) { return ' + BT + 'tpl' + BT + '; }', F, '',
  '    indented code', '    more indented', '',
  '| a | b |', '|---|:-:|', '| 1 | 2 |', '| 3 | 4 |', '',
  '$$', 'e = mc^2', '$$', '',
  '<https://example.com> and https://bare.example.com/path', '',
  '<div class="raw">raw html</div>', '',
  '---', '',
  '![alt text](img.png "title")', '',
  'Final paragraph.', ''
].join('\n');

const r = MF.lex(doc);
const rebuilt = r.blocks.map(b => MF.blockRaw(r.li, b)).join('');
eq('round-trip exact', rebuilt, doc);
ok('contiguous partition', r.blocks.every((b, i) => i === 0 || b.start === r.blocks[i - 1].end));

const types = r.blocks.map(b => b.type);
for (const t of ['frontmatter','heading','paragraph','blank','list','quote','code','table','math','html','hr']) {
  ok('block type present: ' + t, types.includes(t));
}

const h1 = r.blocks.find(b => b.type === 'heading' && b.text === 'Heading One');
ok('atx h1 level', h1 && h1.level === 1);
const h2 = r.blocks.find(b => b.type === 'heading' && b.setext);
ok('setext h2 detected', h2 && h2.level === 2 && /Setext H2/.test(h2.text), h2 && h2.text);

eq('exactly one table (--- is not a table)', r.blocks.filter(b => b.type === 'table').length, 1);

/* --- list identity per CommonMark --- */
const lists = r.blocks.filter(b => b.type === 'list');
eq('bullet and ordered are separate lists', lists.length, 2);
eq('bullet list item count', lists[0].items.length, 4);
ok('ordered list detected', lists[1].ordered === true && lists[1].startNum === 1);

/* "1984." must not split a paragraph */
const yr = MF.lex('In the year 1984. it was cold.\n');
eq('numbered year stays one paragraph', yr.blocks.filter(b => b.type === 'paragraph').length, 1);
const one = MF.lex('text\n1. breaks\n');
eq('a 1-list does interrupt a paragraph', one.blocks.filter(b => b.type === 'list').length, 1);

/* loose list across a blank line stays one list */
const loose = MF.lex('- a\n\n- b\n');
eq('loose list is one list', loose.blocks.filter(b => b.type === 'list').length, 1);
ok('loose flag set', loose.blocks.find(b => b.type === 'list').tight === false);

/* fenced code */
const code = r.blocks.find(b => b.type === 'code' && !b.indented);
eq('fenced lang', code && code.lang, 'js');
ok('fence closed', code && code.closed === true);
ok('indented code detected', r.blocks.some(b => b.type === 'code' && b.indented));

/* ============ Clipboard rendering without a DOM ============ */
function plainBlock(text, opts) {
  const parsed = MF.lex(text);
  const block = parsed.blocks.find(b => b.type !== 'blank') || parsed.blocks[0];
  return MF.blockToPlainText(parsed.li, block, opts);
}
eq('clipboard ATX heading', plainBlock('## **Bold** and *italic* ##\n'), 'Bold and italic');
eq('clipboard setext heading', plainBlock('A [link](https://example.org)\n======\n'), 'A link');
eq('clipboard inline formatting and literals', plainBlock(
  ['**bold** __bold__ *em* _em_ ~~del~~ ==mark== <u>line</u>',
    BT + '*literal* &amp; <br>' + BT, '\\*escaped\\*',
    '![caption](pic.png) [**link**](file.md) [^note] $x^2$', '<br>next'].join(' ')),
  'bold bold em em del mark line *literal* &amp; <br> *escaped* caption link note x^2 \nnext');
eq('clipboard HTML entities decoded once', plainBlock(
  '&amp; &lt; &gt; &quot; &#39; &apos; &nbsp; &#65; &#x1f600; &amp;lt;'),
  '& < > " \' \' \u00a0 A 😀 &lt;');
eq('clipboard hard breaks', plainBlock('first  \nsecond\\\nthird'), 'first\nsecond\nthird');
eq('clipboard footnote definition', plainBlock('[^note]: **body** [^other]\n'), 'body other');
eq('clipboard disabled footnotes', plainBlock('[^note]: **body** [^other]\n', { footnotes: false }),
  '[^note]: body [^other]');
eq('clipboard nested quote', plainBlock('> **first**\n>\n> > second\n> > third\n'), 'first\n\nsecond\nthird');
eq('clipboard unordered and task list', plainBlock('- **a**\n  - nested\n- [x] done\n- [ ] open\n'),
  'a\nnested\ndone\nopen');
eq('clipboard ordered list', plainBlock('3. first\n4. _second_\n'), 'first\nsecond');
eq('clipboard table', plainBlock('| *a* | b |\n|---|---|\n| x\\|y | [z](file.md) |\n'), 'a\tb\nx|y\tz');
eq('clipboard fenced code dedent', plainBlock('  ' + F + 'js\n  const a = "<b>";\n    // **literal**\n  ' + F + '\n'),
  'const a = "<b>";\n  // **literal**');
eq('clipboard indented code dedent', plainBlock('    first\n      second\n'), 'first\n  second');
eq('clipboard unclosed fence', plainBlock(F + 'js\nconst a = 1;'), 'const a = 1;');
eq('clipboard math block', plainBlock('$$\n\\frac{1}{2}\n$$\n'), '\\frac{1}{2}');
eq('clipboard frontmatter', plainBlock('---\nname: demo\n---\n'), 'name: demo');
eq('clipboard horizontal rule', plainBlock('* * *\n'), '---');
eq('clipboard blank', plainBlock('\n\n'), '');
const htmlBlock = '<div>Hi &amp; <b>there</b><br>next</div>\n';
eq('clipboard HTML block', plainBlock(htmlBlock), 'Hi & there\nnext');
eq('clipboard disabled HTML retains source', plainBlock(htmlBlock, { html: false }), htmlBlock);
const clipOpts = { forClipboard: true, katex: false };
eq('clipboard code HTML excludes editor controls', MF.renderBlock(r.li, code, clipOpts),
  '<pre><code>' + MF.escapeHtml(MF.blockToPlainText(r.li, code)) + '</code></pre>');
const footnoteClip = MF.lex('[^id]: **body**\n');
const footnoteHTML = MF.renderBlock(footnoteClip.li, footnoteClip.blocks[0], clipOpts);
ok('clipboard footnote HTML excludes editor controls',
  footnoteHTML.includes('<strong>body</strong>') && !/mf-fn-label|mf-fn-back|contenteditable/.test(footnoteHTML), footnoteHTML);

const clipboardFiller = ' A philosophical paragraph asks how a belief and its justification relate to each other.'.repeat(6);
const clipboardUnit = '## Section **title**\n\nText *example*' + clipboardFiller +
  '\n\n' + F + 'js\nconst n = 1;\n' + F + '\n\n';
const clipboardDoc = MF.lex(clipboardUnit.repeat(2500));
const clipboardBlocks = clipboardDoc.blocks.filter(b => b.type !== 'blank');
const clipboardStart = performance.now();
const clipboardText = clipboardBlocks.map(b => MF.blockToPlainText(clipboardDoc.li, b));
const clipboardTextMs = performance.now() - clipboardStart;
const clipboardHtmlStart = performance.now();
const clipboardHtml = clipboardBlocks.map(b => MF.renderBlock(clipboardDoc.li, b, clipOpts));
const clipboardHtmlMs = performance.now() - clipboardHtmlStart;
const expectedClipboardText = ['Section title', 'Text example' + clipboardFiller, 'const n = 1;'];
ok('over 1 MB and 7500 blocks convert to complete clipboard text',
  clipboardBlocks.length === 7500 && clipboardDoc.li.text.length > 1048576 &&
  clipboardText.every((text, i) => text === expectedClipboardText[i % 3]));
ok('over 1 MB converts to complete clipboard HTML',
  clipboardHtml.every((html, i) => i % 3 === 0 ? html.includes('Section <strong>title</strong>') :
    i % 3 === 1 ? html.includes('Text <em>example</em>' + clipboardFiller) : html === '<pre><code>const n = 1;</code></pre>'));
ok('clipboard text rendering budget', clipboardTextMs < 250, clipboardTextMs.toFixed(1) + 'ms');
ok('clipboard HTML rendering budget', clipboardHtmlMs < 350, clipboardHtmlMs.toFixed(1) + 'ms');
{
  const doc = new MF.DocumentModel();
  const repeated = '## 细目\r\n\r\n> **摘记**\n\n- 甲\n- 乙\n\n[ref]: ./a.md\n\n';
  const raw = repeated.repeat(3) + repeated.replace('摘记','改过') + repeated;
  doc.load(raw);
  const items = doc.blocks.filter(b => !b.empty && b.type !== 'blank' && b.type !== 'refdef');
  const text = items.map(b => MF.blockToPlainText(doc.li,b)).join('\n\n');
  const html = items.map(b => MF.renderBlock(doc.li,b,clipOpts)).join('\n');
  for (const edges of [0,4*1024*1024]) {
    const copied = MF.clipboardBlocks(doc,0,doc.blockCount(),clipOpts,edges);
    ok('copy repeated and changing blocks, with HTML budget '+edges,
      copied.text === text && copied.markdown === raw && copied.html === (edges ? '' : html));
  }
}
console.log('  [clipboard perf] ' + clipboardBlocks.length + ' blocks -> ' +
  clipboardTextMs.toFixed(1) + 'ms text, ' + clipboardHtmlMs.toFixed(1) + 'ms HTML');

/* ============ 2. Unclosed fence at EOF ============ */
const trunc = '# t\n\n' + F + 'py\nprint(1)\nprint(2)\n';
const rt = MF.lex(trunc);
eq('unclosed fence round-trip', rt.blocks.map(b => MF.blockRaw(rt.li, b)).join(''), trunc);
eq('unclosed fence is one code block', rt.blocks.filter(b => b.type === 'code').length, 1);

/* ============ 3. CRLF normalisation ============ */
const crlf = MF.lex('# a\r\n\r\ntext\r\n');
eq('crlf round-trip', crlf.blocks.map(b => MF.blockRaw(crlf.li, b)).join(''), '# a\r\n\r\ntext\r\n');
ok('crlf line has no CR', crlf.li.get(0) === '# a', JSON.stringify(crlf.li.get(0)));

/* ============ 4. Async work ============ */
(async () => {
  /* chunked lex with absurdly small chunks must equal the sync lex exactly */
  const ch = await MF.lexChunked(doc, null, 3);
  eq('chunked block count', ch.blocks.length, r.blocks.length);
  eq('chunked round-trip', ch.blocks.map(b => MF.blockRaw(ch.li, b)).join(''), doc);
  ok('chunked identical partition', ch.blocks.every((b, i) =>
      b.type === r.blocks[i].type && b.start === r.blocks[i].start && b.end === r.blocks[i].end));

  /* progress callbacks must be monotonic and terminate at 1 */
  const seen = [];
  await MF.lexChunked(doc, p => seen.push(p), 2);
  ok('progress monotonic', seen.every((v, i) => i === 0 || v >= seen[i - 1]), JSON.stringify(seen.slice(0, 5)));
  eq('progress ends at 1', seen[seen.length - 1], 1);

  /* incremental re-lex of one edited block */
  const target = r.blocks.find(b => b.type === 'paragraph');
  const edited = MF.relex('Split into two.\n\nAnother block.\n', target.start);
  eq('relex split into 3 blocks', edited.length, 3);
  eq('relex round-trip', edited.map(b => b.raw).join(''), 'Split into two.\n\nAnother block.\n');
  ok('relex line continuity', edited.every((b, i) => i === 0
      ? b.start === target.start : b.start === edited[i - 1].end));

  const hm = new MF.HeightMap(0), hmBlocks = [{ id: 1 }, { id: 2 }, { id: 3 }];
  hm.rebuild(hmBlocks, (b, i) => 10 * (i + 1));
  eq('height map linear rebuild total', hm.total, 60);
  eq('height map prefix sum', hm.prefix(2), 30);
  eq('height map offset lookup', hm.indexAt(10), 1);
  hm.set(1, 25);
  eq('height map incremental update', hm.total, 65);
  hm.rebuild(hmBlocks, () => 100);
  eq('height map rebuild carries measurements', hm.total, 65);
  hm.splice(1, 1, [{ id: 10 }, { id: 11 }], (b) => b.id === 10 ? 15 : 30);
  eq('height map splice grow size', hm.size, 4);
  eq('height map splice grow total', hm.total, 10 + 15 + 30 + 30);
  eq('height map splice prefix(3)', hm.prefix(3), 55);
  hm.splice(1, 2, [{ id: 12 }], () => 20);
  eq('height map splice shrink size', hm.size, 3);
  eq('height map splice shrink total', hm.total, 60);

  // Verify 300k-block Fenwick splice stays fast (< 80ms) for 10MB+ live Enter/Backspace
  const bigHm = new MF.HeightMap(0);
  const fakeBig = Array.from({ length: 300000 }, (_, idx) => ({ id: idx + 1 }));
  bigHm.rebuild(fakeBig, () => 28);
  const spT0 = Date.now();
  bigHm.splice(150000, 1, [{ id: 900001 }, { id: 900002 }], () => 28);
  const spDt = Date.now() - spT0;
  ok('300k-block Fenwick splice < 80ms', spDt < 80, spDt + 'ms');
  eq('300k-block Fenwick splice total exact', bigHm.total, 300001 * 28);

  /* ============ 5. Inline rendering ============ */
  const I = MF.inline;
  eq('bold', I.render('**x**'), '<strong>x</strong>');
  eq('strong+em', I.render('***x***'), '<strong><em>x</em></strong>');
  eq('em', I.render('*x*'), '<em>x</em>');
  eq('intra-word underscore literal', I.render('snake_case_name'), 'snake_case_name');
  eq('an opener before space must not suppress later italics', I.render('* a *b*'), '* a <em>b</em>');
  eq('an opener before space must not suppress a later highlight', I.render('== a ==b=='), '== a <mark>b</mark>');
  eq('a guarded underscore must not hide later emphasis', I.render('_a x_y _z_'), '_a x_y <em>z</em>');
  eq('the character before a rejected closer may start a pair', I.render('_a __b_'), '_a <em>_b</em>');
  eq('a partial underscore pair leaves the other marker widths alone',
    I.render('__a ***b***'), '__a <strong><em>b</em></strong>');
  eq('a failed outer search does not suppress a nested pair',
    I.render(' _a _b ***_x_***'), ' _a _b <strong><em><em>x</em></em></strong>');
  eq('a long run of unmatched openers must leave a later valid pair intact',
    I.render(' _a'.repeat(4000)+' _zZ_Z _c_'), ' _a'.repeat(4000)+' _zZ_Z <em>c</em>');
  eq('escaped closers do not complete openers', I.render('_a\\_ '.repeat(2000)), '_a_ '.repeat(2000));
  eq('del', I.render('~~x~~'), '<del>x</del>');
  eq('mark', I.render('==x=='), '<mark>x</mark>');
  eq('code beats emphasis', I.render(BT + '*not em*' + BT), '<code class="mf-code">*not em*</code>');
  eq('escaped asterisk', I.render('\\*literal\\*'), '*literal*');
  eq('entity preserved', I.render('a &amp; b'), 'a &amp; b');
  eq('raw amp escaped', I.render('a & b'), 'a &amp; b');
  eq('link', I.render('[t](http://e.com)'),
     '<a class="mf-link" href="http://e.com" target="_blank" rel="noopener noreferrer">t</a>');
  const localLink = {live:true,baseUrl:'file:///D:/books/'};
  const relative = '[附录](./附录%20一.md)';
  const resolvedHref = 'href="file:///D:/books/附录%20一.md"';
  const liveLink = I.render(relative,localLink);
  ok('resolved target and written target are independent',
    liveLink.includes(resolvedHref) && liveLink.includes('data-mf-link-source="(./附录%20一.md)"'));
  for (const key of ['forClipboard','forExport']) {
    const html = I.render(relative,{...localLink,[key]:true});
    ok('resolved link without source metadata '+key,
      html.includes(resolvedHref) && !html.includes('data-mf-link-source'));
  }
  ok('reference links retain their own target rules',
    !I.render('[附录][a]',{...localLink,refs:{a:{url:'./附录.md'}}}).includes('data-mf-link-source'));
  for (const mode of ['forExport','forClipboard']) {
    const html=I.render('![图](<./图 册(一).png> "桥") [本地](<副册 A.md>) <img src="图 册.png">',
      {...localLink,[mode]:true});
    ok('all image and link spellings use the same folder in '+mode,
      html.includes('src="file:///D:/books/图%20册(一).png"') && html.includes('src="file:///D:/books/图%20册.png"') &&
      html.includes('href="file:///D:/books/副册%20A.md"') && !html.includes('data-mf-'),html);
  }
  ok('image is lazy', I.render('![a](p.png)').includes('loading="lazy"'), I.render('![a](p.png)'));
  ok('bare url autolinked', I.render('see https://e.com/x now').includes('href="https://e.com/x"'));
  eq('two-space hard break trims dead spaces', I.render('a  \nb'), 'a<br>b');
  eq('backslash hard break eats the backslash', I.render('a\\\nb'), 'a<br>b');
  ok('soft newline is not a break', !I.render('a\nb').includes('<br>'));
  eq('nested emphasis', I.render('**a *b* c**'), '<strong>a <em>b</em> c</strong>');

  /* security: untrusted .md must not become executable */
  ok('script escaped', !/<script/i.test(I.render('<script>alert(1)</script>')), I.render('<script>alert(1)</script>'));
  ok('onerror stripped', !/onerror/i.test(I.render('<img src=x onerror=alert(1)>')), I.render('<img src=x onerror=alert(1)>'));
  ok('js: url neutralised', !/javascript:/i.test(I.render('[x](javascript:alert(1))')));
  ok('html entity js: url neutralised', !/javascript|&#x6a;/i.test(I.render('<a href="&#x6a;avascript:alert(1)">x</a>')), I.render('<a href="&#x6a;avascript:alert(1)">x</a>'));
  ok('data:image/svg+xml neutralised', I.safeUrl('data:image/svg+xml,<svg onload=alert(1)>') === '#');
  ok('data:image/png allowed', I.safeUrl('data:image/png;base64,AAAA') !== '#');
  ok('iframe escaped', !/<iframe/i.test(I.render('<iframe src=x></iframe>')));
  ok('benign div survives', I.render('<div class="k">v</div>').includes('<div class="k">'));
  ok('baseUrl resolves relative img',
     I.render('![a](img/p.png)', { baseUrl: 'file:///D:/docs/' }).includes('file:///D:/docs/img/p.png'));

  /* ============ Reference definitions and inline references ============ */
  const dataPayload = 'ABCD'.repeat(550);
  const dataImage = 'data:IMAGE/PNG;base64,' + dataPayload;
  const referenceSource = [
    'Read [**the *guide* here**][ Read \t ME ] ![][SNAP] [Read   ME][] ![snap] [Read ME].',
    '   [Read \t Me]: <./guide> "A \\"title\\""  ',
    '[snap]: \t',
    "  <" + dataImage + "> 'Image title'",
    '[read me]: /duplicate (Later)',
    'After [^n].',
    '[^n]: ./footnote.md',
    '[__proto__]: //example.test/a',
    '[constructor]: #mark',
    ''
  ].join('\r\n');
  const refDoc = MF.lex(referenceSource);
  const refBlocks = refDoc.blocks.filter(b => b.type === 'refdef');
  const refDefs = MF.collectRefDefs(refDoc.li, refDoc.blocks);
  const refOpts = { refs: refDefs, baseUrl: 'file:///D:/docs/' };
  for (const [raw,label] of [
    ['[轻舟][ Read \t ME ]','轻舟'],['[a\\]b][read me]','a]b'],['[**轻舟**][read me]','轻舟'],
    ['[Read ME][]','Read ME'],['[Read ME]','Read ME'],['[a][missing]','[a][missing]']
  ]) {
    const map = MF.inlinePositions(raw,refOpts);
    eq('visible label length '+raw,map.length,label.length);
    for (let i=0;i<=raw.length;i++) {
      const p=map.toVisible(i);
      if (p) eq('reference position '+raw+'@'+i,map.toSource(p.offset,p),i);
    }
  }
  const fullRef=MF.inlinePositions('[轻舟][ Read \t ME ]',refOpts);
  eq('a definition key has no cursor position in the label',fullRef.toVisible(6),null);
  eq('bold inside a reference leaves spelling and spaces in the key intact',
    fullRef.style('bold',0,2).build(false),'[**轻舟**][ Read \t ME ]');
  const shortcuts={refs:{'轻舟':{url:'a'},'**轻舟**':{url:'b'}}};
  for (const raw of ['[轻舟]','[轻舟][]']) {
    const result=MF.inlinePositions(raw,shortcuts).style('bold',0,2).build(false);
    eq('formatting cannot repoint a shortcut to another definition '+raw,result,'**'+raw+'**');
  }
  const [refGuide, refImage, refDuplicate] = refBlocks;
  eq('reference definition block partition', refDoc.blocks.map(b => b.type).join(' '),
    'paragraph refdef refdef refdef paragraph footnote refdef refdef blank');
  eq('reference blocks preserve CRLF before caching', refDoc.blocks.map(b => MF.blockText(refDoc.li, b)).join(''), referenceSource);
  eq('reference blocks preserve CRLF after raw materialization', refDoc.blocks.map(b => MF.blockRaw(refDoc.li, b)).join(''), referenceSource);
  eq('reference definition keeps exact label', refGuide.label, 'Read \t Me');
  eq('reference definition normalizes its key', refGuide.labelKey, 'read me');
  eq('angle destination need not look like a bare URL', refGuide.url, './guide');
  eq('escaped quotes inside title', refGuide.title, 'A "title"');
  eq('parenthesized title', refDuplicate.title, 'Later');
  eq('single-quoted title', refImage.title, 'Image title');
  eq('two-line definition spans both lines', refImage.end - refImage.start, 2);
  ok('data image metadata', refImage.isDataUri && refImage.isDataImg &&
    refImage.mime === 'PNG' && refImage.dataBytes === Math.round(dataPayload.length * 3 / 4));
  ok('normal link has no data metadata', !refGuide.isDataUri && !refGuide.isDataImg &&
    refGuide.mime === '' && refGuide.dataBytes === 0);
  eq('label normalization collapses whitespace', MF.normalizeRefLabel('  Two \t\n Words '), 'two words');
  eq('definition map has no prototype', Object.getPrototypeOf(refDefs), null);
  eq('first reference definition wins', refDefs['read me'].url, refGuide.url);
  eq('prototype names can be valid reference labels', refDefs.__proto__.url, '//example.test/a');
  eq('constructor reference resolves through own key', refDefs.constructor.url, '#mark');
  eq('footnote definitions do not enter the map', refDefs['^n'], undefined);
  const twoLineRaw = MF.blockRaw(refDoc.li, refImage);
  const relexedRef = MF.relex(twoLineRaw, 10)[0];
  eq('two-line relex keeps source bytes', relexedRef.raw, twoLineRaw);
  eq('two-line relex keeps the end line', relexedRef.end, 12);
  const chunkedRefs = await MF.lexChunked(referenceSource, null, 1);
  eq('chunked reference lex keeps block boundaries', chunkedRefs.blocks.map(b => b.type + ':' + b.end).join(' '),
    refDoc.blocks.map(b => b.type + ':' + b.end).join(' '));

  for (const bad of [
    '[x]: photo.png trailing words',
    '[x]: photo.png "title" extra',
    '[x]: photo.png "unterminated',
    '[x]: photo.png (unterminated',
    '[x]: <photo.png>"no separating space"',
    '[x]: <photo<name.png>',
    '[x]: <photo\nname.png>',
    '[x]: not-a-path',
    '[x]:\n\n./too-far',
    '[x]:\n[y]: /next',
    '    [x]: /code',
    '\t[x]: /code',
    '[ ]: /blank-label',
    '[' + 'x'.repeat(510) + ']: /past-lookahead'
  ]) {
    ok('malformed definition stays in existing block grammar: ' + bad.slice(0, 65),
      !MF.lex(bad).blocks.some(b => b.type === 'refdef' && b.start === 0));
  }
  eq('definition marker ending at character 512 is accepted',
    MF.lex('[' + 'x'.repeat(509) + ']: /path').blocks[0].type, 'refdef');
  eq('angle URL permits an extensionless destination', MF.lex('[x]: <name>').blocks[0].url, 'name');
  eq('Windows-style relative path is recognized', MF.lex('[x]: assets\\icon').blocks[0].url, 'assets\\icon');
  eq('malformed definition does not interrupt a paragraph',
    MF.lex('before\n[x]: /path "title" extra\nafter').blocks.length, 1);
  for (const preceding of ['> quote', '- list item', '| h |\n|---|\n| cell |']) {
    eq('definition interrupts unindented continuation after ' + preceding.split('\n')[0],
      MF.lex(preceding + '\n[x]: /path').blocks[1].type, 'refdef');
  }
  eq('fenced code does not contribute definitions',
    Object.keys(MF.collectRefDefs(null, MF.lex(F + '\n[x]: /path\n' + F).blocks)).length, 0);

  const referenceHtml = MF.renderBlock(refDoc.li, refDoc.blocks[0], refOpts);
  ok('full reference preserves exact label and renders nested formatting',
    referenceHtml.includes('href="file:///D:/docs/guide"') &&
    referenceHtml.includes('title="A &quot;title&quot;" data-mf-ref=" Read \t ME " data-mf-ref-style="full"') &&
    referenceHtml.includes('<strong>the <em>guide</em> here</strong>'), referenceHtml.slice(0, 185));
  ok('full reference image keeps empty alt and optional title',
    referenceHtml.includes('alt="" title="Image title" data-mf-ref="SNAP" data-mf-ref-style="full"'));
  ok('collapsed and shortcut references preserve source styles',
    referenceHtml.includes('data-mf-ref="Read   ME" data-mf-ref-style="collapsed"') &&
    referenceHtml.includes('data-mf-ref="Read ME" data-mf-ref-style="shortcut"') &&
    I.render('![snap][]', refOpts).includes('data-mf-ref="snap" data-mf-ref-style="collapsed"'));
  ok('both referenced data images load without lazy loading', !referenceHtml.includes('loading='));
  ok('inline data image loads without lazy loading',
    I.render('![alt](' + dataImage + ')').startsWith('<img class="mf-img" src="data:'));
  ok('ordinary referenced image uses lazy and async',
    I.render('![alt][Read ME]', refOpts).includes('loading="lazy" decoding="async"'));
  ok('inline image and link take precedence over shortcut references',
    I.render('![snap](other.png) [snap](another.md)', refOpts).includes('href="file:///D:/docs/another.md"') &&
    !I.render('![snap](other.png) [snap](another.md)', refOpts).includes('data-mf-ref='));
  ok('footnote references still render as footnotes', I.render('[^n]', refOpts).includes('class="mf-fnref"'));
  for (const literal of ['[Read ME][missing]', '![Read ME][missing]', '[unknown][^n]', '![unknown][]', '[unknown]']) {
    eq('unresolved reference stays literal: ' + literal, I.render(literal, refOpts), literal);
  }
  for (const token of ['[水][舟]','![水][]','[水\\]尺][舟]']) {
    ok('literal pair keeps source punctuation in the live editor '+token,
      I.isReferencePair(token) && I.render(token,{live:true}).includes('data-mf-ref-literal'));
    for (const mode of ['forExport','forClipboard','forPlainText']) {
      eq('unresolved reference is literal for '+mode,I.render(token,{live:true,[mode]:true}),token);
    }
  }
  ok('a shortcut, extra prose and ordinary Markdown links are not deferred pairs',
    ['[水]','岸[水][舟]','[水][舟]岸','[水](a)'].every(s=>!I.isReferencePair(s)));
  eq('unresolved reference suppresses formatting inside its bracket pairs',
    I.render('[*unknown*][**missing**]', refOpts), '[*unknown*][**missing**]');
  eq('inherited names in a caller map do not resolve', I.render('[toString]', { refs: {} }), '[toString]');
  eq('data-looking angle text stays literal',
    I.render('<data:image/png;base64,AAAA>'), '&lt;data:image/png;base64,AAAA&gt;');
  for (const mime of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'x-icon', 'vnd.microsoft.icon', 'tif', 'tiff']) {
    const url = 'data:image/' + mime + ';base64,AAAA';
    ok('raster MIME accepted consistently: ' + mime,
      I.safeUrl(url) === url && I.sanitizeAttrs('<img src="' + url + '">').includes(url) &&
      MF.lex('[x]: ' + url).blocks[0].isDataImg);
  }
  const nonBase64Image = 'data:image/png,%00';
  const nonBase64Def = MF.lex('[encoded]: ' + nonBase64Image).blocks[0];
  ok('only Base64 images get Base64 metadata', nonBase64Def.isDataUri && !nonBase64Def.isDataImg &&
    nonBase64Def.dataBytes === 0 && I.safeUrl(nonBase64Image) === nonBase64Image);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 8"><title>渡口</title>'+
    '<path d="M2 2h10v4H2z"/></svg>');
  for (const head of ['data:image/svg+xml;base64,','DATA:IMAGE/SVG+XML;charset=UTF-8;BASE64,']) {
    const url = head+svg.toString('base64');
    const raw = '[舟]:\r\n  <'+url+'>  "渡口"';
    const {li,blocks} = MF.lex(raw), def = blocks[0];
    const opts = {live:true,refs:MF.collectRefDefs(li,blocks),baseUrl:'file:///D:/notes/'};
    ok('Base64 SVG metadata measures the original bytes '+head,
      MF.imageFormats.isSvgData(url) && def.isDataImg && def.mime === 'SVG' && def.dataBytes === svg.length &&
      def.url === url && MF.blockText(li,def) === raw);
    const card = MF.renderBlock(li,def,opts);
    ok('SVG uses the same folded image definition and full-source editor '+head,
      card.includes('SVG · '+svg.length+' B') && card.includes('data-refdef-edit="1"') &&
      card.split('src="'+url+'"').length === 3 && !card.includes('<svg'));
    for (const token of ['![渡口](<'+url+'> "原图")','![渡口][舟]','![舟][]','![舟]']) {
      for (const surface of ['live','forExport','forClipboard']) {
        const rendered = I.render(token,{...opts,[surface]:true});
        ok('SVG stays an image on '+surface+' '+token.slice(0,9),
          rendered.startsWith('<img ') && rendered.includes('src="'+url+'"') &&
          !rendered.includes('<svg') && (surface==='live' || !rendered.includes('data-mf-')));
      }
    }
    const blocked = I.render('[正文]('+url+') [舟][] [标题][舟]',opts);
    ok('SVG source survives as text without turning into a navigable URL '+head,
      I.safeUrl(url) === '#' && I.resolveUrl(url,opts) === '#' &&
      !blocked.includes('href="'+url) && blocked.split('href="#"').length === 4 &&
      blocked.includes('data-mf-link-source="('+url+')"') && I.render('<'+url+'>') === '&lt;'+url+'&gt;');
    for (const attr of ['href','src','poster','xlink:href']) {
      eq('raw HTML does not inherit the image exception '+attr,
        I.sanitizeAttrs('<img '+attr+'="'+url+'">',opts),'<img '+attr+'="#">');
    }
    const paste = {fromClipboard:true};
    eq('clipboard conversion keeps the image without handlers',
      MF.sanitizeFragment('<img onload="void 0" src="'+url+'">',paste),'<img src="'+url+'">');
    eq('clipboard conversion never grants a link the same permission',
      MF.sanitizeFragment('<a href="'+url+'">图</a>',paste),'<a href="#">图</a>');
    eq('other clipboard sources stay restricted',
      MF.sanitizeFragment('<video src="'+url+'">',paste),'<video src="#">');
    const set = '<source srcset="'+url+' 1x, pic.svg 2x">';
    eq('raw srcset keeps its own allow-list',I.sanitizeAttrs(set,{forExport:true}),
      '<source srcset="# 1x, pic.svg 2x">');
  }
  eq('Base64 padding is excluded from the displayed size',MF.imageFormats.base64Info('data:image/png;base64,YQ==').dataBytes,1);
  eq('local SVG files are still ordinary relative images',
    I.resolveUrl('./图/渡口.svg',{baseUrl:'file:///D:/notes/'},true),'file:///D:/notes/图/渡口.svg');
  for (const url of ['javascript:alert(1)', 'vbscript:alert(1)', 'data:image/svg+xml,%3Csvg/%3E',
    'data:image/svg+xml;base64,','data:image/svg+xml;base64,A','data:image/svg+xml;base64,AAAA===',
    'data:image/svg+xml;base64,AA=A','data:image/svg+xml;base64,AA$A','data:image/svg+xml;base64,AAAA#x',
    'data:image/svg+xml;base64;foo,AAAA','data:image/svg+xml-extra;base64,AAAA','data:image/svg;base64,AAAA',
    'data:image/png-extra;base64,AAAA', 'data:text/html;base64,AAAA']) {
    const badDoc = MF.lex('[unsafe]: ' + url);
    const badDef = badDoc.blocks[0];
    const badOpts = { refs: MF.collectRefDefs(badDoc.li, badDoc.blocks) };
    ok('unsafe definition destination is neutralized: ' + url,
      !badDef.isDataImg && I.safeUrl(url) === '#' && I.sanitizeAttrs('<img src="' + url + '">') === '<img src="#">' &&
      I.render('[x][unsafe] ![x][unsafe]', badOpts).includes('href="#"') &&
      I.render('![x][unsafe]', badOpts).includes('src="#"') &&
      MF.renderBlock(badDoc.li, badDef, {}).includes('href="#"'));
  }
  eq('named character references cannot hide an unsafe scheme',
    I.sanitizeAttrs('<a href="java&Tab;script&colon;alert(1)">'), '<a href="#">');

  const dataCard = MF.renderBlock(refDoc.li, refImage, refOpts);
  ok('data definition is collapsed by default and includes media chip, editable syntax delimiters, toggle, and preview',
    /^<div class="mf-refdef mf-refdef-data"[^>]*><div class="mf-refdef-chip" /.test(dataCard) &&
    !dataCard.includes('mf-refdef-expanded') &&
    dataCard.includes('class="mf-refdef-thumb"') &&
    dataCard.includes('class="mf-refdef-syntax"') &&
    dataCard.includes('class="mf-refdef-delim mf-refdef-delim-open">[</span>') &&
    dataCard.includes('class="mf-refdef-label-body">snap</span>') &&
    dataCard.includes('class="mf-refdef-toggle"') &&
    dataCard.includes('class="mf-refdef-body"') && dataCard.includes('class="mf-refdef-preview"'));
  ok('data definition shows concise metadata and rounded size without noisy Base64 summary snippet',
    dataCard.includes('<span class="mf-refdef-bracket">[</span>snap<span class="mf-refdef-bracket">]</span>') &&
    dataCard.includes('class="mf-refdef-meta">PNG · 1.6 KB</span>') &&
    !dataCard.includes('mf-refdef-snippet'));
  const parsedParts = MF.parseRefDefParts('[snap]: <' + dataImage + '> "title"');
  ok('parseRefDefParts parses exact delimiters, label, url, angle brackets and title losslessly',
    parsedParts && parsedParts.open === '[' && parsedParts.label === 'snap' &&
    parsedParts.sep === ']: <' && parsedParts.url === dataImage &&
    parsedParts.close === '>' && parsedParts.titleOpen === '"' && parsedParts.title === 'title' &&
    parsedParts.titleClose === '"');
  eq('reference definitions keep a distinguishing suffix',MF.foldImageUrl(dataImage,true),
    dataImage.slice(0,34)+'…'+dataImage.slice(-8));
  eq('inline image fields show only the prefix',MF.foldImageUrl(dataImage),dataImage.slice(0,32)+'…');
  for (const url of [dataImage.slice(0,96),dataImage+'…','https://example.org/'+'a'.repeat(120)]) {
    ok('never project short or non-image URLs or a literal ellipsis',
      MF.foldImageUrl(url) === url && MF.foldImageUrl(url,true) === url);
  }
  eq('data definition code preview is bounded',
    /class="mf-refdef-code">([\s\S]*?)<\/pre>/.exec(dataCard)?.[1], MF.escapeHtml(twoLineRaw.slice(0, 600)));
  ok('truncated data definition shows concise truncation notice and full-source edit action',
    dataCard.includes('仅显示源码前 600 字符') && dataCard.includes('data-refdef-edit="1">编辑完整源码'));
  const smallImage = MF.lex('[icon]: data:image/x-icon;base64,AAAA');
  const smallCard = MF.renderBlock(smallImage.li, smallImage.blocks[0], {});
  ok('short definition shows bytes and the entire source without caching raw',
    smallCard.includes('ICO · 3 B') && smallCard.includes(MF.escapeHtml(smallImage.li.text) + '</pre>') &&
    !smallCard.includes('mf-refdef-truncated') && smallImage.blocks[0].raw === null);
  ok('large definition formats size in megabytes',
    MF.renderBlock(smallImage.li, { ...smallImage.blocks[0], dataBytes: 1572864 }, {}).includes('1.5 MB'));
  ok('normal definition shows a safe link and its title',
    /class="mf-refdef mf-refdef-link"[\s\S]*class="mf-link mf-refdef-url" href="file:\/\/\/D:\/docs\/guide"[\s\S]*A &quot;title&quot;/.test(
      MF.renderBlock(refDoc.li, refGuide, refOpts)));
  for (const block of [refImage, refGuide]) {
    eq('definitions are hidden in export: ' + block.label, MF.renderBlock(refDoc.li, block, { forExport: true }), '');
    eq('definitions are hidden in HTML clipboard: ' + block.label, MF.renderBlock(refDoc.li, block, clipOpts), '');
    eq('definitions are empty in plain text: ' + block.label, MF.blockToPlainText(refDoc.li, block, refOpts), '');
  }
  eq('inline references expose only visible text and alt on clipboard',
    MF.blockToPlainText(refDoc.li, refDoc.blocks[0], refOpts), 'Read the guide here  Read   ME snap Read ME.');
  const referenceClip = MF.renderBlock(refDoc.li, refDoc.blocks[0], { ...refOpts, forClipboard: true });
  ok('clipboard HTML resolves reference images without editor metadata',
    referenceClip.includes(dataImage) && !referenceClip.includes('data-mf-ref'));
  const exportedRefs = MF.renderDocument(refDoc.li, refDoc.blocks);
  ok('document export collects references and hides definition cards by default',
    exportedRefs.includes('src="' + dataImage + '"') && exportedRefs.includes('href="./guide"') &&
    !exportedRefs.includes('mf-refdef') && !exportedRefs.includes('/duplicate'));
  ok('renderDocument honors an explicit reference map and live-view flag',
    MF.renderDocument(refDoc.li, refDoc.blocks, { refs: {}, forExport: false }).includes('mf-refdef-data') &&
    MF.renderDocument(refDoc.li, refDoc.blocks, { refs: {} }).includes('![][SNAP]'));

  /* ============ 6. Highlighter ============ */
  const H = MF.highlight;
  ok('js keyword', H('const a = 1;', 'js').includes('t-k'));
  ok('js string', H('var s = "x";', 'js').includes('t-s'));
  ok('js comment', H('// hi\nvar a;', 'js').includes('t-c'));
  ok('js number', H('let n = 42;', 'js').includes('t-n'));
  ok('python decorator', H('@app.route\ndef f(): pass', 'python').includes('t-d'));
  ok('python triple string', H('x = """a\nb"""', 'python').includes('t-s'));
  ok('json key vs value', H('{"k": "v"}', 'json').includes('t-a') && H('{"k": "v"}', 'json').includes('t-s'));
  ok('bash variable', H('echo $HOME', 'bash').includes('t-v'));
  ok('yaml anchored key', H('name: v\nlist:\n  - a', 'yaml').includes('t-a'));
  ok('diff add/remove', H('+added\n-removed', 'diff').includes('t-k') && H('+added\n-removed', 'diff').includes('t-d'));
  ok('md heading', H('# Title\ntext', 'markdown').includes('t-h'));
  ok('html escaped inside code', H('<b>x</b>', 'html').includes('&lt;'));
  eq('plaintext never coloured', H('const x = 1;', 'text'), 'const x = 1;');
  ok('unknown lang falls back', H('if (x) return 1;', 'cobol').includes('t-k'));
  eq('oversize code skips highlighting', H('a'.repeat(200001), 'js'), 'a'.repeat(200001));
  const largeSourcePayload = 'A1b2'.repeat(50000);
  const sourceDataRow = MF.highlightSource('[image]: <data:image/png;base64,' + largeSourcePayload + '>');
  ok('large Base64 source keeps the definition label and one escaped payload span',
    sourceDataRow.includes('<span class="cm-def">[image]:</span>') &&
    sourceDataRow.endsWith('<span class="cm-string">' + largeSourcePayload + '&gt;</span>'));
  ok('highlight output is well-formed spans',
     (H('const a = "x"; // c', 'js').match(/<span/g) || []).length ===
     (H('const a = "x"; // c', 'js').match(/<\/span>/g) || []).length);

  /* ============ 7. Word counting incl. CJK ============ */
  eq('cjk + latin words', MF.countWords('你好世界 hello world'), 6);
  eq('empty word count', MF.countWords(''), 0);
  eq('a CJK run separates Latin words without spaces', MF.countWords("l'été漢字a_b-c"), 4);
  eq('kana and Hangul runs count individual letters', MF.countWords('小舟かなカナ한글'), 8);
  eq('long paragraphs keep both Latin edges', MF.countWords('A'+'渡'.repeat(100000)+'B'), 100002);

  /* ============ 7b. Block rendering (DOM-free) ============ */
  const R = (src, opts) => {
    const r2 = MF.lex(src, opts);
    return r2.blocks.filter(b => b.type !== 'blank')
      .map(b => MF.renderBlock(r2.li, b, opts || {}, 0)).join('');
  };

  ok('heading renders h1', R('# Title').includes('<h1 class="mf-h mf-h1"'), R('# Title'));
  ok('heading carries an anchor id', /id="h-\d+"/.test(R('# Title')), R('# Title'));
  eq('setext === renders h1', (R('Title\n=====').match(/<h1/g) || []).length, 1);
  eq('setext --- renders h2', (R('Title\n-----').match(/<h2/g) || []).length, 1);
  ok('paragraph inline applied', R('a **b** c').includes('<p class="mf-p">a <strong>b</strong> c</p>'), R('a **b** c'));

  const codeHtml = R(F + 'python\ndef f():\n    return 1\n' + F);
  ok('code wrapped in pre', codeHtml.includes('<pre class="mf-pre') && codeHtml.includes('<code>'), codeHtml);
  ok('code lang labelled', codeHtml.includes('>python<'), codeHtml);
  ok('code highlighted', codeHtml.includes('t-k'), codeHtml);
  ok('code has copy button', codeHtml.includes('data-copy="1"'));
  ok('code fence stripped', !codeHtml.includes(F), codeHtml);

  ok('indented code renders', R('    let x = 1;\n').includes('<pre class="mf-pre'));

  const tbl = R('| a | b |\n|:--|--:|\n| 1 | 2 |\n');
  ok('table element', tbl.includes('<table class="mf-table">'), tbl);
  ok('table header cells', (tbl.match(/<th[ >]/g) || []).length === 2, (tbl.match(/<th[ >]/g) || []).length);
  ok('table body cells', (tbl.match(/<td/g) || []).length === 2, tbl);
  ok('table alignment left', tbl.includes('text-align:left'), tbl);
  ok('table alignment right', tbl.includes('text-align:right'), tbl);
  ok('table horizontally scrollable', tbl.includes('mf-table-wrap'));

  ok('quote wraps paragraph', R('> hello\n').includes('<blockquote class="mf-quote"><p class="mf-p">hello</p></blockquote>'),
     R('> hello\n'));
  ok('nested quote', (R('> a\n> > b\n').match(/<blockquote/g) || []).length === 2);

  const nested = R('- a\n  - b\n    - c\n');
  eq('three list nesting levels', (nested.match(/<ul/g) || []).length, 3);

  const tasks = R('- [ ] open\n- [x] done\n');
  eq('two task checkboxes', (tasks.match(/class="mf-task"/g) || []).length, 2);
  eq('one checked', (tasks.match(/checked/g) || []).length, 1);
  const labels = [];
  const named = R('> - [x] **核对** [书名](a.md)[^一]\n',{onFootnoteRef:id => labels.push(id)});
  ok('task names use their prose without a task marker or a URL',named.includes('aria-label="核对 书名一"'),named);
  eq('computing the task name does not announce its footnote twice',labels.join(','),'一');
  const originalTask = MF.lex('# 标题\n\n- [ ] \n');
  const originalTaskBlock = originalTask.blocks.find(b => b.type === 'list');
  const editedTask = MF.relex('- [x] \n', originalTaskBlock.start)[0];
  const editedTaskItem = editedTask.items[editedTask.items.length - 1];
  ok('relex shifts list item ranges with the block', editedTaskItem.start === originalTaskBlock.start && editedTaskItem.end === originalTaskBlock.start + 1, JSON.stringify(editedTask.items));
  const editedTaskHtml = MF.renderBlock(originalTask.li, editedTask, {}, 0);
  ok('edited empty task renders from new raw and stays checked', editedTaskHtml.includes('mf-task') && editedTaskHtml.includes('checked'), editedTaskHtml);
  const originalList = MF.lex('# 标题\n\n- old\n');
  const originalListBlock = originalList.blocks.find(b => b.type === 'list');
  const editedList = MF.relex('- new\n', originalListBlock.start)[0];
  const editedListHtml = MF.renderBlock(originalList.li, editedList, {}, 0);
  ok('edited list content does not read stale original lines', editedListHtml.includes('new') && !editedListHtml.includes('old'), editedListHtml);

  const ol = R('3. three\n4. four\n');
  ok('ordered list is ol', ol.includes('<ol'), ol);
  ok('ol start preserved', ol.includes('start="3"'), ol);

  eq('hr renders', R('---\n').trim(), '<hr class="mf-hr">');
  ok('frontmatter collapses', R('---\ntitle: x\n---\n').includes('<details class="mf-frontmatter">'));
  ok('math block', R('$$\nx^2\n$$\n').includes('mf-math-block') && R('$$\nx^2\n$$\n').includes('data-mf-tex="x^2"'));
  ok('footnote definition renders anchor and backlink', R('[^1]: 注释内容\n').includes('id="fn-1"') && R('[^1]: 注释内容\n').includes('mf-fn-back'));

  /* raw html block is sanitised */
  const rawHtml = R('<div onclick="x()">hi</div>\n');
  ok('benign html kept', rawHtml.includes('<div'), rawHtml);
  ok('html onclick stripped', !/onclick/i.test(rawHtml), rawHtml);
  const entityJsHtml = R('<a href="&#106;avascript:alert(1)">click</a>\n');
  ok('html block entity js: neutralised', !/&#106;|javascript/i.test(entityJsHtml), entityJsHtml);
  const scriptHtml = R('<script>alert(1)</script>\n');
  ok('script block escaped', !/<script/i.test(scriptHtml), scriptHtml);

  /* relative images resolve against the document folder */
  ok('render honours baseUrl', R('![a](img/p.png)\n', { baseUrl: 'file:///D:/docs/' }).includes('file:///D:/docs/img/p.png'));

  /* list item continuation lines are dedented, not swallowed as code */
  const cont = R('- first line\n  second line\n');
  ok('lazy continuation stays in the item', cont.includes('first line\nsecond line') || cont.includes('first line second line') ||
     (cont.includes('first line') && cont.includes('second line') && !cont.includes('<pre')), cont);

  /* dedent unit behaviour */
  eq('dedent spaces', MF.dedent('    abc', 4), 'abc');
  eq('dedent partial', MF.dedent('    abc', 2), '  abc');
  eq('dedent tab stop', MF.dedent('\tabc', 4), 'abc');
  eq('dedent stops at text', MF.dedent('  a  b', 4), 'a  b');
  eq('dedent no-op', MF.dedent('abc', 4), 'abc');

  /* whole-document render for export */
  const full = MF.renderDocument(r.li, r.blocks, {});
  ok('renderDocument produces markup', full.length > 100 && full.includes('<h1'), full.slice(0, 80));

  /* ============ 7c. Extension gating: GFM off => CommonMark ============ */
  const CM = { tables: false, tasks: false, strike: false, autolink: false, mark: false, footnotes: false, math: false };
  const Ropt = (src, o) => { const r3 = MF.lex(src, o); return r3.blocks.filter(b => b.type !== 'blank').map(b => MF.renderBlock(r3.li, b, o, 0)).join(''); };
  const tblSrc = '| a | b |\n|---|---|\n| 1 | 2 |\n';
  ok('gfm off: table becomes paragraph', !/<table/.test(Ropt(tblSrc, CM)), Ropt(tblSrc, CM));
  ok('gfm on: table renders', /<table/.test(Ropt(tblSrc, {})));
  ok('gfm off: no task checkbox', !/mf-task/.test(Ropt('- [ ] x\n', CM)));
  ok('gfm off: task text literal', Ropt('- [ ] x\n', CM).includes('[ ] x'));
  ok('gfm on: task checkbox', /mf-task/.test(Ropt('- [ ] x\n', {})));
  eq('gfm off: strikethrough literal', MF.inline.render('~~x~~', CM), '~~x~~');
  eq('gfm on: strikethrough', MF.inline.render('~~x~~', {}), '<del>x</del>');
  ok('gfm off: bare url not linked', !/<a /.test(MF.inline.render('see https://e.com now', CM)));
  ok('gfm on: bare url linked', /<a /.test(MF.inline.render('see https://e.com now', {})));
  ok('commonmark <autolink> still works with gfm off', MF.inline.render('<https://e.com>', CM).includes('<a '));
  eq('mark off literal', MF.inline.render('==x==', CM), '==x==');
  eq('mark on', MF.inline.render('==x==', {}), '<mark>x</mark>');
  ok('footnotes off literal', !/mf-fnref/.test(MF.inline.render('[^1]', CM)));
  ok('math off inline literal', !/mf-math/.test(MF.inline.render('$x$', CM)));
  ok('math off block literal', !/mf-math-block/.test(Ropt('$$\nx\n$$\n', CM)));
  /* CommonMark core must stay correct with every extension disabled */
  ok('cm heading', Ropt('# T\n', CM).includes('<h1'));
  ok('cm emphasis+strong', Ropt('*e* **s**\n', CM).includes('<em>e</em>') && Ropt('*e* **s**\n', CM).includes('<strong>s</strong>'));
  ok('cm code fence', Ropt(F + 'js\nconst a=1;\n' + F + '\n', CM).includes('<pre'));
  ok('cm indented code', Ropt('    code\n', CM).includes('<pre'));
  ok('cm list', Ropt('- a\n- b\n', CM).includes('<ul'));
  ok('cm ordered list', Ropt('1. a\n2. b\n', CM).includes('<ol'));
  ok('cm quote', Ropt('> q\n', CM).includes('<blockquote'));
  ok('cm link', Ropt('[t](https://e.com)\n', CM).includes('<a '));
  ok('cm image', Ropt('![a](p.png)\n', CM).includes('<img'));
  ok('cm hr', Ropt('---\n', CM).includes('<hr'));
  ok('cm setext', Ropt('T\n===\n', CM).includes('<h1'));
  ok('cm hard break', Ropt('a  \nb\n', CM).includes('<br>'));

  ok('tables flag off', !/<table/.test(Ropt(tblSrc, { tables: false })));
  ok('tasks flag off', !/mf-task/.test(Ropt('- [ ] x\n', { tasks: false })));
  eq('strike flag off', MF.inline.render('~~x~~', { strike: false }), '~~x~~');
  ok('autolink flag off', !/<a /.test(MF.inline.render('see https://e.com now', { autolink: false })));
  ok('frontmatter off shows raw', Ropt('---\ntitle: x\n---\n', { frontmatter: false }).includes('mf-frontmatter-raw'));
  ok('frontmatter on collapses', Ropt('---\ntitle: x\n---\n', {}).includes('<details'));
  ok('html off escapes block', !/<div/.test(Ropt('<div>hi</div>\n', { html: false })));
  ok('html off escapes inline', !/<div/.test(MF.inline.render('<div>hi</div>', { html: false })));
  ok('html on renders block', Ropt('<div>hi</div>\n', {}).includes('<div'));

  /* GFM structure, nested source mapping, and independent inline switches. */
  const gfmTable = [
    '**左** | *中* | [右](https://e.com)',
    ':--- | :---: | ---:',
    'a\\|b | ' + BT + 'c\\|d' + BT + ' | [^注] | 丢弃',
    '短行', '2. 表格外有序列表', '> 表格外引用', ''
  ].join('\n');
  const tableDoc = MF.lex(gfmTable);
  const tableHtml = R(gfmTable);
  eq('GFM table stops at a list and quote', tableDoc.blocks.map(b => b.type).join(' '), 'table list quote blank');
  eq('GFM table cell padding and truncation', (tableHtml.match(/<td[ >]/g) || []).length, 6);
  ok('GFM table aligns and renders escaped pipes and inline syntax',
    /<strong>左<\/strong>/.test(tableHtml) && /<em>中<\/em>/.test(tableHtml) &&
    ['text-align:left', 'text-align:center', 'text-align:right', '>a|b</td>', '>c|d</code>', '>短行</td>',
      'href="https://e.com"', 'mf-fnref'].every(s => tableHtml.includes(s)) && !tableHtml.includes('丢弃'), tableHtml);
  eq('GFM table Markdown source survives render', tableDoc.blocks.map(b => MF.blockText(tableDoc.li, b)).join(''), gfmTable);
  eq('GFM table plain copy uses header width',
    MF.blockToPlainText(tableDoc.li, tableDoc.blocks[0], {}), '左\t中\t右\na|b\tc|d\t注\n短行\t\t');
  eq('aligned single-column table can omit both outer pipes',
    MF.lex('head\n:---:\nbody').blocks[0].type, 'table');
  eq('GFM rejects mismatched header and delimiter cell counts', MF.lex('a | b\n| --- |\nvalue').blocks[0].type, 'paragraph');
  eq('table off restores a Setext heading and following paragraph', MF.lex('| x |\n---\nrest\n', { tables: false })
    .blocks.filter(b => b.type !== 'blank').map(b => b.type).join(' '), 'heading paragraph');
  ok('table off applies to nested quote parsing', !R('> a | b\n> --- | ---\n> c | d', { tables: false }).includes('<table'));

  const notes = [
    '正文[^多段]。', '', '[^多段]: 第一段', '懒续行', '', '    第二段', '',
    '    - 无序', '      1. 嵌套有序', '', '    > 引用', '',
    '        缩进代码', '', '\t' + F, '\t围栏代码', '\t' + F, '', '顶格结束',
    '[^一]: 单行', '[^二]: 相邻', ''
  ].join('\r\n');
  const noteDoc = MF.lex(notes);
  const note = noteDoc.blocks.find(b => b.footnoteId === '多段');
  const noteHtml = MF.renderBlock(noteDoc.li, note, {}, 0);
  ok('multiblock footnotes recurse with lazy text, Tab, lists, quote and both code forms',
    ['懒续行', '第二段</p>', '<ul', '<ol', '<blockquote', '缩进代码</code>', '围栏代码</code>']
      .every(s => noteHtml.includes(s)) && (noteHtml.match(/<pre/g) || []).length === 2 &&
      !MF.blockText(noteDoc.li, note).includes('顶格结束'), noteHtml);
  eq('multiblock footnote preserves every CRLF and terminal boundary',
    noteDoc.blocks.map(b => MF.blockText(noteDoc.li, b)).join(''), notes);
  eq('adjacent footnotes remain separate', noteDoc.blocks.filter(b => b.type === 'footnote').map(b => b.footnoteId).join(' '), '多段 一 二');
  const notesOff = MF.lex(notes, { footnotes: false });
  ok('footnotes off leaves literal definition and independent indented code',
    notesOff.blocks.some(b => b.type === 'code') && !notesOff.blocks.some(b => b.type === 'footnote') &&
    R(notes, { footnotes: false }).includes('[^多段]: 第一段'));
  const fnLink = '[^link]: https://e.com';
  eq('footnote-like label can be a CommonMark reference with footnotes off',
    MF.lex(fnLink, { footnotes: false }).blocks[0].type, 'refdef');
  eq('unindented line cannot become a lazy continuation inside a footnote code fence',
    MF.lex('[^f]: 首段\n\n    ~~~\n    代码\n\n    仍是代码\n顶格\n').blocks[1].type, 'paragraph');
  const noteExport = MF.renderDocument(noteDoc.li, noteDoc.blocks, {});
  ok('footnote export emits nested structure without editing metadata', /id="fn-多段"/.test(noteExport) &&
    /<blockquote/.test(noteExport) && !/mf-fn-label|data-mf-fn-part|data-mf-fn-source/.test(noteExport));

  const tasksSrc = ['[^n]: 正文 [x] 假', '', '    > - [x]abc', '    > - [x]', '    > - 内容 [x] 假',
    '    > - ' + BT + '[x] 代码' + BT, '    > -     [x] 缩进代码', '    > - [ ] ',
    '    >   1. [X]\t有序', '    >   2. [ ] # 仍是段落', '', '顶格'].join('\r\n');
  const taskDoc = MF.lex(tasksSrc);
  const taskBlock = taskDoc.blocks[0];
  const taskRaw = MF.blockText(taskDoc.li, taskBlock);
  const strictTasks = MF.renderBlock(taskDoc.li, taskBlock, {}, 0);
  const taskPositions = Array.from(strictTasks.matchAll(/data-task-at="(\d+)"/g), m => +m[1]);
  eq('task marker positions map through CRLF note, quote and list prefixes',
    JSON.stringify(taskPositions), JSON.stringify([taskRaw.indexOf('- [ ] ') + 3, taskRaw.indexOf('1. [X]') + 4,
      taskRaw.indexOf('2. [ ]') + 4]));
  ok('task marker only applies to a first paragraph', strictTasks.includes('[x]abc') && /# 仍是段落<\/p>/.test(strictTasks) &&
    !R('- 前一段\n\n  [x] 后一段\n- [ ] 标题\n  ===\n').includes('mf-task'));
  ok('bare task-like text and disabled tasks display literally',
    !R('[x] 文本\n\n' + F + '\n- [x] 代码\n' + F + '\n').includes('mf-task') &&
    !R(tasksSrc, { tasks: false }).includes('mf-task') && R(tasksSrc, { tasks: false }).includes('[X]'));

  const strike = MF.inline.render('中文，~甲~ ~~乙 丙 ' + BT + '~代码~' + BT + '~~；~~~三~~~');
  ok('strike uses equal runs, ignores escaped delimiters and code spans',
    strike.includes('>甲</del>') && strike.includes('乙 丙 <code class="mf-code">~代码~</code></del>') &&
    (strike.match(/<\/del>/g) || []).length === 2 && strike.includes('~~~三~~~'), strike);
  for (const literal of ['~错~~', '~~错~', '\\~假~', '\\~~假~~']) {
    ok('strike does not match unequal or escaped runs ' + literal, !MF.inline.render(literal).includes('<del'));
  }
  eq('strike disabled keeps both lengths literal', MF.inline.render('~甲~ ~~乙~~', { strike: false }), '~甲~ ~~乙~~');
  eq('strike leaves long plain text untouched', MF.inline.render('普通文本'.repeat(12000)), '普通文本'.repeat(12000));

  const urls = '（https://example.com/a(b)）。 www.example.com/path， a+b@example.com； ' +
    '<https://angle.example.com> <name@example.com>';
  const urlsHtml = MF.inline.render(urls);
  ok('extended autolinks handle balanced parentheses, www, mail and trailing punctuation',
    ['href="https://example.com/a(b)"', 'href="http://www.example.com/path"', 'href="mailto:a+b@example.com"',
      'href="mailto:name@example.com"', '</a>）。', '</a>，', '</a>；'].every(s => urlsHtml.includes(s)), urlsHtml);
  ok('extended autolink removes only unmatched trailing closing parentheses',
    MF.inline.render('(https://example.com/a(b)))').includes('>https://example.com/a(b)</a>))'));
  eq('angle URL and email remain when bare autolinks are disabled',
    (MF.inline.render(urls, { autolink: false, html: false }).match(/<a /g) || []).length, 2);

  const tagNames = 'script style iframe textarea title xmp noembed noframes plaintext'.split(' ');
  const tags = tagNames.map(tag => '<' + tag + '>placeholder</' + tag + '>').join(' ');
  const safeTag = '<span onclick="" title="on display">文本</span>';
  for (const src of [tags + ' ' + safeTag, '行内 ' + tags + ' ' + safeTag]) {
    const safeHtml = R(src, { html: true, sanitize: true });
    ok('one sanitizer filters the GFM tag set in ' + (src === tags + ' ' + safeTag ? 'block' : 'inline') + ' HTML',
      tagNames.every(tag => safeHtml.includes('&lt;' + tag + '&gt;') && !safeHtml.includes('<' + tag + '>')) &&
      !safeHtml.includes('onclick=') && safeHtml.includes('title="on display"'), safeHtml);
  }
  const unfiltered = R('行内 ' + safeTag, { html: true, sanitize: false });
  ok('raw HTML and sanitize are independent', unfiltered.includes('onclick=""') &&
    R('行内 ' + safeTag, { html: false, sanitize: false }).includes('&lt;span'));

  /* ============ 7d. Additional rendering types ============ */
  ok('code highlight carries cm class', MF.highlight('const a=1;', 'js').indexOf('cm-keyword') >= 0);
  ok('source tokenizer cm-header', MF.highlightSource('# T\n').indexOf('cm-header') >= 0);
  ok('source tokenizer cm-code', MF.highlightSource('\u0060x\u0060\n').indexOf('cm-code') >= 0);
  ok('mermaid block flagged', Ropt(F + 'mermaid\ngraph TD;A-->B;\n' + F + '\n', {}).indexOf('lang="mermaid"') >= 0);

  ok('h6 still standard', Ropt('###### T\n', CM).indexOf('<h6') >= 0);

  /* ============ 7e. Find & Replace pure engine ============ */
  const FR = MF.FindReplace;
  const mLit = FR.compileMatcher('res', { caseSensitive: false, wholeWord: false, regex: false });
  eq('find literal count', FR.findInText('res result RES rEs', mLit).length, 4);
  const mCase = FR.compileMatcher('res', { caseSensitive: true, wholeWord: false, regex: false });
  eq('find case-sensitive count', FR.findInText('res result RES rEs', mCase).length, 2);
  const mWord = FR.compileMatcher('res', { caseSensitive: false, wholeWord: true, regex: false });
  eq('find whole-word skips result', FR.findInText('res result (RES) my_res res.', mWord).map(x => x.text).join(','), 'res,RES,res');
  const mCjkWord = FR.compileMatcher('数据', { caseSensitive: false, wholeWord: true, regex: false });
  eq('find whole-word works on CJK', FR.findInText('这是数据与数据库', mCjkWord).length, 2);
  const mBadRe = FR.compileMatcher('([unclosed', { regex: true });
  ok('find invalid regex reports error', !!mBadRe.error);
  for (const source of ['foo', '(?<x>foo)', 'foo(?<x>bar)?']) {
    const matcher = FR.compileMatcher(source, { regex: true });
    const template = "$<x> $<missing> $$ $& $` $'";
    const expected = 'afoob'.replace(new RegExp(source), template);
    const hit = FR.findInText('afoob', matcher)[0];
    eq('single replacement follows JS ' + source, 'a' + FR.expandReplacement('afoob', hit, template, matcher) + 'b', expected);
    eq('all replacement follows JS ' + source, FR.replaceAllInText('afoob', template, matcher).text, expected);
  }
  const mZero = FR.compileMatcher('a*', { regex: true });
  eq('find zero-length regex terminates safely', FR.findInText('baab', mZero).map(x => x.text).join(','), 'aa');
  const bridge = FR.compileMatcher('桥(.)', {regex:true}), name = '桥𠮷岸，桥😀上';
  const people = FR.findInText(name,bridge);
  eq('a capture keeps the whole character and the original UTF-16 offsets',
    people.map(m => [m.offset,m.length,m.text].join('/')).join(','),'0/3/桥𠮷,5/3/桥😀');
  eq('one replacement reuses the Unicode capture',FR.expandReplacement(name,people[0],'河【$1】',bridge),'河【𠮷】');
  eq('a stale capture cannot be expanded against different text',FR.expandReplacement('桥😀岸',people[0],'河【$1】',bridge),null);
  eq('all replacements use the same captures',FR.replaceAllInText(name,'河【$1】',bridge).text,'河【𠮷】岸，河【😀】上');
  eq('zero-width matches advance past astral characters',FR.findInText('𠮷aa😀',mZero).map(x => x.offset).join(','),'2');
  eq('zero-width replacements leave surrounding characters intact',FR.replaceAllInText('𠮷aa😀','中',mZero).text,'𠮷中😀');
  const mCap = FR.compileMatcher('v(\\d+)\\.(\\d+)', { regex: true });
  const capHits = FR.findInText('v1.2 and v3.4', mCap);
  eq('regex expand capture groups', FR.expandReplacement('v1.2 and v3.4', capHits[0], 'ver-$1_$2', mCap), 'ver-1_2');
  const mLook = FR.compileMatcher('(?<=foo_)res', { regex: true });
  const lookHits = FR.findInText('bar_res foo_res', mLook);
  eq('regex expand preserves lookbehind context', lookHits.length === 1 && FR.expandReplacement('bar_res foo_res', lookHits[0], 'OK', mLook), 'OK');
  eq('literal replace does not expand $1', FR.replaceAllInText('a res b', '$1-$&', mLit).text, 'a $1-$& b');
  const repAllRes = FR.replaceAllInText('v1.2 and v3.4', 'ver-$1.$2', mCap);
  eq('regex replaceAll count & output', repAllRes.count === 2 && repAllRes.text, 'ver-1.2 and ver-3.4');
  const sampleMatches = [
    { idx: 0, offset: 0 }, { idx: 0, offset: 10 }, { idx: 5, offset: 2 }, { idx: 12, offset: 8 }
  ];
  eq('pickInitialMatch at viewport block', FR.pickInitialMatch(sampleMatches, { idx: 4, offset: 0 }), 2);
  eq('pickInitialMatch after replacement offset', FR.pickInitialMatch(sampleMatches, { idx: 0, offset: 6 }), 1);
  eq('pickInitialMatch wraps to 0', FR.pickInitialMatch(sampleMatches, { idx: 99, offset: 0 }), 0);
  const objects = (src,opts={}) => MF.inlineSourceSpans(src,opts).filter(s=>s.kind!=='text');
  const spans = objects('See [result](https://res.com) and $res$ now');
  eq('source spans identify a link URL and inline math', spans.map(s=>s.kind).join(','),'link,math');
  const banks='[西岸](boat.md) 和 [东岸](boat.md)';
  eq('duplicate targets own separate source intervals',
    objects(banks).map(s=>s.start+'-'+s.end).join(','),'3-13,19-29');
  eq('escaped links and code do not claim real links or math',
    objects('\\[西岸](boat.md) `[甲](boat.md) $x$` **[东岸](boat.md)**').length,1);
  eq('inactive math stays visible text',objects('$x$',{math:false}).length,0);
  {
    const refs = {r:{url:'right.png'},o:{url:'outer.md'}};
    for (const noteLinks of [false,true]) {
      for (const target of ['[r]','(right.png)']) for (const outer of ['','[o]','(outer.md)']) {
        const token = '![舟🚣\\](other.png)]'+target, src = outer ? '['+token+']'+outer : token;
        const cfg = {refs,noteLinks}, seen = [];
        const html = MF.inline.render(src,{...cfg,onImage:url=>seen.push(url)});
        const label = '舟🚣](other.png)';
        eq('only the image target is loaded '+src,seen.join(','),'right.png');
        ok('the quoted bracket belongs to the alt '+src,html.includes('alt="'+label+'"'));
        eq('the outer link owns its destination '+src,html.includes('href="outer.md"'),!!outer);
        const hits = objects(src,cfg);
        eq('find maps the whole image '+src,src.slice(hits[0]?.start,hits[0]?.end),token);
        eq('the image is a single object '+src,hits.map(s=>s.kind).join(','),outer?'img,link':'img');
        eq('visible image width follows alt '+src,MF.inlinePositions(src,cfg).length,label.length);
      }
    }
    for (const src of ['![a\\](other.png)][missing]','![a\\](other.png)]','![a\\](other.png)][]']) {
      ok('an unresolved label cannot load an image '+src,!MF.inline.render(src,{}).includes('<img'));
    }
    for (const src of ['![a\\](right.png)','![a\\\\](right.png)','![a[b](right.png)']) {
      ok('a literal backslash or unmatched opening bracket still allows the image '+src,MF.inline.render(src,{}).includes('src="right.png"'));
    }
    for (const src of ['[![x](right.png "标题 ](other.png)")][o]',
      '![图 [尺](x "标题 ](other.png)")][r]','![图 ![尺](x "标题 ](other.png)")](right.png)']) {
      const seen = [];
      const html = MF.inline.render(src,{refs,noteLinks:true,onImage:url=>seen.push(url)});
      eq('a nested title cannot replace the image target '+src,seen.join(','),'right.png');
      eq('a nested title cannot manufacture a link '+src,html.includes('href="outer.md"'),src.startsWith('['));
    }
    const protect = (text,opts) => {
      const positions = MF.inline.captionEscapes(text,opts);
      return text.replace(/[\[\]]/g,(ch,i) => positions.has(i) ? '\\'+ch : ch);
    };
    for (const [raw,expected] of [
      ['甲[1]乙','甲[1]乙'],['[甲 **黄**]','[甲 **黄**]'],['[[上] 下]','[[上] 下]'],
      ['\\[有意\\]','\\[有意\\]'],['另\\[一]','另\\[一\\]'],['][甲]乙[','\\][甲]乙\\['],
      ['[甲[乙]','\\[甲[乙]'],['x]y]z[','x\\]y\\]z\\['],
      ['图 [题](x "a ](other)")','图 [题](x "a ](other)")'],
      ['\x60]\x60 $[$ <span title="]">字</span>','\x60]\x60 $[$ <span title="]">字</span>']
    ]) {
      const escaped = protect(raw,{});
      eq('preserve paired brackets in captions '+raw,escaped,expected);
      ok('protected caption retains its outer delimiter '+raw,MF.inline.completeCaption(escaped,{}));
      eq('protect caption once '+raw,protect(escaped,{}),escaped);
    }
    eq('bracket in disabled math stays editable',protect('$]$',{math:false}),'$\\]$');
    eq('literal image protects both ends',protect('![题](x)',{}),'!\\[题\\](x)');
    eq('plain caption is not a second link',MF.inline.literalBrackets('[甲](x) [^注] [r]',{inLink:true},refs).length,0);
    eq('literal image in caption still needs protection',MF.inline.literalBrackets('![图](x)',{inLink:true},refs).join(','),'1');
    const path = './图(一(校样)).png', note = './书(下册).md';
    for (const noteLinks of [false,true]) {
      for (const label of ['图 [卷[序]](other)','图 \x60](other)\x60尾','\x60\x60a\x60](other)\x60\x60',
                          '图 $](other)$','图 <span title="](other)">字</span>']) {
        const token = '!['+label+']('+path+')', src = '[参见 '+token+']('+note+')', seen = [];
        const cfg = {noteLinks};
        const html = MF.inline.render(src,{...cfg,onImage:url=>seen.push(url)});
        eq('opaque bracket in caption keeps the target '+label,seen.join(','),path);
        ok('whole filename in a surrounding link '+label,html.includes('href="'+note+'"'));
        const hits = objects(src,cfg);
        eq('source extent of a nested caption '+label,src.slice(hits[0]?.start,hits[0]?.end),token);
      }
      const src = '[[尚未写完 [舟](./水.md)';
      ok('a partial opener does not claim a later label',
        MF.inline.render(src,{noteLinks}).startsWith('[[尚未写完 <a '));
      ok('a stray escaped close is not the end of a link',
        !MF.inline.render('[x\\](./水.md)',{noteLinks}).includes('href='));
      const txt = MF.inline.render('[甲 \x60](other)\x60 乙](./书.md)',{noteLinks});
      ok('a code example cannot replace the surrounding link',
        txt.includes('href="./书.md"') && txt.includes('<code class="mf-code">](other)</code>'));
    }
    ok('balanced image label keeps a nested target literal',
      MF.inline.render('![a ![x](other.png)][r]',{refs}).includes('alt="a ![x](other.png)"'));
  }
  const formulas = '\\$5 $x$ $a+\\$b$ $x+\\$$ $x$$y$ $x $ $a$2';
  eq('find and display share inline math including escapes and adjacent formulas',
    objects(formulas).map(s=>s.value).join('|'),'x|a+\\$b|x+\\$|x|y');
  eq('math source uses exactly the tokens found beside ordinary text',
    (MF.inline.render(formulas,{}).match(/mf-math-inline/g)||[]).length,5);

  /* ============ 7f. Smart paste spacing (CJK exempt, Western spaced) ============ */
  const ED = MF.Editor;
  const spZhInZh = ED.computePasteSpaces('是', '汉语表达', '测');
  eq('paste Chinese inside Chinese adds no spaces', spZhInZh.before + '|' + spZhInZh.after, '|');
  const spZhInEn = ED.computePasteSpaces('o', '汉语', 'w');
  eq('paste Chinese inside English adds no spaces', spZhInEn.before + '|' + spZhInEn.after, '|');
  const spEnInZh = ED.computePasteSpaces('文', 'API', '接');
  eq('paste English inside Chinese adds no spaces', spEnInZh.before + '|' + spEnInZh.after, '|');
  const spEnInEn = ED.computePasteSpaces('o', 'world', 't');
  eq('paste English between English words adds spaces', spEnInEn.before + '|' + spEnInEn.after, ' | ');
  const spEnAfterSp = ED.computePasteSpaces(' ', 'world', ' ');
  eq('paste English between existing spaces adds no double spaces', spEnAfterSp.before + '|' + spEnAfterSp.after, '|');
  const spFrInFr = ED.computePasteSpaces('é', 'résumé', 'à');
  eq('paste accented Latin words preserves word spacing', spFrInFr.before + '|' + spFrInFr.after, ' | ');
  const spPunct = ED.computePasteSpaces('o', '.', 't');
  eq('paste punctuation adds no spaces', spPunct.before + '|' + spPunct.after, '|');
  const spDisabled = ED.computePasteSpaces('o', 'world', 't', { enabled: false });
  eq('smartPasteSpaces disabled adds no spaces for Western words', spDisabled.before + '|' + spDisabled.after, '|');
  const spDigits = ED.computePasteSpaces('2', '026', '0');
  eq('paste digits between digits adds no spaces', spDigits.before + '|' + spDigits.after, '|');
  const spUrlCtx = ED.computePasteSpaces('o', 'bar', '', { beforeText: 'https://example.com/foo', afterText: '' });
  eq('paste inside URL path context adds no leading space', spUrlCtx.before + '|' + spUrlCtx.after, '|');
  const spAfterProseUrl = ED.computePasteSpaces('e', 'https://a.com', '', { beforeText: 'see', afterText: '' });
  eq('paste URL after Western word adds leading space', spAfterProseUrl.before + '|' + spAfterProseUrl.after, ' |');
  const spHangul = ED.computePasteSpaces('한', 'API', '글');
  eq('paste English inside Hangul adds no spaces', spHangul.before + '|' + spHangul.after, '|');
  eq('extractHtmlFragment strips Windows CF_HTML wrapper newlines',
    ED.extractHtmlFragment('<html>\n<body>\n<!--StartFragment--><span>汉语</span><!--EndFragment-->\n</body>\n</html>'),
    '<span>汉语</span>');

  /* ============ 7g. Empty table row round-trip ============ */
  const emptyRowTable = '| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |\n| 3 | 4 |\n';
  const emptyRowLex = MF.lex(emptyRowTable);
  eq('table with empty middle row lexes as one table block', emptyRowLex.blocks.filter(b => b.type === 'table').length, 1);
  eq('table with empty middle row round-trips losslessly', emptyRowLex.blocks.map(b => MF.blockRaw(emptyRowLex.li, b)).join(''), emptyRowTable);
  const emptyRowHtml = MF.renderBlock(emptyRowLex.li, emptyRowLex.blocks[0], { tables: true }, 0);
  eq('table with empty middle row renders 3 tbody rows', (emptyRowHtml.match(/<tr>/g) || []).length, 4);

  /* ============ 7h. Footnote ref inline editing, unescaped brackets & delimiter serializer ============ */
  const fnRefHtml = MF.inline.render('正文[^6]');
  ok('fnref renders anchor with id and draggable=false',
    fnRefHtml.includes('<sup class="mf-fnref" id="fnref-6" data-fn-id="6">') &&
    fnRefHtml.includes('<a href="#fn-6" draggable="false"') &&
    fnRefHtml.includes('>6</a></sup>'), fnRefHtml);
  ok('format commands include footnote', MF.commands.isFormat('footnote') && !MF.commands.isFormat('constructor'));
  const makeClassList = (...cls) => ({ contains: c => cls.includes(c) });
  const makeFnMock = (body, attrs) => ({
    childNodes: [{
      nodeType: 1, tagName: 'P', classList: makeClassList('mf-p'),
      textContent: '正文' + body,
      getAttribute: () => null,
      querySelector: () => null,
      childNodes: [
        { nodeType: 3, nodeValue: '正文' },
        {
          nodeType: 1, tagName: 'SUP', id: attrs.id || '', classList: makeClassList('mf-fnref'),
          textContent: body,
          getAttribute: k => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
          querySelector: () => null,
          childNodes: []
        }
      ]
    }]
  });
  eq('serializer reads live edited fnref text over stale id',
    MF.viewToMarkdown(makeFnMock('9', { id: 'fnref-6', 'data-fn-id': '6' }), { hadNewline: true }), '正文[^9]\n');
  for (const id of ['[图','[[舟','水\u200b尺','\u200b']) {
    eq('footnote identifier survives editing its neighbour '+JSON.stringify(id),
      MF.viewToMarkdown(makeFnMock(id,{'data-fn-id':id}),{hadNewline:false}),'正文[^'+id+']');
  }
  eq('legacy bracketed footnote label retains a literal opening bracket',
    MF.viewToMarkdown(makeFnMock('[[图]',{}),{hadNewline:false}),'正文[^[图]');
  eq('an empty footnote caret is not part of a new label',
    MF.viewToMarkdown(makeFnMock('\u200b舟',{'data-fn-id':''}),{hadNewline:false}),'正文[^舟]');
  eq('serializer respects edited open delimiter [^ -> [ verbatim',
    MF.viewToMarkdown(makeFnMock('6', { id: 'fnref-6', 'data-fn-id': '6', 'data-mf-open': '[', 'data-mf-close': ']' }), { hadNewline: true }), '正文[6]\n');
  eq('serializer respects deleted close delimiter verbatim',
    MF.viewToMarkdown(makeFnMock('6', { id: 'fnref-6', 'data-fn-id': '6', 'data-mf-open': '[^', 'data-mf-close': '' }), { hadNewline: true }), '正文[^6\n');
  eq('serializer respects deleted both delimiters verbatim',
    MF.viewToMarkdown(makeFnMock('6', { id: 'fnref-6', 'data-fn-id': '6', 'data-mf-open': '', 'data-mf-close': '' }), { hadNewline: true }), '正文6\n');
  eq('serializer preserves empty fnref delimiters literally while open',
    MF.viewToMarkdown(makeFnMock('', { 'data-mf-open': '[^', 'data-mf-close': ']' }), { hadNewline: true }), '正文[^]\n');
  eq('plain square brackets stay unescaped while footnote and link syntax escape opening bracket',
    MF.escapeMarkdownText('正文[说明]与[^6]和[链接](https://e.com)'),
    '正文[说明]与\\[^6]和\\[链接](https://e.com)');
  eq('single-pass bracket escaping never double-escapes defined refs or [^1](url)',
    MF.escapeMarkdownText('[a](https://e.com) 与 [^1](https://e.com) 与 [a]', { refs: { a: { url: 'https://r.com' } } }),
    '\\[a](https://e.com) 与 \\[^1](https://e.com) 与 \\[a]');
  eq('an ordinary closing bracket separates literal prose from the next link',
    MF.escapeMarkdownText('见[甲] [乙[丙](图) [丁][注]'), '见[甲] \\[乙\\[丙](图) \\[丁][注]');
  eq('a space rules out the enclosing footnote but leaves the inner footnote',
    MF.escapeMarkdownText('水[^甲 [^舟] 与[^无 空] [^]'), '水[^甲 \\[^舟] 与[^无 空] [^]');
  eq('disabled footnotes and an inline definition colon remain literal',
    MF.escapeMarkdownText('水[^舟]',{footnotes:false})+MF.escapeMarkdownText('水[^舟]:'),'水[^舟]水[^舟]:');
  eq('only an innermost single-line label can name a shortcut',
    MF.escapeMarkdownText('见[[A\tB] 与 [A\nB]',{refs:{'a b':1}}), '见[\\[A\tB] 与 [A\nB]');
  const pendingOpens = '【草稿】'+'[舟'.repeat(36000);
  eq('unclosed labels before a single footnote do not borrow its closing bracket',
    MF.escapeMarkdownText(pendingOpens+' [^水]'),pendingOpens+' \\[^水]');
  eq('plain unmatched brackets outside a code sample retain their literal spelling',
    MF.escapeMarkdownText(pendingOpens),pendingOpens);
  eq('headings and table cells do not apply spurious line-start block escaping',
    MF.viewToMarkdown({
      childNodes: [{
        nodeType: 1, tagName: 'H2', classList: makeClassList('mf-h'),
        textContent: '1. >50% 提升', getAttribute: () => null, querySelector: () => null,
        childNodes: [{ nodeType: 3, nodeValue: '1. >50% 提升' }]
      }]
    }, { hadNewline: false }), '## 1. >50% 提升');
  eq('tight list items track mid-line state so leading mf-escape # does not double-escape sibling #',
    MF.viewToMarkdown({
      childNodes: [{
        nodeType: 1, tagName: 'UL', classList: makeClassList('mf-list'),
        getAttribute: () => null, querySelector: () => null,
        children: [{
          nodeType: 1, tagName: 'LI', classList: makeClassList('mf-li'),
          getAttribute: () => null, querySelector: () => null,
          childNodes: [
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-escape'), textContent: '#', getAttribute: () => null, querySelector: () => null, childNodes: [] },
            { nodeType: 3, nodeValue: '# 非标题' }
          ]
        }],
        childNodes: []
      }]
    }, { hadNewline: false }), '- \\## 非标题');
  eq('line-start hr, fence, setext and quote escape cleanly under two-level editing',
    MF.escapeMarkdownText('---\n~~~\n===\n>引用\n# 标题\n1. 列表'),
    '\\---\n\\~~~\n\\===\n\\>引用\n\\# 标题\n1\\. 列表');
  eq('live render wraps backslash escapes in mf-escape while export and clipboard stay clean',
    MF.inline.render('\\*literal\\*', { live: true }),
    '<span class="mf-escape">*</span>literal<span class="mf-escape">*</span>');
  eq('export and clipboard omit mf-escape spans',
    MF.inline.render('\\*literal\\*', { live: true, forExport: true }) + '|' +
    MF.inline.render('\\*literal\\*', { live: true, forClipboard: true }),
    '*literal*|*literal*');
  ok('live render preserves underscore and multi-backtick delimiter metadata',
    MF.inline.render('__b__ _i_ ___bi___ ' + BT + BT + 'c' + BT + BT, { live: true }) ===
    '<strong data-mf-open="__" data-mf-close="__">b</strong> <em data-mf-open="_" data-mf-close="_">i</em> ' +
    '<strong data-mf-open="__" data-mf-close="__"><em data-mf-open="_" data-mf-close="_">bi</em></strong> ' +
    '<code class="mf-code" data-mf-open="' + BT + BT + '" data-mf-close="' + BT + BT + '">c</code>');
  ok('autolink target validators match angle and bare link grammars',
    MF.inline.parseAngleLinkTarget('https://e.com') === 'https://e.com' &&
    MF.inline.parseAngleLinkTarget('a@b.com') === 'mailto:a@b.com' &&
    MF.inline.parseAngleLinkTarget('bad link') === null &&
    MF.inline.parseBareLinkTarget('https://e.com/x') === 'https://e.com/x' &&
    MF.inline.parseBareLinkTarget('not a link') === null);
  eq('serializer writes mf-escape with backslash and mf-raw-delim verbatim',
    MF.viewToMarkdown({
      childNodes: [{
        nodeType: 1, tagName: 'P', classList: makeClassList('mf-p'),
        textContent: '*a**',
        getAttribute: () => null, querySelector: () => null,
        childNodes: [
          { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-escape'), textContent: '*', getAttribute: () => null, querySelector: () => null, childNodes: [] },
          { nodeType: 3, nodeValue: 'a' },
          { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-raw-delim'), textContent: '**', getAttribute: () => null, querySelector: () => null, childNodes: [] }
        ]
      }]
    }, { hadNewline: false }), '\\*a**');
  for (const [kind,src,start,end,want] of [
    ['bold','**__a__b**',0,1,'a**b**'],
    ['bold','**__a__b**',1,2,'**__a__**b'],
    ['bold','**前 __舟__ 后**',2,3,'**前** 舟 **后**'],
    ['bold','**__舟\\_乙__**',1,2,'**舟**\\_**乙**'],
    ['bold','**__舟🚣乙__**',1,3,'**舟**🚣**乙**'],
    ['italic','*_舟乙_*',0,1,'舟*乙*'],
    ['strike','~~前 ~舟~ 后~~',2,3,'~~前~~ 舟 ~~后~~'],
    ['bold','**前 __[舟](x.md)__ 后**',2,3,null],
    ['bold','**前 __甲_舟_乙__ 后**',0,1,null],
    ['bold','**前 __==舟==__ 后**',0,1,null]
  ]) {
    eq('remove a repeated style on plain text only '+src+' at '+start,
      MF.inlineStylePlan(src,kind,{},start,end).build(true),want);
  }
  eq('inlineStylePlan splits bold containing escaped asterisk cleanly',
    MF.inlineStylePlan('**甲 \\*乙\\* 丙**', 'bold', {}, 1, 5).build(true),
    '**甲** \\*乙\\* **丙**');
  {
    const unclosedLex = MF.lex('<shifou sdf\n\n\\<shifou sdf\n');
    eq('unclosed non-block <shifou sdf lexes as paragraph instead of invisible HTML block',
      unclosedLex.blocks[0].type, 'paragraph');
    eq('live render marks unclosed < as persistent muted mf-raw-delim while escaped \\< is dark mf-escape',
      MF.inline.render('<shifou sdf', { live: true }) + '|' + MF.inline.render('\\<shifou sdf', { live: true }),
      '<span class="mf-raw-delim">&lt;</span>shifou sdf|<span class="mf-escape">&lt;</span>shifou sdf');
    eq('live render marks unclosed *, _, ~~, ==, `, $, [^ as persistent muted mf-raw-delim while keeping foo_bar, a = b, [说明] dark',
      MF.inline.render('*a _b ~~c ==d ' + BT + 'e $f [^g foo_bar x = y [说明]', { live: true }),
      '<span class="mf-raw-delim">*</span>a <span class="mf-raw-delim">_</span>b <span class="mf-raw-delim">~~</span>c ' +
      '<span class="mf-raw-delim">==</span>d <span class="mf-raw-delim">' + BT + '</span>e <span class="mf-raw-delim">$</span>f ' +
      '<span class="mf-raw-delim">[^</span>g foo_bar x = y [说明]');
    eq('export omits persistent mf-raw-delim spans',
      MF.inline.render('<shifou sdf *unclosed', { live: true, forExport: true }),
      '&lt;shifou sdf *unclosed');
    const htmlCases = MF.lex('<!-- 块注释 -->\n\n<div class="empty"></div>\n\n<div class="unclosed\n\n<div style="color:red">可见内容</div>\n\n<div>\n</div>\n\n<style>.x{color:red}</style>\n');
    const hNonBlank = htmlCases.blocks.filter(b => b.type !== 'blank');
    ok('HTML comments, empty single-line tags, and unclosed tag fragments render boxless while multi-line zero-visual / sanitized blocks use mf-html-source and visible HTML renders richly',
      hNonBlank[0].isComment === true &&
      MF.renderBlock(htmlCases.li, hNonBlank[0], { live: true }, 0).includes('mf-comment-body') &&
      !MF.renderBlock(htmlCases.li, hNonBlank[0], { live: true }, 0).includes('mf-html-source') &&
      hNonBlank[1].type === 'paragraph' &&
      MF.renderBlock(htmlCases.li, hNonBlank[1], { live: true }, 0).includes('mf-inline-html-raw') &&
      hNonBlank[2].type === 'paragraph' &&
      MF.renderBlock(htmlCases.li, hNonBlank[2], { live: true }, 0).includes('mf-raw-delim') &&
      hNonBlank[3].type === 'html' &&
      !MF.renderBlock(htmlCases.li, hNonBlank[3], { live: true }, 0).includes('mf-html-source') &&
      MF.renderBlock(htmlCases.li, hNonBlank[3], { live: true }, 0).includes('可见内容') &&
      hNonBlank[4].type === 'html' &&
      MF.renderBlock(htmlCases.li, hNonBlank[4], { live: true }, 0).includes('mf-html-source') &&
      hNonBlank[5].type === 'html' &&
      MF.renderBlock(htmlCases.li, hNonBlank[5], { live: true }, 0).includes('mf-html-source') &&
      !MF.renderBlock(htmlCases.li, hNonBlank[0], { live: true, forExport: true }, 0).includes('mf-comment') &&
      MF.renderBlock(htmlCases.li, hNonBlank[0], { live: true, forExport: true }, 0).trim() === '<!-- 块注释 -->');
    ok('inline comments render as boxless mf-comment while unknown/empty/unclosed inline tags render as mf-inline-html-raw and paired span renders richly',
      MF.inline.render('前<!-- 注 -->中<shifou>后<a id="k"></a>与<span class="u">未闭', { live: true }).includes('mf-comment-body') &&
      MF.inline.render('前<!-- 注 -->中<shifou>后<a id="k"></a>与<span class="u">未闭', { live: true }).match(/mf-inline-html-raw/g).length === 3 &&
      MF.inline.render('前<span style="color:red">红字</span>后', { live: true }).includes('<span style="color:red" data-mf-raw-open=') &&
      MF.inline.render('前<span style="color:red">红字</span>后', { live: true, forExport: true }) === '前<span style="color:red">红字</span>后');
    // Step 1 + Step 2 non-comment HTML taxonomy checks
    const nonCommentHtmlDoc = MF.lex([
      '<shifou>',
      '',
      '</div>',
      '',
      '</details>',
      '',
      '<div></div>紧跟正文',
      '',
      '<div>未闭合正文',
      '',
      '<br>',
      '',
      '<img src="pic.png" width="200">',
      '',
      '<div align="center">居中块</div>',
      '',
      '<hr>',
      ''
    ].join('\n'));
    const ncBlocks = nonCommentHtmlDoc.blocks.filter(b => b.type !== 'blank');
    eq('Step 1+2 lexer lifts unknown, orphan close, empty-pair+prose, unclosed open, standalone <br>, and <img> to paragraph while keeping closed block HTML and <hr>',
      ncBlocks.map(b => b.type).join(','),
      'paragraph,paragraph,paragraph,paragraph,paragraph,paragraph,paragraph,html,html');
    ok('Step 1+2 live inline renderer handles standalone vs mid-line <br>, <wbr>, sanitized dangerous tags, paired phrasing HTML data-mf-raw-open, native <u>, orphan close, and raw HTML <img>',
      MF.inline.render('<br>', { live: true }) === '<span class="mf-inline-html-raw">&lt;br&gt;</span>' &&
      MF.inline.render('结尾<br>', { live: true }) === '结尾<span class="mf-inline-html-raw">&lt;br&gt;</span>' &&
      MF.inline.render('甲<br>乙', { live: true }) === '甲<br data-mf-raw-br="&lt;br&gt;">乙' &&
      MF.inline.render('<wbr>', { live: true }) === '<span class="mf-inline-html-raw">&lt;wbr&gt;</span>' &&
      MF.inline.render('行内<script>x</script>', { live: true }).includes('data-mf-html-kind="sanitized"') &&
      MF.inline.render('<kbd>Ctrl</kbd><sup>2</sup><sub>2</sub><b>粗</b><i>斜</i><a href="https://e.com" class="btn">链</a><u>下</u>', { live: true }) ===
        '<kbd data-mf-raw-open="&lt;kbd&gt;">Ctrl</kbd><sup data-mf-raw-open="&lt;sup&gt;">2</sup><sub data-mf-raw-open="&lt;sub&gt;">2</sub><b data-mf-raw-open="&lt;b&gt;">粗</b><i data-mf-raw-open="&lt;i&gt;">斜</i><a href="https://e.com" class="btn" data-mf-raw-open="&lt;a href=&quot;https://e.com&quot; class=&quot;btn&quot;&gt;">链</a><u>下</u>' &&
      MF.inline.render('<span>甲</span></span>', { live: true }) ===
        '<span data-mf-raw-open="&lt;span&gt;">甲</span><span class="mf-inline-html-raw">&lt;/span&gt;</span>' &&
      MF.inline.render('<img src="a.png" width="200">', { live: true, baseUrl: 'file:///d:/doc/' }) ===
        '<img src="file:///d:/doc/a.png" data-mf-relative="a.png" width="200" data-mf-raw-html="&lt;img src=&quot;a.png&quot; width=&quot;200&quot;&gt;">' &&
      MF.inline.render('<img alt="空">', { live: true }).includes('mf-img-empty'));
    // Serializer lossless round-trip for raw HTML <img>, <br data-mf-raw-br>, and [data-mf-raw-open] tags (including <b>, <i>, <code>, <a>)
    function mkEl(tag, attrs, children) {
      return {
        nodeType: 1, tagName: tag, classList: makeClassList((attrs && attrs.class) || ''),
        textContent: (children || []).map(c => c.nodeType === 3 ? c.nodeValue : (c.textContent || '')).join(''),
        getAttribute: k => (attrs && Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        hasAttribute: k => !!(attrs && Object.prototype.hasOwnProperty.call(attrs, k)),
        querySelector: () => null,
        childNodes: children || []
      };
    }
    eq('serializer preserves raw HTML <br>, <img>, <b>, <code>, <a class>, and <span style> losslessly',
      MF.viewToMarkdown({
        childNodes: [mkEl('P', { class: 'mf-p' }, [
          mkEl('B', { 'data-mf-raw-open': '<b>' }, [{ nodeType: 3, nodeValue: '粗' }]),
          mkEl('BR', { 'data-mf-raw-br': '<br/>' }, []),
          mkEl('CODE', { 'data-mf-raw-open': '<code class="c">' }, [{ nodeType: 3, nodeValue: 'x' }]),
          mkEl('A', { href: 'https://e.com', 'data-mf-raw-open': '<a href="https://e.com" class="btn">' }, [{ nodeType: 3, nodeValue: '链' }]),
          mkEl('IMG', { src: 'file:///a.png', 'data-mf-raw-html': '<img src="a.png" width="120">' }, [])
        ])]
      }, { hadNewline: false }),
      '<b>粗</b><br/><code class="c">x</code><a href="https://e.com" class="btn">链</a><img src="a.png" width="120">');
    const paragraphSource = (...children) => MF.viewToMarkdown({
      childNodes:[mkEl('P', {class:'mf-p'}, children)]
    },{hadNewline:false});
    // A marker that was explicitly erased must stop shielding a literal
    // heading or list prefix. A break in Markdown also starts a fresh line.
    {
      const text = s => ({nodeType:3,nodeValue:s,data:s,textContent:s});
      const first = text('# 轻舟');
      const bold = attrs => ({...mkEl('STRONG',attrs,[first]),firstChild:first});
      eq('opening and closing tokens keep the word inside a pair off the line start',
        paragraphSource(bold({})), '**# 轻舟**');
      for (const missing of ['open','close']) {
        eq('a missing '+missing+' leaves the literal prefix at the line start',
          paragraphSource(bold({['data-mf-'+missing]:''})), '\\# 轻舟');
      }
      eq('a literal marker at paragraph start still cannot make a list',
        paragraphSource(text('1. 北岸')), '1\\. 北岸');
      eq('a real hard break in formatting still protects the next line from nesting',
        paragraphSource(mkEl('EM',{},[text('1. 北岸'),mkEl('BR',{'data-mf-break':'space'}),text('> 南岸')])),
        '*1. 北岸  \n\\> 南岸*');
      eq('a raw inline break does not create a Markdown line start',
        paragraphSource(text('海。'),mkEl('BR',{'data-mf-raw-br':'<br/>'}),text('> 南岸')), '海。<br/>> 南岸');
    }
    eq('standalone NBSP entity remains source even without another visible glyph',
      paragraphSource(mkEl('SPAN',{class:'mf-entity','data-mf-entity':'&nbsp;'},[{nodeType:3,nodeValue:'\u00a0'}])),'&nbsp;');
    eq('empty link remains source',paragraphSource(mkEl('A',{href:'https://e.com'},[])),'[](https://e.com)');
    {
      const part = (range,value) => mkEl('P',range ? {'data-mf-fn-part':range} : {},
        [{nodeType:3,nodeValue:value}]);
      const note = (raw,...childNodes) => {
        const box = mkEl('DIV',{'data-mf-fn-source':JSON.stringify(raw)},[]);
        box.querySelector = sel => sel === ':scope > .mf-fn-body' ? {childNodes} : null;
        return MF.viewToMarkdown({childNodes:[box],firstElementChild:box},{hadNewline:false});
      };
      const joined = '[^水]: 甲乙', split = '[^水]: 甲\n\n    乙';
      for (const blank of ['    ',' \t','\n']) {
        const gap = '\n'+blank+'\n    丙', row = blank.includes('\n') ? 3 : 2;
        eq('note split preserves the next gap '+JSON.stringify(blank),
          note(joined+gap,part('0:1','甲'),part(null,'乙'),part(row+':'+(row+1),'丙')),split+gap);
        eq('note join preserves the next gap '+JSON.stringify(blank),
          note(split+gap,part('0:1','甲乙'),part((row+2)+':'+(row+3),'丙')),joined+gap);
      }
    }
    eq('empty raw pair keeps HTML attributes',paragraphSource(mkEl('SPAN',{'data-mf-raw-open':'<span id="k">'},[])),'<span id="k"></span>');
    eq('plain input owns all three kinds of space',
      MF.escapeMarkdownText('甲\t中\u200b\u00a0  *乙'),'甲\t中\u200b\u00a0  \\*乙');
    eq('clipboard has no spacing markup',MF.inline.render('甲  乙\t\u200b',{live:true,forClipboard:true}),'甲  乙\t\u200b');
    eq('caret anchors are not whitespace content',paragraphSource({nodeType:3,nodeValue:'\u200b'}),'');
    {
      const raw = '甲🚣[水\u200b尺](a.md)![舟\u200b影](a.png)';
      const {li,blocks} = MF.lex(raw);
      eq('plain copy counts each authored space',MF.blockToPlainText(li,blocks[0],{}),'甲🚣水\u200b尺舟\u200b影');
      for (const mode of ['forClipboard','forExport','forPlainText']) {
        eq(mode+' contains real characters without editing markup',
          MF.inline.render('甲\u200b乙',{live:true,[mode]:true}),'甲\u200b乙');
      }
      const text = {nodeType:3,nodeValue:'\u200b\u200b'};
      const space = mkEl('SPAN',{},[text]);
      space.dataset = {mfSpacing:text.nodeValue};
      text.parentElement = space;
      eq('two authored spaces and two caret pads serialize as two spaces',
        paragraphSource({nodeType:3,nodeValue:'\u200b甲'},space,{nodeType:3,nodeValue:'乙\u200b'}),'甲\u200b\u200b乙');
      eq('authored spaces retain their UTF-16 offsets',MF.editContent.visibleTextLength(text.nodeValue,text),2);
      for(const path of ['D:\\文\\图\\1.png','目录\\𠮷\\甲','D:\\Timaeus\\article.md']){
        eq('a slash before a letter or digit is literal '+path,paragraphSource({nodeType:3,nodeValue:path}),path);
      }
      eq('a final literal slash cannot quote the adjacent closing marker',
        paragraphSource({nodeType:3,nodeValue:'末字\\'}),'末字\\\\');
      eq('an image attribute has no caret pads',
        paragraphSource(mkEl('IMG',{alt:'舟\u200b影',src:'a.png'},[])),'![舟\u200b影](a.png)');
    }
    {
      const z = '\u200b', label = '水'+z+'尺';
      function field(cls,value) {
        const text = {nodeType:3,nodeValue:value,textContent:value};
        const span = mkEl('SPAN',{class:cls},[text]);
        span.dataset = {mfSpacing:z};
        text.parentElement = span;
        return span;
      }
      const code = mkEl('CODE',{class:'mf-code'},[field('',z)]);
      code.firstElementChild = code.childNodes[0];
      eq('code containing only an authored zero-width space stays valid',paragraphSource(code),BT+z+BT);
      const comment = mkEl('SPAN',{class:'mf-comment'},[
        {nodeType:3,nodeValue:'<!--'},field('mf-comment-body',label),{nodeType:3,nodeValue:'-->'}
      ]);
      eq('comment text keeps its own spaces',paragraphSource(comment),'<!--'+label+'-->');
      const raw = '<custom title="'+label+'">';
      eq('a literal tag keeps authored characters in its attributes',
        paragraphSource(field('mf-inline-html-raw',raw)),raw);
      for (const source of [BT+label+BT,'<!--'+label+'-->',raw]) {
        ok('a live literal carries the source of a zero-width space '+source,
          MF.inline.render(source,{live:true}).includes('data-mf-spacing="'+z+'"'));
        ok('literal source metadata stays out of HTML export '+source,
          !MF.inline.render(source,{live:true,forExport:true}).includes('data-mf-spacing'));
      }
    }
    eq('user spaces are retained',paragraphSource({nodeType:3,nodeValue:'  '}),'  ');
    for (const mode of ['forClipboard','forExport']) {
      eq('hard break helpers excluded from '+mode,MF.inline.render('甲\\\n乙  \n丙',{live:true,[mode]:true}),'甲<br>乙<br>丙');
      const styled = MF.lex('  甲 \n   乙   \n  丙\n---  ');
      const html = MF.renderBlock(styled.li,styled.blocks[0],{live:true,[mode]:true},0);
      ok('no editor spacing attributes '+mode,!html.includes('data-mf-') && html.includes('甲\n乙<br>丙'));
      const parent = MF.lex('- \n  - [ ] 子');
      ok('empty parent caret excluded from '+mode,
        !MF.renderBlock(parent.li,parent.blocks[0],{live:true,[mode]:true},0).includes('<br>'));
    }
    const emptyStruct = MF.lex('## \n\n[](https://e.com)\n\n![]()\n');
    const eBlocks = emptyStruct.blocks.filter(b => b.type !== 'blank');
    ok('empty heading, empty-text link, and empty-src image carry live visibility anchors but omit them on export',
      MF.renderBlock(emptyStruct.li, eBlocks[0], { live: true }, 0).includes('mf-h-empty') &&
      !MF.renderBlock(emptyStruct.li, eBlocks[0], { live: true, forExport: true }, 0).includes('mf-h-empty') &&
      MF.renderBlock(emptyStruct.li, eBlocks[1], { live: true }, 0).includes('data-mf-empty-link="[](https://e.com)"') &&
      !MF.renderBlock(emptyStruct.li, eBlocks[1], { live: true, forExport: true }, 0).includes('data-mf-empty-link') &&
      MF.renderBlock(emptyStruct.li, eBlocks[2], { live: true }, 0).includes('mf-img-empty'));
  }
  const tightFnsSrc = '## 注释\n\n[^1]: 第一条脚注\n[^2]: 第二条脚注\n  续行内容\n[^3]: 第三条脚注\n---\n';
  const tightFnsLex = MF.lex(tightFnsSrc);
  const tightFnsNonBlank = tightFnsLex.blocks.filter(b => b.type !== 'blank');
  eq('consecutive footnote definitions without blank lines split into separate blocks', tightFnsNonBlank.length, 5);
  eq('consecutive footnote definitions round-trip losslessly',
    tightFnsLex.blocks.map(b => MF.blockRaw(tightFnsLex.li, b)).join(''), tightFnsSrc);
  const tightFnsHtml = tightFnsNonBlank.map(b => MF.renderBlock(tightFnsLex.li, b, {}, 0)).join('');
  ok('every consecutive footnote definition renders its own id and backlink without swallowing the next',
    tightFnsHtml.includes('id="fn-1"') &&
    tightFnsHtml.includes('id="fn-2"') &&
    tightFnsHtml.includes('续行内容') &&
    tightFnsHtml.includes('id="fn-3"') &&
    tightFnsHtml.includes('<hr class="mf-hr">') &&
    !tightFnsHtml.includes('class="mf-fnref"'), tightFnsHtml);

  /* ============ 7i. Virtualizer topOffset breathing margin math ============ */
  const mockScroller = { scrollTop: 0, clientHeight: 400, addEventListener: () => {} };
  const mockContent = { offsetTop: 48, style: { height: '' }, contains: () => false, appendChild: () => {}, insertBefore: () => {} };
  const mockVirt = new MF.Virtualizer({
    scroller: mockScroller,
    content: mockContent,
    estimate: () => 40,
    create: () => {}
  });
  mockVirt.blocks = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, type: 'paragraph' }));
  mockVirt.heights.rebuild(mockVirt.blocks, () => 40);
  eq('virtualizer reads content offsetTop', mockVirt.topOffset(), 48);
  mockScroller.scrollTop = 48 + 120; // scrolled right to block 3 (3 * 40 = 120)
  eq('virtualizer visibleRange accounts for topOffset', mockVirt.visibleRange().first, 3);
  mockScroller.scrollTop = 0;
  eq('virtualizer visibleRange at top starts at block 0', mockVirt.visibleRange().first, 0);
  ok('virtualizer exposes mounted element lookup and iteration',
    typeof MF.Virtualizer.prototype.getMountedElement === 'function' &&
    typeof MF.Virtualizer.prototype.forEachMounted === 'function');
  eq('unmounted blocks have no mounted element', mockVirt.getMountedElement(3), null);
  let renderingDuringPass;
  mockVirt.renderWindow = () => { renderingDuringPass = mockVirt.isRendering(); };
  mockVirt.render();
  ok('virtualizer only reports rendering during the render pass', renderingDuringPass && !mockVirt.isRendering());
  mockVirt.render = () => {};
  // At 17 px, a one-line paragraph estimates to 46.75 px. Leaving even
  // a quarter pixel per mounted predecessor makes the first observer
  // delivery reposition an otherwise unchanged chapter.
  {
    const estimate = () => 46.75;
    const scroller = {scrollTop:0,clientHeight:400,addEventListener:()=>{}};
    const v = new MF.Virtualizer({scroller,content:mockContent,estimate,create:()=>{}});
    v.blocks = Array.from({length:12},(_,id)=>({id,type:'paragraph'}));
    v.heights.rebuild(v.blocks,estimate);
    v.pool = v.blocks.map(()=>({style:{},setAttribute(){},offsetHeight:47}));
    v.render(true);
    eq('first layout keeps the measured height of every 17 px paragraph',v.heights.prefix(8),8*47);
    eq('an unchanged first resize delivery sees no stale estimates',
      [...v.nodes].filter(([i,node])=>node.offsetHeight!==v.heights.get(i)).length,0);
  }
  // Use a deterministic, truncating scroll surface even on machines where
  // the current display happens to round all the sample positions exactly.
  {
    let y = 248;
    const scroller = {clientHeight:400,addEventListener:()=>{},
      get scrollTop() { return y; }, set scrollTop(value) { y = Math.floor(value); }};
    const estimate = b => b.h;
    const v = new MF.Virtualizer({scroller,content:mockContent,estimate,create:()=>{}});
    const rows = Array.from({length:30},(_,id)=>({id,h:id===29 ? 41.75 : 40}));
    const rotated = [rows.at(-1),...rows.slice(0,-1)];
    v.blocks = rows;
    v.heights.rebuild(rows,estimate);
    v.render = () => {};
    const cycle = () => {
      v.replaceRange(rotated,0,rows.length,rotated,i=>i+1);
      v.replaceRange(rows,0,rows.length,rows,i=>i-1);
    };
    for (let i=0;i<12;i++) cycle();
    eq('uneven device pixels do not accumulate through repeated moves and undo', y,248);
    scroller.scrollTop++;
    cycle();
    eq('the reader can move by a single pixel before the next chapter move',y,249);
  }
  mockScroller.scrollTop = 300;
  mockVirt.scrollToIndex(0, 'start');
  eq('scrollToIndex(0, start) restores top breathing margin scrollTop=0', mockScroller.scrollTop, 0);
  mockVirt.scrollToIndex(5, 'start');
  eq('scrollToIndex(5, start) includes topOffset', mockScroller.scrollTop, 48 + 200 - 24);
  mockScroller.scrollTop = mockVirt.heights.total + 48 - 400;
  eq('virtualizer progress reaches 1 at bottom with topOffset', mockVirt.progress(), 1);
  mockVirt.setScrollTop(mockVirt.heights.total + 48 - 400 + 220);
  eq('non-paged setScrollTop preserves bottom breathing-padding scroll positions',
    mockScroller.scrollTop, mockVirt.heights.total + 48 - 400 + 220);
  mockScroller.scrollHeight = 1468;
  const endAt = st => mockVirt._measureAnchor(st,48,true).end;
  ok('late media keeps a rounded bottom and releases it when the reader moves up',
    endAt(1066.857) && !endAt(1059) && !endAt(0));
  mockVirt._point = {end:true,st:1066.857};
  mockScroller.scrollHeight += 180;
  ok('temporary overflow cannot erase the previously sampled bottom',
    endAt(1066.857) && !endAt(1059));
  const resizedEnd = mockVirt._measureAnchor(1066.25,48,true);
  mockScroller.clientHeight = 290;
  mockVirt._restoreAnchor(resizedEnd);
  eq('a fractional zoom and a shorter window retain the measured end', mockScroller.scrollTop,1648-290);
  mockVirt.scrollToIndex(24,'end');
  eq('end alignment puts the final line above the viewport edge', mockScroller.scrollTop,48+25*40-290);

  const longContent = { offsetTop: 48, style: {} };
  let physicalTop = 0;
  const longScroller = {
    clientHeight: 400,
    addEventListener() {},
    get scrollHeight() { return parseInt(longContent.style.height, 10) + 48 + 248; },
    get scrollTop() { return physicalTop; },
    set scrollTop(y) { physicalTop = Math.max(0, Math.min(this.scrollHeight - this.clientHeight, Math.round(y / 2) * 2)); }
  };
  const longVirt = new MF.Virtualizer({ scroller: longScroller, content: longContent, estimate: () => 100 });
  longVirt.requestRender = () => {};
  longVirt.render = () => {};
  const longBlocks = Array.from({ length: 250000 }, (_, id) => ({ id }));
  longVirt.setDocument(null, longBlocks);
  const maxPhysical = longScroller.scrollHeight - longScroller.clientHeight;
  const maxLogical = 25000000 + 48 - longScroller.clientHeight;
  eq('long document caps physical content height', longContent.style.height, '8000000px');
  eq('long document exposes logical max scroll', longVirt.maxScrollTop(), maxLogical);
  const middle = maxLogical / 2;
  longVirt.setScrollTop(middle);
  eq('long document jumps the physical thumb to the middle', longScroller.scrollTop, maxPhysical / 2);
  eq('long document reports logical progress at the middle', longVirt.progress(), 0.5);
  ok('long document scrollBy moves by real pixels', longVirt.scrollBy(21.25));
  eq('long document keeps exact logical position after browser readback', longVirt.getScrollTop(), middle + 21.25);

  longScroller.scrollTop = maxPhysical;
  eq('native bottom reaches logical bottom', longVirt.getScrollTop(), maxLogical);
  eq('logical bottom includes final block in visible range', longVirt.visibleRange().last, longBlocks.length - 1);
  eq('logical bottom progress is 1', longVirt.progress(), 1);
  ok('scrollBy reports no movement beyond logical bottom', !longVirt.scrollBy(100));
  longScroller.scrollTop = maxPhysical / 4;
  eq('large native movement remaps scrollbar proportionally', longVirt.getScrollTop(), longScroller.scrollTop / maxPhysical * maxLogical);
  longScroller.scrollTop = 0;
  eq('native top clears the page offset', longVirt.getScrollTop(), 0);

  longVirt.setScrollTop(maxPhysical - 410);
  const blockIdx = longVirt.visibleRange().first + 1;
  const block = { style: {} };
  const adjacent = { style: {} };
  longVirt.nodes.set(blockIdx, block);
  longVirt.nodes.set(blockIdx + 1, adjacent);
  longVirt._positionNodes();
  const beforeShift = parseFloat(block._lastY) - longScroller.scrollTop;
  longScroller.scrollTop += 30;
  eq('small native delta preserves logical pixels across a page change', longVirt.getScrollTop(), maxPhysical - 380);
  ok('native page change moves thumb away from the edge', longScroller.scrollTop < maxPhysical - 400);
  longVirt._positionNodes();
  eq('repositioned block moves only by native delta', parseFloat(block._lastY) - longScroller.scrollTop, beforeShift - 30);
  eq('adjacent blocks preserve their physical spacing', parseFloat(adjacent._lastY) - parseFloat(block._lastY), 100);
  longVirt.nodes.clear();
  longVirt.setBlocks(longBlocks);
  eq('rebuilding long blocks preserves logical scroll position', longVirt.getScrollTop(), maxPhysical - 380);
  longVirt.setDocument(null, longBlocks.slice(0, 20), true);
  eq('returning to a regular document resets the page offset', longVirt._pageOffset, 0);
  eq('regular content keeps its full CSS height', longContent.style.height, '2000px');
  for (const n of [20,250000]) {
    longVirt.setDocument(null,longBlocks.slice(0,n),true);
    longVirt.setScrollTop(n*50+17);
    const idx = longVirt.visibleRange().first;
    const screen = () => longVirt.topOf(idx)-longVirt.getScrollTop();
    const original = screen();
    // An image above the reader grows. The reader's own paragraph follows.
    longVirt.nodes.set(idx-1,{firstElementChild:{},offsetHeight:420,style:{}});
    longVirt.nodes.set(idx,{firstElementChild:{},offsetHeight:180,style:{}});
    longVirt.invalidateAll();
    eq('passive geometry keeps the original block offset in '+n+' blocks',screen(),original);
    longVirt.nodes.get(idx-1).offsetHeight = 60;
    longVirt.invalidate(idx-1);
    eq('single height change above a reader keeps the same offset in '+n+' blocks',screen(),original);
    longVirt.nodes.clear();
  }

  // The last chapter in a linked book may only have one line. It must fit
  // at the top even when the logical book exceeds the CSS height limit.
  const preview = new MF.Virtualizer({
    scroller:longScroller,content:longContent,readingStart:81,estimate:b=>b.id===81 ? 40 : 100000
  });
  preview.requestRender = preview.render = () => {};
  preview.setDocument(null,Array.from({length:82},(_,id)=>({id})));
  eq('a paged preview keeps the capped height',longContent.style.height,'8000000px');
  preview.setScrollTop(8100000 + 48);
  eq('a paged preview can open at its one-line last chapter',preview.getScrollTop(),8100000 + 48);
  eq('last chapter reaches the bottom of the native thumb',longScroller.scrollTop,maxPhysical);

  /* ============ 7j. Connected multi-paragraph blockquote serialization & round-trip ============ */
  const makeQuoteP = (text, markerText) => {
    const marker = markerText != null ? {
      nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-quote-marker'),
      textContent: markerText, getAttribute: () => null, querySelector: () => null, childNodes: []
    } : null;
    return {
      nodeType: 1, tagName: 'P', classList: makeClassList('mf-p'),
      textContent: (markerText || '') + text,
      getAttribute: () => null,
      querySelector: sel => (sel === ':scope > .mf-quote-marker' ? marker : null),
      childNodes: (marker ? [marker] : []).concat([{ nodeType: 3, nodeValue: text }])
    };
  };
  const makeBq = (children) => ({
    nodeType: 1, tagName: 'BLOCKQUOTE', classList: makeClassList('mf-quote'),
    getAttribute: () => null, querySelector: () => null, childNodes: children
  });
  eq('blockquote multi-paragraph joins with > line',
    MF.viewToMarkdown({ childNodes: [makeBq([makeQuoteP('abc', '> '), makeQuoteP('d', '> ')])] }, { hadNewline: true }),
    '> abc\n>\n> d\n');
  eq('nested blockquote multi-paragraph joins with > > line',
    MF.viewToMarkdown({ childNodes: [makeBq([makeBq([makeQuoteP('abc', '> > '), makeQuoteP('d', '> > ')])])] }, { hadNewline: true }),
    '> > abc\n> >\n> > d\n');
  eq('nested-to-outer blockquote paragraphs join with common > line',
    MF.viewToMarkdown({ childNodes: [makeBq([makeBq([makeQuoteP('inner', '> > ')]), makeQuoteP('outer', '> ')])] }, { hadNewline: true }),
    '> > inner\n>\n> outer\n');
  eq('unquoted paragraph inside blockquote breaks cleanly with blank line',
    MF.viewToMarkdown({ childNodes: [makeBq([makeQuoteP('quoted', '> '), makeQuoteP('plain', '')])] }, { hadNewline: true }),
    '> quoted\n\nplain\n');
  for (const gap of ['\n\n', '\r\n \t\r\n', '\n\n\n']) {
    const separate = MF.lex('> abc' + gap + '> d');
    eq('unmarked gap separates quote containers ' + JSON.stringify(gap),
      separate.blocks.map(b => b.type).join(' '), 'quote blank quote');
    eq('export keeps independent quote bars ' + JSON.stringify(gap),
      MF.renderDocument(separate.li, separate.blocks, {}).split('<blockquote').length - 1, 2);
  }
  const qConnected = MF.lex('> abc\n>\n> d\n');
  eq('connected quote lexes as a single quote block', qConnected.blocks.filter(b => b.type !== 'blank').length, 1);
  eq('connected quote renders one blockquote with two paragraphs',
    MF.renderBlock(qConnected.li, qConnected.blocks[0], {}, 0),
    '<blockquote class="mf-quote"><p class="mf-p">abc</p><p class="mf-p">d</p></blockquote>');

  const makeInlineEl = (tag, text, attrs) => ({
    nodeType: 1, tagName: tag, textContent: text,
    classList: { contains: () => false },
    getAttribute: k => (attrs && Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
    hasAttribute: k => !!(attrs && Object.prototype.hasOwnProperty.call(attrs, k)),
    querySelector: () => null,
    childNodes: [{ nodeType: 3, nodeValue: text }]
  });
  const tableNode = Object.assign(makeInlineEl('TABLE', ''), { dataset: {}, rows: [['A','B'], ['one','two']].map(values => ({
    dataset: {}, cells: values.map(v => Object.assign(makeInlineEl('TD', v), { style: {} }))
  })) });
  const tableSource = ['A | B', '---|---', '|  one |two| hidden\\|value |'];
  MF.snapshotTable(tableNode, tableSource, {});
  tableNode.rows[1].cells[0].childNodes[0].nodeValue = 'edited';
  eq('visible edit preserves hidden column, delimiter and spacing', MF.viewToMarkdown({ childNodes: [tableNode] }),
    tableSource.join('\n').replace('one','edited') + '\n');
  for (const delimiter of ['--  | \t-------- ', '| --  | \t--------  |']){
    const lines=[tableSource[0],delimiter,tableSource[2]];
    const heading=tableNode.rows[0].cells[1];
    tableNode.rows[1].cells[0].childNodes[0].nodeValue='one';
    MF.snapshotTable(tableNode,lines,{});
    tableNode.rows[1].cells[0].childNodes[0].nodeValue='edited';
    for (const [alignment,rule] of [['center',':--------:'],['right','--------:'],['left',':--------'],['','--------']]){
      heading.style.textAlign=alignment;
      eq('only alignment colons change for '+alignment+' in '+delimiter,
        MF.viewToMarkdown({childNodes:[tableNode]}),lines.join('\n').replace('one','edited').replace('--------',rule)+'\n');
    }
  }
  for (const row of tableNode.rows) row.cells.pop();
  ok('column deletion retains surplus cells', MF.viewToMarkdown({ childNodes: [tableNode] }).includes('hidden\\|value'));
  const makeInlineP = children => ({
    nodeType: 1, tagName: 'P', textContent: children.map(c => c.nodeValue || c.textContent || '').join(''),
    classList: { contains: () => false },
    getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
    childNodes: children
  });
  {
    const word = text => ({nodeType:3,nodeValue:text});
    const write = (...children) => MF.inlineMarkdown(makeInlineP(children),{});
    for (const name of ['foo_bar','a_b_12','A__2','a_b__c','𠮷 foo_bar 🚣']) {
      eq('word retains literal source spelling '+name,write(word(name)),name);
    }
    const marker = cls => ({...makeInlineEl('SPAN','_'),classList:{contains:name => name === cls}});
    eq('a deliberately escaped underscore stays escaped',
      write(word('a'),marker('mf-escape'),word('b')),'a\\_b');
    const literal = write(marker('mf-raw-delim'),word('foo_bar'),marker('mf-raw-delim'));
    eq('editing a neighbour must not turn literal underscores into italic text',
      MF.inline.render(literal),'_foo_bar_');
    eq('a word edge still needs quoting',write(word('a_ b')),'a\\_ b');
    eq('a triple underscore can open combined emphasis',write(word('a___b')),'a\\_\\_\\_b');
    const run = (text='___',raw='___') => ({...makeInlineEl('SPAN',text),dataset:{mfWordRun:raw}});
    ok('a literal triple has a live-only source hint',
      MF.inline.render('a___b',{live:true}).includes('data-mf-word-run="___"'));
    eq('a literal triple has no exported wrapper',MF.inline.render('a___b'),'a___b');
    eq('paired triples still match before literal recovery',MF.inline.render('a___b___c'),
      'a<strong><em>b</em></strong>c');
    eq('preserve an old triple when its neighbour changes',write(word('新 a'),run(),word('b')),'新 a___b');
    eq('the browser may insert text at a source hint edge',write(word('a'),run('文___'),word('b')),'a文___b');
    eq('a longer literal run retains its exact spelling',write(word('a'),run('_____','_____'),word('b')),'a_____b');
    eq('after a newline removing the neighbours must not create a rule',
      write(word('前\n'),run()),'前\n\\_\\_\\_');
    eq('a changed triple loses its source hint',write(word('a'),run('__'),word('b')),'a\\_\\_b');
    eq('removing both neighbours must not create a rule',write(run()),'\\_\\_\\_');
    const delim = text => ({...makeInlineEl('SPAN',text),classList:{contains:name => name === 'mf-raw-delim'}});
    eq('escaping the middle must not activate outer italics',
      write(delim('_'),word('a'),run(),word('b'),delim('_')),'_a___b_');
    eq('removing a space must not activate a new emphasis pair',
      write(word('a'),run(),word('b'),delim('___'),word('c')),'a\\_\\_\\_b___c');
    eq('only guard the run that became emphasis when removing a space',
      write(word('a'),marker('mf-escape'),run('__','__'),word('x 甲 a'),run(),word('b'),delim('___'),word('c')),
      'a\\___x 甲 a\\_\\_\\_b___c');
    eq('escaped and unescaped parts of one triple stay separate',
      write(word('a'),marker('mf-escape'),run('__','__'),word('b')),'a\\___b');
    const under = (tag,open,text) => ({...makeInlineEl(tag,text,{'data-mf-open':open,'data-mf-close':open}),
      dataset:{mfOpen:open,mfClose:open}});
    eq('keep an old literal after a closing pair',write(under('STRONG','__','a_b'),run('_','_'),word('x')),'__a_b___x');
    for (const [inner,want] of [['a_b','a_b'],['a__b','a__b'],['a_','a\\_'],['__','\\_\\_']]) {
      const strong = under('STRONG','__',inner),em = under('EM','_',inner);
      strong.childNodes = [em];
      em.parentElement = strong;
      eq('combined underscores retain only safe interior runs '+inner,write(strong),'___'+want+'___');
    }
    eq('a single underscore inside underscore emphasis is quoted',
      write(makeInlineEl('EM','a_b',{'data-mf-open':'_','data-mf-close':'_'})),'_a\\_b_');
    eq('a single underscore is safe inside double underscores',
      write(makeInlineEl('STRONG','a_b',{'data-mf-open':'__','data-mf-close':'__'})),'__a_b__');
    eq('a double underscore must not close bold text early',
      write(makeInlineEl('STRONG','a__b',{'data-mf-open':'__','data-mf-close':'__'})),'__a\\_\\_b__');
    eq('public literal quoting still protects every typed underscore',
      MF.escapeMarkdownText('a_b _x_'),'a\\_b \\_x\\_');
  }
  eq('serializer drops bold when custom delimiters are empty or zero-width spaces',
    MF.viewToMarkdown({ childNodes: [makeInlineP([makeInlineEl('STRONG', 'XXX', { 'data-mf-open': '\u200b', 'data-mf-close': '' })])] }, { hadNewline: true }),
    'XXX\n');
  eq('serializer preserves valid custom bold delimiters after stripping zero-width spaces',
    MF.viewToMarkdown({ childNodes: [makeInlineP([makeInlineEl('STRONG', 'XXX', { 'data-mf-open': '\u200b__', 'data-mf-close': '__\u200b' })])] }, { hadNewline: true }),
    '__XXX__\n');

  const makeRefNode = (tag, text, label, style, extra = {}) => makeInlineEl(tag, text, {
    'data-mf-ref': label,
    'data-mf-ref-style': style,
    [tag === 'IMG' ? 'src' : 'href']: dataImage,
    title: 'Resolved title',
    ...extra
  });
  const boldRef = makeRefNode('A', 'details', ' Read \t ME ', 'full');
  boldRef.childNodes = [makeInlineEl('STRONG', 'details')];
  const refMarkdown = MF.viewToMarkdown({ childNodes: [makeInlineP([
    boldRef,
    { nodeType: 3, nodeValue: ' ' },
    makeRefNode('IMG', '', 'SNAP', 'full', { alt: '' }),
    { nodeType: 3, nodeValue: ' ' },
    makeRefNode('IMG', '', 'sNaP', 'collapsed', { alt: 'sNaP' }),
    { nodeType: 3, nodeValue: ' ' },
    makeRefNode('IMG', '', 'snap', 'shortcut', { alt: 'snap' }),
    { nodeType: 3, nodeValue: ' ' },
    makeRefNode('A', 'Read ME', 'Read ME', 'collapsed'),
    { nodeType: 3, nodeValue: ' ' },
    makeRefNode('A', 'Read ME', 'Read ME', 'shortcut')
  ])] }, { hadNewline: false });
  eq('serializer writes all reference styles without resolved data or title', refMarkdown,
    '[**details**][ Read \t ME ] ![][SNAP] ![sNaP][] ![snap] [Read ME][] [Read ME]');
  const serializeInline = node => MF.viewToMarkdown({ childNodes: [node] }, { hadNewline: false });
  for (const [target,edited] of [
    ['(./a.md)','(./b.md)'], ['(  <./a.md>  \'题\'  )','(  <./b.md>  \'题\'  )'],
    ['(<>)','(<./b.md>)'], ['(./a.md  "题")','(./b.md  "题")']
  ]) {
    const attrs = {'data-mf-link-source':target,href:'file:///D:/a.md',title:target.includes('题')?'题':null};
    eq('writing a link label preserves its original target '+target,
      serializeInline(makeInlineEl('A','新',attrs)),'[新]'+target);
    eq('only the edited URL changes '+target,
      serializeInline(makeInlineEl('A','新',{...attrs,'data-mf-url':'./b.md'})),'[新]'+edited);
    const image = {alt:'图',...attrs,'data-mf-url':'./b.md'};
    eq('images preserve their own brackets and title spacing '+target,
      serializeInline(makeInlineEl('IMG','',image)),'![图]'+edited);
  }
  eq('typing before a link leaves its unedited delimiters implicit',
    serializeInline(makeInlineEl('A','乙',{href:'./page','data-mf-open':'['})), '[乙](./page)');
  eq('serializer preserves original markup in a collapsed label',
    serializeInline(makeRefNode('A', 'text', '__text__', 'collapsed', { 'data-mf-ref-original': 'text' })), '[__text__][]');
  for (const style of ['shortcut', 'collapsed']) {
    eq('edited reference keeps target ' + style, serializeInline(makeRefNode('A', 'new', 'old', style)), '[new][old]');
  }
  eq('serializer re-escapes brackets in full reference text',
    serializeInline(makeRefNode('A', 'a]b', 'snap', 'full')), '[a\\]b][snap]');
  for (const [name,body,want] of [
    ['pairs','[1] 与 [2]','[1] 与 [2]'],['mixed','][1][','\\][1]\\['],
    ['image','![图](a.png)','!\\[图\\](a.png)']
  ]) {
    eq('plain caption brackets '+name,
      serializeInline(makeRefNode('A',body,'snap','full')),'['+want+'][snap]');
  }
  eq('serializer re-escapes brackets in full reference alt',
    serializeInline(makeRefNode('IMG', '', 'snap', 'full', { alt: 'a]b' })), '![a\\]b][snap]');
  {
    const label = 'a\\Q', raw = '![a\\Q][r]';
    const image = alt => makeRefNode('IMG','','r','full',{alt,'data-mf-ref-original':label});
    const refs = {r:{url:'./图.png',title:'题'}};
    ok('live image keeps the spelling of its own first label',
      MF.inline.render(raw,{live:true,refs}).includes('data-mf-ref-original="a\\Q"'));
    ok('reference image source metadata stays out of clipboard and export',
      ['forClipboard','forExport'].every(mode =>
        !MF.inline.render(raw,{live:true,refs,[mode]:true}).includes('data-mf-ref-original')));
    eq('reference alt keeps an existing literal slash',serializeInline(image(label)),raw);
    eq('changing a neighbour preserves a literal slash',serializeInline(image('舟'+label)),'![舟a\\Q][r]');
    eq('a trailing slash cannot consume the closing bracket',serializeInline(image('a\\')),'![a\\\\][r]');
    eq('a new slash is quoted',serializeInline(image('水\\尺')),'![水\\\\尺][r]');
    eq('a slash before a new bracket is quoted too',serializeInline(image('a\\]')),'![a\\\\\\]][r]');
    for (const style of ['collapsed','shortcut']) {
      eq('a literal slash preserves the '+style+' form',
        serializeInline(makeRefNode('IMG','',label,style,{alt:label})),'![a\\Q]'+(style==='collapsed'?'[]':''));
    }
    const cell = node => MF.inlineMarkdown(makeInlineP([node]),{table:true});
    eq('an image label cannot split a table cell',cell(makeInlineEl('IMG','',{alt:'水|尺',src:'a.png'})),'![水\\|尺](a.png)');
    eq('both image labels escape table pipes',
      cell(makeRefNode('IMG','','图|一','full',{alt:'水|尺'})),'![水\\|尺][图\\|一]');
  }
  {
    const image = (alt,raw) => makeInlineEl('IMG','',{alt,src:'right.png','data-mf-alt-source':raw});
    eq('new bracket followed by parentheses is literal image text',
      serializeInline(image('a](other)',null)),'![a\\](other)](right.png)');
    eq('a literal slash before a closing bracket needs its own escape',
      serializeInline(image('a\\](other)',null)),'![a\\\\\\](other)](right.png)');
    eq('preserve balanced brackets in an untouched image',
      serializeInline(image('图 [尺](other)','图 [尺](other)')),'![图 [尺](other)](right.png)');
    for (const mode of ['forClipboard','forExport','forPlainText']) {
      ok('direct image spelling stays local to the editor '+mode,
        !MF.inline.render('![a\\]b](x.png)',{live:true,[mode]:true}).includes('data-mf-alt-source'));
    }
  }
  eq('serializer honors anchor editor delimiters when a reference is explicitly opened',
    serializeInline(makeRefNode('A', 'details', 'snap', 'full', {
      'data-mf-open': '[', 'data-mf-sep': '](', 'data-mf-close': ')', 'data-mf-url': './edited.md', title: null
    })), '[details](./edited.md)');

  /* ============ 7k. Inline-run grouping in blockquote/list/fragment & nested bold dedup ============ */
  const makeDelimSpan = (role, txt) => ({
    nodeType: 1, tagName: 'SPAN', textContent: txt,
    classList: makeClassList('mf-delimiter', 'mf-delimiter-' + role),
    getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
    childNodes: [{ nodeType: 3, nodeValue: txt }]
  });
  eq('blockquote with direct bold + text children stays a single quoted paragraph',
    MF.viewToMarkdown({
      childNodes: [makeBq([
        makeDelimSpan('open', '**'),
        makeInlineEl('STRONG', '“神主”为物质凭依物'),
        makeDelimSpan('close', '**'),
        { nodeType: 3, nodeValue: '，亦即后世通称的“木主”。' }
      ])]
    }, { hadNewline: true }),
    '> **“神主”为物质凭依物**，亦即后世通称的“木主”。\n');
  eq('list item with direct bold + text children stays a single item without splitting',
    MF.viewToMarkdown({
      childNodes: [{
        nodeType: 1, tagName: 'UL', classList: makeClassList('mf-list'),
        getAttribute: () => null, querySelector: () => null,
        children: [{
          nodeType: 1, tagName: 'LI', classList: makeClassList('mf-li'),
          getAttribute: () => null, querySelector: () => null,
          childNodes: [
            makeInlineEl('STRONG', '加粗项'),
            { nodeType: 3, nodeValue: '，后续说明' }
          ]
        }],
        childNodes: []
      }]
    }, { hadNewline: true }),
    '- **加粗项**，后续说明\n');
  eq('fragment with direct bold + text siblings serializes as one paragraph',
    MF.viewToMarkdown({
      childNodes: [
        makeDelimSpan('open', '**'),
        makeInlineEl('STRONG', '加粗部分'),
        makeDelimSpan('close', '**'),
        { nodeType: 3, nodeValue: '，普通正文' }
      ]
    }, { hadNewline: false }),
    '**加粗部分**，普通正文');
  {
    const text = nodeValue => ({nodeType:3,nodeValue});
    for (const [kind,tag,normal,other] of [
      ['bold','STRONG','**','__'],['italic','EM','*','_'],['strike','DEL','~~','~']
    ]) {
      const attrs = mark => mark === normal ? {} : {'data-mf-open':mark,'data-mf-close':mark};
      for (const [outer,inner] of [[normal,other],[other,normal]]) {
        const prefix = kind === 'strike' ? '前 ' : '', suffix = prefix ? ' 后' : '';
        const raw = outer+prefix+inner+'舟'+inner+suffix+outer;
        ok('live rendering identifies the authored inner '+raw,
          MF.inline.render(raw,{live:true}).includes('data-mf-style-parent="'+outer+' '+inner+'"'));
        ok('the style parent stays out of exports and copies '+raw,
          ['forClipboard','forExport','forPlainText'].every(mode =>
            !MF.inline.render(raw,{live:true,[mode]:true}).includes('data-mf-style-parent')));
        const wrap = extra => ({...makeInlineEl(tag,prefix+'舟'+suffix,attrs(outer)),childNodes:[
          text(prefix),makeInlineEl(tag,'舟',{...attrs(inner),...extra}),text(suffix)
        ]});
        eq('authored alternate markers survive '+raw,
          serializeInline(wrap({'data-mf-style-parent':outer+' '+inner})),raw);
        eq('a newly added duplicate semantic tag still collapses '+raw,
          serializeInline(wrap({})),outer+prefix+'舟'+suffix+outer);
        const plan = MF.inlineStylePlan(raw,kind,{});
        eq('forcing the active style keeps source '+raw,plan.build(false),raw);
        eq('removing the whole style strips both layers '+raw,plan.build(true),prefix+'舟'+suffix);
      }
    }
    for (const [triple,tag,inner] of [
      ['***','STRONG','**'],['***','EM','*'],['___','STRONG','__'],['___','EM','_']
    ]) {
      const raw = triple+'前 '+inner+'舟'+inner+' 后'+triple;
      const attrs = mark => ({'data-mf-open':mark,'data-mf-close':mark});
      const child = makeInlineEl(tag,'舟',{...attrs(inner),'data-mf-style-parent':inner+' '+inner});
      const italic = {...makeInlineEl('EM','前 舟 后',attrs(triple[0])),
        childNodes:[text('前 '),child,text(' 后')]};
      const both = {...makeInlineEl('STRONG','前 舟 后',attrs(triple.slice(1))),childNodes:[italic]};
      ok('a triple marker may enclose the same style '+raw,
        MF.inline.render(raw,{live:true}).includes('data-mf-style-parent="'+inner+' '+inner+'"'));
      eq('identical source markers can nest inside a combined style '+raw,
        serializeInline(both),raw);
    }
    eq('forcing bold over a mixed selection makes only one wrapper',
      MF.inlineStylePlan('甲**__乙__**丙','bold',{}).build(false),'**甲乙丙**');
  }
  eq('nested strong tags collapse to single ** delimiters instead of ****',
    MF.viewToMarkdown({
      childNodes: [makeInlineP([{
        nodeType: 1, tagName: 'STRONG', textContent: '双重加粗',
        classList: { contains: () => false },
        getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
        childNodes: [makeInlineEl('STRONG', '双重加粗')]
      }])]
    }, { hadNewline: true }),
    '**双重加粗**\n');
  eq('bold span inside strong collapses to single ** delimiters',
    MF.viewToMarkdown({
      childNodes: [makeInlineP([{
        nodeType: 1, tagName: 'STRONG', textContent: '加粗文本',
        classList: { contains: () => false },
        getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
        childNodes: [{
          nodeType: 1, tagName: 'SPAN', textContent: '加粗文本',
          style: { fontWeight: '700' },
          classList: { contains: () => false },
          getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
          childNodes: [{ nodeType: 3, nodeValue: '加粗文本' }]
        }]
      }])]
    }, { hadNewline: true }),
    '**加粗文本**\n');

  /* ============ 7l. Blockquote blank lines render & serialization round-trip ============ */
  const makeEmptyQuoteP = (markerText) => {
    const marker = markerText != null ? {
      nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-quote-marker'),
      textContent: markerText, getAttribute: () => null, querySelector: () => null, childNodes: []
    } : null;
    const br = {
      nodeType: 1, tagName: 'BR', classList: makeClassList(),
      textContent: '', getAttribute: () => null, querySelector: () => null, childNodes: []
    };
    const p = {
      nodeType: 1, tagName: 'P', classList: makeClassList('mf-p'),
      textContent: markerText || '',
      getAttribute: () => null,
      querySelector: sel => (sel === ':scope > .mf-quote-marker' ? marker : null),
      childNodes: (marker ? [marker] : []).concat([br])
    };
    br.parentElement = p;
    return p;
  };
  eq('quote with 2 blank > lines renders 1 empty paragraph between a and b',
    R('> a\n>\n>\n> b\n'),
    '<blockquote class="mf-quote"><p class="mf-p">a</p><p class="mf-p"><br></p><p class="mf-p">b</p></blockquote>');
  // Each set bit represents a paragraph containing text. An empty paragraph
  // retains its space after the last marker across a render/serialize cycle.
  for (let depth = 1; depth <= 4; depth++) {
    const marker = '> '.repeat(depth);
    for (const sep of ['\n','\n'+marker.trim()+'\n']) {
      for (const parts of [['甲',''],['','乙'],['甲','','乙'],['甲','','','乙']]) {
        const raw = parts.map(s => marker+s).join(sep), tight = sep === '\n';
        const rows = [];
        MF.visitQuote(raw.split('\n'),{},null,b => rows.push(b));
        eq('quote tight boundaries '+JSON.stringify(raw),JSON.stringify(rows.map(b => !!b.quoteTight)),
          JSON.stringify(parts.map((_,i) => i > 0 && tight)));
        let children = parts.map((s,i) => Object.assign(s ? makeQuoteP(s,marker) : makeEmptyQuoteP(marker),
          {dataset:{mfQuoteEmpty:s ? undefined : '1', mfQuoteTight:rows[i].quoteTight ? '1' : undefined}}));
        for (let d = 0; d < depth; d++) children = [makeBq(children)];
        eq('quote continuation round trip '+JSON.stringify(raw),
          MF.viewToMarkdown({childNodes:children},{hadNewline:false}),raw);
      }
    }
    for (let mask = 0; mask < 32; mask++) {
      const parts = Array.from({length:5},(_,i) => mask & (1 << i) ? '文'+i : '');
      const raw = parts.map(s => marker+s).join('\n'+marker.trim()+'\n');
      const rows = [];
      MF.visitQuote(raw.split('\n'),{},null,(b,node,d,start,end) => rows.push([d,start,end,b.type]));
      eq('quote source spans '+depth+'/'+mask, JSON.stringify(rows),
        JSON.stringify(parts.map((s,i) => [depth,2*i,2*i+1,s ? 'paragraph' : 'blank'])));
      let children = parts.map(s => s ? makeQuoteP(s,marker) :
        Object.assign(makeEmptyQuoteP(marker),{dataset:{mfQuoteEmpty:'1'}}));
      for (let n = 0; n < depth; n++) children = [makeBq(children)];
      eq('quote explicit blank round trip '+depth+'/'+mask,
        MF.viewToMarkdown({childNodes:children},{hadNewline:false}),raw);
    }
  }
  eq('quote with 3 blank > lines renders 2 empty paragraphs between a and b',
    R('> a\n>\n>\n>\n> b\n'),
    '<blockquote class="mf-quote"><p class="mf-p">a</p><p class="mf-p"><br></p><p class="mf-p"><br></p><p class="mf-p">b</p></blockquote>');
  eq('quote with leading blank > line renders leading empty paragraph',
    R('>\n> a\n'),
    '<blockquote class="mf-quote"><p class="mf-p"><br></p><p class="mf-p">a</p></blockquote>');
  eq('quote with trailing blank > line renders trailing empty paragraph',
    R('> a\n>\n'),
    '<blockquote class="mf-quote"><p class="mf-p">a</p><p class="mf-p"><br></p></blockquote>');
  eq('nested quote preserves blank > > lines visually',
    R('> > a\n> >\n> >\n> >\n> > b\n'),
    '<blockquote class="mf-quote"><blockquote class="mf-quote"><p class="mf-p">a</p><p class="mf-p"><br></p><p class="mf-p"><br></p><p class="mf-p">b</p></blockquote></blockquote>');
  eq('serializer preserves 1 empty paragraph inside quote as 2 blank > lines',
    MF.viewToMarkdown({ childNodes: [makeBq([makeQuoteP('a', '> '), makeEmptyQuoteP('> '), makeQuoteP('b', '> ')])] }, { hadNewline: true }),
    '> a\n>\n>\n> b\n');
  eq('serializer preserves 2 empty paragraphs inside quote as 3 blank > lines',
    MF.viewToMarkdown({ childNodes: [makeBq([makeQuoteP('a', '> '), makeEmptyQuoteP('> '), makeEmptyQuoteP('> '), makeQuoteP('b', '> ')])] }, { hadNewline: true }),
    '> a\n>\n>\n>\n> b\n');
  eq('serializer preserves leading empty paragraph inside quote',
    MF.viewToMarkdown({ childNodes: [makeBq([makeEmptyQuoteP('> '), makeQuoteP('a', '> ')])] }, { hadNewline: true }),
    '>\n> a\n');
  eq('serializer preserves trailing empty paragraph inside quote',
    MF.viewToMarkdown({ childNodes: [makeBq([makeQuoteP('a', '> '), makeEmptyQuoteP('> ')])] }, { hadNewline: true }),
    '> a\n>\n');
  eq('serializer preserves nested quote empty paragraphs',
    MF.viewToMarkdown({ childNodes: [makeBq([makeBq([makeQuoteP('a', '> > '), makeEmptyQuoteP('> > '), makeEmptyQuoteP('> > '), makeQuoteP('b', '> > ')])])] }, { hadNewline: true }),
    '> > a\n> >\n> >\n> >\n> > b\n');
  eq('serializer preserves single empty quote line',
    MF.viewToMarkdown({ childNodes: [makeBq([makeEmptyQuoteP('> ')])] }, { hadNewline: true }),
    '>\n');
  ok('loose list does not emit extra empty <p><br></p> paragraphs',
    !R('- one\n\n\n- two\n').includes('<p class="mf-p"><br></p>'));

  /* ============ 7m. HeightMap.splice preserves measured heights for matching block ids ============ */
  const hmSplice = new MF.HeightMap(0);
  hmSplice.rebuild([{ id: 10 }, { id: 20 }, { id: 30 }], () => 40);
  hmSplice.set(1, 520); // measured tall blockquote
  hmSplice.splice(1, 1, [{ id: 20 }, { id: 21 }, { id: 22 }], b => (b.id === 21 ? 0 : 44));
  eq('HeightMap.splice keeps measured height of preserved block id', hmSplice.get(1), 520);
  eq('HeightMap.splice estimates newly inserted blocks', [hmSplice.get(2), hmSplice.get(3)].join(','), '0,44');
  eq('HeightMap.splice keeps prefix sum of trailing block accurate', hmSplice.prefix(4), 40 + 520 + 0 + 44);

  /* ============ 7o. Top-level blank line expansion & byte-exact round-trip ============ */
  const expandAndRoundTrip = (src) => {
    const lexed = MF.lex(src);
    const expanded = MF.expandBlankBlocks(lexed.li, lexed.blocks);
    const emptyCount = expanded.filter(b => b.empty).length;
    const roundTrip = expanded.map(b => (b.empty && !b.raw) ? '' : MF.blockText(lexed.li, b)).join('');
    return { emptyCount, roundTrip, count: expanded.length, rawCount: lexed.blocks.length };
  };
  const exNorm = expandAndRoundTrip('### 神主不是什么\n\n### 神主是什么\n');
  eq('single blank separator adds 0 empty blocks and round-trips', exNorm.emptyCount === 0 && exNorm.count === exNorm.rawCount && exNorm.roundTrip === '### 神主不是什么\n\n### 神主是什么\n', true);
  const exOne = expandAndRoundTrip('### 神主不是什么\n\n\n### 神主是什么\n');
  eq('2 blank lines between headings expand to 1 empty paragraph and round-trip', exOne.emptyCount === 1 && exOne.roundTrip === '### 神主不是什么\n\n\n### 神主是什么\n', true);
  const exCrlf = expandAndRoundTrip('### 神主不是什么\r\n\r\n\r\n\r\n### 神主是什么\r\n');
  eq('3 CRLF blank lines between headings expand to 2 empty paragraphs with lossless CRLF', exCrlf.emptyCount === 2 && exCrlf.roundTrip === '### 神主不是什么\r\n\r\n\r\n\r\n### 神主是什么\r\n', true);
  const exLead = expandAndRoundTrip('\n\n# 标题\n');
  eq('2 leading blank lines expand to 2 empty paragraphs and round-trip', exLead.emptyCount === 2 && exLead.roundTrip === '\n\n# 标题\n', true);
  const exTrail = expandAndRoundTrip('# 标题\n\n\n');
  eq('2 trailing blank lines expand to 2 empty paragraphs and round-trip', exTrail.emptyCount === 2 && exTrail.roundTrip === '# 标题\n\n\n', true);
  const exOnlyNl = expandAndRoundTrip('\n');
  eq('single-newline blank doc expands to 2 empty paragraphs and round-trips', exOnlyNl.emptyCount === 2 && exOnlyNl.roundTrip === '\n', true);

  /* ============ 8. Rich history grouping and branch handling ============ */
  class HeadlessEditor extends MF.Editor { bind() {} }
  const host = Object.freeze({ doc: {}, viewport: {}, ui: {}, window: {} });
  const editor = new HeadlessEditor(host);
  ok('editor takes four explicit capabilities from its host',
    Object.keys(host).every(key => editor[key] === host[key]) &&
    !('app' in editor) && !('dirtyBefore' in editor));
  eq('new editor has no uncommitted changes', editor.hasUncommittedChanges(), false);
  editor.editing = 0;
  editor.rich = true;
  const view = {};
  const entry = (text, structure = 'P') => ({ html: structure + ':' + text, text, structure, caret: null });
  editor.activeView = () => view;
  const history = { idx: 0, entries: [entry('')], pos: 0, lastAt: 0, lastKind: null };
  editor._draftHistory = history;
  let nextEntry;
  editor.captureRichSnapshot = () => nextEntry;
  const record = (text, kind = 'insert', structure = 'P', forceNew = false) => {
    nextEntry = entry(text, structure);
    editor.recordDraftHistory({ kind, forceNew });
  };
  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  try {
    record('a');
    now += 449;
    record('ab');
    eq('a 449ms typing pause coalesces without overwriting the original', history.entries.map(e => e.text).join('|'), '|ab');
    record('ab，');
    record('ab，c');
    record('ab，cd');
    eq('punctuation breaks rich typing groups on both sides', history.entries.map(e => e.text).join('|'), '|ab|ab，|ab，cd');
    record('ab，cd ');
    record('ab，cd e');
    eq('whitespace breaks rich typing groups', history.entries.map(e => e.text).slice(-2).join('|'), 'ab，cd |ab，cd e');
    now += 450;
    record('ab，cd ef');
    eq('a 450ms pause starts a new rich typing group', history.entries.map(e => e.text).slice(-2).join('|'), 'ab，cd e|ab，cd ef');
    record('ab，cd efg', 'insert', 'P,STRONG');
    eq('DOM structure changes force a new history entry', history.entries[history.pos - 1].structure, 'P');
    record('ab，cd ef', 'structural', 'P', true);
    record('ab，cd e', 'delete');
    record('ab，cd ', 'delete');
    eq('rapid deletion coalesces separately from structural edits', history.entries.map(e => e.text).slice(-2).join('|'), 'ab，cd ef|ab，cd ');
    record('ab，cd ', 'delete');
    eq('identical rich HTML does not add another entry', history.entries.map(e => e.text).slice(-2).join('|'), 'ab，cd ef|ab，cd ');
    history.pos--;
    record('ab，cd efZ', 'insert');
    eq('editing after undo discards the rich redo branch', history.entries.map(e => e.text).slice(-2).join('|'), 'ab，cd ef|ab，cd efZ');
    eq('new rich branch is positioned at its tip', history.pos, history.entries.length - 1);
    for (let i = 0; i < 210; i++) record(String(i), 'structural', 'P', true);
    eq('rich history is bounded at 200 entries', history.entries.length, 200);
    eq('rich history cap preserves the clean baseline', history.entries[0].text, '');
    eq('rich history cap keeps the newest entry current', history.entries[history.pos].text, '209');
  } finally {
    Date.now = originalNow;
  }

  /* ============ Document block edits, independent of the browser shell ============ */
  const fs = require('node:fs');
  const vm = require('node:vm');
  const shell = { MF, PF: {}, performance, queueMicrotask, clearTimeout,
    document: { readyState: 'loading', addEventListener() {} } };
  shell.window = shell;
  shell.globalThis = shell;
  for (const mod of ['../js/document-model.js', '../js/document-session.js', '../js/commands.js', '../js/app.js', '../js/document-view.js', '../js/app-save.js', '../js/app-document.js', '../js/app-navigation.js', '../js/math-sheet.js', '../js/app-export.js', '../js/app-status.js', '../js/selection-tools.js', '../js/app-menus.js', '../js/app-window-bar.js', '../js/app-panels.js', '../js/app-settings.js', '../js/app-guide.js', '../js/app-tips.js', '../js/app-notes.js', '../js/app-toolbar.js', '../js/app-chrome.js']) {
    vm.runInNewContext(fs.readFileSync(require.resolve(mod), 'utf8'), shell);
  }
  ok('MF.App and MF.Editor expose modular prototypes cleanly',
    typeof shell.MF.App === 'function' && typeof shell.MF.App.prototype.applyBatchReplace === 'function' &&
    typeof shell.MF.App.prototype.destroy === 'function' && typeof MF.Editor.prototype.applyDraftHistory === 'function' &&
    typeof MF.Editor.prototype.extractDocSelectionPayload === 'function' && typeof MF.Editor.prototype.handleTableAction === 'function' &&
    typeof MF.Editor.computePasteSpaces === 'function');
  eq('DocumentModel exposes blockCount', typeof MF.DocumentModel.prototype.blockCount, 'function');
  ok('App no longer exposes peekHistory to Editor',
    !/\bpeekHistory\b/.test(MF.App.prototype.init.toString()));
  const inert = () => {};
  function engine(source) {
    const app = new shell.MF.App();
    app.doc.load(source);
    app.editor = { isEditing: () => false, hasUncommittedChanges: () => false, hasDocSelection: () => false, clearDocSelection: inert };
    let scrollTop = 0;
    app.virt = {
      replaceRange: inert, setDocument: inert, render: inert,
      getScrollTop: () => scrollTop,
      setScrollTop: y => { scrollTop = y; }
    };
    app.updateChrome = app.updateTitle = app.updateStatus = app.scheduleOutline =
      app.scheduleCounts = app.scheduleAutoSave = app.toast = inert;
    return app;
  }

  {
    const assert = require('node:assert/strict');
    const a = engine('- first\n- second\n\n[ref]: https://example.org\n');
    const list = a.blocks[0], text = a.doc.serialize(), id = list.id;
    const descriptor = Object.getOwnPropertyDescriptor(a.blocks, '0');
    for (const mutate of [
      () => a.blocks.push(list), () => a.blocks.splice(0, 1),
      () => { a.blocks.length = 0; }, () => { list.id = -1; },
      () => { descriptor.value.raw = 'poison'; }, () => { delete list.items[0].start; },
      () => { a.refs.ref.url = 'poison'; }, () => Object.defineProperty(list, 'id', { value: -1 }),
      () => Object.setPrototypeOf(list, {}), () => Object.freeze(a.blocks)
    ]) assert.throws(mutate, /read-only/);
    ok('document views reject array, nested list, reference and descriptor mutations',
      a.doc.serialize() === text && a.doc.getBlock(0).id === id && a.doc.refs.ref.url === 'https://example.org' &&
      a.blocks[0] === list && !Object.isFrozen(a.doc.blocks) && !Object.isFrozen(a.doc.getBlock(0)));
    ok('indexes expose queries without their writable arrays and mutators',
      !a.li.starts && !a.idIndex.set && !a._sourceLines.h && !a._sourceLines.set &&
      a.li.get(0) === '- first' && a.idIndex.get(id) === 0 && a._sourceLines.prefix(1) > 0);
    const history = a.undoStack;
    a.applyEdit(0, 'changed\n');
    ok('history exposes only its current depth, including after undo',
      history.length === 1 && !history[0] && !history.pop && a.undo() &&
      a.undoStack.length === 0 && a.redoStack.length === 1 && a.doc.serialize() === text);
    const old = a.blocks;
    a.doc.load('replacement');
    ok('model replacement invalidates the current view without retargeting old blocks',
      a.blocks !== old && old[0].id === id && a.li.text === 'replacement' && !a.redoStack.length);
  }

  {
    const assert = require('node:assert/strict');
    const a = engine('甲\r\n\r\n- 乙\r\n- 丙');
    const read = a.readDocumentData, queries = shell.MF.documentQueries(a);
    const old = a.blocks, list = old[2], item = list.items[0], id = list.id;
    assert.equal(queries.getBlock(2), list);
    assert.equal(read(a.doc.blocks), old);
    assert.equal(queries.getBlockText(list), queries.getBlockText(2));
    assert.ok(a.applyEdit(0, '丁\r\n'));
    ok('editor, finder and viewport share read-only block identities throughout an edit',
      queries.sourceLineOf(2) === 3 && queries.indexOfId(id) === 2 &&
      a.readDocumentData === read && queries.getBlock(2) === list && list.items[0] === item);
    const next = shell.MF.lex('下一本书');
    // A raw numeric identity alone must never revive a view from the old partition.
    next.blocks[0].id = id;
    a.doc.loadLexed(next.li, next.blocks, next.li.text);
    ok('stored queries resolve the new source while old views remain attached to their own records',
      a.readDocumentData !== read && queries.getBlock(0) === a.blocks[0] &&
      queries.getBlock(0) !== list && queries.indexOfId(id) === 0 &&
      queries.blockCount() === 1 && queries.getBlockText(0) === '下一本书' &&
      old !== a.blocks && old[2] === list && list.items[0] === item);
    assert.throws(() => { queries.getBlock(0).raw = 'poison'; }, /read-only/);
    assert.throws(() => { item.start = -1; }, /read-only/);
    assert.equal(a.doc.serialize(), '下一本书');
  }

  async function checkSaveRequests() {
    const assert = require('node:assert/strict');
    const app = engine('Original\n');
    const writes = [], disk = new Map(), toasts = [];
    const hold = (kind, path, text, mtime) => new Promise(resolve => writes.push({
      kind, path, text, mtime,
      finish(result) {
        if (result && !result.error) disk.set(result.path || path, text);
        resolve(result);
      }
    }));
    shell.PF.save = (path, text, mtime) => hold('save', path, text, mtime);
    shell.PF.saveAs = (name, text, path) => hold('copy', path, text);
    const take = kind => {
      const write = writes.shift();
      assert.equal(write?.kind, kind);
      return write;
    };
    const btnSave = { disabled: false, setAttribute: inert };
    app.dom = { btnSave, findbar: { classList: { contains: () => true } },
      welcome: { classList: { add: inert } }, scroller: {} };
    app.editor.hideFloatingTableTools = inert;
    app.showLoading = app.hideLoading = app.hideFloatingBar = app.buildOutline =
      app.refreshRecent = app.renderFilesList = inert;
    app.updateChrome = () => { btnSave.disabled = !!app._savePromise; };
    app.toast = message => toasts.push(message);
    const open = (name, mtime) => app.openDoc({ path: '/docs/' + name, name, mtime, text: 'Original\n' });
    const edit = text => app.applyEdit(0, text + '\n');

    assert.equal(await open('source.md', 1), true);
    edit('Shared snapshot');
    const shared = app.save({ silent: true });
    eq('same revision shares the active write', app.save() === shared, true);
    const sharedWrite = take('save');
    eq('same revision writes once', writes.length, 0);
    let conflicts = 0;
    app.showDialog = async () => { conflicts++; return 'cancel'; };
    sharedWrite.finish({ code: 'external-modified', error: 'conflict' });
    eq('shared callers receive a real conflict cancellation', await shared, false);
    eq('explicit save upgrades an active silent conflict to a prompt', conflicts, 1);

    assert.equal(await app.save({ silent: true }), false);
    eq('autosave remains paused after a conflict', writes.length, 0);
    const retry = app.save();
    take('save').finish({ mtime: 1.5 });
    assert.equal(await retry, true);
    const first = app.save({ silent: true });
    const firstWrite = take('save');
    edit('Queued revision');
    const queued = app.save({ silent: true });
    edit('Latest queued revision');
    eq('adjacent queued saves share a separate promise', queued !== first && app.save() === queued, true);
    eq('queued save waits for the old snapshot', writes.length, 0);
    const draft = 'Edited while waiting\n';
    app.editor.isEditing = () => true;
    app.editor.hasUncommittedChanges = () => true;
    app.editor.commit = () => {
      app.editor.isEditing = app.editor.hasUncommittedChanges = () => false;
      app.applyEdit(0, draft);
      return true;
    };
    firstWrite.finish({ mtime: 2 });
    eq('first save reports success and writes its own snapshot', await first && disk.get(app.filePath), 'Shared snapshot\n');
    eq('save button stays disabled through the handoff', btnSave.disabled && app._savePromise === queued, true);
    const latest = take('save');
    eq('queued save uses the latest mtime and commits the waiting draft', JSON.stringify([latest.mtime, latest.text]), JSON.stringify([2, draft]));
    latest.finish({ mtime: 3 });
    eq('queued save writes the latest revision and reports success', await queued && disk.get(app.filePath), draft);
    eq('explicit queued save toasts and leaves the document clean', toasts.at(-1), '已保存 source.md');
    eq('save button recovers after the queue drains', btnSave.disabled || app.dirty, false);

    const originalPath = app.filePath;
    const original = app.save();
    const originalWrite = take('save');
    edit('Content before copy');
    const beforeCopy = app.save();
    const copy = app.saveAs();
    const afterCopy = app.save();
    const canceledCopy = app.saveAs();
    eq('ordinary saves and separate Save As requests have distinct promises',
      new Set([original, beforeCopy, copy, afterCopy, canceledCopy]).size, 5);
    eq('Save As waits for the preceding writes', writes.length, 0);
    originalWrite.finish({ error: 'write failed' });
    eq('failed ordinary save reports failure and releases its successor', await original, false);
    take('save').finish({ mtime: 4 });
    eq('queued ordinary save before Save As reports its own success', await beforeCopy, true);
    const copyWrite = take('copy');
    eq('Save As uses the original path and latest text', JSON.stringify([copyWrite.path, copyWrite.text]),
      JSON.stringify([originalPath, 'Content before copy\n']));
    const copyPath = '/docs/copy.md';
    copyWrite.finish({ path: copyPath, name: 'copy.md', mtime: 5 });
    eq('Save As creates the copy and switches paths', await copy && app.filePath === copyPath && disk.get(copyPath), 'Content before copy\n');
    const redirected = take('save');
    eq('ordinary save after Save As uses the copy path and mtime', JSON.stringify([redirected.path, redirected.mtime]), JSON.stringify([copyPath, 5]));
    redirected.finish({ mtime: 6 });
    eq('ordinary save after Save As reports its own success', await afterCopy, true);
    const canceledWrite = take('copy');
    edit('Unsaved after opening the picker');
    canceledWrite.finish(null);
    eq('canceling Save As preserves path, mtime and dirty state', !await canceledCopy && app.filePath === copyPath &&
      app.fileMtime === 6 && app.dirty && writes.length === 0, true);

    const stale = app.save();
    const staleWrite = take('save');
    edit('Queued in old document');
    const staleQueued = app.save();
    const staleCopy = app.saveAs();
    assert.equal(await open('next.md', 20), true);
    edit('New document changes');
    const current = app.save();
    const currentWrite = take('save');
    const state = () => JSON.stringify([app.filePath, app.fileName, app.fileMtime, app._savedRevision, app.dirty]);
    const currentState = state();
    staleWrite.finish({ code: 'external-modified', error: 'stale conflict' });
    eq('switching documents invalidates active and queued save results', (await Promise.all([stale, staleQueued, staleCopy])).join(','), 'false,false,false');
    eq('stale saves cannot open a picker or conflict prompt', writes.length === 0 && conflicts === 1, true);
    eq('stale saves preserve the new document and its active save', app._savePromise === current && state(), currentState);
    currentWrite.finish({ mtime: 21 });
    eq('the new document saves independently', await current && app.fileMtime === 21 && !app.dirty, true);

    assert.equal(await app.openText('Untitled\n', 'untitled.md'), true);
    const choosePath = app.saveAs();
    const chooseWrite = take('copy');
    edit('After choosing to save');
    const afterChoice = app.save();
    chooseWrite.finish(null);
    eq('canceling the first picker releases the ordinary save', await choosePath, false);
    const fallback = take('copy');
    eq('queued ordinary save opens its own picker when the path is still unset', fallback.text, 'After choosing to save\n');
    fallback.finish({ path: copyPath, name: 'copy.md', mtime: 30 });
    eq('the fallback picker reports its own success', await afterChoice && app.filePath === copyPath, true);

    const beforeBlockedCopy = app.save();
    const beforeBlockedWrite = take('save');
    const blockedCopy = app.saveAs();
    app.editor.isEditing = app.editor.hasUncommittedChanges = () => true;
    app.editor.commit = () => false;
    eq('a failed initial draft commit cannot join the queue', await app.save(), false);
    beforeBlockedWrite.finish({ mtime: 31 });
    eq('a failed draft commit at execution blocks the queued picker', await beforeBlockedCopy &&
      !await blockedCopy && app.dirty && writes.length === 0 && !btnSave.disabled, true);
    app.editor.isEditing = app.editor.hasUncommittedChanges = () => false;

    app.settings.autoSave = true;
    const beforeAuto = app.save();
    const beforeAutoWrite = take('save');
    const copyBeforeAuto = app.saveAs();
    edit('Autosave after queue drains');
    app._autoSavePending = true;
    app._resumeAutoSave();
    beforeAutoWrite.finish({ mtime: 32 });
    eq('pending autosave yields to the queued copy', await beforeAuto && app._autoSavePending, true);
    const copyBeforeAutoWrite = take('copy');
    eq('no autosave starts while the picker is pending', writes.length, 0);
    copyBeforeAutoWrite.finish(null);
    eq('canceling the copy preserves its own result before autosave', await copyBeforeAuto, false);
    const autosave = take('save');
    eq('autosave resumes with the unsaved revision after the queue drains', autosave.text, 'Autosave after queue drains\n');
    autosave.finish({ mtime: 33 });
    eq('resumed autosave clears the saved revision', await app._savePromise && !app.dirty, true);

    for (const [code,reason] of [['disk-full','空间'],['permission','权限'],['busy','占用']]) {
      const draft = '未保存的文字 '+code;
      edit(draft);
      const failed = app.save({silent:true});
      const history = app.undoStack.length;
      take('save').finish({code,error:'untranslated error'});
      ok('an IO failure explains and pauses autosave '+code,
        !await failed && app.dirty && app._savePause.includes(reason) && toasts.at(-1).includes('另存') &&
        !await app.save({silent:true}) && !writes.length && app.doc.serialize() === draft+'\n' &&
        app.undoStack.length === history);
      const retry = app.save();
      take('save').finish({mtime:app.fileMtime+1});
      ok('manual retry unpauses '+code,await retry && !app._savePause && !app.dirty && disk.get(app.filePath) === draft+'\n');
    }

    edit('写入结果未知');
    const unknown = app.save({silent:true});
    take('save').finish({error:'unconfirmed receipt'});
    ok('an unconfirmed result pauses even if the operating system did not classify it',
      !await unknown && app.dirty && app._savePause.includes('核对') && !await app.save({silent:true}) && !writes.length);
    app._setSavePause('');
    let notice;
    app.showDialog = async options => { notice = options; return 'ok'; };
    edit('Keep my draft');
    const last = app.save({silent:true});
    take('save').finish({code:'save-race',error:'conflict',recoveryPath:'/docs/previous.bak'});
    eq('a late replacement keeps the draft dirty and displays the recovery path',
      !await last && app.dirty && app.doc.serialize() === 'Keep my draft\n' &&
      notice?.detail.includes(app.filePath) && notice.detail.endsWith('/docs/previous.bak'),true);
    eq('a late replacement pauses later autosaves',
      !await app.save({silent:true}) && !writes.length,true);
    app._setSavePause('');
    notice = null;
    const missingTarget = app.save({silent:true});
    take('save').finish({code:'external-modified',error:'lost',observedVersion:null,recoveryPath:'/docs/retained.bak'});
    eq('a missing target after publication shows the backup even during autosave',
      !await missingTarget && app.dirty && notice?.detail.includes(app.filePath) &&
      notice.detail.endsWith('/docs/retained.bak') && !!app._savePause,true);
  }
  await checkSaveRequests();

  function makeFindHost(app, query, replacement = '') {
    return Object.freeze({
      doc: Object.freeze({
        getDocId: () => app._docId,
        getRevision: () => app.doc.revision,
        getPartitionEpoch: () => app.doc.partitionEpoch,
        blockCount: () => app.doc.blockCount(),
        getBlock: idx => app.blocks[idx],
        searchTextAt: idx => app.doc.searchTextAt(idx),
        getBlockText: block => MF.blockText(app.doc.li, block),
        getBlockCharLen: block => MF.blockCharLen(app.doc.li, block),
        indexOfId: id => app.doc.indexOfId(id),
        applyEdit: (idx, raw) => app.applyEdit(idx, raw),
        applyBatchReplace: replaceBlock => app.applyBatchReplace(replaceBlock)
      }),
      ui: Object.freeze({ dom: Object.freeze({
        findInput: { value: query }, replaceInput: { value: replacement }
      }) })
    });
  }
  const state = app => JSON.stringify(app.blocks.map(b => [b.id, b.type, MF.blockText(app.li, b),
    !!b.empty, !!b.hadNl, !!b.ephemeral]));
  const partition = app => JSON.stringify(app.blocks.map(b => [b.type, MF.blockText(app.li, b),
    !!b.empty, b.level, b.closed, b.tight, b.items && b.items.map(item => [item.start - b.start, item.end - b.start])]));
  const indexesMatch = app => app.idIndex.size === app.blocks.length &&
    app.blocks.every((b, i) => app.indexOfId(b.id) === i);
  {
    const app = engine('first\r\n\r\nsecond\r\n\r\nthird');
    const initial = state(app);
    const tail = app.blocks[4], sourceStart = tail.start;
    app.applyEdit(2, 'second\r\ncontinued\r\n');
    const edited = state(app);
    eq('source gutter follows edits above an untouched block', app._sourceGutter(4, 1), '6');
    eq('source line maps back to its shifted block', app.doc.sourceLines.indexAt(5), 4);
    eq('source ranges remain tied to the opening document', tail.start, sourceStart);
    eq('immutable tail still slices the original bytes', MF.blockText(app.li, tail), 'third');
    app.mergeBlocks(0, 2, 'first and second\r\n');
    const merged = state(app);
    ok('merge removes every retired ID', indexesMatch(app));
    ok('undo merge restores the second paragraph ID and its bytes', app.undo() && state(app) === edited);
    ok('second undo reaches the original document and IDs', app.undo() && state(app) === initial && !app.dirty);
    eq('undo restores source line numbers', app._sourceGutter(4, 1), '5');
    ok('redo both edits restores the merged IDs', app.redo() && app.redo() && state(app) === merged && indexesMatch(app));
    const old = app.blocks.slice(0, 2), duplicate = Object.assign({}, old[0], { id: app.blocks[2].id });
    app.doc.replaceBlocks(0,2,[duplicate,duplicate],{stage:true});
    ok('equal-length replacements remove old IDs and resolve duplicates and outside collisions',
      indexesMatch(app) && app.indexOfId(old[1].id) === -1);
  }
  {
    const app = engine('text');
    const original = state(app);
    const {focusIndex:idx} = app.appendEmptyParagraphAfter(0,true);
    const appended = state(app), saved = app.doc.serialize();
    eq('line total excludes a dormant ephemeral separator', app._sourceLines.total + 1, saved.split('\n').length);
    app.doc.blocks[idx].empty = app.doc.blocks[idx].ephemeral = false; // inject a legacy placeholder mutation at the model boundary
    app.applyEdit(idx, 'written');
    const written = state(app);
    ok('undo typing restores the exact ephemeral placeholder and serialized separator',
      app.undo() && state(app) === appended && app.doc.serialize() === saved);
    ok('undo and redo structural placeholder operations preserve IDs and flags',
      app.undo() && state(app) === original && app.redo() && state(app) === appended && app.redo() && state(app) === written);
    for (const [label, change] of [['split', a => a.splitBlockIntoTwo(0, '', '')],
      ['insert before', a => a.insertEmptyParagraphBefore(0)], ['clear', a => a.convertBlockToEmptyParagraph(0)]]) {
      const a = engine('text'), before = state(a);
      change(a);
      const after = state(a);
      ok('structural empty paragraph replay ' + label, a.undo() && state(a) === before &&
        a.redo() && state(a) === after && indexesMatch(a));
    }
  }
  const contextCases = [
    ['unclosed fence consumes following blocks to EOF', 'old\n\n' + 'part\n\n'.repeat(35) + '# tail\n', 0, F + 'js\n'],
    ['unclosed math consumes following blocks to EOF', '# first\nold\n\npart\n\nlast', 1, '$$\n'],
    ['later fence closes the edited opener', 'old\n\nbody\n' + F + '\n\n# tail\n', 0, F + '\n'],
    ['list continues across blank lines', '- first\n\nold\n\n# tail', 2, '- second\n'],
    ['quote stays separate across a blank line', '> first\n\nold\n\n# tail', 2, '> second\n'],
    ['new table delimiter consumes previous header and body', 'header\n# old\nrow\n\nend', 1, '|---|\n'],
    ['ordinary paragraph absorbs following prose', '# old\nnext\n\nend', 0, 'prose\n'],
    ['removed terminator joins the next source line', 'old\n\nnext', 0, 'no newline'],
    ['distant new delimiter closes initial frontmatter', '---\n\n' + 'part\n\n'.repeat(20) + 'end', 42, '...'],
    ['mid-document delimiter remains a thematic break', '# top\n\nold\n\nend', 2, '---\nkey: value\n---\n'],
    ['list item offsets after other relexed blocks', 'old\n\n# tail', 0, 'new\n\n- a\n- b\n']
  ];
  for (const [label, source, idx, raw] of contextCases) {
    const a = engine(source), before = state(a);
    const bytes = a.doc.serialize(0,idx) + raw + a.doc.serialize(idx+1);
    a.applyEdit(idx, raw);
    eq(label + ' matches full lex', partition(a), partition(engine(bytes)));
    eq(label + ' preserves exact bytes', a.doc.serialize(), bytes);
    const after = state(a);
    ok(label + ' replays exact ranges', a.undo() && state(a) === before &&
      a.redo() && state(a) === after && indexesMatch(a));
  }
  {
    const a = engine('find\n\nsecond find\n\nthird find');
    const before = state(a);
    const finder = new MF.FindReplace(makeFindHost(a, 'find', F));
    eq('replace all still visits later matches when an opener consumes their blocks', finder.replaceAll(), 3);
    const after = state(a), revision = a._revision;
    eq('structural batch matches full lex', partition(a), partition(engine(a.doc.serialize())));
    const op = a.doc.undoStack[0], sub = op.batch[0], anchor = sub.id;
    sub.id = -1;
    ok('bad final undo anchor leaves the entire batch and revision intact',
      !a.undo() && state(a) === after && a._revision === revision && a.doc.undoStack[0] === op && !a.redoStack.length);
    sub.id = anchor;
    ok('valid batch undoes exact blocks', a.undo() && state(a) === before && indexesMatch(a));
    const last = op.batch[op.batch.length - 1];
    last.beforeCount++;
    ok('bad late redo range leaves both stacks and all blocks intact',
      !a.redo() && state(a) === before && a._revision === 0 && a.doc.redoStack[0] === op && !a.undoStack.length);
    last.beforeCount--;
    ok('valid batch redo restores IDs and final text', a.redo() && state(a) === after && indexesMatch(a));
  }
  {
    const a = engine('<x>\nbody\n\nold\n\n<x>\n# heading\n- list\n$$\nbody\n\n' +
      'continuation\n\n'.repeat(12) + '$$\nend');
    const finder = new MF.FindReplace(makeFindHost(a, '<x>', 'plain'));
    eq('batch changes both HTML blocks before reparsing', finder.replaceAll(), 2);
    eq('batch exposes math opener inside old HTML and finds its distant close', partition(a), partition(engine(a.doc.serialize())));
    ok('batch restores original HTML and replays normalized math', a.undo() && a.redo() && indexesMatch(a));
  }
  {
    const original = 'needle and needle\n\nunchanged\n\nneedle again\n';
    const a = engine(original);
    const host = makeFindHost(a, 'needle', 'changed');
    const finder = new MF.FindReplace(host);
    finder.toggleCase();
    finder.toggleWord();
    finder.toggleRegex();
    eq('narrow find host replaces every match across blocks', finder.replaceAll(), 3);
    eq('narrow find host commits the expected text', a.doc.serialize(), original.replaceAll('needle', 'changed'));
    ok('replace all undoes in exactly one document transaction',
      a.undoStack.length === 1 && a.undo() && a.doc.serialize() === original && !a.undoStack.length);
    const fields = ['matches', 'matchPos', 'findCase', 'findWord', 'findRegex', '_findDone', '_findToken'];
    ok('find state stays on the finder and leaves the App and host untouched',
      finder.caseSensitive && finder.wholeWord && finder.useRegex && finder.done &&
      fields.every(field => !(field in a) && !(field in host)));
  }
  {
    const a = engine('needle old\n\n'.repeat(2600));
    const finder = new MF.FindReplace(makeFindHost(a, 'needle'));
    finder.runFind('needle');
    const oldMatches = finder.matches, partialCount = oldMatches.length;
    ok('large find has queued slices after publishing its first results',
      a.doc.blocks.length > 2500 && !finder.done && partialCount > 0 && partialCount < 2600);
    const nextText = 'needle new\n';
    const next = MF.lex(nextText);
    a.doc.loadLexed(next.li, next.blocks, nextText);
    a._docId++;
    finder.onDocumentReset();
    ok('document reset clears the pending find',
      finder.done && finder.matches.length === 0 && finder.matchPos === -1);
    finder.runFind('needle');
    await new Promise(resolve => setTimeout(resolve, 0));
    eq('queued old find slices stop scanning', oldMatches.length, partialCount);
    ok('queued old find slices leave the new document results intact',
      finder.done && finder.matchPos === 0 && finder.matches.length === 1 &&
      finder.matches[0].snapshot.block === a.blocks[0] && finder.matches[0].snapshot.raw === nextText);
  }
  {
    const a = engine('paragraph\n\n'.repeat(16000) + 'end');
    const calls = [], relex = MF.relex;
    MF.relex = function (raw, ...args) { calls.push(raw); return relex(raw, ...args); };
    try { a.applyEdit(24000, 'plain edit\n'); } finally { MF.relex = relex; }
    eq('large document plain paragraph edit lexes just the edited block', JSON.stringify(calls), '["plain edit\\n"]');
    eq('plain edit records one block', a.doc.undoStack[0].beforeCount, 1);
  }
  {
    /* Stage 3: cancellable chunked lex & HeightMap reset generation */
    let progressCalls = 0;
    const aborted = await MF.lexChunked('line\n'.repeat(200), () => { progressCalls++; }, 10, () => progressCalls >= 1);
    eq('lexChunked returns null when aborted mid-scan', aborted, null);
    ok('lexChunked stops early instead of scanning all chunks', progressCalls === 1, progressCalls);

    const hmReset = new MF.HeightMap(0);
    const items = [{ id: 10 }, { id: 20 }];
    hmReset.rebuild(items, () => 40);
    hmReset.set(0, 180);
    hmReset.rebuild(items, () => 40, false);
    eq('HeightMap.rebuild preserves measured heights by default', hmReset.get(0), 180);
    hmReset.rebuild(items, () => 60, true);
    eq('HeightMap.rebuild resets stale heights when reset=true', [hmReset.get(0), hmReset.get(1)].join(','), '60,60');
  }
  {
    /* Unified inline/boxless HTML comment lexing, rendering & §4.6 closing safety */
    const c1 = MF.lex('<!-- 注释 -->\n下面的文本\n');
    eq('single-line HTML comment closes on its own line without swallowing next line',
      c1.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : '') + ':' + MF.blockRaw(c1.li, b).trim()).join(' | '),
      'html(c):<!-- 注释 --> | paragraph:下面的文本');
    const c1Html = MF.renderBlock(c1.li, c1.blocks[0], { live: true });
    ok('standalone HTML comment renders boxless and collapsed by default with editorial aria-label and no native title clash',
      c1Html.includes('mf-comment-open') && c1Html.includes('mf-comment-body') && c1Html.includes('mf-comment-close') &&
      c1Html.includes('contenteditable="false"') && !c1Html.includes('mf-comment-expanded') &&
      c1Html.includes('aria-label="HTML 注释，点击展开"') && !c1Html.includes(' title=') && !c1Html.includes('mf-html-source'));
    ok('empty, short, long, and multi-line HTML comments carry trimmed preview snippet & metadata directly on .mf-comment',
      MF.inline.render('<!---->', { live: true }).includes('data-mf-comment-empty="1"') &&
      !MF.inline.render('<!---->', { live: true }).includes('data-mf-preview=') &&
      MF.inline.render('<!-- 行内注 -->', { live: true }).includes('data-mf-preview="行内注"') &&
      MF.inline.render('<!-- 这是一段需要折叠的长注释文本 -->', { live: true }).includes('data-mf-preview="这是一段需要…"') &&
      MF.inline.render('<!-- 行1\n行2\n行3 -->', { live: true }).includes('data-mf-comment-lines="3"') &&
      MF.inline.render('<!-- 行1\n行2\n行3 -->', { live: true }).includes('data-mf-preview="行1…"'));

    const cMix = MF.lex('<!-- 注释 -->紧跟**加粗**\n');
    eq('single-line comment followed by trailing prose lexes as a normal rich paragraph',
      cMix.blocks.filter(b => b.type !== 'blank').map(b => b.type).join(','), 'paragraph');
    const cMixHtml = MF.renderBlock(cMix.li, cMix.blocks[0], { live: true });
    ok('<!-- 注释 -->紧跟**加粗** renders both visible mf-comment and rich bold prose',
      cMixHtml.includes('mf-comment-body"> 注释 </span>') && cMixHtml.includes('紧跟<strong>加粗</strong>'));

    const cMixMulti = MF.lex('<!-- 第一句\n第二句 -->紧跟正文\n');
    eq('multiline comment without internal blank line followed by trailing prose lexes as one rich paragraph',
      cMixMulti.blocks.filter(b => b.type !== 'blank').map(b => b.type).join(','), 'paragraph');
    ok('multiline comment with trailing prose renders both comment lines and trailing text',
      MF.renderBlock(cMixMulti.li, cMixMulti.blocks[0], { live: true }).includes('第一句\n第二句 ') &&
      MF.renderBlock(cMixMulti.li, cMixMulti.blocks[0], { live: true }).includes('紧跟正文'));

    const c2 = MF.lex('<!-- 第一行\n\n第二行 -->\n下面的文本\n');
    eq('multi-line HTML comment with internal blank line stays one comment block and ends at -->',
      c2.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : '') + ':' + MF.blockRaw(c2.li, b).trim()).join(' | '),
      'html(c):<!-- 第一行\n\n第二行 --> | paragraph:下面的文本');

    const c3 = MF.lex('<!-- 未闭合\n\n正文\n\n<!-- 注释2 -->\n');
    eq('unclosed HTML comment falls through to paragraph with muted <!-- and never swallows prose or later comment',
      c3.blocks.filter(b => b.type !== 'blank').map(b => b.type + (b.isComment ? '(c)' : '') + ':' + MF.blockRaw(c3.li, b).trim()).join(' | '),
      'paragraph:<!-- 未闭合 | paragraph:正文 | html(c):<!-- 注释2 -->');
    ok('unclosed <!-- renders entire <!-- token as persistent muted mf-raw-delim and escapes safely on export',
      MF.inline.render('<!-- 未闭合', { live: true }) === '<span class="mf-raw-delim">&lt;!--</span> 未闭合' &&
      MF.inline.render('<!-- 未闭合', { live: true, forExport: true }) === '&lt;!-- 未闭合');

    const c4 = MF.lex('<style>p{color:red}</style>\n段落1\n\n<?xml version="1.0"?>\n段落2\n\n<!DOCTYPE html>\n段落3\n\n<![CDATA[x]]>\n段落4\n');
    eq('HTML block Types 1/3/4/5 close on their closing line without swallowing following paragraphs',
      c4.blocks.filter(b => b.type !== 'blank').map(b => b.type).join(','),
      'html,paragraph,html,paragraph,html,paragraph,html,paragraph');

    /* Adjacent-block paragraph insertion & split preserve blank separator */
    const adj1 = engine('<!-- 注释 -->\n下面的文本\n');
    const insAfter = adj1.doc.appendEmptyParagraphAfter(0);
    ok('appendEmptyParagraphAfter on tight adjacent block inserts trailing blank separator',
      insAfter && insAfter.focusIndex === 2 && adj1.blocks[3].type === 'blank');
    adj1.applyEdit(2, '新段落\n');
    eq('typing in paragraph inserted after tight comment never merges into following text',
      adj1.doc.serialize(), '<!-- 注释 -->\n\n新段落\n\n下面的文本\n');

    const adjSplit = engine('<!-- 注释 -->\n下面的文本\n');
    adjSplit.doc.splitBlockIntoTwo(0, '<!-- 注释 -->', '');
    adjSplit.applyEdit(2, '切分新段\n');
    eq('splitBlockIntoTwo on tight comment preserves separator from following text',
      adjSplit.doc.serialize(), '<!-- 注释 -->\n\n切分新段\n\n下面的文本\n');

    const adj2 = engine('上面的文本\n<!-- 注释 -->\n');
    const insBefore = adj2.doc.insertEmptyParagraphBefore(1);
    ok('insertEmptyParagraphBefore on tight adjacent block inserts leading blank separator',
      insBefore && insBefore.focusIndex === 2 && adj2.blocks[1].type === 'blank');
    adj2.applyEdit(2, '新段落\n');
    eq('typing in paragraph inserted before tight comment never merges into preceding text',
      adj2.doc.serialize(), '上面的文本\n\n新段落\n\n<!-- 注释 -->\n');

    /* Raw-box single-block containment helpers (frontmatter / refdef / non-comment HTML) */
    require('../js/editor.js');
    const H = MF.blockSyntax;
    const fmInfo = H.analyzeRawBlockBoundary('frontmatter', '---\ntitle: a\n---', false);
    ok('frontmatter boundary detects closing --- accurately',
      fmInfo.kind === 'frontmatter' && fmInfo.closed && fmInfo.closeStart === 13 && fmInfo.closeEnd === 16 && !fmInfo.allowBeforeEnter);
    eq('paste after closing frontmatter fence is rejected',
      H.sanitizeRawSrcInsertion('frontmatter', '---\ntitle: a\n---', 16, 16, '\nfoo', false), null);
    eq('paste of standalone --- inside frontmatter is safely indented past 3-space fence limit',
      H.sanitizeRawSrcInsertion('frontmatter', '---\ntitle: a\n---', 12, 12, '\n---\nkey: 1', false), '\n    ---\nkey: 1');
    eq('paste into refdef collapses newlines',
      H.sanitizeRawSrcInsertion('refdef', '[a]: https://x.test', 19, 19, ' "t"\n\nnext', false), ' "t" next');
    eq('paste into open HTML collapses blank lines',
      H.sanitizeRawSrcInsertion('html', '<div></div>', 5, 5, 'a\n\n\nb', false), 'a\nb');

    /* Audit #5 & #12: inlineStylePlan HTML awareness & MF.startsHtmlBlock export */
    for (const planOpts of [{}, { live: true }]) {
      const spanPlan = MF.inlineStylePlan('<span style="color:red">红字</span>', 'bold', planOpts, 0, 2);
      eq('inlineStylePlan bolds whole paired <span> while preserving attributes ' + JSON.stringify(planOpts),
        spanPlan.length + '|' + spanPlan.build(false), '2|**<span style="color:red">红字</span>**');
      const spanPart = MF.inlineStylePlan('<span style="color:red">红字</span>', 'bold', planOpts, 0, 1);
      eq('inlineStylePlan bolds partial text inside paired <span> ' + JSON.stringify(planOpts),
        spanPart.build(false), '<span style="color:red">**红**字</span>');
      const kbdPlan = MF.inlineStylePlan('<kbd>Ctrl</kbd> 键', 'bold', planOpts, 0, 6);
      eq('inlineStylePlan bolds across <kbd> and prose ' + JSON.stringify(planOpts),
        kbdPlan.length + '|' + kbdPlan.build(false), '6|**<kbd>Ctrl</kbd> 键**');
      const imgPlan = MF.inlineStylePlan('前<img src="a.png" width="80">后', 'bold', planOpts, 0, 3);
      eq('inlineStylePlan matches DOM offset length for native <img> without alt ' + JSON.stringify(planOpts),
        imgPlan.length + '|' + imgPlan.build(false), '3|**前**<img src="a.png" width="80">**后**');
      const imgAltPlan = MF.inlineStylePlan('前<img src="a.png" alt="图标">后', 'bold', planOpts, 0, 4);
      eq('inlineStylePlan matches DOM offset length for native <img> with alt ' + JSON.stringify(planOpts),
        imgAltPlan.length + '|' + imgAltPlan.build(false), '4|**前**<img src="a.png" alt="图标">**后**');
      const brPlan = MF.inlineStylePlan('甲<br>乙', 'bold', planOpts, 0, 3);
      eq('inlineStylePlan preserves mid-line <br> across bold ' + JSON.stringify(planOpts),
        brPlan.length + '|' + brPlan.build(false), '3|**甲**<br>**乙**');
      const codeOnSpan = MF.inlineStylePlan('<span style="color:red">红字</span>', 'code', planOpts, 0, 2);
      eq('inlineStylePlan refuses lossy inline code over paired <span> ' + JSON.stringify(planOpts),
        codeOnSpan.build(false), null);
      const codeOnNestedSpan = MF.inlineStylePlan('**<span style="color:red">红字</span>**', 'code', planOpts, 0, 2);
      eq('inlineStylePlan refuses lossy inline code over nested paired <span> ' + JSON.stringify(planOpts),
        codeOnNestedSpan.build(false), null);
    }
    ok('MF.startsHtmlBlock is exported and distinguishes raw HTML openers from plain prose',
      typeof MF.startsHtmlBlock === 'function' &&
      !!MF.startsHtmlBlock('<shifou>') &&
      !!MF.startsHtmlBlock('<div class="x">') &&
      !MF.startsHtmlBlock('普通文本') &&
      !MF.startsHtmlBlock('\\<shifou>'));

    /* Audit #13: HTML entity live wrapping, lossless serialization, clean export, and inlineStylePlan parity */
    eq('live render wraps entities with mf-entity classes while export/clipboard stay clean',
      MF.inline.render('a &nbsp; &lt;div&gt; &amp; &#8203;', { live: true }) + '|' +
      MF.inline.render('a &nbsp; &lt;div&gt; &amp; &#8203;', { live: true, forExport: true }) + '|' +
      MF.inline.render('a &nbsp; &lt;div&gt; &amp; &#8203;', { live: true, forClipboard: true }),
      'a <span class="mf-entity mf-entity-space" data-mf-entity="&amp;nbsp;">&nbsp;</span> ' +
      '<span class="mf-entity" data-mf-entity="&amp;lt;">&lt;</span>div<span class="mf-entity" data-mf-entity="&amp;gt;">&gt;</span> ' +
      '<span class="mf-entity" data-mf-entity="&amp;amp;">&amp;</span> ' +
      '<span class="mf-entity mf-entity-zw" data-mf-entity="&amp;#8203;">&amp;#8203;</span>|' +
      'a &nbsp; &lt;div&gt; &amp; &#8203;|a &nbsp; &lt;div&gt; &amp; &#8203;');
    for (const size of ['Medium','Thick','Thin','VeryThin']) {
      const token = '&Negative'+size+'Space;';
      eq('preserve the spelling of '+token+' while editing',
        MF.inline.render(token,{live:true})+'|'+MF.inline.render(token,{forExport:true}),
        '<span class="mf-entity mf-entity-zw" data-mf-entity="&amp;Negative'+size+'Space;">&amp;Negative'+size+'Space;</span>|'+token);
    }
    eq('decodeEntity decodes named, decimal and hex entities accurately',
      MF.inline.decodeEntity('&nbsp;') + '|' + MF.inline.decodeEntity('&lt;') + '|' +
      MF.inline.decodeEntity('&copy;') + '|' + MF.inline.decodeEntity('&#65;') + '|' +
      MF.inline.decodeEntity('&#x1f600;'),
      '\u00a0|<|\u00a9|A|😀');
    eq('serializer round-trips mf-entity nodes losslessly and escapes edited overrides',
      MF.viewToMarkdown({
        childNodes: [{
          nodeType: 1, tagName: 'P', classList: makeClassList('mf-p'), textContent: '\u00a0<>&#8203;X',
          getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
          childNodes: [
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-entity', 'mf-entity-space'), textContent: '\u00a0', getAttribute: k => k === 'data-mf-entity' ? '&nbsp;' : null, hasAttribute: () => false, querySelector: () => null, childNodes: [] },
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-entity'), textContent: '<', getAttribute: k => k === 'data-mf-entity' ? '&lt;' : null, hasAttribute: () => false, querySelector: () => null, childNodes: [] },
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-entity'), textContent: '>', getAttribute: k => k === 'data-mf-entity' ? '&gt;' : null, hasAttribute: () => false, querySelector: () => null, childNodes: [] },
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-entity', 'mf-entity-zw'), textContent: '&#8203;', getAttribute: k => k === 'data-mf-entity' ? '&#8203;' : null, hasAttribute: () => false, querySelector: () => null, childNodes: [] },
            { nodeType: 1, tagName: 'SPAN', classList: makeClassList('mf-entity'), textContent: '*X', getAttribute: k => k === 'data-mf-entity' ? '&lt;' : null, hasAttribute: () => false, querySelector: () => null, childNodes: [] }
          ]
        }]
      }, { hadNewline: false }),
      '&nbsp;&lt;&gt;&#8203;\\*X');
    for (const entOpts of [{}, { live: true }]) {
      const entPlan = MF.inlineStylePlan('前&lt;div&gt;后', 'bold', entOpts, 0, 7);
      eq('inlineStylePlan preserves HTML entities with accurate DOM length ' + JSON.stringify(entOpts),
        entPlan.length + '|' + entPlan.build(false), '7|**前**&lt;**div**&gt;**后**');
    }

    /* Audit #14: Empty nested list items must never become Setext H2 and keep editable caret box in live mode */
    const nestedEmpty3 = '- 第一项\n- 第二项\n  - 嵌套项\n    - \n- [ ] 待办\n';
    const nestedEmptyLex = MF.lex(nestedEmpty3);
    eq('3-level list with empty leaf lexes as one list block', nestedEmptyLex.blocks.filter(b => b.type !== 'blank').length, 1);
    const nestedEmptyLive = MF.renderBlock(nestedEmptyLex.li, nestedEmptyLex.blocks[0], { live: true, tasks: true }, 0);
    ok('3-level empty bullet renders 3 nested ULs with no Setext H2 and editable caret box',
      !nestedEmptyLive.includes('<h2') &&
      (nestedEmptyLive.match(/<ul\b/g) || []).length === 3 &&
      nestedEmptyLive.includes('<p class="mf-p"><br></p>'), nestedEmptyLive);
    const nestedEmptyExport = MF.renderBlock(nestedEmptyLex.li, nestedEmptyLex.blocks[0], { live: true, forExport: true, tasks: true }, 0);
    ok('3-level empty bullet export stays clean without <br> placeholder',
      !nestedEmptyExport.includes('<h2') &&
      (nestedEmptyExport.match(/<ul\b/g) || []).length === 3 &&
      !nestedEmptyExport.includes('<p class="mf-p"><br></p>'), nestedEmptyExport);
    for (const [label, md, tag] of [
      ['nested empty * bullet', '- 父项\n  * \n', '<ul'],
      ['nested empty + bullet', '- 父项\n  + \n', '<ul'],
      ['nested empty - without trailing space', '- 父项\n  -\n', '<ul'],
      ['nested empty 1. ordered', '- 父项\n  1. \n', '<ol']
    ]) {
      const l = MF.lex(md);
      const html = MF.renderBlock(l.li, l.blocks[0], { live: true }, 0);
      ok(label + ' renders nested list instead of H2/paragraph continuation',
        !html.includes('<h2') && html.includes(tag) &&
        (tag === '<ul' ? (html.match(/<ul\b/g) || []).length === 2 : html.includes('<ol')), html);
    }
    const listSetextH2 = MF.lex('- 标题项\n  ---\n');
    ok('explicit --- Setext underline inside list item still renders H2',
      MF.renderBlock(listSetextH2.li, listSetextH2.blocks[0], { live: true }, 0).includes('<h2'));
    const listSetextH1 = MF.lex('- 标题项\n  ===\n');
    ok('explicit === Setext underline inside list item still renders H1',
      MF.renderBlock(listSetextH1.li, listSetextH1.blocks[0], { live: true }, 0).includes('<h1'));
    const topSetextSingle = MF.lex('顶层标题\n-\n');
    eq('top-level single-hyphen Setext heading still parses as H2', topSetextSingle.blocks[0].type + ':' + topSetextSingle.blocks[0].level, 'heading:2');
    ok('format commands support mathinline, comment, indent, outdent',
      ['mathinline', 'comment', 'indent', 'outdent'].every(MF.commands.isFormat));
  }

  /* ============ 9. No artificial size ceiling ============ */
  // A representative section: heading, prose, list, code, table, quote.
  const unit = [
    '## Section heading', '',
    'A paragraph of **prose** with an [link](https://e.com), some ' + BT + 'inline code' + BT +
      ' and a trailing clause that keeps the line a plausible length.', '',
    '- first bullet item', '- second bullet item', '  - a nested item', '',
    F + 'js', 'const total = items.reduce((n, x) => n + x.value, 0);', F, '',
    '| column a | column b |', '|---|---|', '| value | value |', '',
    '> A quoted note spanning one line.', '',
  ].join('\n');

  const makeDoc = bytes => { let s = ''; while (s.length < bytes) s += unit; return s; };

  for (const [label, bytes, budgetMs] of [['1.1MB', 1.1 * 1048576, 4000], ['5MB', 5 * 1048576, 20000]]) {
    const big = makeDoc(bytes);
    const t0 = Date.now();
    const rb = MF.lex(big);
    const dt = Date.now() - t0;
    const mb = (big.length / 1048576).toFixed(2);
    ok(label + ' lexes within budget', dt < budgetMs, dt + 'ms');
    eq(label + ' round-trip', rb.blocks.map(b => MF.blockRaw(rb.li, b)).join(''), big);
    ok(label + ' partitions into many blocks', rb.blocks.length > 1000, rb.blocks.length);
    console.log('  [perf] ' + mb + 'MB -> ' + dt + 'ms, ' + rb.blocks.length + ' blocks (' +
                Math.round(big.length / rb.blocks.length) + ' B/block)');
  }

  console.log('\n  PASS ' + pass + '   FAIL ' + fails.length);
  if (fails.length) { console.log('\n  Failures:'); fails.forEach(f => console.log('   - ' + f)); }
  process.exit(fails.length ? 1 : 0);
})();
