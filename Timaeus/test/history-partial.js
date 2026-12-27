'use strict';
module.exports=async function({run,rec}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  try{
    for(const [name,raw] of [
      ['plain','甲乙丙丁。'],['bold','**甲乙丙丁**。'],['table','| 句 | 邻 |\r\n| --- | --- |\r\n| 甲乙丙丁。 | 戊 |'],
      ['code','~~~js\r\n甲乙丙丁。\r\n~~~'],['math','$$\r\n甲乙丙丁。\r\n$$'],['html','<section>甲乙丙丁。</section>']
    ]){
      for(const mode of ['source','commit','same']){
        const data=await call(async(name,raw,mode)=>{
          const a=__app,e=a.editor;
          const r={name:name+'-'+mode};
          try{
            await a.setMode('live');
            await a.openText(raw,'部分重做.md',null);
            e.enter(0);const v=e.activeView();
            const input=(from,to)=>{
              if(e.rich){
                v.focus({preventScroll:true});const walk=document.createTreeWalker(v,NodeFilter.SHOW_TEXT);
                while(walk.nextNode()){
                  const n=walk.currentNode,i=n.data.indexOf(from);if(i<0)continue;
                  getSelection().setBaseAndExtent(n,i+1,n,i);e.syncRichHistoryCaret(v);break;
                }
              }else{
                const f=document.activeElement;const i=f.value.indexOf(from);
                f.setSelectionRange(i,i+1,'backward');e.syncFieldCaret(f);
              }
              return document.execCommand('insertText',false,to);
            };
            const first=raw.replace('甲','壹'),second=first.replace('丁','肆');
            r.first=input('甲','壹')&&a.readDraft()===first;
            e.endTypingGroup();
            if(mode==='same'){
              const version=a.doc.revision,third=raw.replace('乙','贰');
              r.same=input('壹','甲')&&a.readDraft()===raw;
              e.endTypingGroup();
              r.third=input('乙','贰')&&a.readDraft()===third;
              r.one=a.undo()&&a.readDraft()===raw&&e.canRedo();
              await a.setMode('source');
              r.transfer=a.readDraft()===raw&&a.doc.revision===version&&a.doc.canRedo();
              r.redo=a.redo()&&a.readDraft()===third;
              r.back=a.undo()&&a.readDraft()===raw;
              return r;
            }
            r.second=input('丁','肆')&&a.readDraft()===second;
            r.steps=e._draftHistory?.entries.length;
            r.one=a.undo()&&a.readDraft()===first&&e.canRedo();
            if(mode==='source') await a.setMode('source'); else a.commitActiveEdit();
            r.transfer=a.readDraft()===first&&a.doc.canRedo();
            r.redo=a.redo()&&a.readDraft()===second;
            r.back=a.undo()&&a.readDraft()===first;
            const cm=a.sourcePane?.active&&a.sourcePane.cm,active=document.activeElement;
            if(cm)r.dir=[cm.getSelection(),cm.getCursor('anchor').ch,cm.getCursor('head').ch];
            else if(e.rich)r.dir=[getSelection().toString(),getSelection().anchorOffset,getSelection().focusOffset];
            else r.dir=[active?.value?.slice(active.selectionStart,active.selectionEnd),active.selectionDirection];
            r.direction=r.dir[0]==='丁'&&(r.dir[1]==='backward'||r.dir[1]>r.dir[2]);
            r.back=r.back&&a.undo()&&a.readDraft()===raw;
            if(a.redo()&&a.readDraft()===first&&a.redo()&&a.readDraft()===second&&a.undo()){
              if(cm)cm.replaceSelection('中','end','paste');
              else document.execCommand('insertText',false,'中');
              r.branch=a.readDraft()===first.replace('丁','中')&&!a.redo()&&a.commitActiveEdit()&&!a.doc.canRedo();
            }
          }catch(err){r.error=String(err);}
          return r;
        },name,raw,mode);
        if(mode==='same')rec('redo when the current draft matches the original '+name,
          data.first&&data.same&&data.third&&data.one&&data.transfer&&data.redo&&data.back,data);
        else rec('partial redo and reverse selection in '+name+' on '+mode,
          data.first&&data.second&&data.one&&data.transfer&&data.redo&&data.back&&data.direction&&data.branch,data);
      }
    }
  }finally{
    await call(async()=>{await __app.setMode('live');await __app.openText('收尾。','验收收尾.md',null);});
  }
};
