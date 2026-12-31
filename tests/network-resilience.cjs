'use strict';
// Node 22+. Synthetic view-only traffic, no external endpoint option.
const net = require('node:net');
const {once} = require('node:events');
const {setTimeout: sleep} = require('node:timers/promises');
const assert = require('node:assert/strict');
const wire = require('../client/wire.js');
const {local} = require('./soak.cjs');
const now = () => performance.now();
const ms = x => Math.round(x);
const ip = '127.0.0.1';
const sockets = new Set(), clients = new Set();
let failure, url, delay = 0, phase = 'startup';
function check() { if (failure) throw failure; }
async function until(test, limit, label) {
  const end = now()+limit;
  while (!test() && now()<end) { check(); await sleep(10); }
  check(); assert(test(), label);
}
function proxyFor(port) {
  return net.createServer(client => {
    const server = net.connect(port, ip);
    const close = () => { client.destroy(); server.destroy(); };
    for (const [src,dst] of [[client,server],[server,client]]) {
      sockets.add(src);
      src.on('error', close).on('close', () => { sockets.delete(src); close(); });
      src.on('end', () => dst.end());
      src.on('data', chunk => {
        src.pause();
        const forward = () => {
          if (dst.destroyed) return;
          if (dst.write(chunk)) src.resume();
          else dst.once('drain', () => src.resume());
        };
        if (delay) setTimeout(forward, delay); else forward();
      });
    }
  });
}
async function connect(code, host, expected) {
  const key = await wire.session(code, host);
  const ws = new WebSocket(url);
  clients.add(ws); ws.binaryType = 'arraybuffer';
  const p = {ws, state:'opening', frames:0, beats:0, gap:0, closing:false};
  p.send = async (kind,body) => {
    const data = await key.seal(kind,body);
    assert(ws.readyState===1 && ws.bufferedAmount<4194304,'socket unavailable');
    ws.send(data);
  };
  ws.onopen = () => ws.send(JSON.stringify({op:host?'create':'join',room:key.room}));
  ws.onclose = e => {
    clients.delete(ws); p.closed = now(); p.status = e.code;
    if (!p.closing && !expected) failure ??= Error('unexpected disconnect '+e.code);
  };
  ws.onerror = () => { if (!p.closing) failure ??= Error('transport error'); };
  let chain = Promise.resolve();
  ws.onmessage = ({data}) => {
    chain = chain.then(async () => {
      if (typeof data === 'string') {
        const {op,reason} = JSON.parse(data);
        if (host && op==='ready' && p.state==='opening') { p.ready=now(); p.state='ready'; return; }
        if (expected) {
          assert(op==='error' && reason===expected && !p.rejected,'unexpected registration response');
          p.rejected=now(); return;
        }
        assert(op==='paired' && p.state===(host?'ready':'opening'),'pairing failed');
        p.state='paired';
        if (!host) await p.send(1,{op:'hello',relay:true});
        return;
      }
      const [kind,m] = await key.open(data);
      const t = now();
      if (p.last) { p.gap=Math.max(p.gap,t-p.last); assert(p.gap<=15000,'authenticated gap'); }
      p.last=t;
      if (p.state==='paired') {
        assert(kind===1 && m.relay && (host?m.op==='hello':m.op==='allow' && m.mode==='view'),'consent');
        if (host) await p.send(1,{op:'allow',mode:'view',relay:true});
        p.state='live'; return;
      }
      assert(p.state==='live','premature data');
      if (kind===4 && m.op==='alive') { p.beats++; return; }
      assert(!host && kind===2 && m.length===8192,'unexpected packet');
      assert.equal(new DataView(m.buffer,m.byteOffset).getUint32(0),p.frames+1,'frame sequence');
      p.frames++; p.frameAt=t;
    }).catch(err => { failure ??= err; });
  };
  return p;
}
async function pair() {
  const code=wire.invite(), a=await connect(code,true);
  await until(()=>a.ready,12000,'host ready');
  const b=await connect(code,false);
  await until(()=>a.state==='live' && b.state==='live',12000,'fresh view consent');
  return {code,peers:[a,b]};
}
async function unavailable(code) {
  const p=await connect(code,false,'unavailable');
  await until(()=>p.rejected && p.closed,5000,'stale join');
}
async function closed(peers,start) {
  await until(()=>peers.every(p=>p.closed),5000,'peer termination');
  const times=peers.map(p=>p.closed-start);
  assert(times.every(t=>t>=0 && t<=5000),'closure deadline');
  console.log({closureMs:times.map(ms),codes:peers.map(p=>p.status)});
}
async function run() {
  phase='expiry setup';
  const unused=wire.invite(), waiting=await connect(unused,true,'expired');
  await until(()=>waiting.ready,5000,'idle invitation');
  const {code,peers}=await pair(), [a,b]=peers;
  phase='sustained traffic';
  const start=now(), frame=new Uint8Array(8192);
  let sent=0, beats=0, paused=false, expired=false, delayed=0, idleTicks=0;
  let released, first, slowStart, slowEnd;
  while (now()-start<600000) {
    check(); const t=now()-start;
    assert(peers.every(p=>now()-p.last<=15000),'authenticated timeout');
    if (!expired && (waiting.closed || t>305000)) {
      const age=waiting.rejected-waiting.ready;
      assert(waiting.closed && age>=299000 && age<=305000,'invitation expiry');
      await unavailable(unused); expired=true; console.log({expiryMs:ms(age),lateJoin:'unavailable'});
    }
    if (!paused && t>=23000) {
      await until(()=>b.frames===sent && peers.every(p=>p.beats===beats),2000,'pre-pause drain');
      assert.equal(sockets.size,6);
      for (const s of sockets) s.pause();
      paused=now(); first=sent;
    }
    if (paused && !released && now()-paused>=5000) {
      assert.equal(b.frames,first); assert(sent>first);
      released=now(); for (const s of sockets) s.resume();
      await until(()=>b.frames===sent && peers.every(p=>p.beats===beats),5000,'pause recovery');
      console.log({pauseMs:ms(released-paused),heldFrames:sent-first,drainMs:ms(now()-released)});
    }
    if (t>=60000 && t<90000) { slowStart ??= now(); delay=50; }
    else if (delay) { delay=0; slowEnd=now(); }
    if (t>=(beats+1)*3000) {
      await Promise.all(peers.map(p=>p.send(4,{op:'alive'}))); beats++;
    }
    if ((t>=120000 && t<190000) || (t>=420000 && t<490000)) idleTicks++;
    else {
      new DataView(frame.buffer).setUint32(0,++sent);
      await a.send(2,frame); if (delay) delayed++;
    }
    await sleep(200);
  }
  await until(()=>b.frames===sent && peers.every(p=>p.beats===beats),5000,'final delivery');
  assert(expired && released && delayed && idleTicks && beats>=199 && sent>2000,'coverage');
  console.log({elapsedMs:ms(now()-start),sent,received:b.frames,beats,receivedBeats:peers.map(p=>p.beats),maxGapMs:peers.map(p=>ms(p.gap)),delayed,delayWindowMs:ms(slowEnd-slowStart),idleTicks});
  phase='host termination';
  peers.forEach(p=>p.closing=true); const end=now(); a.ws.close(1000);
  await closed(peers,end); await unavailable(code);
  phase='new consent and abrupt server loss';
  const fresh=await pair(); assert.notEqual(fresh.code,code);
  const [host,viewer]=fresh.peers;
  new DataView(frame.buffer).setUint32(0,1); await host.send(2,frame);
  await until(()=>viewer.frames===1,3000,'fresh delivery');
  fresh.peers.forEach(p=>p.closing=true);
  return {peers:fresh.peers,start:now()};
}
async function main() {
  // Keep inherited dashboard, storage and ICE configuration out of the child.
  for (const k of Object.keys(process.env)) if (/^(MUISLINK|REACH)_/i.test(k)) delete process.env[k];
  let proxy;
  try {
    const loss=await local(process.argv[2],async backend=>{
      proxy=proxyFor(Number(new URL(backend).port));
      proxy.listen(0,ip); await once(proxy,'listening');
      url=`ws://${ip}:${proxy.address().port}/v1`;
      return run(); // local() kills and reaps its child before returning.
    });
    await closed(loss.peers,loss.start);
    await until(()=>!clients.size && !sockets.size,3000,'socket cleanup');
  } finally {
    for (const s of sockets) s.destroy();
    for (const ws of clients) ws.close();
    if (proxy?.listening) await new Promise(resolve=>proxy.close(resolve));
  }
  check(); console.log('PASS sustained relay, expiry, fresh consent, server loss and cleanup');
}
main().catch(e=>{ console.error('FAIL',phase,e.name,e.stack?.split('\n').find(l=>l.includes('network-resilience.cjs:'))?.trim()); process.exitCode=1; });
