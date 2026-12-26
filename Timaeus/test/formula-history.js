'use strict';

module.exports = async function({run,rec,sendKey,sendChars}) {
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const ctrl=k=>sendKey(k,['control']);
  const open=md=>call(async md=>{
    const a=__app;
    a.setMode('live');await a.openText(md,'江上校样.md',null);
    a.editor.enter(0,{placeCaret(v){
      const w=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
      while(w.nextNode()) {
        const t=w.currentNode,i=t.data.indexOf('甲乙');
        if(i>=0) {getSelection().collapse(t,i+1);return;}
      }
    }});
  },md);
  const state=()=>call(()=>{
    const a=__app,e=a.editor,h=e._draftHistory,current=h?.entries[h.pos],v=e.activeView()||a.dom.content;
    return {md:a.readDraft(),
      shared:!!current?.layout&&current.layout===h.entries[0].layout,
      full:current?.html!=null,slots:current?.edits?.length,
      nodes:current?.layout?.children.length,rendered:v.querySelectorAll('.katex annotation').length,
      selected:getSelection().toString(),expanded:!!v.querySelector('.mf-comment-expanded')};
  });
  const tex=' $\\frac{a_i+b_i}{\\sqrt{x^2+y^2}}$ ';
  for (const [kind,md,count,full] of [
    ['formulas','甲乙'+('江'+tex+'舟').repeat(40),40,false],
    ['note','甲乙'+('水<!-- 舟过桥洞，已近黄昏。 -->波').repeat(64),0,false],
    ['mixed','> - [x] 甲乙<!-- 舟 --> **船**'+tex+'到岸。  \r\n',1,false],
    ['ruby','甲乙 <ruby>水<rt>shuǐ</rt></ruby>'+tex+'船',1,false],
    ['ruby with formulas','甲乙 <RUBY lang="zh">水<rt>shuǐ</rt></RUBY>'+('江'+tex+'舟').repeat(40),40,false],
    ['HTML','甲乙 <span style="color:teal">水</span>'+tex+'船',1,true],
    ['display','> 甲乙\r\n>\r\n> $$\r\n> x+1\r\n> $$',1,false]
  ]) {
    await open(md);
    await call(()=>{
      const e=__app.editor;
      e.beforeHistoryFormulas=Array.from(e.activeView().querySelectorAll('.katex'));
      e.captureRichSnapshot=function(...args){
        this.captureRichSnapshot.count++;
        return MF.Editor.prototype.captureRichSnapshot.apply(this,args);
      };
      e.captureRichSnapshot.count=0;
    });
    await sendChars('中');
    const copies=await call(()=>{
      const e=__app.editor,count=e.captureRichSnapshot.count;
      delete e.captureRichSnapshot;
      return count;
    });
    const edit=await state();
    await ctrl('Z');const undo=await state();
    await ctrl('Y');const redo=await state();
    const identity=await call(()=>{
      const e=__app.editor, before=e.beforeHistoryFormulas;
      delete e.beforeHistoryFormulas;
      const after=e.activeView().querySelectorAll('.katex');
      return before.length>0 && before.length===after.length && before.every((node,i)=>node===after[i]);
    });
    await sendChars('文');const more=await state();
    const stored=full?edit.full:edit.shared&&!edit.full&&edit.slots===1&&(!count||edit.nodes<4*count+20);
    rec('draft history '+kind+' stores the intended content and restores typesetting before typing',
      stored&&(!['formulas','ruby','ruby with formulas','note'].includes(kind)||!copies)&&
      (!['formulas','ruby','ruby with formulas'].includes(kind)||identity)&&
      edit.md===md.replace('甲','甲中')&&undo.md===md&&redo.md===edit.md&&
      undo.rendered===count&&redo.rendered===count&&more.md===md.replace('甲','甲中文'),
      {stored,copies,identity,edit:{...edit,md:edit.md.slice(0,80)},undo:undo.md===md,redo:redo.md===edit.md,
        previews:[undo.rendered,redo.rendered],next:more.md.slice(0,80)});
  }

  for (const raw of [
    '> 甲乙\n> $$x+1$$',
    '> 甲乙\n>\n> $$ x+1 $$  ',
    '> 甲乙\n>\n> $$\n>  x+1  \n>   $$  ',
    '> 甲乙\n>\n> $$x+1$$\n>\n> ## 收尾',
    '> 甲乙\n>\n> $$x+1$$\n>\n> 尾段。',
    '> 甲乙\n>\n> $$x+1$$\n>\n> ',
    '> 甲乙\n>\n> $$x+1',
    ' > 甲乙\n >\n > $$x+1$$',
    '> > 甲乙\n> >\n> > $$  x+1  $$',
    '- 甲乙\n\n  $$x+1$$',
    '> - 甲乙\n>\n>   $$x+1$$',
    '[^n]: 甲乙\n\n    $$ x+1 $$',
    '> 甲乙\n>\n> $$x+1$$\n>\n> $$ y $$',
    '> 甲乙\n>\n> $$x_{i$$',
    '> 甲乙\n> ## 山水\n> 这里有船',
    ' > 甲乙\n >\n > - [ ] 收好缆绳',
  ]) {
    await open(raw);await sendChars('中');
    const edited=await state();await ctrl('Z');const undone=await state();
    await ctrl('Y');const again=await state();
    rec('preserve untouched objects and separators '+JSON.stringify(raw),
      edited.md===raw.replace('甲','甲中')&&undone.md===raw&&again.md===edited.md&&again.rendered===edited.rendered,
      {edited,undone,again});
  }
  const end='> 甲乙\n>\n> $$ x $$';
  await open(end);
  await call(()=>{
    const p=__app.editor.activeView().querySelector('[data-mf-math-exit]');
    getSelection().collapse(p,p.childNodes.length-1);
  });
  await sendChars('中');const next=await state();
  await ctrl('Z');const empty=await state();
  rec('only typing into a math exit creates a quoted paragraph',
    next.md===end+'\n>\n> 中'&&empty.md===end,{next,empty});

  const md='甲乙 $x$ 与 $y$ <!-- 船泊江心 -->。',changed=md.replace('$y$','$\\sqrt{y}$');
  await open(md);
  await call(async ()=>{
    const e=__app.editor,original=e.ui.promptInput;
    try {
      e.ui.promptInput=()=>Promise.resolve('\\sqrt{y}');
      await e.editInlineMath(e.activeView().querySelectorAll('.katex')[1]);
    } finally {e.ui.promptInput=original;}
  });
  const edited=await state();
  await sendChars('中');
  const committed=await call(()=>__app.commitActiveEdit());
  await ctrl('Z');const first=await state();
  await ctrl('Z');const second=await state();
  await ctrl('Y');const third=await state();
  await ctrl('Y');const fourth=await state();
  await sendChars('文');const more=await state();
  rec('committed formula edit and following character keep separate undo points and the next caret',
    committed&&edited.md===changed&&first.md===changed&&second.md===md&&third.md===changed&&
    fourth.md===changed.replace('$ <!--','$中 <!--')&&more.md===fourth.md.replace('中','中文'),
    {committed,edited,first,second,third,fourth,more});

  await open(md);
  await call(()=>{
    const e=__app.editor,c=e.activeView().querySelector('.mf-comment');
    e.expandComment(c);
    const t=c.querySelector('.mf-comment-body').firstChild;
    getSelection().setBaseAndExtent(t,5,t,3);
    e.syncRichHistoryCaret(e.activeView());
  });
  await sendChars('中');const note=await state();
  await ctrl('Z');const before=await state();
  const reverse=await call(()=>getSelection().anchorOffset>getSelection().focusOffset);
  await sendChars('新');const branch=await state();
  const redo=await call(()=>__app.editor.canRedo());
  rec('comment beside math restores a reverse selection and typing branches inside it',
    note.md===md.replace('江心','中')&&before.md===md&&before.selected==='江心'&&before.expanded&&reverse&&
    branch.md===md.replace('江心','新')&&!redo,{note,before,reverse,branch,redo});
};
