'use strict';
// A complete move inside the disposable desktop-test profile. Nothing is
// read from, or written to, the user's library or clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {fileURLToPath,pathToFileURL} = require('node:url');
const {setTimeout:wait} = require('node:timers/promises');

module.exports = async function ({create,profile,choose,oldDir,verifyWindow,targetWindow}) {
  const root=path.join(profile,'课本'), other=path.join(profile,'课本备份');
  const moved=path.join(profile,'新书架','已搬走的课本');
  const name='回信 #1(初稿)%.md', relative='../原作/回信%20%231%28初稿%29%25.md#第二天-1';
  const target=path.join(root,'原作',name), external=path.join(other,name);
  const article=(folder,mode)=>path.join(folder,'手记',mode+'.md');
  const modes=['live','source'];
  const text='参见内篇和外篇。还有甲稿和乙稿、底本和校记。\r\n\r\n再读[同一处][gift]。\r\n\r\n'+
    '[gift]: '+relative+' "原有的说明"\r\n\r\n`[例](../原作/别处.md)`';
  const note=title=>'# '+title+'\r\n\r\n## 第二天\r\n\r\n第一处。\r\n\r\n## 第二天\r\n\r\n'+title+'第二处。';
  const put=(file,content)=>{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,content,{flag:'wx'});
  };
  const outsider=article(other,'outside'), pdf=path.join(root,'原作','校记 1.pdf');
  put(outsider,'参见原稿。');
  put(target,note('内篇'));put(external,note('外篇'));
  for (const mode of modes) put(article(root,mode),text);
  const {run,until}=await create(), j=JSON.stringify;
  const open=async file=>assert.ok(await run('return await a.openPath('+j(file)+')'));
  const draft=()=>run('return a.notes.draft()');
  const bind=async (dir,count=3)=>{
    choose(dir);await run('await a.notes.request("choose")');
    await until('a.notes.state.root==='+j(dir)+' && a.notes.state.phase==="ready" && a.notes.state.total==='+count);
  };
  await open(article(root,'live'));
  await run('a.toggleSettings();$("settings-tab-association").click();$("set-note-links").click()');
  await until('a.notes?.state.phase==="single"');
  await run('a.closeSettings()');
  await bind(root);
  const start=async (mode,word)=>{
    const action=mode==='live'?
      'a.editor.enter(0);a.editor.selectText(a.editor.activeView(),word);':
      'const cm=a.sourcePane.cm,p=cm.getLine(0).indexOf(word);cm.focus();cm.setSelection({line:0,ch:p+word.length},{line:0,ch:p});';
    await run('const word='+j(word)+';'+action+'a.fmt("link")');
    await until('document.querySelector("#modal-actions [data-choice=note]")');
  };
  const select=async (file,outside)=>{
    choose(file);
    await run('document.querySelector("#modal-actions [data-choice=note]").click()');
    await until('document.querySelector("#modal-actions [data-choice=browse]")');
    await run('document.querySelector("#modal-actions [data-choice=browse]").click()');
    await until('$("note-options")?.innerText.includes("第二天-1")');
    assert.equal(await run('return $("modal-message").textContent.includes("绝对地址")'),outside);
    await run('[...$("note-options").querySelectorAll(".note-option")].find(x=>x.innerText.includes("第二天-1")).click()');
  };
  const input=value=>run('$("modal-input").value='+j(value)+';document.querySelector("#modal-actions [data-choice=ok]").click()');
  const parse=(after,word)=>{
    const label='['+word+'](', i=after.indexOf(label);
    assert.notEqual(i,-1,after);
    return after.slice(i+label.length,after.indexOf(')',i));
  };
  const saved=new Map();
  for(const mode of modes){
    const file=article(root,mode);
    if (mode!=='live') await open(file);
    await run('await a.setMode('+j(mode)+')');
    let raw=text;
    for(const [word,isExternal,typed] of [
      ['内篇',false],['外篇',true],
      ['甲稿',false,pathToFileURL(target).href+'#第二天-1'],
      ['乙稿',true,'../../课本备份/'+relative.split('/').pop()],
      ['底本',false,'"'+target+'"'],['校记',false,pathToFileURL(pdf).href+'#page=3']
    ]){
      assert.equal(await draft(),raw);
      await start(mode,word);
      if (typed) await input(typed);
      else await select(isExternal?external:target,isExternal);
      await until('a.notes.draft()!=='+j(raw),'did not insert '+word+' in '+mode);
      const after=await draft(),address=parse(after,word);
      if(isExternal){
        assert.match(address,/^file:\/\/\/.*\/课本备份\/回信%20%231%28初稿%29%25\.md#第二天-1$/);
        assert.equal(fileURLToPath(address),external);
      }else if(word==='校记')assert.equal(address,'../原作/校记%201.pdf#page=3');
      else if(word==='底本')assert.equal(address,relative.split('#')[0]);
      else assert.equal(address,relative);
      assert.equal(after,raw.replace(word,'['+word+']('+address+')'));
      await run('await a.undo()');assert.equal(await draft(),raw);
      await run('await a.redo()');assert.equal(await draft(),after);
      raw=after;
    }
    assert.ok(await run('return await a.save()'));
    assert.deepEqual(fs.readFileSync(file),Buffer.from(raw));
    saved.set(mode,raw);
    console.log('PASS '+mode+' picker and address field, exact local paths, undo, redo and CRLF save');
  }
  await run('await a.setMode("live")');
  await open(outsider);
  await start('live','原稿');
  await select(target,true);
  await until('a.notes.draft().includes("[原稿]")');
  const inward=parse(await draft(),'原稿');
  assert.ok(inward.startsWith('file:///') && inward.endsWith('#第二天-1'));
  assert.equal(fileURLToPath(inward),target);
  await run('await a.undo()');assert.equal(await draft(),'参见原稿。');
  assert.deepEqual(fs.readFileSync(outsider),Buffer.from('参见原稿。'));
  console.log('PASS an outside draft linking into the library uses an absolute address');
  await run('await a.notes.request("leave")');
  await until('a.notes.state.phase==="single"');
  await open(external);
  fs.mkdirSync(path.dirname(moved),{recursive:true});
  // Wait for the index worker to relinquish directory watches on Windows.
  await wait(200);
  fs.renameSync(root,moved);
  await bind(moved);
  const newTarget=path.join(moved,'原作',name);
  for(const mode of modes){
    const file=article(moved,mode);
    await open(file);
    assert.equal(await draft(),saved.get(mode));
    for(const [label,want] of [['内篇',newTarget],['外篇',external],['同一处',newTarget]]){
      await run('[...document.querySelectorAll("#write a.mf-link")].find(n=>n.textContent==='+j(label)+').dispatchEvent(new MouseEvent("click",{ctrlKey:true,detail:1,bubbles:true,cancelable:true}))');
      await until('a.filePath==='+j(want)+' && document.querySelector(".note-landed h2")','after move '+mode+' '+label);
      assert.equal(await run('const q=document.querySelectorAll("#write h2");return q.length===2 && q[1].closest(".note-landed")!==null'),true);
      assert.ok(await run('return await a.returnToReading()'));
      await until('a.filePath==='+j(file));
      assert.equal(await draft(),saved.get(mode));
    }
    assert.deepEqual(fs.readFileSync(file),Buffer.from(saved.get(mode)));
  }
  assert.deepEqual(fs.readFileSync(newTarget),Buffer.from(note('内篇')));
  assert.deepEqual(fs.readFileSync(external),Buffer.from(note('外篇')));
  const links=await run('return await a.notes.request("relations",{file:'+j(newTarget)+'})');
  assert.equal(links.counts.incoming.uses,8);
  assert.equal(links.incoming.filter(r=>r.target.slug==='第二天-1').length,6);
  assert.equal(links.incoming.filter(r=>!r.target.slug).length,2);
  const outside=await run('return await a.notes.request("relations",{file:'+j(external)+'})');
  assert.ok(outside.outside);
  // Two paths that compose to the same Unicode spelling can have different
  // contents. Read the selected file via a separate Markdown parser.
  const pairs=path.join(profile,'同形字'), page=path.join(pairs,'目录.md');
  const spellings=['école','e\u0301cole','\u1100\u1161','가','\u212B','Å','\uF900','豈'];
  const files=spellings.map(s=>path.join(pairs,s+'.md'));
  if(process.platform==='win32'){
    fs.mkdirSync(pairs);
    files.forEach((p,i)=>fs.writeFileSync(p,'版本 '+i,{flag:'wx'}));
    const urls=await run('return '+j(files)+'.map(p=>MF.noteLinks.address('+j(page)+',p,"",'+j(pairs)+'))');
    put(page,urls.map((url,i)=>'[第'+i+'篇]('+url+')').join('\n\n'));
  }

  // Check the saved file with readers that have no knowledge of a library.
  const sample=article(moved,'live');
  const labels=['内篇','外篇','甲稿','乙稿','底本','校记','同一处'];
  const want=labels.map(label=>[label,label==='同一处'?relative:parse(saved.get('live'),label)]);
  for(const syntax of ['commonmark','gfm']){
    const result=require('node:child_process').spawnSync('pandoc',['-f',syntax,'-t','json',sample],{windowsHide:true,encoding:'utf8'});
    if(result.error?.code==='ENOENT'){console.log('SKIP Pandoc unavailable');break;}
    assert.equal(result.status,0,result.stderr);
    const refs=JSON.parse(result.stdout).blocks.filter(b=>b.t==='Para').flatMap(b=>b.c.filter(n=>n.t==='Link'));
    assert.deepEqual(refs.map(n=>[n.c[1].map(t=>t.c).join(''),n.c[2][0]]),want);
    assert.equal(refs.at(-1).c[2][1],'原有的说明');
    console.log('PASS Pandoc',syntax,'reads all seven labels, destinations and the shared title after moving');
    if(process.platform==='win32'){
      const read=require('node:child_process').spawnSync('pandoc',['-f',syntax,'-t','json',page],
        {windowsHide:true,encoding:'utf8'});
      assert.equal(read.status,0,read.stderr);
      const blocks=JSON.parse(read.stdout).blocks;
      assert.equal(blocks.length,files.length);
      for(const [i,b] of blocks.entries()){
        const link=b.c[0];
        assert.equal(link.t,'Link');
        const p=fileURLToPath(new URL(link.c[2][0],pathToFileURL(page)));
        assert.equal(p,files[i]);
        assert.equal(fs.readFileSync(p,'utf8'),'版本 '+i);
      }
      console.log('PASS Pandoc',syntax,'preserves all eight distinct Unicode destinations');
    }
  }
  if(oldDir){
    const reader=await create(oldDir);
    assert.ok(await reader.run('return await a.openPath('+j(sample)+',{skipFocusOther:true})'));
    // The reader also shows the definition as a clickable URL. Verify it
    // separately so the definition cannot make up for missing prose.
    const readLinks=selector=>reader.run('return [...a.content.querySelectorAll('+j(selector)+')].map(n=>[n.textContent,MF.inline.sourceUrl(n,a.renderOpts())])');
    assert.deepEqual(await readLinks('.mf-block-paragraph a.mf-link'),want);
    assert.deepEqual(await readLinks('.mf-refdef a.mf-link'),[[relative,relative]]);
    assert.equal(await reader.run('await a.setMode("source");return a.sourcePane.snapshot()'),saved.get('live'));
    assert.equal(await reader.run('await a.setMode("live");return a.doc.serialize()'),saved.get('live'));
    verifyWindow(reader.win);reader.win.destroy();
    console.log('PASS plain Markdown, both path forms and CRLF in the reader without associations');
  }
  assert.deepEqual(fs.readFileSync(sample),Buffer.from(saved.get('live')));
  console.log('PASS moved folder, same-named external note stayed put, second heading, return, eight backlinks, external file not indexed');
  // A fresh jump supersedes the last marker, even if the same chapter
  // is visited again before the previous timeout has expired.
  await open(newTarget);
  for(const mode of modes) {
    const trace=await run(`
      await a.setMode(${j(mode)});
      const marked=()=>a.mode==='live'
        ? [...document.querySelectorAll("#write h2")].map(n=>!!n.closest(".note-landed"))
        : [2,6].map(n=>!!a.sourcePane.cm.lineInfo(n)?.bgClass?.includes("note-landed"));
      const history=[];
      for (const fragment of ["第二天","第二天-1","第二天-1"]) {
        const ok=await a.notes.navigation.go({path:a.filePath,fragment});
        history.push([ok,...marked()]);
      }
      await a.returnToReading();
      return [...history,marked()];`);
    assert.deepEqual(trace,[[true,true,false],[true,false,true],[true,false,true],[false,false]],mode);
  }
  await run('await a.setMode("live")');
  console.log('PASS each jump has one current marker, cleared on return in both reading modes');
  // Pick a native file whose name includes a fragment marker, a closing
  // bracket and a literal percent escape. Re-open as both source and image.
  const art=path.join(profile,'图版','渡口] #1)&%20.svg');
  put(art,'<svg xmlns="http://www.w3.org/2000/svg" width="7" height="3"><rect width="7" height="3"/></svg>');
  const src=encodeURIComponent(path.basename(art)).replace(')','%29');
  const expected='见![渡口\\] #1)&%20]('+src+')。';
  for(const mode of modes) {
    const related=path.join(path.dirname(art),mode+'.md');
    put(related,'见插图。');
    await open(related);
    await run('await a.setMode('+j(mode)+')');
    await run(mode==='live'?'a.editor.enter(0);a.editor.selectText(a.editor.activeView(),"插图")':
      'const cm=a.sourcePane.cm;cm.focus();cm.setSelection({line:0,ch:1},{line:0,ch:3})');
    choose(art);
    await run('await a.insertLocalImage()');
    assert.equal(await draft(),expected,mode);
    await run('await a.undo()');assert.equal(await draft(),'见插图。');
    await run('await a.redo()');assert.equal(await draft(),expected);
    assert.ok(await run('return await a.save()'));
    assert.equal(fs.readFileSync(related,'utf8'),expected);
    await run('await a.setMode("live");await a.openPath('+j(related)+',{forceReload:true})');
    await until('document.querySelector("#write img.mf-img")?.naturalWidth===7');
    assert.equal(await run('return document.querySelector("#write img.mf-img").alt'),path.basename(art,'.svg'));
    assert.equal(await draft(),expected);
  }
  console.log('PASS picker, literal image filename, undo, save and reopen in both modes');
  // Authors can use the same definition more than once. The link command
  // edits only the selected occurrence, including when the old address used
  // a spelling we wouldn't generate now.
  const desk=path.join(profile,'重校'), original=path.join(desk,'原作',name);
  put(original,note('重读'));
  const oldURL=pathToFileURL(original).href.replace(/\(/g,'%28').replace(/\)/g,'%29');
  const beforeEdit='参见[内篇](<'+oldURL+'>  "有关说明")、[外篇](../旧稿.md  \'另一处\')和[甲稿][gift]，也见[乙稿][gift]。\r\n\r\n'+
    '[gift]: ../原书.md "原有的说明"\r\n\r\n\x60[例](../原作/别处.md)\x60';
  for (const mode of modes) put(article(desk,mode),beforeEdit);
  await bind(desk);
  for(const mode of modes) {
    const file=article(desk,mode);
    await open(file);
    await run('await a.setMode('+j(mode)+')');
    for(const action of ['unchanged','typed','picker']) for(const word of ['内篇','外篇','甲稿']){
      await start(mode,word);
      const prev=await run('return $("modal-input").value');
      assert.equal(prev,word==='内篇'?oldURL:word==='外篇'?'../旧稿.md':'../原书.md');
      if(action==='picker') await select(original,false);
      else await input(action==='unchanged'?prev:oldURL+'#第二天-1');
      await until('!a._modalResolve');
      if(action!=='unchanged'){
        const next=word==='甲稿'?beforeEdit.replace('[甲稿][gift]','[甲稿]('+relative+' "原有的说明")')
          :beforeEdit.replace(prev,relative);
        await until('a.notes.draft()!=='+j(beforeEdit));
        assert.equal(await draft(),next);
        await run('await a.undo()');
      }
      assert.equal(await draft(),beforeEdit);
    }
    assert.deepEqual(fs.readFileSync(file),Buffer.from(beforeEdit));
    await run('await a.setMode("live")');
    console.log('PASS',mode,'unchanged spelling, title, shared definition, picker, pasted address and single undo');
  }
  if(process.platform==='win32'){
    const shelf=path.join(profile,'同形路径'), left=path.join(shelf,'K.md'), right=path.join(shelf,'K.md');
    put(left,'参见内篇。');put(right,note('开尔文'));
    await open(left);
    await bind(shelf,2);
    await start('live','内篇');
    await select(right,false);
    const spelling='参见[内篇](./%E2%84%AA.md#第二天-1)。';
    await until('a.notes.draft()==='+j(spelling),'same-looking filenames');
    assert.ok(await run('return await a.save()'));
    await run('document.querySelector("#write a.mf-link").dispatchEvent(new MouseEvent("click",{ctrlKey:true,detail:1,bubbles:true,cancelable:true}))');
    await until('a.filePath==='+j(right)+' && document.querySelector(".note-landed h2")');
    assert.equal(await draft(),note('开尔文'));
    assert.ok(await run('return await a.returnToReading()'));
    await until('a.filePath==='+j(left));
    assert.equal(await draft(),spelling);
    assert.equal(fs.readFileSync(left,'utf8'),spelling);
    assert.equal(fs.readFileSync(right,'utf8'),note('开尔文'));
    console.log('PASS K.md to K.md, second heading, return to distinct source and exact saved bytes');
    const accent=path.join(profile,'法文札记');
    const manuscript=path.join(accent,'开头.md'),work=path.join(accent,'école.md');
    const before='参见[校记](./École.md#第二天-1)。';
    put(manuscript,before);put(work,note('初编'));
    if (fs.existsSync(path.join(accent,'École.md'))) {
      await open(manuscript);
      await bind(accent,2);
      await until('document.querySelector(".margin-entry")');
      assert.ok(await run('return document.querySelector(".margin-entry").ariaLabel.includes("école")'));
      const link=await run('return a.notes.navigation.linkFor(document.querySelector("#write a.mf-link"))');
      // The command uses a second window when the current draft is dirty.
      await run('a.editor.enter(0); a.editor.placeCaret(a.editor.activeView(),false); document.execCommand("insertText",false,"中")');
      const pending=await draft();
      assert.equal(pending,before+'中');
      assert.ok(await run('return await a.notes.navigation.follow('+j(link)+')'));
      const reader=targetWindow();
      assert.ok(reader);
      await reader.until('a.filePath==='+j(work)+' && document.querySelectorAll("#write h2")[1]?.closest(".note-landed")');
      assert.equal(await reader.run('return a.notes.draft()'),note('初编'));
      assert.equal(await draft(),pending);
      assert.equal(fs.readFileSync(manuscript,'utf8'),before);
      assert.equal(fs.readFileSync(work,'utf8'),note('初编'));
      verifyWindow(reader.win);reader.win.destroy();
      await run('await a.undo()');assert.equal(await draft(),before);
      console.log('PASS existing alternate spelling, preview and second window preserve the original draft');
    }
  }
};
