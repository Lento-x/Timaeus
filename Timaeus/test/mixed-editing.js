'use strict';
module.exports = async function ({run, sendKey, rec}) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  for (const [md, key, expected, type = '', mods = []] of [
    ['> - 甲│乙','Enter','> - 甲\n> - 乙'],
    ['- > 甲│乙','Enter','- > 甲\n  >\n  > 乙'],
    ['> - > 甲│乙','Enter','> - > 甲\n>   >\n>   > 乙'],
    ['> 甲│乙','Enter','> 甲  \n> 乙','',['shift']],
    ['> - 甲│乙','Enter','> - 甲  \n>   乙','',['shift']],
    ['3. 甲│乙\n4. 丙','Enter','3. 甲\n4. 乙\n5. 丙'],
    ['- [x] 甲│乙\n  - [x] 子项','Enter','- [x] 甲\n- [ ] 乙\n  - [x] 子项'],
    ['- [x] │甲','Backspace','- 甲'],
    ['- 甲│\n- 乙','Delete','- 甲乙'],
    ['> - 乙\n> - │甲','Backspace','> - 乙甲'],
    ['> - 甲│','Enter Enter','> - 甲\n>\n> 外层','外层'],
    ['> 前\n>\n> - 甲│\n>\n> 后','Enter Enter','> 前\n>\n> - 甲\n>\n> 外层\n>\n> 后','外层'],
    ['- 甲│','Enter Enter','- 甲\n\n正文','正文'],
    ['## 甲│','Enter','## 甲\n\n正文','正文'],
    ['## │甲','Backspace','甲'],
    ['> 甲│\n>\n> - [x] 乙','Delete','> 甲\n>\n> - [x] 乙'],
    ['|A|B|\n|---|---|\n|甲│|乙|','Delete','|A|B|\n|---|---|\n|甲|乙|'],
    ['> 甲│\n>\n> $$\n> x\n> $$','Delete','> 甲\n>\n> $$\n> x\n> $$']
  ]) {
    await call(async md => {
      const a = window.__app, e = a.editor;
      await a.openText(md.replace('│',''),'mixed.md',null);
      e.enter(0);
      const walker = document.createTreeWalker(e.activeView(), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, i = node.data.indexOf('甲');
        if (i !== -1) {
          getSelection().collapse(node, i + Number(md.includes('甲│')));
          return;
        }
      }
      throw Error('missing mixed case anchor ' + md);
    },md);
    for (const k of key.split(' ')) await sendKey(k,mods);
    if (type) await call(t => document.execCommand('insertText',false,t), type);
    const state = await call(async () => {
      const a = window.__app;
      const nestedP = !!a.dom.content.querySelector('p p');
      a.editor.commit(false);
      const raw = a.serialize();
      await a.openText(raw,'mixed-reopen.md',null);
      return {raw,nestedP,reopen:a.serialize()};
    });
    rec('mixed ' + key + ' ' + JSON.stringify(md), !state.nestedP && state.raw.trimEnd() === expected &&
      state.reopen === state.raw, {expected,state});
  }
};
