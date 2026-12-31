'use strict';
// Node 22+. Only --run-physical reaches ADB. Never import native.cjs (runs on load).
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const pkg='app.muislink.viewer.test', origin='https://muislink.invalid/';
const root=path.resolve(__dirname,'..'), apk=path.join(root,'.work/MUISLinkViewerTest.apk');
const exe=path.join(root,'.work/MUISLinkTest.exe');
const relay='tcp:18789', forward='tcp:19333';
const lines=s=>s.split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean);
let phase='arguments';
function artifacts(){
  // Reviewed synthetic host and aapt2-verified debuggable test APK only.
  for(const [file,digest] of [[exe,'6e7211a539f16bb680a9274f161d43ff40b19fb15341968a619266368dae281b'],[apk,'39c79d5a3b86235de5c82ad56b2792d1092e68a46fd74256cb0139f049294bf9']])
    assert(createHash('sha256').update(fs.readFileSync(file)).digest('hex')===digest);
}
function device(reply){
  const rows=lines(reply);assert(rows.length===2&&rows[0]==='List of devices attached');
  const [serial,state,...meta]=rows[1].split(/\s+/);
  assert(state==='device'&&!serial.startsWith('emulator-')&&!meta.some(s=>s.startsWith('usb:')));
  assert(/^(?:[\d.]+:\d+|adb-[\w.-]+\._adb-tls-connect\._tcp\.?)$/.test(serial));
  const ids=meta.filter(s=>s.startsWith('transport_id:'));
  assert(ids.length===1&&/^transport_id:[1-9]\d*$/.test(ids[0]));
  return {serial,id:ids[0].split(':')[1]};
}
function awake(power,policy){
  assert(/\bmWakefulness=Awake\b/.test(power)&&!/\bmWakefulness=(?!Awake\b)/.test(power));
  const keys=[...policy.matchAll(/\b(?:mShowingLockscreen|isStatusBarKeyguard|mKeyguardShowing|showing|inputRestricted|mInputRestricted)=(true|false)\b/g)];
  assert(keys.some(m=>/^(?:mShowingLockscreen|mKeyguardShowing|showing)=/.test(m[0]))&&keys.every(m=>m[1]==='false'));
}
function identity(model,api,qemu,boot,user){
  assert(model==='Infinix X6812'&&api==='30'&&['','0'].includes(qemu)&&boot==='1'&&user==='0');
}
function absent(list){
  const rows=lines(list);assert(rows.includes('package:android')&&rows.every(r=>/^package:[\w.]+$/.test(r))&&!rows.includes('package:'+pkg));
}
function mappings(raw){return lines(raw).map(row=>{const parts=row.split(/\s+/);assert(parts.length===3);return parts;});}
function vacant(f,r){
  assert(![...mappings(f),...mappings(r)].some(row=>row.some(v=>[relay,forward,'tcp:19331'].includes(v))));
}
function owns(raw,local,remote,serial){
  const matches=mappings(raw).filter(row=>row[1]===local);
  return matches.length===1&&matches[0][2]===remote&&(!serial||matches[0][0]===serial);
}
function windowFlags(raw,keep){
  const app=raw.split(/(?=Window #\d+ Window\{)/).filter(w=>/^Window #\d+ Window\{[^\n]*\bu0 app\.muislink\.viewer\.test\//.test(w)&&w.includes('mAttrs='));
  return app.length===1&&/\bSECURE\b/.test(app[0])&&/\bKEEP_SCREEN_ON\b/.test(app[0])===keep;
}
function offline(){
  const h='List of devices attached\r\r\n',row='192.0.2.1:1234 device model:Infinix_X6812 transport_id:7';
  assert(device(h+row).id==='7');
  for(const bad of ['',row+'\n'+row,row.replace('device','offline'),row.replace('device','unauthorized'),row.replace(/^[^ ]+/,'emulator-5580'),row.replace('transport_id:7',''),row+' usb:1'])assert.throws(()=>device(h+bad));
  const good=['Infinix X6812','30','0','1','0'];identity(...good);
  for(const [i,v] of ['other','31','1','0','10'].entries())assert.throws(()=>identity(...good.with(i,v)));
  awake('mWakefulness=Awake','showing=false inputRestricted=false');
  for(const p of ['','showing=true','showing=false inputRestricted=true','showing=false mShowingLockscreen=true'])assert.throws(()=>awake('mWakefulness=Awake',p));
  assert.throws(()=>awake('mWakefulness=Asleep','showing=false'));
  absent('package:android');assert.throws(()=>absent(''));assert.throws(()=>absent('package:android\npackage:'+pkg));
  vacant('x tcp:1 tcp:2','');assert.throws(()=>vacant('x '+forward+' tcp:2',''));assert.throws(()=>vacant('','x '+relay+' '+relay));
  assert(owns('x tcp:1 tcp:2','tcp:1','tcp:2','x'));assert(!owns('x tcp:1 tcp:3','tcp:1','tcp:2','x'));assert(!owns('y tcp:1 tcp:2','tcp:1','tcp:2','x'));
  const w='Window #0 Window{abc u0 '+pkg+'/Activity}\nmAttrs= SECURE KEEP_SCREEN_ON';
  assert(windowFlags(w,true)&&!windowFlags(w,false)&&windowFlags(w.replace('KEEP_SCREEN_ON',''),false)&&!windowFlags(w.replace(pkg,'other'),true));
  console.log('PASS offline device, lock, package, mapping ownership and window fixtures');
}
async function free(port){
  const listener=net.createServer().listen(port,'127.0.0.1');await once(listener,'listening');await new Promise(resolve=>listener.close(resolve));
}
async function run(){
  phase='test artifact verification';artifacts();
  delete process.env.DEBUG;delete process.env.PWDEBUG;
  const {chromium}=require('../.tools/browser/node_modules/playwright-core');
  const {pair,ready,sleep,serverURL}=require('./session.cjs');
  const adb=(...args)=>execFileSync('adb.exe',args,{encoding:'utf8',timeout:45000,windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:8388608}).trim();
  phase='single authorized Wi-Fi transport';
  const target=device(adb('devices','-l'));
  const cmd=(...args)=>adb('-t',target.id,...args),sh=(...args)=>cmd('shell',...args);
  function same(){const d=device(adb('devices','-l'));assert(d.id===target.id&&d.serial===target.serial);}
  function unlocked(){awake(sh('dumpsys','power'),sh('dumpsys','window','policy'));}
  function preflight(){
    same();phase='physical model, API and user';
    const prop=k=>sh('getprop',k);
    identity(prop('ro.product.model'),prop('ro.build.version.sdk'),prop('ro.kernel.qemu'),prop('sys.boot_completed'),sh('am','get-current-user'));
    assert(['','0'].includes(prop('ro.boot.qemu')));
    phase='awake and unlocked';unlocked();phase='package and port conflicts';
    absent(sh('pm','list','packages','-u'));vacant(cmd('forward','--list'),cmd('reverse','--list'));
  }
  const undo=[];
  async function cleanup(){
    let failed=false;
    while(undo.length){const action=undo.pop();try{await action();}catch{failed=true;}}
    if(failed){console.error('Cleanup incomplete. Check test resources before retrying.');process.exitCode=1;}
  }
  let interrupted=false;
  const interrupt=()=>{interrupted=true;};process.on('SIGINT',interrupt);process.on('SIGTERM',interrupt);
  function active(){assert(!interrupted);}
  function launch(file,args,extra={}){
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(MUISLINK_|REACH_|WEBVIEW2_)/i.test(k)));
    const child=spawn(file,args,{env:{...env,...extra},windowsHide:true,stdio:'ignore'});
    child.on('error',()=>{interrupted=true;});
    undo.push(async()=>{if(child.pid&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done;}});
    return child;
  }
  function map(kind,local,remote){
    active();same();const serial=kind==='forward'?target.serial:null;
    cmd(kind,'--no-rebind',local,remote);
    undo.push(()=>{same();const list=cmd(kind,'--list');if(!mappings(list).some(r=>r[1]===local))return;
      assert(owns(list,local,remote,serial));cmd(kind,'--remove',local);assert(!mappings(cmd(kind,'--list')).some(r=>r[1]===local));});
    assert(owns(cmd(kind,'--list'),local,remote,serial));
  }
  async function connect(port){
    const url='http://127.0.0.1:'+port;await ready(url+'/json/version',20000);
    let entries;
    for(let i=0;i<50;i++){
      entries=(await (await fetch(url+'/json/list',{redirect:'error',signal:AbortSignal.timeout(3000)})).json()).filter(p=>p.type==='page');
      if(entries.length===1&&entries[0].url===origin)break;await sleep(200);
    }
    assert(entries.length===1&&entries[0].url===origin);
    const browser=await chromium.connectOverCDP(url,{timeout:15000});undo.push(()=>browser.close());
    const pages=browser.contexts().flatMap(c=>c.pages());assert(pages.length===1&&pages[0].url()===origin);
    const p=pages[0];p.setDefaultTimeout(12000);await p.locator('#settings').waitFor();
    // In-memory routing only. Avoid configure()'s page-error logging and persisted preferences.
    await p.evaluate(local=>{
      const WS=window.WebSocket;
      window.WebSocket=class extends WS{constructor(url){if(url!==server+'/v1')throw Error();super(local+'/v1');}};
      relay=true;
    },serverURL);
    return p;
  }
  async function flags(keep){
    const end=performance.now()+8000;
    do{active();unlocked();if(windowFlags(sh('dumpsys','window','windows'),keep))return;await sleep(300);}while(performance.now()<end);
    throw Error();
  }
  try{
    preflight();for(const port of [18789,19331,19333])await free(port);
    phase='local backend and synthetic host';
    const backend=launch(path.join(root,'dist/MUISLinkServer.exe'),['-listen','127.0.0.1:18789']);
    await ready('http://127.0.0.1:18789/healthz');assert(backend.exitCode===null);active();
    const profile=fs.mkdtempSync(path.join(root,'.work/physical-'));
    undo.push(async()=>{
      assert(path.dirname(profile)===path.join(root,'.work')&&/^physical-[a-zA-Z0-9]{6}$/.test(path.basename(profile)));
      // WebView2 child processes may retain profile handles after the host exits.
      for(let attempt=0;attempt<30;attempt++){
        if(!fs.existsSync(profile))return;
        assert(!fs.lstatSync(profile).isSymbolicLink());
        try{await fs.promises.rm(profile,{recursive:true,force:true});return;}
        catch(e){if(!['EBUSY','EPERM','ENOTEMPTY','EACCES'].includes(e.code))throw e;await sleep(500);}
      }
      if(fs.existsSync(profile)){console.error('Temporary Windows test profile still in use');throw Error();}
    });
    const desktop=launch(exe,[],{WEBVIEW2_USER_DATA_FOLDER:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=19331 --disable-background-networking --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows'});
    const host=await connect(19331);assert(desktop.exitCode===null);
    await host.evaluate(()=>{window.audit=[];chrome.webview.addEventListener('message',e=>{if(['observed:key','observed:pointer'].includes(e.data))audit.push(e.data);});});
    preflight();active();artifacts();phase='test-only installation';
    assert(/^Success$/m.test(cmd('install','-R','--user','0',apk)));
    const packagePath=()=>sh('pm','path','--user','0',pkg);
    let ownedPath;
    undo.push(()=>{same();assert(ownedPath&&packagePath()===ownedPath);assert(cmd('uninstall','--user','0',pkg)==='Success');absent(sh('pm','list','packages','-u'));});
    ownedPath=packagePath();assert(ownedPath.startsWith('package:')&&ownedPath.endsWith('/base.apk'));
    phase='scoped WebView attachment';map('reverse',relay,relay);unlocked();active();
    assert(/Status: ok/.test(sh('am','start','--user','0','-W','-n',pkg+'/app.muislink.viewer.MainActivity')));
    const pid=sh('pidof',pkg);assert(/^\d+$/.test(pid));
    map('forward',forward,'localabstract:webview_devtools_remote_'+pid);
    const viewer=await connect(19333);assert(sh('pidof',pkg)===pid);
    const cdp=await viewer.context().newCDPSession(viewer);
    async function touch(drag){
      active();const r=await viewer.locator('#stage').boundingBox();assert(r&&r.width>120&&r.height>60);
      const send=(type,dx)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:r.x+r.width/2+dx,y:r.y+r.height/2,id:0}]});
      await send('touchStart',0);
      if(drag){await send('touchMove',20);await sleep(100);await send('touchMove',40);await sleep(100);}
      await send('touchEnd',0);
    }
    async function sample(){
      active();assert(await host.evaluate(()=>current?.host&&current.state==='live'&&current.media.relayOnly));
      return viewer.evaluate(()=>{
        const canvas=current?.media?.canvas;
        if(current?.state!=='live'||current.host||document.hidden||$('remote').hidden||!current.media.relayOnly||current.media.rtcLive||$('route').textContent!=='Relay'||canvas.hidden||canvas.width!==640||canvas.height!==360)throw Error();
        const row=canvas.getContext('2d').getImageData(0,180,640,1).data;
        for(let i=1;i<row.length;i+=4)if(row[i]>160)return (i-1)/4;
        throw Error();
      });
    }
    phase='view-only isolation';await pair(host,viewer,'viewOnly');await flags(true);await sample();
    assert(!await viewer.locator('#keys').isVisible());await touch(false);
    await viewer.evaluate(()=>current.send(3,{t:'k',k:13}));await sleep(750);await sample();
    assert(await host.evaluate(()=>!current.control&&audit.length===0));
    await viewer.locator('#end').click();await host.locator('#start').waitFor();await flags(false);
    console.log('PASS synthetic view-only protection and viewer stop');
    phase='fresh control approval';active();await pair(host,viewer,'control');await flags(true);
    await host.evaluate(()=>{window.buttons=[];const original=current.input.bind(current);current.input=m=>{if(m.t==='p')buttons.push(m.b);return original(m);};});
    phase='toolbar and touch modes';
    const click=id=>viewer.locator('#'+id).click(),mode=async label=>assert(await viewer.locator('#modeLabel').textContent()===label);
    await mode('Trackpad');
    for(const open of [false,true]){await click('toolsToggle');assert(await viewer.locator('#pointerBar').isVisible()===open);assert(await viewer.locator('#toolsToggle').getAttribute('aria-expanded')===String(open));}
    await click('direct');await mode('Direct');await touch(false);
    await host.waitForFunction(()=>buttons.join(',').includes('1,2')&&audit.includes('observed:pointer'));
    await click('direct');await mode('Trackpad');await sleep(300);
    await host.evaluate(()=>{buttons.length=audit.length=0;});
    phase='drag and keyboard sink';await click('drag');await mode('Drag');await touch(true);await mode('Trackpad');
    await host.waitForFunction(()=>/1,0(,0)*,2/.test(buttons.join(','))&&audit.filter(x=>x==='observed:pointer').length>=3);
    await viewer.locator('[data-key="13"]').click();await host.waitForFunction(()=>audit.includes('observed:key'));
    console.log('PASS toolbar, Direct tap, Trackpad drag and intercepted Enter');
    phase='125-second relay motion';const start=performance.now();let last=start,prev=await sample(),changes=0,next=15000;
    do{
      await sleep(750);const pos=await sample(),t=performance.now();assert(t-last<8000);
      if(Math.abs(pos-prev)>8){changes++;last=t;prev=pos;}
      if(t-start>=next){await flags(true);next+=15000;}
    }while(last-start<125000);
    assert(changes>=20);await flags(true);console.log('PASS Relay motion ms',Math.floor(last-start),'changes',changes);
    phase='host stop and screen flag release';await clickHostStop();
    async function clickHostStop(){await host.locator('#cancel').click();await viewer.locator('#start').waitFor();await host.locator('#start').waitFor();await flags(false);assert(await viewer.evaluate(()=>!current&&!window.muislinkActive));}
    console.log('PASS host stop and screen flag release');
  }finally{await cleanup();process.off('SIGINT',interrupt);process.off('SIGTERM',interrupt);}
  if(!process.exitCode)console.log('PASS physical test cleanup');
}
async function main(){
  assert(process.argv.length===3);
  if(process.argv[2]==='--check-guards')return offline();
  assert(process.argv[2]==='--run-physical');await run();
}
main().catch(()=>{console.error('FAIL physical Android harness at',phase);process.exitCode=1;});
