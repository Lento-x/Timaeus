'use strict';
module.exports = async function ({run, sendKey, rec}) {
  const call = (fn, ...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const state = () => call(() => {
    const a = window.__app, e = a.editor;
    const draft = e.isEditing() && e.snapshotEdit();
    return a.blocks.map((b,i) => draft && draft.idx === i ? draft.text : e.doc.getBlockText(i)).join('');
  });
  const original = '> 庄子与惠子游于濠梁之上。\n>\n> 庄子曰：“是鱼之乐也。”\n\n> 惠子曰：“安知鱼之乐？”\n>\n> 庄子曰：“子非我。”';
  const together = original.replace('\n\n> ','');
  const paragraphs = original.replace('\n\n> ','\n>\n> ');
  const inside = original.replace('\n\n> ','\n>\n> \n>\n> ');
  const outside = original.replace('\n\n> ','\n\n\n> ');
  await call(async md => {
    const a = window.__app;
    await a.openText(md,'dialogue.md',null);
    a.editor.enter(0);
    const p = a.editor.activeView().querySelector('blockquote > p:last-child');
    a.editor.placeCaretInQuoteParagraph(p, false);
    // IME confirmation must not join or split paragraphs.
    const v = a.editor.activeView();
    v.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    for (const key of ['Backspace','Delete','Enter']) {
      v.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,isComposing:true}));
    }
    v.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  },original);
  rec('composition keys leave the quote intact', await state() === original);
  const steps = [];
  for (const key of ['Delete','Enter','Enter']) {
    await sendKey(key);
    steps.push(await state());
  }
  await call(() => {
    const e = window.__app.editor;
    e.placeCaretInQuoteParagraph(e.activeView().querySelectorAll('blockquote > p')[2], true);
  });
  await sendKey('Backspace');
  steps.push(await state());
  await run('document.execCommand("insertText",false,"我的评论。")');
  steps.push(await state());
  await sendKey('Z',['control']);
  steps.push(await state());
  await sendKey('Delete');
  steps.push(await state());
  const expected = [together, paragraphs, inside, outside, outside.replace('\n\n\n','\n\n我的评论。\n\n'),outside,original];
  rec('continuous quote edits, type a comment, undo typing and remove its empty paragraph',
    expected.every((s,i) => s === steps[i]), steps);
  const stable = await call(async () => {
    const a = window.__app;
    a.editor.commit(false);
    const text = a.doc.serialize();
    await a.openText(text, 'reopened.md',null);
    return [a.dom.content.querySelectorAll('blockquote').length, a.readDraft()];
  });
  rec('dialogue reopens as two independent quotes',stable[0] === 2 && stable[1] === original,stable);

  const large = await call(async () => {
    const a = window.__app, e = a.editor;
    const side = '长文段落'.repeat(40) + '\n\n';
    const prefix = side.repeat(1800), suffix = side.repeat(1800);
    const upper = '> 第一段\n>\n'.repeat(150) + '> 上';
    const lower = '> 下\n>\n' + '> 另一段\n>\n'.repeat(150) + '> 末尾';
    const original = prefix + upper + '\n\n' + lower + '\n\n' + suffix;
    await a.openText(original,'large-dialogue.md',null);
    const idx = a.blocks.findIndex(b => b.type === 'quote');
    a.virt.scrollToIndex(idx,'start');
    e.enter(idx);
    const p = e.activeView().querySelector('blockquote > p:last-child');
    e.placeCaretInQuoteParagraph(p,false);
    const t = performance.now();
    e.activeView().dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}));
    const elapsed = Math.round(performance.now() - t);
    const joined = a.readDraft() === prefix + upper + lower.slice(2) + '\n\n' + suffix;
    a.undo();
    return {joined,restored:a.readDraft() === original,elapsed,mounted:a.virt.nodes.size,blocks:a.blocks.length};
  });
  rec('long middle quote join preserves surroundings and bounded mounting',
    large.joined && large.restored && large.mounted < 100, large);
};
