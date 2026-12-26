'use strict';

module.exports=async function({run,rec,sendKey,sendChars,sendMouseClick,sendMouseDrag,wait,shot}){
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const prose='桥上几片树叶慢慢落下来，江心的渔舟却已经走远。';
  const raw=Array.from({length:25},(_,i)=>'第'+(i+1)+'日，'+prose.repeat(4)).join('\n\n');
  for (const top of [10,130]) {
    await call(async(raw,top)=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(raw,'舟中札记.md',null);
      a.virt.scrollToIndex(8,'center');
      e.enter(8,{atStart:true});
      const p=e.activeView().querySelector('p');
      const t=[...p.childNodes].find(n=>n.data?.includes('树叶')),r=document.createRange();
      const at=t.data.indexOf('树叶');
      r.setStart(t,at);r.setEnd(t,at+2);
      a.dom.scroller.scrollTop+=r.getBoundingClientRect().top-a.dom.scroller.getBoundingClientRect().top-top;
    },raw,top);
    await wait(180);
    await call(()=>{
      const e=__app.editor,t=[...e.activeView().querySelector('p').childNodes].find(n=>n.data?.includes('树叶'));
      const at=t.data.indexOf('树叶');getSelection().setBaseAndExtent(t,at+2,t,at);
      e.updateContext();
    });
    await wait(120);
    const position=await call(()=>{
      const a=__app,s=getSelection(),range=s.getRangeAt(0),box=range.getBoundingClientRect();
      const all=document.createRange();all.selectNodeContents(range.startContainer.parentNode);
      const next=[...all.getClientRects()].find(r=>r.top>box.bottom-1);
      const bar=a.dom.floatBar.getBoundingClientRect(),view=a.dom.scroller.getBoundingClientRect();
      const hits=r=>r&&r.top<bar.bottom&&r.bottom>bar.top&&r.right>bar.left&&r.left<bar.right;
      const offsets=r=>r&&[r.top-view.top,r.bottom-view.top].map(Math.round);
      const line=parseFloat(getComputedStyle(range.startContainer.parentNode).lineHeight);
      const gap=Math.max(box.top-bar.bottom,bar.top-box.bottom)-(line-box.height)/2;
      return {shown:!!bar.width,clear:!hits(box),below:bar.top>=box.bottom,gap,clearNext:!hits(next),
        inView:bar.top>=view.top&&bar.bottom<=view.bottom&&bar.left>=view.left&&bar.right<=view.right,
        bar:offsets(bar),selected:offsets(box),next:offsets(next),text:s.toString()};
    });
    if(top===10&&shot)await shot('float-top');
    rec('tools hug the highlight, moving below only at the viewport edge at '+top,
      position.text==='树叶'&&position.shown&&position.inView&&position.clear&&
      position.gap>=3&&position.gap<=5&&(top===10?position.below:!position.below&&position.clearNext),position);
    await sendKey('B',['control']);await sendChars('中');
    const state=()=>call(()=>{
      const a=__app,s=getSelection();
      return {line:a.doc.serializeDraft(a.editor.snapshotEdit()).split('\n\n')[4],
        reverse:!!s.rangeCount&&!s.isCollapsed&&s.anchorOffset>s.focusOffset};
    });
    const typed=await state();
    await sendKey('Z',['control']);await sendKey('Z',['control']);const back=await state();
    rec('inline shortcut and 中 still restore the reverse selection at '+top,
      typed.line===raw.split('\n\n')[4].replace('树叶','**中**')&&back.line===raw.split('\n\n')[4]&&back.reverse,
      {typed,back});
  }

  // A font change may leave extra space on the preceding line. Whether
  // or not it fits, the strip must stay aligned with the selection.
  const last='“今夜是头一班，还是末一班？”我低头核对上月的船期，又去看北岸的水尺。';
  for (const prior of ['傍晚，渡口又添了一盏灯。父亲搬张小凳，背过身去，拿手遮住了本子上方的光。',prose.repeat(6)]) {
    const raw=['# 灯下校船期',prior,last,prose.repeat(4)].join('\r\n\r\n')+'  \n';
    await call(async text=>{
      const a=__app,e=a.editor;
      await a.openText(text,'灯下校船期.md',null);
      e.enter(4,{placeCaret(view){
        e.selectText(view,'末一班');
        const s=getSelection();
        s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
      }});
      e.updateContext();
    },raw);
    await wait(100);
    const position=await call(()=>{
      const a=__app,s=getSelection(),box=s.getRangeAt(0).getBoundingClientRect();
      const bar=a.dom.floatBar.getBoundingClientRect();
      const lines=Array.from(a.dom.content.querySelectorAll('.mf-h,p')).flatMap(el=>{
        const r=document.createRange();
        r.selectNodeContents(el);
        return Array.from(r.getClientRects()).filter(b=>b.width&&b.height);
      });
      const prev=lines.filter(b=>b.bottom<=box.top).at(-1),next=lines.find(b=>b.top>=box.bottom);
      const clear=b=>b&&(bar.bottom<=b.top||bar.top>=b.bottom||bar.left>=b.right||bar.right<=b.left);
      return {shown:!!bar.width,clear:[...lines.filter(b=>b.bottom<=box.top&&b!==prev),box,next].every(clear),
        gap:box.top-bar.bottom,aligned:bar.left<box.right&&bar.right>box.left,
        y:[prev?.top,box.top,next?.top],bar:[bar.x,bar.y,bar.width,bar.height]};
    });
    const read=()=>call(()=>{
      const a=__app,s=getSelection();
      return {raw:a.doc.serializeDraft(a.editor.snapshotEdit()),text:s.toString(),reverse:s.anchorOffset>s.focusOffset};
    });
    await sendChars('中');
    const typed=await read();
    await sendKey('Z',['control']);
    const back=await read();
    rec('dense prose leaves the title, selection and following line clear, then 中 and undo after '+prior.length+' characters',
      position.shown&&position.clear&&position.aligned&&position.gap>=4&&position.gap<=9&&
      typed.raw===raw.replace('末一班','中')&&back.raw===raw&&
      back.text==='末一班'&&back.reverse,{position,typed:typed.raw.split('\r\n\r\n')[2],restored:back.text,reverse:back.reverse});
  }

  // A full penultimate line and a short wrapped tail share the same <p>.
  // Checking the paragraph box alone cannot find the slot to the right.
  const trial=async(prior,body,word)=>{
    const raw=prior+'\r\n\r\n'+body+'\n';
    await call(async(raw,word)=>{
      const a=__app,e=a.editor;
      await a.openText(raw,'江岸.md',null);
      e.enter(2,{placeCaret:v=>e.selectText(v,word)});
      e.updateContext();
    },raw,word);
    await wait(120);
    return call(()=>{
      const a=__app,bar=a.dom.floatBar.getBoundingClientRect(),s=getSelection().getRangeAt(0).getBoundingClientRect();
      const lines=document.createRange();lines.selectNodeContents(a.dom.content.querySelector('p'));
      const parts=[...lines.getClientRects()],tail=parts.at(-1);
      return {width:bar.width,gap:s.top-bar.bottom,right:bar.left-s.right,rows:parts.length,
        tailGap:bar.left-tail.right,above:bar.bottom<=s.top,beside:bar.bottom>s.top&&bar.top<s.bottom,
        clear:parts.every(r=>r.bottom<=bar.top||r.top>=bar.bottom||r.right<=bar.left||r.left>=bar.right),
        raw:a.doc.serializeDraft(a.editor.snapshotEdit())};
    });
  };
  const prior=prose.repeat(2)+'灯亮了。';
  const first='岸边还停着一叶轻舟。'+prose.repeat(3);
  const tail=await trial(prior,first,'轻舟');
  rec('tools slide into the short wrapped tail without jumping up to the full line',
    tail.rows>=2&&tail.width&&tail.above&&tail.clear&&tail.tailGap>=5&&tail.tailGap<=8&&
    tail.gap>=4&&tail.gap<=9&&tail.raw===prior+'\r\n\r\n'+first+'\n',tail);
  const side=await trial(prose.repeat(4),'只有一叶轻舟','轻舟');
  rec('a selection at the end of a short line uses the empty space beside it',
    side.width&&side.beside&&side.right>=5&&side.right<=7&&side.clear,side);
  const punctuated=await trial(prose.repeat(4),'渡口的轻舟。','轻舟');
  const target=()=>call(()=>{
    const a=__app,bar=a.dom.floatBar,btn=bar.querySelector('[data-act=bold]').getBoundingClientRect();
    const text=document.createRange();text.selectNodeContents(a.editor.activeView().querySelector('p'));
    return {x:Math.round(btn.left+btn.width/2),y:Math.round(btn.top+btn.height/2),
      gap:bar.getBoundingClientRect().left-text.getBoundingClientRect().right,
      raw:a.doc.serializeDraft(a.editor.snapshotEdit())};
  });
  const old=await target();
  await sendMouseClick(old.x,old.y);
  const bold=await target();
  await sendKey('Z',['control']);
  const reset=await target();
  rec('revealing ** before a full stop moves the strip only by the added ink, then undo returns it',
    punctuated.beside&&bold.y===old.y&&bold.x>old.x&&bold.x-old.x<50&&
    Math.abs(bold.gap-old.gap)<1&&bold.raw===old.raw.replace('轻舟','**轻舟**')&&
    reset.raw===old.raw&&reset.x===old.x&&reset.y===old.y,{old,bold,reset});

  const note = '# 水边的刻度\r\n\r\n傍晚到北岸，渡船还没有回来。码头上只拴着一叶轻舟，绳结松松地搁在第三层石阶上。\r\n\r\n外公让我找一道铅笔线。我摸着石栏向下找，才发现线就在手下。\n';
  await call(async text => {
    const a=__app;
    await a.openText(text,'水边的刻度.md',null);
    a.editor.enter(2,{placeCaret(view) {
      a.editor.selectText(view,'轻舟');
      const s=getSelection();
      s.setBaseAndExtent(s.focusNode,s.focusOffset,s.anchorNode,s.anchorOffset);
    }});
    a.editor.updateContext();
  },note);
  await wait(150);
  const inspect = () => call(() => {
    const a=__app,s=getSelection();
    const bar=a.dom.floatBar.getBoundingClientRect();
    const btn=a.dom.floatBar.querySelector('[data-act=bold]').getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(a.dom.content.querySelector('.mf-h'));
    const title=range.getBoundingClientRect(),selected=s.getRangeAt(0).getBoundingClientRect();
    const gap=selected.top-bar.bottom;
    return {text:s.toString(),reverse:s.anchorOffset>s.focusOffset,top:bar.top,left:bar.left,
      gap,near:bar.width>0&&gap>=4&&gap<=8,clear:bar.left>title.right||bar.top>title.bottom,
      x:Math.round(btn.left+btn.width/2),y:Math.round(btn.top+btn.height/2),
      raw:a.doc.serializeDraft(a.editor.snapshotEdit())};
  });
  const before=await inspect();
  rec('a short heading leaves a close slot above 轻舟 without hiding the next paragraph',
    before.near&&before.clear&&before.text==='轻舟'&&before.reverse&&before.raw===note,before);
  if (before.x && before.y) {
    await sendMouseClick(before.x,before.y);
    const after=await inspect();
    rec('revealing ** keeps the next target in place even across a transient render',
      after.near&&after.clear&&after.raw===note.replace('轻舟','**轻舟**')&&after.reverse&&
      after.left===before.left&&after.top===before.top,{before,after});
    await sendChars('中');
    const typed=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
    await sendKey('Z',['control']);await sendKey('Z',['control']);
    const restored=await inspect();
    await sendKey('Shift');
    const clear=await call(()=>!__app.dom.floatBar.offsetWidth&&getSelection().toString()==='轻舟');
    rec('immediate 中, two undos and Shift preserve the mixed line endings and reverse selection',
      typed===note.replace('轻舟','**中**')&&restored.raw===note&&restored.reverse&&clear,{typed,restored,clear});
    // A selectionchange left by undo can still have a frame queued when
    // Shift dismisses the bar. A new selection must remain free to show it.
    const frame=await call(async()=>{
      const a=__app,e=a.editor;
      e.scheduleContext();
      await new Promise(r=>requestAnimationFrame(r));
      const hidden=!a.dom.floatBar.offsetWidth&&getSelection().toString()==='轻舟';
      e.selectText(e.activeView(),'轻');
      e.updateContext();
      return {hidden,shown:a.dom.floatBar.offsetWidth>0,text:getSelection().toString()};
    });
    rec('a pending frame respects Shift until the selection changes',
      frame.hidden&&frame.shown&&frame.text==='轻',frame);
  }

  // Reproduce the two-line drag from the release essay on the newsprint
  // theme. Measure against the highlighted first line, not the glyph box.
  const essay='Timaeus 有一个很具体的志向。把电脑断开网络，在一台没有安装其他 Markdown 软件的 Windows 电脑上，解压一份完整的 Timaeus。用它读书、做批注、写文章、校对、交稿。一个人完成这些事，只需熟悉这一款软件。日后他想换工具，带上自己的 `.md` 文件和随稿的图片就可以了。\r\n\r\n'+
    '**这一轮，读书和落笔各前进了一步。** 长书可以沿原句返回，长注能在原处读完。工具更靠近正在写的字，表格不再给浮条让位。十四种纸面随程序交付。'+
    '编辑器里，越来越多的操作共用原稿范围、选区和一次提交。撰写这份文档时又找到了三处会改错位置、指错对象或多改一行的情形。下一轮应先把这三处做好。\n';
  const saved=await call(()=>{
    const a=__app,{theme,fontSize,lineWidth}=a.settings;
    return {theme,fontSize,lineWidth,outline:!a.dom.outline.classList.contains('hidden')};
  });
  const layout=opts=>call(({outline,...style})=>{
    const a=__app;
    if (a.dom.outline.classList.contains('hidden')===outline) a.toggleOutline();
    Object.assign(a.settings,style);a.applyTheme(style.theme);a.applySettings();a.virt.invalidateAll();
  },opts);
  try {
    await layout({theme:'newsprint',fontSize:27,lineWidth:850,outline:false});
    await call(text=>__app.openText(text,'优化总结.md',null),essay);
    await wait(160);
    const points=(end,start)=>call((end,start)=>{
      const p=__app.dom.content.querySelectorAll('p')[1];
      const xy=(word,end)=>{
        const t=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
        while(t.nextNode()){
          const n=t.currentNode,i=n.data.indexOf(word);
          if(i<0)continue;
          const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+word.length);
          const b=r.getBoundingClientRect();
          return [Math.round(end?b.right-1:b.left+1),Math.round(b.y+b.height/2)];
        }
      };
      return [...xy(end,true),...xy(start,false)];
    },end,start);
    await sendMouseDrag(...await points('表格','进了'),true);await wait(120);
    const inspectEssay=()=>call(()=>{
      const a=__app,s=getSelection(),r=s.getRangeAt(0),b=a.dom.floatBar.getBoundingClientRect();
      const [prev,p]=a.dom.content.querySelectorAll('p'),before=document.createRange();
      before.selectNodeContents(prev);
      const gap=p.getBoundingClientRect().top-b.bottom;
      return {text:s.toString(),reverse:s.focusNode===r.startContainer&&s.focusOffset===r.startOffset,
        gap,width:b.width,wrapped:r.getBoundingClientRect().height>parseFloat(getComputedStyle(p).lineHeight),
        clear:[...before.getClientRects()].every(l=>l.bottom<=b.top||l.right<=b.left||l.left>=b.right||l.top>=b.bottom),
        raw:a.doc.serializeDraft(a.editor.snapshotEdit())};
    });
    const before=await inspectEssay();
    rec('newsprint reverse drag across bold and a wrap leaves the preceding .md line visible',
      before.width&&before.reverse&&before.wrapped&&before.gap>=3&&before.gap<=5&&before.clear&&
      before.text.startsWith('进了')&&before.text.endsWith('表格')&&before.raw===essay,before);
    if(shot)await shot('float-newsprint');
    await sendChars('中');
    const typed=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
    await sendKey('Z',['control']);
    const undo=await inspectEssay();
    rec('typing 中 after the drag and undo restores the wrapped range and unchanged manuscript',
      typed===essay.replace(/进了一步。.*?表格/,'中**')&&undo.raw===essay&&undo.reverse&&
      undo.text===before.text&&undo.gap===before.gap,{typed,undo});

    // With ** visible, folding it on mousedown moves the text under the
    // pointer by two characters before the user has finished selecting.
    await sendKey('Right');
    await layout({theme:'light',fontSize:16,lineWidth:740,outline:false});
    await wait(160);
    const phrase='长书可以沿原句返回';
    for(const reverse of [true,false]){
      const [x,y]=await points('落笔','读书');
      await sendMouseClick(x,y);
      const markers=()=>call(()=>__app.dom.content.querySelectorAll('p .mf-delimiter').length);
      const shown=await markers();
      const [x2,y2,x1,y1]=await points('返回','长书');
      if(reverse)await sendMouseDrag(x2,y2,x1,y1);
      else await sendMouseDrag(x1,y1,x2,y2);
      await wait(90);
      const picked=await inspectEssay(),hidden=await markers();
      await sendChars('中');
      const changed=await call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
      await sendKey('Z',['control']);
      const restored=await inspectEssay();
      rec('drag after exposed ** keeps the whole phrase, close tools, 中 and undo, reverse='+reverse,
        shown===2&&hidden===0&&picked.text===phrase&&picked.reverse===reverse&&picked.raw===essay&&
        picked.width&&picked.gap>=3&&picked.gap<=5&&changed===essay.replace(phrase,'中')&&
        restored.text===phrase&&restored.reverse===reverse&&restored.raw===essay&&restored.gap===picked.gap,
        {shown,hidden,picked:picked.text,reverse:picked.reverse,gap:picked.gap,changed,undo:restored.text});
    }
  } finally {
    await layout(saved);
  }
};
