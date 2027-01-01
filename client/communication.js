'use strict';
window.MUISLinkCommunication=(()=>{
  const limits={chat:2048,sharedText:16384};
  let active=null;
  function node(tag,text=''){
    const el=document.createElement(tag);el.textContent=text;
    if(tag==='button')el.type='button';
    return el;
  }
  function valid(op,text){
    return typeof text==='string'&&text.length<=limits[op]&&!!text.trim()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]/u.test(text);
  }
  function admit(times){
    const now=performance.now();
    while(times.length&&now-times[0]>=10000)times.shift();
    if(times.length>=8)return false;
    times.push(now);return true;
  }
  function live(c){return active===c&&c.session.state==='live';}
  function show(c,m,mine){
    const shared=m.op==='sharedText',row=node('div'),body=node('div',m.text);
    row.className=mine?'mine':'peer';body.dir='auto';body.className='commText';
    row.append(node('strong',(mine?'You':c.session.host?'Viewer':'Host')+(shared?' shared text':'')),body);
    if(shared&&!mine){
      const copy=node('button','Copy text');row.append(copy);
      copy.onclick=async()=>{
        if(!live(c)||!row.isConnected)return;
        try{
          await navigator.clipboard.writeText(body.textContent);
          if(live(c))c.status.textContent='Copied to this device.';
        }catch{
          if(!live(c)||!row.isConnected)return;
          const range=document.createRange();range.selectNodeContents(body);
          const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
          c.status.textContent='Text selected. Use Copy or Ctrl+C.';
        }
      };
    }
    const log=c.log,follow=mine||log.scrollHeight-log.scrollTop-log.clientHeight<24;
    log.append(row);if(log.childElementCount>60)log.firstElementChild.remove();
    if(follow)log.scrollTop=log.scrollHeight;
    if(!mine&&c.panel.hidden)c.toggle.textContent='Chat •';
  }
  function send(c,op){
    if(!live(c)||!c.ready)return;
    const text=c.draft.value;
    if(!valid(op,text)){
      c.status.textContent=text.length>limits[op]?`Limit ${limits[op]} characters. Shorten the text.`:'Enter valid, nonempty text.';return;
    }
    if(!admit(c.out)){c.status.textContent='Sending too fast. Try again in a few seconds.';return;}
    const m={op,id:++c.next,text};
    c.session.send(1,m);
    if(!live(c))return;
    show(c,m,true);c.draft.value='';c.status.textContent='';
  }
  // Bind once at page load. Native readiness can precede the first session.
  const home='https://muislink.invalid/';
  let bridge=null,android=false,available=false,draining=false,generation=0;
  function bind(port,mobile){
    bridge=port;android=mobile;
    const listener=e=>{if(bridge===port&&(!mobile||location.href===home))nativeMessage(e.data);};
    if(mobile)port.onmessage=listener;
    else port.addEventListener('message',listener);
  }
  const desktop=window.chrome?.webview;
  if(desktop?.postMessage&&desktop.addEventListener)bind(desktop,false);
  else if(window===window.top&&location.href===home)window.addEventListener('message',e=>{
    if(!bridge&&location.href===home&&e.source===null&&e.data==='muislink-clipboard-v1'&&e.ports.length===1)bind(e.ports[0],true);
  });
  window.addEventListener('pagehide',()=>{stop();if(android){bridge?.close();bridge=null;available=false;draining=false;}});
  function post(message){
    try{if(android&&location.href!==home)return false;bridge.postMessage('clipboard:'+message);return true;}
    catch{return false;}
  }
  function paired(c){return live(c)&&c.clip.on&&c.clip.peerOn;}
  window.muislinkClipboardRequested=()=>!!(active&&live(active)&&active.clip.pending);
  window.muislinkClipboardAllowed=()=>!!(active&&paired(active));
  function render(c){
    const b=c.clip,busy=b.pending||b.on,sync=paired(c);
    b.button.disabled=!busy&&(!available||draining||!b.support);
    b.button.textContent=(b.pending?'Cancel':b.on?'Disable':'Enable')+' clipboard sync (both directions)';
    b.button.setAttribute('aria-pressed',String(b.on));
    c.toggle.dataset.sync=sync?'on':'off';
    c.toggle.title=sync?'Chat · Clipboard sync on in both directions':'Chat';
    b.status.textContent=(b.error?'Clipboard error. Sync off.':!available?'Sync unavailable.':draining?'Stopping sync…':!b.support?'Sync off. Waiting for a compatible device.':b.pending?'Confirm on this device.':sync?'Sync on. New copies replace plain text on the other device.':b.on?'Waiting for the other device to enable sync.':b.peerOn?'Other device ready. Sync off here.':'Sync off. Both devices must opt in.')+
      (b.limited?' Some copies skipped due to rate limits.':'');
    b.hint.textContent=(android?'Keep MUISLink in focus on Android. ':'')+'Only new plain text copies are shared. Use Share text for manual sharing.';
  }
  function advertise(c){
    if(!live(c)||!available||c.clip.advertised)return;
    c.clip.advertised=true;c.session.send(1,{op:'communication',version:1,clipboard:1});
  }
  function announce(c){
    const b=c.clip;b.epoch=++generation;
    c.session.send(1,{op:'clipboardState',epoch:b.epoch,on:b.on});
  }
  function revoke(c,disable=true,error=false){
    const b=c.clip,wasOn=b.on,busy=wasOn||b.pending;
    b.pending=b.on=b.limited=false;b.error=error;b.lastText=null;
    // The ordered disabled acknowledgement fences untagged native callbacks.
    if(busy&&disable){draining=true;if(!post('disable')){available=false;draining=false;}}
    if(wasOn&&live(c))announce(c);
    if(live(c))render(c);
  }
  function setupClipboard(c){
    const box=node('div'),button=node('button'),status=node('div'),hint=node('small');
    const b=c.clip={button,status,hint,on:false,pending:false,peerOn:false,peer:0,epoch:0,last:0,next:0,in:[],out:[]};
    box.className='commClipboard';status.setAttribute('role','status');box.append(button,status,hint);c.panel.append(box);
    button.onclick=e=>{
      if(!e.isTrusted||!live(c)||c.session.pip||button.disabled)return;
      if(b.pending||b.on){revoke(c);return;}
      b.error=false;b.pending=true;render(c);
      if(!post('enable'))revoke(c,false,true);
    };
    render(c);
  }
  function nativeMessage(data){
    const c=active;
    if(data==='clipboard:ready'){available=true;if(c&&live(c)){render(c);advertise(c);}return;}
    if(data==='clipboard:disabled'){
      draining=false;if(c&&live(c))revoke(c,false,c.clip.error);return;
    }
    if(!c||!live(c)||draining||typeof data!=='string')return;
    const b=c.clip;
    if(data==='clipboard:error'){revoke(c,true,true);return;}
    if(data==='clipboard:enabled'&&b.pending){b.pending=false;b.on=true;render(c);announce(c);return;}
    if(!paired(c)||!data.startsWith('clipboard:changed:')||data.length>65536+18)return;
    let text;
    try{
      const payload=data.slice(18),raw=atob(payload);
      if(btoa(raw)!==payload)return;
      text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(raw,ch=>ch.charCodeAt(0)));
    }catch{return;}
    if(!valid('sharedText',text)||text===b.lastText)return;
    if(!admit(b.out)){b.limited=true;render(c);return;}
    const {epoch,peer}=b;b.lastText=text;
    c.session.send(1,{op:'clipboardText',epoch,peer,id:++b.next,text},()=>paired(c)&&b.epoch===epoch&&b.peer===peer);
  }
  function clipboardPacket(c,m){
    const b=c.clip;
    if(!b.support||!b.advertised||!Number.isSafeInteger(m.epoch)||m.epoch<=0)return;
    if(m.op==='clipboardState'){
      if(typeof m.on!=='boolean'||m.epoch<=b.peer)return;
      const lost=b.peerOn&&!m.on;
      b.peer=m.epoch;b.peerOn=m.on;b.lastText=null;
      if(lost)revoke(c);else render(c);
      return;
    }
    if(!paired(c)||m.epoch!==b.peer||m.peer!==b.epoch||!Number.isSafeInteger(m.id)||m.id<=b.last||!valid('sharedText',m.text))return;
    b.last=m.id;if(m.text===b.lastText)return;
    if(!admit(b.in)){b.limited=true;render(c);return;}
    const payload=btoa(String.fromCharCode(...new TextEncoder().encode(m.text)));
    if(payload.length>65536)return;
    // Native may suppress its own echo. A later distinct copy supersedes this value.
    b.lastText=m.text;
    if(!post('write:'+payload))revoke(c,true,true);
  }
  function start(session){
    if(session?.state!=='live'||active?.session===session)return;
    stop();
    const toggle=node('button','Chat'),panel=node('div'),log=node('div'),draft=node('textarea');
    const status=node('div','Waiting for chat support. Both devices need a compatible version.');
    const chat=node('button','Send chat'),share=node('button','Share text'),actions=node('div');
    const c=active={session,toggle,panel,log,draft,status,chat,share,in:[],out:[],next:0,last:0,ready:false};
    toggle.id='commToggle';toggle.className='quiet';toggle.setAttribute('aria-controls','commPanel');toggle.setAttribute('aria-expanded','false');
    panel.hidden=true;panel.id='commPanel';panel.setAttribute('role','region');panel.setAttribute('aria-label','Session chat');
    log.className='commLog';log.setAttribute('role','log');log.tabIndex=0;
    draft.rows=2;draft.placeholder='Type or paste text';draft.setAttribute('aria-label','Session message');
    draft.autocomplete='off';draft.spellcheck=false;draft.setAttribute('autocorrect','off');
    draft.disabled=chat.disabled=share.disabled=true;
    status.setAttribute('role','status');actions.className='commActions';actions.append(chat,share);
    panel.append(log,draft,actions,status);setupClipboard(c);
    toggle.onclick=()=>{
      panel.hidden=!panel.hidden;toggle.textContent='Chat';toggle.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden){log.scrollTop=log.scrollHeight;if(c.ready)draft.focus();}
      else toggle.focus();
    };
    // The viewer forwards document keydown events to the remote desktop.
    panel.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'&&!e.isComposing)toggle.click();};
    chat.onclick=()=>send(c,'chat');share.onclick=()=>send(c,'sharedText');
    if(session.host)document.getElementById('cancel').after(toggle,panel);
    else {const bar=document.getElementById('pointerBar');bar.prepend(toggle);bar.before(panel);}
    if(available)advertise(c);
    else session.send(1,{op:'communication',version:1});
  }
  function receive(session,m){
    const c=active;
    if(!c||session!==c.session||!live(c)||!m)return false;
    if(m.op==='clipboardState'||m.op==='clipboardText'){clipboardPacket(c,m);return true;}
    if(m.op==='communication'){
      if(m.version===1&&m.clipboard===1){c.clip.support=true;render(c);}
      if(m.version===1&&!c.ready){
        c.ready=true;c.draft.disabled=c.chat.disabled=c.share.disabled=false;
        c.status.textContent='Shared text can be copied manually. Messages clear when the session ends.';
      }
      return true;
    }
    if(m.op!=='chat'&&m.op!=='sharedText')return false;
    // Kind 1 is ordered, so one high-water mark covers both operations.
    if(!c.ready||!Number.isSafeInteger(m.id)||m.id<=c.last||!valid(m.op,m.text))return true;
    c.last=m.id;
    if(admit(c.in))show(c,m,false);
    else c.status.textContent='Some incoming messages were dropped due to the rate limit.';
    return true;
  }
  function stop(){
    const c=active;if(!c)return;active=null;revoke(c);
    c.draft.value='';c.log.replaceChildren();c.panel.remove();c.toggle.remove();
  }
  function disableClipboard(session){if(active?.session===session&&active)revoke(active);}
  return {start,receive,stop,disableClipboard};
})();
