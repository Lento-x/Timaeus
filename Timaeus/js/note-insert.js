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
    const syntax = app.renderOpts();
    const rawText = cm.getValue('\n');
    const {li,blocks} = MF.lex(rawText,syntax);
    const index = blocks.findIndex(b=>b.start<=a.line && b.end>a.line);
    const block = blocks[index];
    // The source editor can already contain a new or edited definition.
    const opts = {...syntax,refs:MF.collectRefDefs(li,blocks)};
    const valid = pane.selectionCheck();
    if (!block || block.type==='blank') {
      const raw = cm.getLine(a.line);
      if (raw.trim()) return null;
      const prefix = raw.slice(0,a.ch);
      if (MF.RE.indent4.test(prefix)) {
        // Four spaces can start code or continue the preceding paragraph,
        // list or footnote. Ask the block reader before offering a link.
        const previous = blocks[index-1];
        if (!previous || !liveTypes.test(previous.type)) return null;
        const before = rawText.slice(li.lineStart(previous.start),li.lineStart(a.line)+a.ch);
        if (!links.analyze(before+'[x](#x)',opts).uses.some(u=>u.from===before.length)) return null;
      }
      return {raw,from:a.ch,to:b.ch,base:a.line,opts,valid};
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
  // A preceding escape or reference label can consume the opening bracket.
  // Verify this occurrence, including links inside an emphasis span.
  function linkAt(nodes,offset,insert,url) {
    for (const node of nodes) {
      if (offset < node.raw.length) {
        if (node.type==='link') return offset===0 && node.raw===insert && node.destination?.url===url;
        return node.children && node.type!=='rawHtml' && linkAt(node.children,offset-node.open.length,insert,url);
      }
      offset -= node.raw.length;
    }
    return false;
  }
  function plan(slot,url,name) {
    const {raw,from,to,existing,alias,opts,run} = slot;
    const src = run ? run.src : raw;
    const start = run ? run.toInline(from) : from, end = run ? run.toInline(to) : to;
    if (start==null || end==null) return null;
    const selected = run?.cell && !existing && slot.label ? src.slice(start,end) : slot.label;
    const label = existing?.kind==='wiki' ? links.literal(existing.label) : selected || links.literal(alias || name);
    if (!url || !label || /[\r\n]/.test(label+url)) return null;
    // Don't enclose a possible reference label in a second link. Its
    // definition can still be added later, after this selection is gone.
    if (!existing && slot.label && /\[[^\[\]]*\]/.test(label.replace(/\\./g,''))) return null;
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
      const at = run ? run.toInline(existing.at) : existing.at;
      if (at==null || src.slice(at,at+existing.url.length)!==existing.url) return null;
      insert = src.slice(start,at)+url+src.slice(at+existing.url.length,end);
    }
    // Require a Markdown link in context with note extensions off.
    const candidate = src.slice(0,start)+insert+src.slice(end);
    const parsed = MF.inlineTree(candidate,{...opts,noteTokens:true,noteLinks:false,live:false,katex:false});
    if (!linkAt(parsed,start,insert,url)) return null;
    // The inline parser sees literal pipes and LF. Restore only the changed
    // range with the table escapes, original newlines and container prefixes.
    if (run && (run.cell || insert.includes('\n'))) {
      const mapped = run.replace(candidate);
      if (mapped==null) return null;
      insert = mapped.slice(from-run.at,mapped.length-(run.end-to));
    }
    const next = raw.slice(0,from)+insert+raw.slice(to);
    return {insert,next,caret:from+insert.length};
  }
  function valid(app,slot) {
    return app._docId===slot.docId && app.filePath===slot.path && app.mode===slot.mode &&
      !app.editor.composing && !app.sourcePane?.composing && slot.valid();
  }
  // Inserting text in an earlier heading can renumber a later namesake.
  // Resolve the chosen line after this edit without touching existing URLs.
  function localPlan(slot,name,edit,{section,headings}) {
    const {base,opts,run} = slot;
    const target = headings?.findIndex(h=>h.line===section.line) ?? -1;
    if (target<0 || headings[target].text!==section.text || headings[target].slug!==section.slug) return null;
    if (!run?.heading || run.owner || base>section.line) return edit;
    const at = headings.findIndex(h=>h.line===base);
    if (at<0) return null;
    const label = next => {
      const blocks = MF.relex(MF.blockSyntax.body(next),base,true,opts);
      return blocks.length===1 && blocks[0].type==='heading' ? MF.headingText(blocks[0],opts.refs) : null;
    };
    const text = label(edit.next);
    if (text==null) return null;
    if (text===(headings[at].anchorText ?? headings[at].text)) return edit;
    const prefix = headings.slice(0,target+1);
    prefix[at] = {...prefix[at],anchorText:text};
    const slug = links.headingTable(prefix)[target].slug;
    if (!slug) return null;
    if (slug===section.slug) return edit;
    const adjusted = plan(slot,links.address(slot.path,slot.path,slug),name);
    return adjusted && label(adjusted.next)===text ? adjusted : null;
  }
  function apply(app,slot,url,name,local) {
    if (!valid(app,slot)) {
      app.toast('文稿或选区已变化，未插入链接。');
      return false;
    }
    let result = plan(slot,url,name);
    if (!result) {
      app.toast(slot.from===slot.to || slot.query!=null
        ? '这里的 Markdown 会让链接失效。请换个位置，或手写链接。'
        : '无法完整保留这段文字，请缩小选区或在源码中编辑。');
      return false;
    }
    if (local) {
      result = localPlan(slot,name,result,local);
      if (!result) {
        app.toast('小节地址已变化，未插入链接。请按当前文稿重新选择。');
        return false;
      }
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
