/* An explicit reading action, outside #write. The underlying editor keeps
 * its draft, caret and scroll position until "打开原文" is chosen. */
(function (global) {
  'use strict';
  const {MF} = global, {element} = MF.associations;
  const icon = id => document.getElementById('margin-'+id).content.cloneNode(true);
  const words = typeof Intl.Segmenter==='function' && new Intl.Segmenter('zh',{granularity:'word'});

  // Let the browser balance the lines. Give it natural break points in
  // Chinese names without adding spaces or invisible characters to them.
  function typeset(node,text) {
    node.textContent = text;
    if (!words || text.length<8 || text.length>1024 || !/\p{Script=Han}/u.test(text)) return node;
    const runs = [];
    for (const {segment} of words.segment(text)) {
      if (runs.length && (/^[，。：、；？！）》」』”……—]+$/u.test(segment) || /^[《「（“『]+$/u.test(runs.at(-1)))) {
        runs[runs.length-1] += segment;
      } else runs.push(segment);
    }
    node.replaceChildren(...runs.map(part=>part.length>1 && part.length<=8 ? element('span','margin-word',part) : part));
    return node;
  }

  function trail(parent,target) {
    parent.replaceChildren();
    if (target.directory) parent.append(element('span','margin-dir',target.directory+'/'));
    for (const [i,text] of (target.chapter?.parents || []).entries()) {
      const step = element('span','margin-step');
      if (i) step.append(element('span','margin-next','›'));
      step.append(typeset(element('span'),text));
      parent.append(step);
    }
  }
  MF.noteCaption = {icon,trail,typeset};

  function place(app,link,dialog) {
    const frame = app.dom.scroller.getBoundingClientRect();
    const layer = dialog.parentNode.getBoundingClientRect();
    const block = link.closest('.mf-block'), text = block?.querySelector('.mf-view')?.getBoundingClientRect();
    const line = link.getClientRects()[0] || text;
    const page = dialog.querySelector('.linked-scroll');
    // At large zoom the toolbar and status can leave less than one text
    // line below the title. The modal already owns that space while open.
    const room = Math.min(layer.height-22,Math.max(215,frame.height-22));
    const width = Math.min(frame.width-28,Math.max(430,(text?.width || 600)+16),800);
    const center = text ? text.left + text.width/2 : frame.left + frame.width/2;
    dialog.style.width = width+'px';
    dialog.style.left = (Math.max(frame.left+12,Math.min(center-width/2,frame.right-width-12))-layer.left)+'px';
    const area = text && text.height<frame.height*.36 && text.top<frame.bottom && text.bottom>frame.top ? text : line;
    const clamp = y=>Math.max(frame.top,Math.min(frame.bottom,y));
    const top = clamp(area?.top ?? frame.top), bottom = clamp(area?.bottom ?? frame.top);
    const above = top-frame.top-24, below = frame.bottom-bottom-24;
    const down = below>=320 || below>=above;
    const limit = Math.min(room,Math.max(215,down?below:above));
    dialog.style.maxHeight = limit+'px';
    page.style.height = Math.min(310,Math.max(250,frame.height*.44))+'px';
    const h = dialog.offsetHeight;
    const y = down ? bottom+12 : top-h-12;
    const compact = h+19 > frame.height;
    const start = compact ? layer.top+10 : frame.top+9;
    const end = (compact ? layer.bottom : frame.bottom)-10-h;
    dialog.style.top = Math.max(0,Math.max(start,Math.min(end,y))-layer.top)+'px';
  }

  MF.linkReader = notes => {
    const {app} = notes, layer = app.dom.linkReader;
    const dialog = layer.querySelector('.linked-page'), header = dialog.querySelector('header');
    const page = dialog.querySelector('.linked-scroll'), text = page.firstElementChild;
    const open = layer.querySelector('.linked-open'), close = layer.querySelector('.linked-close');
    const title = layer.querySelector('#linked-title'), path = header.querySelector('.margin-path');
    const notice = layer.querySelector('.linked-notice');
    if (!header.querySelector('.margin-book')) header.prepend(icon('book'));
    let active, release;
    const hide = () => app.closePanel(layer);
    const resize = new ResizeObserver(()=>{ if (active) place(app,active.link,dialog); });
    function clear() {
      resize.disconnect();
      active?.button.setAttribute('aria-expanded','false');
      active = null;
      release?.();
      release = null;
      text.replaceChildren();
      text.classList.remove('note-book');
      text.removeAttribute('style');
      page.removeAttribute('aria-busy');
      title.textContent = notice.textContent = '';
      notice.hidden = true;
      path.replaceChildren();
      open.disabled = true;
      open.onclick = close.onclick = null;
      CSS.highlights?.delete('note-pair');
    }

    async function show(item) {
      if (app._modalResolve || app._panel || app.editor.composing || app.mode!=='live' ||
          !item.link.isConnected || !item.button.isConnected || item.button.disabled) return;
      const {target,use,link,button} = item;
      const file = app.filePath, doc = app._docId;
      app.hideReadingTip();
      if (!app.openPanel(layer,()=>page.focus({preventScroll:true}),clear)) return;
      const session = app._panel;
      const current = () => app._panel===session && app.notes===notes && app._docId===doc && app.filePath===file;
      active = item;
      button.setAttribute('aria-expanded','true');
      if (CSS.highlights) {
        const range = new Range();
        range.selectNodeContents(link);
        CSS.highlights.set('note-pair',new Highlight(range));
      }
      close.onclick = hide;
      open.disabled = true;
      typeset(title,target.name);
      trail(path,target);
      page.setAttribute('aria-busy','true');
      page.scrollTop = 0;
      place(app,link,dialog);
      resize.observe(app.dom.scroller);
      resize.observe(header);
      try {
        const expected = {path:target.path,digest:target.digest};
        const result = await notes.request('readNote',{file,use,expected},true);
        if (!current()) return;
        if (!result?.target) {
          text.textContent = '原文已变动或暂时无法读取，请重新核对链接。';
          return;
        }
        if (result.dirty) {
          notice.textContent = '另一窗口有未保存的修改。这里显示已保存的原文。';
          notice.hidden = false;
          place(app,link,dialog);
        }
        open.disabled = false;
        open.onclick = () => {
          if (!current()) return;
          hide();
          notes.go({path:target.path,fragment:target.fragment});
        };
        const done = await MF.readLinkedNote(app,result.text,result.target.chapter,page,text,current);
        if (!current()) done?.();
        else release = done;
      } catch (error) {
        if (current()) text.textContent = '暂时无法排版这篇笔记。可打开原文查看。';
        console.warn('Linked note preview unavailable',error);
      } finally {
        if (current()) page.removeAttribute('aria-busy');
      }
    }
    return {show,hide, get active() { return active; }};
  };
})(window);
