'use strict';
const fs = require('node:fs'), path = require('node:path');
module.exports = async function ({run,rec,sendKey,sendChars,sendMouseClick,win,wait,shot,dir}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const start = async () => call(async () => {
    const a = __app;
    await a.openText('江边的**轻舟**。\r\n\r\n桥上。','前稿.md');
    const e = a.editor;
    e.selectDocument();
    const {start,end} = e.getDocSelectionBounds();
    e.showSelection(start,end,true);
    const raw = '## 渡口\n\n风从南岸来，**轻舟**靠岸。  \n\n'.repeat(36000);
    window.opening = {raw,doc:a._docId,source:a.doc.serialize(),blocks:a.doc.blocks};
    opening.promise = a.openText(raw,'大稿.md');
    return {loading:!a.dom.loading.classList.contains('hidden'),action:!!document.querySelector('#load-cancel')?.getClientRects().length};
  });
  const result = () => call(async () => {
    const a = __app, ok = await opening.promise;
    return {ok,same:opening.doc===a._docId&&opening.blocks===a.doc.blocks&&opening.source===a.doc.serialize(),
      reversed:a.editor.getDocSelectionBounds()?.reversed,clean:!a.dirty&&!a.doc.undoStack.length,
      waiting:!a.dom.loading.classList.contains('hidden'),name:a.fileName};
  });
  const first=await start();
  await sendKey('Escape');
  const after=await result();
  rec('Escape stops loading without replacing the original document, reverse range or history',
    first.loading&&first.action&&!after.ok&&after.same&&after.reversed&&after.clean&&!after.waiting,{first,after});
  if (after.same) {
    await sendChars('中');
    await wait(80);
    const typed=await call(()=>__app.serialize());
    await sendKey('Z',['control']);
    const undo=await result();
    rec('typing immediately after cancelling replaces the original range and one undo restores it',
      typed.trim()==='中'&&undo.same&&undo.reversed&&undo.clean,{typed,undo});
  }
  const later=await call(async () => {
    const a=__app,raw=opening.raw,progress=a.setLoadProgress;
    await a.openText('旧稿。','旧稿.md');
    let at=0;
    a.setLoadProgress=function(p) {
      progress.call(this,p);
      if(!at&&p>.71&&p<1) {
        at=p;
        document.getElementById('load-cancel')?.click();
      }
    };
    try {
      const ok=await a.openText(raw,'新稿.md');
      return {at,ok,raw:a.doc.serialize().slice(0,15),name:a.fileName,waiting:!a.dom.loading.classList.contains('hidden')};
    } finally {delete a.setLoadProgress}
  });
  rec('cancelling a late preparation leaves the already-open manuscript installed',
    later.at>.71&&!later.ok&&later.raw==='旧稿。'&&later.name==='旧稿.md'&&!later.waiting,later);
  const replaced=await call(async () => {
    const a=__app, loading=a.openText(opening.raw,'慢稿.md');
    const newest=await a.openText('不受影响。','下一本.md');
    const stale=await loading;
    delete window.opening;
    return {newest,stale,text:a.serialize().slice(0,16),name:a.fileName,clean:!a.dirty};
  });
  rec('a superseded indexer cannot publish into the next book',
    replaced.newest&&!replaced.stale&&replaced.text==='不受影响。'&&replaced.name==='下一本.md'&&replaced.clean,replaced);

  const file=path.join(dir,'开卷 # '+Date.now()+'.md');
  const original='## 源流\r\n\r\n***轻舟***。  \n';
  fs.writeFileSync(file,original);
  const delayed=()=>call(async p=>{
    const a=__app,e=a.editor;
    e.selectDocument();
    const {start,end}=e.getDocSelectionBounds();
    e.showSelection(start,end,true);
    let ready;
    const reading=new Promise(resolve=>{ready=resolve});
    const read=PF.read;
    PF.read=async(...args)=>{
      PF.read=read;
      const doc=await read(...args);
      await new Promise(resolve=>{window.finishRead=resolve;ready()});
      return doc;
    };
    window.pendingRead=a.openPath(p,{skipFocusOther:true});
    await reading;
    const rect=document.getElementById('load-cancel').getBoundingClientRect();
    return {x:Math.floor(rect.left+rect.width/2),y:Math.floor(rect.top+rect.height/2)};
  },file);
  const button=await delayed();
  await wait(100);
  await shot('book-cancel');
  await sendMouseClick(button.x,button.y);
  await wait(80);
  const outcome=await call(async p=>{
    const a=__app,before={free:!a._transitioning,reversed:a.editor.getDocSelectionBounds()?.reversed,
      visible:!a.dom.loading.classList.contains('hidden'),recent:(await PF.recent()).some(f=>f.path===p)};
    window.finishRead();
    const ok=await pendingRead;
    delete window.finishRead;delete window.pendingRead;
    return {...before,ok,raw:a.serialize(),name:a.fileName,clean:!a.dirty};
  },file);
  rec('clicking Cancel releases a delayed read and keeps the original selection',
    outcome.free&&outcome.reversed&&!outcome.visible&&!outcome.ok&&outcome.raw==='不受影响。'&&
    outcome.name==='下一本.md'&&outcome.clean,outcome);
  for (const outside of [false,true]) {
    const {x,y}=await delayed();
    const mouse=(type,dx=0)=>win.webContents.sendInputEvent({type,x:x+dx,y,button:'left',clickCount:1});
    let held;
    mouse('mouseDown');
    try {
      await wait(40);
      await call(()=>window.finishRead());
      await wait(100);
      held=await call(()=>!__app.dom.loading.classList.contains('hidden')&&__app.fileName==='下一本.md');
      if(outside)mouse('mouseMove',110);
    } finally { mouse('mouseUp',outside?110:0); }
    const done=await call(async p=>{
      const a=__app,ok=await pendingRead;
      delete window.finishRead;delete window.pendingRead;
      return {ok,raw:a.serialize(),opened:a.filePath===p,reverse:a.editor.getDocSelectionBounds()?.reversed,
        recent:(await PF.recent()).some(f=>f.path===p),idle:!a._transitioning&&a.dom.loading.classList.contains('hidden')};
    },file);
    if(outside)rec('releasing outside Cancel lets the completed read install the exact file',
      held&&done.idle&&done.ok&&done.raw===original&&done.opened&&fs.readFileSync(file,'utf8')===original,{held,done});
    else rec('a read completing between press and release cannot take away Cancel or the original reverse range',
      held&&done.idle&&!done.ok&&done.raw==='不受影响。'&&!done.opened&&done.reverse&&!done.recent,{held,done});
    if (!outside&&done.opened)break;
  }

  const queuedClick=require('./queued-click');
  const status=()=>call(()=>({editing:__app.editor.editing,raw:__app.serialize(),dirty:__app.dirty}));
  for (const task of [false,true]) {
    const raw=task?'- [ ] 江面平静。':'石桥。';
    const point=await call(async (raw,task)=>{
      const a=__app;
      await a.openText(raw,'新稿.md');
      a.showLoading('正在打开…',.99);
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      // Chrome compares pointer timestamps with the page's monotonic
      // clock. A wall-clock adjustment during a long suite can otherwise
      // put this simulated press after the release, on an already open page.
      const loading=(performance.timeOrigin+performance.now())/1000;
      await new Promise(r=>requestAnimationFrame(r));
      a.hideLoading();
      const unpainted=(performance.timeOrigin+performance.now())/1000;
      const rect=a.dom.content.querySelector(task?'.mf-task':'.mf-block-paragraph p').getBoundingClientRect();
      return {x:Math.round(rect.left+(task?rect.width/2:1)),y:Math.round(rect.top+rect.height/2),loading,unpainted};
    },raw,task);
    for (const phase of ['loading','unpainted']) {
      await queuedClick(win,{...point,timestamp:point[phase]});
      if (!task) await sendChars('中');
      const queued=await status();
      rec('queued press during '+phase+' never reaches the new '+(task?'checkbox':'paragraph'),
        !queued.dirty&&queued.editing===-1&&queued.raw===raw,queued);
      if (queued.dirty) await sendKey('z',['control']);
    }
    await sendMouseClick(point.x,point.y);
    if (!task) await sendChars('中');
    const current=await status();
    await sendKey('z',['control']);
    const undo=await status();
    rec('the first fresh click reaches the '+(task?'checkbox':'paragraph')+' and undoes once',
      current.dirty&&current.raw===(task?'- [x] 江面平静。':'中石桥。')&&!undo.dirty&&undo.raw===raw,{current,undo});
  }
};
