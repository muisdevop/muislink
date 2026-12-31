// End-to-end tests with synthetic screen data. Never capture the user's desktop or inject input.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const {spawn}=require('node:child_process');
const path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'..');
const serverURL='ws://127.0.0.1:18789';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function ready(url,timeout=15000){const until=Date.now()+timeout;while(Date.now()<until){try{if((await fetch(url)).ok)return;}catch{}await sleep(250);}throw Error('Local test endpoint did not open');}
async function client(browser,host){
 const ctx=await browser.newContext({viewport:host?{width:980,height:760}:{width:390,height:820}});
 const p=await ctx.newPage();
 const cdp=await ctx.newCDPSession(p);const {targetInfo}=await cdp.send('Target.getTargetInfo');
 await cdp.send('Browser.setPermission',{permission:{name:'loopback-network'},setting:'granted',origin:'https://muislink.invalid',browserContextId:targetInfo.browserContextId});
 await p.route('https://muislink.invalid/**',r=>r.fulfill({path:path.join(base,'.work','assets','index.html'),contentType:'text/html; charset=utf-8'}));
 if(host)await p.addInitScript(()=>{
   window.audit=[];const listeners=new Set();const c=document.createElement('canvas');c.width=640;c.height=360;const g=c.getContext('2d');let i=0;
   window.chrome.webview={addEventListener:(name,fn)=>{listeners.add(fn);},removeEventListener:(_,fn)=>listeners.delete(fn),postMessage:m=>{
     const emit=data=>setTimeout(()=>listeners.forEach(fn=>fn({data})),2);
     if(m==='capture'){g.fillStyle='#134863';g.fillRect(0,0,640,360);g.fillStyle='#72e4bd';g.fillRect(++i%500,120,120,120);emit('frame:'+c.toDataURL('image/jpeg').split(',')[1]);return;}
     if(m.startsWith('request:'))emit('allow:'+m.slice(8));window.audit.push(m);
   }};
 });
 await p.goto('https://muislink.invalid/');return p;
}
async function configure(p,relay){
 p.setDefaultTimeout(12000);p.on('pageerror',e=>console.error('Page error',e.name,String(e.message).substring(0,100)));
 await p.locator('#settings').click();
 assert.equal(await p.locator('#endpoint').count(),0);
 assert.doesNotMatch(await p.locator('body').innerText(),/link\.muiscloud\.com|Server address/i);
 await p.evaluate(local=>{
   if(window.localTestSocket)return;
   const Original=window.WebSocket;
   window.WebSocket=class extends Original {
     constructor(url,...args){
       if(url!=='wss://link.muiscloud.com/v1')throw Error('Unexpected release endpoint');
       super(local+'/v1',...args);
     }
   };
   window.localTestSocket=true;
 },serverURL);
 await p.locator('#forceRelay').setChecked(relay);await p.locator('#save').click();
}
async function pair(host,viewer,mode){
 await host.locator('#create').click();await host.locator('#inviteRow').waitFor();
 const code=await host.locator('#invite').textContent();if(await viewer.locator('#joinTab').isVisible())await viewer.locator('#joinTab').click();
 await viewer.locator('#code').fill(code);await viewer.locator('#join').click();await host.locator('#approval').waitFor();
 assert.equal(await viewer.locator('#remote').isVisible(),false);await host.locator('#'+mode).click();
 if(mode==='cancel'){await viewer.locator('#notice').waitFor();assert.match(await viewer.locator('#notice').textContent(),/declined/);return;}
 await viewer.locator('#remote').waitFor();await viewer.waitForFunction(()=>document.getElementById('still').width>100||document.getElementById('video').videoWidth>100);
}
async function input(viewer){
 const r=await viewer.locator('#stage').boundingBox();await viewer.mouse.click(r.x+r.width/2,r.y+r.height/2);await viewer.keyboard.press('a');await viewer.locator('[data-key="13"]').click();
}
async function run(){
 const srv=spawn(path.join(base,'dist','MUISLinkServer.exe'),['-listen','127.0.0.1:18789'],{windowsHide:true,stdio:'ignore'});let browser,host,viewer;
 try{
  await ready('http://127.0.0.1:18789/healthz');assert.equal(srv.exitCode,null);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  host=await client(browser,true);viewer=await client(browser,false);
  await configure(host,true);await configure(viewer,false);
  await pair(host,viewer,'cancel');console.log('PASS declined access');
  await pair(host,viewer,'viewOnly');assert.equal(await viewer.locator('#keys').isVisible(),false);await inputViewOnly(viewer);assert.equal(await host.evaluate(()=>audit.some(m=>m.startsWith('p:')||m.startsWith('k:'))),false);console.log('PASS relay image and view-only guard');
  await host.locator('#cancel').click();await viewer.locator('#start').waitFor();
  await configure(host,false);await pair(host,viewer,'control');
  await viewer.waitForFunction(()=>document.getElementById('route').textContent==='WebRTC',null,{timeout:22000});
  await input(viewer);await host.waitForFunction(()=>audit.includes('k:13')&&audit.includes('t:a')&&audit.some(x=>x.startsWith('p:')&&x.endsWith(':1')));
  console.log('PASS direct WebRTC frames, keyboard and pointer');
  await viewer.evaluate(()=>{current.media.pc.close();current.media.video.srcObject=null;});
  await viewer.waitForFunction(()=>!current.media.rtcLive&&current.media.canvas.width>100);console.log('PASS fallback after peer connection loss');
  await viewer.waitForFunction(()=>current.media.rtcLive,null,{timeout:25000});console.log('PASS WebRTC recovered');
  await viewer.locator('#end').click();await host.locator('#start').waitFor();assert.equal(await host.evaluate(()=>audit.at(-1)),'stop');console.log('PASS viewer disconnect revoked host access');
 }catch(e){for(const [name,p]of [['host',host],['viewer',viewer]])if(p)console.log(name,await p.evaluate(()=>({status:document.getElementById('notice').textContent,title:document.getElementById('waitTitle').textContent,route:document.getElementById('route').textContent})).catch(()=>({})));throw e;}
 finally{if(browser)await browser.close();srv.kill();}
}
async function inputViewOnly(p){await p.evaluate(()=>current.send(3,{t:'k',k:13}));await sleep(200);}
module.exports={ready,configure,pair,input,sleep,base,serverURL};
if(require.main===module)run().catch(e=>{console.error(e.name,String(e.message).split('\n')[0],e.stack?.split('\n').find(x=>x.includes('session.cjs:'))?.trim().replace(/^.*session\.cjs:/,'line '));process.exitCode=1;});
