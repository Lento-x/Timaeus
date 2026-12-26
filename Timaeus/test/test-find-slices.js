'use strict';
// Standalone Node run. --bench measures the controller without layout or I/O.
const assert = require('node:assert/strict');
for (const file of ['lexer','height-map','document-model','work','find-replace']) require('../js/'+file);
const {FindReplace,DocumentModel,work} = globalThis.MF;

function host(text) {
  const doc = new DocumentModel();
  doc.load(text);
  let id = 1;
  const bar = () => {
    const names = new Set();
    return {classList:{contains:k=>names.has(k),add:k=>names.add(k),remove:k=>names.delete(k),toggle(){}}};
  };
  const dom = {findInput:{},replaceInput:{},findCount:{},findbar:bar(),replaceRow:bar()};
  const finder = new FindReplace({
    doc:{
      getDocId:()=>id, getPartitionEpoch:()=>doc.partitionEpoch, getRevision:()=>doc.revision,
      blockCount:()=>doc.blockCount(), getBlock:i=>doc.getBlock(i), indexOfId:b=>doc.indexOfId(b),
      searchTextAt:i=>doc.searchTextAt(i), sourceLineOf:i=>doc.sourceLineOf(i),
      getBlockCharLen:b=>MF.blockCharLen(doc.li,b),
      getBlockText:b=>MF.blockText(doc.li,b),
      applyEdit:(i,raw)=>doc.applyEdit(i,raw),
      applyBatchReplace(replace,job) {
        const count = r=>r?.totalReplaced || 0;
        if (!job) return count(doc.applyBatchReplace(replace));
        return work.inSlices(doc.batchReplaceSteps(replace),job.current,job.progress,count);
      }
    },
    editor:{isEditing:()=>false,focusActive(){},setLastIndex(){}},
    ui:{dom,getMode:()=>'live',toast(){}}
  });
  const open = next => { doc.load(next); id++; finder.onDocumentReset(); };
  const find = (q,options) => finder.runFind(dom.findInput.value=q,{jump:false,...options});
  return {doc,dom,finder,open,find};
}

const now = () => performance.now();
async function bench() {
  for (const [name,raw,q,regex] of [
    ['short','桥𠮷岸。归来。','桥'],
    ['sparse','夏日沿岸。'.repeat(1000000)+'桥𠮷','桥'],
    ['dense','夏日沿岸。桥𠮷'.repeat(160000),'桥'],
    ['captures','夏日沿岸。桥𠮷'.repeat(160000),'(?<=。)桥(.)',true],
    ['zero','夏日沿岸。桥𠮷'.repeat(160000),'(?=.)',true]
  ]) {
    const {doc,find,finder} = host(raw);
    assert.equal(doc.blockCount(),1);
    finder.useRegex=!!regex;
    for (let i=0;i<3;i++) {
      const start=now();
      const wake = new Promise(resolve=>setTimeout(()=>resolve(now()-start),0));
      const p=find(q), first=now()-start, partial=finder.matches.length;
      await p;
      const total=now()-start, next=await wake;
      console.log({name,round:i+1,chars:raw.length,first:+first.toFixed(2),next:+next.toFixed(2),
        total:+total.toFixed(2),partial,hits:finder.matches.length});
    }
  }
}
function compare(raw,q,opts={},rep='改') {
  const matcher=FindReplace.compileMatcher(q,opts);
  assert.equal(matcher.error,null);
  const pattern=new RegExp(matcher.source,matcher.flags);
  const all=Array.from(raw.matchAll(pattern));
  const hits=all.filter(m=>m[0]).map((m,occurrence)=>({
    offset:m.index,length:m[0].length,text:m[0],occurrence
  }));
  assert.deepEqual(FindReplace.findInText(raw,matcher),hits);
  const result=FindReplace.replaceAllInText(raw,rep,matcher);
  assert.equal(result.count,hits.length);
  // Native replace also replaces empty matches. This editor intentionally
  // skips them; use a callback in those literal-replacement cases instead.
  const expected=opts.regex && all.length===hits.length
    ? raw.replace(pattern,rep) : raw.replace(pattern,m=>m ? rep : '');
  assert.ok(result.text===expected,'native replacement mismatch for '+q);
  for (const hit of hits.slice(0,8)) {
    const sticky=new RegExp(matcher.source,matcher.flags.replace('g','y'));
    sticky.lastIndex=hit.offset;
    const next=raw.replace(sticky,opts.regex ? rep : ()=>rep);
    assert.equal(FindReplace.expandReplacement(raw,hit,rep,matcher),
      next.slice(hit.offset,next.length-(raw.length-hit.offset-hit.length)));
  }
}

// Drive the real controller with delayed worker messages. Never depend on a
// particular expression, processor or clock to make a race reproducible.
async function delayedSearch() {
  const old={Worker:global.Worker,location:global.location,PF:global.PF};
  const raw='岸'.repeat(2200)+'桥舟';
  const requests=[];
  global.PF={isElectron:true};
  global.location={protocol:'file:',href:'file:///example/index.html'};
  global.Worker=class {
    postMessage({source,text}) {
      const ch=source==='桥{1}'?'桥':'舟';
      assert.equal(source,ch+'{1}');
      requests.push(()=>{
        const offset=text.indexOf(ch);
        this.onmessage({data:Uint32Array.of(offset,1)});
      });
    }
    terminate(){this.stopped=true;}
  };
  try {
    for (const action of ['word','edit','open','mode','review','direct','navigation','stale-nav']) {
      const prefix=action.endsWith('nav') || action==='navigation' ? '桥1桥2桥3\n\n' : '';
      const {finder:f,doc,dom,find,open}=host(prefix+raw);
      const jumps=[];
      const pane={clearHits(){},highlight:(f,jump)=>{ if(jump) jumps.push(f.matches[f.matchPos].offset); }};
      let mode=prefix?'source':'live', expected=prefix+raw;
      f.ui.getMode=()=>mode;
      f.editor.source=()=>mode==='source'?pane:null;
      f.useRegex=true;
      dom.replaceInput.value='改';
      const pending=find('桥{1}',{jump:true});
      const complete=requests.at(-1);
      assert.ok(!f.done);
      if (action==='word' || action==='stale-nav') {
        dom.findInput.value='舟{1}';
        f.scheduleFind(110);
        if (action==='word') assert.equal(f.replaceOne(),false);
        else f.findNext();
        assert.deepEqual(jumps,[]);
        assert.ok(!f.done && requests.at(-1)!==complete);
        requests.at(-1)();
        await f._search.pending;
        assert.equal(f.matches.length,1);
        assert.equal(f.matches[0].text,'舟');
      } else if (action==='edit') {
        doc.applyEdit(0,expected='新'+raw);
        f.onDocumentEdit();
        assert.equal(f.replaceOne(),false);
      } else if (action==='open') {
        open(expected='新稿里也有桥。');
        assert.equal(await f.replaceAll(),0);
        assert.equal(f.replaceOne(),false);
      } else if (action==='mode') {
        mode='source';
      } else if (action==='direct') {
        assert.equal(await f.replaceAll(),0);
        assert.equal(f.replaceOne(),false);
      } else if (action==='review') {
        let reviews=0;
        f.ui.review=()=>{reviews++; return true;};
        const review=f.reviewAll();
        mode='source';
        complete();
        assert.equal(await review,0);
        assert.equal(reviews,0);
      } else {
        f.findNext();
        f.findNext();
        assert.equal(f.matchPos,1);
      }
      if (action!=='review') complete();
      await pending;
      if (action==='navigation') {
        assert.equal(f.matchPos,1);
        assert.deepEqual(jumps,[0,2]);
      }
      if (action==='mode' || action==='review') assert.deepEqual(jumps,[]);
      assert.equal(doc.serialize(),expected);
      assert.equal(doc.undoStack.length,action==='edit'?1:0);
      f.close(false);
    }
  } finally { Object.assign(global,old); }
}

async function test() {
  const at=65536;
  for (const [word,query,opts] of [
    ['aaaaaaa','aaa'],['𠮷😀𠮷😀','𠮷😀'],['𠮷😀𠮷','😀'],['𠮷😀𠮷','\ud83d'],
    ['𠮷😀𠮷','\ude00'],['\ud83dA\ud83d','\ud83d'],['𐐀𐐨','𐐨'],['𐐀𐐨','𐐨',{caseSensitive:true}],
    ['Kelvin KELVIN Kelvinx _Kelvin','kelvin',{wholeWord:true}],
    ['testx test_ xTest 测试test_ test','test',{wholeWord:true}],
    ['a.b*? aXb','a.b*?'],['桥\r\n岸','桥\r\n岸'],['ſ ſſ_S s','s',{wholeWord:true}]
  ]) {
    for (let pad=-4;pad<=3;pad++) compare('岸'.repeat(at+pad)+word+'岸'.repeat(at)+word,query,opts,'$1-$&');
  }
  compare('晴'.repeat(at-1)+'雨'.repeat(1200)+'晴','雨'.repeat(1200));
  const huge='雨'.repeat(at+1);
  const over=FindReplace.compileMatcher(huge);
  if (!over.error) assert.equal(FindReplace.findInText(huge,over).length,1);
  const regex={regex:true};
  compare('晴'.repeat(at-2)+'桥𠮷岸。桥😀岸。','(?<=晴|。)桥(?<名>.)(?=岸)',regex,
    '$1:$01:$12:$<名>:$<漏>:$<>:$$:$&');
  compare('甲桥𠮷岸','桥(.)',regex,'$<书-$1> $& $$ $'+String.fromCharCode(96)+" $'");
  compare('桥'+ '岸'.repeat(at+7)+'舟','^桥(岸+)舟$',regex,'$1');
  compare('桥'.repeat(3000)+'𠮷😀岸','(?=桥)|(?=𠮷)|😀|岸|$',regex);
  compare('𠮷😀𠮷aa😀','a*',regex);
  compare('晴'.repeat(at)+'𠮷','^|$',regex);
  await delayedSearch();
  {
    const prefix='prefix\n\n'.repeat(1300);
    const {finder:f,dom,doc,find}=host(prefix+'数据\n');
    dom.replaceInput.value='完成';
    const pending=find('数据');
    assert.ok(!f.done && f.replaceOne());
    assert.equal(doc.serialize(),prefix+'完成\n');
    f.close(false);
    await pending;
  }
  // A stand-alone page opened from disk need not be allowed to start a
  // worker. It must still search the complete original string.
  {
    const old={Worker:global.Worker,location:global.location};
    const {finder:f,find}=host('晴'.repeat(4096)+'桥𠮷岸');
    try {
      global.location={protocol:'file:',href:'file:///example/index.html'};
      global.Worker=class {constructor(){throw Error('unexpected worker');}};
      f.useRegex=true;
      await find('(?<=晴)桥(.+)(?=岸)');
      assert.deepEqual(f.matches.map(m=>[m.offset,m.text]),[[4096,'桥𠮷']]);
    } finally {
      Object.assign(global,old);
      f.close(false);
    }
  }
  for (const text of ['甲\n\n乙\n\n甲乙','甲'.repeat(at)+'乙甲乙']) {
    const {finder:f,dom,doc,find}=host(text);
    f.useRegex=true;
    doc.applyEdit(0,'新句\n');
    assert.ok(doc.undo());
    const redo=doc.redoStack[0], revision=doc.revision;
    let notice='';
    f.ui.toast=s=>{ notice=s; };
    const total=text.match(/甲|乙/g).length;
    f.ui.review=(n,samples)=>{
      assert.equal(n,total);
      for (const sample of samples) assert.equal(sample.change,
        dom.replaceInput.value==='$&'?sample.text.slice(sample.from,sample.to):'甲');
      return true;
    };
    await find('甲|乙');
    dom.replaceInput.value='$&';
    assert.equal(await f.reviewAll(),0);
    assert.ok(!doc.undoStack.length && doc.redoStack[0]===redo && doc.revision===revision);
    assert.equal(doc.serialize(),text);
    dom.replaceInput.value='甲';
    assert.equal(await f.reviewAll(),2);
    assert.equal(notice,'已处理 '+total+' 处匹配，改动 2 处');
    assert.equal(doc.serialize(),text.replaceAll('乙','甲'));
    assert.ok(doc.undoStack.length===1 && !doc.redoStack.length && doc.undo());
    assert.equal(doc.serialize(),text);
    f.close(false);
  }
  const raw='晴'.repeat(at-1)+'桥𠮷岸。'+'雨'.repeat(13000)+'桥😀岸。桥𠮷岸。';
  {
    const {finder:f,dom,doc,find}=host(raw);
    assert.equal(doc.blockCount(),1);
    const pending=find('晴');
    assert.ok(!f.done && !f.matches.length);
    // A concurrent synchronous use of the regex must not rewind a paused search.
    FindReplace.findInText('晴晴',f.matcher);
    await pending;
    assert.equal(f.matches.length,at-1);
    assert.ok(f.matches.every((m,i)=>m.offset===i && m.occurrence===i && m===f.byBlock.get(0)[i]));
    await find('桥𠮷',{anchor:{idx:0,offset:at}});
    assert.equal(f.matchPos,1);
    const literal=f.matches.map(m=>m.offset);
    assert.deepEqual(literal,[at-1,at+13009]);
    const old=find('晴');
    await Promise.all([old,find('桥𠮷')]);
    assert.deepEqual(f.matches.map(m=>m.offset),literal);
    assert.equal(f.matchPos,0);
    f.useRegex=true;
    dom.replaceInput.value='河【$<名>】';
    const q='(?<=晴|雨|。)桥(?<名>.)(?=岸)';
    f.ui.review=(n,samples)=>{
      assert.equal(n,3);
      assert.deepEqual(samples.map(s=>[s.text.slice(s.from,s.to),s.change]),
        [['桥𠮷','河【𠮷】'],['桥😀','河【😀】'],['桥𠮷','河【𠮷】']]);
      assert.equal(doc.serialize(),raw);
      return true;
    };
    find(q);
    assert.equal(await f.reviewAll(),3);
    const changed=raw.replace(new RegExp(q,'giu'),dom.replaceInput.value);
    assert.equal(doc.serialize(),changed);
    assert.equal(doc.undoStack.length,1);
    assert.ok(doc.undo());
    assert.equal(doc.serialize(),raw);
    assert.ok(doc.redo());
    assert.equal(doc.serialize(),changed);
    f.close(false);
  }
  for (const action of ['open','close','query','input','edit','zero','option']) {
    const {finder:f,doc,dom,open,find}=host(raw);
    if (action==='zero') f.useRegex=true;
    const pending=find(action==='zero'?'(?=.)':'晴');
    assert.ok(!f.done);
    let next=raw;
    if (action==='open') open(next='一个短句');
    if (action==='close' || action==='zero') f.close(false);
    if (action==='query') await find('桥');
    if (action==='input') dom.findInput.value='桥';
    if (action==='edit') {
      doc.applyEdit(0,next='单句');
      f.onDocumentEdit();
    }
    if (action==='option') f.toggleCase();
    await pending;
    if (action==='option') await f._search.pending;
    assert.equal(f.matches.length,action==='query'?3:action==='option'?at-1:0);
    assert.equal(doc.serialize(),next);
    f.close(false);
  }
  for (const action of ['open','close','cancel','input','replace','edit','query','stale-review']) {
    const {doc,dom,finder:f,find,open}=host(raw);
    dom.replaceInput.value='河';
    await find('晴');
    f.ui.review=()=>{
      dom.replaceInput.value='另';
      return true;
    };
    const pending=action==='stale-review'?f.reviewAll():f.replaceAll();
    if (action!=='stale-review') assert.ok(f.replacement && !doc.undoStack.length && doc.serialize()===raw);
    let next=raw;
    if (action==='open') open(next='短札');
    if (action==='close') f.close(false);
    if (action==='cancel') assert.equal(f.replaceAll(),0);
    if (action==='input') dom.findInput.value='雨';
    if (action==='replace') dom.replaceInput.value='别';
    if (action==='edit') {
      doc.applyEdit(0,next='新句');
      f.onDocumentEdit();
    }
    if (action==='query') await find('桥');
    assert.equal(await pending,0);
    assert.equal(f.replacement,null);
    assert.equal(doc.serialize(),next);
    assert.equal(doc.undoStack.length,action==='edit'?1:0);
    f.close(false);
  }
  console.log('PASS find slices — 111 native comparisons, review, undo/redo, 15 interruptions, 8 delayed worker paths');
}
if (process.argv.includes('--bench')) bench();
else test();
