'use strict';
window.MUISLinkAudio=(()=>{
  let active;
  function stop(){const old=active;active=null;old?.dispose();}
  function start(s){
    if(active?.session===s)return;
    stop();
    const host=s.host,bridge=window.chrome?.webview;
    if(s.state!=='live'||s.control!==false||(host?!bridge:!window.AudioContext))return;
    const button=document.createElement('button'),deny=document.createElement('button');
    button.type=deny.type='button';button.id='systemAudio';deny.id='denyAudio';deny.textContent='Decline audio';
    button.hidden=deny.hidden=true;
    document.getElementById(host?'waiting':'pointerBar').append(button,deny);
    let ready=false,ticket='',phase='idle',id=0,deadline=0,heartbeat=0,next=0,seq=0,pulling=false,ctx;
    const sources=new Set();
    const c=active={session:s,receive,dispose};
    const valid=()=>active===c&&s.state==='live'&&s.control===false&&!s.media?.dead&&!document.hidden;
    const key=()=>`audio:${ticket}:${id}:`;
    function send(action,data){s.send(1,{op:'audio',version:1,action,id,...data});}
    function render(state,text){
      phase=state;button.hidden=!ready||(host&&state==='idle');deny.hidden=!host||state!=='pending';
      button.textContent=text;button.dataset.live=String(state==='live');
    }
    function reset(notify=true){
      const busy=phase!=='idle';
      if(host&&busy&&ticket)bridge.postMessage(key()+'off');
      for(const src of sources){try{src.stop();src.disconnect();}catch{}}
      sources.clear();ctx?.close().catch(()=>{});ctx=null;next=seq=0;pulling=false;
      render('idle','Listen to PC audio');if(busy&&notify)send('stop');
    }
    function dispose(){
      clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      if(host)bridge.removeEventListener('message',native);
      reset(false);button.remove();deny.remove();
    }
    function visibility(){if(document.hidden)reset();}
    function live(){
      deadline=performance.now()+4000;heartbeat=0;
      render('live',host?'Sharing PC audio · Stop':'PC audio on · Stop');
    }
    button.onclick=e=>{
      if(!e.isTrusted||!valid()||button.hidden||!ready)return;
      if(host&&phase==='pending'){
        render('confirm','Cancel audio request');bridge.postMessage(key()+'ask');return;
      }
      if(phase!=='idle'){reset();return;}
      if(host)return;
      try{
        const audio=ctx=new window.AudioContext();
        audio.resume().catch(()=>{if(ctx===audio)reset();});
        ++id;deadline=performance.now()+30000;render('pending','Waiting for audio · Cancel');send('request');
      }catch{reset();button.textContent='Retry PC audio';}
    };
    deny.onclick=()=>reset();
    function native(e){
      const m=e.data;if(typeof m!=='string'||active!==c)return;
      if(!ticket&&/^audio:ready:\d{1,10}$/.test(m)){ticket=m.slice(12);send('hello');return;}
      if(!ticket||!m.startsWith(key())||phase==='idle')return;
      const value=m.slice(key().length);
      if(!valid()||performance.now()>=deadline||value==='off'){reset();return;}
      if(value==='on'&&phase==='confirm'){live();send('allow');return;}
      if(phase!=='live'||!pulling)return;
      pulling=false;
      if(value.startsWith('data:')&&value.length===861&&s.queued===0&&s.ws.bufferedAmount<65536)
        send('frame',{n:++seq,pcm:value.slice(5)});
    }
    function play(m){
      if(!Number.isSafeInteger(m.n)||m.n<=seq||typeof m.pcm!=='string'||m.pcm.length!==856||!/^[A-Za-z0-9+/]{854}==$/.test(m.pcm))return;
      seq=m.n;
      if(ctx.state!=='running'||sources.size>=5||next>ctx.currentTime+.16)return;
      try{
        const bytes=atob(m.pcm),buf=ctx.createBuffer(1,640,16000),samples=buf.getChannelData(0);
        for(let i=0;i<640;i++)samples[i]=(bytes.charCodeAt(i)-128)/128;
        const src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination);
        sources.add(src);src.onended=()=>{sources.delete(src);src.disconnect();};
        next=Math.max(next,ctx.currentTime+.02);src.start(next);next+=.04;
      }catch{reset();}
    }
    function receive(m){
      if(m.version!==1)return;
      if(m.action==='hello'&&m.id===0&&!ready){ready=true;render('idle','Listen to PC audio');return;}
      if(!ready||!Number.isSafeInteger(m.id)||m.id<1)return;
      if(host&&ticket&&phase==='idle'&&m.action==='request'&&m.id>id){
        id=m.id;if(!valid()){send('stop');return;}
        deadline=performance.now()+30000;render('pending','Viewer requests PC audio · Review');return;
      }
      if(m.id!==id||phase==='idle')return;
      if(m.action==='stop'){reset(false);return;}
      if(!valid()||performance.now()>=deadline){reset();return;}
      if(!host&&phase==='pending'&&m.action==='allow'){live();return;}
      if(phase!=='live')return;
      if(m.action==='alive')deadline=performance.now()+4000;
      if(!host&&m.action==='frame')play(m);
    }
    document.addEventListener('visibilitychange',visibility);
    if(host)bridge.addEventListener('message',native);else send('hello');
    const timer=setInterval(()=>{
      if(phase==='idle')return;
      const now=performance.now();
      if(!valid()||now>=deadline){reset();return;}
      if(phase!=='live')return;
      if(now>=heartbeat){heartbeat=now+1000;send('alive');}
      if(host&&!pulling){pulling=true;bridge.postMessage(key()+'pull');}
    },40);
  }
  return {start,stop,receive(s,m){
    if(m?.op!=='audio')return false;
    if(active?.session===s)active.receive(m);return true;
  }};
})();
