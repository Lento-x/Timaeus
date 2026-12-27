'use strict';
// Replay a committed edit in each direction. A retained paragraph must
// behave exactly like a remount, including direction and the next input.
module.exports = async function ({run,rec}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  async function replay(raw,reverse,fault){
    const a=__app,e=a.editor;
    await a.setMode('live');await a.openText(raw,'一行.md',null);
    const o=a.doc;
    e.enter(0);
    const w=document.createTreeWalker(e.activeView(),NodeFilter.SHOW_TEXT);
    const sel=getSelection();
    let found=false;
    while(w.nextNode()){
      const n=w.currentNode,i=n.data.indexOf('落款');
      if(i>=0){
        sel.setBaseAndExtent(n,i+(reverse?2:0),n,i+(reverse?0:2));
        found=true;break;
      }
    }
    if(!found)throw Error('phrase missing');
    const sc=a.dom.scroller;
    sc.scrollTop+=sel.getRangeAt(0).getBoundingClientRect().top-sc.getBoundingClientRect().top-sc.clientHeight/2;
    await new Promise(requestAnimationFrame);
    e.syncRichHistoryCaret(e.activeView());
    const next=raw.replace('落款','中'),then=raw.replace('落款','中文');
    const committed=document.execCommand('insertText',false,'中')&&a.commitActiveEdit({keepEditing:true})&&o.serialize()===next;
    const original=e.activeView(),session=e._editSession,rev=o.revision;
    const restore=[],attempts={undo:0,fault:0};
    function intercept(obj,key,handler){
      const own=Object.hasOwn(obj,key),old=obj[key];
      if(typeof old!=='function')throw Error(key);
      obj[key]=function(...args){return handler(()=>old.apply(this,args));};
      restore.push(()=>own?obj[key]=old:delete obj[key]);
    }
    let result;
    try{
      intercept(o,'undo',f=>{attempts.undo++;return f();});
      if(fault){
        const [obj,key]={
          refresh:[a.virt,'replaceRange'],first:[e,'restoreStructuralCaret'],
          twice:[e,'restoreStructuralCaret'],report:[a,'reportEdit']
        }[fault];
        intercept(obj,key,f=>{
          attempts.fault++;
          if(fault==='first'&&attempts.fault>1)return f();
          throw Error('injected '+fault);
        });
      }
      result=a.undo();
    }finally{for(const done of restore.reverse())done();}
    const same=e.activeView()===original;
    const exact=result&&o.revision!==rev&&o.serialize()===raw&&a.readDraft()===raw&&o.redoStack.length===1&&o.undoStack.length===0;
    const current=e.activeView();
    const selected=sel.toString();
    const restored=fault==='twice' ? !e.isEditing()&&!original.isContentEditable&&!original.closest('.mf-editing') :
      e.isEditing()&&e._editSession>session&&document.activeElement===current&&selected==='落款'&&
      (sel.anchorOffset>sel.focusOffset)===reverse;
    const redo=a.redo()&&a.readDraft()===next&&o.serialize()===next;
    const typed=document.execCommand('insertText',false,'文')&&a.readDraft()===then;
    const one=a.undo()&&a.readDraft()===next;
    const two=a.undo()&&a.readDraft()===raw&&getSelection().toString()==='落款';
    const again=a.redo()&&a.readDraft()===next&&a.redo()&&a.readDraft()===then;
    return {committed,attempts,same,exact,selected,restored,redo,typed,one,two,again};
  }
  const tests=[
    ['short','岸上落款轻舟',true],
    ['bold','江**水**月'.repeat(1400)+'岸上落款轻舟'+'江**水**月'.repeat(1400),true],
    ['paper','~~来稿~~，*轻舟*，岸上落款轻舟，**远山**。',true],
    ['long-first','江'.repeat(60000)+'岸上落款轻舟'+'月'.repeat(41000),true],
    ['long-second','江'.repeat(66200)+'岸上落款轻舟'+'月'.repeat(31000),true],
    ['glyphs','བོད་𠀀 Á 岸上落款轻舟👩‍🔬。',true],
    ['link','[水](./水.md)岸上落款轻舟',false],
    ['entity','&copy; 岸上落款轻舟',false],
    ['quote','> 岸上落款轻舟',false],
    ['heading','## 岸上落款轻舟',false],
    ['formula','江上 $x^2$，岸上落款轻舟',false],
    ['raw','岸上<b>落款轻舟</b>',false]
  ];
  const passed=r=>r.committed&&r.attempts.undo===1&&r.exact&&r.restored&&r.redo&&r.typed&&r.one&&r.two&&r.again;
  for(const [name,raw,keep] of tests)for(const reverse of [false,true]){
    const r=await call(replay,raw,reverse,null);
    rec('document undo '+name+' '+(reverse?'backward':'forward'),passed(r)&&r.same===keep,r);
  }
  for(const fault of ['refresh','first','twice','report']){
    const r=await call(replay,tests[2][1],true,fault);
    rec('document undo after '+fault,passed(r)&&r.attempts.fault===(['first','twice'].includes(fault)?2:1),r);
  }

  // Compare with a fresh mount after changing text, attributes, multiple
  // runs, line breaks and the boundaries of the formatting itself.
  const pairs=[
   ['江**水**月','江**舟**月',true],
   ['江**水**月','舟**水**月',true],
   ['江**水**月','江**水**云',true],
   ['江**水**月','江**舟**云',false],
   ['江**水**月','舟**水**云',false],
   ['江**水**月','江*水*月',false],
   ['江**水**月','江__水__月'],
   ['江**水**月','江水月',false],
   ['江水月','江**水**月',false],
   ['江水月','江[水](./水.md)月',false],
   ['江**水**月','江**水**[月](./月.md)',false],
   ['江**水**月','江**水**（月）[注](#one)',false],
   ['江 *水* 月','江 *舟* 月',true],
   ['江 **水** 月','江 ~~水~~ 月',false],
   ['江 ~~水~~ 月','江 ==水== 月',false],
   ['江 &copy; 月','江 &amp; 月',false],
   ['江 **水** 月','江 水  月'],
   ['江\\*月','江*月'],
   ['江\n水**石**月','江\n湖**石**月'],
   ['江**水**月','江**水**\n月'],
   ['江**水**月','江**水**月。',true],
   ['江**水**月','江**水**月⑵',true],
   ['江**水**月','江**水**月👩‍🔬',true],
   ['江**水**月','江**水**月𠀀',true],
   ['江**水**月','江**水**月Á',true]
  ];
  for(const [i,pair] of pairs.entries()){
    const [left,right,keep]=pair;
    const r=await call(async(left,right)=>{
      const a=__app,e=a.editor;
      const raw='校对旧稿，'+left+'。',other='校对旧稿，'+right+'。';
      await a.setMode('live');await a.openText(raw,'逐字.md',null);
      const place={placeCaret:v=>getSelection().collapse(v.querySelector('p').firstChild,1)};
      e.enter(0,place);
      const point=e.structuralCaret();e.commit(false);
      if(!a.applyEdit(0,other,{id:point.id,initial:point,last:point,steps:[]})?.ok)throw Error('cannot edit');
      e.enter(0,place);
      const before=e.activeView();
      const status=v=>a.doc.serialize()===v&&a.readDraft()===v&&e.isEditing()&&document.activeElement===e.activeView()&&
        getSelection().isCollapsed&&getSelection().focusOffset===1;
      const undo=a.undo()&&status(raw);
      const same=before===e.activeView();
      const redo=a.redo()&&status(other);
      const back=a.undo()&&status(raw);
      const next=document.execCommand('insertText',false,'中')&&a.readDraft()===raw.replace('校对','校中对')&&a.commitActiveEdit({keepEditing:true});
      const text=a.doc.serialize(),actual=a.readDraft(),origin=a.undo()&&status(raw);
      return {undo,same,redo,back,next,actual,text,origin};
    },left,right);
    rec('undo scope '+i+' '+left+' → '+right,r.undo&&r.redo&&r.back&&r.next&&r.origin&&(keep==null||r.same===keep),r);
  }
};
