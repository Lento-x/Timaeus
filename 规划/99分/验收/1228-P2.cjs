// node 规划/99分/验收/1228-P2.cjs
// Check the retained measurements offline. Does not open any windows.
'use strict';
const assert = require('node:assert/strict');
const p = require('./1228-P2.json');
if(process.argv.includes('--final')){
  // The spacing experiment was not repeated. Only compare new observations.
  const {ref,spacing,...observed} = p;
  const data=require('./1228-P2-6c61d16.json');
  const sha=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  assert.equal(ref,data.prior);
  assert.equal(data.ref,'6c61d16');
  assert.equal(sha(JSON.stringify(observed)),data.equal);
  assert.equal(Object.keys(data.inputs).length,12);
  const [before,after]=data.landings;
  assert.deepEqual([before.w,before.h,before.code],[after.w,after.h,ref]);
  assert.equal(after.code,data.ref);
  assert.ok(before.offset>1&&before.prior>1&&Math.abs(after.offset)<=1&&after.prior<=0);
  for(const [i,which] of ['before','after'].entries()){
    const img=require('node:path').join(__dirname,'1228-P2-'+which+'.png');
    assert.equal(sha(require('node:fs').readFileSync(img)),data.landings[i].png);
  }
  console.log('P2',data.prior,data.ref,'first line',before.offset,after.offset);
}
assert.equal(p.locations.length,4);
assert.equal(new Set(p.locations.map(t=>t.digest)).size,1);
for (const {w,h,z,summary,rows,returns} of p.locations) {
  assert.equal(rows.length,55);
  assert.equal(returns.length,14);
  // [first,exclusive end,first whole glyph,whole glyphs end,source line,
  //  block,character in the text node,vertical offset] in reading order.
  const overlaps = [[],[]];
  for (const [i,row] of rows.entries()) {
    assert.ok(row.length===8 && row.every(Number.isFinite));
    const [a,b,u,v] = row;
    assert.ok(a<=u && u<v && v<=b);
    if (!i) continue;
    const [oldA,oldB,,oldV] = rows[i-1];
    assert.ok(a>oldA && a<oldB && b>oldB && u<=oldV);
    overlaps[0].push(oldB-a);
    overlaps[1].push(oldV-u);
  }
  const span = a=>[Math.min(...a),Math.max(...a)];
  assert.deepEqual(span(overlaps[0]),summary.overlap);
  assert.deepEqual(span(overlaps[1]),summary.wholeOverlap);
  assert.equal(rows.at(-1)[1]-rows[0][0],summary.chars);
  assert.equal(rows.at(-1)[3]-rows[0][2],summary.fullChars);
  assert.ok(summary.exact && summary.fullExact && summary.clean);
  const max = Math.max(...returns.map(([,,d])=>Math.abs(d)));
  assert.equal(max,summary.maxDrift);
  assert.ok(max<=1 && returns.every(([i,,d,b])=>i%4===0 && Number.isFinite(d) && typeof b==='boolean'));
  const edges = returns.filter(([,,,same])=>!same);
  console.log({w,h,z,screens:rows.length,chars:summary.chars,max,edges});
}
const minimum = a=>Math.min(...a);
assert.equal(p.themes.length,14);
assert.equal(p.selection.length,16);
assert.equal(p.geometry.length,10);
assert.ok(p.themes.every(t=>t.minGap>=10 && t.width>0));
assert.ok(p.selection.every(t=>t.diff>0 && t.diff<=t.pixels));
for (const t of p.geometry) {
  assert.deepEqual(t.reach.slice().sort(),[0,1,2,3,4,5]);
  assert.ok(t.complete.every(n=>n>=1) && t.gaps.every(n=>n>=-1));
  assert.deepEqual(t.delta,[0,0]);
}
for (const turns of Object.values(p.reflow)) {
  assert.equal(turns.length,11);
  for (const [name,,d] of turns) if (name.startsWith('back-')) assert.ok(Math.abs(d)<=1);
}
assert.equal(p.uia.length,4);
const minima = Object.fromEntries(Object.keys(p.themes[0].ratios).map(k=>[k,minimum(p.themes.map(t=>t.ratios[k]))]));
console.log({paper:p.ink,minima,access:p.uia.length,geometry:p.geometry.length});

const [before,after] = p.edge.measurements;
assert.deepEqual(before.full,after.full);
assert.equal(after.edges.at(-1)[4]-before.edges.at(-1)[4],p.edge.delta);
assert.ok(before.edges.at(-1)[4]<before.height && after.edges.at(-1)[4]>=after.height);
for(const pair of Object.values(p.spacing))for(const sample of pair){
  assert.ok(sample.stable && sample.clean && !sample.over && !sample.mismatch && sample.min>10);
  assert.equal(sample.paragraphs.reduce((n,r)=>n+r[1],0),sample.space);
  assert.equal(sample.paragraphs.reduce((n,r)=>n+r[2],0),sample.marks.length);
}
console.log('spacing, current and discarded',p.spacing.three0.map(t=>t.space));
