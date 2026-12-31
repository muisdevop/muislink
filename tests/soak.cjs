'use strict';
// Node 22+. node tests/soak.cjs --public OR node tests/soak.cjs path/to/server.exe
// Synthetic view-only clients. Never log room IDs, invitations, ICE or payloads.
const wire = require('../client/wire.js');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: sleep} = require('node:timers/promises');
const net = require('node:net');
const now = () => Math.round(performance.now());

async function soak(url, waitMs = 0) {
  const code = wire.invite(), peers = [];
  const frame = new Uint8Array(8192);
  let start = 0, frames = 0, sent = 0, failure, closing = false;
  const fail = reason => { if (!closing) failure ??= reason; };
  async function connect(host) {
    const key = await wire.session(code, host);
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const p = {ws, state:'opening', beats:0, last:0, gap:0};
    peers.push(p);
    p.send = async (kind, data) => {
      const packet = await key.seal(kind, data);
      if (ws.readyState !== 1 || ws.bufferedAmount > 4194304) throw Error();
      ws.send(packet);
    };
    ws.onopen = () => ws.send(JSON.stringify({op:host?'create':'join',room:key.room}));
    ws.onclose = e => {
      console.log(host?'host':'viewer', 'close', e.code, closing?'cleanup':'unexpected');
      fail('unexpected close '+e.code);
    };
    ws.onerror = () => fail('transport error');
    let input = Promise.resolve();
    ws.onmessage = ({data}) => {
      input = input.then(async () => {
        if (typeof data === 'string') {
          const {op,reason} = JSON.parse(data);
          if (op === 'ready' && host) { p.state = 'ready'; return; }
          if (op !== 'paired') return fail(['expired','capacity','invalid','busy','unavailable'].includes(reason)?reason:'registration');
          p.state = 'paired';
          if (!host) await p.send(1,{op:'hello',relay:true});
          return;
        }
        const [kind,m] = await key.open(data);
        const t = now();
        if (p.state === 'paired' && kind === 1 && m.relay && (host?m.op==='hello':m.op==='allow' && m.mode==='view')) {
          if (host) await p.send(1,{op:'allow',mode:'view',relay:true});
          p.state = 'live';
        } else if (p.state !== 'live') fail('unexpected handshake');
        else if (kind === 4 && m.op === 'alive') p.beats++;
        else if (!host && kind === 2 && m.length === frame.length && new DataView(m.buffer,m.byteOffset).getUint32(0) === frames+1) frames++;
        else fail('unexpected packet or frame sequence');
        if (p.last) p.gap = Math.max(p.gap,t-p.last);
        p.last = t;
      }).catch(() => fail('authentication or protocol error'));
    };
    return p;
  }
  async function until(predicate,timeout) {
    const end = now()+timeout;
    while (!failure && !predicate() && now()<end) await sleep(25);
    if (failure || !predicate()) throw Error();
  }
  try {
    const a = await connect(true);
    await until(()=>a.state==='ready',12000);
    if (waitMs) {
      const ready = now();
      await until(()=>now()-ready >= waitMs, waitMs+5000);
      console.log('Invite wait ms',now()-ready);
    }
    const b = await connect(false);
    await until(()=>peers.every(p=>p.state==='live'),12000);
    start = now();
    let next = 3000, beats = 0;
    while (now()-start < 130000) {
      if (peers.some(p=>now()-p.last>15000)) fail('authenticated traffic timeout');
      if (failure) throw Error();
      if (now()-start >= next) {
        await Promise.all(peers.map(p=>p.send(4,{op:'alive'})));
        beats++; next += 3000;
      }
      new DataView(frame.buffer).setUint32(0,++sent);
      await a.send(2,frame);
      await sleep(200);
    }
    await until(()=>frames===sent && beats>=42 && peers.every(p=>p.beats===beats && p.gap<=15000),5000);
    a.ws.close(1000);
    closing = true;
    await until(()=>peers.every(p=>p.ws.readyState===3),5000);
    console.log('PASS paired traffic and peer revocation');
  } catch {
    console.error('FAIL',failure || (closing?'peer cleanup timeout':'setup, send or delivery timeout'));
    process.exitCode = 1;
  } finally {
    closing = true;
    console.log({elapsedMs:start?now()-start:0,frames,sent,receivedHeartbeats:peers.map(p=>p.beats),maxGapMs:peers.map(p=>p.gap)});
    for (const p of peers) p.ws.close();
  }
}
async function local(target, run = soak) {
  if (!target) throw Error();
  const probe = net.createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const addr = '127.0.0.1:'+probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const child = spawn(target,['-listen',addr],{windowsHide:true,stdio:'ignore'});
  try {
    await once(child,'spawn');
    for (let i=0;i<50 && child.exitCode===null;i++) {
      await sleep(100);
      let ok = false;
      try { ok = (await fetch('http://'+addr+'/healthz',{signal:AbortSignal.timeout(500)})).ok; } catch {}
      if (ok && child.exitCode===null) return await run('ws://'+addr+'/v1');
    }
    throw Error();
  } finally {
    if (child.pid && child.exitCode===null) { const exited=once(child,'exit'); child.kill(); await exited; }
  }
}
module.exports = {local, soak};
if (require.main === module) {
  const target = process.argv[2];
  const run = target === '--public' ? soak('wss://link.muiscloud.com/v1') : local(target);
  run.catch(()=>{ console.error('Soak setup failed'); process.exitCode=1; });
}
