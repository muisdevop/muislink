'use strict';
// node --test tests/input-order.cjs. Synthetic peers, no desktop or network.
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const read=name=>fs.readFileSync(require.resolve('../client/'+name+'.js'),'utf8');
const app=read('app');
const down={t:'p',x:1,y:2,b:1},move={...down,x:3,b:0},up={...move,b:2};
function fixture(t,host=false){
 const late=[],seen=[],canvas={getContext(){},captureStream(){return {getVideoTracks:()=>[{}],getTracks:()=>[]}}};
 const dc={readyState:'open',bufferedAmount:0,send(s){late.push(JSON.parse(s))}};
 const context=vm.createContext({document:{getElementById:()=>canvas},setInterval(){},clearInterval(){},
  RTCPeerConnection:class {createDataChannel(){throw Error('legacy viewer could split input')} addTrack(){} close(){}}});
 const {MediaRoute,Session}=vm.runInContext(read('media')+'\nlet current,relay=false;\n'+app.slice(app.indexOf('class Session {'),app.indexOf('if(bridge)bridge.addEventListener'))+'\n;({MediaRoute,Session})',context);
 const s=new Session(host,'');context.session=s;vm.runInContext('current=session',context);
 let resume;const gate=new Promise(resolve=>resume=resolve);
 Object.assign(s,{state:'live',control:true,crypto:{async seal(k,m){if(m===down)await gate;return [k,m]}},ws:{bufferedAmount:0,send([k,m]){if(k===3)seen.push(m)}}});
 const r=s.media=new MediaRoute(s,[],false);s.route=()=>{};
 const pc=r.create(1);pc.ondatachannel?.({channel:dc});r.setRoute(true);
 t.after(()=>{resume();r.close()});
 return {r,s,dc,seen,pc,async flush(){resume();await s.out;seen.push(...late.splice(0));assert.equal(s.queued,0)}};
}
test('delayed press, video failure, cancellation release and late delivery',async t=>{
 const {r,pc,seen,flush}=fixture(t);r.input(down);pc.connectionState='failed';pc.onconnectionstatechange();
 r.input(up);await flush();assert.deepEqual(seen,[down,up]);
});
test('congested drag and exact shortcuts stay ordered through recovery',async t=>{
 const {r,s,dc,seen,flush}=fixture(t);const copy=Object.freeze({t:'shortcut',name:'Ctrl+C'}),key={t:'k',k:13};
 r.input(down);dc.bufferedAmount=65536;s.ws.bufferedAmount=300000;r.input(move);r.input(up);r.input(copy);
 r.reset();r.create(2);r.setRoute(true);r.input(key);await flush();assert.deepEqual(seen,[down,move,up,copy,key]);
});
test('view-only, inactive and closed viewers cannot send',async t=>{
 const {r,s,seen,flush}=fixture(t);s.control=false;r.input(down);s.control=true;s.state='paired';r.input(down);
 s.state='live';r.close();r.input(down);await flush();assert.deepEqual(seen,[]);
});
test('host offers video without an input channel and cannot send viewer input',async t=>{
 const {r,pc,seen,flush}=fixture(t,true);assert.equal(pc.ondatachannel,undefined);r.input(down);await flush();assert.deepEqual(seen,[]);
});
