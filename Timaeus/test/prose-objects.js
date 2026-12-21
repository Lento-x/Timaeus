'use strict';

module.exports = async function({run,rec,sendKey,sendChars}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const start = (raw,kind,word,pos) => call(async (raw,kind,word,pos)=>{
    const a=window.__app,e=a.editor;
    await a.openText(raw,'摘录.md',null);
    e.enter(0);
    const v=e.activeView(),walker=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()) {
      const n=walker.currentNode,at=n.data.indexOf(word);
      if (at<0) continue;
      getSelection().setBaseAndExtent(n,at+(pos??word.length),n,at+(pos??0));
      e.updateContext();
      a.dispatch(kind);
      return;
    }
    throw Error('没有找到要转换的文字 '+word);
  },raw,kind,word,pos);
  const read = () => call(()=>{
    const a=window.__app,e=a.editor,s=getSelection();
    const f=s.focusNode?.nodeType===1?s.focusNode:s.focusNode?.parentElement;
    return {md:a.doc.serializeDraft(e.snapshotEdit()),selection:s.toString().replace(/\u200b/g,''),
      backward:!s.isCollapsed && s.focusNode===s.getRangeAt(0).startContainer && s.focusOffset===s.getRangeAt(0).startOffset,dirty:a.dirty,
      focus:f?.closest('td')?'td':document.activeElement.className,toast:a.dom.toast.textContent};
  });
  const undo=()=>sendKey('Z',['control']),redo=()=>sendKey('Y',['control']);
  const suffix='\r\n\r\n<!-- 旧    &amp;   稿 -->  \n\n  [表]: <资料/原表 录.md> "参照"  \r\n';

  // A bar in the expected result identifies where the very next character belongs.
  const trial=async (kind,name,raw,word,result,pos,base)=>{
    const original=raw+suffix, expected=(base??result.replace('¦',''))+suffix, typed=result.replace('¦','中')+suffix;
    await start(original,kind,word,pos);
    const made=await read();
    await sendChars('中'); const one=await read();
    await undo(); const back=await read();
    await undo(); const first=await read();
    await redo(); const again=await read();
    await redo(); const two=await read();
    await undo(); await undo(); await redo(); await sendChars('中');
    const branch=await read();
    rec('object '+kind+' '+name+' preserves both edges, reverse selection, redo and the next 中',
      made.md===expected && (kind!=='table' || made.focus==='td') &&
      one.md===typed && back.md===expected && first.md===original &&
      (pos!=null ? !first.selection : first.backward && first.selection===word) &&
      again.md===expected && two.md===typed && branch.md===typed,
      {expected,typed,made,one,back,first,again,two,branch});
  };
  const crlf=s=>s.replace(/\n/g,'\r\n');
  const table=text=>'| '+text+' | 列 2 |\n| --- | --- |\n| ¦ |  |';
  for (const kind of ['mathblock','table']) {
    const math=kind==='mathblock';
    const value=math?'$$\n水位¦\n$$':table('水位');
    await trial(kind,'full','水位','水位',crlf(value));
    await trial(kind,'middle','甲水位乙','水位',crlf('甲\n\n'+value+'\n\n乙'));
    await trial(kind,'strong','甲**水位**乙','水位',crlf('甲\n\n'+value+'\n\n乙'));
    await trial(kind,'split strong','**甲水位乙**','水位',crlf('**甲**\n\n'+value+'\n\n**乙**'));
    await trial(kind,'collapsed','甲乙','甲',crlf('甲\n\n'+(math?'$$\n¦\n$$':table('列 1'))+'\n\n乙'),1);
    const nested=math?'$$\n水位\n$$':table('水位');
    for (const [marker,indent] of [['> ','> '],['- ','  '],['> - ','>   '],['[^1]: ','    ']]) {
      const gap='\n'+indent.trimEnd()+'\n'+indent;
      const content=marker+'甲'+gap+nested.replace(/\n/g,'\n'+indent)+gap+(math?'¦':'')+'乙';
      await trial(kind,marker+'middle',marker+'甲水位乙','水位',crlf(content));
      if (math) {
        const md=marker+nested.replace(/\n/g,'\n'+indent);
        // The caret paragraph is transient until the first keystroke.
        await trial(kind,marker+'full',marker+'水位','水位',crlf(md+'\n'+indent.trimEnd()+'\n'+indent+'¦'),null,crlf(md));
      }
    }
    const link='甲[水位](./原%20稿.md "标题")乙'+suffix;
    await start(link,kind,'水位');
    const refused=await read(); await undo(); const untouched=await read();
    rec('object '+kind+' keeps the address and the selection on refusal',
      refused.md===link && !refused.dirty && refused.selection==='水位' && refused.backward &&
      !!refused.toast && untouched.md===link,{refused,untouched});
  }
  const fence=String.fromCharCode(96).repeat(3);
  await trial('codeblock','paragraph','甲水位乙','水位',crlf(fence+'\n甲水位乙¦\n'+fence));
};
