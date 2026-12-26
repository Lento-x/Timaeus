/* Embed the bundled KaTeX stylesheet only for documents with formulae.
   Paths are relative to the application root. Read CSS as UTF-8 and fonts as base64. */
(function (global) {
  'use strict';
  const marker = '<!-- MARKFLOW_KATEX -->';
  const dist = 'node_modules/katex/dist/';
  function mathSheet(read) {
    let pending;
    async function build() {
      const css = await read(dist+'katex.min.css');
      const fonts = /url\((['"]?)(fonts\/[\w.-]+\.(woff2?|ttf))\1\)/g;
      const urls = new Map();
      for (const [, , file, type] of css.matchAll(fonts)) {
        if (!urls.has(file)) urls.set(file,'url(data:font/'+type+';base64,'+await read(dist+file)+')');
      }
      // The page and its fonts can be taken away without the application.
      const notice = await read('assets/notices/katex.css');
      return css.replace(fonts,(_,quote,file)=>urls.get(file))+'\n'+notice;
    }
    return async function prepareHtml(html) {
      if (!html?.includes(marker)) return html;
      pending ??= build().catch(err=>{pending=null;throw err;});
      const css = await pending;
      return html.replace(marker,()=>'<style>'+css+'</style>');
    };
  }
  mathSheet.marker = marker;
  if (typeof module !== 'undefined' && module.exports) module.exports = mathSheet;
  else (global.MF ||= {}).mathSheet = mathSheet;
})(globalThis);
