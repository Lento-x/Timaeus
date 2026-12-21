'use strict';

module.exports = async function({run,rec,sendKey,sendChars}) {
  const call = (fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const bold = '**王先生的《论语》译注**', link = '[附录](appendix.md)', note = '[^一]';
  const prefix = '> - [x] 读完了', more = '，参见', end = '节的正文。';
  const def = '\n\n[^一]: 此处保留原注。';
  const body = '。\n> - [ ] 明天继续阅读。\n>\n> 下一段是补充说明。\n\n## 下一节\n\n这里是下一'+end;
  const cases = [
    ['bold in', 'strong',true, bold+more+link+note, bold.slice(0,-2)+'¦**'],
    ['bold out','strong',false,bold+more+link+note, bold+'¦'],
    ['link in','a',true,bold+more+link,bold+more+'[附录¦](appendix.md)'],
    ['link out','a',false,bold+more+link,bold+more+link+'¦'],
    ['link before note','a',false,bold+more+link+note,bold+more+link+'¦'],
    ['after note','sup',false,bold+more+link+note,bold+more+link+note+'¦'],
    ['code in','code',true,'`书名`尾','`书名¦`'],
    ['math out','.katex',false,'$x+y$尾','$x+y$¦'],
    ['nested','em',true,'**王_先生_**尾','**王_先生¦_**'],
  ];
  const start = (raw,selector,inside,options={})=>call(async (raw,selector,inside,{local,forward,file,offscreen})=>{
    const a=window.__app,e=a.editor;
    a.setMode('live');
    if (file) await a.openDoc(await PF.read(file));
    else await a.openText(raw,'行内边界.md',null);
    const root=e.docBlockRoot(0,a.renderOpts());
    const el=root.querySelector('p '+selector);
    if (!el) throw new Error('Missing '+selector);
    const left=inside?[el.firstChild,el.firstChild.length]:
      [el.parentNode,[...el.parentNode.childNodes].indexOf(el)+1];
    if (local) {
      const right=[root.querySelector('blockquote > p:last-child').firstChild,5];
      e.enter(0,{placeCaret(){
        getSelection().setBaseAndExtent(...(forward?left:right),...(forward?right:left));
      }});
      return;
    }
    const start=e.docPointFromDom(...left);
    const i=a.blocks.findLastIndex(b=>b.type==='paragraph');
    const end={blockIdx:i,blockId:a.blocks[i].id,charOffset:5};
    a.dom.scroller.focus({preventScroll:true});
    e.showSelection(start,end,!forward);
    if (offscreen) {
      a.virt.scrollToIndex(Math.floor(i/2),'center');
      a.virt.render(true);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return !a.virt.getMountedElement(0) && !a.virt.getMountedElement(i);
    }
  },raw,selector,inside,options);
  const state=()=>call(()=>{
    const a=window.__app,e=a.editor,b=e.selectionBounds();
    const s=getSelection();
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),pos:b&&e.sourcePosition({selection:b})?.source[0],
      focus:document.activeElement===e.activeView(),at:s.focusNode?.parentElement?.tagName,
      text:s.focusNode?.data,i:s.focusOffset,toast:a.dom.toast.textContent};
  });
  const action=op=>op==='中'?sendChars('中'):op==='paste'?call(()=>{
    const cd=new DataTransfer();
    cd.setData(MF.clipboardTypes.TIMAEUS_MARKDOWN,'新**内容**');
    cd.setData('text/plain','新**内容**');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cd,bubbles:true,cancelable:true}));
  }):op==='olist'||op==='italic'?call(kind=>window.__app.fmt(kind),op):sendKey(op);
  const undo=()=>sendKey('Z',['control']);
  const redo=()=>sendKey('Z',['control','shift']);
  const selected=(s,line,ch,other,forward=false)=>{
    const from=forward?s.pos?.anchor:s.pos?.head, to=forward?s.pos?.head:s.pos?.anchor;
    return from?.line===0 && from.ch===ch && to?.line===line && to.ch===other;
  };
  const ordered=raw=>raw.replace('> - ','> 1. ').replace('> - [ ]','> 2. [ ]')
    .replace('> 下一段','> 3. 下一段').replace('## 下一节','1. 下一节').replace('这里是下一','2. 这里是下一');
  const italic=(name,raw)=>{
    const first=name.startsWith('bold')?raw.replace(more+link,'*'+more+link+'*'):raw;
    return first.replace(/(尾?。)\n/,'*$1*\n')
      .replace('明天继续阅读。','*明天继续阅读。*').replace('下一段是补充说明。','*下一段是补充说明。*')
      .replace('## 下一节','## *下一节*').replace('这里是下一','*这里是下一*');
  };
  for(const [name,tag,inside,src,retained] of cases) {
    const raw=prefix+src+body+def;
    const left=prefix+retained;
    for(const op of ['中','Delete','Enter','Backspace','paste','olist','italic']) {
      await start(raw,tag,inside);
      const before=await state();
      await action(op);
      const after=await state();
      await sendChars('中');
      const typed=await state();
      const next=op==='Enter'?left.replace('¦','')+'\n> - [ ] ¦':
        op==='paste'?left.replace('¦','')+'新**内容**¦':
        op==='olist'?left.replace('- ','1. '):op==='中'?left.replace('¦','中¦'):left;
      const expected=next.replace('¦','中')+end+def;
      const format=op==='italic'||op==='olist';
      const intermediate=op==='italic'?italic(name,raw):op==='olist'?ordered(raw):next.replace('¦','')+end+def;
      const original=s=>s.raw===raw && selected(s,7,left.indexOf('¦'),5);
      const edited=s=>s.raw===intermediate && (format?
        selected(s,7,next.indexOf('¦'),op==='italic'?6:8):!s.pos&&s.focus);
      const written=s=>s.raw===expected && !s.pos && s.focus;
      await undo(); const once=await state();
      await undo(); const twice=await state();
      await redo(); const oneRedo=await state();
      await redo(); const again=await state();
      const ok=original(before)&&edited(after)&&written(typed)&&edited(once)&&original(twice)&&edited(oneRedo)&&written(again);
      rec('inline edge '+name+' '+op+' + 中 and replay',ok,ok?expected.split('\n')[0]:
        {before,after,typed,once,twice,oneRedo,again,intermediate,expected});
    }
    await start(raw.replaceAll('\n','\r\n'),tag,inside);
    const mapped=await call(()=>{
      const a=window.__app;
      a.setMode('source');
      const {anchor,head}=a.sourcePane.cm.listSelections()[0];
      a.setMode('live');
      return {anchor,head};
    });
    const back=await state();
    await sendChars('中');
    const continued=await state();
    const ch=left.indexOf('¦');
    rec('inline edge CRLF source '+name,selected({pos:mapped},7,ch,5) && selected(back,7,ch,5) &&
      continued.raw===(left.replace('¦','中')+end+def).replaceAll('\n','\r\n'),{mapped,back,continued});

    // A live multiline draft has DOM points instead of virtual bookmarks.
    const local=prefix+src+'。\n> - [ ] 明天继续阅读。\n>\n> 这里是下一'+end+def;
    const forward=!inside;
    await start(local,tag,inside,{local:true,forward});
    const original=await state();
    await sendKey('Delete');
    await sendChars('中');
    const result=await state();
    await undo(); await undo();
    const restored=await state();
    rec('inline edge active task '+name,selected(original,3,ch,7,forward) &&
      result.raw===left.replace('¦','中')+end+def && restored.raw===local &&
      selected(restored,3,ch,7,forward),{original,result,restored});
  }

  // Undo the character only, then take a different branch. The restored
  // caret must still be on the right side of the same delimiter.
  for (const [name,tag,inside,src,retained] of cases) {
    await start(prefix+src+body+def,tag,inside,{forward:true});
    await sendKey('Backspace');
    await sendChars('中');
    await undo();
    await sendChars('文');
    await redo();
    const branch=await state();
    rec('inline edge forward undo branch '+name,
      branch.raw===prefix+retained.replace('¦','文')+end+def && branch.focus,branch);
  }

  const code='`a`';
  await start(prefix+code+body+def,'code',true);
  await run("window.__app.editor.pastePlainText(' * + _')");
  await sendChars('中');
  const literal=await state();
  rec('inline edge plain paste into code stays literal',
    literal.raw===prefix+'`a * + _中`'+end+def,literal);

  const fs=require('node:fs'), path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'inline-'));
  const file=path.join(dir,'边界.md');
  const url="](  <./附录%20一.md>  '出处'  )";
  const gap=Array.from({length:240},(_,i)=>'中间第'+(i+1)+'段。').join('\n\n');
  const first=prefix+bold+more+'[附录';
  const raw=(first+url+note+body.replace('## 下一节',gap+'\n\n## 下一节')+def).replaceAll('\n','\r\n');
  const expected=first+'中'+url+end+def.replaceAll('\n','\r\n');
  fs.writeFileSync(file,'\uFEFF'+raw);
  const detached=await start(raw,'a',true,{file,offscreen:true});
  await sendKey('Delete');
  await sendChars('中');
  const typed=await state();
  await undo(); await undo();
  const original=await state();
  await redo(); await redo();
  const saved=await run('window.__app.save()');
  const equal=fs.readFileSync(file).equals(Buffer.from('\uFEFF'+expected));
  const reopened=await call(async file=>{
    const a=window.__app;
    await a.openDoc(await PF.read(file));
    const el=a.dom.content.querySelector('p a');
    return {raw:a.serialize(),label:el?.textContent,title:el?.title};
  },file);
  rec('inline edge offscreen link, replay and exact BOM save/reopen',
    detached && typed.raw===expected && original.raw===raw && selected(original,487,first.length,5) &&
    saved && equal && reopened.raw===expected && reopened.label==='附录中' && reopened.title==='出处',
    {detached,typed,restored:original.pos,saved,equal,reopened});

  // Exercise the real click handler but intercept opening the file.
  const info=await call(()=>{
    const a=window.__app,e=a.editor,el=a.dom.content.querySelector('p a');
    const r=document.createRange();
    r.selectNode(el);
    const copy=e.extractCleanSelection(r,true);
    const md=e.markdownFromSelectionRange(r,{...a.renderOpts(),hadNewline:false});
    const open=a.openPath;
    let target;
    try {
      a.openPath=async path=>{target=path;};
      el.dispatchEvent(new MouseEvent('click',{ctrlKey:true,bubbles:true,cancelable:true}));
    } finally { a.openPath=open; }
    e.enter(0,{placeCaret(){getSelection().collapse(el.firstChild,1);}});
    e.updateContext();
    const marker=e.activeView().querySelector('.mf-delimiter-url');
    const oldUrl=marker.textContent;
    marker.textContent='./新版.md';
    marker.dispatchEvent(new InputEvent('input',{bubbles:true}));
    return {target,oldUrl,md,html:copy.html,edited:a.serialize()};
  });
  rec('inline edge link target for navigation, clean clipboard and explicit edits',
    info.oldUrl==='./附录%20一.md' && info.target?.endsWith('/附录 一.md') &&
    info.md==='[附录中'+url && !info.html.includes('data-mf-link-source') &&
    info.html.includes('href="file:') && info.edited===expected.replace('./附录%20一.md','./新版.md'),info);
};
