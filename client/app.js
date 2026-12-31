'use strict';
const $=id=>document.getElementById(id), bridge=window.chrome?.webview;
let current=null,sharing=!!bridge,server='ws://127.0.0.1:8787',relay=false;
try{server=localStorage.getItem('muislink.server')||server;relay=localStorage.getItem('muislink.relay')==='true';}catch{}
window.muislinkActive=false;
function notice(text='',error=false){$('notice').hidden=!text;$('notice').textContent=text;$('notice').className=error?'error':'';}
function tab(host){sharing=!!bridge&&host;$('sharePane').hidden=!sharing;$('joinPane').hidden=sharing;$('shareTab').setAttribute('aria-pressed',sharing);$('joinTab').setAttribute('aria-pressed',!sharing);notice();}
$('tabs').hidden=!bridge;tab(sharing);
$('shareTab').onclick=()=>tab(true);$('joinTab').onclick=()=>tab(false);
function endpoint(raw){
  let u;try{u=new URL(raw.trim());}catch{throw Error('Enter a valid server address.');}
  if(u.username||u.password||u.search||u.hash||!['/','/v1'].includes(u.pathname)||!(u.protocol==='wss:'||(u.protocol==='ws:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Error('Use wss:// for remote servers or ws://127.0.0.1:8787 for local testing.');
  return u.origin;
}
function config(open){$('config').hidden=!open;$('start').hidden=open;$('settings').setAttribute('aria-expanded',open);$('endpoint').value=server;$('forceRelay').checked=relay;notice();}
$('settings').onclick=()=>config($('config').hidden);
$('save').onclick=()=>{
  try{server=endpoint($('endpoint').value);}catch(e){notice(e.message,true);return;}
  relay=$('forceRelay').checked;try{localStorage.setItem('muislink.server',server);localStorage.setItem('muislink.relay',String(relay));}catch{}
  config(false);notice('Server settings saved.');
};
function wait(title,txt){$('waitTitle').textContent=title;$('waitText').textContent=txt;}
function stop(reason='Session ended.',error=false){
  const s=current;if(!s)return;current=null;window.muislinkActive=false;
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
$('copyBtn').onclick=async()=>{
  const t=$('invite').textContent;if(!t)return;
  try{await navigator.clipboard.writeText(t);$('copyLabel').textContent='Copied';}
  catch{const r=document.createRange();r.selectNodeContents($('invite'));getSelection().removeAllRanges();getSelection().addRange(r);notice('Invite selected. Press Ctrl+C to copy.');}
};
function request(mode){const s=current;if(s?.state!=='ask'||!s.host)return;s.state='consent';s.requested=mode;$('approval').hidden=true;wait('Confirm on this PC','Review the Windows prompt to start sharing your primary display.');bridge.postMessage('request:'+mode);}
$('viewOnly').onclick=()=>request('view');$('control').onclick=()=>request('control');
const errors={busy:'This invite is already in use.',invalid:'Invalid request.',expired:'The invite or session expired.',unavailable:'Invite not found or already in use. Ask for a new code.',capacity:'The server is busy. Try again shortly.'};
class Session {
  constructor(host,code){this.host=host;this.code=code;this.state='opening';this.queued=0;this.out=Promise.resolve();this.in=Promise.resolve();this.last=Date.now();this.fallback=relay;}
  fail(reason){if(current===this)stop(reason,true);}
  async start(){
    this.crypto=await MUISLinkWire.session(this.code,this.host);if(current!==this)return;
    const ws=this.ws=new WebSocket(endpoint(server)+'/v1');ws.binaryType='arraybuffer';
    ws.onopen=()=>{if(current===this)ws.send(JSON.stringify({op:this.host?'create':'join',room:this.crypto.room}));};
    ws.onmessage=e=>{if(current!==this)return;this.in=this.in.then(()=>this.receive(e.data)).catch(()=>this.fail('Session authentication failed. Request a new invite.'));};
    ws.onclose=()=>{if(current===this)this.in.finally(()=>this.fail(this.state==='opening'?'Cannot reach the server. Check the server address and start MUISLinkServer.':'Connection closed. Create a fresh invite to reconnect.'));};
    this.watch=setInterval(()=>{
      if(current!==this)return;
      if(this.state==='opening'&&Date.now()-this.last>12000)this.fail('Connection timed out. Check the server address.');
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
        this.fallback=this.fallback||m.relay===true;this.state='ask';wait('Someone wants to connect','Only approve if you know who has your invite. The viewer will see everything on your primary screen.');$('approval').hidden=false;$('cancel').textContent='Decline';return;
      }
      if(!this.host&&m.op==='deny'){stop('The host declined your request.');return;}
      if(!this.host&&m.op==='allow'&&['control','view'].includes(m.mode)){this.fallback=this.fallback||m.relay===true;this.live(m.mode);return;}
    }
    if(this.state!=='live')throw Error();
    if(kind===1)await this.media.signal(m);
    if(kind===2&&!this.host)await this.media.frame(m);
    if(kind===3&&this.host)this.input(m);
  }
  live(mode){
    this.state='live';this.last=Date.now();this.control=mode==='control';this.media=new MediaRoute(this,this.ice,this.fallback);
    if(this.host){
      this.send(1,{op:'allow',mode,relay:this.fallback});$('cancel').textContent='Stop sharing';
      wait('Sharing this screen','');this.route('Relay');this.capture();
    }else{
      $('home').hidden=true;$('remote').hidden=false;$('keys').hidden=!this.control;$('access').textContent=this.control?'In control':'View only';this.route('Relay');$('stage').focus();
    }
  }
  route(text){
    if(this.host)$('waitText').textContent=(this.control?'Mouse and keyboard enabled':'Viewing only')+' · '+text+'. Press Ctrl+Alt+End to stop.';
    else $('route').textContent=text;
  }
  capture(){if(current===this&&this.state==='live')bridge.postMessage('capture');}
  async frame(base64){
    const start=performance.now();const binary=atob(base64),bytes=new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
    await this.media.frame(bytes);
    if(current===this)this.grab=setTimeout(()=>this.capture(),Math.max(10,(this.media.rtcLive?67:108)-(performance.now()-start)));
  }
  input(m){
    if(current!==this||!this.host||this.state!=='live'||!this.control||!m)return;
    if(m.t==='p'&&[m.x,m.y].every(n=>Number.isInteger(n)&&n>=0&&n<=65535)&&Number.isInteger(m.b)&&m.b>=0&&m.b<=5)bridge.postMessage(`p:${m.x}:${m.y}:${m.b}`);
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
    endpoint(server);const code=host?MUISLinkWire.invite():MUISLinkWire.normalize($('code').value);
    const s=current=new Session(host,code);window.muislinkActive=true;notice();$('settings').disabled=true;$('start').hidden=true;$('waiting').hidden=false;wait('Connecting…','Opening a secure session.');s.start().catch(()=>s.fail('Could not start the session. Check the server and system WebView.'));
  }catch(e){notice(e.message,true);}
}
$('create').onclick=()=>begin(true);$('joinPane').onsubmit=e=>{e.preventDefault();begin(false);};
function input(m){const s=current;if(s&&!s.host&&s.state==='live'&&s.control)s.media.input(m);}
const stage=$('stage');let pointer=null,lastPoint={x:32768,y:32768},lastMove=0;
function coords(e,clamp=false){
  const el=$('video').hidden?$('still'):$('video'),w=el.videoWidth||el.width,h=el.videoHeight||el.height;if(!w||w<2||!h)return;
  const r=stage.getBoundingClientRect(),scale=Math.min(r.width/w,r.height/h);
  const x=(e.clientX-r.left-(r.width-w*scale)/2)/(w*scale),y=(e.clientY-r.top-(r.height-h*scale)/2)/(h*scale);
  if(!clamp&&(x<0||x>1||y<0||y>1))return;
  const norm=n=>Math.round(Math.max(0,Math.min(1,n))*65535);return {x:norm(x),y:norm(y)};
}
function mouse(p,b){if(p){lastPoint=p;input({t:'p',...p,b});}}
stage.oncontextmenu=e=>e.preventDefault();
stage.onpointerdown=e=>{if(pointer!==null||!current?.control)return;const p=coords(e);if(!p)return;e.preventDefault();stage.focus();if(e.button===2){mouse(p,3);return;}if(e.button!==0)return;pointer=e.pointerId;stage.setPointerCapture(pointer);mouse(p,1);};
stage.onpointermove=e=>{if(!current?.control||(pointer!==null&&e.pointerId!==pointer)||performance.now()-lastMove<24)return;lastMove=performance.now();mouse(coords(e,pointer!==null),0);};
stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=e=>{if(pointer!==e.pointerId)return;pointer=null;mouse(coords(e,true)||lastPoint,2);};
stage.onwheel=e=>{e.preventDefault();mouse(coords(e),e.deltaY<0?4:5);};
$('right').onclick=()=>mouse(lastPoint,3);document.querySelectorAll('[data-wheel]').forEach(el=>el.onclick=()=>mouse(lastPoint,+el.dataset.wheel));
document.querySelectorAll('[data-key]').forEach(el=>el.onclick=()=>input({t:'k',k:+el.dataset.key}));
$('keyboard').onclick=()=>{$('ime').focus();};
$('ime').oninput=e=>{if(e.isComposing)return;const s=e.target.value;e.target.value='';if(s)input({t:'t',s:s.slice(0,128)});};
$('ime').onbeforeinput=e=>{if(e.inputType==='deleteContentBackward'){e.preventDefault();input({t:'k',k:8});}};
document.addEventListener('keydown',e=>{
  if(!current?.control||current.host||current.state!=='live'||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
  if(e.target===$('ime')&&e.key!=='Enter')return;
  if(e.target.tagName==='BUTTON'&&['Enter',' '].includes(e.key))return;
  const k={Backspace:8,Tab:9,Enter:13,Escape:27,PageUp:33,PageDown:34,End:35,Home:36,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Delete:46}[e.key];
  if(k){e.preventDefault();input({t:'k',k});}else if([...e.key].length===1){e.preventDefault();input({t:'t',s:e.key});}
});
