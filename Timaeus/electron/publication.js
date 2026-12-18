'use strict';
// Only the main process can publish a file. Keep native paths and handles
// out of IPC. Never use an overwrite-capable rename to create a new file.
const fs = require('node:fs/promises');
const path = require('node:path');

function windows() {
  const kernel = require('koffi').load('kernel32.dll');
  const move = kernel.func('int __stdcall MoveFileExW(str16, str16, uint32_t)');
  const replace = kernel.func('int __stdcall ReplaceFileW(str16, str16, str16, uint32_t, void *, void *)');
  const lastError = kernel.func('uint32_t __stdcall GetLastError()');
  const open = kernel.func('intptr_t __stdcall CreateFileW(str16,uint32_t,uint32_t,void *,uint32_t,uint32_t,void *)');
  const close = kernel.func('int __stdcall CloseHandle(intptr_t)');
  const codes = {2:'ENOENT',3:'ENOENT',5:'EACCES',32:'EBUSY',33:'EBUSY',80:'EEXIST',112:'ENOSPC',183:'EEXIST'};
  const native = path.toNamespacedPath;
  function failed() {
    const errno = lastError();
    throw Object.assign(new Error('Windows 无法完成文件替换（'+errno+'）。'),{code:codes[errno] || 'EIO'});
  }
  function hold(target, allowRename = true) {
    // Only the original must allow FILE_SHARE_DELETE for ReplaceFileW.
    // The published document stays readable during confirmation.
    const file = open(native(target),0x80000000,allowRename ? 5 : 1,null,3,0,null);
    if (file === -1) failed();
    return () => close(file);
  }
  async function publish(tmp,target,backup) {
    const ok = backup ? replace(native(target),native(tmp),native(backup),0,null,null)
      : move(native(tmp),native(target),0);
    if (!ok) failed();
  }
  return {publish,hold,holdPublished:target => hold(target,false),hasBackup:true};
}

async function portable(tmp,target,backup) {
  if (backup) return fs.rename(tmp,target);
  await fs.link(tmp,target);
  await fs.unlink(tmp).catch(() => {});
}

module.exports = process.platform === 'win32' ? windows() : {publish:portable};
