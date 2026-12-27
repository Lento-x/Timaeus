'use strict';

module.exports = async function ({run,rec,wait}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const prior = await call(()=>{
    const a = __app, previous = {noteLinks:a.settings.noteLinks,footnotes:a.settings.footnotes,html:a.settings.html,math:a.settings.math};
    Object.assign(a.settings,{noteLinks:true,footnotes:true,html:true,math:true});
    a.syncAssociations();
    return previous;
  });
  try {
    for (const mode of ['live','source']) {
      for (const [body,math,next] of [
        ['> [^8]: 江岸',true,'9'],
        ['- [^17]: 岸边',true,'18'],
        ['正文[^3]。\r\n\r\n$$ [^19] $$',true,'4'],
        ['正文[^3]。\r\n\r\n$$ [^19] $$',false,'20'],
        ['\x60[^22]\x60 ![图[^21]](图.png) [原[^20]](原稿.md)\n\n~~~\n[^23]: 例\n~~~',true,'1'],
        ['正文[^3]。\n\n<!-- [^100] --> 末尾[^7]。',true,'8']
      ]) {
        const raw = body+'\r\n\r\n落款。';
        const result = await call(async(raw,mode,math)=>{
          const a = __app;
          await a.setMode('live');
          a.settings.math = math;
          await a.openText(raw,'脚注.md',null);
          if (mode==='source') {
            await a.setMode(mode);
            const c = a.sourcePane.cm;
            c.focus();c.setCursor(c.lastLine(),3);
          } else a.editor.enter(a.doc.blocks.length-1,{atStart:false});
          const ok = await a.insertFootnoteDef();
          const draft = a.readDraft();
          const selected = mode==='live' ? getSelection().toString() : a.sourcePane.cm.getSelection();
          const undone = !!a.undo(), back = a.readDraft();
          return {ok,copy:draft.match(/\[\^(\d+)\]: 脚注说明/)?.[1],draft,selected,undone,back};
        },raw,mode,math);
        rec('insert '+mode+' '+math+' '+body.slice(0,12),result.ok&&result.copy===next&&result.selected==='脚注说明'&&result.undone&&result.back===raw,result);
      }
    }

    const raw = ['[注内](#fn-甲) [返回](#fnref-甲) [错字](#fn-乙) [缺失](#fn-X)',
      '<span id="fnref-甲">示例</span> \x60[^甲]\x60','> 早潮。\r\n> 甲说：[^甲]','> 晚潮。\r\n>\r\n> [^甲]: 雨后涨潮。',
      '# fn-X','# fn-X','[^X]: 另一条注。'].join('\r\n\r\n');
    for (const [i,expected] of [[0,'雨后涨潮'],[1,'甲说'],[2,null],[3,null]]) {
      const started = await call(async(raw,i)=>{
        const a = __app;
        await a.setMode('live');await a.openText(raw,'潮汐.md',null);
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(done,40))));
        const node = a.dom.content.querySelectorAll('a.mf-link')[i];
        if (a.notes.active) throw Error('Requires an isolated window without a library');
        node.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,ctrlKey:true}));
        return a.dom.content.querySelectorAll('a.mf-link').length;
      },raw,i);
      await wait(410);
      const out = await call(async i=>{
        const a = __app, nav = a.notes.navigation;
        const info = document.querySelector('.note-preview p')?.textContent;
        const node = a.dom.content.querySelectorAll('a.mf-link')[i];
        const jumped = await nav.follow(nav.linkFor(node));
        const hit = a.dom.content.querySelector('.note-landed');
        const landed = hit?.closest('.mf-footnote-def,p')?.textContent;
        const marker = i===0 ? 'mf-footnote-def' : 'mf-fnref';
        if (i<2 && !hit?.classList.contains(marker)) return {jumped,info,landed};
        return {jumped,info,landed,dirty:a.dirty,raw:a.readDraft()};
      },i);
      rec('local anchor '+i,started===4&&out.raw===raw&&!out.dirty&&(expected ?
        out.jumped&&out.info?.split('\n')[0].includes(expected)&&out.landed?.includes(expected) :
        !out.jumped&&out.info?.includes('未找到')),out);
    }
    for (const anchor of ['fn-甲','fnref-甲']) {
      const result = await call(async(raw,anchor)=>{
        const a = __app;
        await a.setMode('source');await a.openText(raw,'来处.md',null);
        const nav = a.notes.navigation, c = a.sourcePane.cm;
        const ok = await nav.follow({url:'#'+anchor,target:{fragment:anchor}});
        const at = c.getCursor(), idx = anchor==='fn-甲' ? raw.indexOf('[^甲]:') : raw.indexOf('：[^甲]')+1;
        const expected = new MF.LineIndex(raw).position(idx);
        return {ok,at,expected,same:a.readDraft()===raw,dirty:a.dirty};
      },raw,anchor);
      const {ok,at,expected,same,dirty} = result;
      rec('source jumps to the marker '+anchor,ok&&at.line===expected.line&&at.ch===expected.ch&&same&&!dirty,result);
    }
  } finally {
    await call(async previous=>{
      const a=__app;
      await a.setMode('live');await a.openText('','空页.md',null);
      Object.assign(a.settings,previous);
      a.syncAssociations();
    },prior);
  }
};
