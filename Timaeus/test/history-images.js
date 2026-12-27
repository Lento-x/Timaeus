'use strict';

// A shortened data address belongs to the display. Check the entire
// manuscript after a native edit, a partial selection and a deliberate paste.
module.exports=async function({run,rec,sendChars,sendKey}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const prefix='data:image/png;base64,',url=prefix+'A'.repeat(48)+'B'.repeat(92);
  const shown=url.slice(0,32)+'…', changed=url.replace('AAA','CAA');
  const md=u=>'甲![渡口](<'+u+'> "潮位")乙。  \r\n\r\n尾声。\n';
  const tag=(u,n='24')=>'甲<img alt="'+shown+'" src="'+u+'" width="'+n+'">乙。\r\n';
  const open=async(raw,html)=>{
    const a=__app,e=a.editor;
    await a.setMode('live');
    await a.openText(raw,'潮位图.md',null);
    e.enter(0);
    const v=e.activeView(),img=v.querySelector('img'),r=document.createRange();
    r.setStartAfter(img);r.collapse(true);
    getSelection().removeAllRanges();getSelection().addRange(r);
    e.updateContext();
    const field=v.querySelector(html?'.mf-delimiter-raw-img':'.mf-delimiter-url');
    if (!field) throw Error('Image field was not mounted.');
    field.focus({preventScroll:true});
    const node=field.firstChild;
    const start=html?node.data.indexOf('src="')+5:0;
    getSelection().collapse(node,start);
    return {field:node.data,start,ready:document.activeElement===field};
  };
  const select=(start,end)=>{
    const field=document.activeElement,node=field.firstChild;
    getSelection().setBaseAndExtent(node,end,node,start);
  };
  const read=(raw,expected)=>{
    const a=__app;
    const got=a.readDraft(),before=a.undo()&&a.readDraft()===raw,after=a.redo()&&a.readDraft()===expected;
    const committed=a.commitActiveEdit()&&a.doc.serialize()===expected;
    return {exact:got===expected,before,after,committed,chars:got.length,expected:expected.length};
  };
  try {
    for (const [kind,make] of [['Markdown',md],['HTML',tag]]) {
      const raw=make(url),html=kind==='HTML';
      const {field,start,ready}=await call(open,raw,html);
      const at=start+prefix.length;
      await call(select,at,at+1);
      await sendChars('C');
      const s=await call(read,raw,make(changed));
      rec(kind+' edits one visible image byte without losing the folded data or changing any other field',
        ready&&field.slice(start,start+shown.length)===shown&&s.exact&&s.before&&s.after&&s.committed,s);
    }
    const raw=tag(url);
    const {field}=await call(open,raw,true);
    const width=field.indexOf('24"');
    await call(select,width,width+2);
    await sendChars('8');
    const size=await call(read,raw,tag(url,'8'));
    rec('editing image width leaves a literal copy of the abbreviated URL in alt and the real data in src',
      size.exact&&size.before&&size.after&&size.committed,size);

    for (const [kind,make] of [['Markdown',md],['HTML',tag]]) {
      const raw=make(url);
      const {start}=await call(open,raw,kind==='HTML'),end=start+shown.length;
      await call(select,end,end);
      await sendKey('Backspace');
      const back=await call(()=>({text:__app.readDraft(),steps:__app.editor._draftHistory.pos,dirty:__app.dirty}));
      await call(select,end-2,end);
      await sendKey('Delete');
      const del=await call(()=>({text:__app.readDraft(),steps:__app.editor._draftHistory.pos,dirty:__app.dirty}));
      rec(kind+' Backspace and Delete never consume hidden bytes or create a spurious edit',
        back.text===raw&&del.text===raw&&!back.steps&&!del.steps&&!back.dirty&&!del.dirty,
        {back:back.text===raw,del:del.text===raw,steps:[back.steps,del.steps],dirty:[back.dirty,del.dirty]});
    }

    const selected=await call(open,md(url),false);
    const end=selected.field.length;
    await call(select,end-2,end);
    const guard=await call(()=>{
      const a=__app,field=document.activeElement,hist=a.editor._draftHistory;
      const event=new InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true});
      const blocked=!field.dispatchEvent(event);
      return {blocked,clean:!a.dirty&&!hist.pos,selection:getSelection().toString()};
    });
    rec('partial deletion across a hidden image span keeps the selection and the original',
      guard.blocked&&guard.clean&&guard.selection===shown.slice(-2)&&await call(()=>__app.readDraft())===md(url),guard);
    await call(select,0,end);
    await call(text=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain',text);
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },shown);
    const literal=await call(read,md(url),md(shown));
    rec('replacing the entire image address with a literal ellipsis never expands the old data',
      literal.exact&&literal.before&&literal.after&&literal.committed,literal);
    const own=md(url),first=await call(open,own,false);
    await call(select,0,first.field.length);
    await call(()=>{
      const address=document.activeElement;
      document.addEventListener('beforeinput',event=>event.preventDefault(),{once:true});
      address.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',bubbles:true,cancelable:true,data:'x'}));
      const alt=address.parentElement.querySelector('.mf-delimiter-alt');
      alt.focus({preventScroll:true});
      getSelection().setBaseAndExtent(alt.firstChild,1,alt.firstChild,0);
    });
    await sendChars('河');
    const untouched=await call(read,own,own.replace('渡','河'));
    rec('an abandoned whole-address input cannot affect the next edit in a different image field',
      untouched.exact&&untouched.before&&untouched.after&&untouched.committed,untouched);

    for (const finish of ['','中']) {
      const draft=md(url),{field}=await call(open,draft,false);
      await call(select,field.length-2,field.length);
      const state=await call(data=>{
        const a=__app,e=a.editor,field=document.activeElement;
        field.dispatchEvent(new CompositionEvent('compositionstart',{data:'',bubbles:true}));
        field.textContent=field.textContent.slice(0,-2)+'中';
        field.dispatchEvent(new InputEvent('input',{inputType:'insertCompositionText',data:'中',isComposing:true,bubbles:true}));
        field.dispatchEvent(new CompositionEvent('compositionend',{data,bubbles:true}));
        return {active:e.composing,dirty:a.dirty,steps:e._draftHistory.pos,raw:a.readDraft()};
      },finish);
      rec('partial image composition '+(finish?'confirmation':'cancellation')+' leaves the folded address intact',
        !state.active&&!state.dirty&&!state.steps&&state.raw===draft,
        {active:state.active,dirty:state.dirty,steps:state.steps,exact:state.raw===draft});
    }
  } finally {
    await call(()=>__app.openText('收尾。','短札.md',null));
  }
};
