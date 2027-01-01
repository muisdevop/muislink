'use strict';
// node tests/ui-layout.cjs [--screenshots]   Synthetic WebView layout, no build or server.
const fs = require('node:fs'), path = require('node:path');
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const client = n => path.join(__dirname, '../client', n);
const baseline = process.argv.includes('--baseline');
const read = n => (baseline ? require('node:child_process').execFileSync('git',['show','HEAD:client/'+n],{cwd:path.join(__dirname,'..'),encoding:'utf8'}) : fs.readFileSync(client(n),'utf8')).replace(/\r\n/g,'\n');
const css = ['style','communication','diagnostics','transfers','updates','recording','audio','contacts'];
if (baseline ? require('node:child_process').execFileSync('git',['ls-tree','--name-only','HEAD','client/session-workspace.css'],{cwd:path.join(__dirname,'..')}).length : fs.existsSync(client('session-workspace.css'))) css.push('session-workspace');
const js = ['media','shortcuts','app','pointer','communication','diagnostics','transfers','android-files','updates','recording','audio','contacts'];
const html = read('index.html').replace('/*STYLE*/', () => css.map(n=>read(n+'.css')).join('\n'))
  .replace('/*WIRE*/', () => read('wire.js')).replace('/*APP*/', () => js.map(n=>read(n+'.js')).join('\n'));
const out = path.join(__dirname,'../.work/ui-review',baseline?'baseline':'');
const shots = process.argv.includes('--screenshots');
const report = [], failures = [];
const url = 'https://muislink.invalid/';
function isolate(win) {
  if (win) window.chrome.webview = {postMessage(){},addEventListener(){},removeEventListener(){}};
  for (const name of ['clipboard','mediaDevices']) Object.defineProperty(navigator,name,{value:undefined});
  window.WebSocket = window.RTCPeerConnection = class {constructor(){throw Error('Unexpected transport');}};
  window.fetch = async () => new Response('{}',{status:503});
}
function fixture({win,large}) {
  if (!win) for (const data of ['muislink-documents-v1','muislink-pip-v1']) {
    const channel = new MessageChannel();
    window.dispatchEvent(new MessageEvent('message',{data,ports:[channel.port2]}));
  }
  Session.prototype.start = async function(){
    this.state='opening'; this.fallback=true; this.send=()=>{}; this.capture=()=>{};
    this.crypto={open:async msg=>[1,msg]};
    if(this.host) this.code='TESTTESTTESTTESTTEST';
    this.registration({op:this.host?'ready':'paired'});
  };
  if(large){
    const nodes=[...document.querySelectorAll('body *:not(svg *)')].filter(e=>e instanceof HTMLElement && !e.matches('script,style'));
    const sizes=nodes.map(e=>parseFloat(getComputedStyle(e).fontSize));
    nodes.forEach((e,i)=>e.style.fontSize=sizes[i]*1.35+'px');
    $('join').append(' from this device'); $('save').append(' for future connections');
    localStorage.setItem('muislink.contacts.v1', JSON.stringify(Array.from('ABCDEFGH',c=>({label:c+'é'.repeat(45),favorite:false,kind:'Windows PC'}))));
  }
}
function measure({root,targets,pinned}) {
  const q=s=>document.querySelector(s), doc=document.scrollingElement, issues=[];
  const name=e=>e?.id||e?.className||e?.tagName;
  const region=q(root), visible=e=>!!e?.getClientRects().length && getComputedStyle(e).visibility==='visible';
  if(!visible(region)) issues.push('missing '+root);
  const owners=[...document.querySelectorAll('body,body *')].filter(e=>visible(e)&&['auto','scroll'].includes(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1).map(name);
  const dx=doc.scrollWidth-innerWidth,dy=doc.scrollHeight-innerHeight;
  if(dy>1) owners.unshift('document');
  if(pinned && owners.length) issues.push('viewer vertical scroll: '+owners.join(','));
  if(owners.includes('document') && owners.some(o=>['home','start','waiting'].includes(o))) issues.push('nested page scrolling');
  if(dx>1||root==='#remote'&&dy>1) issues.push(`page overflow ${dx}x${dy}`);
  const first=[...region.querySelectorAll('*')].find(e=>visible(e)&&e instanceof HTMLElement && e.clientWidth && e.scrollWidth>e.clientWidth+2 && getComputedStyle(e).overflowX==='visible' && !e.closest('#stage'));
  const boxes={};
  // Snapshot before any probe scrolls a sibling into view.
  const primary = {'#start':['#create','#join'], '#config':['#save'], '#joinPane':['#join'], '#approval':['#viewOnly','#control','#cancel'], '#waiting':['#cancel']}[root] || [];
  for(const sel of primary.filter(s=>targets.includes(s))){
    const el=q(sel); if(!visible(el))continue;
    const r=el.getBoundingClientRect();
    if(r.top < -1 || r.bottom > innerHeight+1) issues.push(`${sel} initial y=${Math.round(r.top)}..${Math.round(r.bottom)} viewport=${innerHeight}`);
  }
  for(const selector of targets){
    const el=q(selector);
    if(!visible(el)){issues.push(selector+' hidden');continue;}
    const before=el.getBoundingClientRect();
    if(!pinned) el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    boxes[selector]=[r.x,r.y,r.width,r.height,before.bottom].map(Math.round);
    if(r.left< -1||r.right>innerWidth+1||r.top< -1||r.bottom>innerHeight+1||!el.contains(hit)||el.matches(':disabled')) issues.push(`${selector} ${boxes[selector]} hit=${name(hit)}`);
    if(el.matches('button')&&(!el.innerText.trim()&&!el.getAttribute('aria-label')||Math.min(r.width,r.height)<24)) issues.push(selector+' name/size');
  }
  if(root==='#remote'&&q('#stage').clientHeight<innerHeight*.4)issues.push('stage below 40%');
  return {issues,boxes,dx,dy,owners,first:name(first),focus:name(document.activeElement),state:current?.state,minimum:getComputedStyle(region).minWidth};
}
async function run(browser,win,width,height,large){
  const prefix=`${win?'windows':'android'}-${width}x${height}${large?'-large':''}`;
  const page=await browser.newPage({viewport:{width,height},hasTouch:!win,isMobile:!win,serviceWorkers:'block',reducedMotion:'reduce'});
  page.setDefaultTimeout(2400);
  let screen='boot';
  const fail=m=>failures.push(`${prefix}/${screen} ${m}`);
  page.on('pageerror',e=>fail(e.message)); page.on('console',m=>{if(m.type()==='error')fail(m.text());});
  await page.route('**/*',r=>r.request().url()===url&&r.request().isNavigationRequest()?r.fulfill({body:html,contentType:'text/html'}):r.abort());
  await page.addInitScript(isolate,win);
  const key=k=>page.keyboard.press(k);
  async function activate(selector){
    const el=page.locator(selector).first();
    await el.focus(); await key('Enter');
  }
  async function check(label,root,targets,pinned=false){
    screen=label;
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    if(shots)await page.screenshot({path:path.join(out,`${prefix}-${label}.png`),animations:'disabled'});
    const result=await page.evaluate(measure,{root,targets,pinned});
    report.push({prefix,screen,...result});result.issues.forEach(fail);
  }
  try{
    await page.goto(url); await page.evaluate(fixture,{win,large});
    await check('home','#start',['#settings',win?'#create':'#join','#contacts summary']);
    await page.evaluate(()=>window.scrollTo(0,0));
    await activate('#settings'); await check('settings','#config',['#forceRelay','#save']);
    await key('Escape');
    if(await page.isVisible('#config')) await activate('#save');
    if(!await page.isVisible('#start')) fail('return failed');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    if(await page.evaluate(()=>document.activeElement===document.body || !document.activeElement.getClientRects().length))fail('focus lost on return');
    if(win)await activate('#joinTab');
    await check('connect','#joinPane',['#code','#join']);
    await activate('#join'); if(!await page.isVisible('#notice[role=alert]'))fail('no validation alert');
    await activate('#contacts summary');
    await check('contacts','#contacts',['#contacts .ct-line button',...(large?['#contacts input[type=search]','#contacts li:last-child button']:[])]);
    await activate('#contacts .ct-line button');
    await check('add','#contacts form',['#contacts form input','#contacts form button']);
    if(!await page.isVisible('#contacts form input:focus'))fail('label focus');
    await page.reload(); await page.evaluate(fixture,{win,large});
    if(win){
      await activate('#create'); await check('invite','#waiting',['#copyBtn','#cancel']);
      await page.evaluate(async()=>{current.registration({op:'paired'});await current.receive({op:'hello'});});
      await check('approval','#approval',['#viewOnly','#control','#cancel']);
      await activate('#control'); await page.evaluate(()=>current.live('control'));
      await check('host','#waiting',['#cancel']); await activate('#cancel');
      await activate('#joinTab');
    }
    await page.fill('#code','TESTTESTTESTTESTTEST'); await key('Tab');
    screen='submit';
    if(!await page.isVisible('#join:focus'))fail('invite tab order');
    await activate('#join'); await check('waiting','#waiting',['#cancel']);
    await page.evaluate(async large=>{
      await current.receive({op:'allow',mode:'control'});
      if(large)current.route('Encrypted relay via '.repeat(12));
      const c=$('still'); c.width=1600;c.height=900; const ctx=c.getContext('2d');
      ctx.fillStyle='#174159';ctx.fillRect(0,0,1600,900);ctx.fillStyle='#eefaff';ctx.font='48px sans-serif';ctx.fillText('Synthetic desktop',600,450);$('loading').hidden=true;
      window.dispatchEvent(new Event('resize'));
    },large);
    await check('viewer','#remote',['#end','#stage','#toolsToggle','#pointerHelp','#direct'],true);
    if(!await page.isVisible('#stage:focus'))fail('stage focus');
    await activate('#toolsToggle');await check('collapsed','#remote',['#end','#stage','#toolsToggle'],true);
    if(await page.isVisible('#direct'))fail('tools still open');
    await page.evaluate(()=>{$('commToggle').dataset.sync='on'; const audio=$('systemAudio')||$('pointerBar').appendChild(document.createElement('button'));audio.id='systemAudio';audio.dataset.live='true';});
    for(const selector of ['.sync-flag','.audio-flag','#end'])if(!await page.isVisible(selector))fail(selector+' missing with collapsed controls');
    await page.evaluate(()=>{$('commToggle').dataset.sync='off';$('systemAudio').dataset.live='false';});
    if(await page.isVisible('.session-flags'))fail('stale session flags');
    await activate('#end');await check('returned','#start',['#join','#settings']);
    if(await page.isVisible('#remote'))fail('viewer still open');
  }catch(e){fail(e.message.slice(0,230));}finally{await page.context().close();}
}
(async()=>{
  if(shots)fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    for(const [w,h] of [[320,568],[640,320],[768,1024],[1440,900]])for(const large of [false,true]){
      await Promise.all([true,false].map(win=>run(browser,win,w,h,large)));
    }
  }finally{await browser.close();}
  if(shots)fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({css,report,failures},null,2));
  console.log(css.join(','),report.length,'screens',failures.length,'failures');
  if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
})().catch(e=>{console.error(e);process.exitCode=1;});
