'use strict';

// Hit the glyph in the rendered block, then type without a second click.
// In particular the field above must not collapse during a pointer press.
module.exports = async function ({run,rec,wait,sendMouseClick,sendMouseDrag,sendChars,sendKey}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw = () => run('__app.doc.serializeDraft(__app.editor.snapshotEdit())');
  const undo = () => sendKey('Z',['control']);
  const open = async text => {
    await call(async text => {
      const a = __app;
      await a.setMode('live');
      await a.openText(text,'水边的刻度.md',null);
      a.virt.scrollToIndex(Math.max(0,a.blocks.findIndex(b => b.type === 'math' || b.type === 'code')),'center');
    },text);
    await wait(110);
  };
  const hit = async selector => {
    const p = await call(s => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
    },selector);
    await sendMouseClick(...p);
    await wait(90);
  };
  const point = (selector,text,at) => call((selector,text,at) => {
    const host = document.querySelector(selector), w = document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
    let i = host.textContent.indexOf(text)+at;
    while (w.nextNode()) {
      const node = w.currentNode;
      if (i >= node.length) { i -= node.length; continue; }
      const r = document.createRange();
      r.setStart(node,i);r.setEnd(node,i+1);
      const b = r.getBoundingClientRect();
      return [Math.round(b.left+1),Math.round(b.y+b.height/2)];
    }
    throw Error('No glyph for '+text);
  },selector,text,at);
  const book = ('临水而居。\n\n').repeat(30);
  const line = 'const change = readings[1]';
  const example = ['```js','const readings = [1, 2]',line,'console.log(change)','```'];
  const formula = '$$\nh = 2\n$$';
  const fixture = book + formula+'\n\n'+example.join('\n')+'\n\n'+book;
  await open(fixture);
  await hit('.mf-math-block');
  await sendChars('+1');
  await wait(160);
  const changed = fixture.replace('h = 2','h = 2+1');
  const y = name => call(s => document.querySelector(s)?.getBoundingClientRect().top,name);
  const before = await y('.mf-code-wrap');
  const code = '.mf-code-wrap pre';
  await sendMouseClick(...await point(code,line,15));
  await wait(100);
  const after = await y('.mf-code-editor');
  const cursor = await call(() => {
    const a = document.activeElement;
    return [a.className,a.selectionStart,a.selectionEnd];
  });
  rec('changing the formula and clicking code below it keeps the clicked line under the pointer',
    Math.abs(before-after)<3 && cursor[0]==='mf-code-area' && cursor[1]===39 && cursor[2]===39,{before,after,cursor});
  await sendChars('中');
  const written = await raw();
  await undo();
  const undoCode = await raw();
  await undo();
  rec('code and preceding formula have their own undo boundaries',
    written===changed.replace('= readings','= 中readings') && undoCode===changed && await raw()===fixture,
    written.split('\n').filter(s=>s.includes('中')));
  for (const make of [
    lines => lines.map(s=>'  '+s).join('\r\n'),
    lines => lines.slice(1,-1).map(s=>'    '+s).join('\n')
  ]) {
    const src = make(example);
    await open(src);
    await sendMouseClick(...await point(code,line,15));
    await sendChars('中');
    const value = await raw();
    await undo();
    rec('rendered code maps hidden indentation and highlighted text to the field '+JSON.stringify(src.slice(0,6)),
      value===src.replace('= readings','= 中readings') && await raw()===src,value);
  }
  for (const tail of ['','  旁记']) {
    const img = '![木尺](刻度.svg)';
    await open(img+tail);
    await hit('.mf-img');
    await sendChars('中');
    const value = await raw();
    await undo();
    const restored = await raw();
    await sendChars('再');
    const branch = await raw();
    await undo();
    rec('click an image, type after it and undo without rewriting the path '+(tail?'in prose':'on its own'),
      value===img+'中'+tail && restored===img+tail && branch===img+'再'+tail && await raw()===restored,
      {value,restored,branch});
  }

  const fs = require('node:fs'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'image-edge-'));
  const file = path.join(dir,'轻舟.md');
  fs.writeFileSync(path.join(dir,'刻度.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="36"><path d="M3 3h70" stroke="#333"/></svg>');
  const marked = '![木尺](刻度.svg)  图旁。\r\n\r\n未改动的末行。  \r\n';
  const expected = marked.replace(')  ',')中  ');
  fs.writeFileSync(file,'\uFEFF'+marked);
  const reopen = () => call(async name => __app.openDoc(await PF.read(name)),file);
  await reopen();
  await wait(110);
  await hit('.mf-img');
  await sendKey('/',['control']);
  const position = await call(() => __app.sourcePane.cm.getCursor().ch);
  await sendKey('/',['control']);
  await sendChars('中');
  const actual = await raw();
  const saved = actual===expected && await run('__app.save()');
  rec('a loaded image keeps its path and following spaces through source, write and BOM/CRLF reopen',
    position===marked.indexOf(')')+1 && saved && fs.readFileSync(file).equals(Buffer.from('\uFEFF'+expected)) &&
    await reopen() && await raw()===expected,{position,actual});

  const prose = book + formula+'\n\n码头上一叶轻舟，借泊北岸。\n\n'+book;
  await open(prose);
  await hit('.mf-math-block');
  await sendChars('+1');
  await wait(160);
  const p = '.mf-block-math + .mf-block-blank + .mf-block .mf-p';
  const from = await point(p,'轻舟，',2), to = await point(p,'轻舟，',0);
  await sendMouseDrag(...from,...to);
  const selected = await call(() => {
    const s = getSelection();
    return {text:s.toString(),reverse:s.rangeCount && s.focusOffset===s.getRangeAt(0).startOffset};
  });
  await sendChars('中');
  const result = await raw();
  rec('a drag starting below an expanded formula still selects the intended text',
    selected.text==='轻舟' && selected.reverse && result===prose.replace('h = 2','h = 2+1').replace('轻舟','中'),
    {selected,changed:result.split('\n').filter(s=>s.includes('中'))});
  await undo();
  await undo();
};
