'use strict';

// Exercise the editor's real fields, decoder and export. The script in the
// picture would turn the sample pixel red in a scriptable SVG document.
module.exports = async function ({run,rec,sendChars,profile,dragFile}) {
  const fs = require('node:fs'), path = require('node:path');
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
  const dir = profile && fs.mkdtempSync(path.join(profile,'svg-'));
  async function open(raw,name) {
    const file = dir && path.join(dir,name+'.md');
    if (file) fs.writeFileSync(file,raw,{flag:'wx'});
    await call(async (raw,file) => {
      const a = __app;
      await a.setMode('live');
      if (file) {
        if (!await a.openDoc(await PF.read(file)) || a.filePath!==file) throw Error('Wrong SVG fixture');
      } else await a.openText(raw,'渡口.md',null);
    },raw,file);
    return file;
  }
  async function save(file,expected) {
    if (!file) return;
    const reopened = await call(async file => {
      const a = __app;
      if (a.filePath!==file || !await a.save()) return false;
      if (!await a.openDoc(await PF.read(file))) return false;
      const img = a.dom.content.querySelector('img.mf-img');
      await img.decode();
      return img.naturalWidth===54 && img.naturalHeight===29 && !a.dirty;
    },file);
    rec(path.basename(file)+' saved byte-for-byte and reopened with a decoded SVG',
      reopened && fs.readFileSync(file).equals(Buffer.from(expected)));
  }
  const svg = fill => '<svg xmlns="http://www.w3.org/2000/svg" width="54" height="29">'+
    '<title>渡口</title><!--'+'水'.repeat(260)+'-->'+
    '<rect id="paper" width="54" height="29" fill="'+fill+'"/>'+
    '<script>document.getElementById("paper").setAttribute("fill","red")</script></svg>';
  const url = color => 'data:image/svg+xml;base64,'+Buffer.from(svg(color)).toString('base64');
  const before = url('#286070'), after = url('#427131');
  let left = 0, right = before.length;
  while (left<right && before[left] === after[left]) left++;
  while (right>left && before[right-1] === after[right-1]) right--;
  const content = (src,ref) => ref
    ? '正文 ![船][江] 与 [文字][江]。\r\n\r\n[江]:\r\n  <'+src+'>  "渡口"  \r\n'
    : "甲![船]( <"+src+">  '渡口' )乙。  \r\n\r\n尾声。\n";

  for (const ref of [false,true]) {
    const raw = content(before,ref), expected = content(after,ref);
    const kind = ref ? 'SVG reference' : 'inline SVG';
    const file = await open(raw,kind);
    const opened = await call(async (raw,ref,before,left,right) => {
      const a = __app, e = a.editor;
      const q = selector => a.dom.content.querySelector(selector);
      const img = q('img.mf-img');
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,0,0);
      const pixel = Array.from(ctx.getImageData(2,2,1,1).data);
      let folded;
      if (ref) {
        q('.mf-refdef-chip').click();
        const preview = q('.mf-refdef-preview');
        await preview.decode();
        const prefix = raw.split('\r\n\r\n')[1].slice(0,600).replace(/\r\n/g,'\n');
        folded = preview.naturalHeight===29 && q('.mf-refdef-code').textContent===prefix &&
          q('.mf-refdef-syntax').textContent.includes('…') && q('a.mf-link').getAttribute('href')==='#';
        q('[data-refdef-edit]').click();
      } else {
        img.click();
        const field = q('.mf-delimiter-url');
        folded = field?.isContentEditable && field.textContent===before.slice(0,32)+'…' &&
          q('.mf-delimiter-img-bar').textContent==="![船]( <"+field.textContent+">  '渡口' )";
        a.dispatch('blockSource');
      }
      const ta = e.editTarget().ta, at = ta.value.indexOf(before);
      const block = raw.split('\r\n\r\n')[ref ? 1 : 0].replace(/\r\n$/,'').replace(/\r\n/g,'\n');
      const complete = a.mode==='live' && document.activeElement===ta && ta.value===block &&
        at>=0 && a.readDraft()===raw && !a.dirty;
      ta.setSelectionRange(at+left,at+right);
      return {folded,complete,pixel};
    },raw,ref,before,left,right);
    rec(kind+' is decoded as an image and exposes its complete Markdown in place',
      opened.folded && opened.complete && opened.pixel.join(',')==='40,96,112,255',opened);
    await sendChars(after.slice(left,right));
    const edited = await call(async (raw,expected,after) => {
      const a = __app;
      const changed = a.readDraft()===expected;
      const undo = a.undo() && a.readDraft()===raw;
      const redo = a.redo() && a.readDraft()===expected;
      const saved = a.commitActiveEdit() && a.doc.serialize()===expected;
      const img = a.dom.content.querySelector('img.mf-img');
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,0,0);
      const pixel = Array.from(ctx.getImageData(2,2,1,1).data);
      const html = a.buildExportHtml();
      const exported = html.includes('src="'+after+'"') && !html.includes('href="'+after+'"') &&
        !html.includes('data-mf-') && !html.includes('<script>');
      await a.setMode('source');
      const source = a.readDraft()===expected;
      await a.setMode('live');
      return {changed,undo,redo,saved,pixel,exported,source,live:a.readDraft()===expected};
    },raw,expected,after);
    rec(kind+' hidden bytes can be edited, undone, redone, exported and reopened in both views',
      edited.changed && edited.undo && edited.redo && edited.saved && edited.exported &&
      edited.source && edited.live && edited.pixel.join(',')==='66,113,49,255',edited);
    await save(file,expected);
  }

  // Web clips may offer only text/html. The pasted image owns Markdown
  // source; the surrounding web page does not own any editor attributes.
  const original = '甲乙\r\n', pasted = '甲![水面]('+before+')乙\r\n';
  const webFile = await open(original,'web-clip');
  const clip = await call(async (url,original,pasted) => {
    const a = __app, e = a.editor, data = new DataTransfer();
    e.enter(0,{caretOffset:1});
    data.setData('text/html','<img alt="水面" width="18" src="'+url+'" onload="void 0">');
    e.activeView().dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    const img = e.activeView().querySelector('img.mf-img');
    await img.decode();
    const clean = img.naturalWidth===54 && !img.hasAttribute('width') && !img.hasAttribute('onload');
    const exact = a.readDraft()===pasted;
    const undo = a.undo() && a.readDraft()===original;
    const redo = a.redo() && a.readDraft()===pasted;
    return {clean,exact,undo,redo};
  },before,original,pasted);
  rec('SVG pasted from HTML keeps only image content and editable Markdown',
    clip.clean && clip.exact && clip.undo && clip.redo,clip);
  await save(webFile,pasted);

  // Use real FileReader, drop/paste listeners and, on desktop, image IPC.
  // No access to the system clipboard or the user's Markdown is needed.
  const data = svg('#286070');
  const digest = require('node:crypto').createHash('sha256').update(data).digest('hex');
  const src = await run('PF.isElectron') ? '.assets/timaeus-'+digest+'.svg' : before;
  for (const [where,type] of [['reading','image/svg+xml'],['writing',''],['source','application/xml'],['paste','image/svg+xml']]) {
    const raw = '首段。\r\n\r\n舟行。\n';
    const token = '!['+(where==='source' ? '' : '图片')+']('+src+')';
    const expected = where==='reading' ? raw.replace('行。','行。'+token) : raw.replace('首','首'+token);
    const file = await open(raw,where);
    if (where==='reading' && dragFile) {
      // Chromium reads the file and chooses its MIME type. This covers the
      // actual dragenter/dragover/drop path without moving the OS pointer.
      const graphic = path.join(dir,'江上 有月 #1.SVG');
      fs.writeFileSync(graphic,data,{flag:'wx'});
      const point = await call(() => {
        const r = __app.dom.content.querySelector('.mf-block[data-idx="2"] p').getBoundingClientRect();
        return {x:r.right-2,y:r.top+r.height/2};
      });
      await dragFile(graphic,point);
    } else await call(async (where,type,data) => {
      const a = __app, transfer = new DataTransfer();
      transfer.items.add(new File([data],'水位图.SVG',{type}));
      if (where==='source') {
        await a.setMode('source');
        a.sourcePane.cm.setCursor({line:0,ch:1});
        a.sourcePane.cm.focus();
      } else if (where!=='reading') a.editor.enter(0,{caretOffset:1});
      const target = where==='reading' ? a.dom.content.querySelector('.mf-block[data-idx="2"] p') : document.activeElement;
      const r = target.getBoundingClientRect(), opts = {bubbles:true,cancelable:true};
      const event = where==='paste' ? new ClipboardEvent('paste',{...opts,clipboardData:transfer})
        : new DragEvent('drop',{...opts,dataTransfer:transfer,clientX:r.right-2,clientY:r.top+r.height/2});
      if (target.dispatchEvent(event)) throw Error('Image event was not handled');
    },where,type,data);
    const result = await call(async (raw,expected) => {
      const a = __app;
      for (let i=0; i<150 && a.readDraft()===raw; i++) await new Promise(done=>setTimeout(done,20));
      const exact = a.readDraft()===expected;
      if (!exact) return {exact,chars:a.readDraft().length,toast:a.dom.toast.textContent.slice(0,100)};
      const undo = a.undo() && a.readDraft()===raw;
      const redo = a.redo() && a.readDraft()===expected;
      await a.setMode('live');
      const img = a.dom.content.querySelector('img.mf-img');
      await img.decode();
      return {exact,undo,redo,width:img.naturalWidth,clear:!document.body.classList.contains('dragging-file')};
    },raw,expected);
    rec('SVG '+where+' insertion keeps its position, format and undo history',
      result.clear && result.exact && result.undo && result.redo && result.width===54,result);
    await save(file,expected);
    if (dir) rec('SVG '+where+' preserves vector bytes',fs.readFileSync(path.join(dir,src)).equals(Buffer.from(data)));
  }
};
