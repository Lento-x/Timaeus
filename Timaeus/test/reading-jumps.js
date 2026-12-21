'use strict';

module.exports = async function ({run,rec,wait,win,sendKey}) {
  const call = (fn,...args) => run('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const head = '提要[^甲]。\r\n\r\n';
  const gap = Array.from({length:110},(_,i) => '第'+i+'段　'+'回首向来萧瑟处，归去，也无风雨也无晴。'.repeat(5)).join('\r\n\r\n');
  const passage = '> - 不妨**吟啸徐行**，且看此处[^甲]。\r\n> - 第二项。';
  const section = '## 次章';
  const text = ['# 题目',head+gap,passage,gap,section,'竹杖芒鞋轻胜马。',gap,'## 结语','竹杖芒鞋。','[^甲]: 一蓑烟雨任平生。'].join('\r\n\r\n');
  const size = win.getContentSize();
  win.setContentSize(1152,760);
  await wait(120);
  const key = (k,modifier) => sendKey(k,modifier ? [modifier] : []);
  async function click(selector,control) {
    const p = await call(selector => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
    },selector);
    if (!p) return;
    for (const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type,...p,
      modifiers:control ? ['control'] : [],button:'left',clickCount:1});
    await wait(100);
  }
  async function open(kind) {
    await call(async (text,kind) => {
      const a = __app;
      await a.openText(text,'反复引用.md',null);
      const idx = a.blocks.findIndex(b => b.type === 'quote');
      const el = a.virt.scrollToIndex(idx,'start');
      a.virt.scrollBy(-96);
      if (kind !== 'read') {
        a.editor.enter(idx);
        const n = el.querySelector('strong').firstChild;
        getSelection().setBaseAndExtent(n,kind === 'select' ? 3 : 1,n,1);
      }
    },text,kind);
    return state();
  }
  async function state() {
    await wait(130);
    return call(text => {
      const a = __app, el = document.querySelector('#write .mf-quote strong'), s = getSelection();
      const box = a.dom.scroller.getBoundingClientRect(), r = el?.getBoundingClientRect();
      const note = document.querySelector('#fn-甲')?.getBoundingClientRect();
      const active = document.activeElement;
      return {y:r ? Math.round(r.top-box.top) : null,note:!!note && note.bottom>box.top && note.top<box.bottom,
        focused:active.id || active.className || active.tagName,
        editing:a.editor.editing,selected:s.toString().slice(0,16),backward:s.anchorOffset>s.focusOffset,
        same:a.doc.serialize() === text && !a.dirty && !a.undoStack.length && !a.redoStack.length};
    },text);
  }
  function returned(before,after,kind) {
    return before.same && after.same && before.y > 0 && after.y != null && Math.abs(after.y-before.y) <= 2 &&
      (kind === 'read' ? after.focused === 'scroller' && after.editing === -1 :
       after.editing === before.editing && after.focused === 'mf-view' &&
       (kind === 'edit' || (after.backward && after.selected === '啸徐')));
  }
  async function type(kind) {
    if (kind === 'read') {
      await key('PageDown');
      await wait(260);
      const down = await state();
      return down.same && (down.y == null || down.y < 0);
    }
    await win.webContents.insertText('中');
    return call((text,kind) => {
      const a = __app;
      const wrote = a.serialize() === text.replace('吟啸徐行',kind === 'edit' ? '吟中啸徐行' : '吟中行');
      if (!wrote) return false;
      a.undo();
      const s = getSelection();
      const restored = a.doc.serialize() === text && (kind === 'edit' || (s.toString() === '啸徐' && s.anchorOffset>s.focusOffset));
      a.redo();
      return restored && a.serialize().includes(kind === 'edit' ? '吟中啸徐行' : '吟中行');
    },text,kind);
  }

  for (const jump of ['note','outline','find']) {
    for (const kind of ['read','edit','select']) {
      const before = await open(kind);
      let arrived;
      if (jump === 'note') {
        await click('.mf-quote .mf-fnref a',true);
        arrived = (await state()).note;
        await click('#fn-甲 .mf-fn-back');
      } else if (jump === 'outline') {
        const selector = await call(() => {
          const target = [...document.querySelectorAll('.ol-item')].find(el => el.textContent === '次章');
          return '.ol-item[data-id="'+target?.dataset.id+'"]';
        });
        await click(selector);
        arrived = await call(() => __app.editor.activeView()?.textContent.includes('次章') === true);
        await key('Left','alt');
      } else {
        await key('F','control');
        await win.webContents.insertText('竹杖芒鞋');
        await wait(300);
        await key('Enter');
        const matches = await call(() => __app.finder.matches.length);
        await key('Escape');
        const at = await state();
        arrived = matches === 2 && at.same && at.y == null && at.focused === 'scroller';
        await key('Left','alt');
      }
      const after = await state(), next = await type(kind);
      rec(jump+' returns to '+kind+' after distant blocks unmount, preserving the next key and undo',
        arrived && returned(before,after,kind) && next,{before,arrived,after,next});
    }
  }

  await open('select');
  await click('.mf-quote .mf-fnref a',true);
  await call(() => {
    const a = __app;
    a.editor.enter(a.blocks.findIndex(b => b.type === 'footnote'));
    getSelection().collapse(a.editor.activeView().querySelector('.mf-fn-body p').firstChild,2);
  });
  await win.webContents.insertText('补');
  await click('#fn-甲 .mf-fn-back');
  const edited = await state();
  const changed = await call(text => {
    const a = __app;
    const ok = a.doc.serialize() === text.replace('一蓑烟','一蓑补烟') && a.dirty;
    a.undo();
    return ok && a.serialize() === text;
  },text);
  rec('editing the note resumes reading without reactivating a stale selection',
    changed && edited.y > 0 && edited.editing < 0 && !edited.selected && edited.focused === 'scroller',{changed,edited});

  const empty = await open('edit');
  await call(() => { __app.dom.findInput.value = ''; });
  await key('F','control');
  await win.webContents.insertText('本页绝无此词');
  await wait(260);
  await key('Escape');
  const cancelled = await state();
  rec('an unsuccessful search returns to the insertion point',
    returned(empty,cancelled,'edit') && await type('edit'),{empty,cancelled});

  const start = await open('read');
  await click('.mf-quote .mf-fnref a',true);
  await click('#st-back');
  const byButton = await state();
  rec('the return button works without a keyboard',returned(start,byButton,'read'),{start,byButton});

  await open('select');
  await key('/','control');
  const sourceStart = await call(() => {
    const a = __app;
    const orig = a.sourcePane.livePosition();
    a.focusOutlineHeading(a.outline.find(h => h.text === '次章').id);
    return {orig,jump:a.sourcePane.livePosition()};
  });
  await key('Left','alt');
  const src = await call(() => {
    const a = __app, cm = a.sourcePane.cm;
    return {selection:cm.getSelection(),reverse:cm.getCursor('head').ch < cm.getCursor('anchor').ch,
      active:a.mode === 'source' && cm.hasFocus()};
  });
  await key('/','control');
  const live = await state();
  rec('source navigation returns both endpoints and typing still replaces the selection in live mode',
    src.active && src.reverse && src.selection === '啸徐' && live.backward && live.selected === '啸徐' &&
    await type('select'),{src,live,sourceStart});

  await open('read');
  const bounds = await call(() => {
    const a = __app, e = a.editor;
    const start = e.docPointFromDom(document.querySelector('.mf-quote strong').firstChild,1);
    const blockIdx = a.blocks.findIndex(b => MF.blockText(a.li,b).startsWith('竹杖芒鞋轻胜马'));
    const end = {blockIdx,blockId:a.blocks[blockIdx].id,charOffset:2};
    e.showSelection(start,end,true);
    return e.getDocSelectionBounds();
  });
  await click('.mf-quote .mf-fnref a',true);
  await click('#fn-甲 .mf-fn-back');
  const cross = await call(() => __app.editor.getDocSelectionBounds());
  win.webContents.sendInputEvent({type:'char',keyCode:'中'});
  await wait(100);
  const continued = await call(text => {
    const a = __app, raw = a.serialize();
    const nearby = raw.slice(raw.indexOf('不妨'),raw.indexOf('不妨')+28);
    a.undo();
    return {nearby,same:a.doc.serialize()===text,reverse:a.editor.getDocSelectionBounds()?.reversed};
  },text);
  rec('a virtual reverse selection through the next section survives a footnote visit and undo',
    cross?.reversed && cross.start.charOffset === bounds.start.charOffset && cross.end.blockId === bounds.end.blockId &&
    continued.nearby.startsWith('不妨**吟中**芒鞋轻胜马。') && continued.same && continued.reverse,{cross,continued});

  const file = require('path').join(require('os').tmpdir(),'阅读恢复-'+process.pid+'.md');
  await call(async (text,file) => {
    const a = __app;
    await a.openText(text,'阅读恢复.md',file);
    a.virt.scrollToIndex(a.blocks.findIndex(b => b.type === 'quote'),'start');
    a.virt.scrollBy(-111);
  },text,file);
  const stored = await state();
  await wait(380);
  await call(async () => {
    const a = __app;
    await a.openText('另一篇','另一篇.md',null);
    a.zoomText(4);
  });
  win.setContentSize(706,760);
  await wait(150);
  await call((text,file) => __app.openText(text,'阅读恢复.md',file),text,file);
  const reopened = await state();
  rec('a new layout reopens by source location without retaining the text in settings',
    reopened.same && reopened.y != null && Math.abs(stored.y-reopened.y) < 36 &&
    await call(() => !localStorage.getItem('markflow.scroll').includes('吟啸')),{stored,reopened});
  await call(() => __app.zoomText(-4));
  await call(() => __app.scrollToAnchor('fn-甲'));
  const prevented = await call(async () => {
    const a = __app;
    await a.openText('另一本书。','新书.md',null);
    return a.returnToReading?.() === false && a.serialize() === '另一本书。' && !a.editor.isEditing();
  });
  rec('a return cannot change the location or selection in a different document',prevented);
  win.setContentSize(...size);
  await wait(120);
};
