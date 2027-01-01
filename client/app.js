'use strict';
const $=id=>document.getElementById(id), bridge=window.chrome?.webview;
const server='wss://link.muiscloud.com';
let current=null,sharing=!!bridge,relay=false;
try{relay=localStorage.getItem('muislink.relay')==='true';}catch{}
window.muislinkActive=false;
function notice(text='',error=false){
  const el=$('notice');
  el.hidden=!text;
  el.textContent=text;
  el.className=error?'error':'';
  el.setAttribute('role',error?'alert':'status');
}
function tab(host){sharing=!!bridge&&host;$('sharePane').hidden=!sharing;$('joinPane').hidden=sharing;$('shareTab').setAttribute('aria-pressed',sharing);$('joinTab').setAttribute('aria-pressed',!sharing);notice();}
$('tabs').hidden=!bridge;tab(sharing);
$('shareTab').onclick=()=>tab(true);$('joinTab').onclick=()=>tab(false);
function config(open){
  $('config').hidden=!open;
  $('start').hidden=open;
  $('settings').setAttribute('aria-expanded',String(open));
  $('forceRelay').checked=relay;
  notice();
  (open?$('forceRelay'):$('settings')).focus({preventScroll:true});
}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&!$('config').hidden&&!current){
    e.preventDefault();config(false);
  }
});
$('settings').onclick=()=>config($('config').hidden);
$('save').onclick=()=>{
  relay=$('forceRelay').checked;try{localStorage.setItem('muislink.relay',String(relay));}catch{}
  config(false);notice('Connection preferences saved.');
};
function wait(title,txt){$('waitTitle').textContent=title;$('waitText').textContent=txt;}
function offlineMessage(host){
  return host
    ?'This device appears to be offline. Reconnect to the internet, then create a new invite.'
    :'This device appears to be offline. Reconnect to the internet, then try again with a valid invite.';
}
function flushClose(ws,crypto,out,peerMsg,normalClose){
  if(!ws)return;
  ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;
  let timer=0;
  const closeNow=()=>{
    clearTimeout(timer);
    ws.onclose=null;
    crypto=null;
    if(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING){
      try{normalClose?ws.close(1000):ws.close();}catch{}
    }
  };
  if(!peerMsg||!crypto||ws.readyState!==WebSocket.OPEN){closeNow();return;}
  ws.onclose=()=>{clearTimeout(timer);ws.onclose=null;crypto=null;};
  timer=setTimeout(closeNow,350);
  (out||Promise.resolve()).catch(()=>{}).then(async()=>{
    if(!crypto||ws.readyState!==WebSocket.OPEN)return closeNow();
    const bytes=await crypto.seal(1,peerMsg);
    crypto=null;
    if(ws.readyState===WebSocket.OPEN)ws.send(bytes);
    else closeNow();
  }).catch(()=>{closeNow();});
}
function stop(reason='Session ended.',error=false,peerMsg=null,immediate=false){
  const s=current;if(!s)return;
  if(!s.host)window.MUISLinkPointer?.stop();
  window.MUISLinkShortcuts?.stop();window.MUISLinkCommunication?.stop();window.MUISLinkTransfers?.stop();window.MUISLinkRecording?.stop();window.MUISLinkAudio?.stop();window.MUISLinkDiagnostics?.stop();
  current=null;window.muislinkActive=false;
  if(pipPort)resetPip(s);
  if(s.host)bridge.postMessage('stop');
  clearInterval(s.watch);clearTimeout(s.grab);s.media?.close();
  const ws=s.ws,crypto=s.crypto,out=s.out;
  const notify=!immediate&&peerMsg&&crypto&&ws&&ws.readyState===WebSocket.OPEN&&s.queued<=96&&ws.bufferedAmount<4194304?peerMsg:null;
  s.code='';s.crypto=null;
  flushClose(ws,crypto,out,notify,!error);
  $('invite').textContent=$('code').value=$('ime').value='';$('copyLabel').textContent='Copy';
  $('settings').disabled=false;$('waiting').hidden=$('remote').hidden=$('approval').hidden=$('inviteRow').hidden=true;
  $('home').hidden=$('start').hidden=false;$('cancel').textContent='Cancel';$('loading').hidden=false;
  notice(reason,error);
}
function userStop(immediate=false){
  const s=current;if(!s)return;
  if(s.host){
    if(s.state==='ask'){stop('Access declined. Create a new invite if you want to share later.',false,{op:'deny'},immediate);return;}
    if(s.state==='consent'){stop('Sharing cancelled before it started. Create a new invite to share again.',false,s.peerBye?{op:'bye',version:1,reason:'cancel'}:{op:'deny'},immediate);return;}
    if(s.state==='paired'){stop('Sharing cancelled before it started. Create a new invite to share again.',false,s.peerBye?{op:'bye',version:1,reason:'cancel'}:null,immediate);return;}
    if(s.state==='live'){stop('Sharing stopped. Create a new invite to share again.',false,s.peerBye?{op:'bye',version:1,reason:'stop'}:null,immediate);return;}
    stop('Invite cancelled. Create a new invite when you are ready to share.',false,null,immediate);return;
  }
  if(s.state==='live'){stop('Disconnected. Ask for a new invite to reconnect.',false,s.peerBye?{op:'bye',version:1,reason:'stop'}:null,immediate);return;}
  stop('Connection request cancelled. Ask for a new invite if you still need access.',false,s.state==='paired'&&s.peerBye?{op:'bye',version:1,reason:'cancel'}:null,immediate);
}
window.muislinkStop=()=>userStop(false);$('end').onclick=window.muislinkStop;
$('cancel').onclick=()=>userStop(false);
window.addEventListener('pagehide',()=>userStop(true));
$('copyBtn').onclick=async()=>{
  const t=$('invite').textContent;if(!t)return;
  try{await navigator.clipboard.writeText(t);$('copyLabel').textContent='Copied';}
  catch{const r=document.createRange();r.selectNodeContents($('invite'));getSelection().removeAllRanges();getSelection().addRange(r);notice('Invite selected. Press Ctrl+C to copy.');}
};
function request(mode){const s=current;if(s?.state!=='ask'||!s.host)return;s.state='consent';s.requested=mode;$('approval').hidden=true;wait('Confirm on this PC','Choose a display if prompted, then confirm sharing in Windows.');bridge.postMessage('request:'+mode);}
$('viewOnly').onclick=()=>request('view');$('control').onclick=()=>request('control');
function serverError(reason,host,state){
  if(reason==='expired'){
    if(state==='waiting')return 'Your invite expired after 5 minutes without a viewer joining. Create a new invite to share.';
    if(state==='live')return host
      ?'Session reached its time limit. Sharing stopped. Create a new invite to continue.'
      :'Session reached its time limit. Ask for a new invite to reconnect.';
    return host
      ?'The invite expired before sharing started. Create a new invite to try again.'
      :'The invite expired before sharing started. Ask for a new invite to try again.';
  }
  if(reason==='busy')return 'This invite is already in use. Create a new invite to share.';
  if(reason==='invalid')return 'Invalid session request. Update MUISLink and try again.';
  if(reason==='unavailable')return 'Invite not found, expired, or already used. Ask the host for a new invite.';
  if(reason==='capacity')return 'The connection service is temporarily busy. Wait a moment and try again.';
  return host
    ?'The session could not continue. Create a new invite and try again.'
    :'The session could not continue. Ask for a new invite and try again.';
}
function peerByeOutcome(host,state,reason){
  if(host){
    if(state==='live'){
      if(reason==='stop')return ['The viewer disconnected. Sharing stopped. Create a new invite to share again.',false];
      return ['The viewer ended the session. Sharing stopped. Create a new invite to share again.',false];
    }
    return ['The viewer cancelled the request. Create a new invite if you still want to share.',false];
  }
  if(reason==='capture')return ['The host could not capture the display. Ask for a new invite after the host checks display permissions.',true];
  if(reason==='cancel')return ['The host cancelled the request before sharing started. Ask for a new invite if you still need access.',false];
  if(reason==='stop')return ['The host stopped sharing. Ask for a new invite to reconnect.',false];
  return ['The host ended the session. Ask for a new invite to reconnect.',false];
}
class Session {
  constructor(host,code){this.host=host;this.code=code;this.state='opening';this.queued=0;this.out=Promise.resolve();this.in=Promise.resolve();this.last=Date.now();this.fallback=relay;this.peerBye=false;}
  fail(reason){if(current===this)stop(reason,true,null,true);}
  closeMessage(){
    if(this.state==='opening')return navigator.onLine===false?offlineMessage(this.host):'Could not connect securely. Check your internet connection and try again.';
    if(this.state==='waiting')return 'Connection lost while waiting for a viewer. This invite is no longer valid. Check your internet connection and create a new invite.';
    if(this.state==='live'){
      if(this.peerBye)return this.host
        ?'Connection lost unexpectedly. Sharing stopped. Check your internet connection and create a new invite to share again.'
        :'Connection lost unexpectedly. Check your internet connection and ask for a new invite to reconnect.';
      return this.host
        ?'Connection closed. Sharing stopped. Create a new invite to share again.'
        :'Connection closed. Ask for a new invite to reconnect.';
    }
    if(this.peerBye)return this.host
      ?'Connection lost before sharing started. Check your internet connection and create a new invite to try again.'
      :'Connection lost before sharing started. Check your internet connection and ask for a new invite to try again.';
    return this.host
      ?'Connection closed before sharing started. Create a new invite to try again.'
      :'Connection closed before sharing started. Ask for a new invite to try again.';
  }
  async start(){
    if(navigator.onLine===false){this.fail(offlineMessage(this.host));return;}
    this.crypto=await MUISLinkWire.session(this.code,this.host);if(current!==this)return;
    if(navigator.onLine===false){this.fail(offlineMessage(this.host));return;}
    const ws=this.ws=new WebSocket(server+'/v1');ws.binaryType='arraybuffer';
    ws.onopen=()=>{if(current===this)ws.send(JSON.stringify({op:this.host?'create':'join',room:this.crypto.room}));};
    ws.onmessage=e=>{if(current!==this)return;this.in=this.in.then(()=>this.receive(e.data)).catch(()=>this.fail(this.host?'Session authentication failed. Sharing stopped. Create a new invite and verify the code privately.':'Session authentication failed. Check the invite code and ask for a new invite.'));};
    ws.onclose=()=>{if(current===this)this.in.finally(()=>{if(current===this)this.fail(this.closeMessage());});};
    this.watch=setInterval(()=>{
      if(current!==this)return;
      if(this.state==='opening'&&Date.now()-this.last>12000){this.fail(navigator.onLine===false?offlineMessage(this.host):'Connection timed out before the session could open. Check your internet connection and try again.');return;}
      if(this.state==='live'){
        if(Date.now()-this.last>15000){
          this.fail(this.host
            ?'Connection timed out because the viewer stopped responding. Sharing stopped. Check your internet connection and create a new invite.'
            :'Connection timed out because the host stopped responding. Check your internet connection and ask for a new invite.');
          return;
        }
        // Authenticated heartbeats can continue while capture or relay painting is stuck.
        // MediaRoute monitors WebRTC presentation and switches back to relay on loss.
        const progress=this.host?this.captureStarted:Math.max(this.relayStarted,this.media.lastPaint??0);
        if((this.host||!this.media.rtcLive)&&performance.now()-progress>15000){
          if(this.host)stop('Screen capture stopped responding. Sharing stopped. Check the display and create a new invite.',true,this.peerBye?{op:'bye',version:1,reason:'capture'}:null);
          else this.fail('The screen stopped updating. Ask for a new invite to reconnect.');
          return;
        }
        this.send(4,{op:'alive'});
      }
    },3000);
  }
  send(kind,body,guard){
    if(kind===3&&this.pip)return Promise.resolve();
    if(current!==this)return Promise.resolve();
    if(this.queued>96||this.ws?.bufferedAmount>4194304){
      this.fail(this.host
        ?'Connection overloaded. Sharing stopped. Check your internet connection and create a new invite.'
        :'Connection overloaded. Check your internet connection, try Speed quality, and ask for a new invite.');
      return Promise.resolve();
    }
    this.queued++;
    // A delivered press always needs its ordered release, even across PiP.
    const epoch=this.inputEpoch,release=body?.t==='p'&&body.b===2;
    const valid=()=>current===this&&(!guard||guard())&&
      (kind!==3||release||epoch===this.inputEpoch);
    this.out=this.out.then(async()=>{
      if(!valid())return;
      const bytes=await this.crypto.seal(kind,body);
      if(valid())this.ws.send(bytes);
    }).catch(()=>this.fail(this.host?'Could not send the secure packet. Sharing stopped. Check your internet connection and create a new invite.':'Could not send the secure packet. Check your internet connection and ask for a new invite.')).finally(()=>this.queued--);
    return this.out;
  }
  registration(m){
    if(m.op==='error'){this.fail(serverError(m.reason,this.host,this.state));return;}
    if(m.op==='ready'&&this.host&&this.state==='opening'){
      this.state='waiting';wait('Your invite is ready','Share this code privately. It expires in five minutes and admits one viewer.');$('invite').textContent=this.code.match(/.{4}/g).join('-');$('inviteRow').hidden=false;return;
    }
    if(m.op!=='paired'||this.state!==(this.host?'waiting':'opening'))throw Error();
    this.state='paired';this.ice=Array.isArray(m.ice)?m.ice.slice(0,4):[];
    if(this.host){$('invite').textContent='';$('inviteRow').hidden=true;wait('Checking invite…','No screen data is being shared.');}
    else {wait('Waiting for approval','The person at the Windows PC must approve your request.');this.send(1,{op:'hello',relay:this.fallback,bye:1});}
  }
  async receive(data){
    if(current!==this)return;
    if(typeof data==='string'){this.registration(JSON.parse(data));return;}
    const [kind,m]=await this.crypto.open(data);if(current!==this)return;
    this.last=Date.now();
    if(kind===1&&m&&m.op==='bye'&&m.version===1&&this.peerBye&&(this.host?['ask','consent','live'].includes(this.state):['paired','live'].includes(this.state))){
      const [msg,isErr]=peerByeOutcome(this.host,this.state,typeof m.reason==='string'?m.reason:'');
      stop(msg,isErr,null,true);return;
    }
    if(kind===1&&this.state==='paired'){
      if(this.host&&m.op==='hello'){
        this.fallback=this.fallback||m.relay===true;this.peerBye=m.bye===1;this.state='ask';
        if(this.peerBye)this.send(1,{op:'byeReady',version:1});
        if(bridge&&document.hidden)bridge.postMessage('tray:approval');
        wait('Someone wants to connect','Only approve if you know who has your invite. The viewer will see everything on the display you approve.');$('approval').hidden=false;$('cancel').textContent='Decline';return;
      }
      if(!this.host&&m.op==='byeReady'&&m.version===1&&!this.peerBye){this.peerBye=true;return;}
      if(!this.host&&m.op==='deny'){stop('The host declined your request. Ask for a new invite if you want to try again.',false,null,true);return;}
      if(!this.host&&m.op==='allow'&&['control','view'].includes(m.mode)){this.fallback=this.fallback||m.relay===true;if(m.bye===1)this.peerBye=true;this.live(m.mode);return;}
    }
    if(this.state!=='live')throw Error();
    if(kind===1&&window.MUISLinkCommunication?.receive(this,m))return;
    if(kind===1&&window.MUISLinkTransfers?.receive(this,m))return;
    if(kind===1&&window.MUISLinkRecording?.receive(this,m))return;
    if(kind===1&&window.MUISLinkAudio?.receive(this,m))return;
    if(kind===1)await this.media.signal(m);
    if(kind===2&&!this.host)window.MUISLinkDiagnostics?.frame(m.byteLength);
    if(kind===2&&!this.host)this.media.frame(m).catch(()=>this.fail('Screen frame interrupted. Ask for a new invite to reconnect.'));
    if(kind===3&&this.host)this.input(m);
  }
  live(mode){
    this.state='live';this.last=Date.now();this.control=mode==='control';this.media=new MediaRoute(this,this.ice,this.fallback);
    if(this.host){
      this.send(1,this.peerBye?{op:'allow',mode,relay:this.fallback,bye:1}:{op:'allow',mode,relay:this.fallback});$('cancel').textContent='Stop sharing';
      wait('Sharing this screen','');this.route('Relay');this.capture();
    }else{
      $('home').hidden=true;$('remote').hidden=false;$('keys').hidden=!this.control;$('access').textContent=this.control?'In control':'View only';this.route('Relay');window.MUISLinkPointer?.start();this.media.setPreset($('quality').value);$('stage').focus();
    }
    window.MUISLinkShortcuts?.start(this);
    window.MUISLinkCommunication?.start(this);window.MUISLinkTransfers?.start(this);window.MUISLinkRecording?.start(this);window.MUISLinkAudio?.start(this);
    window.MUISLinkDiagnostics?.start(this);
    if(!this.host)showPip();
  }
  route(text){
    if(this.host)$('waitText').textContent=(this.control?'Mouse and keyboard enabled':'Viewing only')+' · '+text+'. Press Ctrl+Alt+End to stop.';
    else {
      if(text==='Relay')this.relayStarted=performance.now();
      $('route').textContent=text;
    }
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
    if(m.t==='p'&&[m.x,m.y].every(n=>Number.isInteger(n)&&n>=0&&n<=65535)&&Number.isInteger(m.b)&&m.b>=0&&m.b<=5)bridge.postMessage(`p:${m.x}:${m.y}:${m.b}`);
    if(m.t==='k'&&[8,9,13,27,33,34,35,36,37,38,39,40,46].includes(m.k))bridge.postMessage('k:'+m.k);
    if(m.t==='t'&&typeof m.s==='string'&&m.s.length<=128&&!/[\x00-\x1f\x7f]/.test(m.s))bridge.postMessage('t:'+m.s);
  }
}
if(bridge)bridge.addEventListener('message',e=>{
  const s=current,m=e.data;if(!s?.host||typeof m!=='string')return;
  if(m==='stop'){userStop(false);return;}
  if(m==='failed'){stop('Windows could not capture this display. Sharing stopped. Check display permissions and create a new invite to try again.',true,s.peerBye&&['consent','live'].includes(s.state)?{op:'bye',version:1,reason:'capture'}:null);return;}
  if(m==='denied'){stop('Access declined. Create a new invite if you want to share later.',false,['ask','consent'].includes(s.state)?{op:'deny'}:null);return;}
  if(s.state==='consent'&&m==='allow:'+s.requested)s.live(s.requested);
  if(s.state==='live'&&m.startsWith('frame:'))s.frame(m.slice(6)).catch(()=>s.fail('Screen capture interrupted. Sharing stopped. Create a new invite to share again.'));
});
const pipHome='https://muislink.invalid/';
let pipPort=null,pipReady=false;
function pipViewer(s){
  return !!s&&current===s&&!s.host&&s.state==='live'&&window.muislinkActive&&
    !$('remote').hidden&&pipReady&&location.href===pipHome;
}
function showPip(){
  $('pip').hidden=!pipViewer(current);
  $('pip').disabled=!!current?.pip;
}
function resetPip(s,failed=false){
  clearTimeout(s.pipTimer);
  const restore=s.pip&&current===s;
  s.pip=null;$('remote').classList.remove('miniature');
  $('pipStatus').hidden=!failed;
  $('pipStatus').textContent=failed?'Picture-in-picture unavailable. Try again.':'';
  showPip();
  if(restore){window.MUISLinkPointer?.start();window.MUISLinkShortcuts?.start(s);$('pip').focus();}
}
window.muislinkPip=on=>{
  const s=current;
  if(!pipViewer(s)||!s.pip)return false;
  if(on===false){resetPip(s);return true;}
  if(on!==true||s.pip!=='pending'||document.hidden)return false;
  clearTimeout(s.pipTimer);s.pip='active';$('remote').classList.add('miniature');return true;
};
if(window===window.top&&location.href===pipHome&&!bridge)window.addEventListener('message',e=>{
  if(pipPort||location.href!==pipHome||e.source!==null||e.data!=='muislink-pip-v1'||e.ports.length!==1)return;
  const port=pipPort=e.ports[0];
  port.onmessage=event=>{
    if(port!==pipPort||location.href!==pipHome)return;
    if(event.data==='pip:ready'){pipReady=true;showPip();}
    if(event.data==='pip:error'&&pipViewer(current)&&current.pip)resetPip(current,true);
  };
});
$('pip').onclick=e=>{
  const s=current;
  if(!e.isTrusted||!pipViewer(s)||s.pip||document.hidden)return;
  window.MUISLinkPointer?.stop(); // Cancel timers and enqueue a held drag release first.
  if(current!==s)return;
  s.inputEpoch=(s.inputEpoch||0)+1;s.pip='pending';
  window.MUISLinkShortcuts?.stop();$('ime').blur();$('ime').value='';
  window.MUISLinkCommunication?.disableClipboard?.(s);
  if(current!==s)return;
  $('pipStatus').hidden=true;showPip();
  s.pipTimer=setTimeout(()=>{if(current===s&&s.pip==='pending')resetPip(s,true);},5000);
  try{pipPort.postMessage('pip:enter');}catch{resetPip(s,true);}
};
window.addEventListener('pagehide',()=>{pipPort?.close();pipPort=null;pipReady=false;});
function begin(host){
  if(current||host&&!bridge)return;
  if(navigator.onLine===false){notice(offlineMessage(host),true);return;}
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
