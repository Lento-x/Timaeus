'use strict';

module.exports = function ({run,sendKey,wait}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const key = (k,...mods) => sendKey(k,mods);
  async function open(text,source=false) {
    await call(async (text,source) => {
      const a=__app;
      if (a.finder.isOpen()) a.finder.close(false);
      await a.setMode('live');
      await a.openText(text,'江上小记.md',null);
      if (!a.dom.outline.classList.contains('hidden')) a.toggleOutline();
      a.dom.findInput.value = a.dom.replaceInput.value = '';
      a.finder.setReplaceRowVisible(false);
      if (source) await a.setMode('source');
      else a.dom.scroller.focus();
    },text,source);
    await wait(80);
  }
  const snapshot = () => call(() => {
    const a=__app, edit=a.editor.hasUncommittedChanges()?a.editor.snapshotEdit():null;
    return {text:a.doc.serializeDraft(edit),input:a.dom.replaceInput.value,focus:document.activeElement.id,dirty:a.dirty};
  });
  return {call,key,open,snapshot};
};
