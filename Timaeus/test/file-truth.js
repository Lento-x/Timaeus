'use strict';
// Exercise three independent versions of the same draft. All disk I/O is in
// the test profile or a fresh temporary subdirectory.
const fs = require('node:fs'), path = require('node:path');

module.exports = async function({run,rec,dir,shot,wait,sendKey,sendChars}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const file = path.join(fs.mkdtempSync(path.join(dir,'versions-')),'渡口 · 春.md');
  const source = '\ufeff轻舟靠岸。\r\n\r\n尾声。  \n';
  fs.writeFileSync(file,source);
  const read = () => call(() => {
    const a = __app, el = id => document.getElementById(id);
    const warning = id => el(id)?.hidden ? '' : el(id)?.innerText;
    a.syncStatsPopover();
    return {state:el('st-save')?.textContent,dirty:a.dirty,save:warning('save-warning'),
      backup:warning('draft-warning'),format:el('pop-format')?.textContent,
      disk:el('pop-disk')?.textContent,recovery:el('pop-recovery')?.textContent,
      location:el('pop-recovery-path')?.textContent?.endsWith('.json')};
  });
  const saved = text => fs.readFileSync(file,'utf8')===source.replace('轻舟',text);
  async function checkpoint() {
    await wait(1500);
    await call(async () => {await __app._draft?.tail});
    return read();
  }
  await call(async file => {
    const a=__app;
    window.__diskQA={save:PF.save,recovery:PF.recovery,auto:a.settings.autoSave,drafts:a.settings.recovery};
    a.settings.autoSave=a.settings.recovery=false;
    a.setMode('live');
    await a.openDoc(await PF.read(file));
  },file);
  try {
    const opened=await read();
    rec('details distinguish opening a BOM and mixed endings from a confirmed write',
      opened.state==='已打开' && /UTF-8.*BOM.*混合/.test(opened.format) && opened.recovery?.includes('关闭'),opened);
    await call(()=>{
      const a=__app, fixture=__diskQA;
      a.editor.enter(0,{atStart:true});
      PF.save=async (...args)=>{
        await new Promise(resolve=>fixture.resume=resolve);
        return fixture.save(...args);
      };
    });
    await sendChars('春');
    await sendKey('S',['control']);
    await sendChars('中');
    await call(async ()=>{
      const q=__diskQA;
      PF.save=q.save;
      q.resume();
      await __app._savePromise;
    });
    const behind=await read();
    rec('an earlier save receipt leaves 中 dirty and describes the older disk version',
      behind.state==='仍有新修改'&&behind.dirty&&saved('春轻舟'),behind);
    await call(async()=>{__app.settings.recovery=true;await __app.saveSettings();__app.scheduleRecovery()});
    const backup=await checkpoint();
    rec('a live draft checkpoint has its own time and location and never confirms the file',
      backup.dirty&&backup.state===behind.state&&backup.location&&/上次.*\d/.test(backup.recovery)&&saved('春轻舟'),backup);
    await call(()=>{PF.recovery=(op,data)=>op==='write'?Promise.resolve({error:'恢复空间已满'}):__diskQA.recovery(op,data)});
    await sendChars('岸');
    const failure=await checkpoint();
    await wait(1700);
    const persists=await read();
    rec('backup failures outlast toasts, preserve the last success and give a manual save route',
      /本次未备份.*恢复空间已满.*Ctrl\+S/.test(failure.backup)&&failure.backup===persists.backup&&
      /上次.*\d/.test(failure.recovery)&&failure.location&&failure.dirty&&saved('春轻舟'),failure);
    await shot('file-backup');
    await call(()=>{PF.recovery=__diskQA.recovery;__app.scheduleRecovery()});
    const retry=await checkpoint();
    rec('a new backup clears only the backup warning',!retry.backup&&retry.dirty&&saved('春轻舟'),retry);
    await sendKey('S',['control']);
    await call(async ()=>{await __app._savePromise});
    const ok=await read();
    rec('manual save confirms the exact second draft and retires the temporary copy',
      ok.state==='已保存'&&!ok.dirty&&!ok.location&&!ok.backup&&saved('春中岸轻舟')&&/写入.*\d/.test(ok.disk),ok);
    await call(()=>document.querySelector('#st-info').click());await wait(180);
    await shot('file-details');
    await sendKey('Escape');
    await call(async()=>{await __app.openDoc({name:'未命名.md',text:'新稿'})});
    const unnamed=await read();
    rec('an unnamed manuscript cannot inherit time, format or path from a previous save',
      unnamed.state==='未保存'&&!unnamed.location&&!unnamed.format?.includes('BOM')&&!unnamed.disk?.includes('已写入'),unnamed);
  } finally {
    await call(async()=>{
      const a=__app,q=__diskQA;
      PF.save=q.save; PF.recovery=q.recovery;
      q.resume?.();
      await a.endRecovery();
      a.settings.autoSave=q.auto; a.settings.recovery=q.drafts;
      await a.saveSettings();
      a.closeMenus();
      delete window.__diskQA;
    });
  }
};
