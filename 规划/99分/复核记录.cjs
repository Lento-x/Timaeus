'use strict';

// node 规划/99分/复核记录.cjs
// 只读取随 Git 保存的记录。它能发现记录相互矛盾、漏项和计算错误，
// 不会重新发键、启动程序、换屏或改动任何文件，也不能代替独立试用。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const source = id => fs.readFileSync(path.join(__dirname,'验收',id+'.json'),'utf8').replaceAll('\r\n','\n');
const read = id => JSON.parse(source(id));
const all = (rows,n,check) => {
  assert.equal(rows.length,n);
  rows.forEach((row,i) => assert(check(row,i),'第 '+(i+1)+' 例不符'));
};
const sum = (rows,key) => rows.reduce((s,r)=>s+r[key],0);
const range = rows => [Math.min(...rows),Math.max(...rows)].join(' ~ ');

function packages() {
  const p = read('l8-package');
  for (const pkg of [p.baseline,p.candidate]) assert.deepEqual(pkg.bundle,pkg.extracted);
  assert.notEqual(p.candidate.bundle.sha256,p.baseline.bundle.sha256);
  assert(p.baseline.commit.startsWith('94a8636') && p.candidate.commit.startsWith('730a8a6'));
  assert(p.checks.pack && p.checks.clean.matchesFixture && p.checks.clean.roundTrip);
  assert.match(p.checks.smoke,/FAIL\s+0$/);
  assert.match(p.checks.core,/FAIL\s+0$/);
  assert.equal(p.candidate.archive.sha256,'aea2ce5865e7f2cc82308a2f252c0736a75b47e0addb3aeef39d8568fe419a09');
  assert.equal(p.candidate.checked,81);
  assert.deepEqual([p.checks.node,p.checks.reach.length,p.checks.packaged],[185,11,413]);
  assert.match(p.checks.middle,/18 states/);
  assert.equal(p.identicalWithL2.length,8);
  assert.equal(p.twoWindows.length,12);
  assert(p.recovery.at(-2).ok && Object.values(p.recovery.at(-1)).every(Boolean));
  all(p.sourceCancel,7,t=>t.same && t.reverse && t.focus && t.typed && t.undo);
  all(p.openCancel.result,4,t=>!t.ok && t.same && t.reversed && t.clean && !t.busy && t.hidden && !t.recent);
  assert(p.upgrade.length && p.upgrade.every(t=>t.disk && t.equal && t.exitCode===0));
  all(p.late,20,t=>!t.ok && t.same && t.reversed && t.clean && !t.recent);
  const clicks = read('l8-queued');
  all(clicks.race,72,t=>t.received==='entered' ?
    t.phase==='afterFrame' && t.typed && t.undo : t.editing===-1);
  all(clicks.native,4,t=>t.ordered && t.disk && t.same && t.ok);
  const layout = read('l8-dpi');
  const pairs = [[p.before,p.after],[p.beforeSmall,p.afterSmall]];
  for (const [key,t] of Object.entries(layout)) if (key.startsWith('before-')) pairs.push([t,layout[key.slice(7)]]);
  all(pairs,10,([old,now])=>old.hit.coverage===1 && now.hit.coverage===0 &&
    old.hit.toolbar>now.hit.toolbar && [old,now].every(t=>t.changed && t.undo && t.redo && t.saved &&
      t.restoredOnDisk && t.fileEqual && t.reopened));
  console.log('包内文件',p.candidate.bundle.files,'压缩包 SHA-256',p.candidate.archive.sha256);
  console.log('普通及小窗口对照',pairs.length,p.checks.smoke,'解压复验',p.checks.packaged);
}

function editing() {
  const t = read('l-editor'), rows = Object.values(t.groups), access = read('l8-access');
  assert.equal(access.paired,createHash('sha256').update(source('l-editor')).digest('hex'));
  assert.equal(sum(rows,'total'),t.denominator);
  assert.equal(t.after,t.denominator);
  assert.equal(sum(rows,'before'),t.before);
  assert.equal(sum(rows,'after'),t.after);
  assert.equal(sum(rows,'regressed'),0);
  all(t.differences,t.after-t.before,([,,was,now])=>!was && now);
  all(access.code,57,t=>t.ok);
  all(access.keyboard,16,t=>!t.dirty && t.forced && t.reduced);
  assert.equal(access.actions.length,12);
  assert.equal(access.actions.at(-1).view.focus,'scroller');
  assert(!access.actions.at(-1).view.dirty);
  assert.deepEqual(access.trial.cached,access.trial.current);
  const ime = read('l8-native'), spelling = read('l8-source-ime');
  for (const [key,n] of Object.entries({cold:18,confirm:7,edge:12,drag:21,guard:8,boat:52,export:7})) {
    all(ime[key],n,x=>x.ok);
  }
  all(ime.seven.pairs,7,p=>p.confirmed.join('')==='中');
  all(ime.search,9,(t,i)=>t.headline.endsWith('看见一叶'+([4,5].includes(i)?'小舟':'轻舟')) &&
      t.findCompose===[0,2].includes(i) && t.editCompose===(i===6) && t.dirty===[4,5,8].includes(i));
  assert.equal(ime.search[5].replacement,'小舟中');
  assert.equal(ime.search[5].focus,'replace-input');
  assert.equal(ime.pdf.pages.length,5);
  assert(Object.values(ime.pdf.goals).every(Boolean));
  all(spelling.candidate,11,x=>x.gap>0 && x.ok && x.spelling.at(-1)==='zhong');
  const ja = read('l8-japanese');
  for (const [key,n] of [['candidate',7],['candidateDirect',8]]) {
    assert(ja[key].restoredTestLayout);
    all(ja[key].tests,n,t=>t.checks.native && t.checks.disk && Object.values(t.checks).every(Boolean));
  }
  const preview = read('l6-preedit').after.filter(t=>t.kind==='composing');
  all(preview,3,t=>!t.visible && t.src.includes('zhong') && t.shown.includes('轻舟') && !t.hist && t.doc===t.draft);
  console.log('同题编辑',t.before,'→',t.after,'/',t.denominator,'首次点击',ime.cold.length,
    '源码候选间距（CSS 像素）',range(spelling.candidate.map(x=>x.gap)));
}

function accessibility() {
  const first = read('l6-first-focus');
  const series = read('l6-attachment');
  const entries = read('l8-entries');
  const manuscript = read('l8-river').files;
  for (const trial of [entries.regular,entries.early]) {
    assert(trial.window && trial.same && trial.profile && trial.closed);
    assert.equal(trial.markdown,manuscript['渡口.md']);
    assert.equal(trial.picture,manuscript['随稿/水尺记录.png']);
  }
  assert.equal(first.initial[0].windows[0].id,'RootWebArea');
  assert.equal(first.repeat[0].windows[0].id,'scroller');
  all(first.coldSeries,16,t=>t.intact && t.steps.length===7 && t.back.active==='scroller');
  const stale = first.coldSeries.filter(t=>t.steps.at(-1).focus.includes('RootWebArea'));
  assert.equal(stale.length,5);
  let count=0;
  for (const kind of ['observe','quiet','observe-force','quiet-force']) {
    assert.equal(series[kind].length,6);
    for (const r of series[kind]) {
      if (r.probe) assert.equal(r.back.windows.at(-1).focus[0],'scroller');
      for (const book of [r.book,r.dense]) {
        const top = book.times.map(t=>t[1]).concat(book.end.top);
        assert(book.clean);
        all(book.times,10,(_,i)=>top[i]<top[i+1]);
        count+=book.times.length;
      }
    }
  }
  console.log('首次辅助功能树在 1.5 秒仍报整页',stale.length,'例。额外翻页记录',count);
}

function manuscript() {
  const use = read('l8-river');
  all(use.run,9,t=>t.ok);
  all(use.pdf,2,r=>r.characters.length===2 && r.content.every(Boolean) && r.images.join()==='1,0');
  for (const name of ['渡口.md','试读单.md','随稿/水尺记录.png']) {
    const bytes = fs.readFileSync(path.join(__dirname,'试读',name));
    const data = name.endsWith('.md') ? bytes.toString().replaceAll('\r\n','\n') : bytes;
    assert.equal(createHash('sha256').update(data).digest('hex'),use.files[name],name);
  }
  const copy = read('l8-exchange');
  assert(copy.sameBeforeAfter && copy.identicalWithVimAndPandoc);
  const bulk = read('l8-bulk');
  all(bulk.move,12,t=>t.clean && t.reverse && t.targets.every(Boolean));
  all(bulk.branch,4,t=>t.unchanged && t.confirm && t.undo && t.reverse && !t.redo);
  all(bulk.write,3,t=>t.disk1 && t.save1.dirty && t.disk2 && !t.save2.dirty &&
    t.cancelExact && t.replaced && t.replace.count===56680);
  console.log('《渡口》搬移前后、十二组大选区、四次组字分支和三轮异步写入均已核对。');
}

function quantiles(values) {
  const sorted = values.slice().sort((a,b)=>a-b);
  return [.5,.95,.99,1].map(p=>sorted[Math.ceil(p*sorted.length)-1].toFixed(1)).join('/');
}

function timing(name,hz) {
  const {meta,runs} = read(name);
  const frame = meta.columns.indexOf('frameMs');
  assert(frame>=0);
  all(runs,12,r=>r.monitor.hz===hz && r.monitor.scale===2 && Math.abs(r.interval[0] - 1000/hz)<0.5);
  for (const zoom of ['100','625']) for (const size of [5,20]) {
    const compare = ['a','b'].map(id=>{
      const rounds = runs.filter(r=>r.name.includes('-'+id+'-'+zoom+'-'));
      assert.equal(rounds.length,3);
      const times = rounds.flatMap(r=>Object.entries(r.input).filter(([k])=>k.startsWith(size+'/'))
        .flatMap(([,samples])=>samples.map(t=>t[frame])));
      all(times,972,t=>Number.isFinite(t) && t>=0);
      return quantiles(times);
    });
    console.log(hz+' Hz',zoom==='625'?'62.5%':'100%',size+' MiB',compare.join(' → '));
  }
}

function keys() {
  const r = read('l-keydown'), pacing = read('l-pacing');
  const {start,active,end,confirmed,settings,restore} = pacing.display;
  assert.deepEqual({...start,hz:60},active);
  assert.deepEqual(end,active);
  assert.deepEqual(start,confirmed);
  assert.deepEqual(settings,pacing.display['settings-after']);
  assert(start.hz===120 && restore===0);
  all(pacing.steps.data,18,x=>x.n===324 && x.rows.length===108);
  for (const version of ['a','b']) {
    const rows = [1,2,3].flatMap(i=>{
      const s = r[version+i];
      assert(s.rawSame && s.disk && s.every && s.info.focus && s.n===146 && s.history===146);
      all(s.rows,144,([key,dispatch,first,second],j)=>key===(j%2?'Backspace':'Enter') &&
        dispatch>=0 && first>=0 && second>first);
      return s.rows;
    });
    const times = includeDispatch => quantiles(rows.map(t=>t[3]+(includeDispatch?t[1]:0)));
    const tail = name=>pacing.marks[name+'-'+version+'-100-1'].filter(x=>x[2]>=20);
    assert.equal(tail('mspace').length,0);
    const slow = tail('mmark');
    const average = i=>(slow.reduce((s,t)=>s+t[i],0)/slow.length).toFixed(1);
    console.log(version,'Windows 按键',rows.length,'事件起',times(true),'收到起',times(false),
      '加时间标记的书末慢样本',slow.length,'平均两次间隔',average(3),average(4));
  }
}

function flows() {
  const {runs} = read('l-flows');
  const names = ['book','dense','diverse','formulas','long','media','note','november','paper','rich','short'];
  const order = runs.map(r=>r.name.split('-').slice(-2).join(''));
  assert.deepEqual(order,['a1','b1','a2','b2','a3','b3']);
  for (const r of runs) {
    assert.deepEqual(Object.keys(r.samples).sort(),names);
    for (const k of names) {
      const s = r.samples[k], ref = runs[0].samples[k];
      assert.equal(s.bytes,ref.bytes);
      assert.equal(s.open[0],ref.open[0]);
      assert.equal(s.end[0],s.open[0]);
      assert(s.read>0 && s.two>=s.read && s.stage.open.length===1);
      if (k==='media') assert.equal(s.stage.scroll.length,19);
      else assert.equal(s.inputs.length,['book','dense','diverse','paper','note'].includes(k)?4:20);
      if (k==='dense' || k==='diverse') {
        assert.equal(s.matches,56680);
        assert.equal(s.copy.text,17174042);
        for (const op of ['save','reopen','search','regex','replace','undo','redo','copy','source','live']) {
          assert.equal(s.stage[op].length,1);
        }
      }
    }
  }
  console.log('完整流程的样稿数',names.length,'轮次',runs.length);
}

function pageTurns() {
  const {long,short,spaced,slowTurns,interrupted,covered} = read('l-turns');
  assert.equal(long.length,2);
  assert.equal(short.length,6);
  assert.equal(spaced.length,6);
  assert.equal(interrupted.issues,35);
  const incomplete = interrupted.pages.slice(19);
  all(incomplete,35,p=>p[4]<=1);
  assert.equal(incomplete.filter(p=>p[4]===0).length,33);
  all(spaced,6,r=>r.view.length===54 && r.view.every(([,a,b])=>a[0]==='visible' && b[0]==='visible'));
  assert(covered.failedTurn===40 && covered.detail.start[1]==='hidden' && covered.detail.n===0);
  assert.deepEqual(slowTurns,[12,14,20,33,40,49]);
  for (const r of spaced) {
    all(r.selected,6,(s,i)=>s.visible && s.focus[0] && s.focus[1] && s.n===slowTurns[i] &&
      s.wait>=84000 && s.wait<84014 && s.ms.length>0);
    for (const s of r.selected) {
      if (s.folder===r.folder) assert.deepEqual(s.ms,r.pages[s.n-1][3].slice(1));
      else assert(r===spaced[0] && s.folder===covered.folder && s.same && s.line===s.compared);
    }
  }
  assert.equal(spaced[0].selected.filter(s=>s.folder===covered.folder).length,4);
  const hash = read('l-long').candidate.hashes['试读副本.md'];
  for (const r of [...long,...short,...spaced]) {
    assert(r.exact && r.sha256===hash);
    all(r.times,14,t=>Math.abs(t[2])<=29);
    all(r.pages,54,(p,i)=>p[0]===i+1 && p[1]>0 && p[3].length>1);
    const times = r.pages.flatMap(p=>p[3].slice(1));
    assert.equal(times.length,r.all);
    assert.equal(quantiles(times),r.quantiles.map(x=>x.toFixed(1)).join('/'));
    assert.equal(times.filter(x=>x>25).length,r.slow);
  }
  function compare(group,label,collect) {
    assert.deepEqual(group.map(r=>r.folder.slice(-2)),['a1','b1','b2','a2','a3','b3']);
    for (const version of ['a','b']) {
      const times = group.filter(r=>r.folder.at(-2)===version).flatMap(collect);
      console.log(label,version,times.length,quantiles(times),'超过 25 毫秒',times.filter(t=>t>25).length);
    }
  }
  for (const r of long) console.log(r.folder,'原测',r.all,r.quantiles.join('/'),'超过 25 毫秒',r.slow);
  compare(short,'短间隔',r=>r.pages.flatMap(p=>p[3].slice(1)));
  compare(spaced,'六处长停留',r=>r.selected.flatMap(t=>t.ms));
}

function longSession() {
  const {baseline,candidate} = read('l-long');
  assert.deepEqual(baseline.hashes,candidate.hashes);
  for (const name of ['width','height','dpr','theme','lineWidth','font','blocks','headings']) {
    assert.equal(baseline.setup[name],candidate.setup[name]);
  }
  for (const [label,hash] of [
    ['before','d1ecebf1d2f99768f6b9c76569b643c54e0385d31aeb35f31833e651a2a68ac8'],
    ['after','641884b7e62824fb2020b280d14adb3e88fc0c95e85637616bcf04f86fe91293']
  ]) {
    const image = fs.readFileSync(path.join(__dirname,'验收','l-reading-'+label+'.png'));
    assert.equal(createHash('sha256').update(image).digest('hex'),hash);
  }
  for (const r of [baseline,candidate]) {
    assert(!r.quick && r.elapsed>=7200 && r.duration>=3600 && !r.issues.length);
    assert(r.screens===55 && r.art===72 && r.frameSamples>0);
    all(r.recover,2,t=>Number.isFinite(t.delta) && Math.abs(t.delta)<=29);
    all(r.notes,13,([name],i)=>name==='note-'+i);
    assert.equal(r.maxDrift,Math.max(...r.returns.map(t=>Math.abs(t[2]))));
    assert(r.exact && r.blank===0 && new Set(Object.values(r.hashes)).size===1);
    assert.equal(Object.keys(r.hashes).length,3);
    let last = 0;
    assert.equal(r.pagePositions.length,55);
    for (const [i,p] of r.pagePositions.entries()) {
      const [,,at,end,overlap,,,,linked] = p;
      assert(p[7] && linked && end>at);
      if (i) assert(last-at===overlap && overlap>0 && end>last);
      last=end;
    }
    assert.equal(last-r.pagePositions[0][2],r.distinct);
    all(r.returns,14,t=>Number.isFinite(t[2]) && Math.abs(t[2])<=29);
    all(r.edits,12,t=>[2,4,5,7,8,9].every(i=>t[i]));
    console.log(r.src,r.elapsed+' 秒',r.screens+' 屏',r.distinct+' 字符',r.edits.length+' 轮改稿',
      '返回偏差上界',r.maxDrift);
  }
}
packages();
editing();
accessibility();
manuscript();
console.log('编辑至第二次动画回调。P50/P95/P99/最大值，单位毫秒。');
timing('l-frames',120);
timing('l-frames-60',60);
keys();
flows();
longSession();
pageTurns();
console.log('记录一致。以上结果不包含独立使用者的评价。');
