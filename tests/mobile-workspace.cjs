'use strict';
// Synthetic viewer only. No server, native bridge or desktop capture.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=n=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',n),'utf8');
const modules=['shortcuts','app','pointer','communication','transfers','diagnostics','recording','audio'];
const html=read('index.html').replace('/*STYLE*/',()=>['style',...modules.slice(3),'session-workspace'].map(n=>read(n+'.css')).join('\n'))
 .replace('/*APP*/',()=>modules.map(n=>read(n+'.js')).join('\n')+`
 window.packets=[];
 window.beginFixture=control=>{
   current={control,host:false,state:'live',send(){},media:{input:p=>packets.push(p),close(){},setPreset(){},canvas:$('still')}};
   $('home').hidden=true;$('remote').hidden=false;$('keys').hidden=!control;
   $('access').textContent=control?'In control':'View only';$('route').textContent='Long route '.repeat(30);
   $('still').width=1600;$('still').height=900;$('loading').hidden=true;
   MUISLinkPointer.start();
   for(const api of [MUISLinkShortcuts,MUISLinkCommunication,MUISLinkTransfers,MUISLinkDiagnostics,MUISLinkRecording,MUISLinkAudio])api.start(current);
   $('stage').focus();
 };
 beginFixture(true);`);
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:568}}),errors=[];
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.goto('https://fixture.invalid/');
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const settle=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))));
  const drain=()=>page.evaluate(()=>packets.splice(0));
  const box=()=>page.locator('#stage').boundingBox();
  async function hit(id,scroll=true){
   const b=page.locator('#'+id);if(scroll)await b.scrollIntoViewIfNeeded();
   const r=await b.boundingBox();assert.ok(r&&r.width>=44&&r.height>=44,id+' '+JSON.stringify(r));
   assert.ok(await b.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.1&&r.bottom<=innerHeight+.1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),id+' obstructed');
   return b;
  }
  const tap=async id=>(await hit(id)).tap();
  for(const [width,height] of [[320,568],[740,320],[768,1024],[1440,900]]){
   await page.setViewportSize({width,height});await settle();
   for(const id of ['end','toolsToggle','pointerHelp','diagToggle','direct','left','right','drag'])await hit(id,false);
   const before=await box();await tap('toolsToggle');await settle();
   assert.ok((await box()).height>=before.height+44);await hit('end',false);
   await page.keyboard.press('Enter');await settle();
   assert.equal(await page.locator('#toolsToggle').getAttribute('aria-expanded'),'true');
   await tap('direct');assert.equal(await page.locator('#modeLabel').innerText(),'Direct');
   const r=await box(),cx=r.width/2,cy=r.y+r.height/2,w=Math.min(r.width,r.height*16/9);
   for(const part of [.2,.5,.8]){
    await page.touchscreen.tap(cx+(part-.5)*w,cy);
    const ps=await drain();assert.deepEqual(ps.map(p=>p.b),[1,2]);assert.ok(Math.abs(ps[0].x/65535-part)*w<1.1);
   }
   await tap('direct');for(const id of ['left','right','double'])await tap(id);
   assert.deepEqual((await drain()).map(p=>p.b),[1,2,3,1,2,1,2]);
   const preDrag=await box();await tap('drag');await settle();
   assert.equal(await page.locator('#drag').getAttribute('aria-pressed'),'true','Drag must remain armed after toolbar layout settles');
   assert.deepEqual(await box(),preDrag,'Changing the mouse mode must not resize the remote desktop');
   const pt=(x,id=1)=>({x:cx+x,y:cy,id});
   await touch('touchStart',pt(0));await touch('touchMove',pt(24));await touch('touchEnd');await settle();
   assert.deepEqual((await drain()).map(p=>p.b).filter(Boolean),[1,2]);
   await touch('touchStart',pt(-30),pt(30,2));await touch('touchMove',pt(-60),pt(60,2));await touch('touchEnd');
   assert.equal(await page.locator('#fit').innerText(),'Fit · 200%');
   await tap('pan');assert.equal(await page.evaluate(()=>document.activeElement.id),'stage');
   const image=()=>page.locator('#still').boundingBox();
   const start=await image();await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowDown');
   const finish=await image();
   const dx=Math.min(32,Math.max(0,w-r.width/2)),dy=Math.min(32,Math.max(0,w*9/16-r.height/2));
   assert.ok(Math.max(dx,dy)===32 && Math.abs(start.x-finish.x-dx)<1 && Math.abs(start.y-finish.y-dy)<1,`pan ${width}, expected ${dx},${dy}`);
   await page.keyboard.press('Escape');await tap('fit');
   await tap('keyboard');await page.keyboard.type('a');await page.keyboard.press('Escape');
   assert.deepEqual(await drain(),[{t:'t',s:'a'}]);assert.equal(await page.evaluate(()=>document.activeElement.id),'keyboard');
   await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.id),'toolsToggle');
   await page.keyboard.press('Space');await settle();await tap('pointerHelp');await page.focus('#quality');await page.keyboard.press('Escape');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'pointerHelp');await settle();
   assert.deepEqual(await drain(),[]);assert.deepEqual(errors,[]);
   console.log('PASS',width,height,'targets, collapse, direct, clicks, drag, pinch, pan, IME, Escape');
  }
  await tap('drag');await touch('touchStart',{x:600,y:400});await touch('touchMove',{x:660,y:400});
  await page.setViewportSize({width:360,height:800});await settle();await touch('touchEnd');
  assert.deepEqual((await drain()).map(p=>p.b).filter(Boolean),[1,2]);
  await tap('toolsToggle');await tap('end');await page.waitForSelector('#start');
  await page.evaluate(()=>beginFixture(false));await settle();assert.ok(await page.isHidden('#keys'));
  await tap('zoomIn');await tap('toolsToggle');await page.touchscreen.tap(180,400);await tap('end');
  assert.deepEqual(await drain(),[]);await page.goto('about:blank');await page.goBack();await page.reload();await settle();
  await hit('end',false);assert.deepEqual(errors,[]);console.log('PASS rotation releases drag, view only, stop, back and reload');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
