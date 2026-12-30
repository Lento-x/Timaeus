'use strict';

// Exercise the editor's real fields, decoder and export. The script in the
// picture would turn the sample pixel red in a scriptable SVG document.
module.exports = async function ({run,rec,sendChars}) {
  const call = (fn,...args) => run('('+fn+')(...'+JSON.stringify(args)+')');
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
    const opened = await call(async (raw,ref,before,left,right) => {
      const a = __app, e = a.editor;
      await a.setMode('live');
      await a.openText(raw,'渡口.md',null);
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
  }
};
