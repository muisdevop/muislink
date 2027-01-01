'use strict';
// node --test tests/media-performance.cjs — simulated time, no display or network.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('client/media.js','utf8');
function fixture(host=true,relay=true){
  let now=0,closed=0,release,timers=0;
  const drawn=[],sent=[],gate=new Promise(resolve=>release=resolve);
  const canvas={width:1,height:1,getContext:()=>({drawImage(image){drawn.push(image.id)}})};
  const Route=vm.runInNewContext(source+';MediaRoute',{
    document:{getElementById:()=>canvas},performance:{now:()=>now},Date:{now:()=>now},Blob,
    setInterval(){timers++},clearInterval(){timers--},
    async createImageBitmap(blob){await gate;return {id:blob.size,width:100,height:50,close(){closed++}}}
  });
  const owner={host,state:'live',queued:0,ws:{bufferedAmount:0},route(){},send(k,m){sent.push([k,m])}};
  const route=new Route(owner,[],relay);
  return {route,owner,sent,drawn,release,advance(ms){now+=ms},finish(count=0){route.close();assert.equal(timers,0);assert.equal(closed,count)}};
}
test('three repeated relay recoveries after saturation',async()=>{
  const times=[];
  for(let repeat=0;repeat<3;repeat++){
    const f=fixture(),r=f.route,data=new Uint8Array(64000),floor=r.captureDelay();
    f.owner.ws.bufferedAmount=500000;
    for(let i=0;i<10;i++){f.advance(r.captureDelay());await r.frame(data)}
    assert.equal(f.sent.filter(([k])=>k===2).length,0);
    f.owner.ws.bufferedAmount=0;
    let elapsed=0;
    while(r.captureDelay()>floor&&elapsed<15000){const delay=r.captureDelay();elapsed+=delay;f.advance(delay);await r.frame(data)}
    assert.equal(r.captureDelay(),floor);times.push(elapsed);f.finish();
  }
  console.log('Simulated ms to restore relay cadence',times);
  assert.ok(times.every(t=>t<=2000));
});
test('a superseded decode is discarded before painting',async()=>{
  const f=fixture(false),first=f.route.frame(new Uint8Array(1));
  for(let i=2;i<=100;i++)await f.route.frame(new Uint8Array(i));
  f.release();await first;f.finish(2);assert.deepEqual(f.drawn,[100]);
});
test('relay decode cannot cross direct video and fallback',async()=>{
  const f=fixture(false,false),first=f.route.frame(new Uint8Array(1));
  f.route.setRoute(true);f.route.setRoute(false);await f.route.frame(new Uint8Array(2));
  f.release();await first;f.finish(2);assert.deepEqual(f.drawn,[2]);
});
test('forced relay negotiates presets only during live sessions',async()=>{
  const h=fixture(),v=fixture(false);
  const forward=async(a,b)=>{const [kind,m]=a.sent.shift();assert.equal(kind,1);await b.route.signal(m)};
  await h.route.signal({op:'quality',version:1,name:'speed'});assert.equal(h.route.captureDelay(),50);
  v.owner.state='paired';assert.equal(v.route.setPreset('speed'),false);assert.equal(v.sent.length,0);
  v.owner.state='live';v.route.setPreset('balanced');v.route.setPreset('speed');assert.equal(v.sent.length,1);
  await forward(v,h);await forward(h,v);await forward(v,h);assert.equal(h.route.captureDelay(),34);
  for(const [name,ms] of [['detail',80],['balanced',50]]){
    v.route.setPreset(name);await forward(v,h);assert.equal(h.route.captureDelay(),ms);
  }
  await h.route.signal({op:'quality',version:1,name:'invalid'});assert.equal(h.route.preset,'balanced');
  h.finish();v.finish();assert.equal(v.route.setPreset('speed'),false);
});
test('a single frame paints and its bitmap closes',async()=>{
  const f=fixture(false);f.release();await f.route.frame(new Uint8Array(1));f.finish(1);assert.deepEqual(f.drawn,[1]);
});
test('relay pacer admits jittered captures without dropping frames',async()=>{
  const jitter=[13,6,15,7,12,5,14,8];
  for(const [preset,period] of [['balanced',50],['speed',34]]){
    let now=0,timers=0;
    const sent=[],canvas={width:1,height:1,getContext:()=>({drawImage(){}})};
    const Route=vm.runInNewContext(source+';MediaRoute',{
      document:{getElementById:()=>canvas},performance:{now:()=>now},Date:{now:()=>now},Blob,
      setInterval(){timers++},clearInterval(){timers--},
      async createImageBitmap(){return {width:100,height:50,close(){}}}
    });
    const owner={host:true,state:'live',queued:0,ws:{bufferedAmount:0},route(){},send(k,m){sent.push([k,m])}};
    const r=new Route(owner,[],true);
    if(preset!=='balanced')r.setPreset(preset);
    const data=new Uint8Array(16000);
    for(let i=0;i<24;i++){
      now=i*period+jitter[i%jitter.length];
      await r.frame(data);
    }
    assert.equal(sent.filter(([k])=>k===2).length,24,`${preset} dropped jittered captures`);
    r.close();assert.equal(timers,0);
  }
});
test('relay pacer caps long-term rate and blocks idle burst floods',async()=>{
  const f=fixture(),r=f.route,data=new Uint8Array(16000);
  await r.frame(data);
  f.advance(5000);
  const before=f.sent.filter(([k])=>k===2).length;
  for(let i=0;i<10;i++){f.advance(5);await r.frame(data);}
  const burstSent=f.sent.filter(([k])=>k===2).length-before;
  assert.ok(burstSent>=1&&burstSent<=2,`unexpected idle burst admission: ${burstSent}`);
  const startCount=f.sent.filter(([k])=>k===2).length;
  for(let i=0;i<200;i++){f.advance(10);await r.frame(data);}
  const floodSent=f.sent.filter(([k])=>k===2).length-startCount;
  assert.ok(floodSent>=38&&floodSent<=41,`expected ~40 frames in 2000ms at 50ms cadence, got ${floodSent}`);
  f.finish();
});
test('WebRTC prefers captureStream(0) + requestFrame with captureStream(30) fallback and low-latency receiver hints',async()=>{
  const runCase=async(withRequestFrame)=>{
    let now=0,timers=0,closed=0,stopped=0,reqCalls=0,lastStream=null;
    const streamRates=[];
    let lastPc=null;
    const canvas={
      width:1,height:1,
      getContext:()=>({drawImage(){}}),
      captureStream(rate){
        streamRates.push(rate);
        const track={kind:'video',contentHint:'',stop(){stopped++}};
        if(withRequestFrame)track.requestFrame=()=>{reqCalls++};
        lastStream={getVideoTracks:()=>[track],getTracks:()=>[track]};
        return lastStream;
      }
    };
    class FakePC{
      constructor(){lastPc=this;this.tracks=[];}
      addTrack(t){this.tracks.push(t);}
      close(){}
    }
    const video={hidden:true,srcObject:null,play:async()=>{}};
    const Route=vm.runInNewContext(source+';MediaRoute',{
      document:{getElementById:id=>id==='video'?video:canvas},performance:{now:()=>now},Date:{now:()=>now},Blob,
      RTCPeerConnection:FakePC,MediaStream:class{constructor(t){this.t=t}},
      setInterval(){timers++},clearInterval(){timers--},
      async createImageBitmap(){return {width:320,height:180,close(){closed++}}}
    });
    const owner={host:true,state:'live',queued:0,ws:{bufferedAmount:0},route(){},send(){}};
    const h=new Route(owner,[],false);
    h.create(1);h.setRoute(true);
    await h.frame(new Uint8Array(100));
    await h.frame(new Uint8Array(100));
    h.close();
    assert.equal(timers,0);
    assert.equal(closed,2);
    assert.equal(stopped,streamRates.length);
    return {streamRates,reqCalls,added:lastPc.tracks.length};
  };
  const manual=await runCase(true);
  assert.deepEqual(manual.streamRates,[0]);
  assert.equal(manual.reqCalls,3);
  assert.equal(manual.added,1);
  const fallback=await runCase(false);
  assert.deepEqual(fallback.streamRates,[0,30]);
  assert.equal(fallback.reqCalls,0);
  assert.equal(fallback.added,1);
  // Viewer receiver hints: applied when supported, ignored safely when absent.
  let timers=0,viewerPc=null;
  const video={hidden:true,srcObject:null,play:async()=>{}},canvas={hidden:false,width:1,height:1,getContext:()=>({drawImage(){}})};
  const Route=vm.runInNewContext(source+';MediaRoute',{
    document:{getElementById:id=>id==='video'?video:canvas},performance:{now:()=>0},Date:{now:()=>0},Blob,
    RTCPeerConnection:class{constructor(){viewerPc=this}close(){}},MediaStream:class{constructor(t){this.t=t}},
    setInterval(){timers++},clearInterval(){timers--}
  });
  const v=new Route({host:false,state:'live',queued:0,ws:{bufferedAmount:0},route(){},send(){}},[],false);
  v.create(1);
  const rx={jitterBufferTarget:120,playoutDelayHint:0.25};
  viewerPc.ontrack({track:{kind:'video'},receiver:rx});
  assert.equal(rx.jitterBufferTarget,0);
  assert.equal(rx.playoutDelayHint,0);
  viewerPc.ontrack({track:{kind:'video'},receiver:{}});
  v.close();assert.equal(timers,0);
});
function createTimerHarness({coarse,relayOnly=true}){
  let now=0,nextId=1,timeoutCalls=0;
  const intervals=new Set(),timeouts=new Map(),sent=[];
  const canvas={width:1,height:1,getContext:()=>({drawImage(){}})};
  const schedule=(fn,ms=0)=>{
    timeoutCalls++;
    const id=nextId++;
    const d=Math.max(0,Number(ms)||0);
    const at=coarse&&d>=32?Math.ceil((now+d)/15.625)*15.625:now+d;
    timeouts.set(id,{at,fn});
    return id;
  };
  const Route=vm.runInNewContext(source+';MediaRoute',{
    document:{getElementById:()=>canvas},performance:{now:()=>now},Date:{now:()=>now},Blob,
    setInterval(){const id=nextId++;intervals.add(id);return id;},clearInterval(id){intervals.delete(id);},
    setTimeout:schedule,clearTimeout(id){timeouts.delete(id);},
    async createImageBitmap(){return {width:100,height:50,close(){}};}
  });
  const owner={host:true,state:'live',queued:0,ws:{bufferedAmount:0},captureStarted:0,route(){},send(k,m){sent.push([k,m]);}};
  const route=new Route(owner,[],relayOnly);
  async function drainUntil(done){
    for(let step=0;step<500&&!done();step++){
      await new Promise(resolve=>setImmediate(resolve));
      if(done())break;
      assert.ok(timeouts.size>0,'stalled waiting for timer');
      let bestId=null,best=null;
      for(const [id,t] of timeouts){if(!best||t.at<best.at){best=t;bestId=id;}}
      timeouts.delete(bestId);now=Math.max(now,best.at);best.fn();
    }
    assert.ok(done(),'timer harness did not settle');
  }
  return {
    route,owner,sent,timeouts,schedule,drainUntil,
    get now(){return now;},advance(ms){now+=ms;},
    get intervals(){return intervals.size;},get timeoutCalls(){return timeoutCalls;}
  };
}
test('relay host scheduling prevents coarse-timer cadence drift',async()=>{
  for(const [label,profile] of [['steady',[4,4,4,4]],['jittered',[13,6,15,7,12,5,14,8]]]){
    const h=createTimerHarness({coarse:true}),data=new Uint8Array(16000),starts=[];
    for(let i=0;i<24;i++){
      h.owner.captureStarted=h.now;starts.push(h.now);
      h.advance(profile[i%profile.length]);
      let settled=false;const p=h.route.frame(data).then(()=>{settled=true;});
      await h.drainUntil(()=>settled);await p;
      if(i+1<24){
        const wait=Math.max(0,h.route.captureDelay()-(h.now-h.owner.captureStarted));
        let ready=false;h.schedule(()=>{ready=true;},wait);
        await h.drainUntil(()=>ready);
      }
    }
    h.route.close();
    assert.equal(h.intervals,0);assert.equal(h.timeouts.size,0);
    assert.equal(h.sent.filter(([k])=>k===2).length,24,`${label} dropped relay frames`);
    const steady=[];for(let i=3;i<starts.length;i++)steady.push(starts[i]-starts[i-1]);
    const avg=steady.reduce((a,b)=>a+b,0)/steady.length,max=Math.max(...steady);
    assert.ok(avg<=51,`${label} expected avg interval <=51ms, got ${avg.toFixed(2)}ms`);
    assert.ok(max<=52,`${label} expected max interval <=52ms, got ${max.toFixed(2)}ms`);
  }
});
test('relay host scheduling stays single-timer on fine timers and preserves backoff',async()=>{
  const h=createTimerHarness({coarse:false}),data=new Uint8Array(16000),starts=[];
  const profile=[13,6,15,7,12,5,14,8];
  for(let i=0;i<24;i++){
    h.owner.captureStarted=h.now;starts.push(h.now);
    h.advance(profile[i%profile.length]);
    await h.route.frame(data);
    assert.equal(h.timeouts.size,0,'fine timer must not leave internal pace timers');
    if(i+1<24){
      const wait=Math.max(0,h.route.captureDelay()-(h.now-h.owner.captureStarted));
      let ready=false;h.schedule(()=>{ready=true;},wait);
      await h.drainUntil(()=>ready);
    }
  }
  assert.equal(h.timeoutCalls,23,'fine timer should not split waits');
  const intervals=[];for(let i=1;i<starts.length;i++)intervals.push(starts[i]-starts[i-1]);
  assert.ok(Math.max(...intervals)<=50.5);
  // Congestion backoff still increases captureDelay and does not split waits.
  h.owner.ws.bufferedAmount=500000;
  h.owner.captureStarted=h.now;h.advance(10);
  await h.route.frame(data);
  assert.equal(h.route.captureDelay(),75);
  assert.equal(h.timeouts.size,0);
  h.route.close();assert.equal(h.intervals,0);assert.equal(h.timeouts.size,0);
});
test('relay host pace timer cleans up on route upgrade and close',async()=>{
  const data=new Uint8Array(16000);
  for(const action of ['upgrade','close']){
    const h=createTimerHarness({coarse:true,relayOnly:true});
    // Frame 0 triggers a coarse-timer wait (>=32ms) so Frame 1 observes overshoot.
    h.owner.captureStarted=h.now;h.advance(4);
    await h.route.frame(data);
    const wait0=Math.max(0,h.route.captureDelay()-(h.now-h.owner.captureStarted));
    let ready=false;h.schedule(()=>{ready=true;},wait0);
    await h.drainUntil(()=>ready);
    // Frame 1 starts late (62.5ms), detects coarse timer, and enters mid-wait pacing.
    h.owner.captureStarted=h.now;h.advance(4);
    const pending=h.route.frame(data);
    assert.equal(h.timeouts.size,1,`${action}: expected active pace timer`);
    if(action==='upgrade')h.route.setRoute(true);
    else h.route.close();
    await pending;
    assert.equal(h.timeouts.size,0,`${action}: pace timer leaked`);
    h.route.close();assert.equal(h.intervals,0);assert.equal(h.timeouts.size,0);
  }
});
