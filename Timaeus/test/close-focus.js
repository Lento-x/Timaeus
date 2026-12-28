'use strict';

// Hold the last request in transit long enough for Chromium to blur the
// entire page. Reopening the same file cancels that close. Only the original
// window may receive the next key, with the same backward selection.
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function ({dir,wait,rec,win}) {
  const manager = global.__markflowWindows;
  const root = fs.mkdtempSync(path.join(dir,'close-focus-'));
  for (const mode of ['live','source','field']) {
    const raw = mode === 'field' ? '~~~\n甲轻舟乙\n~~~' : '甲轻舟乙';
    const file = path.join(root,mode+'.md');
    fs.writeFileSync(file,raw,{flag:'wx'});
    const peer = manager.openFileInWindow(file,{forceNewWindow:true}).window;
    const c = peer.webContents;
    const run = code => c.executeJavaScript('(async()=>{const a=window.__app;'+code+'})()',true);
    try {
      if (process.env.TIMAEUS_SMOKE_BACKGROUND === '1') {
        c.debugger.attach('1.3');
        await c.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
      }
      for (let n=0; n<150 && manager.noteDocument(peer).filePath!==file; n++) await wait(40);
      if (manager.noteDocument(peer).filePath!==file) throw Error('Close test cannot open '+mode);
      const before = await run(`
        a.settings.autoSave = a.settings.recovery = false;
        if ('${mode}'==='source') {
          await a.setMode('source');
          const cm = a.sourcePane.cm;
          cm.focus();
          cm.setSelection({line:0,ch:3},{line:0,ch:1});
        } else if ('${mode}'==='field') {
          a.editor.enter(0);
          document.activeElement.setSelectionRange(1,3,'backward');
        } else {
          a.editor.enter(0,{placeCaret(v) {
            const t = v.querySelector('p').firstChild;
            getSelection().setBaseAndExtent(t,3,t,1);
          }});
        }
        window.positionNow = ()=>{
          const t = document.activeElement, cm = a.sourcePane?.active && a.sourcePane.cm;
          const selection = cm ? [cm.getCursor('anchor').ch,cm.getCursor('head').ch] :
            a.editor.rich ? [getSelection().anchorOffset,getSelection().focusOffset] :
            [t.selectionStart,t.selectionEnd,t.selectionDirection];
          return {raw:a.readDraft(),active:t.tagName,selection,inert:document.body.inert};
        };
        return positionNow();`);
      await wait(80);
      const frame = c.mainFrame, send = frame.send;
      let delayed;
      frame.send = function (channel,packet) {
        if (channel==='desktop:request' && packet?.args?.[0]==='validate') {
          delayed = () => send.call(frame,channel,packet);
          return;
        }
        return send.apply(this,arguments);
      };
      peer.close();
      for (let n=0; n<120 && !delayed && !peer.isDestroyed(); n++) await wait(30);
      if (!delayed) throw Error('No final validation for '+mode);
      await wait(100);
      const held = await run('return document.body.inert && !window.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertText",data:"临",cancelable:true,bubbles:true}))');
      const same = manager.openFileInWindow(file).window===peer;
      frame.send = send;
      for (let n=0; n<80 && await run('return document.body.inert'); n++) await wait(40);
      delayed();
      await wait(60);
      const resumed = await run('return positionNow()');
      c.sendInputEvent({type:'char',keyCode:'中'});
      await wait(100);
      const next = await run('return a.readDraft()');
      const back = await run('if(!a.undo())return null;await new Promise(requestAnimationFrame);return positionNow()');
      const matches = v => JSON.stringify(v)===JSON.stringify(before);
      rec('cancel after closing blur restores backward selection and the next character '+mode,
        held && same && before.raw===raw && matches(resumed) && next===raw.replace('轻舟','中') &&
        matches(back) && fs.readFileSync(file,'utf8')===raw, {held,same,before,resumed,next,back});
    } finally {
      if (!peer.isDestroyed()) peer.destroy();
      win.focus();
    }
  }
};
