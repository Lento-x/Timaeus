'use strict';

// Use a fresh capture as an independent check on the current history entry.
// The text oracle is written before each operation, never read from a view.
module.exports = async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const seed=0x4e3501;
  // Capture the initial state of a dense draft. Changing or
  // normalizing the live tree here would steal the backward selection.
  const built = await call(async () => {
    const a=__app, e=a.editor;
    const stem='文字 **校勘** 舟与 ~~渡船~~，记于 _桨_ 后。'.repeat(60);
    const raw=stem+'甲轻舟乙'+stem;
    await a.setMode('live');
    await a.openText(raw,'核对.md',null);
    e.enter(0,{placeCaret(view) {
      const walk=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n=walk.currentNode,i=n.data.indexOf('轻舟');
        if (i>=0) {getSelection().setBaseAndExtent(n,i+2,n,i);return;}
      }
    }});
    const view=e.activeView(), before=view.innerHTML, sel=getSelection();
    const prev=e._draftHistory.entries[0], node=sel.anchorNode;
    const clone=Node.prototype.cloneNode;
    let deep=0,snap;
    try {
      Node.prototype.cloneNode=function(full) {
        if (full && view.contains(this)) deep++;
        return clone.call(this,full);
      };
      snap=e.captureRichSnapshot(view,prev.layout);
    } finally { Node.prototype.cloneNode=clone; }
    const same=snap.layout && snap.layout===prev.layout && !snap.edits.length &&
      snap.size===prev.size && snap.structure===prev.structure && before===view.innerHTML &&
      sel.anchorNode===node && sel.anchorOffset>sel.focusOffset && sel.toString()==='轻舟';
    const type=s=>document.execCommand('insertText',false,s);
    const next=raw.replace('轻舟','中'), both=raw.replace('轻舟','中文');
    const first=type('中') && a.commitActiveEdit({keepEditing:true}) && a.doc.serialize()===next;
    const second=type('文') && a.readDraft()===both;
    const reversed=()=>a.readDraft()===raw && sel.toString()==='轻舟' && sel.anchorOffset>sel.focusOffset;
    const back=a.undo() && a.readDraft()===next && a.undo() && reversed();
    const forward=a.redo() && a.readDraft()===next && a.undo() && reversed() &&
      a.redo() && a.readDraft()===next && a.redo() && a.readDraft()===both;
    const continued=type('舟') && a.readDraft()===raw.replace('轻舟','中文舟');
    return {deep,same,first,second,back,forward,continued};
  });
  rec('formatted history needs no deep copy and carries both redos across a write',
    built.deep===0&&built.same&&built.first&&built.second&&built.back&&built.forward&&built.continued,built);
  const projected=await call(()=>{
    const v=document.createElement('div'), e=__app.editor;
    v.innerHTML='<p class="mf-p">甲<span class="mf-delimiter">**</span>乙'+
      '<strong class="mf-has-markers" data-mf-inline-id="1" data-mf-open="**" data-mf-close="**">丙</strong>'+
      '<em data-mf-open="_" data-mf-close="_">丁</em><input class="mf-task" type="checkbox"></p>'+
      '<pre><code data-mf-open="&#96;">文</code></pre>';
    v.querySelector('input').checked=true;
    v.firstChild.firstChild.splitText(0);
    v.firstChild.insertBefore(document.createTextNode('\u200b'),v.querySelector('strong'));
    const original=v.innerHTML, n=v.firstChild.childNodes.length;
    const snap=e.captureRichSnapshot(v), attrs=tag=>snap.layout.children.find(el=>el.tag===tag).attrs;
    return {untouched:original===v.innerHTML && n===v.firstChild.childNodes.length,
      structure:snap.structure,text:snap.layout.base,defaults:attrs('STRONG').length,
      emphasis:attrs('EM'),fenced:attrs('CODE'),checked:attrs('INPUT').includes('checked')};
  });
  rec('snapshot joins temporary seams and preserves the authored marker, task and code context',
    projected.untouched && projected.structure==='-1:P,0:STRONG,0:EM,0:INPUT,-1:PRE,4:CODE' &&
    projected.text.join('/')==='甲乙/丙/丁/文' && projected.defaults===0 && projected.checked &&
    projected.emphasis.join('/')==='data-mf-open/_/data-mf-close/_' &&
    projected.fenced.join('/')==='data-mf-open/\x60',projected);

  const trial=async(raw,steps,seed)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText(raw,'岸边.md',null);
    e.enter(0,{placeCaret(view){
      const w=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
      while(w.nextNode()){
        const t=w.currentNode, i=t.data.indexOf('甲乙');
        if(i>=0){getSelection().collapse(t,i+1);return;}
      }
      throw Error('Missing initial range');
    }});
    const h=e._draftHistory,v=e.activeView(),sel=getSelection();
    const failures=[],states=[];
    const pick=list=>{
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return list[seed%list.length];
    };
    function check(stage,body,at) {
      const desired=raw.replace('甲乙',body);
      const entry=h.entries[h.pos];
      const observed=e.captureRichSnapshot(v,entry.layout);
      const draft=a.readDraft();
      const same=entry.plain ? observed.plain && observed.text===desired : entry.layout?observed.layout===entry.layout &&
        JSON.stringify(observed.edits)===JSON.stringify(entry.edits) &&
        observed.size===entry.size:entry.html===observed.html;
      const caret=JSON.stringify(entry.caret)===JSON.stringify(observed.caret);
      const t=sel.anchorNode;
      const point=sel.isCollapsed&&t?.nodeType===3&&t.data.indexOf(body)>=0&&
        sel.anchorOffset===t.data.indexOf(body)+at;
      if(!same||!caret||!point||draft!==desired) failures.push({
        stage,pos:h.pos,same,caret,point,source:draft===desired,offset:sel.anchorOffset,at,
        draft:draft?.slice(0,105),desired:desired.slice(0,105),stored:entry.caret,live:observed.caret
      });
    }
    let body='甲乙',at=1;
    for (let i=0;i<steps;i++){
      const t=sel.focusNode;
      // Force a real change of text-node boundaries, with no source edit.
      if(i===6) { t.splitText(sel.focusOffset);v.normalize(); }
      if(i===9) {
        const old=t.parentElement;
        old.setAttribute('data-check','1');
        old.removeAttribute('data-check');
      }
      if(i===5 || i===12) {
        const n=sel.focusNode;
        at=i===5?1:body.length-1;
        sel.collapse(n,n.data.indexOf(body)+at);
      }
      e.syncRichHistoryCaret(v);
      states.push({body,at});
      e.endTypingGroup();
      const value=pick(['江','月','云','。','🛶','，','e\u0301','水']);
      body=body.slice(0,at)+value+body.slice(at);
      at+=value.length;
      if(!document.execCommand('insertText',false,value))throw Error('Input rejected '+i);
      check('type '+i,body,at);
    }
    states.push({body,at});
    const count=h.entries.length;
    for(let i=steps-1;i>=0;i--){
      if(!a.undo())throw Error('No undo '+i);
      check('undo '+i,states[i].body,states[i].at);
    }
    for(let i=1;i<=steps;i++){
      if(!a.redo())throw Error('No redo '+i);
      check('redo '+i,states[i].body,states[i].at);
    }
    a.undo();
    const prev=states.at(-2);
    const branch=prev.body.slice(0,prev.at)+'另'+prev.body.slice(prev.at);
    document.execCommand('insertText',false,'另');
    check('branch',branch,prev.at+1);
    // Only the active session may hold an observer or a weak mapping.
    const seen=new Set();
    function holdsNode(value){
      if(!value||typeof value!=='object'||seen.has(value))return false;
      if(value instanceof Node||value instanceof Range||value instanceof WeakMap)return true;
      seen.add(value);return Object.values(value).some(holdsNode);
    }
    const retained=holdsNode(h.entries);
    return {count,problems:failures.length,first:failures[0],redo:e.canRedo(),retained,
      committed:a.commitActiveEdit()&&a.doc.serialize()===raw.replace('甲乙',branch)};
  };
  const steps=16;
  for(const [name,raw] of [
    ['plain','水岸。甲乙。江山。'],
    ['marks','水**岸**甲乙**江**山。'],['bold','开头**甲乙**结尾。'],
    ['link','前[甲乙](./note.md#山 "保留")后。'],['quote','> - 甲乙，**靠岸**。\r\n潮水刚落。  \r\n'],
    ['comment','甲乙<!-- 这行保留 -->尾声。'],['task','> - [x] 甲乙，**靠岸**。\r\n'],
    ['cell','| 名称 | 说明 |\r\n| --- | --- |\r\n| 甲乙 | 左\\|右 |'],
    ['ruby','甲乙与<RUBY lang="zh">水<rt>shuǐ</rt></RUBY>。'],
    ['fallback','甲乙和<span style="color:teal">水</span>。']
  ]){
    const r=await call(trial,raw,steps,seed);
    rec('local history seed '+seed+' '+name+' exact snapshots, undo, redo and branch',
      !r.problems&&r.count===steps+1&&!r.redo&&!r.retained&&r.committed,r);
  }

  const plain=async(len,layout)=>{
    const a=__app,e=a.editor;
    const left='江'.repeat(len)+'A', mark='e\u0301🛶乙',right='B'+'月'.repeat(12);
    const raw=left+mark+right;
    await a.setMode('live');
    await a.openText(raw,'单段.md',null);
    e.enter(0,{placeCaret(v) {
      const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
      let base=0,last,first;
      while(w.nextNode()){
        const n=w.currentNode,end=base+n.length;
        if(!first&&end>=left.length) first=[n,left.length-base];
        if(end>=left.length+mark.length){last=[n,left.length+mark.length-base];break;}
        base=end;
      }
      getSelection().setBaseAndExtent(...last,...first);
    }});
    const v=e.activeView(),sel=getSelection();
    function at(anchor,focus) {
      const p=e.captureRichCaret(v);
      return p?.anchor.charOffset===anchor&&p?.focus.charOffset===focus;
    }
    const reverse=()=>sel.toString()===mark&&at(left.length+mark.length,left.length);
    const ready=reverse();
    e.syncRichHistoryCaret(v);
    if(!document.execCommand('insertText',false,'新稿')) throw Error('input failed');
    const next=left+'新稿'+right;
    const exact=a.readDraft()===next&&sel.isCollapsed&&at(left.length+2,left.length+2);
    const p=v.firstChild;
    if(layout==='cross') {
      const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const n=walker.currentNode,k=n.data.indexOf('新稿');
        if(k>=0){n.splitText(k+1);break;}
      }
    }
    if(layout==='local'&&len===3) p.firstChild.splitText(1);
    const back=a.undo()&&a.readDraft()===raw&&reverse();
    const local=p===v.firstChild;
    const redo=a.redo()&&a.readDraft()===next&&sel.isCollapsed&&at(left.length+2,left.length+2);
    const rewind=a.undo()&&reverse();
    const branch=document.execCommand('insertText',false,'中')&&a.readDraft()===left+'中'+right&&
      sel.isCollapsed&&at(left.length+1,left.length+1)&&!e.canRedo();
    const accepted=a.commitActiveEdit()&&a.doc.serialize()===left+'中'+right;
    return {ready,exact,back,local,redo,rewind,branch,accepted};
  };
  for(const [len,layout] of [[3,'local'],[3,'cross'],[3,'single'],[65533,'local'],[80000,'local']]){
    const v=await call(plain,len,layout);
    rec('plain undo restores the reverse selection and next edit '+len+' '+layout,
      v.ready&&v.exact&&v.back&&v.local===(layout==='local')&&v.redo&&v.rewind&&v.branch&&v.accepted,v);
  }

  const moved=await call(async()=>{
    const a=__app,e=a.editor;
    await a.openText('甲乙 **丙丁** 戊己。','续写位置.md',null);
    e.enter(0,{atStart:true});
    const v=e.activeView();
    const at=word=>{
      const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
      while(w.nextNode()) {
        const n=w.currentNode,i=n.data.indexOf(word);
        if(i>=0) {getSelection().collapse(n,i+1);e.updateContext();return;}
      }
      throw Error('missing '+word);
    };
    const lines=[];
    for(const [word,insert] of [['戊己','西岸'],['甲乙','东岸'],['丙丁','中间']]){
      at(word);
      e.endTypingGroup();
      for(const c of insert)document.execCommand('insertText',false,c);
      lines.push(a.readDraft());
    }
    const h=e._draftHistory;
    const rev=h.entries[h.pos];
    const same=JSON.stringify(rev.edits)===JSON.stringify(e.captureRichSnapshot(v,rev.layout).edits);
    for (let i=0;i<3;i++){a.undo();lines.push(a.readDraft());}
    for (let i=0;i<3;i++){a.redo();lines.push(a.readDraft());}
    return {same,lines};
  });
  const a='甲乙 **丙丁** 戊己。',b='甲乙 **丙丁** 戊西岸己。';
  const c='甲东岸乙 **丙丁** 戊西岸己。',d='甲东岸乙 **丙中间丁** 戊西岸己。';
  rec('changing slots in reverse source order keeps earlier edits and grouping',
    moved.same && JSON.stringify(moved.lines)===JSON.stringify([b,c,d,c,b,a,b,c,d]),moved);

  await call(async()=>{
    const a=__app,e=a.editor;
    await a.openText('开头，甲乙 **渡口**。','删到边缘.md',null);
    e.enter(0,{placeCaret(v){getSelection().collapse(v.querySelector('p').firstChild,4);}});
  });
  await sendChars('中文');
  await sendKey('Backspace');
  await sendKey('Backspace');
  const deletion=await call(()=>{
    const a=__app,e=a.editor;
    const before=a.readDraft();
    a.undo();const prior=a.readDraft();
    a.undo();const orig=a.readDraft();
    a.redo();a.redo();const last=a.readDraft();
    return {before,prior,orig,last};
  });
  rec('a local edit returning to its exact starting value is reversible',
    deletion.before==='开头，甲乙 **渡口**。'&&deletion.before===deletion.orig&&deletion.before===deletion.last&&
    deletion.prior==='开头，甲中文乙 **渡口**。',deletion);
  // The cross-session budget counts UTF-16 units. Thirty-two fields of this
  // length fit exactly, even though the Chinese text is much larger on disk.
  const capacity=await call(async()=>{
    const a=__app,e=a.editor;
    const body=n=>String(n).padStart(2,'0')+'江'.repeat(32766);
    const code=n=>'~~~txt\n'+body(n)+'\n~~~';
    await a.openText(code(0),'长代码.md',null);
    e.enter(0);
    const field=e.editTarget().el.querySelector('.mf-code-area');
    for(let i=1;i<=34;i++){
      field.value=body(i);
      field.setSelectionRange(2,2);
      e.onWidgetInput(field,{kind:'structural'});
    }
    const h=e._draftHistory;
    const history=e.historyBeforeWrite(false);
    const covered=history.steps.every((entry,j)=>entry.text===code(j+2));
    const earlier=a.undo()&&a.undo()&&a.undo()&&a.readDraft()===code(31);
    const partial=e.historyBeforeWrite(false);
    const limited=earlier&&partial.steps.length===30&&partial.future?.length===2&&
      partial.future.every((entry,j)=>entry.text===code(j+32))&&
      !e.historyBeforeWrite(true,{text:code(31)}).future;
    const restored=a.redo()&&a.redo()&&a.redo()&&a.readDraft()===code(34);
    const stored=e.commit(false)&&a.doc.serialize()===code(34);
    const stack=a.doc.undoStack.length;
    let replay=true;
    for(let j=33;j>=2;j--){
      if(!a.undo()||a.readDraft()!==code(j)){replay=false;break;}
    }
    const start=a.undo()&&a.readDraft()===code(0);
    const redo=a.redo()&&a.readDraft()===code(2);
    return {stored,covered,count:history.steps.length,active:h.pos,stack,replay,start,redo,limited,restored};
  });
  rec('cross-session history preserves the clean baseline and all 32 in-budget fields',
    capacity.stored&&capacity.active===34&&capacity.count===32&&capacity.covered&&
    capacity.replay&&capacity.start&&capacity.redo,capacity);
  rec('partial redo shares the cross-session allowance without reducing undo',
    capacity.limited&&capacity.restored,capacity);

  // A redo from the clean baseline is easy to lose. If the new characters
  // are already visible, Save must read them even when the view fails.
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('electron').app.getPath('userData'),'history-replay-'));
  const replay=async(file,kind,method,rejected)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    const doc=await PF.read(file);
    if(!await a.openDoc(doc)||a.filePath!==file)throw Error('history sample unavailable');
    const original=doc.text,edited=original.replace('xy','x+y');
    const field=()=>e.rawHistoryInput(e.editTarget().el);
    function type(body){
      if(!e.isEditing())e.enter(0);
      if(e.rich){
        const w=document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const n=w.currentNode,k=n.data.indexOf('y');
          if(k<0)continue;
          getSelection().collapse(n,k);
          return document.execCommand('insertText',false,body);
        }
        return false;
      }
      const input=field();
      input.focus();
      // The YAML key also ends in y. Edit the value shared by every fixture.
      const p=input.value.lastIndexOf('y');
      if (p<0) throw Error('missing history insertion point '+kind);
      input.setRangeText(body,p,p,'end');
      if(input===e.editTarget().ta)e.onRawSrcInput(input,{kind:'structural'});
      else e.onWidgetInput(input,{kind:'structural'});
      return true;
    }
    if(!type('+')||a.readDraft()!==edited||!a.undo()||a.readDraft()!==original)
      throw Error('cannot establish clean history '+kind);
    const h=e._draftHistory,rev=e._draftRevision;
    if(method==='replaceData') e.activeView().firstChild.firstChild.splitText(1);
    if(kind==='code')field().setSelectionRange(0,2,'backward');
    const owner=method==='replaceData'?e.activeView().firstChild.lastChild:
      method==='replaceChildren'?e.activeView():method==='invalidate'?e.viewport:e;
    const fn=owner[method];
    let fired=false,accepted;
    owner[method]=function(...args){
      if(fired)return fn.apply(this,args);
      fired=true;
      throw Error('injected history '+method);
    };
    try {accepted=a.redo();} finally {owner[method]=fn;}
    const result={fired,accepted,pos:h.pos,changed:e.changed,dirty:a.dirty,
      source:a.readDraft()===(rejected?original:edited),
      direction:!rejected||kind!=='code'||(field().selectionDirection==='backward'&&
        field().selectionStart===0&&field().selectionEnd===2)};
    result.history=rejected ? h.pos===0&&rev===e._draftRevision&&!e.changed&&!a.dirty&&
      e.canRedo()&&a.redo() : h.pos===1&&e.changed&&a.dirty;
    result.saved=a.readDraft()===edited&&await a.save()&&!a.dirty&&a.doc.serialize()===edited;
    result.back=a.undo()&&a.readDraft()===original;
    result.forward=a.redo()&&a.readDraft()===edited;
    result.continued=type('z')&&a.readDraft()===edited.replace('x+y','x+zy')&&
      a.undo()&&a.readDraft()===edited;
    return result;
  };
  try {
    for(const [kind,raw,method,rejected=false] of [
      ['rich','前**xy**后','updateContext'],
      ['rich','前**xy**后','invalidate'],
      ['plain','甲xy','replaceData',true],
      ['plain','xy','replaceChildren',true],
      ['plain','xy','restoreRichCaret'],
      ['raw','---\r\nkey: xy\r\n---\r\n\r\n正文','autoGrow'],
      ['code','~~~js\r\nxy\r\n~~~','fieldSource',true],
      ['code','~~~js\r\nxy\r\n~~~','refreshCodeMirror'],
      ['math','$$\r\nxy\r\n$$','refreshMathPreview'],
      ['math','$$\r\nxy\r\n$$','restoreFieldCaret']
    ]){
      const file=path.join(dir,method+'.md');
      fs.writeFileSync(file,raw,{flag:'wx'});
      const v=await call(replay,file,kind,method,rejected);
      v.disk=fs.readFileSync(file).equals(Buffer.from(raw.replace('xy','x+y')));
      rec('history '+kind+' '+method+' keeps the correct draft, disk bytes and next edit',
        v.fired&&v.accepted===!rejected&&v.source&&v.direction&&v.history&&v.saved&&v.disk&&
        v.back&&v.forward&&v.continued,v);
    }
  } finally {
    await call(()=>__app.openText('收尾。','短札.md',null));
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
};
