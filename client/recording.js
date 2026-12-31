'use strict';
window.MUISLinkRecording=(()=>{
  const mime='video/webm;codecs=vp8',limit=10*1024*1024;
  let active;
  function start(s){
    if(s?.state!=='live'||active?.session===s)return;
    stop();
    const host=s.host,canvas=document.createElement('canvas');
    const panel=document.createElement('section'),label=document.createElement('span');
    const primary=document.createElement('button'),cancel=document.createElement('button');
    const preview=document.createElement('video');
    panel.id='recordPanel';panel.className=host?'host':'viewer';
    panel.setAttribute('aria-label','Session recording');label.setAttribute('role','status');
    primary.type=cancel.type='button';preview.controls=true;preview.controlsList='nodownload';
    preview.disablePictureInPicture=true;preview.oncontextmenu=e=>e.preventDefault();
    const discard=document.createElement('button');discard.type='button';discard.textContent='Stop and discard';
    discard.onclick=()=>abort('Recording discarded.');
    panel.append(label,cancel,primary,preview,discard);
    if(host)document.body.prepend(panel);
    else document.getElementById('pointerBar').before(panel);
    panel.onkeydown=e=>e.stopPropagation();
    let phase='idle',ready=false,id=0,deadline=0,lease=0,nextPing=0,seq=0,ack=0;
    let stream,rec,url,parts=[],bytes=0,drawTimer,watch;
    const c=active={session:s,receive,dispose,revoke:()=>abort('Recording cancelled.')};
    const allowed=()=>active===c&&s.state==='live'&&s.control===false&&!!window.chrome?.webview&&s.media&&!s.media.dead;
    const pending=()=>phase==='pending'||phase==='active';
    function render(state,text){
      phase=state;label.textContent=text;panel.dataset.active=String(state==='active');
      panel.hidden=host&&state==='idle';preview.hidden=state!=='preview';
      discard.hidden=host||state!=='active';
      primary.hidden=!(host?state==='pending':state==='idle'&&ready);
      primary.textContent=host?'Allow recording':'Request recording';
      cancel.hidden=state==='idle'&&ready;
      cancel.textContent=state==='pending'?(host?'Decline':'Cancel'):state==='active'?(host?'Revoke recording':'Stop and review'):state==='preview'?'Discard':'Dismiss';
    }
    function send(action,n=0){s.send(1,{op:'recording',version:1,action,id,n});}
    function release(){
      clearInterval(drawTimer);
      if(rec){rec.ondataavailable=rec.onstop=rec.onerror=null;if(rec.state!=='inactive')try{rec.stop();}catch{}rec=null;}
      stream?.getTracks().forEach(t=>t.stop());stream=null;canvas.width=canvas.height=1;
      parts=[];bytes=0;
      if(url){preview.pause();preview.removeAttribute('src');preview.load();URL.revokeObjectURL(url);url=null;}
    }
    function abort(text,notify=true){
      const signal=pending()&&notify&&active===c&&s.state==='live';
      release();render('idle',text);if(signal)send('stop');
    }
    function dispose(){
      clearInterval(watch);document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',stop);release();panel.remove();
    }
    function visibility(){if(document.hidden&&phase!=='idle')c.revoke();}
    function valid(){
      const now=performance.now();
      if(!allowed()||!panel.isConnected||panel.hidden||document.hidden||now>=deadline||
        (phase==='active'&&now>=lease)){abort('Recording interrupted or timed out.');return false;}
      return true;
    }
    function finish(){
      clearInterval(drawTimer);deadline=performance.now()+3000;
      render('finishing','Preparing preview…');
      try{rec.stop();stream.getTracks().forEach(t=>t.stop());send('stop');}
      catch{abort('Could not finish recording.');send('stop');}
    }
    function capture(){
      try{
        canvas.width=1280;canvas.height=720;
        const ctx=canvas.getContext('2d',{alpha:false});
        function draw(){
          if(phase!=='active'||!valid())return;
          try{
            const m=s.media,src=m.rtcLive?m.video:m.canvas;
            const w=m.rtcLive?src.videoWidth:src.width,h=m.rtcLive?src.videoHeight:src.height;
            ctx.fillStyle='black';ctx.fillRect(0,0,1280,720);
            if(w>1&&h>1&&(m.rtcLive?src.readyState>=2:m.lastPaint!=null)){
              const scale=Math.min(1280/w,720/h);
              ctx.drawImage(src,(1280-w*scale)/2,(720-h*scale)/2,w*scale,h*scale);
            }
          }catch{abort('Video source unavailable.');}
        }
        draw();if(phase!=='active')return;
        stream=canvas.captureStream(12);
        if(stream.getTracks().length!==1||stream.getTracks()[0].kind!=='video')throw Error();
        const r=rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1000000});
        r.onerror=()=>{if(rec===r)abort('Recording failed.');};
        r.ondataavailable=e=>{
          if(rec!==r||!valid()||!e.data.size)return;
          if(bytes+e.data.size>limit||parts.length>=256){abort('Recording exceeded its limit and was discarded.');return;}
          bytes+=e.data.size;parts.push(e.data);
        };
        r.onstop=()=>{
          if(rec!==r||!valid())return;
          if(phase!=='finishing'||!bytes)return abort('Recording unavailable.');
          try{
            const blob=new Blob(parts,{type:'video/webm'});release();
            preview.src=url=URL.createObjectURL(blob);render('preview','Local preview only. Ends with this session.');
          }catch{abort('Preview unavailable.');}
        };
        r.start(500);drawTimer=setInterval(draw,84);
      }catch{abort('Video recording unavailable on this device.');}
    }
    function activate(){
      const now=performance.now();deadline=now+60000;lease=now+4000;nextPing=now;seq=ack=0;
      render('active','● Recording shared screen · no audio');
      if(host)send('allow');else capture();
    }
    primary.onclick=e=>{
      if(!e.isTrusted||!ready||!allowed()||document.hidden||panel.hidden||primary.hidden)return;
      if(host){if(phase==='pending'&&valid())activate();return;}
      if(phase!=='idle')return;
      id++;deadline=performance.now()+30000;render('pending','Waiting for host approval…');send('request');
    };
    cancel.onclick=()=>{
      if(phase==='idle'){panel.hidden=true;return;}
      if(!host&&phase==='active'){if(valid())finish();return;}
      abort(phase==='preview'?'Preview discarded.':'Recording cancelled.');
    };
    function receive(m){
      if(!allowed()||m.version!==1)return;
      if(m.action==='hello'&&m.id===0&&!ready){
        ready=true;render('idle','Local video preview only · no audio · up to 60 s / 10 MiB');return;
      }
      if(!ready||!Number.isSafeInteger(m.id)||m.id<1)return;
      if(host&&m.action==='request'&&phase==='idle'&&m.id>id){
        id=m.id;if(document.hidden){send('stop');return;}
        deadline=performance.now()+30000;
        render('pending','Allow the viewer to record this screen for local preview? No audio. Up to 60 seconds or 10 MiB.');return;
      }
      if(m.id!==id||!pending()||!valid())return;
      if(m.action==='stop'){abort('Recording declined or stopped.',false);return;}
      if(!host&&phase==='pending'&&m.action==='allow'){activate();return;}
      if(phase!=='active')return;
      if(host&&m.action==='ping'&&m.n===seq+1){lease=performance.now()+4000;send('pong',++seq);}
      if(!host&&m.action==='pong'&&m.n===seq&&seq>ack){ack=seq;lease=nextPing+3000;}
    }
    if(!allowed()||(!host&&(!canvas.captureStream||!window.MediaRecorder?.isTypeSupported?.(mime)))){
      c.receive=()=>{};render('idle','Recording unavailable. Requires view-only Windows sessions and VP8 support.');return;
    }
    render('idle','Waiting for recording support…');deadline=performance.now()+5000;
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',stop);
    watch=setInterval(()=>{
      if(!allowed()){stop();return;}
      const now=performance.now();
      if(phase==='idle'){
        if(!ready&&now>=deadline){label.textContent='Peer recording support unavailable.';deadline=Infinity;}
        return;
      }
      if(phase==='preview')return;
      if(!host&&phase==='active'&&now>=deadline-250&&now<deadline&&valid()){finish();return;}
      if(!valid())return;
      if(!host&&phase==='active'&&now>=nextPing&&ack===seq){nextPing=now+1000;send('ping',++seq);}
    },100);
    send('hello');
  }
  function stop(){const c=active;active=null;c?.dispose();}
  return {start,stop,revoke:()=>active?.revoke(),receive(s,m){
    if(m?.op!=='recording')return false;
    if(active?.session===s)active.receive(m);return true;
  }};
})();
