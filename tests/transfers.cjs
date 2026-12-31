// node tests/transfers.cjs — synthetic DOM and local encrypted packet loopback.
'use strict';
const assert=require('node:assert/strict');
const wire=require('../client/wire.js');
const source=require('node:fs').readFileSync(require.resolve('../client/transfers.js'),'utf8');
const max=10*1024*1024;
function peer(host,control=false,native=null){
  const nodes=[],sent=[],saved=[];
  let blob,revoked=0;
  function createElement(tag){
    const el={tag,dataset:{},append(){},after(){},before(){},prepend(){},focus(){},setAttribute(){},remove(){this.removed=true;},click(){
      if(tag==='a'){
        saved.push(blob);
        native?.clicks.push([this.href,nodes[1].dataset.saveUrl,nodes[1].dataset.saveSize,nodes[8].hidden,nodes[8].disabled,nodes[8].textContent]);
      }else this.onclick();
    }};
    nodes.push(el);return el;
  }
  const window=native?{chrome:{webview:native}}:{},document={createElement,getElementById:()=>createElement('div')};
  require('node:vm').runInNewContext(source,{window,document,crypto,TextEncoder,Blob,btoa,atob,setTimeout,clearTimeout,URL:{createObjectURL(b){blob=b;return native?'blob:https://muislink.invalid/'+(++native.serial):'blob:test';},revokeObjectURL(url){revoked++;native?.events.push('revoke:'+url);}}});
  const api=window.MUISLinkTransfers,s={host,control,state:'live',queued:0,ws:{bufferedAmount:0},send(k,m){assert.equal(k,1);sent.push(m);}};
  api.start(s);api.start(s);
  const [toggle,panel,status,info,pick,offer,accept,cancel,save,meter]=nodes;
  toggle.click();
  let reads=0;
  return {s,sent,saved,panel,pick,accept,cancel,save,meter,status,reads:()=>reads,revoked:()=>revoked,
    choose(bytes){pick.files=[{name:'sample.bin',size:bytes.length,arrayBuffer(){reads++;return bytes.buffer;}}];offer.click();},
    recv(m){return api.receive(s,m);},stop(){api.stop();api.stop();assert.ok(panel.removed&&toggle.removed);assert.equal(info.textContent,'');assert.equal(pick.value,'');}};
}
const packet=(action,fields={})=>({op:'transfer',version:1,id:1,action,...fields});
async function take(p,action){
  for(let i=0;i<500&&!p.sent.length;i++)await new Promise(r=>setTimeout(r,5));
  const m=p.sent.shift();assert.equal(m?.action,action);return m;
}
async function transfer(host,size,interrupt=false){
  const a=peer(host),b=peer(!host),code=wire.invite();
  try{
    a.codec=await wire.session(code,host);b.codec=await wire.session(code,!host);
    async function pass(from,to,action){
      const m=await take(from,action),sealed=await from.codec.seal(1,m);
      assert.ok(sealed.length<67000);const [kind,body]=await to.codec.open(sealed);
      assert.equal(kind,1);assert.ok(to.recv(body));
    }
    await pass(a,b,'hello');await pass(b,a,'hello');
    const bytes=Uint8Array.from({length:size},(_,i)=>(i*17+(i>>>12))&255);
    a.choose(bytes);await pass(a,b,'offer');assert.equal(a.reads(),0);assert.equal(a.sent.length,0);assert.equal(b.accept.hidden,false);
    b.accept.click();a.s.ws.bufferedAmount=600000;await pass(b,a,'accept');
    await new Promise(r=>setTimeout(r,60));assert.equal(a.sent.length,0);a.s.ws.bufferedAmount=0;
    for(let offset=0;offset<size;offset+=49152){
      await pass(a,b,'data');assert.equal(a.sent.length,0);
      if(interrupt){b.cancel.click();await pass(b,a,'ack');await pass(b,a,'cancel');
        while(a.sent.length)await pass(a,b,'data');assert.ok(b.save.hidden&&a.cancel.hidden);assert.equal(b.saved.length,0);return;}
      await pass(b,a,'ack');
    }
    await pass(a,b,'finish');await pass(b,a,'done');assert.equal(b.saved.length,0);assert.equal(b.save.hidden,false);
    b.save.click();assert.equal(b.saved.length,1);assert.ok(Buffer.from(await b.saved[0].arrayBuffer()).equals(Buffer.from(bytes)));
  }finally{a.stop();b.stop();}
  assert.equal(b.revoked(),1);
}
async function invalid(){
  const blocked=peer(true,true);assert.equal(blocked.sent.length,0);blocked.recv(packet('hello'));assert.ok(blocked.pick.disabled);blocked.stop();
  const p=peer(false);
  try{
    await take(p,'hello');assert.equal(p.recv({op:'chat'}),false);
    const offer=packet('offer',{name:'test.bin',size:1});
    p.recv({...packet('hello'),version:2});p.recv(offer);assert.ok(p.pick.disabled&&p.accept.hidden);
    p.recv(packet('hello'));
    for(const name of ['../x','C:\\x','NUL.txt','com1 .txt','x:ads','a\u202eb','x.','x'.repeat(121),null])p.recv({...offer,name});
    for(const size of [-1,1.2,max+1,'1'])p.recv({...offer,size});assert.ok(p.accept.hidden);
    p.recv(offer);p.recv(offer);p.cancel.click();await take(p,'cancel');p.recv(offer);assert.ok(p.accept.hidden);
    for(const [i,mode] of ['early','duplicate','order','base64','large','hash','disconnect'].entries()){
      const id=i+2,data=packet('data',{id,offset:0,data:'AQ=='});p.recv({...offer,id});assert.equal(p.accept.hidden,false);
      if(mode!=='early'){p.accept.click();await take(p,'accept');}
      if(mode==='disconnect')break;
      if(mode==='duplicate'||mode==='hash'){p.recv(data);await take(p,'ack');}
      if(mode==='hash')p.recv(packet('finish',{id,hash:'0'.repeat(64)}));
      else if(mode==='order')p.recv({...data,offset:1});
      else if(mode==='base64')p.recv({...data,data:'!!!!'});
      else if(mode==='large')p.recv({...data,data:'A'.repeat(65540)});
      else p.recv(data);
      await take(p,'cancel');assert.ok(p.save.hidden&&p.cancel.hidden);assert.equal(p.saved.length,0);
    }
  }finally{p.stop();}
  assert.equal(p.recv(packet('hello')),false);
}
async function windowsSave(){
  const listeners=new Set(),events=[],clicks=[];
  const native={events,clicks,serial:0,addEventListener(k,f){assert.equal(k,'message');listeners.add(f);},removeEventListener(k,f){assert.equal(k,'message');listeners.delete(f);},postMessage(m){events.push(m);}};
  const emit=data=>{for(const f of listeners)f({data});};
  let stale,previous;
  for(const host of [true,false]){
    const p=peer(host,false,native);
    try{
      await take(p,'hello');p.recv(packet('hello'));p.recv(packet('offer',{name:'copy.bin',size:1}));
      const count=clicks.length;p.save.click();assert.equal(clicks.length,count);
      p.accept.click();await take(p,'accept');p.recv(packet('data',{offset:0,data:'AQ=='}));await take(p,'ack');
      p.recv(packet('finish',{hash:require('node:crypto').createHash('sha256').update(Buffer.from([1])).digest('hex')}));await take(p,'done');
      for(const outcome of ['cancelled','failed','completed','pending']){
        const before=clicks.length;p.save.click();const url=clicks.at(-1)[0];
        assert.deepEqual(clicks.at(-1),[url,url,'1',false,true,'Save a copy']);assert.notEqual(url,previous);
        assert.equal(listeners.size,1);p.save.click();assert.equal(clicks.length,before+1);
        const waiting=p.status.textContent;
        for(const data of [null,{},'save:completed:'+previous,'save:completed:'+url+'x','save:unknown:'+url])emit(data);
        stale?.({data:'save:completed:'+url});assert.equal(p.status.textContent,waiting);assert.ok(p.save.disabled);
        previous=url;p.panel.muisSave={session:p.s};
        if(outcome==='pending'){
          stale=[...listeners][0];if(host)p.cancel.click();else p.stop();
          assert.deepEqual(events.slice(-2),['save:cancel:'+url,'revoke:'+url]);
          const after=p.status.textContent;stale({data:'save:completed:'+url});assert.equal(p.status.textContent,after);
        }else{
          emit('save:'+outcome+':'+url);assert.match(p.status.textContent,new RegExp(outcome,'i'));
          assert.equal(p.save.disabled,false);assert.equal(events.at(-1),'revoke:'+url);
        }
        assert.deepEqual(p.panel.dataset,{});assert.equal(p.panel.muisSave,undefined);assert.equal(listeners.size,0);
      }
    }finally{p.stop();}
    assert.equal(p.revoked(),4);
  }
}
(async()=>{
  await windowsSave();await invalid();await transfer(true,100000,true);
  for(const host of [true,false])for(const size of [0,max])await transfer(host,size);
  console.log('Transfer checks passed: encrypted loopback both ways, empty and 10 MiB, consent, pressure, rejection, cancellation and cleanup.');
})().catch(e=>{console.error(e.name,e.stack.split('\n').filter(line=>line.includes('transfers.cjs:')).map(line=>line.match(/transfers.cjs:\d+/)?.[0]));process.exitCode=1;});
