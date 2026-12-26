'use strict';

// Run in an isolated renderer. All documents are generated in memory.
module.exports = async function ({run,rec,win}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  for (const mode of ['live','source']) {
    const row = await call(async mode => {
      const a = window.__app, f = a.finder, d = a.dom;
      if (f.isOpen()) f.close(false);
      await a.setMode('live');
      const raw = '序。'+'晴'.repeat(65533)+'桥𠮷岸。'+'雨'.repeat(8000)+'桥😀岸。桥𠮷岸。\r\n';
      await a.openText(raw,'单段校读.md',null);
      if (mode === 'source') await a.setMode(mode);
      d.findInput.value = d.replaceInput.value = '';
      a.openFind(true);
      const find = q => a.runFind(d.findInput.value=q,{jump:false});
      const old = find('晴');
      const paused = !f.done && !f.matches.length;
      const latest = find('桥𠮷');
      await Promise.all([old,latest]);
      const literal = f.matches.map(m=>m.offset);
      const exact = f.activeTarget?.range?.toString() || a.sourcePane?.marks?.at(-1)?.find() && 'source';
      f.useRegex = true;
      const query = '(?<=。|晴|雨)桥(?<name>.){1}(?=岸)';
      d.replaceInput.value = '河【$<name>】';
      const scan = find(query);
      const partial = !f.done;
      const reviewed = f.reviewAll();
      await scan;
      await Promise.resolve();
      const marks = selector=>Array.from(document.querySelectorAll('#modal-detail '+selector),n=>n.textContent);
      const before = marks('mark'), after = marks('ins');
      const noWrite = a.readDraft()===raw && !a.doc.undoStack.length;
      if (a._modalResolve) a.closeDialog('replace');
      const count = await reviewed;
      const expected = raw.replace(new RegExp(query,'giu'),d.replaceInput.value);
      const applied = a.readDraft()===expected && a.doc.undoStack.length===1;
      f.close(false);
      const replay = !!a.undo() && a.readDraft()===raw && !!a.redo() && a.readDraft()===expected;
      f.useRegex = false;
      await a.setMode('live');
      return {paused,literal,exact,partial,before,after,noWrite,count,applied,replay};
    },mode);
    rec(mode+' closes an obsolete one-block search and maps both sides of a Unicode boundary',
      row.paused && row.literal.join(',')==='65535,73545' && row.exact===(mode==='live'?'桥𠮷':'source'),row);
    rec(mode+' same named captures in review and in one reversible replacement',
      row.before.join(',')==='桥𠮷,桥😀,桥𠮷' && row.after.join(',')==='河【𠮷】,河【😀】,河【𠮷】' &&
      row.partial && row.noWrite && row.count===3 && row.applied && row.replay,row);
  }
  const interrupted=await call(async()=>{
    const a=__app,f=a.finder,input=a.dom.findInput;
    const raw='晴'.repeat(74000)+'数据';
    await a.openText(raw,'输入中的查找.md',null);
    input.value='';
    a.openFind();
    const pending=f.runFind(input.value='晴',{jump:false});
    const paused=!f.done&&!f.matches.length;
    input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    // The first candidate has not replaced the old value yet. Comparing
    // query strings alone cannot distinguish the two requests here.
    await pending;
    const result={paused,composing:f.composing,hits:f.matches.length,focused:document.activeElement===input,
      original:a.readDraft()===raw};
    input.value='';
    input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
    f.close(false);
    return result;
  });
  rec('the previous long search cannot publish results over an IME candidate',
    interrupted.paused&&interrupted.composing&&!interrupted.hits&&interrupted.focused&&interrupted.original,interrupted);
  const dense = await call(async () => {
    const a = window.__app, f = a.finder, d = a.dom;
    const raw = '夏日沿岸。桥甲。'.repeat(12000);
    await a.openText(raw,'单段密集.md',null);
    d.findInput.value = '';
    a.openFind(true);
    const timings=[];
    for (let i=0;i<3;i++) {
      const paint=f.paintHighlights;
      let painted=0;
      f.paintHighlights=function() {
        const before=performance.now();
        try { return paint.call(this); }
        finally { painted+=performance.now()-before; }
      };
      try {
        const start=performance.now();
        const wake=new Promise(resolve=>setTimeout(()=>resolve(performance.now()-start),0));
        const task=a.runFind(d.findInput.value='桥',{jump:false});
        const first=performance.now()-start;
        await task;
        timings.push({first,total:performance.now()-start,painted,next:await wake});
      } finally { f.paintHighlights=paint; }
    }
    const checked = [0,6000,11999].map(index=>{
      const before=performance.now();
      f.matchPos=index;
      f.gotoMatch();
      const r=f.activeTarget?.range;
      if (!r) return {ok:false,reason:'missing'};
      // The HTML parser can split a long paragraph into multiple text nodes.
      const prefix=document.createRange();
      prefix.selectNodeContents(r.startContainer.parentElement.closest('.mf-p') || r.startContainer.parentElement);
      prefix.setEnd(r.startContainer,r.startOffset);
      const offset=prefix.toString().length;
      const painted=CSS.highlights.get('mf-find-active')?.has(r);
      const passive=CSS.highlights.get('mf-find-match');
      const nearby=[...passive].some(p=>p.toString()==='桥' && p.startContainer===r.startContainer &&
        Math.abs(p.startOffset-r.startOffset)===8);
      return {ok:r.toString()==='桥' && offset===8*index+5 && painted && nearby,offset,nodeOffset:r.startOffset,
        painted,nearby,passive:passive.size,ms:performance.now()-before};
    });
    const hits = f.matches.length;
    d.replaceInput.value = '河';
    const replacing = a.replaceAll();
    const paused = !!f.replacement && a.readDraft()===raw;
    f.close(false);
    const cancelled = await replacing;
    const clean = a.readDraft()===raw && !a.doc.undoStack.length && !f.replacement && !f.activeTarget &&
      !CSS.highlights.has('mf-find-active') && !CSS.highlights.has('mf-find-match');
    d.findInput.value = '';
    a.openFind(true);
    const old = a.runFind(d.findInput.value='桥',{jump:false});
    await a.openText('短札。','短札.md',null);
    await old;
    const fresh = a.readDraft()==='短札。' && !f.matches.length && !f.activeTarget &&
      !CSS.highlights.has('mf-find-active') && !CSS.highlights.has('mf-find-match');
    if (f.isOpen()) f.close(false);
    return {timings,checked,hits,paused,cancelled,clean,fresh};
  });
  rec('dense next, middle and last highlight positions remain exact',
    dense.hits===12000 && dense.checked.every(hit=>hit.ok),dense);
  rec('close while replacing and open while finding leave no highlights or partial writes',
    dense.paused && dense.cancelled===0 && dense.clean && dense.fresh,dense);

  // Compare the passive set against the layout of every source occurrence,
  // without using the finder's viewport calculation as the reference.
  const web=win?.webContents, original=web?.getZoomFactor();
  try {
    for (const zoom of web?[1,1.5,0.85]:[1]) {
      web?.setZoomFactor(zoom);
      const rows=await call(async () => {
        const a=window.__app,f=a.finder,d=a.dom;
        const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const raw='桥𠮷行至אבג桥。 A ثم عبرت النهر 😀 '.repeat(1200);
        await a.openText(raw,'长段滚动.md',null);
        d.findInput.value='';
        a.openFind(false);
        await f.runFind(d.findInput.value='桥',{jump:false});
        await frame();
        const p=d.content.querySelector('.mf-p'), base=p.getBoundingClientRect().top;
        const starts=new Map(), refs=[];
        let index=0;
        for (const node of p.childNodes) {
          starts.set(node,index);
          for (const hit of node.textContent.matchAll(/桥/g)) {
            const r=document.createRange();
            r.setStart(node,hit.index);
            r.setEnd(node,hit.index+1);
            const rect=r.getBoundingClientRect();
            refs.push({offset:index+hit.index,top:rect.top-base,bottom:rect.bottom-base});
          }
          index+=node.textContent.length;
        }
        const rows=[];
        for (const pos of [0,0.237,0.729,1,0.16,0]) {
          a.virt.setScrollTop(a.virt.maxScrollTop()*pos);
          await frame();
          const top=p.getBoundingClientRect().top, box=d.scroller.getBoundingClientRect();
          const visible=refs.filter(r=>r.bottom+top>box.top && r.top+top<box.bottom);
          const painted=new Set();
          for (const name of ['mf-find-active','mf-find-match']) {
            for (const r of CSS.highlights.get(name)||[]) painted.add(starts.get(r.startContainer)+r.startOffset);
          }
          rows.push({pos,visible:visible.length,drawn:painted.size,
            missing:visible.filter(r=>!painted.has(r.offset)).length,active:painted.has(0)});
        }
        f.close(false);
        return rows;
      });
      rec('mixed-direction lines retain every visible hit on scroll at zoom '+zoom,
        rows.every(r=>r.visible>0 && r.drawn>=r.visible && !r.missing && r.active),rows);
    }
  } finally { if (web) web.setZoomFactor(original); }

  const formatted=await call(async () => {
    const a=window.__app,f=a.finder,d=a.dom;
    const raw='**桥**，甲桥乙。'.repeat(1050);
    await a.openText(raw,'强调段落.md',null);
    d.findInput.value='';
    a.openFind(false);
    await f.runFind(d.findInput.value='桥',{jump:false});
    const targets=[0,1,2098,2099].map(i=>{
      f.matchPos=i;
      f.gotoMatch();
      const r=f.activeTarget?.range;
      return r?.toString()==='桥' && !!r.startContainer.parentElement.closest('strong')===(i%2===0);
    });
    const hits=f.matches.length, passive=CSS.highlights.get('mf-find-match')?.size;
    f.close(false);
    return {hits,passive,targets,unchanged:a.readDraft()===raw};
  });
  rec('formatted paragraph keeps its full source mapping',
    formatted.hits===2100 && formatted.passive===2099 && formatted.targets.every(Boolean) && formatted.unchanged,formatted);

  const regex=await call(async () => {
    const a=window.__app,f=a.finder,d=a.dom,Native=window.Worker;
    let started=0,stopped=0,refuse=false;
    window.Worker=class extends Native {
      constructor(url) {
        if (refuse) throw Error('test worker failure');
        super(url);
        started++;
      }
      terminate() { stopped++; super.terminate(); }
    };
    const next=ms=>new Promise(done=>setTimeout(done,ms));
    const find=q=>a.runFind(d.findInput.value=q,{jump:false});
    const q='[^\\n]*归舟';
    try {
      const raw='夏日沿岸。'.repeat(819);
      await a.openText(raw,'正则校读.md',null);
      d.findInput.value='';
      a.openFind(true);
      f.useRegex=true;
      await find('沿岸');
      const local=!started && f.matches.length===819;
      const rounds=[];
      for (let i=0;i<3;i++) {
        const start=performance.now(), pending=find(q);
        const first=performance.now()-start, active=!f.done;
        await next(0);
        const delay=performance.now()-start;
        await pending;
        rounds.push({first,delay,active,ms:performance.now()-start,hits:f.matches.length});
      }
      const first=find(q);
      const during=!f.done;
      await Promise.all([first,find('沿岸')]);
      const current=f.done && f.matches.length===819 && f.matches.every(m=>m.text==='沿岸');
      await find('(?=.)*');
      const invalid=f.done && !!f.matcher.error;
      const zero=find('(?=.{1})');
      const guarded=!f.replaceOne() && !f.done && !a.doc.undoStack.length;
      d.replaceInput.dispatchEvent(new CompositionEvent('compositionstart'));
      await zero;
      d.replaceInput.dispatchEvent(new CompositionEvent('compositionend'));
      const empty=f.done && !f.matches.length && !f.matcher.error && !f.composing;
      const closed=find(q);
      f.close(false);
      await closed;
      const clear=!f.activeTarget && !f.matches.length && !CSS.highlights.has('mf-find-active');
      d.findInput.value='';
      a.openFind(true);
      const old=find(q);
      await a.openText('归舟\n\n'+raw,'正则新稿.md',null);
      await old;
      const fresh=!f.matches.length && !f.activeTarget && a.readDraft()==='归舟\n\n'+raw;
      d.findInput.value='';
      if (!f.isOpen()) a.openFind(true);
      refuse=true;
      await find(q);
      const failed=f.done && !f.matches.length && !f.activeTarget && !d.findCount.textContent.includes('无结果') &&
        !CSS.highlights.has('mf-find-active') && !CSS.highlights.has('mf-find-match') &&
        !a.doc.undoStack.length && a.readDraft()==='归舟\n\n'+raw;
      return {local,rounds,during,current,invalid,guarded,empty,clear,fresh,failed,started,stopped};
    } finally {
      window.Worker=Native;
      f.useRegex=false;
      if (f.isOpen()) f.close(false);
    }
  });
  rec('quantified regex on a long block can be interrupted inside a no-hit exec',
    regex.local && regex.during && regex.rounds.every(r=>r.active && !r.hits) && regex.current &&
    regex.invalid && regex.guarded && regex.empty,regex);
  rec('worker termination, close, new manuscript and task startup failure are fail-closed',
    regex.started>=7 && regex.stopped===regex.started && regex.clear && regex.fresh && regex.failed,regex);
  const counts=await call(async () => {
    const a=window.__app,f=a.finder,d=a.dom,raw='甲\n\n乙\n\n甲乙';
    await a.openText(raw,'计数.md',null);
    a.applyEdit(0,'新版\n');
    a.undo();
    const redo=a.doc.redoStack[0];
    d.findInput.value='';
    a.openFind(true);
    f.useRegex=true;
    await f.runFind(d.findInput.value='甲|乙',{jump:false});
    d.replaceInput.value='$&';
    const noop=await a.replaceAll();
    const intact=a.readDraft()===raw && !a.doc.undoStack.length && !!redo && a.doc.redoStack[0]===redo;
    d.replaceInput.value='甲';
    const changed=await a.replaceAll(), notice=d.toast.textContent;
    f.close(false);
    f.useRegex=false;
    const exact=a.readDraft()===raw.replaceAll('乙','甲') && a.doc.undoStack.length===1 &&
      a.undo() && a.readDraft()===raw;
    return {noop,intact,changed,notice,exact};
  });
  rec('mixed identical hits count real edits and a no-op keeps redo',
    counts.noop===0 && counts.intact && counts.exact && counts.changed===2 &&
      counts.notice.includes('4 处匹配，改动 2 处'),counts);

  const navigation=await call(async () => {
    const a=window.__app,f=a.finder,d=a.dom,raw='桥1桥2桥3\n\n'+'岸'.repeat(2200)+'桥舟';
    await a.openText(raw,'等候时移动.md',null);
    d.findInput.value='';
    a.openFind(true);
    f.useRegex=true;
    const find=()=>f.runFind(d.findInput.value='桥{1}',{jump:true});
    const enter=field=>field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    try {
      const switching=find();
      await a.setMode('source');
      const cm=a.sourcePane.cm;
      const before=JSON.stringify(cm.listSelections());
      await switching;
      const held=before===JSON.stringify(cm.listSelections());
      const pending=find();
      const partial=!f.done && f.matches.length===3;
      enter(d.findInput);
      enter(d.findInput);
      const second=f.matchPos===1 && cm.getCursor('from').ch===2;
      await pending;
      const steady=f.matchPos===1 && cm.getCursor('from').ch===2 && cm.getSelection()==='桥';
      d.findInput.value='舟{1}';
      d.findInput.dispatchEvent(new Event('input',{bubbles:true}));
      d.replaceInput.value='改';
      enter(d.replaceInput);
      const guarded=!f.done && a.readDraft()===raw && !a.doc.undoStack.length;
      await f._search.pending;
      d.findInput.value='桥{1}';
      d.findInput.dispatchEvent(new Event('input',{bubbles:true}));
      a.findNext();
      const current=f._search.query==='桥{1}' && !f.done && cm.getSelection()!=='舟';
      await f._search.pending;
      const exact=f.done && cm.getSelection()==='桥' && a.readDraft()===raw && !a.doc.undoStack.length;
      return {held,partial,second,steady,guarded,current,exact};
    } finally {
      f.useRegex=false;
      f.close(false);
      await a.setMode('live');
    }
  });
  rec('source switch and a manual second hit survive completion of a later block',
    navigation.held && navigation.partial && navigation.second && navigation.steady,navigation);
  rec('Enter during debounce cannot replace and F3 cannot pick a previous query',
    navigation.guarded && navigation.current && navigation.exact,navigation);

  for (const type of ['code','indented','frontmatter','math']) {
    const fields=await call(async type=>{
      const a=window.__app,f=a.finder,d=a.dom,render=a.renderOpts;
      const fill='岸'.repeat(2200);
      const [raw,query,selector]={
        code:['~~~\r\n'+fill+'\r\n桥桥\r\n~~~','桥{1}','.mf-pre code'],
        indented:['    '+fill+'\r\n    桥桥','桥{1}','.mf-pre code'],
        frontmatter:['---\r\nkey: 桥桥'+fill+'\r\n---\r\n\r\n正文','---|桥{1}','.mf-frontmatter pre'],
        math:['$$\r\n桥桥'+fill+'\r\n$$','\\$\\$|桥{1}','.mf-math-raw']
      }[type];
      try {
        if (type==='math') a.renderOpts=function(){return {...render.call(this),katex:false};};
        await a.openText(raw,'区块定位.md',null);
        d.findInput.value='';
        a.openFind(false);
        f.useRegex=true;
        const scan=f.runFind(d.findInput.value=query,{jump:false});
        const re=f.matcher.regex, exec=re.exec;
        let rescans=0, shortBlock=0;
        re.exec=function(text){
          // The two-character paragraph following the metadata is a
          // separate searchable block. It must still be scanned once.
          if (text==='正文') shortBlock++;
          else rescans++;
          return exec.call(this,text);
        };
        await scan;
        const body=d.content.querySelector(selector);
        if (!body) return {type,missing:true};
        const positions=f.matches.map((hit,i)=>{
          f.matchPos=i;
          f.gotoMatch();
          const r=f.activeTarget?.range;
          if (!r) return {original:hit.text,object:!!f.activeTarget?.element};
          const prefix=document.createRange();
          prefix.selectNodeContents(body);
          prefix.setEnd(r.startContainer,r.startOffset);
          return {original:hit.text,text:r.toString(),at:prefix.toString().length};
        });
        return {type,positions,first:body.textContent.indexOf('桥'),rescans,shortBlock,unchanged:a.readDraft()===raw};
      } finally {
        a.renderOpts=render;
        f.useRegex=false;
        if (f.isOpen()) f.close(false);
      }
    },type);
    const text=fields.positions?.filter(p=>p.original==='桥')||[];
    const marks=fields.positions?.filter(p=>p.original!=='桥')||[];
    rec(type+' projects adjacent CRLF hits and hidden syntax without rescanning the field',
      fields.unchanged && fields.rescans===0 && fields.shortBlock===(type==='frontmatter'?1:0) && text.length===2 &&
      text.every((p,i)=>p.text==='桥' && p.at===fields.first+i) &&
      marks.length===(type==='math'||type==='frontmatter'?2:0) && marks.every(p=>p.object),fields);
  }
};
