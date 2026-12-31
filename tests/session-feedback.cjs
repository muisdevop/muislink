'use strict';
// Isolated synthetic browser regression suite for session termination and recovery guidance.
// Uses an ephemeral 127.0.0.1:0 loopback WebSocket hub and in-memory client assembly.
// No physical devices, shared ports, shared builds, desktop capture, OS input, or external network.
// Run: node tests/session-feedback.cjs
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const base = path.resolve(__dirname, '..');
const origin = 'https://muislink.invalid';
const read = name => fs.readFileSync(path.join(base, 'client', name), 'utf8').replace(/\r\n/g, '\n');
const join = (names, ext) => names.split(' ').map(n => read(n + '.' + ext)).join('\n');

// Exact pre-change v0.3.0 client/app.js behavior for bidirectional older-peer compatibility tests.
const legacyAppJs = String.raw`'use strict';
const $=id=>document.getElementById(id), bridge=window.chrome?.webview;
const server='wss://link.muiscloud.com';
let current=null,sharing=!!bridge,relay=false;
try{relay=localStorage.getItem('muislink.relay')==='true';}catch{}
window.muislinkActive=false;
function notice(text='',error=false){$('notice').hidden=!text;$('notice').textContent=text;$('notice').className=error?'error':'';}
function tab(host){sharing=!!bridge&&host;$('sharePane').hidden=!sharing;$('joinPane').hidden=sharing;$('shareTab').setAttribute('aria-pressed',sharing);$('joinTab').setAttribute('aria-pressed',!sharing);notice();}
$('tabs').hidden=!bridge;tab(sharing);
$('shareTab').onclick=()=>tab(true);$('joinTab').onclick=()=>tab(false);
function config(open){$('config').hidden=!open;$('start').hidden=open;$('settings').setAttribute('aria-expanded',open);$('forceRelay').checked=relay;notice();}
$('settings').onclick=()=>config($('config').hidden);
$('save').onclick=()=>{
  relay=$('forceRelay').checked;try{localStorage.setItem('muislink.relay',String(relay));}catch{}
  config(false);notice('Connection preferences saved.');
};
function wait(title,txt){$('waitTitle').textContent=title;$('waitText').textContent=txt;}
function stop(reason='Session ended.',error=false){
  const s=current;if(!s)return;if(!s.host)window.MUISLinkPointer?.stop();window.MUISLinkShortcuts?.stop();window.MUISLinkCommunication?.stop();window.MUISLinkTransfers?.stop();window.MUISLinkRecording?.stop();window.MUISLinkAudio?.stop();window.MUISLinkDiagnostics?.stop();current=null;window.muislinkActive=false;
  if(s.host)bridge.postMessage('stop');
  clearInterval(s.watch);clearTimeout(s.grab);s.media?.close();s.ws?.close();s.code='';s.crypto=null;
  $('invite').textContent=$('code').value=$('ime').value='';$('copyLabel').textContent='Copy';
  $('settings').disabled=false;$('waiting').hidden=$('remote').hidden=$('approval').hidden=$('inviteRow').hidden=true;
  $('home').hidden=$('start').hidden=false;$('cancel').textContent='Cancel';$('loading').hidden=false;
  notice(reason,error);
}
window.muislinkStop=()=>stop();$('end').onclick=window.muislinkStop;
$('cancel').onclick=()=>{if(current?.state==='ask'){const s=current;s.send(1,{op:'deny'}).finally(()=>{if(current===s)stop('Access declined.');});}else stop();};
window.addEventListener('pagehide',()=>stop());
function request(mode){const s=current;if(s?.state!=='ask'||!s.host)return;s.state='consent';s.requested=mode;$('approval').hidden=true;wait('Confirm on this PC','Choose a display if prompted, then confirm sharing in Windows.');bridge.postMessage('request:'+mode);}
$('viewOnly').onclick=()=>request('view');$('control').onclick=()=>request('control');
const errors={busy:'This invite is already in use.',invalid:'Invalid request.',expired:'The invite or session expired.',unavailable:'Invite not found or already in use. Ask for a new code.',capacity:'The server is busy. Try again shortly.'};
class Session {
  constructor(host,code){this.host=host;this.code=code;this.state='opening';this.queued=0;this.out=Promise.resolve();this.in=Promise.resolve();this.last=Date.now();this.fallback=relay;}
  fail(reason){if(current===this)stop(reason,true);}
  async start(){
    this.crypto=await MUISLinkWire.session(this.code,this.host);if(current!==this)return;
    const ws=this.ws=new WebSocket(server+'/v1');ws.binaryType='arraybuffer';
    ws.onopen=()=>{if(current===this)ws.send(JSON.stringify({op:this.host?'create':'join',room:this.crypto.room}));};
    ws.onmessage=e=>{if(current!==this)return;this.in=this.in.then(()=>this.receive(e.data)).catch(()=>this.fail('Session authentication failed. Request a new invite.'));};
    ws.onclose=()=>{if(current===this)this.in.finally(()=>this.fail(this.state==='opening'?'Could not connect securely. Check your internet connection and try again.':'Connection closed. Create a fresh invite to reconnect.'));};
    this.watch=setInterval(()=>{
      if(current!==this)return;
      if(this.state==='opening'&&Date.now()-this.last>12000)this.fail('Connection timed out. Check your internet connection and try again.');
      if(this.state==='live'){
        if(Date.now()-this.last>15000){this.fail('Connection lost. Sharing stopped.');return;}
        this.send(4,{op:'alive'});
      }
    },3000);
  }
  send(kind,body){
    if(current!==this)return Promise.resolve();
    if(this.queued>96||this.ws.bufferedAmount>4194304){this.fail('Connection overloaded. Sharing stopped.');return Promise.resolve();}
    this.queued++;
    this.out=this.out.then(async()=>{if(current!==this)return;const bytes=await this.crypto.seal(kind,body);if(current===this)this.ws.send(bytes);}).catch(()=>this.fail('Could not send the secure packet.')).finally(()=>this.queued--);
    return this.out;
  }
  registration(m){
    if(m.op==='error'){this.fail(errors[m.reason]||'Server refused the session.');return;}
    if(m.op==='ready'&&this.host&&this.state==='opening'){
      this.state='waiting';wait('Your invite is ready','Share this code privately. It expires in five minutes and admits one viewer.');$('invite').textContent=this.code.match(/.{4}/g).join('-');$('inviteRow').hidden=false;return;
    }
    if(m.op!=='paired'||this.state!==(this.host?'waiting':'opening'))throw Error();
    this.state='paired';this.ice=Array.isArray(m.ice)?m.ice.slice(0,4):[];
    if(this.host){$('invite').textContent='';$('inviteRow').hidden=true;wait('Checking invite…','No screen data is being shared.');}
    else {wait('Waiting for approval','The person at the Windows PC must approve your request.');this.send(1,{op:'hello',relay:this.fallback});}
  }
  async receive(data){
    if(current!==this)return;
    if(typeof data==='string'){this.registration(JSON.parse(data));return;}
    const [kind,m]=await this.crypto.open(data);if(current!==this)return;
    this.last=Date.now();
    if(kind===1&&this.state==='paired'){
      if(this.host&&m.op==='hello'){
        this.fallback=this.fallback||m.relay===true;this.state='ask';wait('Someone wants to connect','Only approve if you know who has your invite. The viewer will see everything on the display you approve.');$('approval').hidden=false;$('cancel').textContent='Decline';return;
      }
      if(!this.host&&m.op==='deny'){stop('The host declined your request.');return;}
      if(!this.host&&m.op==='allow'&&['control','view'].includes(m.mode)){this.fallback=this.fallback||m.relay===true;this.live(m.mode);return;}
    }
    if(this.state!=='live')throw Error();
    if(kind===1&&window.MUISLinkCommunication?.receive(this,m))return;
    if(kind===1&&window.MUISLinkTransfers?.receive(this,m))return;
    if(kind===1&&window.MUISLinkRecording?.receive(this,m))return;
    if(kind===1&&window.MUISLinkAudio?.receive(this,m))return;
    if(kind===1)await this.media.signal(m);
    if(kind===2&&!this.host)window.MUISLinkDiagnostics?.frame(m.byteLength);
    if(kind===2&&!this.host)this.media.frame(m).catch(()=>this.fail('Screen frame interrupted.'));
    if(kind===3&&this.host)this.input(m);
  }
  live(mode){
    this.state='live';this.last=Date.now();this.control=mode==='control';this.media=new MediaRoute(this,this.ice,this.fallback);
    if(this.host){
      this.send(1,{op:'allow',mode,relay:this.fallback});$('cancel').textContent='Stop sharing';
      wait('Sharing this screen','');this.route('Relay');this.capture();
    }else{
      $('home').hidden=true;$('remote').hidden=false;$('keys').hidden=!this.control;$('access').textContent=this.control?'In control':'View only';this.route('Relay');window.MUISLinkPointer?.start();this.media.setPreset($('quality').value);$('stage').focus();
    }
    window.MUISLinkShortcuts?.start(this);
    window.MUISLinkCommunication?.start(this);window.MUISLinkTransfers?.start(this);window.MUISLinkRecording?.start(this);window.MUISLinkAudio?.start(this);
    window.MUISLinkDiagnostics?.start(this);
  }
  route(text){
    if(this.host)$('waitText').textContent=(this.control?'Mouse and keyboard enabled':'Viewing only')+' · '+text+'. Press Ctrl+Alt+End to stop.';
    else $('route').textContent=text;
  }
  capture(){if(current===this&&this.state==='live'){this.captureStarted=performance.now();bridge.postMessage(this.media.preset==='balanced'?'capture':'capture:'+this.media.preset);}}
  async frame(base64){
    const binary=atob(base64),bytes=new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
    await this.media.frame(bytes);
    if(current===this)this.grab=setTimeout(()=>this.capture(),Math.max(0,this.media.captureDelay()-(performance.now()-this.captureStarted)));
  }
  input(m){
    if(current!==this||!this.host||this.state!=='live'||!this.control||!m)return;
    if(window.MUISLinkShortcuts?.receive(this,m))return;
    if(m.t==='p'&&[m.x,m.y].every(n=>Number.isInteger(n)&&n>=0&&n<=65535)&&Number.isInteger(m.b)&&m.b>=0&&m.b<=5)bridge.postMessage('p:'+m.x+':'+m.y+':'+m.b);
    if(m.t==='k'&&[8,9,13,27,33,34,35,36,37,38,39,40,46].includes(m.k))bridge.postMessage('k:'+m.k);
    if(m.t==='t'&&typeof m.s==='string'&&m.s.length<=128&&!/[\x00-\x1f\x7f]/.test(m.s))bridge.postMessage('t:'+m.s);
  }
}
if(bridge)bridge.addEventListener('message',e=>{
  const s=current,m=e.data;if(!s?.host||typeof m!=='string')return;
  if(m==='stop'){stop('Sharing stopped.');return;}
  if(m==='failed'){s.fail('Windows could not capture this display. Sharing stopped.');return;}
  if(m==='denied'){s.send(1,{op:'deny'}).finally(()=>{if(current===s)stop('Access declined.');});return;}
  if(s.state==='consent'&&m==='allow:'+s.requested)s.live(s.requested);
  if(s.state==='live'&&m.startsWith('frame:'))s.frame(m.slice(6)).catch(()=>s.fail('Screen capture interrupted.'));
});
function begin(host){
  if(current||host&&!bridge)return;
  try{
    const code=host?MUISLinkWire.invite():MUISLinkWire.normalize($('code').value);
    const s=current=new Session(host,code);window.muislinkActive=true;notice();$('settings').disabled=true;$('start').hidden=true;$('waiting').hidden=false;wait('Connecting…','Opening a secure session.');s.start().catch(()=>s.fail('Could not start the session. Check your connection and update your system WebView.'));
  }catch(e){notice(e.message,true);}
}
$('create').onclick=()=>begin(true);$('joinPane').onsubmit=e=>{e.preventDefault();begin(false);};
function input(m){const s=current;if(s&&!s.host&&s.state==='live'&&s.control)s.media.input(m);}
document.querySelectorAll('[data-key]').forEach(el=>el.onclick=()=>input({t:'k',k:+el.dataset.key}));
$('keyboard').onclick=()=>{$('ime').focus();};
$('ime').oninput=e=>{if(e.isComposing)return;const s=e.target.value;e.target.value='';if(s)input({t:'t',s:s.slice(0,128)});};
$('ime').onbeforeinput=e=>{if(e.inputType==='deleteContentBackward'){e.preventDefault();input({t:'k',k:8});}};
document.addEventListener('keydown',e=>{
  if(!current?.control||current.host||current.state!=='live'||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
  if(e.target===$('ime')&&e.key!=='Enter')return;
  if(e.key==='Tab'||e.target.isContentEditable||(e.target!==$('ime')&&e.target.closest?.('button,select,input,textarea')))return;
  const k={Backspace:8,Tab:9,Enter:13,Escape:27,PageUp:33,PageDown:34,End:35,Home:36,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Delete:46}[e.key];
  if(k){e.preventDefault();input({t:'k',k});}else if([...e.key].length===1){e.preventDefault();input({t:'t',s:e.key});}
});
$('quality').onchange=e=>{if(current?.state==='live'&&!current.host)current.media.setPreset(e.target.value);};
`;

function buildHtml(legacy = false) {
  const appJs = legacy ? legacyAppJs : read('app.js');
  return read('index.html')
    .replace('/*STYLE*/', () => join('style communication diagnostics transfers updates recording audio contacts', 'css'))
    .replace('/*WIRE*/', () => read('wire.js'))
    .replace('/*APP*/', () => [
      read('media.js'), read('shortcuts.js'), appJs, read('pointer.js'),
      read('communication.js'), read('diagnostics.js'), read('transfers.js'),
      read('android-files.js'), read('updates.js'), read('recording.js'),
      read('audio.js'), read('contacts.js')
    ].join('\n'));
}

const currentHtml = buildHtml(false);
const legacyHtml = buildHtml(true);

function encodeFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = body.length;
  let head;
  if (len < 126) {
    head = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, body]);
}

// Minimal in-process RFC 6455 rendezvous/relay hub on 127.0.0.1:0 with fault injection.
async function startHub() {
  const rooms = new Map();
  const sockets = new Set();
  let connections = 0;
  let refuseNext = false;
  let stallNext = false;
  let nextCreateError = null;
  let lastRoomId = null;

  const server = http.createServer((req, res) => {
    res.writeHead(404);
    res.end();
  });

  function closeRoom(id, destroy = false) {
    const r = rooms.get(id);
    if (!r) return;
    rooms.delete(id);
    r.closed = true;
    for (const p of r.peers) {
      if (!p) continue;
      if (destroy) p.destroy();
      else p.close();
    }
  }

  server.on('upgrade', (req, socket) => {
    connections++;
    if (refuseNext) {
      refuseNext = false;
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key || req.url !== '/v1' || req.headers.origin !== origin) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
    );
    sockets.add(socket);
    const peer = {
      socket, roomId: null, side: -1, registered: false,
      sendText(obj) {
        if (!socket.destroyed) socket.write(encodeFrame(0x1, JSON.stringify(obj)));
      },
      sendBinary(buf) {
        if (!socket.destroyed) socket.write(encodeFrame(0x2, buf));
      },
      close() {
        if (!socket.destroyed) {
          try { socket.write(encodeFrame(0x8, Buffer.alloc(0))); } catch {}
          socket.end();
        }
      },
      destroy() {
        if (!socket.destroyed) socket.destroy();
      }
    };

    const cleanup = () => {
      sockets.delete(socket);
      if (peer.roomId) closeRoom(peer.roomId, true);
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);

    let buf = Buffer.alloc(0);
    let fragOpcode = 0, fragParts = [];
    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const b0 = buf[0], b1 = buf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f, offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2); offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2)); offset = 10;
        }
        const need = offset + (masked ? 4 : 0) + len;
        if (buf.length < need) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : null;
        const start = offset + (masked ? 4 : 0);
        const data = Buffer.from(buf.subarray(start, start + len));
        buf = buf.subarray(need);
        if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
        if (opcode === 0x8) {
          if (!socket.destroyed) {
            try { socket.write(encodeFrame(0x8, data.subarray(0, 2))); } catch {}
            socket.end();
          }
          cleanup();
          return;
        }
        if (opcode === 0x9) { if (!socket.destroyed) socket.write(encodeFrame(0xA, data)); continue; }
        if (opcode === 0xA) continue;
        let op = opcode, payload = data;
        if (opcode === 0) {
          fragParts.push(data);
          if (!fin) continue;
          op = fragOpcode; payload = Buffer.concat(fragParts); fragOpcode = 0; fragParts = [];
        } else if (!fin) {
          fragOpcode = opcode; fragParts = [data]; continue;
        }

        if (!peer.registered) {
          if (stallNext) {
            stallNext = false;
            return;
          }
          if (op !== 0x1) { peer.sendText({op: 'error', reason: 'invalid'}); peer.close(); return; }
          let reg;
          try { reg = JSON.parse(payload.toString('utf8')); } catch { peer.sendText({op: 'error', reason: 'invalid'}); peer.close(); return; }
          if (!reg || typeof reg.room !== 'string' || !/^[0-9a-f]{64}$/.test(reg.room)) {
            peer.sendText({op: 'error', reason: 'invalid'}); peer.close(); return;
          }
          peer.registered = true;
          if (reg.op === 'create') {
            if (nextCreateError) {
              const reason = nextCreateError; nextCreateError = null;
              peer.sendText({op: 'error', reason}); peer.close(); return;
            }
            if (rooms.has(reg.room)) { peer.sendText({op: 'error', reason: 'busy'}); peer.close(); return; }
            const room = {id: reg.room, peers: [peer, null], paired: false, blackhole: false, closed: false, forwarded: [[], []]};
            rooms.set(reg.room, room);
            lastRoomId = reg.room;
            peer.roomId = reg.room; peer.side = 0;
            peer.sendText({op: 'ready'});
          } else if (reg.op === 'join') {
            const room = rooms.get(reg.room);
            if (!room || room.paired || room.closed) {
              peer.sendText({op: 'error', reason: 'unavailable'}); peer.close(); return;
            }
            room.peers[1] = peer; room.paired = true;
            peer.roomId = reg.room; peer.side = 1;
            room.peers[0].sendText({op: 'paired', ice: []});
            room.peers[1].sendText({op: 'paired', ice: []});
          } else {
            peer.sendText({op: 'error', reason: 'invalid'}); peer.close(); return;
          }
        } else {
          const room = rooms.get(peer.roomId);
          if (!room || room.closed) return;
          if (op !== 0x2 || payload.length < 33 || payload[0] < 1 || payload[0] > 4 || !room.paired) {
            closeRoom(peer.roomId, true);
            return;
          }
          room.forwarded[peer.side].push(payload[0]);
          if (room.blackhole) continue;
          const other = room.peers[1 - peer.side];
          if (other) other.sendBinary(payload);
        }
      }
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  return {
    wsUrl: 'ws://127.0.0.1:' + port,
    get connections() { return connections; },
    get lastRoomId() { return lastRoomId; },
    room(id = lastRoomId) { return rooms.get(id); },
    setRefuseNext(v = true) { refuseNext = v; },
    setStallNext(v = true) { stallNext = v; },
    setNextCreateError(reason) { nextCreateError = reason; },
    expire(id = lastRoomId) {
      const r = rooms.get(id);
      assert(r, 'Expected active room to expire');
      for (const p of r.peers) if (p) p.sendText({op: 'error', reason: 'expired'});
      closeRoom(id, false);
    },
    drop(id = lastRoomId) {
      const r = rooms.get(id);
      assert(r, 'Expected active room to drop');
      closeRoom(id, true);
    },
    blackhole(on, id = lastRoomId) {
      const r = rooms.get(id);
      assert(r, 'Expected active room to blackhole');
      r.blackhole = on;
    },
    injectRawText(side, obj, id = lastRoomId) {
      const r = rooms.get(id);
      assert(r && r.peers[side], 'Expected active peer for raw text injection');
      r.peers[side].sendText(obj);
    },
    async close() {
      for (const s of [...sockets]) s.destroy();
      await new Promise(resolve => server.close(resolve));
    }
  };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function makeClient(browser, wsUrl, {host, legacy = false, autoAllow = true}) {
  const ctx = await browser.newContext({viewport: host ? {width: 980, height: 760} : {width: 390, height: 820}});
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const cdp = await ctx.newCDPSession(page);
  const {targetInfo} = await cdp.send('Target.getTargetInfo');
  await cdp.send('Browser.setPermission', {
    permission: {name: 'loopback-network'}, setting: 'granted', origin,
    browserContextId: targetInfo.browserContextId
  });
  const errors = [];
  let allowConsoleFailure = false;
  page.on('pageerror', e => errors.push('pageerror:' + e.message));
  page.on('console', m => {
    if (m.type() === 'error') {
      if (allowConsoleFailure && /WebSocket|ERR_CONNECTION|503|failed/i.test(m.text())) return;
      errors.push('console:' + m.text());
    }
  });
  await page.route(origin + '/**', r => r.fulfill({
    body: legacy ? legacyHtml : currentHtml,
    contentType: 'text/html; charset=utf-8'
  }));
  await page.addInitScript(({wsUrl, host, autoAllow}) => {
    const origNow = Date.now.bind(Date);
    window.__clockOffset = 0;
    Date.now = () => origNow() + window.__clockOffset;
    window.__wsOpened = 0;
    const OriginalWS = window.WebSocket;
    window.WebSocket = class extends OriginalWS {
      constructor(url, ...args) {
        if (url !== 'wss://link.muiscloud.com/v1') throw Error('Unexpected release endpoint: ' + url);
        window.__wsOpened++;
        super(wsUrl + '/v1', ...args);
      }
    };
    if (!host) return;
    window.audit = [];
    window.__autoAllow = autoAllow;
    const listeners = new Set();
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    const g = canvas.getContext('2d');
    let i = 0;
    window.__nativeEmit = data => listeners.forEach(fn => fn({data}));
    window.chrome = window.chrome || {};
    window.chrome.webview = {
      addEventListener: (_, fn) => listeners.add(fn),
      removeEventListener: (_, fn) => listeners.delete(fn),
      postMessage: m => {
        const emit = data => setTimeout(() => window.__nativeEmit(data), 2);
        if (m === 'capture' || m.startsWith('capture:')) {
          g.fillStyle = '#134863'; g.fillRect(0, 0, 640, 360);
          g.fillStyle = '#72e4bd'; g.fillRect(++i % 500, 120, 120, 120);
          emit('frame:' + canvas.toDataURL('image/jpeg').split(',')[1]);
          return;
        }
        window.audit.push(m);
        if (m.startsWith('request:') && window.__autoAllow) emit('allow:' + m.slice(8));
      }
    };
  }, {wsUrl, host, autoAllow});
  await page.goto(origin + '/');
  await page.locator('#start').waitFor();
  await page.click('#settings');
  await page.locator('#forceRelay').setChecked(true);
  await page.click('#save');
  return {
    ctx, page, errors,
    setAllowConsoleFailure(v) { allowConsoleFailure = v; },
    async notice() {
      return page.evaluate(() => {
        const el = document.getElementById('notice');
        return {hidden: el.hidden, text: el.textContent, error: el.className === 'error', role: el.getAttribute('role')};
      });
    },
    async checkHiddenBackend() {
      const body = await page.locator('body').innerText();
      assert.doesNotMatch(body, /link\.muiscloud\.com|127\.0\.0\.1|wss?:\/\/|Server address/i);
    },
    async checkCleanIdle(checkOldSocket = false) {
      await page.locator('#start').waitFor();
      await page.waitForFunction(() => {
        const n = document.getElementById('notice');
        return current === null && window.muislinkActive === false && !n.hidden;
      });
      const snap = await page.evaluate(() => ({
        current: current === null,
        active: window.muislinkActive,
        invite: document.getElementById('invite').textContent,
        code: document.getElementById('code').value,
        ime: document.getElementById('ime').value,
        settingsDisabled: document.getElementById('settings').disabled,
        waitingHidden: document.getElementById('waiting').hidden,
        remoteHidden: document.getElementById('remote').hidden,
        approvalHidden: document.getElementById('approval').hidden,
        inviteRowHidden: document.getElementById('inviteRow').hidden,
        homeHidden: document.getElementById('home').hidden,
        startHidden: document.getElementById('start').hidden,
        panels: document.querySelectorAll('#commPanel,#commToggle,#diagPanel,#diagToggle,#remoteShortcuts,#transferPanel,#transferToggle,#systemAudio,#recordPanel').length
      }));
      assert.deepEqual(snap, {
        current: true, active: false, invite: '', code: '', ime: '',
        settingsDisabled: false, waitingHidden: true, remoteHidden: true,
        approvalHidden: true, inviteRowHidden: true, homeHidden: false,
        startHidden: false, panels: 0
      });
      if (checkOldSocket) {
        await page.waitForFunction(() => window.__oldSession && window.__oldSession.ws.readyState === WebSocket.CLOSED);
        const cleared = await page.evaluate(() => !window.__oldSession.crypto && !window.__oldSession.code);
        assert.equal(cleared, true, 'Old session crypto/code must be cleared');
      }
      await this.checkHiddenBackend();
    }
  };
}

async function pairToApproval(hostClient, viewerClient) {
  await hostClient.page.click('#create');
  await hostClient.page.locator('#inviteRow').waitFor();
  const code = await hostClient.page.locator('#invite').textContent();
  await viewerClient.page.fill('#code', code);
  await viewerClient.page.click('#join');
  await hostClient.page.locator('#approval').waitFor();
  assert.equal(await viewerClient.page.locator('#remote').isVisible(), false);
  return code;
}

async function pairLive(hostClient, viewerClient, mode = 'viewOnly') {
  const code = await pairToApproval(hostClient, viewerClient);
  await hostClient.page.click('#' + mode);
  await viewerClient.page.locator('#remote').waitFor();
  await viewerClient.page.waitForFunction(() => document.getElementById('still').width > 100);
  await hostClient.page.evaluate(() => { window.__oldSession = current; });
  await viewerClient.page.evaluate(() => { window.__oldSession = current; });
  return code;
}

async function run() {
  const hub = await startHub();
  let browser;
  const clients = [];
  try {
    browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']
    });
    const host = await makeClient(browser, hub.wsUrl, {host: true});
    const viewer = await makeClient(browser, hub.wsUrl, {host: false});
    clients.push(host, viewer);

    // 1. Adjacent passing flow: live control session, ordered input delivery, hidden backend.
    const firstCode = await pairLive(host, viewer, 'control');
    await host.checkHiddenBackend();
    await viewer.checkHiddenBackend();
    const stageBox = await viewer.page.locator('#stage').boundingBox();
    await viewer.page.mouse.click(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
    await viewer.page.keyboard.press('a');
    await viewer.page.locator('[data-key="13"]').click();
    await host.page.waitForFunction(() => window.audit.includes('k:13') && window.audit.includes('t:a') && window.audit.some(x => x.startsWith('p:') && x.endsWith(':1')));
    console.log('PASS T1 adjacent passing live control session and ordered input');

    // 2a. Deliberate host stop via UI button (#cancel = Stop sharing).
    await host.page.click('#cancel');
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostStopNotice = await host.notice();
    const viewerAfterHostStop = await viewer.notice();
    assert.equal(hostStopNotice.error, false, 'Host local stop should be informational');
    assert.match(hostStopNotice.text, /Sharing stopped.*new invite/i);
    assert.equal(viewerAfterHostStop.error, false, 'Deliberate host stop should not show transport error on viewer');
    assert.match(viewerAfterHostStop.text, /host stopped sharing.*new invite/i);
    // Verify no automatic resume and old invite is rejected.
    const connsAfterHostStop = hub.connections;
    await sleep(400);
    assert.equal(hub.connections, connsAfterHostStop, 'Must not auto-reconnect after host stop');
    await viewer.page.fill('#code', firstCode);
    await viewer.page.click('#join');
    await viewer.checkCleanIdle();
    const reuseNotice = await viewer.notice();
    assert.equal(reuseNotice.error, true);
    assert.match(reuseNotice.text, /not found|expired|already used/i);
    assert.match(reuseNotice.text, /new invite/i);
    console.log('PASS T2a deliberate host UI stop distinguished from transport loss, cleanup and fresh invite enforced');

    // 2b. Deliberate host stop via native bridge ('stop' = Ctrl+Alt+End / red banner).
    await pairLive(host, viewer, 'control');
    const beforeInputLen = await host.page.evaluate(() => window.audit.length);
    await host.page.evaluate(() => window.__nativeEmit('stop'));
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const viewerAfterNativeStop = await viewer.notice();
    assert.equal(viewerAfterNativeStop.error, false);
    assert.match(viewerAfterNativeStop.text, /host stopped sharing.*new invite/i);
    // Post-stop input attempts must have no effect.
    await viewer.page.keyboard.press('b');
    await sleep(100);
    const hostInputAfterStop = await host.page.evaluate(n => window.audit.slice(n).filter(m => /^[skpt]:/.test(m)), beforeInputLen);
    assert.deepEqual(hostInputAfterStop, []);
    console.log('PASS T2b deliberate native host stop (Ctrl+Alt+End/banner) notifies viewer and revokes input');

    // 2c. Deliberate host stop during network blackhole revokes immediately and closes socket via 350ms flush timeout.
    await pairLive(host, viewer, 'control');
    hub.blackhole(true);
    await sleep(50);
    const stopStarted = Date.now();
    await host.page.click('#cancel');
    const immediateRevoked = await host.page.evaluate(() => current === null && window.muislinkActive === false && window.audit.at(-1) === 'stop');
    assert.equal(immediateRevoked, true, 'Host must revoke capture/input immediately even when blackholed');
    await host.checkCleanIdle(true);
    assert(Date.now() - stopStarted < 2500, 'Blackholed deliberate stop must close socket promptly via flushClose timeout');
    await viewer.checkCleanIdle(true);
    const viewerBlackholeStop = await viewer.notice();
    assert.equal(viewerBlackholeStop.error, true);
    assert.match(viewerBlackholeStop.text, /lost unexpectedly.*Ask for a new invite/i);
    console.log('PASS T2c blackholed deliberate host stop revokes immediately and bounds socket close');

    // 3a. Deliberate viewer disconnect via UI button (#end).
    await pairLive(host, viewer, 'viewOnly');
    await viewer.page.click('#end');
    await viewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const viewerDiscNotice = await viewer.notice();
    const hostAfterViewerDisc = await host.notice();
    assert.equal(viewerDiscNotice.error, false);
    assert.match(viewerDiscNotice.text, /Disconnected.*new invite/i);
    assert.equal(hostAfterViewerDisc.error, false, 'Deliberate viewer disconnect should not show transport error on host');
    assert.match(hostAfterViewerDisc.text, /viewer disconnected.*Sharing stopped.*new invite/i);
    console.log('PASS T3a deliberate viewer UI disconnect distinguished on host with immediate revocation');

    // 3b. Deliberate viewer stop via synchronous window.muislinkStop() (Android onStop/Back/save contract).
    await pairLive(host, viewer, 'viewOnly');
    const syncIdle = await viewer.page.evaluate(() => {
      window.muislinkStop();
      return current === null && window.muislinkActive === false;
    });
    assert.equal(syncIdle, true, 'window.muislinkStop() must clear current and muislinkActive synchronously');
    await viewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostAfterMuislinkStop = await host.notice();
    assert.equal(hostAfterMuislinkStop.error, false);
    assert.match(hostAfterMuislinkStop.text, /viewer disconnected.*Sharing stopped/i);
    console.log('PASS T3b synchronous window.muislinkStop() preserves Android idle contract and notifies host');

    // 4a. Host declines request in approval prompt (#cancel = Decline).
    await pairToApproval(host, viewer);
    await host.page.click('#cancel');
    await host.checkCleanIdle();
    await viewer.checkCleanIdle();
    const hostDecline = await host.notice();
    const viewerDecline = await viewer.notice();
    assert.equal(hostDecline.error, false);
    assert.match(hostDecline.text, /declined/i);
    assert.equal(viewerDecline.error, false);
    assert.match(viewerDecline.text, /declined.*new invite/i);
    console.log('PASS T4a host decline in approval prompt');

    // 4b. Host declines in native consent dialog ('denied') and host cancels in consent (#cancel).
    await host.page.evaluate(() => { window.__autoAllow = false; });
    await pairToApproval(host, viewer);
    await host.page.click('#viewOnly');
    await host.page.waitForFunction(() => current?.state === 'consent');
    await host.page.evaluate(() => window.__nativeEmit('denied'));
    await host.checkCleanIdle();
    await viewer.checkCleanIdle();
    assert.equal((await viewer.notice()).error, false);
    assert.match((await viewer.notice()).text, /declined/i);

    await pairToApproval(host, viewer);
    await host.page.click('#viewOnly');
    await host.page.waitForFunction(() => current?.state === 'consent');
    await host.page.click('#cancel');
    await host.checkCleanIdle();
    await viewer.checkCleanIdle();
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const viewerAfterConsentCancel = await viewer.notice();
    assert.equal(viewerAfterConsentCancel.error, false);
    assert.match(viewerAfterConsentCancel.text, /host cancelled.*before sharing.*new invite/i);
    await host.page.evaluate(() => { window.__autoAllow = true; });
    console.log('PASS T4b native consent denial and host consent cancellation');

    // 4c. Viewer cancels while waiting for approval (after byeReady negotiation).
    await pairToApproval(host, viewer);
    await viewer.page.waitForFunction(() => current?.peerBye === true);
    await viewer.page.click('#cancel');
    await viewer.checkCleanIdle();
    await host.checkCleanIdle();
    const hostAfterViewerCancel = await host.notice();
    assert.equal(hostAfterViewerCancel.error, false);
    assert.match(hostAfterViewerCancel.text, /viewer cancelled.*new invite/i);
    console.log('PASS T4c viewer cancel during approval notifies host cleanly');

    // 5a. Unexpected transport loss during live session (abrupt drop without bye).
    await pairLive(host, viewer, 'control');
    const connsBeforeDrop = hub.connections;
    hub.drop();
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostDropNotice = await host.notice();
    const viewerDropNotice = await viewer.notice();
    assert.equal(hostDropNotice.error, true, 'Unexpected transport loss on host must be an error');
    assert.match(hostDropNotice.text, /lost unexpectedly.*Sharing stopped.*Create a new invite/i);
    assert.equal(viewerDropNotice.error, true, 'Unexpected transport loss on viewer must be an error');
    assert.match(viewerDropNotice.text, /lost unexpectedly.*Ask for a new invite/i);
    await sleep(400);
    assert.equal(hub.connections, connsBeforeDrop, 'Must never auto-reconnect after unexpected transport loss');
    console.log('PASS T5a unexpected transport loss during live session distinguished from deliberate peer stop');

    // 5b. Unexpected transport loss while host is waiting for a viewer.
    await host.page.click('#create');
    await host.page.locator('#inviteRow').waitFor();
    hub.drop();
    await host.checkCleanIdle();
    const waitingDropNotice = await host.notice();
    assert.equal(waitingDropNotice.error, true);
    assert.match(waitingDropNotice.text, /while waiting.*no longer valid.*new invite/i);
    console.log('PASS T5b unexpected transport loss while waiting invalidates invite clearly');

    // 5c. Unauthenticated plaintext 'bye' from relay cannot spoof deliberate stop (fails closed).
    await pairLive(host, viewer, 'viewOnly');
    hub.injectRawText(1, {op: 'bye', version: 1, reason: 'stop'});
    await viewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    const spoofedNotice = await viewer.notice();
    assert.equal(spoofedNotice.error, true, 'Unauthenticated plaintext bye must fail closed as auth error');
    assert.match(spoofedNotice.text, /authentication failed/i);
    console.log('PASS T5c unauthenticated plaintext bye rejected and fails closed');

    // 6a. Waiting invitation expiry (5-minute waiting timeout) vs live session time limit.
    await host.page.click('#create');
    await host.page.locator('#inviteRow').waitFor();
    hub.expire();
    await host.checkCleanIdle();
    const inviteExpiryNotice = await host.notice();
    assert.equal(inviteExpiryNotice.error, true);
    assert.match(inviteExpiryNotice.text, /invite expired.*5 minutes.*without a viewer/i);
    assert.match(inviteExpiryNotice.text, /Create a new invite/i);

    await pairLive(host, viewer, 'viewOnly');
    hub.expire();
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostSessionExpiry = await host.notice();
    const viewerSessionExpiry = await viewer.notice();
    assert.equal(hostSessionExpiry.error, true);
    assert.match(hostSessionExpiry.text, /time limit.*Sharing stopped.*Create a new invite/i);
    assert.doesNotMatch(hostSessionExpiry.text, /without a viewer/i);
    assert.equal(viewerSessionExpiry.error, true);
    assert.match(viewerSessionExpiry.text, /time limit.*Ask for a new invite/i);
    console.log('PASS T6a waiting invitation expiry distinguished from active session time limit');

    // 6b. Server capacity rejection.
    hub.setNextCreateError('capacity');
    await host.page.click('#create');
    await host.checkCleanIdle();
    const capNotice = await host.notice();
    assert.equal(capNotice.error, true);
    assert.match(capNotice.text, /busy.*try again/i);
    console.log('PASS T6b server capacity error with recovery guidance');

    // 7a. Host heartbeat timeout (>15s silent blackhole) with adjacent passing check under 15s.
    await pairLive(host, viewer, 'control');
    hub.blackhole(true);
    await sleep(50);
    await host.page.evaluate(() => { window.__clockOffset += 9000; });
    await viewer.page.evaluate(() => { window.__clockOffset += 9000; });
    await sleep(3300);
    assert.equal(await host.page.evaluate(() => current?.state), 'live', 'Host must stay live under 15s silence');
    assert.equal(await viewer.page.evaluate(() => current?.state), 'live', 'Viewer must stay live under 15s silence');
    const connsBeforeHostHb = hub.connections;
    await host.page.evaluate(() => { window.__clockOffset += 7000; });
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostHbNotice = await host.notice();
    assert.equal(hostHbNotice.error, true);
    assert.equal(hostHbNotice.role, 'alert');
    assert.match(hostHbNotice.text, /timed out.*viewer stopped responding.*Sharing stopped.*Create a new invite/i);
    await sleep(400);
    assert.equal(hub.connections, connsBeforeHostHb, 'Must never auto-resume after host heartbeat timeout');
    await host.page.evaluate(() => { window.__clockOffset = 0; });
    await viewer.page.evaluate(() => { window.__clockOffset = 0; });

    // 7b. Viewer heartbeat timeout (>15s silent blackhole) revokes host immediately.
    await pairLive(host, viewer, 'control');
    hub.blackhole(true);
    await sleep(50);
    const connsBeforeViewerHb = hub.connections;
    await viewer.page.evaluate(() => { window.__clockOffset += 16000; });
    await viewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const viewerHbNotice = await viewer.notice();
    assert.equal(viewerHbNotice.error, true);
    assert.equal(viewerHbNotice.role, 'alert');
    assert.match(viewerHbNotice.text, /timed out.*host stopped responding.*Ask for a new invite/i);
    await sleep(400);
    assert.equal(hub.connections, connsBeforeViewerHb, 'Must never auto-resume after viewer heartbeat timeout');
    await host.page.evaluate(() => { window.__clockOffset = 0; });
    await viewer.page.evaluate(() => { window.__clockOffset = 0; });
    console.log('PASS T7 host and viewer heartbeat timeouts distinguished from abrupt close and respect 15s threshold');

    // 8. Overload on host (bufferedAmount > 4 MiB) and viewer (queued > 96).
    await pairLive(host, viewer, 'control');
    await host.page.evaluate(() => {
      Object.defineProperty(current.ws, 'bufferedAmount', {value: 4194305, configurable: true});
      current.send(4, {op: 'alive'});
    });
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostOverload = await host.notice();
    assert.equal(hostOverload.error, true);
    assert.match(hostOverload.text, /overloaded.*Sharing stopped.*Create a new invite/i);

    await pairLive(host, viewer, 'control');
    await viewer.page.evaluate(() => {
      current.queued = 97;
      current.send(4, {op: 'alive'});
    });
    await viewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    const viewerOverload = await viewer.notice();
    assert.equal(viewerOverload.error, true);
    assert.match(viewerOverload.text, /overloaded.*Speed.*Ask for a new invite/i);
    console.log('PASS T8 overload termination and role-specific guidance on host and viewer');

    // 9a. Offline startup (host & viewer) opens zero sockets and never auto-connects when back online.
    await host.ctx.setOffline(true);
    await viewer.ctx.setOffline(true);
    const hostWsBefore = await host.page.evaluate(() => window.__wsOpened);
    const viewerWsBefore = await viewer.page.evaluate(() => window.__wsOpened);
    const hubConnsOffline = hub.connections;
    await host.page.click('#create');
    await viewer.page.fill('#code', '2345-6789-ABCD-EFGH-JKMN');
    await viewer.page.click('#join');
    const hostOfflineNotice = await host.notice();
    const viewerOfflineNotice = await viewer.notice();
    assert.equal(hostOfflineNotice.hidden, false);
    assert.equal(hostOfflineNotice.error, true);
    assert.match(hostOfflineNotice.text, /offline.*Reconnect.*create a new invite/i);
    assert.equal(viewerOfflineNotice.hidden, false);
    assert.equal(viewerOfflineNotice.error, true);
    assert.match(viewerOfflineNotice.text, /offline.*Reconnect.*try again.*valid invite/i);
    assert.equal(await host.page.evaluate(() => window.__wsOpened), hostWsBefore, 'Offline host must not open WebSocket');
    assert.equal(await viewer.page.evaluate(() => window.__wsOpened), viewerWsBefore, 'Offline viewer must not open WebSocket');
    assert.equal(hub.connections, hubConnsOffline, 'Offline startup must not reach hub');
    assert.equal(await host.page.evaluate(() => current === null && window.muislinkActive === false), true);
    assert.equal(await viewer.page.evaluate(() => current === null && window.muislinkActive === false), true);
    // Restore online and verify NO automatic connection starts.
    await host.ctx.setOffline(false);
    await viewer.ctx.setOffline(false);
    await sleep(500);
    assert.equal(hub.connections, hubConnsOffline, 'Coming back online must never auto-start a session');
    // Explicit fresh session succeeds after returning online.
    await pairLive(host, viewer, 'viewOnly');
    await host.page.click('#cancel');
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    console.log('PASS T9a offline startup blocked cleanly with zero sockets and no auto-resume on online');

    // 9b. Online startup failure (e.g. backend unreachable / HTTP 503) distinguished from offline startup.
    host.setAllowConsoleFailure(true);
    hub.setRefuseNext(true);
    await host.page.click('#create');
    await host.checkCleanIdle();
    host.setAllowConsoleFailure(false);
    const refusedNotice = await host.notice();
    assert.equal(refusedNotice.error, true);
    assert.match(refusedNotice.text, /Could not connect.*internet connection.*try again/i);
    assert.doesNotMatch(refusedNotice.text, /appear to be offline/i);
    console.log('PASS T9b online unreachable startup distinguished from offline startup');

    // 9c. Opening timeout (>12s stalled handshake) terminates cleanly and never auto-reconnects.
    hub.setStallNext(true);
    await host.page.click('#create');
    await host.page.waitForFunction(() => current?.state === 'opening' && current.ws?.readyState === WebSocket.OPEN);
    await host.page.evaluate(() => { window.__oldSession = current; window.__clockOffset += 13000; });
    const connsBeforeOpenTimeout = hub.connections;
    await host.checkCleanIdle(true);
    const openTimeoutNotice = await host.notice();
    assert.equal(openTimeoutNotice.error, true);
    assert.equal(openTimeoutNotice.role, 'alert');
    assert.match(openTimeoutNotice.text, /timed out before the session could open.*internet connection.*try again/i);
    await sleep(400);
    assert.equal(hub.connections, connsBeforeOpenTimeout, 'Must never auto-reconnect after opening timeout');
    await host.page.evaluate(() => { window.__clockOffset = 0; });
    console.log('PASS T9c opening timeout (>12s stalled handshake) terminates cleanly without auto-reconnect');

    // 10a. Older-peer compatibility: Older Viewer <-> New Host.
    const oldViewer = await makeClient(browser, hub.wsUrl, {host: false, legacy: true});
    clients.push(oldViewer);
    // Host declines in ask -> older viewer sees declined.
    await pairToApproval(host, oldViewer);
    assert.equal(await host.page.evaluate(() => current?.peerBye), false);
    await host.page.click('#cancel');
    await host.checkCleanIdle();
    await oldViewer.checkCleanIdle();
    assert.match((await oldViewer.notice()).text, /declined/i);
    // Host cancels in consent -> sends deny (not bye) so older viewer does not throw auth error.
    await host.page.evaluate(() => { window.__autoAllow = false; });
    await pairToApproval(host, oldViewer);
    await host.page.click('#viewOnly');
    await host.page.waitForFunction(() => current?.state === 'consent');
    await host.page.click('#cancel');
    await host.checkCleanIdle();
    await oldViewer.checkCleanIdle();
    assert.match((await oldViewer.notice()).text, /declined/i);
    assert.doesNotMatch((await oldViewer.notice()).text, /authentication failed/i);
    await host.page.evaluate(() => { window.__autoAllow = true; });
    // Live session + older viewer disconnects -> new host shows honest Connection closed.
    await pairLive(host, oldViewer, 'control');
    await oldViewer.page.click('#end');
    await oldViewer.checkCleanIdle(true);
    await host.checkCleanIdle(true);
    assert.equal(await host.page.evaluate(() => window.audit.at(-1)), 'stop');
    const hostAfterOldViewer = await host.notice();
    assert.match(hostAfterOldViewer.text, /Connection closed\. Sharing stopped\. Create a new invite/i);
    assert.doesNotMatch(hostAfterOldViewer.text, /unexpectedly/i);
    // Live session + new host stops -> older viewer stops cleanly without auth error.
    await pairLive(host, oldViewer, 'viewOnly');
    await host.page.click('#cancel');
    await host.checkCleanIdle(true);
    await oldViewer.checkCleanIdle(true);
    assert.doesNotMatch((await oldViewer.notice()).text, /authentication failed/i);
    console.log('PASS T10a older viewer <-> new host compatibility (decline, consent cancel, live stop/disconnect)');

    // 10b. Older-peer compatibility: New Viewer <-> Older Host.
    const oldHost = await makeClient(browser, hub.wsUrl, {host: true, legacy: true});
    clients.push(oldHost);
    // New viewer cancels while waiting for older host approval -> must not send bye (no auth error on older host).
    await pairToApproval(oldHost, viewer);
    assert.equal(await viewer.page.evaluate(() => current?.peerBye), false);
    await viewer.page.click('#cancel');
    await viewer.checkCleanIdle();
    await oldHost.checkCleanIdle();
    assert.doesNotMatch((await oldHost.notice()).text, /authentication failed/i);
    // Live session + older host stops -> new viewer sees honest Connection closed.
    await pairLive(oldHost, viewer, 'control');
    await oldHost.page.click('#cancel');
    await oldHost.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    const viewerAfterOldHost = await viewer.notice();
    assert.match(viewerAfterOldHost.text, /Connection closed\. Ask for a new invite/i);
    assert.doesNotMatch(viewerAfterOldHost.text, /unexpectedly/i);
    // Live session + new viewer disconnects -> older host revokes cleanly with no auth error.
    await pairLive(oldHost, viewer, 'control');
    await viewer.page.click('#end');
    await viewer.checkCleanIdle(true);
    await oldHost.checkCleanIdle(true);
    assert.equal(await oldHost.page.evaluate(() => window.audit.at(-1)), 'stop');
    assert.doesNotMatch((await oldHost.notice()).text, /authentication failed/i);
    console.log('PASS T10b new viewer <-> older host compatibility (cancel in ask, live stop/disconnect)');

    // 11. Native display capture failure ('failed') notifies compatible viewer distinctly.
    await pairLive(host, viewer, 'viewOnly');
    await host.page.evaluate(() => window.__nativeEmit('failed'));
    await host.checkCleanIdle(true);
    await viewer.checkCleanIdle(true);
    const hostCapFail = await host.notice();
    const viewerCapFail = await viewer.notice();
    assert.equal(hostCapFail.error, true);
    assert.match(hostCapFail.text, /could not capture this display.*Sharing stopped.*new invite/i);
    assert.equal(viewerCapFail.error, true);
    assert.match(viewerCapFail.text, /host could not capture the display.*new invite/i);
    console.log('PASS T11 native display capture failure gives clear error on both peers');

    // 12. Browser journey: back navigation and reload preserve clean idle state, no auto-reconnect, zero console errors.
    const connsBeforeNav = hub.connections;
    for (const c of [host, viewer]) {
      await c.page.goto(origin + '/return');
      await c.page.goBack();
      await c.page.reload();
      await c.page.locator('#start').waitFor();
      assert.equal(await c.page.evaluate(() => current === null && window.muislinkActive === false), true);
      await c.checkHiddenBackend();
    }
    await sleep(300);
    assert.equal(hub.connections, connsBeforeNav, 'Back/reload must never auto-reconnect');
    const allErrors = clients.flatMap((c, idx) => c.errors.map(e => 'client[' + idx + ']: ' + e));
    assert.deepEqual(allErrors, [], 'Expected zero pageerror or unexpected console errors');
    console.log('PASS T12 back navigation, reload, hidden backend and zero console errors');
  } finally {
    try { await browser?.close(); } finally { await hub.close(); }
  }
}

run().catch(e => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
