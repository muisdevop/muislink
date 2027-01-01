'use strict';
// node tests/session-stalls.cjs — synthetic timers, native bridge and authenticated packet boundary.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=['media','app'].map(name=>fs.readFileSync(path.join(__dirname,'../client',name+'.js'),'utf8')).join('\n');
async function fixture(host){
  let now=0,emit;
  const timers=new Set(),audit=[],nodes={};
  const node=id=>nodes[id]??={setAttribute(){},focus(){},getContext:()=>({drawImage(){}})};
  const timer=fn=>{timers.add(fn);return fn;};
  const clear=fn=>timers.delete(fn);
  const window={addEventListener(){},chrome:{webview:{addEventListener:(_,fn)=>emit=data=>fn({data}),postMessage:m=>audit.push(m)}}};
  const context=vm.createContext({window,document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){}},navigator:{},Date:{now:()=>now},performance:{now:()=>now},setInterval:timer,setTimeout:timer,clearInterval:clear,clearTimeout:clear,atob,Blob,
    createImageBitmap:async()=>({width:10,height:10,close(){}}),
    WebSocket:class {static OPEN=1;readyState=1;bufferedAmount=0;send(){}close(){this.readyState=3;}},
    MUISLinkWire:{session:async()=>({open:async packet=>packet,seal:async()=>new Uint8Array()})}});
  const s=vm.runInContext(source+`\nwindow.muislinkActive=true;current=new Session(${host},'test');`,context);
  await s.start();s.fallback=true;
  if(host)s.registration({op:'ready'});
  s.registration({op:'paired'});
  if(host){
    await s.receive([1,{op:'hello'}]);node('control').onclick();
    assert.deepEqual(audit,['request:control']);emit('allow:control');
    assert.equal(audit.at(-1),'capture');
  }else await s.receive([1,{op:'allow',mode:'control'}]);
  async function tick(){now+=3000;await s.receive([4,{op:'alive'}]);s.watch();await s.out;}
  function clean(){
    assert.equal(window.muislinkActive,false,'heartbeats must not keep stalled sharing active');
    assert.equal(timers.size,0);assert.equal(s.crypto,null);assert.equal(s.ws.readyState,3);
    assert.match(node('notice').textContent,/new invite/i);
    if(host){s.input({t:'k',k:13});assert.equal(audit.at(-1),'stop');}
  }
  return {s,window,tick,clean,emit,timers};
}
for(const host of [true,false])test(host?'missing capture callback':'relay stops painting',async()=>{
  const f=await fixture(host);
  if(!host)await f.s.media.frame(new Uint8Array([1]));
  for(let i=0;i<5;i++)await f.tick();
  assert.equal(f.window.muislinkActive,true);
  await f.tick();f.clean();
});
test('WebRTC fallback gets a fresh relay window even before the first paint',async()=>{
  const f=await fixture(false);
  f.s.media.setRoute(true);
  for(let i=0;i<6;i++)await f.tick();
  assert.equal(f.window.muislinkActive,true);
  f.s.media.setRoute(false);
  for(let i=0;i<5;i++)await f.tick();
  assert.equal(f.window.muislinkActive,true);
  await f.tick();f.clean();
});
test('regular capture and paint survive 24 seconds, then stop cleanly',async()=>{
  for(const host of [true,false]){
    const f=await fixture(host);
    for(let i=0;i<8;i++){
      if(host){await f.s.frame('AQ==');f.timers.delete(f.s.grab);f.s.grab();}
      else await f.s.media.frame(new Uint8Array([1]));
      await f.tick();assert.equal(f.window.muislinkActive,true);
    }
    f.window.muislinkStop();f.clean();
  }
});
