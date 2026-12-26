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
    let identity, revision, cache, frame, dirty, events, hasColumn = false, ordered = [];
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
      ordered = [];
      rail.replaceChildren();
      rail.remove();
      const changed = spaces.size || scroller.classList.contains('with-note-margin');
      for (const block of spaces.keys()) block.style.removeProperty('--note-after');
      spaces.clear();
      app.virt.overscanBefore = 0;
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
      ordered = [];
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
        ordered.push(entry);
        keep.add(link);
      }
      for (const [link,entry] of entries) if (!keep.has(link)) remove(entry);
      let next = rail.firstElementChild;
      for (const {item} of ordered) {
        if (item!==next) rail.insertBefore(item,next);
        next = item.nextElementSibling;
      }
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
      // Keep the paragraph alive while its last card can still be read.
      const lookBehind = wide ? Math.ceil(height*.85) : 0;
      if (lookBehind!==app.virt.overscanBefore) {
        app.virt.overscanBefore = lookBehind;
        app.virt.requestRender();
      }
      if (changed) app.virt.invalidateAll();
      layout(width,height,narrow);
    }

    // Cards are siblings of #write. On a small page only a measured blank
    // inset is reserved in each block, never a span in a selection or draft.
    function layout(width,height,narrow) {
      const origin = rail.getBoundingClientRect(), paper = content.getBoundingClientRect();
      const gutter = parseFloat(getComputedStyle(content).getPropertyValue('--page-gutter'));
      const right = paper.right-origin.left-gutter;
      // Keep clear of the scrollbar. Share the extra space with the gap
      // beside the prose before taking any more width from long titles.
      const edge = Math.min(22,Math.max(16,Math.round(width*.02)));
      const room = width-right-edge, maxColumn = 216;
      const preferredGap = Math.min(38,Math.max(15,width*.032-11));
      const inset = Math.min(preferredGap,Math.max(16,room-maxColumn));
      const column = narrow ? Math.min(382,paper.width-2*gutter) : Math.min(maxColumn,room-inset);
      rail.style.setProperty('--rail-width',Math.max(0,column)+'px');
      rail.style.setProperty('--rail-left',(narrow?right-column:right+inset)+'px');
      rail.classList.toggle('slim',!narrow && width<1000);
      const gap = narrow ? 11 : width<840 ? 13 : 16;
      const groups = [], reserve = new Map();
      // Subtract the old reserve before deciding which lines collide. Using
      // last frame's expanded gaps would toggle the labels on every redraw.
      let previous, removed = 0;
      for (const entry of ordered) {
        const block = entry.link.closest('.mf-block');
        const rect = entry.link.getClientRects()[0];
        const hidden = !block || !rect?.height;
        if (entry.item.hidden!==hidden) entry.item.hidden = hidden;
        if (hidden) continue;
        let group = groups.at(-1);
        if (group?.block!==block) {
          const old = parseFloat(block.style.getPropertyValue('--note-after')) || 0;
          group = {block,rows:[],counts:new Map(),before:removed,
            bottom:block.getBoundingClientRect().bottom-origin.top-removed-old};
          groups.push(group);
          removed += old;
        }
        const row = {entry,anchor:rect.top-origin.top+rect.height/2-group.before};
        group.rows.push(row);
        row.rank = (group.counts.get(entry.label)||0)+1;
        group.counts.set(entry.label,row.rank);
        if (previous && !narrow && row.anchor < previous.anchor+previous.entry.button.offsetHeight+gap)
          previous.crowded = row.crowded = true;
        previous = row;
      }
      for (const group of groups) for (const {entry,crowded,rank} of group.rows) {
        if (!entry.echo) continue;
        const hide = !crowded && group.rows.length===1;
        if (entry.echo.hidden!==hide) entry.echo.hidden = hide;
        const ordinal = group.counts.get(entry.label)>1 ? String(rank) : '';
        if (ordinal!==entry.ordinal) {
          entry.ordinal = ordinal;
          const text = entry.echo.lastElementChild;
          if (ordinal) text.dataset.ordinal = ordinal;
          else delete text.dataset.ordinal;
        }
      }
      for (const group of groups) {
        let end = -Infinity;
        for (const row of group.rows) {
          const {entry,anchor} = row;
          const {item,title,echo} = entry;
          const key = echo && !echo.hidden ? echo.lastElementChild : title;
          const rect = item.getBoundingClientRect();
          const center = key.getBoundingClientRect().top-rect.top+parseFloat(getComputedStyle(key).lineHeight)/2;
          row.start = Math.max(end+gap,narrow ? group.bottom+3 : anchor-center);
          end = row.start+rect.height;
        }
        group.start = group.rows[0].start;
        group.end = end;
      }

      // Two neighbouring passages can share the margin. A sustained run of
      // collisions needs room as it goes or the cards drift a screen behind.
      const tight = groups.map((g,i)=>g.end+gap>groups[i+1]?.start);
      let end = -Infinity, added = 0, change = false;
      for (const [i,group] of groups.entries()) {
        const push = Math.max(0,end+gap-group.start-added);
        for (const row of group.rows) row.entry.y = row.start+push+added;
        end = group.end+push+added;
        const continuous = tight[i] && (tight[i-1] || tight[i+1]);
        const limit = Math.min(group.bottom+(narrow ? -11 : height*.85),
          continuous ? groups[i+1].start-gap : Infinity);
        const space = Math.max(0,Math.ceil(group.end+push-limit));
        if (space) reserve.set(group.block,space);
        added += space;
      }
      for (const block of spaces.keys()) if (!reserve.has(block)) {
        if (block.isConnected && block.style.getPropertyValue('--note-after')) change = true;
        block.style.removeProperty('--note-after');
        spaces.delete(block);
      }
      for (const [block,space] of reserve) if (block.style.getPropertyValue('--note-after')!==space+'px') {
        block.style.setProperty('--note-after',space+'px');
        spaces.set(block,space);
        change = true;
      }
      if (change) app.virt.invalidateSpacing();
      for (const entry of ordered) {
        if (entry.item.hidden) continue;
        const top = entry.y.toFixed(1)+'px';
        if (entry.item.style.top!==top) entry.item.style.top = top;
      }
    }
    return {sync,rendered() { if (entries.size) schedule(); }};
  };
})(window);
