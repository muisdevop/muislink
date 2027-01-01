'use strict';
// WebRTC negotiates in parallel with an immediately available encrypted JPEG path.
class MediaRoute {
  constructor(owner,ice,relayOnly) {
    this.owner=owner;this.host=owner.host;this.ice=ice;this.relayOnly=relayOnly;
    this.pc=null;this.dead=false;this.rtcLive=false;this.lastVideo=0;this.lastProbe=0;
    this.canvas=document.getElementById(this.host?'source':'still');
    if(this.host)this.canvas.width=this.canvas.height=1;
    this.ctx=this.canvas.getContext('2d',{alpha:false});this.video=document.getElementById('video');
    this.lastFrame=-Infinity;this.relayClock=-Infinity;this.relayMs=50;this.pending=null;
    this.captureDue=-Infinity;this.lastCapStart=-Infinity;this.lastCapDelay=50;
    this.lastWait=0;this.lastTarget=-Infinity;this.coarseTimer=false;
    this.paceTimer=null;this.paceResolve=null;this.paceSeq=0;
    this.stream=null;this.track=null;this.manualPush=false;
    this.preset='balanced';this.floorMs=50;this.routeGeneration=0;
    this.lastPaint=null;this.skipped=false;
    this.busy=false;this.nextTry=0;this.serial=0;this.epoch=0;
    this.timer=setInterval(()=>this.monitor(),500);
  }
  setRoute(on) {
    if(this.dead||this.rtcLive===on)return;
    this.rtcLive=on;this.owner.route(on?'WebRTC':'Relay');
    if(!this.host){this.routeGeneration++;this.pending=null;this.skipped=false;}
    else{
      this.resetCapture();
      if(!on){this.lastFrame=-Infinity;this.relayClock=-Infinity;this.relayMs=this.floorMs;}
    }
    if(!this.host){this.video.hidden=!on;this.canvas.hidden=on;this.owner.send(1,{op:'route',on});}
  }
  monitor(){
    const now=Date.now();
    if(this.dead)return;
    if(!this.host && this.rtcLive && now-this.lastVideo>2300)this.setRoute(false);
    if(this.host && this.rtcLive && now-this.lastProbe>4000)this.setRoute(false);
    if(this.host && this.canvas.width>1 && !this.relayOnly && !this.rtcLive && now>=this.nextTry){
      this.nextTry=now+15000;
      this.offer().catch(()=>this.reset());
    }
  }
  setPreset(name){
    if(this.dead||this.owner.state!=='live'||!['speed','balanced','detail'].includes(name))return false;
    const changed=this.preset!==name;
    this.preset=name;
    if(!this.host){
      if(!this.asked){this.asked=true;this.owner.send(1,{op:'qualityQuery',version:1});}
      else if(changed&&this.supported)this.owner.send(1,{op:'quality',version:1,name});
    }else{
      const previous=this.floorMs;
      this.floorMs=name==='speed'?34:name==='detail'?80:50;
      this.relayMs=this.relayMs===previous?this.floorMs:Math.max(this.floorMs,this.relayMs);
      if(changed)this.resetCapture();
      const track=this.track||this.stream?.getVideoTracks()[0];
      if(track)track.contentHint=name==='speed'?'motion':'detail';
    }
    return true;
  }
  cancelPace(){
    this.paceSeq++;
    if(this.paceTimer!==null){clearTimeout(this.paceTimer);this.paceTimer=null;}
    if(this.paceResolve){const r=this.paceResolve;this.paceResolve=null;r();}
  }
  resetCapture(){
    this.cancelPace();
    this.captureDue=-Infinity;this.lastCapStart=-Infinity;this.lastTarget=-Infinity;this.lastWait=0;
  }
  planCapture(){
    const p=this.relayMs,st=this.owner?.captureStarted;
    if(!this.host||this.rtcLive||!Number.isFinite(st))return null;
    if(st===this.lastCapStart)return Number.isFinite(this.captureDue)?this.captureDue:null;
    this.lastCapStart=st;
    if(Number.isFinite(this.lastTarget)&&this.lastWait>=32){
      const late=st-this.lastTarget;
      if(late>=4&&late<=25)this.coarseTimer=true;
    }
    if(p>this.floorMs){
      this.captureDue=-Infinity;this.lastTarget=-Infinity;this.lastWait=0;this.lastCapDelay=p;
      return null;
    }
    // Keep relay captures locked to the target cadence grid so timer overshoot
    // cannot compound into lower FPS, while staying inside GCRA admission bounds.
    let next=this.captureDue+p;
    if(!Number.isFinite(this.captureDue)||st>=next||st<this.captureDue-p)next=st+p;
    if(Number.isFinite(this.relayClock)){
      const safe=Math.min(st+p,this.relayClock+p-Math.min(25,Math.floor(this.floorMs*0.5)));
      if(next<safe)next=safe;
    }
    this.captureDue=next;
    this.lastCapDelay=Math.max(0,next-st);
    return next;
  }
  async pace(next){
    if(!this.coarseTimer||next===null||typeof setTimeout!=='function'||typeof clearTimeout!=='function'||this.dead||this.rtcLive||this.relayMs>this.floorMs)return;
    const seq=++this.paceSeq;
    // Split waits above the 32 ms coarse-timer threshold into short hops so
    // both this wait and Session.frame's final setTimeout stay high-resolution.
    while(!this.dead&&!this.rtcLive&&this.relayMs<=this.floorMs&&this.paceSeq===seq){
      const rem=next-performance.now();
      if(rem<=30)break;
      const hop=Math.min(24,Math.max(1,Math.floor(rem-22)));
      await new Promise(resolve=>{
        this.paceResolve=resolve;
        this.paceTimer=setTimeout(()=>{this.paceTimer=null;this.paceResolve=null;resolve();},hop);
      });
    }
  }
  captureDelay(){
    if(this.rtcLive)return 1000/(this.preset==='detail'?20:30);
    const next=this.planCapture();
    if(next===null)return this.relayMs;
    const now=performance.now();
    this.lastWait=Math.max(0,next-now);
    this.lastTarget=now+this.lastWait;
    return this.lastCapDelay;
  }
  relay(data){
    const now=performance.now();
    // Drop before encryption so authenticated packet counters stay contiguous.
    if(this.owner.queued>=2||this.owner.ws.bufferedAmount>=Math.min(256000,Math.max(32768,data.byteLength))){
      this.relayMs=Math.min(400,Math.ceil(this.relayMs*1.5));this.resetCapture();return;
    }
    // Virtual-clock (GCRA) pacer: absorb capture-duration jitter without exceeding
    // target cadence or accumulating burst credits across idle periods.
    const due=this.relayClock+this.relayMs,tolerance=Math.min(25,Math.floor(this.floorMs*0.5));
    if(now<due-tolerance)return;
    this.owner.send(2,data);this.lastFrame=now;this.relayClock=Math.max(now,due);
    // Recover proportionally only after a successful admission to the send queue.
    this.relayMs=Math.max(this.floorMs,Math.floor(this.relayMs*0.75));
  }
  async frame(data){
    if(this.dead||(!this.host&&this.rtcLive))return;
    if(this.host){
      this.cancelPace();
      if(!this.rtcLive)this.relay(data);
      const next=!this.rtcLive?this.planCapture():null;
      // Only the WebRTC source needs a local bitmap. Prime it once before offering.
      if(this.relayOnly||(!this.stream&&this.canvas.width>1)){await this.pace(next);return;}
    }
    if(this.busy){this.pending=data;return;}
    this.busy=true;
    try{
      do{
        this.pending=null;
        const generation=this.routeGeneration;
        const image=await createImageBitmap(new Blob([data],{type:'image/jpeg'}));
        try{
          if(this.dead||(!this.host&&this.rtcLive))return;
          if(image.width>4096||image.height>4096)throw Error('Frame too large');
          // Never repaint a previous relay interval. Skip at most one consecutive
          // superseded bitmap so continuous arrivals cannot starve presentation.
          if(generation!==this.routeGeneration){data=this.pending;continue;}
          if(this.pending&&!this.skipped&&(this.lastPaint===null||performance.now()-this.lastPaint<100)){
            this.skipped=true;data=this.pending;continue;
          }
          this.skipped=false;this.lastPaint=performance.now();
          if(this.canvas.width!==image.width||this.canvas.height!==image.height){this.canvas.width=image.width;this.canvas.height=image.height;}
          this.ctx.drawImage(image,0,0);
          if(this.host&&this.manualPush&&this.track)this.track.requestFrame();
          if(!this.host)document.getElementById('loading').hidden=true;
        }finally{image.close();}
        data=this.pending;
      }while(data);
    }finally{this.pending=null;this.busy=false;}
  }
  reset(){
    this.serial++;this.setRoute(false);
    if(this.pc){this.pc.onconnectionstatechange=this.pc.ontrack=this.pc.onicecandidate=null;this.pc.close();this.pc=null;}
    if(this.stream){this.stream.getTracks().forEach(t=>t.stop());this.stream=null;}
    this.track=null;this.manualPush=false;
    if(!this.host){this.video.srcObject=null;this.video.hidden=true;this.canvas.hidden=false;}
  }
  create(epoch){
    this.reset();this.epoch=epoch;
    const pc=this.pc=new RTCPeerConnection({iceServers:this.ice,bundlePolicy:'max-bundle'});
    const id=this.serial;
    this.candidates=[];this.sentSDP=false;
    pc.onicecandidate=e=>{if(!e.candidate || this.pc!==pc)return;const m={op:'ice',candidate:e.candidate.toJSON(),epoch};if(this.sentSDP)this.owner.send(1,m);else this.candidates.push(m);};
    pc.onconnectionstatechange=()=>{if(this.pc!==pc)return;if(['failed','disconnected','closed'].includes(pc.connectionState)){this.setRoute(false);if(this.host)this.nextTry=Math.min(this.nextTry,Date.now()+1800);}};
    // Video only. Without a data channel, legacy viewers also use kind 3.
    if(this.host){
      let stream=this.canvas.captureStream(0),track=stream.getVideoTracks()[0];
      this.manualPush=typeof track?.requestFrame==='function';
      if(!this.manualPush){
        stream.getTracks().forEach(t=>t.stop());
        stream=this.canvas.captureStream(30);
        track=stream.getVideoTracks()[0];
      }
      this.stream=stream;this.track=track||null;
      if(track){
        track.contentHint=this.preset==='speed'?'motion':'detail';
        if(this.manualPush)track.requestFrame();
        pc.addTrack(track,stream);
      }
    }else{
      pc.ontrack=e=>{
        if(this.pc!==pc||e.track.kind!=='video')return;
        if(e.receiver){
          try{if('jitterBufferTarget' in e.receiver)e.receiver.jitterBufferTarget=0;}catch{}
          try{if('playoutDelayHint' in e.receiver)e.receiver.playoutDelayHint=0;}catch{}
        }
        const video=this.video;video.srcObject=new MediaStream([e.track]);video.play().catch(()=>{});
        let last=0;
        const presented=()=>{
          if(this.dead||this.serial!==id)return;
          this.lastVideo=Date.now();document.getElementById('loading').hidden=true;
          if(!this.rtcLive){this.setRoute(true);last=this.lastVideo;}
          else if(this.lastVideo-last>1200){this.owner.send(1,{op:'route',on:true});last=this.lastVideo;}
          video.requestVideoFrameCallback(presented);
        };
        if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(presented);
      };
    }
    return pc;
  }
  async describe(pc,description){
    if(this.pc!==pc)return;
    await pc.setLocalDescription(description);if(this.pc!==pc)return;
    this.owner.send(1,{op:'sdp',description:pc.localDescription.toJSON(),epoch:this.epoch});
    this.sentSDP=true;this.candidates.forEach(m=>this.owner.send(1,m));this.candidates=[];
  }
  async offer(){
    if(!window.RTCPeerConnection||!this.canvas.captureStream){this.relayOnly=true;return;}
    const pc=this.create(this.epoch+1);await this.describe(pc,await pc.createOffer());
  }
  async signal(m){
    if(this.dead)return;
    if(m.version===1&&this.owner.state==='live'){
      if(this.host&&m.op==='qualityQuery'&&!this.advertised){
        this.advertised=true;this.owner.send(1,{op:'qualityReady',version:1});return;
      }
      if(!this.host&&m.op==='qualityReady'&&this.asked&&!this.supported){
        this.supported=true;this.owner.send(1,{op:'quality',version:1,name:this.preset});return;
      }
      if(this.host&&m.op==='quality'&&this.advertised){this.setPreset(m.name);return;}
    }
    if(this.relayOnly)return;
    if(m.op==='route'&&this.host){this.lastProbe=Date.now();this.setRoute(m.on===true);return;}
    if(!Number.isSafeInteger(m.epoch)||m.epoch<1)return;
    try{
      if(m.op==='sdp' && !this.host && m.description.type==='offer' && m.epoch>this.epoch){
        const pc=this.create(m.epoch);await pc.setRemoteDescription(m.description);await this.describe(pc,await pc.createAnswer());
      }else if(m.epoch===this.epoch && this.pc){
        if(m.op==='sdp'&&this.host&&m.description.type==='answer')await this.pc.setRemoteDescription(m.description);
        if(m.op==='ice')await this.pc.addIceCandidate(m.candidate);
      }
    }catch{if(m.op!=='ice')this.reset();}
  }
  input(m){
    if(this.dead||this.host||this.owner.state!=='live'||this.owner.control!==true)return;
    // A delayed direct press must never overtake a relayed release. Session.send
    // serializes encryption and delivery across video route changes.
    this.owner.send(3,m);
  }
  close(){this.dead=true;this.pending=null;this.cancelPace();clearInterval(this.timer);this.reset();this.canvas.width=this.canvas.height=1;}
}
