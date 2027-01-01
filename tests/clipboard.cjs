// node tests/clipboard.cjs — intercepted page, synthetic native endpoints only.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',name),'utf8');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+read('communication.css')).replace('/*APP*/',()=>read('communication.js'));
    const queue=await browser.newPage();
    await queue.route('**/*',r=>r.fulfill({contentType:'text/html',body:read('index.html').replace('/*WIRE*/',()=>read('wire.js')).replace('/*APP*/',()=>read('app.js'))}));
    await queue.goto('https://muislink.invalid/');
    assert.deepEqual(await queue.evaluate(async()=>{
      const code=MUISLinkWire.invite(),sender=await MUISLinkWire.session(code,false),receiver=await MUISLinkWire.session(code,true);
      const s=current=new Session(false,''),sealed=[],sent=[];
      let allowed=true,release,started;
      const gate=new Promise(r=>release=r),inside=new Promise(r=>started=r);
      s.ws={bufferedAmount:0,send:b=>sent.push(b)};
      s.crypto={async seal(k,m){sealed.push(m.id);const bytes=await sender.seal(k,m);if(m.id===2){started();await gate;}return bytes;}};
      const copy=id=>s.send(1,{op:'clipboardText',id,text:'synthetic'},()=>allowed);
      const first=copy(1);allowed=false;await first;
      allowed=true;const second=copy(2);await inside;allowed=false;release();await second;
      await s.send(1,{op:'chat',id:3,text:'next'});current=null;
      return [sealed,sent.length,await receiver.open(sent[0]),s.queued];
    }),[[2,3],1,[1,{op:'chat',id:3,text:'next'}],0]);
    await queue.close();
    for(const mobile of [false,true]){
      const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
      await p.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}));
      await p.addInitScript(android=>{
        Object.defineProperty(navigator,'clipboard',{value:undefined});
        window.commands=[];window.sent=[];window.guards=[];
        if(!android){window.chrome??={};window.chrome.webview={postMessage:m=>commands.push(m),addEventListener:(name,f)=>window.emit=data=>f({data})};}
      },mobile);
      await p.goto('https://muislink.invalid/');
      const button=p.locator('.commClipboard button');
      assert.deepEqual(await p.evaluate(android=>{
        if(android){
          const {port1}=new MessageChannel();port1.postMessage=m=>commands.push(m);
          const deliver=source=>dispatchEvent(new MessageEvent('message',{source,ports:[port1],data:'muislink-clipboard-v1'}));
          deliver(window);if(port1.onmessage)throw Error('accepted page port');deliver(null);
          window.emit=data=>port1.onmessage({data});
        }
        window.api=MUISLinkCommunication;
        window.s={host:!android,state:'live',send:(kind,m,guard)=>{if(kind!==1)throw Error('wrong kind');sent.push(m);if(guard)guards.push(guard);}};
        window.recv=m=>api.receive(s,m);window.state=(epoch,on)=>recv({op:'clipboardState',epoch,on});
        window.change=t=>emit('clipboard:changed:'+btoa(String.fromCharCode(...new TextEncoder().encode(t))));
        document.querySelector('#home').hidden=android;document.querySelector('#remote').hidden=!android;
        document.querySelector('#start').hidden=true;document.querySelector('#waiting').hidden=false;
        emit('clipboard:ready');api.start(s);recv({op:'communication',version:1});change('old');
        return [sent,commands];
      },mobile),[[{op:'communication',version:1,clipboard:1}],[]]);
      await p.click('#commToggle');assert.ok(await button.isDisabled());assert.ok(await p.locator('.commActions button:last-child').isEnabled());
      if(mobile)assert.match(await p.locator('.commClipboard').innerText(),/focus/);
      await p.evaluate(()=>recv(sent[0]));
      for(const [width,height,zoom] of [[320,568,1],[640,320,1],[768,900,1.25],[1280,800,1]]){
        await p.setViewportSize({width,height});
        assert.equal(await p.evaluate(z=>{
          const panel=document.querySelector('#commPanel'),btn=panel.querySelector('.commClipboard button'),label=btn.textContent;
          panel.style.zoom=z;btn.textContent+=' LongLabel'.repeat(6);btn.scrollIntoView({block:'nearest'});
          const bad=[panel,...panel.querySelectorAll('.commClipboard,.commClipboard button')].find(e=>e.scrollWidth>e.clientWidth+1);
          const r=btn.getBoundingClientRect();btn.textContent=label;
          return bad?.tagName||(r.left<0||r.right>innerWidth+1||!r.height?'bounds':'');
        },zoom),'');
      }
      await button.click();
      assert.deepEqual(await p.evaluate(()=>{
        if(!muislinkClipboardRequested())throw Error('missing pending request');change('pending');emit('clipboard:enabled');change('unpaired');state(5,true);
        for(const x of ['@@','/w==','A'.repeat(65540)])emit('clipboard:changed:'+x);
        change('x'.repeat(16385));change('local 🌍');change('local 🌍');
        return [commands,sent.map(m=>m.op),sent.at(-1).text,guards[0](),muislinkClipboardAllowed()];
      }),[['clipboard:enable'],['communication','clipboardState','clipboardText'],'local 🌍',true,true]);
      assert.deepEqual(await p.evaluate(()=>{
        window.packet={op:'clipboardText',epoch:5,peer:sent[1].epoch,id:1,text:'remote'};
        for(const extra of [{epoch:4},{peer:0},{id:NaN},{text:'\u0000'},{text:'x'.repeat(16385)},{text:'\ud800'}])recv({...packet,...extra});
        recv(packet);recv({...packet,text:'replay'});change('remote');
        return [commands,sent.length,document.querySelector('.commLog').childElementCount];
      }),[['clipboard:enable','clipboard:write:cmVtb3Rl'],3,0]);
      assert.deepEqual(await p.evaluate(()=>{
        change('文'.repeat(16384));recv({...packet,id:2,text:'A'});change('B');change('A');
        if(sent.at(-1).text!=='A')throw Error('suppressed a fresh copy');
        for(let i=0;i<12;i++){change('copy'+i);recv({...packet,id:i+2,text:'incoming'+i});}
        state(6,false);state(5,true);change('late');emit('clipboard:enabled');
        return [sent[3].text.length,guards.length,commands.length,commands.at(-1),guards[0](),muislinkClipboardAllowed()];
      }),[16384,8,10,'clipboard:disable',false,false]);
      assert.ok(await button.isDisabled());await p.evaluate(()=>emit('clipboard:disabled'));await button.click();
      await p.evaluate(()=>{emit('clipboard:enabled');state(7,true);recv({...packet,epoch:7,id:99});});
      await button.click();assert.deepEqual(await p.evaluate(()=>[commands.length,commands.at(-1),sent.at(-1).on]),[12,'clipboard:disable',false]);
      await p.evaluate(()=>emit('clipboard:disabled'));await button.click();
      assert.deepEqual(await p.evaluate(()=>{
        api.stop();api.stop();const old=s;s={...s};api.start(s);recv(sent[0]);emit('clipboard:enabled');change('late');
        const result=[api.receive(old,packet),muislinkClipboardAllowed(),commands.at(-1),document.querySelector('.commClipboard button').disabled];
        emit('clipboard:disabled');api.stop();return [...result,!!document.querySelector('#commPanel')];
      }),[false,false,'clipboard:disable',true,false]);
      assert.deepEqual(errors,[]);await p.close();
    }
    console.log('Both synthetic clipboard adapters passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
