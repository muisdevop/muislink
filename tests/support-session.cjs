// Run with node tests/support-session.cjs. No native input, capture or clipboard.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {readFileSync}=require('node:fs');
const path=require('node:path'),assert=require('node:assert/strict');
const {base,ready,pair}=require('./session.cjs');
const address='127.0.0.1:18893',origin='https://muislink.invalid';
const read=name=>readFileSync(path.join(base,'client',name),'utf8').replace(/\r\n/g,'\n');
const join=names=>names.split(' ').map(read).join('\n');
const html=read('index.html')
 .replace('/*STYLE*/',()=>join('style.css communication.css diagnostics.css transfers.css updates.css recording.css audio.css contacts.css session-workspace.css'))
 .replace('/*WIRE*/',()=>read('wire.js'))
 .replace('/*APP*/',()=>join('media.js shortcuts.js app.js pointer.js communication.js diagnostics.js transfers.js android-files.js updates.js recording.js audio.js contacts.js'));
const errors=[],packets=new Map();
async function client(browser,host){
 const ctx=await browser.newContext({viewport:host?{width:980,height:760}:{width:390,height:820}});
 const p=await ctx.newPage(),cdp=await ctx.newCDPSession(p);
 const {targetInfo}=await cdp.send('Target.getTargetInfo');
 await cdp.send('Browser.setPermission',{permission:{name:'loopback-network'},setting:'granted',origin,browserContextId:targetInfo.browserContextId});
 p.setDefaultTimeout(15000);
 const error=text=>{errors.push(text);console.error(host?'host':'viewer',text);};
 p.on('pageerror',e=>error(e.message));p.on('console',m=>{if(m.type()==='error')error(m.text());});
 const frames=[];packets.set(p,frames);
 p.on('websocket',ws=>ws.on('framesent',({payload})=>{
  if(typeof payload==='string'||payload[0]===1)frames.push(payload);
 }));
 await p.route(origin+'/**',r=>r.fulfill({body:html,contentType:'text/html; charset=utf-8'}));
 await p.addInitScript(({address,host})=>{
  window.WebSocket=class extends WebSocket {
   constructor(url,...args){if(url!=='wss://link.muiscloud.com/v1')throw Error('Unexpected endpoint');super('ws://'+address+'/v1',...args);}
  };
  window.copies=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>copies.push(text)}});
  if(!host)return;
  window.audit=[];const listeners=new Set();let i=0;
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
  const g=canvas.getContext('2d');
  window.chrome.webview={addEventListener:(_,fn)=>{listeners.add(fn);},removeEventListener:(_,fn)=>listeners.delete(fn),postMessage:m=>{
   const emit=data=>setTimeout(()=>listeners.forEach(fn=>fn({data})),2);
   if(['capture','capture:speed','capture:detail'].includes(m)){
    g.fillStyle='#135478';g.fillRect(0,0,640,360);g.fillStyle='#fc5';g.fillRect(++i%500,80,100,100);
    return emit('frame:'+canvas.toDataURL('image/jpeg').split(',')[1]);
   }
   audit.push(m);if(m.startsWith('request:'))emit('allow:'+m.slice(8));
  }};
 },{address,host});
 await p.goto(origin+'/');await p.locator('#start').waitFor();return p;
}
async function diagnostics(p,route,host){
 await p.click('#diagToggle');await p.locator('#diagPanel').waitFor();
 await p.waitForFunction(({route,host})=>{
  const [name,fps,size,,rate,time]=Array.from(document.querySelectorAll('#diagPanel dd'),n=>n.textContent);
  if(name!==route||time==='00:00:00')return false;
  // Forced relay passes JPEG bytes through without decoding on the host.
  if(host&&route==='Relay')return [size,fps,rate].every(v=>v==='Unavailable');
  return size==='640 × 360'&&Number(fps)>0&&parseFloat(rate)>0&&rate.endsWith(' kbps');
 },{host,route},{timeout:25000});
 console.log(host?'host':'viewer',...await p.locator('#diagPanel dd').allTextContents());await p.click('#diagToggle');
}
async function exchange(from,to,label,share){
 const draft=from.locator('#commPanel textarea'),frames=packets.get(from),before=frames.length;
 const text=label+(share?'\nمرحبا 漢字 🧪':' café سلام 🌍');
 await draft.click();await from.keyboard.type(label);await from.keyboard.insertText(text.slice(label.length));
 assert.equal(await draft.inputValue(),text);
 await from.getByRole('button',{name:share?'Share text':'Send chat',exact:true}).click();
 await to.waitForFunction(text=>document.querySelector('.commLog .peer:last-child .commText')?.textContent===text,text);
 assert.equal(await draft.inputValue(),'');
 const sent=frames.slice(before);
 assert(sent.some(b=>Buffer.isBuffer(b)&&b.length>33),'Missing encrypted kind 1 packet');
 assert(sent.every(b=>!b.includes(label)),'Message visible on socket');
 const copy=to.locator('.commLog .peer:last-child button');
 assert.equal(await copy.count(),share?1:0);
 assert.deepEqual(await to.evaluate(()=>copies),[]);
 if(share){await copy.click();assert.deepEqual(await to.evaluate(()=>copies),[text]);}
}
async function cleanup(p){
 await p.locator('#start').waitFor();
 await p.waitForFunction(()=>oldSession.ws.readyState===WebSocket.CLOSED);
 assert(await p.evaluate(()=>!current&&!window.muislinkActive&&!oldSession.crypto&&!oldSession.code&&
  !oldDraft.value&&!oldLog.childElementCount&&!document.querySelector('#commPanel,#commToggle,#diagPanel,#diagToggle,#remoteShortcuts')&&
  !document.querySelector('#code').value&&!document.querySelector('#invite').textContent));
}
async function exercise(host,viewer,control){
 const pages=[host,viewer],route=control?'WebRTC':'Relay';
 await host.click('#settings');await host.locator('#forceRelay').setChecked(!control);await host.click('#save');
 await pair(host,viewer,control?'control':'viewOnly');
 assert.equal(await viewer.textContent('#access'),control?'In control':'View only');
 if(control)await viewer.waitForFunction(()=>current.media.rtcLive&&document.querySelector('#video').videoWidth>0,null,{timeout:25000});
 await Promise.all(pages.map(p=>diagnostics(p,route,p===host)));
 assert.equal(await viewer.locator('#remoteShortcuts').count(),control?1:0);
 if(!control){
  assert(!await viewer.locator('#keys').isVisible());
  // The next viewer chat is an ordered delivery barrier for these input packets.
  await viewer.evaluate(async()=>{await current.send(3,{t:'shortcut',name:'Ctrl+C'});await current.send(3,{t:'k',k:13});});
 }
 for(const p of pages){
  await p.click('#commToggle');await p.locator('#commPanel textarea:enabled').waitFor();
  await p.evaluate(()=>{window.copies=[];window.oldSession=current;window.oldDraft=document.querySelector('#commPanel textarea');window.oldLog=document.querySelector('.commLog');});
  assert.equal(await p.locator('.commText').count(),0);
 }
 for(const share of [false,true]){
  await exchange(viewer,host,share?'viewer-share':'viewer-chat',share);
  await exchange(host,viewer,share?'host-share':'host-chat',share);
 }
 for(const p of pages){await p.fill('#commPanel textarea','unsent');await p.click('#commToggle');}
 if(control){
  await viewer.click('[aria-controls="remoteShortcuts"]');
  await viewer.getByRole('button',{name:'Copy (Ctrl+C)',exact:true}).click();
  await viewer.getByRole('button',{name:'Left arrow',exact:true}).click();
  await host.waitForFunction(()=>audit.includes('s:ArrowLeft'));
 }
 assert.deepEqual(await host.evaluate(()=>audit.filter(m=>/^[skpt]:/.test(m))),control?['s:Ctrl+C','s:ArrowLeft']:[]);
 console.log('PASS',route,'bidirectional chat, manual Unicode copy, typing isolation,',control?'shortcut delivery':'view-only rejection');
 if(control)await viewer.click('#end');else await host.click('#cancel');
 await Promise.all(pages.map(cleanup));assert.equal(await host.evaluate(()=>audit.at(-1)),'stop');
 console.log('PASS',route,'stop and cleanup');
}
async function run(){
 const srv=spawn(path.join(base,'dist','MUISLinkServer.exe'),['-listen',address],{windowsHide:true,stdio:'ignore'});
 let browser;
 try{
  await once(srv,'spawn');await ready('http://'+address+'/healthz');assert.equal(srv.exitCode,null);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  const host=await client(browser,true),viewer=await client(browser,false);
  assert.equal(srv.exitCode,null);await exercise(host,viewer,false);await exercise(host,viewer,true);
  await viewer.goto(origin+'/return');await viewer.goBack();await viewer.reload();await viewer.locator('#start').waitFor();
  assert.equal(await viewer.locator('#commPanel,#diagPanel').count(),0);assert.deepEqual(errors,[]);
  console.log('PASS back and reload, no browser errors');
 }finally{try{await browser?.close();}finally{srv.kill();}}
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
