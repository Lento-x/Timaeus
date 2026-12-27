'use strict';
// In-memory fixture for the main isolated desktop runner. No real files or clipboard.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),result=[];
    const open=async raw=>{
      await a.setMode('live');await a.openText(raw,'三连下划线核验.md',null);e.enter(0);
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
      const shape=v=>['strong','em','del','a.mf-link'].map(q=>v.querySelectorAll(q).length).join('/');
      for(const [name,token,hover,table=false,scan=false]of [
        ['literal','a___b','___'],['left','x___a_b','___'],['right','a_b___x','___'],
        ['triple-one','___a_b___','b'],['triple-two','___a__b___','b'],['after-bold','__a_b___x','b'],
        ['paired','a___b___c','b'],['outer-literal','_a___b_','___'],['mixed-escape','_a\\___b_','b'],
        ['escaped','a\\___b','b'],['fully-escaped','a\\_\\_\\_b','b'],['separated','a___b ___c','b'],
        ['chinese','中___文','文'],['chinese-pair','中___舟___文','舟'],['space','a ___ b','b'],
        ['after-highlighting','==x==_a___b_','___'],['following','__x___a_b____x','b'],
        ['escaped-inside','___a\\___b___','b'],['escaped-inner','__\\__a__','a'],
        ['extended','a_____b','____'],['longer-paired','a________b','_'],['nested-marker','____a\\___b\\__***_______','b'],
        ['mixed-bold','a____ba\\___b_ x*a__bXx___**','x'],['in-label','[==x==_a___b_](舟.md)','b'],
        ['cross','___**a_b**___','b'],['cross2','___*a__b*___','b'],['link','[a___b](./x.md)','b'],
        ['emoji','𠮷 a___b 🚣','b'],['cell','a___b','___',true],['cell-bold','__a_b___x','b',true],
        ['cell-triple','___a_b___','b',true],['scan-body','_a___b_','___',false,true],
        ['scan-table','___a__b___','b',true,true]
      ]){
        try{
          const raw=doc(token,table),want=raw.replace('甲','新'),v=await open(raw),before=shape(v);
          const opened=!e.changed&&a.readDraft()===raw;
          sel.collapse(...point(v,hover));e.updateContext();
          const moved=!e.changed&&a.readDraft()===raw;
          if(scan)e.wrapLevel1EscapesInView(v);
          pick(v,'甲','甲');
          const typed=document.execCommand('insertText',false,'新')&&a.readDraft()===want;
          const history=replay(raw,want),saved=await source(want),again=await open(a.readDraft());
          result.push({name,opened,moved,typed,...history,saved,format:shape(again)===before,columns:columns(again,table)});
        }catch(error){result.push({name,error:String(error)});}
      }
      for(const [name,raw,needle,from,to,insert,want]of [
        ['type-new','ab','ab',1,1,'___','a\\_\\_\\_b'],
        ['replace-one','a___b','___',0,3,'_','a\\_b'],
        ['replace-two','a___b','___',0,3,'__','a\\_\\_b'],
        ['replace-letter','a___b','___',0,3,'新','a新b'],
        ['add-letter','a___b','___',3,3,'舟','a___舟b'],
        ['delete-middle','a___b','___',1,2,'','a\\_\\_b'],
        ['delete-gap','a___b ___c','b ',1,2,'','a\\_\\_\\_b___c'],
        ['unrelated','a\\___x 甲 a___b ___c','b ',1,2,'','a\\___x 甲 a\\_\\_\\_b___c'],
        ['delete-em-edge','___a_b___','b',0,1,'','___a\\____'],
        ['delete-em-pair-edge','___a__b___','b',0,1,'','___a\\_\\____']
      ]){
        try{
          const v=await open(raw),[n,i]=point(v,needle);
          sel.setBaseAndExtent(n,i+to,n,i+from);e.syncRichHistoryCaret(v);
          const fired=insert?document.execCommand('insertText',false,insert):document.execCommand('delete');
          const typed=!!fired&&a.readDraft()===want;
          const history=replay(raw,want),saved=await source(want);
          result.push({name,typed,...history,saved});
        }catch(error){result.push({name,error:String(error)});}
      }
      return result;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags}of await run('('+trial+')()'))rec('word triple '+name,
    !flags.error&&Object.values(flags).every(v=>v===true),flags);
};
