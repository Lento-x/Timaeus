'use strict';
const fs = require('node:fs'), path = require('node:path');

module.exports = async function ({run,rec,dir}) {
  const root = fs.mkdtempSync(path.join(dir,'来处 # '));
  const call = (fn,...args)=>run('('+fn+')(...'+JSON.stringify(args)+')');
  const settings = await call(()=>{
    const a = __app, previous = {noteLinks:a.settings.noteLinks,autoSave:a.settings.autoSave,html:a.settings.html};
    Object.assign(a.settings,{noteLinks:true,autoSave:false,html:true});
    a.syncAssociations();
    return previous;
  });
  const target = './乙.md#节';
  fs.writeFileSync(path.join(root,'乙.md'),'# 节\n\n渡口。');
  const l = word=>'['+word+']('+target+')';
  const say = l('同'), both = '甲说'+say+'。乙说'+say+'。';
  const cases = [
    ['内联','读 <em>'+l('前')+'</em> 和 '+l('后')+'。',0,'后'],
    ['别名','见 <strong>[一][图]</strong> 和 [二][图]。\n\n[图]: '+target,0,'二'],
    ['顺序','读 <span>'+l('前')+'</span> 和 '+l('中')+'，以及 '+l('后')+'。',1,'后'],
    ['引用','> 见 <em>'+l('前')+'</em> 和 '+l('后')+'。',0,'后'],
    ['表格','| 甲 | 乙 |\n|---|---|\n| <em>'+l('前')+'</em> | '+l('后')+' |',0,'后'],
    ['重名',both,1,'同'],
    ['全同仍在','甲说'+say+'。\n\n甲说'+say+'。',1,'同'],
    ['全同删除','甲说'+say+'。\n\n甲说'+say+'。',0,null,'前言。'],
    ['变后重复','甲说'+say+'。',0,null,'甲说'+say+'。\n\n甲说'+say+'。'],
    ['改后删除',both,0,null,'乙说'+say+'。'],
    ['已经换句','甲说'+say+'。',0,null,'丙说'+say+'。'],
    ['原句移动','甲说'+say+'。\n\n别处。',0,'同','前言。\n\n甲说'+say+'。'],
    ['已无原句','甲说'+say+'。',0,null,'全文都改了。']
  ];
  const {Library} = require('../electron/note-library');
  const library = new Library(root,{html:true},()=>{});
  const pathFor = title=>path.join(root,title+'.md');
  try {
    for (const [title,raw] of cases) fs.writeFileSync(pathFor(title),raw,{flag:'wx'});
    await library.start();
    const {incoming} = library.relations(pathFor('乙'));
    for (const mode of ['live','source']) for (const [title,raw,use,want,edit] of cases) {
      const file = pathFor(title);
      const row = incoming.filter(r=>r.path===file)[use];
      if (!row?.url) throw Error('Missing backlink '+title);
      const result = await call(async(file,mode,row,edit)=>{
        const a = __app;
        await a.setMode('live');
        if (!await a.openDoc(await PF.read(file))) throw Error('Open failed');
        if (edit!=null) a.applyEdit(0,edit+(a.doc.blocks.length>1?'\n':''));
        if (mode==='source') await a.setMode(mode);
        const body = a.readDraft(), recent = MF.noteLinks.analyze(body,a.settings).uses;
        const tag = edit==null ? row : recent.find(r=>r.label===row.label&&r.before===row.before&&r.after===row.after);
        const ok = await a.notes.navigation.go({path:file,row});
        const landed = a.dom.content.querySelector('.note-landed');
        const ch = mode==='source' ? a.sourcePane.cm.getCursor() : null;
        return {ok,hit:landed?.textContent,exact:ch&&tag?ch.line===tag.line&&ch.ch===tag.ch:null,
          nth:[...a.dom.content.querySelectorAll("a.mf-link")].indexOf(landed),
          ch,toast:a.dom.toast.textContent,same:a.readDraft()===body};
      },file,mode,row,edit);
      rec('backlink '+mode+' '+title,result.same&&(want==null ?
        !result.ok&&result.toast.includes('未能确定原句') :
        result.ok&&(mode==='source' ? result.exact : result.hit===want&&(want!=='同'||result.nth===use)))&&
          fs.readFileSync(file,'utf8')===raw,result);
    }
    const file = pathFor('内联');
    const [stale] = library.relations(file,'前记。\n\n[待重写](./失联.md)').issues;
    for (const mode of ['live','source']) {
      const refused = await call(async(file,mode,row)=>{
        const a = __app;
        await a.openDoc(await PF.read(file));
        await a.setMode(mode);
        return !await a.notes.navigation.go({path:file,row})&&!a.dirty&&
          a.dom.toast.textContent.includes('未能确定原句');
      },file,mode,stale);
      rec('draft-only issue expires after undo '+mode,refused&&!stale.digest,refused);
    }
  } finally {
    library.close();
    await call(async previous=>{
      const a = __app;await a.setMode('live');await a.openText('','空页.md',null);
      Object.assign(a.settings,previous);a.syncAssociations();
    },settings);
  }
};
