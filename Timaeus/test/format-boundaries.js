'use strict';

module.exports = async function ({run, rec}) {
  const cases = await run('(' + (async () => {
    const a = window.__app, e = a.editor, out = [];
    for (const [kind, raw, expected] of [
      ['strike', '~~甲~~和乙\n\n丙', '~~甲和乙~~\n\n~~丙~~'],
      ['mark', '==甲==和乙\n\n丙', '==甲和乙==\n\n==丙=='],
      ['bold', 'A_B **bold** C\n\nD', '**A_B bold C**\n\n**D**'],
      ['mark', '**甲\n乙**\n\n丙', '==**甲\n乙**==\n\n==丙=='],
      ['code', '前\x60\x60甲\x60\x60后\n\n丙', '\x60前甲后\x60\n\n\x60丙\x60'],
      ['paragraph','- 甲\n\n  ~~~\n  - 保留\n  ~~~\n\n丙','甲\n\n~~~\n- 保留\n~~~\n\n丙']
    ]) {
      const tail = '\n\n# 未选中\n\n丁';
      await a.openText(raw + tail, 'styles.md', null);
      const end = a.blocks.findIndex(b => b.type === 'heading') - 2;
      e.selectDocument();
      e._docSel.focus = {blockIdx:end, blockId:a.blocks[end].id, charOffset:Infinity};
      e.syncDocSelectionVisual();
      a.action(kind);
      const changed = a.serialize();
      const check = () => a.dom.content.querySelector('.mf-h')?.textContent === '未选中' &&
        (!raw.includes('**甲\n') || !!a.dom.content.querySelector('mark strong'));
      const visible = check();
      a.undo();
      const undo = a.serialize() === raw + tail;
      a.redo();
      const redo = a.serialize() === changed;
      await a.openText(changed, 'reopen.md', null);
      out.push({kind, raw, changed, ok: changed === expected + tail && undo && redo && visible && check()});
    }
    return out;
  }).toString() + ')()');
  for (const row of cases) rec('format safety, history and re-open ' + row.kind, row.ok, row);
};
