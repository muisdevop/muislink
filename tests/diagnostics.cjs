// node tests/diagnostics.cjs
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=file=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',file),'utf8');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage();
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.setContent(read('index.html').replace('/*STYLE*/',()=>read('style.css')+read('diagnostics.css')).replace('/*APP*/',()=>read('diagnostics.js')));
    await page.evaluate(()=>{
      window.d=MUISLinkDiagnostics; window.time=0; window.timers=new Set();
      performance.now=()=>time; window.setInterval=f=>{timers.add(f);return f;}; window.clearInterval=f=>timers.delete(f);
      window.step=async()=>{time+=1000;await Promise.all([...timers].map(f=>f()));};
      window.s={host:false,media:{rtcLive:false,canvas:document.querySelector('#still')}};
      s.media.canvas.width=800;s.media.canvas.height=600;
      document.querySelector('#home').hidden=true;document.querySelector('#remote').hidden=false;d.start(s);
    });
    const toggle=page.getByRole('button',{name:/connection diagnostics/i});
    const values=()=>page.locator('#diagPanel dd').allTextContents();
    await toggle.press('Enter');
    await page.evaluate(()=>{d.frame(500);d.frame(1500);return step();});
    assert.deepEqual(await values(),['Relay','2.0','800 × 600','Unavailable','16.0 kbps','00:00:01']);
    assert.match(await page.locator('#diagPanel').innerText(),/Received FPS/);
    await page.evaluate(async()=>{
      document.querySelector('#route').textContent='WebRTC';s.media.rtcLive=true;
      s.media.pc={getStats:async()=>new Map([['v',{type:'inbound-rtp',kind:'video',id:'v',timestamp:time,framesDecoded:time*.024,bytesReceived:time*25,frameWidth:1280,frameHeight:720}],['t',{type:'transport',selectedCandidatePairId:'p'}],['p',{type:'candidate-pair',address:'192.0.2.1',currentRoundTripTime:.032}]])};
      await step();await step();
    });
    assert.deepEqual(await values(),['WebRTC','24.0','1280 × 720','32 ms','200.0 kbps','00:00:03']);
    assert.doesNotMatch(await page.locator('#diagPanel').innerText(),/192\.0/);
    for(const [width,height] of [[320,568],[568,320],[768,640],[1440,900]]){
      await page.setViewportSize({width,height});
      assert.ok(await page.evaluate(()=>{
        document.querySelector('#access').textContent='Long access label '.repeat(10);
        const end=document.querySelector('#end'),r=end.getBoundingClientRect(),panel=document.querySelector('#diagPanel');
        return r.right<=innerWidth && end.contains(document.elementFromPoint(r.x+10,r.y+10)) && panel.scrollWidth<=panel.clientWidth && document.querySelector('#stage').clientHeight>0;
      }));
    }
    await page.evaluate(async()=>{s.media.pc.getStats=async()=>{throw Error('unavailable')};await step();});
    assert.equal((await values())[1],'Unavailable');
    await page.evaluate(async()=>{s.media.pc.getStats=()=>new Promise(resolve=>window.finish=resolve);time+=1000;[...timers][0]();s.media.rtcLive=false;await step();finish(new Map());});
    assert.equal((await values())[0],'Relay');
    await page.locator('#diagPanel').press('Escape');
    assert.deepEqual(await page.evaluate(()=>[document.activeElement.id,timers.size]),['diagToggle',0]);
    await page.evaluate(()=>{d.stop();document.querySelector('#remote').hidden=true;document.querySelector('#home').hidden=document.querySelector('#waiting').hidden=false;document.querySelector('#start').hidden=true;s.host=true;s.media.rtcLive=true;s.media.pc.getStats=async()=>new Map([['v',{type:'outbound-rtp',kind:'video',framesPerSecond:19}]]);d.start(s);});
    await toggle.click();assert.equal((await values())[1],'19.0');
    assert.deepEqual(await page.evaluate(()=>{d.stop();d.stop();return [timers.size,document.querySelectorAll('#diagPanel').length,document.querySelector('#route').parentElement.className];}),[0,0,'toolbar']);
    assert.deepEqual(errors,[]);console.log('Diagnostics checks passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
