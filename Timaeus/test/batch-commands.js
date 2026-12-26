'use strict';

// The first slice must have run by the time a second user action arrives.
// Exercise the same controller and renderer as the toolbar without sleeps.
module.exports = async function ({run,rec}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  for (const mode of ['live','source']) for (const all of [false,true]) {
    const row = await call(async (mode,all) => {
      const a = window.__app, raw = '桥𠮷岸。\r\n\r\n> 桥😀上。  \n';
      const expected = raw.replace('桥𠮷','河【𠮷】').replace('桥😀',all ? '河【😀】' : '桥😀');
      await a.openText(raw,'桥.md',null);
      a.setMode(mode);
      a.openFind(true);
      a.finder.useRegex = true;
      a.dom.findInput.value = '桥(.)';
      a.dom.replaceInput.value = '河【$1】';
      a.runFind(a.dom.findInput.value,{jump:true,sync:true});
      const hits = a.finder.matches.map(m => m.text);
      const count = all ? await a.replaceAll() : Number(a.replaceOne());
      a.closeFind();
      a.finder.useRegex = false;
      const edited = a.readDraft();
      const replay = a.undo() && a.readDraft() === raw && a.redo() && a.readDraft() === expected;
      a.setMode('live');
      return {hits,count,edited,expected,replay};
    },mode,all);
    rec(mode+' Unicode capture '+(all?'all':'once')+' and replay',
      row.hits.join(',') === '桥𠮷,桥😀' && row.count === (all?2:1) &&
      row.edited === row.expected && row.replay,row);
  }
  const cases = ['escape','button','query','replacement','draft','source','undo','open','apply'];
  for (const action of cases) {
    const row = await call(async action => {
      const a=window.__app,e=a.editor,f=a.finder;
      const {findInput,replaceInput,btnReplaceAll}=a.dom;
      const raw='舟行**南岸**。  \r\n\r\n'.repeat(1700)+'## 归途\n\n舟行。';
      a.setMode('live');
      await a.openText(raw,'分段替换.md',null);
      if (action==='source') a.setMode('source');
      a.openFind(true);
      f.useRegex=true;
      findInput.value='(舟)行';
      replaceInput.value='轻$1过';
      await a.runFind(findInput.value,{jump:false});
      const found=f.matches.length;
      const nextTask = action==='escape' && new Promise(resolve=>setTimeout(resolve,0));
      const job=a.replaceAll();
      if (nextTask) await nextTask;
      const waiting=btnReplaceAll.textContent==='取消替换' && /%/.test(a.dom.findCount.textContent) &&
        a.doc.revision===0 && a.readDraft()===raw;
      let expected=raw;
      if (action==='escape') findInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      if (action==='button') btnReplaceAll.click();
      if (action==='query') {
        findInput.value='归途';
        await a.runFind('归途',{jump:false});
      }
      if (action==='replacement') replaceInput.value='新词';
      if (action==='draft') {
        e.enter(0,{atStart:true});
        document.execCommand('insertText',false,'中');
      }
      if (action==='source') a.sourcePane.cm.replaceRange('中',{line:0,ch:0});
      if (action==='undo') {
        a.applyEdit(0,'刚写的\n');
        a.undo();
      }
      if (action==='open') {
        expected='另一个文档\n\n舟行。';
        await a.openText(expected,'另一个文档.md',null);
      }
      const count=await job, draft=action==='draft'||action==='source';
      let exact=a.doc.serialize()===expected && a.undoStack.length===0 && !f.replacement;
      if (draft) {
        exact=exact && a.dirty && a.commitActiveEdit() && a.doc.serialize()==='中'+raw;
        a.undo();
      } else if (action==='apply') {
        const changed=raw.replaceAll('舟行','轻舟过');
        exact=!!(a.readDraft()===changed && a.undoStack.length===1 &&
          a.undo() && a.readDraft()===raw && a.redo() && a.readDraft()===changed);
      } else if (action==='undo') {
        exact=exact && a.redo() && a.readDraft().startsWith('刚写的');
      } else if (action==='query') {
        exact=exact && f.done && f.matches.length===1 && f.matches[0].text==='归途';
      }
      const released=btnReplaceAll.textContent==='全部替换';
      f.useRegex=false;
      a.closeFind();
      a.setMode('live');
      return {found,waiting,count,exact,released};
    },action);
    rec('large replacement, '+action,row.found===1701 && row.waiting && row.released &&
      row.count===(action==='apply'?1701:0) && row.exact,row);
  }
};
