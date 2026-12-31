'use strict';
// WebRTC negotiates in parallel with an immediately available encrypted JPEG path.
class MediaRoute {
  constructor(owner,ice,relayOnly) {
    this.owner=owner;this.host=owner.host;this.ice=ice;this.relayOnly=relayOnly;
    this.pc=null;this.dc=null;this.dead=false;this.rtcLive=false;this.lastVideo=0;this.lastProbe=0;
    this.canvas=document.getElementById(this.host?'source':'still');
    this.ctx=this.canvas.getContext('2d',{alpha:false});this.video=document.getElementById('video');
    this.lastFrame=0;this.busy=false;this.nextTry=0;this.serial=0;this.epoch=0;
    this.timer=setInterval(()=>this.monitor(),500);
  }
  setRoute(on) {
    if(this.dead||this.rtcLive===on)return;
    this.rtcLive=on;this.owner.route(on?'WebRTC':'Relay');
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
  async frame(data){
    if(this.dead||this.busy)return;
    this.busy=true;
    try{
      const image=await createImageBitmap(new Blob([data],{type:'image/jpeg'}));
      if(this.dead){image.close();return;}
      if(image.width>4096||image.height>4096){image.close();throw Error('Frame too large');}
      if(this.canvas.width!==image.width||this.canvas.height!==image.height){this.canvas.width=image.width;this.canvas.height=image.height;}
      this.ctx.drawImage(image,0,0);image.close();
      if(this.host){
        const now=Date.now();
        if(!this.rtcLive && now-this.lastFrame>=95 && this.owner.ws.bufferedAmount<400000 && this.owner.queued<3){
          this.owner.send(2,data);this.lastFrame=now;
        }
      } else document.getElementById('loading').hidden=true;
    }finally{this.busy=false;}
  }
  reset(){
    this.serial++;this.setRoute(false);
    if(this.pc){this.pc.onconnectionstatechange=this.pc.ontrack=this.pc.onicecandidate=this.pc.ondatachannel=null;this.pc.close();this.pc=null;}
    if(this.stream){this.stream.getTracks().forEach(t=>t.stop());this.stream=null;}
    this.dc=null;
    if(!this.host){this.video.srcObject=null;this.video.hidden=true;this.canvas.hidden=false;}
  }
  create(epoch){
    this.reset();this.epoch=epoch;
    const pc=this.pc=new RTCPeerConnection({iceServers:this.ice,bundlePolicy:'max-bundle'});
    const id=this.serial;
    this.candidates=[];this.sentSDP=false;
    pc.onicecandidate=e=>{if(!e.candidate || this.pc!==pc)return;const m={op:'ice',candidate:e.candidate.toJSON(),epoch};if(this.sentSDP)this.owner.send(1,m);else this.candidates.push(m);};
    pc.onconnectionstatechange=()=>{if(this.pc!==pc)return;if(['failed','disconnected','closed'].includes(pc.connectionState)){this.setRoute(false);if(this.host)this.nextTry=Math.min(this.nextTry,Date.now()+1800);}};
    const bind=dc=>{
      if(this.pc!==pc)return;this.dc=dc;
      dc.onmessage=e=>{if(this.dead||this.pc!==pc||!this.host||typeof e.data!=='string'||e.data.length>1024)return;try{this.owner.input(JSON.parse(e.data));}catch{}};
      dc.onclose=()=>{if(this.pc===pc)this.setRoute(false);};
    };
    if(this.host){
      bind(pc.createDataChannel('input',{ordered:true}));
      this.stream=this.canvas.captureStream(15);const track=this.stream.getVideoTracks()[0];track.contentHint='detail';pc.addTrack(track,this.stream);
    }else{
      pc.ondatachannel=e=>bind(e.channel);
      pc.ontrack=e=>{
        if(this.pc!==pc||e.track.kind!=='video')return;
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
    if(this.dead||this.relayOnly)return;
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
    if(this.dead)return;
    if(this.rtcLive && this.dc?.readyState==='open' && this.dc.bufferedAmount<32768){try{this.dc.send(JSON.stringify(m));return;}catch{}}
    this.owner.send(3,m);
  }
  close(){this.dead=true;clearInterval(this.timer);this.reset();this.canvas.width=this.canvas.height=1;}
}
