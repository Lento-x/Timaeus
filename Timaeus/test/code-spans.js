'use strict';

// A code span displays soft breaks as spaces. Preserve the spelling of
// each surviving gap, including when both sides change in one draft.
module.exports=async function({run,rec,sendKey,sendChars}){
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'spans-'));
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const open=file=>call(async file=>{
    const a=__app;
    await a.setMode('live');await a.openDoc(await PF.read(file));
    a.editor.enter(0,{atStart:true});
  },file);
  const mark=(word,after=true)=>call((word,after)=>{
    const v=__app.editor.activeView(),it=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
    while(it.nextNode()){
      const n=it.currentNode,i=n.data.indexOf(word);
      if(i>=0){getSelection().collapse(n,i+Number(after));return}
    }
    throw Error('Missing '+word);
  },word,after);
  const state=()=>call(()=>{
    const a=__app,e=a.editor;
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),dirty:a.dirty,body:e.activeView()?.querySelector('code.mf-code')?.textContent};
  });
  const undo=()=>sendKey('Z',['control']);
  const bytes=raw=>Buffer.from('\ufeff'+raw);
  const samples=[
    ['pad','` 甲乙 `','甲乙'],['left','` 甲乙`',' 甲乙'],['right','`甲乙 `','甲乙 '],
    ['blank','`   `','   '],['ticks','`甲``乙`','甲``乙'],
    ['long','`` 甲`乙 ``','甲`乙'],['tab','`甲\r\n\t乙`','甲 \t乙'],
    ['fold','`甲\n乙`','甲 乙'],['indent','`甲\r\n  乙`','甲 乙'],
    ['quote','`甲\r\n>    乙`','甲 乙','> - '],
    ['mixed','`` 甲\n 丙`丁\r\n  乙 ``','甲 丙`丁 乙'],
    ['edges','`\n 甲乙\n`','甲乙'],['link','[`甲\n 乙`](./江.md "记")','甲 乙']
  ];
  for(const [name,token,body,prefix=''] of samples){
    const raw=prefix+'早安，'+token+'。  \r\n\r\n末行';
    const file=path.join(dir,name+'.md');
    fs.writeFileSync(file,bytes(raw));await open(file);
    const before=await state();
    await mark('早');await sendChars('中');const outside=await state();
    await undo();const back=await state();
    rec('a neighbouring edit preserves inline code '+name,before.raw===raw&&before.body===body&&
      outside.raw===raw.replace('早','早中')&&back.raw===raw&&!back.dirty,{before,outside,back});
    if(name==='blank')continue;
    await mark('甲');await sendChars('中');
    await mark('乙',false);await sendChars('文');
    const expected=raw.replace('甲','甲中').replace('乙','文乙');
    const changed=await state();
    await undo();const once=await state();await sendKey('Y',['control']);
    const saved=await run('__app.save()');
    const disk=fs.readFileSync(file).equals(bytes(expected));
    await open(file);const again=await state();
    rec('two edits and exact BOM save/reopen in code '+name,
      changed.raw===expected&&(once.raw===raw||once.raw===raw.replace('甲','甲中'))&&saved&&disk&&
      again.raw===expected&&!again.dirty&&again.body===body.replace('甲','甲中').replace('乙','文乙'),
      {changed,once,saved,disk,again});
    if(body==='甲 乙')for(const key of ['Delete','Backspace']){
      const del=key==='Delete';
      await mark(del?'中':'文',del);await sendKey(key);await sendChars('在');
      const typed=await state();
      await undo();const prior=await state();
      if(prior.raw!==expected)await undo();
      const restored=await state();
      rec('explicitly delete the folded break '+name+' '+key,
        typed.raw===expected.replace(/中[\s\S]*文/,'中在文')&&restored.raw===expected,{typed,prior,restored});
    }
  }
};
