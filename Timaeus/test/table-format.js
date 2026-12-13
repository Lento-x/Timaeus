'use strict';
module.exports = async function ({run,rec,sendKey,sendMouseClick,sendMouseDrag,dialog,shots}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const results = await call(async () => {
    const a = window.__app, e = a.editor, results = [];
    const raw = '| 名 | 录 | 末 |\r\n| :--- | ---: | :---: |\r\n| 前甲 | 乙 | 丙 |\r\n| 丁 | 戊后 | 不变 | 多余 |';
    for (const [kind,open,close=open] of [['mark','=='],['underline','<u>','</u>'],['bold','**'],['strike','~~'],['italic','*'],['code','\x60']]) {
      await a.openText(raw,'table-format.md',null);
      e.enter(0);
      const cells = a.dom.content.querySelectorAll('td');
      getSelection().setBaseAndExtent(cells[4].firstChild,1,cells[0].firstChild,1);
      const click = () => document.querySelector('#toolbar [data-act="'+kind+'"]').click();
      click();
      const actual = a.serialize();
      const expected = raw.replace(/[甲乙丙丁戊]/g, t=>open+t+close);
      const count = a.dom.content.querySelectorAll('td').length;
      click();
      const off = a.serialize();
      a.undo();
      const restored = a.serialize();
      a.undo();
      const original = a.serialize();
      a.redo();
      const redone = a.serialize();
      await a.openText(actual,'roundtrip.md',null);
      results.push({kind,actual,count,off,ok:count===6 && expected===actual && off===raw &&
        restored===expected && original===raw && redone===actual && a.serialize()===expected &&
        a.dom.content.querySelectorAll('td').length===6});
    }
    return results;
  });
  for (const r of results) rec('cell formatting and undo '+r.kind,r.ok,r);
  const mixed = await call(async () => {
    const a = window.__app, e = a.editor;
    const input = '前甲 | 乙 | 空\n:---|---:|:---:\n丙\\|丁 | | 戊后\n己 | 庚';
    await a.openText(input,'header.md',null);
    const cells = a.dom.content.querySelectorAll('th,td');
    getSelection().setBaseAndExtent(cells[0].firstChild,1,cells[5].firstChild,1);
    a.action('bold');
    const header = a.serialize();
    a.action('mark');
    const stacked = a.serialize();
    a.undo();
    const undone = a.serialize();
    const nested = '> a|b\n> ---|---\n> 前甲|乙后';
    await a.openText(nested,'nested.md',null);
    e.enter(0);
    const row = a.dom.content.querySelectorAll('td');
    getSelection().setBaseAndExtent(row[0].firstChild,1,row[1].firstChild,1);
    a.action('italic');
    return {header,stacked,undone,nested:a.serialize()};
  });
  rec('partial headers, empty cells, escaped pipes, short rows, stacking, quoted tables',
    mixed.header==='前**甲** | **乙** | **空**\n:---|---:|:---:\n**丙\\|丁** | | **戊**后\n己 | 庚' &&
    mixed.stacked.includes('==**丙\\|丁**==') && mixed.undone===mixed.header &&
    mixed.nested==='> a|b\n> ---|---\n> 前*甲*|*乙*后',mixed);

  const md = '| A | B | C |\n|---|---|---|\n| 前甲 | 乙 | 丙后 |\n\n甲段\n\n乙段';
  const points = await call(async md => {
    const a = window.__app;
    await a.openText(md,'mouse.md',null);
    await new Promise(done => requestAnimationFrame(()=>requestAnimationFrame(done)));
    const pos = cell => {
      const range = document.createRange();
      range.setStart(cell.firstChild,1);
      range.collapse(true);
      const r = range.getBoundingClientRect();
      return [Math.round(r.left),Math.round(r.top+r.height/2)];
    };
    const cells = a.dom.content.querySelectorAll('td');
    const b = document.querySelector('#toolbar [data-act=bold]').getBoundingClientRect();
    return {from:pos(cells[0]),to:pos(cells[2]),btn:[Math.round(b.left+b.width/2),Math.round(b.top+b.height/2)]};
  },md);
  const drag = await sendMouseDrag(...points.from,...points.to,false);
  await sendMouseClick(...points.btn);
  const expected = md.replace('前甲 | 乙 | 丙后','前**甲** | **乙** | **丙**后');
  const actual = await run('window.__app.serialize()');
  await sendKey('B',['control']);
  const off = await run('window.__app.serialize()');
  rec('real cross-cell drag, toolbar bold, Ctrl+B toggle',actual===expected && off===md,{drag,actual,off});
  await sendKey('Z',['control']);
  await call(() => {
    const a = window.__app;
    a.editor.clearDocSelection(false);
    const p = a.dom.content.querySelectorAll('.mf-p');
    getSelection().setBaseAndExtent(p[0].firstChild,0,p[1].firstChild,2);
  });
  await sendKey('Q',['control','shift']);
  const joined = expected.replace('甲段\n\n乙段','> 甲段\n>\n> 乙段');
  const firstQuote = await run('window.__app.serialize()');
  await sendKey('Q',['control','shift']);
  const unquoted = await run('window.__app.serialize()');
  await sendKey('Z',['control']);
  rec('repeat the quote shortcut to unwrap all paragraphs and undo in one step',
    firstQuote===joined && unquoted===expected && await run('window.__app.serialize()')===joined,
    {firstQuote,unquoted});
  const file = require('node:path').join(shots,'table-and-quote.md');
  const previous = dialog.showSaveDialog;
  let check;
  try {
    dialog.showSaveDialog = async () => ({canceled:false,filePath:file});
    check = await call(async file => {
      const a = window.__app;
      const saved = await a.saveAs();
      if (!saved) return {saved};
      await a.openDoc(await PF.read(file));
      return {raw:a.serialize(),bold:a.dom.content.querySelectorAll('td strong').length,
        quotes:a.dom.content.querySelectorAll('blockquote').length,paragraphs:a.dom.content.querySelectorAll('blockquote p').length};
    },file);
  } finally { dialog.showSaveDialog = previous; }
  rec('save and reopen preserves individual bold cells and one multi-paragraph quote',
    check.raw===joined && check.bold===3 && check.quotes===1 && check.paragraphs===2,check);
};
