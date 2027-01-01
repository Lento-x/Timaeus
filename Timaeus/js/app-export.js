/* Export a single committed revision. The editor stays usable while diagrams
 * render and while the user chooses a destination. */
(function (global) {
  'use strict';
  const {MF,PF} = global, {App} = MF;

  const CSS = `
body {
  font-family:var(--prose-font);font-size:var(--font-size);line-height:var(--line-height);letter-spacing:var(--letter-spacing);
  color:var(--fg);background-color:var(--bg);background-image:var(--bg-image);
  max-width:var(--line-width);margin:40px auto;padding:0 24px;overflow-wrap:anywhere
}
body > :first-child{margin-top:0}
p{margin:0 0 1em}
h1,h2,h3,h4,h5,h6{font-family:var(--heading-font);font-weight:var(--heading-weight);line-height:1.34;break-after:avoid}
h1,h2{border-bottom:var(--heading-rule)}
h1{font-size:var(--h1-size);padding-bottom:.28em;margin:calc(2.65 * var(--font-size)) 0 calc(1.1 * var(--font-size))}
h2{font-size:var(--h2-size);padding-bottom:.22em;margin:calc(2.2 * var(--font-size)) 0 var(--font-size)}
h3{font-size:var(--h3-size);margin:calc(1.85 * var(--font-size)) 0 calc(.8 * var(--font-size))}
h4{font-size:var(--h4-size);margin:calc(1.65 * var(--font-size)) 0 calc(.72 * var(--font-size))}
h5,h6{margin:calc(1.5 * var(--font-size)) 0 calc(.65 * var(--font-size))}
h5{font-size:var(--h5-size)}
h6{font-size:var(--h6-size);color:var(--ui-muted)}
h1+h2,h1+h3,h2+h3,h3+h4{margin-top:calc(1.15 * var(--font-size))}
ul,ol{margin:1em 0 1.15em;padding-left:1.7em}
li{margin:.36em 0}
.mf-tight .mf-li{margin:.24em 0}
.mf-tight .mf-li>.mf-p{margin:0}
.mf-li>*:first-child{margin-top:0}
.mf-li>*:last-child{margin-bottom:0}
.mf-li-task{list-style:none;margin-left:-1.4em}
.mf-li-task>input{margin-right:.5em;accent-color:var(--note-ink)}
.mf-li-task>p:first-of-type{display:inline;margin:0}
blockquote{
  border-left:var(--quote-border-w) solid color-mix(in srgb,var(--muted) 34%,transparent);
  margin:1.25em 0 1.25em .75em;padding:.22em 0 .22em 1.05em
}
blockquote>p{margin:.55em 0;white-space:pre-line}
blockquote>*:first-child{margin-top:0}
blockquote>*:last-child{margin-bottom:0}
code{font-family:var(--mono-font);background:var(--inline-code);border:1px solid var(--border);padding:.1em .38em;border-radius:5px;font-size:.88em}
pre{
  background:var(--code-bg);border:1px solid var(--border);border-radius:var(--code-radius);
  padding:13px 15px;margin:1.25em 0;white-space:pre-wrap;overflow-wrap:anywhere;
  font: .87em/1.62 var(--mono-font);tab-size:4
}
pre code{font:inherit;background:none;border:none;padding:0}
table{font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%;margin:1.25em 0}
th,td{border:var(--table-border-w) solid var(--border);padding:.38em .75em;overflow-wrap:anywhere}
.mf-table-wrap{overflow-x:auto}
.mf-table :is(th,td){min-width:clamp(1em,100vw / var(--columns) - 2.5em,3.2em)}
thead tr{background:var(--table-head-bg)}
th{font-weight:650}
tbody tr:nth-child(even){background:var(--table-stripe)}
img,.mf-mermaid svg{max-width:100%}
img:not([height]),.mf-mermaid svg{height:auto}
.mf-inline-html-raw,pre.mf-html-source-code{font:400 .86em/1.55 var(--mono-font);letter-spacing:normal;color:var(--syntax-ink);background:none;border:0;padding:0;white-space:pre-wrap;overflow-wrap:anywhere}
.mf-html{margin:.65em 0 .75em}
.mf-html :is(details,dl,figure){margin:0}
.mf-html summary{cursor:pointer;font-weight:550}
.mf-html summary::marker{font-size:.76em;color:var(--syntax-ink)}
.mf-html details[open]>:not(summary),.mf-html dd{margin-inline-start:1.32em}
.mf-html dt{font-weight:600}
.mf-html figure{break-inside:avoid}
.mf-html figure img{display:block;margin:.75em auto}
.mf-html figcaption{margin:.4em 0;color:var(--ui-muted);font-size:.9em;line-height:1.6;text-align:center}
sup,sub{font-size:.78em;line-height:0}
ruby rt{font-size:.57em}
.mf-image-missing{font-size:.9em;color:var(--muted);border:1px dashed currentColor;border-radius:.3em;padding:.1em .45em}
.mf-mermaid{text-align:center;margin:1em 0}
.mf-mermaid pre{text-align:left}
.mf-math-raw{font-family:var(--mono-font);white-space:pre-wrap}
hr{border:none;border-top:2px solid var(--border);margin:1.85em 0}
a[href]{color:var(--link-ink);text-decoration:var(--link-underline);text-underline-offset:.17em;text-decoration-color:color-mix(in srgb,currentColor 42%,transparent)}
mark{color:inherit;background:var(--mark);padding:.04em .18em;border-radius:2px}
del{color:var(--ui-muted)}
.mf-fnref{font-size:.75em;line-height:0}
.mf-fnref a[href],.mf-returns a{color:var(--note-ink);text-decoration:none}
.mf-footnote-def{display:flex;align-items:flex-start;gap:.6em;margin:1em 0;font-size:.91em}
.mf-footnote-def>span{color:var(--note-ink);max-width:25%;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.mf-footnote-def>div{min-width:0}
.mf-footnote-def>div>:first-child{margin-top:0}
.mf-footnote-def>div>:last-child{margin-bottom:0}
.mf-returns{display:flex;flex-wrap:wrap;gap:.5em;max-width:40%;flex-shrink:0}
.t-k{color:var(--code-keyword);font-weight:600}.t-h{color:var(--code-heading);font-weight:600}
.t-s{color:var(--code-string)}.t-c{color:var(--code-comment)}.t-n{color:var(--code-number)}
.t-f{color:var(--code-function)}.t-t{color:var(--code-tag)}.t-b{color:var(--code-builtin)}
.t-a{color:var(--code-attribute)}.t-v{color:var(--code-variable)}.t-d{color:var(--code-meta)}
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

  // An author's HTML id can occur after the generated address it shadows.
  // Assign only our own attributes after rendering, in document order.
  // Keep the first real definition as the target of a repeated label.
  function anchors(app) {
    const key = crypto.randomUUID(), pending = [], used = new Set(), first = new Map();
    const mark = item => key + (pending.push(item)-1);
    function id(name) {
      const item = {name};
      if (!first.has(name)) first.set(name,item);
      return mark(item);
    }

    // Resolve internal links in the same order as a click in the editor.
    // A heading change may still be waiting for the sidebar to refresh.
    let lookup;
    function link(url) {
      if (url === '#') return url;
      if (!lookup) {
        const headings = app._olT ? MF.outline.headings(app.doc) : app.outline;
        if (app.settings?.noteLinks && MF.noteLinks) {
          lookup = MF.noteLinks.headingLookup(MF.noteLinks.headingTable(headings));
        } else {
          const ids = new Map();
          for (const h of headings) {
            const key = MF.headingSlug(h.anchorText ?? h.text ?? '');
            if (!ids.has(key)) ids.set(key,h);
          }
          lookup = fragment => ids.get(MF.headingSlug(fragment));
        }
      }
      let fragment;
      try { fragment = decodeURIComponent(url.slice(1)); }
      catch (_) { return url; }
      // A missing name permits an element fallback. A known but ambiguous
      // name must not turn into a link to an unrelated footnote.
      const h = lookup(fragment,()=>undefined);
      if (h) return mark({to:'h-'+app.doc.getBlock(h.idx).id,fragment,url,heading:true});
      if (!/^(?:fn-|fnref[-:]|h-\d+$)/.test(fragment)) return url;
      return mark({to:fragment,url,fragment,ambiguous:h===null});
    }

    const refs = new Map();
    function finish(body) {
      if (!pending.length) return body;
      const authored = new Set(used);
      let serial = 0;
      for (const item of pending) {
        if (!item.name) continue;
        const base = item.name;
        while (used.has(item.name)) item.name = 'mf-'+(++serial)+'-'+base;
        used.add(item.name);
      }
      function address(to,url) {
        const name = first.get(to)?.name;
        if (url && (!name || name===to)) return url;
        return name ? '#'+encodeURIComponent(name) : '';
      }
      const slots = new RegExp(' (?:id|href)="'+key+'(\\d+)"|<!--'+key+'(\\d+)-->','g');
      return body.replace(slots,(_,attr,back)=>{
        if (back != null) {
          const {label} = pending[back];
          return returnLinks(label,refs.get(label),address);
        }
        const {name,to,url,ambiguous,fragment} = pending[attr];
        if (fragment && authored.has(fragment)) return ' href="'+MF.escapeHtml(url)+'"';
        if (name) return ' id="'+MF.escapeHtml(name)+'"';
        if (ambiguous && first.has(to)) return '';
        const href = address(to,pending[attr].heading ? null : url);
        return href ? ' href="'+MF.escapeHtml(href)+'"' : '';
      });
    }
    return {id,link,finish,refs,reserve:name=>!used.has(name) && !!used.add(name),note:label=>mark({to:'fn-'+label}),
      returns:label=>'<!--'+mark({label})+'-->'};
  }

  App.prototype.buildExportHtml = function (options) {
    if (!this.commitActiveEdit({keepEditing:true})) return null;
    const targets = anchors(this);
    const body = targets.finish(MF.renderDocument(this.li,this.doc.blocks,{
      ...this.renderOpts(),live:false,forExport:true,anchorUrl:targets.link,exportAnchors:targets,
      footnoteRefs:targets.refs,footnoteReturns:targets.returns,...options
    }));
    const katex = body.includes('class="katex') ? MF.mathSheet.marker : '';
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
      '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+MF.escapeHtml(this.fileName)+'</title>'+
      katex+'<style>:root{'+theme()+'}'+CSS+'</style></head><body class="markdown-body">'+body+'</body></html>';
  };

  function returnLinks(label,count,address) {
    const links = [];
    for (let i = 1; i <= count; i++) {
      const href = address(MF.inline.referenceId(label,i),'#'+MF.inline.referenceId(encodeURIComponent(label),i));
      links.push('<a href="'+MF.escapeHtml(href)+'" aria-label="返回脚注 '+MF.escapeHtml(label)+' 的第 '+i+' 处引用">↩'+(count > 1 ? i : '')+'</a>');
    }
    return links.length ? '<nav class="mf-returns" aria-label="返回引用处">'+links.join('')+'</nav>' : '';
  }

  // Only probe the frozen export's embedded images and local files. Never
  // assign a network URL, network share or unresolved address to an Image.
  function localImage(src,base) {
    if (/^data:/i.test(src)) return src;
    let url;
    try {
      if (base && src.startsWith(base.marker)) url = new URL(src.slice(base.marker.length),base.url);
      else if (/^file:/i.test(src)) url = new URL(src);
    } catch (_) { return; }
    if (url?.protocol !== 'file:' || url.host || /^\/(?:[/\\]|%2f|%5c)/i.test(url.pathname)) return;
    return url;
  }

  async function decodeImage(src,ms) {
    if (ms <= 0) return null;
    const image = new Image();
    let timer;
    try {
      image.src = src;
      return await Promise.race([
        image.decode().then(() => !!image.naturalWidth),
        new Promise(resolve => { timer = setTimeout(() => resolve(null),ms); })
      ]);
    } catch (_) { return false; }
    finally {
      clearTimeout(timer);
      image.removeAttribute('src');
    }
  }

  async function checkHtmlImages(images,base,report,key) {
    const deadline = performance.now()+5000, names = new Set();
    let failed = 0, uncertain = 0;
    // Decode one distinct address at a time. Keep the desktop preflight for
    // external references and for files that can change in the save dialog.
    for (const [src,count] of images) {
      const local = localImage(src,base);
      if (local) {
        // A previously displayed image may still be cached after a file was
        // damaged. Only the private file probe gets this query parameter.
        if (local instanceof URL) local.searchParams.set('timaeus-check',key);
        const ok = await decodeImage(String(local),deadline-performance.now());
        if (ok === false) {
          failed += count;
          if (local instanceof URL && names.size < 3) {
            const name = local.pathname.split('/').pop();
            try { names.add(decodeURIComponent(name)); } catch (_) { names.add(name); }
          }
          continue;
        }
        if (ok === null) uncertain += count;
      }
      if (!/^data:/i.test(src)) for (let i=0; i<count; i++) report.images.push(src);
    }
    if (failed) report.warnings.push(failed+' 张图片无法读取或解码。'+[...names].join('、'));
    if (uncertain) report.warnings.push(uncertain+' 张图片未能在限时内核对，请检查导出结果。');
  }

  async function publish(app,format) {
    const printing = format === 'print', action = printing ? '打印' : '导出';
    if (!app.blocks.length) { app.toast('没有可'+action+'的内容'); return false; }
    const docId = app._docId, title = app.fileName, name = title.replace(/\.[^.]+$/, '') + '.' + format;
    // Only relative resources receive this base. Absolute links, code,
    // and occurrences of a file name in prose are never searched/replaced.
    const key = crypto.randomUUID();
    const base = format === 'html' && PF.isElectron && app.baseUrl
      ? {url:app.baseUrl,marker:'timaeus-'+key+'/'} : null;
    const pending = [];
    const later = fill => '<!--'+key+':'+(pending.push(fill)-1)+'-->';
    const report = {images:[],warnings:[]};
    // A picture still supplied by Undo or a recovered draft has no portable
    // address beside this manuscript. Only its temporary token enters HTML.
    const portable = new Map(), prefix = 'timaeus-asset-'+key+'-';
    function portableImage(relative) {
      const name = relative.split(/[?#]/,1)[0];
      if (!portable.has(name)) portable.set(name,prefix+portable.size+'/');
      return portable.get(name)+(relative.match(/#.*$/)?.[0] || '');
    }
    const images = new Map();
    const collectImage = src => {
      // Never probe a cache path invented by a document. Only the main
      // process can match this name to an authorized origin.
      if (!src.startsWith(prefix)) images.set(src,(images.get(src) || 0)+1);
      return src;
    };
    const template = document.createElement('template');
    let failed = 0, formulas = 0, incomplete = 0, unbased = false;
    const boundaries = new Set();
    let html = app.buildExportHtml({
      baseUrl:base?.marker || app.baseUrl,
      relativeExport:!!base,
      unbasedImage(url) {
        unbased = true;
        return format === 'html' ? url : '';
      },
      portableImage:format==='html' && PF.isElectron ? portableImage : null,
      expandDetails:format!=='html',
      incompleteComment() { incomplete++; },
      incompleteHtml(message) { boundaries.add(message); },
      // Read actual output attributes, including raw HTML and reference
      // images. Inert fragments do not make another network request.
      inspect(block) {
        const inspectImages = format === 'html' && PF.isElectron && /<img[\s/>]/i.test(block);
        if (!inspectImages && !block.includes('mf-math-error')) return;
        template.innerHTML = block;
        formulas += template.content.querySelectorAll('.mf-math-error').length;
        if (inspectImages) for (const img of template.content.querySelectorAll('img')) {
          collectImage(img.getAttribute('src') || '');
        }
      },
      diagram:(source,fallback) => later(async () => {
        try { return await MF.renderDiagram('mmd-export-'+crypto.randomUUID(),source); }
        catch (_) { failed++; return fallback; }
      })
    });
    if (html === null) return false;
    if (portable.size) report.portable = {key,documentId:docId,names:[...portable.keys()],
      text:app.doc.serialize(),syntax:MF.markdownSyntax(app.settings)};
    if (pending.length) {
      // Render sequentially to keep only one temporary diagram in the DOM.
      for (let i = 0; i < pending.length; i++) pending[i] = await pending[i]();
      html = html.replace(new RegExp('<!--'+key+':(\\d+)-->','g'),(_,i) => pending[i]);
    }
    if (unbased) report.warnings.push(format === 'html'
      ? '这份文稿还没有所在文件夹。网页将从导出位置读取相对路径的图片，同名文件可能是另一张图。请核对图片后再分享。'
      : '这份文稿还没有所在文件夹。无法定位的图片将标注为“图片未载入”。可先保存文稿，核对图片后再试。');
    if (failed) report.warnings.push(failed+' 个图表无法绘制，保留源码。');
    if (formulas) report.warnings.push(formulas+' 处公式无法排版，保留源码。');
    if (incomplete) report.warnings.push(incomplete+' 处注释没有写完，已略去该区块内未闭合的注释。原稿不变。');
    if (boundaries.size) report.warnings.push(...[...boundaries].slice(0,3));
    if (images.size) await checkHtmlImages(images,base,report,key);
    const result = printing ? await PF.print(html,title,report) : format === 'pdf'
      ? await PF.pdf(html,title,name,report)
      : await PF.export(name,html,[{name:'HTML',extensions:['html']}],base,report);
    if (result?.error) { app.toast(action+'失败：'+result.error,'error'); return false; }
    if (!result || (printing && !result.printed)) return false;
    if (result.path && app._docId === docId) app.setLastExport(result);
    const warnings = [...report.warnings,result.warning].filter(Boolean);
    if (!printing || warnings.length) {
      app.toast([printing ? '已发送到打印机' : '已导出 '+(result.name || name),...warnings].join('  '),warnings.length ? 'error' : '');
    }
    return true;
  }

  App.prototype.setLastExport = function (result) {
    const item = this.dom.revealExport;
    this._lastExport = result?.path || '';
    if (!item) return;
    item.title = this._lastExport;
    App._internal.labelEnds(item.querySelector('small'),result?.name || '');
    item.classList.toggle('hidden',!this._lastExport);
  };

  App.prototype.exportHtml = function () { return publish(this,'html'); };
  App.prototype.exportPdf = function () { return publish(this,'pdf'); };
  App.prototype.print = function () { return publish(this,'print'); };
})(typeof window !== 'undefined' ? window : globalThis);
