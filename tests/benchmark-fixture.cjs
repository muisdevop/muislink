'use strict';
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true}),errors=[];
  p.setDefaultTimeout(4000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
  const url=pathToFileURL(path.resolve(__dirname,'../benchmarks/index.html')).href;
  await p.goto(url);
  for(const width of [320,768,1920]){
   await p.setViewportSize({width,height:width===320?568:1080});
   for(const zoom of [1,1.5])assert.ok(await p.evaluate(z=>{
    document.body.style.zoom=z;document.querySelector('#summary').textContent='x'.repeat(150);
    const b=document.querySelector('#start').getBoundingClientRect();
    return document.documentElement.scrollWidth<=innerWidth&&b.right<=innerWidth&&b.bottom<=innerHeight;
   },zoom),`overflow ${width} ${zoom}`);
  }
  await p.reload();
  const click=id=>p.click('#'+id),start=async label=>{await p.selectOption('#mode',{label});await click('start');};
  const data=async()=>{
   const [d]=await Promise.all([p.waitForEvent('download'),click('save')]);
   const raw=fs.readFileSync(await d.path(),'utf8');await d.delete();
   assert.ok(!raw.includes('private-marker')&&!raw.includes('café')&&!raw.includes('userAgent'));
   return JSON.parse(raw).trials;
  };
  assert.deepEqual(await data(),[]);
  await start('Response');assert.ok(await p.isDisabled('#pass'));await click('missing');
  await start('Response');await click('stage');assert.equal(await p.textContent('#patch'),'002');await click('pass');
  await start('Accuracy');assert.equal(await p.locator('#grid span').count(),9);await p.click('.target');await click('pass');
  await start('Accuracy');await p.locator('#grid span:not(.target)').first().click();assert.ok(await p.isDisabled('#pass'));await click('fail');
  await start('Unicode');await p.fill('#field','private-marker');assert.ok(await p.isDisabled('#pass'));assert.equal((await data()).at(-1).outcome,'pending');
  await p.fill('#field','café 中');await click('pass');assert.equal(await p.inputValue('#field'),'');
  await start('Navigation');await p.keyboard.press('End');await p.keyboard.press('Shift+ArrowLeft');await click('pass');
  await start('Ctrl+A');await p.keyboard.press('Control+a');await click('pass');
  await start('Double-click');await p.dblclick('#stage');await click('pass');
  await start('View-only touch');await click('stage');assert.ok(await p.isDisabled('#pass'));await click('fail');
  await start('Motion');assert.ok(await p.isVisible('#track'));
  assert.deepEqual(await p.evaluate(()=>{
   const out=[];for(const ms of [0,16,17,1000,59999,60000]){cancelAnimationFrame(raf);motion(origin+ms);out.push(patch.textContent);}return out;
  }),['0001','0001','0002','0061','3600','End']);
  const rows=await data();assert.deepEqual(rows.map(r=>r.outcome),['missing','pass','pass','failed','pass','pass','pass','pass','failed','review']);
  assert.equal(rows.at(-1).lastFrame,3600);assert.equal(rows[3].hit,false);
  await start('Motion');p.once('dialog',d=>d.accept());await click('reset');assert.deepEqual(await data(),[]);
  assert.equal(await p.textContent('#patch'),'Ready');await p.goto('about:blank');await p.goBack();assert.equal(p.url(),url);await p.reload();assert.deepEqual(await data(),[]);
  assert.deepEqual(errors,[]);console.log('PASS offline Edge: layout, response, grid, keyboard, gesture, rejection, 60 Hz slots, private export, reset and navigation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
