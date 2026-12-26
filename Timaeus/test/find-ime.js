'use strict';

// Starting a composition invalidates an unfinished search. Count actual
// searches rather than treating the cancellation token as a query counter.
module.exports = async function ({run,rec,win,wait}) {
  const call=(fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const debug=win.webContents.debugger, release=require('./debug-session')(debug);
  const compose=text=>debug.sendCommand('Input.imeSetComposition',{text,
    selectionStart:text.length,selectionEnd:text.length});
  const snapshot=()=>call(()=>{
    const a=__app,f=a.finder,input=a.dom.findInput,log=window.findComposition;
    return {value:input.value,focused:document.activeElement===input,composing:f.composing,
      matches:f.matches.length,calls:log.calls.slice(),scrollTop:Math.round(a.dom.scroller.scrollTop)};
  });
  try {
    const expected=await call(async()=>{
      const a=__app,f=a.finder,input=a.dom.findInput;
      input.focus();
      input.value='';
      await f.runFind('',{jump:false});
      const own=Object.hasOwn(f,'runFind'), original=f.runFind;
      const log=window.findComposition={calls:[],restore(){
        if(own)f.runFind=original;
        else delete f.runFind;
      }};
      f.runFind=function(q,...rest){
        log.calls.push(q);
        return original.call(this,q,...rest);
      };
      return a.readDraft().split('数据').length-1;
    });
    const before=await snapshot();
    await compose('s');
    await wait(180);
    const first=await snapshot();
    await compose('shu');
    await wait(180);
    const second=await snapshot();
    const held=(row,input)=>row.composing&&row.value===input&&row.focused&&
      !row.calls.length&&!row.matches&&row.scrollTop===before.scrollTop;
    await debug.sendCommand('Input.insertText',{text:'数据'});
    await wait(180);
    const end=await snapshot();
    rec('CJK IME keeps the query focused, ignores both pinyin stages and searches the final text once',
      held(first,'s')&&held(second,'shu')&&end.focused&&!end.composing&&end.value==='数据'&&
      end.calls.length===1&&end.calls[0]==='数据'&&expected>0&&end.matches===expected&&end.scrollTop>200,
      {before,first,second,end,expected});
  } finally {
    await call(()=>{window.findComposition?.restore();delete window.findComposition;});
    release();
  }
};
