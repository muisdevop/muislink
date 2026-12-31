'use strict';
window.MUISLinkTransfers=(()=>{
  const limit=10*1024*1024,chunk=49152;
  let active=null;
  function valid(name,size){
    return Number.isSafeInteger(size)&&size>=0&&size<=limit&&typeof name==='string'&&
      /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N} _.()-]{0,119}$/u.test(name)&&
      !/[ .]$|\.\.|^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(\.|$)/i.test(name)&&new TextEncoder().encode(name).length<=220;
  }
  async function digest(bytes){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
  }
  function node(tag,text=''){
    const el=document.createElement(tag);el.textContent=text;
    if(tag==='button')el.type='button';return el;
  }
  function start(s){
    if(s?.state!=='live'||active?.session===s)return;
    if(active)stop();
    const mobile=window.MUISLinkAndroidFiles;
    const desktop=mobile?null:window.chrome?.webview;
    let pending=null;
    const toggle=node('button','Files'),panel=node('section'),status=node('div'),info=node('div');
    const pick=node('input'),offer=node('button','Offer file'),accept=node('button','Accept file'),cancel=node('button','Cancel transfer'),save=node('button','Save a copy'),meter=node('progress');
    const c=active={session:s,toggle,panel,receive:handle,clear};
    let ready=false,next=0,last=0,t=null,timer,url,busy=false;
    const live=()=>active===c&&s.state==='live'&&s.control===false;
    const current=x=>live()&&x===t;
    const pressure=()=>s.queued>=8||s.ws?.bufferedAmount>=524288;
    function send(action,fields={}){s.send(1,{op:'transfer',version:1,action,id:t?.id,...fields});}
    function render(message){
      status.textContent=message;
      info.textContent=t?`${t.name} · ${t.size.toLocaleString()} bytes`:'';
      pick.hidden=offer.hidden=!!t;pick.disabled=offer.disabled=!ready||busy;
      if(mobile){
        const file=mobile.file(s);
        pick.hidden=true;offer.disabled=offer.disabled||!file;
        offer.textContent=file?'Offer '+file.name:'Choose a file before connecting';
        save.textContent='Disconnect and save a copy';
      }
      accept.hidden=t?.phase!=='incoming';save.hidden=t?.phase!=='verified';cancel.hidden=!t;
      cancel.textContent=!accept.hidden?'Decline':!save.hidden?'Discard':'Cancel transfer';
      meter.hidden=!t||['incoming','offered'].includes(t.phase);
      meter.max=t?.size||1;meter.value=!save.hidden?meter.max:t?.offset||0;
      toggle.textContent=panel.hidden&&t?'Files •':'Files';
    }
    function releaseSave(cancelPending){
      if(pending){
        const listener=pending;pending=null;
        desktop.removeEventListener('message',listener);
        delete panel.dataset.saveUrl;delete panel.dataset.saveSize;delete panel.muisSave;
        save.disabled=false;
        if(cancelPending){try{desktop.postMessage('save:cancel:'+url);}catch{}}
      }
      if(url)URL.revokeObjectURL(url);url=null;
    }
    function watchSave(file,attempt){
      function result(e){
        if(pending!==result||!current(file)||file.phase!=='verified'||url!==attempt)return;
        let message;
        if(e.data==='save:completed:'+attempt)message='Save completed.';
        else if(e.data==='save:cancelled:'+attempt)message='Save cancelled. You can try again.';
        else if(e.data==='save:failed:'+attempt)message='Save failed. Try a new destination.';
        else return;
        releaseSave(false);render(message);
      }
      panel.dataset.saveUrl=attempt;panel.dataset.saveSize=String(file.size);
      pending=result;save.disabled=true;desktop.addEventListener('message',result);
      render('Waiting for Windows to finish saving…');
    }
    function clear(message=''){
      clearTimeout(timer);releaseSave(true);
      if(t)t.bytes=t.file=null;
      t=null;pick.value='';render(message);
    }
    function abort(message='Transfer cancelled.'){
      if(!t)return;
      if(live()&&t.phase!=='verified'&&!pressure())send('cancel');
      clear(message);
    }
    function phase(value){
      t.phase=value;clearTimeout(timer);
      if(value!=='verified')timer=setTimeout(()=>abort('Transfer timed out.'),90000);
    }
    // A single outstanding chunk bounds both the encryption queue and peer buffering.
    async function pump(x){
      phase('sending');
      while(current(x)&&pressure())await new Promise(resolve=>setTimeout(resolve,50));
      if(!current(x))return;
      if(x.offset===x.size){phase('receipt');send('finish',{hash:x.hash});return;}
      const part=x.bytes.subarray(x.offset,x.offset+chunk);
      x.expected=x.offset+part.length;phase('ack');
      send('data',{offset:x.offset,data:btoa(String.fromCharCode(...part))});
    }
    async function processFile(x,reading,hash){
      busy=true;phase('checking');render(reading?'Preparing file…':'Checking SHA-256…');
      try{
        if(reading){
          const buffer=await x.file.arrayBuffer();if(!current(x))return;
          if(buffer.byteLength!==x.size)throw Error();
          x.bytes=new Uint8Array(buffer);x.file=null;
        }
        const result=await digest(x.bytes);if(!current(x))return;
        if(reading){x.hash=result;render('Sending…');await pump(x);}
        else if(result!==hash)abort('Integrity check failed. File discarded.');
        else {phase('verified');send('done');render('SHA-256 matches. Only save files you trust.');}
      }catch{if(current(x))abort('Could not process file.');}
      finally{busy=false;if(active===c&&!t)render(status.textContent);}
    }
    function handle(m){
      if(!live()||m.version!==1)return;
      const {action,id,name,size,offset,data,hash}=m;
      if(action==='hello'){
        if(!ready){ready=true;render('Choose one file up to 10 MiB. The peer must accept it.');}return;
      }
      if(!ready||!Number.isSafeInteger(id)||id<1)return;
      if(action==='offer'){
        if(id<=last||!valid(name,size))return;
        last=id;
        if(t||busy||pressure()){
          if(!pressure())send('cancel',{id});
          if(t?.phase==='offered')clear('Simultaneous offers. Try again.');
          return;
        }
        pick.value='';t={name,size,id,offset:0};phase('incoming');render('Receive this file in memory? Saving is separate.');return;
      }
      if(!t||t.id!==id||t.phase==='verified')return;
      if(action==='cancel'){clear('Peer declined or cancelled.');return;}
      if(action==='accept'&&t.phase==='offered'){void processFile(t,true);return;}
      if(action==='ack'&&t.phase==='ack'&&offset===t.expected){
        meter.value=t.offset=offset;const x=t;pump(x).catch(()=>{if(current(x))abort();});return;
      }
      if(action==='data'&&t.phase==='receiving'&&offset===t.offset){
        const n=Math.min(chunk,t.size-offset);
        if(n&&typeof data==='string'&&data.length===4*Math.ceil(n/3)){
          try{
            const raw=atob(data);
            if(raw.length===n&&btoa(raw)===data){
              for(let i=0;i<n;i++)t.bytes[offset+i]=raw.charCodeAt(i);
              meter.value=t.offset+=n;phase('receiving');send('ack',{offset:t.offset});return;
            }
          }catch{}
        }
      }
      if(action==='finish'&&t.phase==='receiving'&&t.offset===t.size&&typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)){
        void processFile(t,false,hash);return;
      }
      if(action==='done'&&t.phase==='receipt'){clear('Peer verified the file.');return;}
      abort('Invalid transfer packet. File discarded.');
    }
    toggle.id='transferToggle';toggle.className='quiet';panel.id='transferPanel';panel.hidden=true;
    toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-live','polite');
    panel.setAttribute('aria-label','File exchange');panel.tabIndex=-1;
    status.setAttribute('role','status');meter.setAttribute('aria-label','Bytes transferred');
    pick.type='file';pick.setAttribute('aria-label','Choose a local file');
    panel.append(info,status,meter,pick,offer,accept,cancel,save);
    toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));render(status.textContent);(panel.hidden?toggle:panel).focus();};
    panel.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape')toggle.click();};
    toggle.onkeydown=e=>e.stopPropagation();
    offer.onclick=()=>{
      if(!live()||!ready||t||busy)return;
      const file=mobile?mobile.file(s):pick.files[0];
      if(!file||!valid(file.name,file.size)){render('Choose a simple filename and a file up to 10 MiB.');return;}
      if(pressure()){render('Connection busy. Try again.');return;}
      mobile?.consume(s);
      const {name,size}=file;t={file,id:++next,name,size,offset:0};pick.value='';
      phase('offered');render('Waiting for approval…');send('offer',{name,size});cancel.focus();
    };
    accept.onclick=()=>{
      if(!live()||t?.phase!=='incoming')return;
      if(pressure()){render('Connection busy. Try accepting again.');return;}
      try{t.bytes=new Uint8Array(t.size);}catch{abort('Insufficient memory.');return;}
      phase('receiving');render('Receiving…');send('accept');cancel.focus();
    };
    cancel.onclick=()=>{abort();pick.focus();};
    save.onclick=()=>{
      if(!live()||t?.phase!=='verified'||pending)return;
      if(mobile){mobile.save(s,t.name,t.bytes);return;}
      try{
        if(!url)url=URL.createObjectURL(new Blob([t.bytes],{type:'application/octet-stream'}));
        const link=node('a');link.download=t.name;link.href=url;
        if(desktop)watchSave(t,url);
        link.click();
        if(!desktop)render('Save requested. Check downloads before discarding.');
      }catch{releaseSave(true);render('Save unavailable on this device.');}
    };
    if(s.host)document.getElementById('cancel').after(toggle,panel);
    else {const bar=document.getElementById('pointerBar');bar.prepend(toggle);bar.before(panel);}
    mobile?.start(s,()=>{
      if(live())render(t?status.textContent:'File selection expired. You can still receive files.');
    });
    render(live()?'Waiting for compatible peer.':'Start a view-only session to exchange files safely.');
    if(live())send('hello');
  }
  function receive(session,m){
    if(!active||active.session!==session||session.state!=='live'||m?.op!=='transfer')return false;
    active.receive(m);return true;
  }
  function stop(){
    window.MUISLinkAndroidFiles?.stop();
    const c=active;if(!c)return;active=null;c.clear();c.panel.remove();c.toggle.remove();
  }
  return {start,receive,stop};
})();
