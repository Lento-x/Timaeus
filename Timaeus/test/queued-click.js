'use strict';

// The press originated on the loading screen. Its release belongs to the
// same gesture even if Chromium can only deliver both after the final layout.
module.exports = async function queuedClick(win,{x,y,timestamp}) {
  const debug=win.webContents.debugger,detach=require('./debug-session')(debug);
  const point={x,y,button:'left',clickCount:1};
  try {
    await debug.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',...point,timestamp});
    await debug.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',...point});
  } finally { detach(); }
};
