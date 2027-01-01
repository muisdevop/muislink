// node tests/pip-session.cjs — intercepted Edge page, no device or network.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',f),'utf8');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+read('communication.css')).replace('/*APP*/',()=>['media','shortcuts','app','pointer','communication'].map(n=>read(n+'.js')).join('\n'));
    for(const control of [false,true]){
      const p=await browser.newPage({viewport:{width:360,height:700}}),errors=[];
      p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
      await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}));
      await p.goto('https://muislink.invalid/');
      assert.deepEqual(await p.evaluate(control=>{
        Object.defineProperty(navigator,'clipboard',{value:undefined});
        window.calls=[];window.inputs=[];
        function bind(name){
          const {port1}=new MessageChannel();port1.postMessage=m=>calls.push(m);
          const deliver=source=>dispatchEvent(new MessageEvent('message',{source,ports:[port1],data:'muislink-'+name+'-v1'}));
          deliver(window);if(port1.onmessage)throw Error('accepted page port');deliver(null);
          return data=>port1.onmessage({data});
        }
        window.nativePip=bind('pip');window.clip=bind('clipboard');clip('clipboard:ready');
        window.startViewer=()=>{
          const s=current=new Session(false,'');window.muislinkActive=true;
          s.crypto={seal:async(k,m)=>[k,m]};s.ws={bufferedAmount:0,readyState:3,send:([k,m])=>{if(k===3)inputs.push(m.b??m.t);}};
          s.live(control?'control':'view');$('still').width=640;$('still').height=360;$('loading').hidden=true;
          MUISLinkCommunication.receive(s,{op:'communication',version:1,clipboard:1});
        };
        startViewer();const hidden=$('pip').hidden;nativePip('pip:ready');$('pip').click();
        return [hidden,$('pip').hidden,muislinkPip(true),calls];
      },control),[true,false,false,[]]);
      await p.click('#commToggle');await p.click('.commClipboard button');
      await p.evaluate(()=>{clip('clipboard:enabled');MUISLinkCommunication.receive(current,{op:'clipboardState',epoch:1,on:true});if(!muislinkClipboardAllowed())throw Error('consent');$('commToggle').click();});
      await p.locator('#pip').scrollIntoViewIfNeeded();await p.focus('#pip');
      await p.evaluate(async()=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const rect=$('stage').getBoundingClientRect();
        $('stage').dispatchEvent(new PointerEvent('pointerdown',{pointerType:'mouse',pointerId:42,clientX:rect.width/2,clientY:rect.top+rect.height/2}));
        await current.out;
        window.oldShortcut=document.querySelector('#remoteShortcuts button');
        const seal=current.crypto.seal,gate=new Promise(r=>window.resume=r);
        current.crypto.seal=async(k,m)=>{if(k===3&&m.t==='k')await gate;return seal(k,m);};
        input({t:'k',k:13});$('pip').focus();
      });
      await p.keyboard.press('Enter');
      assert.deepEqual(await p.evaluate(async()=>{
        resume();await current.out;const s=current;
        input({t:'k',k:8});oldShortcut?.click();s.media.input({t:'shortcut',name:'Ctrl+C'});
        const ok=muislinkPip(true);document.dispatchEvent(new KeyboardEvent('keydown',{key:'a'}));
        $('ime').value='pending';$('ime').dispatchEvent(new Event('input'));s.send(3,{t:'k',k:13});await s.out;
        return [ok,calls,inputs,muislinkClipboardAllowed(),$('end').getClientRects().length,$('stage').clientHeight===innerHeight];
      }),[true,['clipboard:enable','clipboard:disable','pip:enter'],control?[1,2]:[],false,0,true]);
      assert.equal(await p.evaluate(()=>muislinkPip(false)),true);
      assert.ok(await p.isVisible('#end'));assert.equal(await p.locator('#remoteShortcuts').count(),Number(control));
      await p.click('#pip');await p.evaluate(()=>nativePip('pip:error'));assert.ok(await p.isVisible('#pipStatus'));
      await p.focus('#stage');await p.keyboard.press('ArrowRight');
      assert.deepEqual(await p.evaluate(async()=>{await current.out;return inputs;}),control?[1,2,'k']:[]);
      await p.click('#pip');assert.deepEqual(await p.evaluate(()=>{
        if(!muislinkPip(true))throw Error('entry');muislinkStop();const ended=!current&&!muislinkActive&&$('remote').hidden;
        startViewer();nativePip('pip:error');const result=[ended,muislinkPip(true),muislinkPip(false),$('remote').classList.contains('miniature'),$('pipStatus').hidden];
        muislinkStop();return result;
      }),[true,false,false,false,true]);
      assert.deepEqual(errors,[]);await p.close();
    }
    console.log('Synthetic PiP viewer checks passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
