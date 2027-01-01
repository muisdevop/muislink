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
  for(const [file,digest] of [[exe,'96d317f7eea5b533bd894ca0dd37a11b6c0a9389eb7f4f7734f1edcdcc477978'],[apk,'d6d1a37cc30946aa5dd06c091f3cee845764206a1a84fa75b582038f8a109389']])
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
function options(args){
  if(args.length===1&&args[0]==='--check-guards')return 'offline';
  assert(args[0]==='--run-physical'&&(args.length===1||(args.length===2&&['--pip','--pip-shutdown'].includes(args[1]))));
  return args.length===2?args[1].slice(2):'normal';
}
function activityState(raw){
  assert(raw.includes('ACTIVITY MANAGER ACTIVITIES'));
  let pinned=false,found=null,occupied=false;
  for(const line of lines(raw)){
    if(/^(?:\* )?(?:RootTask|Stack|Task)(?: #|\{)/.test(line))pinned=/\bmode=pinned\b/.test(line);
    if(!/^(?:\* )?Hist #\d+: ActivityRecord\{/.test(line))continue;
    occupied ||= pinned;
    if(line.includes(' u0 '+pkg+'/app.muislink.viewer.MainActivity ')){
      assert(!found);found=pinned?'pinned':'present';
    }
  }
  return found||(occupied?'occupied':'absent');
}
function removalState(activity,windows){
  const state=activityState(activity);
  // Hist records are live stack members. Ignore only explicit historical pointers.
  const rows=lines(activity),owned=line=>/\bapp\.muislink\.viewer\.test(?![\w.])/.test(line);
  const references=rows.filter(owned);
  // The Android PiP controller can retain its RemoteAction icon metadata after
  // the activity exits. Require the specific action fields and package icon,
  // and never classify a live activity or focus reference as metadata.
  const actionMetadata=line=>!/(?:ActivityRecord\{|Hist #|mResumedActivity|mFocusedApp|topResumedActivity|Window #)/.test(line)&&
    /\btitle\s*[:=].*\benabled\s*[:=].*\bcontentDescription\s*[:=].*\bicon\s*[:=].*\btyp\s*[:=].*\bpkg\s*[:=]\s*app\.muislink\.viewer\.test(?![\w.])/.test(line);
  const unknown=references.some(line=>!actionMetadata(line)&&!/^(?:m?LastPausedActivity|m?LastStoppedActivity|mLastNoHistoryActivity)\s*[:=]\s*ActivityRecord\{[^{}]+\}$/.test(line));
  const stack=rows.filter(line=>/^(?:\* )?Hist #\d+: ActivityRecord\{[^}]+\}/.test(line));
  const entries=lines(windows).filter(line=>/^Window #\d+ Window\{[^}]+\}/.test(line));
  const hist=stack.filter(owned).length,count=entries.filter(owned).length;
  const activityStatus=['present','pinned'].includes(state)?state:hist?'live':unknown?'unresolved reference':!stack.length?'incomplete dump':'clear';
  // Android 11 retains historical wake-lock owners and display-freeze attribution even after uninstall.
  // Only exclude these explicitly historical fields, never a Window # entry.
  const unknownWindow=lines(windows).some(line=>owned(line)&&!/^mLastWakeLock(?:Holding|Obscuring)Window\s*=/.test(line)&&!/^mLastDisplayFreezeDuration\s*=/.test(line));
  const windowStatus=count?'live':unknownWindow?'unresolved reference':!entries.length?'incomplete dump':'clear';
  return {activityStatus,windowStatus,hist,count,history:references.length>0&&!unknown,occupied:state==='occupied'};
}
function gone(status){return status.activityStatus==='clear'&&status.windowStatus==='clear';}
function offline(){
  assert.equal(options(['--run-physical']),'normal');assert.equal(options(['--run-physical','--pip']),'pip');
  assert.equal(options(['--run-physical','--pip-shutdown']),'pip-shutdown');
  for(const args of [[],['--pip'],['--pip-shutdown'],['--check-guards','--pip-shutdown'],['--run-physical','--pip','--pip-shutdown'],['--check-guards','--pip'],['--run-physical','--other'],['--run-physical','--pip','--pip']])assert.throws(()=>options(args));
  const header='ACTIVITY MANAGER ACTIVITIES (dumpsys activity activities)\n';
  const task='* Task{abc #7 type=standard mode=pinned}\n  * Hist #0: ActivityRecord{abc u0 '+pkg+'/app.muislink.viewer.MainActivity t7}';
  const other=task.replace(pkg,'other'),normal=task.replace('pinned','fullscreen');
  assert.equal(activityState(header+task),'pinned');assert.equal(activityState(header+other),'occupied');
  assert.equal(activityState(header+other+'\n'+normal),'present');assert.throws(()=>activityState(''));
  const background='Window #0 Window{abc u0 other/Activity}';
  const base=header+other.replace('pinned','fullscreen'),empty='\n* RootTask #9 mode=pinned';
  const stale='\nmLastPausedActivity: ActivityRecord{abc u0 '+pkg+'/app.muislink.viewer.MainActivity t-1}';
  const removed=(a,w=background)=>gone(removalState(a,w));
  assert(removed(base)&&removed(base+stale)&&removed(base+empty)&&removed(header+other));
  assert.equal(activityState(base+empty),'absent');assert.throws(()=>activityState(header+task+'\n'+normal));
  for(const live of [normal,task,'mResumedActivity: '+stale.split(': ')[1],'unknown u0 '+pkg+'/.Other'])assert(!removed(base+stale+'\n'+live));
  for(const w of ['',background.replace('other',pkg),background+'\nWindow #1 Window{def u0 Splash Screen '+pkg+'}',background+'\n  package='+pkg])assert(!removed(base+stale,w));
  assert(!removed(header));assert(removed(base,background.replace('other',pkg+'.other')));
  const action='\nRemoteAction(title=Stop enabled=true contentDescription=Stop icon=Icon(typ=RESOURCE pkg='+pkg+'))';
  const wake='\nmLastWakeLockHoldingWindow=null mLastWakeLockObscuringWindow=Window{abc u0 '+pkg+'/Activity}';
  assert(removed(base+action,background+wake));
  const freeze='\nmLastDisplayFreezeDuration=+120ms due to Window{abc u0 '+pkg+'/Activity}';
  assert(removed(base+action,background+wake+freeze));
  assert(!removed(base+action,background+freeze+'\nWindow #1 Window{abc u0 '+pkg+'/Activity}'));
  assert(!removed(base+action,background+freeze+'\nmCurrentFocus=Window{abc u0 '+pkg+'/Activity}'));
  assert(!removed(base+action,freeze));
  assert(!removed(base+action+'\n'+task,background+wake));
  assert(!removed(base+action,background+wake+'\nWindow #1 Window{abc u0 '+pkg+'/Activity}'));
  assert(!removed(base+action.replace('RemoteAction','mResumedActivity: ActivityRecord{'),background+wake));
  assert(!removed(base+action,background+'\nmCurrentFocus=Window{abc u0 '+pkg+'/Activity}'));
  const lingering=removalState(header+task,background.replace('other',pkg));
  assert.equal(lingering.hist,1);assert.equal(lingering.count,1);assert(!gone(lingering));
  console.log('PASS offline PiP arguments, pinned task ownership and cleanup fixtures');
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
async function run(pip,focused){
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
    if(focused){
      phase='focused PiP baseline';await sample();await flags(true);console.log('SKIP 125-second relay soak for PiP shutdown diagnostic');
    }else{
      phase='125-second relay motion';const start=performance.now();let last=start,prev=await sample(),changes=0,next=15000;
      do{
        await sleep(750);const pos=await sample(),t=performance.now();assert(t-last<8000);
        if(Math.abs(pos-prev)>8){changes++;last=t;prev=pos;}
        if(t-start>=next){await flags(true);next+=15000;}
      }while(last-start<125000);
      assert(changes>=20);await flags(true);console.log('PASS Relay motion ms',Math.floor(last-start),'changes',changes);
    }
    if(pip){
      const activities=()=>sh('dumpsys','activity','activities');
      phase='native PiP entry';active();same();unlocked();
      const before=activities();assert(activityState(before)==='present'&&!/\bmode=pinned\b/.test(before));
      await host.evaluate(()=>{buttons.length=audit.length=0;});
      await click('pip');
      await viewer.waitForFunction(()=>current?.pip==='active'&&$('remote').classList.contains('miniature'));
      const deadline=performance.now()+8000;
      while(activityState(activities())!=='pinned'){active();assert(performance.now()<deadline);await sleep(300);}
      await flags(false);
      phase='floating WebView input isolation and relay motion';
      assert(!await viewer.locator('#end').isVisible());
      await touch(false);
      await viewer.evaluate(async()=>{
        if(!current.control||current.pip!=='active')throw Error();
        input({t:'k',k:13});current.send(3,{t:'k',k:13});await current.out;
      });
      let pos=await sample(),moves=0;
      for(let i=0;i<8;i++){
        await sleep(650);const now=await sample();
        assert(await viewer.evaluate(()=>current.pip==='active'&&current.control));
        if(Math.abs(now-pos)>8){moves++;pos=now;}
      }
      assert(moves>=3&&activityState(activities())==='pinned');await flags(false);
      assert(await host.evaluate(()=>current.control&&!buttons.length&&!audit.length));
      console.log('PASS native PiP, blocked WebView input and relay changes',moves);
      phase='PiP stop transport';active();same();phase='PiP stop unlocked';unlocked();
      phase='PiP host cancel click';await host.locator('#cancel').click();
      phase='PiP host start screen';await host.locator('#start').waitFor();
      async function checkStopped(stage){
        phase=stage+' session reset';assert(await host.evaluate(()=>!current&&!window.muislinkActive));
        phase=stage+' pointer messages';assert(await host.evaluate(()=>buttons.length===0));
        phase=stage+' intercepted pointer';assert(await host.evaluate(()=>!audit.includes('observed:pointer')));
        phase=stage+' intercepted key';assert(await host.evaluate(()=>audit.length===0));
      }
      await checkStopped('PiP host stop');
      const stopped=performance.now();
      for(;;){
        active();phase='PiP activity dump';const activity=activities();
        phase='PiP window dump';const windows=sh('dumpsys','window','windows');
        phase='PiP activity ownership parse';const status=removalState(activity,windows);
        const elapsed=Math.floor(performance.now()-stopped);
        phase=`PiP removal ms=${elapsed} activity=${status.activityStatus} Hist=${status.hist} window=${status.windowStatus} windows=${status.count} history=${status.history} unrelatedPinned=${status.occupied}`;
        if(gone(status)){console.log('PASS',phase);break;}
        if(elapsed>=20000){
          const categories=raw=>lines(raw).filter(line=>line.includes(pkg)).map(line=>{
            const prefix=line.split(pkg)[0];
            const labels=prefix.match(/\b(?:m[A-Z][A-Za-z0-9_]{1,48}|Last[A-Za-z]+|ActivityRecord|WindowState|Window|TaskRecord|Task|Activity|Hist|Intent|ComponentInfo|Transition|Surface|package|realActivity|origActivity|affinity|baseIntent|topActivity|rootActivity|ownerUid|title|token)\b/g)||[];
            return [...new Set(labels)].slice(0,6).join('+')||'other';
          });
          console.log('Sanitized activity reference categories',JSON.stringify(categories(activity).slice(0,12)));
          console.log('Sanitized window reference categories',JSON.stringify(categories(windows).slice(0,12)));
          console.log('Test WebView closed',viewer.isClosed());
          assert.fail('Unresolved PiP removal evidence');
        }
        await sleep(300);
      }
      await checkStopped('PiP final audit');
      console.log('PASS PiP host stop and native activity/window removal');
    }else{
      phase='host stop and screen flag release';await clickHostStop();
      console.log('PASS host stop and screen flag release');
    }
    async function clickHostStop(){await host.locator('#cancel').click();await viewer.locator('#start').waitFor();await host.locator('#start').waitFor();await flags(false);assert(await viewer.evaluate(()=>!current&&!window.muislinkActive));}
  }finally{await cleanup();process.off('SIGINT',interrupt);process.off('SIGTERM',interrupt);}
  if(!process.exitCode)console.log('PASS physical test cleanup');
}
async function main(){
  const mode=options(process.argv.slice(2));
  if(mode==='offline')return offline();
  await run(mode!=='normal',mode==='pip-shutdown');
}
main().catch(()=>{console.error('FAIL physical Android harness at',phase);process.exitCode=1;});
