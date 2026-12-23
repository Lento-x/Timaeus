'use strict';
module.exports = async function ({run,sendKey,rec}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const open = (raw,from,to,reverse) => call(async (raw,from,to,reverse) => {
    const a = window.__app, e = a.editor;
    await a.openText(raw,'editing-phases.md',null);
    e.enter(0,{atStart:true});
    const view = e.activeView(), sel = getSelection();
    function point(text,end) {
      const w = document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
      while(w.nextNode()) {
        const t = w.currentNode, at = t.data.indexOf(text);
        if (at >= 0 && !t.parentElement.closest('.mf-delimiter')) return [t,at+(end ? text.length : 0)];
      }
      throw Error('Missing text '+text);
    }
    if (!from) return;
    const left = point(from,!to), right = to ? point(to,true) : left;
    sel.setBaseAndExtent(...(reverse ? right : left),...(reverse ? left : right));
    e.updateContext();
  },raw,from,to,reverse);
  const read = () => call(() => {
    const a=window.__app,e=a.editor;
    return a.doc.serializeDraft(e.snapshotEdit());
  });
  const command = action => call(action=>window.__app.dispatch(action),action);
  for (const raw of ['* 甲\n* 乙','+   甲\n\n+   乙','0. 甲\n1. 乙','3) 甲\r\n4) 乙\r\n',
    '1. 甲\n1. 乙','* [X] 甲\n* [ ] 乙','* 甲\n    + 乙\n    + 丙','- 甲\n\n  * 乙\n\n  丙']) {
    await open(raw,'乙');
    const result = await call(() => { document.execCommand('insertText',false,'改'); return window.__app.serialize(); });
    rec('edit preserves list source '+JSON.stringify(raw),result===raw.replace('乙','乙改'),{result});
  }
  for (const [raw,first,last,act,expected] of [
    ['- 甲\n- 乙\n- 丙','甲','丙','indent','- 甲\n- 乙\n- 丙'],
    ['- 甲\n- 乙\n  - 子\n- 丙','乙','丙','indent','- 甲\n  - 乙\n    - 子\n  - 丙'],
    ['- 甲\n  - 乙\n  - 丙\n  - 丁','乙','丙','outdent','- 甲\n- 乙\n- 丙\n  - 丁'],
    ['- 甲\n- 乙\n- [x] 丙','乙',null,'olist','- 甲\n1. 乙\n- [x] 丙'],
    ['* 甲\n* 乙\n* [X] 丙\n* 丁','乙','丙','olist','* 甲\n1. 乙\n2. [X] 丙\n* 丁'],
    ['- 前\n\n  - 子\n\n  后','前',null,'outdent','前\n\n- 子\n\n后']
  ]) {
    await open(raw,first,last,true);
    await command(act);
    const actual = await read();
    const dir = await call(() => {const s=getSelection();return s.isCollapsed || s.anchorNode===s.getRangeAt(0).endContainer;});
    let undo=raw,redo=actual;
    if (actual!==raw) {await command('undo');undo=await read();await command('redo');redo=await read();}
    const kinds=act==='olist'&&await call(()=>__app.blocks.map(b=>b.type==='list'?(b.ordered?'ol':'ul')+b.items.length:b.type));
    rec('scoped '+act+' '+JSON.stringify(raw),actual===expected && undo===raw && redo===expected && dir &&
      (!kinds || String(kinds)===(last?'ul1,ol2,ul1':'ul1,ol1,ul1')),{actual,undo,redo,dir,kinds});
  }
  await open('0) 甲\n1) 乙','乙');
  await sendKey('Enter');
  const extended=await read();
  rec('new ordered sibling inherits marker and zero base',extended==='0) 甲\n1) 乙\n2) ',{extended});
  await open('- 甲\n- \n- 乙');
  await call(()=>{const e=window.__app.editor;e.placeCaret(e.activeView().querySelectorAll('li')[1],true);});
  await sendKey('Backspace');
  const gap=await call(async()=>{
    const a=window.__app,e=a.editor,raw=a.serialize();
    await a.openText(raw,'gap.md',null); e.enter(0);
    const p=e.activeView().querySelector(':scope > p');
    if (p) e.placeCaret(p,true);
    return {raw,found:!!p};
  });
  if (gap.found) await sendKey('Delete');
  const rejoined=await read();
  rec('editable gap survives reopen and Delete rejoins siblings',gap.found && gap.raw==='- 甲\n\n\n- 乙' &&
    rejoined==='- 甲\n- 乙',{gap,rejoined});
  const key = name => call(name => {
    const v = window.__app.editor.activeView();
    return !v.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));
  },name);
  for (const [raw,first,last,expected] of [
    ['这是**重要**内容','重要','重要','这是（**重要**）内容'],
    ['前[网站](https://example.org "标题")后','网站','网站','前（[网站](https://example.org "标题")）后'],
    ['甲<!-- 注 -->乙','甲','乙','（甲<!-- 注 -->乙）'],
    ['甲![图](a.png)[^1]乙','甲','乙','（甲![图](a.png)[^1]乙）'],
    ['甲<span title="原">文字</span>乙','甲','乙','（甲<span title="原">文字</span>乙）']
  ]) {
    await open(raw,first,last,true);
    const handled = await key('（'), actual = await read();
    const reverse = await call(()=>{const s=getSelection(),r=s.getRangeAt(0);
      return !s.isCollapsed && s.anchorNode===r.endContainer && s.anchorOffset===r.endOffset;});
    await command('undo'); const undo=await read();
    await command('redo'); const redo=await read();
    rec('punctuation preserves objects and reverse selection '+raw,handled && actual===expected && reverse &&
      undo===raw && redo===expected,{actual,reverse,undo,redo});
  }
  for (const [raw,expected] of [
    ['- 外\n  * 头\n- 末','- 外\n  * 头\n\n    甲\n\n    **乙**\n- 末'],
    ['> 头','> 头\n>\n> 甲\n>\n> **乙**'],
    ['[^注]: 头','[^注]: 头\n\n    甲\n\n    **乙**']
  ]) {
    await open(raw,'头');
    await call(()=>window.__app.editor.pasteMarkdownText('甲\n\n**乙**'));
    const actual=await read();
    await command('undo');const undo=await read();
    await command('redo');const redo=await read();
    rec('paste stays inside '+raw,actual===expected && undo===raw && redo===expected,{actual,undo,redo});
  }
  const table='| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |';
  await open(table,'甲','丁');
  const blocked=await key('（');
  await command('comment');await command('list');
  await call(()=>window.__app.editor.pastePlainText('替换'));
  const stillTable=await read();
  rec('cross-cell punctuation, comment, list and paste preserve cells',blocked && stillTable===table,{stillTable});
  const note=await call(async()=>{
    const a=window.__app;
    await a.openText('原文','note.md',null);a.setMode('source');
    const cm=a.sourcePane.cm;
    cm.replaceSelection('见[^8] 与 [^自定] 和 `[^100]`\n\n[^6]: 草稿\n\n','end');
    a.insertFootnoteDef();const result=cm.getValue();a.setMode('live');return result;
  });
  rec('source footnote numbering uses pending references and definitions, skips code',note.includes('[^9]: 脚注说明'),{note});
  await open('- 甲\n- 乙','甲');
  const input=await call(()=>{
    const a=window.__app,e=a.editor,v=e.activeView();
    const emit = inputType => !v.dispatchEvent(new InputEvent('beforeinput',{inputType,cancelable:true,bubbles:true}));
    v.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    emit('insertParagraph');emit('deleteContentBackward');a.fmt('olist');a.undo();
    const composing=e.composing && !a.commitActiveEdit() && v.querySelectorAll('li').length===2;
    v.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    const handled=emit('insertParagraph');
    const after=e.snapshotEdit()?.text;
    const k=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
    v.dispatchEvent(k);
    const once=e.snapshotEdit()?.text;
    emit('insertParagraph');
    return {composing,handled,after,once,twice:e.snapshotEdit()?.text};
  });
  rec('IME leaves structure alone, beforeinput works with and without keydown',input.composing && input.handled &&
    input.after==='- 甲\n- \n- 乙' && input.once!==input.after && input.twice===input.once,input);
  await open('- [x] 任务','任务','任务');
  await sendKey('Backspace');
  await sendKey('Backspace');
  const failure=await call(()=>{
    const a=window.__app,e=a.editor,merge=e.doc.mergeBlocks;
    const view=e.activeView(),pos=e._draftHistory.pos,s=getSelection(),node=s.anchorNode,offset=s.anchorOffset;
    let tried=false;
    e.doc.mergeBlocks=()=>{tried=true;return -1;};
    try {view.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));}
    finally {e.doc.mergeBlocks=merge;}
    return {tried,kept:view===e.activeView() && e._draftHistory?.pos===pos && node===s.anchorNode && offset===s.anchorOffset,
      model:e.doc.getBlockText(0),draft:e.snapshotEdit()?.text};
  });
  rec('rejected exit retains pending checkbox and text history',failure.tried && failure.kept &&
    failure.model==='- [x] 任务' && failure.draft==='- ',failure);
  const initial='前\n\n- [x] 任务\n\n后';
  await call(async raw=>{
    const a=window.__app,e=a.editor;
    await a.openText(raw,'undo.md',null);e.enter(2);e.selectText(e.activeView(),'任务');
  },initial);
  const states=[initial],back=[],again=[];
  for(let i=0;i<4;i++){await sendKey('Backspace');states.push(await read());}
  for(let i=0;i<4;i++){await command('undo');back.push(await read());}
  for(let i=0;i<4;i++){await command('redo');again.push(await read());}
  rec('delete body, checkbox, list, gap and replay four separate steps',new Set(states).size===5 &&
    back.every((s,i)=>s===states[3-i]) && again.every((s,i)=>s===states[i+1]),{states,back,again});
  for (const middle of ['![图](a.png)','[^1]','&copy;','<!-- 注 -->','$x+1$']) {
    const raw='甲'+middle+'乙';
    await open(raw,'甲','乙');
    await command('bold');const actual=await read();
    await command('undo');const undo=await read();
    await command('redo');const redo=await read();
    rec('format prose around '+middle,actual==='**甲**'+middle+'**乙**' && undo===raw && redo===actual,
      {actual,undo,redo});
  }
  await open('甲<!-- 注释 -->乙','甲','注');
  const partial=await call(()=>{
    const e=window.__app.editor,v=e.activeView();
    const ev=new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'新'});
    v.dispatchEvent(ev);e.applyFormat('bold');e.pastePlainText('新');e.pasteMarkdownText('**新**');
    return {prevented:ev.defaultPrevented,draft:e.snapshotEdit()?.text};
  });
  rec('partial comment replacement keeps source in all input paths',partial.prevented &&
    partial.draft==='甲<!-- 注释 -->乙',partial);
  await open('前后\r\n\r\n末','前');
  const pasted=await call(()=>{
    const e=window.__app.editor;
    e.pasteMarkdownText('甲\n\n乙');
    return {at:e.snapshotEdit()?.text,raw:window.__app.doc.serializeDraft(e.snapshotEdit())};
  });
  await sendKey('Enter');
  const split=await read();
  await command('undo');const joined=await read();
  await command('undo');const original=await read();
  rec('paste then Enter keeps both siblings and CRLF, two undos restore source',pasted.at==='乙\r\n' &&
    pasted.raw==='前\r\n\r\n甲\r\n\r\n乙\r\n\r\n后\r\n\r\n末' &&
    split==='前\r\n\r\n甲\r\n\r\n乙\r\n\r\n\r\n后\r\n\r\n末' && joined===pasted.raw &&
    original==='前后\r\n\r\n末',{pasted,split,joined,original});
  await open('- 前\n- 后','后');
  const stale=await call(async()=>{
    const a=window.__app,e=a.editor;
    const li=e.activeView().querySelector('li');
    li.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    li.replaceWith(li.cloneNode(true));
    return {result:await a.dispatch('indent'),raw:e.snapshotEdit().text};
  });
  rec('stale menu cannot indent the previous caret',stale.result===false && stale.raw==='- 前\n- 后',stale);
  await open('甲\n\n末','甲');
  const diagram=await call(()=>{
    const a=window.__app,e=a.editor,v=e.activeView();
    const p=document.createElement('p');p.textContent='乙';p.className='mf-p';v.append(p);
    e.markChanged();a.insertMermaid();return a.serialize();
  });
  rec('diagram follows every fragment of the committed draft',diagram.startsWith('甲\n\n乙\n\n') &&
    diagram.indexOf('mermaid')>diagram.indexOf('乙') && diagram.endsWith('\n\n末'),{diagram});
  const code='> ~~~md\n> 甲\n> ~~~\n\n末';
  await open(code,'甲');
  await call(()=>window.__app.editor.pasteMarkdownText('\n- **乙**\n~~~'));
  const fenced=await read();
  await command('undo');const unfenced=await read();
  rec('nested code paste keeps newlines and expands the original fence',fenced==='> ~~~~md\n> 甲\n> - **乙**\n> ~~~\n> ~~~~\n\n末' &&
    unfenced===code,{fenced,unfenced});
  await open('- [X] 甲\n- 乙','乙');
  const sourceHistory=await call(()=>{
    const a=window.__app,e=a.editor;
    document.execCommand('insertText',false,'改');
    a.fmt('tasklist');
    a.setMode('source');
    const cm=a.sourcePane.cm,states=[cm.getValue()];
    for(const k of ['undo','undo','redo','redo']) {a[k](); states.push(cm.getValue());}
    a.setMode('live');return states;
  });
  rec('source mode preserves the boundary between typing and a checkbox action',
    sourceHistory.join('|')===['[ ] 乙改','乙改','乙','乙改','[ ] 乙改'].map(s=>'- [X] 甲\n- '+s).join('|'),{sourceHistory});
};
