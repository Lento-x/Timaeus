/* Preferences, optional library and the existing sidebar. The view is derived
 * from explicit links. Nothing in this module writes to a document. */
(function (global) {
  'use strict';
  const {MF,PF} = global, {App,noteLinks:links} = MF;
  const $ = id => document.getElementById(id);
  const problems = {
    missing:'找不到文件',section:'章节待核对',outside:'库外地址',unknown:'等待核对',
    excluded:'已排除',encoding:'地址编码有误',base:'缺少基准目录',query:'地址含查询参数',
    ambiguous:'有多个同名目标',unreadable:'无法读取',unsupported:'不支持的地址'
  };
  function element(tag,cls,text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text!=null) node.textContent = text;
    return node;
  }
  function button(cls,label,act) {
    const node = element('button',cls,label);
    node.type = 'button';
    node.onclick = act;
    return node;
  }
  const same = (a,b) => !!a && !!b && links.key(a)===links.key(b);
  function progress(s,short) {
    if (s.phase==='paused') return '已暂停，内存索引已清除';
    if (s.phase==='error') return s.error || '无法检查笔记库，请核对文件夹是否可用。';
    if (!s.root) return '无需建库也能通过 Ctrl+K 选择单篇笔记。';
    if (s.phase==='listing' || s.phase==='starting') return '正在读取目录…';
    let label = s.phase==='ready' ? (short ? s.total+' 篇笔记' : '已检查 '+s.checked+' / '+s.total+' 篇') :
      '正在检查 '+(s.checked||0)+' / '+(s.total||0)+' 篇';
    if (s.failed) label += ' · '+s.failed+' 项无法读取';
    if (!short && s.excluded) label += ' · 已排除 '+s.excluded+' 项';
    if (s.watching===false) label += ' · 部分目录仅定期核对';
    return label;
  }

  class Associations {
    constructor(app) {
      this.app = app;
      this.state = {};
      this.pages = {};
      this.read = 0;
      this.generation = 0;
      this.tab = $('tab-btn-relations');
      this.input = $('note-search');
      this.panel = $('note-relations');
      this.results = $('note-results');
      this.check = $('note-check');
      this.tab.onclick = () => app.showSidebarTab('relations');
      this.check.onclick = () => this.list(this.view==='report' ? '' : 'report');
      this.input.oninput = () => this.list(this.input.value ? 'search' : '');
      this.input.onclick = () => { if (!this.view) this.list('search'); };
      this.input.onkeydown = e => {
        if (e.isComposing || e.keyCode===229) return;
        if (e.key==='ArrowDown' || e.key==='Enter') {
          e.preventDefault();
          if (!this.view) return this.list('search');
          const first = this.results.querySelector('.note-hit:not(:disabled)');
          if (e.key==='Enter') first?.click();
          else first?.focus();
        }
      };
      $('pane-relations').addEventListener('keydown',e=>{
        if (e.isComposing || e.keyCode===229) return;
        if (e.key==='Escape' && this.view) {
          e.preventDefault(); e.stopPropagation();
          this.list('');
          this.input.focus();
        }
        if (!this.results.contains(e.target) || !['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const buttons = Array.from(this.results.querySelectorAll('button'));
        (buttons[buttons.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)] || this.input).focus();
      });
      $('note-choose').onclick = () => this.request('choose');
      $('note-leave').onclick = () => this.request('leave');
      $('note-pause').onclick = () => this.request('pause');
      $('note-rebuild').onclick = () => this.request('rebuild');
      const names = $('note-exclusions'), apply = $('note-apply');
      names.oninput = () => { apply.disabled = names.value===this.scopeText; };
      names.onkeydown = e=>{
        if (e.key==='Enter' && !e.isComposing && e.keyCode!==229) {
          e.preventDefault(); e.stopPropagation();
          apply.click();
        }
      };
      apply.onclick = async ()=>{
        apply.disabled = true;
        await this.request('scope',{text:names.value});
        if (app.notes===this) names.oninput();
      };
      this.navigation = MF.noteNavigation?.(this);
      this.margins = MF.noteMargins?.(this);
      this.picker = MF.notePicker?.(this);
      this.actions = MF.noteActions?.(this);
    }
    async start() {
      this.off = PF.onNotes(s=>this.update(s));
      this.offRoute = this.navigation?.listen();
      this.picker?.bind();
      const state = await this.request('status');
      if (state?.enabled) this.update(state);
    }
    dispose() {
      this.off?.();
      this.offRoute?.();
      this.navigation?.dispose();
      this.picker?.dispose();
      this.actions?.dispose();
      this.generation++;
      clearTimeout(this.timer);
      this.update({enabled:false});
      this.tab.hidden = true;
    }
    get active() { return !!(this.state.enabled && this.state.root && this.state.phase!=='paused'); }
    get visible() {
      return this.active && this.app.sidebarTab==='relations' && !this.app.dom.outline.classList.contains('hidden');
    }
    async request(op,values={},silent=false) {
      const generation = this.generation;
      let result;
      try { result = await PF.notes({op,epoch:this.state.epoch,...values}); }
      catch { result = {error:'无法连接笔记库。'}; }
      if (result?.cancelled || this.app.notes!==this || generation!==this.generation) return null;
      if (result?.error && !result.phase) {
        if (!silent) this.app.toast(result.error,'error');
        return null;
      }
      return result;
    }
    update(state) {
      if (state.epoch<this.state.epoch || (state.epoch===this.state.epoch && state.revision<this.state.revision)) return;
      if (this.state.epoch!==state.epoch) {
        this.generation++;
        this.read++;
        this.pin = null;
        this.pages = {};
        this.section = '';
        this.view = '';
        this.input.value = '';
        this.results.hidden = true;
        this.panel.hidden = false;
        this.results.replaceChildren();
        this.panel.replaceChildren();
        this.navigation?.reset();
        this.picker?.cancel();
      }
      const changedLibrary = this.state.epoch!==state.epoch;
      const scopeText = (state.exclusions || []).join(', ');
      if (changedLibrary || scopeText!==this.scopeText) {
        if (this.state.root!==state.root) $('note-scope').open = false;
        $('note-exclusions').value = this.scopeText = scopeText;
        $('note-apply').disabled = true;
      }
      this.state = state;
      this.margins?.sync();
      if (changedLibrary) this.actions?.refresh();
      const {root,phase} = state;
      this.tab.hidden = !this.active;
      if (!this.active && this.app.sidebarTab==='relations') {
        const hidden = this.app.dom.outline.classList.contains('hidden');
        this.app.showSidebarTab('outline');
        if (hidden) this.app.dom.outline.classList.add('hidden');
      }
      $('note-library').hidden = !state.enabled;
      $('note-choose').textContent = root ? '更换文件夹…' : '选择文件夹…';
      $('note-root').textContent = root || '尚未选择文件夹';
      $('note-control').hidden = !root;
      $('note-scope').hidden = !root;
      $('note-pause').hidden = phase==='paused';
      $('note-rebuild').textContent = phase==='paused' ? '恢复追踪' : '重新检查';
      $('note-progress').textContent = progress(state);
      $('note-state').textContent = progress(state,true);
      $('note-state').title = [root,progress(state)].filter(Boolean).join('\n');
      if (this.visible) this.changed(phase==='ready'?25:180);
    }
    draft() {
      const {editor,sourcePane,doc} = this.app;
      if (editor.composing || sourcePane?.composing) return null;
      try {
        if (sourcePane?.active) return sourcePane.snapshot();
        const editing = editor.hasUncommittedChanges();
        const edit = editing ? editor.snapshotEdit() : null;
        return editing && !edit ? null : doc.serializeDraft(edit);
      } catch { return null; }
    }
    opened() {
      this.picker?.cancel();
      this.navigation?.opened();
      this.margins?.sync();
      if (!this.pin) { this.section = ''; this.pages = {}; }
      if (this.visible) this.refresh();
    }
    changed(delay=290) {
      this.margins?.sync();
      if (!this.visible) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(()=>this.refresh(),delay);
    }
    list(view) {
      this.view = view;
      // Never let Enter choose a row left over from an earlier query.
      this.results.replaceChildren();
      if (view!=='search') this.input.value = '';
      this.results.hidden = !view;
      this.panel.hidden = !!view;
      this.check.textContent = view==='report' ? '返回关联' : '检查全库';
      this.results.scrollTop = 0;
      this.refresh();
    }
    async refresh(offset=0) {
      if (!this.visible) return;
      clearTimeout(this.timer);
      const request = ++this.read;
      const {app,panel,view,results,state} = this;
      const valid = () => this.visible && this.read===request;
      if (view) {
        const q = this.input.value.trim(), headingsOnly = q.startsWith('#');
        const result = await this.request(view,{query:headingsOnly?q.slice(1):q,offset,headingsOnly});
        if (!valid() || !result) return;
        const {total,rows} = result;
        if (!offset) {
          const kind = view==='report' ? '全库待核对' : q ? '匹配结果' : '笔记库';
          results.replaceChildren(element('p','note-sub',kind+' · '+total+' 项'));
          if (!total) results.append(this.empty(view==='report' ? '没有发现待核对的链接' : '没有匹配结果'));
        }
        results.querySelector('.note-more')?.remove();
        for (const row of rows) {
          if (view==='report') results.append(this.issue(row,true));
          else results.append(this.hit(row));
        }
        if (total>offset+rows.length) results.append(button('note-more','显示更多',()=>this.refresh(offset+rows.length)));
        return;
      }
      const file = this.pin || app.filePath;
      if (!file) { panel.replaceChildren(this.empty('打开库内笔记后，可在这里查看引用。')); return; }
      const editing = same(app.filePath,file) && (app.dirty || app.editor.hasUncommittedChanges());
      const draft = editing ? this.draft() : undefined;
      const data = await this.request('relations',{file,draft,pages:this.pages,section:this.section});
      if (!valid() || !data) return;
      const fragment = document.createDocumentFragment();
      const header = element('div','note-heading');
      const caption = element('strong','',links.basename(file));
      caption.title = file;
      header.append(caption);
      if (!data.pending || this.pin) {
        const pin = button('note-pin',this.pin?'取消固定':'固定',()=>{
          this.pin = this.pin ? null : file;
          this.pages = {};
          this.section = '';
          this.refresh();
        });
        pin.title = this.pin ? '跟随当前文档' : '切换文档时仍查看这篇笔记的关联';
        pin.setAttribute('aria-pressed',String(!!this.pin));
        header.append(pin);
      }
      fragment.append(header);
      if (data.pending) fragment.append(this.empty(data.outside?'这篇笔记在当前库外。':'笔记尚未收录，请检查目录或排除项。'));
      else {
        if (editing) fragment.append(element('p','note-sub',draft==null?'暂时显示已保存版本':'含本窗口未保存的修改'));
        else if (data.dirty.some(p=>same(p,file))) fragment.append(element('p','note-sub','其他窗口有修改，显示已保存版本'));
        this.group(fragment,'incoming','引用本文',data);
        this.group(fragment,'outgoing','本文引用',data);
        if (data.issues.length) {
          const details = this.details('issues','待核对',data.counts.issues.uses+' 处',false);
          for (const row of data.issues) details.append(this.issue(row));
          this.pager(details,'issues',data.counts.issues);
          fragment.append(details);
        }
      }
      const focus = panel.contains(document.activeElement) && document.activeElement.dataset.identity;
      const top = panel.scrollTop;
      panel.replaceChildren(fragment);
      if (focus) [...panel.querySelectorAll('[data-identity]')].find(n=>n.dataset.identity===focus)?.focus({preventScroll:true});
      panel.scrollTop = this.displayed===file ? top : 0;
      this.displayed = file;
      this.check.textContent = '检查全库';
    }
    empty(text) {
      const {phase,failed} = this.state;
      return element('p','note-empty',phase==='error' ? progress(this.state) :
        phase!=='ready' ? '正在核对笔记库…' : failed ? '部分文件无法读取。'+text : text);
    }
    details(kind,title,count,open=true) {
      const details = element('details','note-group');
      details.dataset.kind = kind;
      details.open = this.panel.querySelector('details[data-kind="'+kind+'"]')?.open ?? open;
      const summary = element('summary','',title);
      summary.dataset.identity = kind;
      summary.append(element('span','',count));
      details.append(summary);
      return details;
    }
    pager(details,kind,{offset,uses}) {
      if (uses<=60) return;
      const nav = element('div','note-pages');
      const show = async start=>{
        this.pages[kind] = start;
        await this.refresh();
        const summary = this.panel.querySelector('summary[data-identity="'+kind+'"]');
        summary?.focus({preventScroll:true});
        summary?.scrollIntoView({block:'start'});
      };
      const prev = button('','上一页',()=>show(offset-60));
      const next = button('','下一页',()=>show(offset+60));
      prev.disabled = !offset;
      next.disabled = offset+60>=uses;
      nav.append(prev,element('span','',(offset+1)+'–'+Math.min(uses,offset+60)),next);
      details.append(nav);
    }
    group(parent,kind,title,data) {
      const {dirty} = data, rows = data[kind], count = data.counts[kind];
      const incoming = kind==='incoming';
      const sections = new Map(incoming ? data.sections : []);
      if (incoming && !sections.has(this.section)) this.section = '';
      const groups = new Map();
      for (const row of rows) {
        const path = incoming ? row.path : row.target.path;
        if (!groups.has(path)) groups.set(path,[]);
        groups.get(path).push(row);
      }
      const details = this.details(kind,title,count.notes+' 篇 · '+count.uses+' 处');
      if (sections.size) {
        const filter = element('select','note-filter');
        filter.ariaLabel = '按被引用的小节筛选';
        filter.dataset.identity = 'section';
        filter.add(new Option('全部小节',''));
        for (const [slug,label] of sections) filter.add(new Option(label,slug));
        filter.value = this.section || '';
        filter.onchange = () => { this.section = filter.value; this.pages.incoming = 0; this.refresh(); };
        details.append(filter);
      }
      if (!rows.length) details.append(this.empty(incoming?'库内还没有笔记引用本文。':'本文没有指向其他笔记的链接。'));
      for (const [path,items] of groups) {
        const first = items[0];
        const head = element('div','note-source');
        head.append(element('b','',links.basename(path)),element('span','',first.groupCount+' 处'));
        const rel = incoming ? first.rel : first.target.rel;
        details.append(head,element('div','note-path',rel+(dirty.some(p=>same(p,path))?' · 有未保存修改':'')));
        for (const row of items) {
          const btn = button('note-use','',()=>this.go(incoming ? {path,row} : row.target));
          btn.dataset.identity = kind+path+row.from;
          btn.title = (incoming?'定位到来源':'打开目标')+' · '+rel;
          const where = incoming ? row.section : row.target.fragment;
          if (where || row.target.problem) btn.append(element('small','',
            [where,problems[row.target.problem]].filter(Boolean).join(' · ')));
          btn.append(document.createTextNode(row.before),element('mark','',row.label),document.createTextNode(row.after));
          details.append(btn);
        }
      }
      this.pager(details,kind,count);
      parent.append(details);
    }
    issue(row,report=false) {
      const problem = row.error || problems[row.target?.problem] || '待核对';
      const part = row.label ? row.label+' · '+row.url : row.rel;
      const item = button('note-hit','',()=>this.go({path:row.path,row}));
      item.append(element('strong','',problem),element('small','',part));
      if (report && row.label) item.append(element('small','',row.rel+' · 第 '+(row.line+1)+' 行'));
      if (row.error) item.disabled = true;
      item.title = part;
      return item;
    }
    hit(row) {
      const {path,section} = row;
      const btn = button('note-hit','',()=>this.go({path,fragment:section?.slug}));
      btn.append(element('strong','',row.name+(section?' › '+section.text:'')),element('small','',row.rel));
      btn.title = row.rel;
      return btn;
    }
    async go(target) {
      if (await this.navigation?.go(target)) {
        this.app.closeOverlaySidebar();
        if (this.view==='search') this.list('');
      }
    }
  }

  App.prototype.initAssociations = function () {
    const box = $('set-note-links');
    $('settings-tab-association').hidden = !PF.notes;
    if (!PF.notes) { box.closest('label').hidden = true; return; }
    box.onchange = async () => {
      const next = box.checked;
      box.disabled = true;
      this.settings.noteLinks = next;
      try {
        if (!await this.saveSettings()) this.settings.noteLinks = this._settingsBaseline.noteLinks;
      } finally {
        box.disabled = false;
        this.syncAssociations();
      }
    };
    this._unsubs.push(()=>this.notes?.dispose());
  };
  App.prototype.syncAssociations = function () {
    if (!PF.notes) return;
    const enabled = this.settings.noteLinks;
    document.body.classList.toggle('note-enabled',enabled);
    $('set-note-links').checked = enabled;
    if (enabled && !this.notes) {
      this.notes = new Associations(this);
      this.notes.start();
    } else if (!enabled && this.notes) {
      this.notes.dispose();
      this.notes = null;
    } else return;
    // Apply changed annotations to the current screen too. Never detach
    // the active editor, an ongoing selection, or an input method's DOM.
    const sel = global.getSelection();
    this.virt.forEachMounted((node,i)=>{
      if (this.editor.editing===i || this.editor.hasDocSelection() ||
          sel.rangeCount && sel.getRangeAt(0).intersectsNode(node)) return;
      const block = this.doc.getBlock(i);
      if (!/^(paragraph|heading|list|quote|table|footnote)$/.test(block.type)) return;
      if (/\[\[|\]\([^\n]*\(/.test(this.doc.searchTextAt(i)||'')) this.createBlock(block,i,node);
    });
  };
  MF.associations = {element,button,same,problems};
})(window);
