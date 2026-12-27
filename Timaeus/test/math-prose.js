'use strict';
module.exports = async function ({run,rec}) {
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const previous = await call(()=>__app.settings.math);
  const target = '[启航](./乙.md#渡口)';
  const forms = [
    '$$ 岸边 '+target+' $$',
    '$$\r\n岸边 '+target+'\r\n$$',
    '> $$\r\n> 岸边 '+target+'\r\n> $$',
    '- $$\r\n  岸边 '+target+'\r\n  $$',
    '[^x]: $$\r\n    岸边 '+target+'\r\n    $$'
  ];
  try {
    for (const math of [false,true]) for (const raw of forms) {
      const result = await call(async(raw,math)=>{
        const a = __app, f = a.finder, d = a.dom;
        if (f.isOpen()) f.close(false);
        await a.setMode('live');
        a.settings.math = math;
        await a.openText(raw,'出航.md',null);
        const uses = MF.noteLinks.analyze(raw,a.settings).uses;
        const labels = [...a.dom.content.querySelectorAll('a.mf-link')].map(n=>n.textContent);
        d.findInput.value = '';
        a.openFind(false);
        f.useRegex = false;
        const read = async q=>{
          await a.runFind(d.findInput.value=q,{jump:false});
          return {word:f.activeTarget?.range?.toString(),link:f.activeTarget?.element?.closest('a')?.textContent,
            total:f.matches.length,at:f.activeTarget?.match?.offset};
        };
        const word = await read('岸边'), link = await read('乙.md');
        f.close(false);
        return {labels,word,link,uses:uses.map(u=>[u.label,u.from,u.addressStart]),same:a.readDraft()===raw,dirty:a.dirty};
      },raw,math);
      const {labels,uses,word,link,same,dirty} = result;
      rec('formula '+math+' '+raw.replaceAll('\r\n','↵'),
        same&&!dirty&&word.total===1&&link.total===1&&(math ?
        !uses.length&&!labels.length :
        labels.join(',')==='启航'&&uses.length===1&&uses[0][1]===raw.indexOf('[启航]')&&uses[0][2]===raw.indexOf('./乙')&&
        word.word==='岸边'&&link.link==='启航'),result);
    }
  } finally {
    await call(async math=>{
      const a = __app;
      if (a.finder.isOpen()) a.finder.close(false);
      a.settings.math = math;
      await a.openText('','空页.md',null);
    },previous);
  }
};
