'use strict';
module.exports = async function ({run, sendKey, rec}) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const draft = () => run('window.__app.editor.snapshotEdit()?.text');
  const fence = '\x60\x60\x60';
  for (const [label, raw, expected] of [
    ['toolbar', 'abc', fence + '\nabc\n\n' + fence],
    ['language spacing', '~~~~  js example\nabc\n~~~~~', '~~~~  js example\nabc\n\n~~~~~'],
    ['widget', '~~~js\r\nabc\r\n~~~', '~~~js\r\nabc\r\n\r\n~~~'],
    ['quote', '> ~~~~js\n> abc\n> ~~~~', '> ~~~~js\n> abc\n>\n> ~~~~'],
    ['list', '- A\n\n  ~~~\n  abc\n  ~~~', '- A\n\n  ~~~\n  abc\n\n  ~~~'],
    ['multiple paragraphs', 'A\n\nabc', fence + '\nA\n\nabc\n\n' + fence]
  ]) {
    await call(async (raw, label) => {
      const a = window.__app, e = a.editor;
      await a.openText(raw, 'fences.md', null);
      if (label === 'multiple paragraphs') {
        e.selectDocument();
        a.action('codeblock');
        return;
      }
      e.enter(0);
      if (label === 'toolbar') {
        e.selectText(e.activeView(), 'abc');
        document.querySelector('#toolbar [data-act="codeblock"]').click();
      } else if (e.rich) {
        const code = e.activeView().querySelector('pre code');
        getSelection().collapse(code, code.childNodes.length);
      }
    }, raw, label);
    const initial = await draft();
    await sendKey('Enter');
    const one = await draft();
    await sendKey('Z', ['control']);
    const undo = await draft();
    await sendKey('Z', ['control','shift']);
    const redo = await draft();
    for (let i = 1; i < 10; i++) await sendKey('Enter', i === 1 ? ['shift'] : []);
    const final = await call(async () => {
      const a = window.__app;
      a.editor.commit(false);
      const md = a.doc.serialize();
      await a.openText(md, 'reopened.md', null);
      const nodes = a.dom.content.querySelectorAll('pre code');
      return [nodes.length, nodes[0]?.textContent, a.readDraft() === md];
    });
    rec(label + ' keeps one code block and ten newlines through undo / reopen',
      one === expected && undo === initial && redo === one && final[0] === 1 &&
      final[1].endsWith('abc' + '\n'.repeat(10)) && final[2], {initial,one,undo,redo,final});
  }
};
