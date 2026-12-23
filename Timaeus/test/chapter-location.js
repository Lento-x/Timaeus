'use strict';

module.exports = async function({run,rec,sendKey,wait,win,shot}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const size=win.getContentSize(), web=win.webContents, zoom=web.getZoomFactor();
  const shared='那天在桥边等船的人与迟来的春天　江上旧事第三次校订';
  const names=['（上篇）','（下篇）'].map(s=>shared+s);
  // The outline collapses whitespace for display. The manuscript keeps
  // the ideographic spaces and CRLF even after navigation and undo.
  const label=s=>s.replace(/\s+/g,' ');
  const last='第四十五回　三江口曹操折兵　群英會蔣幹中計';
  const body='江面像纸一样平。船行到水中央，桥的影子慢慢地折了起来。';
  const raw=['# 沿江笔记',...names.flatMap((s,i)=>['## '+s,body.repeat(5+i)]),
    ...Array.from({length:1200},(_,i)=>'## 第'+i+'节\n\n'+body),'## '+last,...Array(20).fill(body)].join('\r\n\r\n')+'\r\n';
  const position=()=>call(()=>{
    const a=__app,b=a.dom.stScroll,p=document.querySelector('#pop-chapter');
    return {chapter:document.querySelector('#st-chapter')?.textContent,progress:b.textContent,
      meter:a.dom.stProgress.style.getPropertyValue('--progress'),
      full:p?.textContent,visible:b.getBoundingClientRect().width,buttons:a._outlineView.buttons.size,
      active:a._activeOutlineBtn?.textContent,hidden:a.dom.outline.classList.contains('hidden')};
  });
  try {
    web.setZoomFactor(1);win.setContentSize(1120,700);await wait(180);
    await call(async raw=>{const a=__app;a.setMode('live');await a.openDoc({name:'春江.md',text:raw})},raw);
    await sendKey('1',['control','shift']);
    await web.insertText('江上旧事');
    await wait(120);await sendKey('Down');await sendKey('Down');await wait(160);
    const labels=await call(()=>{
      const rows=[...document.querySelectorAll('.ol-item')];
      const preview=document.querySelector('#outline-caption');
      const pitch=rows[1]?.parentElement.offsetTop-rows[0]?.parentElement.offsetTop;
      return {pitch,values:rows.map(b=>{const tail=b.lastElementChild;
          return {title:b.title,full:b.textContent,height:b.offsetHeight,tail:tail?.textContent,
            visible:!!tail&&tail.offsetWidth>30&&tail.scrollWidth<=tail.clientWidth+1}}),
        current:document.activeElement.textContent,caption:preview?.innerText,shown:preview?.offsetHeight>0};
    });
    await shot('chapter-labels');
    rec('same-prefix headings expose distinct endings and the focused full title at fixed row height',
      labels.values.length===2&&labels.values.every((e,i)=>e.full===label(names[i])&&e.title===label(names[i])&&e.visible&&
        e.tail.endsWith(names[i].slice(-4))&&e.height>=24&&e.height===labels.pitch)&&labels.current===label(names[1])&&labels.caption===label(names[1])&&labels.shown,labels);
    await sendKey('Escape');
    await call(()=>{
      const a=__app;
      a.dom.outlineFilter.value='';
      a.dom.outlineFilter.dispatchEvent(new Event('input'));
      a._outlineView.focusRow(0);
    });
    await sendKey('End');await wait(160);
    const end=await call(()=>{
      const a=__app,b=document.activeElement,r=b.getBoundingClientRect(),list=a.dom.outlineList.getBoundingClientRect();
      return {text:b.title,inView:r.top>=list.top-1 && r.bottom<=list.bottom+1,
        caption:document.getElementById('outline-caption')?.textContent,count:a._outlineView.buttons.size};
    });
    rec('End mounts a distant full title and leaves its focused row visible',end.text===label(last)&&
      end.inView&&end.caption===label(last)&&end.count<80,end);
    await call(()=>{
      const a=__app;
      a.focusReader();
      a.virt.scrollToIndex(a.outline.at(-1).idx,'start');
    });
    await wait(250);
    const visible=await position();
    rec('the current chapter follows the same visible line as the virtual outline, with approximate progress',
      visible.chapter===label(last)&&visible.active===label(last)&&visible.buttons<80&&visible.meter&&visible.progress.includes('约 '+visible.meter),visible);
    const landing=await call(()=>{
      const a=__app,idx=a.outline.at(-1).idx,top=a.dom.scroller.getBoundingClientRect().top;
      const previous=a.virt.getMountedElement(idx-2).querySelector('.mf-p');
      const r=document.createRange();r.selectNodeContents(previous);
      return {previous:r.getBoundingClientRect().bottom-top,
        title:a.virt.getMountedElement(idx).querySelector('.mf-h').getBoundingClientRect().top-top};
    });
    rec('heading jumps keep their own top margin without a clipped line from the previous section',
      landing.previous<1&&landing.title>=12&&landing.title<=40,landing);
    await shot('chapter-reading');
    await call(()=>{
      const a=__app;a.toggleOutline();
      a.virt.scrollToIndex(a.outline[2].idx,'start');
      document.getElementById('st-info').click();
    });
    await wait(240);
    const hidden=await position();
    rec('hidden outline remains virtual while details follow the actual sentence',
      hidden.hidden&&hidden.full===label(names[1])&&hidden.chapter===label(names[1])&&hidden.buttons<80,hidden);
    await sendKey('Escape');
    await call(()=>__app.applyEdit(__app.outline[2].idx,'## 新章\r\n'));
    await wait(145);
    const next=await position();
    rec('renaming the current chapter updates the reading label even when the sidebar is closed',next.chapter==='新章',next);
    await call(()=>__app.undo());
    await wait(155);
    rec('undo restores full chapter text and the CRLF manuscript',await call((raw,name)=>
      __app.doc.serialize()===raw&&!__app.dirty&&document.querySelector('#st-chapter')?.textContent===name,raw,label(names[1])));
    await call(async()=>{await __app.openDoc({name:'短札.md',text:'一叶轻舟。'})});
    await wait(150);
    const short=await position();
    rec('a short note does not inherit a previous chapter',!short.chapter&&short.hidden&&!short.meter&&short.progress.includes('一页'),short);
  } finally {
    await call(()=>__app.closeMenus());
    web.setZoomFactor(zoom);win.setContentSize(...size);await wait(170);
  }
};
