'use strict';

// Search is over the manuscript. Check what a reader actually sees before
// committing to a replacement, as well as which bytes the command changes.
module.exports = async function ({call,rec,open,key,sendChars,wait,snapshot}) {
  const sample='[西岸](boat.md) 和 [东岸](boat.md)';
  const target=()=>{
    const a=__app,f=a.finder,t=f.activeTarget;
    const host=t?.element;
    const range=t?.range;
    const kind=host?.matches('a.mf-link')?'link':host?.matches('img.mf-img')?'image':host?.matches('.mf-refdef')?'definition':
      host?.matches('.katex,.mf-math-inline')?'math':range?'text':'other';
    const item=range?.startContainer.parentElement;
    return {kind,value:host?.alt||host?.textContent||range?.toString(),
      node:item?.closest('code')?'code':item?.closest('a')?'a':'prose',
      order:[...a.dom.content.querySelectorAll('img.mf-img,.katex,.mf-math-inline,a.mf-link,.mf-refdef')].indexOf(host),
      sample:a.dom.findSource.hidden?null:a.dom.findSource.textContent,
      mark:a.dom.findSource.querySelector('mark').textContent,
      painted:range ? CSS.highlights.get('mf-find-active')?.has(range) : host?.classList.contains('mf-find-el-active'),
      pos:f.matchPos,offset:t?.match.offset,spoken:a.dom.findContext.textContent};
  };
  await open(sample);
  await key('H','control');
  if (await call(()=>document.activeElement.id==='replace-input')) await key('Tab','shift');
  await key('A','control'); await sendChars('boat.md');
  for(let i=0;i<45&&!await call(()=>__app.finder.matches.length===2 && __app.finder.done);i++) await wait(25);
  const west=await call(target);
  await key('Enter');
  const east=await call(target);
  await key('Tab'); await sendChars('ship.md');
  const refused=await call(()=>{
    const a=__app,f=a.finder,d=a.doc,apply=d.applyEdit, step=d.undoStack.length;
    d.applyEdit=()=>null;
    try {
      const result=f.replaceOne();
      return {result,text:a.readDraft(),at:f.activeTarget?.match.offset,pos:f.matchPos,
        history:d.undoStack.length-step,dirty:a.dirty};
    } finally {d.applyEdit=apply;}
  });
  rec('a rejected replacement leaves the second link selected for retry',
    refused.result===false && refused.text===sample && refused.at===21 &&
    refused.pos===east.pos && !refused.history && !refused.dirty,refused);
  await key('Enter'); await key('Escape');
  const written=await snapshot();
  await key('Z','control');
  const undone=await snapshot();
  rec('find, spoken context, highlight, replacement and undo select the same second link',
    west.painted && west.value==='西岸' && west.offset===5 && east.painted && east.value==='东岸' &&
    east.offset===21 && east.spoken.includes('东岸') && east.sample?.includes('[东岸](boat.md)') &&
    east.mark==='boat.md' && await call(()=>__app.dom.findSource.hidden) &&
    written.text==='[西岸](boat.md) 和 [东岸](ship.md)' &&
    undone.text===sample && !undone.dirty,{west,east,written,undone});

  for(const [name,raw,expected,q='boat.md'] of [
    ['substring','[西岸](oneboat.md) 和 [东岸](boat.md)',['link:西岸','link:东岸']],
    ['code','`[西岸](boat.md)` 和 [东岸](boat.md)',['code:boat.md','link:东岸']],
    ['escaped','\\[西岸](boat.md) 和 [东岸](boat.md)',['prose:boat.md','link:东岸']],
    ['nested','> - **[西岸](boat.md)**\r\n>   *[东岸](boat.md)*',['link:西岸','link:东岸']],
    ['title','[西岸](<boat.md> "船(小)") 和 [东岸](<boat.md> "船(大)")',['link:西岸','link:东岸']],
    ['split','[西岸](boat.md)\n\n[东岸](boat.md)',['link:西岸','link:东岸']],
    ['comment tail','<!-- 注释\r\n\r\n校样 --> '+sample,['link:西岸','link:东岸']],
    ['quote comment tail','> > <!-- 批注\r\n> > \r\n> > 未完 --> 见[岸](boat.md) 与 ![图](boat.md)',['link:岸','image:1']],
    ['second comment with closing line','<!-- 注释\r\n\r\n校样 --> [西岸](boat.md) <!-- 记\r\n\r\n草稿 --> [东岸](boat.md)',['link:西岸','link:东岸']],
    ['second unfinished comment','<!-- 注释\r\n\r\n校样 --> '+sample+' <!-- 未完\r\n校注',['link:西岸','link:东岸']],
    ['comment then prose','<!-- 注释\n\n校样 --> 正文 [正文](boat.md)',['prose:正文','a:正文'],'正文'],
    ['comment then link','> <!-- 注释 -->\n>\n> [西岸](boat.md)\n>\n> [东岸](boat.md)',['link:西岸','link:东岸']],
    ['label','[boat.md](boat.md) 和 [东岸](boat.md)',['a:boat.md','link:boat.md','link:东岸']],
    ['autolink','<https://test.invalid/boat.md> [东岸](boat.md)',['a:boat.md','link:东岸']],
    ['cells','| 甲 | 乙 |\n|---|---|\n| [西岸](boat.md) | [东岸](boat.md) |',['link:西岸','link:东岸']],
    ['note','[^尺]: '+sample,['link:西岸','link:东岸']],
    ['empty labels','[](<boat.md>)[](<boat.md>)',['link:0','link:1']],
    ['references','[西岸][boat.md] 与 [东岸][boat.md]\n\n[boat.md]: main.md',['link:西岸','link:东岸','definition:2']],
    ['escaped pipe','| 舟 | 舟 |\n|--|--|\n|舟\\|[西](boat.md) | [东](boat.md)|',['link:西','link:东']],
    ['images','![甲](boat.md) ![乙](boat.md)',['image:0','image:1']],
    ['math and literal','`$x$` 和 $x$、**$x$** 以及 x',['code:x','math:0','math:1','prose:x'],'x']
  ]) {
    await open(raw);
    const count=await call(q=>{
      const a=__app;
      a.finder.open(true);a.dom.findInput.value=q;a.finder.runFind(q,{sync:true});
      return a.finder.matches.length;
    },q);
    const targets=[];
    for(let i=0;i<count;i++){
      await call(i=>{const f=__app.finder;f.matchPos=i;f.gotoMatch()},i);
      const t=await call(target);
      targets.push(!t.painted ? 'missing' : t.kind==='text' ? t.node+':'+t.value :
        t.kind+':'+(t.kind==='link' && t.value?t.value:t.order));
    }
    rec('find distinguishes '+name+' objects in source order',
      String(targets)===String(expected) && (await snapshot()).text===raw,{targets,expected});
  }
  await open(sample);
  const fallback=await call(()=>{
    const a=__app, f=a.finder, q='md) 和 [东岸](boat';
    f.open(true);a.dom.findInput.value=q;f.runFind(q,{sync:true});
    return !a.dom.findSource.hidden && a.dom.findSource.querySelector('mark').textContent===q &&
      f.activeTarget?.element?.matches('p') && !a.dom.content.querySelector('a.mf-find-el-active');
  });
  rec('a match crossing link boundaries shows its source without guessing a link',fallback && (await snapshot()).text===sample);
  await open('- [x] x');
  const task=await call(()=>{
    const a=__app,f=a.finder,line=a.dom.findSource;
    f.open(false);a.dom.findInput.value='x';f.runFind('x',{sync:true});
    return {sample:!line.hidden && line.textContent,range:!!f.activeTarget?.range,height:line.offsetHeight};
  });
  await key('F3');
  const literal=await call(()=>({text:__app.finder.activeTarget?.range?.toString(),height:__app.dom.findSource.offsetHeight}));
  rec('a task marker and the literal after it stay distinct without moving the document on F3',
    task.sample==='- [x] x' && !task.range && task.height>0 && literal.text==='x' && task.height===literal.height,{task,literal});

  await open(sample);
  const visible=()=>call(()=>__app.dom.findSource.offsetHeight>0);
  await call(async()=>{
    const a=__app;
    a.finder.open(false);a.dom.findInput.value='boat.md';a.finder.runFind('boat.md',{sync:true});
    a.finder.findNext();
    await a.setMode('source');
  });
  const inSource=await visible();
  await key('F3');
  const nextInSource=await visible();
  await call(()=>__app.setMode('live'));
  const back=await call(target);
  rec('source needs no second excerpt and returning to prose restores the new link context',
    !inSource && !nextInSource && await visible() && back.value==='西岸' && back.painted &&
    back.sample?.includes('[西岸](boat.md)') && (await snapshot()).text===sample,{inSource,nextInSource,back});
};
