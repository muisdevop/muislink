'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(`${__dirname}/../${p}`,'utf8');
const source=read('client/android-files.js'),java=read('android/MainActivity.java');
const home='https://muislink.invalid/';
function fixture(href=home){
  const events={},out=[],form={after(...nodes){this.nodes=nodes;},addEventListener(k,f){this[k]=f;}};
  const window={addEventListener(k,f){events[k]=f;},removeEventListener(k){delete events[k];}};window.top=window;
  let timeout;
  const ctx={window,location:{href},current:null,File,Uint8Array,TextEncoder,btoa,atob,document:{getElementById:()=>form,createElement:()=>({style:{},setAttribute(){}})},setTimeout(f){timeout=f;return 1;},clearTimeout(){timeout=null;}};
  vm.runInNewContext(source,ctx);
  const port={postMessage(s){out.push(JSON.parse(s));},close(){this.closed=true;}};
  const connect=source=>events.message?.({source,data:'muislink-documents-v1',ports:[port]});
  connect({});assert.equal(window.MUISLinkAndroidFiles,undefined);connect(null);
  const api=window.MUISLinkAndroidFiles;
  window.muislinkStop=()=>{api.stop();ctx.current=null;window.muislinkActive=false;};
  const expire=()=>timeout();expire.snapshot=()=>timeout;
  return {ctx,api,form,out,port,events,expire,pending:()=>!!timeout,send:m=>port.onmessage({data:JSON.stringify(m)}),start(control=false){const s=ctx.current={state:'live',host:false,control};window.muislinkActive=true;api.start(s);return s;}};
}
assert.equal(fixture('https://other.invalid/').api,undefined);
async function integrated(){
  const {ctx,form,api,out,send,expire}=fixture(),nodes=[],sent=[];
  const w=ctx.window;
  ctx.crypto=crypto;
  ctx.document.createElement=()=>{const n={append(){},focus(){},setAttribute(){},remove(){this.removed=true;}};nodes.push(n);return n;};
  ctx.document.getElementById=()=>({prepend(){},before(){}});
  vm.runInNewContext(read('client/transfers.js'),ctx);
  const transfers=w.MUISLinkTransfers;
  w.muislinkStop=()=>{transfers.stop();ctx.current=null;w.muislinkActive=false;};
  const receive=(action,id=1,fields={})=>transfers.receive(ctx.current,{op:'transfer',version:1,action,id,...fields});
  function start(){
    nodes.length=sent.length=0;
    const s=ctx.current={state:'live',control:false,host:false,send(k,m){sent.push(m.action);}};
    w.muislinkActive=true;transfers.start(s);transfers.start(s);receive('hello');
    assert.deepEqual(sent,['hello']);assert.equal(nodes[4].hidden,true);return s;
  }
  function prepare(){form.nodes[0].onclick({isTrusted:true});const id=out.at(-1).id;send({op:'meta',id,name:'local.bin',size:0});return id;}
  prepare();ctx.current={state:'opening'};w.muislinkStop();assert.equal(api.file(start()),null);w.muislinkStop();
  const old=prepare();start();assert.equal(nodes[5].disabled,false);const oldOffer=nodes[5];w.muislinkStop();assert.ok(nodes[1].removed);
  const next=start();send({op:'meta',id:old,name:'stale.bin',size:0});oldOffer.onclick();assert.equal(api.file(next),null);assert.deepEqual(sent,['hello']);w.muislinkStop();
  prepare();const sender=start();nodes[5].onclick();assert.deepEqual(sent,['hello','offer']);assert.equal(api.file(sender),null);w.muislinkStop();
  prepare();const receiver=start();assert.equal(nodes[5].textContent,'Offer local.bin');
  expire();assert.equal(api.file(receiver),null);assert.equal(nodes[5].disabled,true);
  assert.doesNotMatch(nodes[5].textContent,/local\.bin/);nodes[5].onclick();assert.deepEqual(sent,['hello']);
  w.muislinkStop();prepare();const receiving=start(),expireSelection=expire.snapshot();
  const save=nodes[8],before=out.length;
  for(const id of [1,2]){
    receive('offer',id,{name:'copy.bin',size:0});save.onclick();nodes[6].onclick();
    receive('finish',id,{hash:id===1?'0'.repeat(64):require('node:crypto').createHash('sha256').digest('hex')});
    save.onclick();assert.equal(out.length,before);
    for(let i=0;i<100&&!['cancel','done'].includes(sent.at(-1));i++)await new Promise(r=>setTimeout(r,2));
    assert.equal(sent.at(-1),id===1?'cancel':'done');
    if(id===1){save.onclick();assert.equal(out.length,before);}
  }
  assert.equal(save.hidden,false);const verified=nodes[2].textContent;expireSelection();
  assert.equal(api.file(receiving),null);assert.equal(nodes[5].disabled,true);assert.doesNotMatch(nodes[5].textContent,/local\.bin/);
  assert.equal(nodes[2].textContent,verified);assert.equal(save.hidden,false);assert.ok(!save.disabled);
  save.onclick();assert.equal(ctx.current,null);assert.ok(nodes[1].removed);
  const request=out.at(-1);assert.equal(request.op,'save');assert.equal(request.size,0);
  send({op:'cancelled',id:request.id});assert.match(form.nodes[2].textContent,/cancelled/);
  assert.equal(api.file(start()),null);save.onclick();assert.equal(out.length,before+1);w.muislinkStop();
}
(async()=>{
  await integrated();
  const f=fixture(),{api,form,out,send,ctx}=f,[pick,discard,status]=form.nodes;
  const open=()=>{pick.onclick({isTrusted:true});assert.equal(out.at(-1).op,'open');return out.at(-1).id;};
  pick.onclick({isTrusted:false});assert.equal(out.length,0);
  let id=open();send({id,op:'cancelled'});assert.equal(f.pending(),false);assert.match(status.textContent,/cancelled/);
  id=open();send({id,op:'meta',name:'a.bin',size:10485761});assert.equal(out.at(-1).op,'cancel');
  id=open();send({id,op:'meta',name:'../x',size:0});assert.equal(out.at(-1).op,'cancel');
  id=open();f.expire();assert.equal(out.at(-1).op,'cancel');
  id=open();send({id:id-1,op:'meta',name:'stale',size:0});assert.equal(pick.disabled,true);
  const bytes=Uint8Array.from({length:49153},(_,i)=>i%251);
  send({id,op:'meta',name:'a.bin',size:bytes.length});
  for(const offset of [0,49152]){
    assert.deepEqual(out.at(-1),{id,op:'pull',offset});send({id,op:'data',offset,data:Buffer.from(bytes.subarray(offset,offset+49152)).toString('base64')});
  }
  assert.equal(out.at(-1).op,'done');const s=f.start();assert.deepEqual(new Uint8Array(await api.file(s).arrayBuffer()),bytes);
  api.consume(s);assert.equal(api.file(s),null);assert.equal(f.pending(),false);
  api.save(s,'b.bin',bytes);assert.equal(ctx.current,null);assert.equal(out.at(-1).op,'save');id=out.at(-1).id;
  for(const offset of [0,49152]){send({id,op:'pull',offset});assert.deepEqual(Buffer.from(out.at(-1).data,'base64'),Buffer.from(bytes.subarray(offset,offset+49152)));}
  send({id,op:'saved'});assert.equal(f.pending(),false);assert.match(status.textContent,/written/);
  id=open();send({id,op:'meta',name:'empty',size:0});const control=f.start(true);assert.equal(api.file(control),null);
  const count=out.length;api.save(control,'x',bytes);assert.equal(out.length,count);ctx.window.muislinkStop();
  id=open();discard.onclick();assert.deepEqual(out.at(-1),{id,op:'cancel'});
  id=open();send({id,op:'meta',name:'x',size:0});send({op:'background'});assert.equal(f.pending(),false);assert.equal(api.file(f.start()),null);
  f.events.pagehide();assert.equal(f.port.closed,true);
  for(const token of ['ACTION_OPEN_DOCUMENT','ACTION_CREATE_DOCUMENT','Uri.parse(HOME)','DocumentsContract.isDocumentUri','fd.getStatSize()!=0','DocumentsContract.deleteDocument','request!=j.request','setAllowContentAccess(false)','setAllowFileAccess(false)'])assert.ok(java.includes(token),token);
  assert.doesNotMatch(java,/takePersistableUriPermission|addJavascriptInterface/);
  assert.doesNotMatch(read('android/AndroidManifest.xml'),/EXTERNAL_STORAGE|READ_MEDIA_/);
  console.log('Android document adapter fixtures and native source guards passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
