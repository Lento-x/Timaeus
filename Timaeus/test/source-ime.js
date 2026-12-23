'use strict';

// Electron can measure the anchor supplied to the IME. The actual candidate
// list belongs to Windows and needs a separate native input check.
module.exports = async function ({win,run,rec,sendKey,wait}) {
  const web = win.webContents, zoom = web.getZoomFactor(), debug = web.debugger;
  const disconnect = require('./debug-session')(debug);
  const call = (fn,...args) => run('(' + fn + ')(...' + JSON.stringify(args) + ')');
  const font = await run('__app.settings.fontSize');
  try {
    for (const [factor,size] of [[1,16],[.625,12],[1.25,24],[1.5,32]]) {
      web.setZoomFactor(factor);
      await call(async size => {
        const a = __app;
        await a.setMode('live');
        a.settings.fontSize = size;
        a.applySettings();
        await a.openText('一叶轻舟过江南。\r\nWi0x123 轻舟，过江。\r\n','舟.md',null);
        await a.setMode('source');
        const cm = a.sourcePane.cm;
        cm.refresh();
        cm.focus();
        cm.setSelection({line:0,ch:4},{line:0,ch:2});
      },size);
      const glyphs = await call(() => {
        const cm = __app.sourcePane.cm;
        const positions = Array.from({length:cm.getLine(1).length+1},(_,ch) =>
          cm.cursorCoords({line:1,ch},'window'));
        const misses = [], widths = [];
        positions.slice(0,-1).forEach((r,ch) => {
          const p = cm.coordsChar({left:r.left+.5,top:(r.top+r.bottom)/2},'window');
          if (p.line !== 1 || p.ch !== ch) misses.push(ch);
          if (ch < 7) widths.push(positions[ch+1].left-r.left);
        });
        return {misses,widths};
      });
      rec('mixed Chinese source character positions and Latin spacing at '+factor+' × '+size,
        !glyphs.misses.length && glyphs.widths.length===7 &&
        Math.max(...glyphs.widths)-Math.min(...glyphs.widths)<.1,glyphs);
      for (const text of ['z','zhong']) {
        await debug.sendCommand('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
      }
      await wait(100);
      const anchor = await call(() => {
        const pane = __app.sourcePane, cm = pane.cm, input = cm.getInputField();
        const cursor = cm.cursorCoords(null,'window');
        return {focus:input === document.activeElement, composing:pane.composing,
          line:cm.getLine(0), delta:input.getBoundingClientRect().bottom - cursor.bottom};
      });
      await debug.sendCommand('Input.insertText',{text:'中'});
      await wait(100);
      const changed = await run('__app.sourcePane.cm.getLine(0)');
      await sendKey('Z',['control']);
      const restored = await call(() => {
        const cm = __app.sourcePane.cm;
        return cm.getLine(0) === '一叶轻舟过江南。' && cm.getCursor('anchor').ch === 4 &&
          cm.getCursor('head').ch === 2 && cm.hasFocus();
      });
      rec('source IME anchor follows the line at ' + factor + ' × ' + size,
        anchor.composing && anchor.focus && anchor.line === '一叶zhong过江南。' &&
        Math.abs(anchor.delta) < 2 && changed === '一叶中过江南。' && restored,{anchor,changed,restored});
    }
  } finally {
    disconnect();
    web.setZoomFactor(zoom);
    await call(async size => {
      const a = __app;
      await a.setMode('live');
      a.settings.fontSize = size;
      a.applySettings();
    },font);
  }
};
