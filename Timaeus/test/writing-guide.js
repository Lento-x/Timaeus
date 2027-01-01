'use strict';

// Guide examples are real Markdown. All operations below remain in the
// dialog, including the expandable miniature and the selected example.
module.exports = async function ({run,rec,sendKey,sendChars,wait}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const raw='河上起了雾。\r\n\r\n末段。';
  await call(async text=>{
    const a=__app;
    await a.openText(text,'晚秋.md',null);
    a.editor.enter(0);
    const t=a.editor.activeView().querySelector('p').firstChild;
    getSelection().setBaseAndExtent(t,4,t,2);
    a.toggleSettings();
    document.getElementById('settings-tab-markdown').click();
    document.querySelector('[data-guide="syntax"]').click();
  },raw);
  const pages=await call(()=>{
    const body=__app.dom.helpBody;
    const count=()=>body.querySelectorAll('.guide-source').length;
    const markdown=count(), text=body.textContent;
    const basics=['Ctrl+Alt+V','[^岸]:','![','./书目.md','**','~~~mermaid','Base64','F2'].every(s=>text.includes(s));
    const tab=document.querySelector('#help-modal [data-help-cat=html]');
    tab.focus();
    tab.click();
    const examples=Array.from(body.querySelectorAll('.guide-source'),p=>p.textContent).join('\n');
    const tags='a br hr img ruby rp rt sub sup mark u em i b strong s del ins code dl dt dd figure figcaption details summary'.split(' ');
    return {markdown,basics,html:count(),missing:tags.filter(t=>!new RegExp('<'+t+'[ >]').test(examples)),
      safe:!body.querySelector('img,iframe,script,style,svg,object,video,[onclick],a[href]'),
      inert:!!body.querySelector('.guide-reading .mf-inline-html-raw')&&!body.querySelector('span[style*="red"]'),
      noOverflow:body.scrollWidth<=body.clientWidth+1};
  });
  rec('Both writing pages include usable source without fetching media or applying example styles',
    pages.markdown>=15&&pages.basics&&pages.html>=15&&!pages.missing.length&&pages.safe&&pages.inert&&pages.noOverflow,pages);
  await sendKey('/');
  await sendChars('details');
  const snippet=await call(()=>{
    const body=__app.dom.helpBody, details=body.querySelector('details');
    const title=details?.querySelector('summary');
    title?.click();
    const source=body.querySelector('pre.guide-source');
    source?.focus();
    return {selected:!!source&&getSelection().toString()===source.textContent,
      opened:!!details?.open,hasText:details?.textContent.includes('微雨'),
      results:body.querySelectorAll('.guide-source').length};
  });
  rec('Keyboard search opens the fold example, and focusing an example selects the complete snippet',
    snippet.selected&&snippet.opened&&snippet.hasText&&snippet.results===2,snippet);
  await sendKey('Escape');
  const returned=await call(()=>__app.isSettingsOpen()&&document.activeElement.dataset.guide==='syntax');
  await call(()=>document.querySelector('[data-guide="html"]').click());
  const direct=await call(()=>!__app.dom.helpFilter.value&&!!__app.dom.helpBody.querySelector('ruby'));
  await sendKey('Escape');
  await sendKey('Escape');
  await wait(50);
  const stable=await call(text=>({draft:__app.readDraft()===text&&!__app.dirty,
    selection:getSelection().toString(),backward:getSelection().anchorOffset>getSelection().focusOffset}),raw);
  rec('Preferences open either guide and return through the same control to the original selection',
    returned&&direct&&stable.draft&&stable.selection===raw.slice(2,4)&&stable.backward,{returned,direct,stable});
};
