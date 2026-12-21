'use strict';

// A single manuscript throughout. Exercise the actual commands, clipboard
// handlers, key routing and disk API. Never read or replace the OS clipboard.
module.exports = async function({run,rec,sendKey,sendChars,wait,dir,photo,win,eol='\r\n',mixed=true}) {
  const fs = require('node:fs'), path = require('node:path');
  const work = fs.mkdtempSync(path.join(dir,'article-'));
  const file = path.join(work,'小桥 水位记.md'), image = path.join(work,'水位.png');
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const nl = s => s.replace(/\n/g,eol);
  const old = '<!-- 旧    &amp;   稿 -->  '+(mixed?'\n\n':eol+eol)+'  [表]: <资料/原表 录.md> "参照"  '+eol;
  const seed = nl('小桥水位记\n\n')+old;
  const bytes = md => Buffer.from('\ufeff'+md);
  fs.writeFileSync(file,bytes(seed));
  fs.writeFileSync(path.join(work,'底稿.md'),bytes(seed));
  const key = (k,m) => sendKey(win && k==='ArrowDown'?'Down':k,m), enter = () => key('Enter'), tab = () => key('Tab');
  const ctrl = k => key(k,['control']);
  const undo = () => ctrl('Z'), redo = () => ctrl('Y'), toggle = () => ctrl('/');
  const insert = text => win ? win.webContents.insertText(text) : sendChars(text);
  const cmd = name => call(name=>window.__app.dispatch(name),name);
  const paste = text => call(text=>window.__app.pasteAsMarkdown(text),text);
  const move = (word,from,to) => call((word,from,to)=>{
    const a=window.__app,e=a.editor;
    if (!a.commitActiveEdit()) throw Error('could not commit before '+word);
    const i=a.blocks.findIndex(b=>MF.blockText(a.li,b).includes(word));
    if (i<0) throw Error('cannot locate '+word);
    a.virt.scrollToIndex(i,'nearest'); e.enter(i);
    const walker=document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n=walker.currentNode, at=n.data.indexOf(word);
      if (at<0) continue;
      getSelection().setBaseAndExtent(n,at+(from??word.length),n,at+(to??from??word.length));
      e.updateContext();
      return;
    }
    throw Error('no text node for '+word);
  },word,from,to);
  const log = [], trace = path.join(work,'演变.json');
  const state = async label => {
    const snapshot = await call(()=>{
      const a=window.__app,e=a.editor,t=document.activeElement,sel=getSelection(),cm=a.sourcePane?.active&&a.sourcePane.cm;
      const range=e.getDocSelectionBounds();
      return {md:cm?a.sourcePane.snapshot():a.doc.serializeDraft(e.snapshotEdit()),focus:t.className||t.tagName,
        idx:e.editing,selection:cm?cm.getSelection():sel.toString(),reverse:!!range?.reversed,
        field:t.value!=null?[t.selectionStart,t.selectionEnd,t.selectionDirection]:null,
        point:[sel.focusNode?.nodeName,sel.focusOffset],dirty:a.dirty,toast:a.dom.toast.textContent};
    });
    log.push({label,...snapshot});
    fs.writeFileSync(trace,JSON.stringify(log,null,2));
    if (process.env.TIMAEUS_TRACE_ARTICLE) console.log(label,JSON.stringify(snapshot));
    return snapshot;
  };
  const success = (name,ok,details) => rec('article '+name,ok,ok?{step:log.length}:details);
  const check = async (label,fn) => {
    const s=await state(label);
    success(label,fn(s),s);
    return s;
  };
  const reopen = () => call(async file=>{
    const a=window.__app;
    a.setMode('live');
    await a.openDoc(await PF.read(file));
    return a.blocks.filter(b=>b.type!=='blank'&&!b.empty).map(b=>b.type);
  },file);
  console.log('Article log '+trace);
  await reopen();
  await move('小桥水位记'); await cmd('h1'); await enter();
  await insert('正月初七，水痕比昨夜高了两指。'); await enter();
  await insert('桥下有三层石阶。'); await cmd('quote'); await enter();
  await insert('石阶露出水面。'); await cmd('list'); await enter();
  await insert('核对清晨的水位'); await cmd('tasklist'); await tab();
  const draft = nl('# 小桥水位记\n\n正月初七，水痕比昨夜高了两指。\n\n> 桥下有三层石阶。\n>\n> - 石阶露出水面。\n>   - [ ] 核对清晨的水位\n\n')+old;
  await check('起草、引用、列表与任务',s=>s.md===draft);
  await insert('中'); await check('缩进后续写',s=>s.md===draft.replace('清晨的水位','清晨的水位中'));
  await undo();
  await enter(); await enter(); await enter(); await state('退出任务和列表');
  await key('Backspace'); await state('退出引用');
  await insert('半日后，石阶又多露出一级。'); await state('正文再起');
  await cmd('footnotedef'); await check('脚注占位',s=>s.selection==='脚注说明'); await insert('以南岸最下一层石阶为准。');
  await move('两指',2,0); await cmd('bold');
  await move('昨夜'); await paste('[记录](./站点/记录.md "原册")[^1]');
  await move('高了'); await key('F8'); await key('F9');
  await insert('约'); await key('F9'); await key('F8');
  await check('脚注标记、链接、专注和打字机模式',s=>s.md.includes('昨夜[记录](./站点/记录.md "原册")[^1]高了约**两指**。'));
  await move('一级。'); await enter();
  await insert('清晨与午后，相差多少？');
  await enter(); await insert('水尺读数'); await enter(); await insert('三寸。');
  await move('水尺读数',4,0); await cmd('table'); await check('正文转表格',s=>s.md.includes(nl('| 水尺读数 | 列 2 |\n| --- | --- |\n|  |  |\n\n三寸。')));
  const cell = (row,col,all=false) => call((row,col,all)=>{
    const a=window.__app,e=a.editor,tbl=e.activeView()?.querySelector('table');
    const cell=tbl?.rows[row]?.cells[col];
    if (!cell) throw Error('missing table cell '+row+','+col);
    e.focusCell(cell,true);
    if (all) getSelection().selectAllChildren(cell);
  },row,col,all);
  await cell(0,0,true); await insert('时刻'); await tab();
  await cell(0,1,true); await insert('水位（寸）');
  await cmd('tbl:alignRight'); await state('右对齐');
  await cell(1,0,true); await insert('清晨'); await tab();
  await cell(1,1,true); await insert('12'); await tab();
  await check('表尾 Tab',s=>s.md.includes(nl('| --- | ---: |\n| 清晨 | 12 |\n|  |  |\n\n三寸。')));
  await cell(2,0,true); await insert('午后'); await tab(); await insert('9');
  const table = await state('第二行');
  await cmd('tbl:colRight'); await insert('中'); await check('新列续写',s=>s.md.includes('| 午后 | 9 | 中 |'));
  await cmd('tbl:colDel'); await check('撤去新列',s=>s.md===table.md);
  await ctrl('Enter'); await insert('中'); await check('新行续写',s=>s.md.includes(nl('| 午后 | 9 |\n|  | 中 |')));
  await cmd('tbl:rowDel'); await check('撤去新行',s=>s.md===table.md);
  await cell(2,1); await key('ArrowDown'); await state('离开表格');
  await insert('水位落差为'); await state('表后续写');

  await move('三寸。'); await paste('取 $h_1=12$，$h_2=9$。');
  await enter(); await insert('d=h_1-h_2');
  await state('公式草稿');
  await call(()=>{
    const e=window.__app.editor,v=e.activeView(),p=v.querySelector('p');
    const a=e.pointAtCharOffset(p,0),b=e.pointAtCharOffset(p,9);
    getSelection().setBaseAndExtent(b.node,b.offset,a.node,a.offset);
  });
  await state('选好下标'); await cmd('mathblock'); await state('改为块公式');
  const field = (type,needle,select) => call((type,needle,select)=>{
    const a=window.__app,e=a.editor;
    if (!a.commitActiveEdit()) throw Error('commit '+needle);
    const i=a.blocks.findIndex(b=>b.type===type&&MF.blockText(a.li,b).includes(needle));
    if (i<0) throw Error('cannot locate '+type+' '+needle);
    a.virt.scrollToIndex(i,'nearest'); e.enter(i);
    const t=document.activeElement,at=select?t.value.indexOf(select):t.value.length;
    if (at<0) throw Error('cannot select '+select);
    t.setSelectionRange(at,at+(select?.length||0),'backward');
  },type,needle,select);
  await insert('=3'); await check('改公式',s=>s.md.includes(nl('$$\nd=h_1-h_2=3\n$$'))); await ctrl('Enter');
  await insert('这里的差值，以寸计。'); await state('公式后续写');
  await enter(); await insert('const drop = 12 - 9;');
  await cmd('codeblock'); await state('改为代码');
  await call(()=>document.querySelector('.mf-lang-input').focus());
  await state('语言栏'); await insert('js'); await state('新语言'); await enter(); await state('代码框'); await enter(); await state('代码换行'); await tab();
  await insert('console.log(drop);'); await state('代码续写');
  await cmd('mermaid'); await state('插入图');
  await field('code','mermaid','开始'); await insert('清晨');
  await field('code','mermaid','结束'); await insert('午后'); await ctrl('Enter');
  await insert('第二次测量后，桥影已经很短。'); await state('图后续写');
  await wait(650);
  await move('桥影',2,0);
  const clip = (type,plain,html) => call((type,plain,html)=>{
    const clipboardData = type==='internal'?window.__articleClip:new DataTransfer();
    if (plain) clipboardData.setData('text/plain',plain);
    if (html) clipboardData.setData('text/html',html);
    const event = new ClipboardEvent(type==='copy'?'copy':'paste',{clipboardData,bubbles:true,cancelable:true});
    document.activeElement.dispatchEvent(event);
    if (type==='copy') window.__articleClip=clipboardData;
    return [event.defaultPrevented,clipboardData.types,clipboardData.getData('text/plain')];
  },type,plain,html);
  await cmd('bold'); await move('桥影',2,0);
  const copied = await clip('copy');
  await move('很短。'); await enter(); await clip('internal');
  await state('内部粘贴');
  await insert('旁，'); await clip('html','一叶轻舟','<p>一叶<em>轻舟</em></p>');
  await state('网页粘贴'); await call(()=>window.__app.pasteAsPlainText('顺流而下（*见图*）。'));
  await state('纯文本粘贴'); await paste('见[站点记录](./站点/记录.md "原册")。');
  const linked = await state('Markdown 粘贴');
  success('内部富文本、网页斜体、纯文本星号与 Markdown 链接',
    copied[0] && copied[1].includes('application/x-timaeus-inline-markdown') && copied[2]==='桥影' &&
    linked.md.includes('**桥影**旁，一叶*轻舟*顺流而下（\\*见图\\*）。见[站点记录](./站点/记录.md "原册")。'),
    {copied,linked});
  await enter();
  if (photo) await photo(image);
  else fs.writeFileSync(image,(await win.webContents.capturePage()).toPNG());
  const placed = await call(async encoded=>{
    const a=window.__app;
    const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    await a.editor.pasteImageFile(new File([data],'水位.png',{type:'image/png'}));
    return a.doc.serializeDraft(a.editor.snapshotEdit()).match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1];
  },fs.readFileSync(image).toString('base64'));
  await state('粘贴屏幕片段');
  const asset = placed && path.resolve(work,decodeURIComponent(placed));
  success('截图相对路径与字节',placed?.includes('.assets/') && asset.startsWith(work+path.sep) &&
    fs.existsSync(asset) && fs.readFileSync(asset).equals(fs.readFileSync(image)),{placed});

  const selected = await call(()=>{
    const a=window.__app,e=a.editor;
    if (!a.commitActiveEdit()) throw Error('commit selection');
    const first=a.blocks.findIndex(b=>MF.blockText(a.li,b).includes('半日后'));
    const last=a.blocks.findIndex(b=>MF.blockText(a.li,b).includes('清晨与午后'));
    a.virt.scrollToIndex(first,'center');
    a.dom.scroller.focus({preventScroll:true});
    const point=(i,n)=>({blockIdx:i,blockId:a.blocks[i].id,charOffset:n});
    e.showSelection(point(first,4),point(last,3),true);
    return [first,last];
  });
  const choice = await state('反向跨段');
  await clip('html','石阶露出。','<p>石阶<strong>露出</strong>。</p>');
  const replacement = await state('反选替换');
  await insert('中'); const typed = await state('替换后即写');
  await undo(); const one = await state('撤销续写');
  await undo(); const two = await state('撤销替换');
  await redo(); const three = await state('重做替换');
  await redo(); const four = await state('重做续写');
  await undo(); await undo();
  const original = await state('回到分支点');
  success('反选两次撤销重做',selected[1]>selected[0] && choice.reverse && two.reverse &&
    two.md===choice.md && original.md===choice.md && replacement.md===one.md && one.md===three.md &&
    typed.md===four.md && typed.md.includes('石阶**露出**。中午后'),{selected,choice,typed,two});
  await move('一级。');
  await insert('天渐晴。'); await redo();
  const branched = await check('撤销后另写',s=>s.md===choice.md.replace('一级。','一级。天渐晴。'));
  await toggle();
  const count = await call(()=>{
    const a=window.__app;
    a.openFind(true);
    a.dom.findInput.value='午后';
    a.dom.replaceInput.value='午间';
    a.runFind('午后');
    const n=a.replaceAll();a.closeFind();
    return n;
  });
  await toggle();
  const revised = await check('源码跨段查找替换',s=>count>=2 && s.md===branched.md.replaceAll('午后','午间'));
  await undo(); const undoReplace = await state('正文撤销源码替换');
  await redo(); const redoReplace = await state('正文重做源码替换');
  success('跨模式替换与回放',undoReplace.md===branched.md && redoReplace.md===revised.md,{count,undoReplace,redoReplace});
  const expected = nl([
    '# 小桥水位记',
    '正月初七，水痕比昨夜[记录](./站点/记录.md "原册")[^1]高了约**两指**。',
    '> 桥下有三层石阶。\n>\n> - 石阶露出水面。\n>   - [ ] 核对清晨的水位',
    '半日后，石阶又多露出一级。天渐晴。',
    '清晨与午间，相差多少？',
    '| 时刻 | 水位（寸） |\n| --- | ---: |\n| 清晨 | 12 |\n| 午间 | 9 |',
    '水位落差为三寸。取 $h_1=12$，$h_2=9$。',
    '$$\nd=h_1-h_2=3\n$$',
    '这里的差值，以寸计。',
    '```js\nconst drop = 12 - 9;\n  console.log(drop);\n```',
    '```mermaid\ngraph TD\n  A[清晨] --> B[午间]\n```',
    '第二次测量后，**桥影**已经很短。',
    '**桥影**旁，一叶*轻舟*顺流而下（\\*见图\\*）。见[站点记录](./站点/记录.md "原册")。',
    '![图片]('+placed+')',''
  ].join('\n\n')) + old + nl('\n[^1]: 以南岸最下一层石阶为准。\n');
  success('完整原稿逐字核对',revised.md===expected,{actual:revised.md,expected});
  const saved = await call(async()=>{
    const a=window.__app;
    return {ok:await a.save(),dirty:a.dirty,types:a.blocks.filter(b=>b.type!=='blank'&&!b.empty).map(b=>b.type)};
  });
  success('保存原始 UTF-8 BOM 与正文',saved.ok && !saved.dirty && fs.readFileSync(file).equals(bytes(revised.md)) &&
    log.every(s=>s.md.includes(old)),{saved,changed:log.filter(s=>!s.md.includes(old)).map(s=>s.label)});
  await call(()=>window.__app.newFile());
  const types = await reopen();
  const reopened=await state('关闭再读');
  const rendered=await call(async()=>{
    const a=window.__app;
    await new Promise(r=>setTimeout(r,500));
    const picture=a.dom.content.querySelector('.mf-img');
    if(picture) await picture.decode();
    return {image:picture?.naturalWidth,formula:a.dom.content.querySelectorAll('.katex').length,
      diagram:!!a.dom.content.querySelector('.mf-mermaid svg'),task:!!a.dom.content.querySelector('.mf-task'),
      rows:a.dom.content.querySelector('table')?.rows.length};
  });
  success('重开结构和预览',reopened.md===revised.md && types.join()===saved.types.join() &&
    rendered.image>0 && rendered.formula>=3 && rendered.diagram && rendered.task && rendered.rows===3,
    {types,saved,rendered});
  await move('天渐晴。'); await insert('中'); const second=await state('第二次写作');
  await undo(); await ctrl('S'); await wait(200);
  const final=await state('再存');
  success('重开后继续输入、撤销、第二次保存',second.md===revised.md.replace('天渐晴。','天渐晴。中') &&
    final.md===revised.md && !final.dirty && bytes(final.md).equals(fs.readFileSync(file)),{second,final});
  // Isolate style inheritance. Undo must step across an actual paste, not
  // a hidden repair of the italic delimiter next to the insertion point.
  for (const [example,word,pos] of [
    ['主文¦','主文',2], ['主**文¦字**后','文字',1],
    ['> - **文¦字**','文字',1], ['| 甲 |\n|---|\n| 主文¦ |','主文',2]
  ]) {
    const before=example.replace('¦','')+eol;
    await call(async value=>window.__app.openText(value,'网页片段.md',null),before);
    await move(word,pos);
    await clip('html','一叶轻舟','<p>一叶<em>轻舟</em></p>');
    const web=await state('网页片段');
    await call(()=>window.__app.pasteAsPlainText('（*见图*）'));
    const literal=await state('片段后粘贴星号');
    await insert('中'); const next=await state('星号后续写');
    await undo(); const noText=await state('撤字');
    await undo(); const noPlain=await state('撤星号');
    await undo(); const noWeb=await state('撤斜体');
    const value='一叶*轻舟*', both=value+'（\\*见图\\*）';
    success('粘贴格式边界和逐步回退 '+example,web.md===example.replace('¦',value)+eol &&
      literal.md===example.replace('¦',both)+eol && next.md===example.replace('¦',both+'中')+eol &&
      noText.md===literal.md && noPlain.md===web.md && noWeb.md===before,
      {web,literal,next,noText,noPlain,noWeb});
  }
  await call(()=>{delete window.__articleClip});
};
