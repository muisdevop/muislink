// Run with node tests/integrated-features.cjs. No installed client or native bridge.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const {base,pair,ready}=require('./session.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const read=name=>fs.readFileSync(path.join(base,'client',name),'utf8');
const join=(names,ext)=>names.split(' ').map(n=>read(n+'.'+ext)).join('\n');
const html=read('index.html').replace('/*STYLE*/',()=>join('style communication diagnostics transfers updates recording audio contacts session-workspace','css'))
 .replace('/*WIRE*/',()=>read('wire.js')).replace('/*APP*/',()=>join('media shortcuts app pointer communication diagnostics transfers android-files updates recording audio contacts','js'));
const addr='127.0.0.1:19476',origin='https://muislink.invalid',errors=[],checks=[];
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function fixture(browser,role){
 const ctx=await browser.newContext({viewport:{width:1280,height:900}}),p=await ctx.newPage();
 p.setDefaultTimeout(8000);
 p.on('pageerror',e=>errors.push([role,e.message]));p.on('console',m=>{if(m.type()==='error')errors.push([role,m.text()]);});
 const cdp=await ctx.newCDPSession(p),{targetInfo}=await cdp.send('Target.getTargetInfo');
 await cdp.send('Browser.setPermission',{permission:{name:'loopback-network'},setting:'granted',origin,browserContextId:targetInfo.browserContextId});
 await p.route('**/*',r=>{
  const req=r.request();
  if(req.url()===origin+'/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
  if(req.url()==='https://link.muiscloud.com/v1/updates'){
   if(req.method()==='POST')checks.push(req.postDataJSON());
   return r.fulfill({headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST'},json:{versionCode:9,versionName:'0.4.2',sizeBytes:10,mandatory:false}});
  }
  return r.abort();
 });
 await p.addInitScript(addr=>{
  window.WebSocket=class extends WebSocket{constructor(url,...args){if(url!=='wss://link.muiscloud.com/v1')throw Error('Unexpected socket');super('ws://'+addr+'/v1',...args);}};
  const listeners=new Set(),canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
  const g=canvas.getContext('2d');let n=0;
  window.audit=[];window.emit=data=>listeners.forEach(fn=>fn({data}));
  window.chrome.webview={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage:m=>{
   if(m.startsWith('capture')){window.lastCapture=m;g.fillStyle='#234';g.fillRect(0,0,640,360);g.fillStyle='#fea';g.fillRect(++n%500,80,80,80);setTimeout(()=>emit('frame:'+canvas.toDataURL('image/jpeg').split(',')[1]),5);return;}
   audit.push(m);if(m.startsWith('request:'))setTimeout(()=>emit('allow:'+m.slice(8)),5);
  }};
 },addr);
 await p.goto(origin);return p;
}
async function disconnect(h,v){
 await v.click('#end');
 for(const p of [h,v]){await p.waitForSelector('#start');await p.waitForFunction(()=>current===null&&!window.muislinkActive&&!document.querySelector('#transferPanel,#systemAudio,#recordPanel'));}
 assert.equal(await h.evaluate(()=>audit.at(-1)),'stop');console.log('PASS both sessions cleared, panels removed and host stopped');
}
async function main(){
 const server=spawn(path.join(base,'dist','MUISLinkServer.exe'),['-listen',addr],{windowsHide:true,stdio:'ignore'});let browser;
 try{
  await ready('http://'+addr+'/healthz');browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding']});assert.equal(server.exitCode,null);
  const h=await fixture(browser,'host'),v=await fixture(browser,'viewer');
  await v.click('#contacts summary');await button(v,'Add contact').click();await v.fill('#contacts form input','Fixture');await v.press('#contacts form input','Enter');await button(v,'Connect Fixture').waitFor();
  await v.goto('about:blank');await v.goBack();await v.reload();if(!await v.locator('#contacts[open]').count())await v.click('#contacts summary');await button(v,'Connect Fixture').waitFor();
  await h.click('#contacts summary');assert.equal(await button(h,'Connect Fixture').count(),0);await h.click('#contacts summary');await v.click('#contacts summary');console.log('PASS local contact survives back and reload');
  await v.click('#settings');assert.equal(checks.length,0);await v.click('#updates button');await v.locator('#updates').getByText(/Update available.*0\.4\.2/).waitFor();assert.equal(checks.length,1);assert.equal(checks[0].versionCode,8);await v.check('#forceRelay');await v.click('#save');console.log('PASS manual update 0.4.2 (fixture response)');
  await h.click('#settings');await h.check('#forceRelay');await h.click('#save');
  await pair(h,v,'control');
  for(const p of [h,v]){await p.click('#transferToggle');await p.getByText(/Start a view-only session/).waitFor();assert.ok(await p.isDisabled('#transferPanel input'));assert.ok(await button(p,'Offer file').isDisabled());await p.click('#transferToggle');}
  console.log('PASS control mode blocks file offers');await disconnect(h,v);
  await pair(h,v,'viewOnly');await v.click('#pointerHelp');
  for(const name of ['speed','detail','balanced']){
   await v.selectOption('#quality',name);await h.waitForFunction(name=>current.media.preset===name&&lastCapture===(name==='balanced'?'capture':'capture:'+name),name);console.log('PASS negotiated capture',name);
  }
  await v.click('#pointerHelp');for(const p of [h,v])await p.click('#transferToggle');
  const bytes=Buffer.from(Array.from({length:70001},(_,i)=>i%251));
  await v.setInputFiles('#transferPanel input',{name:'fixture.bin',mimeType:'application/octet-stream',buffer:bytes});await button(v,'Offer file').click();await button(h,'Accept file').click();
  await h.getByText(/SHA-256 matches/).waitFor();await v.getByText('Peer verified the file.').waitFor();
  const [download]=await Promise.all([h.waitForEvent('download'),button(h,'Save a copy').click()]);assert.deepEqual(fs.readFileSync(await download.path()),bytes);await download.delete();
  await h.locator('#transferPanel').getByText('Discard').click();for(const p of [h,v])await p.click('#transferToggle');console.log('PASS verified 70001 bytes through paired view-only session');
  await h.evaluate(()=>emit('audio:ready:7'));await v.click('#systemAudio');await h.click('#denyAudio');await button(v,'Listen to PC audio').click();await h.click('#systemAudio');
  await h.waitForFunction(()=>audit.includes('audio:7:2:ask'));assert.equal(await v.getAttribute('#systemAudio','data-live'),'false');await h.evaluate(()=>emit('audio:7:2:on'));
  await v.waitForSelector('#systemAudio[data-live=true]');await h.click('#systemAudio');await button(v,'Listen to PC audio').waitFor();console.log('PASS audio declined, confirmed and revoked');
  const request=button(v,'Request recording');await request.click();await h.locator('#recordPanel').getByText('Decline',{exact:true}).click();await request.click();await button(h,'Allow recording').click();
  for(const p of [h,v])await p.waitForSelector('#recordPanel[data-active=true]');await button(h,'Revoke recording').click();await request.waitFor();console.log('PASS recording declined, allowed and revoked');
  await disconnect(h,v);assert.deepEqual(errors,[]);
 }finally{if(errors.length)console.error(errors);try{await browser?.close();}finally{server.kill();}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
