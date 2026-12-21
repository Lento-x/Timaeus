'use strict';

// Compare the whole document. Collapsing the selection to a caret must not
// change which paragraph is turned into a list or move it out of its parent.
module.exports = async function({run,rec,sendKey,sendChars}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const state = () => call(() => {
    const a = window.__app, e = a.editor, s = getSelection(), node = s.focusNode;
    const focus = node?.nodeType === 1 ? node : node?.parentElement;
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),selected:s.toString(),
      reverse:s.anchorNode === s.focusNode && s.anchorOffset > s.focusOffset,
      owner:focus?.closest('li')?.parentElement?.tagName,active:document.activeElement === e.activeView(),
      toast:a.dom.toast.textContent};
  });
  const undo = () => sendKey('Z',['control']);
  const redo = () => sendKey('Y',['control']);
  const around = '\r\n\r\n<!-- 旧    &amp;   稿 -->  \n\n  [表]: <资料/原表 录.md> "参照"  \r\n';
  const cases = [
    ['quote','> 桥下有三层石阶。\n>\n> 石阶露出水面。','> 桥下有三层石阶。\n>\n> §石阶露出水面。'],
    ['nested','> >前段\r\n> >\r\n> > 石阶**清晰**。[^一]\r\n> >\r\n> >下段',
      '> >前段\r\n> >\r\n> > §石阶**清晰**。[^一]\r\n> >\r\n> >下段'],
    ['wrap','>首段\n>\n> 石阶  \r\n> [清晰](a%20b.md "题")',
      '>首段\n>\n> §石阶  \r\n> ¦[清晰](a%20b.md "题")'],
    ['footnote','[^一]: 水落\n\n    石阶露出\n\n    另段','[^一]: 水落\n\n    §石阶露出\n\n    另段'],
    ['table','> | 甲 |\n> | --- |\n> | 乙 |\n>\n> 石阶露出','> | 甲 |\n> | --- |\n> | 乙 |\n>\n> §石阶露出']
  ];
  for (const [label,before,template] of cases) {
    for (const [kind,marker,reverse] of [['list','- ',false],['tasklist','- [ ] ',true],['olist','1. ',false]]) {
      const raw = before+around;
      const expected = template.replace('§',marker).replace('¦',kind==='olist'?'   ':'  ')+around;
      await call(async (raw,reverse,kind) => {
        const a=window.__app,e=a.editor;
        a.setMode('live');
        await a.openText(raw,'石阶.md',null);
        e.enter(0);
        const walker = document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
        while(walker.nextNode()) {
          const n = walker.currentNode, i = n.data.indexOf('石阶');
          if (i<0 || !n.data.startsWith('石阶')) continue;
          getSelection().setBaseAndExtent(n,i+(reverse?2:1),n,i+(reverse?0:1));
          e.updateContext();
          a.dispatch(kind);
          return;
        }
        throw Error('Cannot find paragraph');
      },raw,reverse,kind);
      const converted = await state();
      await sendChars('中');
      const next = await state();
      await undo();
      const undone = await state();
      await undo();
      const original = await state();
      await redo();
      const again = await state();
      await redo();
      const final = await state();
      const reopened = await call(async () => {
        const a = window.__app, raw = a.serialize();
        await a.openText(raw,'石阶.md',null);
        return {raw:a.serialize(),item:!!a.dom.content.querySelector('li'),
          table:!!a.dom.content.querySelector('table'),note:!!a.dom.content.querySelector('.mf-footnote-def')};
      });
      rec(label+' '+kind+' wraps only the touched paragraph, keeps selection and replays 中',
        converted.raw === expected && converted.owner === (kind==='olist'?'OL':'UL') && converted.active &&
        converted.reverse === reverse && next.raw === expected.replace(marker+'石阶',marker+(reverse?'中':'石中阶')) &&
        undone.raw === expected && original.raw === raw && original.reverse === reverse &&
        again.raw === expected && again.reverse === reverse && final.raw === next.raw && reopened.raw === next.raw &&
        reopened.item && reopened.table === (label === 'table') && reopened.note === (label === 'footnote'),
        {converted,next,undone,original,again,final,expected,reopened});
    }
  }
  for (const [kind,marker] of [['list','- '],['olist','1. '],['tasklist','- [ ] ']]) {
    for (const body of ['','石阶']) {
      await call(async () => {
        const a = window.__app;
        await a.openText('> 原段\r\n','续写.md',null);
        a.editor.enter(0);
      });
      await sendKey('Enter');
      if (body) await sendChars(body);
      await call(k => window.__app.dispatch(k),kind);
      const expected = '> 原段\r\n>\r\n> '+marker+body+'\r\n';
      const made = await state();
      await undo();
      const before = await state();
      await redo();
      const again = await state();
      await sendKey('/',['control']);
      const point = await call(() => window.__app.sourcePane.cm.getCursor());
      await sendKey('/',['control']);
      await sendChars('中');
      const typed = await state();
      rec('Enter then '+kind+' on '+(body || 'empty paragraph')+' keeps the caret through undo and source mode',
        made.raw === expected && before.raw === expected.replace(marker,'') && again.raw === expected &&
        point.line === 2 && point.ch === marker.length+body.length+2 &&
        typed.raw === expected.slice(0,-2)+'中\r\n',{made,before,again,point,typed});
    }
  }
};
