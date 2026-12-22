'use strict';

const fs = require('fs');
const path = require('path');
const {dialog} = require('electron');

// The picker supplies a private file. All navigation from Ctrl+O onward uses
// Chromium key events. Inspect actual accessibility nodes, not just attributes.
module.exports = async function ({run,rec,sendKey,wait,win,dir}) {
  const call = (fn,...args) => run('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const web = win.webContents, size = win.getContentSize(), zoom = web.getZoomFactor();
  const key = (k,...mods) => sendKey(k,mods);
  // Native buttons activate on a keypress. The main key helper only
  // sends keyDown and keyUp, sufficient for app shortcuts.
  const press = async (keyCode,char) => {
    web.sendInputEvent({type:'keyDown',keyCode});
    web.sendInputEvent({type:'char',keyCode:char});
    web.sendInputEvent({type:'keyUp',keyCode});
    await wait(70);
  };
  const gap = Array.from({length:55},(_,i) => '江上第'+i+'段。归去，也无风雨也无晴。').join('\n\n');
  const text = ['# 江上读记','回首向来萧瑟处。[^一]','[回到下篇](#下篇)','- [ ] 核对脚注',
    '| 篇名 | 页码 |\n| --- | ---: |\n| 定风波 | 12 |',gap,'## 下篇','有风入松。',gap,
    '## 尾声','此心安处是吾乡。','[^一]: 苏轼，定风波。'].join('\n\n');
  const temp = fs.mkdtempSync(path.join(require('os').tmpdir(),'timaeus-keys-'));
  const file = path.join(temp,'键盘试读.md');
  fs.writeFileSync(file,text);
  const open = dialog.showOpenDialog;
  const focus = () => call(() => {
    const a = __app, el = document.activeElement, r = el.getBoundingClientRect();
    return {name:el.id || el.className || el.tagName, role:el.getAttribute('role'),
      visible:r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth,
      text:el.textContent?.trim().slice(0,14),mode:a.mode,editing:a.editor.editing,scroll:Math.round(a.virt.getScrollTop())};
  });
  const photo = async name => {
    if (!dir) return;
    await wait(120);
    const image = await web.capturePage();
    fs.writeFileSync(path.join(dir,name+'.png'),image.resize({width:Math.min(win.getContentSize()[0],1000)}).toPNG());
  };
  const contrast = () => call(() => {
    const sample = document.createElement('span');
    document.body.appendChild(sample);
    const luminance = name => {
      sample.style.color = 'var(--'+name+')';
      const [r,g,b] = getComputedStyle(sample).color.match(/\d+/g).map(value => {
        const n = value/255;
        return n<=.04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
      });
      return .2126*r+.7152*g+.0722*b;
    };
    const bg = luminance('bg');
    const ratios = ['fg','muted','accent'].map(x => {
      const l = luminance(x);
      return +((Math.max(l,bg)+.05)/(Math.min(l,bg)+.05)).toFixed(2);
    });
    sample.remove();
    return ratios;
  });
  try {
    win.setContentSize(1112,730);
    await call(async () => {
      const a = __app;
      if (a.mode !== 'live') a.setMode('live');
      await a.openText('','未命名.md',null);
    });
    await wait(200);
    dialog.showOpenDialog = async () => ({canceled:false,filePaths:[file]});
    await key('O','control');
    for (let i=0; i<32 && !await call(file => __app.filePath === file,file);i++) await wait(60);
    dialog.showOpenDialog = open;
    const opened = await focus();
    const light = await contrast();
    rec('Ctrl+O opens the picker result in the blank window with reader focus',
      opened.name==='scroller' && await call(text => __app.doc.serialize()===text,text),opened);

    const cdp = web.debugger;
    const disconnect = require('./debug-session')(cdp);
    let ax;
    try {
      await cdp.sendCommand('Accessibility.enable');
      const {nodes} = await cdp.sendCommand('Accessibility.getFullAXTree');
      ax = nodes.filter(n => !n.ignored).map(n => ({role:n.role?.value,name:n.name?.value,
        level:n.properties?.find(p => p.name === 'level')?.value.value,
        checked:n.properties?.find(p => p.name === 'checked')?.value.value}));
      if (dir) fs.writeFileSync(path.join(dir,'accessibility.json'),JSON.stringify(ax,null,2));
    } finally {
      try { await cdp.sendCommand('Accessibility.disable'); }
      finally { disconnect(); }
    }
    const has = (role,name) => ax.some(n => n.role===role && (!name || n.name?.includes(name)));
    const controls = ax.filter(n => ['checkbox','link','heading','columnheader','navigation'].includes(n.role));
    rec('accessible headings, prose links, named footnotes, table headers, checkboxes and toolbar actions',
      ax.some(n => n.role==='heading' && n.name==='江上读记' && n.level===1) &&
      has('link','回到下篇') && has('link','脚注') && has('table') && has('columnheader','篇名') &&
      ax.some(n => n.role==='checkbox' && n.name==='核对脚注' && n.checked==='false') && has('button','查找') &&
      has('navigation','大纲') && !ax.some(n => n.role==='button' && !n.name),controls);

    await key('PageDown'); await wait(320);
    const down = await focus();
    await key('PageUp'); await wait(320);
    const back = await focus();
    rec('keyboard paging returns to the first line',down.scroll>200 && back.scroll<=1 && back.name==='scroller',{down,back});
    await key('Tab');
    const ref = await focus();
    await photo('01-note');
    await key('Enter');
    await wait(170);
    const atNote = await focus();
    const arrived = await call(() => {
      const a = __app, box = a.dom.scroller.getBoundingClientRect();
      const def = document.querySelector('#write .mf-footnote-def')?.getBoundingClientRect();
      return !!def && def.top >= box.top && def.top < box.bottom;
    });
    await key('Left','alt');
    const returned = await focus();
    rec('Tab and Enter follow a note without editing it and Alt+Left gives the page back',
      ref.text==='一' && ref.visible && arrived && atNote.editing<0 && returned.name==='scroller' &&
      returned.scroll<=1,{ref,atNote,returned});
    await key('Tab'); await key('Tab');
    const link = await focus();
    await key('Enter');
    const jumped = await focus();
    await key('Left','alt');
    rec('a keyboard-activated fragment link uses the reading return path',
      link.text==='回到下篇' && jumped.scroll>500 && jumped.editing<0 && (await focus()).scroll<=1,{link,jumped});

    await key('1','control','shift');
    const filter = await focus();
    if (filter.name === 'outline-filter') await web.insertText('下篇');
    await key('Down');
    const item = await focus();
    await photo('02-outline');
    await press('Enter','\r');
    const target = await focus();
    await key('Left','alt');
    const fromHeading = await focus();
    rec('the outline shortcut, filter, Down and Enter reach the title, Alt+Left resumes reading',
      filter.name==='outline-filter' && item.name.includes('ol-item') && item.text==='下篇' &&
      target.editing>=0 && target.text.includes('下篇') && fromHeading.name==='scroller' &&
      fromHeading.scroll<=1,{filter,item,target,fromHeading});

    await key('F','control');
    await web.insertText('风入松');
    await wait(270);
    const find = await focus();
    await key('Escape');
    const result = await focus();
    await key('Left','alt');
    const home = await focus();
    rec('find and close leave a page target, then return to the first page',
      find.name==='find-input' && result.name==='scroller' && result.scroll>500 && home.scroll<=1,{find,result,home});
    await key('/','control');
    const source = await focus();
    await key('/','control');
    const reader = await focus();
    rec('reader to source and back by keyboard keeps passive reading passive',
      source.mode==='source' && reader.mode==='live' && reader.name==='scroller' &&
      reader.editing<0 && reader.scroll<=1,{source,reader});

    await key(',','control');
    const settings = await focus();
    await key('Down');
    const layout = await focus();
    await key('Tab','shift');
    const wrap = await call(() => !!document.activeElement.closest('#settings'));
    await key('Escape');
    const resume = await focus();
    await key('F1');
    await key('/','control');
    await key('Tab','shift');
    await key('Tab','shift');
    const help = await call(() => __app.mode==='live' && !!document.activeElement.closest('#help-modal'));
    await key('Escape');
    const resumeHelp = await focus();
    rec('Tab stays inside preferences and help, Escape returns to the document',
      settings.role==='tab' && layout.mode==='live' && layout.role==='tab' && layout.name!==settings.name &&
      wrap && help && resume.name==='scroller' && resumeHelp.name==='scroller',
      {settings,layout,wrap,help,resume,resumeHelp});
    await call(() => __app.setTheme('dark'));
    const dark = await contrast();
    rec('body, secondary text and accent contrast on light and dark page backgrounds',
      [...light,...dark].every(x => x>=4.5),{light,dark});
    win.setContentSize(740,710);
    web.setZoomFactor(1.5);
    await wait(220);
    await key(',','control');
    await photo('03-settings-dark');
    const compact = await call(() => {
      const modal = document.querySelector('#settings [role=dialog]') || document.getElementById('settings');
      const r = document.activeElement.getBoundingClientRect();
      return {window:[innerWidth,innerHeight],overflow:modal.scrollWidth-modal.clientWidth,
        visible:r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth};
    });
    await key('Escape');
    await key('1','control','shift');
    await photo('04-sidebar-dark');
    await key('Escape');
    await photo('05-reader-dark');
    const end = await focus();
    const clean = await call(text => {
      const a = __app;
      return !a.dirty && !a.doc.undoStack.length && !a.doc.redoStack.length && a.doc.serialize()===text;
    },text);
    rec('at 150% zoom in a narrow dark window the controls fit, Escape reveals the article, bytes unchanged',
      compact.overflow<2 && compact.visible && end.name==='scroller' && end.visible && clean &&
      await call(() => __app.dom.outline.classList.contains('hidden')) &&
      fs.readFileSync(file,'utf8')===text,{compact,end,clean});

    web.setZoomFactor(zoom);
    win.setContentSize(1112,730);
    await wait(180);
    await key('Tab'); await key('Tab'); await key('Tab');
    const box = await focus();
    await press('Space',' ');
    const toggled = await focus();
    const onlyBox = await call(text => __app.serialize()===text.replace('[ ]','[x]'),text);
    await key('Z','control');
    const undone = await call(text => __app.serialize()===text && document.activeElement.matches('.mf-task:not(:checked)'),text);
    await key('Y','control');
    const redone = await call(() => document.activeElement.matches('.mf-task:checked'));
    rec('Space, undo and redo retain the task focus and change only the marker',
      box.name==='mf-task' && toggled.name==='mf-task' && onlyBox && undone && redone,
      {box,toggled,onlyBox,undone,redone});

    const scroll = await call(async () => {
      const a = __app, prose = '江流天地外，山色有无中。'.repeat(170);
      await a.openText('[前页](#卷首) '+prose+' [本页](#卷末) '+prose,'长段落.md',null);
      const link = a.dom.content.querySelectorAll('.mf-link')[1];
      link.scrollIntoView({block:'center'});
      a.dom.scroller.focus({preventScroll:true});
      return a.virt.getScrollTop();
    });
    await wait(140);
    await key('Tab');
    const next = await focus();
    rec('Tab from a long paragraph skips a mounted link above the current page',
      next.text==='本页' && next.visible && Math.abs(next.scroll-scroll)<2,{scroll,next});

    await call(async () => {
      const a = __app;
      await a.openText('# 目录\n\n'+Array.from({length:3000},(_,i) => '## 第'+i+'篇').join('\n\n'),'长大纲.md',null);
      a.dom.scroller.focus();
    });
    await key('1','control','shift'); await key('Down');
    await key('Left');
    const folded = await call(() => __app._outlineView.rows.length);
    await key('Right'); await key('End');
    const last = await focus();
    const outline = await call(() => {
      const v = __app._outlineView;
      return {length:v.rows.length,mounted:v.buttons.size,stops:v.el.querySelectorAll('.ol-item[tabindex="0"]').length};
    });
    await key('Home');
    const first = await focus();
    await key('End'); await press('Enter','\r');
    const heading = await focus();
    rec('one Tab stop, Home/End and folding span thousands of unmounted outline rows',
      folded===1 && outline.length===3001 && outline.mounted<100 && outline.stops===1 &&
      last.visible && last.text==='第2999篇' && first.visible && first.text==='目录' &&
      heading.visible && heading.editing>5000 && heading.text.includes('第2999篇'),{folded,outline,last,first,heading});

    for (const [k,...mods] of [[',','control'],['F1'],['1','control','shift'],['L','control','shift']]) {
      await call(async () => {
        const a = __app;
        await a.openText('一叶轻舟过江南。','江南.md',null);
        a.editor.enter(0);
        const text = a.editor.activeView().querySelector('p').firstChild;
        getSelection().setBaseAndExtent(text,4,text,2);
      });
      await key(k,...mods);
      await wait(50);
      await key('Escape');
      const before = await call(() => {
        const s = getSelection();
        return [__app.editor.editing,s.toString(),s.anchorOffset,s.focusOffset];
      });
      await web.insertText('中');
      const after = await call(() => __app.serialize());
      rec(k+' returns a reversed selection to its paragraph for immediate input',
        before.join('|')==='0|轻舟|4|2' && after==='一叶中过江南。',{before,after});
    }
  } finally {
    dialog.showOpenDialog = open;
    web.setZoomFactor(zoom);
    win.setContentSize(...size);
    await call(async () => {
      const a = __app;
      a.closeHelp(); a.closeSettings();
      if (a.mode !== 'live') a.setMode('live');
      a.setTheme('light');
      await a.openText('正文','正文.md',null);
    });
    await wait(140);
    fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
};
