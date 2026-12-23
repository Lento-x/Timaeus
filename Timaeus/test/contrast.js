'use strict';

// Run in Chromium via the smoke harness. Measure visible text against
// solid backgrounds, compositing alpha, nested surfaces and color-mix().
module.exports = function contrast(selectors) {
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  function paint(color,opacity=1) {
    ctx.globalAlpha=opacity;ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    const [r,g,b]=ctx.getImageData(0,0,1,1).data.slice(0,3);
    const v=x=>(x/=255)<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4);
    return .2126*v(r)+.7152*v(g)+.0722*v(b)+.05;
  }
  const read=selector=>{
    const el=document.querySelector(selector);
    if(!el?.getClientRects().length)return null;
    const chain=[];for(let x=el;x;x=x.parentElement)chain.unshift(getComputedStyle(x));
    let bg=paint('#fff'),alpha=1;
    for(const item of chain){alpha*=Number(item.opacity);bg=paint(item.backgroundColor,alpha)}
    const style=chain.at(-1),fg=paint(style.color,alpha);
    return +Math.max(bg/fg,fg/bg).toFixed(2);
  };
  return Object.fromEntries(selectors.map(s=>[s,read(s)]).filter(([,value])=>value!==null));
};
