'use strict';

// A count of 1/1 does not imply the reader can see the word being replaced.
module.exports = async function ({run,rec,sendKey,sendChars,wait,win,shot}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const web = win.webContents, size = win.getContentSize(), zoom = web.getZoomFactor();
  const key = (k,...mods) => sendKey(k,mods);
  const title = '# 第十二章　沿着江堤，走到渡口，看见一叶轻舟';
  const note = [title, '船离开北岸时，柳条还搭在船篷上。再回头，岸上的孩子已经跑到了桥边。',
    '江面像纸一样平。船行到水中央，桥的影子慢慢地折了起来。'].join('\r\n\r\n')+'\r\n';
  async function open(text,source=false) {
    await call(async (text,source) => {
      const a=__app;
      if (a.finder.isOpen()) a.finder.close(false);
      a.setMode('live');
      await a.openText(text,'江上小记.md',null);
      if (!a.dom.outline.classList.contains('hidden')) a.toggleOutline();
      a.dom.findInput.value = a.dom.replaceInput.value = '';
      a.finder.setReplaceRowVisible(false);
      if (source) a.setMode('source');
      else a.dom.scroller.focus();
    },text,source);
    await wait(80);
  }
  async function search(replace=true,count=1) {
    await key(replace?'H':'F','control');
    if (await call(()=>document.activeElement.id==='replace-input')) await key('Tab','shift');
    await key('A','control');
    await sendChars('轻舟');
    for(let i=0;i<40&&!await call(n=>__app.finder.matches.length===n && __app.finder.done,count);i++) await wait(25);
    await wait(90);
  }
  const inspect = () => call(() => {
    const a=__app,d=a.dom,bar=d.findbar.getBoundingClientRect();
    const source=a.sourcePane?.active;
    const view=(source?a.sourcePane.root:d.scroller).getBoundingClientRect();
    const ranges=source?document.querySelectorAll('.source-current'):CSS.highlights.get('mf-find-active')||[];
    const rects=Array.from(ranges).flatMap(range=>Array.from(range.getClientRects())).filter(r=>r.width&&r.height);
    const visible=rects.length>0 && rects.every(r=>{
      const front=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return r.top>=view.top-1 && r.bottom<=view.bottom+1 && r.left>=view.left-1 && r.right<=view.right+1 &&
        (r.bottom<=bar.top||r.top>=bar.bottom||r.right<=bar.left||r.left>=bar.right) &&
        front && !front.closest('#findbar,#outline');
    });
    const controls=Array.from(d.findbar.querySelectorAll('button,input')).every(el=>{
      const r=el.getBoundingClientRect();
      return !r.width || (r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight);
    });
    const q=d.findInput.closest('.find-field').getBoundingClientRect(),r=d.replaceInput.getBoundingClientRect();
    const aligned=!r.width || Math.abs(q.top-r.top)<1 || Math.abs(q.left-r.left)<1 && Math.abs(q.right-r.right)<1;
    return {width:innerWidth,height:innerHeight,bar:[bar.top,bar.bottom],aligned,input:d.findInput.clientWidth,hit:rects.map(r=>[r.x,r.y,r.width,r.height]),
      count:d.findCount.textContent,visible,controls,focus:document.activeElement.id};
  });
  const snapshot = () => call(() => {
    const a=__app, edit=a.editor.hasUncommittedChanges()?a.editor.snapshotEdit():null;
    return {text:a.doc.serializeDraft(edit),input:a.dom.replaceInput.value,focus:document.activeElement.id,dirty:a.dirty};
  });
  try {
    web.setZoomFactor(1);
    await open(note);
    await search(false);
    const single=await inspect();
    rec('Ctrl+F at the first heading leaves the entire current match visible',single.visible&&single.controls,single);
    await key('Escape');
    await search();
    await key('Tab'); await sendChars('小舟');
    const mode=()=>call(()=>{
      const {findInput,replaceInput,btnFind,btnReplace,btnFindExpand}=__app.dom;
      return {focus:document.activeElement.id,q:findInput.value,r:replaceInput.value,
        expanded:btnFindExpand.ariaExpanded,find:btnFind.ariaPressed,replace:btnReplace.ariaPressed};
    });
    const matches=(state,expand)=>state.q==='轻舟'&&state.r==='小舟'&&
      state.focus===(expand?'replace-input':'find-input')&&state.expanded===String(expand)&&
      state.find===String(!expand)&&state.replace===String(expand);
    await call(()=>__app.dom.btnFindExpand.focus());
    await key('Space');
    const collapsed=await mode();
    await call(()=>__app.dom.btnFindExpand.focus());
    await key('Space');
    const expanded=await mode();
    await key('Escape');await key('F','control');
    const again=await mode();
    await key('H','control');
    const both=await mode();
    rec('folding replace and reopening search keep the values, the right field and one toolbar command',
      matches(collapsed,false)&&matches(expanded,true)&&matches(again,false)&&matches(both,true),
      {collapsed,expanded,again,both});
    // Wait out the settings reset toast before the comparison screenshots.
    for (let i=0; i<28 && await call(()=>__app.dom.toast.classList.contains('show')); i++) await wait(100);
    for(const [w,h,z=1] of [[1240,800],[1100,720],[960,650],[901,600],[900,600],[740,480],[800,600,1.25],[740,630,1.5],[740,600,2]]) {
      web.setZoomFactor(z);
      win.setContentSize(w,h);
      await wait(165);
      const s=await inspect();
      rec('Ctrl+H shows both heading characters and all controls at '+w+' / '+z,
        s.visible&&s.controls&&s.count==='1 / 1'&&s.input>=90&&s.aligned&&(s.bar[1]-s.bar[0]<=84),s);
      if (w===960||z===1.5) await shot(z===1?'search-heading':'search-narrow');
    }
    await key('Escape');
    web.setZoomFactor(1);
    win.setContentSize(960,650);
    await wait(180);
    for (const exit of [false,true]) {
      await open(note);
      await search();
      await key('Tab'); await sendChars('小舟'); await key('Enter'); await wait(90);
      if (exit) await key('Escape');
      await sendChars('中');
      const after=await snapshot();
      if (!exit) await key('Escape');
      await key('Z','control');
      const undo=await snapshot();
      rec('replace once, '+(exit?'Esc returns to reading':'stay in replacement field')+', type 中, undo',
        after.text===note.replace('轻舟','小舟') && after.input===(exit?'小舟':'小舟中') &&
        after.focus===(exit?'scroller':'replace-input') && undo.text===note && !undo.dirty,{after,undo});
    }
    await open(note);
    await search();
    await key('Tab'); await sendChars('小舟'); await key('Enter'); await key('Escape');
    await call(()=>__app.editor.enter(0,{placeCaret(view) {
      if (!__app.editor.selectText(view,'小舟')) throw Error('replacement not found');
      getSelection().collapseToStart();
    }}));
    await sendChars('中');
    const resumed=await snapshot();
    rec('explicitly placing the caret before 小舟 inserts 中 at that boundary',
      resumed.text===note.replace('轻舟','中小舟'),resumed);
    for(const source of [false,true]){
      await open(note,source);
      await search();await key('Tab');await sendChars('小舟');
      await call(()=>__app.dom.btnReplaceOne.focus());
      await key('Space');await wait(200);await sendChars('中');
      const end=await snapshot();
      await key('Escape');await key('Z','control');
      rec('keyboard replacement of the last '+(source?'source':'live')+' match returns to the field before 中',
        end.text===note.replace('轻舟','小舟')&&end.focus==='replace-input'&&end.input==='小舟中'&&
        (await snapshot()).text===note,end);
    }
    const body='江面像纸一样平。\n\n'.repeat(200);
    for (const source of [false,true]) {
      win.setContentSize(1180,790);
      await wait(120);
      await open(body+'轻舟靠岸。\n\n'+body,source);
      await call(()=>__app.toggleOutline());
      await search();
      win.setContentSize(740,480);
      await wait(240);
      const small=await inspect();
      rec('shrinking the window keeps the current '+(source?'source':'live')+' hit clear of the narrow sidebar',
        small.visible&&small.focus==='find-input',small);
      await key('Escape');
    }
    win.setContentSize(960,650);
    await wait(140);
    await open(note);
    await search();
    const obscured=[];
    for(const theme of ['dark','sepia','paper','terminal','newsprint','pastel','nord','ink','light']){
      await call(t=>__app.setTheme(t),theme);
      await wait(90);
      const s=await inspect();
      if(!s.visible || !s.controls) obscured.push({theme,s});
    }
    rec('theme changes keep the heading readable and original text intact',
      !obscured.length && (await snapshot()).text===note,obscured);
    await key('Escape');
    for (const [name,text,source] of [['middle',body+title+'\n\n'+body],['end',body+title],
      ['table','| 船名 | 方向 |\n| --- | --- |\n| 轻舟 | 南 |'],
      ['wide code','~~~\n'+'江'.repeat(180)+'轻舟\n~~~'],['source',note,true]]) {
      await open(text,source);
      await search();
      const s=await inspect();
      await key('Escape');
      rec('find panel clears '+name+' match without editing',
        s.visible&&s.controls&&await call(raw=>!__app.dirty && __app.doc.serialize()===raw,text),s);
    }
    const debug=web.debugger,disconnect=require('./debug-session')(debug);
    const contrast=on=>debug.sendCommand('Emulation.setEmulatedMedia',{
      features:on?[{name:'forced-colors',value:'active'}]:[]
    });
    const sameLine='岸边的轻舟，水中的轻舟，画里的轻舟。';
    const guide=()=>call(()=>{
      const d=__app.dom, line=d.findGuide, focus=getComputedStyle(document.activeElement);
      const r=__app.finder.activeTarget?.range?.getClientRects()[0], g=line.getBoundingClientRect();
      return {at:__app.finder.matchPos,hidden:line.hidden,
        separate:!d.content.contains(line)&&line.getAttribute('aria-hidden')==='true'&&getComputedStyle(line).pointerEvents==='none',
        focused:document.activeElement===d.findInput&&focus.outlineStyle==='solid'&&focus.outlineWidth==='2px',
        aligned:!!r&&g.height>=3&&Math.abs(r.left-g.left)<1&&Math.abs(r.right-g.right)<1&&
          g.top>=r.bottom&&g.top<r.bottom+3};
    });
    try {
      await open(sameLine);
      await search(true,3);
      const plain=await guide();
      await contrast(true);await wait(90);
      const first=await guide();
      await key('Enter');await wait(100);
      const next=await guide();
      await key('Enter','shift');await wait(100);
      const back=await guide();
      rec('in forced colours the guide follows only the current match in either direction',
        plain.hidden&&first.at===0&&next.at===1&&back.at===0&&[first,next,back].every(s=>s.focused&&s.aligned&&s.separate),
        {plain,first,next,back});
      win.setContentSize(740,480);await wait(180);
      const small=await guide();
      await contrast(false);await wait(90);
      const normal=await guide();
      await contrast(true);await wait(90);
      rec('resizing or changing the colour preference keeps the guide attached only when needed',
        small.aligned&&normal.hidden&&(await guide()).aligned,{small,normal});
      await key('Escape');
      rec('leaving find removes the guide and preserves the manuscript',
        (await guide()).hidden&&(await snapshot()).text===sameLine);
      await open('~~~\n'+'江'.repeat(180)+'轻舟\n~~~');
      await search();
      const right=await guide();
      await call(()=>document.querySelector('.mf-pre').scrollLeft=0);
      await wait(120);
      const left=await guide();
      rec('a match scrolled out of a wide code block leaves no floating line',right.aligned&&left.hidden,{right,left});
      await open(sameLine,true);
      await search(true,3);await key('Enter');await wait(100);
      const source=await call(()=>{
        const current=document.querySelector('.source-current'),hit=document.querySelector('.source-hit');
        return {active:current?.textContent,outline:current&&getComputedStyle(current).outlineStyle,
          others:document.querySelectorAll('.source-hit').length,decoration:hit&&getComputedStyle(hit).textDecorationLine};
      });
      rec('forced-colour source search separates the current word from the remaining hits',
        source.active==='轻舟'&&source.outline==='solid'&&source.others===2&&source.decoration==='underline'&&
        (await guide()).hidden&&(await snapshot()).text===sameLine,source);
    } finally {await contrast(false);disconnect()}

    const family='👨‍👩‍👧‍👦',sample='> - '+family+'江'.repeat(15)+'轻舟<em>西岸</em>\r\n> - 另一项。';
    const context=()=>call(()=>__app.dom.findContext.textContent);
    await open(sample);await search();
    const phrase=await context();
    rec('spoken search context keeps a whole character and literal tags within the original line',
      phrase.includes(family)&&phrase.includes('当前匹配「轻舟」')&&phrase.includes('<em>西岸</em>')&&
      !phrase.includes('另一项')&&await call(()=>!__app.dom.findContext.childElementCount),phrase);
    await key('A','control');await sendChars('不存在');await wait(250);
    const missing=await context();
    await search(false);await key('Escape');
    const closed=await context();
    await search(false);
    const found=await context();
    await call(async()=>{await __app.openText('另一本书','空页.md',null)});
    rec('a miss, dismissal and document change discard the old spoken line',
      !missing&&!closed&&found===phrase&&!await context(),{missing,closed,found});
    await require('./search-objects')({call,rec,open,key,sendChars,wait,snapshot});
  } finally {
    web.setZoomFactor(zoom);
    win.setContentSize(...size);
    await call(async()=>{
      const a=__app;
      if(a.finder.isOpen())a.finder.close(false);
      a.dom.findInput.value=a.dom.replaceInput.value='';
      a.finder.setReplaceRowVisible(false);
      a.setMode('live');
      await a.openText('','未命名.md',null);
    });
  }
};
