// Run with node tests/pointer.cjs. No build, network, screen capture or native input.
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const assert = require('node:assert/strict');
const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',name),'utf8');
(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage({hasTouch:true,viewport:{width:390,height:820}});
    const errors = []; page.on('pageerror',e=>errors.push(e.message));
    await page.setContent(read('index.html').replace('/*STYLE*/',()=>read('style.css')).replace('/*APP*/',()=>`
      const $ = id=>document.getElementById(id), current={state:'live',host:false,control:true};
      window.packets=[]; function input(p){packets.push(p)}
      ${read('pointer.js')}
      $('home').hidden=true; $('remote').hidden=$('keys').hidden=false;
      $('still').width=1600; $('still').height=900; MUISLinkPointer.start();
      window.touch=(type,x=0,y=0,id=2)=>{
        const r=$('stage').getBoundingClientRect();
        $('stage').dispatchEvent(new PointerEvent('pointer'+type,{pointerType:'touch',pointerId:id,clientX:r.left+r.width/2+x,clientY:r.top+r.height/2+y,bubbles:true,cancelable:true}));
      };
    `));
    assert.deepEqual(errors,[]);
    const settle=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))));
    const run=async fn=>{await page.evaluate(fn);await settle();return page.evaluate(()=>packets.splice(0));};
    const codes=ps=>ps.map(p=>p.b);
    await settle();
    assert.deepEqual(await run(()=>{touch('down');touch('up');$('loading').hidden=true;}),[]);
    const box=await page.locator('#stage').boundingBox();
    await page.touchscreen.tap(box.x+80,box.y+box.height/2);
    assert.deepEqual(codes(await run(()=>{})),[1,2]);
    await page.evaluate(()=>{touch('down');touch('cancel');});
    await page.waitForTimeout(600);
    assert.deepEqual(await run(()=>{}),[]);
    assert.deepEqual(await run(()=>{
      $('direct').click();$('drag').click();$('toolsToggle').click();
      if (!$('pointerBar').hidden || $('drag').getAttribute('aria-pressed')!=='false') throw Error('collapse retained drag');
      MUISLinkPointer.start();
      if ($('pointerBar').hidden || $('modeLabel').textContent!=='Trackpad') throw Error('stale session mode');
    }),[]);
    const fine=await run(()=>{
      $('speed').value='0.25';touch('down');
      for(let i=1;i<=40;i++)touch('move',i/8);
      touch('up',5);
    });
    assert.deepEqual(codes(fine),[0]);
    assert.equal(fine[0].x,Math.round((.5+1.25/390)*65535));
    assert.deepEqual(codes(await run(()=>{touch('down');touch('up',2);})),[1,2]);
    await page.evaluate(()=>MUISLinkPointer.start());
    const fast=await run(()=>{$('speed').value='2';touch('down');touch('move',20);touch('up',20);});
    assert.equal(fast[0].x,Math.round((.5+40/390)*65535));
    await page.evaluate(()=>{$('speed').value='1';MUISLinkPointer.start();});
    const swipe=await run(()=>{touch('down');touch('move',20);touch('up',40);});
    assert.deepEqual(codes(swipe),[0]); assert.equal(swipe[0].x,Math.round((.5+40/390)*65535));
    const taps=await run(()=>{for(let i=0;i<2;i++){touch('down',-80);touch('up',-80);}});
    assert.deepEqual(codes(taps),[1,2,1,2]);assert.equal(taps[0].x,swipe[0].x);
    assert.deepEqual(codes(await run(()=>{$('drag').click();touch('down');touch('move',20);touch('cancel');touch('up');})),[1,2]);
    assert.deepEqual(codes(await run(()=>{touch('down');touch('down',50,0,3);touch('up',50,0,3);touch('up');})),[3]);
    assert.deepEqual(await run(()=>{touch('down');touch('down',50,0,3);touch('up');touch('move',60,0,3);touch('up',50,0,3);}),[]);
    assert.deepEqual(await run(()=>{touch('down');touch('down',50,0,3);touch('up');touch('cancel',50,0,3);}),[]);
    assert.deepEqual(await run(()=>{$('drag').click();touch('down');touch('down',50,0,3);touch('up');touch('up',50,0,3);}),[]);
    for(const interrupt of ['lostpointercapture','route','loading','resize']){
      await page.evaluate(value=>window.interrupt=value,interrupt);
      const events=await run(async()=>{
        $('drag').click();touch('down');touch('move',20);
        switch(window.interrupt){
          case 'lostpointercapture': $('stage').dispatchEvent(new PointerEvent('lostpointercapture',{pointerId:2}));break;
          case 'route': $('video').hidden=false;break;
          case 'loading': $('loading').hidden=false;break;
          case 'resize': $('still').width=1500;break;
        }
        await Promise.resolve();
        window.beforeLift=packets.map(m=>m.b);touch('up',20);
        $('video').hidden=$('loading').hidden=true;$('still').width=1600;
      });
      assert.deepEqual(await page.evaluate(()=>beforeLift),[1,2],interrupt);
      assert.deepEqual(codes(events),[1,2]);
    }
    assert.deepEqual(codes(await run(()=>{touch('down');touch('down',100,0,3);touch('move',0,32);touch('move',100,32,3);touch('up',100,32,3);touch('up',0,32);})),[4]);
    const leaked=await run(()=>{
      touch('down');touch('move',20);touch('down',100,0,3);
      touch('move',0);touch('move',120,0,3);
    });
    const pinchLabel=await page.locator('#fit').innerText();
    const cleanup=await run(()=>{touch('up',120,0,3);touch('up');$('fit').click();});
    const vertical=await run(()=>{
      touch('down',0,-40);touch('down',0,40,3);
      touch('move',0,72,3);touch('move',0,-8);
      touch('up',0,72,3);touch('up',0,-8);
    });
    assert.deepEqual({leaked:codes(leaked),pinchLabel,cleanup,vertical:codes(vertical),fit:await page.locator('#fit').innerText()},
      {leaked:[],pinchLabel:'Fit · 150%',cleanup:[],vertical:[4],fit:'Fit'});
    assert.deepEqual(await run(()=>{
      touch('down',0,-40);touch('down',0,40,3);
      touch('move',0,-80);touch('move',0,80,3);
      touch('up',0,-80);touch('up',0,80,3);
    }),[]);
    assert.equal(await page.locator('#fit').innerText(),'Fit · 200%');
    await page.evaluate(()=>$('fit').click());
    console.log('PASS queued move cancellation, sequential vertical scroll and vertical pinch');
    await page.evaluate(()=>touch('down'));await page.waitForFunction(()=>packets.length===1,null,{timeout:2000});
    assert.deepEqual(codes(await run(()=>touch('up'))),[3]);
    assert.deepEqual(await run(()=>{$('direct').click();touch('down',0,200);touch('up',0,200);}),[]);
    assert.deepEqual(await run(()=>{touch('down',-40);touch('down',40,0,3);touch('move',-80);touch('move',80,0,3);touch('up',80,0,3);touch('up',-80);}),[]);
    assert.equal(await page.locator('#fit').innerText(),'Fit · 200%');
    const direct=await run(()=>{$('pan').click();touch('down');touch('move',40);touch('up',40);$('pan').click();touch('down',118);touch('up',118);});
    assert.deepEqual(codes(direct),[1,2]);assert.equal(direct[0].x,Math.round(.6*65535));
    assert.deepEqual(codes(await run(()=>{$('fit').click();$('drag').click();touch('down');touch('move',18);window.dispatchEvent(new Event('blur'));touch('up');})),[1,2]);
    console.log('PASS loading, relative movement, taps, drag cancellation, scroll, hold, letterbox, pinch and pan');
    const r=await page.locator('#stage').boundingBox();await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
    assert.deepEqual(codes(await run(()=>{})).filter(Boolean),[1,2]);
    assert.deepEqual(codes(await run(()=>{$('drag').click();touch('down');touch('move',30);MUISLinkPointer.stop();touch('up');})),[1,2]);
    assert.deepEqual(await run(()=>{current.control=false;$('keys').hidden=true;MUISLinkPointer.start();touch('down');touch('up');$('left').click();$('right').click();$('zoomIn').click();}),[]);
    assert.equal(await page.locator('#fit').innerText(),'Fit · 150%');
    assert.deepEqual(await run(()=>{
      $('fit').click();touch('down',0,-40);touch('down',0,40,3);
      touch('move',0,-72);touch('move',0,8,3);
      touch('up',0,-72);touch('up',0,8,3);
    }),[]);
    assert.equal(await page.locator('#fit').innerText(),'Fit');
    await page.evaluate(()=>{touch('down',-40);touch('down',40,0,3);touch('move',120,0,3);});
    await page.waitForFunction(()=>$('fit').textContent==='Fit · 200%',null,{timeout:2000});
    assert.deepEqual(await run(()=>{touch('up',120,0,3);touch('up',-40);}),[]);
    console.log('PASS desktop mouse, stop releases held button, view-only scroll suppression and anchored pinch');
    await page.evaluate(()=>{current.control=true;$('keys').hidden=false;MUISLinkPointer.start();$('route').textContent='Very long connection route '.repeat(12);});
    for(const [width,height] of [[320,568],[740,320],[1024,768],[1440,900]]){
      await page.setViewportSize({width,height});await settle();
      assert.ok(await page.evaluate(()=>{
        const end=$('end').getBoundingClientRect(),bar=$('pointerBar');
        return end.right<=innerWidth && end.left>=0 && $('stage').clientHeight>100 && bar.clientWidth<=innerWidth && bar.getBoundingClientRect().bottom<=innerHeight;
      }),`layout ${width}`);
    }
    assert.deepEqual(errors,[]);console.log('PASS narrow, landscape, tablet and desktop layout');
    for(const [width,height] of [[360,780],[820,390]]){
      await page.setViewportSize({width,height});await settle();
      for(const z of [1,1.5]){
        await page.evaluate(scale=>{
          MUISLinkPointer.start();if($('direct').textContent!=='Direct')$('direct').click();
          if(scale>1)$('zoomIn').click();
          const r=$('stage').getBoundingClientRect(), fit=Math.min(r.width/1600,r.height/900);
          const dx=1600*fit*scale,dy=900*fit*scale;
          for(const y of [-.3,0,.3])for(const x of [-.3,0,.3]){
            touch('down',x*dx,y*dy);touch('up',x*dx,y*dy);
          }
          if(dx<r.width-4){touch('down',dx/2+1);touch('up',dx/2+1);}
          if(dy<r.height-4){touch('down',0,dy/2+1);touch('up',0,dy/2+1);}
        },z);
        const ps=await run(()=>{});
        assert.deepEqual(codes(ps),Array(9).fill([1,2]).flat());
        for(const [i,p] of ps.entries()){
          const n=Math.floor(i/2);
          assert.ok(Math.abs(p.x/65535-(.2+.3*(n%3)))*1600<=2);
          assert.ok(Math.abs(p.y/65535-(.2+.3*Math.floor(n/3)))*900<=2);
        }
      }
    }
    const edge=await run(()=>{
      $('direct').click();MUISLinkPointer.start();$('speed').value='1';
      touch('down');touch('up',220);$('zoomIn').click();$('zoomIn').click();
      const r=$('stage').getBoundingClientRect(),c=$('pointerCursor').getBoundingClientRect();
      window.visible=c.left>=r.left && c.right<=r.right;
      $('pan').click();touch('down');touch('up',700);$('pan').click();
      const w=Math.min(r.width,r.height*16/9)*2.25;
      // At maximum rightward pan, the image left edge aligns with the stage.
      window.expectedEdge=Math.round((r.width-16)/w*65535);
      touch('down');touch('up');
    });
    assert.equal(await page.evaluate(()=>window.visible),true);
    assert.deepEqual(codes(edge),[1,2]);assert.equal(edge[0].x,await page.evaluate(()=>expectedEdge));
    assert.deepEqual(codes(await run(()=>{
      $('fit').click();$('drag').click();touch('down');touch('move',30);
      $('loading').hidden=true;
      return Promise.resolve().then(()=>{window.stillHeld=packets.length===1;touch('up',30);});
    })),[1,2]);
    assert.equal(await page.evaluate(()=>stillHeld),true);
    const late=await run(()=>{
      let now=100;Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
      try {
        touch('down');now+=600;touch('up');
        touch('down');touch('down',40,0,3);touch('up');now+=400;touch('up',40,0,3);
      } finally {delete performance.now;}
    });
    assert.deepEqual(codes(late),[3]);
    assert.deepEqual(errors,[]);console.log('PASS 36 direct targets, letterboxing and zoomed trackpad edges');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
