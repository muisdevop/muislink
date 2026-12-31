// No network, native input or shared build. Run with node tests/shortcuts.cjs.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=file=>require('node:fs').readFileSync(require('node:path').join(__dirname,'..',file),'utf8');
const names=['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+A','Ctrl+Z','Ctrl+Y','Ctrl+F','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','Home','End','PageUp','PageDown','Delete'];
(async()=>{
  const native=read('desktop/main.cpp');
  assert.deepEqual([...native.matchAll(/\{L"s:([^"]+)",/g)].map(m=>m[1]),names);
  assert.ok(native.includes('if(!sharing||!control)return;'));
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:640}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setContent(read('client/index.html').replace('/*STYLE*/',()=>read('client/style.css')).replace('/*APP*/',()=>read('client/shortcuts.js')));
    await page.evaluate(()=>{
      document.getElementById('home').hidden=true;
      for(const id of ['remote','keys'])document.getElementById(id).hidden=false;
      window.sent=[];window.viewer={host:false,state:'live',control:false,media:{input:m=>sent.push(m)}};
      window.api=MUISLinkShortcuts;api.start(viewer);
    });
    const toggle=page.getByRole('button',{name:'Shortcuts',exact:true});
    assert.equal(await toggle.count(),0);
    await page.evaluate(()=>{viewer.control=true;api.start(viewer);api.start(viewer);});
    await page.locator('#keyboard').focus();await page.keyboard.press('Tab');
    assert.ok(await toggle.evaluate(b=>b===document.activeElement));
    await page.keyboard.press('Enter');await page.keyboard.press('Tab');
    const buttons=page.locator('#remoteShortcuts button');
    assert.equal(await buttons.count(),names.length);
    assert.ok(await buttons.first().evaluate(b=>b===document.activeElement&&getComputedStyle(b).outlineStyle!=='none'));
    await page.keyboard.press('End');
    assert.ok(await buttons.last().evaluate(b=>b===document.activeElement&&b.getBoundingClientRect().right<=innerWidth));
    await page.keyboard.press('ArrowLeft');
    assert.ok(await buttons.nth(names.length-2).evaluate(b=>b===document.activeElement));
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');await page.keyboard.press('Escape');
    assert.ok(await toggle.evaluate(b=>b===document.activeElement&&b.getAttribute('aria-expanded')==='false'));
    await toggle.tap();
    for(let i=1;i<names.length;i++)await buttons.nth(i).tap();
    const packets=names.map(name=>({t:'shortcut',name}));
    await page.evaluate(()=>{viewer.control=false;document.querySelector('#remoteShortcuts button').click();});
    await page.locator('#ime').focus();await page.keyboard.press('Control+c');
    assert.deepEqual(await page.evaluate(()=>sent),packets);
    const observed=await page.evaluate(valid=>{
      const out=[];window.chrome.webview={postMessage:m=>out.push(m)};
      const host={host:true,state:'live',control:false};api.start(host);api.receive(host,valid[0]);
      host.control=true;api.receive({...host},valid[0]);
      for(const name of ['Ctrl+Alt+Delete','Ctrl+Alt+End','Alt+Tab','ctrl+c','Ctrl+C\x00','Ctrl+C ','__proto__',null,1,['Home'],{}])api.receive(host,{t:'shortcut',name});
      for(const m of [null,[],{},true,{...valid[0],extra:true},{...valid[0],t:'k'}])api.receive(host,m);
      valid.forEach(m=>api.receive(host,m));host.state='closed';api.receive(host,valid[0]);
      host.state='live';api.stop();api.receive(host,valid[0]);return out;
    },packets);
    assert.deepEqual(observed,names.map(n=>'s:'+n));assert.equal(await toggle.count(),0);assert.deepEqual(errors,[]);
    console.log('16 shortcuts passed: mobile taps, keyboard, lifecycle, view-only, malformed packets and native allowlist parity');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
