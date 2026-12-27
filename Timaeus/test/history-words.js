'use strict';
// All samples use the isolated desktop runner's in-memory editor.
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app,e=a.editor,sel=getSelection(),results=[];
    const open=async raw=>{
      await a.setMode('live');await a.openText(raw,'下划线逐字回读.md',null);
      e.enter(0);const v=e.activeView();v.focus({preventScroll:true});return v;
    };
    const type=(n,from,to,value,view)=>{
      sel.setBaseAndExtent(n,to,n,from);e.syncRichHistoryCaret(view);
      return document.execCommand('insertText',false,value);
    };
    const head='| 栏 | 邻 |\r\n| :--- | ---: |\r\n';
    try{
      for(const [name,token,table=false,scan=false] of [
        ['word','foo_bar'],['double','x__y'],['escaped','foo\\_bar'],['reparse','_foo_bar_'],
        ['strong','__foo_bar__'],['italic','_foo\\_bar_'],['Unicode','𠮷 foo_bar 🚣'],
        ['direct-link','[foo_bar](./x_y.md "题_名")'],['ref-link','[foo_bar][r]'],
        ['cell','[foo_bar](./x_y.md "题_名")',true],['cell-plain','foo_bar',true],
        ['rescan','_foo_bar_ a__b',false,true]
      ]){
        try{
          const raw=(table?head+'| 甲 '+token+' 尾 | 乙 |\r\n':'甲 '+token+' 尾\r\n')+'\r\n[r]: ./x_y.md "题_名"\r\n';
          const changed=raw.replace('甲','新'),v=await open(raw),selector=table?'td':'p';
          const count=host=>['em','strong','a.mf-link'].map(q=>host.querySelectorAll(q).length).join('/');
          const initial=count(v);
          if(scan)e.wrapLevel1EscapesInView(v);
          const typed=type(v.querySelector(selector).firstChild,0,1,'新',v)&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');const saved=a.readDraft(),source=saved===changed;
          const again=await open(saved),format=count(again)===initial;
          const columns=!table||(again.querySelectorAll('td').length===2&&again.querySelectorAll('td')[1].textContent==='乙');
          results.push({name,typed,undo,redo,source,format,columns});
        }catch(error){results.push({name,error:String(error)});}
      }
      for(const [name,value,expected] of [['typed','_','a\\_b'],['typed-pair','__','a\\_\\_b'],['typed-slash','\\_','a\\\\\\_b']]){
        try{
          const v=await open('ab'),n=v.querySelector('p').firstChild;
          const typed=type(n,1,1,value,v)&&a.readDraft()===expected;
          const undo=a.undo()&&a.readDraft()==='ab',redo=a.redo()&&a.readDraft()===expected;
          await a.setMode('source');const source=a.readDraft()===expected;
          results.push({name,typed,undo,redo,source});
        }catch(error){results.push({name,error:String(error)});}
      }
      return results;
    }finally{await a.setMode('live');await a.openText('收尾。','验收收尾.md',null);}
  };
  for(const {name,...flags} of await run('('+trial+')()'))rec('word spelling '+name,!flags.error&&Object.values(flags).every(v=>v===true),flags);
};
