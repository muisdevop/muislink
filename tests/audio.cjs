'use strict';
// Deterministic fake WebView and Web Audio sink. No device access or sound output.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(require.resolve('../client/audio.js'),'utf8');
function fixture(host,control=false){
  const sent=[],posted=[],nodes=[],listeners={},sources=[];
  let now=0,tick,opened=0,closed=0;
  const bridge={postMessage:m=>posted.push(m),addEventListener:(k,f)=>listeners[k]=f,removeEventListener:k=>delete listeners[k]};
  const document={hidden:false,createElement:()=>({dataset:{},remove(){this.removed=true;}}),getElementById:()=>({append:(...items)=>nodes.push(...items)}),addEventListener:(k,f)=>listeners[k]=f,removeEventListener:k=>delete listeners[k]};
  class Sink{
    constructor(){opened++;this.state='running';this.currentTime=0;}
    async resume(){} async close(){closed++;}
    createBuffer(ch,n,hz){assert.deepEqual([ch,n,hz],[1,640,16000]);const data=new Float32Array(n);return {getChannelData:()=>data};}
    createBufferSource(){const src={connect(){},disconnect(){},start(t){this.time=t;},stop(){this.stopped=true;}};sources.push(src);return src;}
  }
  const window={AudioContext:Sink,chrome:host?{webview:bridge}:undefined};
  vm.runInNewContext(code,{window,document,atob,performance:{now:()=>now},setInterval:f=>{tick=f;return 1;},clearInterval:()=>tick=null});
  const s={state:'live',host,control,media:{dead:false},queued:0,ws:{bufferedAmount:0},send(k,m){assert.equal(k,1);sent.push(m);}};
  const api=window.MUISLinkAudio;api.start(s);
  return {api,s,sent,posted,nodes,sources,listeners,document,opened:()=>opened,closed:()=>closed,step(ms=40){now+=ms;tick?.();},native(data){listeners.message?.({data});},receive(action,id=1,extra={}){assert.equal(api.receive(s,{op:'audio',version:1,action,id,...extra}),true);},click(trusted=true){nodes[0].onclick({isTrusted:trusted});}};
}
for(const host of [true,false]){
  const f=fixture(host,true);assert.equal(f.nodes.length,0);assert.equal(f.sent.length,0);f.api.stop();
}
const h=fixture(true),v=fixture(false);
assert.equal(v.nodes[0].hidden,true);assert.equal(v.opened(),0);assert.equal(h.posted.length,0);
v.receive('allow');v.receive('frame');assert.equal(v.opened(),0);
h.native('audio:ready:7');assert.equal(h.sent.at(-1).action,'hello');
h.receive('hello',0);v.receive('hello',0);v.click(false);assert.equal(v.opened(),0);
v.click();assert.equal(v.opened(),1);assert.equal(v.sent.at(-1).action,'request');
h.receive('request');assert.equal(h.posted.length,0);h.click(false);assert.equal(h.posted.length,0);
h.click();assert.deepEqual(h.posted,['audio:7:1:ask']);h.step();assert.equal(h.posted.length,1);
h.native('audio:6:1:on');assert.equal(h.sent.length,1);h.native('audio:7:1:on');assert.equal(h.sent.at(-1).action,'allow');
const pcm=Buffer.from(Array.from({length:640},(_,i)=>128+Math.round(32*Math.sin(i*Math.PI/20)))).toString('base64');
v.receive('frame',1,{n:1,pcm});assert.equal(v.sources.length,0);v.receive('allow');
h.step();assert.equal(h.posted.at(-1),'audio:7:1:pull');h.s.queued=1;h.native('audio:7:1:data:'+pcm);
h.s.queued=0;h.s.ws.bufferedAmount=65536;h.step();h.native('audio:7:1:data:'+pcm);assert.equal(h.sent.some(m=>m.action==='frame'),false);
h.s.ws.bufferedAmount=0;h.step();h.native('audio:7:1:data:'+pcm);const frame=h.sent.at(-1);assert.equal(frame.action,'frame');assert.equal(frame.pcm,pcm);
v.receive('frame',1,{n:1,pcm:'invalid'});assert.equal(v.sources.length,0);v.receive('frame',1,frame);v.receive('frame',1,frame);assert.equal(v.sources.length,1);
assert.equal(v.sources[0].buffer.getChannelData(0)[10],.25);
for(let n=2;n<100;n++)v.receive('frame',1,{n,pcm});assert.ok(v.sources.length<=5);
h.native('audio:7:1:off');assert.equal(h.sent.at(-1).action,'stop');v.receive('stop');assert.ok(v.sources.every(x=>x.stopped));assert.equal(v.closed(),1);
const before=h.sent.length;h.native('audio:7:1:data:'+pcm);assert.equal(h.sent.length,before);
v.click();v.step(30001);assert.equal(v.closed(),2);assert.equal(v.sent.at(-1).action,'stop');
h.receive('request',2);h.click();h.native('audio:7:2:on');h.step(4001);assert.equal(h.posted.at(-1),'audio:7:2:off');
h.receive('request',3);h.click();h.native('audio:7:3:on');h.api.stop();assert.equal(h.posted.at(-1),'audio:7:3:off');
v.api.stop();for(const f of [h,v]){assert.ok(f.nodes.every(n=>n.removed));assert.deepEqual(Object.keys(f.listeners),[]);}
const native=fs.readFileSync(require.resolve('../desktop/audio.h'),'utf8');
assert.match(native,/GetDefaultAudioEndpoint\(eRender,eMultimedia/);assert.match(native,/AUDCLNT_STREAMFLAGS_LOOPBACK/);assert.doesNotMatch(native,/\beCapture\b/);
assert.match(native,/#ifdef MUISLINK_TEST[\s\S]*std::sin[\s\S]*#else[\s\S]*GetDefaultAudioEndpoint/);
console.log('PASS audio negotiation, trusted actions, synthetic PCM, pressure, revoke, timeout and cleanup');
