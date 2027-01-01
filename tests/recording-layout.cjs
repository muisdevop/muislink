'use strict';
// node tests/recording-layout.cjs — synthetic peers, no network or device capture.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',name),'utf8');
const modules=['communication','transfers','audio','diagnostics','recording'];
const html=read('index.html').replace('/*STYLE*/',()=>['style',...modules,'session-workspace'].map(n=>read(n+'.css')).join('\n'))
  .replace('/*APP*/',()=>modules.map(n=>read(n+'.js')).join('\n'));
async function exercise(browser,width,height,zoom,host){
  const p=await browser.newPage({viewport:{width:Math.floor(width/zoom),height:Math.floor(height/zoom)},deviceScaleFactor:zoom});p.setDefaultTimeout(3000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent(html);
  await p.evaluate(({host,zoom})=>{
    const el=id=>document.getElementById(id);
    // CSS body zoom also scales 100dvh, unlike browser zoom.
    el('home').hidden=!host;el('remote').hidden=host;el('start').hidden=true;el('waiting').hidden=false;
    window.sent=[];window.s={host,state:'live',control:false,media:{canvas:el('still')},send:(k,m)=>sent.push(m)};
    if(host)window.chrome.webview={addEventListener(){},removeEventListener(){}};
    MUISLinkCommunication.start(s);MUISLinkCommunication.receive(s,{op:'communication',version:1});
    MUISLinkTransfers.start(s);MUISLinkDiagnostics.start(s);MUISLinkAudio.start(s);
    MUISLinkAudio.receive(s,{op:'audio',version:1,action:'hello',id:0});
    window.api=MUISLinkRecording;api.start(s);
    window.incoming=(action,id)=>api.receive(s,{op:'recording',version:1,action,id});
  },{host,zoom});
  async function hit(selector){
    const item=p.locator(selector);await item.scrollIntoViewIfNeeded();
    assert.ok(await item.evaluate(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),selector+' obstructed at '+width);
  }
  await p.click('#commToggle');await p.fill('#commPanel textarea','synthetic');
  await p.getByRole('button',{name:'Send chat',exact:true}).click();
  assert.ok(await p.evaluate(()=>sent.some(m=>m.op==='chat')));
  if(!host){
    await p.evaluate(()=>{document.querySelector('#recordPanel span').textContent='Unavailable'.repeat(30);});
    await hit('#recordPanel button:visible');
    await p.evaluate(()=>{api.stop();window.chrome.webview={};api.start(s);});
    for(const id of ['systemAudio','pan','fit','end'])await hit('#'+id);
  }
  for(const id of ['transferToggle','diagToggle']){await p.click('#'+id);await p.click('#'+id);}
  await p.evaluate(host=>{incoming('hello',0);if(host)incoming('request',1);},host);
  await p.getByRole('button',{name:host?'Allow recording':'Request recording'}).click();
  if(!host)await p.evaluate(()=>incoming('allow',1));
  await p.locator('#recordPanel[data-active=true]').waitFor();
  await hit(host?'#cancel':'#end');
  const stop=host?'Revoke recording':'Stop and discard';
  await hit('#recordPanel button:text-is("'+stop+'")');
  await p.getByRole('button',{name:stop,exact:true}).click();
  assert.ok(await p.evaluate(()=>sent.some(m=>m.op==='recording'&&m.action==='stop')&&document.querySelector('#recordPanel').dataset.active==='false'));
  await p.evaluate(()=>api.stop());assert.equal(await p.locator('#recordPanel').count(),0);
  assert.deepEqual(errors,[]);await p.close();console.log('PASS',host?'host':'viewer',width,height,zoom);
}
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
  for(const size of [[390,820,1],[320,568,1],[768,900,1.25],[1280,800,1]])for(const host of [false,true])await exercise(browser,...size,host);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
