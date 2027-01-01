'use strict';
// All probes use in-memory samples and synthetic DOM input.
module.exports = async function({run,rec}){
  const trial = async () => {
    const a=__app,e=a.editor,sel=getSelection(),z='\u200b',tick='\x60';
    const gif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    const results=[];
    const open=async raw=>{
      await a.setMode('live');
      await a.openText(raw,'临时字面字符.md',null);
      e.enter(0);
      const v=e.activeView();
      if(!v)throw Error('No active rich view');
      v.focus({preventScroll:true});
      return v;
    };
    try {
      for (const [name,first] of [
        ['decimal','1\\.5'],['parenthesis','1\\)乙'],['indent','  3\\)水'],
        ['leading-zero','001\\.23'],['long','123456789\\.楼'],['emoji','1\\)🚢'],
        ['hash','\\#标签'],['dash','\\-5'],['plus','\\+7']
      ]) {
        const original=first+' 拍。\r\n',target=first+' 新。\r\n';
        const v=await open(original),t=v.querySelector('p').lastChild;
        sel.setBaseAndExtent(t,t.length-1,t,t.length-2);
        e.syncRichHistoryCaret(v);
        const typed=document.execCommand('insertText',false,'新') && a.readDraft()===target;
        const saved=a.commitActiveEdit() && a.doc.serialize()===target;
        const undo=a.undo() && a.readDraft()===original;
        const redo=a.redo() && a.readDraft()===target;
        results.push({name:'authored prefix '+name,typed,saved:!!saved,undo:!!undo,redo:!!redo});
      }
      for (const [first,last] of [['1.','5'],['1)','乙'],['#','标签'],['-','5'],['+','7']]) {
        const v=await open('');
        sel.collapse(v.querySelector('p'),0);
        for (const letter of first) document.execCommand('insertText',false,letter);
        const pending=a.readDraft();
        const temporary=pending===first.slice(0,-1)+'\\'+first.slice(-1);
        const typed=document.execCommand('insertText',false,last) && a.readDraft()===first+last;
        const undo=!!a.undo() && a.readDraft()===pending;
        const branch=document.execCommand('insertText',false,'9') && a.readDraft()===first+'9';
        const saved=!!a.commitActiveEdit() && a.doc.serialize()===first+'9';
        results.push({name:'typed prefix '+first,temporary,typed,undo,branch,saved});
      }
      for(const [name,token,selector] of [
        ['path','D:\\Timaeus\\试读\\两岸.md','p'],
        ['path-letter','目录\\𠮷\\甲\\1','p'],
        ['slash-pair','水\\\\舟与水\\舟','p'],
        ['slash-escape','水\\*尺\\_签','p'],
        ['code-nbsp',tick+'水\u00a0尺'+tick,'code'],
        ['code-nbsp-break',tick+tick+' 水\u00a0\n尺 '+tick+tick,'code'],
        ['comment-indent','<!--水\r\n   尺-->','.mf-comment-body'],
        ['comment-indent-in-em','<em>水\n  草<!--岸\n   边--></em>','em'],
        ['html-code-indent','<code>水\n  尺</code>','code'],
        ['html-pair-indent','<em\n    >水\n   尺</em\n    >','em'],
        ['html-attr-indent','<span title="水\n  尺">正文</span>','.mf-inline-html-raw'],
        ['html-br-indent','<br\n  />','br'],
        ['html-link-text','<a href="#h">[水](#岸)</a>','a'],
        ['comment-nbsp','<!--水\u00a0尺-->','.mf-comment-body'],
        ['mixed','<!--水'+z+'\u00a0尺-->', '.mf-comment-body'],
        ['raw-nbsp','<custom title="水\u00a0尺">','.mf-inline-html-raw'],
        ['pair-nbsp','<kbd title="水\u00a0尺">舟</kbd>','.mf-inline-html-raw'],
        ['pair-break','<kbd title="水\n尺">舟</kbd>','.mf-inline-html-raw'],
        ['pair-break-crlf','<kbd title="水\r\n尺">舟</kbd>','.mf-inline-html-raw'],
        ['image-z','<img alt="水'+z+'尺" src="'+gif+'">','img'],
        ['image-break','<img alt="水\n尺" src="'+gif+'">','img'],
        ['image-nbsp','<img alt="水\u00a0尺" src="'+gif+'">','img'],
        ['image-md-break','![水\n尺]('+gif+')','img'],
        ['image-md-title','![水](<'+gif+'> "甲\n乙")','img'],
        ['image-md-title-z','![水](<'+gif+'> "甲'+z+'乙")','img'],
        ['md-url','[水](<./舟'+z+'.md>)','a'],
        ['raw-spaces','<custom title="水  尺">','.mf-inline-html-raw'],
        ['code',tick+'水'+z+'尺'+tick,'code'],
        ['code-break',tick+tick+' 水'+z+'\r\n🚣尺 '+tick+tick,'code'],
        ['comment','<!--水'+z+'尺-->','.mf-comment-body'],
        ['raw','<custom title="水'+z+'尺">','.mf-inline-html-raw'],
        ['paired-em','<EM>舟'+z+'影</Em>','em'],
        ['pair','<kbd title="水'+z+'尺">舟'+z+'影</kbd>','.mf-inline-html-raw']
      ]){
        try {
          const raw='甲🚣'+token+'尾',changed='乙🚣'+token+'尾',v=await open(raw);
          const target=v.querySelector(selector);
          if(!target)throw Error('Missing literal target');
          if(['em','a','img'].includes(selector)){
            e.updateInlineMarkers(v,[target]);
            e.updateInlineMarkers(v,[]);
          }
          const before=a.readDraft()===raw;
          const first=v.querySelector('p').firstChild;
          sel.setBaseAndExtent(first,1,first,0);e.syncRichHistoryCaret(v);
          const typed=document.execCommand('insertText',false,'乙')&&a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          await a.setMode('source');
          const source=a.readDraft()===changed;
          results.push({name,before,typed,undo,redo,source});
        }catch(err){results.push({name,error:String(err)});}
      }
      for(const grapheme of ['🚣','𠮷','e\u0301','👩🏽‍🚀']){
        const name='comment-erase-'+grapheme;
        try {
          const raw='甲<!--岸'+z+grapheme+'-->尾',changed='甲<!--岸'+z+'-->尾';
          const v=await open(raw),c=v.querySelector('.mf-comment');
          e.expandComment(c,{focus:true,silent:true});
          const close=c.querySelector('.mf-comment-close').firstChild;
          sel.collapse(close,0);e.syncRichHistoryCaret(v);
          const handled=!v.dispatchEvent(new KeyboardEvent('keydown',{
            key:'Backspace',code:'Backspace',bubbles:true,cancelable:true
          }));
          const erased=a.readDraft()===changed;
          const undo=a.undo()&&a.readDraft()===raw;
          const redo=a.redo()&&a.readDraft()===changed;
          results.push({name,handled,erased,undo,redo});
        }catch(err){results.push({name,error:String(err)});}
      }
      return results;
    } finally {
      await a.setMode('live');
      await a.openText('收尾。','验收收尾.md',null);
    }
  };
  for(const {name,...report} of await run('('+trial+')()')){
    rec('literal character integrity '+name,!report.error&&Object.values(report).every(x=>x===true),report);
  }
};
