/* Commands belong to existing document surfaces. A private, window-local
 * drag never changes the behaviour of a file dropped from Explorer. */
(function (global) {
  'use strict';
  const {MF} = global;
  const links = MF.noteLinks, {element} = MF.associations;
  const format = 'application/x-timaeus-local-note';

  MF.noteActions = notes => {
    const {app} = notes;
    const events = new AbortController(), {signal} = events;
    const {filesList,outlineList,content} = app.dom;
    const source = document.getElementById('source-pane');
    let drag, guide;
    function clear() { guide?.remove(); guide = null; drag = null; }
    function inLibrary(path) {
      return notes.active && links.markdown.test(path) &&
        links.key(path).startsWith(links.key(notes.state.root).replace(/\/$/,'')+'/');
    }
    function refresh() {
      for (const item of filesList.querySelectorAll('.file-item')) {
        const path = item.closest('.file-row').dataset.path;
        if (inLibrary(path)) item.draggable = true;
        else item.removeAttribute('draggable');
      }
    }
    filesList.addEventListener('dragstart',e=>{
      const path = e.target.closest('.file-row')?.dataset.path;
      if (!path || !inLibrary(path) || !e.dataTransfer) return;
      if (!app.filePath || app.editor.composing || app.sourcePane?.composing) {
        e.preventDefault();
        if (!app.filePath) app.toast('请先保存当前文稿，再拖入笔记链接。');
        return;
      }
      const file = app.filePath, url = links.address(file,path);
      const target = url && notes.request('resolve',{file,use:{kind:'inline',url}},true);
      drag = {path,file,doc:app._docId,epoch:notes.state.epoch,target};
      e.dataTransfer.setData(format,'insert');
      e.dataTransfer.effectAllowed = 'copy';
    },{signal});
    function point(e) {
      if (app.sourcePane?.active && source.contains(e.target) && e.target.closest('.CodeMirror-line')) {
        const cm = app.sourcePane.cm;
        const pos = cm.coordsChar({left:e.clientX,top:e.clientY},'window');
        if (!pos.outside) return {pos,rect:cm.cursorCoords(pos,'window')};
      } else if (!app.sourcePane?.active && content.contains(e.target)) {
        const range = app.editor.caretRangeAtPoint(e.clientX,e.clientY);
        if (!range) return;
        const node = range.startContainer;
        const host = node.nodeType===1 ? node : node.parentElement;
        const block = host.closest('[data-idx]');
        if (!block || !host.closest('.mf-view') || !content.contains(block) ||
            host.closest('a,pre,code,.mf-wiki,.mf-comment,.mf-delimiter,.katex,.mf-html')) return;
        const rect = range.getBoundingClientRect();
        if (rect.height) return {range,idx:Number(block.dataset.idx),rect};
      }
    }
    async function drop(e) {
      if (!drag || !e.dataTransfer?.types.includes(format)) return;
      e.preventDefault(); e.stopPropagation();
      const where = point(e);
      if (e.type==='dragover') {
        e.dataTransfer.dropEffect = where?'copy':'none';
        if (!where) { guide?.remove(); guide = null; return; }
        if (!guide) {
          guide = element('span','note-drop-guide');
          guide.append(element('span','','插入链接'));
          document.body.append(guide);
        }
        const r = where.rect;
        guide.style.cssText = 'left:'+r.left+'px;top:'+r.top+'px;height:'+(r.bottom-r.top)+'px';
        return;
      }
      const item = drag;
      clear();
      if (!where || item.doc!==app._docId || item.file!==app.filePath || item.epoch!==notes.state.epoch ||
          app.editor.composing || app.sourcePane?.composing || !inLibrary(item.path)) return;
      if (where.pos) {
        app.sourcePane.cm.focus();
        app.sourcePane.cm.setCursor(where.pos);
      } else {
        const ed = app.editor;
        if (ed.editing!==where.idx) ed.enter(where.idx,{range:where.range});
        else if (!ed.restoreRange(ed.activeView(),where.range)) return;
        if (ed.editing!==where.idx) return;
      }
      const slot = MF.noteInsert.capture(app);
      const url = links.address(item.file,item.path);
      if (!slot || slot.existing || slot.from!==slot.to || !url) {
        app.toast('请将链接拖到普通正文的文字之间。');
        return;
      }
      const target = await item.target;
      if (app.notes!==notes || item.epoch!==notes.state.epoch) return;
      if (!target || target.problem || !MF.associations.same(target.path,item.path)) {
        app.toast('这篇笔记尚未收录或无法读取，请先检查笔记库。');
        return;
      }
      if (await notes.picker.verify(target)) MF.noteInsert.apply(app,slot,url,links.basename(item.path));
    }
    document.addEventListener('dragover',drop,{capture:true,signal});
    document.addEventListener('drop',drop,{capture:true,signal});
    document.addEventListener('dragend',clear,{capture:true,signal});

    async function sectionMenu(e) {
      const item = e.target.closest('.ol-item');
      if (!item || app._modalResolve || app._panel || e.isComposing || app.editor.composing || app.sourcePane?.composing) return;
      e.preventDefault(); e.stopPropagation();
      const id = Number(item.dataset.id);
      if (!app.commitActiveEdit({keepEditing:true})) return;
      const idx = app.doc.indexOfId(id);
      const heading = links.headingTable(MF.outline.headings(app.doc)).find(h=>h.idx===idx);
      if (!heading?.slug) return app.toast('请为小节使用可以定位的标题。');
      const text = '['+links.literal(heading.text)+']('+links.address(null,null,heading.slug)+')';
      const doc = app._docId, revision = app.doc.revision;
      const picked = await app.showDialog({title:'复制本篇内链接',message:text,
        detail:'这个地址只在本篇内有效。跨篇引用请在接收文稿中用 Ctrl+K 选择小节。',icon:'i-link',
        buttons:[{id:'cancel',label:'取消'},{id:'copy',label:'复制',primary:true,default:true}]});
      if (picked==='copy' && app.notes===notes && doc===app._docId && revision===app.doc.revision &&
          await app.editor.copyText(text)) app.toast('已复制本篇内链接');
    }
    outlineList.addEventListener('contextmenu',sectionMenu,{signal});
    outlineList.addEventListener('keydown',e=>{
      if (e.key==='ContextMenu' || e.key==='F10' && e.shiftKey) sectionMenu(e);
    },{signal});
    return {refresh,dispose(){
      events.abort(); clear();
      for (const item of filesList.querySelectorAll('.file-item[draggable]')) item.removeAttribute('draggable');
    }};
  };
})(window);
