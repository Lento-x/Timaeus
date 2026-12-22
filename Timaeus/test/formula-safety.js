'use strict';

// A malformed preview still owns its TeX. Touch only the character beside it.
module.exports = async function({run,rec,wait,win,sendChars,sendKey,dir}) {
  const fs=require('node:fs'), path=require('node:path');
  const work=fs.mkdtempSync(path.join(dir,'formula-'));
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const bytes=md=>Buffer.from('\ufeff'+md);
  const draft=()=>call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
  const ctrl=k=>sendKey(k,['control']);
  const cases=[
    ['unfinished','甲乙 $\\frac{x$ 仍在写。  ',1],
    ['dollars','甲乙 $a+\\$b$ 和 $\\text{船\\$价}$ 还有 $x+\\$$。',0],
    ['escaped','甲乙 $\\notacommand{<img src=x>}+2$。',1],
    ['nested','> - [x] 甲乙 $x_{i$ 先写到这里。\n> - [ ] $\\frac{a}{b}$  \n',1],
    ['table','| 对照 | 公式 |\n| --- | --- |\n| 甲乙 $x_{i$ | $a+\\$b$ |',1],
  ];
  for (const [kind,line,count] of cases) {
    const raw='# 临时校样\r\n\r\n'+line.replaceAll('\n','\r\n')+'\r\n\r\n尾声  \n';
    const expected=raw.replace('甲乙','甲中乙'), file=path.join(work,kind+'.md');
    fs.writeFileSync(file,bytes(raw));
    const before=await call(async file=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openDoc(await PF.read(file));
      const i=a.blocks.findIndex(b=>MF.blockText(a.li,b).includes('甲乙'));
      e.enter(i,{placeCaret(view){
        const nodes=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
        while(nodes.nextNode()) {
          const t=nodes.currentNode, at=t.data.indexOf('甲乙');
          if(at>=0){getSelection().collapse(t,at+1);return;}
        }
      }});
      const v=e.activeView(),errors=v.querySelectorAll('.mf-math-error');
      return {errors:errors.length,invalid:[...errors].every(n=>n.dataset.mfError&&n.ariaInvalid==='true'),
        rendered:v.querySelectorAll('.katex').length,unsafe:!!v.querySelector('img')};
    },file);
    await sendChars('中');const typed=await draft();
    await ctrl('Z');const undo=await draft();
    await ctrl('Y');const redo=await draft();
    await call(async()=>{await __app.save();});
    const disk=fs.readFileSync(file);
    const opened=await call(async f=>{
      await __app.openDoc(await PF.read(f));return __app.doc.serialize();
    },file);
    rec('formula '+kind+' survives editing a neighbour, undo, redo, BOM save and reopen',
      before.invalid&&!before.unsafe&&before.errors===count&&(kind!=='dollars'||before.rendered===3)&&
      typed===expected&&undo===raw&&redo===expected&&disk.equals(bytes(expected))&&opened===expected,
      {before,typed,undo,redo,saved:disk.equals(bytes(expected)),opened});
  }

  const raw='船边 $\\frac{x$ 未完。\r\n\r\n$$\r\nx+\r\n\\sqrt{a\r\n$$';
  const repair=raw.replace('frac{x','frac{x}{y}');
  await call(async raw=>{
    const a=__app;await a.openText(raw,'改公式.md',null);
    a.editor.enter(0);
    const n=a.editor.activeView().querySelector('.mf-math-error');
    n?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
  },raw);
  await wait(90);
  const prompt=await call(()=>({id:document.activeElement.id,value:document.activeElement.value,
    reason:document.getElementById('modal-detail').textContent}));
  if(prompt.id==='modal-input'){
    await ctrl('A');await win.webContents.insertText('\\frac{x}{y}');await sendKey('Enter');await wait(90);
  }
  const edited=await draft();
  const valid=await call(()=>!!__app.editor.activeView()?.querySelector('.katex'));
  await sendChars('中');const continued=await draft();
  await ctrl('Z');const undoText=await draft();
  await ctrl('Z');const undoMath=await draft();
  rec('inline error shows its position, repairs as one formula and resumes after it',
    prompt.value==='\\frac{x'&&prompt.reason.includes('列')&&valid&&edited===repair&&
    continued===repair.replace('$ 未完','$中 未完')&&undoText===repair&&undoMath===raw,
    {prompt,edited,valid,continued,undoText,undoMath});

  const block=await call(async raw=>{
    const a=__app;await a.openText(raw,'改公式块.md',null);
    a.editor.enter(a.blocks.findIndex(b=>b.type==='math'));
    const t=document.querySelector('.mf-math-area');
    if(!t)return null;
    t.setSelectionRange(t.value.length,t.value.length);
    return {invalid:t.ariaInvalid,reason:t.getAttribute('aria-description')};
  },raw);
  if (block) await sendChars('}');
  const fixed=await call(()=>({invalid:document.querySelector('.mf-math-area')?.ariaInvalid,
    rendered:!!document.querySelector('.mf-math-block .katex')}));
  const preview=await draft();
  if(block)await sendKey('Escape');
  const cancel=await draft();
  rec('block error points to the second line, updates while typing and cancels without a rewrite',
    block?.invalid==='true'&&block.reason.includes('第 2 行')&&fixed.invalid==='false'&&fixed.rendered&&
    preview===raw.replace('sqrt{a','sqrt{a}')&&cancel===raw,{block,fixed,preview,cancel});

  const matches=await call(async()=>{
    const a=__app,f=a.finder;
    await a.openText('甲 $x$，乙 $a+\\$x$，丙 $x$，丁 $x_{i$，末行 x。','找公式.md',null);
    f.open(false);
    a.dom.findInput.value='x';
    f.runFind('x');
    const objects=[...a.dom.content.querySelectorAll('.katex, .mf-math-inline')];
    const locations=[];
    for(let i=0;i<f.matches.length;i++){
      const t=f.activeTarget;
      locations.push(t?.range?.toString()||objects.indexOf(t?.element));
      f.findNext();
    }
    a.dom.findInput.value='';
    f.close(false);
    return locations;
  });
  rec('find visits each formula in reading order and returns to ordinary prose',
    matches.join(',')==='0,1,2,3,x',matches);
};
