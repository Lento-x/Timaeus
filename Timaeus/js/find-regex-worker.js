'use strict';
// A single RegExp.exec can outlive a keystroke. This worker has no access
// to the document or DOM; the caller can terminate it even inside exec.
importScripts('work.js','find-replace.js');
self.onmessage = ({data:{text,source,flags}}) => {
  const matcher = {isRegex:true,regex:new RegExp(source,flags)};
  const offsets = [];
  MF.work.finish(MF.FindReplace.matchSteps(text,matcher,(m,start)=>offsets.push(start,m[0].length)));
  const spans = Uint32Array.from(offsets);
  self.postMessage(spans,[spans.buffer]);
};
