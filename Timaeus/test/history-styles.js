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
      // Only the last word is edited. The first visible character of
      // a style or caption already has a marker before it in the source.
      for (const [name,token,suffix=''] of [
        ['hash','**# 舟**'],['number','_1. 北岸_'],['dash','~~- 船~~'],
        ['plus','==+ 南岸=='],['quote','__> 甲__'],['nested','***1) 乙***'],
        ['link','[# 题名](<./a.md> "附记")'],['reference','[1. 标题][A]','\r\n\r\n[A]: ./a.md'],
        ['shortcut','[1. 北岸]','\r\n\r\n[1. 北岸]: ./a.md'],
        ['collapsed','[- 乙][]','\r\n\r\n[- 乙]: ./a.md'],
        ['reference-inside','**[> 甲][A]**','\r\n\r\n[A]: ./b.md'],
        ['number-in-link','[[1]](./a.md)','\r\n\r\n[1]: ./b.md'],
        ['number-in-reference','[[1]: 句][A]','\r\n\r\n[1]: ./b.md\r\n\r\n[A]: ./a.md'],
        ['bracketed-title','[序[卷[一]]][A]','\r\n\r\n[A]: ./a.md'],
        ['bracketed-style','[[甲 **黄**]][A]','\r\n\r\n[A]: ./a.md'],
        ['authored-brackets','[\\[1\\]][A]','\r\n\r\n[A]: ./a.md'],
        ['literal-note','[[^岸]](./a.md)','\r\n\r\n[^岸]: 另注。'],
        ['link-shaped-text','[见[甲](./b.md)](./a.md)'],
        ['link-code','[见 \x60]例[\x60][A]','\r\n\r\n[A]: ./a.md'],
        ['authored-slash','**\\# 舟**'],['slash-in-link','[1\\. 旧稿](./a.md)'],
        ['after-real-break','水面。  \r\n**# 舟**'],['after-html-break','水面。<br/># 舟'],
        ['underline','<u>> 甲</u>'],['literal-code','\x60# 舟\x60'],['second-line','开头。\r\n[1. 题名](./a.md)']
      ]) {
        try {
          const raw=token+' 拍。'+suffix, target=raw.replace('拍。','新。');
          const v=await open(raw);
          pick(v,'拍','拍');
          const typed=document.execCommand('insertText',false,'新') && a.readDraft()===target;
          const committed=!!a.commitActiveEdit() && a.doc.serialize()===target;
          const history=replay(raw,target),saved=await source(target);
          result.push({name:'line start '+name,typed,committed,...history,saved});
        } catch(error) { result.push({name,error:String(error)}); }
      }
      // Editing *inside* a caption must use the same rules. A literal
      // bracket cannot open a second link or end the existing one early.
      for (const suffix of ['(./a.md)','[A]']) {
        for (const [body,change,expected] of [
          ['例[1]末','新','新[1]末'],
          ['例末','新[1]','新[1]末'],
          ['例末','新[^岸]','新[^岸]末'],
          ['例末','新[','新\\[末'],
          ['例末','新]','新\\]末'],
          ['例末','][01]乙[','\\][01]乙\\[末']
        ]) {
          const name='edit caption '+suffix+' '+change;
          try {
            const doc=text=>'参见 ['+text+']'+suffix+' 后。\r\n\r\n[A]: ./a.md\r\n\r\n[1]: ./b.md\r\n\r\n[^岸]: 另注。';
            const raw=doc(body),target=doc(expected),v=await open(raw);
            pick(v,'例','例');
            const typed=document.execCommand('insertText',false,change) && a.readDraft()===target;
            const committed=!!a.commitActiveEdit() && a.doc.serialize()===target;
            const history=replay(raw,target),saved=await source(target);
            const links=(await open(a.readDraft())).querySelectorAll('p a.mf-link');
            const one=links.length===1 && MF.inline.sourceUrl(links[0],e.ui.getRenderOpts())==='./a.md';
            result.push({name,typed,committed,...history,saved,one});
          } catch(error) { result.push({name,error:String(error)}); }
        }
      }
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
      for(const [name,token,kind,selected,off,table=false] of [
        ['inner-only','**__a__b**','bold','a','a**b**'],
        ['untouched-inner','**__a__b**','bold','b','**__a__**b',true],
        ['inner-middle','**前 __舟__ 后**','bold','舟','**前** 舟 **后**'],
        ['inner-front','**前 __舟__ 后**','bold','前','前 **__舟__ 后**',true],
        ['two-inner','**前__舟__与__船__后**','bold','与','**前__舟__**与**__船__后**'],
        ['emoji','**__舟🚣乙__**','bold','🚣','**舟**🚣**乙**',true],
        ['combined','**__舟e\u0301乙__**','bold','e\u0301','**舟**e\u0301**乙**'],
        ['italic','*_舟乙_*','italic','舟','舟*乙*'],
        ['strike','~~前 ~舟~ 后~~','strike','舟','~~前~~ 舟 ~~后~~',true],
        ['retain-italic','***__舟__乙***','bold','舟','*舟__乙__*']
      ])for(const reverse of [false,true]){
        const key=name+(reverse?'-reverse':'-forward');
        try{
          const raw=doc(token,table),target=doc(off,table),v=await open(raw);
          pick(v,selected,selected,reverse);e.updateContext();
          const active=!!a.formatContext[kind];
          const changed=e.applyFormat(kind)!==false&&a.readDraft()===target;
          const range=sel.rangeCount&&sel.getRangeAt(0);
          const piece=range&&range.cloneContents();
          if(piece)for(const marker of piece.querySelectorAll('.mf-delimiter'))marker.remove();
          const retained=piece?.textContent===selected;
          const direction=!!range&&MF.editContent.selectionReversed(sel,range)===reverse;
          const history=replay(raw,target),saved=await source(target),again=await open(a.readDraft());
          result.push({name:key,active,changed,retained,direction,...history,saved,columns:columns(again,table)});
        }catch(error){result.push({name:key,error:String(error)});}
      }
      return result;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags}of await run('('+trial+')()'))rec('authored style '+name,
    !flags.error&&Object.values(flags).every(v=>v===true),flags);
};
