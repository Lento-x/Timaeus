/* A choice replaces one verified source range. Neither choosing a library
 * nor showing/cancelling suggestions is an edit. */
(function (global) {
  'use strict';
  const {MF} = global, links = MF.noteLinks;
  const liveTypes = /^(paragraph|heading|list|quote|table|footnote)$/;

  function sourceRange(app,completion) {
    const pane = app.sourcePane, cm = pane.cm;
    if (pane.composing || cm.listSelections().length!==1) return null;
    const a = cm.getCursor('from'), b = cm.getCursor('to');
    if (a.line!==b.line) return null;
    if (completion && (a.ch!==b.ch || !cm.getLine(a.line).slice(Math.max(0,a.ch-242),a.ch).includes('[['))) return null;
    const opts = app.renderOpts();
    const rawText = cm.getValue('\n');
    const {li,blocks} = MF.lex(rawText,opts);
    const block = blocks.find(b=>b.start<=a.line && b.end>a.line);
    const valid = pane.selectionCheck();
    if (!block || block.type==='blank') {
      if (cm.getLine(a.line).trim()) return null;
      return {raw:cm.getLine(a.line),from:a.ch,to:b.ch,base:a.line,opts,valid};
    }
    if (!liveTypes.test(block.type)) return null;
    const raw = MF.blockText(li,block), left = li.lineStart(a.line)-li.lineStart(block.start);
    const from = left+a.ch, to = left+b.ch;
    const map = MF.containers.textMap(block,MF.blockSyntax.body(raw),opts);
    const run = map.runs.find(r=>r?.toInline(from)!=null && r.toInline(to)!=null);
    if (!run) return null;
    return {raw,from,to,base:block.start,run,opts,valid};
  }

  function inspect(slot,completion=false) {
    const {raw,opts,run} = slot;
    let {from,to} = slot;
    if (!run) return completion ? null : {...slot,label:''};
    const parsed = {...opts,live:false,katex:false,noteTokens:true,noteLinks:true};
    let query,alias;
    if (completion) {
      if (from!==to) return null;
      const match = /\[\[([^\[\]\r\n]{0,240})$/.exec(raw.slice(Math.max(0,from-242),from));
      if (!match) return null;
      from -= match[0].length;
      if (from<run.at || /[!\[]/.test(raw.charAt(from-1)) || raw.slice(to,to+2)===']]') return null;
      const prefix = raw.slice(run.at,from);
      // A single escaped opening bracket, unfinished destination, code span
      // or math span must not start a completion.
      if (/(?:^|[^\\])(?:\\\\)*\\$|\]\([^)\n]*$/.test(prefix)) return null;
      const unescaped = prefix.replace(/\\./g,'');
      if ((unescaped.match(/`+/g)||[]).length%2 || opts.math!==false && (unescaped.match(/\$/g)||[]).length%2) return null;
      // The live editor protects typed punctuation (e.g. an underscore)
      // with a Markdown escape. Decode for look-up only. The original
      // spelling remains in the document on Escape and in undo history.
      [query,alias] = match[1].replace(/\\([_*~$<>`|\\])/g,'$1').split('|');
    }
    const first = run.toInline(from), last = run.toInline(to);
    if (first==null || last==null || last<first) return null;
    let existing, blocked = false;
    function walk(nodes,start) {
      for (const n of nodes) {
        const end = start+n.raw.length;
        if (first<end && last>start) {
          if (n.type==='link' && !completion && first>=start && last<=end) {
            const label = n.raw.slice(1,n.raw.length-n.close.length);
            const at = n.destination ? end-n.close.length+1+n.destination.prefix.length : null;
            existing = {label,kind:n.ref?'reference':'inline',url:n.destination?.url ?? opts.refs?.[n.ref]?.url,
              title:n.ref ? opts.refs?.[n.ref]?.title : n.destination?.title,
              at:at==null?null:run.toRaw(at),from:run.toRaw(start),to:run.toRaw(end)};
          } else if (['code','rawHtml','link','atom','escape','break'].includes(n.type)) {
            if (n.type!=='escape' || completion && start<=first) blocked = true;
          } else if (n.children) {
            const lo = start+n.open.length, hi = end-n.close.length;
            if (!(first>=lo && last<=hi || first<=start && last>=end)) blocked = true;
            walk(n.children,lo);
          }
        }
        start = end;
      }
    }
    walk(MF.inlineTree(run.src,parsed),0);
    if (blocked) return null;
    if (!completion && !existing && run.src.includes('[[')) {
      const wiki = links.analyze(run.src,opts).uses.find(u=>u.kind==='wiki' && first>=u.from && last<=u.to);
      if (wiki) existing = {...wiki,from:run.toRaw(wiki.from),to:run.toRaw(wiki.to)};
    }
    if (existing) {
      if (existing.from==null || existing.to==null || existing.kind==='inline' && existing.at==null) return null;
      return {...slot,existing,from:existing.from,to:existing.to,label:existing.label};
    }
    if (/[!\[]/.test(raw.charAt(from-1)) && from>run.at) return null;
    const label = completion ? '' : raw.slice(from,to);
    if (/[\r\n]/.test(label)) return null;
    return {...slot,from,to,label,query,alias};
  }

  function capture(app,completion) {
    if (app.editor.composing || app.sourcePane?.composing) return null;
    const source = app.sourcePane?.active;
    let slot;
    if (source) slot = sourceRange(app,completion);
    else {
      slot = app.editor.noteSelection();
      if (slot) {
        const bounds = app.editor.selectionBounds(true);
        const same = (p,q) => p && q && p.blockId===q.blockId && p.charOffset===q.charOffset && p.bias===q.bias;
        slot.valid = () => {
          if (!app.editor.isCurrentEdit(slot.draft)) return false;
          const current = app.editor.selectionBounds(true);
          return current && bounds && same(current.start,bounds.start) && same(current.end,bounds.end) &&
            current.reversed===bounds.reversed;
        };
        slot.base = app.doc.sourceLineOf(slot.first)-1;
      }
    }
    if (!slot) return null;
    return inspect({...slot,source,path:app.filePath,docId:app._docId,mode:app.mode},completion);
  }
  function plan(slot,url,name) {
    const {raw,from,to,existing,alias,opts} = slot;
    const label = existing?.kind==='wiki' ? links.literal(existing.label) : slot.label || links.literal(alias || name);
    if (!url || !label || /[\r\n]/.test(label+url)) return null;
    // Don't enclose a possible reference label in a second link. Its
    // definition can still be added later, after this selection is gone.
    if (!existing && slot.label && /\[[^\]]*\]/.test(label.replace(/\\./g,''))) return null;
    let insert = '['+label+']('+url+')';
    if (existing?.kind==='reference') {
      // A definition may also serve other links or images. Change only the
      // selected occurrence, carrying its title with it.
      if (existing.url===url) return {insert:raw.slice(from,to),next:raw,caret:to};
      if (existing.title) {
        const quote = existing.title.includes('"') ? "'" : '"';
        if (existing.title.includes(quote) || /[\r\n]/.test(existing.title)) return null;
        insert = '['+label+']('+url+' '+quote+existing.title+quote+')';
      }
    }
    if (existing?.kind==='inline') {
      const {at} = existing;
      if (raw.slice(at,at+existing.url.length)!==existing.url) return null;
      insert = raw.slice(from,at)+url+raw.slice(at+existing.url.length,to);
    }
    // New links must also be readable by the standard reader with all
    // note-specific parsing turned off.
    for (const noteLinks of [true,false]) {
      const parsed = MF.inlineTree(insert,{...opts,noteTokens:true,noteLinks,live:false,katex:false});
      if (parsed.length!==1 || parsed[0].type!=='link' || parsed[0].destination?.url!==url) return null;
    }
    const next = raw.slice(0,from)+insert+raw.slice(to);
    return {insert,next,caret:from+insert.length};
  }
  function valid(app,slot) {
    return app._docId===slot.docId && app.filePath===slot.path && app.mode===slot.mode &&
      !app.editor.composing && !app.sourcePane?.composing && slot.valid();
  }
  function apply(app,slot,url,name) {
    if (!valid(app,slot)) {
      app.toast('文稿或选区已变化，未插入链接。');
      return false;
    }
    const result = plan(slot,url,name);
    if (!result) {
      app.toast('无法完整保留这段文字，请缩小选区或在源码中编辑。');
      return false;
    }
    const {insert,next,caret} = result;
    const {source,raw,base,from,to,first,draft} = slot;
    if (next===raw) return true;
    const head = new MF.LineIndex(next).position(caret,base);
    if (source) {
      const cm = app.sourcePane.cm, lines = new MF.LineIndex(raw);
      cm.operation(()=>{
        cm.replaceRange(insert,lines.position(from,base),lines.position(to,base),'note-link');
        cm.setCursor(head);
      });
      cm.focus();
      return true;
    }
    const editor = app.editor;
    editor.syncRichHistoryCaret(editor.activeView());
    return editor.transact({first,draft,raw:next,apply:true},
      ()=>editor.restoreSourcePosition({source:[{anchor:head,head}],primary:0}));
  }
  MF.noteInsert = {capture,inspect,plan,apply,valid};
  if (typeof module!=='undefined' && module.exports) module.exports = MF.noteInsert;
})(typeof window!=='undefined'?window:globalThis);
