/* Reading history travels with a jump, even if another window owns the
 * destination. All marks are source coordinates, separate from undo. */
(function (global) {
  'use strict';
  const {MF,PF} = global;
  const links = MF.noteLinks, {same,element,problems} = MF.associations;
  const clean = app => !MF.DocumentSession.needsDecision(app);
  const composing = MF.DocumentSession.isComposing;
  function lineText(app,line) {
    const i = app.doc.sourceLines.indexAt(line);
    const raw = app.doc.searchTextAt(i) || '';
    const part = new MF.LineIndex(raw), relative = line-app.doc.sourceLineOf(i)+1;
    if (relative<0 || relative>=part.count) return '';
    return raw.slice(part.lineStart(relative),part.lineEnd(relative));
  }
  function mark(app) {
    if (!app.filePath) return null;
    const source = app.sourcePane?.active;
    const position = source ? app.sourcePane.livePosition() : app.editor.sourcePosition(app.editor.livePosition());
    const {id,...page} = source ? {} : app.pageLocation();
    const cursor = position?.source[position.primary||0]?.head;
    const line = cursor?.line ?? (page.line||1)-1;
    const ch = Math.max(0,(cursor?.ch||0)-38);
    const context = lineText(app,line).slice(ch,ch+86);
    return {path:app.filePath,mode:app.mode,digest:app.fileVersion?.digest,dirty:!clean(app),
      position,page,line,ch,context};
  }
  function restore(app,m) {
    let position = m.position;
    if (m.dirty || !clean(app) || app.fileVersion?.digest!==m.digest) {
      if (!m.context || lineText(app,m.line).slice(m.ch,m.ch+m.context.length)!==m.context) {
        const text = app.doc.serialize(), at = m.context ? text.indexOf(m.context) : -1;
        if (at>=0 && at===text.lastIndexOf(m.context)) {
          const line = new MF.LineIndex(text).position(at).line;
          const shift = p => ({...p,line:p.line+line-m.line});
          if (position) position = {...position,source:position.source.map(({anchor,head})=>({anchor:shift(anchor),head:shift(head)}))};
          else m = {...m,page:{...m.page,line:line+1}};
        } else {
          app.toast('原句已变化，已返回原来行号附近。');
          const head = {line:Math.min(m.line,app.doc.totalSourceLines()-1),ch:0};
          position = {source:[{anchor:head,head}],primary:0,reading:true};
        }
      }
    }
    if (app.sourcePane?.active) {
      if (position) app.sourcePane.restorePosition(position);
      else app.sourcePane.goto(m.line);
      app.sourcePane.cm.focus();
    } else {
      app.focusReader();
      if (position && !position.reading) app.editor.restoreSourcePosition(position);
      else if (m.page.scroll!=null) app.restorePage(m.page);
      else if (position) app.editor.restoreSourcePosition(position);
    }
  }
  function currentUse(app,row) {
    if (clean(app) && row.digest && row.digest===app.fileVersion?.digest) return row;
    const {uses} = links.analyze(app.doc.serialize(),app.settings);
    const candidates = uses.filter(u=>u.label===row.label && u.url===row.url && u.kind===row.kind);
    if (candidates.length===1) return candidates[0];
    const exact = candidates.filter(u=>u.before===row.before && u.after===row.after);
    return exact.length===1 ? exact[0] : null;
  }
  function linkFor(app,node) {
    if (!node || node.closest('.mf-html, .mf-code, .mf-fnref, .mf-fn-back')) return null;
    if (node.classList.contains('mf-wiki')) {
      const use = links.analyze(node.textContent,app.settings).uses[0];
      return use?.kind==='wiki' ? use : null;
    }
    const url = MF.inline.sourceUrl(node,app.renderOpts());
    // The real footnote controls are excluded above. A written fragment can
    // be the name of a chapter even when it looks like an internal ID.
    if (!links.isNoteUrl(url)) return null;
    const target = links.resolve(app.filePath,url);
    return target ? {target,url} : null;
  }
  function sourceUse(app,e) {
    if (!app.sourcePane?.active || composing(app) || !e.target.closest('.CodeMirror-line')) return;
    const cm = app.sourcePane.cm;
    const p = cm.coordsChar({left:e.clientX,top:e.clientY},'window');
    if (p.outside) return;
    const offset = cm.indexFromPos(p);
    const use = links.analyze(cm.getValue('\n'),app.settings).uses.find(u=>u.from<=offset && offset<u.to);
    if (!use) return;
    return use.kind==='wiki' ? use : {...use,target:links.resolve(app.filePath,use.url)};
  }
  function locate(app,target) {
    const {fragment} = target;
    let row = target.row, idx = 0, ch = 0;
    if (row) {
      row = currentUse(app,row);
      if (!row) { app.toast('引用内容已变化，未能确定原句。'); return false; }
      idx = app.doc.sourceLines.indexAt(row.line);
      ch = row.ch;
    } else if (fragment) {
      const h = links.heading(links.headingTable(MF.outline.headings(app.doc)),fragment);
      idx = h ? h.idx : target.localAnchor ? MF.elementAnchorIndex(app,fragment) : -1;
      if (idx < 0) {
        app.toast('已打开《'+links.basename(app.fileName)+'》，未找到小节“'+fragment+'”。');
        return false;
      }
    }
    if (app.sourcePane?.active) {
      const pane = app.sourcePane, line = row?.line ?? app.doc.sourceLineOf(idx)-1;
      pane.goto(line,true,ch);
      const handle = pane.cm.addLineClass(line,'background','note-landed');
      setTimeout(()=>{ if (pane.active && handle) pane.cm.removeLineClass(handle,'background','note-landed'); },1250);
    } else {
      app.editor.clearDocSelection(false);
      const selection = global.getSelection();
      if (app.content.contains(selection.anchorNode)) selection.removeAllRanges();
      const container = app.virt.scrollToIndex(idx,row?'center':'start');
      let highlight = container;
      if (row && container) {
        const nodes = [...container.querySelectorAll(row.kind==='wiki'?'.mf-wiki':'a.mf-link')];
        const found = nodes.filter(n=>linkFor(app,n)?.url===row.url)[row.ordinal||0];
        if (found) {
          highlight = found;
          found.scrollIntoView({block:'nearest'});
        }
      }
      if (highlight && (row || fragment)) {
        highlight.classList.add('note-landed');
        setTimeout(()=>highlight.classList.remove('note-landed'),1250);
      }
      app.focusReader();
    }
    return true;
  }

  MF.noteNavigation = notes => {
    const {app} = notes;
    const events = new AbortController();
    let history = {back:[],next:[]}, sequence = 0, opening, queued = Promise.resolve();
    let hover, hoverTimer, peek;
    function dismiss() {
      hover = null;
      clearTimeout(hoverTimer);
      peek?.remove();
      peek = null;
    }
    function install(next) {
      history = next;
      // Reuse the existing Return control. A newer outline/footnote jump
      // remains ahead of this item on the document's own trail.
      app._trail = app._trail.filter(x=>!x.association);
      if (history.back.length) app._trail.push({association:true});
      app.dom.back.classList.toggle('hidden',!app._trail.length);
    }
    function reset() {
      sequence++;
      dismiss();
      install({back:[],next:[]});
    }
    async function arrive(target,history,valid,opened) {
      if (!valid() || composing(app)) return false;
      // An untitled draft has no cross-file mark. Its own reading trail
      // can still take the author back to the exact source selection.
      let origin;
      if (!app.filePath && !target.path && target.fragment) {
        origin = app.beginNavigation(null);
        if (!origin) return false;
      } else if (!app.commitActiveEdit()) return false;
      if (target.mark && app.mode!==target.mark.mode) await app.setMode(target.mark.mode);
      if (!valid()) return false;
      if (app.finder?.isOpen()) app.finder.close(false);
      let located = true;
      if (target.mark) restore(app,target.mark);
      else located = locate(app,target);
      if (!located && !opened) {
        if (origin?.context) app.editor.restoreStructuralCaret(origin.context);
        return false;
      }
      install(history);
      if (origin) app.rememberOrigin(origin);
      return true;
    }
    async function jump(target,direction,ticket) {
      dismiss();
      if (sequence!==ticket || app.notes!==notes || composing(app) || app._modalResolve || app._panel) return false;
      const file = target.path, local = same(file,app.filePath) || !file && target.fragment;
      if (!local && !file) return false;
      const origin = mark(app);
      const next = {back:history.back.slice(),next:history.next.slice()};
      if (direction<0) next.back.pop();
      else if (direction>0) next.next.pop();
      else next.next = [];
      if (origin) {
        const stack = direction<0 ? next.next : next.back;
        stack.push(origin);
        if (stack.length>32) stack.shift();
      }
      const valid = () => app.notes===notes && ticket===sequence;
      if (!local) {
        const docId = app._docId;
        const result = await notes.request('route',{file,history:next,target,newWindow:target.newWindow || !clean(app)});
        if (!result || !valid() || docId!==app._docId) return false;
        if (!result.here) return !!result.arrived;
        opening = file;
        try {
          const ok = await app.openPath(file,{skipFocusOther:true});
          if (!ok || !same(app.filePath,file)) return false;
        } finally { opening = null; }
      }
      return arrive(target,next,valid,!local);
    }
    function go(target,direction=0) {
      const ticket = ++sequence;
      queued = queued.then(()=>jump(target,direction,ticket)).catch(()=>{
        if (ticket===sequence) app.toast('无法定位这条链接，请检查文件和小节。','error');
        return false;
      });
      return queued;
    }
    function travel(direction) {
      const m = (direction<0 ? history.back : history.next).at(-1);
      return m ? go({path:m.path,mark:m},direction) : false;
    }
    async function receive(packet) {
      if (packet.epoch!==notes.state.epoch || !same(packet.file,app.filePath)) {
        return notes.request('arrived',{id:packet.id,ok:false});
      }
      let ok = false;
      const ticket = ++sequence;
      try {
        if (!app._panel && !app._modalResolve && !composing(app)) {
          ok = await arrive(packet.target,packet.history,()=>ticket===sequence && same(app.filePath,packet.file),true);
        } else app.toast('完成当前输入或对话后，请重新定位。');
      } finally { await notes.request('arrived',{id:packet.id,ok}); }
    }
    async function resolve(use) {
      if (use.kind!=='wiki') return use.target;
      if (!notes.active || !app.filePath) return {problem:'unknown'};
      return notes.request('resolve',{use,file:app.filePath});
    }
    async function follow(use,newWindow=false) {
      const doc = app._docId;
      let target = await resolve(use);
      if (doc!==app._docId || app.notes!==notes || !target) return false;
      if (target.problem==='ambiguous' && notes.picker) {
        const chosen = await notes.picker.choose(target.candidates);
        if (!chosen || doc!==app._docId || app.notes!==notes) return false;
        target = {path:chosen.path,fragment:use.url.split('#')[1]};
      }
      if (target.problem && target.problem!=='section') {
        app.toast((problems[target.problem]||'无法定位')+' · '+use.url);
        return false;
      }
      if (use.url?.startsWith('#')) return go({...target,newWindow,localAnchor:true});
      return go({...target,newWindow});
    }
    async function preview(node,use,token) {
      const target = await resolve(use);
      if (!target || token!==hover || target.problem && target.problem!=='section') return;
      let result;
      if (same(target.path,app.filePath) || !target.path && target.fragment) {
        const text = notes.draft();
        if (text==null) return;
        const h = target.fragment && links.heading(links.analyze(text,app.settings,true).headings,target.fragment);
        const start = h ? new MF.LineIndex(text).lineStart(h.line) : 0;
        result = !h && target.fragment ? {problem:'section'} : {text:text.slice(start,start+550)};
      } else result = await notes.request('preview',{file:target.path,fragment:target.fragment,url:use.url},true);
      if (!result || token!==hover || !node.isConnected || result.problem && result.problem!=='section') return;
      peek = element('aside','note-preview');
      peek.setAttribute('role','tooltip');
      peek.append(element('strong','',target.rel || target.path || app.fileName),
        element('p','',result.problem?'未找到小节“'+target.fragment+'”':result.text||'空白笔记'));
      document.body.append(peek);
      const r = node.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight;
      peek.style.left = Math.max(10,Math.min(r.left,global.innerWidth-w-10))+'px';
      peek.style.top = Math.max(10,r.bottom+h+12<global.innerHeight?r.bottom+8:r.top-h-8)+'px';
    }
    function listen() {
      const {signal} = events;
      const selector = 'a.mf-link,.mf-wiki';
      const source = document.getElementById('source-pane');
      source.addEventListener('mousedown',e=>{
        if ((!e.ctrlKey && !e.metaKey) || e.button!==0) return;
        const use = sourceUse(app,e);
        if (!use) return;
        e.preventDefault(); e.stopImmediatePropagation();
        follow(use,e.shiftKey);
      },{signal,capture:true});
      source.addEventListener('mousemove',e=>{
        if (e.target===hover?.node && peek && (e.ctrlKey || e.metaKey)) return;
        dismiss();
        if (!e.ctrlKey && !e.metaKey) return;
        const token = hover = {node:e.target};
        hoverTimer = setTimeout(()=>{
          const use = sourceUse(app,e);
          if (use) preview(e.target,use,token);
        },300);
      },{signal});
      source.addEventListener('mouseleave',dismiss,{signal});
      source.addEventListener('scroll',dismiss,{signal,capture:true,passive:true});
      app.content.addEventListener('click',e=>{
        const node = e.target.closest(selector);
        if (!node || !(e.ctrlKey || e.metaKey || e.isTrusted && e.detail===0 && node===document.activeElement)) return;
        const use = linkFor(app,node);
        if (!use) return;
        e.preventDefault(); e.stopImmediatePropagation();
        follow(use,e.shiftKey);
      },{capture:true,signal});
      app.content.addEventListener('mousemove',e=>{
        if (notes.active) return;
        const node = (e.ctrlKey||e.metaKey) && e.target.closest(selector);
        if (node && hover?.node===node) return;
        dismiss();
        const use = node && linkFor(app,node);
        if (!use) return;
        const token = hover = {node};
        hoverTimer = setTimeout(()=>preview(node,use,token),290);
      },{signal});
      app.content.addEventListener('mouseleave',dismiss,{signal});
      app.dom.scroller.addEventListener('scroll',dismiss,{signal,passive:true});
      global.addEventListener('blur',dismiss,{signal});
      document.addEventListener('keyup',e=>{ if (!e.ctrlKey && !e.metaKey) dismiss(); },{signal});
      document.addEventListener('keydown',e=>{
        if (e.key==='Escape') dismiss();
        if (composing(app) || e.isComposing || e.keyCode===229 || app._modalResolve || app._panel ||
            app.openMenu || !e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return;
        if (e.key==='ArrowRight' && history.next.length || e.key==='ArrowLeft' && app._trail.at(-1)?.association) {
          e.preventDefault(); e.stopPropagation();
          travel(e.key==='ArrowRight'?1:-1);
        }
      },{signal,capture:true});
      return PF.onNoteRoute(receive);
    }
    return {go,travel,listen,reset,follow,linkFor:node=>linkFor(app,node),
      opened() { if (!same(opening,app.filePath)) reset(); dismiss(); },
      dispose() { events.abort(); reset(); }
    };
  };
})(window);
