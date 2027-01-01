'use strict';

// Exercise the actual live renderer, including focus, virtual remounts and
// fragment export. No filesystem, network or operating-system clipboard.
module.exports = async function ({run,rec,sendKey,sendChars,sendMouseClick,wait}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const open = text => call(async source=>{
    await __app.openText(source,'书页.md',null);
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },text);
  async function click(selector,mods) {
    const p = await call(sel=>{
      const target=document.querySelector('#write '+sel);
      target.scrollIntoView({block:'nearest'});
      const r=target.getBoundingClientRect();
      return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)];
    },selector);
    await sendMouseClick(...p,mods);
  }
  const source = [
    '[去](#rain) 与 <a href="#rain">这里</a>','',
    '<details>','<summary>第一层</summary>','',
    '<details>','<summary>第二层</summary>','',
    '初<a id="rain"></a>见<!-- 校记 -->正文','','</details>','','</details>','',
    '末尾'
  ].join('\r\n');
  await open(source);
  const searches = await call(()=>{
    const a=__app, root=a.dom.content, f=a.finder;
    return ['校记','正文','id="rain"','第一层','第二层'].map(query=>{
      f.open(false);
      a.dom.findInput.value=query;
      f.runFind(query,{jump:true,sync:true});
      const result={
        shown:f.activeTarget?.range?.toString()===query && f.activeTarget.range.getBoundingClientRect().width>0,
        expanded:root.querySelectorAll('.mf-html details[open]').length
      };
      f.close();
      result.restored=!root.querySelector('details[open],[data-mf-find-expanded]')&&!a.dirty;
      return result;
    });
  });
  rec('Find temporarily reveals the matched address or comment and only its enclosing folds',
    searches.every((r,i)=>r.shown&&r.restored&&r.expanded===[2,2,2,0,1][i]),searches);

  const beforeJump=await call(()=>__app._trail.length);
  await click('a[data-mf-raw-open]',['control']);
  await wait(40);
  const state = () => call(raw=>{
    const a=__app, el=document.createElement('div');
    a.createBlock(a.editor.doc.getBlock(2),2,el);
    const open=root=>Array.from(root.querySelectorAll('.mf-html details'),d=>+d.open).join('');
    return {live:open(a.dom.content),remount:open(el),trail:a._trail.length,
      clean:!a.dirty&&a.readDraft()===raw&&a.editor.editing===-1};
  },source);
  const jump=await state();
  await click('details > summary');
  const folded=await state();
  await sendKey('Space');
  await wait(55);
  const unfolded=await state();
  rec('Internal HTML links reveal nested targets, and a mouse or keyboard toggle survives remount without writing open',
    jump.trail===beforeJump+1 && [jump,folded,unfolded].every((r,i)=>r.clean&&r.live===r.remount&&r.live===['11','01','11'][i]),
    {jump,folded,unfolded});

  const share = await call(()=>{
    const a=__app,r=document.createRange();
    r.selectNodeContents(a.dom.content);
    const {text,html}=a.editor.extractCleanSelection(r);
    const page=expandDetails=>new DOMParser().parseFromString(a.buildExportHtml({expandDetails}),'text/html');
    const web=page(false),print=page(true);
    return {text,clean:!html.includes('data-mf-')&&![html,text,web.body.textContent,print.body.textContent].some(s=>s.includes('校记')),
      target:web.querySelectorAll('[id="rain"]').length,folds:web.querySelectorAll('details[open]').length,
      print:print.querySelectorAll('details[open]').length};
  });
  rec('Public copy omits private notes and hidden targets, HTML keeps destinations, print shows the entire body',
    share.clean&&share.text.includes('初见正文')&&!share.text.includes('<a')&&share.target===1&&share.folds===0&&share.print===2,share);

  await click('.mf-html .mf-comment');
  const caret=await call(()=>{
    const ta=document.activeElement;
    return ta.matches('textarea.mf-src')&&ta.selectionStart===ta.value.indexOf(' 校记');
  });
  await sendChars('原');
  const changed=await call(raw=>{
    const a=__app;
    a.editor.commit(false);
    return a.doc.serialize()===raw.replace(' 校记','原 校记');
  },source);
  rec('A comment inside nested details opens the correct source field and preserves CRLF',caret&&changed,{caret,changed});

  const implicit='<details>\n\n补记\n\n</details>';
  await open(implicit);
  await click('details');
  const reading=()=>call(source=>{
    const a=__app;
    return {open:a.dom.content.querySelector('details')?.open,
      clean:!a.dirty&&a.readDraft()===source&&a.editor.editing===-1};
  },implicit);
  const expanded=await reading();
  await sendKey('Space');
  const collapsed=await reading();
  rec('The built-in title toggles details without entering the manuscript when summary is absent',
    expanded.clean&&expanded.open&&collapsed.clean&&collapsed.open===false,{expanded,collapsed});

  const line='甲乙<br />丙丁<a id="舟"></a>戊己<!-- 甲 -->庚辛<ruby>行<rp>（</rp><rt>háng</rt><rp>）</rp></ruby>末';
  await open(line);
  const edges=await call(src=>{
    const a=__app,e=a.editor;
    e.enter(0);
    const v=e.activeView(), p=v.querySelector('p');
    const seen=[];
    for(const [text,at,sel] of [
      ['甲乙',2,'[data-mf-html-kind="break"]'],['丙丁',0,'[data-mf-html-kind="break"]'],
      ['丙丁',2,'[data-mf-anchor].mf-inline-context'],['戊己',0,'[data-mf-anchor].mf-inline-context'],
      ['戊己',2,'.mf-comment-expanded'],['庚辛',0,'.mf-comment-expanded']
    ]){
      getSelection().collapse(Array.from(p.childNodes).find(n=>n.data===text),at);
      e.updateContext();
      seen.push(!!p.querySelector(sel)&&a.readDraft()===src);
    }
    getSelection().collapse(p.querySelector('rt').firstChild,1);
    e.updateContext();
    const ruby=p.querySelectorAll('ruby .mf-delimiter').length;
    e.commit(false);
    return {seen,ruby,clean:a.doc.serialize()===src&&!a.dirty};
  },line);
  rec('Both edges expose raw breaks, addresses and comments and ruby retains its delimiters without rewriting',
    edges.seen.every(Boolean)&&edges.ruby>=2&&edges.clean,edges);

  const note='等<!-- 很长的一行注释。这是一个测试，换行时不能只剩下一个按钮。-->下文';
  await open(note);
  await click('.mf-comment');
  const orphan=await call(()=>{
    const sample=document.querySelector('#write .mf-comment-expanded').parentElement.cloneNode(true);
    sample.style.cssText='position:fixed;left:-5000px;top:0';
    document.body.append(sample);
    try {
      const end=sample.querySelector('.mf-comment-close'), button=sample.querySelector('.mf-comment-toggle');
      const middle=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;};
      for (const size of [12,18,32]) {
        sample.style.fontSize=size+'px';
        for (let width=112;width<600;width+=7) {
          sample.style.width=width+'px';
          if (Math.abs(middle(end)-middle(button))>size/2 || sample.scrollWidth>width+1 ||
              button.getBoundingClientRect().left<end.getBoundingClientRect().right-.5) return {size,width};
        }
      }
    } finally {sample.remove();}
  });
  await click('.mf-comment-toggle');
  const intact=await call(s=>!__app.dirty&&__app.readDraft()===s&&
    !__app.dom.content.querySelector('.mf-comment-expanded'),note);
  rec('The comment closing delimiter and collapse button wrap together at every text size',
    !orphan&&intact,{orphan,intact});

  for (const row of [
    ['mixed pair','<SuP></sUp>','.mf-inline-html-raw','></','>3</'],
    ['address','<A ID="Ra>in"></a>','[data-mf-anchor]','Ra>in','雨'],
    ['break','<br />','[data-mf-html-kind="break"]','br','BR'],
    ['literal','<span title="x > y">走</span>','.mf-inline-html-raw','x','甲'],
    ['attribute','<em>正文</em>','.mf-delimiter-open','em','em style="color:red"'],
    ['closing case','<EM>正文</Em >','.mf-delimiter-close','Em','EM'],
    ['address link','<a href="#rain">读</a>','.mf-delimiter-open','rain','舟'],
    ['comment','<!-- 译校 -->','.mf-comment-body','校','者'],
    ['ruby','<ruby>行<rt>xíng</rt></ruby>','rt','xíng','háng'],
    ['before open','<EM>字</Em>','.mf-delimiter-open','<EM>','河<EM>'],
    ['after open','<EM>字</Em>','.mf-delimiter-open','<EM>','<EM>河'],
    ['before close','<EM>字</Em>','.mf-delimiter-close','</Em>','河</Em>'],
    ['after close','<EM>字</Em>','.mf-delimiter-close','</Em>','</Em>河']
  ]) {
    const result=await call(async ([name,token,selector,from,to])=>{
      const raw='甲'+token+'乙', changed='甲'+token.replace(from,to)+'乙';
      const a=__app, e=a.editor;
      await a.openText(raw,'书页.md',null);
      e.enter(0);
      const v=e.activeView(),sel=getSelection();
      sel.collapse(v.querySelector('p').firstChild,1);
      e.updateContext();
      const node=v.querySelector(selector)?.firstChild, at=node?.data?.indexOf(from);
      if(!(at>=0))return {name,missing:selector};
      sel.setBaseAndExtent(node,at,node,at+from.length);
      e.syncRichHistoryCaret(v);
      const typed=document.execCommand('insertText',false,to) && a.readDraft()===changed;
      const inert=!v.querySelector('em[style],a[id],a[name]');
      const undo=a.undo() && a.readDraft()===raw;
      const redo=a.redo() && a.readDraft()===changed;
      e.commit(false);
      return {name,typed,inert,undo,redo,saved:a.doc.serialize()===changed};
    },row);
    rec('Edit, undo and redo HTML source in prose — '+row[0],
      result.typed&&result.inert&&result.undo&&result.redo&&result.saved,result);
  }
};
