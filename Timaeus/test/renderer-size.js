'use strict';

// With a hidden window the native bounds can already be current while
// the renderer is still laid out for the previous zoom. Request a frame
// and wait for the CSS viewport before testing keyboard focus or wrapping.
module.exports = async function resize({win,run,wait},width,height,zoom) {
  const web=win.webContents;
  web.setZoomFactor(zoom);
  win.setContentSize(width,height);
  if (win.isVisible?.()===false) await web.capturePage();
  const [w,h]=win.getContentSize();
  let x,y;
  for (let i=0;i<60;i++) {
    [x,y]=await run('[innerWidth,innerHeight]');
    if (Math.abs(x-w/zoom)<=2 && Math.abs(y-h/zoom)<=2) return;
    await wait(40);
  }
  throw Error('Renderer remained at '+x+' × '+y+' for '+w+' × '+h+' at zoom '+zoom);
};
