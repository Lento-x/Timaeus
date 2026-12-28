'use strict';

// The three identical note IDs are far enough apart to unmount one another.
// Return to the exact sentence that was being read, even after a correction.
module.exports = async function ({call,open,wait,sendKey,sendChars,sendMouseClick,rec}) {
  const gap='还要往下走一级石阶。\r\n\r\n'.repeat(185);
  const text='第一处[^水尺]。\r\n\r\n'+gap+'> 第二处[^水尺]。\r\n\r\n'+gap+'第三处[^水尺]。\r\n\r\n'+gap+
    '~~~md\r\n[^水尺]: 示例。\r\n~~~\r\n\r\n  [^水尺]:\t 北岸木尺。\r\n\r\n    * 以石阶为准。\r\n';
  const here=()=>call(()=>{
    const a=__app,mark=a.dom.content.querySelector('.mf-quote .mf-fnref a');
    const tip=document.getElementById('note-peek');
    const r=mark?.getBoundingClientRect(),s=a.dom.scroller.getBoundingClientRect();
    return {seen:!!r&&r.top>=s.top&&r.bottom<=s.bottom,y:r?.top-s.top,
      point:r&&[Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)],
      tip:tip.classList.contains('show')&&tip.querySelector('.note-head').textContent,
      trail:a._trail.length,editing:a.editor.editing};
  });
  await open(text);
  await call(()=>{
    const a=__app;
    a.virt.scrollToIndex(a.blocks.findIndex(b=>b.type==='quote'),'center');
  });
  await wait(130);
  const focus=async()=>{
    await call(()=>__app.dom.content.querySelector('.mf-quote .mf-fnref a')?.focus({preventScroll:true}));
    for(let i=0;i<25;i++){
      await wait(40);
      const s=await here();
      if(s.tip)return s;
    }
    return here();
  };
  const before=await focus();
  rec('three references share a preview at the second sentence without acquiring a draft',
    before.seen && before.tip==='北岸木尺。' && !before.trail && before.editing<0 &&
    await call(text=>__app.readDraft()===text && !__app.dirty,text),before);
  if (!before.point) return;
  await sendMouseClick(...before.point,['control']);
  await wait(150);
  const arrived=await call(()=>{
    const a=__app,b=a.dom.content.querySelector('.mf-fn-body p');
    if (!b || b.textContent!=='北岸木尺。' || a._trail.length!==1) return false;
    a.editor.enter(a.blocks.findIndex(b=>b.footnoteId==='水尺'));
    getSelection().collapse(a.editor.activeView().querySelector('.mf-fn-body p').firstChild,2);
    return true;
  });
  rec('Ctrl-click on the second occurrence reaches the definition beyond the fenced example',arrived);
  if(!arrived)return;
  await sendChars('新');
  const changed=text.replace('北岸木尺','北岸新木尺');
  const draft=await call(async changed=>{
    const a=__app,version=a.editor.editVersion(),lead=(await a.noteSummary('水尺',()=>true)).lead;
    return a.readDraft()===changed && lead.textContent==='北岸新木尺。' && a.editor.isCurrentEdit(version);
  },changed);
  await sendKey('Left',['alt']);
  await wait(180);
  const after=await focus();
  rec('a corrected draft takes precedence and Alt+Left restores the second reference with only that one edit',
    draft && after.seen && Math.abs(after.y-before.y)<=2 && !after.trail && after.editing<0 &&
    after.tip==='北岸新木尺。' && await call(changed=>__app.readDraft()===changed,changed),{draft,before,after});

  const replay=await call(async text=>{
    const a=__app;
    a.hideReadingTip();
    await a.undo();
    const lead=(await a.noteSummary('水尺',()=>true)).lead;
    return a.readDraft()===text && lead.textContent==='北岸木尺。';
  },text);
  rec('one undo restores the old definition, tab, indentation and CRLF without changing the references',replay);

  const raw='旧注[^旧]，新注[^新]。\n\n[^旧]: 首句。'+'水面。'.repeat(5700)+'\n\n[^新]: 后一条。\n';
  await open(raw);
  const renamed=await call(async raw=>{
    const a=__app,e=a.editor;
    e.enter(a.blocks.findIndex(b=>b.footnoteId==='旧'));
    const label=e.activeView().querySelector('.mf-fn-label');
    e.replaceFootnoteHead({label,from:2,to:3},'新');
    const version=e.editVersion();
    const hint=await a.noteSummary('新',()=>true);
    const tip=hint.lead.textContent??hint.lead;
    await a.readNote('新');
    const first=a.dom.noteReader.querySelector('.note-text').textContent.slice(0,3);
    a.closePanel(a.dom.noteReader);
    const same=e.isCurrentEdit(version) && a.readDraft()===raw.replace('[^旧]:','[^新]:');
    e.commit(true);
    return {tip:tip.slice(0,30),more:hint.more,first,same};
  },raw);
  rec('a newly renamed long draft never borrows the text of a later duplicate',
    renamed.more && !renamed.tip.includes('后一条') && renamed.first==='首句。' && renamed.same,renamed);

  const replacement='换到南岸[^水尺]。\n\n[^水尺]: 南岸木尺。\n';
  const fresh=await call(async text=>{
    const a=__app;
    await a.openText(text,'南岸.md',null);
    const lead=(await a.noteSummary('水尺',()=>true)).lead;
    const peek=document.querySelector('#note-peek .note-head'),body=a.dom.noteReader.querySelector('.note-text');
    return {present:lead.textContent,tipEmpty:!peek.hasChildNodes(),pageEmpty:!body.hasChildNodes(),
      same:a.readDraft()===text,trail:a._trail.length};
  },replacement);
  rec('a new manuscript with the same key releases both old previews and reads its own definition',
    fresh.present==='南岸木尺。' && fresh.tipEmpty && fresh.pageEmpty && fresh.same && !fresh.trail,fresh);
  const syntax=await call(async text=>{
    const a=__app,footnotes=a.settings.footnotes;
    const active=()=>!!a.dom.content.querySelector('.mf-fnref a');
    const change=value=>a.changeSyntax(()=>{a.settings.footnotes=value;});
    const released=()=>!a._panel && !a.dom.noteReader.querySelector('.note-text').hasChildNodes();
    try {
      // A settings change from another window can arrive while reading.
      await a.readNote('水尺');
      const initial=a.dom.noteReader.querySelector('.note-text').textContent;
      change(false);
      const off=initial==='南岸木尺。' && !active() && !await a.locateNote('水尺',()=>true) && released();
      change(true);
      const pending=a.readNote('水尺');
      change(false);
      await pending;
      const cancelled=released() && a.readDraft()===text;
      change(true);
      const on=active() && (await a.noteSummary('水尺',()=>true)).lead.textContent==='南岸木尺。';
      return {off,on,cancelled,same:a.readDraft()===text && !a.dirty && !a.undoStack.length};
    } finally {
      a.closePanel(a.dom.noteReader);
      if (a.settings.footnotes!==footnotes) change(footnotes);
    }
  },replacement);
  rec('turning footnotes off releases open and pending readings without touching the manuscript',
    syntax.off && syntax.cancelled && syntax.on && syntax.same,syntax);

  // A short preview must not turn a comment cut in the middle into prose.
  // The expanded reader also needs this protection when it splits long runs.
  for (const [size,prefix] of [[2100,''],[65536,'> - '],[1048576,'']]) {
    const read=await call(async (size,prefix)=>{
      const a=__app, raw='再看[^渡]。\n\n'+'过桥。\n\n'.repeat(200)+prefix+
        '[^渡]: 首句。'+(size>1000000?'\n\n    第二段。':'')+
        '<!-- 私注'+'密'.repeat(size)+' -->'+(size>1000000?'\n\n    ':'')+'尾句。\x60<!-- 示例 -->\x60';
      await a.openText(raw,'长注.md',null);
      const hint=await a.noteSummary('渡',()=>true);
      await a.readNote('渡');
      const body=a.dom.noteReader.querySelector('.note-text');
      const text=body.textContent.slice(0,100);
      a.closePanel(a.dom.noteReader);
      return {lead:(hint.lead.textContent??hint.lead).slice(0,100),more:hint.more,text,
        released:!body.hasChildNodes(),same:a.readDraft()===raw && !a.dirty};
    },size,prefix);
    rec('a long comment never becomes footnote prose, length '+size,
      read.same && read.more && read.released && !/私注|密/.test(read.lead+read.text) &&
      (prefix ? read.lead==='展开时读取脚注正文。' : read.lead==='首句。') &&
      (size>1000000 ? /^首句。.*Ctrl.*尾句。<!-- 示例 -->$/.test(read.text) :
        read.text==='首句。尾句。<!-- 示例 -->'),read);
  }

  const pictures=await call(async ()=>{
    const a=__app,raw='看图[^图]。\n\n'+'过桥。\n\n'.repeat(200)+
      '[^图]: \x60<!-- 示例 -->\x60首句。![远景](data:image/png;base64,AAAA)'+
      '![近景](data:image/png;base64,'+'A'.repeat(3000)+')尾句。';
    await a.openText(raw,'图说.md',null);
    const hint=await a.noteSummary('图',()=>true);
    await a.readNote('图');
    const body=a.dom.noteReader.querySelector('.note-text');
    const text=body.textContent.slice(0,60);
    a.closePanel(a.dom.noteReader);
    return {lead:hint.lead.textContent?.slice(0,60),more:hint.more,text,
      same:a.readDraft()===raw && !a.dirty && !body.hasChildNodes()};
  });
  rec('a cut image leaves the earlier alt and code intact and expands into its own alt',
    pictures.same && pictures.more && pictures.lead==='<!-- 示例 -->首句。远景' &&
    pictures.text==='<!-- 示例 -->首句。远景近景尾句。',pictures);
};
