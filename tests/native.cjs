// Run the real embedded clients against the local server. The test build substitutes
// generated frames and input acknowledgements for capture and SendInput.
const {chromium}=require('../.tools/browser/node_modules/playwright-core');
const {spawn,execFileSync}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {ready,configure,pair,input,sleep,base}=require('./session.cjs');
const usePhone=process.argv.includes('--android'),testPort=18789;
const procs=[],browsers=[];
function launch(exe,args=[],env=process.env){const child=spawn(path.join(base,exe),args,{env,windowsHide:true,stdio:'ignore'});procs.push(child);return child;}
function adb(...args){return execFileSync('adb',['-s','emulator-5580',...args],{encoding:'utf8',windowsHide:true,timeout:60000,stdio:['ignore','pipe','pipe']}).trim();}
async function connect(port,phone=false){
 const url=`http://127.0.0.1:${port}`;await ready(url+'/json/version',22000);
 let target='';for(let i=0;i<50;i++){const pages=await(await fetch(url+'/json/list')).json();target=pages.find(p=>p.url==='https://muislink.invalid/')?.url;if(target)break;await sleep(200);}
 if(!target)throw Error('Embedded page did not navigate to the bundled app');
 const browser=await chromium.connectOverCDP(url,{timeout:18000});browsers.push(browser);
 let page;
 for(let n=0;n<60;n++){page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url()===target);if(page)break;await sleep(150);}
 if(!page){const entries=await(await fetch(url+'/json/list')).json();console.log('CDP target types',entries.map(x=>x.type),'context pages',browser.contexts().map(c=>c.pages().length));throw Error('No MUISLink page');}
 page.on('console',m=>{if(m.type()==='error')console.log('Embedded error',m.text().replace(/(?:https?|wss?):\/\/[^\s']+/g,'[url]').slice(0,170));});
 await page.locator('#settings').waitFor({timeout:10000});
 console.log('PASS',phone?'Android WebView':'Win32 WebView2','loaded, bridge',await page.evaluate(()=>!!window.chrome?.webview));
 return page;
}
async function desktop(port,release=false){
 const child=launch(release?'dist/MUISLink.exe':'.work/MUISLinkTest.exe',[],{...process.env,WEBVIEW2_USER_DATA_FOLDER:path.join(base,'.work','profile-'+port+'-'+process.pid),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port} --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows`});
 const page=await connect(port);assert.equal(child.exitCode,null);return page;
}
let fwd=false,rev=false;
async function android(){
 if(adb('shell','getprop','sys.boot_completed')!=='1')throw Error('Test emulator offline');
 if(adb('reverse','--list').includes('tcp:18789'))throw Error('Test reverse port already assigned');
 adb('reverse','tcp:18789','tcp:18789');rev=true;
 const pkg='app.muislink.viewer.test';
 const status=adb('install','-r',path.join(base,'.work','MUISLinkViewerTest.apk'));assert.ok(status.includes('Success'));
 adb('shell','am','start','-W','-n',pkg+'/app.muislink.viewer.MainActivity');
 await sleep(1400);const pid=adb('shell','pidof',pkg);if(!/^\d+$/.test(pid))throw Error('Android app did not start');
 adb('forward','--no-rebind','tcp:19333','localabstract:webview_devtools_remote_'+pid);fwd=true;
 return connect(19333,true);
}
(async()=>{
 let host,viewer;
 try{
  const server=launch('dist/MUISLinkServer.exe',['-listen','127.0.0.1:'+testPort]);await ready('http://127.0.0.1:'+testPort+'/healthz');assert.equal(server.exitCode,null);
  host=await desktop(19331);viewer=usePhone?await android():await desktop(19332,true);
  await host.evaluate(()=>{window.testEvents=[];chrome.webview.addEventListener('message',e=>{if(typeof e.data==='string'&&e.data.startsWith('observed:'))testEvents.push(e.data);});});
  await configure(host,true);await configure(viewer,false);
  await pair(host,viewer,'viewOnly');assert.equal(await viewer.locator('#keys').isVisible(),false);
  await viewer.evaluate(()=>current.send(3,{t:'k',k:13}));await sleep(300);assert.equal(await host.evaluate(()=>testEvents.length),0);
  console.log('PASS embedded viewer rendered native synthetic frame and view-only blocked input');
  await viewer.locator('#end').click();await host.locator('#start').waitFor();
  await configure(host,false);await pair(host,viewer,'control');
  if(usePhone){
    const r=await viewer.locator('#stage').boundingBox();const cdp=await viewer.context().newCDPSession(viewer);
    for(const type of ['touchStart','touchEnd'])await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchStart'?[{x:r.x+r.width/2,y:r.y+r.height/2,id:0}]:[]});
    await viewer.locator('[data-key="13"]').click();
  }else await input(viewer);
  await host.waitForFunction(()=>testEvents.includes('observed:key')&&testEvents.includes('observed:pointer'));
  console.log('PASS approved',usePhone?'touch':'pointer','and keyboard reached native input sink');
  const rtc=await viewer.waitForFunction(()=>document.getElementById('route').textContent==='WebRTC',null,{timeout:14000}).then(()=>true).catch(()=>false);
  console.log('Active media route',rtc?'WebRTC':'encrypted relay');
  await host.locator('#cancel').click();await viewer.locator('#start').waitFor();console.log('PASS native stop disconnected viewer');
 }catch(e){
  for(const p of [host,viewer])if(p)console.log('Client status',await p.evaluate(()=>({status:document.getElementById('notice').textContent,title:document.getElementById('waitTitle').textContent,phase:typeof current==='object'?current?.state:null})).catch(()=>({})));
  console.error(e.name,e.message.split('\n')[0].replace(/[A-Z]:\\[^\n]+/g,'[local path]').slice(0,140),e.stack?.split('\n').filter(l=>l.includes('.cjs:')).map(l=>l.replace(/^.*[\\/]/,'')).slice(0,2));process.exitCode=1;
 }finally{
  if(usePhone){try{if(fwd)adb('forward','--remove','tcp:19333');if(rev)adb('reverse','--remove','tcp:18789');if(fwd)adb('shell','am','force-stop','app.muislink.viewer.test');}catch{}}
  for(const browser of browsers)await browser.close().catch(()=>{});
  for(const child of procs.reverse())if(child.exitCode===null)child.kill();
 }
})();
