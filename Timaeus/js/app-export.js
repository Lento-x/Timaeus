/* Export a single committed revision. The editor stays usable while diagrams
 * render and while the user chooses a destination. */
(function (global) {
  'use strict';
  const {MF,PF} = global, {App} = MF;

  const CSS = `
body {
  font-family:var(--prose-font);font-size:var(--font-size);line-height:var(--line-height);
  color:var(--fg);background-color:var(--bg);background-image:var(--bg-image);
  max-width:var(--line-width);margin:40px auto;padding:0 24px;overflow-wrap:anywhere
}
body > :first-child{margin-top:0}
p{margin:0 0 1em}
h1,h2,h3,h4,h5,h6{font-family:var(--heading-font);line-height:1.34;break-after:avoid}
h1,h2{border-bottom:var(--heading-rule)}
h1{font-size:var(--h1-size);padding-bottom:.28em;margin:calc(2.65 * var(--font-size)) 0 calc(1.1 * var(--font-size))}
h2{font-size:var(--h2-size);padding-bottom:.22em;margin:calc(2.2 * var(--font-size)) 0 var(--font-size)}
h3{font-size:var(--h3-size);margin:calc(1.85 * var(--font-size)) 0 calc(.8 * var(--font-size))}
h4{font-size:var(--h4-size);margin:calc(1.65 * var(--font-size)) 0 calc(.72 * var(--font-size))}
h5,h6{margin:calc(1.5 * var(--font-size)) 0 calc(.65 * var(--font-size))}
h5{font-size:var(--h5-size)}
h6{font-size:var(--h6-size);color:var(--muted)}
h1+h2,h1+h3,h2+h3,h3+h4{margin-top:calc(1.15 * var(--font-size))}
ul,ol{margin:1em 0 1.15em;padding-left:1.7em}
li{margin:.36em 0}
.mf-tight .mf-li{margin:.24em 0}
.mf-tight .mf-li>.mf-p{margin:0}
.mf-li>*:first-child{margin-top:0}
.mf-li>*:last-child{margin-bottom:0}
.mf-li-task{list-style:none;margin-left:-1.4em}
.mf-li-task>input{margin-right:.5em;accent-color:var(--accent)}
.mf-li-task>p:first-of-type{display:inline;margin:0}
blockquote{
  border-left:var(--quote-border-w) solid color-mix(in srgb,var(--muted) 34%,transparent);
  margin:1.25em 0 1.25em .75em;padding:.22em 0 .22em 1.05em
}
blockquote>p{margin:.55em 0;white-space:pre-line}
blockquote>*:first-child{margin-top:0}
blockquote>*:last-child{margin-bottom:0}
code{font-family:var(--mono-font);background:var(--code-bg);border:1px solid var(--border);padding:.1em .38em;border-radius:5px;font-size:.88em}
pre{
  background:var(--code-bg);border:1px solid var(--border);border-radius:var(--code-radius);
  padding:13px 15px;margin:1.25em 0;white-space:pre-wrap;overflow-wrap:anywhere;
  font: .87em/1.62 var(--mono-font);tab-size:4
}
pre code{font:inherit;background:none;border:none;padding:0}
table{border-collapse:collapse;width:100%;margin:1.25em 0}
th,td{border:var(--table-border-w) solid var(--border);padding:.38em .75em;overflow-wrap:anywhere}
.mf-table-wrap{overflow-x:auto}
.mf-table :is(th,td){min-width:clamp(1em,100vw / var(--columns) - 2.5em,3.2em)}
thead tr{background:var(--table-head-bg,color-mix(in srgb,var(--fg) 7.5%,transparent))}
th{font-weight:650}
tbody tr:nth-child(even){background:var(--table-stripe,color-mix(in srgb,var(--fg) 5.5%,transparent))}
img,.mf-mermaid svg{max-width:100%;height:auto}
.mf-mermaid{text-align:center;margin:1em 0}
.mf-mermaid pre{text-align:left}
.mf-math-raw{font-family:var(--mono-font);white-space:pre-wrap}
hr{border:none;border-top:2px solid var(--border);margin:1.85em 0}
a{color:var(--accent);text-decoration:var(--link-underline)}
mark{background:var(--mark)}
.mf-fnref{font-size:.75em;line-height:0}
.mf-fnref a,.mf-returns a{text-decoration:none}
.mf-footnote-def{display:flex;align-items:baseline;gap:.6em;margin:1em 0;font-size:.91em}
.mf-footnote-def>span{color:var(--muted)}
.mf-footnote-def>div{min-width:0}
.mf-footnote-def>div>:last-child{margin-bottom:0}
.mf-returns{display:flex;flex-wrap:wrap;gap:.5em;max-width:40%;flex-shrink:0}
.t-k{color:var(--tok-k);font-weight:600}
.t-s{color:var(--tok-s)}
.t-c{color:var(--tok-c);font-style:italic}
.t-n{color:var(--tok-n)}
.t-f{color:var(--tok-f)}
.t-t{color:var(--tok-t)}
.t-b{color:var(--tok-b)}
.t-a{color:var(--tok-a)}
.t-v{color:var(--tok-v)}
.t-d{color:var(--tok-d)}
.t-h{color:var(--tok-h);font-weight:600}
@page{margin:16mm 17mm}
@media print{
  body{margin:0;max-width:none;padding:0}
  .mf-frontmatter{display:none}
  .mf-frontmatter + *{margin-top:0}
  .mf-table-wrap{overflow:visible}
  tr,pre,img,.mf-mermaid,.mf-math-block{break-inside:avoid}
  .mf-li-task>input{appearance:none;vertical-align:-.07em;width:1em;height:1em;border:1px solid var(--muted);border-radius:2px}
  .mf-li-task>input:checked::after{content:"";display:block;width:.25em;height:.52em;margin:.03em .27em;border:solid var(--fg);border-width:0 .16em .16em 0;transform:rotate(45deg)}
  thead{display:table-header-group}
  p,pre{orphans:2;widows:2}
}
`;

  const variables = new Set(Array.from(CSS.matchAll(/var\((--[\w-]+)/g),m => m[1]));
  function theme() {
    const style = getComputedStyle(document.documentElement), values = [];
    for (const name of variables) {
      const value = style.getPropertyValue(name).trim();
      if (value) values.push(name+':'+value);
    }
    return values.join(';').replace(/</g,'\\3c ');
  }

  // Resolve internal links in the same order as a click in the editor.
  // A heading change may still be waiting for the sidebar to refresh.
  function anchors(app) {
    let ids;
    return url => {
      if (/^#(?:h-\d+$|fn(?:ref)?-)/.test(url)) return url;
      if (!ids) {
        ids = new Map();
        for (const h of app._olT ? MF.outline.headings(app.doc) : app.outline) {
          const key = MF.headingSlug(h.text || '');
          if (!ids.has(key)) ids.set(key,'#h-'+h.id);
        }
      }
      try { return ids.get(MF.headingSlug(decodeURIComponent(url.slice(1)))) || url; }
      catch (_) { return url; }
    };
  }

  App.prototype.buildExportHtml = function (options) {
    if (!this.commitActiveEdit({keepEditing:true})) return null;
    const body = MF.renderDocument(this.li,this.doc.blocks,{
      ...this.renderOpts(),live:false,forExport:true,anchorUrl:anchors(this),...options
    });
    const katex = !body.includes('class="katex') ? '' : PF.isElectron
      ? '<!-- MARKFLOW_KATEX -->'
      : '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">';
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
      '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+MF.escapeHtml(this.fileName)+'</title>'+
      katex+'<style>:root{'+theme()+'}'+CSS+'</style></head><body class="markdown-body">'+body+'</body></html>';
  };

  function returnLinks(label,count) {
    const links = [];
    for (let i = 1; i <= count; i++) {
      const id = MF.inline.referenceId(encodeURIComponent(label),i);
      links.push('<a href="#'+id+'" aria-label="返回脚注 '+MF.escapeHtml(label)+' 的第 '+i+' 处引用">↩'+(count > 1 ? i : '')+'</a>');
    }
    return links.length ? '<nav class="mf-returns" aria-label="返回引用处">'+links.join('')+'</nav>' : '';
  }

  async function publish(app,format) {
    const printing = format === 'print', action = printing ? '打印' : '导出';
    if (!app.blocks.length) { app.toast('没有可'+action+'的内容'); return false; }
    const title = app.fileName, name = title.replace(/\.[^.]+$/, '') + '.' + format;
    // Only relative resources receive this base. Absolute links, code,
    // and occurrences of a file name in prose are never searched/replaced.
    const key = crypto.randomUUID();
    const base = format === 'html' && PF.isElectron && app.baseUrl
      ? {url:app.baseUrl,marker:'timaeus-'+key+'/'} : null;
    const pending = [], refs = new Map();
    const later = fill => '<!--'+key+':'+(pending.push(fill)-1)+'-->';
    let failed = 0;
    let html = app.buildExportHtml({
      baseUrl:base?.marker || app.baseUrl,
      footnoteRefs:refs,
      noteLinks:label => later(() => returnLinks(label,refs.get(label))),
      diagram:(source,fallback) => later(async () => {
        try { return await MF.renderDiagram('mmd-export-'+crypto.randomUUID(),source); }
        catch (_) { failed++; return fallback; }
      })
    });
    if (html === null) return false;
    if (pending.length) {
      // Render sequentially to keep only one temporary diagram in the DOM.
      for (let i = 0; i < pending.length; i++) pending[i] = await pending[i]();
      html = html.replace(new RegExp('<!--'+key+':(\\d+)-->','g'),(_,i) => pending[i]);
    }
    const result = printing ? await PF.print(html,title) : format === 'pdf'
      ? await PF.pdf(html,title,name)
      : await PF.export(name,html,[{name:'HTML',extensions:['html']}],base);
    if (result?.error) { app.toast(action+'失败：'+result.error,'error'); return false; }
    if (!result || (printing && !result.printed)) return false;
    const warnings = [result.warning,failed && failed+' 个图表无法渲染，已保留源码'].filter(Boolean);
    if (!printing || warnings.length) {
      app.toast([printing ? '已发送到打印机' : '已导出 '+(result.name || name),...warnings].join('。'),warnings.length ? 'error' : '');
    }
    return true;
  }

  App.prototype.exportHtml = function () { return publish(this,'html'); };
  App.prototype.exportPdf = function () { return publish(this,'pdf'); };
  App.prototype.print = function () { return publish(this,'print'); };
})(typeof window !== 'undefined' ? window : globalThis);
