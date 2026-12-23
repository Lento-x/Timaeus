'use strict';
const contrast = require('./contrast');

// The installed application and the development window exercise the same
// document, including the actual HTML page and the first edit after a click.
async function checkInk({run,rec,wait,moveAside,sendKey,sendChars,sendMouseClick}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw = [
    '###### 北岸', '', '核对[上月的船期](#北岸)，看水尺。[^水尺]', '',
    '把~~六尺~~改为**五尺八寸**。<!-- 再核原簿 --> 留心 ==末班==。<!---->', '',
    '- [ ] 记下 `18:40`。', '', '| 站点 | 读数 |','| :-- | --: |','| 南岸 | 6 |','| 北岸 | 5.8 |','',
    '~~~js','// 校样','const name = "北岸", h = 5.8','~~~','',
    '[^水尺]: **初七**所记的水位。  ',''
  ].join('\r\n');
  const load = async () => {
    await moveAside();
    await call(async text=>{
      const a=__app;
      await a.setMode('live');
      await a.openText(text,'灯下校船期.md',null);
      a.dom.scroller.focus({preventScroll:true});
      await document.fonts.ready;
    },raw);
    await wait(125);
  };
  const click = async selector => {
    const point=await call(s=>{
      const el=document.querySelector(s);
      el.scrollIntoView({block:'nearest'});
      const r=el.getBoundingClientRect();
      return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)];
    },selector);
    await sendMouseClick(...point);
  };
  const compareExport = () => call(async ()=>{
    const a=__app;
    const page=document.createElement('iframe');
    page.setAttribute('sandbox','allow-same-origin');
    page.style.cssText='position:fixed;visibility:hidden;width:920px;height:900px;left:0;top:0';
    try {
      const ready=new Promise(resolve=>page.onload=resolve);
      page.srcdoc=a.buildExportHtml();
      document.body.appendChild(page);
      await ready;
      const doc=page.contentDocument, diffs=[];
      function compare(selector,property='color',outside=selector) {
        const live=document.querySelector('#write '+selector),copy=doc.querySelector(outside);
        const from=live&&getComputedStyle(live)[property];
        const to=copy&&getComputedStyle(copy)[property];
        if(!from||from!==to)diffs.push([selector,property,from,to]);
      }
      for (const s of ['a.mf-link','.mf-fnref a','.t-c','.t-k','.t-n','h6','del','mark']) compare(s);
      compare('.mf-fn-label','color','.mf-footnote-def > span');
      compare('.mf-p','fontFamily');
      for(const s of ['.mf-code','mark','thead tr','tbody tr:nth-child(2)'])compare(s,'backgroundColor');
      const excerpt=doc.querySelector('.mf-footnote-def');
      const y=s=>excerpt.querySelector(s).getBoundingClientRect().top;
      if(Math.abs(y('span')-y('p'))>1)diffs.push(['footnote',y('span'),y('p')]);
      return diffs;
    } finally {page.remove();}
  });
  const current = () => call(()=>__app.doc.serializeDraft(__app.editor.snapshotEdit()));
  await load();
  const papers=await call(()=>[...document.querySelectorAll('#theme-grid button')].map(b=>b.dataset.themeValue));
  const sample=['.mf-h6','a.mf-link','.mf-fnref a','.mf-fn-label','.mf-fn-back','.mf-comment','del','mark',
    '.mf-code','.mf-code-lang','.mf-copy','.t-k','.t-c','.t-s','.t-n','.mf-table th','.mf-table tr:nth-child(2) td'];
  const toolbar=['#btn-theme','#btn-save','#st-file'];
  const readings={}, previews={}, paperDifferences={};
  for(const id of papers) {
    previews[id] = await call(async id=>{
      const a=__app;
      a.setTheme(id);
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      const swatch=document.querySelector('#theme-grid [aria-checked=true] .theme-swatch');
      const paper=getComputedStyle(a.dom.content.querySelector('.mf-p')), chip=getComputedStyle(swatch);
      const cell=a.dom.content.querySelector('.mf-table th'), outside=cell.closest('.mf-table-wrap');
      return swatch.dataset.theme===id && swatch.textContent==='轻舟' && chip.color===paper.color &&
        chip.fontFamily===paper.fontFamily && chip.backgroundColor===getComputedStyle(document.body).backgroundColor &&
        parseFloat(getComputedStyle(outside).borderTopWidth)>0 && !parseFloat(getComputedStyle(cell).borderTopWidth);
    },id);
    readings[id]=await call(contrast,[...toolbar,...sample.map(s=>'#write '+s)]);
    const diffs=await compareExport();
    if(diffs.length) paperDifferences[id]=diffs;
  }
  const failures=(selectors,rows)=>Object.entries(rows).flatMap(([id,row])=>selectors
    .filter(s=>!(row['#write '+s]>=4.5)).map(s=>[id,s,row['#write '+s]??'absent']));
  const low=failures(sample,readings);
  rec('on the first frame of each paper, controls and ink change together',
    Object.values(readings).every(row=>toolbar.every(s=>row[s]>=4.5)));
  rec('fourteen paper samples match actual fonts, ink and paper, with one table perimeter',
    papers.length===14 && Object.values(previews).every(Boolean),previews);
  rec('small print, note references, code and table rows remain legible on every paper',
    !low.length,{minimum:Math.min(...Object.values(readings).flatMap(Object.values)),low});
  rec('reopened HTML uses the same type, ink, code colours and table surfaces, with a top-aligned footnote',
    !Object.keys(paperDifferences).length,paperDifferences);
  rec('cycling through the papers leaves the CRLF manuscript, spaces and history alone',
    !await run('__app.dirty') && await current()===raw);

  await call(()=>__app.setTheme('light'));
  for(const [target,selectors] of [
    ['a.mf-link',['.mf-delimiter','.mf-delimiter-url']],
    ['.mf-comment',['.mf-comment-body','.mf-comment-delim']],
    ['.mf-fnref a',['.mf-fnref.mf-has-markers a','.mf-delimiter']]
  ]) {
    await load();
    await click('#write '+target);
    await moveAside();
    await wait(160);
    const active={};
    for (const id of papers) {
      await call(id=>__app.applyTheme(id),id);
      active[id]=await call(contrast,selectors.map(s=>'#write '+s));
    }
    const faded=failures(selectors,active);
    rec('editing '+target+' keeps its syntax readable without changing the draft',
      !faded.length && await current()===raw && !await run('__app.dirty'),faded);
    await call(()=>__app.applyTheme('light'));
  }

  await load();
  await click('#write .mf-comment[data-mf-comment-empty]');
  await sendChars('中');
  const written=await current();
  await sendKey('Z',['control']);
  const undo=await current();
  await sendKey('Y',['control']);
  const redo=await current();
  rec('empty comment icon accepts the next character between its delimiters and replays exactly',
    written===raw.replace('<!---->','<!--中-->') && undo===raw && redo===written,{written,undo,redo});
  await load();
}

module.exports = async function (flow) {
  const {win,run,wait,shot,rec,sendKey} = flow;
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const web = win.webContents, zoom = web.getZoomFactor(), size = win.getContentSize();
  const original = await call(()=>__app.settings.theme);
  try {
    web.setZoomFactor(1);
    win.setContentSize(1208,818);
    await checkInk({...flow,moveAside:()=>web.sendInputEvent({type:'mouseMove',x:3,y:4})});
    await call(()=>__app.setTheme('night'));
    await shot('paper-night');
    await call(()=>__app.dom.btnTheme.focus());
    await sendKey('Down');await wait(135);
    await shot('paper-menu');
    await sendKey('Escape');
    await call(()=>__app.setTheme('ivory'));
    web.setZoomFactor(2);
    win.setContentSize(720,522);
    await wait(245);
    await call(()=>__app.toggleTheme());
    await wait(160);
    const narrow=await call(()=>{
      const el=document.activeElement,m=document.getElementById('theme-menu');
      const r=el.getBoundingClientRect(), box=m.getBoundingClientRect();
      return {id:el.dataset.themeValue,active:el.getAttribute('aria-checked'),
        within:r.left>=box.left && r.top>=box.top-1 && r.right<=box.right+1 && r.bottom<=box.bottom+1 && box.bottom<=innerHeight+1,
        overflow:m.scrollWidth-m.clientWidth,names:[...m.querySelectorAll('.theme-name')].filter(n=>n.scrollWidth>n.clientWidth+1).length};
    });
    rec('a menu opened at 200% reveals the selected paper without horizontal clipping',
      narrow.id==='ivory' && narrow.active==='true' && narrow.within && narrow.overflow<=1 && !narrow.names,narrow);
    await shot('paper-menu-zoom');
    await sendKey('Escape');
  } finally {
    web.setZoomFactor(zoom);
    win.setContentSize(...size);
    await call(t=>{__app.closeMenus();__app.setTheme(t);},original);
    await wait(160);
  }
};
module.exports.checkInk = checkInk;
