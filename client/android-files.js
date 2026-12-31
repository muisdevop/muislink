'use strict';
(()=>{
  const home='https://muislink.invalid/',limit=10485760,chunk=49152;
  if(window!==window.top||location.href!==home)return;
  window.addEventListener('message',function connect(e){
    if(e.data!=='muislink-documents-v1'||e.source!==null||e.ports.length!==1||location.href!==home)return;
    window.removeEventListener('message',connect);
    const port=e.ports[0],form=document.getElementById('joinPane');
    const choose=document.createElement('button'),discard=document.createElement('button'),status=document.createElement('p');
    choose.type=discard.type='button';choose.textContent='Choose file before connecting';discard.textContent='Discard';
    status.setAttribute('role','status');status.style.overflowWrap='anywhere';form.after(choose,discard,status);
    let selected,owner,job,timer,onExpire,seq=0;
    const idle=()=>!current&&!window.muislinkActive&&location.href===home;
    const live=s=>s&&current===s&&s===owner&&!s.host&&s.state==='live'&&s.control===false;
    const send=body=>port.postMessage(JSON.stringify({id:job.id,...body}));
    const hint='One file up to 10 MiB, held in memory for 2 minutes. Offer it manually in view-only mode.';
    function reset(message=hint){
      clearTimeout(timer);if(job)send({op:'cancel'});
      job=selected=null;choose.disabled=false;discard.hidden=true;status.textContent=message;
    }
    function expire(){
      clearTimeout(timer);
      const item=selected||job;
      timer=setTimeout(()=>{
        if(item!==(selected||job))return;
        const notify=selected&&live(owner)?onExpire:null;
        reset('File expired. Check the destination for any partial copy.');
        notify?.();
      },120000);
    }
    function begin(op,name,bytes){
      if(!idle()||document.hidden||job)return;
      reset();job={id:++seq,op,bytes,offset:0};choose.disabled=true;discard.hidden=false;
      status.textContent=op==='open'?'Select a document.':'Disconnected. Choose a new destination. Cancelling discards this copy.';
      expire();send({op,name,size:bytes?.length});
    }
    choose.onclick=e=>{if(e.isTrusted)begin('open');};discard.onclick=()=>reset('Discarded. Check for any partial copy.');
    form.addEventListener('submit',e=>{if(job){e.preventDefault();e.stopImmediatePropagation();status.textContent='Finish or discard the file operation first.';}},true);
    port.onmessage=e=>{
      try{
        const m=JSON.parse(e.data);
        if(m.op==='background'){reset();return;}
        if(!job||m.id!==job.id)return;
        if(!idle())throw Error();
        const j=job;
        if(m.op==='error'||m.op==='cancelled'||m.op==='saved'){
          job=null;reset(m.op==='saved'?'Copy written.':m.op==='cancelled'?'Picker cancelled.':'File operation failed. Check size, name, permissions and any partial copy.');return;
        }
        if(j.op==='save'&&m.op==='pull'&&m.offset===j.offset&&j.offset<j.bytes.length){
          const part=j.bytes.subarray(j.offset,j.offset+chunk);
          send({op:'data',offset:j.offset,data:btoa(String.fromCharCode(...part))});j.offset+=part.length;
          if(j.offset===j.bytes.length)j.bytes=null;
          return;
        }
        if(j.op!=='open')throw Error();
        if(m.op==='meta'&&!j.bytes&&Number.isInteger(m.size)&&m.size>=0&&m.size<=limit&&typeof m.name==='string'&&/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N} _.()-]{0,119}$/u.test(m.name)&&!/[ .]$|\.\.|^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(\.|$)/i.test(m.name)&&new TextEncoder().encode(m.name).length<=220){
          j.bytes=new Uint8Array(m.size);j.name=m.name;
        }else if(m.op==='data'&&j.bytes&&m.offset===j.offset&&typeof m.data==='string'&&m.data.length<=65536){
          const raw=atob(m.data);if(!raw.length||raw.length!==Math.min(chunk,j.bytes.length-j.offset))throw Error();
          for(let i=0;i<raw.length;i++)j.bytes[j.offset++]=raw.charCodeAt(i);
        }else throw Error();
        if(j.offset<j.bytes.length){send({op:'pull',offset:j.offset});return;}
        send({op:'done'});job=null;selected=new File([j.bytes],j.name);choose.disabled=false;
        status.textContent=`${j.name} · ${j.offset} bytes. ${hint}`;expire();
      }catch{reset('Could not prepare file. Use a simple filename and at most 10 MiB.');}
    };
    window.MUISLinkAndroidFiles={
      start(s,refresh){
        if(job||owner&&owner!==s)reset();
        owner=s===current&&s.state==='live'&&s.control===false&&!s.host?s:null;
        onExpire=owner?refresh:null;
        if(!owner)reset();
      },
      file(s){return live(s)?selected:null;},
      consume(s){if(live(s)){selected=null;clearTimeout(timer);discard.hidden=true;status.textContent=hint;}},
      stop(){owner=onExpire=null;reset();},
      save(s,name,bytes){
        if(!live(s)||document.hidden||!(bytes instanceof Uint8Array)||bytes.length>limit)return;
        window.muislinkStop();begin('save',name,bytes);
      }
    };
    window.addEventListener('pagehide',()=>{reset();port.close();},{once:true});reset();
  });
})();
