/* Ctrl+K and literal [[ share the same candidates. Only a confirmed choice
 * replaces text. Inline suggestions leave input and composition with the editor. */
(function (global) {
  'use strict';
  const {MF} = global, links = MF.noteLinks, insert = MF.noteInsert;
  const {element,button,same,problems} = MF.associations;
  const $ = id => document.getElementById(id);
  const matches = (value,q) => value.toLowerCase().includes(q.trim().toLowerCase());
  const unsafe = '请在同一段或同一单元格选择连续的正文，避开代码、公式和链接边界。';

  function listBox(node,pick,drill) {
    let items = [], index = -1;
    function select(at) {
      if (!items.length) return;
      const options = node.querySelectorAll('[role=option]');
      options[index]?.setAttribute('aria-selected','false');
      index = (at+items.length)%items.length;
      options[index].setAttribute('aria-selected','true');
      options[index].scrollIntoView({block:'nearest'});
    }
    function key(e) {
      if (e.isComposing || e.keyCode===229 || e.ctrlKey || e.metaKey || e.altKey) return;
      const item = items[index];
      if (!item) return;
      if (e.key==='ArrowDown' || e.key==='ArrowUp') select(index+(e.key==='ArrowDown'?1:-1));
      else if (e.key==='Enter') pick(item);
      else if ((e.key==='#' || e.key==='ArrowRight' && e.shiftKey) && item.drill && drill) drill(item);
      else return;
      e.preventDefault(); e.stopPropagation();
    }
    function set(rows,message='没有匹配的笔记') {
      items = rows;
      index = -1;
      node.replaceChildren();
      if (!items.length) node.append(element('p','note-nothing',message));
      for (const item of rows) {
        const row = button('note-option','',()=>pick(item));
        row.setAttribute('role','option');
        row.tabIndex = -1;
        row.setAttribute('aria-selected','false');
        const words = element('span');
        words.append(element('strong','',item.title||item.name));
        if (item.detail || item.rel) words.append(element('small','',item.detail || item.rel));
        row.append(words);
        if (item.drill && drill) {
          const more = element('span','note-drill','#');
          more.title = '选择这篇笔记的小节 (#)';
          more.onclick = e=>{ e.stopPropagation(); drill(item); };
          row.append(more);
        }
        node.append(row);
      }
      if (rows.length) select(0);
    }
    node.setAttribute('role','listbox');
    node.ariaLabel = '笔记和小节';
    node.onmousedown = e=>e.preventDefault();
    return {key,set,current:()=>items[index]};
  }
  MF.notePicker = notes => {
    const {app} = notes;
    const events = new AbortController();
    let inline, active, timer, session = 0;
    function safeCapture(completion=false) {
      try { return insert.capture(app,completion); }
      catch { return null; }
    }
    function cancel() {
      session++;
      clearTimeout(timer);
      if (active && app._modalResolve===active) app.closeDialog('cancel');
      active = null;
      inline?.node.remove();
      inline = null;
    }
    function current() {
      const text = notes.draft();
      if (text==null) return null;
      return {path:app.filePath,name:links.basename(app.fileName),here:true,
        headings:links.analyze(text,app.settings,true).headings};
    }
    async function files(q) {
      if (!notes.active) return [];
      const found = await notes.request('search',{query:q},true);
      return (found?.rows||[]).map(r=>({...r,drill:!r.section,
        title:r.section ? r.name+' › '+r.section.text : r.name}));
    }
    function sections(file,q,whole=true) {
      if (!file) return [];
      const rows = [];
      const target = {path:file.path,here:file.here,picked:file.picked,digest:file.digest};
      // Keep the local headings used by this list until the choice is applied.
      if (file.here) target.localHeadings = file.headings;
      if (whole && !q && !file.here) rows.push({...target,name:links.basename(file.path),detail:'整篇笔记'});
      for (const h of file.headings || []) {
        if (!h.slug || !matches(h.text+' '+h.slug+' '+h.parent,q)) continue;
        rows.push({...target,name:h.text,section:h,
          detail:[h.parent,h.slug!==h.text?'#'+h.slug:'','第 '+(h.line+1)+' 行',h.hint?.slice(0,38)].filter(Boolean).join(' · ')});
        if (rows.length>=80) break;
      }
      return rows;
    }
    async function getOutline(item) {
      if (item.here || same(item.path,app.filePath)) return current();
      const result = await notes.request('outline',{file:item.path});
      return result && {...result,rel:item.rel};
    }
    async function suggestions(query,locked) {
      if (locked) return sections(locked,query);
      const i = query.indexOf('#');
      if (i<0) return files(query);
      if (!i) return sections(current(),query.slice(1),false);
      const results = await files(query.slice(0,i));
      if (!results.length) return [];
      if (results.length>1) return results;
      return sections(await getOutline(results[0]),query.slice(i+1),false);
    }

    // Modal uses the app's existing focus trap and Escape handling. Any
    // second dialog or settings change invalidates the earlier selection.
    async function choose(candidates,chosen) {
      const ticket = ++session;
      let locked = chosen, serial = 0, result;
      const picking = !!candidates;
      const dialog = app.showDialog({
        title:picking?'选择同名笔记':'选择本地笔记',icon:'i-link',input:true,
        message:picking?'请按路径确认目标。':'输入 # 查本篇小节。选中笔记后按 # 查它的小节。',
        placeholder:picking?'筛选路径…':'笔记名、路径或标题…',
        buttons:[...picking?[]:[{id:'browse',label:'选择文件…',splitLeft:true}],{id:'cancel',label:'取消'}]
      });
      active = app._modalResolve;
      const input = $('modal-input');
      const rows = element('div','note-options');
      rows.id = 'note-options';
      input.after(rows);
      input.setAttribute('aria-controls',rows.id);
      const closing = () => ticket!==session || active!==app._modalResolve;
      async function pick(item) {
        if (item.here && !item.section) return drill(item);
        if (item.browse) { app.closeDialog('browse'); return; }
        result = item;
        app.closeDialog('selected');
      }
      async function drill(item) {
        const seq = ++serial;
        list.set([],'正在读取小节…');
        const file = await getOutline(item);
        if (closing() || serial!==seq || !file) return;
        if (file.problem) { list.set([],problems[file.problem]); return; }
        locked = file;
        input.value = '';
        input.focus();
        refresh();
      }
      const list = listBox(rows,pick,picking?null:drill);
      async function refresh() {
        const q = input.value, seq = ++serial;
        if (picking) return list.set(candidates.filter(r=>matches(r.rel,q)));
        if (locked) {
          $('modal-title').textContent = locked.here ? '本篇小节' : links.basename(locked.path);
          const external = locked.path && app.filePath && !same(locked.path,app.filePath) &&
            links.address(app.filePath,locked.path,'',notes.state.root)?.startsWith('file:');
          $('modal-message').textContent = [locked.rel || locked.path || app.fileName,
            external && '将写入绝对地址','空白时按退格键返回'].filter(Boolean).join('　·　');
          input.placeholder = '筛选小节…';
          return list.set(sections(locked,q),'没有匹配的小节');
        }
        if (!notes.active && !q) {
          list.set([{browse:true,title:'选择本地文件…',detail:'仅打开所选文件的标题列表'},
            {here:true,title:'本篇小节',detail:app.fileName}]);
          return;
        }
        list.set([],'正在查找…');
        const found = await suggestions(q);
        if (!closing() && seq===serial) {
          if (!q) found.push({here:true,title:'本篇小节',detail:app.fileName});
          list.set(found,q.startsWith('#')?'没有匹配的小节':'没有匹配的笔记');
        }
      }
      function key(e) {
        if (e.isComposing || e.keyCode===229) return;
        if (e.key==='Backspace' && !input.value && locked) {
          e.preventDefault();
          locked = null;
          $('modal-title').textContent = '选择本地笔记';
          $('modal-message').textContent = '输入 # 查本篇小节。选中笔记后按 # 查它的小节。';
          input.placeholder = '笔记名、路径或标题…';
          return refresh();
        }
        if (e.key==='#' && !input.value) return;
        list.key(e);
      }
      input.addEventListener('input',refresh);
      input.addEventListener('keydown',key);
      refresh();
      const choice = await dialog;
      input.removeEventListener('input',refresh);
      input.removeEventListener('keydown',key);
      input.removeAttribute('aria-controls');
      rows.remove();
      if (ticket!==session) return null;
      active = null;
      if (choice==='browse') {
        const file = await notes.request('pick');
        if (file && ticket===session) return choose(null,file);
      }
      return choice==='selected' ? result : null;
    }
    async function verify(item) {
      if (item.here || same(item.path,app.filePath)) return true;
      const ticket = session;
      const ok = await notes.request('verify',{file:item.path,picked:item.picked,digest:item.digest});
      if (ticket!==session || app.notes!==notes) return false;
      if (ok===false) app.toast('目标笔记已变化或无法读取，请重新选择。');
      return ok===true;
    }
    async function apply(slot,item) {
      if (!slot || !item || app.notes!==notes) return false;
      const {path,section} = item;
      const url = links.address(slot.path,item.here?slot.path:path,section?.slug,notes.state.root);
      if (!url) {
        app.toast(!slot.path?'请先保存当前文稿，再插入跨文件链接。':'无法生成链接，请选择本机上的 Markdown 文档。');
        return false;
      }
      if (!await verify(item)) return false;
      const local = section && url.startsWith('#')
        ? {section,headings:item.localHeadings || current()?.headings} : null;
      return insert.apply(app,slot,url,section?.text || item.name || links.basename(path),local);
    }
    async function convert(slot) {
      const use = slot.existing;
      const target = await notes.request('resolve',{use,file:app.filePath});
      if (!target) return;
      if (target.candidates) {
        const picked = await choose(target.candidates);
        if (!picked) return;
        target.path = picked.path;
        target.digest = picked.digest;
        target.fragment = use.url.split('#')[1];
      } else if (target.problem) return app.toast(problems[target.problem]);
      const url = links.address(slot.path,target.path,target.slug || target.fragment,notes.state.root);
      const edit = url && insert.plan(slot,url,'');
      if (!edit) return app.toast('无法无损转换此处链接。');
      const answer = app.showDialog({title:'转为标准链接？',message:edit.insert,detail:'仅替换当前这一处，可撤销。',
        buttons:[{id:'cancel',label:'取消',default:true},{id:'convert',label:'转换',primary:true}]});
      active = app._modalResolve;
      if (await answer==='convert' && app.notes===notes && await verify(target)) insert.apply(app,slot,url,'');
      active = null;
    }
    async function prompt(opts,slot=safeCapture()) {
      const wiki = slot?.existing?.kind==='wiki' && notes.active;
      const sourcePath = slot?.path ?? app.filePath;
      const hint = !sourcePath ? '选择其他笔记前请先保存文稿。'
        : links.inside(notes.state.root,sourcePath) ? '库内用相对路径，库外用绝对地址。'
        : '链接到其他文档时使用绝对地址。';
      const promise = app.showDialog({...opts,input:true,message:'输入网址，或选择本地笔记。'+hint,
        ...(wiki ? {title:'双括号链接',message:slot.existing.url,input:false} : {}),
        buttons:[{id:'note',label:'本地笔记…',splitLeft:true},{id:'cancel',label:'取消'},
          wiki ? {id:'convert',label:'转为标准链接…',primary:true} : {id:'ok',label:'确定',primary:true,default:true}]});
      active = app._modalResolve;
      const choice = await promise;
      active = null;
      if (app.notes!==notes) return null;
      if (choice==='ok') {
        const value = $('modal-input').value;
        return value===opts.value ? value : links.promptAddress(sourcePath,value,notes.state.root);
      }
      if (choice==='convert') await convert(slot);
      if (choice==='note') {
        if (!slot) app.toast(unsafe);
        else await apply(slot,await choose());
      }
      return null;
    }
    async function sourceCommand() {
      const slot = safeCapture();
      if (!slot) { app.toast(unsafe); return false; }
      const url = await prompt({title:slot.existing?'编辑超链接':'插入超链接',
        value:slot.existing?.url || 'https://'},slot);
      if (url) return insert.apply(app,slot,url,url);
    }

    function place(node) {
      const rect = app.sourcePane?.active ? app.sourcePane.cm.cursorCoords(null,'window') :
        app.editor.currentRange()?.getBoundingClientRect();
      if (!rect) return;
      node.style.left = Math.max(12,Math.min(rect.left,global.innerWidth-node.offsetWidth-12))+'px';
      const y = rect.bottom+node.offsetHeight+12<global.innerHeight ? rect.bottom+6 : rect.top-node.offsetHeight-6;
      node.style.top = Math.max(12,y)+'px';
    }
    function popup() {
      const node = element('aside','note-suggest'), body = element('div','note-options');
      const hint = element('div','note-option-hint','Enter 插入　# 选小节　Esc 保留原文');
      node.append(body,hint);
      document.body.append(node);
      const state = {node,hint,serial:0};
      function pick(item) {
        const slot = state.slot;
        cancel();
        apply(slot,item);
      }
      async function drill(item) {
        const serial = ++state.serial;
        state.list.set([],'正在读取小节…');
        const file = await getOutline(item);
        if (state!==inline || serial!==state.serial || !file || !insert.valid(app,state.slot)) return;
        if (file.problem) { state.list.set([],problems[file.problem]); return; }
        state.locked = file;
        state.prefix = state.slot.query;
        state.hint.textContent = links.basename(file.path || app.fileName)+' · 输入标题筛选，Esc 取消';
        update();
      }
      state.list = listBox(body,pick,drill);
      return state;
    }
    async function update() {
      if (app.notes!==notes || app._modalResolve || app._panel || MF.DocumentSession.isComposing(app)) return;
      const slot = safeCapture(true);
      if (!slot || !notes.active && !slot.query.startsWith('#')) { cancel(); return; }
      const state = inline ||= popup();
      state.slot = slot;
      const serial = ++state.serial;
      if (state.locked && !slot.query.startsWith(state.prefix)) state.locked = null;
      const rows = await suggestions(state.locked ? slot.query.slice(state.prefix.length) : slot.query,state.locked);
      if (inline!==state || serial!==state.serial) return;
      state.list.set(rows);
      place(state.node);
    }
    function typed(text) {
      if (!inline && !text.endsWith('[') && !text.endsWith('#')) return;
      // A fast typist can press Enter while the worker is still answering
      // the previous query. Retire its rows before capturing a new range.
      if (inline) {
        inline.serial++;
        inline.list.set([],'正在查找…');
      }
      clearTimeout(timer);
      timer = setTimeout(update,0);
    }
    function bind() {
      const {signal} = events;
      app.content.addEventListener('input',e=>{
        if (!e.isComposing && (inline || e.inputType==='insertText')) typed(e.data||'');
      },{signal});
      app.content.addEventListener('compositionend',()=>{ if (inline) typed(''); },{signal});
      document.addEventListener('pointerdown',e=>{
        if (inline && !inline.node.contains(e.target)) cancel();
      },{capture:true,signal});
      global.addEventListener('keydown',e=>{
        if (!inline || e.isComposing || e.keyCode===229 || MF.DocumentSession.isComposing(app)) return;
        if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
        if (['ArrowLeft','Home','End','Tab'].includes(e.key) || e.key==='ArrowRight' && !e.shiftKey) return cancel();
        if (e.key==='#' && !inline.slot.query) return;
        inline.list.key(e);
      },{capture:true,signal});
      app.dom.scroller.addEventListener('scroll',()=>{ if (inline) place(inline.node); },{signal,passive:true});
    }
    return {prompt,sourceCommand,choose,verify,bind,typed,cancel,dispose(){ events.abort(); cancel(); }};
  };
})(window);
