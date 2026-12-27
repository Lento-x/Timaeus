'use strict';
// In-memory fixture for the main isolated desktop runner. No real files or clipboard.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),result=[];
    const open=async raw=>{
      await a.setMode('live');await a.openText(raw,'嵌套格式核验.md',null);e.enter(0);
      const v=e.activeView();v.focus({preventScroll:true});return v;
    };
    const point=(root,needle,after=false)=>{
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      for(let n;(n=walker.nextNode());){
        if(n.parentElement.closest('.mf-delimiter,.mf-fn-label,.mf-quote-marker'))continue;
        const at=n.data.indexOf(needle);
        if(at>=0)return [n,at+(after?needle.length:0)];
      }
      throw Error('Missing text '+needle);
    };
    const pick=(v,left,right,reverse=true)=>{
      const from=point(v,left),to=point(v,right,true);
      if(reverse)sel.setBaseAndExtent(...to,...from);else sel.setBaseAndExtent(...from,...to);
      e.syncRichHistoryCaret(v);
    };
    const head='| 栏 | 邻 |\r\n| :--- | ---: |\r\n';
    const doc=(token,table)=>table?head+'| 甲 '+token+' 尾 | 乙 |\r\n':'甲 '+token+' 尾\r\n';
    const replay=(before,changed)=>{
      const undo=!!a.undo()&&a.readDraft()===before;
      const redo=!!a.redo()&&a.readDraft()===changed;
      return {undo,redo};
    };
    const source=async target=>{await a.setMode('source');return a.readDraft()===target;};
    const columns=(v,table)=>!table||(v.querySelectorAll('td').length===2&&v.querySelectorAll('td')[1].textContent==='乙');
    try{
      for(const [name,token,tag,table=false] of [
        ['inner-word','**__a_b__**','strong'],['trailing-letter','**__a__b**','strong'],
        ['trailing-star','**__a__b***','strong'],['trailing-underscore','**__a__b**_','strong'],
        ['inner-underscores','**__a__b__**','strong'],['reverse','__**舟**__','strong',true],
        ['italic','*_舟_*','em'],['italic-reverse','_*舟*_','em',true],
        ['strike','~~前 ~舟~ 后~~','del'],['strike-reverse','~前 ~~舟~~ 后~','del',true],
        ['mixed','***__舟__***','strong'],['link','**[__舟__](#boat)**','strong',true],
        ['unicode','**__e\u0301🚣\u200b舟__**','strong'],
        ['same-bold','***甲 **乙** 丙***','strong'],['same-italic','***甲 *乙* 丙***','em',true],
        ['same-underline-bold','___甲 __乙__ 丙___','strong',true],['same-underline-italic','___甲 _乙_ 丙___','em'],
        ['same-in-link','***甲 [**乙**](#boat) 丙***','strong'],
        ['same-nested','***甲 **_乙_** 丙***','strong',true]
      ]){
        try{
          const raw=doc(token,table),target=raw.replace('甲','新'),v=await open(raw);
          const before=v.querySelectorAll(tag).length===2;pick(v,'甲','甲');
          const typed=document.execCommand('insertText',false,'新')&&a.readDraft()===target;
          const history=replay(raw,target),saved=await source(target);
          const again=await open(a.readDraft());
          result.push({name,before,typed,...history,saved,depth:again.querySelectorAll(tag).length===2,columns:columns(again,table)});
        }catch(error){result.push({name,error:String(error)});}
      }
      for(const [name,token,kind,off,table=false] of [
        ['remove-bold','**__舟船__**','bold','舟船'],['remove-bold-reverse','__**舟船**__','bold','舟船',true],
        ['remove-italic','*_舟船_*','italic','舟船'],['remove-italic-reverse','_*舟船*_','italic','舟船',true],
        ['keep-italic','***__舟船__***','bold','*舟船*'],['keep-bold','***__舟船__***','italic','**__舟船__**']
      ]){
        try{
          const raw=doc(token,table),target=doc(off,table),v=await open(raw);
          pick(v,'舟船','舟船');e.updateContext();
          const active=!!a.formatContext[kind];
          const changed=e.applyFormat(kind)!==false&&a.readDraft()===target;
          const history=replay(raw,target),saved=await source(target);
          const again=await open(a.readDraft());sel.collapse(...point(again,'船'));e.updateContext();
          result.push({name,active,changed,...history,saved,inactive:!a.formatContext[kind],columns:columns(again,table)});
        }catch(error){result.push({name,error:String(error)});}
      }
      for(const [name,token,kind,tag,targetText] of [
        ['set-bold','甲**__舟__**尾','bold','strong','**甲舟尾**'],
        ['set-bold-reverse','甲__**舟**__尾','bold','strong','**甲舟尾**'],
        ['set-italic','甲*_舟_*尾','italic','em','*甲舟尾*']
      ]){
        try{
          const raw=token+'\r\n',target=targetText+'\r\n',v=await open(raw);
          pick(v,'甲','尾',false);const changed=e.applyFormat(kind)!==false&&a.readDraft()===target;
          const history=replay(raw,target),saved=await source(target),again=await open(a.readDraft());
          sel.collapse(...point(again,'舟'));e.updateContext();
          result.push({name,changed,...history,saved,active:!!a.formatContext[kind],one:again.querySelectorAll(tag).length===1});
        }catch(error){result.push({name,error:String(error)});}
      }
      return result;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags}of await run('('+trial+')()'))rec('authored style '+name,
    !flags.error&&Object.values(flags).every(v=>v===true),flags);
};
