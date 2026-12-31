'use strict';
// node tests/recording.cjs — two isolated synthetic endpoints, no devices or network.
const vm=require('node:vm'),assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../client/recording.js'),'utf8');
function endpoint(host,options={}){
  const timers=new Map(),sent=[],draws=[],tracks=[],recorders=[],urls=new Set();
  let now=0,panel;
  class Recorder {
    static isTypeSupported(){return !options.unsupported;}
    constructor(stream,opts){assert.equal(opts.mimeType,'video/webm;codecs=vp8');recorders.push(this);}
    start(ms){assert.equal(ms,500);this.state='recording';}
    stop(){this.state='inactive';}
  }
  const document={hidden:false,body:{prepend(p){assert.ok(host);panel=p;}},getElementById(id){assert.equal(id,'pointerBar');return {before(p){assert.ok(!host);panel=p;}};},addEventListener(){},removeEventListener(){},
    createElement(){return {isConnected:true,dataset:{},append(...children){this.children=children;},remove(){this.isConnected=false;},
      setAttribute(){},removeAttribute(){},pause(){},load(){},getContext:()=>({fillRect(){},drawImage(src){draws.push(src);}}),
      captureStream(){const t={kind:'video',stop(){this.stopped=true;}};tracks.push(t);return {getTracks:()=>[t]};}};}};
  const ctx={chrome:options.mobile?null:{webview:{}},MediaRecorder:Recorder,document,Blob,performance:{now:()=>now},
    URL:{createObjectURL(blob){assert.ok(blob.size);urls.add('blob:test');return 'blob:test';},revokeObjectURL(url){urls.delete(url);}},
    setInterval(fn,ms){timers.set(fn,ms);return fn;},clearInterval(fn){timers.delete(fn);},addEventListener(){},removeEventListener(){}};
  ctx.window=ctx;vm.runInNewContext(source,ctx);
  const api=ctx.MUISLinkRecording,media={canvas:{width:320,height:240},video:{videoWidth:640,videoHeight:360,readyState:4},lastPaint:0};
  const s={host,media,state:'live',control:!!options.control,send(k,m){assert.equal(k,1);assert.equal(m.op,'recording');sent.push(m);}};
  api.start(s);api.start(s);
  const [label,cancel,primary,preview]=panel.children;
  return {s,api,panel,label,cancel,primary,preview,media,draws,tracks,recorders,urls,sent,
    receive:m=>api.receive(s,m),click(){assert.ok(!primary.hidden);primary.onclick({isTrusted:true});},
    tick(ms){now+=ms;for(const fn of [...timers.keys()])if(timers.has(fn))fn();},
    close(){api.stop();assert.equal(timers.size,0);assert.ok(tracks.every(t=>t.stopped));assert.equal(urls.size,0);assert.ok(!panel.isConnected);}};
}
for(const opt of [{mobile:true},{control:true},{unsupported:true}]){
  const x=endpoint(false,opt);assert.equal(x.sent.length,0);assert.match(x.label.textContent,/unavailable/);x.close();
}
const h=endpoint(true),v=endpoint(false);
function relay(a,b,action){const m=a.sent.shift();assert.equal(m?.action,action);b.receive(m);return m;}
const request=()=>{v.click();return relay(v,h,'request');};
function begin(){request();h.click();relay(h,v,'allow');assert.equal(h.panel.dataset.active,'true');assert.equal(v.panel.dataset.active,'true');return v.recorders.at(-1);}
assert.equal(v.receive({op:'route'}),false);
const early={op:'recording',version:1,action:'request',id:1};h.receive(early);assert.ok(h.panel.hidden);
v.receive({...early,action:'hello',version:2,id:0});assert.ok(v.primary.hidden);
relay(v,h,'hello');relay(h,v,'hello');
v.primary.onclick({isTrusted:false});assert.equal(v.sent.length,0);
const first=request();h.receive(first);h.primary.onclick({isTrusted:false});assert.equal(h.sent.length,0);
h.cancel.onclick();relay(h,v,'stop');h.receive(first);assert.ok(h.panel.hidden);
request();v.cancel.onclick();relay(v,h,'stop');v.receive({...early,action:'allow',id:2});assert.equal(v.tracks.length,0);
const r=begin();assert.equal(v.draws.at(-1),v.media.canvas);
v.media.rtcLive=true;v.tick(100);relay(v,h,'ping');relay(h,v,'pong');assert.equal(v.draws.at(-1),v.media.video);
v.media.rtcLive=false;v.tick(100);assert.equal(v.draws.at(-1),v.media.canvas);
h.cancel.onclick();relay(h,v,'stop');assert.ok(v.tracks[0].stopped);assert.equal(r.state,'inactive');
const big=begin();big.ondataavailable({data:{size:10485761}});relay(v,h,'stop');assert.equal(v.urls.size,0);
const clip=begin();v.cancel.onclick();relay(v,h,'stop');clip.ondataavailable({data:new Blob(['fixture'])});clip.onstop();assert.equal(v.urls.size,1);assert.ok(!v.preview.hidden);
v.cancel.onclick();assert.equal(v.urls.size,0);
begin();v.tick(4001);relay(v,h,'stop');assert.match(v.label.textContent,/timed out/);
request();h.tick(30001);relay(h,v,'stop');assert.equal(h.panel.dataset.active,'false');
begin();v.s.control=true;v.tick(100);v.close();h.close();
console.log('Recording consent, routes, limits, preview and cleanup passed');
