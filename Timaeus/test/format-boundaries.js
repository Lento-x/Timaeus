'use strict';

module.exports = async function ({run, rec}) {
  const endpoints = await run('(' + (async () => {
    const a = window.__app, e = a.editor, results = [];
    async function select(raw, left, right, reverse) {
      await a.openText(raw, 'partial.md', null);
      e.selectDocument();
      e._docSel.anchor.charOffset = left;
      e._docSel.focus.charOffset = right;
      if (reverse) [e._docSel.anchor, e._docSel.focus] = [e._docSel.focus, e._docSel.anchor];
      e.syncDocSelectionVisual();
    }
    for (const [kind, raw, left, right, expected] of [
      ['italic', '**甲乙**\n\n丙丁', 1, 1, '**甲_乙_**\n\n*丙*丁'],
      ['bold', '[甲乙](https://example.org)\n\n丙丁', 1, 1, '[甲**乙**](https://example.org)\n\n**丙**丁'],
      ['italic', '==甲乙==\n\n丙丁', 1, 1, '==甲*乙*==\n\n*丙*丁'],
      ['bold', '~~甲乙~~\n\n丙丁', 1, 1, '~~甲**乙**~~\n\n**丙**丁'],
      ['bold', '*甲乙*\n\n丙丁', 1, 1, '*甲__乙__*\n\n**丙**丁'],
      ['quote', '> 甲甲\n>\n> 乙乙\n\n> 丙', 3, Infinity, '> 甲甲\n\n乙乙\n\n丙'],
      ['quote', '> 甲\n\n> 乙乙\n>\n> 丙丙', 0, 1, '甲\n\n乙乙\n\n> 丙丙'],
      ['quote', '- 甲\n- 乙\n- 丙\n\n丁', 1, Infinity, '- 甲\n\n> - 乙\n> - 丙\n\n> 丁'],
      ['paragraph', '- 甲\n- 乙\n- 丙\n\n丁', 1, Infinity, '- 甲\n\n乙\n\n丙\n\n丁'],
      ['paragraph', '> 甲\n>\n> 乙\n>\n> 丙', 1, 2, '> 甲\n\n乙\n\n> 丙'],
      ['bold', '> 甲\n>\n> 乙乙\n\n丙', 2, Infinity, '> 甲\n>\n> 乙**乙**\n\n**丙**'],
      ['h2', '中文\n换行\n\nEnglish\nwords', 0, Infinity, '## 中文换行\n\n## English words'],
      ['h2', '甲  \n乙\n\n丙', 0, Infinity, '## 甲\n## 乙\n\n## 丙']
    ]) {
      await select(raw, left, right, true);
      const before = getSelection().toString();
      a.action(kind);
      const after = a.serialize();
      const reversed = e.getDocSelectionBounds()?.reversed;
      const selected = getSelection().toString();
      a.undo();
      results.push({kind, raw, after, selected, reversed, ok:after === expected && a.serialize() === raw &&
        !!reversed && before.replace(/\s/g,'') === selected.replace(/\s/g,'')});
    }
    await select('甲\n\n乙\n\n丙', 0, Infinity, true);
    const steps = [];
    for (const action of ['list','bold','mark','quote']) {
      a.action(action);
      steps.push([a.serialize(), e.getDocSelectionBounds()?.reversed, getSelection().toString()]);
    }
    results.push({kind:'continuous', steps, ok:steps.every(s => s[1] && s[2].replace(/\s/g,'') === '甲乙丙') &&
      steps[3][0] === '> - ==**甲**==\n> \n> - ==**乙**==\n> \n> - ==**丙**=='});
    await a.openText('- 不改前\n\n甲\n\n乙\n\n- 不改后', 'adjacent.md', null);
    e.selectDocument();
    e._docSel = { anchor:{blockIdx:2, blockId:a.blocks[2].id, charOffset:0},
      focus:{blockIdx:4, blockId:a.blocks[4].id, charOffset:Infinity} };
    e.syncDocSelectionVisual();
    a.action('list');
    const kept = getSelection().toString();
    a.action('bold');
    const joined = a.serialize();
    results.push({kind:'neighbours', kept, joined, ok:kept.replace(/\s/g,'') === '甲乙' &&
      joined === '- 不改前\n\n- **甲**\n\n- **乙**\n\n- 不改后'});
    return results;
  }).toString() + ')()');
  for (const row of endpoints) rec('paragraph selection and history ' + row.kind, row.ok, row);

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
