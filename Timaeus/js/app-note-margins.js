/* A second, non-editable reading surface. Link occurrences stay anchored to
 * the actual rendered node, including two uses of the same definition. Only
 * the mounted window is measured. No document snapshot is made on input. */
(function (global) {
  'use strict';
  const {MF} = global, {element} = MF.associations, links = MF.noteLinks;
  const {icon,trail,typeset} = MF.noteCaption;
  const selectors = 'a.mf-link:not(.mf-refdef-url):not([data-mf-autolink]),.mf-wiki';
  function labelFor(link,use) {
    if (use.kind==='wiki') return use.label;
    if (!link.firstElementChild) return link.textContent;
    const copy = link.cloneNode(true);
    copy.querySelectorAll('.mf-delimiter').forEach(n=>n.remove());
    copy.querySelectorAll('img').forEach(n=>n.replaceWith(n.alt));
    return copy.textContent;
  }
  function occurrence(notes,link) {
    if (link.closest('.mf-raw-editing,.mf-refdef,.mf-html,.mf-comment,[data-mf-raw-open]')) return;
    const use = notes.navigation.linkFor(link);
    if (!use || use.target?.problem || use.url.startsWith('#')) return;
    const wiki = use.kind==='wiki';
    if (!wiki && MF.associations.same(use.target.path,notes.app.filePath)) return;
    const label = labelFor(link,use).replace(/\u200b/g,'').replace(/[\r\n]+/g,' ').trim();
    if (link.hasAttribute('data-mf-ref')) {
      const ref = link.dataset.mfRefStyle==='full' ? link.dataset.mfRef : label;
      if (notes.app.refs?.[MF.normalizeRefLabel(ref)]?.url!==use.url) return;
    }
    return {link,label,key:(wiki?'w':'m')+use.url,use:{kind:wiki?'wiki':'inline',url:use.url}};
  }
  function caption(row,target,activate) {
    const {link,label,use} = row, chapter = target.chapter;
    const item = element('div','margin-item'), button = element('button','margin-entry');
    let echo;
    const same = links.sameTitle(label,target.name);
    if (!same) {
      echo = element('span','margin-origin');
      echo.setAttribute('aria-hidden','true');
      echo.hidden = true;
      echo.append(icon('quote'),typeset(element('span','margin-original'),label || '空链接'));
      item.append(echo);
    }
    button.type = 'button';
    button.setAttribute('aria-label',[!same && label,'预览《'+target.name+'》',target.directory,
      ...chapter?.parents || [],chapter?.text,target.problem && '小节待核对'].filter(Boolean).join('，'));
    const title = typeset(element('span','margin-title'),target.name);
    button.append(icon('book'),title);
    if (target.directory || chapter?.parents.length) {
      const path = element('span','margin-path');
      trail(path,target);
      button.append(path);
    }
    if (chapter) {
      const sign = element('span','margin-sign','§');
      sign.setAttribute('aria-hidden','true');
      button.append(sign,typeset(element('span','margin-section'),chapter.text));
    }
    const entry = {item,button,echo,link,title,target,use,label,key:row.key};
    if (target.problem) {
      button.disabled = true;
      button.append(element('span','margin-section','小节待核对 · '+target.fragment));
    } else {
      button.setAttribute('aria-expanded','false');
      button.setAttribute('aria-controls','link-reader');
      button.setAttribute('aria-haspopup','dialog');
      button.onclick = ()=>activate(entry);
    }
    item.append(button);
    return entry;
  }

  MF.noteMargins = notes => {
    const {app} = notes, {scroller,content} = app.dom;
    const reader = MF.linkReader(notes);
    const rail = element('aside','note-margins');
    rail.setAttribute('aria-label','本文链接的笔记');
    rail.addEventListener('mousedown',e=>e.preventDefault());
    const resize = new ResizeObserver(()=>schedule());
    const observer = new MutationObserver(changes=>{
      if (changes.some(c=>c.type==='childList' || c.type==='attributes' ||
          c.target.parentElement?.closest('a.mf-link,.mf-wiki,.mf-delimiter'))) schedule(true);
    });
    let identity, revision, cache, frame, dirty, events, hasColumn = false;
    const entries = new Map(), spaces = new Map();

    function sync() {
      const {state} = notes;
      const next = notes.active && app.mode==='live' && app.filePath &&
        ['listing','scanning','ready'].includes(state.phase) ?
        state.epoch+'|'+app._docId+'|'+app.filePath : '';
      if (identity!==next) {
        if (identity) stop();
        identity = next;
        if (!identity) return;
        revision = null;
        events = new AbortController();
        const {signal} = events;
        scroller.append(rail);
        observer.observe(content,{subtree:true,childList:true,characterData:true,attributes:true,
          attributeFilter:['href','data-mf-url','data-mf-ref','data-mf-link-source','open']});
        resize.observe(scroller);
        resize.observe(content);
        content.addEventListener('compositionend',()=>schedule(true),{signal});
        content.addEventListener('keydown',e=>{
          if (e.key!==' ' || e.isComposing || e.defaultPrevented || e.altKey || e.shiftKey ||
              e.ctrlKey || e.metaKey || e.target.isContentEditable) return;
          const entry = entries.get(e.target);
          if (!entry || entry.button.disabled) return;
          e.preventDefault();
          activate(entry);
        },{signal});
      }
      if (identity && revision!==state.revision) {
        revision = state.revision;
        cache = new Map();
        schedule(true);
      }
    }

    function stop() {
      identity = '';
      events.abort();
      observer.disconnect();
      resize.disconnect();
      reader.hide();
      cancelAnimationFrame(frame);
      frame = null;
      cache = null;
      dirty = hasColumn = false;
      entries.clear();
      rail.replaceChildren();
      rail.remove();
      const changed = spaces.size || scroller.classList.contains('with-note-margin');
      for (const block of spaces.keys()) block.style.removeProperty('--note-after');
      spaces.clear();
      scroller.classList.remove('with-note-margin','after-note-margin');
      scroller.style.removeProperty('--note-margin');
      scroller.style.removeProperty('--note-shift');
      if (changed && app.mode==='live') app.virt.invalidateAll();
    }
    function activate(entry) {
      if (app.editor.composing || entries.get(entry.link)!==entry ||
          occurrence(notes,entry.link)?.key!==entry.key) return;
      reader.show(entry);
    }
    function schedule(rescan=false) {
      if (!identity) return;
      if (rescan) dirty = true;
      if (!frame) frame = requestAnimationFrame(update);
    }

    // Cache only addresses still on this page. Each reply belongs to one
    // library revision and one source file, even if a new page has the same URL.
    async function resolve(rows,memo) {
      const file = app.filePath;
      for (let i=0; i<rows.length; i+=128) {
        const batch = rows.slice(i,i+128);
        const result = await notes.request('captions',{file,uses:batch.map(r=>r.use)},true);
        if (memo!==cache) return;
        batch.forEach(({key},j)=>{ if (memo.has(key)) memo.set(key,result?.[j] || null); });
        schedule(true);
      }
    }
    function scan() {
      const rows = [], wanted = new Set(), missing = [];
      for (const link of content.querySelectorAll(selectors)) {
        const row = occurrence(notes,link);
        if (!row) continue;
        rows.push(row);
        wanted.add(row.key);
        if (!cache.has(row.key)) {
          cache.set(row.key,undefined);
          missing.push(row);
        }
      }
      for (const key of cache.keys()) if (!wanted.has(key)) cache.delete(key);
      if (missing.length) resolve(missing,cache);
      const keep = new Set();
      let next = rail.firstElementChild;
      for (const row of rows) {
        const {link,key,label} = row, hit = cache.get(key);
        let entry = entries.get(link);
        if (hit===null || !hit && entry?.key!==key) continue;
        if (!entry || entry.key!==key || hit && (entry.label!==label ||
            hit.path!==entry.target.path || hit.digest!==entry.target.digest || hit.directory!==entry.target.directory)) {
          if (entry) remove(entry);
          entry = caption(row,hit,activate);
          entries.set(link,entry);
        }
        if (entry.item!==next) rail.insertBefore(entry.item,next?.isConnected ? next : null);
        next = entry.item.nextElementSibling;
        keep.add(link);
      }
      for (const [link,entry] of entries) if (!keep.has(link)) remove(entry);
    }
    function remove(entry) {
      if (reader.active===entry) reader.hide();
      entry.item.remove();
      entries.delete(entry.link);
    }

    function update() {
      frame = null;
      if (!identity || app.editor.composing) return;
      if (dirty) { dirty = false; scan(); }
      if (!entries.size && !hasColumn && !spaces.size) return;
      const width = scroller.clientWidth, height = scroller.clientHeight;
      if (!width || !height) return;
      // Keep the measure of a long manuscript stable while earlier
      // paragraphs are temporarily unmounted. Never widen a user's column.
      if (entries.size) hasColumn = true;
      else if (app.virt.nodes.size===app.virt.count()) hasColumn = false;
      const narrow = width<Math.max(695,app.settings.fontSize*40);
      const wide = hasColumn && !narrow;
      const margin = Math.round(Math.min(246,Math.max(156,width*.175+32)))+'px';
      const shift = (width<840?4:width<1040?6:8)+'px';
      const changed = wide!==scroller.classList.contains('with-note-margin') ||
        wide && scroller.style.getPropertyValue('--note-margin')!==margin;
      scroller.classList.toggle('with-note-margin',wide);
      scroller.classList.toggle('after-note-margin',hasColumn && narrow);
      if (wide) {
        scroller.style.setProperty('--note-margin',margin);
        scroller.style.setProperty('--note-shift',shift);
      }
      if (changed) app.virt.invalidateAll();
      layout(width,height,narrow);
    }

    // Cards are siblings of #write. On a small page only a measured blank
    // inset is reserved in each block, never a span in a selection or draft.
    function layout(width,height,narrow,settled=false) {
      const origin = rail.getBoundingClientRect(), paper = content.getBoundingClientRect();
      const gutter = parseFloat(getComputedStyle(content).getPropertyValue('--page-gutter'));
      const right = paper.right-origin.left-gutter;
      const inset = Math.min(38,Math.max(15,width*.032-11));
      const column = narrow ? Math.min(382,paper.width-2*gutter) : Math.min(216,width-right-inset-9);
      rail.style.setProperty('--rail-width',Math.max(0,column)+'px');
      rail.style.setProperty('--rail-left',(narrow?right-column:right+inset)+'px');
      rail.classList.toggle('slim',!narrow && width<1000);
      const gap = narrow ? 11 : width<840 ? 13 : 16;
      const groups = new Map(), ordered = [];
      for (const entry of entries.values()) {
        const block = entry.link.closest('.mf-block');
        const rect = entry.link.getClientRects()[0];
        const hidden = !block || !rect?.height;
        if (entry.item.hidden!==hidden) entry.item.hidden = hidden;
        if (hidden) continue;
        ordered.push({entry,block,rect});
      }
      ordered.sort((a,b)=>a.block===b.block ?
        (a.entry.link.compareDocumentPosition(b.entry.link)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1) :
        Number(a.block.dataset.idx)-Number(b.block.dataset.idx));
      let previous;
      for (const row of ordered) {
        const {entry,block,rect} = row;
        if (!groups.has(block)) groups.set(block,[]);
        groups.get(block).push(row);
        row.anchor = rect.top-origin.top+rect.height/2;
        row.crowded = false;
        if (previous && !narrow && row.anchor < previous.anchor+previous.entry.button.offsetHeight+gap)
          previous.crowded = row.crowded = true;
        previous = row;
      }
      for (const {entry,crowded,block} of ordered) {
        if (entry.echo) entry.echo.hidden = !crowded && groups.get(block).length===1;
      }
      const reserve = new Map();
      let end = -Infinity, change = 0;
      for (const [block,group] of groups) {
        if (!block.style.getPropertyValue('--note-after')) spaces.delete(block);
        const bottom = block.getBoundingClientRect().bottom-origin.top-(spaces.get(block)||0);
        if (narrow) end = bottom+3-gap;
        for (const {entry,anchor} of group) {
          const {item,title,echo} = entry;
          const key = echo && !echo.hidden ? echo.lastElementChild : title;
          const rect = item.getBoundingClientRect();
          const center = key.getBoundingClientRect().top-rect.top+parseFloat(getComputedStyle(key).lineHeight)/2;
          const start = Math.max(end+gap,narrow ? bottom+3 : anchor-center);
          entry.y = start;
          end = start+rect.height;
        }
        // Bound the overhang of pathological runs of links. Ordinary
        // collisions use the white margin beside subsequent paragraphs.
        const space = Math.max(0,Math.ceil(end-bottom+(narrow ? 11 : -height*.85)));
        if (space) reserve.set(block,space);
      }
      for (const [block,old] of spaces) if (!settled && !reserve.has(block)) {
        block.style.removeProperty('--note-after');
        spaces.delete(block);
        if (block.isConnected && old) change++;
      }
      for (const [block,space] of reserve) if (!settled && spaces.get(block)!==space) {
        block.style.setProperty('--note-after',space+'px');
        spaces.set(block,space);
        change++;
      }
      if (change) {
        app.virt.invalidateAll();
        return layout(width,height,narrow,true);
      }
      for (const {entry} of ordered) {
        const top = entry.y.toFixed(1)+'px';
        if (entry.item.style.top!==top) entry.item.style.top = top;
      }
    }
    return {sync,rendered() { if (entries.size) schedule(); }};
  };
})(window);
