'use strict';

// Cutting inside a wrapper must leave its authored delimiters and destination
// on the surviving side. A pasted fragment brings its own formatting.
module.exports=async function({run,rec,sendKey,sendChars,wait}){
  const call=(fn,...args)=>run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const ctrl=k=>sendKey(k,['control']);
  const middle='靠岸[^潮]，$x^2$ 与 $\\frac{a$。桥上的人停住了';
  const open=async(md,virtual)=>{
    await call(async (md,virtual)=>{
      const a=__app,e=a.editor;
      a.setMode('live');await a.openText(md,'船篷.md',null);
      function select(view){
        const point=word=>{
          const walker=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
          while(walker.nextNode()){
            const t=walker.currentNode,at=t.data.indexOf(word);
            if(at>=0)return [t,at];
          }
          throw Error('Missing '+word);
        };
        if(!virtual)return getSelection().setBaseAndExtent(...point('脚步'),...point('慢慢'));
        a.dom.scroller.focus({preventScroll:true});
        e.showSelection(e.docPointFromDom(...point('慢慢')),e.docPointFromDom(...point('脚步')),true);
      }
      if(virtual)select(e.docBlockRoot(0,a.renderOpts()));
      else e.enter(0,{placeCaret:select});
    },md,virtual);
    await wait(35);
  };
  const state=()=>call(()=>{
    const a=__app,e=a.editor,s=getSelection(),b=e.selectionBounds();
    return {raw:a.doc.serializeDraft(e.snapshotEdit()),focus:e.activeView()===document.activeElement,
      collapsed:s.isCollapsed,reverse:b?.reversed,bounds:b&&[b.start.charOffset,b.end.charOffset],
      selected:s.toString(),message:a.dom.toast.textContent,depth:a.doc.undoStack.length,local:e._draftHistory?.pos};
  });
  async function check(name,raw,op,marking,virtual=false){
    await open(raw,virtual);
    const before=await state();
    if(op.startsWith('html'))await call(op=>{
      const cd=new DataTransfer();
      cd.setData('text/plain','新');
      cd.setData('text/html',op==='html link'?'<a href="./舟.md">新</a>':'<strong>新</strong>');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cd,bubbles:true,cancelable:true}));
    },op);
    else if(op==='plain'||op==='punct')await call(text=>__app.editor.pastePlainText(text),op==='plain'?'新':'**新**');
    else if(op==='paste'||op==='label')await call(md=>__app.editor.pasteMarkdownText(md),op==='paste'?'泊**岸**':'[新](./舟.md)');
    else if(op==='type')await sendChars('新');
    else await sendKey(op);
    const after=await state();
    await sendChars('中');const typed=await state();
    await ctrl('Z');const once=await state();
    if(once.raw!==raw)await ctrl('Z');
    const undo=await state();
    await ctrl('Y');
    if(once.raw!==raw)await ctrl('Y');
    const redo=await state();
    const changed=marking.replace('¦',''),continued=marking.replace('¦','中');
    const valid=before.reverse&&after.focus&&after.collapsed&&after.raw===changed&&typed.raw===continued&&
      (once.raw===changed||op==='type'&&once.raw===raw)&&undo.raw===raw&&undo.reverse&&
      (virtual||undo.selected===before.selected)&&String(undo.bounds)===String(before.bounds)&&redo.raw===continued;
    rec(name+' '+op,valid,valid?{selected:before.selected.length}:{before,after,typed,once,undo,redo,changed,continued});
  }
  const cases=[
    ['bold','**','**'],['underscore','__','__'],['mark','==','=='],['strike','~~','~~'],
    ['code','\x60','\x60'],['italic','_','_'],['HTML','<u>','</u>'],
    ['link','[','](./%E6%B1%9F.md#岸 "泊舟")'],['double','**_','_**'],
    ['cluster','**','**','e\u0301👩‍💻'],['whole','**','**','']
  ];
  const note='\n\n[^潮]: 留注。\r\n';
  for(const [owner,prefix,split,suffix,styles] of [
    ['task','> - [X]  江边的','\r\n> - [ ]  ','脚步，又回头看了一眼。  \r\n> - [ ] 收绳'+note,cases],
    ['prose','江边的','\n\n','脚步，又回头看了一眼。  '+note,[cases[4],cases[7],cases[10]]],
    ['heading','## 江边的','\n\n','脚步，又回头看了一眼。'+note,[cases[0],cases[7]]],
  ]) for(const [label,start,end,kept='小船'] of styles){
    const left=kept?prefix+start+kept:prefix,right=kept?end:'';
    const raw=prefix+start+kept+'慢慢'+end+middle+suffix;
    for(const op of ['type','Delete','Backspace','Enter','paste']){
      const next=op==='Enter'?left+right+split+'¦':op==='paste'?left+right+'泊**岸**¦':
        left+(op==='type'?'新':'')+'¦'+right;
      await check('style cut '+owner+' '+label,raw,op,next+suffix);
    }
  }

  // A partial replacement stays in the original label. A line split
  // or an incoming link needs separate, complete destinations instead.
  const dest='](./江.md#渡口 "晚泊")';
  const link=body=>'['+body+dest;
  const body=link('小船慢慢靠岸停下脚步'),mixed=link('**小船慢慢**靠岸*停下脚步*');
  for(const [name,src,op,result] of [
    ['text',body,'type',link('小船新¦脚步')],
    ['start',link('慢慢靠岸停下脚步'),'Delete',link('¦脚步')],
    ['start',link('慢慢靠岸停下脚步'),'type',link('新¦脚步')],
    ['nested',link('**小船慢慢靠岸停下脚步**'),'Backspace',link('**小船¦脚步**')],
    ['nested',link('**小船慢慢靠岸停下脚步**'),'type',link('**小船新¦脚步**')],
    ['two styles',mixed,'type',link('**小船新¦***脚步*')],
    ['two styles',mixed,'Delete',link('**小船¦***脚步*')],
    ['two styles',mixed,'plain',link('**小船新¦***脚步*')],
    ['two styles',mixed,'paste',link('**小船**泊**岸**¦*脚步*')],
    ['different links',link('小船慢慢')+'靠岸'+link('停下脚步'),'plain',link('小船新¦')+link('脚步')],
    ['different links',link('小船慢慢')+'靠岸'+link('停下脚步'),'paste',link('小船')+'泊**岸**¦'+link('脚步')],
    ['own label',body,'label',link('小船')+'[新](./舟.md)¦'+link('脚步')],
    ['own label',body,'html link',link('小船')+'[新](./舟.md)¦'+link('脚步')],
    ['whole label',link('慢慢靠岸停下')+'脚步','html bold','**新**¦脚步'],
    ['single label',body,'html bold',link('小船**新**¦脚步')],
    ['inline paste',body,'paste',link('小船泊**岸**¦脚步')],
    ['phrase','<u>**小船慢慢**靠岸停下*脚步*</u>','type','<u>**小船新¦***脚步*</u>'],
    ['whole label',link('慢慢靠岸停下')+'脚步','plain','新¦脚步'],
    ['whole child',link('**慢慢靠岸停下**脚步'),'type',link('新¦脚步')],
    ['end of row',body,'Enter',link('小船')+'\n> - ¦'+link('脚步')],
    ['end of row',mixed,'Enter',link('**小船**')+'\n> - ¦'+link('*脚步*')],
    ['padded','`` 小`船慢慢靠岸停下脚步 ``','Backspace','`` 小`船¦脚步 ``'],
    ['link and code',link('`小船慢慢靠岸停下脚步`'),'paste',link('`小船泊**岸**¦脚步`')],
    ['code','`小船慢慢靠岸停下脚步`','paste','`小船泊**岸**¦脚步`'],
    ['angle','[小船慢慢靠岸停下脚步](<随 船.md> "河上")','type','[小船新¦脚步](<随 船.md> "河上")'],
    ['escaped',link('小船慢慢靠岸停下脚步'),'punct',link('小船\\*\\*新\\*\\*¦脚步')],
    ['clusters',link('小船e\u0301👩‍💻慢慢靠岸停下脚步'),'Delete',link('小船e\u0301👩‍💻¦脚步')]
  ])for(const virtual of [false,true]){
    const raw='> - 江心的'+src+'。'+note;
    const marking='> - 江心的'+result+'。'+note;
    await check('retain '+name+' '+(virtual?'logical':'active'),raw,op,marking,virtual);
  }
};
