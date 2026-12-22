'use strict';

// Opt-in. Use Windows UI Automation on this one visible test window. No
// desktop search, mouse injection, system clipboard or speech settings.
module.exports = async function({run,rec,sendKey,win}) {
  const execFile = require('node:util').promisify(require('node:child_process').execFile);
  const script = require('node:path').join(__dirname,'windows-access.ps1');
  const token = 'Test-' + process.pid;
  const raw = '# ' + token + '\r\n\r\n江边的轻舟。桥下的轻舟。  \r\n';
  await run('__app.openText(' + JSON.stringify(raw) + ',"UIA.md",null)');
  const handle = win.getNativeWindowHandle();
  const id = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
  const {stdout} = await execFile('powershell.exe', [
    '-NoProfile','-NonInteractive','-File',script,String(process.pid),String(id),token,'轻舟','小舟','下一个匹配'
  ],{windowsHide:true,timeout:25000});
  const result = JSON.parse(stdout);
  rec('Windows UI Automation reads find, next and replace on a private manuscript',
    result.query==='查找内容' && result.replace==='替换为' && result.next==='下一个匹配', result);
  rec('Windows exposes the line around the current word, not just a result number',
    result.context.includes('前文「江边的轻舟。桥下的」') && result.context.includes('当前匹配「轻舟」'),result.context);
  const edited = await run('__app.doc.serialize()');
  rec('Windows Value and Invoke change only the second match',
    edited===raw.replace('桥下的轻舟','桥下的小舟'),edited);
  await sendKey('Escape');
  await sendKey('Z',['control']);
  rec('Windows-initiated replace is a single undo',await run('!__app.dirty && __app.doc.serialize()')===raw);
};
