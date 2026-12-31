// node tests/communication.cjs — isolated Edge pages, no build or network.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',name),'utf8');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const errors=[];
    const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+read('communication.css')).replace('/*APP*/',()=>read('communication.js'));
    for(const host of [false,true])for(const control of [false,true]){
      const page=await browser.newPage({hasTouch:true});page.on('pageerror',e=>errors.push(e.message));
      await page.setContent(html);
      const init=await page.evaluate(({host,control})=>{
        window.api=MUISLinkCommunication;window.sent=[];window.keysSeen=0;window.copies=[];
        window.s={host,control,state:'paired',send:(k,m)=>sent.push([k,m])};
        document.addEventListener('keydown',()=>keysSeen++);
        Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>copies.push(t)},configurable:true});
        document.querySelector('#home').hidden=!host;document.querySelector('#remote').hidden=host;
        document.querySelector('#keys').hidden=!control;document.querySelector('#start').hidden=true;document.querySelector('#waiting').hidden=false;
        api.start(s);if(sent.length)throw Error('premature send');s.state='live';api.start(s);api.start(s);
        window.recv=m=>api.receive(s,m);recv({op:'chat',id:1,text:'early'});recv({op:'communication',version:2});
        return sent;
      },{host,control});
      assert.deepEqual(init,[[1,{op:'communication',version:1}]]);
      await page.click('#commToggle');const draft=page.locator('#commPanel textarea');assert.ok(await draft.isDisabled());
      assert.equal(await page.evaluate(()=>{
        recv(sent[0][1]);if(recv({op:'offer'}))throw Error('media intercepted');
        const m={op:'chat',id:1,text:'test'};api.receive({...s},m);s.state='ask';recv(m);s.state='live';
        for(const text of [null,1,' ','\0','\ud800','x'.repeat(2049)])recv({...m,text});
        recv({...m,op:'sharedText',text:'x'.repeat(16385)});
        for(const id of [0,-1,1.1,'1',Number.MAX_SAFE_INTEGER+1])recv({...m,id});
        return document.querySelectorAll('.peer').length;
      }),0);
      const sample='سلام 🌍\n<img src=x> 文';
      await draft.fill(sample);await draft.press('End');await page.click('.commActions button:first-child');
      await draft.fill('z'.repeat(2049));await page.click('.commActions button:first-child');await page.click('.commActions button:last-child');
      assert.deepEqual(await page.evaluate(()=>[keysSeen,sent.slice(1)]),[0,[[1,{op:'chat',id:1,text:sample}],[1,{op:'sharedText',id:2,text:'z'.repeat(2049)}]]]);
      await page.evaluate(()=>{for(const [,m] of sent.slice(1)){recv(m);recv(m);}recv({...sent[1][1],id:3,op:'sharedText'});});
      assert.equal(await page.locator('.peer').count(),3);assert.equal(await page.locator('.commText img').count(),0);
      assert.deepEqual(await page.evaluate(()=>copies),[]);const copy=page.locator('.peer button').last();await copy.click();
      assert.deepEqual(await page.evaluate(()=>copies),[sample]);await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));await copy.click();
      assert.equal(await page.evaluate(()=>getSelection().toString()),sample);
      for(const [width,height,zoom] of [[320,568,1],[640,320,1],[768,900,1.25],[1280,800,1]]){
        await page.setViewportSize({width,height});
        assert.ok(await page.evaluate(({host,zoom})=>{
          const panel=document.querySelector('#commPanel');panel.style.zoom=zoom;
          const stop=document.querySelector(host?'#cancel':'#end').getBoundingClientRect(),r=panel.getBoundingClientRect();
          return stop.bottom<=r.top+1&&stop.left>=0&&stop.right<=innerWidth+1&&r.right<=innerWidth+1&&panel.scrollWidth<=panel.clientWidth+1&&r.height>0;
        },{host,zoom}),`layout ${host} ${width}`);
      }
      assert.deepEqual(await page.evaluate(()=>{
        const input=document.querySelector('#commPanel textarea');
        for(let i=4;i<20;i++){recv({op:'chat',id:i,text:'test'});input.value='test';document.querySelector('.commActions button').click();}
        return [sent.length,document.querySelectorAll('.peer').length,input.value];
      }),[9,8,'test']);
      await draft.press('Escape');assert.ok(await draft.isHidden());
      assert.deepEqual(await page.evaluate(()=>{
        const draft=document.querySelector('#commPanel textarea'),log=document.querySelector('.commLog');api.stop();api.stop();
        return [draft.value,log.childElementCount,!!document.querySelector('#commToggle,#commPanel'),recv(sent[1][1])];
      }),['',0,false,false]);await page.close();
    }
    assert.deepEqual(errors,[]);console.log('Session communication checks passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
