'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRendererIPC, createDesktopIPC } = require('../electron/desktop-ipc');

const { caption, createWindowMenus } = require('../electron/window-frame');

test('theme colours follow the window and leave native caption targets unchanged', () => {
  assert.deepEqual(caption('#ffffff'),{height:34,color:'#ffffff',symbolColor:'#20242d'});
  assert.deepEqual(caption('#19191A'),{height:34,color:'#19191A',symbolColor:'#e6e9f0'});
});

test('menu choices belong to one display of one window, including nested and disabled entries', () => {
  const menus=createWindowMenus(), calls=[];
  const a={isFocused:()=>true,webContents:{isCrashed:()=>false,copy:()=>calls.push('copy')}};
  const b={...a};
  const group=name=>[{label:'文件(&F)',submenu:[
    {label:'最近打开',submenu:[{label:'A && B.md',click:()=>calls.push(name)}]},
    {type:'separator'},{label:'禁用',enabled:false,click:()=>calls.push('forbidden')},
    {label:'复制',role:'copy'},{id:'back',label:'返回原处　Alt+←'},
    {label:'放大',accelerator:'CmdOrCtrl+Plus'}
  ]}];
  const [heading]=menus.read(a,group('first'),true);
  assert.deepEqual(heading,{key:'F',label:'文件'});
  const [root]=menus.read(a,group('first'));
  assert.equal(root.key,'F');
  assert.equal(root.label,'文件');
  const [recent,sep,disabled,copy,back,zoom]=root.children;
  assert.equal(recent.children[0].label,'A & B.md');
  assert.equal(sep,null);
  assert.equal(disabled.id,0);
  assert.equal(copy.shortcut,'Ctrl+C');
  assert.equal(back.label,'返回原处');
  assert.equal(back.shortcut,'Alt+←');
  assert.equal(zoom.shortcut,'Ctrl++');
  const peer=menus.read(b,group('peer'))[0].children[0].children[0].id;
  const id=recent.children[0].id;
  for(const invalid of [peer,disabled.id,{},String(id)])assert.equal(menus.choose(a,invalid),false);
  assert.equal(menus.choose(a,id),true);
  assert.equal(menus.choose(a,id),false);
  assert.equal(menus.choose(b,peer),true);
  const old=menus.read(a,group('old'))[0].children[0].children[0].id;
  const fresh=menus.read(a,group('new'))[0].children[3].id;
  assert.equal(menus.choose(a,old),false);
  assert.equal(menus.choose(a,fresh),true);
  const closed=menus.read(a,group('closed'))[0].children[3].id;
  assert.equal(menus.choose(a,null),true);
  assert.equal(menus.choose(a,closed),false);
  const lost=menus.read(a,group('lost'))[0].children[3].id;
  a.isFocused=()=>false;
  assert.equal(menus.choose(a,lost),false);
  menus.forget(a);
  a.isFocused=()=>true;
  assert.equal(menus.choose(a,lost),false);
  const expired=menus.read(a,group('crashed'))[0].children[3].id;
  a.webContents.isCrashed=()=>true;
  assert.equal(menus.choose(a,expired),false);
  assert.deepEqual(calls,['first','peer','copy']);
});

function setup(timeout = 2000) {
  const main = new EventEmitter();
  const sent = [];
  const frame = { send(channel, packet) {
    assert.equal(channel, 'desktop:request');
    sent.push(packet);
  } };
  const sender = { mainFrame: frame, isDestroyed: () => false, isCrashed: () => false };
  const w = { webContents: sender, isDestroyed: () => false, generation: 1 };
  const ipc = createDesktopIPC(main, win => win.generation, timeout);
  const reply = (packet, value, overrides) => main.emit('desktop:reply',
    { sender, senderFrame: frame, ...overrides }, { id: packet.id, ok: true, value });
  return { w, ipc, sent, reply };
}

test('desktop responses require matching request, window, frame and epoch', async () => {
  const { w, ipc, sent, reply } = setup();
  const a = ipc.request(w, 'quit', ['validate', 1]), b = ipc.request(w, 'quit', ['validate', 2]);
  reply(sent[0], false, { sender: {} });
  reply(sent[0], false, { senderFrame: {} });
  reply(sent[1], false);
  reply(sent[1], true);
  reply(sent[0], true);
  assert.deepEqual(await Promise.all([a, b]), [true, false]);
  const stale = ipc.request(w, 'quit', ['save', 2]);
  w.generation++;
  reply(sent[2], 'saved');
  await assert.rejects(stale, { code: 'expired' });
});

test('malformed or cancelled quit replies cannot authorize shutdown', async () => {
  const { w, ipc, sent, reply } = setup();
  await assert.rejects(ipc.request(w, 'constructor'));
  await assert.rejects(ipc.request(w, 'quit', ['anything', 1]));
  await assert.rejects(ipc.request(w, 'quit', ['prepareClose', 0]));
  const bad = ipc.request(w, 'quit', ['validate', 1]);
  reply(sent[0], 'true');
  await assert.rejects(bad, { code: 'invalid-reply' });
  const abort = new AbortController();
  const waiting = ipc.request(w, 'quit', ['prepare', 2], abort.signal);
  abort.abort();
  reply(sent[1], 'clean');
  await assert.rejects(waiting, { code: 'cancelled' });
  const open = ipc.request(w, 'open', ['a.md']);
  ipc.invalidate(w);
  await assert.rejects(open, { code: 'expired' });
  const close = ipc.request(w, 'quit', ['prepareClose', 3]);
  reply(sent.at(-1), 'discard');
  await assert.rejects(close, { code: 'invalid-reply' });
});

test('a timeout releases its request and late replies cannot settle another call', async () => {
  const { w, ipc, sent, reply } = setup(15);
  await assert.rejects(ipc.request(w, 'quit', ['validate', 1]), { code: 'timeout' });
  const next = ipc.request(w, 'quit', ['validate', 2]);
  reply(sent[0], false);
  reply(sent[1], true);
  assert.equal(await next, true);
});

test('only the preload can issue large save tickets and each expires with its own request', async () => {
  const renderer = new EventEmitter(), offers = [], replies = [];
  renderer.invoke = (channel, payload) => new Promise((resolve,reject) =>
    offers.push({channel,payload,resolve,reject}));
  renderer.send = (channel, value) => replies.push(value);
  const { submit, register } = createRendererIPC(renderer);
  register(() => assert.fail('unreachable from the page'));
  const small = submit('doc:save',{text:'轻舟'});
  const plain = offers.shift();
  assert.equal(plain.payload.text,'轻舟');
  plain.resolve(true);
  assert.equal(await small,true);

  const first = submit('doc:save',{text:'甲'.repeat(5*1024*1024)});
  const second = submit('doc:saveAs',{text:'乙'.repeat(5*1024*1024)});
  const [a,b] = offers;
  const slice = ({payload}) => {
    renderer.emit('desktop:request',{}, {id:7,method:'saveSlice',args:[payload.text.id,1024,3]});
    return replies.pop().value;
  };
  assert.notEqual(a.payload.text.id,b.payload.text.id);
  assert.equal(slice(a),'甲甲甲');
  assert.equal(slice(b),'乙乙乙');
  await assert.rejects(submit('doc:save',b.payload),TypeError);
  b.resolve(null);
  await second;
  assert.equal(slice(b),undefined);
  assert.equal(slice(a),'甲甲甲');
  a.reject(Error('interrupted'));
  await assert.rejects(first,/interrupted/);
  assert.equal(slice(a),undefined);
});

test('receiving a snapshot rejects missing, short or stale slices without requesting the rest', async () => {
  const {ipc,w,sent,reply}=setup(40);
  const ticket={id:4,length:20*1024*1024};
  for(const fault of ['short','missing','expired','changed']) {
    let current=true;
    const transfer=ipc.receiveSnapshot(w,ticket,()=>current);
    const head=sent.shift();
    assert.equal(head.method,'saveSlice');
    const n=head.args[2];
    reply(head,'甲'.repeat(n));
    await Promise.resolve();
    const next=sent.shift();
    assert.equal(next.args[1],n);
    if(fault==='expired')ipc.invalidate(w);
    if(fault==='changed')current=false;
    if(fault!=='missing')reply(next,'乙'.repeat(fault==='short'?n-1:n));
    if(fault==='changed')assert.equal(await transfer,null);
    else await assert.rejects(transfer,{code:fault==='missing'?'timeout':fault==='short'?'invalid-reply':'expired'});
    assert.equal(sent.length,0);
  }
});
