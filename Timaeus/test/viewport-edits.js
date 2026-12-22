'use strict';

// Assert the order of reads and writes, not a machine-specific time limit.
module.exports = async function ({run,rec}) {
  const result = await run('('+ (async () => {
    const app = window.__app, view = app.virt;
    const raw = '# 桥上\r\n\r\n轻舟靠岸。\r\n\r\n## 桥下\r\n\r\n'+
      Array.from({length:125},(_,i)=>'第'+i+'行，星移水动。').join('\r\n\r\n');
    await app.openText(raw,'桥上.md');
    const {create,_recycle,measure} = view;
    const reads = [], repeated = [], positions = [];
    const seen = new Set();
    let gap = false;
    // Geometry of the empty gap is never the geometry we intend to draw.
    const watch = (node,key) => {
      let p = Object.getPrototypeOf(node);
      while (!Object.hasOwn(p,key)) p = Object.getPrototypeOf(p);
      const descriptor = Object.getOwnPropertyDescriptor(p,key);
      Object.defineProperty(node,key,{...descriptor,configurable:true,get(){
        if (gap) reads.push(key);
        return descriptor.get.call(this);
      }});
      return () => { delete node[key]; };
    };
    const clear = [watch(view.content,'offsetTop'),
      ...['rangeCount','isCollapsed'].map(key=>watch(window.getSelection(),key)),
      ...['scrollTop','scrollHeight','clientHeight'].map(key=>watch(view.scroller,key))];
    view._recycle = function(el) {
      _recycle.call(this,el);
      gap = true;
    };
    view.create = function(...args) {
      gap = false;
      return create.apply(this,args);
    };
    view.measure = function(el,b) {
      if (seen.has(b.id)) repeated.push(b.id);
      seen.add(b.id);
      return measure.call(this,el,b);
    };
    function verify(source) {
      gap = false;
      const aligned = [...view.nodes].every(([i,el])=>
        Number(el.dataset.idx) === i && Number(el.dataset.id) === app.blocks[i].id &&
        Math.abs(view.heights.get(i)-measure.call(view,el,app.blocks[i])) < 1);
      positions.push(aligned && app.doc.serialize()===source);
      seen.clear();
    }
    try {
      app.applyEdit(2,'轻舟\r\n\r\n靠岸。\r\n');
      verify(raw.replace('轻舟靠岸','轻舟\r\n\r\n靠岸'));
      app.mergeBlocks(2,4,'轻舟靠岸。\r\n');
      verify(raw);
      app.applyEdit(2,'## 轻舟靠岸。\r\n');
      verify(raw.replace('轻舟','## 轻舟'));
      app.undo();
      verify(raw);
    } finally {
      clear.forEach(fn=>fn());
      Object.assign(view,{create,_recycle,measure});
    }
    view.scrollToIndex(100,'center');
    const marker = view.getMountedElement(100);
    const top = marker.getBoundingClientRect().top;
    app.applyEdit(2,'轻舟\r\n\r\n靠岸。\r\n');
    const shifted = marker===view.getMountedElement(102) && Math.abs(marker.getBoundingClientRect().top-top)<1;
    app.undo();
    return {reads,repeated,positions,shifted,restored:app.doc.serialize()===raw &&
      marker===view.getMountedElement(100) && Math.abs(marker.getBoundingClientRect().top-top)<1};
  })+')()');
  rec('split, merge and heading changes measure the completed layout once, including adjacent margins',
    result.positions.every(Boolean)&&!result.reads.length&&!result.repeated.length,result);
  rec('an edit above the viewport and undo keep the same visible line and source',
    result.shifted&&result.restored,result);
};
