'use strict';

module.exports = async function({run,rec,sendKey,sendChars,wait,photo,dir,win}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const ctrl = key => sendKey(key,['control']);
  const open = (code,reverse=false) => call(async (code,reverse) => {
    const a=window.__app;
    a.setMode('live');
    await a.openText(code,'语言栏.md',null);
    a.editor.enter(0);
    const input=document.querySelector('.mf-lang-input');
    input.focus();
    if (reverse) input.setSelectionRange(0,2,'backward');
  },code,reverse);
  const snapshot = () => call(() => {
    const a=window.__app, e=a.editor, input=document.querySelector('.mf-lang-input');
    const list = document.getElementById(input?.getAttribute('aria-controls'));
    const l=list?.getBoundingClientRect(), t=input?.getBoundingClientRect();
    const active=document.getElementById(input?.getAttribute('aria-activedescendant'));
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),focus:document.activeElement.className,
      value:input?.value,selected:input?.value.slice(input.selectionStart,input.selectionEnd),
      direction:input?.selectionDirection,active:active?.textContent,options:list?.childElementCount,
      open:list?.matches(':popover-open'),native:!!input?.list,expanded:input?.getAttribute('aria-expanded'),
      aligned:l?.height>0 && Math.abs(l.right-t.right)<8 && l.top>=0 && l.bottom<=innerHeight &&
        Math.min(Math.abs(l.top-t.bottom),Math.abs(l.bottom-t.top))<10};
  });
  const code='~~~\r\nabc\r\n~~~\r\n';
  await open(code);
  await sendChars('j');
  await sendKey(win?'Down':'ArrowDown'); await wait(90);
  const choice=await snapshot();
  if (photo) {await photo(require('node:path').join(dir,'language-choice.png'));console.log('test directory '+dir);}
  await sendKey('Enter');
  const chosen=await snapshot();
  await ctrl('Z'); const back=await snapshot();
  await ctrl('Y'); const again=await snapshot();
  rec('language options use the editor, keep code focus and undo one completion at a time',
    !choice.native && choice.open && choice.expanded==='true' && choice.aligned &&
    choice.active==='javascript' && choice.options>=2 &&
    chosen.raw===code.replace('~~~','~~~javascript') && !chosen.open && chosen.focus==='mf-code-area' &&
    back.value==='j' && back.focus==='mf-lang-input' && again.raw===chosen.raw,{choice,chosen,back,again});

  const raw='  ~~~~  js  {#保持} \t\r\n轻舟\n ~~~~~\t\r\n';
  await open(raw,true);
  await sendChars('p');
  await call(()=>{
    const lang=document.querySelector('.mf-lang-input');
    const list=document.getElementById(lang.getAttribute('aria-controls'));
    [...list.children].find(item=>item.textContent==='python')?.click();
  });
  const clicked=await snapshot();
  await ctrl('Z'); const prefix=await snapshot();
  await ctrl('Z'); const original=await snapshot();
  rec('pointer completion keeps info attributes, indentation, mixed line endings and reverse selection',
    clicked.raw===raw.replace('js','python') && !clicked.open && clicked.focus==='mf-lang-input' &&
    prefix.raw===raw.replace('js','p') && original.raw===raw && original.selected==='js' &&
    original.direction==='backward',{clicked,prefix,original});
  await open(code);
  await sendChars('j'); await sendKey('Escape');
  const dismissed=await snapshot();
  await sendChars('s'); await sendKey('Enter'); await sendChars('中');
  const typed=await snapshot();
  rec('Escape dismisses suggestions without discarding the code draft and Enter accepts a free language',
    !dismissed.open && dismissed.value==='j' && dismissed.focus==='mf-lang-input' &&
    typed.raw==='~~~js\r\nabc中\r\n~~~\r\n' && !typed.open,{dismissed,typed});
};
