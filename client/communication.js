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
    panel.append(log,draft,actions,status);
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
    session.send(1,{op:'communication',version:1});
  }
  function receive(session,m){
    const c=active;
    if(!c||session!==c.session||!live(c)||!m)return false;
    if(m.op==='communication'){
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
    const c=active;if(!c)return;active=null;
    c.draft.value='';c.log.replaceChildren();c.panel.remove();c.toggle.remove();
  }
  return {start,receive,stop};
})();
