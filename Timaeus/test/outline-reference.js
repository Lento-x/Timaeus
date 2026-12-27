'use strict';
module.exports=async function({run,rec}){
  const trial=async()=>{
    const a=__app;
    const first='# [原典][甲]\r\n\r\n## a_b_c\n\n## abc\n\n![江_岸][甲]\n---\n\n';
    const def='[甲]: 一.md\n',last='\n[重读](#原典)';
    const labels=()=>a.outline.map(h=>h.text).join('|');
    const tick=()=>new Promise(resolve=>setTimeout(resolve,80));
    const follow=name=>a.scrollToAnchor(encodeURIComponent(name));
    await a.setMode('live');
    await a.openText(first+def+last,'后置定义与大纲.md',null);
    const ok='原典|a_b_c|abc|江_岸',miss='[原典][甲]|a_b_c|abc|![江_岸][甲]';
    const start=labels()===ok&&follow('原典')&&follow('江_岸');
    const idx=a.doc.blocks.findIndex(b=>b.type==='refdef');
    a.applyEdit(idx,'[乙]: 二.md\n');
    const pending=!!a._olT&&!follow('原典')&&follow('[原典][甲]');
    await tick();
    const removed=labels()===miss;
    const undo=a.undo()&&follow('原典');
    await tick();
    const restored=labels()===ok&&a.readDraft()===first+def+last;
    const redo=a.redo()&&!follow('江_岸');
    await tick();
    const lost=labels()===miss;
    a.undo();await tick();
    const final=labels()===ok&&a.readDraft()===first+def+last;
    return {start,pending,removed,undo,restored,redo,lost,final};
  };
  try{
    const flags=await run('('+trial+')()');
    rec('a definition below the chapter changes its outline and pending anchor through undo and redo',
      Object.values(flags).every(Boolean),flags);
  }finally{await run('__app.openText("收尾。","大纲收尾.md",null)');}
};
