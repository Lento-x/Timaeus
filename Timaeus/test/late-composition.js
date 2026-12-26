'use strict';

// Keep the candidate in its original editing surface while two earlier blocks
// change height. The source contains the final image and TeX from the start.
module.exports = async function ({win,run,rec,sendKey,sendChars,wait}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const debug = win.webContents.debugger;
  const compose = text => debug.sendCommand('Input.imeSetComposition',{text,
    selectionStart:text.length,selectionEnd:text.length});
  const picture = await call(() => {
    const image = document.createElement('canvas');
    image.width = 230;
    image.height = 180;
    return image.toDataURL();
  });
  const matrix = '\\begin{matrix}a\\\\b\\\\c\\\\d\\\\e\\end{matrix}';
  const pad = ('雨后走过渡口，沿岸的台阶都还湿着。\r\n\r\n').repeat(24);
  const raw = pad+'![图]('+picture+')\r\n\r\n$$\r\n'+matrix+'\r\n$$\r\n\r\n一叶轻舟过江南。\r\n\r\n'+pad;
  const state = async () => {
    await wait(85);
    return call(() => {
      const a = __app, e = a.editor, view = e.activeView(), s = getSelection();
      const box = a.dom.scroller.getBoundingClientRect();
      const r = s.rangeCount && s.getRangeAt(0).getBoundingClientRect();
      const draft = a.readDraft(), {raw,owner} = window.lateComposition;
      return {composing:e.composing,dirty:a.dirty,owner:owner===view,focused:view===document.activeElement,
        steps:a.doc.undoStack.length+(e._draftHistory?.pos||0),
        y:r && r.top-box.top,visible:!!r && r.height>0 && r.top>=box.top && r.bottom<=box.bottom,
        selected:s.toString(),reverse:s.anchorNode===s.focusNode && s.anchorOffset>s.focusOffset,
        text:view?.querySelector('p')?.textContent,original:a.doc.serialize()===raw,
        draft:draft===raw?'original':draft===raw.replace('轻舟','中')?'one':
          draft===raw.replace('轻舟','中文')?'two':draft==null?'pending':'unexpected'};
    });
  };
  const disconnect = require('./debug-session')(debug);
  try {
    for (const cancel of [true,false]) {
      await call(async raw => {
        const a = __app;
        await a.setMode('live');
        await a.openText(raw,'渡口.md',null);
        const idx = a.blocks.findIndex(b=>MF.blockText(a.li,b).includes('轻舟'));
        a.virt.scrollToIndex(idx,'center');
        const image = document.querySelector('#write .mf-img');
        const math = document.querySelector('#write .mf-math-block');
        window.lateComposition = {raw,idx,image,math};
        image.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
        math.textContent = '⋯';
        await image.decode();
      },raw);
      await wait(85);
      await call(() => {
        const a = __app, test = window.lateComposition;
        a.editor.enter(test.idx,{placeCaret(view) {
          test.owner = view;
          const node = view.querySelector('p').firstChild;
          getSelection().setBaseAndExtent(node,4,node,2);
        }});
        a.editor.updateContext();
        const caret = getSelection().getRangeAt(0).getBoundingClientRect();
        const box = a.dom.scroller.getBoundingClientRect();
        a.virt.scrollBy(caret.top-box.top-box.height/2);
      });
      const start = await state();
      await compose('zh');
      const imageGain = await call(async url => {
        const {image} = window.lateComposition, old = image.offsetHeight;
        image.src = url;
        await image.decode();
        return image.offsetHeight-old;
      },picture);
      const decoded = await state();
      await compose('zhong');
      const mathGain = await call(tex => {
        const {math} = window.lateComposition, old = math.offsetHeight;
        katex.render(tex,math,{displayMode:true});
        return math.offsetHeight-old;
      },matrix);
      const typeset = await state();
      const steady = p => p.visible && p.focused && Math.abs(p.y-start.y)<=2;
      const pending = (p,text) => steady(p) && p.owner && p.composing && p.original && !p.dirty && !p.steps &&
        p.text==='一叶'+text+'过江南。' && ['pending','original'].includes(p.draft);
      const intact = p => steady(p) && !p.composing && !p.dirty && !p.steps && p.draft==='original' &&
        p.selected==='轻舟' && p.reverse && p.text==='一叶轻舟过江南。';
      rec('the same IME owner follows late image and formula layout before '+(cancel?'cancel':'commit'),
        intact(start) && imageGain>80 && mathGain>40 && pending(decoded,'zh') && pending(typeset,'zhong'),
        {start,imageGain,decoded,mathGain,typeset});
      if (cancel) {
        await compose('');
        const back = await state();
        rec('cancel after reflow restores the original direction without candidate residue',intact(back),back);
        continue;
      }
      await debug.sendCommand('Input.insertText',{text:'中'});
      const first = await state();
      await sendChars('文');
      const next = await state();
      const step = async key => { await sendKey(key,['control']); return state(); };
      const undo = await step('Z'), back = await step('Z'), redo = await step('Y'), end = await step('Y');
      const written = (p,expected) => steady(p) && !p.composing && p.dirty && p.draft===expected;
      rec('confirm once after reflow, keep writing, undo to the reversed selection and redo',
        written(first,'one') && written(next,'two') && written(undo,'one') && intact(back) &&
        written(redo,'one') && written(end,'two'), {first,next,undo,back,redo,end});
    }
  } finally {
    disconnect();
    await call(() => { delete window.lateComposition; });
  }
};
