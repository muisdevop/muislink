'use strict';
// Synthetic pacing and work counts. No network, real display or input.
// Run node tests/performance.cjs [--baseline] from the repository root.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const baseline=process.argv.includes('--baseline');
const source=baseline?require('node:child_process').execFileSync('git',['show','HEAD:client/media.js'],{encoding:'utf8'}):fs.readFileSync('client/media.js','utf8');
let now=10000,draw=0,sent=0,decode=0,closed=0,fps,hold;
const ids=[];
const canvas={width:1,height:1,getContext:()=>({drawImage(image){draw++;ids.push(image.id)}}),captureStream(n){fps=n;return {getVideoTracks:()=>[{}],getTracks:()=>[]}}};
const Route=vm.runInNewContext(source+';MediaRoute',{
 document:{getElementById:()=>canvas},Date:{now:()=>now},performance:{now:()=>now},setInterval(){},clearInterval(){},Blob,
 RTCPeerConnection:class {createDataChannel(){return {}} addTrack(){} close(){}},
 createImageBitmap:async blob=>{decode++;const id=hold?(await blob.arrayBuffer()).byteLength:0;if(hold)await hold;return {id,width:1600,height:900,close(){closed++}}}
});
const owner={host:true,ws:{bufferedAmount:0},queued:0,send(k){if(k===2)sent++},route(){}};
(async()=>{
 console.log(process.version,process.platform,process.arch,baseline?'HEAD':'working tree');
 for(let run=0;run<3;run++){
  draw=sent=decode=0;const r=new Route(owner,[],true),data=new Uint8Array(100000);
  const start=performance.now();for(let i=0;i<600;i++){now+=34;await r.frame(data)}
  console.log({run,draw,sent,decode,ms:+(performance.now()-start).toFixed(2)});r.close();
  if(!baseline){assert.equal(draw,0);assert.equal(decode,0);assert.ok(sent>200&&sent<=400)}
 }
 const rtc=new Route(owner,[],false);rtc.create(1);rtc.setRoute(true);console.log('Canvas FPS requested (fallback mock)',fps);
 const jitter=[13,6,15,7,12,5,14,8];let jSent=0,jBase=now+1000;
 const jOwner={host:true,ws:{bufferedAmount:0},queued:0,send(k){if(k===2)jSent++},route(){}};
 const jr=new Route(jOwner,[],true);for(let i=0;i<100;i++){now=jBase+i*50+jitter[i%jitter.length];await jr.frame(new Uint8Array(32000));}
 jr.close();console.log('Jittered relay admitted (of 100)',jSent);
 if(baseline){rtc.close();return}
 assert.equal(jSent,100);
 assert.equal(fps,30);assert.ok(rtc.captureDelay()>=33&&rtc.captureDelay()<=34);rtc.close();
 let pushFps=null,pushCount=0;const origCaptureStream=canvas.captureStream;
 canvas.captureStream=n=>{pushFps=n;const t={requestFrame(){pushCount++},stop(){}};return {getVideoTracks:()=>[t],getTracks:()=>[t]}};
 const rtcPush=new Route(owner,[],false);rtcPush.create(1);rtcPush.setRoute(true);
 await rtcPush.frame(new Uint8Array(100));await rtcPush.frame(new Uint8Array(100));
 assert.equal(pushFps,0);assert.equal(pushCount,3);assert.equal(decode,2);assert.equal(closed,2);rtcPush.close();canvas.captureStream=origCaptureStream;decode=closed=0;
 canvas.width=300;canvas.height=150;
 const prime=new Route(owner,[],false);assert.equal(canvas.width,1);
 await prime.frame(new Uint8Array(100));await prime.frame(new Uint8Array(100));
 assert.equal(canvas.width,1600);assert.equal(decode,1);prime.close();decode=closed=0;
 const r=new Route(owner,[],true),data=new Uint8Array(100000),initial=r.captureDelay(),before=sent;
 owner.ws.bufferedAmount=500000;
 for(let i=0;i<20;i++){now+=300;await r.frame(data)}
 assert.equal(sent,before);assert.ok(r.captureDelay()>initial&&r.captureDelay()<=500);
 owner.ws.bufferedAmount=0;owner.queued=3;now+=500;await r.frame(data);assert.equal(sent,before);owner.queued=0;
 for(let i=0;i<50;i++){now+=r.captureDelay();await r.frame(data)}
 assert.equal(r.captureDelay(),initial);assert.ok(sent>before);r.close();
 ids.length=0;let release;hold=new Promise(resolve=>release=resolve);
 const viewer=new Route({...owner,host:false},[],true);const first=viewer.frame(new Uint8Array(1));
 for(let i=2;i<=100;i++)viewer.frame(new Uint8Array(i));
 release();await first;assert.deepEqual(ids,[100]);assert.equal(decode,2);
 hold=new Promise(resolve=>release=resolve);const pending=viewer.frame(new Uint8Array(101));viewer.frame(new Uint8Array(102));viewer.close();release();await pending;
 assert.equal(ids.at(-1),100);assert.equal(decode,3);assert.equal(closed,decode);
 console.log('PASS relay pressure, recovery, latest pending frame, close and bitmap disposal');
})().catch(e=>{console.error(e.message);process.exitCode=1});
