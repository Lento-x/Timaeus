'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.PF={isElectron:false};
for(const js of ['lexer','height-map','app','source-pane'])require('../js/'+js+'.js');
const {MF}=globalThis;
globalThis.getSelection=()=>({});
globalThis.document={getElementById:()=>({})};
globalThis.ResizeObserver=class {};
const part=i=>'## 同名\n\n第'+i+'回，风平浪静。\n\n';
const raw=Array.from({length:100},(_,i)=>part(i)).join('');

// Exercise the actual source cursorActivity listener. Only CodeMirror's
// layout, focus and selection storage are replaced in this Node process.
function fixture(editing=false) {
  const a=new MF.App(),d=a.doc;
  d.load(raw);
  const idx=MF.outline.headings(d)[93].idx+2, id=d.getBlock(idx).id;
  const row=d.sourceLineOf(idx)-1;
  const edit={source:[{anchor:{line:row,ch:6},head:{line:row,ch:2}}],primary:0};
  let sel=[{anchor:{line:0,ch:0},head:{line:0,ch:0}}],top=0,focuses=0;
  const events={};
  globalThis.CodeMirror=()=>({
    on:(name,fn)=>{events[name]=fn;},getInputField:()=>({parentElement:{style:{}},style:{},addEventListener(){}}),
    listSelections:()=>sel,getCursor:()=>sel[0].head,
    setCursor(line,ch){this.setSelections([{anchor:{line,ch},head:{line,ch}}]);},
    setSelections(value){sel=value;events.cursorActivity();},
    heightAtLine:i=>i*24,cursorCoords:()=>({top:sel[0].head.line*24,bottom:sel[0].head.line*24+24}),
    getScrollInfo:()=>({top,height:10000,clientHeight:300}),lastLine:()=>d.totalSourceLines()-1,
    scrollTo:(_,y)=>{top=y;},scrollIntoView:head=>{top=head.line*24;},focus(){focuses++;}
  });
  CodeMirror.cmpPos=(x,y)=>x.line-y.line || x.ch-y.ch;
  a.dom={stPosition:{},back:{classList:{remove(){},toggle(){}}},content:{contains:()=>false}};
  a.virt={getScrollTop:()=>idx*24,count:()=>d.blockCount(),currentLine:()=>null,
    visibleRange:()=>({first:idx}),topOf:i=>i*24,topOffset:()=>0};
  a.editor={clearDocSelection(){},isEditing:()=>false,navigationCaret:()=>editing?edit:null,sourcePosition:p=>p};
  a.mode='live';
  a.rememberOrigin(a.beginNavigation('outline'));
  a.mode='source';
  const pane=a.sourcePane=new MF.SourcePane(a);
  return {a,d,id,pane,edit,focuses:()=>focuses};
}

for(const change of [false,true]) test('return from live reading into source survives the next mode switch, change='+change,()=>{
  const {a,d,pane,id,focuses}=fixture();
  if(change)d.mergeBlocks(0,3,part('新')+part(0));
  const revision=d.revision;
  assert.ok(a.returnToReading());
  const position=pane.livePosition();
  assert.equal(position.source[0].head.line,d.sourceLineOf(d.indexOfId(id))-1);
  assert.equal(position.reading,true);
  assert.equal(focuses(),1);
  pane.cm.setCursor(2,0);
  assert.equal(pane.reading,false,'a subsequent user cursor move still enters editing');
  assert.equal(d.serialize(),(change?part('新'):'')+raw);
  assert.equal(d.revision,revision);
});

test('an actual live selection still returns as an editing selection',()=>{
  const {a,d,pane,edit,focuses}=fixture(true);
  assert.ok(a.returnToReading());
  const position=pane.livePosition();
  assert.deepEqual(position.source,edit.source);
  assert.equal(position.reading,false);
  assert.equal(focuses(),1);
  assert.equal(d.serialize(),raw);
});

for(const eol of ['\n','\r']) test('a deleted source block returns at column zero after truncation '+JSON.stringify(eol),()=>{
  const {a,d,pane}=fixture();
  pane.bareCR=eol==='\r';
  const cm=pane.cm;
  cm.setCursor(300,4);
  cm.scrollIntoView(cm.getCursor());
  a.rememberOrigin(a.beginNavigation('outline'));
  const text=['# 题目','','末句。'].join(eol);
  d.mergeBlocks(0,d.blockCount()-1,text);
  cm.lastLine=()=>2;
  const set=cm.setSelections;
  cm.setSelections=value=>{
    const at=value[0].head;
    // CodeMirror clips a line beyond the document to the *end* of the last line.
    const head=at.line>cm.lastLine()?{line:2,ch:3}:at;
    set([{anchor:head,head}]);
  };
  assert.ok(a.returnToReading());
  assert.deepEqual(cm.getCursor(),{line:2,ch:0});
  assert.equal(pane.livePosition().reading,true);
  assert.equal(d.serialize(),text);
});
