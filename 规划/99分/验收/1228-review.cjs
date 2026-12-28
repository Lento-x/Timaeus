// node 规划/99分/验收/1228-review.cjs
// 仅读随仓库保留的材料。不会打开窗口、触碰笔记、联网或重做人工验收。
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const s=require('./1228-suite.json'),p=require('./1228-P1-6c61d16.json');
const revision='6c61d16730a922eff6743716e981611a2e83c940';
const id=revision.slice(0,7);
assert.equal(s.revision,revision);
for(const [file,digest] of Object.entries(s.source)){
  assert.ok(file.includes(id)||file.startsWith('vol-')||file.startsWith('cross-desk'));
  assert.match(digest,/^[a-f0-9]{64}$/);
}
assert.equal(s.core,1731);
assert.equal(s.node.length,28);
for(const [n,pass,skip] of s.node)assert.equal(n,pass+skip);
const sum=k=>s.node.reduce((n,t)=>n+t[k],0);
assert.deepEqual([sum(1),sum(2)],[461,1]);
assert.equal(s.quota.one,8*1024*1024);
assert.equal(s.quota.reopened,8);
assert.deepEqual(s.quota.competingWindows.slice().sort(),['fulfilled','rejected']);
assert.deepEqual([s.image.all,s.image.diff,s.privacy.total,s.privacy.fail],[4419,{},180,{}]);
assert.deepEqual(s.disk,[[25,25,0]]);
assert.equal(s.onSave.length,4);
for (const [i,g] of s.onSave.entries()){
  assert.equal(g.base,i<2?'source':'packed');
  assert.equal(g.way,i%2?'copydir':'orig');
  assert.deepEqual(g.rows,[
    ['race','false','C','true','external-modified'],
    ['direct','true','B','true','undefined'],
    ['ref','true','B','true','undefined'],
    ['fence','true','B','false','undefined']
  ]);
}
console.log('文稿与恢复',s.core,sum(1),'跳过',sum(2),'另存',s.onSave.length*4,'图与隐私',s.image.all,s.privacy.total,'竞争与限额',s.disk[0][1]);
const noteCounts=['main','margins','paths','behavior','fields'].map(k=>s.notes[k].length);
assert.deepEqual(noteCounts,[23,11,16,10,11]);
assert.equal(s.doc.length,2);
for(const t of s.doc){
  assert.deepEqual(t.rows.map(a=>a.slice(1)),[[512,1025,1024,512],[512,1024,1024,513]]);
  assert.ok(t.changes.length===3&&t.changes.every(ms=>ms>0&&ms<12000));
}
assert.deepEqual([s.smoke.passed,s.smoke.fail,s.smoke.windows],[3606,0,22]);
assert.equal(s.smoke.changed,0);
assert.equal(s.smoke.order,s.smoke.baseline);
assert.equal(s.crossing.length,18);
for (const mode of ['live','source']){
  assert.ok(s.crossing.includes(mode+' writes inside and across drives after copying while original still present, undo, redo, save'));
}
console.log('桌面检查',s.smoke.passed,'笔记',noteCounts,'复制后每组读回',s.doc[0].rows[1][2]);
const {proof,normal,move,pdf}=p;
assert.equal(proof.commit,revision);
assert.deepEqual(proof.bundle,proof.extracted);
assert.deepEqual([proof.checked,proof.examples,proof.bundle.files],[107,12,4026]);
assert.equal(proof.archive.sha256,'da2de9820db76185d319a3ba65a750e3dce5942f167a5bed5916ede73589d680');
assert.equal(proof.bundle.sha256,'770ceacadb28bc05ce6313398c98ed466d09fecfc9ed4d0bfcaab0ac7c37ab61');
assert.ok(normal.desktop&&normal.short.matchesFixture&&normal.short.roundTrip&&normal.book.roundTrip);
assert.ok(normal.source.roundTrip&&normal.source.changed&&normal.source.restored);
assert.deepEqual([normal.pass,normal.source.lines,p.notes.length],[505,240891,9]);
assert.ok(move.write&&move.reopen&&!move.requests&&move.html.math===3&&move.html.images.length===1);
assert.ok(move.html.visits.length===6&&move.html.visits.every(([a,b,ok])=>ok&&a===b));
assert.deepEqual(pdf.map(t=>[t.pages,t.rows,t.code_lines,t.images]),[[3,2,0,1],[12,130,180,3]]);
for(const t of pdf){
  assert.ok(t.embedded_math.length>=2);
  assert.ok(t.visits.length===3&&t.visits.every(([start,to,back])=>start===back&&to>0&&to<=t.pages));
}
const prev=require('./1228-P1-f60c3b3.json');
const content=t=>t.pdf.map(({sha256,...facts})=>facts);
assert.deepEqual(content(p),content(prev));
assert.deepEqual(move,prev.move);
assert.deepEqual(p.fixture,prev.fixture);
console.log('独立程序',normal.pass,'多窗口',p.notes.length,'交付页数',pdf.map(t=>t.pages));

const trials=[
  ['1228-P2-landing',[],'after'],
  ['1228-P2-6c61d16',['1228-P2','--final'],'ref'],
  ['1228-O4-panels',[],'commit'],
  ['1228-O1-close',['1226-O1','--1228-close'],'trial'],
  ['1228-O1-locate',[],'trial'],
  ['1228-O1-repeat-final',['1228-O1-repeat','--final'],'trial'],
  ['1228-O1-focus',['1228-O1-repeat','--focus'],'trial'],
  ['1228-O4-cycles',[],'revision'],
  ['1228-O4-writing',[],'revision'],
  ['1228-O4-return',[],'revision']
];
for(const [data,[script=data,...flags],field] of trials){
  const body=require('./'+data+'.json');
  assert.equal(body[field],field==='ref'?id:revision);
  if(process.argv.includes('--raw')&&['1228-O4-writing','1228-O4-return'].includes(data))flags.push('--raw');
  execFileSync(process.execPath,[path.join(__dirname,script+'.cjs'),...flags],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  console.log('复核通过',script,...flags);
}
const writing=require('./1228-O4-writing.json');
console.log('连续写作',writing.records.length,'轮',writing.paragraphs,'句',writing.characters,'字',writing.checks,'项检查');
console.log('以上只核对同一份程序的留存记录。实体输入法与剪贴板、读屏、异机交稿和真人日用仍需另验。');
